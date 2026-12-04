import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  useAnimatedValue,
  View,
} from 'react-native';

import { RetroButton } from '@/components/RetroButton';
import { type SpotItem } from '@/components/SpotPostCard';
import { COLORS, FONTS } from '@/constants/theme';

export interface SpotEditModalProps {
  spot: SpotItem | null;
  saving?: boolean;
  onClose: () => void;
  onSubmit: (placeName: string, caption: string | null) => Promise<void>;
}

/**
 * Shared Cozy Retro Game modal for editing an owned spot's place name and caption.
 */
export function SpotEditModal({
  spot,
  saving = false,
  onClose,
  onSubmit,
}: SpotEditModalProps) {
  const [placeName, setPlaceName] = useState('');
  const [caption, setCaption] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const modalScale = useAnimatedValue(0.88);

  useEffect(() => {
    if (!spot) return;
    const syncTimer = setTimeout(() => {
      setPlaceName(spot.place_name);
      setCaption(spot.caption ?? '');
      setErrorText(null);
    }, 0);

    modalScale.setValue(0.88);
    Animated.spring(modalScale, {
      toValue: 1,
      useNativeDriver: Platform.OS !== 'web',
      speed: 24,
      bounciness: 11,
    }).start();

    return () => clearTimeout(syncTimer);
  }, [spot, modalScale]);

  const handleClose = () => {
    if (saving) return;
    void Haptics.selectionAsync().catch(() => {});
    setErrorText(null);
    onClose();
  };

  const handleSave = async () => {
    if (!spot || saving) return;

    const trimmedPlace = placeName.trim();
    const trimmedCaption = caption.trim();
    setErrorText(null);

    if (!trimmedPlace) {
      setErrorText('Nama tempat tidak boleh kosong ya.');
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
      return;
    }

    try {
      await onSubmit(
        trimmedPlace,
        trimmedCaption.length > 0 ? trimmedCaption : null
      );
    } catch {
      setErrorText('Gagal memperbarui catatan. Coba sebentar lagi ya.');
    }
  };

  return (
    <Modal
      visible={Boolean(spot)}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={handleClose}
    >
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <Animated.View
          style={[styles.wrapper, { transform: [{ scale: modalScale }] }]}
        >
          <View pointerEvents="none" style={styles.shadow} />
          <View style={styles.card}>
            <Text style={styles.title}>EDIT JEJAK</Text>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>NAMA TEMPAT *</Text>
              <TextInput
                value={placeName}
                onChangeText={(text) => {
                  setErrorText(null);
                  setPlaceName(text);
                }}
                placeholder="Misal: Kopi Klotok"
                placeholderTextColor={COLORS.inkMuted}
                maxLength={60}
                editable={!saving}
                style={styles.input}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>CATATAN SINGKAT (OPSIONAL)</Text>
              <TextInput
                value={caption}
                onChangeText={(text) => {
                  setErrorText(null);
                  setCaption(text);
                }}
                placeholder="Tulis ceritamu di tempat ini..."
                placeholderTextColor={COLORS.inkMuted}
                multiline
                numberOfLines={3}
                maxLength={160}
                editable={!saving}
                style={[styles.input, styles.captionInput]}
              />
            </View>

            {errorText ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{errorText}</Text>
              </View>
            ) : null}

            <View style={styles.actions}>
              <RetroButton
                title="BATAL"
                onPress={handleClose}
                disabled={saving}
                size="sm"
                variant="muted"
                style={styles.button}
              />
              <RetroButton
                title="SIMPAN"
                onPress={() => void handleSave()}
                loading={saving}
                size="sm"
                variant="secondary"
                style={styles.button}
              />
            </View>
          </View>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(45, 42, 46, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  wrapper: {
    width: '100%',
    maxWidth: 380,
    position: 'relative',
    paddingRight: 4,
    paddingBottom: 4,
  },
  shadow: {
    position: 'absolute',
    top: 4,
    left: 4,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.ink,
    borderRadius: 16,
  },
  card: {
    backgroundColor: COLORS.background,
    borderWidth: 3,
    borderColor: COLORS.ink,
    borderRadius: 16,
    paddingHorizontal: 18,
    paddingVertical: 18,
    gap: 12,
  },
  title: {
    fontFamily: FONTS.pixelBold,
    fontSize: 16,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  fieldGroup: {
    gap: 6,
  },
  label: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10,
    color: COLORS.ink,
    letterSpacing: 0.5,
    includeFontPadding: false,
  },
  input: {
    borderWidth: 2,
    borderColor: COLORS.ink,
    backgroundColor: COLORS.surface,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: FONTS.mono,
    fontSize: 13,
    color: COLORS.ink,
  },
  captionInput: {
    minHeight: 74,
    textAlignVertical: 'top',
  },
  errorBox: {
    borderWidth: 2,
    borderColor: COLORS.danger,
    backgroundColor: '#FBE8EA',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  errorText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    color: COLORS.danger,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  button: {
    flex: 1,
  },
});
