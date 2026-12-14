import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  StyleSheet,
  Text,
  useAnimatedValue,
  View,
} from 'react-native';
import Svg, { Polygon, Rect } from 'react-native-svg';

import {
  JejakLogo,
  JejakLogoPin,
  JejakWordmark,
} from '@/components/JejakLogo';
import { FONTS } from '@/constants/theme';
import {
  playRetroWelcomeChime,
  type WelcomeChimeController,
} from '@/lib/welcomeSound';

const SPLASH_HOLD_DURATION_MS = 2500;
const SPLASH_FADE_OUT_MS = 700;

function SplashSparkle({
  color,
  size,
}: {
  color: string;
  size: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 18 18">
      <Polygon
        points="9,1 11.2,6.8 17,9 11.2,11.2 9,17 6.8,11.2 1,9 6.8,6.8"
        fill={color}
        stroke="#2C2520"
        strokeWidth={1.1}
      />
    </Svg>
  );
}

export interface JejakWelcomeSplashProps {
  readyToDismiss: boolean;
  onFinish: () => void;
}

/**
 * Full-screen ~3.2s animated retro welcome splash with smooth ease-in-out
 * choreography and synchronized synthesized retro chime before fading cleanly
 * into the active route.
 */
export function JejakWelcomeSplash({
  readyToDismiss,
  onFinish,
}: JejakWelcomeSplashProps) {
  const [minDurationElapsed, setMinDurationElapsed] = useState(false);
  const finishedRef = useRef(false);
  const chimeControllerRef = useRef<WelcomeChimeController | null>(null);
  const isDismissing = minDurationElapsed && readyToDismiss;

  const useNativeDriver = Platform.OS !== 'web';
  const overlayOpacity = useAnimatedValue(1);

  // Stage 1 (0.0s - 1.1s): Polaroid card grows gently + pin drops smoothly
  const frameScale = useAnimatedValue(0.82);
  const frameOpacity = useAnimatedValue(0);
  const pinTranslateY = useAnimatedValue(-24);
  const pinScale = useAnimatedValue(1.08);
  const pinOpacity = useAnimatedValue(0);

  // Stage 2 (0.9s - 2.1s): Sparkle shimmer + JEJAK typography & tagline slide
  const sparkleOpacity = useAnimatedValue(0);
  const sparklePulse = useAnimatedValue(0.86);
  const wordmarkOpacity = useAnimatedValue(0);
  const wordmarkTranslateY = useAnimatedValue(16);
  const taglineOpacity = useAnimatedValue(0);
  const taglineTranslateY = useAnimatedValue(14);

  useEffect(() => {
    let unmounted = false;
    let shimmerLoop: Animated.CompositeAnimation | null = null;

    void playRetroWelcomeChime()
      .then((controller) => {
        if (unmounted) {
          controller.cleanup();
        } else {
          chimeControllerRef.current = controller;
        }
      })
      .catch((error) => {
        console.warn('[JejakWelcomeSplash] Gagal memutar audio chime:', error);
      });

    const easeInOutCubic = Easing.inOut(Easing.cubic);
    const easeInOutQuad = Easing.inOut(Easing.quad);
    const easeInOutSine = Easing.inOut(Easing.sin);

    // Stage 1a (0.0s - 0.88s): Polaroid card gentle scale & fade-in
    Animated.parallel([
      Animated.timing(frameOpacity, {
        toValue: 1,
        duration: 720,
        easing: easeInOutCubic,
        useNativeDriver,
      }),
      Animated.timing(frameScale, {
        toValue: 1,
        duration: 880,
        easing: easeInOutCubic,
        useNativeDriver,
      }),
    ]).start();

    // Stage 1b (0.35s - 1.1s): Terracotta map pin glides down onto Polaroid top
    const pinDelay = setTimeout(() => {
      Animated.parallel([
        Animated.timing(pinOpacity, {
          toValue: 1,
          duration: 420,
          easing: easeInOutCubic,
          useNativeDriver,
        }),
        Animated.timing(pinTranslateY, {
          toValue: 0,
          duration: 740,
          easing: easeInOutCubic,
          useNativeDriver,
        }),
        Animated.timing(pinScale, {
          toValue: 1,
          duration: 740,
          easing: easeInOutCubic,
          useNativeDriver,
        }),
      ]).start();
    }, 350);

    // Stage 2a (0.9s - 2.1s): Retro stars fade & shimmer gently + JEJAK title
    const stage2Delay = setTimeout(() => {
      Animated.parallel([
        Animated.timing(sparkleOpacity, {
          toValue: 1,
          duration: 540,
          easing: easeInOutCubic,
          useNativeDriver,
        }),
        Animated.timing(wordmarkOpacity, {
          toValue: 1,
          duration: 680,
          easing: easeInOutQuad,
          useNativeDriver,
        }),
        Animated.timing(wordmarkTranslateY, {
          toValue: 0,
          duration: 680,
          easing: easeInOutQuad,
          useNativeDriver,
        }),
      ]).start();

      shimmerLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(sparklePulse, {
            toValue: 1.12,
            duration: 650,
            easing: easeInOutSine,
            useNativeDriver,
          }),
          Animated.timing(sparklePulse, {
            toValue: 0.86,
            duration: 650,
            easing: easeInOutSine,
            useNativeDriver,
          }),
        ])
      );
      shimmerLoop.start();
    }, 900);

    // Stage 2b (1.15s - 2.05s): Subtitle tagline glides cleanly into place
    const taglineDelay = setTimeout(() => {
      Animated.parallel([
        Animated.timing(taglineOpacity, {
          toValue: 1,
          duration: 820,
          easing: easeInOutQuad,
          useNativeDriver,
        }),
        Animated.timing(taglineTranslateY, {
          toValue: 0,
          duration: 820,
          easing: easeInOutQuad,
          useNativeDriver,
        }),
      ]).start();
    }, 1150);

    // Stage 3 trigger (~2.5s hold -> 0.7s fade = ~3.2s total)
    const holdTimer = setTimeout(() => {
      setMinDurationElapsed(true);
    }, SPLASH_HOLD_DURATION_MS);

    return () => {
      unmounted = true;
      clearTimeout(pinDelay);
      clearTimeout(stage2Delay);
      clearTimeout(taglineDelay);
      clearTimeout(holdTimer);
      shimmerLoop?.stop();
      chimeControllerRef.current?.cleanup();
      chimeControllerRef.current = null;
    };
  }, [
    frameOpacity,
    frameScale,
    pinOpacity,
    pinScale,
    pinTranslateY,
    sparkleOpacity,
    sparklePulse,
    taglineOpacity,
    taglineTranslateY,
    useNativeDriver,
    wordmarkOpacity,
    wordmarkTranslateY,
  ]);

  // Stage 3 (2.5s - 3.2s): Smooth exit fade-out once navigation & auth are ready
  useEffect(() => {
    if (!isDismissing || finishedRef.current) {
      return;
    }

    finishedRef.current = true;

    Animated.timing(overlayOpacity, {
      toValue: 0,
      duration: SPLASH_FADE_OUT_MS,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver,
    }).start(() => {
      chimeControllerRef.current?.cleanup();
      chimeControllerRef.current = null;
      onFinish();
    });
  }, [isDismissing, overlayOpacity, onFinish, useNativeDriver]);

  return (
    <Animated.View
      pointerEvents={isDismissing ? 'none' : 'auto'}
      style={[styles.overlay, { opacity: overlayOpacity }]}
    >
      <View pointerEvents="none" style={styles.innerBorderFrame} />

      <View style={styles.centerStage}>
        <View style={styles.logoAnchor}>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.sparkleTopLeft,
              {
                opacity: sparkleOpacity,
                transform: [{ scale: sparklePulse }],
              },
            ]}
          >
            <SplashSparkle color="#E8B84B" size={22} />
          </Animated.View>

          <Animated.View
            pointerEvents="none"
            style={[
              styles.sparkleTopRight,
              {
                opacity: sparkleOpacity,
                transform: [{ scale: sparklePulse }],
              },
            ]}
          >
            <SplashSparkle color="#C85A48" size={18} />
          </Animated.View>

          <Animated.View
            pointerEvents="none"
            style={[
              styles.sparkleBottomRight,
              {
                opacity: sparkleOpacity,
                transform: [{ scale: sparklePulse }],
              },
            ]}
          >
            <Svg width={14} height={14} viewBox="0 0 14 14">
              <Rect x={2} y={2} width={5} height={5} fill="#5B8A72" />
              <Rect x={8} y={8} width={4} height={4} fill="#E8B84B" />
            </Svg>
          </Animated.View>

          <View style={styles.emblemStack}>
            <Animated.View
              style={{
                opacity: frameOpacity,
                transform: [{ scale: frameScale }],
              }}
            >
              <JejakLogo size="lg" showPin={false} showWordmark={false} />
            </Animated.View>

            <Animated.View
              pointerEvents="none"
              style={[
                styles.pinOverlay,
                {
                  opacity: pinOpacity,
                  transform: [
                    { translateY: pinTranslateY },
                    { scale: pinScale },
                  ],
                },
              ]}
            >
              <JejakLogoPin size="lg" />
            </Animated.View>
          </View>
        </View>

        <Animated.View
          style={{
            opacity: wordmarkOpacity,
            transform: [{ translateY: wordmarkTranslateY }],
          }}
        >
          <JejakWordmark size="lg" />
        </Animated.View>

        <Animated.View
          style={[
            styles.taglineWrap,
            {
              opacity: taglineOpacity,
              transform: [{ translateY: taglineTranslateY }],
            },
          ]}
        >
          <Text style={styles.taglineText}>
            Jurnal Petualangan &amp; Nongkrong Geng
          </Text>
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 9999,
    elevation: 9999,
    backgroundColor: '#FAF6EE',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  innerBorderFrame: {
    position: 'absolute',
    top: 22,
    left: 18,
    right: 18,
    bottom: 22,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(44, 37, 32, 0.22)',
    borderRadius: 18,
  },
  centerStage: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  logoAnchor: {
    position: 'relative',
    paddingHorizontal: 26,
    paddingTop: 14,
  },
  emblemStack: {
    position: 'relative',
  },
  pinOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  sparkleTopLeft: {
    position: 'absolute',
    top: 4,
    left: 4,
    zIndex: 2,
  },
  sparkleTopRight: {
    position: 'absolute',
    top: 16,
    right: 2,
    zIndex: 2,
  },
  sparkleBottomRight: {
    position: 'absolute',
    bottom: 12,
    right: 4,
    zIndex: 2,
  },
  taglineWrap: {
    marginTop: 2,
    backgroundColor: '#EFE7D6',
    borderWidth: 2,
    borderColor: '#2C2520',
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 7,
  },
  taglineText: {
    fontFamily: FONTS.monoBold,
    fontSize: 12,
    color: '#2C2520',
    textAlign: 'center',
  },
});
