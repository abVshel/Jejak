import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Ellipse, G, Line, Path, Rect } from 'react-native-svg';

import { COLORS, FONTS } from '@/constants/theme';

export type AvatarGender = 'boy' | 'girl';

export type RetroAvatarId =
  | 'boy_1'
  | 'boy_2'
  | 'boy_3'
  | 'boy_4'
  | 'boy_5'
  | 'girl_1'
  | 'girl_2'
  | 'girl_3'
  | 'girl_4'
  | 'girl_5';

export interface RetroAvatarMeta {
  id: RetroAvatarId;
  gender: AvatarGender;
  name: string;
  tagline: string;
  accentColor: string;
  bgColor: string;
}

export const RETRO_AVATARS: readonly RetroAvatarMeta[] = [
  {
    id: 'boy_1',
    gender: 'boy',
    name: 'Anak Kopi',
    tagline: 'Beanie & kopi hangat',
    accentColor: COLORS.primary,
    bgColor: '#F3DFCF',
  },
  {
    id: 'boy_2',
    gender: 'boy',
    name: 'Lensa Retro',
    tagline: 'Kamera vintage klasik',
    accentColor: COLORS.secondary,
    bgColor: '#DCE8E0',
  },
  {
    id: 'boy_3',
    gender: 'boy',
    name: 'Anak Skena',
    tagline: 'Kacamata bulat kalem',
    accentColor: COLORS.gold,
    bgColor: '#F6E7BD',
  },
  {
    id: 'boy_4',
    gender: 'boy',
    name: 'Anak Hoodie',
    tagline: 'Petualang hoodie cozy',
    accentColor: COLORS.secondary,
    bgColor: '#D8E3EB',
  },
  {
    id: 'boy_5',
    gender: 'boy',
    name: 'Buru Kuliner',
    tagline: 'Topi rimba penjelajah',
    accentColor: COLORS.gold,
    bgColor: '#F2DAC9',
  },
  {
    id: 'girl_1',
    gender: 'girl',
    name: 'Hijab Pastel',
    tagline: 'Anggun & santai',
    accentColor: COLORS.secondary,
    bgColor: '#DFECE5',
  },
  {
    id: 'girl_2',
    gender: 'girl',
    name: 'Si Kacamata',
    tagline: 'Pemotret berbingkai bulat',
    accentColor: COLORS.primary,
    bgColor: '#F7DCD2',
  },
  {
    id: 'girl_3',
    gender: 'girl',
    name: 'Anak Kafe',
    tagline: 'Topi beret klasik',
    accentColor: COLORS.primary,
    bgColor: '#F5E7C6',
  },
  {
    id: 'girl_4',
    gender: 'girl',
    name: 'Si Kepang',
    tagline: 'Kepang ceria pita emas',
    accentColor: COLORS.gold,
    bgColor: '#DDEAE2',
  },
  {
    id: 'girl_5',
    gender: 'girl',
    name: 'Anak Senja',
    tagline: 'Bandana hangat sore hari',
    accentColor: COLORS.primary,
    bgColor: '#F6D7C9',
  },
] as const;

const AVATAR_META_MAP: Record<RetroAvatarId, RetroAvatarMeta> = {
  boy_1: RETRO_AVATARS[0],
  boy_2: RETRO_AVATARS[1],
  boy_3: RETRO_AVATARS[2],
  boy_4: RETRO_AVATARS[3],
  boy_5: RETRO_AVATARS[4],
  girl_1: RETRO_AVATARS[5],
  girl_2: RETRO_AVATARS[6],
  girl_3: RETRO_AVATARS[7],
  girl_4: RETRO_AVATARS[8],
  girl_5: RETRO_AVATARS[9],
};

export function isRetroAvatarId(value?: string | null): value is RetroAvatarId {
  if (!value) return false;
  return Object.prototype.hasOwnProperty.call(AVATAR_META_MAP, value);
}

export function getRetroAvatarMeta(
  avatarId?: string | null
): RetroAvatarMeta | null {
  if (!isRetroAvatarId(avatarId)) return null;
  return AVATAR_META_MAP[avatarId];
}

