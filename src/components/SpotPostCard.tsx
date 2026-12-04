import * as Haptics from 'expo-haptics';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import { SymbolView } from 'expo-symbols';
import {
  type ComponentRef,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useAnimatedValue,
  View,
} from 'react-native';
import ViewShot, {
  releaseCapture,
  type ViewShotRef,
} from 'react-native-view-shot';

import { FilteredSpotImage } from '@/components/FilteredSpotImage';
import { RetroAvatar } from '@/components/RetroAvatar';
import { RetroCard } from '@/components/RetroCard';
import { getSpotCategoryMeta } from '@/constants/spotCategories';
import { COLORS, FONTS } from '@/constants/theme';
import { type AlertContextValue, useAlert } from '@/context/AlertContext';
import { formatRelativeTime } from '@/lib/time';

export const REACTION_EMOJIS = ['🪙', '🔥', '🤤'] as const;
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

export const PICKER_REACTION_EMOJIS = [
  '🔥',
  '❤️',
  '😂',
  '😍',
  '🤤',
  '☕',
  '📸',
  '✨',
  '🙌',
  '🥳',
  '🫶',
  '👀',
  '🪙',
  '🍜',
  '🤩',
  '💯',
] as const;

const MAX_FEED_REACTIONS = 3;

export interface SpotReaction {
  id: string;
  user_id: string;
  emoji: string;
}

export interface SpotProfile {
  username: string | null;
  avatar_color?: string | null;
  avatar_url?: string | null;
}

export interface SpotComment {
  id: string;
  spot_id: string;
  user_id: string;
  content: string;
  created_at: string;
  profiles: SpotProfile | SpotProfile[] | null;
}

export interface SpotItem {
  id: string;
  party_id: string;
  user_id: string;
  place_name: string;
  caption: string | null;
  photo_url: string;
  category?: string | null;
  latitude: number | null;
  longitude: number | null;
  area_name: string | null;
  created_at: string;
  profiles: SpotProfile | SpotProfile[] | null;
  spot_reactions: SpotReaction[] | null;
  spot_comments?: SpotComment[] | null;
}

export interface GroupedReaction {
  emoji: string;
  count: number;
  hasReacted: boolean;
}

export interface SpotPostCardProps {
  spot: SpotItem;
  currentUserId: string;
  nowMs?: number;
  onToggleReaction: (spotId: string, emoji: string) => void;
  onOpenThread: (spot: SpotItem) => void;
  onEdit: (spot: SpotItem) => void;
  onDelete: (spot: SpotItem) => void;
  deleting?: boolean;
}

const REACTION_ACTIVE_BG: Record<string, string> = {
  '🪙': COLORS.gold,
  '🔥': '#F9D8CF',
  '🤤': '#DCE9E2',
  '❤️': '#FBE1E5',
  '☕': '#EFE0C9',
  '✨': '#FAF0C8',
};

function extractFirstEmoji(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  try {
    const emojiRegex =
      /(?:[\u{1F1E6}-\u{1F1FF}]{2}|\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}])*)/u;
    const match = trimmed.match(emojiRegex);
    return match ? match[0] : null;
  } catch {
    const fallbackRegex =
      /(?:[\uD83C-\uDBFF][\uDC00-\uDFFF][\uFE0F\u200D\uD83C-\uDBFF\uDC00-\uDFFF]*|[\u2600-\u27BF]\uFE0F?)/;
    const match = trimmed.match(fallbackRegex);
    return match ? match[0] : null;
  }
}

export function resolveSpotProfile(
  profiles: SpotProfile | SpotProfile[] | null
): SpotProfile | null {
  if (!profiles) return null;
  return Array.isArray(profiles) ? (profiles[0] ?? null) : profiles;
}

/**
 * Groups reactions by emoji and sorts descending by count.
 */
