import * as Haptics from 'expo-haptics';
import { useEffect } from 'react';
import {
  Animated,
  Modal,
  Platform,
  StyleSheet,
  Text,
  useAnimatedValue,
  View,
} from 'react-native';

import {
  RetroButton,
  type RetroButtonVariant,
} from '@/components/RetroButton';
import { COLORS, FONTS } from '@/constants/theme';

export type RetroAlertButtonStyle = 'default' | 'cancel' | 'destructive';

export interface RetroAlertButton {
  text: string;
  style?: RetroAlertButtonStyle;
  onPress?: () => void;
}

export interface RetroAlertOptions {
  title: string;
  message?: string;
  buttons?: RetroAlertButton[];
}

export interface RetroAlertProps {
  visible: boolean;
  alert: RetroAlertOptions | null;
  onDismiss: () => void;
}

function getButtonVariant(style?: RetroAlertButtonStyle): RetroButtonVariant {
  if (style === 'destructive') return 'primary';
  if (style === 'cancel') return 'muted';
  return 'gold';
}

/**
 * Custom Cozy Retro Game modal alert replacing native system Alert dialogs.
 */
export function RetroAlert({ visible, alert, onDismiss }: RetroAlertProps) {
  const cardScale = useAnimatedValue(0.86);

  useEffect(() => {
    if (!visible || !alert) return;

    cardScale.setValue(0.86);
    Animated.spring(cardScale, {
      toValue: 1,
      useNativeDriver: Platform.OS !== 'web',
      speed: 24,
      bounciness: 11,
    }).start();

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }, [visible, alert, cardScale]);

  const resolvedButtons: RetroAlertButton[] =
    alert?.buttons && alert.buttons.length > 0
      ? alert.buttons
      : [{ text: 'OK', style: 'default' }];

  const isHorizontal = resolvedButtons.length <= 2;

  const handlePressButton = (button: RetroAlertButton) => {
    void Haptics.selectionAsync().catch(() => {});
    onDismiss();
    button.onPress?.();
  };

  const handleHardwareBack = () => {
    const cancelBtn = resolvedButtons.find((btn) => btn.style === 'cancel');
    if (cancelBtn) {
      handlePressButton(cancelBtn);
      return;
    }
    if (resolvedButtons.length === 1) {
      handlePressButton(resolvedButtons[0]);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={handleHardwareBack}
    >
      <View style={styles.backdrop}>
        <Animated.View
          style={[styles.dialogWrapper, { transform: [{ scale: cardScale }] }]}
        >
          <View pointerEvents="none" style={styles.dialogShadow} />
          <View style={styles.dialogCard}>
            <Text style={styles.title}>{alert?.title ?? ''}</Text>

            {alert?.message ? (
              <Text style={styles.message}>{alert.message}</Text>
            ) : null}

            <View
              style={[
                styles.buttonRow,
                !isHorizontal && styles.buttonColumn,
              ]}
            >
              {resolvedButtons.map((button, index) => (
                <RetroButton
                  key={`${button.text}-${index}`}
                  title={button.text}
                  onPress={() => handlePressButton(button)}
                  variant={getButtonVariant(button.style)}
                  size="sm"
                  style={isHorizontal ? styles.buttonFlex : undefined}
                />
              ))}
            </View>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(45, 42, 46, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  dialogWrapper: {
    width: '100%',
    maxWidth: 360,
    position: 'relative',
    paddingRight: 4,
    paddingBottom: 4,
  },
  dialogShadow: {
    position: 'absolute',
    top: 4,
    left: 4,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.ink,
    borderRadius: 16,
  },
  dialogCard: {
    backgroundColor: COLORS.background,
    borderWidth: 3,
    borderColor: COLORS.ink,
    borderRadius: 16,
    paddingHorizontal: 20,
    paddingVertical: 18,
    gap: 12,
  },
  title: {
    fontFamily: FONTS.pixelBold,
    fontSize: 16,
    lineHeight: 22,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  message: {
    fontFamily: FONTS.mono,
    fontSize: 13,
    lineHeight: 20,
    color: COLORS.ink,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  buttonColumn: {
    flexDirection: 'column',
  },
  buttonFlex: {
    flex: 1,
  },
});
