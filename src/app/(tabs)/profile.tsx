import * as Haptics from 'expo-haptics';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  LayoutAnimation,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useAnimatedValue,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  getRetroAvatarMeta,
  isRetroAvatarId,
  RETRO_AVATARS,
  RetroAvatar,
  type AvatarGender,
  type RetroAvatarId,
  type RetroAvatarMeta,
} from '@/components/RetroAvatar';
import { RetroButton } from '@/components/RetroButton';
import { RetroCard } from '@/components/RetroCard';
import { COLORS, FONTS } from '@/constants/theme';
import { useAlert } from '@/context/AlertContext';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';

function animateLayoutChange() {
  if (Platform.OS === 'web') return;
  try {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
  } catch {
    // Abaikan jika LayoutAnimation tidak tersedia.
  }
}

function mapPasswordError(message: string): string {
  const normalized = message.toLowerCase();
  if (normalized.includes('different from the old password')) {
    return 'Sandi baru harus berbeda dari sandi sebelumnya.';
  }
  if (normalized.includes('at least')) {
    return 'Kata sandi minimal 6 karakter ya.';
  }
  if (normalized.includes('reauthentication') || normalized.includes('session')) {
    return 'Sesi masuk perlu disegarkan. Coba masuk ulang lalu ubah sandi.';
  }
  return 'Gagal memperbarui kata sandi. Coba lagi sebentar ya.';
}

interface AdventureStats {
  totalJejak: number;
  uniqueSpots: number;
  reactionsReceived: number;
}

async function fetchUserAdventureStats(
  userId: string
): Promise<AdventureStats> {
  const {
    count: spotsCount,
    data: userSpots,
    error: spotsError,
  } = await supabase
    .from('spots')
    .select('id, place_name', { count: 'exact' })
    .eq('user_id', userId);

  if (spotsError || !userSpots) {
    throw spotsError ?? new Error('Gagal memuat statistik jejak');
  }

  const totalJejak = spotsCount ?? userSpots.length;
  const uniquePlaceNames = new Set<string>();
  const spotIds: string[] = [];

  for (const row of userSpots) {
    if (typeof row.id === 'string') {
      spotIds.push(row.id);
    }
    if (typeof row.place_name === 'string') {
      const normalized = row.place_name.trim().toLowerCase();
      if (normalized.length > 0) {
        uniquePlaceNames.add(normalized);
      }
    }
  }

  let reactionsReceived = 0;
  if (spotIds.length > 0) {
    const CHUNK_SIZE = 150;
    for (let i = 0; i < spotIds.length; i += CHUNK_SIZE) {
      const chunk = spotIds.slice(i, i + CHUNK_SIZE);
      const { count: chunkCount, error: reactionsError } = await supabase
        .from('spot_reactions')
        .select('id', { count: 'exact', head: true })
        .in('spot_id', chunk);

      if (!reactionsError && typeof chunkCount === 'number') {
        reactionsReceived += chunkCount;
      }
    }
  }

  return {
    totalJejak,
    uniqueSpots: uniquePlaceNames.size,
    reactionsReceived,
  };
}

interface AvatarChoiceTileProps {
  avatar: RetroAvatarMeta;
  selected: boolean;
  disabled?: boolean;
  onSelect: (avatarId: RetroAvatarId) => void;
}

