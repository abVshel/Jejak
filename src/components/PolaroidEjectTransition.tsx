import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useAnimatedValue,
  View,
} from 'react-native';

import {
  FilteredSpotImage,
  type SpotPhotoFilter,
} from '@/components/FilteredSpotImage';
import { FONTS } from '@/constants/theme';
import {
  playPolaroidShutterEjectSound,
  type RetroAudioController,
} from '@/lib/retroAudio';

const RETRO_BG = '#FAF6EE';
const RETRO_FLASH = '#FFFDF8';
const RETRO_INK = '#2C2520';
const RETRO_GOLD = '#E8B84B';
const RETRO_SAGE = '#5B8A72';
const RETRO_CORAL = '#C85A48';
const RETRO_SLOT = '#161210';

const POLAROID_TRAVEL_START_Y = -196;
const POLAROID_TRAVEL_END_Y = 12;
const FLASH_DURATION_MS = 250;
const EJECT_DELAY_MS = 200;
const EJECT_DURATION_MS = 1120;
const DEVELOP_DELAY_MS = 260;
const DEVELOP_DURATION_MS = 1160;
const AUTO_EXIT_AT_MS = 1420;
const EXIT_FADE_DURATION_MS = 150;

export interface PolaroidEjectTransitionProps {
  visible: boolean;
  photoUri: string;
  filter?: SpotPhotoFilter;
  muted?: boolean;
  onComplete: () => void;
}

/**
 * Full-screen 1.5s "Polaroid Flash & Eject" interlude displayed right after
 * snapping or selecting a photo, sliding a developing instant print out of a
 * flat-retro Jejak camera before opening the spot naming/description form.
 */
