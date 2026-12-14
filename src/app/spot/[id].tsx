import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import {
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
} from 'expo-router';
import {
  type ComponentRef,
  type ReactNode,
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
  Linking,
  PanResponder,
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
import { type ViewShotRef } from 'react-native-view-shot';

import { EquippedStampBadge } from '@/components/EquippedStampBadge';
import { FilteredSpotImage } from '@/components/FilteredSpotImage';
import { PolaroidExportCard } from '@/components/PolaroidExportCard';
import { PolaroidExportModal } from '@/components/PolaroidExportModal';
import { TimeCapsuleSealedCard } from '@/components/TimeCapsuleSealedCard';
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
  SpotActionsModal,
  type SpotComment,
  type SpotItem,
} from '@/components/SpotPostCard';
import { resolveSpotCategoryMeta } from '@/constants/spotCategories';
import { COLORS, FONTS } from '@/constants/theme';
import { useAlert } from '@/context/AlertContext';
import { useAuth } from '@/context/AuthContext';
import {
  buildCommentThreads,
  collectDescendantCommentIds,
  getCleanCommentContent,
  isMissingParentIdColumnError,
  prependFallbackReplyTag,
  removeCommentBranch,
} from '@/lib/commentThreading';
import { shareViewShotPolaroid } from '@/lib/polaroidSave';
import {
  sendSpotCommentPushNotification,
  sendSpotReactionPushNotification,
} from '@/lib/sendPartyPushNotification';
import { extractSpotStoragePath } from '@/lib/spotStorage';
import {
  addSpotToGalleryShelf,
  fetchSpotTagsMap,
  isSpotInUserGallery,
  removeSpotFromGalleryShelf,
} from '@/lib/galleryShelf';
import { isMissingEquippedStampColumnError } from '@/lib/passportStamps';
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

const MAX_COMMENT_LENGTH = 140;

function buildSpotDetailSelectQuery(options: {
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

const COMMENT_SELECT_WITH_PARENT =
  'id, spot_id, user_id, parent_id, content, created_at, profiles(username, avatar_color, avatar_url)';
const COMMENT_SELECT_LEGACY =
  'id, spot_id, user_id, content, created_at, profiles(username, avatar_color, avatar_url)';

async function fetchSpotDetail(spotId: string): Promise<{
  spot: SpotItem | null;
  hasError: boolean;
  supportsParentId: boolean;
}> {
  let hasUnlockAt = true;
  let hasEquippedStamp = true;
  let hasParentId = true;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const query = buildSpotDetailSelectQuery({
      hasUnlockAt,
      hasEquippedStamp,
      hasParentId,
    });
    const { data, error } = await supabase
      .from('spots')
      .select(query)
      .eq('id', spotId)
      .maybeSingle();

    if (!error) {
      if (!data) {
        return { spot: null, hasError: false, supportsParentId: hasParentId };
      }
      const normalized = hasUnlockAt
        ? (data as unknown as SpotItem)
        : ({
            ...(data as unknown as Record<string, unknown>),
            unlock_at: null,
          } as unknown as SpotItem);
      const tagsMap = await fetchSpotTagsMap([spotId]);
      return {
        spot: { ...normalized, tags: tagsMap.get(spotId) ?? [] },
        hasError: false,
        supportsParentId: hasParentId,
      };
    }

    let handled = false;
    if (hasUnlockAt && isMissingUnlockAtColumnError(error)) {
      hasUnlockAt = false;
      handled = true;
    }
    if (hasEquippedStamp && isMissingEquippedStampColumnError(error)) {
      hasEquippedStamp = false;
      handled = true;
    }
    if (hasParentId && isMissingParentIdColumnError(error)) {
      hasParentId = false;
      handled = true;
    }

    if (!handled) {
      return { spot: null, hasError: true, supportsParentId: hasParentId };
    }
  }

  return { spot: null, hasError: true, supportsParentId: hasParentId };
}

async function insertSpotCommentWithFallback(params: {
  spotId: string;
  userId: string;
  cleanContent: string;
  parentId: string | null;
  allowParentIdColumn: boolean;
}): Promise<{
  comment: SpotComment | null;
  error: unknown;
  usedFallbackParentId: boolean;
}> {
  const { spotId, userId, cleanContent, parentId, allowParentIdColumn } =
    params;

  if (!parentId || allowParentIdColumn) {
    const queryResult =
      parentId && allowParentIdColumn
        ? await supabase
            .from('spot_comments')
            .insert({
              spot_id: spotId,
              user_id: userId,
              parent_id: parentId,
              content: cleanContent,
            })
            .select(COMMENT_SELECT_WITH_PARENT)
            .single()
        : await supabase
            .from('spot_comments')
            .insert({
              spot_id: spotId,
              user_id: userId,
              content: cleanContent,
            })
            .select(
              allowParentIdColumn
                ? COMMENT_SELECT_WITH_PARENT
                : COMMENT_SELECT_LEGACY
            )
            .single();

    const { data, error } = queryResult;

    if (!error && data) {
      return {
        comment: data as unknown as SpotComment,
        error: null,
        usedFallbackParentId: false,
      };
    }

    if (!error || !isMissingParentIdColumnError(error)) {
      return { comment: null, error, usedFallbackParentId: false };
    }
  }

  // Fallback jika kolom parent_id belum tersedia di tabel spot_comments.
  const fallbackContent = parentId
    ? prependFallbackReplyTag(parentId, cleanContent)
    : cleanContent;

  const { data: legacyData, error: legacyError } = await supabase
    .from('spot_comments')
    .insert({
      spot_id: spotId,
      user_id: userId,
      content: fallbackContent,
    })
    .select(COMMENT_SELECT_LEGACY)
    .single();

  if (legacyError || !legacyData) {
    return {
      comment: null,
      error: legacyError ?? new Error('Comment insert failed'),
      usedFallbackParentId: true,
    };
  }

  return {
    comment: legacyData as unknown as SpotComment,
    error: null,
    usedFallbackParentId: true,
  };
}

interface ReplyingToState {
  commentId: string;
  rootParentId: string;
  authorUserId: string;
  authorName: string;
  cleanSnippet: string;
  isReplyToReply: boolean;
}

function FormattedCommentText({ text }: { text: string }) {
  const mentionMatch = /^(@[^\s]+)\s+([\s\S]+)$/.exec(text);
  if (!mentionMatch) {
    return <Text style={styles.threadCommentText}>{text}</Text>;
  }
  return (
    <Text style={styles.threadCommentText}>
      <Text style={styles.commentMentionText}>{mentionMatch[1]}</Text>{' '}
      {mentionMatch[2]}
    </Text>
  );
}

function SwipeableCommentBubble({
  children,
  disabled,
  onTriggerReply,
}: {
  children: ReactNode;
  disabled?: boolean;
  onTriggerReply: () => void;
}) {
  const translateX = useAnimatedValue(0);

  useEffect(() => {
    let crossedThreshold = false;
    const listenerId = translateX.addListener(({ value }) => {
      if (value >= 34 && !crossedThreshold) {
        crossedThreshold = true;
        void Haptics.selectionAsync().catch(() => {});
      } else if (value < 8 && crossedThreshold) {
        crossedThreshold = false;
      }
    });
    return () => {
      translateX.removeListener(listenerId);
    };
  }, [translateX]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_evt, gesture) =>
          !disabled &&
          gesture.dx > 10 &&
          Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4,
        onPanResponderMove: (_evt, gesture) => {
          if (disabled) return;
          const clamped = Math.max(0, Math.min(54, gesture.dx * 0.72));
          translateX.setValue(clamped);
        },
        onPanResponderRelease: (_evt, gesture) => {
          const shouldTrigger = !disabled && gesture.dx >= 44;
          Animated.spring(translateX, {
            toValue: 0,
            useNativeDriver: true,
            speed: 24,
            bounciness: 6,
          }).start();
          if (shouldTrigger) {
            onTriggerReply();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(translateX, {
            toValue: 0,
            useNativeDriver: true,
            speed: 24,
            bounciness: 6,
          }).start();
        },
      }),
    [disabled, onTriggerReply, translateX]
  );

  const hintOpacity = translateX.interpolate({
    inputRange: [0, 18, 42],
    outputRange: [0, 0.45, 1],
    extrapolate: 'clamp',
  });

  return (
    <View style={styles.swipeableCommentWrap}>
      <Animated.View
        pointerEvents="none"
        style={[styles.swipeReplyCue, { opacity: hintOpacity }]}
      >
        <Ionicons name="arrow-undo-outline" size={14} color={COLORS.ink} />
      </Animated.View>
      <Animated.View
        style={{ flex: 1, transform: [{ translateX }] }}
        {...panResponder.panHandlers}
      >
        {children}
      </Animated.View>
    </View>
  );
}

