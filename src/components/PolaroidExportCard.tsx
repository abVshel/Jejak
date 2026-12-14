import { type RefObject } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Polygon, Rect } from 'react-native-svg';
import ViewShot, { type ViewShotRef } from 'react-native-view-shot';

import { FilteredSpotImage } from '@/components/FilteredSpotImage';
import {
  resolveSpotCategoryMeta,
  type PartyCustomCategory,
} from '@/constants/spotCategories';
import { FONTS } from '@/constants/theme';

export type PolaroidExportTheme =
  | 'classic'
  | 'noir'
  | 'kraft'
  | 'clean'
  | 'custom';

export type PolaroidExportAspectRatio =
  | 'default'
  | 'portrait'
  | 'landscape'
  | 'story';
export type PolaroidExportTemplate =
  | 'polos'
  | 'kuliner'
  | 'pita'
  | 'petualang'
  | 'retro_pop';
export type PolaroidStampStyle =
  | 'none'
  | 'postmark'
  | 'coordinates'
  | 'badge';

export interface PolaroidAspectRatioMeta {
  id: PolaroidExportAspectRatio;
  label: string;
  cardWidth: number;
  photoAspectRatio: number;
  paddingTop: number;
  paddingHorizontal: number;
  paddingBottom: number;
  chinPaddingTop: number;
}

export const POLAROID_EXPORT_ASPECT_RATIOS: Record<
  PolaroidExportAspectRatio,
  PolaroidAspectRatioMeta
> = {
  default: {
    id: 'default',
    label: 'Default',
    cardWidth: 380,
    photoAspectRatio: 1,
    paddingTop: 16,
    paddingHorizontal: 18,
    paddingBottom: 24,
    chinPaddingTop: 14,
  },
  portrait: {
    id: 'portrait',
    label: 'Portrait',
    cardWidth: 380,
    photoAspectRatio: 4 / 5,
    paddingTop: 16,
    paddingHorizontal: 18,
    paddingBottom: 26,
    chinPaddingTop: 16,
  },
  landscape: {
    id: 'landscape',
    label: 'Landscape',
    cardWidth: 424,
    photoAspectRatio: 16 / 10,
    paddingTop: 14,
    paddingHorizontal: 18,
    paddingBottom: 18,
    chinPaddingTop: 12,
  },
  story: {
    id: 'story',
    label: 'Story 9:16',
    cardWidth: 380,
    photoAspectRatio: 1,
    paddingTop: 14,
    paddingHorizontal: 16,
    paddingBottom: 18,
    chinPaddingTop: 12,
  },
};

export const POLAROID_EXPORT_ASPECT_RATIO_LIST: readonly PolaroidAspectRatioMeta[] =
  [
    POLAROID_EXPORT_ASPECT_RATIOS.default,
    POLAROID_EXPORT_ASPECT_RATIOS.portrait,
    POLAROID_EXPORT_ASPECT_RATIOS.landscape,
    POLAROID_EXPORT_ASPECT_RATIOS.story,
  ] as const;

export interface PolaroidTemplateMeta {
  id: PolaroidExportTemplate;
  label: string;
}

export const POLAROID_EXPORT_TEMPLATE_LIST: readonly PolaroidTemplateMeta[] = [
  { id: 'polos', label: 'Polos' },
  { id: 'kuliner', label: 'Kuliner' },
  { id: 'pita', label: 'Pita & Scrapbook' },
  { id: 'petualang', label: 'Petualang' },
  { id: 'retro_pop', label: 'Retro Pop' },
] as const;

export interface PolaroidStampStyleMeta {
  id: PolaroidStampStyle;
  label: string;
}

export const POLAROID_STAMP_STYLE_LIST: readonly PolaroidStampStyleMeta[] = [
  { id: 'none', label: 'Polos' },
  { id: 'postmark', label: 'Cap Pos' },
  { id: 'coordinates', label: 'Koordinat' },
  { id: 'badge', label: 'Lencana' },
] as const;

export interface PolaroidExportThemeMeta {
  id: Exclude<PolaroidExportTheme, 'custom'>;
  label: string;
  background: string;
  border: string;
  text: string;
  accent: string;
  mutedText: string;
  locationText: string;
  tapeBg: string;
  tapeText: string;
  dividerColor: string;
  dateBorderColor: string;
  photoFallbackBg: string;
}

export const POLAROID_EXPORT_THEMES: Record<
  Exclude<PolaroidExportTheme, 'custom'>,
  PolaroidExportThemeMeta
> = {
  classic: {
    id: 'classic',
    label: 'Klasik',
    background: '#FAF6EE',
    border: '#2C2520',
    text: '#2C2520',
    accent: '#E8B84B',
    mutedText: '#6E655D',
    locationText: '#4C6B5E',
    tapeBg: '#EFE4CA',
    tapeText: '#2C2520',
    dividerColor: 'rgba(44, 37, 32, 0.16)',
    dateBorderColor: 'rgba(44, 37, 32, 0.42)',
    photoFallbackBg: '#EAE2D3',
  },
  noir: {
    id: 'noir',
    label: 'Noir',
    background: '#1E1B18',
    border: '#4A423B',
    text: '#FAF6EE',
    accent: '#E8B84B',
    mutedText: 'rgba(250, 246, 238, 0.74)',
    locationText: '#E8B84B',
    tapeBg: '#E8B84B',
    tapeText: '#1E1B18',
    dividerColor: 'rgba(250, 246, 238, 0.18)',
    dateBorderColor: 'rgba(250, 246, 238, 0.36)',
    photoFallbackBg: '#2D2824',
  },
  kraft: {
    id: 'kraft',
    label: 'Kraft',
    background: '#E6D5B8',
    border: '#3A2E25',
    text: '#3A2E25',
    accent: '#C87D55',
    mutedText: '#5C493C',
    locationText: '#6D4631',
    tapeBg: '#C87D55',
    tapeText: '#FAF6EE',
    dividerColor: 'rgba(58, 46, 37, 0.2)',
    dateBorderColor: 'rgba(58, 46, 37, 0.45)',
    photoFallbackBg: '#D9C6A5',
  },
  clean: {
    id: 'clean',
    label: 'Putih',
    background: '#FFFFFF',
    border: '#2C2520',
    text: '#1F1F1F',
    accent: '#5B8A72',
    mutedText: '#5F6461',
    locationText: '#5B8A72',
    tapeBg: '#E6F0EA',
    tapeText: '#1F1F1F',
    dividerColor: 'rgba(44, 37, 32, 0.14)',
    dateBorderColor: 'rgba(44, 37, 32, 0.35)',
    photoFallbackBg: '#F1F1F1',
  },
};

export const POLAROID_EXPORT_PRESET_THEMES: readonly PolaroidExportThemeMeta[] =
  [
    POLAROID_EXPORT_THEMES.classic,
    POLAROID_EXPORT_THEMES.noir,
    POLAROID_EXPORT_THEMES.kraft,
  ] as const;

export interface PolaroidResolvedPalette {
  background: string;
  border: string;
  text: string;
  accent: string;
  mutedText: string;
  locationText: string;
  tapeBg: string;
  tapeText: string;
  dividerColor: string;
  dateBorderColor: string;
  photoFallbackBg: string;
  stampInk: string;
  isDark: boolean;
}

/**
 * Normalizes a `#RGB` or `#RRGGBB` string into uppercase `#RRGGBB`, or null if invalid.
 */
export function normalizeHexColor(raw: string): string | null {
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const [r, g, b] = cleaned.split('');
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned}`.toUpperCase();
  }
  return null;
}

function getRelativeLuminance(hex: string): number {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return 0.9;
  const r = parseInt(normalized.slice(1, 3), 16);
  const g = parseInt(normalized.slice(3, 5), 16);
  const b = parseInt(normalized.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/**
 * Resolves the Polaroid color palette, automatically switching text, border,
 * and stamp contrast when a custom `#HEX` color is active.
 */
