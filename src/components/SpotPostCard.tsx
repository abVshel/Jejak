import * as Haptics from 'expo-haptics';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import { SymbolView } from 'expo-symbols';
import {
  type ComponentRef,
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
import { useAlert } from '@/context/AlertContext';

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

const MAX_COMMENT_LENGTH = 140;
const MAX_VISIBLE_COMMENTS = 3;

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

export interface SpotPostCardProps {
  spot: SpotItem;
  currentUserId: string;
  isPartyLeader?: boolean;
  onToggleReaction: (spotId: string, emoji: string) => void;
  onAddComment: (spotId: string, content: string) => Promise<boolean>;
  onDeleteComment: (spotId: string, comment: SpotComment) => void;
  onEdit: (spot: SpotItem) => void;
  onDelete: (spot: SpotItem) => void;
  deleting?: boolean;
  deletingCommentId?: string | null;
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

function formatRelativeTime(isoDate: string): string {
  const timestamp = new Date(isoDate).getTime();
  if (Number.isNaN(timestamp)) {
    return 'Baru saja';
  }

  const diffSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSeconds < 60) {
    return 'Baru saja';
  }

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) {
    return `${diffMinutes} mnt lalu`;
  }

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours} jam lalu`;
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) {
    return `${diffDays} hr lalu`;
  }

  return new Date(isoDate).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
  });
}

function formatPolaroidDate(isoDate: string): string {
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

function resolveProfile(
  profiles: SpotProfile | SpotProfile[] | null
): SpotProfile | null {
  if (!profiles) return null;
  return Array.isArray(profiles) ? (profiles[0] ?? null) : profiles;
}

interface ReactionPillProps {
  emoji: string;
  count: number;
  active: boolean;
  onPress: () => void;
}

function ReactionPill({ emoji, count, active, onPress }: ReactionPillProps) {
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

/**
 * Polaroid-style Quest Log card displaying a party spot photo, author header,
 * downloadable Polaroid frame, owner edit/delete controls, custom emoji reactions,
 * and cozy sticky-note comments.
 */
export function SpotPostCard({
  spot,
  currentUserId,
  isPartyLeader = false,
  onToggleReaction,
  onAddComment,
  onDeleteComment,
  onEdit,
  onDelete,
  deleting = false,
  deletingCommentId = null,
}: SpotPostCardProps) {
  const { showAlert } = useAlert();
  const polaroidShotRef = useRef<ViewShotRef | null>(null);
  const customEmojiInputRef = useRef<ComponentRef<typeof TextInput> | null>(
    null
  );
  const customEmojiSubmittedRef = useRef(false);
  const commentInputRef = useRef<ComponentRef<typeof TextInput> | null>(null);

  const [savingPolaroid, setSavingPolaroid] = useState(false);
  const [emojiPickerVisible, setEmojiPickerVisible] = useState(false);
  const [customEmojiText, setCustomEmojiText] = useState('');
  const [customEmojiError, setCustomEmojiError] = useState<string | null>(null);

  const [showAllComments, setShowAllComments] = useState(false);
  const [showCommentComposer, setShowCommentComposer] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);

  const pickerScale = useAnimatedValue(0.9);

  const author = resolveProfile(spot.profiles);
  const authorName = author?.username?.trim() || 'Penjelajah';
  const avatarColor = author?.avatar_color || COLORS.primary;
  const isOwner = spot.user_id === currentUserId;
  const reactions = spot.spot_reactions ?? [];
  const relativeTime = formatRelativeTime(spot.created_at);
  const polaroidDate = formatPolaroidDate(spot.created_at);
  const trimmedCaption = spot.caption?.trim() ?? '';
  const categoryMeta = getSpotCategoryMeta(spot.category);

  const reactionGroups = useMemo(() => {
    const grouped = new Map<string, { count: number; hasReacted: boolean }>();
    for (const reaction of spot.spot_reactions ?? []) {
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
    return Array.from(grouped.entries()).map(([emoji, meta]) => ({
      emoji,
      count: meta.count,
      hasReacted: meta.hasReacted,
    }));
  }, [spot.spot_reactions, currentUserId]);

  const sortedComments = useMemo(() => {
    const list = spot.spot_comments ?? [];
    if (list.length <= 1) return list;
    return [...list].sort(
      (a, b) =>
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );
  }, [spot.spot_comments]);

  const hiddenCommentsCount = Math.max(
    0,
    sortedComments.length - MAX_VISIBLE_COMMENTS
  );
  const visibleComments =
    showAllComments || sortedComments.length <= MAX_VISIBLE_COMMENTS
      ? sortedComments
      : sortedComments.slice(-MAX_VISIBLE_COMMENTS);

  useEffect(() => {
    if (!emojiPickerVisible) return;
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
  }, [emojiPickerVisible, pickerScale]);

  const handleOpenEmojiPicker = () => {
    void Haptics.selectionAsync().catch(() => {});
    setCustomEmojiText('');
    setCustomEmojiError(null);
    setEmojiPickerVisible(true);
  };

  const handleCloseEmojiPicker = () => {
    setEmojiPickerVisible(false);
    setCustomEmojiText('');
    setCustomEmojiError(null);
  };

  const handleSelectPickerEmoji = (emoji: string) => {
    void Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Success
    ).catch(() => {});
    setEmojiPickerVisible(false);
    onToggleReaction(spot.id, emoji);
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
    const alreadyReacted = reactions.some(
      (r) => r.user_id === currentUserId && r.emoji === extracted
    );

    setEmojiPickerVisible(false);
    setCustomEmojiText('');
    setCustomEmojiError(null);

    if (!alreadyReacted) {
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {});
      onToggleReaction(spot.id, extracted);
    } else {
      void Haptics.selectionAsync().catch(() => {});
    }
  };

  const handleCustomEmojiChange = (text: string) => {
    setCustomEmojiError(null);
    setCustomEmojiText(text);
    const extracted = extractFirstEmoji(text);
    if (extracted) {
      submitCustomEmoji(extracted);
    }
  };

  const handleToggleCommentComposer = () => {
    void Haptics.selectionAsync().catch(() => {});
    setShowCommentComposer((prev) => {
      const next = !prev;
      if (next) {
        setTimeout(() => {
          commentInputRef.current?.focus();
        }, 90);
      }
      return next;
    });
  };

  const handleSubmitComment = async () => {
    const trimmed = commentDraft.trim();
    if (!trimmed || submittingComment) return;

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setSubmittingComment(true);
    try {
      const sent = await onAddComment(spot.id, trimmed);
      if (sent) {
        setCommentDraft('');
      }
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleSaveToGallery = async () => {
    if (savingPolaroid) return;

    if (Platform.OS === 'web') {
      showAlert({
        title: 'Khusus Aplikasi HP',
        message:
          'Simpan kartu Polaroid ke galeri tersedia di aplikasi Android dan iOS.',
      });
      return;
    }

    void Haptics.selectionAsync().catch(() => {});
    setSavingPolaroid(true);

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

      const shotNode = polaroidShotRef.current;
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
        message: `Kartu Polaroid "${spot.place_name}" berhasil disimpan ke galeri HP-mu.`,
      });
    } catch {
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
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
      setSavingPolaroid(false);
    }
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

        <View style={styles.headerActions}>
          <Pressable
            onPress={() => void handleSaveToGallery()}
            disabled={savingPolaroid || deleting}
            accessibilityRole="button"
            accessibilityLabel="Simpan kartu Polaroid ke galeri"
            style={({ pressed }) => [
              styles.downloadButton,
              pressed && styles.buttonPressed,
              savingPolaroid && styles.buttonDisabled,
            ]}
          >
            {savingPolaroid ? (
              <ActivityIndicator size="small" color={COLORS.ink} />
            ) : (
              <Text style={styles.downloadIcon}>↓</Text>
            )}
          </Pressable>

          {isOwner ? (
            <>
              <Pressable
                onPress={() => onEdit(spot)}
                disabled={deleting || savingPolaroid}
                accessibilityRole="button"
                accessibilityLabel="Edit postingan"
                style={({ pressed }) => [
                  styles.editButton,
                  pressed && styles.buttonPressed,
                  deleting && styles.buttonDisabled,
                ]}
              >
                <Text style={styles.editIcon}>✎</Text>
                <Text style={styles.editText}>EDIT</Text>
              </Pressable>

              <Pressable
                onPress={() => onDelete(spot)}
                disabled={deleting || savingPolaroid}
                accessibilityRole="button"
                accessibilityLabel="Hapus postingan"
                style={({ pressed }) => [
                  styles.deleteButton,
                  pressed && styles.buttonPressed,
                  deleting && styles.buttonDisabled,
                ]}
              >
                <SymbolView
                  name={{ ios: 'trash', android: 'delete', web: 'delete' }}
                  size={13}
                  tintColor={COLORS.danger}
                />
                <Text style={styles.deleteText}>
                  {deleting ? '...' : 'Hapus'}
                </Text>
              </Pressable>
            </>
          ) : null}
        </View>
      </View>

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

      <View style={styles.reactionBar}>
        <View style={styles.reactionGroup}>
          {reactionGroups.map((group) => (
            <ReactionPill
              key={group.emoji}
              emoji={group.emoji}
              count={group.count}
              active={group.hasReacted}
              onPress={() => onToggleReaction(spot.id, group.emoji)}
            />
          ))}

          <Pressable
            onPress={handleOpenEmojiPicker}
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
          onPress={handleToggleCommentComposer}
          accessibilityRole="button"
          accessibilityLabel="Buka kolom catatan"
          style={({ pressed }) => [
            styles.commentToggleButton,
            showCommentComposer && styles.commentToggleButtonActive,
            pressed && styles.buttonPressed,
          ]}
        >
          <Text style={styles.commentToggleEmoji}>💬</Text>
          {sortedComments.length > 0 ? (
            <Text style={styles.commentToggleCount}>
              {sortedComments.length}
            </Text>
          ) : null}
        </Pressable>
      </View>

      {sortedComments.length > 0 || showCommentComposer ? (
        <View style={styles.stickyNoteBox}>
          {hiddenCommentsCount > 0 ? (
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {});
                setShowAllComments((prev) => !prev);
              }}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.viewAllCommentsButton,
                pressed && styles.buttonPressed,
              ]}
            >
              <Text style={styles.viewAllCommentsText}>
                {showAllComments
                  ? 'Sembunyikan catatan lama'
                  : `Lihat semua ${sortedComments.length} catatan`}
              </Text>
            </Pressable>
          ) : null}

          {visibleComments.map((comment) => {
            const commentAuthor = resolveProfile(comment.profiles);
            const commentAuthorName =
              commentAuthor?.username?.trim() || 'Penjelajah';
            const canDeleteComment =
              comment.user_id === currentUserId || isPartyLeader;
            const isDeletingThisComment = deletingCommentId === comment.id;

            return (
              <View key={comment.id} style={styles.commentRow}>
                <RetroAvatar
                  avatarId={commentAuthor?.avatar_url}
                  username={commentAuthorName}
                  fallbackColor={commentAuthor?.avatar_color || COLORS.secondary}
                  size={22}
                  rounded={6}
                />

                <View style={styles.commentContentWrap}>
                  <View style={styles.commentMetaRow}>
                    <Text style={styles.commentAuthorName} numberOfLines={1}>
                      {commentAuthorName}
                    </Text>
                    <Text style={styles.commentTimeText}>
                      {formatRelativeTime(comment.created_at)}
                    </Text>
                  </View>
                  <Text style={styles.commentText}>{comment.content}</Text>
                </View>

                {canDeleteComment ? (
                  <Pressable
                    onPress={() => onDeleteComment(spot.id, comment)}
                    disabled={isDeletingThisComment}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={`Hapus catatan dari ${commentAuthorName}`}
                    style={({ pressed }) => [
                      styles.commentDeleteButton,
                      pressed && styles.buttonPressed,
                      isDeletingThisComment && styles.buttonDisabled,
                    ]}
                  >
                    <Text style={styles.commentDeleteText}>
                      {isDeletingThisComment ? '…' : '×'}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            );
          })}

          {showCommentComposer ? (
            <View style={styles.commentComposerRow}>
              <TextInput
                ref={commentInputRef}
                value={commentDraft}
                onChangeText={setCommentDraft}
                placeholder="Tulis catatan singkat..."
                placeholderTextColor={COLORS.inkMuted}
                maxLength={MAX_COMMENT_LENGTH}
                editable={!submittingComment}
                returnKeyType="send"
                onSubmitEditing={() => void handleSubmitComment()}
                style={styles.commentInput}
              />

              <Pressable
                onPress={() => void handleSubmitComment()}
                disabled={submittingComment || commentDraft.trim().length === 0}
                accessibilityRole="button"
                accessibilityLabel="Kirim catatan"
                style={({ pressed }) => [
                  styles.commentSendButton,
                  (submittingComment || commentDraft.trim().length === 0) &&
                    styles.buttonDisabled,
                  pressed && styles.buttonPressed,
                ]}
              >
                {submittingComment ? (
                  <ActivityIndicator size="small" color={COLORS.ink} />
                ) : (
                  <Text style={styles.commentSendText}>KIRIM</Text>
                )}
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}

      <Modal
        visible={emojiPickerVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={handleCloseEmojiPicker}
      >
        <KeyboardAvoidingView
          style={styles.pickerBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={handleCloseEmojiPicker}
            accessibilityRole="button"
            accessibilityLabel="Tutup pemilih reaksi"
          />

          <Animated.View
            style={[
              styles.pickerWrapper,
              { transform: [{ scale: pickerScale }] },
            ]}
          >
            <View pointerEvents="none" style={styles.pickerShadow} />
            <View style={styles.pickerCard}>
              <View style={styles.pickerHeaderRow}>
                <Text style={styles.pickerTitle}>PILIH REAKSI</Text>
                <Pressable
                  onPress={handleCloseEmojiPicker}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Tutup"
                  style={({ pressed }) => [
                    styles.pickerCloseButton,
                    pressed && styles.buttonPressed,
                  ]}
                >
                  <Text style={styles.pickerCloseText}>✕</Text>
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
                      onPress={() => handleSelectPickerEmoji(emoji)}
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
                  onChangeText={handleCustomEmojiChange}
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
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  downloadButton: {
    width: 30,
    height: 30,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  downloadIcon: {
    fontFamily: FONTS.pixelBold,
    fontSize: 14,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  editButton: {
    height: 30,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#E9B84A',
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 8,
    paddingHorizontal: 7,
  },
  editIcon: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.ink,
  },
  editText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  deleteButton: {
    height: 30,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FBE8EA',
    borderWidth: 1.5,
    borderColor: COLORS.danger,
    borderRadius: 8,
    paddingHorizontal: 7,
  },
  buttonPressed: {
    opacity: 0.75,
  },
  buttonDisabled: {
    opacity: 0.55,
  },
  deleteText: {
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: COLORS.danger,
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
    gap: 7,
  },
  reactionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 10,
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
    gap: 4,
    height: 34,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 10,
  },
  commentToggleButtonActive: {
    backgroundColor: '#FAF0C8',
  },
  commentToggleEmoji: {
    fontSize: 14,
  },
  commentToggleCount: {
    fontFamily: FONTS.monoBold,
    fontSize: 12,
    color: COLORS.ink,
  },
  stickyNoteBox: {
    marginTop: 10,
    backgroundColor: '#FDF6DC',
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 11,
    paddingHorizontal: 10,
    paddingVertical: 9,
    gap: 8,
  },
  viewAllCommentsButton: {
    alignSelf: 'flex-start',
    paddingVertical: 1,
  },
  viewAllCommentsText: {
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: COLORS.secondary,
    textDecorationLine: 'underline',
  },
  commentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  commentContentWrap: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  commentMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  commentAuthorName: {
    flexShrink: 1,
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: COLORS.ink,
  },
  commentTimeText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    color: COLORS.inkMuted,
  },
  commentText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.ink,
  },
  commentDeleteButton: {
    width: 22,
    height: 22,
    borderRadius: 6,
    backgroundColor: '#FBE8EA',
    borderWidth: 1.5,
    borderColor: COLORS.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  commentDeleteText: {
    fontFamily: FONTS.monoBold,
    fontSize: 13,
    lineHeight: 15,
    color: COLORS.danger,
  },
  commentComposerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingTop: 2,
  },
  commentInput: {
    flex: 1,
    minHeight: 36,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontFamily: FONTS.mono,
    fontSize: 12,
    color: COLORS.ink,
  },
  commentSendButton: {
    height: 36,
    minWidth: 60,
    backgroundColor: '#E9B84A',
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 9,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  commentSendText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  pickerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(45, 42, 46, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  pickerWrapper: {
    width: '100%',
    maxWidth: 360,
    position: 'relative',
    paddingRight: 4,
    paddingBottom: 4,
  },
  pickerShadow: {
    position: 'absolute',
    top: 4,
    left: 4,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.ink,
    borderRadius: 16,
  },
  pickerCard: {
    backgroundColor: COLORS.background,
    borderWidth: 3,
    borderColor: COLORS.ink,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 12,
  },
  pickerHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pickerTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 15,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  pickerCloseButton: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerCloseText: {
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
});