export default function SpotThreadScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const spotId = Array.isArray(id) ? (id[0] ?? '') : (id ?? '');

  const { showAlert } = useAlert();
  const { user, profile, party } = useAuth();
  const nowMs = useMinuteTick();

  const inFlightReactionsRef = useRef<Set<string>>(new Set());
  const storyShareCardRef = useRef<ViewShotRef | null>(null);
  const commentInputRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const supportsParentIdRef = useRef(true);

  const [spot, setSpot] = useState<SpotItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [commentDraft, setCommentDraft] = useState('');
  const [replyingTo, setReplyingTo] = useState<ReplyingToState | null>(null);
  const [submittingComment, setSubmittingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(
    null
  );

  const [actionsMenuVisible, setActionsMenuVisible] = useState(false);
  const [exportModalVisible, setExportModalVisible] = useState(false);
  const [sharingPolaroid, setSharingPolaroid] = useState(false);
  const [emojiPickerVisible, setEmojiPickerVisible] = useState(false);
  const [editingSpot, setEditingSpot] = useState<SpotItem | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingSpot, setDeletingSpot] = useState(false);
  const [isOnGalleryShelf, setIsOnGalleryShelf] = useState(false);
  const [togglingShelf, setTogglingShelf] = useState(false);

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
      const uid = user?.id;
      void Promise.all([
        fetchSpotDetail(spotId),
        uid ? isSpotInUserGallery(uid, spotId) : Promise.resolve(false),
      ]).then(
        ([{ spot: fetched, hasError, supportsParentId }, shelfStatus]) => {
          if (cancelled) return;
          supportsParentIdRef.current = supportsParentId;
          setLoadError(hasError);
          if (!hasError) {
            setSpot(fetched);
            setIsOnGalleryShelf(shelfStatus);
          }
          setLoading(false);
        }
      );

      return () => {
        cancelled = true;
      };
    }, [spotId, user?.id])
  );

  useEffect(() => {
    if (!spotId || !user?.id) return;

    let isActive = true;
    const channel = createUniqueRealtimeChannel(`spot-thread-${spotId}`);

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

          setSpot((prev) => {
            if (!prev) return prev;
            const currentComments = prev.spot_comments ?? [];
            if (currentComments.length === 0) return prev;
            const nextComments = removeCommentBranch(
              currentComments,
              deletedId
            );
            if (nextComments.length === currentComments.length) {
              return prev;
            }
            return {
              ...prev,
              spot_comments: nextComments,
            };
          });

          setReplyingTo((currentReply) => {
            if (!currentReply) return currentReply;
            if (
              currentReply.commentId === deletedId ||
              currentReply.rootParentId === deletedId
            ) {
              return null;
            }
            return currentReply;
          });
        }
      )
      .subscribe();

    return () => {
      isActive = false;
      releaseRealtimeChannel(channel);
    };
  }, [spotId, user?.id]);

  const currentUserId = user?.id ?? '';
  const isOwner = Boolean(spot && user && spot.user_id === user.id);
  const isLeader = Boolean(
    party && user && spot?.party_id === party.id && party.created_by === user.id
  );
  const resolvedUnlockAt = spot ? resolveSpotUnlockAt(spot) : null;
  const isCapsuleLocked = spot ? isSpotLocked(resolvedUnlockAt, nowMs) : false;
  const cleanCaption = spot ? getCleanSpotCaption(spot.caption) : '';

  const reactions = useMemo(
    () => spot?.spot_reactions ?? [],
    [spot?.spot_reactions]
  );

  const allReactionGroups = useMemo(
    () => groupAndSortReactions(reactions, currentUserId),
    [reactions, currentUserId]
  );

  const taggedFriendNames = useMemo(() => {
    const raw = spot?.tags ?? [];
    const seen = new Set<string>();
    const names: string[] = [];
    for (const entry of raw) {
      const name = entry.taggedUsername?.trim();
      if (name && !seen.has(name)) {
        seen.add(name);
        names.push(name);
      }
    }
    return names;
  }, [spot?.tags]);

  const sortedComments = useMemo(() => {
    const list = spot?.spot_comments ?? [];
    if (list.length <= 1) return list;
    return [...list].sort(
      (a, b) =>
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );
  }, [spot?.spot_comments]);

  const commentThreads = useMemo(
    () => buildCommentThreads(sortedComments),
    [sortedComments]
  );

  const visibleCommentsCount = useMemo(
    () =>
      commentThreads.reduce(
        (total, group) => total + 1 + group.replies.length,
        0
      ),
    [commentThreads]
  );

  const handleStartReply = useCallback(
    (target: {
      comment: SpotComment;
      rootParentId: string;
      cleanContent: string;
      isReplyToReply: boolean;
    }) => {
      if (!spot) return;
      const targetAuthor =
        resolveSpotProfile(target.comment.profiles)?.username?.trim() ||
        'Penjelajah';
      const normalizedSnippet = target.cleanContent
        .replace(/\s+/g, ' ')
        .trim();
      const cleanSnippet =
        normalizedSnippet.length > 44
          ? `${normalizedSnippet.slice(0, 41)}...`
          : normalizedSnippet;

      setReplyingTo({
        commentId: target.comment.id,
        rootParentId: target.rootParentId,
        authorUserId: target.comment.user_id,
        authorName: targetAuthor,
        cleanSnippet: cleanSnippet || '(catatan)',
        isReplyToReply: target.isReplyToReply,
      });
      void Haptics.selectionAsync().catch(() => {});
      requestAnimationFrame(() => {
        commentInputRef.current?.focus();
      });
    },
    [spot]
  );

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

          if (spot.user_id !== user.id) {
            const reactorName = profile?.username?.trim() || 'Teman party';
            void sendSpotReactionPushNotification({
              partyId: spot.party_id,
              partyName: party?.name,
              spotId: spot.id,
              spotOwnerId: spot.user_id,
              spotTitle: isSpotLocked(resolveSpotUnlockAt(spot))
                ? 'Kapsul Waktu Rahasia'
                : spot.place_name,
              actorUserId: user.id,
              actorName: reactorName,
              emoji,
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
    [party, profile, spot, user]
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

    const activeReply = replyingTo;
    const mentionPrefix =
      activeReply?.isReplyToReply && activeReply.authorName
        ? `@${activeReply.authorName}`
        : '';
    const hasMentionAlready =
      mentionPrefix.length > 0 &&
      trimmedContent.toLowerCase().startsWith(mentionPrefix.toLowerCase());
    const cleanOutboundContent =
      mentionPrefix && !hasMentionAlready
        ? `${mentionPrefix} ${trimmedContent}`
        : trimmedContent;

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setSubmittingComment(true);

    const tempId = `temp-comment-${Date.now()}-${Math.random()}`;
    const optimisticComment: SpotComment = {
      id: tempId,
      spot_id: spot.id,
      user_id: user.id,
      parent_id: activeReply?.rootParentId ?? null,
      content: cleanOutboundContent,
      created_at: new Date().toISOString(),
      profiles: {
        username: profile?.username ?? null,
        avatar_color: profile?.avatar_color ?? null,
        avatar_url: profile?.avatar_url ?? null,
      },
    };

    setCommentDraft('');
    setReplyingTo(null);
    setSpot((prev) =>
      prev
        ? {
            ...prev,
            spot_comments: [...(prev.spot_comments ?? []), optimisticComment],
          }
        : prev
    );

    try {
      const { comment: insertedComment, error, usedFallbackParentId } =
        await insertSpotCommentWithFallback({
          spotId: spot.id,
          userId: user.id,
          cleanContent: cleanOutboundContent,
          parentId: activeReply?.rootParentId ?? null,
          allowParentIdColumn: supportsParentIdRef.current,
        });

      if (usedFallbackParentId) {
        supportsParentIdRef.current = false;
      }

      if (error || !insertedComment) {
        throw error ?? new Error('Comment insert failed');
      }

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

      const commenterName = profile?.username?.trim() || 'Teman party';
      void sendSpotCommentPushNotification({
        partyId: spot.party_id,
        partyName: party?.name,
        spotId: spot.id,
        spotOwnerId: spot.user_id,
        spotTitle: isCapsuleLocked ? 'Kapsul Waktu Rahasia' : spot.place_name,
        actorUserId: user.id,
        actorName: commenterName,
        commentText: getCleanCommentContent(cleanOutboundContent),
        replyToUserId: activeReply?.authorUserId ?? null,
        replyToAuthorName: activeReply?.authorName ?? null,
      });
    } catch {
      setCommentDraft(trimmedContent);
      setReplyingTo(activeReply);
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

    const previousComments = spot.spot_comments ?? [];
    const idsToDelete = collectDescendantCommentIds(
      previousComments,
      comment.id
    );
    const deleteIdSet = new Set(idsToDelete);
    const previousReplyingTo = replyingTo;

    setDeletingCommentId(comment.id);
    setSpot((prev) =>
      prev
        ? {
            ...prev,
            spot_comments: removeCommentBranch(
              prev.spot_comments ?? [],
              comment.id
            ),
          }
        : prev
    );
    if (
      previousReplyingTo &&
      (deleteIdSet.has(previousReplyingTo.commentId) ||
        deleteIdSet.has(previousReplyingTo.rootParentId))
    ) {
      setReplyingTo(null);
    }

    try {
      const { error } = await supabase
        .from('spot_comments')
        .delete()
        .eq('id', comment.id);

      if (error) {
        throw error;
      }

      // Jika memakai fallback [[REPLY:...]] tanpa kolom parent_id ON DELETE CASCADE,
      // bersihkan komentar turunan milik user (atau party leader) secara terpisah
      // agar tidak gagal karena policy RLS lintas user.
      if (!supportsParentIdRef.current) {
        const deletableDescendantIds = previousComments
          .filter(
            (item) =>
              item.id !== comment.id &&
              deleteIdSet.has(item.id) &&
              (item.user_id === user.id || isLeader)
          )
          .map((item) => item.id);

        if (deletableDescendantIds.length > 0) {
          try {
            await supabase
              .from('spot_comments')
              .delete()
              .in('id', deletableDescendantIds);
          } catch {
            // Abaikan error sekunder karena komentar induk sudah terhapus.
          }
        }
      }

      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {});
    } catch {
      setSpot((prev) =>
        prev
          ? {
              ...prev,
              spot_comments: previousComments,
            }
          : prev
      );
      if (previousReplyingTo) {
        setReplyingTo(previousReplyingTo);
      }
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
      showAlert({
        title: 'GAGAL MENGHAPUS KOMENTAR',
        message:
          'Komentar tidak dapat dihapus saat ini. Coba lagi beberapa saat ya.',
      });
    } finally {
      setDeletingCommentId(null);
    }
  };

  const handleRequestDeleteComment = (comment: SpotComment) => {
    if (!user || (comment.user_id !== user.id && !isLeader)) return;
    const commentAuthor = resolveSpotProfile(comment.profiles);
    const authorLabel = commentAuthor?.username?.trim() || 'Penjelajah';
    const descendantCount = Math.max(
      0,
      collectDescendantCommentIds(spot?.spot_comments ?? [], comment.id)
        .length - 1
    );

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
      () => {}
    );
    showAlert({
      title: 'HAPUS KOMENTAR?',
      message:
        descendantCount > 0
          ? `Komentar dari ${authorLabel} beserta ${descendantCount} balasan di bawahnya akan dihapus permanen.`
          : `Komentar dari ${authorLabel} akan dihapus permanen.`,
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

  const handleSaveSpotEdit = async (
    nextPlaceName: string,
    nextCaption: string | null
  ) => {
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

      setSpot((prev) =>
        prev
          ? {
              ...prev,
              place_name: trimmedPlace,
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

      setActionsMenuVisible(false);
      setEditingSpot(null);
      setExportModalVisible(false);
      setEmojiPickerVisible(false);
      setIsOnGalleryShelf(false);
      setSpot(null);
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
      message: isCapsuleLocked
        ? 'Kapsul Waktu Rahasia ini akan dihapus permanen.'
        : `Foto dan catatan di "${spot.place_name}" akan dihapus permanen.`,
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
          styles.backSquareButton,
          pressed && styles.pressedFade,
        ]}
      >
        <Ionicons name="arrow-back" size={20} color={COLORS.ink} />
      </Pressable>

      <Text style={styles.topBarTitle}>UTAS SPOT</Text>

      {spot && (!isCapsuleLocked || isOwner) ? (
        <Pressable
          onPress={() => {
            void Haptics.selectionAsync().catch(() => {});
            setActionsMenuVisible(true);
          }}
          disabled={deletingSpot}
          accessibilityRole="button"
          accessibilityLabel="Menu aksi spot"
          style={({ pressed }) => [
            styles.morePillButton,
            pressed && styles.pressedFade,
            deletingSpot && styles.disabledFade,
          ]}
        >
          {deletingSpot ? (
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
  const categoryMeta = resolveSpotCategoryMeta(
    spot.category,
    party?.custom_categories
  );
  const relativeTime = formatRelativeTime(spot.created_at, nowMs);
  const polaroidDate = formatPolaroidDate(spot.created_at);

  const handleSharePolaroidStory = async () => {
    if (isCapsuleLocked || sharingPolaroid) return;
    void Haptics.selectionAsync().catch(() => {});
    setSharingPolaroid(true);
    try {
      await shareViewShotPolaroid(storyShareCardRef, spot.place_name, showAlert);
    } finally {
      setSharingPolaroid(false);
    }
  };

  const hasCoordinates =
    typeof spot.latitude === 'number' &&
    Number.isFinite(spot.latitude) &&
    typeof spot.longitude === 'number' &&
    Number.isFinite(spot.longitude);

  const handleOpenInMaps = async () => {
    if (isCapsuleLocked || !hasCoordinates) return;
    void Haptics.selectionAsync().catch(() => {});
    const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${spot.latitude},${spot.longitude}`;
    try {
      await Linking.openURL(mapsUrl);
    } catch {
      showAlert({
        title: 'Gagal Membuka Peta',
        message: 'Aplikasi peta tidak bisa dibuka di perangkat ini.',
      });
    }
  };

  const handleToggleGalleryShelf = async () => {
    if (!user || togglingShelf) return;
    void Haptics.selectionAsync().catch(() => {});
    const targetNext = !isOnGalleryShelf;
    setTogglingShelf(true);
    setIsOnGalleryShelf(targetNext);

    try {
      const ok = targetNext
        ? await addSpotToGalleryShelf(user.id, spot.id)
        : await removeSpotFromGalleryShelf(user.id, spot.id);

      if (!ok) {
        setIsOnGalleryShelf(!targetNext);
        showAlert({
          title: 'Gagal Memperbarui Galeri',
          message: 'Perubahan status Galeri belum tersimpan. Coba lagi ya.',
        });
        return;
      }

      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {});
    } catch {
      setIsOnGalleryShelf(!targetNext);
      showAlert({
        title: 'Koneksi Terganggu',
        message: 'Tidak bisa memperbarui Galeri saat ini.',
      });
    } finally {
      setTogglingShelf(false);
    }
  };

  return (
    <View style={styles.screenRoot}>
      {!isCapsuleLocked ? (
        <View pointerEvents="none" style={styles.hiddenStoryRenderHost}>
          <PolaroidExportCard
            containerRef={storyShareCardRef}
            placeName={spot.place_name}
            photoUrl={spot.photo_url}
            areaName={spot.area_name}
            latitude={spot.latitude}
            longitude={spot.longitude}
            category={spot.category}
            caption={cleanCaption}
            authorName={authorName}
            partyName={party?.name}
            formattedDate={polaroidDate}
            customCategories={party?.custom_categories}
            theme="classic"
            aspectRatio="story"
          />
        </View>
      ) : null}

    <SafeAreaView
      edges={['top', 'bottom', 'left', 'right']}
      style={styles.safeArea}
    >
      {topBar}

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
                <View style={styles.authorNameRow}>
                  <Text style={styles.authorName} numberOfLines={1}>
                    {authorName}
                  </Text>
                  <EquippedStampBadge
                    stampId={
                      author?.equipped_stamp ??
                      (isOwner ? profile?.equipped_stamp : null)
                    }
                    size="sm"
                  />
                </View>
                <Text style={styles.timeText}>{relativeTime}</Text>
              </View>
            </View>

            {isCapsuleLocked && resolvedUnlockAt ? (
              <TimeCapsuleSealedCard
                authorName={authorName}
                unlockAt={resolvedUnlockAt}
                nowMs={nowMs}
              />
            ) : (
              <>
                <View style={styles.polaroidCaptureArea}>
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

                      {cleanCaption.length > 0 ? (
                        <Text style={styles.caption}>{cleanCaption}</Text>
                      ) : null}

                      {taggedFriendNames.length > 0 ? (
                        <View style={styles.taggedFriendsPill}>
                          <Text
                            style={styles.taggedFriendsText}
                            numberOfLines={2}
                          >
                            🏷️ Bersama: {taggedFriendNames.join(', ')}
                          </Text>
                        </View>
                      ) : null}

                      <View style={styles.polaroidStampRow}>
                        <Text style={styles.polaroidStampAuthor} numberOfLines={1}>
                          JEJAK • {authorName}
                        </Text>
                        <Text style={styles.polaroidStampDate}>{polaroidDate}</Text>
                      </View>
                    </View>
                  </View>
                </View>

                <View style={styles.spotExportRow}>
                  <RetroButton
                    title={sharingPolaroid ? 'MENYIAPKAN...' : 'BAGIKAN POLAROID'}
                    onPress={() => void handleSharePolaroidStory()}
                    loading={sharingPolaroid}
                    disabled={sharingPolaroid}
                    size="sm"
                    variant="gold"
                    style={styles.sharePolaroidButton}
                  />
                  <Pressable
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      setExportModalVisible(true);
                    }}
                    disabled={sharingPolaroid}
                    accessibilityRole="button"
                    accessibilityLabel="Buka Studio Cetak Polaroid"
                    style={({ pressed }) => [
                      styles.studioButton,
                      pressed && !sharingPolaroid && styles.pressedFade,
                      sharingPolaroid && styles.disabledFade,
                    ]}
                  >
                    <Ionicons
                      name="color-wand-outline"
                      size={16}
                      color={COLORS.ink}
                    />
                    <Text style={styles.studioButtonText}>STUDIO</Text>
                  </Pressable>
                  {hasCoordinates ? (
                    <Pressable
                      onPress={() => void handleOpenInMaps()}
                      disabled={sharingPolaroid}
                      accessibilityRole="button"
                      accessibilityLabel="Buka lokasi di Maps"
                      style={({ pressed }) => [
                        styles.mapsIconButton,
                        pressed && !sharingPolaroid && styles.pressedFade,
                        sharingPolaroid && styles.disabledFade,
                      ]}
                    >
                      <Ionicons
                        name="navigate-outline"
                        size={17}
                        color={COLORS.ink}
                      />
                    </Pressable>
                  ) : null}
                </View>
              </>
            )}

            <Pressable
              onPress={() => void handleToggleGalleryShelf()}
              disabled={togglingShelf}
              accessibilityRole="button"
              accessibilityLabel={
                isOnGalleryShelf
                  ? 'Hapus spot dari Galeri'
                  : 'Simpan spot ke Galeri'
              }
              style={({ pressed }) => [
                styles.shelfToggleButton,
                isOnGalleryShelf && styles.shelfToggleButtonActive,
                pressed && !togglingShelf && styles.pressedFade,
                togglingShelf && styles.disabledFade,
              ]}
            >
              {togglingShelf ? (
                <ActivityIndicator size="small" color={COLORS.ink} />
              ) : (
                <Ionicons
                  name={isOnGalleryShelf ? 'bookmark' : 'bookmark-outline'}
                  size={15}
                  color={COLORS.ink}
                />
              )}
              <Text style={styles.shelfToggleText}>
                {isOnGalleryShelf ? 'TERSIMPAN DI GALERI' : 'SIMPAN KE GALERI'}
              </Text>
              {isOnGalleryShelf ? (
                <Text style={styles.shelfToggleSubHint}>• Ketuk lepas</Text>
              ) : null}
            </Pressable>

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
                <Ionicons name="add" size={18} color={COLORS.ink} />
              </Pressable>
            </View>
          </RetroCard>

          <View style={styles.threadSection}>
            <View style={styles.threadHeaderRow}>
              <Text style={styles.threadHeading}>
                COMMENT ({visibleCommentsCount})
              </Text>
            </View>

            {commentThreads.length === 0 ? (
              <View style={styles.emptyThreadBox}>
                <Text style={styles.emptyThreadText}>
                  Belum ada balasan di utas ini. Tulis catatan pertamamu di
                  bawah!
                </Text>
              </View>
            ) : (
              <View style={styles.threadList}>
                {commentThreads.map((group, groupIndex) => {
                  const rootComment = group.root;
                  const commentAuthor = resolveSpotProfile(
                    rootComment.profiles
                  );
                  const commentAuthorName =
                    commentAuthor?.username?.trim() || 'Penjelajah';
                  const canDeleteRoot =
                    rootComment.user_id === currentUserId || isLeader;
                  const isDeletingRoot = deletingCommentId === rootComment.id;
                  const isLastGroup = groupIndex === commentThreads.length - 1;
                  const isReplyingRoot =
                    replyingTo?.commentId === rootComment.id;

                  return (
                    <View key={rootComment.id} style={styles.threadGroupBlock}>
                      <View style={styles.threadItemRow}>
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
                          {!isLastGroup || group.replies.length > 0 ? (
                            <View style={styles.threadRailLine} />
                          ) : null}
                        </View>

                        <SwipeableCommentBubble
                          onTriggerReply={() =>
                            handleStartReply({
                              comment: rootComment,
                              rootParentId: rootComment.id,
                              cleanContent: group.cleanContent,
                              isReplyToReply: false,
                            })
                          }
                        >
                          <Pressable
                            onPress={() =>
                              handleStartReply({
                                comment: rootComment,
                                rootParentId: rootComment.id,
                                cleanContent: group.cleanContent,
                                isReplyToReply: false,
                              })
                            }
                            accessibilityRole="button"
                            accessibilityLabel={`Balas komentar ${commentAuthorName}`}
                            style={({ pressed }) => [
                              styles.threadBubbleCard,
                              isReplyingRoot && styles.threadBubbleCardActive,
                              pressed && styles.pressedFade,
                            ]}
                          >
                            <View style={styles.threadBubbleHeader}>
                              <View style={styles.threadAuthorLine}>
                                <Text
                                  style={styles.threadAuthorName}
                                  numberOfLines={1}
                                >
                                  {commentAuthorName}
                                </Text>
                                <Text style={styles.threadTimeText}>
                                  •{' '}
                                  {formatRelativeTime(
                                    rootComment.created_at,
                                    nowMs
                                  )}
                                </Text>
                              </View>

                              {canDeleteRoot ? (
                                <Pressable
                                  onPress={() =>
                                    handleRequestDeleteComment(rootComment)
                                  }
                                  disabled={isDeletingRoot}
                                  hitSlop={6}
                                  accessibilityRole="button"
                                  accessibilityLabel={`Hapus balasan dari ${commentAuthorName}`}
                                  style={({ pressed }) => [
                                    styles.commentDeleteButton,
                                    pressed && styles.pressedFade,
                                    isDeletingRoot && styles.disabledFade,
                                  ]}
                                >
                                  <Text style={styles.commentDeleteText}>
                                    {isDeletingRoot ? '…' : '×'}
                                  </Text>
                                </Pressable>
                              ) : null}
                            </View>

                            <FormattedCommentText text={group.cleanContent} />

                            <View style={styles.threadBubbleFooter}>
                              <Pressable
                                onPress={() =>
                                  handleStartReply({
                                    comment: rootComment,
                                    rootParentId: rootComment.id,
                                    cleanContent: group.cleanContent,
                                    isReplyToReply: false,
                                  })
                                }
                                hitSlop={6}
                                accessibilityRole="button"
                                accessibilityLabel={`Balas ${commentAuthorName}`}
                                style={({ pressed }) => [
                                  styles.replyInlineButton,
                                  pressed && styles.pressedFade,
                                ]}
                              >
                                <Ionicons
                                  name="arrow-undo-outline"
                                  size={11}
                                  color={COLORS.inkMuted}
                                />
                                <Text style={styles.replyInlineButtonText}>
                                  Balas
                                </Text>
                              </Pressable>

                              {group.replies.length > 0 ? (
                                <Text style={styles.threadReplyCountHint}>
                                  {group.replies.length} balasan
                                </Text>
                              ) : null}
                            </View>
                          </Pressable>
                        </SwipeableCommentBubble>
                      </View>

                      {group.replies.length > 0 ? (
                        <View style={styles.threadRepliesContainer}>
                          <View style={styles.threadIndentGuide} />
                          <View style={styles.threadRepliesStack}>
                            {group.replies.map((replyNode) => {
                              const replyComment = replyNode.comment;
                              const replyAuthor = resolveSpotProfile(
                                replyComment.profiles
                              );
                              const replyAuthorName =
                                replyAuthor?.username?.trim() || 'Penjelajah';
                              const canDeleteReply =
                                replyComment.user_id === currentUserId ||
                                isLeader;
                              const isDeletingReply =
                                deletingCommentId === replyComment.id;
                              const isReplyingChild =
                                replyingTo?.commentId === replyComment.id;

                              return (
                                <View
                                  key={replyComment.id}
                                  style={styles.threadReplyRow}
                                >
                                  <RetroAvatar
                                    avatarId={replyAuthor?.avatar_url}
                                    username={replyAuthorName}
                                    fallbackColor={
                                      replyAuthor?.avatar_color ||
                                      COLORS.secondary
                                    }
                                    size={24}
                                    rounded={7}
                                  />

                                  <SwipeableCommentBubble
                                    onTriggerReply={() =>
                                      handleStartReply({
                                        comment: replyComment,
                                        rootParentId: group.root.id,
                                        cleanContent: replyNode.cleanContent,
                                        isReplyToReply: true,
                                      })
                                    }
                                  >
                                    <Pressable
                                      onPress={() =>
                                        handleStartReply({
                                          comment: replyComment,
                                          rootParentId: group.root.id,
                                          cleanContent: replyNode.cleanContent,
                                          isReplyToReply: true,
                                        })
                                      }
                                      accessibilityRole="button"
                                      accessibilityLabel={`Balas komentar ${replyAuthorName}`}
                                      style={({ pressed }) => [
                                        styles.threadReplyBubbleCard,
                                        isReplyingChild &&
                                          styles.threadBubbleCardActive,
                                        pressed && styles.pressedFade,
                                      ]}
                                    >
                                      <View style={styles.threadBubbleHeader}>
                                        <View style={styles.threadAuthorLine}>
                                          <Text
                                            style={styles.threadReplyAuthorName}
                                            numberOfLines={1}
                                          >
                                            {replyAuthorName}
                                          </Text>
                                          <Text style={styles.threadTimeText}>
                                            •{' '}
                                            {formatRelativeTime(
                                              replyComment.created_at,
                                              nowMs
                                            )}
                                          </Text>
                                        </View>

                                        {canDeleteReply ? (
                                          <Pressable
                                            onPress={() =>
                                              handleRequestDeleteComment(
                                                replyComment
                                              )
                                            }
                                            disabled={isDeletingReply}
                                            hitSlop={6}
                                            accessibilityRole="button"
                                            accessibilityLabel={`Hapus balasan dari ${replyAuthorName}`}
                                            style={({ pressed }) => [
                                              styles.commentDeleteButton,
                                              pressed && styles.pressedFade,
                                              isDeletingReply &&
                                                styles.disabledFade,
                                            ]}
                                          >
                                            <Text
                                              style={styles.commentDeleteText}
                                            >
                                              {isDeletingReply ? '…' : '×'}
                                            </Text>
                                          </Pressable>
                                        ) : null}
                                      </View>

                                      <FormattedCommentText
                                        text={replyNode.cleanContent}
                                      />

                                      <View style={styles.threadBubbleFooter}>
                                        <Pressable
                                          onPress={() =>
                                            handleStartReply({
                                              comment: replyComment,
                                              rootParentId: group.root.id,
                                              cleanContent:
                                                replyNode.cleanContent,
                                              isReplyToReply: true,
                                            })
                                          }
                                          hitSlop={6}
                                          accessibilityRole="button"
                                          accessibilityLabel={`Balas ${replyAuthorName}`}
                                          style={({ pressed }) => [
                                            styles.replyInlineButton,
                                            pressed && styles.pressedFade,
                                          ]}
                                        >
                                          <Ionicons
                                            name="arrow-undo-outline"
                                            size={11}
                                            color={COLORS.inkMuted}
                                          />
                                          <Text
                                            style={styles.replyInlineButtonText}
                                          >
                                            Balas
                                          </Text>
                                        </Pressable>
                                      </View>
                                    </Pressable>
                                  </SwipeableCommentBubble>
                                </View>
                              );
                            })}
                          </View>
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        </ScrollView>

        {replyingTo ? (
          <View style={styles.replyContextBar}>
            <View style={styles.replyContextTextWrap}>
              <Ionicons
                name="arrow-undo-outline"
                size={13}
                color={COLORS.ink}
              />
              <Text style={styles.replyContextLabel} numberOfLines={1}>
                Membalas @{replyingTo.authorName}:{' '}
                <Text style={styles.replyContextSnippet}>
                  {replyingTo.cleanSnippet}
                </Text>
              </Text>
            </View>
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {});
                setReplyingTo(null);
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Batalkan balas komentar"
              style={({ pressed }) => [
                styles.replyCancelButton,
                pressed && styles.pressedFade,
              ]}
            >
              <Text style={styles.replyCancelText}>✕</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={styles.stickyComposerBar}>
          <RetroAvatar
            avatarId={profile?.avatar_url}
            username={profile?.username?.trim() || 'Kamu'}
            fallbackColor={profile?.avatar_color || COLORS.primary}
            size={32}
            rounded={8}
          />

          <TextInput
            ref={commentInputRef}
            value={commentDraft}
            onChangeText={setCommentDraft}
            placeholder={
              replyingTo
                ? `Balas @${replyingTo.authorName}...`
                : 'Tulis balasan di utas...'
            }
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
        placeName={isCapsuleLocked ? 'Kapsul Waktu Rahasia' : spot.place_name}
        isOwner={isOwner}
        isLockedCapsule={isCapsuleLocked}
        busy={deletingSpot}
        onClose={() => setActionsMenuVisible(false)}
        onSaveToGallery={() => setExportModalVisible(true)}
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
        spot={
          editingSpot && !isCapsuleLocked
            ? {
                ...editingSpot,
                caption: getCleanSpotCaption(editingSpot.caption) || null,
              }
            : null
        }
        saving={savingEdit}
        onClose={() => {
          if (!savingEdit) {
            setEditingSpot(null);
          }
        }}
        onSubmit={handleSaveSpotEdit}
      />

      {!isCapsuleLocked ? (
        <PolaroidExportModal
          visible={exportModalVisible}
          placeName={spot.place_name}
          photoUrl={spot.photo_url}
          areaName={spot.area_name}
          latitude={spot.latitude}
          longitude={spot.longitude}
          category={spot.category}
          caption={cleanCaption}
          authorName={authorName}
          partyName={party?.name}
          formattedDate={polaroidDate}
          customCategories={party?.custom_categories}
          onClose={() => setExportModalVisible(false)}
        />
      ) : null}
    </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screenRoot: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  hiddenStoryRenderHost: {
    position: 'absolute',
    top: 0,
    left: 0,
    zIndex: -10,
  },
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
  backSquareButton: {
    width: 40,
    height: 40,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarTitle: {
    flex: 1,
    textAlign: 'center',
    fontFamily: FONTS.pixelBold,
    fontSize: 13,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  morePillButton: {
    width: 40,
    height: 40,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  morePillIcon: {
    fontFamily: FONTS.pixelBold,
    fontSize: 16,
    lineHeight: 18,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  topBarSpacer: {
    width: 40,
    height: 40,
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
    gap: 2,
  },
  authorNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  authorName: {
    flexShrink: 1,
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
  spotExportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 2,
  },
  sharePolaroidButton: {
    flex: 1,
  },
  studioButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 11,
    height: 40,
    marginBottom: 4,
  },
  mapsIconButton: {
    width: 40,
    height: 40,
    marginBottom: 4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
  },
  studioButtonText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10,
    color: COLORS.ink,
    includeFontPadding: false,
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
  taggedFriendsPill: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    backgroundColor: '#FAF0C8',
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  taggedFriendsText: {
    fontFamily: FONTS.monoBold,
    fontSize: 11.5,
    lineHeight: 16,
    color: COLORS.ink,
  },
  shelfToggleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  shelfToggleButtonActive: {
    backgroundColor: '#FAF0C8',
  },
  shelfToggleText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  shelfToggleSubHint: {
    fontFamily: FONTS.mono,
    fontSize: 10.5,
    color: COLORS.inkMuted,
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
  threadGroupBlock: {
    gap: 8,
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
  swipeableCommentWrap: {
    flex: 1,
    minWidth: 0,
    position: 'relative',
    justifyContent: 'center',
  },
  swipeReplyCue: {
    position: 'absolute',
    left: 6,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#FAF0C8',
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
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
  threadBubbleCardActive: {
    backgroundColor: '#FAF0C8',
  },
  threadRepliesContainer: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingLeft: 14,
    gap: 10,
  },
  threadIndentGuide: {
    width: 2,
    borderRadius: 1,
    backgroundColor: 'rgba(44, 37, 32, 0.2)',
    marginVertical: 2,
  },
  threadRepliesStack: {
    flex: 1,
    minWidth: 0,
    gap: 8,
  },
  threadReplyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  threadReplyBubbleCard: {
    flex: 1,
    minWidth: 0,
    backgroundColor: '#FDF8EA',
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 4,
  },
  threadReplyAuthorName: {
    flexShrink: 1,
    fontFamily: FONTS.monoBold,
    fontSize: 11.5,
    color: COLORS.ink,
  },
  threadBubbleFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
    gap: 8,
  },
  replyInlineButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 1,
  },
  replyInlineButtonText: {
    fontFamily: FONTS.monoBold,
    fontSize: 10.5,
    color: COLORS.inkMuted,
  },
  threadReplyCountHint: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    color: COLORS.inkMuted,
  },
  commentMentionText: {
    fontFamily: FONTS.monoBold,
    color: COLORS.ink,
  },
  replyContextBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 7,
    backgroundColor: '#F3ECE0',
    borderTopWidth: 2,
    borderTopColor: COLORS.ink,
  },
  replyContextTextWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  replyContextLabel: {
    flex: 1,
    fontFamily: FONTS.monoBold,
    fontSize: 11.5,
    color: COLORS.ink,
  },
  replyContextSnippet: {
    fontFamily: FONTS.mono,
    color: COLORS.inkMuted,
  },
  replyCancelButton: {
    width: 24,
    height: 24,
    borderRadius: 6,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  replyCancelText: {
    fontFamily: FONTS.monoBold,
    fontSize: 11.5,
    lineHeight: 14,
    color: COLORS.ink,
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
