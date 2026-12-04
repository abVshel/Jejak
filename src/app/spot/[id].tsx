import * as Haptics from 'expo-haptics';
import {
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
} from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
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
import ViewShot, { type ViewShotRef } from 'react-native-view-shot';

import { FilteredSpotImage } from '@/components/FilteredSpotImage';
import { RetroAvatar } from '@/components/RetroAvatar';
import { RetroButton } from '@/components/RetroButton';
import { RetroCard } from '@/components/RetroCard';
import { SpotEditModal } from '@/components/SpotEditModal';
import {
  EmojiPickerModal,
  formatPolaroidDate,
  groupAndSortReactions,
  ReactionPill,
  resolveSpotProfile,
  saveViewShotToGallery,
  SpotActionsModal,
  type SpotComment,
  type SpotItem,
} from '@/components/SpotPostCard';
import { getSpotCategoryMeta } from '@/constants/spotCategories';
import { COLORS, FONTS } from '@/constants/theme';
import { useAlert } from '@/context/AlertContext';
import { useAuth } from '@/context/AuthContext';
import { sendCalmPartyNotification } from '@/lib/notifications';
import { extractSpotStoragePath } from '@/lib/spotStorage';
import { supabase } from '@/lib/supabase';
import { formatRelativeTime, useMinuteTick } from '@/lib/time';

const MAX_COMMENT_LENGTH = 140;

async function fetchSpotDetail(spotId: string): Promise<{
  spot: SpotItem | null;
  hasError: boolean;
}> {
  const { data, error } = await supabase
    .from('spots')
    .select(
      'id, party_id, user_id, place_name, caption, photo_url, category, latitude, longitude, area_name, created_at, profiles(username, avatar_color, avatar_url), spot_reactions(id, user_id, emoji), spot_comments(id, spot_id, user_id, content, created_at, profiles(username, avatar_color, avatar_url))'
    )
    .eq('id', spotId)
    .maybeSingle();

  if (error) {
    return { spot: null, hasError: true };
  }

  return { spot: (data as SpotItem | null) ?? null, hasError: false };
}

