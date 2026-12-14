import { getCleanCommentContent } from '@/lib/commentThreading';
import {
  ANDROID_NOTIFICATION_CHANNEL_ID,
  extractTokenFromPushRow,
} from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { formatCapsulePushUnlockLabel, isSpotLocked } from '@/lib/timeCapsule';

const EXPO_PUSH_API_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_PUSH_BATCH_SIZE = 100;

export type PartyNotificationKind = 'spot' | 'comment' | 'reaction';

export interface PartyPushPayloadData {
  type: PartyNotificationKind;
  partyId: string;
  spotId?: string;
  emoji?: string;
  [key: string]: unknown;
}

export interface SendPartyPushNotificationParams {
  partyId: string;
  title: string;
  body: string;
  targetUserIds: string[];
  excludeUserId?: string;
  data?: PartyPushPayloadData;
}

interface ExpoPushTicket {
  status?: string;
  id?: string;
  message?: string;
  details?: Record<string, unknown>;
}

async function fetchTokensForTargetUsers(
  partyId: string,
  targetUserIds: string[],
  excludeUserId?: string
): Promise<string[]> {
  const allowedIds = new Set<string>();
  for (const id of targetUserIds) {
    const trimmed = id?.trim();
    if (trimmed && trimmed !== excludeUserId) {
      allowedIds.add(trimmed);
    }
  }

  if (allowedIds.size === 0) {
    return [];
  }

  const allowedList = Array.from(allowedIds);
  const tokenSet = new Set<string>();

  const { data: rows, error } = await supabase
    .from('push_tokens')
    .select('*')
    .in('user_id', allowedList);

  if (error) {
    console.warn('[push] Gagal query tabel push_tokens:', error);
  }

  if (!error && Array.isArray(rows)) {
    for (const rawRow of rows as Record<string, unknown>[]) {
      const rowUserId =
        typeof rawRow.user_id === 'string' ? rawRow.user_id : null;
      if (rowUserId && !allowedIds.has(rowUserId)) {
        continue;
      }
      const token = extractTokenFromPushRow(rawRow);
      if (token) {
        tokenSet.add(token);
      }
    }
  } else {
    const { data: rpcRows, error: rpcError } = await supabase.rpc(
      'get_party_push_tokens',
      { target_party_id: partyId }
    );

    if (rpcError) {
      console.warn(
        '[push] Fallback RPC get_party_push_tokens gagal:',
        rpcError
      );
    } else if (Array.isArray(rpcRows)) {
      for (const rawRow of rpcRows as Record<string, unknown>[]) {
        const rowUserId =
          typeof rawRow.user_id === 'string' ? rawRow.user_id : null;
        if (!rowUserId || !allowedIds.has(rowUserId)) {
          continue;
        }
        const token = extractTokenFromPushRow(rawRow);
        if (token) {
          tokenSet.add(token);
        }
      }
    }
  }

  const tokens = Array.from(tokenSet);
  if (tokens.length === 0) {
    console.warn(
      '[push] Tidak ada push token valid ditemukan untuk user target:',
      allowedList
    );
  }

  return tokens;
}

async function resolvePartyMemberUserIds(
  partyId: string,
  excludeUserId?: string,
  includeUserIds: string[] = []
): Promise<string[]> {
  const userIdSet = new Set<string>();

  let query = supabase
    .from('party_members')
    .select('user_id')
    .eq('party_id', partyId);

  if (excludeUserId) {
    query = query.neq('user_id', excludeUserId);
  }

  const { data: members, error: membersError } = await query;

  if (membersError) {
    console.warn('[push] Gagal query party_members:', membersError);
  }

  if (Array.isArray(members)) {
    for (const row of members as { user_id?: unknown }[]) {
      if (typeof row.user_id === 'string' && row.user_id.trim().length > 0) {
        userIdSet.add(row.user_id.trim());
      }
    }
  }

  for (const extraId of includeUserIds) {
    if (typeof extraId === 'string' && extraId.trim().length > 0) {
      userIdSet.add(extraId.trim());
    }
  }

  if (excludeUserId) {
    userIdSet.delete(excludeUserId);
  }

  return Array.from(userIdSet);
}

