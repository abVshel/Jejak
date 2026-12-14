import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FilteredSpotImage } from '@/components/FilteredSpotImage';
import { PartyRecapModal } from '@/components/PartyRecapModal';
import { RetroButton } from '@/components/RetroButton';
import { formatPolaroidDate } from '@/components/SpotPostCard';
import { COLORS, FONTS } from '@/constants/theme';
import { useAlert } from '@/context/AlertContext';
import { useAuth } from '@/context/AuthContext';
import {
  fetchUserGalleryShelfItems,
  removeSpotFromGalleryShelf,
  type GalleryShelfSpot,
} from '@/lib/galleryShelf';
import { useMinuteTick } from '@/lib/time';
import {
  formatCapsuleUnlockSchedule,
  isSpotLocked,
  resolveSpotUnlockAt,
} from '@/lib/timeCapsule';

type GalleryFilterMode = 'all' | 'own' | 'tagged';

const WALL_BG = '#FAF6EE';
const INK_BORDER = '#2C2520';
const WOOD_TOP = '#8C6239';
const WOOD_FRONT = '#6E4B2A';
const BRASS_GOLD = '#E8B84B';

export default function GalleryShelfScreen() {
  const router = useRouter();
  const { showAlert } = useAlert();
  const { user, activeParty, party } = useAuth();
  const nowMs = useMinuteTick();

  const [items, setItems] = useState<GalleryShelfSpot[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [filterMode, setFilterMode] = useState<GalleryFilterMode>('all');
  const [removingSpotId, setRemovingSpotId] = useState<string | null>(null);
  const [recapModalVisible, setRecapModalVisible] = useState(false);

  const userId = user?.id ?? null;
  const activePartyName = (activeParty ?? party)?.name ?? null;

  const loadGallery = useCallback(async () => {
    if (!userId) {
      setItems([]);
      setLoading(false);
      return;
    }

    const res = await fetchUserGalleryShelfItems(userId);
    setHasError(res.hasError);
    if (!res.hasError) {
      setItems(res.items);
    }
    setLoading(false);
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (!userId) {
        setItems([]);
        setLoading(false);
        return () => {
          active = false;
        };
      }

      void fetchUserGalleryShelfItems(userId).then((res) => {
        if (!active) return;
        setHasError(res.hasError);
        if (!res.hasError) {
          setItems(res.items);
        }
        setLoading(false);
      });

      return () => {
        active = false;
      };
    }, [userId])
  );

  const handleRefresh = async () => {
    if (refreshing || !userId) return;
    setRefreshing(true);
    try {
      await loadGallery();
    } finally {
      setRefreshing(false);
    }
  };

  const navigateBack = () => {
    void Haptics.selectionAsync().catch(() => {});
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  };

  const handleRequestRemoveFromShelf = (item: GalleryShelfSpot) => {
    if (!userId || removingSpotId) return;
    const unlockAt = resolveSpotUnlockAt(item.spot);
    const isLocked = isSpotLocked(unlockAt, nowMs);
    const titleLabel = isLocked
      ? 'Kapsul Waktu Rahasia'
      : item.spot.place_name;

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    showAlert({
      title: 'Lepas dari Galeri?',
      message: `Bingkai "${titleLabel}" akan dilepas dari galeri pribadimu (postingan di party tetap aman).`,
      buttons: [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Lepas',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setRemovingSpotId(item.spotId);
              try {
                const ok = await removeSpotFromGalleryShelf(
                  userId,
                  item.spotId
                );
                if (ok) {
                  setItems((prev) =>
                    prev.filter((entry) => entry.spotId !== item.spotId)
                  );
                  void Haptics.notificationAsync(
                    Haptics.NotificationFeedbackType.Success
                  ).catch(() => {});
                } else {
                  showAlert({
                    title: 'Gagal Melepas',
                    message: 'Coba lepas bingkai sekali lagi sebentar ya.',
                  });
                }
              } finally {
                setRemovingSpotId(null);
              }
            })();
          },
        },
      ],
    });
  };

  const taggedCount = useMemo(
    () => items.filter((item) => item.isFromTag).length,
    [items]
  );

  const filteredItems = useMemo(() => {
    if (filterMode === 'own') {
      return items.filter((item) => !item.isFromTag);
    }
    if (filterMode === 'tagged') {
      return items.filter((item) => item.isFromTag);
    }
    return items;
  }, [items, filterMode]);

  const shelfRows = useMemo(() => {
    const rows: GalleryShelfSpot[][] = [];
    for (let i = 0; i < filteredItems.length; i += 2) {
      rows.push(filteredItems.slice(i, i + 2));
    }
    return rows;
  }, [filteredItems]);

  const renderPolaroidSlot = (item: GalleryShelfSpot) => {
    const unlockAt = resolveSpotUnlockAt(item.spot);
    const isLocked = isSpotLocked(unlockAt, nowMs);
    const dateLabel = formatPolaroidDate(item.spot.created_at);
    const isRemoving = removingSpotId === item.spotId;

    return (
      <View key={item.galleryItemId} style={styles.shelfSlot}>
        {/* Brass hanger nail/pin */}
        <View pointerEvents="none" style={styles.brassPinHead}>
          <View style={styles.brassPinInner} />
        </View>

        <View style={styles.polaroidFrameOuter}>
          <Pressable
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {});
              router.push({
                pathname: '/spot/[id]',
                params: { id: item.spotId },
              });
            }}
            accessibilityRole="button"
            accessibilityLabel={
              isLocked
                ? 'Buka Kapsul Waktu Rahasia dari galeri'
                : `Buka detail ${item.spot.place_name} dari galeri`
            }
            style={({ pressed }) => [
              styles.polaroidCard,
              pressed && styles.pressedFade,
            ]}
          >
            <Pressable
              onPress={(event) => {
                event.stopPropagation();
                handleRequestRemoveFromShelf(item);
              }}
              disabled={isRemoving}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={`Lepas ${isLocked ? 'Kapsul Waktu' : item.spot.place_name} dari galeri`}
              style={({ pressed }) => [
                styles.unpinButton,
                pressed && styles.pressedFade,
                isRemoving && styles.disabledFade,
              ]}
            >
              {isRemoving ? (
                <ActivityIndicator size="small" color={INK_BORDER} />
              ) : (
                <Text style={styles.unpinText}>✕</Text>
              )}
            </Pressable>

            {isLocked && unlockAt ? (
              <View style={styles.sealedPhotoBox}>
                <View style={styles.sealedInnerDashed}>
                  <Text style={styles.sealedIcon}>⏳</Text>
                  <Text style={styles.sealedLabel}>TERSEGEL</Text>
                </View>
              </View>
            ) : (
              <View style={styles.photoBox}>
                <FilteredSpotImage
                  uri={item.spot.photo_url}
                  style={styles.photoImage}
                  contentFit="cover"
                  transition={180}
                />
              </View>
            )}

            <View style={styles.polaroidChin}>
              <Text style={styles.spotTitle} numberOfLines={1}>
                {isLocked ? 'Kapsul Waktu Rahasia' : item.spot.place_name}
              </Text>

              <Text style={styles.spotSubtitle} numberOfLines={1}>
                {isLocked && unlockAt
                  ? formatCapsuleUnlockSchedule(unlockAt, nowMs)
                  : dateLabel}
              </Text>

              {item.isFromTag && item.taggedByUsername ? (
                <View style={styles.tagSourcePill}>
                  <Text style={styles.tagSourceText} numberOfLines={1}>
                    Fotbar • dari @{item.taggedByUsername}
                  </Text>
                </View>
              ) : null}
            </View>
          </Pressable>
        </View>

        {/* Brass easel/photo holder sitting directly on wooden shelf */}
        <View pointerEvents="none" style={styles.brassHolderBase}>
          <View style={styles.brassHolderProngLeft} />
          <View style={styles.brassHolderBar} />
          <View style={styles.brassHolderProngRight} />
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView
      edges={['top', 'bottom', 'left', 'right']}
      style={styles.safeArea}
    >
      <View style={styles.topBar}>
        <Pressable
          onPress={navigateBack}
          accessibilityRole="button"
          accessibilityLabel="Kembali"
          style={({ pressed }) => [
            styles.backButton,
            pressed && styles.pressedFade,
          ]}
        >
          <Ionicons name="arrow-back" size={20} color={INK_BORDER} />
        </Pressable>

        <View style={styles.topTitleGroup}>
          <Text style={styles.eyebrow} numberOfLines={1}>
            GALERI PRIBADI • {items.length} BINGKAI
          </Text>
          <Text style={styles.screenTitle}>GALERI</Text>
        </View>

        <Pressable
          onPress={() => {
            void Haptics.selectionAsync().catch(() => {});
            setRecapModalVisible(true);
          }}
          accessibilityRole="button"
          accessibilityLabel="Buat rekap trip"
          style={({ pressed }) => [
            styles.recapHeaderButton,
            pressed && styles.pressedFade,
          ]}
        >
          <Ionicons name="newspaper-outline" size={14} color={INK_BORDER} />
          <Text style={styles.recapHeaderButtonText} numberOfLines={1}>
            BUAT REKAP TRIP
          </Text>
        </Pressable>
      </View>

      <View style={styles.filterRow}>
        {(
          [
            { id: 'all', label: `SEMUA (${items.length})` },
            { id: 'own', label: `JEPRETANKU (${items.length - taggedCount})` },
            { id: 'tagged', label: `TAG (${taggedCount})` },
          ] as const
        ).map((tab) => {
          const isActive = filterMode === tab.id;
          return (
            <Pressable
              key={tab.id}
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {});
                setFilterMode(tab.id);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Filter ${tab.label}`}
              style={({ pressed }) => [
                styles.filterChip,
                isActive && styles.filterChipActive,
                pressed && styles.pressedFade,
              ]}
            >
              <Text
                style={[
                  styles.filterChipText,
                  isActive && styles.filterChipTextActive,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.centerStateText}>Memuat galeri kenangan...</Text>
        </View>
      ) : hasError ? (
        <View style={styles.centerState}>
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>KONEKSI TERGANGGU</Text>
            <Text style={styles.emptyBody}>
              Gagal memuat koleksi foto di Galeri. Coba muat ulang ya.
            </Text>
            <RetroButton
              title="MUAT ULANG"
              onPress={() => void handleRefresh()}
              size="sm"
              variant="gold"
            />
          </View>
        </View>
      ) : shelfRows.length === 0 ? (
        <View style={styles.centerState}>
          <View style={styles.emptyCard}>
            <Text style={styles.emptyIcon}>🪵📸</Text>
            <Text style={styles.emptyTitle}>
              {items.length === 0
                ? 'GALERI MASIH KOSONG'
                : 'BELUM ADA BINGKAI DI KATEGORI INI'}
            </Text>
            <Text style={styles.emptyBody}>
              {items.length === 0
                ? 'Jepret momen baru atau simpan foto teman satu party lewat halaman detail spot!'
                : 'Pilih tab SEMUA untuk melihat seluruh foto di galerimu.'}
            </Text>
            {items.length === 0 ? (
              <RetroButton
                title="JEPRET SEKARANG"
                onPress={() => router.replace('/(tabs)/capture')}
                size="sm"
                variant="primary"
              />
            ) : (
              <RetroButton
                title="LIHAT SEMUA"
                onPress={() => setFilterMode('all')}
                size="sm"
                variant="gold"
              />
            )}
          </View>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.wallScrollContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void handleRefresh()}
              tintColor={COLORS.primary}
              colors={[COLORS.primary]}
            />
          }
        >
          {shelfRows.map((rowItems, rowIndex) => (
            <View key={`shelf-row-${rowIndex}`} style={styles.shelfUnit}>
              <View style={styles.shelfStageRow}>
                {rowItems.map((entry) => renderPolaroidSlot(entry))}
                {rowItems.length === 1 ? <View style={styles.shelfSlot} /> : null}
              </View>

              {/* Retro wooden shelf plank with highlight edge & bottom wall shadow */}
              <View style={styles.woodenShelfWrap}>
                <View style={styles.woodenShelfShadow} />
                <View style={styles.woodenShelfBoard}>
                  <View style={styles.woodenShelfTopHighlight} />
                  <View style={styles.woodenShelfFrontLip} />
                </View>
              </View>
            </View>
          ))}
        </ScrollView>
      )}

      <PartyRecapModal
        visible={recapModalVisible}
        items={items}
        partyName={activePartyName}
        onClose={() => setRecapModalVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: WALL_BG,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 2,
    borderBottomColor: '#E5DDD0',
    backgroundColor: WALL_BG,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#FFFDF9',
    borderWidth: 2,
    borderColor: INK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitleGroup: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  eyebrow: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9,
    letterSpacing: 1.1,
    color: COLORS.primary,
    includeFontPadding: false,
  },
  screenTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 17,
    color: INK_BORDER,
    includeFontPadding: false,
  },
  recapHeaderButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: BRASS_GOLD,
    borderWidth: 2,
    borderColor: INK_BORDER,
    borderRadius: 9,
    paddingHorizontal: 9,
    paddingVertical: 7,
    flexShrink: 0,
  },
  recapHeaderButtonText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9,
    color: INK_BORDER,
    includeFontPadding: false,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: WALL_BG,
  },
  filterChip: {
    flex: 1,
    backgroundColor: '#FFFDF9',
    borderWidth: 2,
    borderColor: INK_BORDER,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterChipActive: {
    backgroundColor: BRASS_GOLD,
  },
  filterChipText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9,
    color: COLORS.inkMuted,
    includeFontPadding: false,
  },
  filterChipTextActive: {
    color: INK_BORDER,
  },
  wallScrollContent: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 32,
    gap: 24,
  },
  shelfUnit: {
    gap: 0,
  },
  shelfStageRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 12,
    paddingHorizontal: 6,
  },
  shelfSlot: {
    flex: 1,
    alignItems: 'center',
  },
  brassPinHead: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: BRASS_GOLD,
    borderWidth: 2,
    borderColor: INK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: -5,
    zIndex: 4,
  },
  brassPinInner: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: INK_BORDER,
  },
  polaroidFrameOuter: {
    width: '100%',
    zIndex: 2,
  },
  polaroidCard: {
    position: 'relative',
    backgroundColor: '#FFFDF9',
    borderWidth: 2,
    borderColor: INK_BORDER,
    borderRadius: 8,
    padding: 7,
    paddingBottom: 9,
    gap: 7,
  },
  unpinButton: {
    position: 'absolute',
    top: 10,
    right: 10,
    zIndex: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(250, 246, 238, 0.92)',
    borderWidth: 1.5,
    borderColor: INK_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unpinText: {
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    lineHeight: 13,
    color: INK_BORDER,
  },
  photoBox: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: INK_BORDER,
    overflow: 'hidden',
    backgroundColor: COLORS.surfaceMuted,
  },
  photoImage: {
    width: '100%',
    height: '100%',
  },
  sealedPhotoBox: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: INK_BORDER,
    backgroundColor: '#1E1815',
    padding: 6,
  },
  sealedInnerDashed: {
    flex: 1,
    borderRadius: 3,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(232, 184, 75, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  sealedIcon: {
    fontSize: 26,
  },
  sealedLabel: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9,
    color: BRASS_GOLD,
    includeFontPadding: false,
  },
  polaroidChin: {
    gap: 3,
    paddingHorizontal: 1,
  },
  spotTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10.5,
    color: INK_BORDER,
    includeFontPadding: false,
  },
  spotSubtitle: {
    fontFamily: FONTS.mono,
    fontSize: 9.5,
    color: COLORS.inkMuted,
  },
  tagSourcePill: {
    marginTop: 2,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    backgroundColor: '#FAF0C8',
    borderWidth: 1.2,
    borderColor: INK_BORDER,
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  tagSourceText: {
    fontFamily: FONTS.monoBold,
    fontSize: 8.5,
    color: INK_BORDER,
  },
  brassHolderBase: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
    marginTop: -2,
    zIndex: 3,
  },
  brassHolderProngLeft: {
    width: 7,
    height: 9,
    backgroundColor: BRASS_GOLD,
    borderWidth: 1.5,
    borderColor: INK_BORDER,
    borderTopLeftRadius: 3,
    marginRight: -1.5,
  },
  brassHolderBar: {
    width: 56,
    height: 6,
    backgroundColor: BRASS_GOLD,
    borderWidth: 1.5,
    borderColor: INK_BORDER,
  },
  brassHolderProngRight: {
    width: 7,
    height: 9,
    backgroundColor: BRASS_GOLD,
    borderWidth: 1.5,
    borderColor: INK_BORDER,
    borderTopRightRadius: 3,
    marginLeft: -1.5,
  },
  woodenShelfWrap: {
    width: '100%',
    position: 'relative',
    paddingBottom: 5,
  },
  woodenShelfShadow: {
    position: 'absolute',
    left: 4,
    right: 0,
    bottom: 0,
    top: 5,
    backgroundColor: INK_BORDER,
    borderRadius: 6,
  },
  woodenShelfBoard: {
    borderWidth: 2,
    borderColor: INK_BORDER,
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: WOOD_TOP,
  },
  woodenShelfTopHighlight: {
    height: 5,
    backgroundColor: 'rgba(250, 246, 238, 0.24)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(44, 37, 32, 0.25)',
  },
  woodenShelfFrontLip: {
    height: 9,
    backgroundColor: WOOD_FRONT,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
    gap: 12,
  },
  centerStateText: {
    fontFamily: FONTS.mono,
    fontSize: 13,
    color: COLORS.inkMuted,
  },
  emptyCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: '#FFFDF9',
    borderWidth: 2,
    borderColor: INK_BORDER,
    borderRadius: 14,
    padding: 18,
    alignItems: 'center',
    gap: 10,
  },
  emptyIcon: {
    fontSize: 30,
  },
  emptyTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 13,
    color: INK_BORDER,
    textAlign: 'center',
    includeFontPadding: false,
  },
  emptyBody: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkMuted,
    textAlign: 'center',
  },
  pressedFade: {
    opacity: 0.78,
  },
  disabledFade: {
    opacity: 0.55,
  },
});