export function resolvePolaroidPalette(
  theme: PolaroidExportTheme,
  customColor?: string | null
): PolaroidResolvedPalette {
  if (theme !== 'custom') {
    const preset = POLAROID_EXPORT_THEMES[theme];
    const isDark = theme === 'noir';
    return {
      background: preset.background,
      border: preset.border,
      text: preset.text,
      accent: preset.accent,
      mutedText: preset.mutedText,
      locationText: preset.locationText,
      tapeBg: preset.tapeBg,
      tapeText: preset.tapeText,
      dividerColor: preset.dividerColor,
      dateBorderColor: preset.dateBorderColor,
      photoFallbackBg: preset.photoFallbackBg,
      stampInk: isDark ? '#F2C14E' : '#B84A39',
      isDark,
    };
  }

  const validHex =
    (customColor ? normalizeHexColor(customColor) : null) ?? '#F4EFE6';
  const isDark = getRelativeLuminance(validHex) < 0.52;

  if (isDark) {
    return {
      background: validHex,
      border: 'rgba(250, 246, 238, 0.45)',
      text: '#FAF6EE',
      accent: '#E8B84B',
      mutedText: 'rgba(250, 246, 238, 0.76)',
      locationText: '#E8B84B',
      tapeBg: '#E8B84B',
      tapeText: '#1E1B18',
      dividerColor: 'rgba(250, 246, 238, 0.2)',
      dateBorderColor: 'rgba(250, 246, 238, 0.4)',
      photoFallbackBg: 'rgba(255, 255, 255, 0.08)',
      stampInk: '#F2C14E',
      isDark: true,
    };
  }

  return {
    background: validHex,
    border: '#2C2520',
    text: '#2C2520',
    accent: '#2C2520',
    mutedText: 'rgba(44, 37, 32, 0.7)',
    locationText: '#4C6B5E',
    tapeBg: 'rgba(255, 255, 255, 0.72)',
    tapeText: '#2C2520',
    dividerColor: 'rgba(44, 37, 32, 0.16)',
    dateBorderColor: 'rgba(44, 37, 32, 0.4)',
    photoFallbackBg: 'rgba(44, 37, 32, 0.08)',
    stampInk: '#B84A39',
    isDark: false,
  };
}

function WashiTapeSvg({
  inkColor,
  tapeFill,
  accentColor,
}: {
  inkColor: string;
  tapeFill: string;
  accentColor: string;
}) {
  return (
    <Svg width={66} height={22} viewBox="0 0 66 22">
      <Polygon
        points="4,2 62,2 65,6 62,11 65,16 62,20 4,20 1,16 4,11 1,6"
        fill={tapeFill}
        fillOpacity={0.92}
        stroke={inkColor}
        strokeWidth={1.3}
      />
      <Line
        x1={14}
        y1={2}
        x2={8}
        y2={20}
        stroke={accentColor}
        strokeWidth={2}
        strokeOpacity={0.75}
      />
      <Line
        x1={26}
        y1={2}
        x2={20}
        y2={20}
        stroke={accentColor}
        strokeWidth={2}
        strokeOpacity={0.75}
      />
      <Line
        x1={38}
        y1={2}
        x2={32}
        y2={20}
        stroke={accentColor}
        strokeWidth={2}
        strokeOpacity={0.75}
      />
      <Line
        x1={50}
        y1={2}
        x2={44}
        y2={20}
        stroke={accentColor}
        strokeWidth={2}
        strokeOpacity={0.75}
      />
    </Svg>
  );
}

function PixelSparkleSvg({
  color,
  size = 14,
}: {
  color: string;
  size?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 16 16">
      <Polygon
        points="8,1 9.8,6.2 15,8 9.8,9.8 8,15 6.2,9.8 1,8 6.2,6.2"
        fill={color}
      />
    </Svg>
  );
}

function PixelHeartSvg({
  inkColor,
  fillColor,
  size = 15,
}: {
  inkColor: string;
  fillColor: string;
  size?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 16 16">
      <Path
        d="M4 3 H7 V5 H9 V3 H12 V5 H14 V9 H12 V11 H10 V13 H6 V11 H4 V9 H2 V5 H4 Z"
        fill={fillColor}
        stroke={inkColor}
        strokeWidth={1.1}
        strokeLinejoin="miter"
      />
    </Svg>
  );
}

function CoffeeBeanSvg({
  inkColor,
  accentColor,
  rotateDeg = 18,
}: {
  inkColor: string;
  accentColor: string;
  rotateDeg?: number;
}) {
  return (
    <Svg width={15} height={15} viewBox="0 0 16 16">
      <G transform={`rotate(${rotateDeg} 8 8)`}>
        <Path
          d="M8 2 C11.5 2 13.5 4.7 13.5 8 C13.5 11.3 11.5 14 8 14 C4.5 14 2.5 11.3 2.5 8 C2.5 4.7 4.5 2 8 2 Z"
          fill={accentColor}
          fillOpacity={0.32}
          stroke={inkColor}
          strokeWidth={1.3}
        />
        <Path
          d="M8 3.2 C6.5 6 9.5 10 8 12.8"
          stroke={inkColor}
          strokeWidth={1.2}
          strokeLinecap="round"
          fill="none"
        />
      </G>
    </Svg>
  );
}

function RetroDotSprinkleSvg({
  color,
  accentColor,
}: {
  color: string;
  accentColor: string;
}) {
  return (
    <Svg width={14} height={14} viewBox="0 0 14 14">
      <Rect x={2} y={2} width={3} height={3} fill={accentColor} />
      <Rect x={8} y={4} width={2.5} height={2.5} fill={color} fillOpacity={0.55} />
      <Rect x={4} y={9} width={3} height={3} fill={color} fillOpacity={0.65} />
      <Rect x={10} y={10} width={2} height={2} fill={accentColor} />
    </Svg>
  );
}

function KulinerTopLeftSparkles({
  inkColor,
  accentColor,
}: {
  inkColor: string;
  accentColor: string;
}) {
  return (
    <Svg width={30} height={28} viewBox="0 0 30 28">
      <Polygon
        points="11,3 13,9 19,11 13,13 11,19 9,13 3,11 9,9"
        fill={accentColor}
        stroke={inkColor}
        strokeWidth={0.9}
      />
      <Polygon
        points="23,16 24.2,19 27,20 24.2,21 23,24 21.8,21 19,20 21.8,19"
        fill={inkColor}
        fillOpacity={0.7}
      />
      <Rect x={4} y={21} width={3} height={3} fill={accentColor} />
    </Svg>
  );
}

function KulinerTopOrnament({
  inkColor,
  accentColor,
}: {
  inkColor: string;
  accentColor: string;
}) {
  return (
    <Svg width={52} height={32} viewBox="0 0 42 26">
      {/* Steam wisps */}
      <Path
        d="M7 3 C6 4.5, 8 5.5, 7 7 M12 2.5 C11 4, 13 5, 12 6.5"
        stroke={accentColor}
        strokeWidth={1.6}
        strokeLinecap="round"
        fill="none"
      />
      {/* Coffee mug body */}
      <Rect
        x={3}
        y={9}
        width={12}
        height={10}
        rx={2}
        fill={accentColor}
        fillOpacity={0.34}
        stroke={inkColor}
        strokeWidth={1.5}
      />
      {/* Mug handle */}
      <Path
        d="M15 11.5 H17.5 C18.6 11.5 19 12.3 19 13.5 C19 14.7 18.6 15.5 17.5 15.5 H15"
        stroke={inkColor}
        strokeWidth={1.5}
        fill="none"
      />
      {/* Saucer */}
      <Line
        x1={2}
        y1={21.5}
        x2={17}
        y2={21.5}
        stroke={inkColor}
        strokeWidth={1.5}
        strokeLinecap="round"
      />
      {/* Pixel glazed donut */}
      <Circle
        cx={31}
        cy={14.5}
        r={7.5}
        fill={accentColor}
        fillOpacity={0.42}
        stroke={inkColor}
        strokeWidth={1.5}
      />
      <Circle
        cx={31}
        cy={14.5}
        r={2.5}
        fill="none"
        stroke={inkColor}
        strokeWidth={1.3}
      />
      <Line x1={27.5} y1={10.5} x2={29.5} y2={11.5} stroke={inkColor} strokeWidth={1.3} strokeLinecap="round" />
      <Line x1={33.5} y1={10.5} x2={35} y2={12} stroke={accentColor} strokeWidth={1.6} strokeLinecap="round" />
      {/* Mini sparkle */}
      <Polygon
        points="22,3 22.8,5 24.8,5.8 22.8,6.6 22,8.6 21.2,6.6 19.2,5.8 21.2,5"
        fill={accentColor}
      />
    </Svg>
  );
}

function KulinerBottomUtensilsAndBowl({
  inkColor,
  accentColor,
}: {
  inkColor: string;
  accentColor: string;
}) {
  return (
    <Svg width={66} height={28} viewBox="0 0 66 28">
      {/* Crossed spoon & fork */}
      <G stroke={inkColor} strokeWidth={1.5} strokeLinecap="round">
        <Line x1={4} y1={22} x2={16} y2={10} />
        <Circle
          cx={18.5}
          cy={7.5}
          r={2.8}
          fill={accentColor}
          fillOpacity={0.45}
        />
        <Line x1={21} y1={22} x2={9} y2={10} />
        <Line x1={6.5} y1={5.5} x2={9} y2={8} />
        <Line x1={4.8} y1={7.2} x2={7.3} y2={9.7} />
      </G>
      {/* Steaming noodle / pastry bowl */}
      <Path
        d="M36 4 C35 5.5, 37 6.5, 36 8 M42 3.5 C41 5, 43 6, 42 7.5"
        stroke={accentColor}
        strokeWidth={1.4}
        strokeLinecap="round"
        fill="none"
      />
      <Line x1={31} y1={12} x2={51} y2={12} stroke={inkColor} strokeWidth={1.5} />
      <Path
        d="M31 12 C31 19 35 23 41 23 C47 23 51 19 51 12 Z"
        fill={accentColor}
        fillOpacity={0.32}
        stroke={inkColor}
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
      <Line x1={36} y1={24} x2={46} y2={24} stroke={inkColor} strokeWidth={1.6} strokeLinecap="round" />
      <Line x1={44} y1={11} x2={54} y2={5} stroke={inkColor} strokeWidth={1.4} strokeLinecap="round" />
      <Line x1={47} y1={11} x2={56} y2={8} stroke={inkColor} strokeWidth={1.4} strokeLinecap="round" />
      <Polygon
        points="59,13 60.2,16 63,17 60.2,18 59,21 57.8,18 55,17 57.8,16"
        fill={accentColor}
      />
    </Svg>
  );
}

