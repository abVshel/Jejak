import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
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
import type { ViewShotRef } from 'react-native-view-shot';

import {
  normalizeHexColor,
  POLAROID_EXPORT_ASPECT_RATIO_LIST,
  POLAROID_EXPORT_ASPECT_RATIOS,
  POLAROID_EXPORT_PRESET_THEMES,
  POLAROID_EXPORT_TEMPLATE_LIST,
  POLAROID_EXPORT_THEMES,
  POLAROID_STAMP_STYLE_LIST,
  PolaroidExportCard,
  type PolaroidExportAspectRatio,
  type PolaroidExportTemplate,
  type PolaroidExportTheme,
  type PolaroidStampStyle,
} from '@/components/PolaroidExportCard';
import { RetroButton } from '@/components/RetroButton';
import { type PartyCustomCategory } from '@/constants/spotCategories';
import { COLORS, FONTS } from '@/constants/theme';
import { type AlertContextValue, useAlert } from '@/context/AlertContext';
import {
  saveViewShotToGallery,
  shareViewShotPolaroid,
} from '@/lib/polaroidSave';

const HUE_STOPS = Array.from({ length: 24 }, (_, idx) => idx * 15);

const RETRO_PASTEL_SWATCHES = [
  '#FFFFFF',
  '#FAF0CA',
  '#FFD6BA',
  '#F8AD9D',
  '#CDB4DB',
  '#BDE0FE',
  '#D8E2DC',
  '#A3B18A',
  '#264653',
  '#2D2A2E',
] as const;

type ColorToneMode = 'pastel' | 'vivid' | 'dark';

const COLOR_TONE_PRESETS: readonly {
  id: ColorToneMode;
  label: string;
  saturation: number;
  lightness: number;
}[] = [
  { id: 'pastel', label: 'Pastel', saturation: 72, lightness: 84 },
  { id: 'vivid', label: 'Cerah', saturation: 76, lightness: 62 },
  { id: 'dark', label: 'Gelap', saturation: 42, lightness: 24 },
];

