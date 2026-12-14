import { StyleSheet, Text, View } from 'react-native';

import { COLORS, FONTS } from '@/constants/theme';
import { getPassportStampById } from '@/lib/passportStamps';

export interface EquippedStampBadgeProps {
  stampId?: string | null;
  size?: 'sm' | 'md';
}

/**
 * Compact retro passport stamp pill shown beside usernames in Feed/Detail and
 * in the Character Sheet on Profile.
 */
export function EquippedStampBadge({
  stampId,
  size = 'sm',
}: EquippedStampBadgeProps) {
  const stamp = getPassportStampById(stampId);
  if (!stamp) return null;

  const isMedium = size === 'md';

  return (
    <View
      style={[
        styles.pill,
        isMedium ? styles.pillMedium : styles.pillSmall,
        {
          backgroundColor: stamp.tintBg,
          borderColor: stamp.inkColor,
        },
      ]}
      accessibilityLabel={`Gelar stempel: ${stamp.title}`}
    >
      <Text style={isMedium ? styles.iconMedium : styles.iconSmall}>
        {stamp.icon}
      </Text>
      <Text
        style={[
          styles.label,
          isMedium ? styles.labelMedium : styles.labelSmall,
          { color: COLORS.ink },
        ]}
        numberOfLines={1}
      >
        {stamp.shortLabel}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: 6,
    maxWidth: '100%',
    flexShrink: 0,
  },
  pillSmall: {
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  pillMedium: {
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  iconSmall: {
    fontSize: 10,
    lineHeight: 12,
  },
  iconMedium: {
    fontSize: 12,
    lineHeight: 14,
  },
  label: {
    fontFamily: FONTS.pixelBold,
    includeFontPadding: false,
    flexShrink: 1,
  },
  labelSmall: {
    fontSize: 8.5,
    letterSpacing: 0.3,
  },
  labelMedium: {
    fontSize: 9.5,
    letterSpacing: 0.4,
  },
});
