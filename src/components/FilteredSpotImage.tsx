import { Image, type ImageContentFit } from 'expo-image';
import {
  StyleSheet,
  View,
  type ImageStyle,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

export const PHOTO_FILTERS = ['asli', 'senja', 'klasik', 'mono'] as const;
export type SpotPhotoFilter = (typeof PHOTO_FILTERS)[number];

export interface PhotoFilterMeta {
  id: SpotPhotoFilter;
  label: string;
  filter: ViewStyle['filter'];
  overlayColor: string | null;
}

export const PHOTO_FILTER_PRESETS: readonly PhotoFilterMeta[] = [
  {
    id: 'asli',
    label: 'ASLI',
    filter: undefined,
    overlayColor: null,
  },
  {
    id: 'senja',
    label: 'SENJA',
    filter: [{ sepia: 0.35 }, { saturate: 1.18 }, { brightness: 1.03 }],
    overlayColor: 'rgba(233, 184, 74, 0.14)',
  },
  {
    id: 'klasik',
    label: 'KLASIK',
    filter: [
      { sepia: 0.22 },
      { contrast: 0.86 },
      { saturate: 0.78 },
      { brightness: 1.05 },
    ],
    overlayColor: 'rgba(244, 239, 230, 0.16)',
  },
  {
    id: 'mono',
    label: 'MONO',
    filter: [{ grayscale: 1 }, { contrast: 1.08 }],
    overlayColor: null,
  },
] as const;

const FILTER_MAP: Record<SpotPhotoFilter, PhotoFilterMeta> = {
  asli: PHOTO_FILTER_PRESETS[0],
  senja: PHOTO_FILTER_PRESETS[1],
  klasik: PHOTO_FILTER_PRESETS[2],
  mono: PHOTO_FILTER_PRESETS[3],
};

const FILTER_URL_PATTERN =
  /_\d+_(asli|senja|klasik|mono)\.[a-z0-9]+(?:[?#].*)?$/i;

export function parsePhotoFilterFromUrl(url?: string | null): SpotPhotoFilter {
  if (!url) return 'asli';
  const match = FILTER_URL_PATTERN.exec(url);
  if (!match) return 'asli';
  const candidate = match[1].toLowerCase();
  if (
    candidate === 'asli' ||
    candidate === 'senja' ||
    candidate === 'klasik' ||
    candidate === 'mono'
  ) {
    return candidate;
  }
  return 'asli';
}

export interface FilteredSpotImageProps {
  uri: string;
  filter?: SpotPhotoFilter;
  style?: StyleProp<ViewStyle>;
  imageStyle?: StyleProp<ImageStyle>;
  contentFit?: ImageContentFit;
  transition?: number;
}

/**
 * Renders a spot photo with one of the 4 cozy retro filter presets (`asli`,
 * `senja`, `klasik`, `mono`), inferring the preset from the uploaded filename
 * when no explicit `filter` prop is supplied.
 */
export function FilteredSpotImage({
  uri,
  filter,
  style,
  imageStyle,
  contentFit = 'cover',
  transition,
}: FilteredSpotImageProps) {
  const activeFilterId = filter ?? parsePhotoFilterFromUrl(uri);
  const preset = FILTER_MAP[activeFilterId];

  return (
    <View style={[styles.container, style, { filter: preset.filter }]}>
      <Image
        source={{ uri }}
        style={[styles.image, imageStyle]}
        contentFit={contentFit}
        transition={transition}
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