export function groupAndSortReactions(
  reactions: SpotReaction[],
  currentUserId: string
): GroupedReaction[] {
  const grouped = new Map<string, { count: number; hasReacted: boolean }>();
  for (const reaction of reactions) {
    const prev = grouped.get(reaction.emoji);
    if (prev) {
      prev.count += 1;
      if (reaction.user_id === currentUserId) {
        prev.hasReacted = true;
      }
    } else {
      grouped.set(reaction.emoji, {
        count: 1,
        hasReacted: reaction.user_id === currentUserId,
      });
    }
  }

  return Array.from(grouped.entries())
    .map(([emoji, meta]) => ({
      emoji,
      count: meta.count,
      hasReacted: meta.hasReacted,
    }))
    .sort((a, b) => b.count - a.count);
}

/**
 * Captures the Polaroid ViewShot frame and saves it into the device gallery.
 */
export async function saveViewShotToGallery(
  shotRef: RefObject<ViewShotRef | null>,
  placeName: string,
  showAlert: AlertContextValue['showAlert']
): Promise<void> {
  if (Platform.OS === 'web') {
    showAlert({
      title: 'Khusus Aplikasi HP',
      message:
        'Simpan kartu Polaroid ke galeri tersedia di aplikasi Android dan iOS.',
    });
    return;
  }

  let capturedUri: string | null = null;
  try {
    const { status, canAskAgain } = await requestPermissionsAsync(true, [
      'photo',
    ]);

    if (status !== 'granted') {
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Warning
      ).catch(() => {});

      if (!canAskAgain) {
        showAlert({
          title: 'Izin Galeri Dimatikan',
          message:
            'Nyalakan izin foto/galeri di pengaturan HP supaya kartu Polaroid bisa disimpan.',
          buttons: [
            { text: 'Nanti', style: 'cancel' },
            {
              text: 'Buka Pengaturan',
              onPress: () => {
                void Linking.openSettings();
              },
            },
          ],
        });
      } else {
        showAlert({
          title: 'Izin Galeri Dibutuhkan',
          message:
            'Izinkan akses galeri agar kartu Polaroid ini bisa disimpan ke HP-mu.',
        });
      }
      return;
    }

    const shotNode = shotRef.current;
    if (!shotNode) {
      throw new Error('Polaroid frame belum siap.');
    }

    capturedUri = await shotNode.capture();
    await Asset.create(capturedUri);

    void Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Success
    ).catch(() => {});
    showAlert({
      title: 'Tersimpan di Galeri!',
      message: `Kartu Polaroid "${placeName}" berhasil disimpan ke galeri HP-mu.`,
    });
  } catch {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
      () => {}
    );
    showAlert({
      title: 'Gagal Menyimpan',
      message:
        'Kartu Polaroid belum berhasil disimpan ke galeri. Coba lagi ya.',
    });
  } finally {
    if (capturedUri) {
      try {
        releaseCapture(capturedUri);
      } catch {
        // Abaikan kegagalan pembersihan berkas sementara.
      }
    }
  }
}

