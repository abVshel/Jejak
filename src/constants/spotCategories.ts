export type SpotCategory = 'ngopi' | 'makan' | 'view' | 'nugas';

export interface SpotCategoryMeta {
  id: SpotCategory;
  emoji: string;
  label: string;
  bgColor: string;
}

export const SPOT_CATEGORIES: readonly SpotCategoryMeta[] = [
  {
    id: 'ngopi',
    emoji: '☕',
    label: 'Ngopi',
    bgColor: '#F3E5D0',
  },
  {
    id: 'makan',
    emoji: '🍜',
    label: 'Makan',
    bgColor: '#FBE8E1',
  },
  {
    id: 'view',
    emoji: '🌅',
    label: 'View',
    bgColor: '#FAF0C8',
  },
  {
    id: 'nugas',
    emoji: '💻',
    label: 'Nugas',
    bgColor: '#E1ECE7',
  },
] as const;

export function getSpotCategoryMeta(
  category?: string | null
): SpotCategoryMeta | null {
  if (!category) return null;
  return SPOT_CATEGORIES.find((item) => item.id === category) ?? null;
}
