/**
 * Cozy Retro Game (8-bit / 16-bit handheld aesthetic) design system for Jejak.
 */
export const COLORS = {
  background: '#F4EFE6',
  surface: '#FFFDF9',
  surfaceMuted: '#E8E1D5',
  ink: '#2D2A2E',
  inkMuted: '#6E6A6F',
  primary: '#E06D53',
  secondary: '#6B9080',
  success: '#5B8A72',
  gold: '#E9C46A',
  danger: '#D64550',
} as const;

export const FONTS = {
  pixel: 'Silkscreen_400Regular',
  pixelBold: 'Silkscreen_700Bold',
  mono: 'SpaceMono_400Regular',
  monoBold: 'SpaceMono_700Bold',
} as const;

export const RETRO_SHADOW_OFFSET = 4;

export const RETRO_BORDER = {
  borderWidth: 2,
  borderColor: COLORS.ink,
  borderRadius: 12,
} as const;

export type AppColor = keyof typeof COLORS;
export type AppFont = keyof typeof FONTS;