function ScrapbookPaperclipSvg({
  inkColor,
  accentColor,
}: {
  inkColor: string;
  accentColor: string;
}) {
  return (
    <Svg width={16} height={22} viewBox="0 0 16 22">
      <Path
        d="M5 14 V6 C5 3.5 11 3.5 11 6 V16 C11 19 4 19 4 16 V7"
        stroke={inkColor}
        strokeWidth={1.6}
        strokeLinecap="round"
        fill="none"
      />
      <Circle cx={11} cy={5} r={2} fill={accentColor} stroke={inkColor} strokeWidth={1} />
    </Svg>
  );
}

function ScrapbookFlowerSvg({
  inkColor,
  accentColor,
}: {
  inkColor: string;
  accentColor: string;
}) {
  return (
    <Svg width={16} height={16} viewBox="0 0 16 16">
      <Circle cx={8} cy={3.5} r={2.3} fill={accentColor} fillOpacity={0.6} stroke={inkColor} strokeWidth={1} />
      <Circle cx={12.5} cy={8} r={2.3} fill={accentColor} fillOpacity={0.6} stroke={inkColor} strokeWidth={1} />
      <Circle cx={8} cy={12.5} r={2.3} fill={accentColor} fillOpacity={0.6} stroke={inkColor} strokeWidth={1} />
      <Circle cx={3.5} cy={8} r={2.3} fill={accentColor} fillOpacity={0.6} stroke={inkColor} strokeWidth={1} />
      <Circle cx={8} cy={8} r={2} fill={inkColor} />
    </Svg>
  );
}

function PitaTopLeftSticker({
  inkColor,
  accentColor,
}: {
  inkColor: string;
  accentColor: string;
}) {
  return (
    <Svg width={32} height={26} viewBox="0 0 32 26">
      <Path
        d="M5 6 H8 V8 H10 V6 H13 V8 H15 V12 H13 V14 H11 V16 H7 V14 H5 V12 H3 V8 H5 Z"
        fill={accentColor}
        stroke={inkColor}
        strokeWidth={1.2}
      />
      <Polygon
        points="22,4 23.2,7.2 26.5,8.4 23.2,9.6 22,12.8 20.8,9.6 17.5,8.4 20.8,7.2"
        fill={inkColor}
        fillOpacity={0.75}
      />
    </Svg>
  );
}

function PitaTopRightSticker({
  inkColor,
  accentColor,
}: {
  inkColor: string;
  accentColor: string;
}) {
  return (
    <Svg width={38} height={26} viewBox="0 0 38 26">
      <Circle
        cx={27}
        cy={11}
        r={5}
        fill={accentColor}
        fillOpacity={0.35}
        stroke={inkColor}
        strokeWidth={1.2}
      />
      <Polygon
        points="27,7 28.2,10 31.2,11 28.2,12 27,15 25.8,12 22.8,11 25.8,10"
        fill={inkColor}
      />
      <Path
        d="M7 10 H9 V11.5 H10.5 V10 H12.5 V11.5 H14 V14 H12.5 V15.5 H11 V17 H8.5 V15.5 H7 V14 H5.5 V11.5 H7 Z"
        fill={accentColor}
        stroke={inkColor}
        strokeWidth={1}
      />
    </Svg>
  );
}

function PitaLayeredRibbonSvg({
  inkColor,
  accentColor,
  tapeFill,
}: {
  inkColor: string;
  accentColor: string;
  tapeFill: string;
}) {
  return (
    <Svg width={94} height={26} viewBox="0 0 94 26">
      {/* Back ribbon tail */}
      <Polygon
        points="4,8 84,8 78,15 84,22 4,22 10,15"
        fill={tapeFill}
        stroke={inkColor}
        strokeWidth={1.3}
      />
      {/* Front accent ribbon */}
      <Polygon
        points="16,3 90,3 85,10.5 90,18 16,18 21,10.5"
        fill={accentColor}
        fillOpacity={0.82}
        stroke={inkColor}
        strokeWidth={1.4}
      />
      {/* Stitched button & bow knot */}
      <Line
        x1={25}
        y1={10.5}
        x2={44}
        y2={10.5}
        stroke={inkColor}
        strokeWidth={1.2}
        strokeDasharray="3 2"
      />
      <Circle cx={53} cy={10.5} r={3.2} fill={tapeFill} stroke={inkColor} strokeWidth={1.3} />
      <Circle cx={53} cy={10.5} r={1.1} fill={inkColor} />
      <Line
        x1={61}
        y1={10.5}
        x2={80}
        y2={10.5}
        stroke={inkColor}
        strokeWidth={1.2}
        strokeDasharray="3 2"
      />
    </Svg>
  );
}

function PetualangTopLeftPinCloud({
  inkColor,
  accentColor,
}: {
  inkColor: string;
  accentColor: string;
}) {
  return (
    <Svg width={38} height={28} viewBox="0 0 38 28">
      {/* Map pin */}
      <Path
        d="M11 3 C14.5 3 17 5.6 17 9 C17 13.5 11 19 11 19 C11 19 5 13.5 5 9 C5 5.6 7.5 3 11 3 Z"
        fill={accentColor}
        fillOpacity={0.75}
        stroke={inkColor}
        strokeWidth={1.3}
      />
      <Circle cx={11} cy={9} r={2.2} fill={inkColor} />
      {/* Mini retro cloud */}
      <Path
        d="M21 20 H33 C34.7 20 36 18.8 36 17.2 C36 15.8 34.8 14.6 33.2 14.5 C32.6 12.5 30.6 11.2 28.4 11.5 C26.6 11.7 25.1 13 24.7 14.7 C24.3 14.6 23.9 14.5 23.4 14.5 C21.5 14.5 20 16 20 17.7 C20 19 20.5 20 21 20 Z"
        fill={accentColor}
        fillOpacity={0.22}
        stroke={inkColor}
        strokeWidth={1.2}
      />
    </Svg>
  );
}

function PetualangTopOrnament({
  inkColor,
  accentColor,
}: {
  inkColor: string;
  accentColor: string;
}) {
  return (
    <Svg width={36} height={36} viewBox="0 0 24 24">
      <Circle
        cx={12}
        cy={12}
        r={9}
        fill={accentColor}
        fillOpacity={0.18}
        stroke={inkColor}
        strokeWidth={1.5}
      />
      <Circle
        cx={12}
        cy={12}
        r={6.5}
        stroke={inkColor}
        strokeWidth={0.9}
        strokeDasharray="2 2"
        fill="none"
      />
      {/* North pointer */}
      <Polygon points="12,5 14,12 12,11 10,12" fill={accentColor} />
      {/* South pointer */}
      <Polygon points="12,19 14,12 12,13 10,12" fill={inkColor} />
      <Circle cx={12} cy={12} r={1.3} fill={inkColor} />
    </Svg>
  );
}

function PetualangMapRulerSvg({
  mutedColor,
  accentColor,
}: {
  mutedColor: string;
  accentColor: string;
}) {
  return (
    <Svg width={14} height={150} viewBox="0 0 14 150">
      <Line x1={4} y1={4} x2={4} y2={146} stroke={mutedColor} strokeWidth={1.2} />
      <Line x1={4} y1={10} x2={12} y2={10} stroke={accentColor} strokeWidth={1.5} />
      <Line x1={4} y1={24} x2={9} y2={24} stroke={mutedColor} strokeWidth={1.1} />
      <Line x1={4} y1={38} x2={12} y2={38} stroke={mutedColor} strokeWidth={1.3} />
      <Line x1={4} y1={52} x2={9} y2={52} stroke={mutedColor} strokeWidth={1.1} />
      <Line x1={4} y1={66} x2={12} y2={66} stroke={accentColor} strokeWidth={1.5} />
      <Line x1={4} y1={80} x2={9} y2={80} stroke={mutedColor} strokeWidth={1.1} />
      <Line x1={4} y1={94} x2={12} y2={94} stroke={mutedColor} strokeWidth={1.3} />
      <Line x1={4} y1={108} x2={9} y2={108} stroke={mutedColor} strokeWidth={1.1} />
      <Line x1={4} y1={122} x2={12} y2={122} stroke={accentColor} strokeWidth={1.5} />
      <Line x1={4} y1={136} x2={9} y2={136} stroke={mutedColor} strokeWidth={1.1} />
    </Svg>
  );
}

