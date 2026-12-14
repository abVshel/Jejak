import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import {
  type ComponentRef,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  Modal,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useAnimatedValue,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { RetroButton } from '@/components/RetroButton';
import { COLORS, FONTS } from '@/constants/theme';
import { useMinuteTick } from '@/lib/time';
import {
  formatCapsuleClockTime,
  formatCapsuleDayChipLabel,
} from '@/lib/timeCapsule';

const ITEM_HEIGHT = 44;
const DRUM_VIEWPORT_HEIGHT = ITEM_HEIGHT * 3;
const HOURS = Array.from({ length: 24 }, (_, idx) => idx);
const MINUTES = Array.from({ length: 60 }, (_, idx) => idx);
const DAY_OFFSETS = Array.from({ length: 8 }, (_, idx) => idx);
const DEFAULT_FUTURE_ADVANCE_MINUTES = 15;
const MIN_ADJUSTED_FUTURE_MINUTES = 5;

function padTwo(val: number): string {
  return val.toString().padStart(2, '0');
}

function buildTargetDateFromSelection(
  baseMs: number,
  dayOffset: number,
  hour: number,
  minute: number
): Date {
  const d = new Date(baseMs);
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, minute, 0, 0);
  return d;
}

function getMinimumFutureSelection(
  nowMs: number,
  minutesAhead: number
): {
  dayOffset: number;
  hour: number;
  minute: number;
} {
  const future = new Date(nowMs + minutesAhead * 60_000);
  const baseDate = new Date(nowMs);
  const startBase = new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate()
  );
  const startFuture = new Date(
    future.getFullYear(),
    future.getMonth(),
    future.getDate()
  );
  const dayOffset = Math.max(
    0,
    Math.min(
      7,
      Math.round(
        (startFuture.getTime() - startBase.getTime()) / (24 * 60 * 60 * 1000)
      )
    )
  );
  return {
    dayOffset,
    hour: future.getHours(),
    minute: future.getMinutes(),
  };
}

function resolveInitialModalSelection(initialUnlockAt?: string | null): {
  baseMs: number;
  dayOffset: number;
  hour: number;
  minute: number;
} {
  const nowMs = Date.now();
  if (initialUnlockAt) {
    const parsed = new Date(initialUnlockAt);
    if (!Number.isNaN(parsed.getTime()) && parsed.getTime() > nowMs + 60_000) {
      const nowDate = new Date(nowMs);
      const startNow = new Date(
        nowDate.getFullYear(),
        nowDate.getMonth(),
        nowDate.getDate()
      );
      const startParsed = new Date(
        parsed.getFullYear(),
        parsed.getMonth(),
        parsed.getDate()
      );
      const dayOffset = Math.max(
        0,
        Math.min(
          7,
          Math.round(
            (startParsed.getTime() - startNow.getTime()) /
              (24 * 60 * 60 * 1000)
          )
        )
      );
      return {
        baseMs: nowMs,
        dayOffset,
        hour: parsed.getHours(),
        minute: parsed.getMinutes(),
      };
    }
  }

  const fallback = getMinimumFutureSelection(
    nowMs,
    DEFAULT_FUTURE_ADVANCE_MINUTES
  );
  return {
    baseMs: nowMs,
    ...fallback,
  };
}

interface DrumWheelColumnProps {
  label: string;
  values: readonly number[];
  selectedValue: number;
  scrollRef: RefObject<ComponentRef<typeof ScrollView> | null>;
  onSelectValue: (nextVal: number) => void;
}

