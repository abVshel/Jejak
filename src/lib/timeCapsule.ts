export type TimeCapsulePresetId = 'now' | '1h' | '5h' | 'custom';

export interface TimeCapsuleOptionMeta {
  id: TimeCapsulePresetId;
  label: string;
  shortLabel: string;
}

export const TIME_CAPSULE_OPTIONS: readonly TimeCapsuleOptionMeta[] = [
  { id: 'now', label: 'Segera', shortLabel: 'Segera' },
  { id: '1h', label: '1 Jam', shortLabel: '1 Jam' },
  { id: '5h', label: '5 Jam', shortLabel: '5 Jam' },
  { id: 'custom', label: 'Masukkan', shortLabel: 'Masukkan' },
] as const;

const CAPSULE_MARKER_PREFIX = '[[JEJAK_CAPSULE:';
const CAPSULE_MARKER_SUFFIX = ']]';
const CAPSULE_MARKER_REGEX =
  /\s*\[\[JEJAK_CAPSULE:([^\]]+)\]\]\s*$/i;

const SHORT_DAYS_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'] as const;

const SHORT_MONTHS_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const;

/**
 * Computes the UTC ISO unlock timestamp for a Time Capsule option, or `null`
 * for immediate publishing.
 */
export function computeCapsuleUnlockAt(
  preset: TimeCapsulePresetId,
  nowMs: number = Date.now(),
  customUnlockAtIso?: string | null
): string | null {
  if (preset === 'now') {
    return null;
  }

  if (preset === '1h') {
    return new Date(nowMs + 60 * 60 * 1000).toISOString();
  }

  if (preset === '5h') {
    return new Date(nowMs + 5 * 60 * 60 * 1000).toISOString();
  }

  if (preset === 'custom' && customUnlockAtIso) {
    const parsed = new Date(customUnlockAtIso);
    if (!Number.isNaN(parsed.getTime())) {
      const minFutureMs = nowMs + 60 * 1000;
      const effectiveMs = Math.max(parsed.getTime(), minFutureMs);
      return new Date(effectiveMs).toISOString();
    }
  }

  return null;
}

export function isMissingUnlockAtColumnError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  if (error.code !== '42703' && error.code !== 'PGRST204') {
    return Boolean(error.message?.toLowerCase().includes('unlock_at'));
  }
  return Boolean(error.message?.toLowerCase().includes('unlock_at'));
}

export function appendFallbackCapsuleTag(
  caption: string | null | undefined,
  unlockAtIso: string | null
): string | null {
  const clean = getCleanSpotCaption(caption);
  if (!unlockAtIso) {
    return clean.length > 0 ? clean : null;
  }
  const tag = `${CAPSULE_MARKER_PREFIX}${unlockAtIso}${CAPSULE_MARKER_SUFFIX}`;
  return clean.length > 0 ? `${clean}\n${tag}` : tag;
}

export function getCleanSpotCaption(caption?: string | null): string {
  if (typeof caption !== 'string') return '';
  return caption.replace(CAPSULE_MARKER_REGEX, '').trim();
}

export function resolveSpotUnlockAt(spot: {
  unlock_at?: string | null;
  caption?: string | null;
}): string | null {
  if (typeof spot.unlock_at === 'string' && spot.unlock_at.trim().length > 0) {
    const parsed = new Date(spot.unlock_at);
    if (!Number.isNaN(parsed.getTime())) {
      return spot.unlock_at.trim();
    }
  }

  if (typeof spot.caption === 'string') {
    const match = CAPSULE_MARKER_REGEX.exec(spot.caption);
    if (match && match[1]) {
      const parsed = new Date(match[1].trim());
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toISOString();
      }
    }
  }

  return null;
}

export function isSpotLocked(
  unlockAt: string | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!unlockAt) return false;
  const unlockMs = new Date(unlockAt).getTime();
  if (Number.isNaN(unlockMs)) return false;
  return unlockMs > nowMs;
}

