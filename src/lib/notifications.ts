import Constants from 'expo-constants';
import * as Device from 'expo-device';
import {
  AndroidImportance,
  AndroidNotificationPriority,
  getExpoPushTokenAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from 'expo-notifications';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

export const ANDROID_NOTIFICATION_CHANNEL_ID = 'default';
export const FALLBACK_EAS_PROJECT_ID = 'f600a4ba-29f4-4346-b69b-7ba2668d8bc6';

if (Platform.OS !== 'web') {
  setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
}

let channelConfigured = false;
let lastRegistrationErrorMessage: string | null = null;
let lastRegisteredPushToken: string | null = null;

function formatErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim().length > 0) {
      return msg.trim();
    }
  }
  return String(err);
}

type TokenColumnName = 'expo_push_token' | 'token';

interface SupabaseErrorLike {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
}

export interface PushTokenDiagnosticResult {
  localTriggered: boolean;
  permissionStatus: string;
  tokenSavedInSupabase: boolean;
  localToken: string | null;
  dbToken: string | null;
  errorDetail?: string;
}

export function isValidExpoPushToken(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return (
    trimmed.startsWith('ExponentPushToken[') ||
    trimmed.startsWith('ExpoPushToken[')
  );
}

export function extractTokenFromPushRow(
  row: Record<string, unknown>
): string | null {
  for (const candidate of [row.token, row.expo_push_token]) {
    if (isValidExpoPushToken(candidate)) {
      return candidate.trim();
    }
  }
  return null;
}

/**
 * Ensures the Android 'default' notification channel uses MAX importance, sound,
 * and Jejak's retro gold light pattern so system banners pop up reliably.
 */
export async function ensureAndroidNotificationChannel(): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }

  try {
    await setNotificationChannelAsync(ANDROID_NOTIFICATION_CHANNEL_ID, {
      name: 'Aktivitas Party Jejak',
      importance: AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#E8B84B',
      sound: 'default',
    });
    channelConfigured = true;
  } catch (error) {
    console.warn('[notifications] Gagal mengatur channel Android:', error);
  }
}

function errorMentionsColumn(
  error: SupabaseErrorLike | null | undefined,
  columnName: string
): boolean {
  if (!error) return false;
  const isMissingSchemaCode =
    error.code === '42703' || error.code === 'PGRST204';
  if (!isMissingSchemaCode && !error.message) {
    return false;
  }
  return Boolean(
    error.message?.toLowerCase().includes(columnName.toLowerCase())
  );
}

async function detectSchemaHintsFromTable(userId: string): Promise<{
  preferredColumns: TokenColumnName[];
  hasPlatform: boolean;
  hasUpdatedAt: boolean;
}> {
  try {
    const { data } = await supabase
      .from('push_tokens')
      .select('*')
      .eq('user_id', userId)
      .limit(1);

    const sampleRow =
      Array.isArray(data) && data.length > 0 && typeof data[0] === 'object'
        ? (data[0] as Record<string, unknown>)
        : null;

    if (sampleRow) {
      const keys = new Set(Object.keys(sampleRow));
      const preferredColumns: TokenColumnName[] = [];
      if (keys.has('token')) preferredColumns.push('token');
      if (keys.has('expo_push_token')) preferredColumns.push('expo_push_token');
      if (preferredColumns.length === 0) {
        preferredColumns.push('expo_push_token', 'token');
      }

      return {
        preferredColumns,
        hasPlatform: keys.has('platform'),
        hasUpdatedAt: keys.has('updated_at'),
      };
    }
  } catch {
    // Abaikan kegagalan deteksi opsional, lanjut ke probe adaptif saat upsert.
  }

  return {
    preferredColumns: ['expo_push_token', 'token'],
    hasPlatform: true,
    hasUpdatedAt: true,
  };
}

function buildTokenPayload({
  columnName,
  userId,
  expoPushToken,
  includePlatform,
  includeUpdatedAt,
  updatedAt,
}: {
  columnName: TokenColumnName;
  userId: string;
  expoPushToken: string;
  includePlatform: boolean;
  includeUpdatedAt: boolean;
  updatedAt: string;
}): Record<string, string> {
  const payload: Record<string, string> = {
    user_id: userId,
    [columnName]: expoPushToken,
  };

  if (includePlatform) {
    payload.platform = Platform.OS;
  }
  if (includeUpdatedAt) {
    payload.updated_at = updatedAt;
  }

  return payload;
}

