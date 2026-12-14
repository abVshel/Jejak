import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useAnimatedValue,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ViewShot, { type ViewShotRef } from 'react-native-view-shot';

import { FilteredSpotImage } from '@/components/FilteredSpotImage';
import { RetroButton } from '@/components/RetroButton';
import { formatPolaroidDate } from '@/components/SpotPostCard';
import { COLORS, FONTS } from '@/constants/theme';
import { type AlertContextValue, useAlert } from '@/context/AlertContext';
import { type GalleryShelfSpot } from '@/lib/galleryShelf';
import {
  calculateSequentialRouteDistanceKm,
  formatDistanceKm,
  hasValidCoordinates,
} from '@/lib/geo';
import {
  saveViewShotToGallery,
  shareViewShotPolaroid,
} from '@/lib/polaroidSave';
import { useMinuteTick } from '@/lib/time';
import { isSpotLocked, resolveSpotUnlockAt } from '@/lib/timeCapsule';

export type RecapPeriodPreset = 'today' | 'week' | 'month';

const RECAP_PERIOD_OPTIONS: readonly {
  id: RecapPeriodPreset;
  label: string;
  zineTag: string;
}[] = [
  { id: 'today', label: 'Hari Ini', zineTag: 'EDISI HARI INI' },
  { id: 'week', label: '7 Hari Terakhir', zineTag: 'EDISI 7 HARI' },
  { id: 'month', label: 'Bulan Ini', zineTag: 'EDISI BULAN INI' },
];

const ZINE_CARD_WIDTH = 324;
const ZINE_CARD_HEIGHT = 576; // 9:16 vertical travel zine canvas
const DEFAULT_RECAP_TITLE = 'JURNAL AKHIR PEKAN';

export interface PartyRecapModalProps {
  visible: boolean;
  items: readonly GalleryShelfSpot[];
  partyName?: string | null;
  onClose: () => void;
}

function isSpotWithinPeriod(
  createdAtIso: string,
  period: RecapPeriodPreset,
  nowMs: number
): boolean {
  const createdMs = new Date(createdAtIso).getTime();
  if (!Number.isFinite(createdMs)) return false;

  const nowDate = new Date(nowMs);
  const createdDate = new Date(createdMs);

  if (period === 'today') {
    const startOfDay = new Date(
      nowDate.getFullYear(),
      nowDate.getMonth(),
      nowDate.getDate()
    ).getTime();
    return createdMs >= startOfDay;
  }

  if (period === 'week') {
    const sevenDaysAgo = nowMs - 7 * 24 * 60 * 60 * 1000;
    return createdMs >= sevenDaysAgo;
  }

  return (
    createdDate.getFullYear() === nowDate.getFullYear() &&
    createdDate.getMonth() === nowDate.getMonth()
  );
}

function selectCollageSpots(
  entries: readonly GalleryShelfSpot[]
): GalleryShelfSpot[] {
  if (entries.length <= 4) {
    return [...entries];
  }
  const indices = [
    0,
    Math.floor((entries.length - 1) / 3),
    Math.floor(((entries.length - 1) * 2) / 3),
    entries.length - 1,
  ];
  const uniqueIndices = Array.from(new Set(indices));
  return uniqueIndices.map((idx) => entries[idx]);
}

function formatZineMonthStamp(nowMs: number): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      month: 'short',
      year: 'numeric',
    })
      .format(new Date(nowMs))
      .toUpperCase();
  } catch {
    return 'JEJAK ARCHIVE';
  }
}