export function PolaroidEjectTransition({
  visible,
  photoUri,
  filter = 'original',
  muted = false,
  onComplete,
}: PolaroidEjectTransitionProps) {
  const overlayOpacity = useAnimatedValue(1);
  const flashOpacity = useAnimatedValue(0.98);
  const cameraScale = useAnimatedValue(0.96);
  const polaroidTranslateY = useAnimatedValue(POLAROID_TRAVEL_START_Y);
  const developOverlayOpacity = useAnimatedValue(0.76);

  const isMountedRef = useRef(true);
  const completedRef = useRef(false);
  const exitingRef = useRef(false);
  const sequenceAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const exitAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const autoExitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioControllerRef = useRef<RetroAudioController | null>(null);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const clearTimersAndAnimations = useCallback(() => {
    if (autoExitTimerRef.current !== null) {
      clearTimeout(autoExitTimerRef.current);
      autoExitTimerRef.current = null;
    }
    if (sequenceAnimRef.current) {
      sequenceAnimRef.current.stop();
      sequenceAnimRef.current = null;
    }
    if (exitAnimRef.current) {
      exitAnimRef.current.stop();
      exitAnimRef.current = null;
    }
  }, []);

  const beginSmoothExit = useCallback(() => {
    if (!isMountedRef.current || completedRef.current || exitingRef.current) {
      return;
    }

    exitingRef.current = true;
    if (autoExitTimerRef.current !== null) {
      clearTimeout(autoExitTimerRef.current);
      autoExitTimerRef.current = null;
    }

    const useNativeDriver = Platform.OS !== 'web';
    const exitAnim = Animated.timing(overlayOpacity, {
      toValue: 0,
      duration: EXIT_FADE_DURATION_MS,
      easing: Easing.out(Easing.quad),
      useNativeDriver,
    });

    exitAnimRef.current = exitAnim;
    exitAnim.start(({ finished }) => {
      if (!isMountedRef.current || completedRef.current) {
        return;
      }
      if (finished) {
        completedRef.current = true;
        onCompleteRef.current();
      }
    });
  }, [overlayOpacity]);

  useEffect(() => {
    if (!visible) {
      clearTimersAndAnimations();
      return;
    }

    let effectCancelled = false;
    completedRef.current = false;
    exitingRef.current = false;

    const useNativeDriver = Platform.OS !== 'web';

    overlayOpacity.setValue(1);
    flashOpacity.setValue(0.98);
    cameraScale.setValue(0.95);
    polaroidTranslateY.setValue(POLAROID_TRAVEL_START_Y);
    developOverlayOpacity.setValue(0.76);

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
      () => {}
    );

    if (!muted) {
      void playPolaroidShutterEjectSound().then((controller) => {
        if (effectCancelled || !isMountedRef.current) {
          controller.cleanup();
          return;
        }
        audioControllerRef.current?.cleanup();
        audioControllerRef.current = controller;
      });
    }

    const masterSequence = Animated.parallel([
      Animated.timing(flashOpacity, {
        toValue: 0,
        duration: FLASH_DURATION_MS,
        easing: Easing.out(Easing.quad),
        useNativeDriver,
      }),
      Animated.spring(cameraScale, {
        toValue: 1,
        speed: 22,
        bounciness: 6,
        useNativeDriver,
      }),
      Animated.sequence([
        Animated.delay(EJECT_DELAY_MS),
        Animated.timing(polaroidTranslateY, {
          toValue: POLAROID_TRAVEL_END_Y,
          duration: EJECT_DURATION_MS,
          easing: Easing.out(Easing.cubic),
          useNativeDriver,
        }),
      ]),
      Animated.sequence([
        Animated.delay(DEVELOP_DELAY_MS),
        Animated.timing(developOverlayOpacity, {
          toValue: 0,
          duration: DEVELOP_DURATION_MS,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver,
        }),
      ]),
    ]);

    sequenceAnimRef.current = masterSequence;
    masterSequence.start();

    autoExitTimerRef.current = setTimeout(() => {
      beginSmoothExit();
    }, AUTO_EXIT_AT_MS);

    return () => {
      effectCancelled = true;
      clearTimersAndAnimations();
      if (audioControllerRef.current) {
        audioControllerRef.current.cleanup();
        audioControllerRef.current = null;
      }
    };
  }, [
    visible,
    photoUri,
    muted,
    overlayOpacity,
    flashOpacity,
    cameraScale,
    polaroidTranslateY,
    developOverlayOpacity,
    beginSmoothExit,
    clearTimersAndAnimations,
  ]);

  if (!visible || !photoUri) {
    return null;
  }

  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        styles.backdrop,
        { opacity: overlayOpacity },
      ]}
    >
      <Pressable
        onPress={beginSmoothExit}
        accessibilityRole="button"
        accessibilityLabel="Percepat animasi cetak Polaroid"
        style={styles.pressableStage}
      >
        <View style={styles.stageCenter}>
          <Animated.View
            style={[
              styles.cameraAssembly,
              { transform: [{ scale: cameraScale }] },
            ]}
          >
            {/* Flat-retro instant camera body positioned above ejection slot */}
            <View style={styles.cameraBodyWrapper}>
              <View pointerEvents="none" style={styles.cameraHardShadow} />
              <View style={styles.cameraBody}>
                {/* Cream upper face */}
                <View style={styles.cameraTopDeck}>
                  {/* Viewfinder */}
                  <View style={styles.viewfinderBox}>
                    <View style={styles.viewfinderGlass} />
                    <View style={styles.viewfinderGlint} />
                  </View>

                  {/* Center retro badge & lens barrel */}
                  <View style={styles.cameraCenterGroup}>
                    <View style={styles.lensOuterRing}>
                      <View style={styles.lensGoldRing}>
                        <View style={styles.lensGlass}>
                          <View style={styles.lensMintGlint} />
                          <View style={styles.lensCreamDot} />
                        </View>
                      </View>
                    </View>
                  </View>

                  {/* Gold flash & red indicator */}
                  <View style={styles.flashUnit}>
                    <View style={styles.flashReflector} />
                    <View style={styles.shutterDot} />
                  </View>

                  {/* Classic Jejak retro stripes running below lens */}
                  <View style={styles.rainbowStripeStack}>
                    <View
                      style={[
                        styles.rainbowStripe,
                        { backgroundColor: RETRO_SAGE },
                      ]}
                    />
                    <View
                      style={[
                        styles.rainbowStripe,
                        { backgroundColor: RETRO_GOLD },
                      ]}
                    />
                    <View
                      style={[
                        styles.rainbowStripe,
                        { backgroundColor: RETRO_CORAL },
                      ]}
                    />
                  </View>
                </View>

                {/* Dark bottom lip housing the print ejection slit */}
                <View style={styles.cameraSlotHousing}>
                  <View style={styles.slotBevelLip}>
                    <View style={styles.slotSlitOpening} />
                  </View>
                </View>
              </View>
            </View>

            {/* Clipped slot tray immediately beneath camera housing */}
            <View style={styles.ejectSlotViewport}>
              <Animated.View
                style={[
                  styles.polaroidCardWrap,
                  { transform: [{ translateY: polaroidTranslateY }] },
                ]}
              >
                <View pointerEvents="none" style={styles.polaroidShadow} />
                <View style={styles.polaroidFrame}>
                  <View style={styles.polaroidImageBox}>
                    <FilteredSpotImage
                      uri={photoUri}
                      filter={filter}
                      style={styles.polaroidImage}
                      contentFit="cover"
                    />
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        StyleSheet.absoluteFill,
                        styles.developingFilmMask,
                        { opacity: developOverlayOpacity },
                      ]}
                    />
                  </View>

                  <View style={styles.polaroidChin}>
                    <Text style={styles.polaroidBrandText}>JEJAK • INSTANT</Text>
                  </View>
                </View>
              </Animated.View>
            </View>
          </Animated.View>

          <View style={styles.statusContainer}>
            <View style={styles.statusPill}>
              <Text style={styles.statusText}>MENCETAK JEJAK...</Text>
            </View>
            <Text style={styles.tapSkipHint}>Ketuk layar untuk lanjut</Text>
          </View>
        </View>

        {/* Phase 1 camera flash veil */}
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            styles.flashOverlay,
            { opacity: flashOpacity },
          ]}
        />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    zIndex: 50,
    elevation: 30,
    backgroundColor: RETRO_BG,
  },
  pressableStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  stageCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    maxWidth: 320,
    gap: 20,
  },
  cameraAssembly: {
    alignItems: 'center',
    width: 224,
  },
  cameraBodyWrapper: {
    position: 'relative',
    width: 224,
    paddingRight: 4,
    paddingBottom: 4,
    zIndex: 2,
  },
  cameraHardShadow: {
    position: 'absolute',
    top: 4,
    left: 4,
    right: 0,
    bottom: 0,
    backgroundColor: RETRO_INK,
    borderRadius: 18,
  },
  cameraBody: {
    borderWidth: 2.5,
    borderColor: RETRO_INK,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#FFFDF8',
  },
  cameraTopDeck: {
    height: 112,
    backgroundColor: '#FFF9EC',
    paddingHorizontal: 14,
    paddingTop: 14,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    position: 'relative',
  },
  viewfinderBox: {
    width: 30,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: RETRO_INK,
    backgroundColor: '#48403A',
    padding: 3,
    position: 'relative',
  },
  viewfinderGlass: {
    flex: 1,
    borderRadius: 2,
    backgroundColor: '#2B2522',
  },
  viewfinderGlint: {
    position: 'absolute',
    top: 5,
    left: 6,
    width: 6,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#FFF9EC',
    opacity: 0.75,
  },
  cameraCenterGroup: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -2,
    zIndex: 2,
  },
  lensOuterRing: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 2.5,
    borderColor: RETRO_INK,
    backgroundColor: RETRO_INK,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 5,
  },
  lensGoldRing: {
    width: '100%',
    height: '100%',
    borderRadius: 999,
    borderWidth: 2,
    borderColor: RETRO_GOLD,
    backgroundColor: '#3A312B',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 6,
  },
  lensGlass: {
    width: '100%',
    height: '100%',
    borderRadius: 999,
    backgroundColor: RETRO_SLOT,
    borderWidth: 1.5,
    borderColor: '#544943',
    position: 'relative',
  },
  lensMintGlint: {
    position: 'absolute',
    top: 7,
    left: 8,
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: RETRO_SAGE,
    opacity: 0.85,
  },
  lensCreamDot: {
    position: 'absolute',
    bottom: 9,
    right: 9,
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: RETRO_FLASH,
    opacity: 0.8,
  },
  flashUnit: {
    width: 34,
    alignItems: 'center',
    gap: 6,
  },
  flashReflector: {
    width: 34,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: RETRO_INK,
    backgroundColor: RETRO_GOLD,
  },
  shutterDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: RETRO_INK,
    backgroundColor: RETRO_CORAL,
  },
  rainbowStripeStack: {
    position: 'absolute',
    left: 96,
    right: 96,
    bottom: 0,
    top: 66,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 2,
    zIndex: 1,
  },
  rainbowStripe: {
    flex: 1,
    borderLeftWidth: 0.5,
    borderRightWidth: 0.5,
    borderColor: RETRO_INK,
  },
  cameraSlotHousing: {
    height: 34,
    backgroundColor: RETRO_INK,
    borderTopWidth: 2,
    borderTopColor: RETRO_INK,
    paddingHorizontal: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  slotBevelLip: {
    width: '100%',
    height: 14,
    borderRadius: 5,
    backgroundColor: '#3A312B',
    borderWidth: 1.5,
    borderColor: '#1E1916',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  slotSlitOpening: {
    width: '100%',
    height: 6,
    borderRadius: 3,
    backgroundColor: RETRO_SLOT,
  },
  ejectSlotViewport: {
    width: 196,
    height: 204,
    marginTop: -8,
    overflow: 'hidden',
    alignItems: 'center',
    zIndex: 1,
  },
  polaroidCardWrap: {
    position: 'relative',
    width: 168,
    paddingRight: 3,
    paddingBottom: 3,
  },
  polaroidShadow: {
    position: 'absolute',
    top: 3,
    left: 3,
    right: 0,
    bottom: 0,
    backgroundColor: RETRO_INK,
    borderRadius: 8,
  },
  polaroidFrame: {
    backgroundColor: '#FFFDF9',
    borderWidth: 2,
    borderColor: RETRO_INK,
    borderRadius: 8,
    padding: 9,
    paddingBottom: 12,
    gap: 8,
  },
  polaroidImageBox: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: RETRO_INK,
    overflow: 'hidden',
    backgroundColor: RETRO_SLOT,
    position: 'relative',
  },
  polaroidImage: {
    width: '100%',
    height: '100%',
  },
  developingFilmMask: {
    backgroundColor: '#1E1916',
  },
  polaroidChin: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 2,
  },
  polaroidBrandText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9,
    letterSpacing: 1,
    color: RETRO_INK,
    includeFontPadding: false,
  },
  statusContainer: {
    alignItems: 'center',
    gap: 8,
  },
  statusPill: {
    backgroundColor: RETRO_GOLD,
    borderWidth: 2,
    borderColor: RETRO_INK,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  statusText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 12,
    letterSpacing: 1.1,
    color: RETRO_INK,
    includeFontPadding: false,
  },
  tapSkipHint: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: '#6E635B',
  },
  flashOverlay: {
    backgroundColor: RETRO_FLASH,
    zIndex: 20,
  },
});