function PetualangFootprintPairSvg({
  mutedColor,
  accentColor,
}: {
  mutedColor: string;
  accentColor: string;
}) {
  return (
    <Svg width={16} height={24} viewBox="0 0 16 24">
      <Circle cx={5.5} cy={5} r={2.2} fill={accentColor} fillOpacity={0.7} />
      <Circle cx={5.5} cy={8.5} r={1.4} fill={mutedColor} />
      <Circle cx={10.5} cy={14} r={2.2} fill={accentColor} fillOpacity={0.7} />
      <Circle cx={10.5} cy={17.5} r={1.4} fill={mutedColor} />
    </Svg>
  );
}

function PetualangBottomScenicSvg({
  inkColor,
  mutedColor,
  accentColor,
}: {
  inkColor: string;
  mutedColor: string;
  accentColor: string;
}) {
  return (
    <Svg width={78} height={28} viewBox="0 0 78 28">
      {/* Peaks */}
      <Polygon
        points="4,22 14,7 24,22"
        fill={accentColor}
        fillOpacity={0.35}
        stroke={inkColor}
        strokeWidth={1.3}
        strokeLinejoin="round"
      />
      <Polygon
        points="16,22 25,10 34,22"
        fill={accentColor}
        fillOpacity={0.55}
        stroke={inkColor}
        strokeWidth={1.3}
        strokeLinejoin="round"
      />
      {/* Tiny pixel camera */}
      <Rect
        x={42}
        y={10}
        width={15}
        height={11}
        rx={2}
        fill={accentColor}
        fillOpacity={0.28}
        stroke={inkColor}
        strokeWidth={1.3}
      />
      <Rect x={46} y={7.5} width={6} height={2.5} fill={inkColor} />
      <Circle cx={49.5} cy={15.5} r={3} fill="none" stroke={inkColor} strokeWidth={1.3} />
      {/* Dotted trail route */}
      <Path
        d="M59 18 Q 66 11, 74 16"
        stroke={mutedColor}
        strokeWidth={1.5}
        strokeDasharray="2.5 2.5"
        fill="none"
      />
      <Circle cx={74} cy={16} r={2.2} fill={accentColor} />
    </Svg>
  );
}

function RetroPopCameraTopLeftSvg({
  inkColor,
  accentColor,
}: {
  inkColor: string;
  accentColor: string;
}) {
  return (
    <Svg width={36} height={24} viewBox="0 0 36 24">
      {/* 8-bit cassette / mini cam */}
      <Rect
        x={2}
        y={5}
        width={24}
        height={16}
        fill={accentColor}
        fillOpacity={0.35}
        stroke={inkColor}
        strokeWidth={1.5}
      />
      <Rect x={6} y={2} width={8} height={3} fill={inkColor} />
      <Rect x={5} y={9} width={18} height={7} fill={inkColor} fillOpacity={0.14} stroke={inkColor} strokeWidth={1.1} />
      <Circle cx={10} cy={12.5} r={2} fill={inkColor} />
      <Circle cx={18} cy={12.5} r={2} fill={accentColor} stroke={inkColor} strokeWidth={1} />
      {/* Pixel sparkle */}
      <Polygon
        points="31,4 32,7 35,8 32,9 31,12 30,9 27,8 30,7"
        fill={accentColor}
      />
    </Svg>
  );
}

function RetroPopBatteryTopRightSvg({
  inkColor,
  accentColor,
}: {
  inkColor: string;
  accentColor: string;
}) {
  return (
    <Svg width={44} height={24} viewBox="0 0 44 24">
      <Polygon
        points="6,4 7.2,7 10.2,8.2 7.2,9.4 6,12.4 4.8,9.4 1.8,8.2 4.8,7"
        fill={accentColor}
      />
      {/* 8-bit battery outline */}
      <Rect
        x={15}
        y={6}
        width={23}
        height={12}
        fill="none"
        stroke={inkColor}
        strokeWidth={1.6}
      />
      <Rect x={38} y={9} width={3} height={6} fill={inkColor} />
      {/* 3 charge bars */}
      <Rect x={17.5} y={8.5} width={4.5} height={7} fill={accentColor} />
      <Rect x={24} y={8.5} width={4.5} height={7} fill={accentColor} />
      <Rect x={30.5} y={8.5} width={4.5} height={7} fill={accentColor} />
    </Svg>
  );
}

function RetroPopDpadSvg({
  inkColor,
  accentColor,
}: {
  inkColor: string;
  accentColor: string;
}) {
  return (
    <Svg width={15} height={15} viewBox="0 0 16 16">
      <Path
        d="M6 2 H10 V6 H14 V10 H10 V14 H6 V10 H2 V6 H6 Z"
        fill={accentColor}
        fillOpacity={0.35}
        stroke={inkColor}
        strokeWidth={1.2}
      />
      <Circle cx={8} cy={8} r={1.4} fill={inkColor} />
    </Svg>
  );
}

function RetroPopPixelHeartsSvg({
  inkColor,
  accentColor,
}: {
  inkColor: string;
  accentColor: string;
}) {
  return (
    <Svg width={56} height={18} viewBox="0 0 56 18">
      {[0, 19, 38].map((offsetX) => (
        <Path
          key={offsetX}
          d={`M${offsetX + 3} 3 H${offsetX + 6} V5 H${offsetX + 9} V3 H${offsetX + 12} V5 H${offsetX + 14} V9 H${offsetX + 12} V11 H${offsetX + 10} V13 H${offsetX + 5} V11 H${offsetX + 3} V9 H${offsetX + 1} V5 H${offsetX + 3} Z`}
          fill={accentColor}
          stroke={inkColor}
          strokeWidth={1.15}
          strokeLinejoin="miter"
        />
      ))}
    </Svg>
  );
}

function RetroPopArcadeButtonsSvg({
  inkColor,
  accentColor,
}: {
  inkColor: string;
  accentColor: string;
}) {
  return (
    <Svg width={34} height={22} viewBox="0 0 34 22">
      <Circle cx={10} cy={13} r={5.5} fill={accentColor} fillOpacity={0.72} stroke={inkColor} strokeWidth={1.4} />
      <Circle cx={24} cy={8.5} r={5.5} fill={accentColor} fillOpacity={0.38} stroke={inkColor} strokeWidth={1.4} />
    </Svg>
  );
}

