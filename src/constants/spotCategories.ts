import { extractFirstEmoji } from '@/lib/emoji';

export const MAX_CUSTOM_PARTY_CATEGORIES = 8;
export const MAX_CATEGORY_LABEL_LENGTH = 14;

export interface PartyCustomCategory {
  id: string;
  emoji: string;
  label: string;
}

export interface ResolvedSpotCategory {
  id: string;
  emoji: string;
  label: string;
  bgColor: string;
}

const CATEGORY_BADGE_BG_PALETTE = [
  '#F3E5D0',
  '#FBE8E1',
  '#FAF0C8',
  '#E1ECE7',
] as const;

const LEGACY_SPOT_CATEGORIES: Record<string, ResolvedSpotCategory> = {
  ngopi: { id: 'ngopi', emoji: '☕', label: 'Ngopi', bgColor: '#F3E5D0' },
  makan: { id: 'makan', emoji: '🍜', label: 'Makan', bgColor: '#FBE8E1' },
  view: { id: 'view', emoji: '🌅', label: 'View', bgColor: '#FAF0C8' },
  nugas: { id: 'nugas', emoji: '💻', label: 'Nugas', bgColor: '#E1ECE7' },
};

/**
 * Normalizes raw JSON/array data from `parties.custom_categories` into a clean,
 * deduplicated list capped at `MAX_CUSTOM_PARTY_CATEGORIES`.
 */
export function normalizeCustomCategories(raw: unknown): PartyCustomCategory[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const seenIds = new Set<string>();
  const normalized: PartyCustomCategory[] = [];

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }

    const record = entry as Record<string, unknown>;
    const rawId = typeof record.id === 'string' ? record.id.trim() : '';
    const rawEmoji =
      typeof record.emoji === 'string'
        ? (extractFirstEmoji(record.emoji) ?? record.emoji.trim())
        : '';
    const rawLabel =
      typeof record.label === 'string'
        ? record.label.trim().slice(0, MAX_CATEGORY_LABEL_LENGTH)
        : '';

    if (!rawId || !rawEmoji || !rawLabel || seenIds.has(rawId)) {
      continue;
    }

    seenIds.add(rawId);
    normalized.push({
      id: rawId,
      emoji: rawEmoji,
      label: rawLabel,
    });

    if (normalized.length >= MAX_CUSTOM_PARTY_CATEGORIES) {
      break;
    }
  }

  return normalized;
}

/**
 * Generates a readable, collision-free category ID derived from its label.
 */
export function createPartyCategoryId(
  label: string,
  existingCategories: readonly PartyCustomCategory[]
): string {
  const existingIds = new Set(existingCategories.map((item) => item.id));
  const baseSlug = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);

  const root = baseSlug || 'kategori';
  if (!existingIds.has(root)) {
    return root;
  }

  let suffix = 2;
  while (existingIds.has(`${root}-${suffix}`)) {
    suffix += 1;
  }
  return `${root}-${suffix}`;
}

function formatFallbackCategoryLabel(rawCategory: string): string {
  const cleaned = rawCategory
    .replace(/-\d+$/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  if (!cleaned) {
    return 'Kategori';
  }
  return cleaned
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
    .slice(0, MAX_CATEGORY_LABEL_LENGTH);
}

/**
 * Resolves badge metadata for a spot's `category`, checking the active party's
 * custom categories first and safely falling back for legacy or removed labels.
 */
export function resolveSpotCategoryMeta(
  category?: string | null,
  customCategories?: readonly PartyCustomCategory[] | null
): ResolvedSpotCategory | null {
  const trimmed = category?.trim();
  if (!trimmed) {
    return null;
  }

  const normalizedKey = trimmed.toLowerCase();
  const customList = customCategories ?? [];

  for (let index = 0; index < customList.length; index += 1) {
    const item = customList[index];
    if (
      item.id === trimmed ||
      item.id.toLowerCase() === normalizedKey ||
      item.label.toLowerCase() === normalizedKey
    ) {
      return {
        id: item.id,
        emoji: item.emoji,
        label: item.label,
        bgColor:
          CATEGORY_BADGE_BG_PALETTE[index % CATEGORY_BADGE_BG_PALETTE.length],
      };
    }
  }

  const legacy = LEGACY_SPOT_CATEGORIES[normalizedKey];
  if (legacy) {
    return legacy;
  }

  return {
    id: trimmed,
    emoji: '🏷️',
    label: formatFallbackCategoryLabel(trimmed),
    bgColor: '#EFE8DB',
  };
}