export default function SpotThreadScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const spotId = Array.isArray(id) ? (id[0] ?? '') : (id ?? '');

  const { showAlert } = useAlert();
  const { user, profile, party } = useAuth();
  const nowMs = useMinuteTick();

  const polaroidShotRef = useRef<ViewShotRef | null>(null);
  const inFlightReactionsRef = useRef<Set<string>>(new Set());

  const [spot, setSpot] = useState<SpotItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [commentDraft, setCommentDraft] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(
    null
  );

  const [actionsMenuVisible, setActionsMenuVisible] = useState(false);
  const [emojiPickerVisible, setEmojiPickerVisible] = useState(false);
  const [editingSpot, setEditingSpot] = useState<SpotItem | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [savingPolaroid, setSavingPolaroid] = useState(false);
  const [deletingSpot, setDeletingSpot] = useState(false);

  const navigateBack = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      if (!spotId) {
        setLoading(false);
        return;
      }

      let cancelled = false;
      void fetchSpotDetail(spotId).then(({ spot: fetched, hasError }) => {
        if (cancelled) return;
        setLoadError(hasError);
        if (!hasError) {
          setSpot(fetched);
        }
        setLoading(false);
      });

      return () => {
        cancelled = true;
      };
    }, [spotId])
  );

  const currentUserId = user?.id ?? '';
  const isOwner = Boolean(spot && user && spot.user_id === user.id);
  const isLeader = Boolean(
    party && user && spot?.party_id === party.id && party.created_by === user.id
  );

  const reactions = useMemo(
    () => spot?.spot_reactions ?? [],
    [spot?.spot_reactions]
  );

  const allReactionGroups = useMemo(
    () => groupAndSortReactions(reactions, currentUserId),
    [reactions, currentUserId]
  );

  const sortedComments = useMemo(() => {
    const list = spot?.spot_comments ?? [];
    if (list.length <= 1) return list;
    return [...list].sort(
      (a, b) =>
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );
  }, [spot?.spot_comments]);

  const handleToggleReaction = useCallback(
    async (emoji: string) => {
      if (!user || !spot) return;

      const lockKey = `${spot.id}:${emoji}`;
      if (inFlightReactionsRef.current.has(lockKey)) {
        return;
      }
      inFlightReactionsRef.current.add(lockKey);

      const currentReactions = spot.spot_reactions ?? [];
      const alreadyReacted = currentReactions.some(
        (r) => r.user_id === user.id && r.emoji === emoji
      );
      const tempId = `temp-${Date.now()}-${Math.random()}`;

      setSpot((prev) => {
        if (!prev) return prev;
        const existing = prev.spot_reactions ?? [];
        if (alreadyReacted) {
          return {
            ...prev,
            spot_reactions: existing.filter(
              (r) => !(r.user_id === user.id && r.emoji === emoji)
            ),
          };
        }
        return {
          ...prev,
          spot_reactions: [...existing, { id: tempId, user_id: user.id, emoji }],
        };
      });

      try {
        if (alreadyReacted) {
          const { error } = await supabase
            .from('spot_reactions')
            .delete()
            .eq('spot_id', spot.id)
            .eq('user_id', user.id)
            .eq('emoji', emoji);

          if (error) {
            throw error;
          }
        } else {
          const { data, error } = await supabase
            .from('spot_reactions')
            .insert({
              spot_id: spot.id,
              user_id: user.id,
              emoji,
            })
            .select('id, user_id, emoji')
            .single();

          if (error) {
            throw error;
          }

          if (data) {
            setSpot((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                spot_reactions: (prev.spot_reactions ?? []).map((r) =>
                  r.id === tempId ? data : r
                ),
              };
            });
          }
        }
      } catch {
        setSpot((prev) => {
          if (!prev) return prev;
          const existing = prev.spot_reactions ?? [];
          if (alreadyReacted) {
            return {
              ...prev,
              spot_reactions: [
                ...existing,
                { id: `restore-${Date.now()}`, user_id: user.id, emoji },
              ],
            };
          }
          return {
            ...prev,
            spot_reactions: existing.filter((r) => r.id !== tempId),
          };
        });
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Error
        ).catch(() => {});
      } finally {
        inFlightReactionsRef.current.delete(lockKey);
      }
    },
    [spot, user]
  );

  const handleSelectPickerEmoji = (
    emoji: string,
    fromKeyboardInput = false
  ) => {
    if (fromKeyboardInput) {
      const alreadyReacted = reactions.some(
        (r) => r.user_id === currentUserId && r.emoji === emoji
      );
      if (!alreadyReacted) {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success
        ).catch(() => {});
        void handleToggleReaction(emoji);
      } else {
        void Haptics.selectionAsync().catch(() => {});
      }
      return;
    }

    void handleToggleReaction(emoji);
  };

  const handleSubmitComment = async () => {
    if (!user || !spot || submittingComment) return;
    const trimmedContent = commentDraft.trim().slice(0, MAX_COMMENT_LENGTH);
    if (!trimmedContent) return;

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setSubmittingComment(true);

    const tempId = `temp-comment-${Date.now()}-${Math.random()}`;
    const optimisticComment: SpotComment = {
      id: tempId,
      spot_id: spot.id,
      user_id: user.id,
      content: trimmedContent,
      created_at: new Date().toISOString(),
      profiles: {
        username: profile?.username ?? null,
        avatar_color: profile?.avatar_color ?? null,
        avatar_url: profile?.avatar_url ?? null,
      },
    };

    setCommentDraft('');
    setSpot((prev) =>
      prev
        ? {
            ...prev,
            spot_comments: [...(prev.spot_comments ?? []), optimisticComment],
          }
        : prev
    );

    try {
      const { data, error } = await supabase
        .from('spot_comments')
        .insert({
          spot_id: spot.id,
          user_id: user.id,
          content: trimmedContent,
        })
        .select(
          'id, spot_id, user_id, content, created_at, profiles(username, avatar_color, avatar_url)'
        )
        .single();

      if (error || !data) {
        throw error ?? new Error('Comment insert failed');
      }

      const insertedComment = data as SpotComment;
      setSpot((prev) =>
        prev
          ? {
              ...prev,
              spot_comments: (prev.spot_comments ?? []).map((c) =>
                c.id === tempId ? insertedComment : c
              ),
            }
          : prev
      );

      if (spot.user_id !== user.id) {
        const commenterName = profile?.username?.trim() || 'Teman party';
        void sendCalmPartyNotification({
          partyId: spot.party_id,
          title: party?.name || 'Jejak',
          body: `${commenterName} membalas catatan di ${spot.place_name}`,
          targetUserId: spot.user_id,
        });
      }
    } catch {
      setCommentDraft(trimmedContent);
      setSpot((prev) =>
        prev
          ? {
              ...prev,
              spot_comments: (prev.spot_comments ?? []).filter(
                (c) => c.id !== tempId
              ),
            }
          : prev
      );
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
      showAlert({
        title: 'Gagal Mengirim Catatan',
        message: 'Catatan singkat belum terkirim. Coba lagi sebentar ya.',
      });
    } finally {
      setSubmittingComment(false);
    }
  };

  const executeDeleteComment = async (comment: SpotComment) => {
    if (!user || !spot || deletingCommentId) return;
    if (comment.user_id !== user.id && !isLeader) return;

    setDeletingCommentId(comment.id);
    try {
      const { error } = await supabase
        .from('spot_comments')
        .delete()
        .eq('id', comment.id);

      if (error) {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Error
        ).catch(() => {});
        showAlert({
          title: 'Gagal Menghapus Catatan',
          message: 'Coba lagi beberapa saat ya.',
        });
        return;
      }

      setSpot((prev) =>
        prev
          ? {
              ...prev,
              spot_comments: (prev.spot_comments ?? []).filter(
                (c) => c.id !== comment.id
              ),
            }
          : prev
      );
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {});
    } catch {
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
      showAlert({
        title: 'Koneksi Terganggu',
        message: 'Tidak bisa menghapus catatan saat ini.',
      });
    } finally {
      setDeletingCommentId(null);
    }
  };

  const handleRequestDeleteComment = (comment: SpotComment) => {
    if (!user || (comment.user_id !== user.id && !isLeader)) return;
    const commentAuthor = resolveSpotProfile(comment.profiles);
    const authorLabel = commentAuthor?.username?.trim() || 'Penjelajah';

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
      () => {}
    );
    showAlert({
      title: 'Hapus Catatan?',
      message: `Catatan singkat dari ${authorLabel} akan dihapus permanen.`,
      buttons: [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: () => {
            void executeDeleteComment(comment);
          },
        },
      ],
    });
  };

  const handleSaveToGallery = async () => {
    if (!spot || savingPolaroid) return;
    setSavingPolaroid(true);
    try {
      await saveViewShotToGallery(
        polaroidShotRef,
        spot.place_name,
        showAlert
      );
    } finally {
      setSavingPolaroid(false);
    }
  };

  const handleSaveSpotEdit = async (
    nextPlaceName: string,
    nextCaption: string | null
  ) => {
    if (!editingSpot || !user || savingEdit) return;
    setSavingEdit(true);
    try {
      const { error } = await supabase
        .from('spots')
        .update({
          place_name: nextPlaceName,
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

      setSpot((prev) =>
        prev
          ? {
              ...prev,
              place_name: nextPlaceName,
              caption: nextCaption,
            }
          : prev
      );
      setEditingSpot(null);
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {});
    } finally {
      setSavingEdit(false);
    }
  };

  const executeDeleteSpot = async () => {
    if (!user || !spot || deletingSpot) return;
    setDeletingSpot(true);
    try {
      const { error } = await supabase
        .from('spots')
        .delete()
        .eq('id', spot.id)
        .eq('user_id', user.id);

      if (error) {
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

      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {});
      navigateBack();
    } catch {
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
      showAlert({
        title: 'Koneksi Terganggu',
        message: 'Tidak bisa menghapus postingan saat ini.',
      });
    } finally {
      setDeletingSpot(false);
    }
  };

  const handleRequestDeleteSpot = () => {
    if (!spot) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
      () => {}
    );
    showAlert({
      title: 'Hapus Jejak?',
      message: `Foto dan catatan di "${spot.place_name}" akan dihapus permanen.`,
      buttons: [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: () => {
            void executeDeleteSpot();
          },
        },
      ],
    });
  };

  const topBar = (
    <View style={styles.topBar}>
      <Pressable
        onPress={navigateBack}
        accessibilityRole="button"
        accessibilityLabel="Kembali ke Jejak"
        style={({ pressed }) => [
          styles.backPillButton,
          pressed && styles.pressedFade,
        ]}
      >
        <Text style={styles.backPillText}>← JEJAK</Text>
      </Pressable>

      <Text style={styles.topBarTitle}>UTAS SPOT</Text>

      {spot ? (
        <Pressable
          onPress={() => {
            void Haptics.selectionAsync().catch(() => {});
            setActionsMenuVisible(true);
          }}
          disabled={savingPolaroid || deletingSpot}
          accessibilityRole="button"
          accessibilityLabel="Menu aksi spot"
          style={({ pressed }) => [
            styles.morePillButton,
            pressed && styles.pressedFade,
            (savingPolaroid || deletingSpot) && styles.disabledFade,
          ]}
        >
          {savingPolaroid || deletingSpot ? (
            <ActivityIndicator size="small" color={COLORS.ink} />
          ) : (
            <Text style={styles.morePillIcon}>⋮</Text>
          )}
        </Pressable>
      ) : (
        <View style={styles.topBarSpacer} />
      )}
    </View>
  );

  if (loading) {
    return (
      <SafeAreaView
        edges={['top', 'bottom', 'left', 'right']}
        style={styles.safeArea}
      >
        {topBar}
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.centerStateText}>Membuka utas jejak...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (loadError || !spot) {
    return (
      <SafeAreaView
        edges={['top', 'bottom', 'left', 'right']}
        style={styles.safeArea}
      >
        {topBar}
        <View style={styles.centerState}>
          <RetroCard style={styles.notFoundCard}>
            <View style={styles.notFoundBody}>
              <Text style={styles.notFoundTitle}>
                {loadError ? 'KONEKSI TERGANGGU' : 'JEJAK TIDAK DITEMUKAN'}
              </Text>
              <Text style={styles.notFoundText}>
                {loadError
                  ? 'Gagal memuat detail spot. Coba lagi sebentar ya.'
                  : 'Postingan ini mungkin sudah dihapus dari party.'}
              </Text>
              <RetroButton
                title="KEMBALI KE JEJAK"
                onPress={navigateBack}
                size="sm"
                variant="gold"
              />
            </View>
          </RetroCard>
        </View>
      </SafeAreaView>
    );
  }

  const author = resolveSpotProfile(spot.profiles);
  const authorName = author?.username?.trim() || 'Penjelajah';
  const avatarColor = author?.avatar_color || COLORS.primary;
  const trimmedCaption = spot.caption?.trim() ?? '';
  const categoryMeta = getSpotCategoryMeta(spot.category);
  const relativeTime = formatRelativeTime(spot.created_at, nowMs);
  const polaroidDate = formatPolaroidDate(spot.created_at);

  return (
    <SafeAreaView
      edges={['top', 'bottom', 'left', 'right']}
      style={styles.safeArea}
    >
      {topBar}

      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <RetroCard style={styles.spotCard}>
            <View style={styles.authorRow}>
              <RetroAvatar
                avatarId={author?.avatar_url}
                username={authorName}
                fallbackColor={avatarColor}
                size={40}
                rounded={10}
              />
              <View style={styles.authorMeta}>
                <Text style={styles.authorName} numberOfLines={1}>
                  {authorName}
                </Text>
                <Text style={styles.timeText}>{relativeTime}</Text>
              </View>
            </View>

            <ViewShot
              ref={polaroidShotRef}
              options={{ format: 'png', quality: 1, result: 'tmpfile' }}
              style={styles.polaroidCaptureArea}
            >
              <View collapsable={false} style={styles.polaroidCaptureInner}>
                <View style={styles.photoFrame}>
                  <FilteredSpotImage
                    uri={spot.photo_url}
                    style={styles.photo}
                    contentFit="cover"
                    transition={200}
                  />
                </View>

                <View style={styles.polaroidBody}>
                  <View style={styles.locationBlock}>
                    <Text style={styles.placeName}>{spot.place_name}</Text>
                    {spot.area_name || categoryMeta ? (
                      <View style={styles.areaCategoryRow}>
                        {spot.area_name ? (
                          <Text style={styles.areaName} numberOfLines={1}>
                            📍 {spot.area_name}
                          </Text>
                        ) : null}
                        {categoryMeta ? (
                          <View
                            style={[
                              styles.categoryMiniBadge,
                              { backgroundColor: categoryMeta.bgColor },
                            ]}
                          >
                            <Text style={styles.categoryMiniText}>
                              {categoryMeta.emoji} {categoryMeta.label}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    ) : null}
                  </View>

                  {trimmedCaption.length > 0 ? (
                    <Text style={styles.caption}>{trimmedCaption}</Text>
                  ) : null}

                  <View style={styles.polaroidStampRow}>
                    <Text style={styles.polaroidStampAuthor} numberOfLines={1}>
                      JEJAK • {authorName}
                    </Text>
                    <Text style={styles.polaroidStampDate}>{polaroidDate}</Text>
                  </View>
                </View>
              </View>
            </ViewShot>

            <View style={styles.allReactionsRow}>
              {allReactionGroups.map((group) => (
                <ReactionPill
                  key={group.emoji}
                  emoji={group.emoji}
                  count={group.count}
                  active={group.hasReacted}
                  onPress={() => void handleToggleReaction(group.emoji)}
                />
              ))}

              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => {});
                  setEmojiPickerVisible(true);
                }}
                accessibilityRole="button"
                accessibilityLabel="Tambah reaksi emoji"
                style={({ pressed }) => [
                  styles.addReactionButton,
                  pressed && styles.pressedFade,
                ]}
              >
                <Text style={styles.addReactionPlus}>+</Text>
              </Pressable>
            </View>
          </RetroCard>

          <View style={styles.threadSection}>
            <View style={styles.threadHeaderRow}>
              <Text style={styles.threadHeading}>
                UTAS CATATAN ({sortedComments.length})
              </Text>
            </View>

            {sortedComments.length === 0 ? (
              <View style={styles.emptyThreadBox}>
                <Text style={styles.emptyThreadText}>
                  Belum ada balasan di utas ini. Tulis catatan pertamamu di
                  bawah!
                </Text>
              </View>
            ) : (
              <View style={styles.threadList}>
                {sortedComments.map((comment, index) => {
                  const commentAuthor = resolveSpotProfile(comment.profiles);
                  const commentAuthorName =
                    commentAuthor?.username?.trim() || 'Penjelajah';
                  const canDeleteComment =
                    comment.user_id === currentUserId || isLeader;
                  const isDeletingThis = deletingCommentId === comment.id;
                  const isLast = index === sortedComments.length - 1;

                  return (
                    <View key={comment.id} style={styles.threadItemRow}>
                      <View style={styles.threadRailColumn}>
                        <RetroAvatar
                          avatarId={commentAuthor?.avatar_url}
                          username={commentAuthorName}
                          fallbackColor={
                            commentAuthor?.avatar_color || COLORS.secondary
                          }
                          size={30}
                          rounded={8}
                        />
                        {!isLast ? <View style={styles.threadRailLine} /> : null}
                      </View>

                      <View style={styles.threadBubbleCard}>
                        <View style={styles.threadBubbleHeader}>
                          <View style={styles.threadAuthorLine}>
                            <Text
                              style={styles.threadAuthorName}
                              numberOfLines={1}
                            >
                              {commentAuthorName}
                            </Text>
                            <Text style={styles.threadTimeText}>
                              • {formatRelativeTime(comment.created_at, nowMs)}
                            </Text>
                          </View>

                          {canDeleteComment ? (
                            <Pressable
                              onPress={() =>
                                handleRequestDeleteComment(comment)
                              }
                              disabled={isDeletingThis}
                              hitSlop={6}
                              accessibilityRole="button"
                              accessibilityLabel={`Hapus balasan dari ${commentAuthorName}`}
                              style={({ pressed }) => [
                                styles.commentDeleteButton,
                                pressed && styles.pressedFade,
                                isDeletingThis && styles.disabledFade,
                              ]}
                            >
                              <Text style={styles.commentDeleteText}>
                                {isDeletingThis ? '…' : '×'}
                              </Text>
                            </Pressable>
                          ) : null}
                        </View>

                        <Text style={styles.threadCommentText}>
                          {comment.content}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        </ScrollView>

        <View style={styles.stickyComposerBar}>
          <RetroAvatar
            avatarId={profile?.avatar_url}
            username={profile?.username?.trim() || 'Kamu'}
            fallbackColor={profile?.avatar_color || COLORS.primary}
            size={32}
            rounded={8}
          />

          <TextInput
            value={commentDraft}
            onChangeText={setCommentDraft}
            placeholder="Tulis balasan di utas..."
            placeholderTextColor={COLORS.inkMuted}
            maxLength={MAX_COMMENT_LENGTH}
            editable={!submittingComment}
            returnKeyType="send"
            onSubmitEditing={() => void handleSubmitComment()}
            style={styles.stickyInput}
          />

          <Pressable
            onPress={() => void handleSubmitComment()}
            disabled={submittingComment || commentDraft.trim().length === 0}
            accessibilityRole="button"
            accessibilityLabel="Kirim balasan"
            style={({ pressed }) => [
              styles.stickySendButton,
              (submittingComment || commentDraft.trim().length === 0) &&
                styles.disabledFade,
              pressed && styles.pressedFade,
            ]}
          >
            {submittingComment ? (
              <ActivityIndicator size="small" color={COLORS.ink} />
            ) : (
              <Text style={styles.stickySendText}>KIRIM</Text>
            )}
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      <SpotActionsModal
        visible={actionsMenuVisible}
        placeName={spot.place_name}
        isOwner={isOwner}
        busy={savingPolaroid || deletingSpot}
        onClose={() => setActionsMenuVisible(false)}
        onSaveToGallery={() => void handleSaveToGallery()}
        onEdit={() => setEditingSpot(spot)}
        onDelete={handleRequestDeleteSpot}
      />

      <EmojiPickerModal
        visible={emojiPickerVisible}
        reactions={reactions}
        currentUserId={currentUserId}
        onClose={() => setEmojiPickerVisible(false)}
        onSelectEmoji={handleSelectPickerEmoji}
      />

      <SpotEditModal
        spot={editingSpot}
        saving={savingEdit}
        onClose={() => setEditingSpot(null)}
        onSubmit={handleSaveSpotEdit}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 2,
    borderBottomColor: COLORS.surfaceMuted,
    backgroundColor: COLORS.background,
  },
  backPillButton: {
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  backPillText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  topBarTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 13,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  morePillButton: {
    width: 32,
    height: 32,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  morePillIcon: {
    fontFamily: FONTS.pixelBold,
    fontSize: 15,
    lineHeight: 17,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  topBarSpacer: {
    width: 32,
  },
  pressedFade: {
    opacity: 0.75,
  },
  disabledFade: {
    opacity: 0.55,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    gap: 10,
  },
  centerStateText: {
    fontFamily: FONTS.mono,
    fontSize: 13,
    color: COLORS.inkMuted,
  },
  notFoundCard: {
    width: '100%',
  },
  notFoundBody: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },
  notFoundTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 14,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  notFoundText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkMuted,
    textAlign: 'center',
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 24,
    gap: 16,
  },
  spotCard: {
    width: '100%',
    padding: 12,
    gap: 8,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  authorMeta: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  authorName: {
    fontFamily: FONTS.monoBold,
    fontSize: 14,
    color: COLORS.ink,
  },
  timeText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  polaroidCaptureArea: {
    backgroundColor: COLORS.surface,
    borderRadius: 10,
  },
  polaroidCaptureInner: {
    backgroundColor: COLORS.surface,
    padding: 6,
    borderRadius: 10,
    gap: 10,
  },
  photoFrame: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: COLORS.surfaceMuted,
  },
  photo: {
    width: '100%',
    height: '100%',
  },
  polaroidBody: {
    gap: 6,
    paddingHorizontal: 2,
  },
  locationBlock: {
    gap: 4,
  },
  placeName: {
    fontFamily: FONTS.pixelBold,
    fontSize: 16,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  areaCategoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  areaName: {
    flex: 1,
    minWidth: 0,
    fontFamily: FONTS.monoBold,
    fontSize: 12,
    color: COLORS.secondary,
  },
  categoryMiniBadge: {
    flexShrink: 0,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  categoryMiniText: {
    fontFamily: FONTS.monoBold,
    fontSize: 10,
    color: COLORS.ink,
  },
  caption: {
    fontFamily: FONTS.mono,
    fontSize: 13.5,
    lineHeight: 20,
    color: COLORS.ink,
  },
  polaroidStampRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceMuted,
  },
  polaroidStampAuthor: {
    flex: 1,
    fontFamily: FONTS.pixel,
    fontSize: 9,
    color: COLORS.inkMuted,
    includeFontPadding: false,
  },
  polaroidStampDate: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    color: COLORS.inkMuted,
  },
  allReactionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 7,
    paddingTop: 2,
  },
  addReactionButton: {
    width: 34,
    height: 34,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addReactionPlus: {
    fontFamily: FONTS.pixelBold,
    fontSize: 15,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  threadSection: {
    gap: 10,
  },
  threadHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  threadHeading: {
    fontFamily: FONTS.pixelBold,
    fontSize: 11,
    color: COLORS.ink,
    letterSpacing: 0.6,
    includeFontPadding: false,
  },
  emptyThreadBox: {
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 16,
  },
  emptyThreadText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkMuted,
    textAlign: 'center',
  },
  threadList: {
    gap: 10,
  },
  threadItemRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
  },
  threadRailColumn: {
    alignItems: 'center',
    gap: 4,
  },
  threadRailLine: {
    flex: 1,
    width: 2,
    minHeight: 14,
    backgroundColor: COLORS.surfaceMuted,
  },
  threadBubbleCard: {
    flex: 1,
    minWidth: 0,
    backgroundColor: '#FDF8EA',
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 9,
    gap: 4,
  },
  threadBubbleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  threadAuthorLine: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  threadAuthorName: {
    flexShrink: 1,
    fontFamily: FONTS.monoBold,
    fontSize: 12,
    color: COLORS.ink,
  },
  threadTimeText: {
    fontFamily: FONTS.mono,
    fontSize: 10.5,
    color: COLORS.inkMuted,
  },
  threadCommentText: {
    fontFamily: FONTS.mono,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.ink,
  },
  commentDeleteButton: {
    width: 22,
    height: 22,
    borderRadius: 6,
    backgroundColor: '#FBE8EA',
    borderWidth: 1.5,
    borderColor: COLORS.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  commentDeleteText: {
    fontFamily: FONTS.monoBold,
    fontSize: 13,
    lineHeight: 15,
    color: COLORS.danger,
  },
  stickyComposerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: COLORS.surface,
    borderTopWidth: 2,
    borderTopColor: COLORS.ink,
  },
  stickyInput: {
    flex: 1,
    minHeight: 38,
    maxHeight: 84,
    backgroundColor: COLORS.background,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 7,
    fontFamily: FONTS.mono,
    fontSize: 12.5,
    color: COLORS.ink,
  },
  stickySendButton: {
    height: 38,
    minWidth: 64,
    backgroundColor: '#E9B84A',
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stickySendText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10.5,
    color: COLORS.ink,
    includeFontPadding: false,
  },
});