async function tryPersistWithColumn({
  columnName,
  userId,
  expoPushToken,
  initialIncludePlatform,
  initialIncludeUpdatedAt,
  updatedAt,
}: {
  columnName: TokenColumnName;
  userId: string;
  expoPushToken: string;
  initialIncludePlatform: boolean;
  initialIncludeUpdatedAt: boolean;
  updatedAt: string;
}): Promise<{ ok: boolean; missingTokenColumn?: boolean; error?: unknown }> {
  let includePlatform = initialIncludePlatform;
  let includeUpdatedAt = initialIncludeUpdatedAt;
  const conflictTargets = [`user_id,${columnName}`, 'user_id', columnName];

  let lastError: SupabaseErrorLike | null = null;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const payload = buildTokenPayload({
      columnName,
      userId,
      expoPushToken,
      includePlatform,
      includeUpdatedAt,
      updatedAt,
    });

    for (const onConflict of conflictTargets) {
      const { error } = await supabase
        .from('push_tokens')
        .upsert(payload, { onConflict });

      if (!error) {
        return { ok: true };
      }

      lastError = error;

      if (includePlatform && errorMentionsColumn(error, 'platform')) {
        includePlatform = false;
        break;
      }
      if (includeUpdatedAt && errorMentionsColumn(error, 'updated_at')) {
        includeUpdatedAt = false;
        break;
      }
      if (errorMentionsColumn(error, columnName)) {
        return { ok: false, missingTokenColumn: true, error };
      }

      if (error.code === '42P10') {
        continue;
      }

      if (error.code === '23505') {
        const { error: reassignError } = await supabase
          .from('push_tokens')
          .update(payload)
          .eq(columnName, expoPushToken);

        if (!reassignError) {
          return { ok: true };
        }

        const { error: updateUserError } = await supabase
          .from('push_tokens')
          .update(payload)
          .eq('user_id', userId);

        if (!updateUserError) {
          return { ok: true };
        }

        lastError = updateUserError;
      }

      break;
    }

    if (
      lastError?.code !== '42P10' &&
      !(includePlatform && errorMentionsColumn(lastError, 'platform')) &&
      !(includeUpdatedAt && errorMentionsColumn(lastError, 'updated_at'))
    ) {
      break;
    }
  }

  // Fallback terakhir jika tabel tidak memiliki unique constraint untuk ON CONFLICT.
  const finalPayload = buildTokenPayload({
    columnName,
    userId,
    expoPushToken,
    includePlatform,
    includeUpdatedAt,
    updatedAt,
  });

  const { data: existingRows, error: selectError } = await supabase
    .from('push_tokens')
    .select('user_id')
    .eq('user_id', userId)
    .eq(columnName, expoPushToken)
    .limit(1);

  if (!selectError && Array.isArray(existingRows) && existingRows.length > 0) {
    const updateBody: Record<string, string> = {};
    if (includePlatform) updateBody.platform = Platform.OS;
    if (includeUpdatedAt) updateBody.updated_at = updatedAt;

    if (Object.keys(updateBody).length === 0) {
      return { ok: true };
    }

    const { error: updateError } = await supabase
      .from('push_tokens')
      .update(updateBody)
      .eq('user_id', userId)
      .eq(columnName, expoPushToken);

    if (!updateError) {
      return { ok: true };
    }
    return { ok: false, error: updateError };
  }

  const { error: insertError } = await supabase
    .from('push_tokens')
    .insert(finalPayload);

  if (!insertError) {
    return { ok: true };
  }

  if (errorMentionsColumn(insertError, columnName)) {
    return { ok: false, missingTokenColumn: true, error: insertError };
  }

  if (insertError.code === '23505') {
    const { error: updateByUserError } = await supabase
      .from('push_tokens')
      .update(finalPayload)
      .eq('user_id', userId);
    if (!updateByUserError) {
      return { ok: true };
    }
    return { ok: false, error: updateByUserError };
  }

  return { ok: false, error: insertError ?? lastError };
}

