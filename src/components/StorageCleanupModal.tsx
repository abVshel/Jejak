import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useAnimatedValue,
  View,
} from 'react-native';

import { RetroButton } from '@/components/RetroButton';
import { COLORS, FONTS } from '@/constants/theme';
import { useAlert } from '@/context/AlertContext';
import { cleanupPartySpots, type CleanupTimeRange } from '@/lib/spotStorage';

interface CleanupOption {
  range: CleanupTimeRange;
  title: string;
  description: string;
  confirmTitle: string;
  confirmMessage: string;
  destructive?: boolean;
}

const CLEANUP_OPTIONS: readonly CleanupOption[] = [
  {
    range: 'older_than_7d',
    title: 'HAPUS FOTO > 7 HARI LALU',
    description:
      'Menghapus foto di party ini yang dibuat lebih dari 7 hari lalu (menyisakan momen seminggu terakhir).',
    confirmTitle: 'Hapus Foto > 7 Hari Lalu?',
    confirmMessage:
      'Foto dan catatan yang lebih lama dari 7 hari di party ini akan dihapus permanen dari cloud.',
  },
  {
    range: 'older_than_30d',
    title: 'HAPUS FOTO > 30 HARI LALU',
    description:
      'Menghapus arsip bulan lalu di party ini (menyisakan 30 hari terakhir).',
    confirmTitle: 'Hapus Foto > 30 Hari Lalu?',
    confirmMessage:
      'Foto dan catatan yang lebih lama dari 30 hari di party ini akan dihapus permanen dari cloud.',
  },
  {
    range: 'all',
    title: 'HAPUS SEMUA FOTO PARTY',
    description: 'Mengosongkan seluruh foto di party ini dari awal.',
    confirmTitle: 'Hapus Semua Foto Party?',
    confirmMessage:
      'Seluruh foto dan catatan di party ini akan dikosongkan secara permanen dan tidak dapat dikembalikan.',
    destructive: true,
  },
];

export interface StorageCleanupModalProps {
  visible: boolean;
  partyId: string | null;
  partyName?: string | null;
  onClose: () => void;
  onCleanupSuccess?: (
    deletedCount: number,
    range: CleanupTimeRange
  ) => void | Promise<void>;
}

/**
 * Cozy Retro Game storage cleanup modal for party leaders to free cloud
 * storage space across tiered retention windows.
 */
