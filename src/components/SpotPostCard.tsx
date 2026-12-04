import * as Haptics from 'expo-haptics';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import { SymbolView } from 'expo-symbols';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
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
import { COLORS, FONTS } from '@/constants/theme';
import { useAlert } from '@/context/AlertContext';

export const REACTION_EMOJIS = ['🪙', '🔥', '🤤'] as const;
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

export interface SpotReaction {
  id: string;
  user_id: string;
  emoji: string;
}

export interface SpotProfile {
  username: string | null;
  avatar_color: string | null;
  avatar_url?: string | null;
}

export interface SpotItem {
  id: string;
  party_id: string;
  user_id: string;
  place_name: string;
  caption: string | null;
  photo_url: string;
  latitude: number | null;
  longitude: number | null;
  area_name: string | null;
  created_at: string;
  profiles: SpotProfile | SpotProfile[] | null;
  spot_reactions: SpotReaction[] | null;
}

export interface SpotPostCardProps {
  spot: SpotItem;
  currentUserId: string;
  onToggleReaction: (spotId: string, emoji: ReactionEmoji) => void;
  onEdit: (spot: SpotItem) => void;
  onDelete: (spot: SpotItem) => void;
  deleting?: boolean;
}

const REACTION_ACTIVE_BG: Record<ReactionEmoji, string> = {
  '🪙': COLORS.gold,
  '🔥': '#F9D8CF',
  '🤤': '#DCE9E2',
};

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

function getSpotAuthor(spot: SpotItem): SpotProfile | null {
  if (!spot.profiles) return null;
  return Array.isArray(spot.profiles) ? (spot.profiles[0] ?? null) : spot.profiles;
}

interface ReactionPillProps {
  emoji: ReactionEmoji;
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
          active && { backgroundColor: REACTION_ACTIVE_BG[emoji] },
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
 * downloadable Polaroid frame, owner edit/delete controls, and reaction pills.
 */
export function SpotPostCard({
  spot,
  currentUserId,
  onToggleReaction,
  onEdit,
  onDelete,
  deleting = false,
}: SpotPostCardProps) {
  const { showAlert } = useAlert();
  const polaroidShotRef = useRef<ViewShotRef | null>(null);
  const [savingPolaroid, setSavingPolaroid] = useState(false);

  const author = getSpotAuthor(spot);
  const authorName = author?.username?.trim() || 'Penjelajah';
  const avatarColor = author?.avatar_color || COLORS.primary;
  const isOwner = spot.user_id === currentUserId;
  const reactions = spot.spot_reactions ?? [];
  const relativeTime = formatRelativeTime(spot.created_at);
  const polaroidDate = formatPolaroidDate(spot.created_at);
  const trimmedCaption = spot.caption?.trim() ?? '';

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
              {spot.area_name ? (
                <Text style={styles.areaName} numberOfLines={1}>
                  📍 {spot.area_name}
                </Text>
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
        {REACTION_EMOJIS.map((emoji) => {
          const matching = reactions.filter((r) => r.emoji === emoji);
          const hasReacted = matching.some((r) => r.user_id === currentUserId);

          return (
            <ReactionPill
              key={emoji}
              emoji={emoji}
              count={matching.length}
              active={hasReacted}
              onPress={() => onToggleReaction(spot.id, emoji)}
            />
          );
        })}
      </View>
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
    gap: 3,
  },
  placeName: {
    fontFamily: FONTS.pixelBold,
    fontSize: 15,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  areaName: {
    fontFamily: FONTS.monoBold,
    fontSize: 12,
    color: COLORS.secondary,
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
    gap: 8,
    marginTop: 8,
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
});