const INK = '#2D2A2E';
const SKIN = '#F7D2B1';
const SKIN_WARM = '#F1C59F';

function RetroFace({
  skin = SKIN,
  smile = true,
  glasses = false,
}: {
  skin?: string;
  smile?: boolean;
  glasses?: boolean;
}) {
  return (
    <G>
      <Rect
        x={27}
        y={42}
        width={10}
        height={10}
        rx={3}
        fill={skin}
        stroke={INK}
        strokeWidth={2.2}
      />
      <Circle cx={18} cy={32} r={3.2} fill={skin} stroke={INK} strokeWidth={2.2} />
      <Circle cx={46} cy={32} r={3.2} fill={skin} stroke={INK} strokeWidth={2.2} />
      <Rect
        x={18.5}
        y={18}
        width={27}
        height={27}
        rx={12}
        fill={skin}
        stroke={INK}
        strokeWidth={2.4}
      />
      <Ellipse cx={23} cy={35.5} rx={2.5} ry={1.4} fill="#F08A7E" opacity={0.55} />
      <Ellipse cx={41} cy={35.5} rx={2.5} ry={1.4} fill="#F08A7E" opacity={0.55} />
      <Circle cx={26.5} cy={31.5} r={2.1} fill={INK} />
      <Circle cx={37.5} cy={31.5} r={2.1} fill={INK} />
      <Circle cx={25.8} cy={30.8} r={0.75} fill="#FFFDF9" />
      <Circle cx={36.8} cy={30.8} r={0.75} fill="#FFFDF9" />
      {smile ? (
        <Path
          d="M 28.8 38.2 Q 32 41 35.2 38.2"
          fill="none"
          stroke={INK}
          strokeWidth={2}
          strokeLinecap="round"
        />
      ) : (
        <Line
          x1={29.5}
          y1={38.8}
          x2={34.5}
          y2={38.8}
          stroke={INK}
          strokeWidth={2}
          strokeLinecap="round"
        />
      )}
      {glasses ? (
        <G>
          <Circle
            cx={26.5}
            cy={31.5}
            r={5.1}
            fill="rgba(255,253,249,0.22)"
            stroke={INK}
            strokeWidth={2}
          />
          <Circle
            cx={37.5}
            cy={31.5}
            r={5.1}
            fill="rgba(255,253,249,0.22)"
            stroke={INK}
            strokeWidth={2}
          />
          <Line x1={31.6} y1={31.5} x2={32.4} y2={31.5} stroke={INK} strokeWidth={2} />
          <Line x1={19} y1={30.5} x2={21.5} y2={31} stroke={INK} strokeWidth={1.8} />
          <Line x1={42.5} y1={31} x2={45} y2={30.5} stroke={INK} strokeWidth={1.8} />
        </G>
      ) : null}
    </G>
  );
}