function inspectExpoPushResponse(
  httpStatus: number,
  ok: boolean,
  payloadJson: unknown
): void {
  const parsed =
    payloadJson && typeof payloadJson === 'object'
      ? (payloadJson as { data?: unknown; errors?: unknown })
      : null;

  if (!ok || parsed?.errors) {
    console.warn('[push] Expo Push API gagal:', {
      status: httpStatus,
      errors: parsed?.errors ?? parsed,
    });
  }

  const tickets: ExpoPushTicket[] = Array.isArray(parsed?.data)
    ? (parsed.data as ExpoPushTicket[])
    : parsed?.data && typeof parsed.data === 'object'
      ? [parsed.data as ExpoPushTicket]
      : [];

  for (const ticket of tickets) {
    if (ticket.status === 'error') {
      console.warn('[push] Expo Push ticket error:', {
        message: ticket.message,
        details: ticket.details,
      });
    }
  }
}

/**
 * Fetches push tokens from `push_tokens` for the target user IDs (excluding sender),
 * delivers high-priority Expo Push notifications on Android channel 'default', and
 * inspects Expo Push response tickets for delivery errors.
 */
export async function sendPartyPushNotification({
  partyId,
  title,
  body,
  targetUserIds,
  excludeUserId,
  data,
}: SendPartyPushNotificationParams): Promise<void> {
  const cleanTitle = title.trim();
  const cleanBody = body.trim();
  if (!partyId || !cleanTitle || !cleanBody || targetUserIds.length === 0) {
    return;
  }

  try {
    const tokens = await fetchTokensForTargetUsers(
      partyId,
      targetUserIds,
      excludeUserId
    );
    if (tokens.length === 0) {
      return;
    }

    for (let i = 0; i < tokens.length; i += EXPO_PUSH_BATCH_SIZE) {
      const messages = tokens.slice(i, i + EXPO_PUSH_BATCH_SIZE).map((to) => ({
        to,
        title: cleanTitle,
        body: cleanBody,
        sound: 'default',
        channelId: ANDROID_NOTIFICATION_CHANNEL_ID,
        priority: 'high',
        data: data ?? { spotId: undefined, partyId },
      }));

      const response = await fetch(EXPO_PUSH_API_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(messages),
      });

      const responseJson: unknown = await response.json().catch(() => null);
      inspectExpoPushResponse(response.status, response.ok, responseJson);
    }
  } catch (error) {
    console.warn('[push] Gagal mengirim push notification:', error);
  }
}

export async function sendNewSpotPushNotification({
  partyId,
  partyName,
  spotId,
  spotTitle,
  unlockAt,
  taggedUserIds,
  actorUserId,
  actorName,
}: {
  partyId: string;
  partyName?: string | null;
  spotId?: string;
  spotTitle: string;
  unlockAt?: string | null;
  taggedUserIds?: string[];
  actorUserId: string;
  actorName?: string | null;
}): Promise<void> {
  const safeActor = actorName?.trim() || 'Teman party';
  const safeSpotTitle = spotTitle.trim() || 'Tempat baru';
  const safeTitle = partyName?.trim() || 'Aktivitas Party Jejak';
  const isLockedCapsule = Boolean(unlockAt && isSpotLocked(unlockAt));

  const taggedTargets = Array.from(
    new Set(
      (taggedUserIds ?? []).filter(
        (id) => typeof id === 'string' && id.trim().length > 0 && id !== actorUserId
      )
    )
  );
  const taggedSet = new Set(taggedTargets);

  const memberUserIds = await resolvePartyMemberUserIds(partyId, actorUserId);
  const untaggedTargets = memberUserIds.filter((id) => !taggedSet.has(id));

  const tasks: Promise<void>[] = [];

  if (taggedTargets.length > 0) {
    const taggedBody =
      isLockedCapsule && unlockAt
        ? `${safeActor} menandai kamu di Kapsul Waktu baru! Akan terbuka pada ${formatCapsulePushUnlockLabel(unlockAt)}`
        : `${safeActor} menandai kamu di foto ${safeSpotTitle}!`;

    tasks.push(
      sendPartyPushNotification({
        partyId,
        title: safeTitle,
        body: taggedBody,
        targetUserIds: taggedTargets,
        excludeUserId: actorUserId,
        data: {
          type: 'spot',
          partyId,
          spotId,
        },
      })
    );
  }

  if (untaggedTargets.length > 0) {
    const messageBody =
      isLockedCapsule && unlockAt
        ? `${safeActor} mengunci Kapsul Waktu baru! Akan terbuka pada ${formatCapsulePushUnlockLabel(unlockAt)}`
        : `${safeActor} membagikan jejak baru: ${safeSpotTitle}`;

    tasks.push(
      sendPartyPushNotification({
        partyId,
        title: safeTitle,
        body: messageBody,
        targetUserIds: untaggedTargets,
        excludeUserId: actorUserId,
        data: {
          type: 'spot',
          partyId,
          spotId,
        },
      })
    );
  }

  if (tasks.length > 0) {
    await Promise.all(tasks);
  }
}

