import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { RetroButton } from '@/components/RetroButton';
import { RetroCard } from '@/components/RetroCard';
import { COLORS, FONTS } from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';

const MAX_PARTY_MEMBERS = 5;
const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateInviteCode(length = 6): string {
  let code = '';
  for (let i = 0; i < length; i += 1) {
    const idx = Math.floor(Math.random() * INVITE_ALPHABET.length);
    code += INVITE_ALPHABET[idx];
  }
  return code;
}

export default function PartyScreen() {
  const router = useRouter();
  const { user, profile, refreshParty, signOut } = useAuth();

  const [partyName, setPartyName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [isCodeFocused, setIsCodeFocused] = useState(false);
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  const isBusy = creating || joining || signingOut;
  const displayName = profile?.username?.trim() || 'Penjelajah';

  const handleCreateParty = async () => {
    if (isBusy || !user) return;

    const trimmedName = partyName.trim();
    setCreateError(null);
    setJoinError(null);

    if (trimmedName.length < 2) {
      setCreateError('Nama geng minimal 2 karakter ya.');
      return;
    }

    setCreating(true);

    try {
      let createdPartyId: string | null = null;

      for (let attempt = 0; attempt < 5; attempt += 1) {
        const code = generateInviteCode(6);
        const { data, error } = await supabase
          .from('parties')
          .insert({
            name: trimmedName,
            invite_code: code,
            created_by: user.id,
          })
          .select('id')
          .single();

        if (!error && data) {
          createdPartyId = data.id;
          break;
        }

        if (error?.code !== '23505') {
          setCreateError('Gagal membuat party baru. Coba lagi sebentar ya.');
          return;
        }
      }

      if (!createdPartyId) {
        setCreateError('Kode undangan sedang penuh, silakan coba lagi.');
        return;
      }

      const { error: memberError } = await supabase
        .from('party_members')
        .insert({
          party_id: createdPartyId,
          user_id: user.id,
        });

      if (memberError && memberError.code !== '23505') {
        setCreateError('Party dibuat, tapi gagal memasukkan kamu ke anggota.');
        return;
      }

      await refreshParty();
      router.replace('/');
    } catch {
      setCreateError('Terjadi gangguan koneksi. Coba lagi sebentar ya.');
    } finally {
      setCreating(false);
    }
  };

  const handleJoinParty = async () => {
    if (isBusy || !user) return;

    const normalizedCode = inviteCode.trim().toUpperCase();
    setJoinError(null);
    setCreateError(null);

    if (normalizedCode.length !== 6) {
      setJoinError('Masukkan kode undangan sepanjang 6 karakter ya.');
      return;
    }

    setJoining(true);

    try {
      const { data: targetParty, error: lookupError } = await supabase
        .from('parties')
        .select('id, name')
        .eq('invite_code', normalizedCode)
        .maybeSingle();

      if (lookupError) {
        setJoinError('Gagal mencari kode party. Coba lagi sebentar ya.');
        return;
      }

      if (!targetParty) {
        setJoinError('Kode undangan tidak ditemukan. Coba periksa lagi ya.');
        return;
      }

      const { count, error: countError } = await supabase
        .from('party_members')
        .select('id', { count: 'exact', head: true })
        .eq('party_id', targetParty.id);

      if (countError) {
        setJoinError('Gagal memeriksa slot anggota party.');
        return;
      }

      if ((count ?? 0) >= MAX_PARTY_MEMBERS) {
        setJoinError('Party ini sudah penuh (maksimal 5 orang).');
        return;
      }

      const { error: insertError } = await supabase
        .from('party_members')
        .insert({
          party_id: targetParty.id,
          user_id: user.id,
        });

      if (insertError) {
        if (insertError.code === '23505') {
          await refreshParty();
          router.replace('/');
          return;
        }

        const msg = insertError.message.toLowerCase();
        if (msg.includes('penuh') || msg.includes('full') || msg.includes('5')) {
          setJoinError('Party ini sudah penuh (maksimal 5 orang).');
        } else {
          setJoinError('Gagal bergabung ke party. Coba lagi sebentar ya.');
        }
        return;
      }

      await refreshParty();
      router.replace('/');
    } catch {
      setJoinError('Terjadi gangguan koneksi. Coba lagi sebentar ya.');
    } finally {
      setJoining(false);
    }
  };

  const handleSignOut = async () => {
    if (isBusy) return;
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.headerBlock}>
            <Text style={styles.greeting}>HALO, {displayName.toUpperCase()}!</Text>
            <Text style={styles.subtitle}>
              Buat geng baru atau gabung ke party teman (2–5 orang) untuk mulai
              menyimpan jejak bareng.
            </Text>
          </View>

          <RetroCard style={styles.card}>
            <View style={styles.cardBody}>
              <View style={styles.cardTitleRow}>
                <Text style={styles.cardTitle}>BUAT PARTY BARU</Text>
                <View style={styles.pillBadge}>
                  <Text style={styles.pillBadgeText}>TUAN RUMAH</Text>
                </View>
              </View>
              <Text style={styles.cardHint}>
                Kasih nama seru buat geng kamu dan dapatkan kode undangan unik.
              </Text>

              <TextInput
                value={partyName}
                onChangeText={setPartyName}
                placeholder="Misal: Geng Kopi Sore"
                placeholderTextColor={COLORS.inkMuted}
                maxLength={32}
                editable={!isBusy}
                style={styles.input}
              />

              {createError ? (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{createError}</Text>
                </View>
              ) : null}

              <RetroButton
                title={creating ? 'MEMBUAT...' : 'BUAT PARTY'}
                onPress={handleCreateParty}
                loading={creating}
                disabled={isBusy && !creating}
                variant="primary"
              />
            </View>
          </RetroCard>

          <RetroCard style={styles.card}>
            <View style={styles.cardBody}>
              <View style={styles.cardTitleRow}>
                <Text style={styles.cardTitle}>GABUNG PARTY TEMAN</Text>
                <View style={[styles.pillBadge, styles.pillBadgeSage]}>
                  <Text style={[styles.pillBadgeText, styles.pillBadgeSageText]}>
                    6 KARAKTER
                  </Text>
                </View>
              </View>
              <Text style={styles.cardHint}>
                Masukkan kode undangan dari temanmu untuk masuk ke grup yang sama.
              </Text>

              <TextInput
                value={inviteCode}
                onChangeText={(text) =>
                  setInviteCode(text.replace(/[^a-zA-Z0-9]/g, '').toUpperCase())
                }
                onFocus={() => setIsCodeFocused(true)}
                onBlur={() => setIsCodeFocused(false)}
                placeholder={
                  isCodeFocused || inviteCode.length > 0 ? '' : 'A1B2C3'
                }
                placeholderTextColor={COLORS.inkMuted}
                selectionColor={COLORS.primary}
                autoCapitalize="characters"
                autoComplete="off"
                autoCorrect={false}
                spellCheck={false}
                maxLength={6}
                editable={!isBusy}
                style={[
                  styles.input,
                  styles.codeInput,
                  inviteCode.length === 0 && styles.codeInputEmpty,
                ]}
              />

              {joinError ? (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{joinError}</Text>
                </View>
              ) : null}

              <RetroButton
                title={joining ? 'MENGECEK...' : 'GABUNG PARTY'}
                onPress={handleJoinParty}
                loading={joining}
                disabled={isBusy && !joining}
                variant="secondary"
              />
            </View>
          </RetroCard>

          <RetroButton
            title={signingOut ? 'KELUAR...' : 'KELUAR AKUN'}
            onPress={handleSignOut}
            loading={signingOut}
            disabled={isBusy && !signingOut}
            variant="surface"
            style={styles.signOutButton}
          />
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
    paddingVertical: 24,
    gap: 18,
  },
  headerBlock: {
    gap: 6,
  },
  greeting: {
    fontFamily: FONTS.pixelBold,
    fontSize: 22,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  subtitle: {
    fontFamily: FONTS.mono,
    fontSize: 13,
    lineHeight: 20,
    color: COLORS.inkMuted,
  },
  card: {
    width: '100%',
  },
  cardBody: {
    gap: 12,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 14,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  pillBadge: {
    backgroundColor: COLORS.gold,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  pillBadgeText: {
    fontFamily: FONTS.monoBold,
    fontSize: 10,
    color: COLORS.ink,
  },
  pillBadgeSage: {
    backgroundColor: COLORS.secondary,
  },
  pillBadgeSageText: {
    color: COLORS.surface,
  },
  cardHint: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkMuted,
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
  codeInput: {
    fontFamily: FONTS.pixelBold,
    fontSize: 20,
    letterSpacing: 6,
    textAlign: 'center',
  },
  codeInputEmpty: {
    letterSpacing: 2,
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
  signOutButton: {
    marginTop: 4,
  },
});