function CharacterArtwork({ id }: { id: RetroAvatarId }) {
  const meta = AVATAR_META_MAP[id];

  switch (id) {
    case 'boy_1':
      return (
        <G>
          <Rect x={0} y={0} width={64} height={64} fill={meta.bgColor} />
          {/* Espresso sweater */}
          <Path
            d="M 14 64 C 14 49, 50 49, 50 64 Z"
            fill="#4A3F45"
            stroke={INK}
            strokeWidth={2.4}
          />
          <RetroFace />
          {/* Dark bangs under beanie */}
          <Path
            d="M 20 25 Q 26 20 32 24 Q 38 20 44 25 L 44 20 L 20 20 Z"
            fill="#3C3134"
            stroke={INK}
            strokeWidth={2}
          />
          {/* Ribbed coral beanie + pom */}
          <Circle cx={32} cy={8.5} r={3.5} fill="#FFFDF9" stroke={INK} strokeWidth={2.2} />
          <Path
            d="M 17 21 C 17 10, 47 10, 47 21 Z"
            fill={COLORS.primary}
            stroke={INK}
            strokeWidth={2.4}
          />
          <Rect
            x={15.5}
            y={18.5}
            width={33}
            height={6.5}
            rx={3.2}
            fill="#D45B40"
            stroke={INK}
            strokeWidth={2.2}
          />
          <Line x1={23} y1={19} x2={23} y2={24.5} stroke={INK} strokeWidth={1.5} />
          <Line x1={32} y1={19} x2={32} y2={24.5} stroke={INK} strokeWidth={1.5} />
          <Line x1={41} y1={19} x2={41} y2={24.5} stroke={INK} strokeWidth={1.5} />
          {/* Cozy coffee mug badge on chest */}
          <Rect
            x={26.5}
            y={52}
            width={11}
            height={9}
            rx={2.5}
            fill="#FFFDF9"
            stroke={INK}
            strokeWidth={2}
          />
          <Path
            d="M 37.5 54.5 C 40.5 54.5, 40.5 59, 37.5 59"
            fill="none"
            stroke={INK}
            strokeWidth={1.8}
          />
          <Line x1={29.5} y1={48.5} x2={30.5} y2={50.5} stroke="#FFFDF9" strokeWidth={1.6} strokeLinecap="round" />
          <Line x1={34} y1={48} x2={34.5} y2={50.5} stroke="#FFFDF9" strokeWidth={1.6} strokeLinecap="round" />
        </G>
      );

    case 'boy_2':
      return (
        <G>
          <Rect x={0} y={0} width={64} height={64} fill={meta.bgColor} />
          {/* Sage overshirt */}
          <Path
            d="M 14 64 C 14 49, 50 49, 50 64 Z"
            fill={COLORS.secondary}
            stroke={INK}
            strokeWidth={2.4}
          />
          <RetroFace skin={SKIN_WARM} />
          {/* Explorer parted hair */}
          <Path
            d="M 17 29 C 16 14, 48 13, 47 29 C 43 22, 36 22, 32 25 C 27 21, 21 23, 17 29 Z"
            fill="#3B3238"
            stroke={INK}
            strokeWidth={2.3}
          />
          {/* Vintage camera strap + body */}
          <Line x1={24} y1={49} x2={26} y2={54} stroke={INK} strokeWidth={2.2} />
          <Line x1={40} y1={49} x2={38} y2={54} stroke={INK} strokeWidth={2.2} />
          <Rect
            x={22}
            y={53}
            width={20}
            height={11}
            rx={3}
            fill="#2D2A2E"
            stroke={INK}
            strokeWidth={1.8}
          />
          <Rect x={24} y={53} width={16} height={3.5} rx={1.5} fill="#E8E1D5" />
          <Circle cx={32} cy={59} r={3.6} fill={COLORS.gold} stroke="#FFFDF9" strokeWidth={1.5} />
          <Circle cx={32} cy={59} r={1.4} fill={INK} />
        </G>
      );

    case 'boy_3':
      return (
        <G>
          <Rect x={0} y={0} width={64} height={64} fill={meta.bgColor} />
          {/* Dark skena jacket + cream collar */}
          <Path
            d="M 14 64 C 14 49, 50 49, 50 64 Z"
            fill="#2D2A2E"
            stroke={INK}
            strokeWidth={2.4}
          />
          <Path d="M 25 50 L 32 58 L 39 50 Z" fill="#FFFDF9" stroke={INK} strokeWidth={1.8} />
          <RetroFace glasses smile={false} />
          {/* Fluffy curtain bangs */}
          <Path
            d="M 17 30 C 16 13, 48 13, 47 30 C 44 23, 39 21, 33.5 25.5 C 32 22, 26 21, 20 26 Z"
            fill="#2D2A2E"
            stroke={INK}
            strokeWidth={2.3}
          />
        </G>
      );

    case 'boy_4':
      return (
        <G>
          <Rect x={0} y={0} width={64} height={64} fill={meta.bgColor} />
          {/* Cozy sage hoodie outer + hood */}
          <Path
            d="M 13 64 C 13 48, 51 48, 51 64 Z"
            fill={COLORS.secondary}
            stroke={INK}
            strokeWidth={2.4}
          />
          <Ellipse
            cx={32}
            cy={29}
            rx={19}
            ry={19.5}
            fill={COLORS.secondary}
            stroke={INK}
            strokeWidth={2.4}
          />
          <Ellipse
            cx={32}
            cy={30.5}
            rx={15}
            ry={15}
            fill="#4F6E61"
            stroke={INK}
            strokeWidth={2}
          />
          <RetroFace />
          {/* Hair tuft inside hood */}
          <Path
            d="M 21 25 Q 27 18 32 23 Q 38 18 43 25 C 40 19, 24 19, 21 25 Z"
            fill="#5C4438"
            stroke={INK}
            strokeWidth={1.8}
          />
          {/* Hoodie drawstrings */}
          <Line x1={27} y1={48} x2={27} y2={60} stroke="#FFFDF9" strokeWidth={2.2} strokeLinecap="round" />
          <Line x1={37} y1={48} x2={37} y2={60} stroke="#FFFDF9" strokeWidth={2.2} strokeLinecap="round" />
          <Circle cx={27} cy={60} r={1.8} fill={COLORS.gold} stroke={INK} strokeWidth={1.2} />
          <Circle cx={37} cy={60} r={1.8} fill={COLORS.gold} stroke={INK} strokeWidth={1.2} />
        </G>
      );

    case 'boy_5':
      return (
        <G>
          <Rect x={0} y={0} width={64} height={64} fill={meta.bgColor} />
          {/* Adventure cream tee + ochre utility vest */}
          <Path
            d="M 14 64 C 14 49, 50 49, 50 64 Z"
            fill="#FFFDF9"
            stroke={INK}
            strokeWidth={2.4}
          />
          <Path d="M 14 64 C 14 52, 23 50, 26 50 L 26 64 Z" fill="#C97D5D" stroke={INK} strokeWidth={2} />
          <Path d="M 50 64 C 50 52, 41 50, 38 50 L 38 64 Z" fill="#C97D5D" stroke={INK} strokeWidth={2} />
          <RetroFace skin={SKIN_WARM} />
          {/* Short dark hair */}
          <Path
            d="M 19 26 L 45 26 L 43 21 L 21 21 Z"
            fill="#3B302E"
            stroke={INK}
            strokeWidth={1.8}
          />
          {/* Topi rimba (bucket hat) */}
          <Path
            d="M 20 20 L 23 10.5 Q 32 9 41 10.5 L 44 20 Z"
            fill={COLORS.gold}
            stroke={INK}
            strokeWidth={2.4}
          />
          <Rect x={20.5} y={17} width={23} height={3.5} fill={COLORS.secondary} stroke={INK} strokeWidth={1.6} />
          <Ellipse
            cx={32}
            cy={21.5}
            rx={21}
            ry={4.5}
            fill={COLORS.gold}
            stroke={INK}
            strokeWidth={2.4}
          />
        </G>
      );

    case 'girl_1':
      return (
        <G>
          <Rect x={0} y={0} width={64} height={64} fill={meta.bgColor} />
          {/* Coral cardigan */}
          <Path
            d="M 14 64 C 14 50, 50 50, 50 64 Z"
            fill={COLORS.primary}
            stroke={INK}
            strokeWidth={2.4}
          />
          {/* Pastel sage hijab outer drape */}
          <Path
            d="M 13 60 C 12 36, 13 13, 32 13 C 51 13, 52 36, 51 60 C 44 54, 20 54, 13 60 Z"
            fill="#84AA9A"
            stroke={INK}
            strokeWidth={2.4}
          />
          {/* Soft cream inner hijab frame */}
          <Circle cx={32} cy={31.5} r={14.5} fill="#FFFDF9" stroke={INK} strokeWidth={2} />
          <RetroFace />
          {/* Re-drape hijab front fold over chin */}
          <Path
            d="M 16.5 34 C 17 47, 47 47, 47.5 34 C 48 45, 44 55, 32 56 C 20 55, 16 45, 16.5 34 Z"
            fill="#84AA9A"
            stroke={INK}
            strokeWidth={2.2}
          />
        </G>
      );

    case 'girl_2':
      return (
        <G>
          <Rect x={0} y={0} width={64} height={64} fill={meta.bgColor} />
          {/* Back bob hair */}
          <Path
            d="M 14 45 C 14 14, 50 14, 50 45 C 46 47, 18 47, 14 45 Z"
            fill="#5C3F36"
            stroke={INK}
            strokeWidth={2.4}
          />
          {/* Coral top */}
          <Path
            d="M 14 64 C 14 49, 50 49, 50 64 Z"
            fill={COLORS.primary}
            stroke={INK}
            strokeWidth={2.4}
          />
          <RetroFace glasses />
          {/* Curved bangs */}
          <Path
            d="M 17 29 C 17 14, 47 14, 47 29 C 41 24, 34 25, 32 23 C 29 25, 22 24, 17 29 Z"
            fill="#5C3F36"
            stroke={INK}
            strokeWidth={2.2}
          />
          {/* Mini instant camera pin */}
          <Rect x={37} y={53} width={10} height={8} rx={2} fill="#FFFDF9" stroke={INK} strokeWidth={1.8} />
          <Circle cx={42} cy={57} r={2.2} fill={COLORS.gold} stroke={INK} strokeWidth={1.3} />
        </G>
      );

    case 'girl_3':
      return (
        <G>
          <Rect x={0} y={0} width={64} height={64} fill={meta.bgColor} />
          {/* Wavy chestnut back hair */}
          <Path
            d="M 13 52 C 12 16, 52 16, 51 52 Z"
            fill="#5B4035"
            stroke={INK}
            strokeWidth={2.4}
          />
          {/* Striped cafe top */}
          <Path
            d="M 14 64 C 14 49, 50 49, 50 64 Z"
            fill="#FFFDF9"
            stroke={INK}
            strokeWidth={2.4}
          />
          <Line x1={20} y1={55} x2={44} y2={55} stroke={INK} strokeWidth={2.2} />
          <Line x1={16} y1={60} x2={48} y2={60} stroke={INK} strokeWidth={2.2} />
          <RetroFace />
          {/* Side bangs */}
          <Path
            d="M 17 28 C 19 20, 45 20, 47 28 C 40 24, 35 23, 32 25 C 28 23, 22 24, 17 28 Z"
            fill="#5B4035"
            stroke={INK}
            strokeWidth={2}
          />
          {/* Beret hat tilted */}
          <G transform="rotate(-10 32 16)">
            <Line x1={32} y1={7} x2={33} y2={11} stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
            <Ellipse
              cx={32}
              cy={15}
              rx={16}
              ry={6.5}
              fill={COLORS.primary}
              stroke={INK}
              strokeWidth={2.4}
            />
            <Path
              d="M 18 19.5 Q 32 22.5 46 19.5"
              fill="none"
              stroke={INK}
              strokeWidth={2.6}
              strokeLinecap="round"
            />
          </G>
        </G>
      );

    case 'girl_4':
      return (
        <G>
          <Rect x={0} y={0} width={64} height={64} fill={meta.bgColor} />
          {/* Twin braided pigtails behind shoulders */}
          <Circle cx={15} cy={38} r={4.2} fill="#4E3833" stroke={INK} strokeWidth={2} />
          <Circle cx={14} cy={45} r={3.8} fill="#4E3833" stroke={INK} strokeWidth={2} />
          <Circle cx={14} cy={52} r={3.2} fill="#4E3833" stroke={INK} strokeWidth={2} />
          <Circle cx={49} cy={38} r={4.2} fill="#4E3833" stroke={INK} strokeWidth={2} />
          <Circle cx={50} cy={45} r={3.8} fill="#4E3833" stroke={INK} strokeWidth={2} />
          <Circle cx={50} cy={52} r={3.2} fill="#4E3833" stroke={INK} strokeWidth={2} />
          {/* Gold scrunchies */}
          <Circle cx={16} cy={34.5} r={2.4} fill={COLORS.gold} stroke={INK} strokeWidth={1.6} />
          <Circle cx={48} cy={34.5} r={2.4} fill={COLORS.gold} stroke={INK} strokeWidth={1.6} />
          {/* Sage collar shirt */}
          <Path
            d="M 16 64 C 16 49, 48 49, 48 64 Z"
            fill={COLORS.secondary}
            stroke={INK}
            strokeWidth={2.4}
          />
          <Path d="M 26 50 L 32 56 L 38 50 Z" fill="#FFFDF9" stroke={INK} strokeWidth={1.8} />
          <RetroFace />
          {/* Parted brunette hair */}
          <Path
            d="M 17 30 C 17 13, 47 13, 47 30 C 42 23, 36 22, 32 25 C 28 22, 22 23, 17 30 Z"
            fill="#4E3833"
            stroke={INK}
            strokeWidth={2.3}
          />
        </G>
      );

    case 'girl_5':
      return (
        <G>
          <Rect x={0} y={0} width={64} height={64} fill={meta.bgColor} />
          {/* Flowing dark hair */}
          <Path
            d="M 12 56 C 11 16, 53 16, 52 56 Z"
            fill="#3B313A"
            stroke={INK}
            strokeWidth={2.4}
          />
          {/* Warm gold knit sweater */}
          <Path
            d="M 14 64 C 14 49, 50 49, 50 64 Z"
            fill={COLORS.gold}
            stroke={INK}
            strokeWidth={2.4}
          />
          <RetroFace skin={SKIN_WARM} />
          {/* Bangs */}
          <Path
            d="M 17 29 C 18 17, 46 17, 47 29 C 40 24, 34 26, 32 23 C 29 26, 23 24, 17 29 Z"
            fill="#3B313A"
            stroke={INK}
            strokeWidth={2.1}
          />
          {/* Sunset bandana across forehead + side knot */}
          <Path
            d="M 17.5 23 C 20 15, 44 15, 46.5 23 C 38 20, 26 20, 17.5 23 Z"
            fill={COLORS.primary}
            stroke={INK}
            strokeWidth={2.2}
          />
          <Circle cx={44.5} cy={17.5} r={3} fill={COLORS.primary} stroke={INK} strokeWidth={1.8} />
          <Circle cx={44.5} cy={17.5} r={1.1} fill={COLORS.gold} />
        </G>
      );
  }
}