function hslToHex(hue: number, saturation: number, lightness: number): string {
  const s = saturation / 100;
  const l = lightness / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;

  if (hue < 60) {
    r = c;
    g = x;
  } else if (hue < 120) {
    r = x;
    g = c;
  } else if (hue < 180) {
    g = c;
    b = x;
  } else if (hue < 240) {
    g = x;
    b = c;
  } else if (hue < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }

  const toHex = (value: number) =>
    Math.round((value + m) * 255)
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();

  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function hexToHue(hex: string): number | null {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return null;
  const r = parseInt(normalized.slice(1, 3), 16) / 255;
  const g = parseInt(normalized.slice(3, 5), 16) / 255;
  const b = parseInt(normalized.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (delta === 0) return 0;

  let hue = 0;
  if (max === r) {
    hue = ((g - b) / delta) % 6;
  } else if (max === g) {
    hue = (b - r) / delta + 2;
  } else {
    hue = (r - g) / delta + 4;
  }
  const degrees = Math.round(hue * 60);
  return degrees < 0 ? degrees + 360 : degrees;
}

/**
 * Manages tap/drag gestures along the Hue spectrum bar cleanly outside React
 * Compiler hook dependency checks.
 */
function createHueSpectrumController(
  onSelectColor: (nextHue: number, nextHex: string) => void,
  onScrubChange: (scrubbing: boolean) => void
) {
  let trackWidth = 240;
  let activeTone: ColorToneMode = 'pastel';
  let isDisabled = false;
  let startLocationX = 0;

  const clampLocationX = (rawX: number) => {
    if (trackWidth <= 0) return 0;
    return Math.max(0, Math.min(trackWidth, rawX));
  };

  const updateFromLocationX = (rawLocationX: number) => {
    if (isDisabled || trackWidth <= 0) return;
    const clampedX = clampLocationX(rawLocationX);
    const ratio = clampedX / trackWidth;
    const nextHue = Math.min(359, Math.round(ratio * 359));
    const toneMeta =
      COLOR_TONE_PRESETS.find((item) => item.id === activeTone) ??
      COLOR_TONE_PRESETS[0];
    const nextHex = hslToHex(nextHue, toneMeta.saturation, toneMeta.lightness);
    onSelectColor(nextHue, nextHex);
  };

  const panResponder = PanResponder.create({
    onStartShouldSetPanResponder: () => !isDisabled,
    onStartShouldSetPanResponderCapture: () => !isDisabled,
    onMoveShouldSetPanResponder: () => !isDisabled,
    onMoveShouldSetPanResponderCapture: () => !isDisabled,
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
    onPanResponderGrant: (evt) => {
      if (isDisabled) return;
      onScrubChange(true);
      const clampedStart = clampLocationX(evt.nativeEvent.locationX);
      startLocationX = clampedStart;
      updateFromLocationX(clampedStart);
    },
    onPanResponderMove: (evt, gestureState) => {
      if (isDisabled) return;
      const nativeX = evt.nativeEvent.locationX;
      const deltaX = startLocationX + gestureState.dx;
      const resolvedX =
        Number.isFinite(nativeX) && Math.abs(nativeX - deltaX) < 48
          ? nativeX
          : deltaX;
      updateFromLocationX(resolvedX);
    },
    onPanResponderRelease: () => {
      onScrubChange(false);
    },
    onPanResponderTerminate: () => {
      onScrubChange(false);
    },
  });

  return {
    panHandlers: panResponder.panHandlers,
    setTrackWidth: (nextWidth: number) => {
      if (nextWidth > 0) {
        trackWidth = nextWidth;
      }
    },
    setTone: (nextTone: ColorToneMode) => {
      activeTone = nextTone;
    },
    setDisabled: (disabled: boolean) => {
      isDisabled = disabled;
    },
  };
}

export interface PolaroidExportModalProps {
  visible: boolean;
  placeName: string;
  photoUrl: string;
  areaName?: string | null;
  locationName?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  category?: string | null;
  caption?: string | null;
  authorName: string;
  partyName?: string | null;
  formattedDate: string;
  customCategories?: readonly PartyCustomCategory[] | null;
  onClose: () => void;
}

/**
 * Interactive preview & frame-customization modal shown before exporting a
 * spot card into the device photo gallery.
 */
export function PolaroidExportModal({
  visible,
  placeName,
  photoUrl,
  areaName,
  locationName,
  latitude,
  longitude,
  category,
  caption,
  authorName,
  partyName,
  formattedDate,
  customCategories,
  onClose,
}: PolaroidExportModalProps) {
  const { showAlert } = useAlert();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const exportCardRef = useRef<ViewShotRef | null>(null);
  const modalScale = useAnimatedValue(0.92);

  const [aspectRatio, setAspectRatio] =
    useState<PolaroidExportAspectRatio>('default');
  const [theme, setTheme] = useState<PolaroidExportTheme>('classic');
  const [template, setTemplate] = useState<PolaroidExportTemplate>('polos');
  const [stampStyle, setStampStyle] = useState<PolaroidStampStyle>('none');
  const [customHue, setCustomHue] = useState(32);
  const [colorTone, setColorTone] = useState<ColorToneMode>('pastel');
  const [customColor, setCustomColor] = useState('#FFE5D9');
  const [hexInput, setHexInput] = useState('#FFE5D9');
  const [colorPickerOpen, setColorPickerOpen] = useState(false);

  const [showLocation, setShowLocation] = useState(true);
  const [showCategory, setShowCategory] = useState(true);
  const [showPartyStamp, setShowPartyStamp] = useState(true);
  const [isScrubbingHue, setIsScrubbingHue] = useState(false);
  const [cardHeight, setCardHeight] = useState(450);
  const [exportAction, setExportAction] = useState<'idle' | 'save' | 'share'>(
    'idle'
  );
  const saving = exportAction !== 'idle';

  const [hueController] = useState(() =>
    createHueSpectrumController(
      (nextHue, nextHex) => {
        setCustomHue(nextHue);
        setCustomColor(nextHex);
        setHexInput(nextHex);
        setTheme('custom');
      },
      (scrubbing) => {
        setIsScrubbingHue(scrubbing);
      }
    )
  );

  useEffect(() => {
    hueController.setTone(colorTone);
  }, [colorTone, hueController]);

  useEffect(() => {
    hueController.setDisabled(saving);
  }, [saving, hueController]);

  const controlsScrollEnabled = !(
    isScrubbingHue &&
    colorPickerOpen &&
    visible &&
    !saving
  );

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

  const activeCardWidth = POLAROID_EXPORT_ASPECT_RATIOS[aspectRatio].cardWidth;
  const modalMaxWidth = Math.min(windowWidth - 24, 420);
  const modalMaxHeight = Math.max(
    420,
    windowHeight - insets.top - insets.bottom - 20
  );
  const previewTrayInnerWidth = Math.max(220, modalMaxWidth - 52);
  const widthScale = Math.min(0.82, previewTrayInnerWidth / activeCardWidth);
  const maxPreviewHeight = Math.max(175, Math.min(245, windowHeight * 0.29));
  const heightScale =
    cardHeight > 0 ? Math.min(1, maxPreviewHeight / cardHeight) : 1;
  const previewScale = Math.min(widthScale, heightScale);

  const scaledWidth = activeCardWidth * previewScale;
  const scaledHeight = cardHeight * previewScale;

  const activeThemeSwatchColor =
    theme === 'custom'
      ? customColor
      : POLAROID_EXPORT_THEMES[theme].background;
  const activeHueTone =
    COLOR_TONE_PRESETS.find((item) => item.id === colorTone) ??
    COLOR_TONE_PRESETS[0];

  const handleRequestClose = () => {
    if (saving) return;
    void Haptics.selectionAsync().catch(() => {});
    setIsScrubbingHue(false);
    onClose();
  };

  const handleSelectAspectRatio = (nextRatio: PolaroidExportAspectRatio) => {
    if (saving || aspectRatio === nextRatio) return;
    void Haptics.selectionAsync().catch(() => {});
    setAspectRatio(nextRatio);
  };

  const handleSelectPresetTheme = (
    nextTheme: Exclude<PolaroidExportTheme, 'custom'>
  ) => {
    if (saving) return;
    void Haptics.selectionAsync().catch(() => {});
    setIsScrubbingHue(false);
    setTheme(nextTheme);
    setColorPickerOpen(false);
  };

  const handleToggleColorPicker = () => {
    if (saving) return;
    void Haptics.selectionAsync().catch(() => {});
    setIsScrubbingHue(false);
    setTheme('custom');
    setColorPickerOpen((prev) => !prev);
  };

  const handleSelectTone = (nextTone: ColorToneMode) => {
    if (saving) return;
    void Haptics.selectionAsync().catch(() => {});
    const toneMeta =
      COLOR_TONE_PRESETS.find((item) => item.id === nextTone) ??
      COLOR_TONE_PRESETS[0];
    const nextHex = hslToHex(
      customHue,
      toneMeta.saturation,
      toneMeta.lightness
    );
    setColorTone(nextTone);
    setCustomColor(nextHex);
    setHexInput(nextHex);
    setTheme('custom');
  };

  const handleSelectSwatch = (hex: string) => {
    if (saving) return;
    void Haptics.selectionAsync().catch(() => {});
    const parsedHue = hexToHue(hex);
    if (parsedHue !== null) {
      setCustomHue(parsedHue);
    }
    setCustomColor(hex);
    setHexInput(hex);
    setTheme('custom');
  };

  const handleChangeHexInput = (rawText: string) => {
    const upper = rawText.toUpperCase();
    const formatted = upper.startsWith('#') ? upper : `#${upper}`;
    const trimmed = formatted.slice(0, 7);
    setHexInput(trimmed);

    const validHex = normalizeHexColor(trimmed);
    if (validHex) {
      setCustomColor(validHex);
      const parsedHue = hexToHue(validHex);
      if (parsedHue !== null) {
        setCustomHue(parsedHue);
      }
      setTheme('custom');
    }
  };

  const handleSelectTemplate = (nextTemplate: PolaroidExportTemplate) => {
    if (saving || template === nextTemplate) return;
    void Haptics.selectionAsync().catch(() => {});
    setTemplate(nextTemplate);
  };

  const handleSelectStampStyle = (nextStampStyle: PolaroidStampStyle) => {
    if (saving || stampStyle === nextStampStyle) return;
    void Haptics.selectionAsync().catch(() => {});
    setStampStyle(nextStampStyle);
  };

  const handleToggleLocation = () => {
    if (saving) return;
    void Haptics.selectionAsync().catch(() => {});
    setShowLocation((prev) => !prev);
  };

  const handleToggleCategory = () => {
    if (saving) return;
    void Haptics.selectionAsync().catch(() => {});
    setShowCategory((prev) => !prev);
  };

  const handleTogglePartyStamp = () => {
    if (saving) return;
    void Haptics.selectionAsync().catch(() => {});
    setShowPartyStamp((prev) => !prev);
  };

  const handleDownloadToGallery = async () => {
    if (saving) return;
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
      await saveViewShotToGallery(exportCardRef, placeName, handleModalAlert);
      if (!alertQueued) {
        onClose();
      }
    } finally {
      setExportAction('idle');
    }
  };

  const handleSharePolaroid = async () => {
    if (saving) return;
    void Haptics.selectionAsync().catch(() => {});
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
      await shareViewShotPolaroid(exportCardRef, placeName, handleModalAlert);
      if (!alertQueued) {
        onClose();
      }
    } finally {
      setExportAction('idle');
    }
  };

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
                <Text style={styles.eyebrow}>CETAK KENANGAN</Text>
                <Text style={styles.modalTitle}>PRATINJAU POLAROID</Text>
              </View>

              <Pressable
                onPress={handleRequestClose}
                disabled={saving}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Tutup pratinjau polaroid"
                style={({ pressed }) => [
                  styles.closeButton,
                  pressed && !saving && styles.pressedFade,
                ]}
              >
                <Text style={styles.closeText}>✕</Text>
              </Pressable>
            </View>

            <View style={styles.previewStage}>
              <View
                style={[
                  styles.scaledSlot,
                  { width: scaledWidth, height: scaledHeight },
                ]}
              >
                <View style={{ transform: [{ scale: previewScale }] }}>
                  <PolaroidExportCard
                    containerRef={exportCardRef}
                    placeName={placeName}
                    photoUrl={photoUrl}
                    areaName={areaName ?? locationName}
                    latitude={latitude}
                    longitude={longitude}
                    category={category}
                    caption={caption}
                    authorName={authorName}
                    partyName={partyName}
                    formattedDate={formattedDate}
                    customCategories={customCategories}
                    theme={theme}
                    customBackgroundColor={customColor}
                    aspectRatio={aspectRatio}
                    template={template}
                    stampStyle={stampStyle}
                    showLocation={showLocation}
                    showCategory={showCategory}
                    showPartyStamp={showPartyStamp}
                    onCardLayout={(_, nextHeight) => {
                      if (Math.abs(nextHeight - cardHeight) > 1) {
                        setCardHeight(nextHeight);
                      }
                    }}
                  />
                </View>
              </View>
            </View>

            <ScrollView
              style={styles.controlsScroll}
              scrollEnabled={controlsScrollEnabled}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.controlsScrollContent}
              keyboardShouldPersistTaps="handled"
              bounces={false}
            >

              <View style={styles.controlSection}>
                <Text style={styles.sectionLabel}>RASIO BINGKAI</Text>
                <View style={styles.ratioRows}>
                  {[
                    POLAROID_EXPORT_ASPECT_RATIO_LIST.slice(0, 2),
                    POLAROID_EXPORT_ASPECT_RATIO_LIST.slice(2, 4),
                  ].map((pair, rowIndex) => (
                    <View key={`ratio-row-${rowIndex}`} style={styles.ratioRow}>
                      {pair.map((item) => {
                        const isActive = aspectRatio === item.id;
                        return (
                          <Pressable
                            key={item.id}
                            onPress={() => handleSelectAspectRatio(item.id)}
                            disabled={saving}
                            accessibilityRole="button"
                            accessibilityLabel={`Rasio ${item.label}`}
                            style={({ pressed }) => [
                              styles.ratioPill,
                              isActive && styles.pillActive,
                              pressed && !saving && styles.pressedFade,
                            ]}
                          >
                            <Text
                              style={[
                                styles.pillText,
                                isActive && styles.pillTextActive,
                              ]}
                              numberOfLines={1}
                            >
                              {item.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ))}
                </View>
              </View>

              <View style={styles.controlSection}>
                <Text style={styles.sectionLabel}>TEMA BINGKAI</Text>
                <View style={styles.themeRow}>
                  {POLAROID_EXPORT_PRESET_THEMES.map((item) => {
                    const isActive = theme === item.id;
                    return (
                      <Pressable
                        key={item.id}
                        onPress={() => handleSelectPresetTheme(item.id)}
                        disabled={saving}
                        accessibilityRole="button"
                        accessibilityLabel={`Tema ${item.label}`}
                        style={({ pressed }) => [
                          styles.themePill,
                          isActive && styles.pillActive,
                          pressed && !saving && styles.pressedFade,
                        ]}
                      >
                        <View
                          style={[
                            styles.themeSwatch,
                            {
                              backgroundColor: item.background,
                              borderColor: item.border,
                            },
                          ]}
                        />
                        <Text
                          style={[
                            styles.pillText,
                            isActive && styles.pillTextActive,
                          ]}
                        >
                          {item.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Pressable
                  onPress={handleToggleColorPicker}
                  disabled={saving}
                  accessibilityRole="button"
                  accessibilityLabel="Pilih warna kustom bingkai"
                  style={({ pressed }) => [
                    styles.customColorTrigger,
                    theme === 'custom' && styles.pillActive,
                    pressed && !saving && styles.pressedFade,
                  ]}
                >
                  <View style={styles.customColorTriggerLeft}>
                    <View
                      style={[
                        styles.activeColorCircle,
                        { backgroundColor: activeThemeSwatchColor },
                      ]}
                    />
                    <Text
                      style={[
                        styles.pillText,
                        theme === 'custom' && styles.pillTextActive,
                      ]}
                    >
                      Pilih Warna
                    </Text>
                  </View>

                  <View style={styles.customColorTriggerRight}>
                    {theme === 'custom' ? (
                      <View style={styles.hexMiniBadge}>
                        <Text style={styles.hexMiniBadgeText}>
                          {customColor}
                        </Text>
                      </View>
                    ) : null}
                    <Ionicons
                      name={colorPickerOpen ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      color={COLORS.ink}
                    />
                  </View>
                </Pressable>

                {colorPickerOpen ? (
                  <View style={styles.colorPickerPanel}>
                    <View
                      onLayout={(evt) => {
                        hueController.setTrackWidth(
                          evt.nativeEvent.layout.width
                        );
                      }}
                      {...hueController.panHandlers}
                      hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                      style={styles.hueTrackWrapper}
                    >
                      <View
                        pointerEvents="none"
                        style={styles.hueSpectrumTrack}
                      >
                        {HUE_STOPS.map((hueStop) => (
                          <View
                            key={hueStop}
                            style={[
                              styles.hueSegment,
                              {
                                backgroundColor: `hsl(${hueStop}, ${activeHueTone.saturation}%, ${activeHueTone.lightness}%)`,
                              },
                            ]}
                          />
                        ))}
                      </View>
                      <View
                        pointerEvents="none"
                        style={[
                          styles.hueThumb,
                          {
                            left: `${((customHue / 359) * 100).toFixed(2)}%`,
                            backgroundColor: hslToHex(
                              customHue,
                              activeHueTone.saturation,
                              activeHueTone.lightness
                            ),
                          },
                        ]}
                      />
                    </View>

                    <View style={styles.toneRow}>
                      {COLOR_TONE_PRESETS.map((tone) => {
                        const isToneActive = colorTone === tone.id;
                        return (
                          <Pressable
                            key={tone.id}
                            onPress={() => handleSelectTone(tone.id)}
                            disabled={saving}
                            accessibilityRole="button"
                            accessibilityLabel={`Nada warna ${tone.label}`}
                            style={({ pressed }) => [
                              styles.toneChip,
                              isToneActive && styles.toneChipActive,
                              pressed && !saving && styles.pressedFade,
                            ]}
                          >
                            <Text
                              style={[
                                styles.toneChipText,
                                isToneActive && styles.toneChipTextActive,
                              ]}
                            >
                              {tone.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <View style={styles.swatchRow}>
                      {RETRO_PASTEL_SWATCHES.map((swatchHex) => {
                        const isSwatchActive =
                          theme === 'custom' && customColor === swatchHex;
                        return (
                          <Pressable
                            key={swatchHex}
                            onPress={() => handleSelectSwatch(swatchHex)}
                            disabled={saving}
                            accessibilityRole="button"
                            accessibilityLabel={`Pilih warna ${swatchHex}`}
                            style={({ pressed }) => [
                              styles.swatchDot,
                              { backgroundColor: swatchHex },
                              isSwatchActive && styles.swatchDotActive,
                              pressed && !saving && styles.pressedFade,
                            ]}
                          />
                        );
                      })}
                    </View>

                    <View style={styles.hexInputRow}>
                      <Text style={styles.hexInputLabel}>KODE #HEX</Text>
                      <TextInput
                        value={hexInput}
                        onChangeText={handleChangeHexInput}
                        placeholder="#FFE5D9"
                        placeholderTextColor={COLORS.inkMuted}
                        maxLength={7}
                        autoCapitalize="characters"
                        autoCorrect={false}
                        editable={!saving}
                        accessibilityLabel="Input kode warna hex"
                        style={styles.hexInputField}
                      />
                    </View>
                  </View>
                ) : null}
              </View>

              <View style={styles.controlSection}>
                <Text style={styles.sectionLabel}>TEMPLATE DEKORASI</Text>
                <View style={styles.templateRows}>
                  {[
                    POLAROID_EXPORT_TEMPLATE_LIST.slice(0, 2),
                    POLAROID_EXPORT_TEMPLATE_LIST.slice(2, 4),
                    POLAROID_EXPORT_TEMPLATE_LIST.slice(4),
                  ]
                    .filter((pair) => pair.length > 0)
                    .map((pair, rowIndex) => (
                      <View
                        key={`tpl-row-${rowIndex}`}
                        style={styles.templateRow}
                      >
                        {pair.map((item) => {
                          const isActive = template === item.id;
                          return (
                            <Pressable
                              key={item.id}
                              onPress={() => handleSelectTemplate(item.id)}
                              disabled={saving}
                              accessibilityRole="button"
                              accessibilityLabel={`Template ${item.label}`}
                              style={({ pressed }) => [
                                styles.templatePill,
                                isActive && styles.pillActive,
                                pressed && !saving && styles.pressedFade,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.pillText,
                                  isActive && styles.pillTextActive,
                                ]}
                                numberOfLines={1}
                              >
                                {item.label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    ))}
                </View>
              </View>

              <View style={styles.controlSection}>
                <Text style={styles.sectionLabel}>GAYA CAP / STEMPEL</Text>
                <View style={styles.stampRow}>
                  {POLAROID_STAMP_STYLE_LIST.map((item) => {
                    const isActive = stampStyle === item.id;
                    return (
                      <Pressable
                        key={item.id}
                        onPress={() => handleSelectStampStyle(item.id)}
                        disabled={saving}
                        accessibilityRole="button"
                        accessibilityLabel={`Gaya cap ${item.label}`}
                        style={({ pressed }) => [
                          styles.stampPill,
                          isActive && styles.pillActive,
                          pressed && !saving && styles.pressedFade,
                        ]}
                      >
                        <Text
                          style={[
                            styles.stampPillText,
                            isActive && styles.pillTextActive,
                          ]}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.78}
                        >
                          {item.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.controlSection}>
                <Text style={styles.sectionLabel}>ELEMEN KARTU</Text>
                <View style={styles.toggleRow}>
                  <Pressable
                    onPress={handleToggleLocation}
                    disabled={saving}
                    accessibilityRole="button"
                    accessibilityLabel="Tampilkan atau sembunyikan lokasi"
                    style={({ pressed }) => [
                      styles.toggleChip,
                      showLocation && styles.toggleChipActive,
                      pressed && !saving && styles.pressedFade,
                    ]}
                  >
                    <Ionicons
                      name={showLocation ? 'checkbox' : 'square-outline'}
                      size={15}
                      color={COLORS.ink}
                    />
                    <Text
                      style={styles.toggleChipText}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.78}
                    >
                      Lokasi
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={handleToggleCategory}
                    disabled={saving}
                    accessibilityRole="button"
                    accessibilityLabel="Tampilkan atau sembunyikan kategori"
                    style={({ pressed }) => [
                      styles.toggleChip,
                      showCategory && styles.toggleChipActive,
                      pressed && !saving && styles.pressedFade,
                    ]}
                  >
                    <Ionicons
                      name={showCategory ? 'checkbox' : 'square-outline'}
                      size={15}
                      color={COLORS.ink}
                    />
                    <Text
                      style={styles.toggleChipText}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.78}
                    >
                      Kategori
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={handleTogglePartyStamp}
                    disabled={saving}
                    accessibilityRole="button"
                    accessibilityLabel="Tampilkan atau sembunyikan stempel party"
                    style={({ pressed }) => [
                      styles.toggleChip,
                      showPartyStamp && styles.toggleChipActive,
                      pressed && !saving && styles.pressedFade,
                    ]}
                  >
                    <Ionicons
                      name={showPartyStamp ? 'checkbox' : 'square-outline'}
                      size={15}
                      color={COLORS.ink}
                    />
                    <Text
                      style={styles.toggleChipText}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.78}
                    >
                      Stempel Party
                    </Text>
                  </Pressable>
                </View>
              </View>
            </ScrollView>

            <View style={styles.footerActions}>
              <RetroButton
                title="BATAL"
                onPress={handleRequestClose}
                disabled={saving}
                size="sm"
                variant="surface"
                style={styles.cancelButton}
              />
              <RetroButton
                title={exportAction === 'share' ? 'PROSES...' : 'BAGIKAN'}
                onPress={() => void handleSharePolaroid()}
                disabled={saving}
                loading={exportAction === 'share'}
                size="sm"
                variant="primary"
                style={styles.shareButton}
              />
              <RetroButton
                title={exportAction === 'save' ? 'SIMPAN...' : 'SIMPAN'}
                onPress={() => void handleDownloadToGallery()}
                disabled={saving}
                loading={exportAction === 'save'}
                size="sm"
                variant="success"
                style={styles.downloadButton}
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
    backgroundColor: 'rgba(45, 42, 46, 0.62)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 13,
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
    backgroundColor: COLORS.ink,
    borderRadius: 16,
  },
  modalCard: {
    maxHeight: '100%',
    backgroundColor: COLORS.background,
    borderWidth: 2.5,
    borderColor: COLORS.ink,
    borderRadius: 16,
    padding: 15,
    gap: 10,
  },
  headerRow: {
    flexShrink: 0,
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
    color: COLORS.primary,
    letterSpacing: 1,
    includeFontPadding: false,
  },
  modalTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 14,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  closeButton: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 11,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  pressedFade: {
    opacity: 0.75,
  },
  previewStage: {
    flexShrink: 0,
    backgroundColor: '#E5DDD0',
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlsScroll: {
    flexShrink: 1,
  },
  controlsScrollContent: {
    gap: 12,
    paddingHorizontal: 2,
    paddingTop: 2,
    paddingBottom: 6,
  },
  scaledSlot: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  controlSection: {
    gap: 6,
  },
  sectionLabel: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10,
    color: COLORS.inkMuted,
    includeFontPadding: false,
  },
  ratioRows: {
    gap: 7,
  },
  ratioRow: {
    flexDirection: 'row',
    gap: 7,
  },
  ratioPill: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingVertical: 7,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  themeRow: {
    flexDirection: 'row',
    gap: 7,
  },
  themePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 7,
  },
  themeSwatch: {
    width: 13,
    height: 13,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  pillActive: {
    backgroundColor: '#E9B84A',
  },
  pillText: {
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  pillTextActive: {
    color: COLORS.ink,
  },
  customColorTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  customColorTriggerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  customColorTriggerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  activeColorCircle: {
    width: 16,
    height: 16,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
  },
  hexMiniBadge: {
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  hexMiniBadgeText: {
    fontFamily: FONTS.monoBold,
    fontSize: 10,
    color: COLORS.ink,
  },
  colorPickerPanel: {
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 12,
    padding: 10,
    gap: 9,
  },
  hueTrackWrapper: {
    position: 'relative',
    justifyContent: 'center',
    height: 32,
  },
  hueSpectrumTrack: {
    flexDirection: 'row',
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    overflow: 'hidden',
  },
  hueSegment: {
    flex: 1,
    height: '100%',
  },
  hueThumb: {
    position: 'absolute',
    marginLeft: -11,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2.5,
    borderColor: COLORS.ink,
    top: 5,
  },
  toneRow: {
    flexDirection: 'row',
    gap: 6,
  },
  toneChip: {
    flex: 1,
    backgroundColor: COLORS.background,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 8,
    paddingVertical: 4,
    alignItems: 'center',
  },
  toneChipActive: {
    backgroundColor: '#FAF0C8',
    borderWidth: 2,
  },
  toneChipText: {
    fontFamily: FONTS.monoBold,
    fontSize: 10.5,
    color: COLORS.inkMuted,
  },
  toneChipTextActive: {
    color: COLORS.ink,
  },
  swatchRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 6,
  },
  swatchDot: {
    width: 24,
    height: 24,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
  },
  swatchDotActive: {
    borderWidth: 3,
    transform: [{ scale: 1.12 }],
  },
  hexInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  hexInputLabel: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9.5,
    color: COLORS.inkMuted,
    includeFontPadding: false,
  },
  hexInputField: {
    flex: 1,
    height: 36,
    backgroundColor: COLORS.background,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 8,
    paddingHorizontal: 10,
    fontFamily: FONTS.monoBold,
    fontSize: 12.5,
    color: COLORS.ink,
  },
  templateRows: {
    gap: 7,
  },
  templateRow: {
    flexDirection: 'row',
    gap: 7,
  },
  templatePill: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stampRow: {
    flexDirection: 'row',
    gap: 6,
  },
  stampPill: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 4,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stampPillText: {
    fontFamily: FONTS.monoBold,
    fontSize: 10.5,
    color: COLORS.inkMuted,
  },
  toggleRow: {
    flexDirection: 'row',
    gap: 6,
  },
  toggleChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 7,
  },
  toggleChipActive: {
    backgroundColor: '#FAF0C8',
  },
  toggleChipText: {
    flexShrink: 1,
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: COLORS.ink,
  },
  footerActions: {
    flexShrink: 0,
    flexDirection: 'row',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1.5,
    borderTopColor: COLORS.surfaceMuted,
  },
  cancelButton: {
    flex: 0.85,
  },
  shareButton: {
    flex: 1.1,
  },
  downloadButton: {
    flex: 1.15,
  },
});
