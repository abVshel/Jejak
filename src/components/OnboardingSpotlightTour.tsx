import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
} from 'react';
import {
  Animated,
  BackHandler,
  type LayoutChangeEvent,
  Platform,
  StyleSheet,
  Text,
  useAnimatedValue,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Polygon } from 'react-native-svg';

import { RetroButton } from '@/components/RetroButton';
import { FONTS } from '@/constants/theme';
import {
  type MeasurableTarget,
  type OnboardingTargetId,
  useOnboardingTour,
} from '@/context/OnboardingTourContext';

interface SpotlightRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface TourStepConfig {
  id: string;
  targetIds: readonly OnboardingTargetId[];
  title: string;
  description: string;
  padding: number;
  borderRadius: number;
}

const DEFAULT_SPOTLIGHT_PADDING = 3;

const ONBOARDING_TOUR_STEPS: readonly TourStepConfig[] = [
  {
    id: 'quest_avatar',
    targetIds: ['quest_avatar'],
    title: 'PASANG STATUS & VIBE',
    description:
      'Ketuk foto profilmu untuk memasang status & vibe hari ini agar teman satu party tahu!',
    padding: DEFAULT_SPOTLIGHT_PADDING,
    borderRadius: 11,
  },
  {
    id: 'members_capsule',
    targetIds: ['quest_members'],
    title: 'ANGGOTA & KODE PARTY',
    description:
      'Cek daftar anggota geng yang bergabung atau bagikan kode undangan party.',
    padding: DEFAULT_SPOTLIGHT_PADDING,
    borderRadius: 12,
  },
  {
    id: 'filter_members',
    targetIds: ['quest_filter_all'],
    title: 'FILTER LINIMASA PARTY',
    description:
      'Filter linimasa berdasarkan anggota tertentu atau lihat seluruh jejak geng.',
    padding: DEFAULT_SPOTLIGHT_PADDING,
    borderRadius: 999,
  },
  {
    id: 'tab_capture',
    targetIds: ['tab_capture'],
    title: 'ABADIKAN SPOT NONGKRONG',
    description:
      'Abadikan foto spot nongkrongmu lengkap dengan filter retro dan kategori kustom.',
    padding: DEFAULT_SPOTLIGHT_PADDING,
    borderRadius: 12,
  },
  {
    id: 'tab_map',
    targetIds: ['tab_map'],
    title: 'PETA LOKASI GENG',
    description:
      'Lihat seluruh pin lokasi yang telah dikunjungi gengmu di peta interaktif.',
    padding: DEFAULT_SPOTLIGHT_PADDING,
    borderRadius: 12,
  },
  {
    id: 'tab_profile',
    targetIds: ['tab_profile'],
    title: 'PROFIL & KATEGORI KUSTOM',
    description:
      'Sesuaikan karaktermu dan atur kategori kustom party di menu Profil.',
    padding: DEFAULT_SPOTLIGHT_PADDING,
    borderRadius: 12,
  },
] as const;

function measureNodeAsync(node: MeasurableTarget): Promise<SpotlightRect | null> {
  return new Promise((resolve) => {
    try {
      node.measureInWindow((x, y, width, height) => {
        if (
          Number.isFinite(x) &&
          Number.isFinite(y) &&
          Number.isFinite(width) &&
          Number.isFinite(height) &&
          width > 0 &&
          height > 0
        ) {
          resolve({ x, y, width, height });
        } else {
          resolve(null);
        }
      });
    } catch {
      resolve(null);
    }
  });
}

function RetroPointerArrow({ direction }: { direction: 'up' | 'down' }) {
  return (
    <Svg width={28} height={24} viewBox="0 0 28 24">
      {direction === 'up' ? (
        <Polygon
          points="14,2 25,13 19,13 19,22 9,22 9,13 3,13"
          fill="#E8B84B"
          stroke="#2C2520"
          strokeWidth={2.2}
          strokeLinejoin="round"
        />
      ) : (
        <Polygon
          points="14,22 25,11 19,11 19,2 9,2 9,11 3,11"
          fill="#E8B84B"
          stroke="#2C2520"
          strokeWidth={2.2}
          strokeLinejoin="round"
        />
      )}
    </Svg>
  );
}

export interface OnboardingSpotlightTourProps {
  visible: boolean;
  onComplete: () => void;
  onSkip: () => void;
}

