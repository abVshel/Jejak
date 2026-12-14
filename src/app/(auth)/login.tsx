import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, G, Line, Path } from 'react-native-svg';

import { type AvatarGender, RETRO_AVATARS } from '@/components/RetroAvatar';
import { RetroButton } from '@/components/RetroButton';
import { RetroCard } from '@/components/RetroCard';
import { COLORS, FONTS } from '@/constants/theme';
import { supabase } from '@/lib/supabase';

type AuthMode = 'login' | 'register';

function mapAuthError(message: string): string {
  const lower = message.toLowerCase();

  if (lower.includes('invalid login credentials')) {
    return 'Email atau kata sandi belum cocok. Coba periksa lagi ya.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Email kamu belum dikonfirmasi. Cek kotak masuk atau spam dulu ya.';
  }
  if (lower.includes('user already registered')) {
    return 'Email ini sudah terdaftar. Yuk pindah ke tab Masuk!';
  }
  if (lower.includes('password') && lower.includes('6')) {
    return 'Kata sandi minimal 6 karakter ya.';
  }
  if (lower.includes('valid email') || lower.includes('invalid format')) {
    return 'Format email sepertinya belum benar.';
  }
  if (lower.includes('network') || lower.includes('fetch')) {
    return 'Koneksi internet lagi tersendat. Coba beberapa saat lagi ya.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Terlalu sering mencoba. Tunggu sebentar sebelum coba lagi ya.';
  }

  return 'Gagal memproses akun. Silakan coba lagi sebentar ya.';
}

function GenderSymbolIcon({
  gender,
  color,
}: {
  gender: AvatarGender;
  color: string;
}) {
  return (
    <Svg width={28} height={28} viewBox="0 0 28 28">
      {gender === 'boy' ? (
        <G
          fill="none"
          stroke={color}
          strokeWidth={3.1}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <Circle cx={11.5} cy={16.5} r={6} />
          <Line x1={15.8} y1={12.2} x2={22} y2={6} />
          <Path d="M 16.5 6 L 22 6 L 22 11.5" />
        </G>
      ) : (
        <G
          fill="none"
          stroke={color}
          strokeWidth={3.1}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <Circle cx={14} cy={10.5} r={6} />
          <Line x1={14} y1={16.5} x2={14} y2={24} />
          <Line x1={9.5} y1={20.5} x2={18.5} y2={20.5} />
        </G>
      )}
    </Svg>
  );
}

