import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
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

import { RetroButton } from '@/components/RetroButton';
import { RetroCard } from '@/components/RetroCard';
import { COLORS, FONTS } from '@/constants/theme';
import { useAlert } from '@/context/AlertContext';
import {
  MAX_USER_PARTIES,
  type PartyCapacityTier,
  useAuth,
} from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';

const DEFAULT_MAX_MEMBERS: PartyCapacityTier = 5;
const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const PARTY_CAPACITY_TIERS: readonly {
  value: PartyCapacityTier;
  name: string;
  desc: string;
}[] = [
  { value: 2, name: 'Duo', desc: 'Pasangan / Bestie' },
  { value: 5, name: 'Geng', desc: 'Lingkar Kecil' },
  { value: 10, name: 'Squad', desc: 'Tongkrongan' },
  { value: 20, name: 'Rombongan', desc: 'Trip / Kelas' },
];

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
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const { showAlert } = useAlert();
  const { user, profile, userParties, refreshParty, signOut } = useAuth();

  const [partyName, setPartyName] = useState('');
  const [selectedTier, setSelectedTier] = useState<PartyCapacityTier>(
    DEFAULT_MAX_MEMBERS
  );
  const [inviteCode, setInviteCode] = useState('');
  const [isCodeFocused, setIsCodeFocused] = useState(false);
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  const isBusy = creating || joining || signingOut;
  const displayName = profile?.username?.trim() || 'Penjelajah';
  const showBackButton = mode === 'add' || userParties.length > 0;

  const checkHasReachedPartyLimit = async (): Promise<boolean> => {
    if (!user) return false;
    const { count, error } = await supabase
      .from('party_members')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id);

    const activeCount = error || count === null ? userParties.length : count;
    if (activeCount >= MAX_USER_PARTIES) {
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Warning
      ).catch(() => {});
      showAlert({
        title: 'Batas Party Tercapai',
        message: `Kamu sudah tergabung di ${MAX_USER_PARTIES} party aktif (batas maksimal). Keluar atau bubarkan salah satu party dulu ya.`,
      });
      return true;
    }
    return false;
  };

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
      if (await checkHasReachedPartyLimit()) {
        return;
      }

      let createdPartyId: string | null = null;

      for (let attempt = 0; attempt < 5; attempt += 1) {
        const code = generateInviteCode(6);
        const { data, error } = await supabase
          .from('parties')
          .insert({
            name: trimmedName,
            invite_code: code,
            max_members: selectedTier,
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

      await refreshParty({
        preferredPartyId: createdPartyId,
        silentExitAlert: true,
      });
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
        .select('id, name, max_members')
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

      const alreadyMember = userParties.some(
        (existing) => existing.id === targetParty.id
      );
      if (alreadyMember) {
        await refreshParty({
          preferredPartyId: targetParty.id,
          silentExitAlert: true,
        });
        router.replace('/');
        return;
      }

      if (await checkHasReachedPartyLimit()) {
        return;
      }

      const maxCapacity =
        typeof targetParty.max_members === 'number' &&
        targetParty.max_members > 0
          ? targetParty.max_members
          : DEFAULT_MAX_MEMBERS;

      const { count, error: countError } = await supabase
        .from('party_members')
        .select('id', { count: 'exact', head: true })
        .eq('party_id', targetParty.id);

      if (countError) {
        setJoinError('Gagal memeriksa slot anggota party.');
        return;
      }

      const currentCount = count ?? 0;
      if (currentCount >= maxCapacity) {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Warning
        ).catch(() => {});
        showAlert({
          title: 'Party Penuh',
          message: `Kapasitas party ini (${currentCount}/${maxCapacity} anggota) sudah terisi penuh.`,
        });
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
          await refreshParty({
            preferredPartyId: targetParty.id,
            silentExitAlert: true,
          });
          router.replace('/');
          return;
        }

        const msg = insertError.message.toLowerCase();
        if (
          msg.includes('penuh') ||
          msg.includes('full') ||
          msg.includes('max')
        ) {
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Warning
          ).catch(() => {});
          showAlert({
            title: 'Party Penuh',
            message: `Kapasitas party ini (${maxCapacity}/${maxCapacity} anggota) sudah terisi penuh.`,
          });
        } else {
          setJoinError('Gagal bergabung ke party. Coba lagi sebentar ya.');
        }
        return;
      }

      await refreshParty({
        preferredPartyId: targetParty.id,
        silentExitAlert: true,
      });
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

  const handleSelectTier = (tier: PartyCapacityTier) => {
    if (isBusy || selectedTier === tier) return;
    void Haptics.selectionAsync().catch(() => {});
    setSelectedTier(tier);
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
            {showBackButton ? (
              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => {});
                  if (router.canGoBack()) {
                    router.back();
                  } else {
                    router.replace('/');
                  }
                }}
                accessibilityRole="button"
                accessibilityLabel="Kembali ke Jejak"
                style={({ pressed }) => [
                  styles.backButton,
                  pressed && styles.tierCardPressed,
                ]}
              >
                <Text style={styles.backButtonText}>← KEMBALI KE JEJAK</Text>
              </Pressable>
            ) : null}
            <Text style={styles.greeting}>HALO, {displayName.toUpperCase()}!</Text>
            <Text style={styles.subtitle}>
              Buat geng baru (2–20 orang) atau gabung ke party teman untuk mulai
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
                Kasih nama seru buat geng kamu dan pilih kapasitas anggotanya.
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

              <View style={styles.tierSection}>
                <Text style={styles.tierHeading}>KAPASITAS ANGGOTA</Text>
                <View style={styles.tierRow}>
                  {PARTY_CAPACITY_TIERS.map((tier) => {
                    const isSelected = selectedTier === tier.value;
                    return (
                      <Pressable
                        key={tier.value}
                        onPress={() => handleSelectTier(tier.value)}
                        disabled={isBusy}
                        accessibilityRole="button"
                        accessibilityLabel={`Pilih kapasitas ${tier.value} orang (${tier.name})`}
                        style={({ pressed }) => [
                          styles.tierCard,
                          isSelected && styles.tierCardActive,
                          pressed && !isBusy && styles.tierCardPressed,
                        ]}
                      >
                        <Text
                          style={[
                            styles.tierCount,
                            isSelected && styles.tierCountActive,
                          ]}
                        >
                          {tier.value}
                        </Text>
                        <Text
                          style={styles.tierName}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.72}
                        >
                          {tier.name}
                        </Text>
                        <Text style={styles.tierDesc} numberOfLines={2}>
                          {tier.desc}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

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
  backButton: {
    alignSelf: 'flex-start',
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginBottom: 4,
  },
  backButtonText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10,
    color: COLORS.ink,
    includeFontPadding: false,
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
  tierSection: {
    gap: 6,
  },
  tierHeading: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10,
    color: COLORS.ink,
    letterSpacing: 0.6,
    includeFontPadding: false,
  },
  tierRow: {
    flexDirection: 'row',
    gap: 6,
  },
  tierCard: {
    flex: 1,
    backgroundColor: COLORS.background,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  tierCardActive: {
    backgroundColor: '#E9B84A',
  },
  tierCardPressed: {
    opacity: 0.8,
  },
  tierCount: {
    fontFamily: FONTS.pixelBold,
    fontSize: 17,
    color: COLORS.primary,
    includeFontPadding: false,
  },
  tierCountActive: {
    color: COLORS.ink,
  },
  tierName: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  tierDesc: {
    fontFamily: FONTS.mono,
    fontSize: 8.5,
    lineHeight: 11,
    color: COLORS.inkMuted,
    textAlign: 'center',
  },
});