function padTwo(value: number): string {
  return value.toString().padStart(2, '0');
}

export function formatCapsuleClockTime(date: Date): string {
  return `${padTwo(date.getHours())}:${padTwo(date.getMinutes())}`;
}

export function formatCapsuleUnlockSchedule(
  unlockAt: string,
  nowMs: number = Date.now()
): string {
  const target = new Date(unlockAt);
  if (Number.isNaN(target.getTime())) {
    return 'Segera terbuka';
  }

  const diffMs = target.getTime() - nowMs;
  const timeStr = formatCapsuleClockTime(target);
  const nowDate = new Date(nowMs);
  const isSameDay =
    target.getFullYear() === nowDate.getFullYear() &&
    target.getMonth() === nowDate.getMonth() &&
    target.getDate() === nowDate.getDate();

  const tomorrowDate = new Date(nowDate);
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const isTomorrow =
    target.getFullYear() === tomorrowDate.getFullYear() &&
    target.getMonth() === tomorrowDate.getMonth() &&
    target.getDate() === tomorrowDate.getDate();

  if (diffMs <= 0) {
    return 'Baru saja terbuka';
  }

  const totalMinutes = Math.max(1, Math.ceil(diffMs / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;

  if (isSameDay) {
    if (totalMinutes < 60) {
      return `Terbuka pukul ${timeStr} (${totalMinutes} mnt lagi)`;
    }
    return `Terbuka pukul ${timeStr} (${hours} jam${mins > 0 ? ` ${mins} mnt` : ''} lagi)`;
  }

  if (isTomorrow) {
    return `Terbuka besok pukul ${timeStr}`;
  }

  const monthLabel = SHORT_MONTHS_ID[target.getMonth()] ?? '';
  return `Terbuka ${target.getDate()} ${monthLabel} pukul ${timeStr}`;
}

export function formatCapsulePushUnlockLabel(unlockAt: string): string {
  const target = new Date(unlockAt);
  if (Number.isNaN(target.getTime())) {
    return 'waktunya tiba';
  }

  const timeStr = formatCapsuleClockTime(target);
  const monthLabel = SHORT_MONTHS_ID[target.getMonth()] ?? '';
  return `${target.getDate()} ${monthLabel} pukul ${timeStr}`;
}

export function formatCustomCapsuleButtonSummary(
  unlockAtIso: string,
  nowMs: number = Date.now()
): string {
  const target = new Date(unlockAtIso);
  if (Number.isNaN(target.getTime())) return '';

  const timeStr = formatCapsuleClockTime(target);
  const nowDate = new Date(nowMs);
  const startToday = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate()
  );
  const startTarget = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate()
  );
  const diffDays = Math.round(
    (startTarget.getTime() - startToday.getTime()) / (24 * 60 * 60 * 1000)
  );

  if (diffDays <= 0) {
    return timeStr;
  }
  if (diffDays === 1) {
    return `Besok ${timeStr}`;
  }
  const monthLabel = SHORT_MONTHS_ID[target.getMonth()] ?? '';
  return `${target.getDate()} ${monthLabel} ${timeStr}`;
}

export function formatCapsuleDayChipLabel(
  dayOffset: number,
  baseMs: number = Date.now()
): string {
  const target = new Date(baseMs);
  target.setDate(target.getDate() + dayOffset);
  const dayName = SHORT_DAYS_ID[target.getDay()] ?? '';
  const monthName = SHORT_MONTHS_ID[target.getMonth()] ?? '';
  const datePart = `${dayName}, ${target.getDate()} ${monthName}`;

  if (dayOffset === 0) {
    return `Hari Ini (${datePart})`;
  }
  if (dayOffset === 1) {
    return `Besok (${datePart})`;
  }
  if (dayOffset === 2) {
    return `Lusa (${datePart})`;
  }
  return datePart;
}