async function fetchExpoPushTokenWithFallback(): Promise<string | null> {
  const configuredProjectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    Constants.easConfig?.projectId;
  const primaryProjectId =
    typeof configuredProjectId === 'string' &&
    configuredProjectId.trim().length > 0
      ? configuredProjectId.trim()
      : FALLBACK_EAS_PROJECT_ID;

  try {
    const response = await getExpoPushTokenAsync({
      projectId: primaryProjectId,
    });
    const token = response?.data?.trim();
    if (token) {
      return token;
    }
  } catch (primaryError) {
    lastRegistrationErrorMessage = formatErrorMessage(primaryError);
    console.warn(
      `[notifications] getExpoPushTokenAsync gagal untuk projectId "${primaryProjectId}":`,
      primaryError
    );

    if (primaryProjectId !== FALLBACK_EAS_PROJECT_ID) {
      try {
        const fallbackResponse = await getExpoPushTokenAsync({
          projectId: FALLBACK_EAS_PROJECT_ID,
        });
        const fallbackToken = fallbackResponse?.data?.trim();
        if (fallbackToken) {
          lastRegistrationErrorMessage = null;
          return fallbackToken;
        }
      } catch (fallbackError) {
        lastRegistrationErrorMessage = formatErrorMessage(fallbackError);
        console.warn(
          '[notifications] getExpoPushTokenAsync fallback literal juga gagal:',
          fallbackError
        );
      }
    }
  }

  return null;
}

/**
 * Sets up the Android MAX channel, requests notification permissions (including
 * Android 13+ POST_NOTIFICATIONS), fetches the Expo push token with EAS projectId
 * fallback, and upserts it into `public.push_tokens` for the signed-in user.
 */
export async function registerPushTokenForUser(
  userId: string
): Promise<string | null> {
  if (!userId || Platform.OS === 'web') {
    return null;
  }

  try {
    lastRegistrationErrorMessage = null;
    await ensureAndroidNotificationChannel();

    const existingPermission = await getPermissionsAsync();
    let finalStatus = existingPermission.status;

    if (finalStatus !== 'granted') {
      const requested = await requestPermissionsAsync();
      finalStatus = requested.status;
    }

    if (finalStatus !== 'granted') {
      lastRegistrationErrorMessage = `Izin notifikasi berstatus "${finalStatus}".`;
      console.warn(
        '[notifications] Izin notifikasi tidak diberikan oleh pengguna:',
        finalStatus
      );
      return null;
    }

    if (!Device.isDevice) {
      lastRegistrationErrorMessage =
        'Expo Push Token membutuhkan perangkat Android fisik (bukan emulator).';
      console.warn(
        '[notifications] Registrasi Expo Push Token dilewati karena bukan perangkat fisik.'
      );
      return null;
    }

    const expoPushToken = await fetchExpoPushTokenWithFallback();
    if (!expoPushToken) {
      lastRegistrationErrorMessage ??=
        'Expo Push Token kosong atau gagal diambil.';
      console.warn(
        '[notifications] Expo Push Token kosong atau gagal diambil.'
      );
      return null;
    }

    const updatedAt = new Date().toISOString();
    const schemaHints = await detectSchemaHintsFromTable(userId);
    let lastError: unknown = null;

    for (const columnName of schemaHints.preferredColumns) {
      const result = await tryPersistWithColumn({
        columnName,
        userId,
        expoPushToken,
        initialIncludePlatform: schemaHints.hasPlatform,
        initialIncludeUpdatedAt: schemaHints.hasUpdatedAt,
        updatedAt,
      });

      if (result.ok) {
        lastRegistrationErrorMessage = null;
        lastRegisteredPushToken = expoPushToken;
        return expoPushToken;
      }

      lastError = result.error;
      if (!result.missingTokenColumn) {
        break;
      }
    }

    if (lastError) {
      lastRegistrationErrorMessage = `Upsert push_tokens gagal: ${formatErrorMessage(lastError)}`;
      console.warn(
        '[notifications] Gagal upsert ke tabel push_tokens:',
        lastError
      );
      return null;
    }

    return null;
  } catch (error) {
    lastRegistrationErrorMessage = formatErrorMessage(error);
    console.warn('[notifications] Registrasi push token gagal:', error);
    return null;
  }
}

/**
 * Deletes/detaches the current device's push token row from `push_tokens` for the
 * signing-out user so shared phones never receive notifications from a previous account.
 */
export async function unregisterPushTokenForUser(
  userId: string
): Promise<void> {
  const tokenToRemove =
    lastRegisteredPushToken ??
    (Platform.OS !== 'web' && Device.isDevice
      ? await fetchExpoPushTokenWithFallback()
      : null);

  lastRegisteredPushToken = null;

  if (!userId || !tokenToRemove || Platform.OS === 'web') {
    return;
  }

  try {
    const columns: TokenColumnName[] = ['expo_push_token', 'token'];

    for (const columnName of columns) {
      const { error: deleteError } = await supabase
        .from('push_tokens')
        .delete()
        .eq('user_id', userId)
        .eq(columnName, tokenToRemove);

      if (!deleteError) {
        return;
      }

      if (errorMentionsColumn(deleteError, columnName)) {
        continue;
      }

      if (deleteError.code === '42501') {
        const { error: updateError } = await supabase
          .from('push_tokens')
          .update({ [columnName]: null })
          .eq('user_id', userId)
          .eq(columnName, tokenToRemove);

        if (!updateError) {
          return;
        }
      }

      console.warn(
        '[notifications] Gagal melepas push token saat logout:',
        deleteError
      );
      return;
    }
  } catch (error) {
    console.warn(
      '[notifications] Error saat menghapus push token logout:',
      error
    );
  }
}