/**
 * Interactive 6-step RPG-styled spotlight overlay mounted directly in the root
 * app window tree so `tourRootRef` and target refs share exact coordinates
 * with zero Android Modal StatusBar offset.
 */
export function OnboardingSpotlightTour({
  visible,
  onComplete,
  onSkip,
}: OnboardingSpotlightTourProps) {
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const { getTargetNode, prepareFeedForTour } = useOnboardingTour();

  const tourRootRef = useRef<ComponentRef<typeof View> | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [rootLayoutSize, setRootLayoutSize] = useState<{
    width: number;
    height: number;
  }>({
    width: windowWidth,
    height: windowHeight,
  });
  const [cutoutRect, setCutoutRect] = useState<SpotlightRect | null>(null);

  const useNativeDriver = Platform.OS !== 'web';
  const arrowBounce = useAnimatedValue(0);

  const activeStep =
    ONBOARDING_TOUR_STEPS[stepIndex] ?? ONBOARDING_TOUR_STEPS[0];
  const totalSteps = ONBOARDING_TOUR_STEPS.length;
  const isLastStep = stepIndex >= totalSteps - 1;

  const measureCurrentStep = useCallback(async () => {
    const step = ONBOARDING_TOUR_STEPS[stepIndex];
    const rootNode = tourRootRef.current;
    if (!step || !rootNode) return;

    const nodes = step.targetIds
      .map((id) => getTargetNode(id))
      .filter((node): node is MeasurableTarget => Boolean(node));

    if (nodes.length === 0) {
      setCutoutRect(null);
      return;
    }

    const [rootBounds, measuredTargets] = await Promise.all([
      measureNodeAsync(rootNode),
      Promise.all(nodes.map(measureNodeAsync)),
    ]);

    const rects = measuredTargets.filter((item): item is SpotlightRect =>
      Boolean(item)
    );

    if (!rootBounds || rects.length === 0) {
      setCutoutRect(null);
      return;
    }

    const rootX = rootBounds.x;
    const rootY = rootBounds.y;
    const boundW = rootBounds.width;
    const boundH = rootBounds.height;

    setRootLayoutSize((prev) =>
      Math.abs(prev.width - boundW) > 0.5 || Math.abs(prev.height - boundH) > 0.5
        ? { width: boundW, height: boundH }
        : prev
    );

    const relRects = rects.map((r) => ({
      x: r.x - rootX,
      y: r.y - rootY,
      width: r.width,
      height: r.height,
    }));

    const minX = Math.min(...relRects.map((r) => r.x));
    const minY = Math.min(...relRects.map((r) => r.y));
    const maxRight = Math.max(...relRects.map((r) => r.x + r.width));
    const maxBottom = Math.max(...relRects.map((r) => r.y + r.height));

    const pad = step.padding;
    const left = Math.max(8, minX - pad);
    const top = Math.max(8, minY - pad);
    const right = Math.min(boundW - 8, maxRight + pad);
    const bottom = Math.min(boundH - 8, maxBottom + pad);

    setCutoutRect({
      x: left,
      y: top,
      width: Math.max(24, right - left),
      height: Math.max(24, bottom - top),
    });
  }, [getTargetNode, stepIndex]);

  const handleTourRootLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { width, height } = event.nativeEvent.layout;
      if (width > 0 && height > 0) {
        setRootLayoutSize({ width, height });
      }
      if (visible) {
        void measureCurrentStep();
      }
    },
    [measureCurrentStep, visible]
  );

  const handleSkip = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
    setStepIndex(0);
    setCutoutRect(null);
    onSkip();
  }, [onSkip]);

  const handleNext = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
    if (isLastStep) {
      setStepIndex(0);
      setCutoutRect(null);
      onComplete();
      return;
    }
    setStepIndex((prev) => Math.min(totalSteps - 1, prev + 1));
  }, [isLastStep, onComplete, totalSteps]);

  useEffect(() => {
    if (!visible || Platform.OS === 'web') return;

    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        handleSkip();
        return true;
      }
    );

    return () => {
      subscription.remove();
    };
  }, [visible, handleSkip]);

  useEffect(() => {
    if (!visible) return;
    prepareFeedForTour();

    let cancelled = false;
    let rafId = 0;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;

    rafId = requestAnimationFrame(() => {
      if (cancelled) return;
      void measureCurrentStep().then(() => {
        if (!cancelled) {
          settleTimer = setTimeout(() => {
            if (!cancelled) {
              void measureCurrentStep();
            }
          }, 100);
        }
      });
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (settleTimer) {
        clearTimeout(settleTimer);
      }
    };
  }, [visible, stepIndex, measureCurrentStep, prepareFeedForTour]);

  useEffect(() => {
    if (!visible) return;

    const bounceLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(arrowBounce, {
          toValue: 5,
          duration: 420,
          useNativeDriver,
        }),
        Animated.timing(arrowBounce, {
          toValue: 0,
          duration: 420,
          useNativeDriver,
        }),
      ])
    );

    bounceLoop.start();

    return () => {
      bounceLoop.stop();
    };
  }, [visible, arrowBounce, useNativeDriver]);

  if (!visible) {
    return null;
  }

  const rootWidth = rootLayoutSize.width || windowWidth;
  const rootHeight = rootLayoutSize.height || windowHeight;
  const hole = cutoutRect;

  const holeCenterX = hole ? hole.x + hole.width / 2 : rootWidth / 2;
  const holeCenterY = hole ? hole.y + hole.height / 2 : rootHeight * 0.35;
  const placeCardAbove = hole ? holeCenterY > rootHeight * 0.56 : false;

  const arrowLeft = Math.max(
    24,
    Math.min(rootWidth - 52, holeCenterX - 14)
  );
  const dialogWidth = Math.min(rootWidth - 32, 360);
  const dialogLeft = Math.max(
    16,
    Math.min(rootWidth - dialogWidth - 16, (rootWidth - dialogWidth) / 2)
  );

  // Place arrow cleanly outside the cutout and outer 3px gold border.
  const arrowTop = hole
    ? placeCardAbove
      ? Math.max(insets.top + 6, hole.y - 35)
      : Math.min(rootHeight - insets.bottom - 30, hole.y + hole.height + 10)
    : 0;

  return (
    <View
      ref={tourRootRef}
      collapsable={false}
      onLayout={handleTourRootLayout}
      style={[StyleSheet.absoluteFill, styles.tourRoot]}
    >
      {hole ? (
        <>
          {/* 4 non-overlapping backdrop panels leaving the cutout 100% transparent */}
          <View
            style={[
              styles.dimBlock,
              {
                top: 0,
                left: 0,
                width: rootWidth,
                height: Math.max(0, hole.y),
              },
            ]}
          />
          <View
            style={[
              styles.dimBlock,
              {
                top: hole.y + hole.height,
                left: 0,
                width: rootWidth,
                height: Math.max(0, rootHeight - (hole.y + hole.height)),
              },
            ]}
          />
          <View
            style={[
              styles.dimBlock,
              {
                top: hole.y,
                left: 0,
                width: Math.max(0, hole.x),
                height: hole.height,
              },
            ]}
          />
          <View
            style={[
              styles.dimBlock,
              {
                top: hole.y,
                left: hole.x + hole.width,
                width: Math.max(0, rootWidth - (hole.x + hole.width)),
                height: hole.height,
              },
            ]}
          />

          {/* Transparent touch shield inside hole so accidental taps do not navigate */}
          <View
            style={[
              styles.holeTouchGuard,
              {
                left: hole.x,
                top: hole.y,
                width: hole.width,
                height: hole.height,
              },
            ]}
          />

          {/* Single crisp gold highlight frame positioned outside cutoutRect */}
          <View
            pointerEvents="none"
            style={[
              styles.spotlightFrame,
              {
                left: hole.x - 3,
                top: hole.y - 3,
                width: hole.width + 6,
                height: hole.height + 6,
                borderRadius:
                  activeStep.borderRadius === 999
                    ? 999
                    : activeStep.borderRadius + 3,
              },
            ]}
          />

          {/* Bouncing SVG pointer arrow positioned cleanly outside cutoutRect */}
          <Animated.View
            pointerEvents="none"
            style={[
              styles.arrowWrap,
              {
                left: arrowLeft,
                top: arrowTop,
                transform: [
                  {
                    translateY: placeCardAbove
                      ? Animated.multiply(arrowBounce, -1)
                      : arrowBounce,
                  },
                ],
              },
            ]}
          >
            <RetroPointerArrow direction={placeCardAbove ? 'down' : 'up'} />
          </Animated.View>
        </>
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.dimBlock]} />
      )}

      <View
        style={[
          styles.dialogAnchor,
          {
            left: dialogLeft,
            width: dialogWidth,
            ...(hole
              ? placeCardAbove
                ? {
                    bottom: Math.max(16, rootHeight - (hole.y - 42)),
                  }
                : {
                    top: Math.min(
                      rootHeight - insets.bottom - 240,
                      hole.y + hole.height + 42
                    ),
                  }
              : {
                  top: Math.max(insets.top + 80, rootHeight * 0.34),
                }),
          },
        ]}
      >
        <View pointerEvents="none" style={styles.dialogShadow} />
        <View style={styles.dialogCard}>
          <View style={styles.dialogHeaderRow}>
            <View style={styles.stepPill}>
              <Text style={styles.stepPillText}>
                {stepIndex + 1}/{totalSteps}
              </Text>
            </View>

            <View style={styles.dialogBrandTag}>
              <Ionicons name="compass-outline" size={13} color="#5B8A72" />
              <Text style={styles.dialogBrandText}>PANDUAN JEJAK</Text>
            </View>
          </View>

          <Text style={styles.dialogTitle}>{activeStep.title}</Text>
          <Text style={styles.dialogDescription}>
            {activeStep.description}
          </Text>

          <View style={styles.progressPipsRow}>
            {ONBOARDING_TOUR_STEPS.map((item, idx) => {
              const isActive = idx === stepIndex;
              const isDone = idx < stepIndex;
              return (
                <View
                  key={item.id}
                  style={[
                    styles.progressPip,
                    isDone && styles.progressPipDone,
                    isActive && styles.progressPipActive,
                  ]}
                />
              );
            })}
          </View>

          <View style={styles.dialogActions}>
            <RetroButton
              title="LEWATI"
              onPress={handleSkip}
              size="sm"
              variant="surface"
              style={styles.skipButton}
            />
            <RetroButton
              title={isLastStep ? 'MULAI!' : 'LANJUT →'}
              onPress={handleNext}
              size="sm"
              variant={isLastStep ? 'success' : 'gold'}
              style={styles.nextButton}
            />
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tourRoot: {
    zIndex: 9999,
    elevation: 9999,
  },
  dimBlock: {
    position: 'absolute',
    backgroundColor: 'rgba(32, 26, 22, 0.78)',
  },
  holeTouchGuard: {
    position: 'absolute',
    backgroundColor: 'transparent',
  },
  spotlightFrame: {
    position: 'absolute',
    backgroundColor: 'transparent',
    borderWidth: 3,
    borderColor: '#E8B84B',
  },
  arrowWrap: {
    position: 'absolute',
    zIndex: 4,
  },
  dialogAnchor: {
    position: 'absolute',
    zIndex: 5,
    paddingRight: 4,
    paddingBottom: 4,
  },
  dialogShadow: {
    position: 'absolute',
    top: 4,
    left: 4,
    right: 0,
    bottom: 0,
    backgroundColor: '#2C2520',
    borderRadius: 16,
  },
  dialogCard: {
    backgroundColor: '#FAF6EE',
    borderWidth: 2.5,
    borderColor: '#2C2520',
    borderRadius: 16,
    padding: 15,
    gap: 10,
  },
  dialogHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  stepPill: {
    backgroundColor: '#E8B84B',
    borderWidth: 1.5,
    borderColor: '#2C2520',
    borderRadius: 7,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  stepPillText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10,
    color: '#2C2520',
    includeFontPadding: false,
  },
  dialogBrandTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  dialogBrandText: {
    fontFamily: FONTS.pixel,
    fontSize: 9,
    color: '#5B8A72',
    letterSpacing: 0.6,
    includeFontPadding: false,
  },
  dialogTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 15,
    color: '#2C2520',
    includeFontPadding: false,
  },
  dialogDescription: {
    fontFamily: FONTS.mono,
    fontSize: 12.5,
    lineHeight: 19,
    color: '#2C2520',
  },
  progressPipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingTop: 2,
  },
  progressPip: {
    height: 5,
    flex: 1,
    borderRadius: 999,
    backgroundColor: '#E8E1D5',
    borderWidth: 1,
    borderColor: '#2C2520',
  },
  progressPipDone: {
    backgroundColor: '#5B8A72',
  },
  progressPipActive: {
    flex: 1.8,
    backgroundColor: '#E8B84B',
  },
  dialogActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  skipButton: {
    flex: 1,
  },
  nextButton: {
    flex: 1.4,
  },
});
