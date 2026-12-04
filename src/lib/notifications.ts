import Constants from 'expo-constants';
import * as Device from 'expo-device';
import {
  AndroidImportance,
  getExpoPushTokenAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from 'expo-notifications';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';
const ANDROID_CHANNEL_ID = 'default';

if (Platform.OS !== 'web') {
  setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

export interface SendCalmPartyNotificationParams {
  partyId: string;
  title: string;
  body: string;
  targetUserId?: string;
  excludeUserId?: string;
}

/**
 * Registers the device Expo push token for the signed-in user in
 * `public.push_tokens` without crashing emulators or Play-Services-free devices.
 */
export async function registerPushTokenForUser(
  userId: string
): Promise<string | null> {
  if (!userId || Platform.OS === 'web' || !Device.isDevice) {
    return null;
  }

  try {
    if (Platform.OS === 'android') {
      await setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
        name: 'Kabar Party Jejak',
        importance: AndroidImportance.DEFAULT,
        vibrationPattern: [0, 180],
        lightColor: '#E06D53',
      });
    }

    const existingPermission = await getPermissionsAsync();
    let finalStatus = existingPermission.status;

    if (finalStatus !== 'granted') {
      const requested = await requestPermissionsAsync();
      finalStatus = requested.status;
    }

    if (finalStatus !== 'granted') {
      return null;
    }

    const easProjectId =
      Constants.expoConfig?.extra?.eas?.projectId ??
      Constants.easConfig?.projectId;

    const tokenResponse = await getExpoPushTokenAsync(
      typeof easProjectId === 'string' && easProjectId.length > 0
        ? { projectId: easProjectId }
        : undefined
    );

    const expoPushToken = tokenResponse?.data?.trim();
    if (!expoPushToken) {
      return null;
    }

    const updatedAt = new Date().toISOString();
    const recordPayload = {
      user_id: userId,
      expo_push_token: expoPushToken,
      platform: Platform.OS,
      updated_at: updatedAt,
    };

    const { error: upsertError } = await supabase
      .from('push_tokens')
      .upsert(recordPayload, { onConflict: 'user_id,expo_push_token' });

    if (upsertError?.code === '42P10') {
      const { data: existingRow } = await supabase
        .from('push_tokens')
        .select('id')
        .eq('user_id', userId)
        .eq('expo_push_token', expoPushToken)
        .maybeSingle();

      if (existingRow?.id) {
        await supabase
          .from('push_tokens')
          .update({ platform: Platform.OS, updated_at: updatedAt })
          .eq('id', existingRow.id);
      } else {
        await supabase.from('push_tokens').insert(recordPayload);
      }
    }

    return expoPushToken;
  } catch {
    return null;
  }
}

/**
 * Fetches party push tokens via RPC `get_party_push_tokens` and delivers calm
 * push notifications through Expo Push Service without blocking callers.
 */
export async function sendCalmPartyNotification({
  partyId,
  title,
  body,
  targetUserId,
  excludeUserId,
}: SendCalmPartyNotificationParams): Promise<void> {
  if (!partyId || !title.trim() || !body.trim()) {
    return;
  }

  try {
    const { data, error } = await supabase.rpc('get_party_push_tokens', {
      target_party_id: partyId,
    });

    if (error || !Array.isArray(data) || data.length === 0) {
      return;
    }

    const tokenSet = new Set<string>();
    for (const row of data as {
      user_id?: unknown;
      expo_push_token?: unknown;
      token?: unknown;
    }[]) {
      const rowUserId = typeof row.user_id === 'string' ? row.user_id : null;
      if (targetUserId && rowUserId !== targetUserId) {
        continue;
      }
      if (!targetUserId && excludeUserId && rowUserId === excludeUserId) {
        continue;
      }

      const rawToken =
        typeof row.expo_push_token === 'string'
          ? row.expo_push_token
          : typeof row.token === 'string'
            ? row.token
            : '';
      const trimmedToken = rawToken.trim();
      if (
        trimmedToken.startsWith('ExponentPushToken[') ||
        trimmedToken.startsWith('ExpoPushToken[')
      ) {
        tokenSet.add(trimmedToken);
      }
    }

    const tokens = Array.from(tokenSet);
    if (tokens.length === 0) {
      return;
    }

    const EXPO_BATCH_SIZE = 100;
    for (let i = 0; i < tokens.length; i += EXPO_BATCH_SIZE) {
      const messages = tokens.slice(i, i + EXPO_BATCH_SIZE).map((to) => ({
        to,
        title,
        body,
        sound: 'default',
        channelId: ANDROID_CHANNEL_ID,
        priority: 'default',
      }));

      await fetch(EXPO_PUSH_ENDPOINT, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(messages),
      });
    }
  } catch {
    // Abaikan kegagalan push agar alur unggah dan komentar tetap tenang.
  }
}
