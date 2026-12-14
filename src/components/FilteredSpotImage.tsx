import { Image, type ImageContentFit } from 'expo-image';
import {
  StyleSheet,
  View,
  type ImageStyle,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

export const ANALOG_FILM_FILTERS = [
  'original',
  'kodak',
  'fuji',
  'sepia',
] as const;

export const LEGACY_PHOTO_FILTERS = ['asli', 'senja', 'klasik', 'mono'] as const;

export const PHOTO_FILTERS = [
  ...ANALOG_FILM_FILTERS,
  ...LEGACY_PHOTO_FILTERS,
] as const;

export type AnalogFilmFilter = (typeof ANALOG_FILM_FILTERS)[number];
export type SpotPhotoFilter = (typeof PHOTO_FILTERS)[number];

export interface PhotoFilterMeta {
  id: SpotPhotoFilter;
  label: string;
  swatchColor: string;
  filter: ViewStyle['filter'];
  overlayColor: string | null;
}

export const PHOTO_FILTER_PRESETS: readonly PhotoFilterMeta[] = [
  {
    id: 'original',
    label: 'Original',
    swatchColor: '#FAF6EE',
    filter: undefined,
    overlayColor: null,
  },
  {
    id: 'kodak',
    label: 'Warm Kodak',
    swatchColor: '#E8B84B',
    filter: [{ sepia: 0.25 }, { saturate: 1.2 }, { brightness: 1.04 }],
    overlayColor: 'rgba(232, 184, 75, 0.18)',
  },
  {
    id: 'fuji',
    label: 'Fuji Cool',
    swatchColor: '#5B8A72',
    filter: [{ saturate: 0.94 }, { contrast: 1.06 }, { brightness: 1.01 }],
    overlayColor: 'rgba(56, 148, 146, 0.18)',
  },
  {
    id: 'sepia',
    label: 'Vintage Sepia',
    swatchColor: '#9A6B4A',
    filter: [
      { sepia: 0.56 },
      { contrast: 0.88 },
      { saturate: 0.72 },
      { brightness: 1.04 },
    ],
    overlayColor: 'rgba(130, 86, 52, 0.22)',
  },
] as const;

const LEGACY_FILTER_MAP: Record<
  (typeof LEGACY_PHOTO_FILTERS)[number],
  PhotoFilterMeta
> = {
  asli: PHOTO_FILTER_PRESETS[0],
  senja: {
    id: 'senja',
    label: 'SENJA',
    swatchColor: '#E8B84B',
    filter: [{ sepia: 0.35 }, { saturate: 1.18 }, { brightness: 1.03 }],
    overlayColor: 'rgba(233, 184, 74, 0.14)',
  },
  klasik: {
    id: 'klasik',
    label: 'KLASIK',
    swatchColor: '#E8E1D5',
    filter: [
      { sepia: 0.22 },
      { contrast: 0.86 },
      { saturate: 0.78 },
      { brightness: 1.05 },
    ],
    overlayColor: 'rgba(244, 239, 230, 0.16)',
  },
  mono: {
    id: 'mono',
    label: 'MONO',
    swatchColor: '#6E6A6F',
    filter: [{ grayscale: 1 }, { contrast: 1.08 }],
    overlayColor: null,
  },
};

const FILTER_MAP: Record<SpotPhotoFilter, PhotoFilterMeta> = {
  original: PHOTO_FILTER_PRESETS[0],
  kodak: PHOTO_FILTER_PRESETS[1],
  fuji: PHOTO_FILTER_PRESETS[2],
  sepia: PHOTO_FILTER_PRESETS[3],
  ...LEGACY_FILTER_MAP,
};

const FILTER_URL_PATTERN =
  /_\d+_(original|kodak|fuji|sepia|asli|senja|klasik|mono)\.[a-z0-9]+(?:[?#].*)?$/i;

export function parsePhotoFilterFromUrl(url?: string | null): SpotPhotoFilter {
  if (!url) return 'original';
  const match = FILTER_URL_PATTERN.exec(url);
  if (!match) return 'original';
  const candidate = match[1].toLowerCase();
  if (candidate in FILTER_MAP) {
    return candidate as SpotPhotoFilter;
  }
  return 'original';
}

export interface FilteredSpotImageProps {
  uri: string;
  filter?: SpotPhotoFilter;
  style?: StyleProp<ViewStyle>;
  imageStyle?: StyleProp<ImageStyle>;
  contentFit?: ImageContentFit;
  transition?: number;
  onLoadEnd?: () => void;
}

/**
 * Renders a spot photo with one of the 4 Analog Roll Film presets (`original`,
 * `kodak`, `fuji`, `sepia`) plus legacy filename presets, inferring the preset
 * from the uploaded filename when no explicit `filter` prop is supplied.
 */
export function FilteredSpotImage({
  uri,
  filter,
  style,
  imageStyle,
  contentFit = 'cover',
  transition,
  onLoadEnd,
}: FilteredSpotImageProps) {
  const activeFilterId = filter ?? parsePhotoFilterFromUrl(uri);
  const preset = FILTER_MAP[activeFilterId] ?? PHOTO_FILTER_PRESETS[0];

  return (
    <View style={[styles.container, style, { filter: preset.filter }]}>
      <Image
        source={{ uri }}
        style={[styles.image, imageStyle]}
        contentFit={contentFit}
        transition={transition}
        onLoadEnd={onLoadEnd}
      />
      {preset.overlayColor ? (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: preset.overlayColor },
          ]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    position: 'relative',
  },
  image: {
    width: '100%',
    height: '100%',
  },
});
