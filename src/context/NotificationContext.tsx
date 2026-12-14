import * as Haptics from 'expo-haptics';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, type AppStateStatus, Platform } from 'react-native';

import { useAuth } from '@/context/AuthContext';
import {
  getCleanCommentContent,
  isMissingParentIdColumnError,
  resolveCommentParentId,
} from '@/lib/commentThreading';
import { scheduleLocalPartyNotificationFallback } from '@/lib/notifications';
import {
  createUniqueRealtimeChannel,
  releaseRealtimeChannel,
  supabase,
} from '@/lib/supabase';
import {
  formatCapsulePushUnlockLabel,
  isMissingUnlockAtColumnError,
  isSpotLocked,
  resolveSpotUnlockAt,
} from '@/lib/timeCapsule';

const MAX_IN_APP_NOTIFICATIONS_PER_PARTY = 20;
const BANNER_AUTO_HIDE_MS = 4000;
const REALTIME_RECONNECT_DELAY_MS = 3000;

export type InAppPartyNotificationType = 'spot' | 'comment' | 'reaction';

export interface InAppPartyNotification {
  id: string;
  userId: string;
  partyId: string;
  spotId: string;
  type: InAppPartyNotificationType;
  title: string;
  message: string;
  actorName: string;
  emoji?: string;
  createdAt: string;
  read: boolean;
}

interface SpotSummary {
  id: string;
  partyId: string;
  placeName: string;
  ownerId: string;
  unlockAt?: string | null;
}

function getVisibleSummaryPlaceName(summary: SpotSummary): string {
  return isSpotLocked(summary.unlockAt)
    ? 'Kapsul Waktu Rahasia'
    : summary.placeName;
}

function formatSpotActivityMessage(
  actorName: string,
  spotTitle: string,
  unlockAt: string | null
): string {
  if (unlockAt && isSpotLocked(unlockAt)) {
    return `${actorName} mengunci Kapsul Waktu baru! Akan terbuka pada ${formatCapsulePushUnlockLabel(unlockAt)}`;
  }
  return `${actorName} membagikan jejak baru: ${spotTitle}`;
}

export interface NotificationContextValue {
  notifications: InAppPartyNotification[];
  unreadCount: number;
  activeBanner: InAppPartyNotification | null;
  dismissBanner: () => void;
  markAsRead: (notificationId: string) => void;
  markAllAsRead: () => void;
}