export function PartyRecapModal({
  visible,
  items,
  partyName,
  onClose,
}: PartyRecapModalProps) {
  const { showAlert } = useAlert();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const nowMs = useMinuteTick();

  const zineShotRef = useRef<ViewShotRef | null>(null);
  const modalScale = useAnimatedValue(0.92);

  const [period, setPeriod] = useState<RecapPeriodPreset>('week');
  const [recapTitle, setRecapTitle] = useState(DEFAULT_RECAP_TITLE);
  const [exportAction, setExportAction] = useState<'idle' | 'save' | 'share'>(
    'idle'
  );
  const saving = exportAction !== 'idle';

  useEffect(() => {
    if (!visible) return;
    modalScale.setValue(0.92);
    Animated.spring(modalScale, {
      toValue: 1,
      useNativeDriver: Platform.OS !== 'web',
      speed: 24,
      bounciness: 10,
    }).start();
  }, [visible, modalScale]);

  const recapSummary = useMemo(() => {
    const seenSpotIds = new Set<string>();
    const unlockedInPeriod: GalleryShelfSpot[] = [];

    for (const entry of items) {
      if (seenSpotIds.has(entry.spotId)) continue;
      seenSpotIds.add(entry.spotId);

      const unlockAt = resolveSpotUnlockAt(entry.spot);
      if (isSpotLocked(unlockAt, nowMs)) continue;
      if (!isSpotWithinPeriod(entry.spot.created_at, period, nowMs)) continue;

      unlockedInPeriod.push(entry);
    }

    const chronological = [...unlockedInPeriod].sort(
      (a, b) =>
        new Date(a.spot.created_at).getTime() -
        new Date(b.spot.created_at).getTime()
    );

    const uniquePlaceSet = new Set<string>();
    const routeCoords: { latitude: number; longitude: number }[] = [];
    const memberSet = new Set<string>();

    for (const entry of chronological) {
      const cleanPlace = entry.spot.place_name.trim().toLowerCase();
      if (cleanPlace) {
        uniquePlaceSet.add(cleanPlace);
      }

      if (
        hasValidCoordinates(entry.spot.latitude, entry.spot.longitude) &&
        typeof entry.spot.latitude === 'number' &&
        typeof entry.spot.longitude === 'number'
      ) {
        routeCoords.push({
          latitude: entry.spot.latitude,
          longitude: entry.spot.longitude,
        });
      }

      const author = entry.spot.authorUsername?.trim();
      if (author) {
        memberSet.add(author);
      }
      for (const tagged of entry.taggedUsernames ?? []) {
        const cleanTagged = tagged.trim();
        if (cleanTagged) {
          memberSet.add(cleanTagged);
        }
      }
    }

    const distanceKm = calculateSequentialRouteDistanceKm(routeCoords);
    const collageEntries = selectCollageSpots(chronological);

    return {
      totalSpots: chronological.length,
      uniqueLocations: uniquePlaceSet.size,
      distanceKm,
      members: Array.from(memberSet),
      collageEntries,
    };
  }, [items, period, nowMs]);

  const activePeriodMeta =
    RECAP_PERIOD_OPTIONS.find((opt) => opt.id === period) ??
    RECAP_PERIOD_OPTIONS[1];
  const resolvedPartyName = (partyName?.trim() || 'Party Jejak').toUpperCase();
  const displayHeadline =
    recapTitle.trim().toUpperCase() || DEFAULT_RECAP_TITLE;
  const membersDisplayText = useMemo(() => {
    if (recapSummary.members.length === 0) return 'Penjelajah Jejak';
    if (recapSummary.members.length <= 4) {
      return recapSummary.members.join(', ');
    }
    return `${recapSummary.members.slice(0, 3).join(', ')} +${recapSummary.members.length - 3} lainnya`;
  }, [recapSummary.members]);

  const modalMaxWidth = Math.min(410, Math.max(300, windowWidth - 24));
  const modalMaxHeight = Math.max(460, windowHeight - insets.top - insets.bottom - 24);
  const previewMaxWidth = modalMaxWidth - 40;
  const previewMaxHeight = Math.max(200, Math.min(350, modalMaxHeight * 0.48));
  const previewScale = Math.min(
    1,
    previewMaxWidth / ZINE_CARD_WIDTH,
    previewMaxHeight / ZINE_CARD_HEIGHT
  );
  const scaledWidth = Math.round(ZINE_CARD_WIDTH * previewScale);
  const scaledHeight = Math.round(ZINE_CARD_HEIGHT * previewScale);

  const handleRequestClose = () => {
    if (saving) return;
    void Haptics.selectionAsync().catch(() => {});
    onClose();
  };

  const handleSaveRecap = async () => {
    if (saving || recapSummary.totalSpots === 0) return;
    setExportAction('save');

    let alertQueued = false;
    const handleModalAlert: AlertContextValue['showAlert'] = (options) => {
      alertQueued = true;
      onClose();
      setTimeout(() => {
        showAlert(options);
      }, 180);
    };

    try {
      await saveViewShotToGallery(zineShotRef, displayHeadline, handleModalAlert);
      if (!alertQueued) {
        onClose();
      }
    } finally {
      setExportAction('idle');
    }
  };

  const handleShareRecap = async () => {
    if (saving || recapSummary.totalSpots === 0) return;
    setExportAction('share');

    let alertQueued = false;
    const handleModalAlert: AlertContextValue['showAlert'] = (options) => {
      alertQueued = true;
      onClose();
      setTimeout(() => {
        showAlert(options);
      }, 180);
    };

    try {
      await shareViewShotPolaroid(
        zineShotRef,
        displayHeadline,
        handleModalAlert
      );
      if (!alertQueued) {
        onClose();
      }
    } finally {
      setExportAction('idle');
    }
  };

  const collageCount = recapSummary.collageEntries.length;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={handleRequestClose}
    >
      <KeyboardAvoidingView
        style={[
          styles.backdrop,
          {
            paddingTop: Math.max(12, insets.top + 6),
            paddingBottom: Math.max(14, insets.bottom + 8),
          },
        ]}
        behavior="padding"
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          disabled={saving}
          onPress={handleRequestClose}
        />

        <Animated.View
          style={[
            styles.modalWrapper,
            {
              maxWidth: modalMaxWidth,
              maxHeight: modalMaxHeight,
              transform: [{ scale: modalScale }],
            },
          ]}
        >
          <View pointerEvents="none" style={styles.modalShadow} />
          <View style={styles.modalCard}>
            <View style={styles.headerRow}>
              <View style={styles.headerTitleGroup}>
                <Text style={styles.eyebrow}>ZINE PETUALANGAN</Text>
                <Text style={styles.modalTitle}>REKAP TRIP PARTY</Text>
              </View>

              <Pressable
                onPress={handleRequestClose}
                disabled={saving}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Tutup rekap trip"
                style={({ pressed }) => [
                  styles.closeButton,
                  pressed && !saving && styles.pressedFade,
                ]}
              >
                <Text style={styles.closeText}>✕</Text>
              </Pressable>
            </View>

            <View style={styles.previewStage}>
              {recapSummary.totalSpots === 0 ? (
                <View style={styles.emptyPreviewBox}>
                  <Text style={styles.emptyPreviewEmoji}>🗞️📷</Text>
                  <Text style={styles.emptyPreviewTitle}>
                    BELUM ADA JEJAK DI PERIODE INI
                  </Text>
                  <Text style={styles.emptyPreviewBody}>
                    Pilih rentang waktu lain atau abadikan spot baru (selain
                    kapsul waktu terkunci) untuk menyusun kolase Zine.
                  </Text>
                </View>
              ) : (
                <View
                  style={[
                    styles.scaledSlot,
                    { width: scaledWidth, height: scaledHeight },
                  ]}
                >
                  <View style={{ transform: [{ scale: previewScale }] }}>
                    <ViewShot
                      ref={zineShotRef}
                      options={{ format: 'jpg', quality: 0.94, result: 'tmpfile' }}
                      style={styles.zineCanvas}
                    >
                      <View collapsable={false} style={styles.zineInner}>
                        {/* Newspaper Zine Masthead */}
                        <View style={styles.zineMasthead}>
                          <View style={styles.zineTopRuleRow}>
                            <View style={styles.zineIssueBadge}>
                              <Text style={styles.zineIssueBadgeText}>
                                {activePeriodMeta.zineTag}
                              </Text>
                            </View>
                            <Text style={styles.zinePartyTag} numberOfLines={1}>
                              {resolvedPartyName}
                            </Text>
                          </View>

                          <View style={styles.zineTitleDivider} />

                          <Text
                            style={styles.zineHeadline}
                            numberOfLines={2}
                            adjustsFontSizeToFit
                            minimumFontScale={0.78}
                          >
                            {displayHeadline}
                          </Text>

                          <View style={styles.zineHeadlineSubBar}>
                            <View style={styles.zineAccentStripeTerracotta} />
                            <View style={styles.zineAccentStripeGold} />
                          </View>
                        </View>

                        {/* Trip Metrics Strip */}
                        <View style={styles.zineStatsStrip}>
                          <View
                            style={[
                              styles.zineStatCell,
                              { backgroundColor: '#F9E5DF' },
                            ]}
                          >
                            <Text style={styles.zineStatValue}>
                              {recapSummary.totalSpots}
                            </Text>
                            <Text style={styles.zineStatLabel}>SPOT</Text>
                          </View>
                          <View
                            style={[
                              styles.zineStatCell,
                              { backgroundColor: '#E2EFE7' },
                            ]}
                          >
                            <Text style={styles.zineStatValue}>
                              {recapSummary.uniqueLocations}
                            </Text>
                            <Text style={styles.zineStatLabel}>LOKASI</Text>
                          </View>
                          <View
                            style={[
                              styles.zineStatCell,
                              { backgroundColor: '#FBF0D1' },
                            ]}
                          >
                            <Text style={styles.zineStatValue}>
                              {formatDistanceKm(recapSummary.distanceKm)}
                            </Text>
                            <Text style={styles.zineStatLabel}>JARAK</Text>
                          </View>
                        </View>

                        {/* 1-4 Polaroid Collage Stage */}
                        <View style={styles.zineCollageStage}>
                          {collageCount === 1 ? (
                            <View
                              style={[
                                styles.zinePolaroidFrame,
                                styles.zinePolaroidSingle,
                                { transform: [{ rotate: '-1deg' }] },
                              ]}
                            >
                              <View style={styles.zineTapePin} />
                              <View style={styles.zineSinglePhotoBox}>
                                <FilteredSpotImage
                                  uri={recapSummary.collageEntries[0].spot.photo_url}
                                  style={styles.zinePhotoImage}
                                  contentFit="cover"
                                />
                              </View>
                              <Text
                                style={styles.zinePolaroidLabel}
                                numberOfLines={1}
                              >
                                {recapSummary.collageEntries[0].spot.place_name}
                              </Text>
                              <Text style={styles.zinePolaroidDate}>
                                {formatPolaroidDate(
                                  recapSummary.collageEntries[0].spot.created_at
                                )}
                              </Text>
                            </View>
                          ) : (
                            <View style={styles.zineCollageGrid}>
                              {recapSummary.collageEntries.map((entry, idx) => {
                                const isThreeAndLast =
                                  collageCount === 3 && idx === 2;
                                const tiltDeg =
                                  idx % 2 === 0 ? '-1.5deg' : '1.5deg';

                                return (
                                  <View
                                    key={entry.spotId}
                                    style={[
                                      styles.zinePolaroidFrame,
                                      isThreeAndLast
                                        ? styles.zinePolaroidWide
                                        : styles.zinePolaroidHalf,
                                      { transform: [{ rotate: tiltDeg }] },
                                    ]}
                                  >
                                    <View
                                      style={[
                                        styles.zineGridPhotoBox,
                                        isThreeAndLast && styles.zineWidePhotoBox,
                                      ]}
                                    >
                                      <FilteredSpotImage
                                        uri={entry.spot.photo_url}
                                        style={styles.zinePhotoImage}
                                        contentFit="cover"
                                      />
                                    </View>
                                    <Text
                                      style={styles.zinePolaroidLabel}
                                      numberOfLines={1}
                                    >
                                      {entry.spot.place_name}
                                    </Text>
                                    <Text style={styles.zinePolaroidDate}>
                                      {formatPolaroidDate(entry.spot.created_at)}
                                    </Text>
                                  </View>
                                );
                              })}
                            </View>
                          )}
                        </View>

                        {/* Zine Editorial Footer */}
                        <View style={styles.zineFooter}>
                          <Text style={styles.zineCrewLine} numberOfLines={1}>
                            KRU: {membersDisplayText}
                          </Text>
                          <View style={styles.zineFooterBottomRow}>
                            <Text style={styles.zineWatermark}>
                              JEJAK • JURNAL PETUALANGAN
                            </Text>
                            <Text style={styles.zineDateIssue}>
                              {formatZineMonthStamp(nowMs)}
                            </Text>
                          </View>
                        </View>
                      </View>
                    </ViewShot>
                  </View>
                </View>
              )}
            </View>

            <ScrollView
              style={styles.controlsScroll}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.controlsContent}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.controlSection}>
                <Text style={styles.sectionLabel}>RENTANG WAKTU</Text>
                <View style={styles.periodRow}>
                  {RECAP_PERIOD_OPTIONS.map((option) => {
                    const active = option.id === period;
                    return (
                      <Pressable
                        key={option.id}
                        onPress={() => {
                          void Haptics.selectionAsync().catch(() => {});
                          setPeriod(option.id);
                        }}
                        disabled={saving}
                        accessibilityRole="button"
                        accessibilityLabel={`Periode ${option.label}`}
                        style={({ pressed }) => [
                          styles.periodChip,
                          active && styles.periodChipActive,
                          pressed && !saving && styles.pressedFade,
                        ]}
                      >
                        <Text
                          style={[
                            styles.periodChipText,
                            active && styles.periodChipTextActive,
                          ]}
                          numberOfLines={1}
                        >
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.controlSection}>
                <Text style={styles.sectionLabel}>JUDUL REKAP ZINE</Text>
                <TextInput
                  value={recapTitle}
                  onChangeText={setRecapTitle}
                  placeholder={DEFAULT_RECAP_TITLE}
                  placeholderTextColor={COLORS.inkMuted}
                  maxLength={32}
                  editable={!saving}
                  style={styles.titleInput}
                />
              </View>
            </ScrollView>

            <View style={styles.actionsRow}>
              <RetroButton
                title={exportAction === 'save' ? 'MENYIMPAN...' : 'SIMPAN REKAP'}
                onPress={() => void handleSaveRecap()}
                loading={exportAction === 'save'}
                disabled={saving || recapSummary.totalSpots === 0}
                size="sm"
                variant="gold"
                style={styles.actionButton}
              />
              <RetroButton
                title={
                  exportAction === 'share' ? 'MENYIAPKAN...' : 'BAGIKAN REKAP'
                }
                onPress={() => void handleShareRecap()}
                loading={exportAction === 'share'}
                disabled={saving || recapSummary.totalSpots === 0}
                size="sm"
                variant="primary"
                style={styles.actionButton}
              />
            </View>
          </View>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(44, 37, 32, 0.62)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  modalWrapper: {
    width: '100%',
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
    backgroundColor: '#2C2520',
    borderRadius: 16,
  },
  modalCard: {
    backgroundColor: COLORS.background,
    borderWidth: 2.5,
    borderColor: '#2C2520',
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerTitleGroup: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  eyebrow: {
    fontFamily: FONTS.pixel,
    fontSize: 9,
    color: '#C85A48',
    letterSpacing: 1.1,
    includeFontPadding: false,
  },
  modalTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 14,
    color: '#2C2520',
    includeFontPadding: false,
  },
  closeButton: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: '#2C2520',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 11,
    color: '#2C2520',
    includeFontPadding: false,
  },
  pressedFade: {
    opacity: 0.78,
  },
  previewStage: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EAE1D1',
    borderWidth: 2,
    borderColor: '#2C2520',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  emptyPreviewBox: {
    paddingVertical: 26,
    paddingHorizontal: 14,
    alignItems: 'center',
    gap: 6,
  },
  emptyPreviewEmoji: {
    fontSize: 28,
  },
  emptyPreviewTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 11,
    color: '#2C2520',
    textAlign: 'center',
    includeFontPadding: false,
  },
  emptyPreviewBody: {
    fontFamily: FONTS.mono,
    fontSize: 11.5,
    lineHeight: 17,
    color: COLORS.inkMuted,
    textAlign: 'center',
  },
  scaledSlot: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  zineCanvas: {
    width: ZINE_CARD_WIDTH,
    height: ZINE_CARD_HEIGHT,
    backgroundColor: '#FAF6EE',
    borderWidth: 3,
    borderColor: '#2C2520',
    borderRadius: 14,
    padding: 14,
  },
  zineInner: {
    flex: 1,
    justifyContent: 'space-between',
    gap: 10,
  },
  zineMasthead: {
    gap: 6,
  },
  zineTopRuleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  zineIssueBadge: {
    backgroundColor: '#E8B84B',
    borderWidth: 1.5,
    borderColor: '#2C2520',
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  zineIssueBadgeText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 8,
    color: '#2C2520',
    includeFontPadding: false,
  },
  zinePartyTag: {
    flex: 1,
    textAlign: 'right',
    fontFamily: FONTS.monoBold,
    fontSize: 9.5,
    color: '#6E6A6F',
  },
  zineTitleDivider: {
    height: 2,
    backgroundColor: '#2C2520',
  },
  zineHeadline: {
    fontFamily: FONTS.pixelBold,
    fontSize: 18,
    lineHeight: 22,
    color: '#2C2520',
    textAlign: 'center',
    includeFontPadding: false,
  },
  zineHeadlineSubBar: {
    flexDirection: 'row',
    height: 4,
    gap: 4,
  },
  zineAccentStripeTerracotta: {
    flex: 2,
    backgroundColor: '#C85A48',
    borderRadius: 2,
  },
  zineAccentStripeGold: {
    flex: 1,
    backgroundColor: '#E8B84B',
    borderRadius: 2,
  },
  zineStatsStrip: {
    flexDirection: 'row',
    gap: 6,
  },
  zineStatCell: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: '#2C2520',
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 4,
    alignItems: 'center',
    gap: 2,
  },
  zineStatValue: {
    fontFamily: FONTS.pixelBold,
    fontSize: 12.5,
    color: '#2C2520',
    includeFontPadding: false,
  },
  zineStatLabel: {
    fontFamily: FONTS.pixel,
    fontSize: 7.5,
    color: '#2C2520',
    includeFontPadding: false,
  },
  zineCollageStage: {
    flex: 1,
    justifyContent: 'center',
  },
  zineCollageGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignContent: 'center',
    gap: 8,
  },
  zinePolaroidFrame: {
    backgroundColor: '#FFFDF8',
    borderWidth: 2,
    borderColor: '#2C2520',
    borderRadius: 7,
    padding: 6,
    paddingBottom: 7,
    gap: 4,
  },
  zinePolaroidSingle: {
    width: '86%',
    alignSelf: 'center',
    position: 'relative',
  },
  zineTapePin: {
    position: 'absolute',
    top: -6,
    alignSelf: 'center',
    width: 34,
    height: 11,
    backgroundColor: '#E8B84B',
    borderWidth: 1.5,
    borderColor: '#2C2520',
    zIndex: 3,
  },
  zinePolaroidHalf: {
    width: '48%',
  },
  zinePolaroidWide: {
    width: '100%',
  },
  zineSinglePhotoBox: {
    width: '100%',
    height: 214,
    borderWidth: 1.5,
    borderColor: '#2C2520',
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: COLORS.surfaceMuted,
  },
  zineGridPhotoBox: {
    width: '100%',
    height: 92,
    borderWidth: 1.5,
    borderColor: '#2C2520',
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: COLORS.surfaceMuted,
  },
  zineWidePhotoBox: {
    height: 102,
  },
  zinePhotoImage: {
    width: '100%',
    height: '100%',
  },
  zinePolaroidLabel: {
    fontFamily: FONTS.pixelBold,
    fontSize: 8.5,
    color: '#2C2520',
    includeFontPadding: false,
  },
  zinePolaroidDate: {
    fontFamily: FONTS.mono,
    fontSize: 7.5,
    color: '#6E6A6F',
  },
  zineFooter: {
    borderTopWidth: 2,
    borderTopColor: '#2C2520',
    paddingTop: 7,
    gap: 4,
  },
  zineCrewLine: {
    fontFamily: FONTS.monoBold,
    fontSize: 9,
    color: '#2C2520',
  },
  zineFooterBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  zineWatermark: {
    fontFamily: FONTS.pixelBold,
    fontSize: 7.5,
    color: '#C85A48',
    includeFontPadding: false,
  },
  zineDateIssue: {
    fontFamily: FONTS.mono,
    fontSize: 8,
    color: '#6E6A6F',
  },
  controlsScroll: {
    maxHeight: 155,
  },
  controlsContent: {
    gap: 9,
  },
  controlSection: {
    gap: 5,
  },
  sectionLabel: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9.5,
    color: '#2C2520',
    letterSpacing: 0.5,
    includeFontPadding: false,
  },
  periodRow: {
    flexDirection: 'row',
    gap: 6,
  },
  periodChip: {
    flex: 1,
    backgroundColor: '#FFFDF9',
    borderWidth: 2,
    borderColor: '#2C2520',
    borderRadius: 9,
    paddingVertical: 7,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  periodChipActive: {
    backgroundColor: '#E8B84B',
  },
  periodChipText: {
    fontFamily: FONTS.monoBold,
    fontSize: 10.5,
    color: COLORS.inkMuted,
  },
  periodChipTextActive: {
    color: '#2C2520',
  },
  titleInput: {
    borderWidth: 2,
    borderColor: '#2C2520',
    backgroundColor: '#FFFDF9',
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
    fontFamily: FONTS.monoBold,
    fontSize: 12.5,
    color: '#2C2520',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 2,
  },
  actionButton: {
    flex: 1,
  },
});