function DrumWheelColumn({
  label,
  values,
  selectedValue,
  scrollRef,
  onSelectValue,
}: DrumWheelColumnProps) {
  const lastHapticIndexRef = useRef<number>(selectedValue);

  useEffect(() => {
    lastHapticIndexRef.current = selectedValue;
  }, [selectedValue]);

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const offsetY = event.nativeEvent.contentOffset.y;
    const rawIdx = Math.round(offsetY / ITEM_HEIGHT);
    const clampedIdx = Math.max(0, Math.min(values.length - 1, rawIdx));
    if (clampedIdx !== lastHapticIndexRef.current) {
      lastHapticIndexRef.current = clampedIdx;
      void Haptics.selectionAsync().catch(() => {});
    }
  };

  const handleSettle = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const offsetY = event.nativeEvent.contentOffset.y;
    const rawIdx = Math.round(offsetY / ITEM_HEIGHT);
    const clampedIdx = Math.max(0, Math.min(values.length - 1, rawIdx));
    if (clampedIdx !== selectedValue) {
      onSelectValue(values[clampedIdx]);
    }
  };

  const handleTapItem = (idx: number) => {
    void Haptics.selectionAsync().catch(() => {});
    scrollRef.current?.scrollTo({ y: idx * ITEM_HEIGHT, animated: true });
    if (values[idx] !== selectedValue) {
      onSelectValue(values[idx]);
    }
  };

  return (
    <View style={styles.drumColumnWrap}>
      <Text style={styles.drumColumnHeading}>{label}</Text>
      <View style={styles.drumViewport}>
        {/* Center gold selection slot */}
        <View pointerEvents="none" style={styles.drumCenterHighlight} />

        <ScrollView
          ref={scrollRef}
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
          snapToInterval={ITEM_HEIGHT}
          decelerationRate="fast"
          scrollEventThrottle={16}
          onScroll={handleScroll}
          onMomentumScrollEnd={handleSettle}
          onScrollEndDrag={(event) => {
            const velY = event.nativeEvent.velocity?.y ?? 0;
            if (Math.abs(velY) < 0.05) {
              handleSettle(event);
            }
          }}
          contentContainerStyle={styles.drumListContent}
        >
          {values.map((val, idx) => {
            const isSelected = val === selectedValue;
            return (
              <Pressable
                key={val}
                onPress={() => handleTapItem(idx)}
                accessibilityRole="button"
                accessibilityLabel={`${label} ${padTwo(val)}`}
                style={styles.drumItemRow}
              >
                <Text
                  style={[
                    styles.drumItemText,
                    isSelected && styles.drumItemTextSelected,
                  ]}
                >
                  {padTwo(val)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );
}

export interface RetroTimeScrollerModalProps {
  visible: boolean;
  initialUnlockAt?: string | null;
  onCancel: () => void;
  onApply: (unlockAtIso: string) => void;
}

function RetroTimeScrollerModalContent({
  initialUnlockAt,
  onCancel,
  onApply,
}: Omit<RetroTimeScrollerModalProps, 'visible'>) {
  const insets = useSafeAreaInsets();
  const liveNowMs = useMinuteTick();
  const modalScale = useAnimatedValue(0.92);

  const hourScrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const minuteScrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [initialState] = useState(() =>
    resolveInitialModalSelection(initialUnlockAt)
  );
  const [dayOffset, setDayOffset] = useState(initialState.dayOffset);
  const [selectedHour, setSelectedHour] = useState(initialState.hour);
  const [selectedMinute, setSelectedMinute] = useState(initialState.minute);
  const [shiftNotice, setShiftNotice] = useState<string | null>(null);

  const scrollWheelsTo = useCallback(
    (nextHour: number, nextMinute: number, animated: boolean) => {
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
      }
      const applyScroll = () => {
        hourScrollRef.current?.scrollTo({
          y: nextHour * ITEM_HEIGHT,
          animated,
        });
        minuteScrollRef.current?.scrollTo({
          y: nextMinute * ITEM_HEIGHT,
          animated,
        });
      };
      requestAnimationFrame(applyScroll);
      if (!animated) {
        scrollTimerRef.current = setTimeout(applyScroll, 60);
      }
    },
    []
  );

  useEffect(() => {
    scrollWheelsTo(initialState.hour, initialState.minute, false);

    modalScale.setValue(0.92);
    Animated.spring(modalScale, {
      toValue: 1,
      useNativeDriver: Platform.OS !== 'web',
      speed: 24,
      bounciness: 10,
    }).start();

    return () => {
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
      }
    };
  }, [initialState.hour, initialState.minute, modalScale, scrollWheelsTo]);

  const effectiveNowMs = Math.max(initialState.baseMs, liveNowMs);

  const candidateDate = useMemo(
    () =>
      buildTargetDateFromSelection(
        initialState.baseMs,
        dayOffset,
        selectedHour,
        selectedMinute
      ),
    [initialState.baseMs, dayOffset, selectedHour, selectedMinute]
  );

  const isSelectionInPast =
    candidateDate.getTime() <= effectiveNowMs + 60_000;

  const handleSelectDay = (nextDayOffset: number) => {
    void Haptics.selectionAsync().catch(() => {});
    setShiftNotice(null);
    setDayOffset(nextDayOffset);

    const candidate = buildTargetDateFromSelection(
      effectiveNowMs,
      nextDayOffset,
      selectedHour,
      selectedMinute
    );

    if (nextDayOffset === 0 && candidate.getTime() <= effectiveNowMs + 60_000) {
      const minNext = getMinimumFutureSelection(
        effectiveNowMs,
        MIN_ADJUSTED_FUTURE_MINUTES
      );
      setDayOffset(minNext.dayOffset);
      setSelectedHour(minNext.hour);
      setSelectedMinute(minNext.minute);
      scrollWheelsTo(minNext.hour, minNext.minute, true);
      setShiftNotice(
        'Waktu hari ini disesuaikan ke minimal 5 menit ke depan agar valid.'
      );
    }
  };

  const handleSelectHour = (nextHour: number) => {
    setShiftNotice(null);
    setSelectedHour(nextHour);
  };

  const handleSelectMinute = (nextMinute: number) => {
    setShiftNotice(null);
    setSelectedMinute(nextMinute);
  };

  const handleApplyTime = () => {
    const selectedDate = buildTargetDateFromSelection(
      initialState.baseMs,
      dayOffset,
      selectedHour,
      selectedMinute
    );

    if (selectedDate.getTime() <= effectiveNowMs + 60_000) {
      const adjusted = getMinimumFutureSelection(
        effectiveNowMs,
        MIN_ADJUSTED_FUTURE_MINUTES
      );
      setDayOffset(adjusted.dayOffset);
      setSelectedHour(adjusted.hour);
      setSelectedMinute(adjusted.minute);
      scrollWheelsTo(adjusted.hour, adjusted.minute, true);
      setShiftNotice(
        `Waktu sudah lewat — digeser otomatis ke ${padTwo(adjusted.hour)}:${padTwo(adjusted.minute)}.`
      );
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Warning
      ).catch(() => {});
      return;
    }

    void Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Success
    ).catch(() => {});
    onApply(selectedDate.toISOString());
  };

  return (
    <View
      style={[
        styles.backdrop,
        {
          paddingTop: Math.max(14, insets.top + 8),
          paddingBottom: Math.max(14, insets.bottom + 8),
        },
      ]}
    >
      <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} />

      <Animated.View
        style={[styles.modalWrapper, { transform: [{ scale: modalScale }] }]}
      >
        <View pointerEvents="none" style={styles.modalShadow} />
        <View style={styles.modalCard}>
          <View style={styles.headerRow}>
            <View style={styles.headerTitleGroup}>
              <Text style={styles.eyebrow}>ATUR JADWAL TERBUKA</Text>
              <Text style={styles.modalTitle}>TIMER KAPSUL WAKTU</Text>
            </View>

            <Pressable
              onPress={onCancel}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Tutup pemilih waktu"
              style={({ pressed }) => [
                styles.closeButton,
                pressed && styles.pressedFade,
              ]}
            >
              <Text style={styles.closeText}>✕</Text>
            </Pressable>
          </View>

          <View style={styles.sectionBlock}>
            <Text style={styles.sectionLabel}>PILIH TANGGAL</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.dayChipRow}
            >
              {DAY_OFFSETS.map((offset) => {
                const active = offset === dayOffset;
                return (
                  <Pressable
                    key={offset}
                    onPress={() => handleSelectDay(offset)}
                    accessibilityRole="button"
                    accessibilityLabel={formatCapsuleDayChipLabel(
                      offset,
                      initialState.baseMs
                    )}
                    style={({ pressed }) => [
                      styles.dayChip,
                      active && styles.dayChipActive,
                      pressed && styles.pressedFade,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayChipText,
                        active && styles.dayChipTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      {formatCapsuleDayChipLabel(offset, initialState.baseMs)}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          <View style={styles.drumDeck}>
            <View style={styles.drumsRow}>
              <DrumWheelColumn
                label="JAM"
                values={HOURS}
                selectedValue={selectedHour}
                scrollRef={hourScrollRef}
                onSelectValue={handleSelectHour}
              />

              <Text style={styles.drumColon}>:</Text>

              <DrumWheelColumn
                label="MENIT"
                values={MINUTES}
                selectedValue={selectedMinute}
                scrollRef={minuteScrollRef}
                onSelectValue={handleSelectMinute}
              />
            </View>

            <View style={styles.previewReadoutRow}>
              <Ionicons name="time-outline" size={14} color="#2C2520" />
              <Text style={styles.previewReadoutText} numberOfLines={1}>
                Terbuka:{' '}
                {formatCapsuleDayChipLabel(dayOffset, initialState.baseMs)} •{' '}
                {formatCapsuleClockTime(candidateDate)}
              </Text>
            </View>
          </View>

          {shiftNotice || isSelectionInPast ? (
            <View style={styles.warningBox}>
              <Text style={styles.warningText}>
                ⏳{' '}
                {shiftNotice ??
                  'Waktu yang dipilih sudah terlewat. Geser ke jam lebih maju atau pilih hari lain.'}
              </Text>
            </View>
          ) : null}

          <View style={styles.actionsRow}>
            <RetroButton
              title="BATAL"
              onPress={onCancel}
              size="sm"
              variant="surface"
              style={styles.actionBtn}
            />
            <RetroButton
              title="TERAPKAN WAKTU"
              onPress={handleApplyTime}
              size="sm"
              variant="gold"
              style={styles.actionBtn}
            />
          </View>
        </View>
      </Animated.View>
    </View>
  );
}

export function RetroTimeScrollerModal({
  visible,
  initialUnlockAt,
  onCancel,
  onApply,
}: RetroTimeScrollerModalProps) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onCancel}
    >
      {visible ? (
        <RetroTimeScrollerModalContent
          initialUnlockAt={initialUnlockAt}
          onCancel={onCancel}
          onApply={onApply}
        />
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(44, 37, 32, 0.58)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  modalWrapper: {
    width: '100%',
    maxWidth: 368,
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
    backgroundColor: '#FAF6EE',
    borderWidth: 2.5,
    borderColor: '#2C2520',
    borderRadius: 16,
    padding: 15,
    gap: 13,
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
    letterSpacing: 1,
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
  sectionBlock: {
    gap: 6,
  },
  sectionLabel: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9.5,
    color: '#2C2520',
    letterSpacing: 0.5,
    includeFontPadding: false,
  },
  dayChipRow: {
    gap: 7,
    paddingVertical: 1,
  },
  dayChip: {
    backgroundColor: '#FFFDF9',
    borderWidth: 2,
    borderColor: '#2C2520',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  dayChipActive: {
    backgroundColor: '#E8B84B',
  },
  dayChipText: {
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  dayChipTextActive: {
    color: '#2C2520',
  },
  drumDeck: {
    backgroundColor: '#F3ECE0',
    borderWidth: 2,
    borderColor: '#2C2520',
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  drumsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  drumColumnWrap: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  drumColumnHeading: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9.5,
    color: '#2C2520',
    letterSpacing: 0.8,
    includeFontPadding: false,
  },
  drumViewport: {
    width: '100%',
    height: DRUM_VIEWPORT_HEIGHT,
    backgroundColor: '#FAF6EE',
    borderWidth: 2,
    borderColor: '#2C2520',
    borderRadius: 10,
    overflow: 'hidden',
    position: 'relative',
  },
  drumCenterHighlight: {
    position: 'absolute',
    top: ITEM_HEIGHT,
    left: 4,
    right: 4,
    height: ITEM_HEIGHT,
    backgroundColor: '#E8B84B',
    borderWidth: 2,
    borderColor: '#2C2520',
    borderRadius: 7,
  },
  drumListContent: {
    paddingVertical: ITEM_HEIGHT,
  },
  drumItemRow: {
    height: ITEM_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  drumItemText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 18,
    color: COLORS.inkMuted,
    includeFontPadding: false,
  },
  drumItemTextSelected: {
    fontSize: 22,
    color: '#2C2520',
  },
  drumColon: {
    fontFamily: FONTS.pixelBold,
    fontSize: 24,
    color: '#2C2520',
    paddingTop: 18,
    includeFontPadding: false,
  },
  previewReadoutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFFDF9',
    borderWidth: 1.5,
    borderColor: '#2C2520',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  previewReadoutText: {
    flexShrink: 1,
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: '#2C2520',
  },
  warningBox: {
    backgroundColor: '#FBE6E3',
    borderWidth: 1.5,
    borderColor: '#C85A48',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  warningText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    lineHeight: 15,
    color: '#8D3326',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  actionBtn: {
    flex: 1,
  },
});