const NotificationContext = createContext<NotificationContextValue | undefined>(
  undefined
);

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { session, user, party, partyMembers } = useAuth();
  const activeUserId = user?.id ?? null;
  const activePartyId = party?.id ?? null;
  const activePartyName = party?.name ?? 'Aktivitas Party Jejak';
  const accessToken = session?.access_token ?? null;

  const [allNotifications, setAllNotifications] = useState<
    InAppPartyNotification[]
  >([]);
  const [activeBanner, setActiveBanner] =
    useState<InAppPartyNotification | null>(null);
  const [reconnectTick, setReconnectTick] = useState(0);

  const partyMembersRef = useRef(partyMembers);
  const partyNameRef = useRef(activePartyName);
  const spotSummaryMapRef = useRef<Map<string, SpotSummary>>(new Map());
  const actorNameCacheRef = useRef<Map<string, string>>(new Map());
  const commentOwnerMapRef = useRef<Map<string, string>>(new Map());
  const seenNotificationIdsRef = useRef<Set<string>>(new Set());
  const knownReactionIdsRef = useRef<Set<string>>(new Set());
  const reactionsSeededPartyIdRef = useRef<string | null>(null);
  const watermarkIsoRef = useRef<string>(new Date().toISOString());
  const activeSessionKeyRef = useRef<string | null>(null);
  const prevUserIdRef = useRef<string | null>(null);
  const channelSubscribedRef = useRef(false);
  const needsCatchUpRef = useRef(false);
  const appStateRef = useRef<AppStateStatus>(
    (AppState.currentState as AppStateStatus | null | undefined) ?? 'active'
  );
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    partyMembersRef.current = partyMembers;
    for (const member of partyMembers) {
      const username = member.profile?.username?.trim();
      if (username) {
        actorNameCacheRef.current.set(member.user_id, username);
      }
    }
  }, [partyMembers]);

  useEffect(() => {
    partyNameRef.current = activePartyName;
  }, [activePartyName]);

  useEffect(() => {
    if (accessToken) {
      void supabase.realtime.setAuth(accessToken);
    }
  }, [accessToken]);

  const clearBannerTimer = useCallback(() => {
    if (bannerTimerRef.current) {
      clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = null;
    }
  }, []);

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const dismissBanner = useCallback(() => {
    clearBannerTimer();
    setActiveBanner(null);
  }, [clearBannerTimer]);

  useEffect(() => {
    clearBannerTimer();
    clearReconnectTimer();
    const prevUserId = prevUserIdRef.current;
    prevUserIdRef.current = activeUserId;
    activeSessionKeyRef.current =
      activeUserId && activePartyId ? `${activeUserId}:${activePartyId}` : null;
    channelSubscribedRef.current = false;
    needsCatchUpRef.current = false;
    watermarkIsoRef.current = new Date().toISOString();
    knownReactionIdsRef.current.clear();
    reactionsSeededPartyIdRef.current = null;
    if (!activeUserId || prevUserId !== activeUserId) {
      spotSummaryMapRef.current.clear();
      actorNameCacheRef.current.clear();
      commentOwnerMapRef.current.clear();
      seenNotificationIdsRef.current.clear();
    }
  }, [activeUserId, activePartyId, clearBannerTimer, clearReconnectTimer]);

  useEffect(
    () => () => {
      clearBannerTimer();
      clearReconnectTimer();
    },
    [clearBannerTimer, clearReconnectTimer]
  );

  const resolveActorName = useCallback(async (actorId?: string | null) => {
    const cleanId = actorId?.trim();
    if (!cleanId) return 'Teman party';

    const fromMember = partyMembersRef.current
      .find((member) => member.user_id === cleanId)
      ?.profile?.username?.trim();
    if (fromMember) {
      actorNameCacheRef.current.set(cleanId, fromMember);
      return fromMember;
    }

    const fromCache = actorNameCacheRef.current.get(cleanId);
    if (fromCache) {
      return fromCache;
    }

    try {
      const { data } = await supabase
        .from('profiles')
        .select('username')
        .eq('id', cleanId)
        .maybeSingle();

      const fetchedName =
        typeof data?.username === 'string' && data.username.trim().length > 0
          ? data.username.trim()
          : 'Teman party';
      actorNameCacheRef.current.set(cleanId, fetchedName);
      return fetchedName;
    } catch {
      return 'Teman party';
    }
  }, []);

  const resolveSpotSummary = useCallback(
    async (
      spotId: string,
      expectedPartyId: string
    ): Promise<SpotSummary | null> => {
      const cached = spotSummaryMapRef.current.get(spotId);
      if (cached) {
        return cached.partyId === expectedPartyId ? cached : null;
      }

      try {
        let { data, error } = await supabase
          .from('spots')
          .select('id, party_id, place_name, user_id, caption, unlock_at')
          .eq('id', spotId)
          .maybeSingle();

        if (error && isMissingUnlockAtColumnError(error)) {
          const fallback = await supabase
            .from('spots')
            .select('id, party_id, place_name, user_id, caption')
            .eq('id', spotId)
            .maybeSingle();
          data = fallback.data
            ? ({ ...fallback.data, unlock_at: null } as unknown as typeof data)
            : null;
          error = fallback.error;
        }

        if (error || !data?.id || typeof data.party_id !== 'string') {
          return null;
        }

        const summary: SpotSummary = {
          id: data.id,
          partyId: data.party_id,
          placeName:
            typeof data.place_name === 'string' &&
            data.place_name.trim().length > 0
              ? data.place_name.trim()
              : 'Spot Jejak',
          ownerId: typeof data.user_id === 'string' ? data.user_id : '',
          unlockAt: resolveSpotUnlockAt({
            unlock_at: data.unlock_at,
            caption: data.caption,
          }),
        };
        spotSummaryMapRef.current.set(summary.id, summary);
        return summary.partyId === expectedPartyId ? summary : null;
      } catch {
        return null;
      }
    },
    []
  );

  const resolveParentCommentOwnerId = useCallback(
    async (parentId: string | null): Promise<string | null> => {
      if (!parentId) return null;
      const cachedOwner = commentOwnerMapRef.current.get(parentId);
      if (cachedOwner) return cachedOwner;

      try {
        const { data } = await supabase
          .from('spot_comments')
          .select('user_id')
          .eq('id', parentId)
          .maybeSingle();
        const ownerId =
          typeof data?.user_id === 'string' ? data.user_id : null;
        if (ownerId) {
          commentOwnerMapRef.current.set(parentId, ownerId);
        }
        return ownerId;
      } catch {
        return null;
      }
    },
    []
  );

  const pushNotificationItem = useCallback(
    (nextItem: InAppPartyNotification) => {
      if (seenNotificationIdsRef.current.has(nextItem.id)) {
        return;
      }
      seenNotificationIdsRef.current.add(nextItem.id);

      setAllNotifications((prev) => {
        const currentPartyList = [
          nextItem,
          ...prev.filter(
            (item) =>
              item.userId === nextItem.userId &&
              item.partyId === nextItem.partyId &&
              item.id !== nextItem.id
          ),
        ].slice(0, MAX_IN_APP_NOTIFICATIONS_PER_PARTY);
        const otherParties = prev.filter(
          (item) =>
            item.userId === nextItem.userId && item.partyId !== nextItem.partyId
        );
        return [...currentPartyList, ...otherParties];
      });

      clearBannerTimer();
      setActiveBanner(nextItem);
      bannerTimerRef.current = setTimeout(() => {
        setActiveBanner((current) =>
          current?.id === nextItem.id ? null : current
        );
      }, BANNER_AUTO_HIDE_MS);

      if (appStateRef.current === 'active') {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
          () => {}
        );
      } else {
        void scheduleLocalPartyNotificationFallback({
          title: nextItem.title,
          body: nextItem.message,
          data: {
            type: nextItem.type,
            partyId: nextItem.partyId,
            spotId: nextItem.spotId,
            emoji: nextItem.emoji,
          },
        });
      }
    },
    [clearBannerTimer]
  );

  const catchUpMissedActivity = useCallback(
    async (targetPartyId: string, targetUserId: string) => {
      const sessionKey = `${targetUserId}:${targetPartyId}`;
      if (activeSessionKeyRef.current !== sessionKey) return;

      const sinceIso = watermarkIsoRef.current;
      const nextWatermark = new Date().toISOString();

      try {
        let { data: recentSpots, error: recentSpotsError } = await supabase
          .from('spots')
          .select(
            'id, party_id, user_id, place_name, caption, unlock_at, created_at'
          )
          .eq('party_id', targetPartyId)
          .gt('created_at', sinceIso)
          .order('created_at', { ascending: true });

        if (
          recentSpotsError &&
          isMissingUnlockAtColumnError(recentSpotsError)
        ) {
          const fallback = await supabase
            .from('spots')
            .select('id, party_id, user_id, place_name, caption, created_at')
            .eq('party_id', targetPartyId)
            .gt('created_at', sinceIso)
            .order('created_at', { ascending: true });
          recentSpots = (fallback.data ?? []).map((row) => ({
            ...row,
            unlock_at: null,
          })) as unknown as typeof recentSpots;
        }

        if (activeSessionKeyRef.current !== sessionKey) return;

        if (Array.isArray(recentSpots)) {
          for (const row of recentSpots) {
            if (!row?.id || typeof row.id !== 'string') continue;
            const spotTitle = row.place_name?.trim() || 'Tempat baru';
            const unlockAt = resolveSpotUnlockAt({
              unlock_at: row.unlock_at,
              caption: row.caption,
            });
            spotSummaryMapRef.current.set(row.id, {
              id: row.id,
              partyId: row.party_id ?? targetPartyId,
              placeName: spotTitle,
              ownerId: row.user_id ?? '',
              unlockAt,
            });

            if (row.user_id === targetUserId) continue;
            const actorName = await resolveActorName(row.user_id);
            if (activeSessionKeyRef.current !== sessionKey) return;
            pushNotificationItem({
              id: `spot-${row.id}`,
              userId: targetUserId,
              partyId: targetPartyId,
              spotId: row.id,
              type: 'spot',
              title: partyNameRef.current || 'Jejak Baru',
              actorName,
              message: formatSpotActivityMessage(actorName, spotTitle, unlockAt),
              createdAt: row.created_at || new Date().toISOString(),
              read: false,
            });
          }
        }

        const partySpotIds = Array.from(spotSummaryMapRef.current.values())
          .filter((item) => item.partyId === targetPartyId)
          .map((item) => item.id);

        if (partySpotIds.length > 0) {
          type CatchUpCommentRow = {
            id?: string;
            spot_id?: string;
            user_id?: string;
            parent_id?: string | null;
            content?: string;
            created_at?: string;
          };

          let recentComments: CatchUpCommentRow[] | null = null;
          const withParentRes = await supabase
            .from('spot_comments')
            .select('id, spot_id, user_id, parent_id, content, created_at')
            .in('spot_id', partySpotIds)
            .gt('created_at', sinceIso)
            .order('created_at', { ascending: true });

          if (
            withParentRes.error &&
            isMissingParentIdColumnError(withParentRes.error)
          ) {
            const legacyRes = await supabase
              .from('spot_comments')
              .select('id, spot_id, user_id, content, created_at')
              .in('spot_id', partySpotIds)
              .gt('created_at', sinceIso)
              .order('created_at', { ascending: true });
            recentComments =
              (legacyRes.data as unknown as CatchUpCommentRow[] | null) ?? null;
          } else {
            recentComments =
              (withParentRes.data as unknown as CatchUpCommentRow[] | null) ??
              null;
          }

          if (activeSessionKeyRef.current !== sessionKey) return;

          if (Array.isArray(recentComments)) {
            for (const row of recentComments) {
              if (row?.id && row.user_id) {
                commentOwnerMapRef.current.set(row.id, row.user_id);
              }
            }

            for (const row of recentComments) {
              if (!row?.id || !row.spot_id || row.user_id === targetUserId) {
                continue;
              }
              const summary = await resolveSpotSummary(
                row.spot_id,
                targetPartyId
              );
              if (!summary) continue;
              const actorName = await resolveActorName(row.user_id);
              if (activeSessionKeyRef.current !== sessionKey) return;

              const parentId = resolveCommentParentId({
                parent_id: row.parent_id ?? null,
                content: row.content ?? null,
              });
              const parentOwnerId = parentId
                ? await resolveParentCommentOwnerId(parentId)
                : null;
              if (activeSessionKeyRef.current !== sessionKey) return;

              const commentText = getCleanCommentContent(row.content) || '...';
              const visiblePlace = getVisibleSummaryPlaceName(summary);
              const isReplyToMe = Boolean(
                parentOwnerId && parentOwnerId === targetUserId
              );
              pushNotificationItem({
                id: `comment-${row.id}`,
                userId: targetUserId,
                partyId: targetPartyId,
                spotId: summary.id,
                type: 'comment',
                title: partyNameRef.current || 'Komentar Baru',
                actorName,
                message: isReplyToMe
                  ? `${actorName} membalas komentarmu di ${visiblePlace}: "${commentText}"`
                  : `${actorName} mengomentari spot ${visiblePlace}: ${commentText}`,
                createdAt: row.created_at || new Date().toISOString(),
                read: false,
              });
            }
          }

          if (reactionsSeededPartyIdRef.current === targetPartyId) {
            const { data: reactionRows } = await supabase
              .from('spot_reactions')
              .select('id, spot_id, user_id, emoji')
              .in('spot_id', partySpotIds);

            if (activeSessionKeyRef.current !== sessionKey) return;

            if (Array.isArray(reactionRows)) {
              for (const row of reactionRows) {
                if (typeof row?.id !== 'string' || !row.spot_id) continue;
                if (knownReactionIdsRef.current.has(row.id)) continue;
                knownReactionIdsRef.current.add(row.id);

                if (row.user_id === targetUserId) continue;
                const summary = await resolveSpotSummary(
                  row.spot_id,
                  targetPartyId
                );
                if (!summary) continue;
                const actorName = await resolveActorName(row.user_id);
                if (activeSessionKeyRef.current !== sessionKey) return;
                const emoji = row.emoji?.trim() || '✨';
                pushNotificationItem({
                  id: `reaction-${row.id}`,
                  userId: targetUserId,
                  partyId: targetPartyId,
                  spotId: summary.id,
                  type: 'reaction',
                  title: partyNameRef.current || 'Reaksi Baru',
                  actorName,
                  emoji,
                  message: `${actorName} bereaksi ${emoji} pada spot ${getVisibleSummaryPlaceName(summary)}`,
                  createdAt: new Date().toISOString(),
                  read: false,
                });
              }
            }
          }
        }

        if (activeSessionKeyRef.current === sessionKey) {
          watermarkIsoRef.current = nextWatermark;
        }
      } catch (error) {
        console.warn('[realtime-notif] Gagal sinkronisasi catch-up:', error);
      }
    },
    [
      pushNotificationItem,
      resolveActorName,
      resolveParentCommentOwnerId,
      resolveSpotSummary,
    ]
  );

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const subscription = AppState.addEventListener('change', (nextState) => {
      const previousState = appStateRef.current;
      appStateRef.current = nextState;

      if (
        previousState !== 'active' &&
        nextState === 'active' &&
        activeUserId &&
        activePartyId
      ) {
        if (accessToken) {
          void supabase.realtime.setAuth(accessToken);
        }
        if (!channelSubscribedRef.current) {
          needsCatchUpRef.current = true;
          setReconnectTick((prev) => prev + 1);
        } else {
          void catchUpMissedActivity(activePartyId, activeUserId);
        }
      }
    });
    return () => {
      subscription.remove();
    };
  }, [accessToken, activePartyId, activeUserId, catchUpMissedActivity]);

  useEffect(() => {
    if (!activePartyId || !activeUserId) {
      return;
    }

    let isActive = true;
    channelSubscribedRef.current = false;

    if (accessToken) {
      void supabase.realtime.setAuth(accessToken);
    }

    void (async () => {
      let { data, error } = await supabase
        .from('spots')
        .select(
          'id, party_id, place_name, user_id, caption, unlock_at, spot_reactions(id)'
        )
        .eq('party_id', activePartyId);

      if (error && isMissingUnlockAtColumnError(error)) {
        const fallback = await supabase
          .from('spots')
          .select(
            'id, party_id, place_name, user_id, caption, spot_reactions(id)'
          )
          .eq('party_id', activePartyId);
        data = (fallback.data ?? []).map((row) => ({
          ...row,
          unlock_at: null,
        })) as unknown as typeof data;
      }

      if (!isActive || !Array.isArray(data)) return;
      for (const row of data) {
        if (typeof row.id === 'string' && typeof row.party_id === 'string') {
          spotSummaryMapRef.current.set(row.id, {
            id: row.id,
            partyId: row.party_id,
            placeName:
              typeof row.place_name === 'string' &&
              row.place_name.trim().length > 0
                ? row.place_name.trim()
                : 'Spot Jejak',
            ownerId: typeof row.user_id === 'string' ? row.user_id : '',
            unlockAt: resolveSpotUnlockAt({
              unlock_at: row.unlock_at,
              caption: row.caption,
            }),
          });

          if (Array.isArray(row.spot_reactions)) {
            for (const r of row.spot_reactions as { id?: unknown }[]) {
              if (typeof r?.id === 'string') {
                knownReactionIdsRef.current.add(r.id);
              }
            }
          }
        }
      }
      reactionsSeededPartyIdRef.current = activePartyId;
    })();

    if (needsCatchUpRef.current) {
      needsCatchUpRef.current = false;
      void catchUpMissedActivity(activePartyId, activeUserId);
    }

    const channel = createUniqueRealtimeChannel(
      `global-party-notifs-${activePartyId}-${activeUserId}`
    )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'spots',
          filter: `party_id=eq.${activePartyId}`,
        },
        (payload) => {
          if (!isActive) return;

          const newSpot = payload.new as {
            id?: string;
            party_id?: string;
            user_id?: string;
            place_name?: string;
            caption?: string | null;
            unlock_at?: string | null;
            created_at?: string;
          } | null;

          if (!newSpot?.id) return;

          const spotTitle = newSpot.place_name?.trim() || 'Tempat baru';
          const unlockAt = resolveSpotUnlockAt({
            unlock_at: newSpot.unlock_at,
            caption: newSpot.caption,
          });
          spotSummaryMapRef.current.set(newSpot.id, {
            id: newSpot.id,
            partyId: newSpot.party_id ?? activePartyId,
            placeName: spotTitle,
            ownerId: newSpot.user_id ?? '',
            unlockAt,
          });

          if (newSpot.user_id === activeUserId) {
            return;
          }

          const newSpotId = newSpot.id;
          void (async () => {
            const actorName = await resolveActorName(newSpot.user_id);
            if (!isActive) return;

            pushNotificationItem({
              id: `spot-${newSpotId}`,
              userId: activeUserId,
              partyId: activePartyId,
              spotId: newSpotId,
              type: 'spot',
              title: partyNameRef.current || 'Jejak Baru',
              actorName,
              message: formatSpotActivityMessage(actorName, spotTitle, unlockAt),
              createdAt: newSpot.created_at || new Date().toISOString(),
              read: false,
            });
          })();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'spot_comments',
        },
        (payload) => {
          if (!isActive) return;

          const newComment = payload.new as {
            id?: string;
            spot_id?: string;
            user_id?: string;
            parent_id?: string | null;
            content?: string;
            created_at?: string;
          } | null;

          if (newComment?.id && newComment.user_id) {
            commentOwnerMapRef.current.set(newComment.id, newComment.user_id);
          }

          if (
            !newComment?.id ||
            !newComment.spot_id ||
            newComment.user_id === activeUserId
          ) {
            return;
          }

          const commentId = newComment.id;
          const commentSpotId = newComment.spot_id;
          const parentId = resolveCommentParentId({
            parent_id: newComment.parent_id ?? null,
            content: newComment.content ?? null,
          });
          void (async () => {
            const [spotSummary, actorName, parentOwnerId] = await Promise.all([
              resolveSpotSummary(commentSpotId, activePartyId),
              resolveActorName(newComment.user_id),
              parentId
                ? resolveParentCommentOwnerId(parentId)
                : Promise.resolve(null),
            ]);

            if (!isActive || !spotSummary) {
              return;
            }

            const commentText =
              getCleanCommentContent(newComment.content) || '...';
            const visiblePlace = getVisibleSummaryPlaceName(spotSummary);
            const isReplyToMe = Boolean(
              parentOwnerId && parentOwnerId === activeUserId
            );
            pushNotificationItem({
              id: `comment-${commentId}`,
              userId: activeUserId,
              partyId: activePartyId,
              spotId: spotSummary.id,
              type: 'comment',
              title: partyNameRef.current || 'Komentar Baru',
              actorName,
              message: isReplyToMe
                ? `${actorName} membalas komentarmu di ${visiblePlace}: "${commentText}"`
                : `${actorName} mengomentari spot ${visiblePlace}: ${commentText}`,
              createdAt: newComment.created_at || new Date().toISOString(),
              read: false,
            });
          })();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'spot_reactions',
        },
        (payload) => {
          if (!isActive) return;

          const newReaction = payload.new as {
            id?: string;
            spot_id?: string;
            user_id?: string;
            emoji?: string;
            created_at?: string;
          } | null;

          if (!newReaction?.id) return;
          knownReactionIdsRef.current.add(newReaction.id);

          if (!newReaction.spot_id || newReaction.user_id === activeUserId) {
            return;
          }

          const reactionId = newReaction.id;
          const reactionSpotId = newReaction.spot_id;
          void (async () => {
            const [spotSummary, actorName] = await Promise.all([
              resolveSpotSummary(reactionSpotId, activePartyId),
              resolveActorName(newReaction.user_id),
            ]);

            if (!isActive || !spotSummary) {
              return;
            }

            const emoji = newReaction.emoji?.trim() || '✨';
            pushNotificationItem({
              id: `reaction-${reactionId}`,
              userId: activeUserId,
              partyId: activePartyId,
              spotId: spotSummary.id,
              type: 'reaction',
              title: partyNameRef.current || 'Reaksi Baru',
              actorName,
              emoji,
              message: `${actorName} bereaksi ${emoji} pada spot ${getVisibleSummaryPlaceName(spotSummary)}`,
              createdAt: newReaction.created_at || new Date().toISOString(),
              read: false,
            });
          })();
        }
      )
      .subscribe((status, err) => {
        if (!isActive) return;

        if (status === 'SUBSCRIBED') {
          channelSubscribedRef.current = true;
          return;
        }

        channelSubscribedRef.current = false;
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn('[realtime-notif] Channel bermasalah:', status, err);
          clearReconnectTimer();
          reconnectTimerRef.current = setTimeout(() => {
            if (isActive && appStateRef.current === 'active') {
              needsCatchUpRef.current = true;
              setReconnectTick((prev) => prev + 1);
            }
          }, REALTIME_RECONNECT_DELAY_MS);
        }
      });

    return () => {
      isActive = false;
      channelSubscribedRef.current = false;
      clearReconnectTimer();
      releaseRealtimeChannel(channel);
    };
  }, [
    accessToken,
    activePartyId,
    activeUserId,
    catchUpMissedActivity,
    clearReconnectTimer,
    pushNotificationItem,
    reconnectTick,
    resolveActorName,
    resolveParentCommentOwnerId,
    resolveSpotSummary,
  ]);

  const notifications = useMemo(
    () =>
      activeUserId && activePartyId
        ? allNotifications.filter(
            (item) =>
              item.userId === activeUserId && item.partyId === activePartyId
          )
        : [],
    [allNotifications, activeUserId, activePartyId]
  );

  const visibleBanner = useMemo(
    () =>
      activeUserId &&
      activePartyId &&
      activeBanner &&
      activeBanner.userId === activeUserId &&
      activeBanner.partyId === activePartyId
        ? activeBanner
        : null,
    [activeBanner, activePartyId, activeUserId]
  );

  const unreadCount = useMemo(
    () => notifications.filter((item) => !item.read).length,
    [notifications]
  );

  const markAsRead = useCallback((notificationId: string) => {
    setAllNotifications((prev) =>
      prev.map((item) =>
        item.id === notificationId && !item.read ? { ...item, read: true } : item
      )
    );
  }, []);

  const markAllAsRead = useCallback(() => {
    if (!activeUserId || !activePartyId) return;
    setAllNotifications((prev) =>
      prev.map((item) =>
        item.userId === activeUserId &&
        item.partyId === activePartyId &&
        !item.read
          ? { ...item, read: true }
          : item
      )
    );
  }, [activePartyId, activeUserId]);

  const value = useMemo<NotificationContextValue>(
    () => ({
      notifications,
      unreadCount,
      activeBanner: visibleBanner,
      dismissBanner,
      markAsRead,
      markAllAsRead,
    }),
    [
      notifications,
      unreadCount,
      visibleBanner,
      dismissBanner,
      markAsRead,
      markAllAsRead,
    ]
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error(
      'useNotifications must be used inside a NotificationProvider'
    );
  }
  return ctx;
}
