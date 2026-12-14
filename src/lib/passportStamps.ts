export type PassportStampId =
  | 'first_spot'
  | 'night_wanderer'
  | 'route_curator'
  | 'loyal_explorer'
  | 'reaction_collector'
  | 'chat_driver'
  | 'legend_50'
  | 'route_conqueror_50';

export interface PassportSpotMetrics {
  totalJejak: number;
  uniqueSpots: number;
  nightSpots: number;
  reactionsReceived: number;
  commentsActivity: number;
}

export interface PassportStampDefinition {
  id: PassportStampId;
  code: string;
  title: string;
  shortLabel: string;
  icon: string;
  requirementDescription: string;
  target: number;
  unitLabel: string;
  inkColor: string;
  badgeTextColor: string;
  tintBg: string;
  tiltDeg: string;
  getCurrentValue: (metrics: PassportSpotMetrics) => number;
}

export interface EvaluatedPassportStamp extends PassportStampDefinition {
  current: number;
  unlocked: boolean;
  progressRatio: number;
  progressLabel: string;
}

export const PASSPORT_STAMPS: readonly PassportStampDefinition[] = [
  {
    id: 'first_spot',
    code: 'CAP 01',
    title: 'Jejak Pertama',
    shortLabel: 'Jejak Pertama',
    icon: '👣',
    requirementDescription: 'Unggah minimal 1 spot',
    target: 1,
    unitLabel: 'Spot',
    inkColor: '#5B8A72',
    badgeTextColor: '#FAF6EE',
    tintBg: '#E7F2EC',
    tiltDeg: '-1.6deg',
    getCurrentValue: (m) => m.totalJejak,
  },
  {
    id: 'night_wanderer',
    code: 'CAP 02',
    title: 'Pengembara Malam',
    shortLabel: 'Pengembara Malam',
    icon: '🌙',
    requirementDescription: 'Unggah 3 spot jam 20:00–04:00',
    target: 3,
    unitLabel: 'Malam',
    inkColor: '#2C2520',
    badgeTextColor: '#E8B84B',
    tintBg: '#F1ECE2',
    tiltDeg: '1.6deg',
    getCurrentValue: (m) => m.nightSpots,
  },
  {
    id: 'route_curator',
    code: 'CAP 03',
    title: 'Kurator Rute',
    shortLabel: 'Kurator Rute',
    icon: '🧭',
    requirementDescription: 'Kunjungi 10 lokasi unik',
    target: 10,
    unitLabel: 'Lokasi Unik',
    inkColor: '#D68C29',
    badgeTextColor: '#2C2520',
    tintBg: '#FDF3D3',
    tiltDeg: '-1.4deg',
    getCurrentValue: (m) => m.uniqueSpots,
  },
  {
    id: 'loyal_explorer',
    code: 'CAP 04',
    title: 'Penjelajah Setia',
    shortLabel: 'Penjelajah Setia',
    icon: '🎒',
    requirementDescription: 'Unggah minimal 25 spot',
    target: 25,
    unitLabel: 'Spot',
    inkColor: '#C85A48',
    badgeTextColor: '#FAF6EE',
    tintBg: '#FCEBE7',
    tiltDeg: '1.5deg',
    getCurrentValue: (m) => m.totalJejak,
  },
  {
    id: 'reaction_collector',
    code: 'CAP 05',
    title: 'Kolektor Reaksi',
    shortLabel: 'Kolektor Reaksi',
    icon: '✨',
    requirementDescription: 'Terima 30 reaksi di spotmu',
    target: 30,
    unitLabel: 'Reaksi',
    inkColor: '#D64550',
    badgeTextColor: '#FAF6EE',
    tintBg: '#FBE8EA',
    tiltDeg: '-1.5deg',
    getCurrentValue: (m) => m.reactionsReceived,
  },
  {
    id: 'chat_driver',
    code: 'CAP 06',
    title: 'Penggerak Obrolan',
    shortLabel: 'Penggerak Obrolan',
    icon: '💬',
    requirementDescription: 'Tulis/terima 25 komentar party',
    target: 25,
    unitLabel: 'Komentar',
    inkColor: '#4A7C7E',
    badgeTextColor: '#FAF6EE',
    tintBg: '#E6F1F1',
    tiltDeg: '1.4deg',
    getCurrentValue: (m) => m.commentsActivity,
  },
  {
    id: 'legend_50',
    code: 'CAP 07',
    title: 'Legenda 50 Jejak',
    shortLabel: 'Legenda 50',
    icon: '👑',
    requirementDescription: 'Unggah minimal 50 spot',
    target: 50,
    unitLabel: 'Spot',
    inkColor: '#8E6B23',
    badgeTextColor: '#FAF6EE',
    tintBg: '#FAF0C8',
    tiltDeg: '-1.3deg',
    getCurrentValue: (m) => m.totalJejak,
  },
  {
    id: 'route_conqueror_50',
    code: 'CAP 08',
    title: 'Penakluk 50 Rute',
    shortLabel: 'Penakluk 50 Rute',
    icon: '🗺️',
    requirementDescription: 'Kunjungi 50 lokasi unik',
    target: 50,
    unitLabel: 'Lokasi Unik',
    inkColor: '#3B6E57',
    badgeTextColor: '#FAF6EE',
    tintBg: '#E3F0EA',
    tiltDeg: '1.3deg',
    getCurrentValue: (m) => m.uniqueSpots,
  },
] as const;

const STAMP_BY_ID = new Map<string, PassportStampDefinition>(
  PASSPORT_STAMPS.map((stamp) => [stamp.id, stamp])
);

export function getPassportStampById(
  stampId?: string | null
): PassportStampDefinition | null {
  if (!stampId) return null;
  return STAMP_BY_ID.get(stampId) ?? null;
}

export function evaluatePassportStamps(
  metrics: PassportSpotMetrics
): EvaluatedPassportStamp[] {
  return PASSPORT_STAMPS.map((stamp) => {
    const rawCurrent = Math.max(0, stamp.getCurrentValue(metrics));
    const capped = Math.min(rawCurrent, stamp.target);
    const unlocked = rawCurrent >= stamp.target;
    return {
      ...stamp,
      current: rawCurrent,
      unlocked,
      progressRatio: stamp.target > 0 ? Math.min(1, capped / stamp.target) : 1,
      progressLabel: `${capped}/${stamp.target} ${stamp.unitLabel}`,
    };
  });
}

export function isMissingEquippedStampColumnError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const msg = error.message?.toLowerCase() ?? '';
  if (msg.includes('equipped_stamp')) {
    return true;
  }
  return error.code === '42703' || error.code === 'PGRST204';
}