function extractShortStampArea(
  areaName?: string | null,
  partyName?: string | null
): string {
  const source = areaName?.trim() || partyName?.trim() || 'JEJAK SPOT';
  const firstSegment = source.split(',')[0]?.trim() || source;
  const cleaned = firstSegment
    .replace(/^(kec\.|kecamatan|kel\.|kelurahan)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  return cleaned.slice(0, 14) || 'JEJAK SPOT';
}

function extractStampMonthYear(formattedDate: string): string {
  const cleaned = formattedDate.trim().toUpperCase();
  const match = cleaned.match(/([A-Z]+)\s+(\d{4})/);
  if (match) {
    return `${match[1].slice(0, 3)} ${match[2]}`;
  }

  const fallback = new Date()
    .toLocaleDateString('id-ID', { month: 'short', year: 'numeric' })
    .trim()
    .toUpperCase();
  const fallbackMatch = fallback.match(/([A-Z]+)\s+(\d{4})/);
  if (fallbackMatch) {
    return `${fallbackMatch[1].slice(0, 3)} ${fallbackMatch[2]}`;
  }
  return cleaned || 'JEJAK LOG';
}

function formatStampCoordinates(
  latitude?: number | null,
  longitude?: number | null
): string {
  if (
    typeof latitude === 'number' &&
    Number.isFinite(latitude) &&
    typeof longitude === 'number' &&
    Number.isFinite(longitude)
  ) {
    const latDir = latitude < 0 ? 'S' : 'N';
    const lonDir = longitude < 0 ? 'W' : 'E';
    return `${Math.abs(latitude).toFixed(4)}° ${latDir} • ${Math.abs(longitude).toFixed(4)}° ${lonDir}`;
  }
  return 'GPS LOGGED • JEJAK';
}

function PolaroidInkStamp({
  stampStyle,
  inkColor,
  regionLabel,
  monthYearLabel,
  coordsLabel,
}: {
  stampStyle: PolaroidStampStyle;
  inkColor: string;
  regionLabel: string;
  monthYearLabel: string;
  coordsLabel: string;
}) {
  if (stampStyle === 'none') {
    return null;
  }

  if (stampStyle === 'postmark') {
    return (
      <View pointerEvents="none" style={styles.postmarkStampBox}>
        <Svg width={128} height={82} viewBox="0 0 128 82">
          {/* Wavy vintage cancellation lines */}
          <Path
            d="M78 22 Q 87 16, 96 22 T 114 22 T 126 22"
            stroke={inkColor}
            strokeWidth={1.45}
            strokeOpacity={0.78}
            fill="none"
          />
          <Path
            d="M78 34 Q 87 28, 96 34 T 114 34 T 126 34"
            stroke={inkColor}
            strokeWidth={1.45}
            strokeOpacity={0.78}
            fill="none"
          />
          <Path
            d="M78 46 Q 87 40, 96 46 T 114 46 T 126 46"
            stroke={inkColor}
            strokeWidth={1.45}
            strokeOpacity={0.78}
            fill="none"
          />
          <Path
            d="M78 58 Q 87 52, 96 58 T 114 58 T 126 58"
            stroke={inkColor}
            strokeWidth={1.45}
            strokeOpacity={0.78}
            fill="none"
          />

          {/* Double circular postmark ring */}
          <Circle
            cx={41}
            cy={41}
            r={37}
            fill={inkColor}
            fillOpacity={0.05}
            stroke={inkColor}
            strokeWidth={2.1}
          />
          <Circle
            cx={41}
            cy={41}
            r={31.5}
            stroke={inkColor}
            strokeWidth={1.15}
            strokeDasharray="3 2"
            fill="none"
          />
          {/* Horizontal date ribbon chords */}
          <Line
            x1={10}
            y1={29}
            x2={72}
            y2={29}
            stroke={inkColor}
            strokeWidth={1.2}
          />
          <Line
            x1={10}
            y1={53}
            x2={72}
            y2={53}
            stroke={inkColor}
            strokeWidth={1.2}
          />
          {/* Postmark corner stars */}
          <Polygon
            points="17,39 18,40.5 19.8,41 18,41.5 17,43 16,41.5 14.2,41 16,40.5"
            fill={inkColor}
          />
          <Polygon
            points="65,39 66,40.5 67.8,41 66,41.5 65,43 64,41.5 62.2,41 64,40.5"
            fill={inkColor}
          />
        </Svg>

        <View style={styles.postmarkTextOverlay}>
          <View style={styles.postmarkTopBand}>
            <Text
              style={[styles.postmarkRegionText, { color: inkColor }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.72}
            >
              {regionLabel}
            </Text>
          </View>
          <View style={styles.postmarkCenterBand}>
            <Text
              style={[styles.postmarkDateText, { color: inkColor }]}
              numberOfLines={1}
            >
              {monthYearLabel}
            </Text>
          </View>
          <View style={styles.postmarkBottomBand}>
            <Text
              style={[styles.postmarkSubText, { color: inkColor }]}
              numberOfLines={1}
            >
              JEJAK POS
            </Text>
          </View>
        </View>
      </View>
    );
  }

  if (stampStyle === 'coordinates') {
    return (
      <View pointerEvents="none" style={styles.coordsStampBox}>
        <Svg width={170} height={48} viewBox="0 0 170 48">
          <Rect
            x={2}
            y={2}
            width={166}
            height={44}
            rx={3}
            fill={inkColor}
            fillOpacity={0.05}
            stroke={inkColor}
            strokeWidth={2}
          />
          <Rect
            x={5.5}
            y={5.5}
            width={159}
            height={37}
            rx={1.5}
            fill="none"
            stroke={inkColor}
            strokeWidth={1.1}
          />
          <Line
            x1={12}
            y1={20}
            x2={158}
            y2={20}
            stroke={inkColor}
            strokeWidth={0.9}
            strokeOpacity={0.65}
          />
          <Polygon
            points="14,11.5 15,13 16.5,13.5 15,14 14,15.5 13,14 11.5,13.5 13,13"
            fill={inkColor}
          />
          <Polygon
            points="156,11.5 157,13 158.5,13.5 157,14 156,15.5 155,14 153.5,13.5 155,13"
            fill={inkColor}
          />
        </Svg>

        <View style={styles.coordsTextOverlay}>
          <View style={styles.coordsHeaderBand}>
            <Text
              style={[styles.coordsHeaderText, { color: inkColor }]}
              numberOfLines={1}
            >
              FIELD ARCHIVE • GPS
            </Text>
          </View>
          <View style={styles.coordsValueBand}>
            <Text
              style={[styles.coordsValueText, { color: inkColor }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.74}
            >
              {coordsLabel}
            </Text>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View pointerEvents="none" style={styles.badgeStampBox}>
      <Svg width={120} height={64} viewBox="0 0 120 64">
        <Polygon
          points="14,3 106,3 117,14 117,50 106,61 14,61 3,50 3,14"
          fill={inkColor}
          fillOpacity={0.06}
          stroke={inkColor}
          strokeWidth={2.1}
        />
        <Polygon
          points="16,6.5 104,6.5 113.5,16 113.5,48 104,57.5 16,57.5 6.5,48 6.5,16"
          fill="none"
          stroke={inkColor}
          strokeWidth={1.1}
          strokeDasharray="3.5 1.5"
        />
        {/* Accent retro stars */}
        <Polygon
          points="60,10 61.2,12.5 63.8,13.4 61.2,14.3 60,16.8 58.8,14.3 56.2,13.4 58.8,12.5"
          fill={inkColor}
        />
        <Polygon
          points="15,30 16,31.5 17.5,32 16,32.5 15,34 14,32.5 12.5,32 14,31.5"
          fill={inkColor}
        />
        <Polygon
          points="105,30 106,31.5 107.5,32 106,32.5 105,34 104,32.5 102.5,32 104,31.5"
          fill={inkColor}
        />
        <Line
          x1={22}
          y1={36.5}
          x2={98}
          y2={36.5}
          stroke={inkColor}
          strokeWidth={1}
          strokeOpacity={0.7}
        />
      </Svg>

      <View style={styles.badgeTextOverlay}>
        <View style={styles.badgeTitleBand}>
          <Text
            style={[styles.badgeTitleText, { color: inkColor }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            VERIFIED SPOT
          </Text>
        </View>
        <View style={styles.badgeSubBand}>
          <Text
            style={[styles.badgeSubText, { color: inkColor }]}
            numberOfLines={1}
          >
            JEJAK ARCHIVE
          </Text>
        </View>
      </View>
    </View>
  );
}

export interface PolaroidExportCardProps {
  containerRef: RefObject<ViewShotRef | null>;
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
  theme?: PolaroidExportTheme;
  customBackgroundColor?: string | null;
  aspectRatio?: PolaroidExportAspectRatio;
  template?: PolaroidExportTemplate;
  stampStyle?: PolaroidStampStyle;
  showLocation?: boolean;
  showCategory?: boolean;
  showPartyStamp?: boolean;
  onCardLayout?: (width: number, height: number) => void;
}

/**
 * Print-ready instant Polaroid memory card wrapped in `ViewShot` for live
 * preview customization (aspect ratios, themes/custom colors, SVG templates)
 * and sharp gallery exports.
 */
export function PolaroidExportCard({
  containerRef,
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
  theme = 'classic',
  customBackgroundColor,
  aspectRatio = 'default',
  template = 'polos',
  stampStyle = 'none',
  showLocation = true,
  showCategory = true,
  showPartyStamp = true,
  onCardLayout,
}: PolaroidExportCardProps) {
  const isStory = aspectRatio === 'story';
  const ratioMeta = POLAROID_EXPORT_ASPECT_RATIOS[aspectRatio];
  const palette = resolvePolaroidPalette(theme, customBackgroundColor);
  const trimmedCaption = caption?.trim() ?? '';
  const resolvedPartyName = partyName?.trim() || 'Jejak Party';
  const resolvedAuthorName = authorName.trim() || 'Penjelajah';
  const resolvedLocationText = areaName ?? locationName ?? null;
  const categoryMeta = resolveSpotCategoryMeta(category, customCategories);
  const visibleAreaName = showLocation ? resolvedLocationText : null;
  const visibleCategoryMeta = showCategory ? categoryMeta : null;
  const isDecoratedTemplate = template !== 'polos';
  const hasInkStamp = stampStyle !== 'none';
  const stampRegionLabel = extractShortStampArea(
    resolvedLocationText,
    partyName
  );
  const stampMonthYear = extractStampMonthYear(formattedDate);
  const stampCoordsLabel = formatStampCoordinates(latitude, longitude);
  const sheetPaddingHorizontal = isDecoratedTemplate
    ? 26
    : ratioMeta.paddingHorizontal;
  const sheetPaddingTop = isDecoratedTemplate
    ? ratioMeta.paddingTop + 4
    : ratioMeta.paddingTop;
  const sheetPaddingBottom = isDecoratedTemplate
    ? ratioMeta.paddingBottom + 2
    : ratioMeta.paddingBottom;

  const sheetCardElement = (
      <View collapsable={false} style={styles.sheetRoot}>
        {template === 'pita' ? (
          <View
            pointerEvents="none"
            style={[
              styles.scrapbookStitchFrame,
              { borderColor: palette.mutedText },
            ]}
          />
        ) : null}

        {template === 'retro_pop' ? (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <View
              style={[
                styles.arcadeCornerTL,
                { borderColor: palette.accent },
              ]}
            />
            <View
              style={[
                styles.arcadeCornerTR,
                { borderColor: palette.accent },
              ]}
            />
            <View
              style={[
                styles.arcadeCornerBL,
                { borderColor: palette.accent },
              ]}
            />
            <View
              style={[
                styles.arcadeCornerBR,
                { borderColor: palette.accent },
              ]}
            />
          </View>
        ) : null}

        {isDecoratedTemplate ? (
          <>
            <View pointerEvents="none" style={styles.topLeftOrnament}>
              {template === 'kuliner' ? (
                <KulinerTopLeftSparkles
                  inkColor={palette.text}
                  accentColor={palette.accent}
                />
              ) : template === 'pita' ? (
                <PitaTopLeftSticker
                  inkColor={palette.text}
                  accentColor={palette.accent}
                />
              ) : template === 'petualang' ? (
                <PetualangTopLeftPinCloud
                  inkColor={palette.text}
                  accentColor={palette.accent}
                />
              ) : (
                <RetroPopCameraTopLeftSvg
                  inkColor={palette.text}
                  accentColor={palette.accent}
                />
              )}
            </View>

            <View pointerEvents="none" style={styles.topRightOrnament}>
              {template === 'kuliner' ? (
                <KulinerTopOrnament
                  inkColor={palette.text}
                  accentColor={palette.accent}
                />
              ) : template === 'pita' ? (
                <PitaTopRightSticker
                  inkColor={palette.text}
                  accentColor={palette.accent}
                />
              ) : template === 'petualang' ? (
                <PetualangTopOrnament
                  inkColor={palette.text}
                  accentColor={palette.accent}
                />
              ) : (
                <RetroPopBatteryTopRightSvg
                  inkColor={palette.text}
                  accentColor={palette.accent}
                />
              )}
            </View>

            <View pointerEvents="none" style={styles.sideRailLeft}>
              {template === 'kuliner' ? (
                <>
                  <PixelSparkleSvg color={palette.accent} size={13} />
                  <CoffeeBeanSvg
                    inkColor={palette.text}
                    accentColor={palette.accent}
                    rotateDeg={20}
                  />
                  <RetroDotSprinkleSvg
                    color={palette.text}
                    accentColor={palette.accent}
                  />
                  <CoffeeBeanSvg
                    inkColor={palette.text}
                    accentColor={palette.accent}
                    rotateDeg={-18}
                  />
                </>
              ) : template === 'pita' ? (
                <>
                  <ScrapbookPaperclipSvg
                    inkColor={palette.text}
                    accentColor={palette.accent}
                  />
                  <PixelHeartSvg
                    inkColor={palette.text}
                    fillColor={palette.accent}
                    size={14}
                  />
                  <ScrapbookFlowerSvg
                    inkColor={palette.text}
                    accentColor={palette.accent}
                  />
                  <PixelSparkleSvg color={palette.accent} size={12} />
                </>
              ) : template === 'petualang' ? (
                <PetualangMapRulerSvg
                  mutedColor={palette.mutedText}
                  accentColor={palette.accent}
                />
              ) : (
                <>
                  <PixelSparkleSvg color={palette.accent} size={14} />
                  <RetroPopDpadSvg
                    inkColor={palette.text}
                    accentColor={palette.accent}
                  />
                  <PixelHeartSvg
                    inkColor={palette.text}
                    fillColor={palette.accent}
                    size={13}
                  />
                  <RetroDotSprinkleSvg
                    color={palette.text}
                    accentColor={palette.accent}
                  />
                </>
              )}
            </View>

            <View pointerEvents="none" style={styles.sideRailRight}>
              {template === 'kuliner' ? (
                <>
                  <CoffeeBeanSvg
                    inkColor={palette.text}
                    accentColor={palette.accent}
                    rotateDeg={-22}
                  />
                  <PixelSparkleSvg color={palette.accent} size={13} />
                  <RetroDotSprinkleSvg
                    color={palette.text}
                    accentColor={palette.accent}
                  />
                  <PixelSparkleSvg color={palette.text} size={11} />
                </>
              ) : template === 'pita' ? (
                <>
                  <ScrapbookFlowerSvg
                    inkColor={palette.text}
                    accentColor={palette.accent}
                  />
                  <PixelSparkleSvg color={palette.accent} size={13} />
                  <ScrapbookPaperclipSvg
                    inkColor={palette.text}
                    accentColor={palette.accent}
                  />
                  <PixelHeartSvg
                    inkColor={palette.text}
                    fillColor={palette.accent}
                    size={14}
                  />
                </>
              ) : template === 'petualang' ? (
                <>
                  <PixelSparkleSvg color={palette.accent} size={12} />
                  <PetualangFootprintPairSvg
                    mutedColor={palette.mutedText}
                    accentColor={palette.accent}
                  />
                  <RetroDotSprinkleSvg
                    color={palette.mutedText}
                    accentColor={palette.accent}
                  />
                  <PetualangFootprintPairSvg
                    mutedColor={palette.mutedText}
                    accentColor={palette.accent}
                  />
                </>
              ) : (
                <>
                  <RetroDotSprinkleSvg
                    color={palette.text}
                    accentColor={palette.accent}
                  />
                  <PixelSparkleSvg color={palette.accent} size={14} />
                  <RetroPopDpadSvg
                    inkColor={palette.text}
                    accentColor={palette.accent}
                  />
                  <PixelSparkleSvg color={palette.accent} size={12} />
                </>
              )}
            </View>
          </>
        ) : null}

        <View
          style={[
            styles.sheetContent,
            {
              paddingTop: sheetPaddingTop,
              paddingHorizontal: sheetPaddingHorizontal,
              paddingBottom: sheetPaddingBottom,
            },
          ]}
        >
          <View
            style={[
              styles.tapeStampHeader,
              !showPartyStamp && styles.tapeStampHeaderDateOnly,
              isDecoratedTemplate && styles.tapeHeaderAvoidOrnament,
            ]}
          >
            {showPartyStamp ? (
              <View
                style={[
                  styles.tapeBadge,
                  {
                    backgroundColor: palette.tapeBg,
                    borderColor: palette.border,
                  },
                ]}
              >
                <Text
                  style={[styles.tapeBadgeText, { color: palette.tapeText }]}
                  numberOfLines={1}
                >
                  {resolvedPartyName.toUpperCase()}
                </Text>
              </View>
            ) : null}

            <View
              style={[
                styles.dateStampBox,
                { borderColor: palette.dateBorderColor },
              ]}
            >
              <Text style={[styles.dateStampText, { color: palette.mutedText }]}>
                {formattedDate}
              </Text>
            </View>
          </View>

          <View style={styles.photoStage}>
            <View
              style={[
                styles.photoFrame,
                {
                  aspectRatio: ratioMeta.photoAspectRatio,
                  borderColor: palette.border,
                  backgroundColor: palette.photoFallbackBg,
                },
              ]}
            >
              <FilteredSpotImage
                uri={photoUrl}
                style={styles.photo}
                contentFit="cover"
                transition={0}
              />
            </View>

            {template === 'pita' ? (
              <>
                <View pointerEvents="none" style={styles.washiTopLeft}>
                  <WashiTapeSvg
                    inkColor={palette.border}
                    tapeFill={palette.tapeBg}
                    accentColor={palette.accent}
                  />
                </View>
                <View pointerEvents="none" style={styles.washiTopRight}>
                  <WashiTapeSvg
                    inkColor={palette.border}
                    tapeFill={palette.tapeBg}
                    accentColor={palette.accent}
                  />
                </View>
              </>
            ) : null}
          </View>

          <View
            style={[
              styles.polaroidChin,
              { paddingTop: ratioMeta.chinPaddingTop },
            ]}
          >
            <View
              style={[styles.accentRule, { backgroundColor: palette.accent }]}
            />

            <Text style={[styles.placeTitle, { color: palette.text }]}>
              {placeName}
            </Text>

            {visibleAreaName || visibleCategoryMeta ? (
              <View style={styles.locationMetaRow}>
                {visibleAreaName ? (
                  <Text
                    style={[styles.areaText, { color: palette.locationText }]}
                    numberOfLines={2}
                  >
                    📍 {visibleAreaName}
                  </Text>
                ) : null}

                {visibleCategoryMeta ? (
                  <View
                    style={[
                      styles.categoryBadge,
                      {
                        backgroundColor: visibleCategoryMeta.bgColor,
                        borderColor: palette.border,
                      },
                    ]}
                  >
                    <Text style={styles.categoryBadgeText}>
                      {visibleCategoryMeta.emoji} {visibleCategoryMeta.label}
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : null}

            {trimmedCaption.length > 0 ? (
              <Text style={[styles.captionText, { color: palette.text }]}>
                {trimmedCaption}
              </Text>
            ) : null}

            {isDecoratedTemplate && !hasInkStamp ? (
              template === 'kuliner' ? (
                <View pointerEvents="none" style={styles.bottomMotifStrip}>
                  <KulinerBottomUtensilsAndBowl
                    inkColor={palette.text}
                    accentColor={palette.accent}
                  />
                  <View
                    style={[
                      styles.motifBadge,
                      {
                        borderColor: palette.border,
                        backgroundColor: palette.tapeBg,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.motifBadgeText, { color: palette.tapeText }]}
                    >
                      YUM! • FOOD LOG
                    </Text>
                  </View>
                </View>
              ) : template === 'pita' ? (
                <View pointerEvents="none" style={styles.bottomMotifStrip}>
                  <PitaLayeredRibbonSvg
                    inkColor={palette.border}
                    accentColor={palette.accent}
                    tapeFill={palette.tapeBg}
                  />
                  <View style={styles.scrapbookBottomCluster}>
                    <PixelHeartSvg
                      inkColor={palette.text}
                      fillColor={palette.accent}
                      size={15}
                    />
                    <View
                      style={[
                        styles.motifBadge,
                        {
                          borderColor: palette.border,
                          backgroundColor: palette.photoFallbackBg,
                        },
                      ]}
                    >
                      <Text
                        style={[styles.motifBadgeText, { color: palette.text }]}
                      >
                        JOURNAL NOTES
                      </Text>
                    </View>
                  </View>
                </View>
              ) : template === 'petualang' ? (
                <View pointerEvents="none" style={styles.bottomMotifStrip}>
                  <PetualangBottomScenicSvg
                    inkColor={palette.text}
                    mutedColor={palette.mutedText}
                    accentColor={palette.accent}
                  />
                  <View
                    style={[
                      styles.expeditionStampBadge,
                      {
                        borderColor: palette.border,
                        backgroundColor: palette.photoFallbackBg,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.motifBadgeText, { color: palette.text }]}
                    >
                      ✦ JEJAK EXPEDITION ✦
                    </Text>
                  </View>
                </View>
              ) : (
                <View pointerEvents="none" style={styles.bottomMotifStrip}>
                  <RetroPopPixelHeartsSvg
                    inkColor={palette.text}
                    accentColor={palette.accent}
                  />
                  <View style={styles.retroPopRightCluster}>
                    <View
                      style={[
                        styles.motifBadge,
                        {
                          borderColor: palette.border,
                          backgroundColor: palette.tapeBg,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.motifBadgeText,
                          { color: palette.tapeText },
                        ]}
                      >
                        8-BIT • PRESS START
                      </Text>
                    </View>
                    <RetroPopArcadeButtonsSvg
                      inkColor={palette.text}
                      accentColor={palette.accent}
                    />
                  </View>
                </View>
              )
            ) : hasInkStamp ? (
              <View
                pointerEvents="none"
                style={[
                  styles.bottomShowcaseWithStamp,
                  !isDecoratedTemplate && styles.bottomShowcaseStampOnly,
                ]}
              >
                {isDecoratedTemplate ? (
                  <View style={styles.bottomCompactMotifColumn}>
                    {template === 'kuliner' ? (
                      <>
                        <KulinerBottomUtensilsAndBowl
                          inkColor={palette.text}
                          accentColor={palette.accent}
                        />
                        <View
                          style={[
                            styles.motifBadge,
                            {
                              borderColor: palette.border,
                              backgroundColor: palette.tapeBg,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.motifBadgeText,
                              { color: palette.tapeText },
                            ]}
                          >
                            YUM! • FOOD LOG
                          </Text>
                        </View>
                      </>
                    ) : template === 'pita' ? (
                      <>
                        <PitaLayeredRibbonSvg
                          inkColor={palette.border}
                          accentColor={palette.accent}
                          tapeFill={palette.tapeBg}
                        />
                        <View style={styles.scrapbookBottomCluster}>
                          <PixelHeartSvg
                            inkColor={palette.text}
                            fillColor={palette.accent}
                            size={14}
                          />
                          <View
                            style={[
                              styles.motifBadge,
                              {
                                borderColor: palette.border,
                                backgroundColor: palette.photoFallbackBg,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.motifBadgeText,
                                { color: palette.text },
                              ]}
                            >
                              JOURNAL NOTES
                            </Text>
                          </View>
                        </View>
                      </>
                    ) : template === 'petualang' ? (
                      <>
                        <PetualangBottomScenicSvg
                          inkColor={palette.text}
                          mutedColor={palette.mutedText}
                          accentColor={palette.accent}
                        />
                        <View
                          style={[
                            styles.expeditionStampBadge,
                            {
                              borderColor: palette.border,
                              backgroundColor: palette.photoFallbackBg,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.motifBadgeText,
                              { color: palette.text },
                            ]}
                          >
                            ✦ JEJAK EXPEDITION ✦
                          </Text>
                        </View>
                      </>
                    ) : (
                      <>
                        <View style={styles.retroPopRightCluster}>
                          <RetroPopPixelHeartsSvg
                            inkColor={palette.text}
                            accentColor={palette.accent}
                          />
                          <RetroPopArcadeButtonsSvg
                            inkColor={palette.text}
                            accentColor={palette.accent}
                          />
                        </View>
                        <View
                          style={[
                            styles.motifBadge,
                            {
                              borderColor: palette.border,
                              backgroundColor: palette.tapeBg,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.motifBadgeText,
                              { color: palette.tapeText },
                            ]}
                          >
                            8-BIT • PRESS START
                          </Text>
                        </View>
                      </>
                    )}
                  </View>
                ) : null}

                <View style={styles.bottomStampSlot}>
                  <PolaroidInkStamp
                    stampStyle={stampStyle}
                    inkColor={palette.stampInk}
                    regionLabel={stampRegionLabel}
                    monthYearLabel={stampMonthYear}
                    coordsLabel={stampCoordsLabel}
                  />
                </View>
              </View>
            ) : null}

            <View
              style={[
                styles.footerDivider,
                { backgroundColor: palette.dividerColor },
              ]}
            />
            <Text
              style={[styles.signatureFooter, { color: palette.mutedText }]}
              numberOfLines={1}
            >
              {isStory
                ? `DIABADIKAN OLEH ${resolvedAuthorName.toUpperCase()}`
                : `DIABADIKAN OLEH ${resolvedAuthorName.toUpperCase()} • JEJAK`}
            </Text>
          </View>
        </View>
      </View>
  );

  if (isStory) {
    const storyCanvasBg =
      theme === 'classic' ? '#FAF6EE' : palette.background;
    const storySheetSurface = theme === 'classic' ? '#FFFDF8' : palette.background;
    const storyInnerAccent = theme === 'classic' ? '#E8B84B' : palette.accent;
    const storyInkBorder = theme === 'classic' ? '#2C2520' : palette.border;

    return (
      <ViewShot
        ref={containerRef}
        options={{ format: 'jpg', quality: 0.94, result: 'tmpfile' }}
        onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          onCardLayout?.(width, height);
        }}
        style={[
          styles.storyCanvasSheet,
          {
            width: ratioMeta.cardWidth,
            backgroundColor: storyCanvasBg,
            borderColor: storyInkBorder,
          },
        ]}
      >
        <View collapsable={false} style={styles.storyCanvasRoot}>
          <View style={styles.storyTopHeader}>
            <View
              style={[
                styles.storyBadgePill,
                {
                  backgroundColor: storyInnerAccent,
                  borderColor: storyInkBorder,
                },
              ]}
            >
              <Text style={[styles.storyBadgeText, { color: storyInkBorder }]}>
                FIELD ARCHIVE
              </Text>
            </View>
            <View style={styles.storyHeaderRuleWrap}>
              <View
                style={[
                  styles.storyHeaderRule,
                  { backgroundColor: palette.dividerColor },
                ]}
              />
              <Text
                style={[styles.storyHeaderDate, { color: palette.mutedText }]}
                numberOfLines={1}
              >
                {formattedDate}
              </Text>
            </View>
          </View>

          <View style={styles.storyCenterStage}>
            <View style={styles.storyCardShadowWrap}>
              <View
                style={[
                  styles.storyCardHardShadow,
                  { backgroundColor: storyInkBorder },
                ]}
              />
              <View
                style={[
                  styles.storyInnerPolaroidCard,
                  {
                    backgroundColor: storySheetSurface,
                    borderColor: storyInkBorder,
                  },
                ]}
              >
                {sheetCardElement}
              </View>
            </View>
          </View>

          <View
            style={[
              styles.storyFooterWatermarkBar,
              {
                borderTopColor: palette.dividerColor,
              },
            ]}
          >
            <View
              style={[
                styles.storyWatermarkAccentSq,
                {
                  backgroundColor: storyInnerAccent,
                  borderColor: storyInkBorder,
                },
              ]}
            />
            <Text
              style={[styles.storyWatermarkText, { color: storyInkBorder }]}
              numberOfLines={1}
            >
              JEJAK • JURNAL PETUALANGAN
            </Text>
            <View
              style={[
                styles.storyWatermarkAccentSq,
                {
                  backgroundColor: storyInnerAccent,
                  borderColor: storyInkBorder,
                },
              ]}
            />
          </View>
        </View>
      </ViewShot>
    );
  }

  return (
    <ViewShot
      ref={containerRef}
      options={{ format: 'jpg', quality: 0.92, result: 'tmpfile' }}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        onCardLayout?.(width, height);
      }}
      style={[
        styles.polaroidSheet,
        {
          width: ratioMeta.cardWidth,
          backgroundColor: palette.background,
          borderColor: palette.border,
        },
      ]}
    >
      {sheetCardElement}
    </ViewShot>
  );
}

const styles = StyleSheet.create({
  polaroidSheet: {
    borderWidth: 2,
    borderRadius: 6,
  },
  sheetRoot: {
    position: 'relative',
  },
  sheetContent: {
    position: 'relative',
  },
  scrapbookStitchFrame: {
    position: 'absolute',
    top: 5,
    left: 5,
    right: 5,
    bottom: 5,
    borderWidth: 1.3,
    borderStyle: 'dashed',
    borderRadius: 4,
    zIndex: 2,
  },
  arcadeCornerTL: {
    position: 'absolute',
    top: 5,
    left: 5,
    width: 12,
    height: 12,
    borderTopWidth: 2.5,
    borderLeftWidth: 2.5,
  },
  arcadeCornerTR: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 12,
    height: 12,
    borderTopWidth: 2.5,
    borderRightWidth: 2.5,
  },
  arcadeCornerBL: {
    position: 'absolute',
    bottom: 5,
    left: 5,
    width: 12,
    height: 12,
    borderBottomWidth: 2.5,
    borderLeftWidth: 2.5,
  },
  arcadeCornerBR: {
    position: 'absolute',
    bottom: 5,
    right: 5,
    width: 12,
    height: 12,
    borderBottomWidth: 2.5,
    borderRightWidth: 2.5,
  },
  topLeftOrnament: {
    position: 'absolute',
    top: 6,
    left: 8,
    zIndex: 4,
  },
  topRightOrnament: {
    position: 'absolute',
    top: 5,
    right: 8,
    zIndex: 4,
  },
  sideRailLeft: {
    position: 'absolute',
    top: 58,
    bottom: 34,
    left: 4,
    width: 18,
    alignItems: 'center',
    justifyContent: 'space-evenly',
    zIndex: 4,
  },
  sideRailRight: {
    position: 'absolute',
    top: 58,
    bottom: 34,
    right: 4,
    width: 18,
    alignItems: 'center',
    justifyContent: 'space-evenly',
    zIndex: 4,
  },
  tapeStampHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
  },
  tapeStampHeaderDateOnly: {
    justifyContent: 'flex-end',
  },
  tapeHeaderAvoidOrnament: {
    paddingLeft: 26,
    paddingRight: 40,
  },
  tapeBadge: {
    flexShrink: 1,
    borderWidth: 1.5,
    borderRadius: 3,
    paddingHorizontal: 9,
    paddingVertical: 4,
    transform: [{ rotate: '-1deg' }],
  },
  tapeBadgeText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9,
    letterSpacing: 0.6,
    includeFontPadding: false,
  },
  dateStampBox: {
    flexShrink: 0,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 3,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  dateStampText: {
    fontFamily: FONTS.monoBold,
    fontSize: 10,
  },
  photoStage: {
    position: 'relative',
  },
  photoFrame: {
    width: '100%',
    borderWidth: 1.5,
    borderRadius: 4,
    overflow: 'hidden',
  },
  photo: {
    width: '100%',
    height: '100%',
  },
  washiTopLeft: {
    position: 'absolute',
    top: -9,
    left: -14,
    zIndex: 5,
    transform: [{ rotate: '-26deg' }],
  },
  washiTopRight: {
    position: 'absolute',
    top: -9,
    right: -14,
    zIndex: 5,
    transform: [{ rotate: '26deg' }],
  },
  polaroidChin: {
    position: 'relative',
    gap: 8,
  },
  accentRule: {
    width: 34,
    height: 3,
    borderRadius: 999,
  },
  placeTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 18,
    lineHeight: 24,
    includeFontPadding: false,
  },
  locationMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  areaText: {
    flexShrink: 1,
    fontFamily: FONTS.monoBold,
    fontSize: 12,
    lineHeight: 17,
  },
  categoryBadge: {
    flexShrink: 0,
    borderWidth: 1.5,
    borderRadius: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  categoryBadgeText: {
    fontFamily: FONTS.monoBold,
    fontSize: 10.5,
    color: '#2C2520',
  },
  captionText: {
    marginTop: 2,
    fontFamily: FONTS.mono,
    fontSize: 13,
    lineHeight: 20,
  },
  bottomMotifStrip: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  motifBadge: {
    borderWidth: 1.5,
    borderRadius: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  expeditionStampBadge: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: 3,
    paddingHorizontal: 8,
    paddingVertical: 3,
    transform: [{ rotate: '-1.5deg' }],
  },
  motifBadgeText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 8.5,
    letterSpacing: 0.5,
    includeFontPadding: false,
  },
  scrapbookBottomCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  retroPopRightCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  bottomShowcaseWithStamp: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  bottomShowcaseStampOnly: {
    justifyContent: 'flex-end',
  },
  bottomCompactMotifColumn: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-start',
    gap: 5,
  },
  bottomStampSlot: {
    flexShrink: 0,
    paddingVertical: 11,
    paddingRight: 2,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  postmarkStampBox: {
    width: 128,
    height: 82,
    opacity: 0.85,
    transform: [{ rotate: '-12deg' }],
    position: 'relative',
  },
  postmarkTextOverlay: {
    position: 'absolute',
    left: 6,
    top: 11,
    width: 70,
    height: 60,
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  postmarkTopBand: {
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  postmarkCenterBand: {
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  postmarkBottomBand: {
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  postmarkRegionText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 6.2,
    textAlign: 'center',
    maxWidth: 46,
    includeFontPadding: false,
  },
  postmarkDateText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 8.2,
    letterSpacing: 0.4,
    textAlign: 'center',
    includeFontPadding: false,
  },
  postmarkSubText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 5.5,
    letterSpacing: 0.4,
    textAlign: 'center',
    includeFontPadding: false,
  },
  coordsStampBox: {
    width: 170,
    height: 48,
    opacity: 0.85,
    transform: [{ rotate: '-10deg' }],
    position: 'relative',
  },
  coordsTextOverlay: {
    position: 'absolute',
    top: 6,
    left: 6,
    right: 6,
    bottom: 5.5,
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  coordsHeaderBand: {
    height: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coordsValueBand: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coordsHeaderText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 6,
    letterSpacing: 0.6,
    textAlign: 'center',
    includeFontPadding: false,
  },
  coordsValueText: {
    fontFamily: FONTS.monoBold,
    fontSize: 7.4,
    textAlign: 'center',
  },
  badgeStampBox: {
    width: 120,
    height: 64,
    opacity: 0.85,
    transform: [{ rotate: '-11deg' }],
    position: 'relative',
  },
  badgeTextOverlay: {
    position: 'absolute',
    top: 19,
    left: 10,
    right: 10,
    bottom: 8,
    alignItems: 'center',
  },
  badgeTitleBand: {
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeSubBand: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 2,
  },
  badgeTitleText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 7.4,
    letterSpacing: 0.4,
    textAlign: 'center',
    includeFontPadding: false,
  },
  badgeSubText: {
    fontFamily: FONTS.monoBold,
    fontSize: 6.1,
    letterSpacing: 0.5,
    textAlign: 'center',
  },
  footerDivider: {
    marginTop: 10,
    height: 1,
  },
  signatureFooter: {
    marginTop: 4,
    fontFamily: FONTS.pixel,
    fontSize: 8.5,
    letterSpacing: 0.5,
    textAlign: 'center',
    includeFontPadding: false,
  },
  storyCanvasSheet: {
    height: 676,
    borderWidth: 2,
    borderRadius: 6,
  },
  storyCanvasRoot: {
    flex: 1,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 14,
    justifyContent: 'space-between',
  },
  storyTopHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  storyBadgePill: {
    borderWidth: 1.5,
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  storyBadgeText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 8,
    letterSpacing: 0.6,
    includeFontPadding: false,
  },
  storyHeaderRuleWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  storyHeaderRule: {
    flex: 1,
    height: 1.5,
  },
  storyHeaderDate: {
    fontFamily: FONTS.monoBold,
    fontSize: 9,
  },
  storyCenterStage: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 10,
  },
  storyCardShadowWrap: {
    width: '100%',
    position: 'relative',
    paddingRight: 4,
    paddingBottom: 4,
  },
  storyCardHardShadow: {
    position: 'absolute',
    top: 4,
    left: 4,
    right: 0,
    bottom: 0,
    borderRadius: 6,
  },
  storyInnerPolaroidCard: {
    borderWidth: 2,
    borderRadius: 6,
    overflow: 'hidden',
  },
  storyFooterWatermarkBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingTop: 10,
    borderTopWidth: 1.5,
  },
  storyWatermarkAccentSq: {
    width: 7,
    height: 7,
    borderWidth: 1.2,
    borderRadius: 1,
  },
  storyWatermarkText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9.5,
    letterSpacing: 1,
    includeFontPadding: false,
  },
});