export function formatPolaroidDate(isoDate: string): string {
  const timestamp = new Date(isoDate).getTime();
  if (Number.isNaN(timestamp)) {
    return 'Hari ini';
  }

  return new Date(isoDate).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export interface ReactionPillProps {
  emoji: string;
  count: number;
  active: boolean;
  onPress: () => void;
}

export function ReactionPill({
  emoji,
  count,
  active,
  onPress,
}: ReactionPillProps) {
  const scaleAnim = useAnimatedValue(1);

  const handlePress = () => {
    scaleAnim.setValue(0.88);
    Animated.spring(scaleAnim, {
      toValue: 1,
      useNativeDriver: Platform.OS !== 'web',
      speed: 28,
      bounciness: 14,
    }).start();

    void Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Success
    ).catch(() => {});

    onPress();
  };

  return (
    <Pressable onPress={handlePress} accessibilityRole="button">
      <Animated.View
        style={[
          styles.reactionPill,
          active && {
            backgroundColor: REACTION_ACTIVE_BG[emoji] ?? COLORS.gold,
          },
          { transform: [{ scale: scaleAnim }] },
        ]}
      >
        <Text style={styles.reactionEmoji}>{emoji}</Text>
        <Text
          style={[
            styles.reactionCount,
            active && styles.reactionCountActive,
          ]}
        >
          {count}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

export interface EmojiPickerModalProps {
  visible: boolean;
  reactions: SpotReaction[];
  currentUserId: string;
  onClose: () => void;
  onSelectEmoji: (emoji: string, fromKeyboardInput?: boolean) => void;
}

/**
 * Retro emoji reaction picker modal featuring 16 hangout presets and an
 * auto-focused custom keyboard emoji input.
 */
export function EmojiPickerModal({
  visible,
  reactions,
  currentUserId,
  onClose,
  onSelectEmoji,
}: EmojiPickerModalProps) {
  const customEmojiInputRef = useRef<ComponentRef<typeof TextInput> | null>(
    null
  );
  const customEmojiSubmittedRef = useRef(false);
  const [customEmojiText, setCustomEmojiText] = useState('');
  const [customEmojiError, setCustomEmojiError] = useState<string | null>(null);
  const pickerScale = useAnimatedValue(0.9);

  useEffect(() => {
    if (!visible) return;
    customEmojiSubmittedRef.current = false;
    pickerScale.setValue(0.9);
    Animated.spring(pickerScale, {
      toValue: 1,
      useNativeDriver: Platform.OS !== 'web',
      speed: 26,
      bounciness: 10,
    }).start();

    const timer = setTimeout(() => {
      customEmojiInputRef.current?.focus();
    }, 120);
    return () => clearTimeout(timer);
  }, [visible, pickerScale]);

  const handleClose = () => {
    setCustomEmojiText('');
    setCustomEmojiError(null);
    onClose();
  };

  const handlePickPreset = (emoji: string) => {
    void Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Success
    ).catch(() => {});
    setCustomEmojiText('');
    setCustomEmojiError(null);
    onClose();
    onSelectEmoji(emoji, false);
  };

  const submitCustomEmoji = (rawValue: string) => {
    if (customEmojiSubmittedRef.current) return;
    const extracted = extractFirstEmoji(rawValue);
    if (!extracted) {
      if (rawValue.trim().length > 0) {
        setCustomEmojiError('Pilih emoji dari keyboard HP-mu ya.');
      }
      return;
    }

    customEmojiSubmittedRef.current = true;
    setCustomEmojiText('');
    setCustomEmojiError(null);
    onClose();
    onSelectEmoji(extracted, true);
  };

  const handleCustomChange = (text: string) => {
    setCustomEmojiError(null);
    setCustomEmojiText(text);
    const extracted = extractFirstEmoji(text);
    if (extracted) {
      submitCustomEmoji(extracted);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={handleClose}
    >
      <KeyboardAvoidingView
        style={styles.modalBackdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={handleClose}
          accessibilityRole="button"
          accessibilityLabel="Tutup pemilih reaksi"
        />

        <Animated.View
          style={[styles.modalWrapper, { transform: [{ scale: pickerScale }] }]}
        >
          <View pointerEvents="none" style={styles.modalShadow} />
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>PILIH REAKSI</Text>
              <Pressable
                onPress={handleClose}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Tutup"
                style={({ pressed }) => [
                  styles.modalCloseButton,
                  pressed && styles.buttonPressed,
                ]}
              >
                <Text style={styles.modalCloseText}>✕</Text>
              </Pressable>
            </View>

            <View style={styles.pickerGrid}>
              {PICKER_REACTION_EMOJIS.map((emoji) => {
                const hasReacted = reactions.some(
                  (r) => r.user_id === currentUserId && r.emoji === emoji
                );

                return (
                  <Pressable
                    key={emoji}
                    onPress={() => handlePickPreset(emoji)}
                    accessibilityRole="button"
                    accessibilityLabel={`Pilih reaksi ${emoji}`}
                    style={({ pressed }) => [
                      styles.pickerEmojiTile,
                      hasReacted && styles.pickerEmojiTileActive,
                      pressed && styles.buttonPressed,
                    ]}
                  >
                    <Text style={styles.pickerEmojiChar}>{emoji}</Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.customEmojiSection}>
              <Text style={styles.customEmojiLabel}>
                Atau ketik emoji bebas dari keyboard...
              </Text>
              <TextInput
                ref={customEmojiInputRef}
                value={customEmojiText}
                onChangeText={handleCustomChange}
                autoFocus
                maxLength={4}
                placeholder="Ketuk & pilih emoji..."
                placeholderTextColor={COLORS.inkMuted}
                returnKeyType="send"
                onSubmitEditing={() => submitCustomEmoji(customEmojiText)}
                style={styles.customEmojiInput}
              />
              {customEmojiError ? (
                <Text style={styles.customEmojiErrorText}>
                  {customEmojiError}
                </Text>
              ) : null}
            </View>
          </View>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export interface AllReactionsModalProps {
  visible: boolean;
  groups: GroupedReaction[];
  onClose: () => void;
  onToggleEmoji: (emoji: string) => void;
}

/**
 * Compact modal displaying every reaction emoji & count on a spot card.
 */
export function AllReactionsModal({
  visible,
  groups,
  onClose,
  onToggleEmoji,
}: AllReactionsModalProps) {
  const modalScale = useAnimatedValue(0.9);

  useEffect(() => {
    if (!visible) return;
    modalScale.setValue(0.9);
    Animated.spring(modalScale, {
      toValue: 1,
      useNativeDriver: Platform.OS !== 'web',
      speed: 24,
      bounciness: 10,
    }).start();
  }, [visible, modalScale]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Tutup semua reaksi"
        />
        <Animated.View
          style={[styles.modalWrapper, { transform: [{ scale: modalScale }] }]}
        >
          <View pointerEvents="none" style={styles.modalShadow} />
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>SEMUA REAKSI</Text>
              <Pressable
                onPress={onClose}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Tutup"
                style={({ pressed }) => [
                  styles.modalCloseButton,
                  pressed && styles.buttonPressed,
                ]}
              >
                <Text style={styles.modalCloseText}>✕</Text>
              </Pressable>
            </View>

            <Text style={styles.allReactionsHint}>
              Ketuk emoji untuk menambah atau membatalkan reaksimu.
            </Text>

            <View style={styles.allReactionsGrid}>
              {groups.map((group) => (
                <ReactionPill
                  key={group.emoji}
                  emoji={group.emoji}
                  count={group.count}
                  active={group.hasReacted}
                  onPress={() => onToggleEmoji(group.emoji)}
                />
              ))}
            </View>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

export interface SpotActionsModalProps {
  visible: boolean;
  placeName: string;
  isOwner: boolean;
  busy?: boolean;
  onClose: () => void;
  onSaveToGallery: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

/**
 * Retro action menu triggered by the three-dot button (`⋮`) on a spot card.
 */
export function SpotActionsModal({
  visible,
  placeName,
  isOwner,
  busy = false,
  onClose,
  onSaveToGallery,
  onEdit,
  onDelete,
}: SpotActionsModalProps) {
  const modalScale = useAnimatedValue(0.9);

  useEffect(() => {
    if (!visible) return;
    modalScale.setValue(0.9);
    Animated.spring(modalScale, {
      toValue: 1,
      useNativeDriver: Platform.OS !== 'web',
      speed: 24,
      bounciness: 10,
    }).start();
  }, [visible, modalScale]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Tutup menu aksi"
        />
        <Animated.View
          style={[styles.modalWrapper, { transform: [{ scale: modalScale }] }]}
        >
          <View pointerEvents="none" style={styles.modalShadow} />
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <View style={styles.actionsTitleGroup}>
                <Text style={styles.actionsEyebrow}>AKSI JEJAK</Text>
                <Text style={styles.modalTitle} numberOfLines={1}>
                  {placeName}
                </Text>
              </View>

              <Pressable
                onPress={onClose}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Tutup menu"
                style={({ pressed }) => [
                  styles.modalCloseButton,
                  pressed && styles.buttonPressed,
                ]}
              >
                <Text style={styles.modalCloseText}>✕</Text>
              </Pressable>
            </View>

            <View style={styles.actionsList}>
              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => {});
                  onClose();
                  setTimeout(onSaveToGallery, 90);
                }}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel="Simpan ke Galeri"
                style={({ pressed }) => [
                  styles.actionOptionRow,
                  pressed && !busy && styles.buttonPressed,
                  busy && styles.buttonDisabled,
                ]}
              >
                <Text style={styles.actionOptionIcon}>↓</Text>
                <Text style={styles.actionOptionText}>Simpan ke Galeri</Text>
              </Pressable>

              {isOwner ? (
                <>
                  <Pressable
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      onClose();
                      setTimeout(onEdit, 90);
                    }}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel="Edit Jejak"
                    style={({ pressed }) => [
                      styles.actionOptionRow,
                      pressed && !busy && styles.buttonPressed,
                      busy && styles.buttonDisabled,
                    ]}
                  >
                    <Text style={styles.actionOptionIcon}>✎</Text>
                    <Text style={styles.actionOptionText}>Edit Jejak</Text>
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      onClose();
                      setTimeout(onDelete, 90);
                    }}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel="Hapus Jejak"
                    style={({ pressed }) => [
                      styles.actionOptionRow,
                      styles.actionOptionRowDanger,
                      pressed && !busy && styles.buttonPressed,
                      busy && styles.buttonDisabled,
                    ]}
                  >
                    <SymbolView
                      name={{ ios: 'trash', android: 'delete', web: 'delete' }}
                      size={15}
                      tintColor={COLORS.danger}
                    />
                    <Text style={styles.actionOptionDangerText}>
                      Hapus Jejak
                    </Text>
                  </Pressable>
                </>
              ) : null}
            </View>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

/**
 * Polaroid-style Quest Log card displaying a party spot photo, author header,
 * three-dot action menu, top-3 emoji reactions with overflow modal, and thread trigger.
 */
export function SpotPostCard({
  spot,
  currentUserId,
  nowMs,
  onToggleReaction,
  onOpenThread,
  onEdit,
  onDelete,
  deleting = false,
}: SpotPostCardProps) {
  const { showAlert } = useAlert();
  const polaroidShotRef = useRef<ViewShotRef | null>(null);

  const [savingPolaroid, setSavingPolaroid] = useState(false);
  const [actionsMenuVisible, setActionsMenuVisible] = useState(false);
  const [emojiPickerVisible, setEmojiPickerVisible] = useState(false);
  const [allReactionsVisible, setAllReactionsVisible] = useState(false);

  const author = resolveSpotProfile(spot.profiles);
  const authorName = author?.username?.trim() || 'Penjelajah';
  const avatarColor = author?.avatar_color || COLORS.primary;
  const isOwner = spot.user_id === currentUserId;
  const reactions = useMemo(
    () => spot.spot_reactions ?? [],
    [spot.spot_reactions]
  );
  const commentsCount = spot.spot_comments?.length ?? 0;
  const relativeTime = formatRelativeTime(spot.created_at, nowMs);
  const polaroidDate = formatPolaroidDate(spot.created_at);
  const trimmedCaption = spot.caption?.trim() ?? '';
  const categoryMeta = getSpotCategoryMeta(spot.category);

  const sortedReactionGroups = useMemo(
    () => groupAndSortReactions(reactions, currentUserId),
    [reactions, currentUserId]
  );

  const visibleReactionGroups = sortedReactionGroups.slice(
    0,
    MAX_FEED_REACTIONS
  );
  const overflowCount = Math.max(
    0,
    sortedReactionGroups.length - MAX_FEED_REACTIONS
  );

  const handleSaveToGallery = async () => {
    if (savingPolaroid) return;
    setSavingPolaroid(true);
    try {
      await saveViewShotToGallery(
        polaroidShotRef,
        spot.place_name,
        showAlert
      );
    } finally {
      setSavingPolaroid(false);
    }
  };

  const handleSelectPickerEmoji = (
    emoji: string,
    fromKeyboardInput = false
  ) => {
    if (fromKeyboardInput) {
      const alreadyReacted = reactions.some(
        (r) => r.user_id === currentUserId && r.emoji === emoji
      );
      if (!alreadyReacted) {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success
        ).catch(() => {});
        onToggleReaction(spot.id, emoji);
      } else {
        void Haptics.selectionAsync().catch(() => {});
      }
      return;
    }

    onToggleReaction(spot.id, emoji);
  };

  return (
    <RetroCard style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={styles.authorGroup}>
          <RetroAvatar
            avatarId={author?.avatar_url}
            username={authorName}
            fallbackColor={avatarColor}
            size={38}
            rounded={9}
          />

          <View style={styles.authorMeta}>
            <Text style={styles.authorName} numberOfLines={1}>
              {authorName}
            </Text>
            <Text style={styles.timeText}>{relativeTime}</Text>
          </View>
        </View>

        <Pressable
          onPress={() => {
            void Haptics.selectionAsync().catch(() => {});
            setActionsMenuVisible(true);
          }}
          disabled={savingPolaroid || deleting}
          accessibilityRole="button"
          accessibilityLabel="Menu aksi postingan"
          style={({ pressed }) => [
            styles.moreButton,
            pressed && styles.buttonPressed,
            (savingPolaroid || deleting) && styles.buttonDisabled,
          ]}
        >
          {savingPolaroid || deleting ? (
            <ActivityIndicator size="small" color={COLORS.ink} />
          ) : (
            <Text style={styles.moreIcon}>⋮</Text>
          )}
        </Pressable>
      </View>

      <Pressable
        onPress={() => {
          void Haptics.selectionAsync().catch(() => {});
          onOpenThread(spot);
        }}
        accessibilityRole="button"
        accessibilityLabel={`Buka utas diskusi ${spot.place_name}`}
        style={({ pressed }) => [pressed && styles.polaroidPressed]}
      >
        <ViewShot
          ref={polaroidShotRef}
          options={{ format: 'png', quality: 1, result: 'tmpfile' }}
          style={styles.polaroidCaptureArea}
        >
          <View collapsable={false} style={styles.polaroidCaptureInner}>
            <View style={styles.photoFrame}>
              <FilteredSpotImage
                uri={spot.photo_url}
                style={styles.photo}
                contentFit="cover"
                transition={200}
              />
            </View>

            <View style={styles.polaroidBody}>
              <View style={styles.locationBlock}>
                <Text style={styles.placeName}>{spot.place_name}</Text>
                {spot.area_name || categoryMeta ? (
                  <View style={styles.areaCategoryRow}>
                    {spot.area_name ? (
                      <Text style={styles.areaName} numberOfLines={1}>
                        📍 {spot.area_name}
                      </Text>
                    ) : null}
                    {categoryMeta ? (
                      <View
                        style={[
                          styles.categoryMiniBadge,
                          { backgroundColor: categoryMeta.bgColor },
                        ]}
                      >
                        <Text style={styles.categoryMiniText}>
                          {categoryMeta.emoji} {categoryMeta.label}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>

              {trimmedCaption.length > 0 ? (
                <Text style={styles.caption}>{trimmedCaption}</Text>
              ) : null}

              <View style={styles.polaroidStampRow}>
                <Text style={styles.polaroidStampAuthor} numberOfLines={1}>
                  JEJAK • {authorName}
                </Text>
                <Text style={styles.polaroidStampDate}>{polaroidDate}</Text>
              </View>
            </View>
          </View>
        </ViewShot>
      </Pressable>

      <View style={styles.reactionBar}>
        <View style={styles.reactionGroup}>
          {visibleReactionGroups.map((group) => (
            <ReactionPill
              key={group.emoji}
              emoji={group.emoji}
              count={group.count}
              active={group.hasReacted}
              onPress={() => onToggleReaction(spot.id, group.emoji)}
            />
          ))}

          {overflowCount > 0 ? (
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {});
                setAllReactionsVisible(true);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Lihat ${overflowCount} reaksi lainnya`}
              style={({ pressed }) => [
                styles.overflowReactionPill,
                pressed && styles.buttonPressed,
              ]}
            >
              <Text style={styles.overflowReactionText}>+{overflowCount}</Text>
            </Pressable>
          ) : null}

          <Pressable
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {});
              setEmojiPickerVisible(true);
            }}
            accessibilityRole="button"
            accessibilityLabel="Tambah reaksi emoji"
            style={({ pressed }) => [
              styles.addReactionButton,
              pressed && styles.buttonPressed,
            ]}
          >
            <Text style={styles.addReactionPlus}>+</Text>
          </Pressable>
        </View>

        <Pressable
          onPress={() => {
            void Haptics.selectionAsync().catch(() => {});
            onOpenThread(spot);
          }}
          accessibilityRole="button"
          accessibilityLabel={`Buka komentar (${commentsCount})`}
          style={({ pressed }) => [
            styles.commentToggleButton,
            pressed && styles.buttonPressed,
          ]}
        >
          <Text style={styles.commentToggleEmoji}>💬</Text>
          <Text style={styles.commentToggleCount}>{commentsCount}</Text>
        </Pressable>
      </View>

      <SpotActionsModal
        visible={actionsMenuVisible}
        placeName={spot.place_name}
        isOwner={isOwner}
        busy={savingPolaroid || deleting}
        onClose={() => setActionsMenuVisible(false)}
        onSaveToGallery={() => void handleSaveToGallery()}
        onEdit={() => onEdit(spot)}
        onDelete={() => onDelete(spot)}
      />

      <AllReactionsModal
        visible={allReactionsVisible}
        groups={sortedReactionGroups}
        onClose={() => setAllReactionsVisible(false)}
        onToggleEmoji={(emoji) => onToggleReaction(spot.id, emoji)}
      />

      <EmojiPickerModal
        visible={emojiPickerVisible}
        reactions={reactions}
        currentUserId={currentUserId}
        onClose={() => setEmojiPickerVisible(false)}
        onSelectEmoji={handleSelectPickerEmoji}
      />
    </RetroCard>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    padding: 12,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
  },
  authorGroup: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  authorMeta: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  authorName: {
    fontFamily: FONTS.monoBold,
    fontSize: 13,
    color: COLORS.ink,
  },
  timeText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  moreButton: {
    width: 32,
    height: 32,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreIcon: {
    fontFamily: FONTS.pixelBold,
    fontSize: 15,
    lineHeight: 17,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  buttonPressed: {
    opacity: 0.75,
  },
  buttonDisabled: {
    opacity: 0.55,
  },
  polaroidPressed: {
    opacity: 0.94,
  },
  polaroidCaptureArea: {
    backgroundColor: COLORS.surface,
    borderRadius: 10,
  },
  polaroidCaptureInner: {
    backgroundColor: COLORS.surface,
    padding: 6,
    borderRadius: 10,
    gap: 10,
  },
  photoFrame: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: COLORS.surfaceMuted,
  },
  photo: {
    width: '100%',
    height: '100%',
  },
  polaroidBody: {
    gap: 6,
    paddingHorizontal: 2,
  },
  locationBlock: {
    gap: 4,
  },
  placeName: {
    fontFamily: FONTS.pixelBold,
    fontSize: 15,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  areaCategoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  areaName: {
    flex: 1,
    minWidth: 0,
    fontFamily: FONTS.monoBold,
    fontSize: 12,
    color: COLORS.secondary,
  },
  categoryMiniBadge: {
    flexShrink: 0,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  categoryMiniText: {
    fontFamily: FONTS.monoBold,
    fontSize: 10,
    color: COLORS.ink,
  },
  caption: {
    fontFamily: FONTS.mono,
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.ink,
  },
  polaroidStampRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceMuted,
  },
  polaroidStampAuthor: {
    flex: 1,
    fontFamily: FONTS.pixel,
    fontSize: 9,
    color: COLORS.inkMuted,
    includeFontPadding: false,
  },
  polaroidStampDate: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    color: COLORS.inkMuted,
  },
  reactionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 8,
  },
  reactionGroup: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  reactionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  reactionEmoji: {
    fontSize: 15,
  },
  reactionCount: {
    fontFamily: FONTS.monoBold,
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  reactionCountActive: {
    color: COLORS.ink,
  },
  overflowReactionPill: {
    height: 34,
    backgroundColor: '#FAF0C8',
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overflowReactionText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  addReactionButton: {
    width: 34,
    height: 34,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addReactionPlus: {
    fontFamily: FONTS.pixelBold,
    fontSize: 15,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  commentToggleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 34,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 10,
  },
  commentToggleEmoji: {
    fontSize: 14,
  },
  commentToggleCount: {
    fontFamily: FONTS.monoBold,
    fontSize: 12,
    color: COLORS.ink,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(45, 42, 46, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  modalWrapper: {
    width: '100%',
    maxWidth: 360,
    position: 'relative',
    paddingRight: 4,
    paddingBottom: 4,
  },
  modalShadow: {
    position: 'absolute',
    top: 4,
    left: 4,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.ink,
    borderRadius: 16,
  },
  modalCard: {
    backgroundColor: COLORS.background,
    borderWidth: 3,
    borderColor: COLORS.ink,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 12,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  modalTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 15,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  modalCloseButton: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseText: {
    fontFamily: FONTS.monoBold,
    fontSize: 13,
    color: COLORS.ink,
  },
  pickerGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
  },
  pickerEmojiTile: {
    width: '22.5%',
    aspectRatio: 1.15,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerEmojiTileActive: {
    backgroundColor: '#E9B84A',
  },
  pickerEmojiChar: {
    fontSize: 23,
  },
  customEmojiSection: {
    gap: 6,
    paddingTop: 2,
  },
  customEmojiLabel: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  customEmojiInput: {
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontFamily: FONTS.mono,
    fontSize: 15,
    color: COLORS.ink,
  },
  customEmojiErrorText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.danger,
  },
  allReactionsHint: {
    fontFamily: FONTS.mono,
    fontSize: 11.5,
    color: COLORS.inkMuted,
  },
  allReactionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  actionsTitleGroup: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  actionsEyebrow: {
    fontFamily: FONTS.pixel,
    fontSize: 9,
    color: COLORS.primary,
    letterSpacing: 1,
    includeFontPadding: false,
  },
  actionsList: {
    gap: 8,
  },
  actionOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 11,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  actionOptionRowDanger: {
    backgroundColor: '#FBE8EA',
    borderColor: COLORS.danger,
  },
  actionOptionIcon: {
    fontFamily: FONTS.pixelBold,
    fontSize: 14,
    color: COLORS.ink,
    width: 18,
    textAlign: 'center',
    includeFontPadding: false,
  },
  actionOptionText: {
    fontFamily: FONTS.monoBold,
    fontSize: 13,
    color: COLORS.ink,
  },
  actionOptionDangerText: {
    fontFamily: FONTS.monoBold,
    fontSize: 13,
    color: COLORS.danger,
  },
});