export default function LoginScreen() {
  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [selectedGender, setSelectedGender] = useState<AvatarGender>('boy');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const handleModeChange = (nextMode: AuthMode) => {
    if (submitting || mode === nextMode) return;
    setMode(nextMode);
    setErrorMessage(null);
    setInfoMessage(null);
  };

  const handleSubmit = async () => {
    if (submitting) return;

    const trimmedEmail = email.trim().toLowerCase();
    const trimmedUsername = username.trim();

    setErrorMessage(null);
    setInfoMessage(null);

    if (mode === 'register' && trimmedUsername.length < 2) {
      setErrorMessage('Nama panggilan minimal 2 karakter ya.');
      return;
    }

    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMessage('Masukkan alamat email yang valid dulu ya.');
      return;
    }

    if (password.length < 6) {
      setErrorMessage('Kata sandi minimal 6 karakter ya.');
      return;
    }

    setSubmitting(true);

    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });

        if (error) {
          setErrorMessage(mapAuthError(error.message));
        }
        return;
      }

      const selectedMeta =
        RETRO_AVATARS.find((item) => item.gender === selectedGender) ??
        RETRO_AVATARS[0];

      const { data, error: signUpError } = await supabase.auth.signUp({
        email: trimmedEmail,
        password,
        options: {
          data: {
            username: trimmedUsername,
            avatar_url: selectedMeta.id,
            avatar_color: selectedMeta.accentColor,
          },
        },
      });

      if (signUpError) {
        setErrorMessage(mapAuthError(signUpError.message));
        return;
      }

      if (data.user && data.session) {
        await supabase.from('profiles').upsert(
          {
            id: data.user.id,
            username: trimmedUsername,
            avatar_url: selectedMeta.id,
            avatar_color: selectedMeta.accentColor,
            has_seen_tutorial: false,
          },
          { onConflict: 'id' }
        );
        return;
      }

      setInfoMessage(
        'Akun berhasil dibuat! Cek email kamu untuk konfirmasi, lalu silakan masuk.'
      );
      setPassword('');
      setMode('login');
    } catch {
      setErrorMessage('Terjadi gangguan koneksi. Coba lagi sebentar ya.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior="padding"
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 12}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.headerBlock}>
            <Text style={styles.title}>JEJAK</Text>
            <Text style={styles.subtitle}>
              Simpan cerita tiap tempat singgah bersama gengmu.
            </Text>
          </View>

          <RetroCard style={styles.card}>
            <View style={styles.modeToggle}>
              <Pressable
                onPress={() => handleModeChange('login')}
                style={[
                  styles.modeTab,
                  mode === 'login' && styles.modeTabActive,
                ]}
              >
                <Text
                  style={[
                    styles.modeTabText,
                    mode === 'login' && styles.modeTabTextActive,
                  ]}
                >
                  MASUK
                </Text>
              </Pressable>

              <Pressable
                onPress={() => handleModeChange('register')}
                style={[
                  styles.modeTab,
                  mode === 'register' && styles.modeTabActive,
                ]}
              >
                <Text
                  style={[
                    styles.modeTabText,
                    mode === 'register' && styles.modeTabTextActive,
                  ]}
                >
                  DAFTAR
                </Text>
              </Pressable>
            </View>

            <View style={styles.form}>
              {mode === 'register' ? (
                <>
                  <View style={styles.fieldGroup}>
                    <Text style={styles.label}>NAMA PANGGILAN</Text>
                    <TextInput
                      value={username}
                      onChangeText={setUsername}
                      placeholder="Misal: Raka"
                      placeholderTextColor={COLORS.inkMuted}
                      autoCapitalize="words"
                      autoCorrect={false}
                      maxLength={24}
                      editable={!submitting}
                      style={styles.input}
                    />
                  </View>

                  <View style={styles.genderFieldGroup}>
                    <Text style={styles.label}>GENDER</Text>
                    <View style={styles.genderRow}>
                      {(
                        [
                          { id: 'boy', a11y: 'Laki-laki' },
                          { id: 'girl', a11y: 'Perempuan' },
                        ] as const
                      ).map((option) => {
                        const selected = selectedGender === option.id;
                        return (
                          <Pressable
                            key={option.id}
                            onPress={() => {
                              if (selectedGender !== option.id) {
                                void Haptics.selectionAsync().catch(() => {});
                                setSelectedGender(option.id);
                              }
                            }}
                            disabled={submitting}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                            accessibilityLabel={option.a11y}
                            style={({ pressed }) => [
                              styles.genderCard,
                              selected && styles.genderCardActive,
                              pressed && !submitting && styles.pressedFade,
                            ]}
                          >
                            <GenderSymbolIcon
                              gender={option.id}
                              color={selected ? '#2C2520' : COLORS.inkMuted}
                            />
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                </>
              ) : null}

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>EMAIL</Text>
                <TextInput
                  value={email}
                  onChangeText={setEmail}
                  placeholder="kamu@email.com"
                  placeholderTextColor={COLORS.inkMuted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  textContentType="emailAddress"
                  editable={!submitting}
                  style={styles.input}
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>KATA SANDI</Text>
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  placeholder="Minimal 6 karakter"
                  placeholderTextColor={COLORS.inkMuted}
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  textContentType={mode === 'login' ? 'password' : 'newPassword'}
                  editable={!submitting}
                  style={styles.input}
                />
              </View>

              {errorMessage ? (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{errorMessage}</Text>
                </View>
              ) : null}

              {infoMessage ? (
                <View style={styles.infoBox}>
                  <Text style={styles.infoText}>{infoMessage}</Text>
                </View>
              ) : null}

              <RetroButton
                title={
                  submitting
                    ? 'MEMPROSES...'
                    : mode === 'login'
                      ? 'MASUK'
                      : 'DAFTAR SEKARANG'
                }
                onPress={handleSubmit}
                loading={submitting}
                variant="primary"
                style={styles.submitButton}
              />
            </View>
          </RetroCard>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 28,
    gap: 24,
  },
  headerBlock: {
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontFamily: FONTS.pixelBold,
    fontSize: 42,
    color: COLORS.ink,
    letterSpacing: 4,
    includeFontPadding: false,
  },
  subtitle: {
    fontFamily: FONTS.mono,
    fontSize: 13,
    lineHeight: 20,
    color: COLORS.inkMuted,
    textAlign: 'center',
    maxWidth: 320,
  },
  card: {
    width: '100%',
  },
  modeToggle: {
    flexDirection: 'row',
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceMuted,
    padding: 3,
    gap: 4,
    marginBottom: 18,
  },
  modeTab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeTabActive: {
    backgroundColor: COLORS.gold,
    borderWidth: 2,
    borderColor: COLORS.ink,
  },
  modeTabText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 12,
    color: COLORS.inkMuted,
    includeFontPadding: false,
  },
  modeTabTextActive: {
    color: COLORS.ink,
  },
  form: {
    gap: 14,
  },
  fieldGroup: {
    gap: 6,
  },
  genderFieldGroup: {
    flexDirection: 'column',
    alignItems: 'flex-start',
  },
  genderRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  genderCard: {
    width: 56,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FAF6EE',
    borderWidth: 2,
    borderColor: '#2C2520',
    borderRadius: 12,
  },
  genderCardActive: {
    backgroundColor: '#E8B84B',
  },
  pressedFade: {
    opacity: 0.78,
  },
  label: {
    fontFamily: FONTS.pixelBold,
    fontSize: 11,
    color: COLORS.ink,
    letterSpacing: 0.5,
    includeFontPadding: false,
  },
  input: {
    borderWidth: 2,
    borderColor: COLORS.ink,
    backgroundColor: COLORS.surface,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: FONTS.mono,
    fontSize: 14,
    color: COLORS.ink,
  },
  errorBox: {
    backgroundColor: '#FBE8EA',
    borderWidth: 2,
    borderColor: COLORS.danger,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.danger,
  },
  infoBox: {
    backgroundColor: '#EAF2EE',
    borderWidth: 2,
    borderColor: COLORS.secondary,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  infoText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.ink,
  },
  submitButton: {
    marginTop: 4,
  },
});
