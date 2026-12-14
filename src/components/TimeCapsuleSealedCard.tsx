import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { FONTS } from '@/constants/theme';
import { formatCapsuleUnlockSchedule } from '@/lib/timeCapsule';

interface TimeCapsuleSealedCardProps {
  authorName: string;
  unlockAt: string;
  nowMs?: number;
  compact?: boolean;
}

function SealedCapsuleEmblemSvg() {
  return (
    <Svg width={68} height={68} viewBox="0 0 68 68" fill="none">
      {/* Outer wax-seal ring */}
      <Circle cx={34} cy={34} r={30} fill="#2C2520" stroke="#E8B84B" strokeWidth={2.5} />
      <Circle
        cx={34}
        cy={34}
        r={24}
        fill="#1B1613"
        stroke="#E8B84B"
        strokeWidth={1.2}
        strokeDasharray="3 3"
      />
      {/* Sealed envelope body */}
      <Rect
        x={17}
        y={23}
        width={34}
        height={23}
        rx={3}
        fill="#FAF6EE"
        stroke="#2C2520"
        strokeWidth={2}
      />
      {/* Envelope flap lines */}
      <Path
        d="M18 25L34 36L50 25"
        stroke="#2C2520"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Wax lock badge center */}
      <Circle cx={34} cy={36} r={8.5} fill="#E8B84B" stroke="#2C2520" strokeWidth={2} />
      {/* Mini keyhole / clock hand */}
      <Line x1={34} y1={32.5} x2={34} y2={36.2} stroke="#2C2520" strokeWidth={1.8} strokeLinecap="round" />
      <Line x1={34} y1={36.2} x2={36.8} y2={37.6} stroke="#2C2520" strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

function ClockMiniSvg() {
  return (
    <Svg width={14} height={14} viewBox="0 0 16 16" fill="none">
      <Circle cx={8} cy={8} r={6.5} fill="#2C2520" stroke="#2C2520" strokeWidth={1.2} />
      <Circle cx={8} cy={8} r={4.6} fill="#FAF6EE" />
      <Line x1={8} y1={5} x2={8} y2={8} stroke="#2C2520" strokeWidth={1.5} strokeLinecap="round" />
      <Line x1={8} y1={8} x2={10.5} y2={9.4} stroke="#E06D53" strokeWidth={1.5} strokeLinecap="round" />
    </Svg>
  );
}

const SPROCKET_SLOTS = [0, 1, 2, 3, 4, 5, 6, 7];

/**
 * Retro sealed darkroom film envelope shown in place of locked Time Capsule spots
 * until `unlock_at` has elapsed for both uploader and party members.
 */
export function TimeCapsuleSealedCard({
  authorName,
  unlockAt,
  nowMs,
  compact = false,
}: TimeCapsuleSealedCardProps) {
  const resolvedAuthor = authorName.trim() || 'Penjelajah';
  const scheduleLabel = formatCapsuleUnlockSchedule(unlockAt, nowMs);

  return (
    <View style={[styles.outerFrame, compact && styles.outerFrameCompact]}>
      {/* Top film perforation track */}
      <View style={styles.sprocketRow}>
        {SPROCKET_SLOTS.map((slot) => (
          <View key={`top-${slot}`} style={styles.sprocketHole} />
        ))}
      </View>

      <View style={[styles.innerVault, compact && styles.innerVaultCompact]}>
        <View style={styles.badgePill}>
          <Text style={styles.badgeText}>KAPSUL WAKTU TERSEGEL</Text>
        </View>

        <View style={styles.emblemWrap}>
          <SealedCapsuleEmblemSvg />
        </View>

        <Text style={[styles.titleText, compact && styles.titleTextCompact]}>
          Kapsul Waktu Rahasia
        </Text>

        <Text style={styles.subtitleText} numberOfLines={compact ? 2 : 3}>
          {compact
            ? 'Foto & cerita masih dikunci dalam ruang gelap sampai waktunya terbuka.'
            : 'Lembar Polaroid ini masih tersegel rapat. Foto, lokasi detail, dan catatan akan terbuka otomatis saat hitungan selesai.'}
        </Text>

        <View style={styles.schedulePill}>
          <ClockMiniSvg />
          <Text style={styles.scheduleText} numberOfLines={1}>
            {scheduleLabel}
          </Text>
        </View>

        <View style={styles.authorFooter}>
          <Text style={styles.authorLabel} numberOfLines={1}>
            PENGIRIM: {resolvedAuthor.toUpperCase()}
          </Text>
        </View>
      </View>

      {/* Bottom film perforation track */}
      <View style={styles.sprocketRow}>
        {SPROCKET_SLOTS.map((slot) => (
          <View key={`bot-${slot}`} style={styles.sprocketHole} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outerFrame: {
    backgroundColor: '#2C2520',
    borderWidth: 2,
    borderColor: '#2C2520',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  outerFrameCompact: {
    paddingHorizontal: 8,
    paddingVertical: 7,
    gap: 6,
  },
  sprocketRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  sprocketHole: {
    width: 14,
    height: 6,
    borderRadius: 2,
    backgroundColor: '#FAF6EE',
    opacity: 0.78,
  },
  innerVault: {
    backgroundColor: '#1E1815',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(232, 184, 75, 0.52)',
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 22,
    alignItems: 'center',
    gap: 10,
  },
  innerVaultCompact: {
    paddingHorizontal: 12,
    paddingVertical: 16,
    gap: 8,
  },
  badgePill: {
    backgroundColor: '#E8B84B',
    borderWidth: 1.5,
    borderColor: '#FAF6EE',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  badgeText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9,
    color: '#2C2520',
    letterSpacing: 0.5,
    includeFontPadding: false,
  },
  emblemWrap: {
    marginVertical: 2,
  },
  titleText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 16,
    color: '#FAF6EE',
    textAlign: 'center',
    includeFontPadding: false,
  },
  titleTextCompact: {
    fontSize: 14,
  },
  subtitleText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    lineHeight: 16,
    color: '#D7CEC0',
    textAlign: 'center',
    maxWidth: 280,
  },
  schedulePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#E8B84B',
    borderWidth: 2,
    borderColor: '#FAF6EE',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
    marginTop: 2,
    maxWidth: '100%',
  },
  scheduleText: {
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: '#2C2520',
    flexShrink: 1,
  },
  authorFooter: {
    marginTop: 2,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(250, 246, 238, 0.16)',
    width: '100%',
    alignItems: 'center',
  },
  authorLabel: {
    fontFamily: FONTS.pixel,
    fontSize: 9,
    color: '#E8B84B',
    letterSpacing: 0.6,
    includeFontPadding: false,
  },
});
