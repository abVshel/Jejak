import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import {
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
  FlatList,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  useAnimatedValue,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { RetroAvatar } from '@/components/RetroAvatar';
import { RetroButton } from '@/components/RetroButton';
import { RetroCard } from '@/components/RetroCard';
import { SpotEditModal } from '@/components/SpotEditModal';
import {
  SpotPostCard,
  type SpotItem,
} from '@/components/SpotPostCard';
import { StorageCleanupModal } from '@/components/StorageCleanupModal';
import { COLORS, FONTS } from '@/constants/theme';
import { useAlert } from '@/context/AlertContext';
import {
  AVATAR_COLORS,
  getActiveProfileVibe,
  MAX_USER_PARTIES,
  type PartyMember,
  useAuth,
  VIBE_STATUS_OPTIONS,
  type VibeStatusInput,
} from '@/context/AuthContext';
import {
  useNotifications,
  type InAppPartyNotification,
} from '@/context/NotificationContext';
import { useOnboardingTour } from '@/context/OnboardingTourContext';
import { sendSpotReactionPushNotification } from '@/lib/sendPartyPushNotification';
import {
  isMissingParentIdColumnError,
  removeCommentBranch,
} from '@/lib/commentThreading';
import { fetchSpotTagsMap } from '@/lib/galleryShelf';
import {
  getQueuedOfflineSpots,
  syncOfflineSpotQueue,
} from '@/lib/offlineSpotQueue';
import { isMissingEquippedStampColumnError } from '@/lib/passportStamps';
import { extractSpotStoragePath } from '@/lib/spotStorage';
import {
  createUniqueRealtimeChannel,
  releaseRealtimeChannel,
  supabase,
} from '@/lib/supabase';
import { formatRelativeTime, useMinuteTick } from '@/lib/time';
import {
  getCleanSpotCaption,
  isMissingUnlockAtColumnError,
  isSpotLocked,
  resolveSpotUnlockAt,
} from '@/lib/timeCapsule';

const DEFAULT_MAX_PARTY_MEMBERS = 5;

function AvatarWithVibeBubble({
  avatarId,
  username,
  fallbackColor,
  size,
  rounded,
  vibeEmoji,
  bubbleSize = 16,
}: {
  avatarId?: string | null;
  username?: string | null;
  fallbackColor?: string;
  size: number;
  rounded: number;
  vibeEmoji?: string | null;
  bubbleSize?: number;
}) {
  return (
    <View style={styles.avatarVibeWrap}>
      <RetroAvatar
        avatarId={avatarId}
        username={username}
        fallbackColor={fallbackColor}
        size={size}
        rounded={rounded}
      />
      {vibeEmoji ? (
        <View
          style={[
            styles.vibeCornerBubble,
            {
              minWidth: bubbleSize,
              height: bubbleSize,
              borderRadius: Math.ceil(bubbleSize / 2),
            },
          ]}
        >
          <Text
            style={[
              styles.vibeCornerEmoji,
              { fontSize: Math.max(8, bubbleSize - 6) },
            ]}
          >
            {vibeEmoji}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function SpotSeparator() {
  return <View style={styles.itemSeparator} />;
}

function buildPartySpotsSelectQuery(options: {
  hasUnlockAt: boolean;
  hasEquippedStamp: boolean;
  hasParentId: boolean;
}): string {
  const columns = [
    'id',
    'party_id',
    'user_id',
    'place_name',
    'caption',
    'photo_url',
    'category',
    'latitude',
    'longitude',
    'area_name',
    ...(options.hasUnlockAt ? ['unlock_at'] : []),
    'created_at',
    options.hasEquippedStamp
      ? 'profiles(username, avatar_color, avatar_url, equipped_stamp)'
      : 'profiles(username, avatar_color, avatar_url)',
    'spot_reactions(id, user_id, emoji)',
    options.hasParentId
      ? 'spot_comments(id, spot_id, user_id, parent_id, content, created_at, profiles(username, avatar_color, avatar_url))'
      : 'spot_comments(id, spot_id, user_id, content, created_at, profiles(username, avatar_color, avatar_url))',
  ];
  return columns.join(', ');
}

async function fetchSpotsForParty(partyId: string): Promise<{
  data: SpotItem[];
  hasError: boolean;
}> {
  let hasUnlockAt = true;
  let hasEquippedStamp = true;
  let hasParentId = true;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const query = buildPartySpotsSelectQuery({
      hasUnlockAt,
      hasEquippedStamp,
      hasParentId,
    });
    const { data, error } = await supabase
      .from('spots')
      .select(query)
      .eq('party_id', partyId)
      .order('created_at', { ascending: false });

    if (!error && data) {
      const baseSpots = hasUnlockAt
        ? (data as unknown as SpotItem[])
        : ((data as unknown as Record<string, unknown>[]).map((row) => ({
            ...row,
            unlock_at: null,
          })) as unknown as SpotItem[]);
      const tagsMap = await fetchSpotTagsMap(baseSpots.map((s) => s.id));
      const withTags = baseSpots.map((spot) => ({
        ...spot,
        tags: tagsMap.get(spot.id) ?? [],
      }));
      return { data: withTags, hasError: false };
    }

    let handled = false;
    if (error && hasUnlockAt && isMissingUnlockAtColumnError(error)) {
      hasUnlockAt = false;
      handled = true;
    }
    if (
      error &&
      hasEquippedStamp &&
      isMissingEquippedStampColumnError(error)
    ) {
      hasEquippedStamp = false;
      handled = true;
    }
    if (error && hasParentId && isMissingParentIdColumnError(error)) {
      hasParentId = false;
      handled = true;
    }

    if (!handled) {
      return { data: [], hasError: true };
    }
  }

  return { data: [], hasError: true };
}

export default function QuestLogScreen() {
  const router = useRouter();
  const { showAlert } = useAlert();
  const {
    user,
    profile,
    party,
    userParties,
    partyMembers,
    refreshParty,
    switchActiveParty,
    updateMyVibe,
    beginSelfPartyExit,
    clearSelfPartyExit,
  } = useAuth();
  const { registerTarget, registerPrepareFeed } = useOnboardingTour();
  const flatListRef = useRef<FlatList<SpotItem> | null>(null);

  useEffect(() => {
    registerPrepareFeed(() => {
      flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
    });
    return () => {
      registerPrepareFeed(null);
    };
  }, [registerPrepareFeed]);

  const handleAvatarTargetRef = useCallback(
    (node: ComponentRef<typeof Pressable> | null) => {
      registerTarget('quest_avatar', node);
    },
    [registerTarget]
  );

  const handleMembersTargetRef = useCallback(
    (node: ComponentRef<typeof Pressable> | null) => {
      registerTarget('quest_members', node);
    },
    [registerTarget]
  );

  const handleFilterAllTargetRef = useCallback(
    (node: ComponentRef<typeof Pressable> | null) => {
      registerTarget('quest_filter_all', node);
    },
    [registerTarget]
  );
  const partyId = party?.id ?? null;
  const isLeader = Boolean(party && user && party.created_by === user.id);
  const nowMs = useMinuteTick();

  const [spots, setSpots] = useState<SpotItem[]>([]);
  const [loadingSpots, setLoadingSpots] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [showMembers, setShowMembers] = useState(false);
  const [deletingSpotId, setDeletingSpotId] = useState<string | null>(null);
  const [kickingUserId, setKickingUserId] = useState<string | null>(null);
  const [partyActionLoading, setPartyActionLoading] = useState(false);
  const [cleanupModalVisible, setCleanupModalVisible] = useState(false);
  const [vibeModalVisible, setVibeModalVisible] = useState(false);
  const [savingVibe, setSavingVibe] = useState(false);
  const [partySwitcherVisible, setPartySwitcherVisible] = useState(false);
  const [switchingPartyId, setSwitchingPartyId] = useState<string | null>(null);
  const [bellModalVisible, setBellModalVisible] = useState(false);

  const {
    notifications: partyNotifications,
    unreadCount: unreadNotificationsCount,
    markAsRead: markNotificationRead,
    markAllAsRead: markAllNotificationsRead,
  } = useNotifications();

  const [editingSpot, setEditingSpot] = useState<SpotItem | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [pendingOfflineCount, setPendingOfflineCount] = useState(0);
  const [syncingOfflineQueue, setSyncingOfflineQueue] = useState(false);

  const inFlightReactionsRef = useRef<Set<string>>(new Set());
  const loadedPartyIdRef = useRef<string | null>(null);
  const partyNavTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const vibeModalScale = useAnimatedValue(0.9);
  const switcherModalScale = useAnimatedValue(0.9);
  const bellModalScale = useAnimatedValue(0.9);

  useEffect(() => {
    return () => {
      if (partyNavTimerRef.current) {
        clearTimeout(partyNavTimerRef.current);
        partyNavTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!partyId || !user?.id) return;

    let isActive = true;
    const channel = createUniqueRealtimeChannel(
      `party-feed-comments-${partyId}`
    );

    channel
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'spot_comments',
        },
        (payload) => {
          if (!isActive) return;
          const oldRecord = payload.old as { id?: unknown } | null;
          const deletedId =
            typeof oldRecord?.id === 'string' ? oldRecord.id : null;
          if (!deletedId) return;

          setSpots((prev) => {
            let changed = false;
            const next = prev.map((spotItem) => {
              const currentComments = spotItem.spot_comments ?? [];
              if (currentComments.length === 0) return spotItem;

              const nextComments = removeCommentBranch(
                currentComments,
                deletedId
              );
              if (nextComments.length === currentComments.length) {
                return spotItem;
              }
              changed = true;
              return {
                ...spotItem,
                spot_comments: nextComments,
              };
            });
            return changed ? next : prev;
          });
        }
      )
      .subscribe();

    return () => {
      isActive = false;
      releaseRealtimeChannel(channel);
    };
  }, [partyId, user?.id]);

  useEffect(() => {
    if (!bellModalVisible) return;
    bellModalScale.setValue(0.9);
    Animated.spring(bellModalScale, {
      toValue: 1,
      useNativeDriver: Platform.OS !== 'web',
      speed: 24,
      bounciness: 10,
    }).start();
  }, [bellModalVisible, bellModalScale]);

  useEffect(() => {
    if (!vibeModalVisible) return;
    vibeModalScale.setValue(0.9);
    Animated.spring(vibeModalScale, {
      toValue: 1,
      useNativeDriver: Platform.OS !== 'web',
      speed: 24,
      bounciness: 11,
    }).start();
  }, [vibeModalVisible, vibeModalScale]);

  useEffect(() => {
    if (!partySwitcherVisible) return;
    switcherModalScale.setValue(0.9);
    Animated.spring(switcherModalScale, {
      toValue: 1,
      useNativeDriver: Platform.OS !== 'web',
      speed: 24,
      bounciness: 11,
    }).start();
  }, [partySwitcherVisible, switcherModalScale]);

  const syncOfflineQueueAndRefresh = useCallback(
    async (options?: { silent?: boolean }) => {
      const uid = user?.id;
      if (!partyId || !uid) {
        setPendingOfflineCount(0);
        return;
      }

      const queued = await getQueuedOfflineSpots(uid, partyId);
      setPendingOfflineCount(queued.length);
      if (queued.length === 0) return;

      setSyncingOfflineQueue(true);
      try {
        const result = await syncOfflineSpotQueue({
          userId: uid,
          partyId,
        });
        setPendingOfflineCount(result.remainingCount);

        if (result.uploadedCount > 0) {
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Success
          ).catch(() => {});
          const refreshed = await fetchSpotsForParty(partyId);
          if (!refreshed.hasError) {
            setFeedError(null);
            setSpots(refreshed.data);
          }
          if (!options?.silent) {
            showAlert({
              title: 'Antrean Terkirim!',
              message: `${result.uploadedCount} jejak dari antrean offline berhasil diunggah ke party.`,
            });
          }
        } else if (!options?.silent) {
          if (result.failedDueToOffline) {
            showAlert({
              title: 'Sinyal Belum Stabil',
              message:
                'Jejak masih tersimpan aman di antrean lokal. Coba ketuk lagi saat koneksi internet kembali.',
            });
          } else if (result.validationErrors.length > 0) {
            showAlert({
              title: 'Gagal Sinkronisasi Antrean',
              message: result.validationErrors[0],
            });
          }
        }
      } finally {
        setSyncingOfflineQueue(false);
      }
    },
    [partyId, showAlert, user?.id]
  );

  useFocusEffect(
    useCallback(() => {
      if (!partyId) {
        loadedPartyIdRef.current = null;
        setSpots([]);
        setPendingOfflineCount(0);
        setEditingSpot(null);
        setSelectedMemberId(null);
        setShowMembers(false);
        setBellModalVisible(false);
        return;
      }
      let cancelled = false;
      const isPartyChange = loadedPartyIdRef.current !== partyId;

      if (isPartyChange) {
        setSpots([]);
        setEditingSpot(null);
        setSelectedMemberId(null);
        setShowMembers(false);
        setBellModalVisible(false);
        setFeedError(null);
        setLoadingSpots(true);
      }

      void Promise.all([fetchSpotsForParty(partyId), refreshParty()]).then(
        ([result, stillInParty]) => {
          if (cancelled || !stillInParty) return;
          loadedPartyIdRef.current = partyId;
          if (result.hasError) {
            setFeedError('Gagal memuat linimasa. Tarik ke bawah untuk coba lagi.');
          } else {
            setFeedError(null);
            setSpots(result.data);
          }
          setLoadingSpots(false);
        }
      );

      void syncOfflineQueueAndRefresh({ silent: true });

      return () => {
        cancelled = true;
      };
    }, [partyId, refreshParty, syncOfflineQueueAndRefresh])
  );

  const handleRefresh = useCallback(async () => {
    if (!partyId) return;
    setRefreshing(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      await syncOfflineQueueAndRefresh({ silent: true });
      const [spotsResult, stillInParty] = await Promise.all([
        fetchSpotsForParty(partyId),
        refreshParty(),
      ]);

      if (!stillInParty) return;

      if (spotsResult.hasError) {
        setFeedError('Gagal memperbarui linimasa. Coba lagi sebentar ya.');
      } else {
        setFeedError(null);
        setSpots(spotsResult.data);
      }
    } finally {
      setRefreshing(false);
    }
  }, [partyId, refreshParty, syncOfflineQueueAndRefresh]);

  const handleShareInvite = async () => {
    if (!party) return;
    void Haptics.selectionAsync().catch(() => {});
    try {
      await Share.share({
        message: `Yuk gabung ke party "${party.name}" di Jejak pakai kode undangan: ${party.invite_code}`,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const handleToggleMembers = () => {
    void Haptics.selectionAsync().catch(() => {});
    setShowMembers((prev) => !prev);
  };

  const handleSelectFilter = (memberUserId: string | null) => {
    if (selectedMemberId === memberUserId) return;
    void Haptics.selectionAsync().catch(() => {});
    setSelectedMemberId(memberUserId);
  };

  const handleToggleReaction = useCallback(
    async (spotId: string, emoji: string) => {
      if (!user) return;

      const lockKey = `${spotId}:${emoji}`;
      if (inFlightReactionsRef.current.has(lockKey)) {
        return;
      }
      inFlightReactionsRef.current.add(lockKey);

      const targetSpot = spots.find((item) => item.id === spotId);
      const currentReactions = targetSpot?.spot_reactions ?? [];
      const alreadyReacted = currentReactions.some(
        (r) => r.user_id === user.id && r.emoji === emoji
      );
      const tempId = `temp-${Date.now()}-${Math.random()}`;

      setSpots((prev) =>
        prev.map((item) => {
          if (item.id !== spotId) return item;
          const existing = item.spot_reactions ?? [];
          if (alreadyReacted) {
            return {
              ...item,
              spot_reactions: existing.filter(
                (r) => !(r.user_id === user.id && r.emoji === emoji)
              ),
            };
          }
          return {
            ...item,
            spot_reactions: [
              ...existing,
              { id: tempId, user_id: user.id, emoji },
            ],
          };
        })
      );

      try {
        if (alreadyReacted) {
          const { error } = await supabase
            .from('spot_reactions')
            .delete()
            .eq('spot_id', spotId)
            .eq('user_id', user.id)
            .eq('emoji', emoji);

          if (error) {
            throw error;
          }
        } else {
          const { data, error } = await supabase
            .from('spot_reactions')
            .insert({
              spot_id: spotId,
              user_id: user.id,
              emoji,
            })
            .select('id, user_id, emoji')
            .single();

          if (error) {
            throw error;
          }

          if (data) {
            setSpots((prev) =>
              prev.map((item) => {
                if (item.id !== spotId) return item;
                return {
                  ...item,
                  spot_reactions: (item.spot_reactions ?? []).map((r) =>
                    r.id === tempId ? data : r
                  ),
                };
              })
            );
          }

          if (targetSpot && targetSpot.user_id !== user.id) {
            const reactorName = profile?.username?.trim() || 'Teman party';
            void sendSpotReactionPushNotification({
              partyId: targetSpot.party_id,
              partyName: party?.name,
              spotId: targetSpot.id,
              spotOwnerId: targetSpot.user_id,
              spotTitle: isSpotLocked(resolveSpotUnlockAt(targetSpot))
                ? 'Kapsul Waktu Rahasia'
                : targetSpot.place_name,
              actorUserId: user.id,
              actorName: reactorName,
              emoji,
            });
          }
        }
      } catch {
        setSpots((prev) =>
          prev.map((item) => {
            if (item.id !== spotId) return item;
            const existing = item.spot_reactions ?? [];
            if (alreadyReacted) {
              return {
                ...item,
                spot_reactions: [
                  ...existing,
                  { id: `restore-${Date.now()}`, user_id: user.id, emoji },
                ],
              };
            }
            return {
              ...item,
              spot_reactions: existing.filter((r) => r.id !== tempId),
            };
          })
        );
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Error
        ).catch(() => {});
      } finally {
        inFlightReactionsRef.current.delete(lockKey);
      }
    },
    [party, profile, spots, user]
  );

  const executeDeleteSpot = useCallback(
    async (spot: SpotItem) => {
      if (!user || deletingSpotId) return;
      setDeletingSpotId(spot.id);

      try {
        const { error: deleteError } = await supabase
          .from('spots')
          .delete()
          .eq('id', spot.id)
          .eq('user_id', user.id);

        if (deleteError) {
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Error
          ).catch(() => {});
          showAlert({
            title: 'Gagal Menghapus',
            message: 'Coba lagi beberapa saat ya.',
          });
          return;
        }

        const storagePath = extractSpotStoragePath(spot.photo_url);
        if (storagePath) {
          await supabase.storage.from('spot-photos').remove([storagePath]);
        }

        setSpots((prev) => prev.filter((item) => item.id !== spot.id));
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success
        ).catch(() => {});
      } catch {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Error
        ).catch(() => {});
        showAlert({
          title: 'Koneksi Terganggu',
          message: 'Tidak bisa menghapus postingan saat ini.',
        });
      } finally {
        setDeletingSpotId(null);
      }
    },
    [deletingSpotId, user, showAlert]
  );

  const handleRequestDeleteSpot = useCallback(
    (spot: SpotItem) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
        () => {}
      );
      showAlert({
        title: 'Hapus Jejak?',
        message: isSpotLocked(resolveSpotUnlockAt(spot))
          ? 'Kapsul Waktu Rahasia ini akan dihapus permanen.'
          : `Foto dan catatan di "${spot.place_name}" akan dihapus permanen.`,
        buttons: [
          { text: 'Batal', style: 'cancel' },
          {
            text: 'Hapus',
            style: 'destructive',
            onPress: () => {
              void executeDeleteSpot(spot);
            },
          },
        ],
      });
    },
    [executeDeleteSpot, showAlert]
  );

  const executeKickMember = useCallback(
    async (member: PartyMember) => {
      if (!party || !user || !isLeader || member.user_id === user.id) return;
      if (kickingUserId || partyActionLoading) return;

      setKickingUserId(member.user_id);
      try {
        const { error } = await supabase
          .from('party_members')
          .delete()
          .eq('party_id', party.id)
          .eq('user_id', member.user_id);

        if (error) {
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Error
          ).catch(() => {});
          showAlert({
            title: 'Gagal Mengeluarkan Anggota',
            message: 'Coba beberapa saat lagi ya.',
          });
          return;
        }

        setSelectedMemberId((prev) =>
          prev === member.user_id ? null : prev
        );
        await refreshParty();
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success
        ).catch(() => {});
      } catch {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Error
        ).catch(() => {});
        showAlert({
          title: 'Koneksi Terganggu',
          message: 'Tidak bisa mengeluarkan anggota saat ini.',
        });
      } finally {
        setKickingUserId(null);
      }
    },
    [
      party,
      user,
      isLeader,
      kickingUserId,
      partyActionLoading,
      refreshParty,
      showAlert,
    ]
  );

  const handleRequestKickMember = useCallback(
    (member: PartyMember) => {
      if (!isLeader || member.user_id === user?.id) return;
      const memberName = member.profile?.username?.trim() || 'Penjelajah';
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
        () => {}
      );
      showAlert({
        title: 'Keluarkan Anggota?',
        message: `Yakin ingin mengeluarkan ${memberName} dari party ini?`,
        buttons: [
          { text: 'Batal', style: 'cancel' },
          {
            text: 'Keluarkan',
            style: 'destructive',
            onPress: () => {
              void executeKickMember(member);
            },
          },
        ],
      });
    },
    [isLeader, user?.id, executeKickMember, showAlert]
  );

  const handleDisbandParty = useCallback(async () => {
    if (!party || !user || !isLeader || partyActionLoading) return;
    setPartyActionLoading(true);

    try {
      try {
        const pathSet = new Set<string>();
        const { data: files } = await supabase.storage
          .from('spot-photos')
          .list(party.id, { limit: 1000 });

        if (files && files.length > 0) {
          for (const f of files) {
            if (f.name && f.id !== null) {
              pathSet.add(`${party.id}/${f.name}`);
            }
          }
        }

        for (const spot of spots) {
          const extracted = extractSpotStoragePath(spot.photo_url);
          if (extracted) {
            pathSet.add(extracted);
          }
        }

        if (pathSet.size > 0) {
          const paths = Array.from(pathSet);
          await supabase.storage.from('spot-photos').remove(paths);
        }
      } catch {
        // Cleanup storage best-effort sebelum menghapus party.
      }

      beginSelfPartyExit(party.id);
      const { error } = await supabase
        .from('parties')
        .delete()
        .eq('id', party.id);

      if (error) {
        clearSelfPartyExit(party.id);
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Error
        ).catch(() => {});
        showAlert({
          title: 'Gagal Membubarkan Party',
          message: 'Coba beberapa saat lagi ya.',
        });
        return;
      }

      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {});
      await refreshParty({ silentExitAlert: true });
    } catch {
      clearSelfPartyExit(party.id);
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
      showAlert({
        title: 'Koneksi Terganggu',
        message: 'Tidak bisa membubarkan party saat ini.',
      });
    } finally {
      setPartyActionLoading(false);
    }
  }, [
    party,
    user,
    isLeader,
    partyActionLoading,
    spots,
    beginSelfPartyExit,
    clearSelfPartyExit,
    refreshParty,
    showAlert,
  ]);

  const handleRequestDisbandParty = useCallback(() => {
    if (!party || !isLeader || partyActionLoading) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
      () => {}
    );
    showAlert({
      title: 'Bubarkan Party?',
      message: `Seluruh foto dan catatan di "${party.name}" akan dihapus permanen untuk semua anggota.`,
      buttons: [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Bubarkan',
          style: 'destructive',
          onPress: () => {
            void handleDisbandParty();
          },
        },
      ],
    });
  }, [party, isLeader, partyActionLoading, handleDisbandParty, showAlert]);

  const executeLeaveParty = useCallback(async () => {
    if (!party || !user || isLeader || partyActionLoading) return;
    setPartyActionLoading(true);

    try {
      beginSelfPartyExit(party.id);
      const { error } = await supabase
        .from('party_members')
        .delete()
        .eq('party_id', party.id)
        .eq('user_id', user.id);

      if (error) {
        clearSelfPartyExit(party.id);
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Error
        ).catch(() => {});
        showAlert({
          title: 'Gagal Keluar Party',
          message: 'Coba beberapa saat lagi ya.',
        });
        return;
      }

      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {});
      await refreshParty({ silentExitAlert: true });
    } catch {
      clearSelfPartyExit(party.id);
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
      showAlert({
        title: 'Koneksi Terganggu',
        message: 'Tidak bisa keluar dari party saat ini.',
      });
    } finally {
      setPartyActionLoading(false);
    }
  }, [
    party,
    user,
    isLeader,
    partyActionLoading,
    beginSelfPartyExit,
    clearSelfPartyExit,
    refreshParty,
    showAlert,
  ]);

  const handleRequestLeaveParty = useCallback(() => {
    if (!party || isLeader || partyActionLoading) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
      () => {}
    );
    showAlert({
      title: 'Keluar dari Party?',
      message: `Kamu akan keluar dari "${party.name}" dan perlu kode undangan lagi untuk bergabung.`,
      buttons: [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Keluar',
          style: 'destructive',
          onPress: () => {
            void executeLeaveParty();
          },
        },
      ],
    });
  }, [party, isLeader, partyActionLoading, executeLeaveParty, showAlert]);

  const handleOpenEditModal = useCallback((spot: SpotItem) => {
    void Haptics.selectionAsync().catch(() => {});
    setEditingSpot(spot);
  }, []);

  const handleCloseEditModal = useCallback(() => {
    if (savingEdit) return;
    setEditingSpot(null);
  }, [savingEdit]);

  const handleOpenSpotThread = useCallback(
    (spot: SpotItem) => {
      router.push(`/spot/${spot.id}`);
    },
    [router]
  );

  const handleSaveSpotEdit = useCallback(
    async (nextPlaceName: string, nextCaption: string | null) => {
      if (!editingSpot || !user || savingEdit) return;
      const trimmedPlace = nextPlaceName.trim();
      if (!trimmedPlace) {
        throw new Error('Nama tempat tidak boleh kosong.');
      }

      setSavingEdit(true);
      try {
        const { error } = await supabase
          .from('spots')
          .update({
            place_name: trimmedPlace,
            caption: nextCaption,
          })
          .eq('id', editingSpot.id)
          .eq('user_id', user.id);

        if (error) {
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Error
          ).catch(() => {});
          throw error;
        }

        setSpots((prev) =>
          prev.map((item) =>
            item.id === editingSpot.id
              ? {
                  ...item,
                  place_name: trimmedPlace,
                  caption: nextCaption,
                }
              : item
          )
        );
        setEditingSpot(null);
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success
        ).catch(() => {});
      } finally {
        setSavingEdit(false);
      }
    },
    [editingSpot, user, savingEdit]
  );

  const filteredSpots = useMemo(() => {
    if (!selectedMemberId) return spots;
    return spots.filter((spot) => spot.user_id === selectedMemberId);
  }, [spots, selectedMemberId]);

  const maxPartyMembers =
    typeof party?.max_members === 'number' && party.max_members > 0
      ? party.max_members
      : DEFAULT_MAX_PARTY_MEMBERS;

  const myActiveVibe = getActiveProfileVibe(profile);

  const handleOpenVibeModal = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
    setVibeModalVisible(true);
  }, []);

  const handleSelectVibe = useCallback(
    async (vibe: VibeStatusInput | null) => {
      if (savingVibe) return;
      setSavingVibe(true);
      try {
        const updated = await updateMyVibe(vibe);
        if (updated) {
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Success
          ).catch(() => {});
          setVibeModalVisible(false);
        }
      } finally {
        setSavingVibe(false);
      }
    },
    [savingVibe, updateMyVibe]
  );

  const handleOpenPartySwitcher = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
    setPartySwitcherVisible(true);
  }, []);

  const handleSwitchParty = useCallback(
    async (targetPartyId: string) => {
      if (switchingPartyId || targetPartyId === partyId) {
        if (targetPartyId === partyId) {
          setPartySwitcherVisible(false);
        }
        return;
      }

      void Haptics.selectionAsync().catch(() => {});
      setSwitchingPartyId(targetPartyId);
      try {
        await switchActiveParty(targetPartyId);
        setPartySwitcherVisible(false);
      } finally {
        setSwitchingPartyId(null);
      }
    },
    [switchingPartyId, partyId, switchActiveParty]
  );

  const handleOpenBellModal = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
    setBellModalVisible(true);
  }, []);

  const handleMarkAllNotificationsRead = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
    markAllNotificationsRead();
  }, [markAllNotificationsRead]);

  const handlePressBellNotification = useCallback(
    (item: InAppPartyNotification) => {
      void Haptics.selectionAsync().catch(() => {});
      markNotificationRead(item.id);
      setBellModalVisible(false);
      if (item.spotId) {
        router.push({ pathname: '/spot/[id]', params: { id: item.spotId } });
      }
    },
    [markNotificationRead, router]
  );

  const handleAddOrJoinAnotherParty = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
    setPartySwitcherVisible(false);
    if (partyNavTimerRef.current) {
      clearTimeout(partyNavTimerRef.current);
    }
    partyNavTimerRef.current = setTimeout(() => {
      router.push({ pathname: '/(auth)/party', params: { mode: 'add' } });
    }, 60);
  }, [router]);

  const slots = useMemo(
    () =>
      Array.from(
        { length: maxPartyMembers },
        (_, index) => partyMembers[index] ?? null
      ),
    [partyMembers, maxPartyMembers]
  );

  const handleCleanupSuccess = useCallback(async () => {
    if (!partyId) return;
    const result = await fetchSpotsForParty(partyId);
    if (!result.hasError) {
      setFeedError(null);
      setSpots(result.data);
    }
  }, [partyId]);

  const listHeader = (
    <View style={styles.listHeader}>
      <RetroCard style={styles.headerCard}>
        <View style={styles.headerTopRow}>
          <Pressable
            ref={handleAvatarTargetRef}
            collapsable={false}
            onPress={handleOpenVibeModal}
            accessibilityRole="button"
            accessibilityLabel="Atur status vibe"
            style={({ pressed }) => [pressed && styles.pressedFade]}
          >
            <AvatarWithVibeBubble
              avatarId={profile?.avatar_url}
              username={profile?.username?.trim() || 'Kamu'}
              fallbackColor={profile?.avatar_color || COLORS.primary}
              size={36}
              rounded={9}
              vibeEmoji={myActiveVibe?.emoji}
              bubbleSize={17}
            />
          </Pressable>

          <Pressable
            onPress={handleOpenPartySwitcher}
            accessibilityRole="button"
            accessibilityLabel="Pindah party aktif"
            style={({ pressed }) => [
              styles.partyIdentity,
              pressed && styles.pressedFade,
            ]}
          >
            <Text style={styles.eyebrow}>QUEST LOG</Text>
            <View style={styles.partyTitleRow}>
              <Text style={styles.partyTitle} numberOfLines={1}>
                {party?.name ?? 'Party Jejak'}
              </Text>
              <Text style={styles.partyChevron}>▾</Text>
            </View>
          </Pressable>

          <View style={styles.headerActionGroup}>
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {});
                router.push('/gallery');
              }}
              accessibilityRole="button"
              accessibilityLabel="Buka Galeri"
              style={({ pressed }) => [
                styles.bellPillButton,
                pressed && styles.pressedFade,
              ]}
            >
              <Ionicons name="images-outline" size={14} color={COLORS.ink} />
            </Pressable>

            <Pressable
              onPress={handleOpenBellModal}
              accessibilityRole="button"
              accessibilityLabel="Buka kabar party"
              style={({ pressed }) => [
                styles.bellPillButton,
                bellModalVisible && styles.headerPillButtonActive,
                pressed && styles.pressedFade,
              ]}
            >
              <SymbolView
                name={{
                  ios: 'bell.fill',
                  android: 'notifications',
                  web: 'notifications',
                }}
                size={14}
                tintColor={COLORS.ink}
              />
              {unreadNotificationsCount > 0 ? (
                <View pointerEvents="none" style={styles.bellUnreadBadge}>
                  <Text style={styles.bellUnreadBadgeText}>
                    {unreadNotificationsCount > 9
                      ? '9+'
                      : unreadNotificationsCount}
                  </Text>
                </View>
              ) : null}
            </Pressable>

            <Pressable
              ref={handleMembersTargetRef}
              collapsable={false}
              onPress={handleToggleMembers}
              accessibilityRole="button"
              accessibilityLabel="Lihat anggota party"
              style={({ pressed }) => [
                styles.headerPillButton,
                showMembers && styles.headerPillButtonActive,
                pressed && styles.pressedFade,
              ]}
            >
              <SymbolView
                name={{ ios: 'person.2.fill', android: 'group', web: 'group' }}
                size={14}
                tintColor={COLORS.ink}
              />
              <Text style={styles.headerPillText}>
                {partyMembers.length}/{maxPartyMembers}
              </Text>
              <SymbolView
                name={{
                  ios: showMembers ? 'chevron.up' : 'chevron.down',
                  android: showMembers ? 'expand_less' : 'expand_more',
                  web: showMembers ? 'expand_less' : 'expand_more',
                }}
                size={13}
                tintColor={COLORS.ink}
              />
            </Pressable>
          </View>
        </View>

        <Pressable
          onPress={handleShareInvite}
          accessibilityRole="button"
          accessibilityLabel="Bagikan kode undangan"
          style={({ pressed }) => [
            styles.inviteBar,
            pressed && styles.pressedFade,
          ]}
        >
          <View style={styles.inviteLeft}>
            <Text style={styles.inviteLabel}>KODE:</Text>
            <Text style={styles.inviteCode}>{party?.invite_code ?? '------'}</Text>
          </View>
          <View style={styles.inviteShareChip}>
            <SymbolView
              name={{
                ios: 'square.and.arrow.up',
                android: 'share',
                web: 'share',
              }}
              size={13}
              tintColor={COLORS.ink}
            />
            <Text style={styles.inviteShareText}>Bagikan</Text>
          </View>
        </Pressable>

        {showMembers ? (
          <View style={styles.membersDrawer}>
            <View style={styles.membersDrawerHeader}>
              <Text style={styles.membersDrawerTitle}>ANGGOTA PARTY</Text>
              <Text style={styles.membersDrawerHint}>
                {partyMembers.length}/{maxPartyMembers} Anggota
              </Text>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.membersHorizontalRow}
            >
              {slots.map((member, index) => {
                if (!member) {
                  return (
                    <View
                      key={`empty-${index}`}
                      style={styles.emptySlotCard}
                    >
                      <Text style={styles.emptySlotCardNumber}>
                        #{index + 1}
                      </Text>
                      <Text style={styles.emptySlotCardText}>Kosong</Text>
                    </View>
                  );
                }

                const memberName =
                  member.profile?.username?.trim() || 'Penjelajah';
                const avatarColor =
                  member.profile?.avatar_color ||
                  AVATAR_COLORS[index % AVATAR_COLORS.length];
                const isSelf = member.user_id === user?.id;
                const isMemberLeader = member.user_id === party?.created_by;
                const isKickingThis = kickingUserId === member.user_id;
                const memberVibe = getActiveProfileVibe(member.profile);

                return (
                  <View key={member.id} style={styles.memberSlotCard}>
                    <View style={styles.memberSlotCardTop}>
                      {isSelf ? (
                        <Pressable
                          onPress={handleOpenVibeModal}
                          accessibilityRole="button"
                          accessibilityLabel="Ubah status vibe kamu"
                          style={({ pressed }) => [
                            pressed && styles.pressedFade,
                          ]}
                        >
                          <AvatarWithVibeBubble
                            avatarId={member.profile?.avatar_url}
                            username={memberName}
                            fallbackColor={avatarColor}
                            size={34}
                            rounded={8}
                            vibeEmoji={memberVibe?.emoji}
                            bubbleSize={16}
                          />
                        </Pressable>
                      ) : (
                        <AvatarWithVibeBubble
                          avatarId={member.profile?.avatar_url}
                          username={memberName}
                          fallbackColor={avatarColor}
                          size={34}
                          rounded={8}
                          vibeEmoji={memberVibe?.emoji}
                          bubbleSize={16}
                        />
                      )}
                      {isMemberLeader ? (
                        <View style={styles.leaderTag}>
                          <Text style={styles.leaderTagText}>KETUA</Text>
                        </View>
                      ) : isLeader && !isSelf ? (
                        <Pressable
                          onPress={() => handleRequestKickMember(member)}
                          disabled={
                            Boolean(kickingUserId) || partyActionLoading
                          }
                          hitSlop={6}
                          accessibilityRole="button"
                          accessibilityLabel={`Keluarkan ${memberName}`}
                          style={({ pressed }) => [
                            styles.kickButton,
                            pressed && styles.pressedFade,
                            (Boolean(kickingUserId) || partyActionLoading) &&
                              styles.kickButtonDisabled,
                          ]}
                        >
                          <Text style={styles.kickButtonText}>
                            {isKickingThis ? '...' : 'KICK'}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>

                    <Text style={styles.memberSlotCardName} numberOfLines={1}>
                      {memberName}
                    </Text>
                    <Text style={styles.memberSlotRoleText} numberOfLines={1}>
                      {memberVibe?.text || (isSelf ? 'Kamu' : 'Anggota')}
                    </Text>
                  </View>
                );
              })}
            </ScrollView>

            <View style={styles.drawerActions}>
              {isLeader ? (
                <>
                  <RetroButton
                    title="BERSIHKAN PENYIMPANAN"
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      setCleanupModalVisible(true);
                    }}
                    disabled={partyActionLoading || Boolean(kickingUserId)}
                    size="sm"
                    variant="gold"
                  />
                  <RetroButton
                    title={
                      partyActionLoading ? 'MEMBUBARKAN...' : 'BUBARKAN PARTY'
                    }
                    onPress={handleRequestDisbandParty}
                    loading={partyActionLoading}
                    disabled={Boolean(kickingUserId)}
                    size="sm"
                    variant="primary"
                  />
                </>
              ) : (
                <RetroButton
                  title={partyActionLoading ? 'KELUAR...' : 'KELUAR PARTY'}
                  onPress={handleRequestLeaveParty}
                  loading={partyActionLoading}
                  disabled={Boolean(kickingUserId)}
                  size="sm"
                  variant="gold"
                />
              )}
            </View>
          </View>
        ) : null}
      </RetroCard>

      {pendingOfflineCount > 0 ? (
        <Pressable
          onPress={() => {
            void Haptics.selectionAsync().catch(() => {});
            void syncOfflineQueueAndRefresh({ silent: false });
          }}
          disabled={syncingOfflineQueue}
          accessibilityRole="button"
          accessibilityLabel="Kirim antrean jejak offline sekarang"
          style={({ pressed }) => [
            styles.offlineQueueWrapper,
            pressed && !syncingOfflineQueue && styles.pressedFade,
          ]}
        >
          <View pointerEvents="none" style={styles.offlineQueueShadow} />
          <View style={styles.offlineQueueCard}>
            <View style={styles.offlineQueueIconBox}>
              {syncingOfflineQueue ? (
                <ActivityIndicator size="small" color="#2C2520" />
              ) : (
                <Ionicons
                  name="cloud-upload-outline"
                  size={16}
                  color="#2C2520"
                />
              )}
            </View>
            <View style={styles.offlineQueueTextGroup}>
              <Text style={styles.offlineQueueText}>
                {syncingOfflineQueue
                  ? `⏳ Mengunggah ${pendingOfflineCount} Jejak dari antrean offline...`
                  : `⏳ ${pendingOfflineCount} Jejak menunggu sinyal • Ketuk untuk kirim sekarang`}
              </Text>
            </View>
            {!syncingOfflineQueue ? (
              <Ionicons name="refresh" size={16} color="#2C2520" />
            ) : null}
          </View>
        </Pressable>
      ) : null}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}
      >
        <Pressable
          ref={handleFilterAllTargetRef}
          collapsable={false}
          onPress={() => handleSelectFilter(null)}
          style={[
            styles.filterChip,
            selectedMemberId === null && styles.filterChipActive,
          ]}
        >
          <Text
            style={[
              styles.filterChipText,
              selectedMemberId === null && styles.filterChipTextActive,
            ]}
          >
            SEMUA
          </Text>
        </Pressable>

        {partyMembers.map((member, index) => {
          const memberName = member.profile?.username?.trim() || 'Penjelajah';
          const avatarColor =
            member.profile?.avatar_color ||
            AVATAR_COLORS[index % AVATAR_COLORS.length];
          const isSelected = selectedMemberId === member.user_id;
          const memberVibe = getActiveProfileVibe(member.profile);

          return (
            <Pressable
              key={member.id}
              onPress={() => handleSelectFilter(member.user_id)}
              style={[
                styles.filterChip,
                isSelected && styles.filterChipActive,
              ]}
            >
              <AvatarWithVibeBubble
                avatarId={member.profile?.avatar_url}
                username={memberName}
                fallbackColor={avatarColor}
                size={24}
                rounded={6}
                vibeEmoji={memberVibe?.emoji}
                bubbleSize={13}
              />
              <Text
                style={[
                  styles.filterChipText,
                  isSelected && styles.filterChipTextActive,
                ]}
                numberOfLines={1}
              >
                {memberName}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {feedError ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorBannerText}>{feedError}</Text>
        </View>
      ) : null}
    </View>
  );

  const listEmpty = loadingSpots ? (
    <View style={styles.loadingState}>
      <ActivityIndicator size="large" color={COLORS.primary} />
      <Text style={styles.loadingText}>Memuat jejak geng...</Text>
    </View>
  ) : (
    <RetroCard style={styles.emptyCard}>
      <View style={styles.emptyBody}>
        <Text style={styles.emptyTitle}>
          {selectedMemberId ? 'BELUM ADA FOTO' : 'BELUM ADA JEJAK'}
        </Text>
        <Text style={styles.emptyText}>
          {selectedMemberId
            ? 'Anggota ini belum mengunggah foto tempat singgah.'
            : 'Belum ada jejak tersimpan. Tekan tab JEPRET untuk mulai!'}
        </Text>
        {selectedMemberId ? (
          <RetroButton
            title="LIHAT SEMUA"
            onPress={() => handleSelectFilter(null)}
            size="sm"
            variant="gold"
          />
        ) : null}
      </View>
    </RetroCard>
  );

  const listExtraData = useMemo(
    () => ({
      nowMs,
      partyName: party?.name,
      customCategories: party?.custom_categories,
      equippedStamp: profile?.equipped_stamp,
    }),
    [nowMs, party?.name, party?.custom_categories, profile?.equipped_stamp]
  );

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <FlatList
        ref={flatListRef}
        data={filteredSpots}
        extraData={listExtraData}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <SpotPostCard
            spot={item}
            currentUserId={user?.id ?? ''}
            currentUserEquippedStamp={profile?.equipped_stamp}
            partyName={party?.name}
            customCategories={party?.custom_categories}
            nowMs={nowMs}
            onToggleReaction={(spotId, emoji) =>
              void handleToggleReaction(spotId, emoji)
            }
            onOpenThread={handleOpenSpotThread}
            onEdit={handleOpenEditModal}
            onDelete={handleRequestDeleteSpot}
            deleting={deletingSpotId === item.id}
          />
        )}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={listEmpty}
        contentContainerStyle={styles.listContent}
        ItemSeparatorComponent={SpotSeparator}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void handleRefresh()}
            tintColor={COLORS.primary}
            colors={[COLORS.primary]}
          />
        }
      />

      <SpotEditModal
        spot={
          editingSpot
            ? {
                ...editingSpot,
                caption: getCleanSpotCaption(editingSpot.caption) || null,
              }
            : null
        }
        saving={savingEdit}
        onClose={handleCloseEditModal}
        onSubmit={handleSaveSpotEdit}
      />
      <StorageCleanupModal
        visible={cleanupModalVisible}
        partyId={partyId}
        partyName={party?.name}
        onClose={() => setCleanupModalVisible(false)}
        onCleanupSuccess={handleCleanupSuccess}
      />

      <Modal
        visible={vibeModalVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => {
          if (!savingVibe) setVibeModalVisible(false);
        }}
      >
        <View style={styles.editModalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            disabled={savingVibe}
            onPress={() => setVibeModalVisible(false)}
          />
          <Animated.View
            style={[
              styles.editModalWrapper,
              { transform: [{ scale: vibeModalScale }] },
            ]}
          >
            <View pointerEvents="none" style={styles.editModalShadow} />
            <View style={styles.editModalCard}>
              <View style={styles.modalHeaderRow}>
                <View style={styles.modalTitleGroup}>
                  <Text style={styles.editModalTitle}>STATUS VIBE</Text>
                  <View style={styles.vibeDurationPill}>
                    <Text style={styles.vibeDurationText}>4 JAM</Text>
                  </View>
                </View>

                <Pressable
                  onPress={() => setVibeModalVisible(false)}
                  disabled={savingVibe}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Tutup status vibe"
                  style={({ pressed }) => [
                    styles.modalCloseButton,
                    pressed && styles.pressedFade,
                  ]}
                >
                  <Text style={styles.modalCloseText}>✕</Text>
                </Pressable>
              </View>

              <Text style={styles.modalSubtext}>
                Kasih tahu gengmu aktivitasmu selama 4 jam ke depan.
              </Text>

              <View style={styles.vibeOptionList}>
                {VIBE_STATUS_OPTIONS.map((option) => {
                  const isActive =
                    myActiveVibe?.emoji === option.emoji &&
                    myActiveVibe?.text === option.text;

                  return (
                    <Pressable
                      key={option.text}
                      onPress={() => void handleSelectVibe(option)}
                      disabled={savingVibe}
                      accessibilityRole="button"
                      accessibilityLabel={`${option.emoji} ${option.text}`}
                      style={({ pressed }) => [
                        styles.vibeOptionRow,
                        isActive && styles.vibeOptionRowActive,
                        pressed && !savingVibe && styles.pressedFade,
                      ]}
                    >
                      <Text style={styles.vibeOptionEmoji}>{option.emoji}</Text>
                      <Text style={styles.vibeOptionText}>{option.text}</Text>
                      {isActive ? (
                        <Text style={styles.vibeActiveBadge}>AKTIF</Text>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>

              <RetroButton
                title="Hapus Status"
                onPress={() => void handleSelectVibe(null)}
                disabled={savingVibe || !myActiveVibe}
                loading={savingVibe}
                size="sm"
                variant="surface"
              />
            </View>
          </Animated.View>
        </View>
      </Modal>

      <Modal
        visible={partySwitcherVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => {
          if (!switchingPartyId) setPartySwitcherVisible(false);
        }}
      >
        <View style={styles.editModalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            disabled={Boolean(switchingPartyId)}
            onPress={() => setPartySwitcherVisible(false)}
          />
          <Animated.View
            style={[
              styles.editModalWrapper,
              { transform: [{ scale: switcherModalScale }] },
            ]}
          >
            <View pointerEvents="none" style={styles.editModalShadow} />
            <View style={styles.editModalCard}>
              <View style={styles.modalHeaderRow}>
                <View style={styles.modalTitleGroup}>
                  <Text style={styles.editModalTitle}>PINDAH PARTY</Text>
                  <View style={styles.vibeDurationPill}>
                    <Text style={styles.vibeDurationText}>
                      {userParties.length}/{MAX_USER_PARTIES}
                    </Text>
                  </View>
                </View>

                <Pressable
                  onPress={() => setPartySwitcherVisible(false)}
                  disabled={Boolean(switchingPartyId)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Tutup pindah party"
                  style={({ pressed }) => [
                    styles.modalCloseButton,
                    pressed && styles.pressedFade,
                  ]}
                >
                  <Text style={styles.modalCloseText}>✕</Text>
                </Pressable>
              </View>

              <View style={styles.switcherList}>
                {userParties.map((item) => {
                  const isCurrent = item.id === partyId;
                  const isOwnParty = Boolean(
                    user?.id && item.created_by === user.id
                  );
                  const isSwitchingThis = switchingPartyId === item.id;

                  return (
                    <Pressable
                      key={item.id}
                      onPress={() => void handleSwitchParty(item.id)}
                      disabled={Boolean(switchingPartyId)}
                      accessibilityRole="button"
                      accessibilityLabel={`Pilih party ${item.name}`}
                      style={({ pressed }) => [
                        styles.switcherRow,
                        isCurrent && styles.switcherRowActive,
                        pressed && !switchingPartyId && styles.pressedFade,
                      ]}
                    >
                      <View style={styles.switcherMeta}>
                        <View style={styles.switcherNameRow}>
                          <Text
                            style={styles.switcherPartyName}
                            numberOfLines={1}
                          >
                            {item.name}
                          </Text>
                          {isOwnParty ? (
                            <View style={styles.leaderTag}>
                              <Text style={styles.leaderTagText}>KETUA</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.switcherSubtext}>
                          Kode: {item.invite_code} • Maks. {item.max_members}{' '}
                          orang
                        </Text>
                      </View>

                      {isSwitchingThis ? (
                        <ActivityIndicator size="small" color={COLORS.ink} />
                      ) : isCurrent ? (
                        <View style={styles.switcherActiveTag}>
                          <Text style={styles.switcherActiveTagText}>
                            AKTIF
                          </Text>
                        </View>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>

              {userParties.length < MAX_USER_PARTIES ? (
                <RetroButton
                  title="+ GABUNG / BUAT PARTY BARU"
                  onPress={handleAddOrJoinAnotherParty}
                  disabled={Boolean(switchingPartyId)}
                  size="sm"
                  variant="gold"
                />
              ) : (
                <Text style={styles.switcherLimitNote}>
                  Kamu sudah mencapai batas maksimal {MAX_USER_PARTIES} party
                  aktif.
                </Text>
              )}
            </View>
          </Animated.View>
        </View>
      </Modal>

      <Modal
        visible={bellModalVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setBellModalVisible(false)}
      >
        <View style={styles.editModalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setBellModalVisible(false)}
          />
          <Animated.View
            style={[
              styles.editModalWrapper,
              { transform: [{ scale: bellModalScale }] },
            ]}
          >
            <View pointerEvents="none" style={styles.editModalShadow} />
            <View style={styles.editModalCard}>
              <View style={styles.modalHeaderRow}>
                <View style={styles.modalTitleGroup}>
                  <Text style={styles.editModalTitle}>KABAR PARTY</Text>
                  {unreadNotificationsCount > 0 ? (
                    <View style={styles.bellModalCountPill}>
                      <Text style={styles.vibeDurationText}>
                        {unreadNotificationsCount} BARU
                      </Text>
                    </View>
                  ) : null}
                </View>

                <Pressable
                  onPress={() => setBellModalVisible(false)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Tutup kabar party"
                  style={({ pressed }) => [
                    styles.modalCloseButton,
                    pressed && styles.pressedFade,
                  ]}
                >
                  <Text style={styles.modalCloseText}>✕</Text>
                </Pressable>
              </View>

              {partyNotifications.length === 0 ? (
                <View style={styles.bellEmptyBox}>
                  <Text style={styles.bellEmptyText}>
                    Belum ada kabar terbaru di party ini. Saat teman menandai
                    spot atau membalas catatanmu, kabarnya akan muncul tenang di
                    sini.
                  </Text>
                </View>
              ) : (
                <ScrollView
                  style={styles.bellListScroll}
                  contentContainerStyle={styles.bellListContent}
                  showsVerticalScrollIndicator={false}
                >
                  {partyNotifications.map((item) => (
                    <Pressable
                      key={item.id}
                      onPress={() => handlePressBellNotification(item)}
                      accessibilityRole="button"
                      accessibilityLabel={`Buka spot dari notifikasi: ${item.message}`}
                      style={({ pressed }) => [
                        styles.bellItemRow,
                        !item.read && styles.bellItemRowUnread,
                        pressed && styles.pressedFade,
                      ]}
                    >
                      <Text style={styles.bellItemIcon}>
                        {item.type === 'reaction'
                          ? item.emoji || '✨'
                          : item.type === 'spot'
                            ? '📸'
                            : '💬'}
                      </Text>
                      <View style={styles.bellItemMeta}>
                        <Text style={styles.bellItemMessage}>
                          {item.message}
                        </Text>
                        <Text style={styles.bellItemTime}>
                          {formatRelativeTime(item.createdAt, nowMs)}
                        </Text>
                      </View>
                      {!item.read ? (
                        <View style={styles.bellItemUnreadDot} />
                      ) : null}
                    </Pressable>
                  ))}
                </ScrollView>
              )}

              <View style={styles.editModalActions}>
                <RetroButton
                  title="TANDAI DIBACA"
                  onPress={handleMarkAllNotificationsRead}
                  disabled={unreadNotificationsCount === 0}
                  size="sm"
                  variant="gold"
                  style={styles.editModalButton}
                />
                <RetroButton
                  title="TUTUP"
                  onPress={() => setBellModalVisible(false)}
                  size="sm"
                  variant="muted"
                  style={styles.editModalButton}
                />
              </View>
            </View>
          </Animated.View>
        </View>
      </Modal>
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
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 28,
    flexGrow: 1,
  },
  listHeader: {
    gap: 12,
    marginBottom: 14,
  },
  offlineQueueWrapper: {
    position: 'relative',
    paddingRight: 3,
    paddingBottom: 3,
  },
  offlineQueueShadow: {
    position: 'absolute',
    top: 3,
    left: 3,
    right: 0,
    bottom: 0,
    backgroundColor: '#2C2520',
    borderRadius: 12,
  },
  offlineQueueCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FBF0D1',
    borderWidth: 2,
    borderColor: '#2C2520',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  offlineQueueIconBox: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: '#E8B84B',
    borderWidth: 1.5,
    borderColor: '#2C2520',
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlineQueueTextGroup: {
    flex: 1,
    minWidth: 0,
  },
  offlineQueueText: {
    fontFamily: FONTS.monoBold,
    fontSize: 11.5,
    lineHeight: 16,
    color: '#2C2520',
  },
  headerCard: {
    width: '100%',
    padding: 14,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 9,
  },
  partyIdentity: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  partyTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  eyebrow: {
    fontFamily: FONTS.pixel,
    fontSize: 10,
    color: COLORS.primary,
    letterSpacing: 1.4,
    includeFontPadding: false,
  },
  partyTitle: {
    flexShrink: 1,
    fontFamily: FONTS.pixelBold,
    fontSize: 16,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  partyChevron: {
    fontSize: 14,
    color: COLORS.ink,
    lineHeight: 18,
  },
  avatarVibeWrap: {
    position: 'relative',
  },
  vibeCornerBubble: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    paddingHorizontal: 2,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vibeCornerEmoji: {
    lineHeight: 12,
  },
  headerActionGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  bellPillButton: {
    position: 'relative',
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellUnreadBadge: {
    position: 'absolute',
    top: -5,
    right: -4,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: COLORS.danger,
    borderWidth: 1.5,
    borderColor: '#2C2520',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellUnreadBadgeText: {
    fontFamily: FONTS.monoBold,
    fontSize: 9,
    lineHeight: 11,
    color: '#FFFFFF',
    textAlign: 'center',
  },
  headerPillButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  headerPillButtonActive: {
    backgroundColor: COLORS.gold,
  },
  headerPillText: {
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: COLORS.ink,
  },
  pressedFade: {
    opacity: 0.75,
  },
  inviteBar: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  inviteLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inviteLabel: {
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  inviteCode: {
    fontFamily: FONTS.pixelBold,
    fontSize: 15,
    letterSpacing: 3,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  inviteShareChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.gold,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  inviteShareText: {
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: COLORS.ink,
  },
  membersDrawer: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 2,
    borderTopColor: COLORS.surfaceMuted,
    gap: 10,
  },
  membersDrawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  membersDrawerTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 11,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  membersDrawerHint: {
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: COLORS.ink,
  },
  membersHorizontalRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
    paddingVertical: 2,
  },
  memberSlotCard: {
    width: 118,
    backgroundColor: COLORS.background,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 8,
    gap: 5,
    justifyContent: 'space-between',
  },
  memberSlotCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  memberSlotCardName: {
    fontFamily: FONTS.monoBold,
    fontSize: 12,
    color: COLORS.ink,
  },
  memberSlotRoleText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    color: COLORS.inkMuted,
  },
  leaderTag: {
    flexShrink: 0,
    backgroundColor: COLORS.gold,
    borderWidth: 1,
    borderColor: COLORS.ink,
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  leaderTagText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 8,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  kickButton: {
    backgroundColor: '#FBE8EA',
    borderWidth: 1.5,
    borderColor: COLORS.danger,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  kickButtonDisabled: {
    opacity: 0.55,
  },
  kickButtonText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 8.5,
    color: COLORS.danger,
    includeFontPadding: false,
  },
  emptySlotCard: {
    width: 96,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: COLORS.inkMuted,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 8,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  emptySlotCardNumber: {
    fontFamily: FONTS.pixelBold,
    fontSize: 11,
    color: COLORS.inkMuted,
    includeFontPadding: false,
  },
  emptySlotCardText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    color: COLORS.inkMuted,
  },
  drawerActions: {
    gap: 8,
    marginTop: 2,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  filterChipActive: {
    backgroundColor: COLORS.gold,
  },
  filterChipText: {
    fontFamily: FONTS.monoBold,
    fontSize: 12,
    color: COLORS.inkMuted,
    maxWidth: 120,
  },
  filterChipTextActive: {
    color: COLORS.ink,
  },
  errorBanner: {
    backgroundColor: '#FBE8EA',
    borderWidth: 2,
    borderColor: COLORS.danger,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  errorBannerText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    color: COLORS.danger,
  },
  itemSeparator: {
    height: 16,
  },
  loadingState: {
    paddingVertical: 48,
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    fontFamily: FONTS.mono,
    fontSize: 13,
    color: COLORS.inkMuted,
  },
  emptyCard: {
    width: '100%',
    marginTop: 8,
  },
  emptyBody: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 14,
  },
  emptyTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 15,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  emptyText: {
    fontFamily: FONTS.mono,
    fontSize: 13,
    lineHeight: 20,
    color: COLORS.inkMuted,
    textAlign: 'center',
    maxWidth: 280,
  },
  editModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(45, 42, 46, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  editModalWrapper: {
    width: '100%',
    maxWidth: 380,
    position: 'relative',
    paddingRight: 4,
    paddingBottom: 4,
  },
  editModalShadow: {
    position: 'absolute',
    top: 4,
    left: 4,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.ink,
    borderRadius: 16,
  },
  editModalCard: {
    backgroundColor: COLORS.background,
    borderWidth: 3,
    borderColor: COLORS.ink,
    borderRadius: 16,
    paddingHorizontal: 18,
    paddingVertical: 18,
    gap: 12,
  },
  editModalTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 16,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  editModalFieldGroup: {
    gap: 6,
  },
  editModalLabel: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10,
    color: COLORS.ink,
    letterSpacing: 0.5,
    includeFontPadding: false,
  },
  editModalInput: {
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
  editModalCaptionInput: {
    minHeight: 74,
    textAlignVertical: 'top',
  },
  editModalErrorBox: {
    borderWidth: 2,
    borderColor: COLORS.danger,
    backgroundColor: '#FBE8EA',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  editModalErrorText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    color: COLORS.danger,
  },
  editModalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  editModalButton: {
    flex: 1,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  modalTitleGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  vibeDurationPill: {
    backgroundColor: COLORS.secondary,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  vibeDurationText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 8.5,
    color: COLORS.surface,
    includeFontPadding: false,
  },
  modalCloseButton: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseText: {
    fontFamily: FONTS.monoBold,
    fontSize: 13,
    color: COLORS.ink,
  },
  modalSubtext: {
    fontFamily: FONTS.mono,
    fontSize: 11.5,
    lineHeight: 16,
    color: COLORS.inkMuted,
  },
  vibeOptionList: {
    gap: 7,
  },
  vibeOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  vibeOptionRowActive: {
    backgroundColor: '#E9B84A',
  },
  vibeOptionEmoji: {
    fontSize: 17,
  },
  vibeOptionText: {
    flex: 1,
    fontFamily: FONTS.monoBold,
    fontSize: 13,
    color: COLORS.ink,
  },
  vibeActiveBadge: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  switcherList: {
    gap: 8,
  },
  switcherRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  switcherRowActive: {
    backgroundColor: '#FAF0C8',
  },
  switcherMeta: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  switcherNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    gap: 6,
  },
  switcherPartyName: {
    flexShrink: 1,
    fontFamily: FONTS.pixelBold,
    fontSize: 13,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  switcherSubtext: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  switcherActiveTag: {
    flexShrink: 0,
    backgroundColor: '#E9B84A',
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  switcherActiveTagText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  switcherLimitNote: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    lineHeight: 16,
    color: COLORS.inkMuted,
    textAlign: 'center',
  },
  bellModalCountPill: {
    backgroundColor: COLORS.danger,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  bellEmptyBox: {
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 16,
  },
  bellEmptyText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkMuted,
    textAlign: 'center',
  },
  bellListScroll: {
    maxHeight: 280,
  },
  bellListContent: {
    gap: 8,
  },
  bellItemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 11,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  bellItemRowUnread: {
    backgroundColor: '#FAF0C8',
  },
  bellItemIcon: {
    fontSize: 15,
    marginTop: 1,
  },
  bellItemMeta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  bellItemMessage: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.ink,
  },
  bellItemTime: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    color: COLORS.inkMuted,
  },
  bellItemUnreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.danger,
    marginTop: 5,
  },
});
