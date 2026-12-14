import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  type ComponentProps,
  type ComponentRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Modal,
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

import { EquippedStampBadge } from '@/components/EquippedStampBadge';
import { PassportStampsModal } from '@/components/PassportStampsModal';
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
import {
  createPartyCategoryId,
  MAX_CATEGORY_LABEL_LENGTH,
  MAX_CUSTOM_PARTY_CATEGORIES,
  type PartyCustomCategory,
} from '@/constants/spotCategories';
import { COLORS, FONTS } from '@/constants/theme';
import { useAlert } from '@/context/AlertContext';
import { useAuth } from '@/context/AuthContext';
import { useOnboardingTour } from '@/context/OnboardingTourContext';
import { extractFirstEmoji, extractLatestEmoji } from '@/lib/emoji';
import { fetchUserGalleryCount } from '@/lib/galleryShelf';
import {
  evaluatePassportStamps,
  getPassportStampById,
  type PassportSpotMetrics,
  type PassportStampId,
} from '@/lib/passportStamps';
import { supabase } from '@/lib/supabase';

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

interface AdventureStats extends PassportSpotMetrics {
  totalJejak: number;
  uniqueSpots: number;
  nightSpots: number;
  reactionsReceived: number;
  commentsActivity: number;
}

async function fetchUserAdventureStats(
  userId: string
): Promise<AdventureStats> {
  const [{ count: spotsCount, data: userSpots, error: spotsError }, ownCommentsRes] =
    await Promise.all([
      supabase
        .from('spots')
        .select('id, place_name, area_name, created_at', { count: 'exact' })
        .eq('user_id', userId),
      supabase.from('spot_comments').select('id').eq('user_id', userId),
    ]);

  if (spotsError || !userSpots) {
    throw spotsError ?? new Error('Gagal memuat statistik jejak');
  }

  const totalJejak = spotsCount ?? userSpots.length;
  const uniquePlaceNames = new Set<string>();
  const spotIds: string[] = [];
  let nightSpots = 0;

  for (const row of userSpots) {
    if (typeof row.id === 'string') {
      spotIds.push(row.id);
    }

    const rawLocation =
      typeof row.place_name === 'string' && row.place_name.trim().length > 0
        ? row.place_name
        : typeof row.area_name === 'string'
          ? row.area_name
          : '';
    const normalized = rawLocation.trim().toLowerCase();
    if (normalized.length > 0) {
      uniquePlaceNames.add(normalized);
    }

    if (typeof row.created_at === 'string') {
      const parsedDate = new Date(row.created_at);
      if (!Number.isNaN(parsedDate.getTime())) {
        const hour = parsedDate.getHours();
        const minute = parsedDate.getMinutes();
        if (hour >= 20 || hour < 4 || (hour === 4 && minute === 0)) {
          nightSpots += 1;
        }
      }
    }
  }

  const commentIdSet = new Set<string>();
  if (!ownCommentsRes.error && Array.isArray(ownCommentsRes.data)) {
    for (const row of ownCommentsRes.data) {
      if (typeof row.id === 'string') {
        commentIdSet.add(row.id);
      }
    }
  }

  let reactionsReceived = 0;
  if (spotIds.length > 0) {
    const CHUNK_SIZE = 150;
    for (let i = 0; i < spotIds.length; i += CHUNK_SIZE) {
      const chunk = spotIds.slice(i, i + CHUNK_SIZE);
      const [reactionsRes, spotCommentsRes] = await Promise.all([
        supabase
          .from('spot_reactions')
          .select('id', { count: 'exact', head: true })
          .in('spot_id', chunk),
        supabase.from('spot_comments').select('id').in('spot_id', chunk),
      ]);

      if (!reactionsRes.error && typeof reactionsRes.count === 'number') {
        reactionsReceived += reactionsRes.count;
      }

      if (!spotCommentsRes.error && Array.isArray(spotCommentsRes.data)) {
        for (const row of spotCommentsRes.data) {
          if (typeof row.id === 'string') {
            commentIdSet.add(row.id);
          }
        }
      }
    }
  }

  return {
    totalJejak,
    uniqueSpots: uniquePlaceNames.size,
    nightSpots,
    reactionsReceived,
    commentsActivity: commentIdSet.size,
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

type ProfileMenuVariant =
  | 'profile'
  | 'stamps'
  | 'gallery'
  | 'party'
  | 'password'
  | 'guide'
  | 'danger';

interface ProfileMenuTheme {
  cardBg: string;
  borderColor: string;
  iconBg: string;
  iconBorderColor: string;
  iconColor: string;
  titleColor: string;
  subtitleColor: string;
  chevronColor: string;
  badgeBg: string;
  badgeBorderColor: string;
  badgeTextColor: string;
}

const PROFILE_MENU_THEMES: Record<ProfileMenuVariant, ProfileMenuTheme> = {
  profile: {
    cardBg: '#FFFDF9',
    borderColor: '#2C2520',
    iconBg: '#DCE7EE',
    iconBorderColor: '#2C2520',
    iconColor: '#2C2520',
    titleColor: '#2C2520',
    subtitleColor: '#6E6A6F',
    chevronColor: '#2C2520',
    badgeBg: '#FAF6EE',
    badgeBorderColor: '#2C2520',
    badgeTextColor: '#2C2520',
  },
  stamps: {
    cardBg: '#FBF0D1',
    borderColor: '#2C2520',
    iconBg: '#E8B84B',
    iconBorderColor: '#2C2520',
    iconColor: '#2C2520',
    titleColor: '#2C2520',
    subtitleColor: '#655737',
    chevronColor: '#2C2520',
    badgeBg: '#2C2520',
    badgeBorderColor: '#2C2520',
    badgeTextColor: '#E8B84B',
  },
  gallery: {
    cardBg: '#E6F0EA',
    borderColor: '#2C2520',
    iconBg: '#5B8A72',
    iconBorderColor: '#2C2520',
    iconColor: '#FFFDF8',
    titleColor: '#2C2520',
    subtitleColor: '#3D5C4C',
    chevronColor: '#254736',
    badgeBg: '#254736',
    badgeBorderColor: '#254736',
    badgeTextColor: '#FFFDF8',
  },
  party: {
    cardBg: '#FFFDF9',
    borderColor: '#2C2520',
    iconBg: '#F4E3C1',
    iconBorderColor: '#2C2520',
    iconColor: '#2C2520',
    titleColor: '#2C2520',
    subtitleColor: '#6E6A6F',
    chevronColor: '#2C2520',
    badgeBg: '#2C2520',
    badgeBorderColor: '#2C2520',
    badgeTextColor: '#FAF6EE',
  },
  password: {
    cardBg: '#FFFDF9',
    borderColor: '#2C2520',
    iconBg: '#E6E2F0',
    iconBorderColor: '#2C2520',
    iconColor: '#2C2520',
    titleColor: '#2C2520',
    subtitleColor: '#6E6A6F',
    chevronColor: '#2C2520',
    badgeBg: '#FAF6EE',
    badgeBorderColor: '#2C2520',
    badgeTextColor: '#2C2520',
  },
  guide: {
    cardBg: '#FFFDF9',
    borderColor: '#2C2520',
    iconBg: '#F8E6D4',
    iconBorderColor: '#2C2520',
    iconColor: '#2C2520',
    titleColor: '#2C2520',
    subtitleColor: '#6E6A6F',
    chevronColor: '#2C2520',
    badgeBg: '#FAF6EE',
    badgeBorderColor: '#2C2520',
    badgeTextColor: '#2C2520',
  },
  danger: {
    cardBg: '#FBE6E3',
    borderColor: '#C85A48',
    iconBg: '#F4C8C1',
    iconBorderColor: '#C85A48',
    iconColor: '#A63A2B',
    titleColor: '#A63A2B',
    subtitleColor: '#8A4439',
    chevronColor: '#A63A2B',
    badgeBg: '#FFF5F6',
    badgeBorderColor: '#C85A48',
    badgeTextColor: '#A63A2B',
  },
};

type IoniconsName = ComponentProps<typeof Ionicons>['name'];

interface ProfileMenuRowProps {
  title: string;
  subtitle: string;
  icon: IoniconsName;
  variant?: ProfileMenuVariant;
  badgeText?: string;
  loading?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  onPress: () => void;
}

function ProfileMenuRow({
  title,
  subtitle,
  icon,
  variant = 'profile',
  badgeText,
  loading = false,
  disabled = false,
  accessibilityLabel,
  onPress,
}: ProfileMenuRowProps) {
  const theme = PROFILE_MENU_THEMES[variant];

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      style={({ pressed }) => [
        pressed && !disabled && !loading && styles.pressedFade,
      ]}
    >
      <RetroCard
        style={[
          styles.menuCard,
          {
            backgroundColor: theme.cardBg,
            borderColor: theme.borderColor,
          },
        ]}
      >
        <View style={styles.menuRow}>
          <View
            style={[
              styles.menuIconBox,
              {
                backgroundColor: theme.iconBg,
                borderColor: theme.iconBorderColor,
              },
            ]}
          >
            <Ionicons name={icon} size={20} color={theme.iconColor} />
          </View>

          <View style={styles.menuMeta}>
            <View style={styles.menuTitleRow}>
              <Text
                style={[styles.menuTitle, { color: theme.titleColor }]}
                numberOfLines={1}
              >
                {title}
              </Text>
              {badgeText ? (
                <View
                  style={[
                    styles.menuBadgePill,
                    {
                      backgroundColor: theme.badgeBg,
                      borderColor: theme.badgeBorderColor,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.menuBadgeText,
                      { color: theme.badgeTextColor },
                    ]}
                  >
                    {badgeText}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text
              style={[styles.menuSubtitle, { color: theme.subtitleColor }]}
              numberOfLines={2}
            >
              {subtitle}
            </Text>
          </View>

          {loading ? (
            <ActivityIndicator size="small" color={theme.chevronColor} />
          ) : (
            <Ionicons
              name="chevron-forward"
              size={18}
              color={theme.chevronColor}
            />
          )}
        </View>
      </RetroCard>
    </Pressable>
  );
}

export default function ProfileScreen() {
  const router = useRouter();
  const { showAlert } = useAlert();
  const { startManualTour } = useOnboardingTour();
  const {
    user,
    profile,
    party,
    activeParty,
    refreshParty,
    updateEquippedStamp,
    updatePartyCustomCategories,
    signOut,
  } = useAuth();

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

  const [partyManagerVisible, setPartyManagerVisible] = useState(false);
  const [pausedForCategoryAlert, setPausedForCategoryAlert] = useState(false);
  const [savingPartyCategories, setSavingPartyCategories] = useState(false);
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [newCategoryEmoji, setNewCategoryEmoji] = useState<string>('');
  const [emojiFocused, setEmojiFocused] = useState(false);
  const [newCategoryLabel, setNewCategoryLabel] = useState('');
  const [categoryFormError, setCategoryFormError] = useState<string | null>(
    null
  );
  const labelInputRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const categoryAlertTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const categoryFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const partyModalScale = useAnimatedValue(0.92);
  const profileModalScale = useAnimatedValue(0.92);
  const passwordModalScale = useAnimatedValue(0.92);

  useEffect(() => {
    return () => {
      if (categoryAlertTimerRef.current) {
        clearTimeout(categoryAlertTimerRef.current);
      }
      if (categoryFocusTimerRef.current) {
        clearTimeout(categoryFocusTimerRef.current);
      }
    };
  }, []);

  const [adventureStats, setAdventureStats] = useState<AdventureStats>({
    totalJejak: 0,
    uniqueSpots: 0,
    nightSpots: 0,
    reactionsReceived: 0,
    commentsActivity: 0,
  });
  const [loadingStats, setLoadingStats] = useState(true);
  const [galleryCount, setGalleryCount] = useState(0);
  const [stampsModalVisible, setStampsModalVisible] = useState(false);
  const [savingStampId, setSavingStampId] = useState<string | null>(null);

  const userId = user?.id ?? null;
  const managedParty = activeParty ?? party;
  const isActivePartyLeader = Boolean(
    managedParty && user && managedParty.created_by === user.id
  );
  const partyCategories = managedParty?.custom_categories ?? [];
  const isPartyManagerShown = partyManagerVisible && !pausedForCategoryAlert;

  useEffect(() => {
    if (!isPartyManagerShown) return;
    partyModalScale.setValue(0.92);
    Animated.spring(partyModalScale, {
      toValue: 1,
      useNativeDriver: Platform.OS !== 'web',
      speed: 24,
      bounciness: 10,
    }).start();
  }, [isPartyManagerShown, partyModalScale]);

  useEffect(() => {
    if (!isEditingProfile) return;
    profileModalScale.setValue(0.92);
    Animated.spring(profileModalScale, {
      toValue: 1,
      useNativeDriver: Platform.OS !== 'web',
      speed: 24,
      bounciness: 10,
    }).start();
  }, [isEditingProfile, profileModalScale]);

  useEffect(() => {
    if (!isEditingPassword) return;
    passwordModalScale.setValue(0.92);
    Animated.spring(passwordModalScale, {
      toValue: 1,
      useNativeDriver: Platform.OS !== 'web',
      speed: 24,
      bounciness: 10,
    }).start();
  }, [isEditingPassword, passwordModalScale]);

  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      let cancelled = false;

      void Promise.all([
        fetchUserAdventureStats(userId),
        fetchUserGalleryCount(userId),
      ])
        .then(([nextStats, nextGalleryCount]) => {
          if (cancelled) return;
          setAdventureStats(nextStats);
          setGalleryCount(nextGalleryCount);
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
  const savedAvatarMeta =
    getRetroAvatarMeta(savedAvatarId) ?? RETRO_AVATARS[0];
  const savedUsername = profile?.username?.trim() || 'Penjelajah';
  const activeAvatarId = editedAvatarId ?? savedAvatarId;
  const activeAvatarMeta =
    getRetroAvatarMeta(activeAvatarId) ?? RETRO_AVATARS[0];
  const evaluatedStamps = useMemo(
    () => evaluatePassportStamps(adventureStats),
    [adventureStats]
  );
  const unlockedStampsCount = useMemo(
    () => evaluatedStamps.filter((stamp) => stamp.unlocked).length,
    [evaluatedStamps]
  );
  const equippedStampMeta = getPassportStampById(profile?.equipped_stamp);

  const handleEquipStamp = async (nextStampId: PassportStampId | null) => {
    if (savingStampId !== null) return;
    setSavingStampId(nextStampId ?? '__unequip__');
    try {
      await updateEquippedStamp(nextStampId);
    } finally {
      setSavingStampId(null);
    }
  };
  const activeGender: AvatarGender =
    editedGender ?? activeAvatarMeta.gender;

  const filteredAvatars = RETRO_AVATARS.filter(
    (item) => item.gender === activeGender
  );

  const handleOpenProfileEdit = () => {
    if (isEditingProfile || savingProfile) return;
    void Haptics.selectionAsync().catch(() => {});
    setProfileError(null);
    setProfileSuccess(null);
    setIsEditingProfile(true);
  };

  const handleCancelProfileEdit = () => {
    if (savingProfile) return;
    void Haptics.selectionAsync().catch(() => {});
    setEditedAvatarId(null);
    setEditedGender(null);
    setEditedUsername(null);
    setProfileError(null);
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
    if (isEditingPassword || updatingPassword) return;
    void Haptics.selectionAsync().catch(() => {});
    setPasswordError(null);
    setPasswordSuccess(null);
    setIsEditingPassword(true);
  };

  const handleCancelPasswordEdit = () => {
    if (updatingPassword) return;
    void Haptics.selectionAsync().catch(() => {});
    setNewPassword('');
    setConfirmPassword('');
    setPasswordError(null);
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

  const showCategoryModalAlert = (title: string, message: string) => {
    setPausedForCategoryAlert(true);
    if (categoryAlertTimerRef.current) {
      clearTimeout(categoryAlertTimerRef.current);
    }
    categoryAlertTimerRef.current = setTimeout(() => {
      showAlert({
        title,
        message,
        buttons: [
          {
            text: 'OK',
            onPress: () => {
              setPausedForCategoryAlert(false);
            },
          },
        ],
      });
    }, 90);
  };

  const handleOpenPartyManager = () => {
    if (!isActivePartyLeader) return;
    void Haptics.selectionAsync().catch(() => {});
    setPausedForCategoryAlert(false);
    setIsAddingCategory(false);
    setNewCategoryEmoji('');
    setEmojiFocused(false);
    setNewCategoryLabel('');
    setCategoryFormError(null);
    setPartyManagerVisible(true);
  };

  const handleClosePartyManager = () => {
    if (savingPartyCategories) return;
    void Haptics.selectionAsync().catch(() => {});
    setPartyManagerVisible(false);
    setIsAddingCategory(false);
    setEmojiFocused(false);
    setCategoryFormError(null);
  };

  const handleStartAddCategory = () => {
    if (
      savingPartyCategories ||
      partyCategories.length >= MAX_CUSTOM_PARTY_CATEGORIES
    ) {
      return;
    }
    void Haptics.selectionAsync().catch(() => {});
    setNewCategoryEmoji('');
    setEmojiFocused(false);
    setNewCategoryLabel('');
    setCategoryFormError(null);
    setIsAddingCategory(true);
  };

  const handleCancelAddCategory = () => {
    if (savingPartyCategories) return;
    void Haptics.selectionAsync().catch(() => {});
    setIsAddingCategory(false);
    setNewCategoryEmoji('');
    setEmojiFocused(false);
    setNewCategoryLabel('');
    setCategoryFormError(null);
  };

  const handleChangeCategoryEmojiInput = (text: string) => {
    setCategoryFormError(null);
    if (!text) {
      setNewCategoryEmoji('');
      return;
    }

    const picked = extractLatestEmoji(text, newCategoryEmoji);
    if (picked) {
      setNewCategoryEmoji(picked);
      if (categoryFocusTimerRef.current) {
        clearTimeout(categoryFocusTimerRef.current);
      }
      categoryFocusTimerRef.current = setTimeout(() => {
        labelInputRef.current?.focus();
      }, 60);
    }
  };

  const handleSaveNewCategory = async () => {
    if (!managedParty || savingPartyCategories) return;

    const trimmedLabel = newCategoryLabel
      .trim()
      .slice(0, MAX_CATEGORY_LABEL_LENGTH);
    const resolvedEmoji = extractFirstEmoji(newCategoryEmoji);

    if (!resolvedEmoji) {
      setCategoryFormError('Pilih 1 emoji dari keyboard untuk kategori ini.');
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Warning
      ).catch(() => {});
      return;
    }

    if (!trimmedLabel) {
      setCategoryFormError('Nama kategori belum diisi.');
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Warning
      ).catch(() => {});
      return;
    }

    const isDuplicateLabel = partyCategories.some(
      (item) => item.label.toLowerCase() === trimmedLabel.toLowerCase()
    );
    if (isDuplicateLabel) {
      setCategoryFormError('Nama kategori ini sudah ada di party.');
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Warning
      ).catch(() => {});
      return;
    }

    if (partyCategories.length >= MAX_CUSTOM_PARTY_CATEGORIES) {
      setCategoryFormError(
        `Maksimal ${MAX_CUSTOM_PARTY_CATEGORIES} kategori per party.`
      );
      return;
    }

    const nextCategory: PartyCustomCategory = {
      id: createPartyCategoryId(trimmedLabel, partyCategories),
      emoji: resolvedEmoji,
      label: trimmedLabel,
    };

    setSavingPartyCategories(true);
    setCategoryFormError(null);
    try {
      const nextList = [...partyCategories, nextCategory];
      await updatePartyCustomCategories(nextList);

      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {});
      setIsAddingCategory(false);
      setNewCategoryLabel('');
      setNewCategoryEmoji('');
      setEmojiFocused(false);
      showCategoryModalAlert(
        'Kategori Disimpan!',
        `Kategori "${resolvedEmoji} ${trimmedLabel}" siap dipakai anggota ${managedParty.name}.`
      );
    } catch (err) {
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Gagal menyimpan kategori ke database. Pastikan izin update tabel parties aktif.';
      showCategoryModalAlert('Gagal Menyimpan Kategori', message);
    } finally {
      setSavingPartyCategories(false);
    }
  };

  const handleDeletePartyCategory = async (category: PartyCustomCategory) => {
    if (!managedParty || savingPartyCategories) return;
    void Haptics.selectionAsync().catch(() => {});
    setSavingPartyCategories(true);
    setCategoryFormError(null);
    try {
      const nextList = partyCategories.filter(
        (item) => item.id !== category.id
      );
      await updatePartyCustomCategories(nextList);

      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {});
    } catch (err) {
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Gagal menyimpan kategori ke database. Pastikan izin update tabel parties aktif.';
      showCategoryModalAlert('Gagal Menghapus Kategori', message);
    } finally {
      setSavingPartyCategories(false);
    }
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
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
            <Text style={styles.eyebrow}>CHARACTER SHEET</Text>
            <Text style={styles.screenTitle}>PROFIL KAMU</Text>
          </View>

          <RetroCard style={styles.card}>
            <View style={styles.passportHeaderRibbon}>
              <View style={styles.passportRibbonTitleGroup}>
                <Ionicons name="compass" size={13} color="#2C2520" />
                <Text style={styles.passportRibbonTitle} numberOfLines={1}>
                  PASPOR PETUALANG • JEJAK
                </Text>
              </View>
            </View>
            <View style={styles.passportAccentStripe} />

            <View style={styles.sectionContent}>
              <View style={styles.profileSummaryRow}>
                <View style={styles.previewAvatarShadowWrapper}>
                  <View
                    pointerEvents="none"
                    style={styles.previewAvatarShadow}
                  />
                  <View style={styles.previewAvatarFrame}>
                    <RetroAvatar
                      avatarId={savedAvatarId}
                      username={savedUsername}
                      fallbackColor={savedAvatarMeta.accentColor}
                      size={84}
                      rounded={11}
                    />
                  </View>
                </View>

                <View style={styles.profileSummaryMeta}>
                  <Text style={styles.profileUsername} numberOfLines={1}>
                    {savedUsername}
                  </Text>
                  <Text style={styles.characterNameLine} numberOfLines={1}>
                    {savedAvatarMeta.name}
                  </Text>
                  <Text style={styles.characterTagline} numberOfLines={2}>
                    {savedAvatarMeta.tagline}
                  </Text>
                  {party || equippedStampMeta ? (
                    <View style={styles.characterBadgesRow}>
                      {party ? (
                        <View style={styles.partyBadge}>
                          <Ionicons name="flag" size={11} color="#254736" />
                          <Text style={styles.partyBadgeText} numberOfLines={1}>
                            Party: {party.name}
                          </Text>
                        </View>
                      ) : null}
                      <EquippedStampBadge
                        stampId={profile?.equipped_stamp}
                        size="md"
                      />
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
                    <View style={styles.rpgStatAccentTerracotta} />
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
                    <View style={styles.rpgStatAccentSage} />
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
                    <View style={styles.rpgStatAccentGold} />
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

              {passwordSuccess && !isEditingPassword ? (
                <View style={styles.successBox}>
                  <Text style={styles.successText}>{passwordSuccess}</Text>
                </View>
              ) : null}
            </View>
          </RetroCard>

          <View style={styles.menuList}>
            <ProfileMenuRow
              icon="person-outline"
              title="UBAH PROFIL"
              subtitle="Atur nama tampilan & karakter 32-bit"
              variant="profile"
              disabled={savingProfile || updatingPassword || signingOut}
              onPress={handleOpenProfileEdit}
            />

            <ProfileMenuRow
              icon="ribbon-outline"
              title="STEMPEL PASPOR"
              subtitle="Koleksi lencana & gelar"
              badgeText={
                loadingStats
                  ? '…'
                  : `${unlockedStampsCount}/${evaluatedStamps.length}`
              }
              variant="stamps"
              disabled={savingProfile || updatingPassword || signingOut}
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {});
                setStampsModalVisible(true);
              }}
            />

            <ProfileMenuRow
              icon="images-outline"
              title="GALERI"
              subtitle="Pajangan foto & momen bareng"
              badgeText={loadingStats ? '…' : String(galleryCount)}
              variant="gallery"
              disabled={savingProfile || updatingPassword || signingOut}
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {});
                router.push('/gallery');
              }}
            />

            {isActivePartyLeader && managedParty ? (
              <ProfileMenuRow
                icon="pricetags-outline"
                title="ATUR PARTY"
                subtitle={`Kelola kategori untuk ${managedParty.name}`}
                badgeText={`${partyCategories.length}/${MAX_CUSTOM_PARTY_CATEGORIES}`}
                variant="party"
                disabled={savingProfile || updatingPassword || signingOut}
                accessibilityLabel={`Atur party ${managedParty.name}`}
                onPress={handleOpenPartyManager}
              />
            ) : null}

            <ProfileMenuRow
              icon="key-outline"
              title="PERBARUI KATA SANDI"
              subtitle="Ganti password keamanan akun"
              variant="password"
              disabled={savingProfile || updatingPassword || signingOut}
              onPress={handleOpenPasswordEdit}
            />

            <ProfileMenuRow
              icon="compass-outline"
              title="PANDUAN APLIKASI"
              subtitle="Putar ulang tur fitur & navigasi aplikasi"
              variant="guide"
              disabled={savingProfile || updatingPassword || signingOut}
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {});
                startManualTour();
                router.navigate('/(tabs)');
              }}
            />

            <ProfileMenuRow
              icon="log-out-outline"
              title={signingOut ? 'KELUAR...' : 'KELUAR AKUN'}
              subtitle="Keluar dari sesi akun saat ini"
              variant="danger"
              loading={signingOut}
              disabled={savingProfile || updatingPassword}
              onPress={handleRequestSignOut}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal
        visible={isEditingProfile}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={handleCancelProfileEdit}
      >
        <KeyboardAvoidingView
          style={styles.partyModalBackdrop}
          behavior="padding"
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            disabled={savingProfile}
            onPress={handleCancelProfileEdit}
          />

          <Animated.View
            style={[
              styles.partyModalWrapper,
              { transform: [{ scale: profileModalScale }] },
            ]}
          >
            <View pointerEvents="none" style={styles.partyModalShadow} />
            <View style={styles.partyModalCard}>
              <View style={styles.partyModalHeaderRow}>
                <View style={styles.partyModalTitleGroup}>
                  <Text style={styles.partyModalTitle}>UBAH PROFIL</Text>
                  <Text style={styles.partyModalSubtitle} numberOfLines={1}>
                    Atur nama tampilan &amp; pilih karaktermu
                  </Text>
                </View>

                <Pressable
                  onPress={handleCancelProfileEdit}
                  disabled={savingProfile}
                  accessibilityRole="button"
                  accessibilityLabel="Tutup Ubah Profil"
                  style={({ pressed }) => [
                    styles.partyModalCloseButton,
                    pressed && styles.pressedFade,
                  ]}
                >
                  <Text style={styles.partyModalCloseText}>✕</Text>
                </Pressable>
              </View>

              <ScrollView
                style={styles.modalFormScroll}
                contentContainerStyle={styles.modalFormContent}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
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
              </ScrollView>
            </View>
          </Animated.View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={isEditingPassword}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={handleCancelPasswordEdit}
      >
        <KeyboardAvoidingView
          style={styles.partyModalBackdrop}
          behavior="padding"
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            disabled={updatingPassword}
            onPress={handleCancelPasswordEdit}
          />

          <Animated.View
            style={[
              styles.partyModalWrapper,
              { transform: [{ scale: passwordModalScale }] },
            ]}
          >
            <View pointerEvents="none" style={styles.partyModalShadow} />
            <View style={styles.partyModalCard}>
              <View style={styles.partyModalHeaderRow}>
                <View style={styles.partyModalTitleGroup}>
                  <Text style={styles.partyModalTitle}>PERBARUI KATA SANDI</Text>
                  <Text style={styles.partyModalSubtitle} numberOfLines={1}>
                    Minimal 6 karakter untuk keamanan akun
                  </Text>
                </View>

                <Pressable
                  onPress={handleCancelPasswordEdit}
                  disabled={updatingPassword}
                  accessibilityRole="button"
                  accessibilityLabel="Tutup Perbarui Kata Sandi"
                  style={({ pressed }) => [
                    styles.partyModalCloseButton,
                    pressed && styles.pressedFade,
                  ]}
                >
                  <Text style={styles.partyModalCloseText}>✕</Text>
                </Pressable>
              </View>

              <ScrollView
                style={styles.modalFormScroll}
                contentContainerStyle={styles.modalFormContent}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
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
              </ScrollView>
            </View>
          </Animated.View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={isPartyManagerShown && Boolean(managedParty)}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={handleClosePartyManager}
      >
        <KeyboardAvoidingView
          style={styles.partyModalBackdrop}
          behavior="padding"
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            disabled={savingPartyCategories}
            onPress={handleClosePartyManager}
          />

          <Animated.View
            style={[
              styles.partyModalWrapper,
              { transform: [{ scale: partyModalScale }] },
            ]}
          >
            <View pointerEvents="none" style={styles.partyModalShadow} />
            <View style={styles.partyModalCard}>
              <View style={styles.partyModalHeaderRow}>
                <View style={styles.partyModalTitleGroup}>
                  <Text style={styles.partyModalTitle}>ATUR PARTY</Text>
                  <Text style={styles.partyModalSubtitle} numberOfLines={1}>
                    {managedParty?.name ?? 'Party'} • {partyCategories.length}/
                    {MAX_CUSTOM_PARTY_CATEGORIES} kategori
                  </Text>
                </View>

                <Pressable
                  onPress={handleClosePartyManager}
                  disabled={savingPartyCategories}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Tutup atur party"
                  style={({ pressed }) => [
                    styles.partyModalCloseButton,
                    pressed && styles.pressedFade,
                  ]}
                >
                  <Text style={styles.partyModalCloseText}>✕</Text>
                </Pressable>
              </View>

              <ScrollView
                style={styles.partyCategoryListScroll}
                contentContainerStyle={styles.partyCategoryListContent}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {partyCategories.length === 0 ? (
                  <View style={styles.partyEmptyBox}>
                    <Text style={styles.partyEmptyText}>
                      Belum ada kategori kustom. Tambahkan kategori supaya
                      anggota bisa menandai spot sesuai gaya gengmu.
                    </Text>
                  </View>
                ) : (
                  partyCategories.map((category) => (
                    <View key={category.id} style={styles.partyCategoryItemRow}>
                      <View style={styles.partyCategoryBadge}>
                        <Text style={styles.partyCategoryEmoji}>
                          {category.emoji}
                        </Text>
                      </View>
                      <Text
                        style={styles.partyCategoryLabel}
                        numberOfLines={1}
                      >
                        {category.label}
                      </Text>
                      <Pressable
                        onPress={() => void handleDeletePartyCategory(category)}
                        disabled={savingPartyCategories}
                        hitSlop={6}
                        accessibilityRole="button"
                        accessibilityLabel={`Hapus kategori ${category.label}`}
                        style={({ pressed }) => [
                          styles.partyCategoryDeleteBtn,
                          pressed && !savingPartyCategories && styles.pressedFade,
                        ]}
                      >
                        <Ionicons
                          name="trash-outline"
                          size={18}
                          color={COLORS.danger}
                        />
                      </Pressable>
                    </View>
                  ))
                )}

                {isAddingCategory ? (
                  <View style={styles.addCategoryPanel}>
                    <Text style={styles.addCategoryHeading}>
                      KATEGORI BARU
                    </Text>

                    <View style={styles.addCategoryInputRow}>
                      <View style={styles.addEmojiWrapper}>
                        <TextInput
                          value={newCategoryEmoji}
                          onChangeText={handleChangeCategoryEmojiInput}
                          onFocus={() => setEmojiFocused(true)}
                          onBlur={() => setEmojiFocused(false)}
                          caretHidden={true}
                          selectionColor="transparent"
                          maxLength={24}
                          editable={!savingPartyCategories}
                          autoCapitalize="none"
                          autoCorrect={false}
                          accessibilityLabel="Input emoji kategori"
                          style={[
                            styles.addEmojiInput,
                            emojiFocused && styles.addEmojiInputFocused,
                          ]}
                        />
                        {newCategoryEmoji.length === 0 && !emojiFocused ? (
                          <View
                            pointerEvents="none"
                            style={styles.addEmojiPlaceholderOverlay}
                          >
                            <Ionicons
                              name="add"
                              size={22}
                              color={COLORS.inkMuted}
                            />
                          </View>
                        ) : null}
                      </View>

                      <TextInput
                        ref={labelInputRef}
                        value={newCategoryLabel}
                        onChangeText={(text) => {
                          setCategoryFormError(null);
                          setNewCategoryLabel(text);
                        }}
                        placeholder="Nama kategori..."
                        placeholderTextColor={COLORS.inkMuted}
                        maxLength={MAX_CATEGORY_LABEL_LENGTH}
                        editable={!savingPartyCategories}
                        accessibilityLabel="Nama kategori"
                        style={styles.addLabelInput}
                      />
                    </View>

                    {categoryFormError ? (
                      <View style={styles.errorBox}>
                        <Text style={styles.errorText}>
                          {categoryFormError}
                        </Text>
                      </View>
                    ) : null}

                    <View style={styles.editActionRow}>
                      <RetroButton
                        title="BATAL"
                        onPress={handleCancelAddCategory}
                        disabled={savingPartyCategories}
                        size="sm"
                        variant="surface"
                        style={styles.splitButton}
                      />
                      <RetroButton
                        title="SIMPAN"
                        onPress={() => void handleSaveNewCategory()}
                        loading={savingPartyCategories}
                        size="sm"
                        variant="gold"
                        style={styles.splitButton}
                      />
                    </View>
                  </View>
                ) : partyCategories.length < MAX_CUSTOM_PARTY_CATEGORIES ? (
                  <RetroButton
                    title="+ TAMBAH KATEGORI"
                    onPress={handleStartAddCategory}
                    disabled={savingPartyCategories}
                    size="sm"
                    variant="gold"
                  />
                ) : (
                  <Text style={styles.partyLimitText}>
                    Maksimal {MAX_CUSTOM_PARTY_CATEGORIES} kategori per party
                    sudah tercapai.
                  </Text>
                )}
              </ScrollView>
            </View>
          </Animated.View>
        </KeyboardAvoidingView>
      </Modal>

      <PassportStampsModal
        visible={stampsModalVisible}
        metrics={adventureStats}
        loading={loadingStats}
        equippedStampId={profile?.equipped_stamp ?? null}
        savingStampId={savingStampId}
        onEquipStamp={handleEquipStamp}
        onClose={() => setStampsModalVisible(false)}
      />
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
    color: '#C85A48',
    letterSpacing: 1.4,
    includeFontPadding: false,
  },
  screenTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 22,
    color: '#2C2520',
    includeFontPadding: false,
  },
  card: {
    width: '100%',
    padding: 0,
    overflow: 'hidden',
    backgroundColor: '#FFFDF8',
    borderColor: '#2C2520',
  },
  passportHeaderRibbon: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    backgroundColor: '#E8B84B',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  passportRibbonTitleGroup: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  passportRibbonTitle: {
    flexShrink: 1,
    fontFamily: FONTS.pixelBold,
    fontSize: 9.5,
    color: '#2C2520',
    letterSpacing: 0.6,
    includeFontPadding: false,
  },
  passportAccentStripe: {
    height: 4,
    backgroundColor: '#C85A48',
    borderTopWidth: 1.5,
    borderTopColor: '#2C2520',
    borderBottomWidth: 2,
    borderBottomColor: '#2C2520',
  },
  sectionContent: {
    padding: 14,
    gap: 14,
  },
  profileSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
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
    backgroundColor: '#2C2520',
    borderRadius: 15,
  },
  previewAvatarFrame: {
    backgroundColor: '#F4E3C1',
    borderWidth: 2,
    borderColor: '#2C2520',
    borderRadius: 15,
    padding: 4,
  },
  profileSummaryMeta: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  profileUsername: {
    fontFamily: FONTS.pixelBold,
    fontSize: 18,
    color: '#2C2520',
    includeFontPadding: false,
  },
  characterNameLine: {
    fontFamily: FONTS.monoBold,
    fontSize: 12.5,
    color: '#C85A48',
  },
  characterTagline: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    lineHeight: 16,
    color: COLORS.inkMuted,
  },
  characterBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  partyBadge: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#E3EFE8',
    borderWidth: 1.5,
    borderColor: '#3D6B54',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3.5,
  },
  partyBadgeText: {
    flexShrink: 1,
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: '#254736',
  },
  rpgStatsSection: {
    paddingTop: 12,
    borderTopWidth: 2,
    borderTopColor: '#EAE1D0',
    gap: 9,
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
    borderColor: '#2C2520',
    borderRadius: 11,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    overflow: 'hidden',
  },
  rpgStatAccentTerracotta: {
    width: 24,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#C85A48',
    marginBottom: 1,
  },
  rpgStatAccentSage: {
    width: 24,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#3D6B54',
    marginBottom: 1,
  },
  rpgStatAccentGold: {
    width: 24,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#D49820',
    marginBottom: 1,
  },
  rpgStatBoxPrimary: {
    backgroundColor: '#F9E5DF',
  },
  rpgStatBoxSecondary: {
    backgroundColor: '#E2EFE7',
  },
  rpgStatBoxGold: {
    backgroundColor: '#FBF0D1',
  },
  rpgStatValue: {
    fontFamily: FONTS.pixelBold,
    fontSize: 22,
    color: '#2C2520',
    includeFontPadding: false,
  },
  rpgStatLabel: {
    fontFamily: FONTS.pixelBold,
    fontSize: 8.5,
    lineHeight: 11,
    color: '#2C2520',
    textAlign: 'center',
    includeFontPadding: false,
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
  menuList: {
    gap: 12,
  },
  menuCard: {
    width: '100%',
    paddingHorizontal: 14,
    paddingVertical: 13,
    backgroundColor: COLORS.surface,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  menuIconBox: {
    width: 40,
    height: 40,
    borderRadius: 11,
    backgroundColor: COLORS.background,
    borderWidth: 2,
    borderColor: '#2C2520',
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuMeta: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    gap: 3,
  },
  menuTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  menuTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 13,
    color: '#2C2520',
    includeFontPadding: false,
    flexShrink: 1,
  },
  menuBadgePill: {
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: '#2C2520',
    borderRadius: 7,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
  },
  menuBadgeText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9.5,
    color: '#2C2520',
    includeFontPadding: false,
  },
  menuSubtitle: {
    fontFamily: FONTS.mono,
    fontSize: 11.5,
    lineHeight: 16,
    color: COLORS.inkMuted,
  },
  modalFormScroll: {
    maxHeight: 420,
  },
  modalFormContent: {
    gap: 14,
    paddingBottom: 2,
  },
  partyModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(45, 42, 46, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  partyModalWrapper: {
    width: '100%',
    maxWidth: 380,
    maxHeight: '86%',
    position: 'relative',
    paddingRight: 4,
    paddingBottom: 4,
  },
  partyModalShadow: {
    position: 'absolute',
    top: 4,
    left: 4,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.ink,
    borderRadius: 16,
  },
  partyModalCard: {
    backgroundColor: COLORS.background,
    borderWidth: 2.5,
    borderColor: COLORS.ink,
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  partyModalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  partyModalTitleGroup: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  partyModalTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 14,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  partyModalSubtitle: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  partyModalCloseButton: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  partyModalCloseText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 11,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  partyCategoryListScroll: {
    maxHeight: 390,
  },
  partyCategoryListContent: {
    gap: 10,
    paddingBottom: 2,
  },
  partyEmptyBox: {
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderStyle: 'dashed',
    borderRadius: 12,
    padding: 14,
  },
  partyEmptyText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkMuted,
    textAlign: 'center',
  },
  partyCategoryItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 11,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  partyCategoryBadge: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: '#FAF0C8',
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  partyCategoryEmoji: {
    fontSize: 17,
  },
  partyCategoryLabel: {
    flex: 1,
    minWidth: 0,
    fontFamily: FONTS.monoBold,
    fontSize: 13.5,
    color: COLORS.ink,
  },
  partyCategoryDeleteBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: '#FBE8EA',
    borderWidth: 1.5,
    borderColor: COLORS.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addCategoryPanel: {
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  addCategoryHeading: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10,
    color: COLORS.primary,
    includeFontPadding: false,
  },
  addCategoryInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  addEmojiWrapper: {
    position: 'relative',
    width: 54,
    height: 44,
  },
  addEmojiInput: {
    width: '100%',
    height: '100%',
    backgroundColor: COLORS.background,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    fontSize: 21,
    textAlign: 'center',
    color: COLORS.ink,
  },
  addEmojiInputFocused: {
    borderColor: COLORS.primary,
    backgroundColor: '#FAF0C8',
  },
  addEmojiPlaceholderOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addLabelInput: {
    flex: 1,
    height: 44,
    backgroundColor: COLORS.background,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontFamily: FONTS.mono,
    fontSize: 13.5,
    color: COLORS.ink,
  },
  partyLimitText: {
    fontFamily: FONTS.mono,
    fontSize: 11.5,
    color: COLORS.inkMuted,
    textAlign: 'center',
    paddingTop: 2,
  },
});