/**
 * Triggers an immediate local notification fallback when Realtime events arrive
 * while the application is running in background/inactive state.
 */
export async function scheduleLocalPartyNotificationFallback({
  title,
  body,
  data,
}: {
  title: string;
  body: string;
  data?: Record<string, unknown>;
}): Promise<void> {
  if (Platform.OS === 'web') {
    return;
  }

  try {
    if (!channelConfigured) {
      await ensureAndroidNotificationChannel();
    }

    const { status } = await getPermissionsAsync();
    if (status !== 'granted') {
      return;
    }

    await scheduleNotificationAsync({
      content: {
        title,
        body,
        data: data ?? {},
        sound: 'default',
        priority: AndroidNotificationPriority.MAX,
      },
      trigger:
        Platform.OS === 'android'
          ? { channelId: ANDROID_NOTIFICATION_CHANNEL_ID }
          : null,
    });
  } catch (error) {
    console.warn('[notifications] Gagal menjadwalkan notifikasi lokal:', error);
  }
}

/**
 * Diagnostic helper used by the Profile screen's "TES NOTIFIKASI" button:
 * triggers an immediate local notification to verify OS permissions/banners
 * and checks whether the current device's Expo Push Token exists in Supabase.
 */
export async function runNotificationDiagnostics(
  userId: string | null
): Promise<PushTokenDiagnosticResult> {
  if (Platform.OS === 'web') {
    return {
      localTriggered: false,
      permissionStatus: 'web',
      tokenSavedInSupabase: false,
      localToken: null,
      dbToken: null,
      errorDetail: 'Notifikasi push hanya berjalan di perangkat Android/iOS.',
    };
  }

  await ensureAndroidNotificationChannel();

  const existingPermission = await getPermissionsAsync();
  let finalStatus = existingPermission.status;
  if (finalStatus !== 'granted') {
    const requested = await requestPermissionsAsync();
    finalStatus = requested.status;
  }

  let localTriggered = false;
  if (finalStatus === 'granted') {
    try {
      await scheduleNotificationAsync({
        content: {
          title: 'Tes Notifikasi Jejak 🔔',
          body: 'Jika muncul di atas layar, notifikasi lokal & channel Android berfungsi!',
          sound: 'default',
          priority: AndroidNotificationPriority.MAX,
        },
        trigger:
          Platform.OS === 'android'
            ? { channelId: ANDROID_NOTIFICATION_CHANNEL_ID }
            : null,
      });
      localTriggered = true;
    } catch (error) {
      console.warn('[notifications] Tes notifikasi lokal gagal:', error);
    }
  }

  if (!userId) {
    return {
      localTriggered,
      permissionStatus: finalStatus,
      tokenSavedInSupabase: false,
      localToken: null,
      dbToken: null,
      errorDetail: 'User belum masuk.',
    };
  }

  const localToken = await registerPushTokenForUser(userId);
  const { data: rows, error: dbError } = await supabase
    .from('push_tokens')
    .select('*')
    .eq('user_id', userId);

  if (dbError) {
    console.warn('[notifications] Gagal mengecek push_tokens di Supabase:', dbError);
    return {
      localTriggered,
      permissionStatus: finalStatus,
      tokenSavedInSupabase: false,
      localToken,
      dbToken: null,
      errorDetail: dbError.message,
    };
  }

  let matchedDbToken: string | null = null;
  if (Array.isArray(rows)) {
    for (const rawRow of rows as Record<string, unknown>[]) {
      const candidate = extractTokenFromPushRow(rawRow);
      if (candidate) {
        if (localToken && candidate === localToken) {
          matchedDbToken = candidate;
          break;
        }
        matchedDbToken ??= candidate;
      }
    }
  }

  return {
    localTriggered,
    permissionStatus: finalStatus,
    tokenSavedInSupabase: Boolean(matchedDbToken),
    localToken,
    dbToken: matchedDbToken,
    errorDetail: matchedDbToken
      ? undefined
      : (lastRegistrationErrorMessage ?? undefined),
  };
}