export function StorageCleanupModal({
  visible,
  partyId,
  partyName,
  onClose,
  onCleanupSuccess,
}: StorageCleanupModalProps) {
  const { showAlert } = useAlert();
  const [awaitingConfirm, setAwaitingConfirm] = useState(false);
  const [cleaningRange, setCleaningRange] = useState<CleanupTimeRange | null>(
    null
  );
  const cardScale = useAnimatedValue(0.9);

  const modalShown = visible && !awaitingConfirm;
  const isBusy = cleaningRange !== null;

  useEffect(() => {
    if (!modalShown) return;
    cardScale.setValue(0.9);
    Animated.spring(cardScale, {
      toValue: 1,
      useNativeDriver: Platform.OS !== 'web',
      speed: 24,
      bounciness: 10,
    }).start();
  }, [modalShown, cardScale]);

  const handleClose = () => {
    if (isBusy) return;
    void Haptics.selectionAsync().catch(() => {});
    setAwaitingConfirm(false);
    onClose();
  };

  const executeSelectedCleanup = async (range: CleanupTimeRange) => {
    if (!partyId || cleaningRange !== null) return;

    setAwaitingConfirm(false);
    setCleaningRange(range);

    try {
      const deletedCount = await cleanupPartySpots(partyId, range);
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {});

      await onCleanupSuccess?.(deletedCount, range);
      setCleaningRange(null);
      onClose();

      setTimeout(() => {
        if (deletedCount > 0) {
          showAlert({
            title: 'Penyimpanan Dibersihkan!',
            message: `${deletedCount} foto dan catatan berhasil dibersihkan dari cloud.`,
          });
        } else {
          showAlert({
            title: 'Tidak Ada Foto Terpilih',
            message:
              'Tidak ada foto yang cocok dengan rentang waktu pembersihan ini.',
          });
        }
      }, 90);
    } catch {
      setCleaningRange(null);
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});

      setTimeout(() => {
        showAlert({
          title: 'Gagal Membersihkan',
          message:
            'Foto lama belum berhasil dibersihkan saat ini. Coba lagi sebentar ya.',
        });
      }, 90);
    }
  };

  const handleRequestOption = (option: CleanupOption) => {
    if (!partyId || isBusy) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
      () => {}
    );

    setAwaitingConfirm(true);
    setTimeout(() => {
      showAlert({
        title: option.confirmTitle,
        message: option.confirmMessage,
        buttons: [
          {
            text: 'Batal',
            style: 'cancel',
            onPress: () => {
              setAwaitingConfirm(false);
            },
          },
          {
            text: 'Hapus Permanen',
            style: 'destructive',
            onPress: () => {
              void executeSelectedCleanup(option.range);
            },
          },
        ],
      });
    }, 60);
  };

  return (
    <Modal
      visible={modalShown}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={handleClose}
    >
      <View style={styles.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={handleClose}
          disabled={isBusy}
          accessibilityRole="button"
          accessibilityLabel="Tutup modal pembersihan"
        />

        <Animated.View
          style={[styles.wrapper, { transform: [{ scale: cardScale }] }]}
        >
          <View pointerEvents="none" style={styles.shadow} />
          <View style={styles.card}>
            <View style={styles.headerRow}>
              <View style={styles.titleBlock}>
                <Text style={styles.eyebrow}>
                  {partyName ? partyName.toUpperCase() : 'PENYIMPANAN PARTY'}
                </Text>
                <Text style={styles.title}>BERSIHKAN PENYIMPANAN</Text>
              </View>

              <Pressable
                onPress={handleClose}
                disabled={isBusy}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Tutup"
                style={({ pressed }) => [
                  styles.closeButton,
                  pressed && !isBusy && styles.pressedFade,
                  isBusy && styles.disabledFade,
                ]}
              >
                <Text style={styles.closeText}>✕</Text>
              </Pressable>
            </View>

            <View style={styles.warningNoticeBox}>
              <Text style={styles.warningNoticeText}>
                Foto dan catatan yang dihapus akan terhapus permanen dari cloud
                dan tidak dapat dikembalikan.
              </Text>
            </View>

            <View style={styles.optionsList}>
              {CLEANUP_OPTIONS.map((option) => {
                const isRunningThis = cleaningRange === option.range;
                return (
                  <Pressable
                    key={option.range}
                    onPress={() => handleRequestOption(option)}
                    disabled={isBusy}
                    accessibilityRole="button"
                    accessibilityLabel={option.title}
                    style={({ pressed }) => [
                      styles.optionCard,
                      option.destructive && styles.optionCardDestructive,
                      pressed && !isBusy && styles.pressedFade,
                      isBusy && !isRunningThis && styles.disabledFade,
                    ]}
                  >
                    <View style={styles.optionHeaderRow}>
                      <Text
                        style={[
                          styles.optionTitle,
                          option.destructive && styles.optionTitleDestructive,
                        ]}
                      >
                        {option.title}
                      </Text>
                      {isRunningThis ? (
                        <ActivityIndicator
                          size="small"
                          color={
                            option.destructive ? COLORS.danger : COLORS.ink
                          }
                        />
                      ) : null}
                    </View>
                    <Text style={styles.optionDescription}>
                      {option.description}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <RetroButton
              title={isBusy ? 'MEMBERSIHKAN...' : 'TUTUP'}
              onPress={handleClose}
              disabled={isBusy}
              size="sm"
              variant="muted"
            />
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(45, 42, 46, 0.58)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  wrapper: {
    width: '100%',
    maxWidth: 390,
    position: 'relative',
    paddingRight: 4,
    paddingBottom: 4,
  },
  shadow: {
    position: 'absolute',
    top: 4,
    left: 4,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.ink,
    borderRadius: 16,
  },
  card: {
    backgroundColor: COLORS.background,
    borderWidth: 3,
    borderColor: COLORS.ink,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleBlock: {
    flex: 1,
    gap: 2,
  },
  eyebrow: {
    fontFamily: FONTS.pixel,
    fontSize: 9,
    color: COLORS.primary,
    letterSpacing: 1,
    includeFontPadding: false,
  },
  title: {
    fontFamily: FONTS.pixelBold,
    fontSize: 15,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  closeButton: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    fontFamily: FONTS.monoBold,
    fontSize: 13,
    color: COLORS.ink,
  },
  warningNoticeBox: {
    backgroundColor: '#FAF0C8',
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  warningNoticeText: {
    fontFamily: FONTS.monoBold,
    fontSize: 11.5,
    lineHeight: 16,
    color: COLORS.ink,
  },
  optionsList: {
    gap: 8,
  },
  optionCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 4,
  },
  optionCardDestructive: {
    backgroundColor: '#FBE8EA',
    borderColor: COLORS.danger,
  },
  optionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  optionTitle: {
    flex: 1,
    fontFamily: FONTS.pixelBold,
    fontSize: 11,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  optionTitleDestructive: {
    color: COLORS.danger,
  },
  optionDescription: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    lineHeight: 16,
    color: COLORS.inkMuted,
  },
  pressedFade: {
    opacity: 0.78,
  },
  disabledFade: {
    opacity: 0.55,
  },
});
