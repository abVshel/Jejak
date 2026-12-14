import { useMemo } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { G, Rect } from 'react-native-svg';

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
    bgColor: '#F4E3C1',
  },
  {
    id: 'boy_2',
    gender: 'boy',
    name: 'Lensa Retro',
    tagline: 'Kamera vintage klasik',
    accentColor: COLORS.secondary,
    bgColor: '#DDE8E0',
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
    bgColor: '#DCE7EE',
  },
  {
    id: 'boy_5',
    gender: 'boy',
    name: 'Buru Kuliner',
    tagline: 'Topi rimba penjelajah',
    accentColor: COLORS.gold,
    bgColor: '#F7DFD5',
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
    bgColor: '#F6E7C3',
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
    bgColor: '#F8DDD0',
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

const GRID_SIZE = 24;

interface PixelBackdropPalette {
  top: string;
  upper: string;
  lower: string;
  bottom: string;
  sparkle: string;
  edgeLight: string;
}

interface PixelSpriteSpec {
  backdrop: PixelBackdropPalette;
  palette: Record<string, string>;
  rows: readonly string[];
}

const SHARED_SKIN_WARM: Record<string, string> = {
  K: '#2C2520',
  W: '#FFFDF8',
  A: '#FFE4CA',
  S: '#F5CAA4',
  D: '#D99E73',
  C: '#EE8176',
  Q: '#964C42',
};

const SHARED_SKIN_TAN: Record<string, string> = {
  K: '#2C2520',
  W: '#FFFDF8',
  A: '#FAD4B2',
  S: '#E8B588',
  D: '#C5875A',
  C: '#E8776A',
  Q: '#864237',
};

const PIXEL_SPRITES: Record<RetroAvatarId, PixelSpriteSpec> = {
  boy_1: {
    backdrop: {
      top: '#FBF0DA',
      upper: '#F4DFC0',
      lower: '#EBD0AB',
      bottom: '#DFBF95',
      sparkle: '#FFFDF8',
      edgeLight: '#FFF6E6',
    },
    palette: {
      ...SHARED_SKIN_WARM,
      B: '#C85A48',
      b: '#E57C67',
      P: '#943B2E',
      R: '#4E3325',
      r: '#734F3A',
      H: '#5B8A72',
      h: '#7CAD94',
      E: '#39624E',
      G: '#E8B84B',
    },
    rows: [
      '........................',
      '.........KKKKKK.........',
      '.......KKbbBBPPKK.......',
      '......KbBBbBBbBPPK......',
      '.....KbBBBbBBbBBPPK.....',
      '.....KBBBBbBBbBBBBK.....',
      '....KKPPPPPPPPPPPPKK....',
      '....KbBbBbBbBbBbBbPK....',
      '....KKKrRrrRRrRRrKKK....',
      '.....KrRAAAAASSSRRK.....',
      '....KKSAAWKSSSWKASKK....',
      '....KDSSSKKSSSKKSSDK....',
      '....KKSCSSSSSSSSCSKK....',
      '.....KSSSSKQQKSSSSK.....',
      '......KSSDDDDDDSSK......',
      '.......KKKDDDDKKK.......',
      '......KEEHDDDDHEEK......',
      '.....KhHEEWWWWEEHHK.....',
      '....KhHHHEEWWEEHHHHK....',
      '....KHHhHKEWWKHHHHHK....',
      '...KhHHHKEEWWEKHHHHHK...',
      '...KHHHHEKGGGWKHEHHHK...',
      '...KEEEEEKGGGKKKEEEEK...',
      '...KKKKKKKKKKKKKKKKKK...',
    ],
  },
  boy_2: {
    backdrop: {
      top: '#EBF4EE',
      upper: '#DCEAE1',
      lower: '#CBE0D3',
      bottom: '#B9D4C3',
      sparkle: '#FFFDF8',
      edgeLight: '#F4FAF6',
    },
    palette: {
      ...SHARED_SKIN_WARM,
      R: '#7D4D2B',
      r: '#A56D43',
      p: '#54311A',
      Y: '#E8B84B',
      y: '#F6D373',
      O: '#B88824',
      M: '#565A62',
      m: '#B3BDC6',
      L: '#79B2D8',
      B: '#E06D53',
    },
    rows: [
      '........................',
      '.......KKKKKK...........',
      '......KrrRRRrKKK........',
      '.....KrrRRRRRrRpK.......',
      '....KrRRRRrrRRRRpK......',
      '....KRRRRrRRrRRRpK......',
      '....KRRppRRRRppRRK......',
      '....KrpAASSSAAApRK......',
      '.....KAAAAAAAAASSK......',
      '....KKSAAWKSSSWKASKK....',
      '....KDSSSKKSSSKKSSDK....',
      '....KKSCSSSSSSSSCSKK....',
      '.....KSSSSKQQKSSSSK.....',
      '......KSSDDDDDDSSK......',
      '.......KKKDDDDKKK.......',
      '......KyyKDDDDKyyK......',
      '.....KyyYKKWWKKYyyK.....',
      '....KyyYYKWMMWKYyyOK....',
      '....KYYYKMMMMBMKYYOK....',
      '...KyyYYKMMLLBMKYYOOK...',
      '...KYYYYKMMLWMMKYYOOK...',
      '...KYYOOKKMMMMKKYOOOK...',
      '...KOOOOKKKKKKKKOOOOK...',
      '...KKKKKKKKKKKKKKKKKK...',
    ],
  },
  boy_3: {
    backdrop: {
      top: '#FDF5DF',
      upper: '#F8E8BE',
      lower: '#EEDB9F',
      bottom: '#E3CB82',
      sparkle: '#FFFDF8',
      edgeLight: '#FFF9EA',
    },
    palette: {
      ...SHARED_SKIN_WARM,
      R: '#3C3942',
      r: '#605B68',
      J: '#4E6E8E',
      j: '#7A9CB8',
      N: '#334A63',
      G: '#CFE5EF',
      B: '#E06D53',
    },
    rows: [
      '........................',
      '.......KKKKKKKK.........',
      '......KrrRRRRRRKK.......',
      '.....KrrRRRRrRRRRK......',
      '....KrRRRrRRRRrRRRK.....',
      '....KRRRRrRRRRrRRRK.....',
      '....KRRKKRRRRKKRRRK.....',
      '....KRKAAASSSSAAKRK.....',
      '.....KAAKKKKKKKKAAK.....',
      '....KKKGKWKGGKWKGKKK....',
      '....KDKGKKKGGKKKGKDK....',
      '....KKSCKKKKKKKKCSKK....',
      '.....KSSSSKQQKSSSSK.....',
      '......KSSDDDDDDSSK......',
      '.......KKKDDDDKKK.......',
      '......KjjKDDDDKjjK......',
      '.....KjjJKKBBKKJjjK.....',
      '....KjjJJKWWWWKJjjNK....',
      '....KJJJJKBBBBKJJJNK....',
      '...KjjJJJKWWWWKJJJNNK...',
      '...KJJJJJKBBBBKJJJNNK...',
      '...KJJNNNKWWWWKJJNNNK...',
      '...KNNNNNKKKKKKNNNNNK...',
      '...KKKKKKKKKKKKKKKKKK...',
    ],
  },
  boy_4: {
    backdrop: {
      top: '#EAF1F6',
      upper: '#DCE7EE',
      lower: '#CADAE5',
      bottom: '#B6CADA',
      sparkle: '#FFFDF8',
      edgeLight: '#F4F8FB',
    },
    palette: {
      ...SHARED_SKIN_WARM,
      M: '#557996',
      m: '#769BB8',
      N: '#3A566E',
      Y: '#E8B84B',
      y: '#F7D473',
      R: '#6B442A',
      B: '#D97757',
      b: '#EC9374',
      H: '#5B8A72',
    },
    rows: [
      '........................',
      '........KKKKKKK.........',
      '......KKmmMMMMNKK.......',
      '.....KmmMMYYMMMMNK......',
      '....KmMMMMYYMMMMMNK.....',
      '....KMMMMMMMMMMMMNK.....',
      '...KKyyyyYYYYYYYYKK.....',
      '...KYYYYYKKKKKKKK.......',
      '....KRRRRAASSSRRRK......',
      '.....KRAAWKSSSWKASK.....',
      '....KKSSSKKSSSKKSSKK....',
      '....KDSSSSSSSSSSSSDK....',
      '....KKSCSSKQQKSSCSKK....',
      '.....KSSSSDDDDSSSSK.....',
      '......KSSDDDDDDSSK......',
      '.......KKKDDDDKKK.......',
      '......KbbBDDDDKbbK......',
      '.....KbbBBWWWWKBBHK.....',
      '....KbbBBBWBBWKBBHHK....',
      '....KBBBBBWBBWKBBHHK....',
      '...KbbBBBKWWWWKBBBHHK...',
      '...KBBBBBKKKKKKBBBHHK...',
      '...KHHHHHKWWWWKHHHHHK...',
      '...KKKKKKKKKKKKKKKKKK...',
    ],
  },
  boy_5: {
    backdrop: {
      top: '#FCF0EC',
      upper: '#F9E1DA',
      lower: '#F1CEC4',
      bottom: '#E6B9AC',
      sparkle: '#FFFDF8',
      edgeLight: '#FFF6F4',
    },
    palette: {
      ...SHARED_SKIN_TAN,
      F: '#C2A265',
      f: '#E0C489',
      U: '#987A40',
      B: '#C85A48',
      b: '#E47A66',
      P: '#953A2C',
      Y: '#E8B84B',
      R: '#422B1E',
    },
    rows: [
      '........................',
      '........KKKKKKK.........',
      '......KKffFFFFUKK.......',
      '.....KffFFFFFFFUUK......',
      '.....KBBBBBBBBBBPK......',
      '...KKffffFFFFFFUUUKK....',
      '..KffffffffUUUUUUUUUK...',
      '..KKKKKKKKKKKKKKKKKKK...',
      '....KRRDDDDDDDDDDRRK....',
      '.....KAAAWKSSSWKAAK.....',
      '....KKSSSKKSSSKKSSKK....',
      '....KDSSSSSSSSSSSSDK....',
      '....KKSCSSKQQKSSCSKK....',
      '.....KSSSSDDDDSSSSK.....',
      '......KSSDDDDDDSSK......',
      '.......KKKDDDDKKK.......',
      '......KbbBDDDDKbbK......',
      '.....KbbBBWWWWKBBPK.....',
      '....KbbBBKWWWWKBBBPK....',
      '....KBBBBKWWWWKBBBPK....',
      '...KbbBBBKWWWWKBBYPPK...',
      '...KBBPPPKWWWWKBBYPPK...',
      '...KPPPPPKWWWWKPPPPPK...',
      '...KKKKKKKKKKKKKKKKKK...',
    ],
  },
  girl_1: {
    backdrop: {
      top: '#EDF5F0',
      upper: '#DFECE5',
      lower: '#CCE0D4',
      bottom: '#B8D4C4',
      sparkle: '#FFFDF8',
      edgeLight: '#F6FBF8',
    },
    palette: {
      ...SHARED_SKIN_WARM,
      H: '#6B9080',
      h: '#8FB5A3',
      E: '#486B5B',
      Y: '#E8B84B',
      y: '#F6D373',
      O: '#B88824',
    },
    rows: [
      '........................',
      '.......KKKKKKKKKK.......',
      '......KhhHHHHHHHEK......',
      '.....KhhHHHHHHHHHEK.....',
      '....KhHHHHHHHHHHHEEK....',
      '....KhHWWWWWWWWWHHEK....',
      '...KhHWAAASSSSAAWHEK....',
      '...KHHWAAASSSSAAWHEK....',
      '...KHHWASWKSSSWKSWEK....',
      '...KHHWSSKKSSSKKSWEK....',
      '...KHHWCSSSSSSSSCWEK....',
      '...KHHEWSSKQQKSSWHEK....',
      '....KHHEWSDDDDSWHEK.....',
      '....KHHHEWWWWWWHEEK.....',
      '.....KhhHHHHHHHHHEK.....',
      '....KhhHHHHhHHHHHEEK....',
      '....KyyYHHHHHHHHYyyK....',
      '...KyyYYKHHHHHHKYYyyK...',
      '...KYYYYKhhHHHhKYYYYK...',
      '...KYYYYKHHHHHHKYYOOK...',
      '...KyyYYKHHEEEHKYYOOK...',
      '...KYYOOKHEEEEHKYOOOK...',
      '...KOOOOKKKKKKKKOOOOK...',
      '...KKKKKKKKKKKKKKKKKK...',
    ],
  },
  girl_2: {
    backdrop: {
      top: '#FCEFEB',
      upper: '#F7DCD2',
      lower: '#F0C7B9',
      bottom: '#E6B2A0',
      sparkle: '#FFFDF8',
      edgeLight: '#FFF6F4',
    },
    palette: {
      ...SHARED_SKIN_WARM,
      R: '#763F2B',
      r: '#9E5D43',
      p: '#51281A',
      G: '#CFE5EF',
      Y: '#E8B84B',
      B: '#E06D53',
      b: '#F08C74',
      P: '#AF4632',
    },
    rows: [
      '........................',
      '.......KKKKKKKKKK.......',
      '......KrrRRRRRRRPK......',
      '.....KrrRRRRRRRRPPK.....',
      '....KrRRRRYYrRRRRPPK....',
      '....KRRRRrRRrRRRRPPK....',
      '...KrRRrrRRRRrrRRRPK....',
      '...KRRKAAASSSSAAKPPK....',
      '...KRPKKKKKKKKKKKPPK....',
      '...KRRKGKWKGGKWKGKPK....',
      '...KPPKGKKKGGKKKGKPK....',
      '....KKSCKKKKKKKKCSKK....',
      '.....KSSSSKQQKSSSSK.....',
      '......KSSDDDDDDSSK......',
      '.......KKKDDDDKKK.......',
      '......KbbKDDDDKbbK......',
      '.....KbbBKKWWKKBbbK.....',
      '....KbbBBKWWWWKBBbPK....',
      '....KBBBBKBBBBKBBBPK....',
      '...KbbBBBKbBBbKBBPPPK...',
      '...KBBBBbKBBBBKBBPPPK...',
      '...KBBPPPKBBBBKBBPPPK...',
      '...KPPPPPKKKKKKPPPPPK...',
      '...KKKKKKKKKKKKKKKKKK...',
    ],
  },
  girl_3: {
    backdrop: {
      top: '#FCF4DF',
      upper: '#F5E7C6',
      lower: '#EDD8A6',
      bottom: '#E2C686',
      sparkle: '#FFFDF8',
      edgeLight: '#FFF9EC',
    },
    palette: {
      ...SHARED_SKIN_WARM,
      B: '#C85A48',
      b: '#E57A66',
      P: '#953A2C',
      R: '#8A5433',
      r: '#B4774E',
      p: '#60371F',
      Y: '#E8B84B',
      y: '#F7D473',
    },
    rows: [
      '........................',
      '.........KKK............',
      '......KKbbBBKKK.........',
      '.....KbbBBBBBBbKK.......',
      '....KbbBBBBBBBBbPK......',
      '....KBBBBBBBBBBPPK......',
      '....KKKKKKKKKKKKKK......',
      '...KrrRRRRrRRRRrrpK.....',
      '...KrRKAAASSSSAAKpK.....',
      '...KRRSAAWKSSSWKASpK....',
      '...KRPDSSKKSSSKKSDpK....',
      '...KppKCSSSSSSSSCKpK....',
      '....KKKSSSKQQKSSSKKK....',
      '.......KSSDDDDSSK.......',
      '.......KKKDDDDKKK.......',
      '......KWWKyyYYKWWK......',
      '.....KWWWKKYYKKWWWK.....',
      '....KWWWWKyYYyKWWWWK....',
      '....KKKKKKKKKKKKKKKK....',
      '...KWWWWWWWWWWWWWWWWK...',
      '...KKKKKKKKKKKKKKKKKK...',
      '...KWWWWWWWWWWWWWWWWK...',
      '...KKKKKKKKKKKKKKKKKK...',
      '...KKKKKKKKKKKKKKKKKK...',
    ],
  },
  girl_4: {
    backdrop: {
      top: '#EDF5F0',
      upper: '#DDEAE2',
      lower: '#CBE0D3',
      bottom: '#B7D2C1',
      sparkle: '#FFFDF8',
      edgeLight: '#F6FAF7',
    },
    palette: {
      ...SHARED_SKIN_WARM,
      R: '#463542',
      r: '#695364',
      Y: '#E8B84B',
      y: '#F7D473',
      H: '#5B8A72',
      h: '#7CAD94',
      E: '#39624E',
    },
    rows: [
      '........................',
      '.......KKKKKKKKKK.......',
      '......KrrRRRRRRRKK......',
      '.....KrrRRrRRrRRRrK.....',
      '....KrRRRRrRRrRRRRrK....',
      '....KRRRRrRRRRrRRRRK....',
      '....KRRKKAAASSKKRRRK....',
      '....KRKAAASSSSAAAKRK....',
      '...KRKAAWKSSSSWKAAKRK...',
      '...KRKSSKKSSSSKKSSKRK...',
      '...KyyKCSSSSSSSSCKyyK...',
      '...KYYKSSSKQQKSSSKYYK...',
      '...KRKSSSSDDDDSSSSKRK...',
      '...KRKKKSSDDDDSSKKKRK...',
      '...KrK..KKDDDDKK..KrK...',
      '...KRK.KWWDDDDWWK.KRK...',
      '...KrKKWWWHHHHWWWKKrK...',
      '...KYKKWHHHHHHHHWKKYK...',
      '....KKKhHYHHHHYHhKKK....',
      '...KWWKhHHHHHHHHhKWWK...',
      '...KWWKHHHHHHHHHHKWWK...',
      '...KWWKEEEEEEEEEEEWWK...',
      '...KKKKKKKKKKKKKKKKKK...',
      '...KKKKKKKKKKKKKKKKKK...',
    ],
  },
  girl_5: {
    backdrop: {
      top: '#FDECE5',
      upper: '#F8DDD0',
      lower: '#F2C9B7',
      bottom: '#E8B39D',
      sparkle: '#FFFDF8',
      edgeLight: '#FFF5F1',
    },
    palette: {
      ...SHARED_SKIN_TAN,
      R: '#873F2E',
      r: '#B5604A',
      p: '#5B261A',
      P: '#5B261A',
      B: '#E06D53',
      b: '#F08C74',
      Y: '#E9C46A',
      y: '#F7D884',
      O: '#B88824',
    },
    rows: [
      '........................',
      '.......KKKKKKKKKK.......',
      '......KrrRRRRRRRPK......',
      '.....KrrRRRRRRRRpPK.....',
      '....KbbBBBBBBBBBbYPK....',
      '....KBBBBBBBBBBBbYPK....',
      '...KrRRKKKKKKKKKKYYpK...',
      '...KRRKAAASSSSAAKpPPK...',
      '...KRKAAAWKSSSWKAKpPK...',
      '...KRKSSSKKSSSKKSSKpK...',
      '...KppCSSSSSSSSSSCpPK...',
      '...KRpKSSSKQQKSSSKpPK...',
      '....KKKSSSDDDDSSSKKK....',
      '.......KSSDDDDSSK.......',
      '.......KKKDDDDKKK.......',
      '......KyyKDDDDKyyK......',
      '.....KyyYKKBBKKYyyK.....',
      '....KyyYYKBBBBKYYyOK....',
      '....KYYYYKbbbbKYYYOK....',
      '...KyyYYYKBBBBKYYYOOK...',
      '...KYYYYYKBBBBKYYYOOK...',
      '...KYYOOOKBBBBKYYOOOK...',
      '...KOOOOOKKKKKKOOOOOK...',
      '...KKKKKKKKKKKKKKKKKK...',
    ],
  },
};

interface PixelSpan {
  x: number;
  y: number;
  width: number;
  fill: string;
}

function compilePixelSpans(
  rows: readonly string[],
  palette: Record<string, string>
): PixelSpan[] {
  const spans: PixelSpan[] = [];

  for (let y = 0; y < GRID_SIZE; y += 1) {
    const row = rows[y] ?? '';
    let x = 0;

    while (x < GRID_SIZE) {
      const ch = row[x];
      if (!ch || ch === '.') {
        x += 1;
        continue;
      }

      const color = palette[ch];
      if (!color) {
        x += 1;
        continue;
      }

      let end = x + 1;
      while (end < GRID_SIZE && row[end] === ch) {
        end += 1;
      }

      spans.push({
        x,
        y,
        width: end - x,
        fill: color,
      });
      x = end;
    }
  }

  return spans;
}

const COMPILED_SPRITE_CACHE: Record<RetroAvatarId, PixelSpan[]> = {
  boy_1: compilePixelSpans(PIXEL_SPRITES.boy_1.rows, PIXEL_SPRITES.boy_1.palette),
  boy_2: compilePixelSpans(PIXEL_SPRITES.boy_2.rows, PIXEL_SPRITES.boy_2.palette),
  boy_3: compilePixelSpans(PIXEL_SPRITES.boy_3.rows, PIXEL_SPRITES.boy_3.palette),
  boy_4: compilePixelSpans(PIXEL_SPRITES.boy_4.rows, PIXEL_SPRITES.boy_4.palette),
  boy_5: compilePixelSpans(PIXEL_SPRITES.boy_5.rows, PIXEL_SPRITES.boy_5.palette),
  girl_1: compilePixelSpans(
    PIXEL_SPRITES.girl_1.rows,
    PIXEL_SPRITES.girl_1.palette
  ),
  girl_2: compilePixelSpans(
    PIXEL_SPRITES.girl_2.rows,
    PIXEL_SPRITES.girl_2.palette
  ),
  girl_3: compilePixelSpans(
    PIXEL_SPRITES.girl_3.rows,
    PIXEL_SPRITES.girl_3.palette
  ),
  girl_4: compilePixelSpans(
    PIXEL_SPRITES.girl_4.rows,
    PIXEL_SPRITES.girl_4.palette
  ),
  girl_5: compilePixelSpans(
    PIXEL_SPRITES.girl_5.rows,
    PIXEL_SPRITES.girl_5.palette
  ),
};

function CharacterArtwork({ id }: { id: RetroAvatarId }) {
  const spec = PIXEL_SPRITES[id];
  const spans = COMPILED_SPRITE_CACHE[id];

  const backdropElements = useMemo(
    () => (
      <G>
        <Rect x={0} y={0} width={24} height={6} fill={spec.backdrop.top} />
        <Rect x={0} y={6} width={24} height={6} fill={spec.backdrop.upper} />
        <Rect x={0} y={12} width={24} height={6} fill={spec.backdrop.lower} />
        <Rect x={0} y={18} width={24} height={6} fill={spec.backdrop.bottom} />
        {/* Warm pixel frame bevel & subtle corner sparkles */}
        <Rect x={0} y={0} width={24} height={1} fill={spec.backdrop.edgeLight} />
        <Rect x={0} y={0} width={1} height={24} fill={spec.backdrop.edgeLight} />
        <Rect x={3} y={2} width={1} height={1} fill={spec.backdrop.sparkle} />
        <Rect x={2} y={3} width={1} height={1} fill={spec.backdrop.sparkle} />
        <Rect x={20} y={4} width={1} height={1} fill={spec.backdrop.sparkle} />
        <Rect x={19} y={5} width={1} height={1} fill={spec.backdrop.sparkle} />
      </G>
    ),
    [spec]
  );

  return (
    <G>
      {backdropElements}
      {spans.map((span, idx) => (
        <Rect
          key={idx}
          x={span.x}
          y={span.y}
          width={span.width}
          height={1}
          fill={span.fill}
        />
      ))}
    </G>
  );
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
 * Renders one of the 10 32-bit retro pixel-art SVG portraits when `avatarId`
 * is set, or falls back cleanly to a retro initial badge using `fallbackColor`.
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
        <Svg width="100%" height="100%" viewBox="0 0 24 24">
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
