import * as Haptics from 'expo-haptics';
import { useEffect, useMemo } from 'react';
import {
  ActivityIndicator,
  Animated,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useAnimatedValue,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { RetroButton } from '@/components/RetroButton';
import { FONTS } from '@/constants/theme';
import {
  evaluatePassportStamps,
  getPassportStampById,
  type EvaluatedPassportStamp,
  type PassportSpotMetrics,
  type PassportStampId,
} from '@/lib/passportStamps';

const STAMP_PAPER = '#FAF6EE';
const STAMP_INK = '#2C2520';
const STAMP_GOLD = '#E8B84B';

export interface PassportStampsModalProps {
  visible: boolean;
  metrics: PassportSpotMetrics;
  loading?: boolean;
  equippedStampId: string | null;
  savingStampId?: string | null;
  onEquipStamp: (stampId: PassportStampId | null) => Promise<void> | void;
  onClose: () => void;
}

/**
 * Retro collection modal presenting 8 progressive adventure challenge stamps
 * with progress bars and one-tap "PASANG" / "LEPAS" controls.
 */
export function PassportStampsModal({
  visible,
  metrics,
  loading = false,
  equippedStampId,
  savingStampId = null,
  onEquipStamp,
  onClose,
}: PassportStampsModalProps) {
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const modalScale = useAnimatedValue(0.92);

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

  const stamps = useMemo(() => evaluatePassportStamps(metrics), [metrics]);
  const unlockedCount = useMemo(
    () => stamps.filter((s) => s.unlocked).length,
    [stamps]
  );
  const equippedStamp = getPassportStampById(equippedStampId);
  const isBusy = savingStampId !== null;

  const stampRows = useMemo(
    () => [
      stamps.slice(0, 2),
      stamps.slice(2, 4),
      stamps.slice(4, 6),
      stamps.slice(6, 8),
    ],
    [stamps]
  );

  const modalMaxWidth = Math.min(windowWidth - 24, 440);
  const modalMaxHeight = Math.max(
    420,
    windowHeight - insets.top - insets.bottom - 24
  );

  const handleRequestClose = () => {
    if (isBusy) return;
    void Haptics.selectionAsync().catch(() => {});
    onClose();
  };

  const handleToggleEquip = (stamp: EvaluatedPassportStamp) => {
    if (isBusy || loading || !stamp.unlocked) return;
    void Haptics.selectionAsync().catch(() => {});
    const isEquipped = equippedStampId === stamp.id;
    void onEquipStamp(isEquipped ? null : stamp.id);
  };

  const renderStampCell = (stamp: EvaluatedPassportStamp) => {
    const isUnlocked = !loading && stamp.unlocked;
    const isEquipped = equippedStampId === stamp.id;
    const isSavingThis = savingStampId === stamp.id;

    return (
      <View
        key={stamp.id}
        style={[
          styles.stampCell,
          isUnlocked && {
            transform: [{ rotate: stamp.tiltDeg }],
          },
        ]}
      >
        <View
          style={[
            styles.stampOuter,
            isUnlocked
              ? {
                  backgroundColor: stamp.tintBg,
                  borderColor: isEquipped ? STAMP_INK : stamp.inkColor,
                  borderStyle: 'solid',
                }
              : styles.stampOuterLocked,
          ]}
        >
          <View
            style={[
              styles.stampInnerRing,
              isUnlocked
                ? { borderColor: stamp.inkColor }
                : styles.stampInnerRingLocked,
            ]}
          >
            <View style={styles.stampTopRow}>
              <View
                style={[
                  styles.codeTag,
                  isUnlocked
                    ? { backgroundColor: stamp.inkColor }
                    : styles.codeTagLocked,
                ]}
              >
                <Text
                  style={[
                    styles.codeTagText,
                    isUnlocked
                      ? { color: stamp.badgeTextColor }
                      : styles.codeTagTextLocked,
                  ]}
                  numberOfLines={1}
                >
                  {isUnlocked ? '✓ TERBUKA' : stamp.code}
                </Text>
              </View>

              <Text style={styles.lockOrMedalText}>
                {isUnlocked ? stamp.icon : '🔒'}
              </Text>
            </View>

            <View style={styles.stampBodyBlock}>
              <Text
                style={[
                  styles.stampTitle,
                  !isUnlocked && styles.stampTitleLocked,
                ]}
                numberOfLines={2}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
              >
                {stamp.title.toUpperCase()}
              </Text>

              <Text
                style={[
                  styles.stampDesc,
                  !isUnlocked && styles.stampDescLocked,
                ]}
              >
                {stamp.requirementDescription}
              </Text>
            </View>

            <View style={styles.progressSection}>
              <View style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${Math.round(stamp.progressRatio * 100)}%`,
                      backgroundColor: isUnlocked
                        ? stamp.inkColor
                        : STAMP_GOLD,
                    },
                  ]}
                />
              </View>
              <Text
                style={[
                  styles.progressValueText,
                  isUnlocked && styles.progressValueTextUnlocked,
                ]}
                numberOfLines={1}
              >
                {loading ? 'Memuat...' : stamp.progressLabel}
              </Text>
            </View>

            {isUnlocked ? (
              <View style={styles.actionFooter}>
                {isEquipped ? (
                  <View style={styles.equippedActionGroup}>
                    <View style={styles.equippedTag}>
                      <Text style={styles.equippedTagText}>DIPASANG</Text>
                    </View>
                    <Pressable
                      onPress={() => handleToggleEquip(stamp)}
                      disabled={isBusy}
                      accessibilityRole="button"
                      accessibilityLabel={`Lepas stempel ${stamp.title}`}
                      style={({ pressed }) => [
                        styles.unequipButton,
                        pressed && !isBusy && styles.pressedFade,
                        isBusy && styles.disabledFade,
                      ]}
                    >
                      {isSavingThis ? (
                        <ActivityIndicator size="small" color={STAMP_INK} />
                      ) : (
                        <Text style={styles.unequipButtonText}>LEPAS</Text>
                      )}
                    </Pressable>
                  </View>
                ) : (
                  <Pressable
                    onPress={() => handleToggleEquip(stamp)}
                    disabled={isBusy}
                    accessibilityRole="button"
                    accessibilityLabel={`Pasang stempel ${stamp.title}`}
                    style={({ pressed }) => [
                      styles.equipButton,
                      pressed && !isBusy && styles.pressedFade,
                      isBusy && styles.disabledFade,
                    ]}
                  >
                    {isSavingThis ? (
                      <ActivityIndicator size="small" color={STAMP_INK} />
                    ) : (
                      <Text style={styles.equipButtonText}>PASANG</Text>
                    )}
                  </Pressable>
                )}
              </View>
            ) : (
              <View style={styles.lockedFooterPill}>
                <Text style={styles.lockedFooterText}>TERKUNCI</Text>
              </View>
            )}
          </View>
        </View>
      </View>
    );
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={handleRequestClose}
    >
      <View
        style={[
          styles.backdrop,
          {
            paddingTop: Math.max(14, insets.top + 8),
            paddingBottom: Math.max(14, insets.bottom + 8),
          },
        ]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          disabled={isBusy}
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
              <View style={styles.titleBlock}>
                <Text style={styles.eyebrow}>PASPOR PETUALANGAN</Text>
                <Text style={styles.heading}>STEMPEL PASPOR</Text>
              </View>

              <View style={styles.headerRight}>
                <View style={styles.progressBadge}>
                  <Text style={styles.progressText}>
                    {loading
                      ? '…'
                      : `${unlockedCount}/${stamps.length} TERBUKA`}
                  </Text>
                </View>

                <Pressable
                  onPress={handleRequestClose}
                  disabled={isBusy}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Tutup koleksi stempel paspor"
                  style={({ pressed }) => [
                    styles.closeButton,
                    pressed && !isBusy && styles.pressedFade,
                  ]}
                >
                  <Text style={styles.closeText}>✕</Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.equippedSummaryBar}>
              <Text style={styles.equippedSummaryText} numberOfLines={2}>
                {equippedStamp
                  ? `Aktif dipajang: ${equippedStamp.icon} ${equippedStamp.title} — tampil di profil & postinganmu.`
                  : 'Pasang stempel yang sudah terbuka agar tampil di profil & postingan party.'}
              </Text>
            </View>

            <ScrollView
              style={styles.scrollBody}
              contentContainerStyle={styles.scrollContent}
              showsVerticalScrollIndicator={false}
            >
              {stampRows.map((rowStamps, rowIndex) => (
                <View key={`stamp-row-${rowIndex}`} style={styles.stampRow}>
                  {rowStamps.map((stamp) => renderStampCell(stamp))}
                </View>
              ))}
            </ScrollView>

            <View style={styles.footerBar}>
              <RetroButton
                title="TUTUP"
                onPress={handleRequestClose}
                disabled={isBusy}
                size="sm"
                variant="surface"
              />
            </View>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(45, 42, 46, 0.64)',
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
    backgroundColor: STAMP_INK,
    borderRadius: 16,
  },
  modalCard: {
    maxHeight: '100%',
    backgroundColor: STAMP_PAPER,
    borderWidth: 2.5,
    borderColor: STAMP_INK,
    borderRadius: 16,
    padding: 15,
    gap: 10,
  },
  headerRow: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  eyebrow: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9,
    letterSpacing: 0.9,
    color: '#6E635B',
    includeFontPadding: false,
  },
  heading: {
    fontFamily: FONTS.pixelBold,
    fontSize: 16,
    color: STAMP_INK,
    includeFontPadding: false,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  progressBadge: {
    backgroundColor: STAMP_GOLD,
    borderWidth: 2,
    borderColor: STAMP_INK,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  progressText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9,
    color: STAMP_INK,
    includeFontPadding: false,
  },
  closeButton: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: '#FFFDF9',
    borderWidth: 2,
    borderColor: STAMP_INK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 11,
    color: STAMP_INK,
    includeFontPadding: false,
  },
  equippedSummaryBar: {
    flexShrink: 0,
    backgroundColor: '#EFE6D2',
    borderWidth: 1.5,
    borderColor: STAMP_INK,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  equippedSummaryText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    lineHeight: 16,
    color: STAMP_INK,
  },
  scrollBody: {
    flexShrink: 1,
  },
  scrollContent: {
    gap: 10,
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  stampRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
  },
  stampCell: {
    flex: 1,
  },
  stampOuter: {
    flex: 1,
    borderWidth: 2.5,
    borderRadius: 12,
    padding: 3,
  },
  stampOuterLocked: {
    backgroundColor: '#EDE6D8',
    borderColor: '#9B9085',
    borderStyle: 'dashed',
  },
  stampInnerRing: {
    flex: 1,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 8,
    gap: 7,
    justifyContent: 'space-between',
  },
  stampInnerRingLocked: {
    borderColor: '#B5ABA0',
  },
  stampTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  codeTag: {
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
    flexShrink: 1,
  },
  codeTagLocked: {
    backgroundColor: '#D6CEC0',
  },
  codeTagText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 7.5,
    letterSpacing: 0.3,
    includeFontPadding: false,
  },
  codeTagTextLocked: {
    color: '#6E635B',
  },
  lockOrMedalText: {
    fontSize: 15,
    flexShrink: 0,
  },
  stampBodyBlock: {
    gap: 3,
  },
  stampTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10,
    lineHeight: 13.5,
    color: STAMP_INK,
    includeFontPadding: false,
  },
  stampTitleLocked: {
    color: '#5F564F',
  },
  stampDesc: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    lineHeight: 14,
    color: '#524941',
  },
  stampDescLocked: {
    color: '#6E635B',
  },
  progressSection: {
    gap: 4,
  },
  progressTrack: {
    height: 6,
    borderRadius: 4,
    backgroundColor: 'rgba(44, 37, 32, 0.14)',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(44, 37, 32, 0.25)',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  progressValueText: {
    fontFamily: FONTS.monoBold,
    fontSize: 9.5,
    color: '#6E635B',
  },
  progressValueTextUnlocked: {
    color: STAMP_INK,
  },
  actionFooter: {
    paddingTop: 2,
  },
  equipButton: {
    backgroundColor: STAMP_GOLD,
    borderWidth: 2,
    borderColor: STAMP_INK,
    borderRadius: 8,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  equipButtonText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9,
    color: STAMP_INK,
    includeFontPadding: false,
  },
  equippedActionGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  equippedTag: {
    flex: 1,
    backgroundColor: STAMP_INK,
    borderRadius: 7,
    paddingVertical: 6,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  equippedTagText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 8,
    color: STAMP_GOLD,
    includeFontPadding: false,
  },
  unequipButton: {
    backgroundColor: '#FFFDF9',
    borderWidth: 1.5,
    borderColor: STAMP_INK,
    borderRadius: 7,
    paddingVertical: 5,
    paddingHorizontal: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unequipButtonText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 8,
    color: STAMP_INK,
    includeFontPadding: false,
  },
  lockedFooterPill: {
    backgroundColor: '#DFD7C8',
    borderRadius: 7,
    paddingVertical: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockedFooterText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 8,
    color: '#7A7065',
    includeFontPadding: false,
  },
  footerBar: {
    flexShrink: 0,
    paddingTop: 2,
  },
  pressedFade: {
    opacity: 0.78,
  },
  disabledFade: {
    opacity: 0.55,
  },
});