export async function sendSpotCommentPushNotification({
  partyId,
  partyName,
  spotId,
  spotOwnerId,
  spotTitle,
  actorUserId,
  actorName,
  commentText,
  replyToUserId,
}: {
  partyId: string;
  partyName?: string | null;
  spotId: string;
  spotOwnerId?: string | null;
  spotTitle: string;
  actorUserId: string;
  actorName?: string | null;
  commentText: string;
  replyToUserId?: string | null;
  replyToAuthorName?: string | null;
}): Promise<void> {
  const cleanReplyUserId =
    replyToUserId && replyToUserId !== actorUserId ? replyToUserId : null;
  const extraTargetIds = [
    ...(spotOwnerId ? [spotOwnerId] : []),
    ...(cleanReplyUserId ? [cleanReplyUserId] : []),
  ];
  const targetUserIds = await resolvePartyMemberUserIds(
    partyId,
    actorUserId,
    extraTargetIds
  );
  if (targetUserIds.length === 0) return;

  const safeActor = actorName?.trim() || 'Teman party';
  const safeSpotTitle = spotTitle.trim() || 'Spot Jejak';
  const safeComment = getCleanCommentContent(commentText) || '...';
  const cleanTitle = partyName?.trim() || 'Aktivitas Party Jejak';

  const deliveryTasks: Promise<void>[] = [];

  if (cleanReplyUserId && targetUserIds.includes(cleanReplyUserId)) {
    deliveryTasks.push(
      sendPartyPushNotification({
        partyId,
        title: cleanTitle,
        body: `${safeActor} membalas komentarmu di ${safeSpotTitle}: "${safeComment}"`,
        targetUserIds: [cleanReplyUserId],
        excludeUserId: actorUserId,
        data: {
          type: 'comment',
          partyId,
          spotId,
        },
      })
    );
  }

  const generalTargetUserIds = cleanReplyUserId
    ? targetUserIds.filter((id) => id !== cleanReplyUserId)
    : targetUserIds;

  if (generalTargetUserIds.length > 0) {
    deliveryTasks.push(
      sendPartyPushNotification({
        partyId,
        title: cleanTitle,
        body: `${safeActor} mengomentari spot ${safeSpotTitle}: ${safeComment}`,
        targetUserIds: generalTargetUserIds,
        excludeUserId: actorUserId,
        data: {
          type: 'comment',
          partyId,
          spotId,
        },
      })
    );
  }

  if (deliveryTasks.length > 0) {
    await Promise.all(deliveryTasks);
  }
}

export async function sendSpotReactionPushNotification({
  partyId,
  partyName,
  spotId,
  spotOwnerId,
  spotTitle,
  actorUserId,
  actorName,
  emoji,
}: {
  partyId: string;
  partyName?: string | null;
  spotId: string;
  spotOwnerId: string;
  spotTitle: string;
  actorUserId: string;
  actorName?: string | null;
  emoji: string;
}): Promise<void> {
  if (!spotOwnerId || spotOwnerId === actorUserId) {
    return;
  }

  const safeActor = actorName?.trim() || 'Teman party';
  const safeSpotTitle = spotTitle.trim() || 'Spot Jejak';

  await sendPartyPushNotification({
    partyId,
    title: partyName?.trim() || 'Aktivitas Party Jejak',
    body: `${safeActor} bereaksi ${emoji} pada spot ${safeSpotTitle}`,
    targetUserIds: [spotOwnerId],
    excludeUserId: actorUserId,
    data: {
      type: 'reaction',
      partyId,
      spotId,
      emoji,
    },
  });
}
