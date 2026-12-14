import { useEffect } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useAnimatedValue,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FONTS } from '@/constants/theme';
import type { InAppPartyNotification } from '@/context/NotificationContext';

const RETRO_PAPER = '#FAF6EE';
const RETRO_INK = '#2C2520';
const RETRO_GOLD = '#E8B84B';

export interface RetroNotificationBannerProps {
  notification: InAppPartyNotification | null;
  onPress: (notification: InAppPartyNotification) => void;
  onDismiss: () => void;
}

function resolveBadgeIcon(notification: InAppPartyNotification): string {
  if (notification.type === 'reaction') {
    return notification.emoji || '✨';
  }
  if (notification.type === 'comment') {
    return '💬';
  }
  return '📸';
}

function resolveCategoryTag(notification: InAppPartyNotification): string {
  if (notification.type === 'reaction') {
    return 'REAKSI BARU';
  }
  if (notification.type === 'comment') {
    return 'KOMENTAR BARU';
  }
  return 'JEJAK BARU';
}

/**
 * Top retro toast banner displaying live party activity in #FAF6EE / #2C2520 / #E8B84B
 * styling for 4 seconds, tappable to open the related spot detail screen.
 */
export function RetroNotificationBanner({
  notification,
  onPress,
  onDismiss,
}: RetroNotificationBannerProps) {
  const insets = useSafeAreaInsets();
  const slideY = useAnimatedValue(-120);
  const opacity = useAnimatedValue(0);

  useEffect(() => {
    if (!notification) {
      return;
    }

    slideY.setValue(-90);
    opacity.setValue(0);

    Animated.parallel([
      Animated.spring(slideY, {
        toValue: 0,
        useNativeDriver: Platform.OS !== 'web',
        speed: 22,
        bounciness: 8,
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: 180,
        useNativeDriver: Platform.OS !== 'web',
      }),
    ]).start();
  }, [notification, opacity, slideY]);

  if (!notification) {
    return null;
  }

  return (
    <View
      pointerEvents="box-none"
      style={[styles.overlayWrapper, { top: insets.top + 8 }]}
    >
      <Animated.View
        style={[
          styles.animatedContainer,
          {
            opacity,
            transform: [{ translateY: slideY }],
          },
        ]}
      >
        <View pointerEvents="none" style={styles.shadowBox} />
        <Pressable
          onPress={() => onPress(notification)}
          accessibilityRole="button"
          accessibilityLabel={`Buka notifikasi: ${notification.message}`}
          style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
        >
          <View style={styles.accentRibbon} />

          <View style={styles.contentRow}>
            <View style={styles.iconBox}>
              <Text style={styles.iconText}>
                {resolveBadgeIcon(notification)}
              </Text>
            </View>

            <View style={styles.textColumn}>
              <View style={styles.headerRow}>
                <View style={styles.tagPill}>
                  <Text style={styles.tagText}>
                    {resolveCategoryTag(notification)}
                  </Text>
                </View>
                <Text style={styles.ctaHint}>KETUK BUKA →</Text>
              </View>

              <Text style={styles.messageText} numberOfLines={2}>
                {notification.message}
              </Text>
            </View>

            <Pressable
              onPress={(event) => {
                event.stopPropagation();
                onDismiss();
              }}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Tutup banner notifikasi"
              style={({ pressed }) => [
                styles.closeButton,
                pressed && styles.closeButtonPressed,
              ]}
            >
              <Text style={styles.closeText}>✕</Text>
            </Pressable>
          </View>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlayWrapper: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 9500,
    elevation: 20,
    alignItems: 'center',
  },
  animatedContainer: {
    position: 'relative',
    width: '100%',
    maxWidth: 520,
    paddingRight: 4,
    paddingBottom: 4,
  },
  shadowBox: {
    position: 'absolute',
    top: 4,
    left: 4,
    right: 0,
    bottom: 0,
    backgroundColor: RETRO_INK,
    borderRadius: 12,
  },
  card: {
    backgroundColor: RETRO_PAPER,
    borderWidth: 2,
    borderColor: RETRO_INK,
    borderRadius: 12,
    overflow: 'hidden',
  },
  cardPressed: {
    opacity: 0.92,
  },
  accentRibbon: {
    height: 4,
    backgroundColor: RETRO_GOLD,
    borderBottomWidth: 1.5,
    borderBottomColor: RETRO_INK,
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: 9,
    backgroundColor: RETRO_GOLD,
    borderWidth: 1.5,
    borderColor: RETRO_INK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconText: {
    fontSize: 18,
  },
  textColumn: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  tagPill: {
    backgroundColor: RETRO_INK,
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  tagText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 8,
    letterSpacing: 0.6,
    color: RETRO_GOLD,
  },
  ctaHint: {
    fontFamily: FONTS.pixelBold,
    fontSize: 8,
    color: RETRO_INK,
    opacity: 0.72,
  },
  messageText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    lineHeight: 16,
    color: RETRO_INK,
  },
  closeButton: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: RETRO_INK,
    backgroundColor: '#EFE6D2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeButtonPressed: {
    opacity: 0.7,
  },
  closeText: {
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    lineHeight: 13,
    color: RETRO_INK,
  },
});