function AvatarChoiceTile({
  avatar,
  selected,
  disabled = false,
  onSelect,
}: AvatarChoiceTileProps) {
  const scaleAnim = useAnimatedValue(1);

  const handlePress = () => {
    if (disabled) return;
    scaleAnim.setValue(0.88);
    Animated.spring(scaleAnim, {
      toValue: 1,
      useNativeDriver: Platform.OS !== 'web',
      speed: 26,
      bounciness: 14,
    }).start();

    void Haptics.selectionAsync().catch(() => {});
    onSelect(avatar.id);
  };

  return (
    <Pressable
      onPress={handlePress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`Pilih karakter ${avatar.name}`}
      style={styles.avatarTilePressable}
    >
      <Animated.View
        style={[
          styles.avatarTile,
          selected && styles.avatarTileSelected,
          { transform: [{ scale: scaleAnim }] },
        ]}
      >
        <RetroAvatar avatarId={avatar.id} size={50} rounded={10} />
        <Text
          style={[
            styles.avatarTileName,
            selected && styles.avatarTileNameSelected,
          ]}
          numberOfLines={1}
        >
          {avatar.name}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

export default function ProfileScreen() {
  const { showAlert } = useAlert();
  const { user, profile, party, refreshParty, signOut } = useAuth();

  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editedAvatarId, setEditedAvatarId] = useState<RetroAvatarId | null>(
    null
  );
  const [editedGender, setEditedGender] = useState<AvatarGender | null>(null);
  const [editedUsername, setEditedUsername] = useState<string | null>(null);

  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);

  const [isEditingPassword, setIsEditingPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [updatingPassword, setUpdatingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const [signingOut, setSigningOut] = useState(false);

  const [adventureStats, setAdventureStats] = useState<AdventureStats>({
    totalJejak: 0,
    uniqueSpots: 0,
    reactionsReceived: 0,
  });
  const [loadingStats, setLoadingStats] = useState(true);

  const userId = user?.id ?? null;

  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      let cancelled = false;

      void fetchUserAdventureStats(userId)
        .then((nextStats) => {
          if (cancelled) return;
          setAdventureStats(nextStats);
          setLoadingStats(false);
        })
        .catch(() => {
          if (cancelled) return;
          setLoadingStats(false);
        });

      return () => {
        cancelled = true;
      };
    }, [userId])
  );

  const savedAvatarId: RetroAvatarId = isRetroAvatarId(profile?.avatar_url)
    ? profile.avatar_url
    : 'boy_1';
  const activeAvatarId = isEditingProfile
    ? (editedAvatarId ?? savedAvatarId)
    : savedAvatarId;
  const activeAvatarMeta =
    getRetroAvatarMeta(activeAvatarId) ?? RETRO_AVATARS[0];
  const activeGender: AvatarGender =
    editedGender ?? activeAvatarMeta.gender;
  const activeUsername = isEditingProfile
    ? (editedUsername ?? profile?.username ?? '')
    : (profile?.username?.trim() || 'Penjelajah');

  const filteredAvatars = RETRO_AVATARS.filter(
    (item) => item.gender === activeGender
  );

  const handleOpenProfileEdit = () => {
    if (isEditingProfile || savingProfile) return;
    void Haptics.selectionAsync().catch(() => {});
    setProfileError(null);
    setProfileSuccess(null);
    animateLayoutChange();
    setIsEditingProfile(true);
  };

  const handleCancelProfileEdit = () => {
    if (savingProfile) return;
    void Haptics.selectionAsync().catch(() => {});
    setEditedAvatarId(null);
    setEditedGender(null);
    setEditedUsername(null);
    setProfileError(null);
    animateLayoutChange();
    setIsEditingProfile(false);
  };

  const handleSelectGender = (gender: AvatarGender) => {
    if (activeGender === gender) return;
    void Haptics.selectionAsync().catch(() => {});
    setEditedGender(gender);
  };

  const handleSelectAvatar = (avatarId: RetroAvatarId) => {
    setProfileError(null);
    setEditedAvatarId(avatarId);
  };

  const handleSaveProfile = async () => {
    if (!user || savingProfile) return;

    const trimmedName = (editedUsername ?? profile?.username ?? '').trim();
    setProfileError(null);
    setProfileSuccess(null);

    if (trimmedName.length < 2) {
      setProfileError('Nama panggilan minimal 2 karakter ya.');
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
      return;
    }

    setSavingProfile(true);
    try {
      const targetAvatarId = editedAvatarId ?? savedAvatarId;
      const targetMeta =
        getRetroAvatarMeta(targetAvatarId) ?? RETRO_AVATARS[0];

      const { error } = await supabase
        .from('profiles')
        .update({
          username: trimmedName,
          avatar_url: targetAvatarId,
          avatar_color: targetMeta.accentColor,
        })
        .eq('id', user.id);

      if (error) {
        setProfileError('Gagal menyimpan profil. Coba beberapa saat lagi ya.');
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Error
        ).catch(() => {});
        return;
      }

      setEditedAvatarId(null);
      setEditedGender(null);
      setEditedUsername(null);
      await refreshParty();

      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {});
      animateLayoutChange();
      setIsEditingProfile(false);
      setProfileSuccess('Profil berhasil diperbarui!');
    } catch {
      setProfileError('Terjadi gangguan koneksi. Coba sebentar lagi ya.');
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
    } finally {
      setSavingProfile(false);
    }
  };

  const handleOpenPasswordEdit = () => {
    if (updatingPassword) return;
    void Haptics.selectionAsync().catch(() => {});
    setPasswordError(null);
    setPasswordSuccess(null);
    animateLayoutChange();
    setIsEditingPassword(true);
  };

  const handleCancelPasswordEdit = () => {
    if (updatingPassword) return;
    void Haptics.selectionAsync().catch(() => {});
    setNewPassword('');
    setConfirmPassword('');
    setPasswordError(null);
    animateLayoutChange();
    setIsEditingPassword(false);
  };

  const handleUpdatePassword = async () => {
    if (updatingPassword) return;

    setPasswordError(null);
    setPasswordSuccess(null);

    if (newPassword.length < 6) {
      setPasswordError('Sandi baru minimal 6 karakter ya.');
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError('Konfirmasi sandi belum cocok.');
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
      return;
    }

    setUpdatingPassword(true);
    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (error) {
        setPasswordError(mapPasswordError(error.message));
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Error
        ).catch(() => {});
        return;
      }

      setNewPassword('');
      setConfirmPassword('');
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {});
      animateLayoutChange();
      setIsEditingPassword(false);
      setPasswordSuccess('Kata sandi berhasil diperbarui!');
    } catch {
      setPasswordError('Terjadi gangguan koneksi. Coba sebentar lagi ya.');
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
    } finally {
      setUpdatingPassword(false);
    }
  };

  const executeSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  const handleRequestSignOut = () => {
    if (signingOut) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
      () => {}
    );

    showAlert({
      title: 'Keluar Akun?',
      message: 'Kamu bisa masuk lagi kapan saja dengan email dan sandimu.',
      buttons: [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Keluar',
          style: 'destructive',
          onPress: () => {
            void executeSignOut();
          },
        },
      ],
    });
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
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
            <Text style={styles.eyebrow}>CHARACTER SHEET</Text>
            <Text style={styles.screenTitle}>PROFIL KAMU</Text>
          </View>

          <RetroCard style={styles.card}>
            <View style={styles.sectionContent}>
              <View style={styles.profileSummaryRow}>
                <Pressable
                  onPress={handleOpenProfileEdit}
                  disabled={isEditingProfile || savingProfile}
                  accessibilityRole="button"
                  accessibilityLabel="Ubah karakter dan nama profil"
                  style={({ pressed }) => [
                    styles.avatarEditTrigger,
                    pressed && !isEditingProfile && styles.pressedFade,
                  ]}
                >
                  <View style={styles.previewAvatarShadowWrapper}>
                    <View
                      pointerEvents="none"
                      style={styles.previewAvatarShadow}
                    />
                    <RetroAvatar
                      avatarId={activeAvatarId}
                      username={activeUsername}
                      fallbackColor={activeAvatarMeta.accentColor}
                      size={92}
                      rounded={16}
                    />
                  </View>

                  {!isEditingProfile ? (
                    <View style={styles.editPencilBadge}>
                      <Text style={styles.editPencilText}>✎</Text>
                    </View>
                  ) : null}
                </Pressable>

                <View style={styles.profileSummaryMeta}>
                  <Text style={styles.profileUsername} numberOfLines={1}>
                    {activeUsername}
                  </Text>
                  <Text style={styles.characterNameLine} numberOfLines={1}>
                    {activeAvatarMeta.name}
                  </Text>
                  <Text style={styles.characterTagline} numberOfLines={2}>
                    {activeAvatarMeta.tagline}
                  </Text>
                  {party ? (
                    <View style={styles.partyBadge}>
                      <Text style={styles.partyBadgeText} numberOfLines={1}>
                        Party: {party.name}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>

              <View style={styles.rpgStatsSection}>
                <Text style={styles.rpgStatsHeading}>
                  STATISTIK PETUALANGAN
                </Text>
                <View style={styles.rpgStatsRow}>
                  <View style={[styles.rpgStatBox, styles.rpgStatBoxPrimary]}>
                    <Text style={styles.rpgStatValue}>
                      {loadingStats ? '…' : adventureStats.totalJejak}
                    </Text>
                    <Text
                      style={styles.rpgStatLabel}
                      numberOfLines={2}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                    >
                      TOTAL JEJAK
                    </Text>
                  </View>

                  <View style={[styles.rpgStatBox, styles.rpgStatBoxSecondary]}>
                    <Text style={styles.rpgStatValue}>
                      {loadingStats ? '…' : adventureStats.uniqueSpots}
                    </Text>
                    <Text
                      style={styles.rpgStatLabel}
                      numberOfLines={2}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                    >
                      SPOT UNIK
                    </Text>
                  </View>

                  <View style={[styles.rpgStatBox, styles.rpgStatBoxGold]}>
                    <Text style={styles.rpgStatValue}>
                      {loadingStats ? '…' : adventureStats.reactionsReceived}
                    </Text>
                    <Text
                      style={styles.rpgStatLabel}
                      numberOfLines={2}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                    >
                      REAKSI DITERIMA
                    </Text>
                  </View>
                </View>
              </View>

              {profileSuccess && !isEditingProfile ? (
                <View style={styles.successBox}>
                  <Text style={styles.successText}>{profileSuccess}</Text>
                </View>
              ) : null}

              {isEditingProfile ? (
                <View style={styles.editDrawer}>
                  <View style={styles.genderToggleRow}>
                    <Pressable
                      onPress={() => handleSelectGender('boy')}
                      accessibilityRole="button"
                      accessibilityLabel="Pilih avatar karakter laki-laki"
                      style={[
                        styles.genderTab,
                        activeGender === 'boy' && styles.genderTabActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.genderSymbolText,
                          activeGender === 'boy' && styles.genderSymbolActive,
                        ]}
                      >
                        ♂
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => handleSelectGender('girl')}
                      accessibilityRole="button"
                      accessibilityLabel="Pilih avatar karakter perempuan"
                      style={[
                        styles.genderTab,
                        activeGender === 'girl' && styles.genderTabActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.genderSymbolText,
                          activeGender === 'girl' && styles.genderSymbolActive,
                        ]}
                      >
                        ♀
                      </Text>
                    </Pressable>
                  </View>

                  <View style={styles.avatarGrid}>
                    {filteredAvatars.map((avatar) => (
                      <AvatarChoiceTile
                        key={avatar.id}
                        avatar={avatar}
                        selected={activeAvatarId === avatar.id}
                        disabled={savingProfile}
                        onSelect={handleSelectAvatar}
                      />
                    ))}
                  </View>

                  <View style={styles.fieldGroup}>
                    <Text style={styles.inputLabel}>NAMA PANGGILAN</Text>
                    <TextInput
                      value={editedUsername ?? profile?.username ?? ''}
                      onChangeText={(text) => {
                        setProfileError(null);
                        setEditedUsername(text);
                      }}
                      placeholder="Nama panggilanmu"
                      placeholderTextColor={COLORS.inkMuted}
                      maxLength={24}
                      editable={!savingProfile}
                      style={styles.input}
                    />
                  </View>

                  {profileError ? (
                    <View style={styles.errorBox}>
                      <Text style={styles.errorText}>{profileError}</Text>
                    </View>
                  ) : null}

                  <View style={styles.editActionRow}>
                    <RetroButton
                      title="BATAL"
                      onPress={handleCancelProfileEdit}
                      disabled={savingProfile}
                      size="sm"
                      variant="surface"
                      style={styles.splitButton}
                    />
                    <RetroButton
                      title="SIMPAN"
                      onPress={handleSaveProfile}
                      loading={savingProfile}
                      size="sm"
                      variant="secondary"
                      style={styles.splitButton}
                    />
                  </View>
                </View>
              ) : null}
            </View>
          </RetroCard>

          <RetroCard style={styles.card}>
            {!isEditingPassword ? (
              <View style={styles.collapsedPasswordSection}>
                {passwordSuccess ? (
                  <View style={styles.successBox}>
                    <Text style={styles.successText}>{passwordSuccess}</Text>
                  </View>
                ) : null}
                <RetroButton
                  title="PERBARUI KATA SANDI"
                  onPress={handleOpenPasswordEdit}
                  variant="gold"
                />
              </View>
            ) : (
              <View style={styles.sectionContent}>
                <Text style={styles.sectionTitle}>GANTI KATA SANDI</Text>

                <View style={styles.fieldGroup}>
                  <Text style={styles.inputLabel}>SANDI BARU</Text>
                  <TextInput
                    value={newPassword}
                    onChangeText={(text) => {
                      setPasswordError(null);
                      setPasswordSuccess(null);
                      setNewPassword(text);
                    }}
                    placeholder="Minimal 6 karakter"
                    placeholderTextColor={COLORS.inkMuted}
                    secureTextEntry
                    autoCapitalize="none"
                    editable={!updatingPassword}
                    style={styles.input}
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.inputLabel}>KONFIRMASI SANDI</Text>
                  <TextInput
                    value={confirmPassword}
                    onChangeText={(text) => {
                      setPasswordError(null);
                      setPasswordSuccess(null);
                      setConfirmPassword(text);
                    }}
                    placeholder="Ulangi sandi baru"
                    placeholderTextColor={COLORS.inkMuted}
                    secureTextEntry
                    autoCapitalize="none"
                    editable={!updatingPassword}
                    style={styles.input}
                  />
                </View>

                {passwordError ? (
                  <View style={styles.errorBox}>
                    <Text style={styles.errorText}>{passwordError}</Text>
                  </View>
                ) : null}

                <View style={styles.editActionRow}>
                  <RetroButton
                    title="BATAL"
                    onPress={handleCancelPasswordEdit}
                    disabled={updatingPassword}
                    size="sm"
                    variant="surface"
                    style={styles.splitButton}
                  />
                  <RetroButton
                    title="SIMPAN SANDI"
                    onPress={handleUpdatePassword}
                    loading={updatingPassword}
                    size="sm"
                    variant="gold"
                    style={styles.splitButton}
                  />
                </View>
              </View>
            )}
          </RetroCard>

          <View style={styles.logoutSection}>
            <RetroButton
              title={signingOut ? 'KELUAR...' : 'KELUAR AKUN'}
              onPress={handleRequestSignOut}
              loading={signingOut}
              disabled={savingProfile || updatingPassword}
              variant="surface"
            />
          </View>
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
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 32,
    gap: 16,
  },
  headerBlock: {
    gap: 2,
  },
  eyebrow: {
    fontFamily: FONTS.pixel,
    fontSize: 10,
    color: COLORS.primary,
    letterSpacing: 1.4,
    includeFontPadding: false,
  },
  screenTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 22,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  card: {
    width: '100%',
    padding: 14,
  },
  sectionContent: {
    gap: 14,
  },
  profileSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatarEditTrigger: {
    position: 'relative',
  },
  pressedFade: {
    opacity: 0.8,
  },
  previewAvatarShadowWrapper: {
    position: 'relative',
    paddingRight: 3,
    paddingBottom: 3,
  },
  previewAvatarShadow: {
    position: 'absolute',
    top: 3,
    left: 3,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.ink,
    borderRadius: 16,
  },
  editPencilBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: '#E9B84A',
    borderWidth: 2,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editPencilText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
    lineHeight: 16,
  },
  profileSummaryMeta: {
    flex: 1,
    gap: 4,
  },
  profileUsername: {
    fontFamily: FONTS.pixelBold,
    fontSize: 18,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  characterNameLine: {
    fontFamily: FONTS.monoBold,
    fontSize: 12,
    color: COLORS.primary,
  },
  characterTagline: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    lineHeight: 16,
    color: COLORS.inkMuted,
  },
  partyBadge: {
    alignSelf: 'flex-start',
    marginTop: 2,
    backgroundColor: '#E5EFEA',
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  partyBadgeText: {
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: COLORS.ink,
  },
  rpgStatsSection: {
    paddingTop: 12,
    borderTopWidth: 2,
    borderTopColor: COLORS.surfaceMuted,
    gap: 8,
  },
  rpgStatsHeading: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10,
    letterSpacing: 0.7,
    color: COLORS.inkMuted,
    includeFontPadding: false,
  },
  rpgStatsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  rpgStatBox: {
    flex: 1,
    backgroundColor: COLORS.background,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  rpgStatBoxPrimary: {
    backgroundColor: '#FBECE7',
  },
  rpgStatBoxSecondary: {
    backgroundColor: '#E5EFEA',
  },
  rpgStatBoxGold: {
    backgroundColor: '#FAF0C8',
  },
  rpgStatValue: {
    fontFamily: FONTS.pixelBold,
    fontSize: 20,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  rpgStatLabel: {
    fontFamily: FONTS.pixelBold,
    fontSize: 8.5,
    lineHeight: 11,
    color: COLORS.ink,
    textAlign: 'center',
    includeFontPadding: false,
  },
  editDrawer: {
    paddingTop: 14,
    borderTopWidth: 2,
    borderTopColor: COLORS.surfaceMuted,
    gap: 14,
  },
  genderToggleRow: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    padding: 4,
  },
  genderTab: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  genderTabActive: {
    backgroundColor: '#E9B84A',
    borderWidth: 1.5,
    borderColor: COLORS.ink,
  },
  genderSymbolText: {
    fontSize: 19,
    fontWeight: '700',
    color: COLORS.inkMuted,
    lineHeight: 22,
  },
  genderSymbolActive: {
    color: COLORS.ink,
  },
  avatarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  avatarTilePressable: {
    width: '31%',
    minWidth: 86,
  },
  avatarTile: {
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.background,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 12,
    paddingVertical: 9,
    paddingHorizontal: 6,
  },
  avatarTileSelected: {
    backgroundColor: '#E9B84A',
  },
  avatarTileName: {
    fontFamily: FONTS.monoBold,
    fontSize: 10,
    color: COLORS.inkMuted,
    textAlign: 'center',
  },
  avatarTileNameSelected: {
    color: COLORS.ink,
  },
  fieldGroup: {
    gap: 6,
  },
  inputLabel: {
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
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: FONTS.mono,
    fontSize: 14,
    color: COLORS.ink,
  },
  editActionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  splitButton: {
    flex: 1,
  },
  collapsedPasswordSection: {
    gap: 12,
  },
  sectionTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 14,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  errorBox: {
    borderWidth: 2,
    borderColor: COLORS.danger,
    backgroundColor: '#FBE8EA',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  errorText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.danger,
  },
  successBox: {
    borderWidth: 2,
    borderColor: COLORS.secondary,
    backgroundColor: '#E5EFEA',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  successText: {
    fontFamily: FONTS.monoBold,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.ink,
  },
  logoutSection: {
    paddingTop: 2,
  },
});
