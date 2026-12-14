function matchAllEmojis(trimmed: string): string[] {
  try {
    const emojiRegex =
      /(?:[\u{1F1E6}-\u{1F1FF}]{2}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}])*\uFE0F?)/gu;
    return trimmed.match(emojiRegex) ?? [];
  } catch {
    const fallbackRegex =
      /(?:[\uD83C-\uDBFF][\uDC00-\uDFFF](?:\uFE0F|\u200D[\uD83C-\uDBFF][\uDC00-\uDFFF]|[\uD83C-\uDFFB-\uD83C-\uDFFF])*|[#*0-9]\uFE0F?\u20E3|[\u2300-\u27BF]\uFE0F?)/g;
    return trimmed.match(fallbackRegex) ?? [];
  }
}

function normalizeEmojiComparable(emoji: string): string {
  return emoji.replace(/\uFE0F/g, '');
}

/**
 * Extracts all standalone emoji graphemes from free-form text input.
 */
export function extractAllEmojis(input: string): string[] {
  const trimmed = input.trim();
  if (!trimmed) return [];
  return matchAllEmojis(trimmed);
}

/**
 * Extracts the first standalone emoji grapheme from free-form text input.
 */
export function extractFirstEmoji(input: string): string | null {
  const matches = extractAllEmojis(input);
  return matches.length > 0 ? matches[0] : null;
}

/**
 * Picks the newly entered emoji when replacing an existing emoji in a single-slot
 * input (e.g. `"⏰👶"` or `"👶⏰"` -> `"👶"`), returning `null` if no new emoji
 * was entered so non-emoji characters can be ignored safely.
 */
export function extractLatestEmoji(
  input: string,
  previousEmoji = ''
): string | null {
  const matches = extractAllEmojis(input);
  if (matches.length === 0) return null;

  if (matches.length === 1) {
    const only = matches[0];
    if (
      previousEmoji &&
      normalizeEmojiComparable(only) === normalizeEmojiComparable(previousEmoji)
    ) {
      return null;
    }
    return only;
  }

  if (previousEmoji) {
    const prevNormalized = normalizeEmojiComparable(previousEmoji);
    for (let index = matches.length - 1; index >= 0; index -= 1) {
      if (normalizeEmojiComparable(matches[index]) !== prevNormalized) {
        return matches[index];
      }
    }
  }

  return matches[matches.length - 1];
}
