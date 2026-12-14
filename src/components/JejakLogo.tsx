import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, {
  Circle,
  ClipPath,
  Defs,
  Ellipse,
  G,
  Line,
  Path,
  Polygon,
  Rect,
} from 'react-native-svg';

import { FONTS } from '@/constants/theme';

export type JejakLogoSize = 'sm' | 'md' | 'lg';

const LOGO_DIMENSIONS: Record<
  JejakLogoSize,
  {
    emblemWidth: number;
    emblemHeight: number;
    wordmarkSize: number;
    wordmarkTracking: number;
    gap: number;
  }
> = {
  sm: {
    emblemWidth: 52,
    emblemHeight: 60,
    wordmarkSize: 18,
    wordmarkTracking: 3,
    gap: 6,
  },
  md: {
    emblemWidth: 82,
    emblemHeight: 94,
    wordmarkSize: 26,
    wordmarkTracking: 4,
    gap: 8,
  },
  lg: {
    emblemWidth: 112,
    emblemHeight: 128,
    wordmarkSize: 34,
    wordmarkTracking: 5,
    gap: 10,
  },
};

export interface JejakLogoProps {
  size?: JejakLogoSize;
  showWordmark?: boolean;
  showPin?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Standalone Terracotta Map Pin SVG matching the `JejakLogo` emblem coordinates,
 * allowing separate drop-in entrance animations on the welcome splash.
 */
export function JejakLogoPin({ size = 'md' }: { size?: JejakLogoSize }) {
  const dims = LOGO_DIMENSIONS[size];

  return (
    <Svg
      width={dims.emblemWidth}
      height={dims.emblemHeight}
      viewBox="0 0 112 128"
    >
      {/* Pin cast shadow on frame top edge */}
      <Ellipse
        cx={54}
        cy={27}
        rx={8}
        ry={2.6}
        fill="#2C2520"
        fillOpacity={0.22}
      />

      {/* Terracotta map pin pinned at top edge */}
      <Polygon points="51,23 57,23 54,30" fill="#2C2520" />
      <Path
        d="M54 3 C62.6 3 69 9.4 69 17.5 C69 24.4 54 33 54 33 C54 33 39 24.4 39 17.5 C39 9.4 45.4 3 54 3 Z"
        fill="#C85A48"
        stroke="#2C2520"
        strokeWidth={3}
        strokeLinejoin="round"
      />
      {/* Pin eyelet */}
      <Circle
        cx={54}
        cy={17}
        r={5.2}
        fill="#FAF6EE"
        stroke="#2C2520"
        strokeWidth={2.3}
      />
      {/* Pixel specular glint */}
      <Rect
        x={45}
        y={9}
        width={3}
        height={3}
        rx={1}
        fill="#FAF6EE"
        fillOpacity={0.75}
      />
    </Svg>
  );
}

/**
 * Pixel JEJAK wordmark with three retro accent dashes.
 */
export function JejakWordmark({ size = 'md' }: { size?: JejakLogoSize }) {
  const dims = LOGO_DIMENSIONS[size];

  return (
    <View style={styles.wordmarkBlock}>
      <Text
        style={[
          styles.wordmarkText,
          {
            fontSize: dims.wordmarkSize,
            letterSpacing: dims.wordmarkTracking,
          },
        ]}
      >
        JEJAK
      </Text>
      <View style={styles.wordmarkAccentRow}>
        <View style={[styles.accentDash, styles.accentDashGold]} />
        <View style={[styles.accentDash, styles.accentDashSage]} />
        <View style={[styles.accentDash, styles.accentDashClay]} />
      </View>
    </View>
  );
}

/**
 * Retro "Polaroid Pin" SVG brand emblem paired with JEJAK pixel wordmark.
 */
export function JejakLogo({
  size = 'md',
  showWordmark = true,
  showPin = true,
  style,
}: JejakLogoProps) {
  const dims = LOGO_DIMENSIONS[size];

  return (
    <View style={[styles.container, { gap: dims.gap }, style]}>
      <Svg
        width={dims.emblemWidth}
        height={dims.emblemHeight}
        viewBox="0 0 112 128"
      >
        <Defs>
          <ClipPath id="jejak-logo-photo-clip">
            <Rect x={20.5} y={31.5} width={67} height={53} rx={3} />
          </ClipPath>
        </Defs>

        {/* Retro hard drop shadow */}
        <Rect
          x={15}
          y={25}
          width={88}
          height={98}
          rx={10}
          fill="#2C2520"
        />

        {/* Warm cream Polaroid sheet */}
        <Rect
          x={10}
          y={20}
          width={88}
          height={98}
          rx={10}
          fill="#FAF6EE"
          stroke="#2C2520"
          strokeWidth={4}
        />

        {/* Photo sky background */}
        <Rect
          x={19}
          y={30}
          width={70}
          height={56}
          rx={4}
          fill="#F5E8CE"
        />

        {/* Clipped landscape inside photo frame */}
        <G clipPath="url(#jejak-logo-photo-clip)">
          {/* Subtle sky horizon band */}
          <Rect x={19} y={30} width={70} height={24} fill="#F8EED8" />

          {/* Golden retro sun */}
          <Circle
            cx={67}
            cy={47}
            r={9}
            fill="#E8B84B"
            stroke="#2C2520"
            strokeWidth={2}
          />
          <Line
            x1={67}
            y1={33.5}
            x2={67}
            y2={35.8}
            stroke="#2C2520"
            strokeWidth={1.8}
            strokeLinecap="round"
          />
          <Line
            x1={56}
            y1={38.5}
            x2={57.8}
            y2={40.2}
            stroke="#2C2520"
            strokeWidth={1.8}
            strokeLinecap="round"
          />
          <Line
            x1={78}
            y1={38.5}
            x2={76.2}
            y2={40.2}
            stroke="#2C2520"
            strokeWidth={1.8}
            strokeLinecap="round"
          />

          {/* Far sage mountain ridge */}
          <Path
            d="M19 69 L36 53 L53 66 L68 55 L89 72 V87 H19 Z"
            fill="#4B7560"
            stroke="#2C2520"
            strokeWidth={2}
            strokeLinejoin="round"
          />

          {/* Front sage green hill */}
          <Path
            d="M19 74 C31 62, 47 64, 59 73 C70 81, 80 71, 89 67 V87 H19 Z"
            fill="#5B8A72"
            stroke="#2C2520"
            strokeWidth={2.2}
            strokeLinejoin="round"
          />
        </G>

        {/* Crisp photo border */}
        <Rect
          x={19}
          y={30}
          width={70}
          height={56}
          rx={4}
          fill="none"
          stroke="#2C2520"
          strokeWidth={3}
        />

        {/* Retro Polaroid chin lines & stamp mark */}
        <Rect
          x={22}
          y={97}
          width={32}
          height={4}
          rx={2}
          fill="#2C2520"
          fillOpacity={0.22}
        />
        <Rect
          x={22}
          y={104}
          width={20}
          height={3.5}
          rx={1.5}
          fill="#2C2520"
          fillOpacity={0.14}
        />
        <Circle cx={82} cy={101} r={5} fill="#E8B84B" stroke="#2C2520" strokeWidth={1.8} />

        {showPin ? (
          <>
            {/* Pin cast shadow on frame top edge */}
            <Ellipse
              cx={54}
              cy={27}
              rx={8}
              ry={2.6}
              fill="#2C2520"
              fillOpacity={0.22}
            />

            {/* Terracotta map pin pinned at top edge */}
            <Polygon points="51,23 57,23 54,30" fill="#2C2520" />
            <Path
              d="M54 3 C62.6 3 69 9.4 69 17.5 C69 24.4 54 33 54 33 C54 33 39 24.4 39 17.5 C39 9.4 45.4 3 54 3 Z"
              fill="#C85A48"
              stroke="#2C2520"
              strokeWidth={3}
              strokeLinejoin="round"
            />
            {/* Pin eyelet */}
            <Circle
              cx={54}
              cy={17}
              r={5.2}
              fill="#FAF6EE"
              stroke="#2C2520"
              strokeWidth={2.3}
            />
            {/* Pixel specular glint */}
            <Rect
              x={45}
              y={9}
              width={3}
              height={3}
              rx={1}
              fill="#FAF6EE"
              fillOpacity={0.75}
            />
          </>
        ) : null}
      </Svg>

      {showWordmark ? <JejakWordmark size={size} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordmarkBlock: {
    alignItems: 'center',
    gap: 5,
  },
  wordmarkText: {
    fontFamily: FONTS.pixelBold,
    color: '#2C2520',
    includeFontPadding: false,
  },
  wordmarkAccentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  accentDash: {
    height: 4,
    borderRadius: 2,
    borderWidth: 1,
    borderColor: '#2C2520',
  },
  accentDashGold: {
    width: 24,
    backgroundColor: '#E8B84B',
  },
  accentDashSage: {
    width: 14,
    backgroundColor: '#5B8A72',
  },
  accentDashClay: {
    width: 10,
    backgroundColor: '#C85A48',
  },
});
