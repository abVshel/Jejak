import * as Haptics from 'expo-haptics';
import {
  ActivityIndicator,
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useAnimatedValue,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { COLORS, FONTS, RETRO_BORDER, RETRO_SHADOW_OFFSET } from '@/constants/theme';

export type RetroButtonVariant =
  | 'primary'
  | 'secondary'
  | 'success'
  | 'gold'
  | 'surface'
  | 'muted';
export type RetroButtonSize = 'md' | 'sm';

export interface RetroButtonProps {
  title: string;
  onPress: () => void;
  variant?: RetroButtonVariant;
  size?: RetroButtonSize;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
}

const VARIANT_STYLES: Record<
  RetroButtonVariant,
  { backgroundColor: string; textColor: string }
> = {
  primary: {
    backgroundColor: COLORS.primary,
    textColor: COLORS.surface,
  },
  secondary: {
    backgroundColor: COLORS.secondary,
    textColor: COLORS.surface,
  },
  success: {
    backgroundColor: COLORS.success,
    textColor: COLORS.surface,
  },
  gold: {
    backgroundColor: COLORS.gold,
    textColor: COLORS.ink,
  },
  surface: {
    backgroundColor: COLORS.surface,
    textColor: COLORS.ink,
  },
  muted: {
    backgroundColor: COLORS.surfaceMuted,
    textColor: COLORS.ink,
  },
};

const SPRING_CONFIG = {
  useNativeDriver: Platform.OS !== 'web',
  speed: 48,
  bounciness: 4,
} as const;

/**
 * Tactile 3D retro handheld console button with a solid bottom hard shadow
 * and spring-animated press physics paired with light haptic feedback.
 */
export function RetroButton({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  style,
}: RetroButtonProps) {
  const isDisabled = disabled || loading;
  const isSmall = size === 'sm';
  const translateY = useAnimatedValue(0);
  const palette = disabled
    ? { backgroundColor: COLORS.surfaceMuted, textColor: COLORS.inkMuted }
    : VARIANT_STYLES[variant];

  const handlePressIn = () => {
    if (isDisabled) return;

    Animated.spring(translateY, {
      toValue: RETRO_SHADOW_OFFSET,
      ...SPRING_CONFIG,
    }).start();

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  };

  const handlePressOut = () => {
    Animated.spring(translateY, {
      toValue: 0,
      ...SPRING_CONFIG,
    }).start();
  };

  return (
    <Pressable
      onPress={onPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={[styles.container, style]}
    >
      <View pointerEvents="none" style={styles.shadow} />
      <Animated.View
        style={[
          styles.face,
          isSmall && styles.faceSmall,
          {
            backgroundColor: palette.backgroundColor,
            transform: [{ translateY }],
          },
        ]}
      >
        <View style={styles.contentRow}>
          {loading ? (
            <ActivityIndicator size="small" color={palette.textColor} />
          ) : null}
          <Text
            style={[
              styles.label,
              isSmall && styles.labelSmall,
              { color: palette.textColor },
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
          >
            {title}
          </Text>
        </View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    paddingBottom: RETRO_SHADOW_OFFSET,
  },
  shadow: {
    position: 'absolute',
    top: RETRO_SHADOW_OFFSET,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.ink,
    borderRadius: RETRO_BORDER.borderRadius,
  },
  face: {
    ...RETRO_BORDER,
    minHeight: 50,
    paddingHorizontal: 20,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  faceSmall: {
    minHeight: 40,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  label: {
    flexShrink: 1,
    fontFamily: FONTS.pixelBold,
    fontSize: 14,
    letterSpacing: 0.8,
    textAlign: 'center',
    includeFontPadding: false,
  },
  labelSmall: {
    fontSize: 11,
    letterSpacing: 0.6,
  },
});
