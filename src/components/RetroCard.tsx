import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { COLORS, RETRO_BORDER, RETRO_SHADOW_OFFSET } from '@/constants/theme';

export interface RetroCardProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
}

const OUTER_LAYOUT_KEYS = new Set<keyof ViewStyle>([
  'alignSelf',
  'bottom',
  'flex',
  'flexBasis',
  'flexGrow',
  'flexShrink',
  'left',
  'margin',
  'marginBottom',
  'marginEnd',
  'marginHorizontal',
  'marginLeft',
  'marginRight',
  'marginStart',
  'marginTop',
  'marginVertical',
  'maxWidth',
  'minWidth',
  'position',
  'right',
  'top',
  'width',
  'zIndex',
]);

function partitionCardStyle(style?: StyleProp<ViewStyle>): {
  outerStyle: ViewStyle;
  innerStyle: ViewStyle;
} {
  const flat = StyleSheet.flatten(style);
  if (!flat) {
    return { outerStyle: {}, innerStyle: {} };
  }

  const outerStyle: Record<string, unknown> = {};
  const innerStyle: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(flat)) {
    if (value === undefined) continue;
    if (OUTER_LAYOUT_KEYS.has(key as keyof ViewStyle)) {
      outerStyle[key] = value;
    } else {
      innerStyle[key] = value;
    }
  }

  return {
    outerStyle: outerStyle as ViewStyle,
    innerStyle: innerStyle as ViewStyle,
  };
}

/**
 * RPG dialogue-box wrapper card with soft ivory surface, crisp charcoal
 * border, and a solid 4px bottom-right hard shadow.
 */
export function RetroCard({ children, style, contentStyle }: RetroCardProps) {
  const { outerStyle, innerStyle } = partitionCardStyle(style);
  const resolvedRadius =
    typeof innerStyle.borderRadius === 'number'
      ? innerStyle.borderRadius
      : RETRO_BORDER.borderRadius;

  return (
    <View style={[styles.container, outerStyle]}>
      <View
        pointerEvents="none"
        style={[styles.shadow, { borderRadius: resolvedRadius }]}
      />
      <View style={[styles.card, innerStyle, contentStyle]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    paddingRight: RETRO_SHADOW_OFFSET,
    paddingBottom: RETRO_SHADOW_OFFSET,
  },
  shadow: {
    position: 'absolute',
    top: RETRO_SHADOW_OFFSET,
    left: RETRO_SHADOW_OFFSET,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.ink,
  },
  card: {
    ...RETRO_BORDER,
    backgroundColor: COLORS.surface,
    padding: 16,
  },
});