export interface RetroAvatarProps {
  avatarId?: string | null;
  username?: string | null;
  fallbackColor?: string | null;
  size?: number;
  rounded?: number;
  showBorder?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Renders one of the 10 Cozy Retro SVG characters when `avatarId` is set,
 * or falls back cleanly to a retro initial badge using `fallbackColor`.
 */
export function RetroAvatar({
  avatarId,
  username,
  fallbackColor = COLORS.primary,
  size = 36,
  rounded = 8,
  showBorder = true,
  style,
}: RetroAvatarProps) {
  const validId = isRetroAvatarId(avatarId) ? avatarId : null;
  const initial = (username?.trim() || 'P').charAt(0).toUpperCase();

  return (
    <View
      style={[
        styles.container,
        {
          width: size,
          height: size,
          borderRadius: rounded,
          backgroundColor: validId
            ? AVATAR_META_MAP[validId].bgColor
            : fallbackColor || COLORS.primary,
        },
        showBorder && styles.bordered,
        style,
      ]}
    >
      {validId ? (
        <Svg width="100%" height="100%" viewBox="0 0 64 64">
          <CharacterArtwork id={validId} />
        </Svg>
      ) : (
        <Text
          style={[
            styles.fallbackInitial,
            { fontSize: Math.max(11, Math.round(size * 0.44)) },
          ]}
        >
          {initial}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bordered: {
    borderWidth: 2,
    borderColor: COLORS.ink,
  },
  fallbackInitial: {
    fontFamily: FONTS.pixelBold,
    color: COLORS.surface,
    includeFontPadding: false,
  },
});
