import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';

import { type SpotPhotoFilter } from '@/components/FilteredSpotImage';
import { AsyncTimeoutError, withTimeout } from '@/lib/asyncTimeout';
import {
  addSpotToUsersGalleryShelves,
  saveSpotTags,
} from '@/lib/galleryShelf';
import { sendNewSpotPushNotification } from '@/lib/sendPartyPushNotification';
import { supabase } from '@/lib/supabase';
import {
  appendFallbackCapsuleTag,
  isMissingUnlockAtColumnError,
} from '@/lib/timeCapsule';

const OFFLINE_QUEUE_STORAGE_KEY = 'jejak_offline_spot_queue_v1';
const OFFLINE_PHOTO_DIR_NAME = 'offline-spot-queue';

const BASE64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP = new Uint8Array(256);
for (let i = 0; i < BASE64_CHARS.length; i += 1) {
  BASE64_LOOKUP[BASE64_CHARS.charCodeAt(i)] = i;
}

export function base64ToArrayBuffer(rawBase64: string): ArrayBuffer {
  const clean = rawBase64
    .replace(/^data:[^;]+;base64,/, '')
    .replace(/[\r\n\s]/g, '');
  let bufferLength = Math.floor((clean.length * 3) / 4);
  if (clean.endsWith('==')) {
    bufferLength -= 2;
  } else if (clean.endsWith('=')) {
    bufferLength -= 1;
  }

  const bytes = new Uint8Array(Math.max(0, bufferLength));
  let p = 0;

  for (let i = 0; i < clean.length; i += 4) {
    const encoded1 = BASE64_LOOKUP[clean.charCodeAt(i)];
    const encoded2 = BASE64_LOOKUP[clean.charCodeAt(i + 1)];
    const encoded3 = BASE64_LOOKUP[clean.charCodeAt(i + 2)];
    const encoded4 = BASE64_LOOKUP[clean.charCodeAt(i + 3)];

    bytes[p++] = (encoded1 << 2) | (encoded2 >> 4);
    if (p < bufferLength) {
      bytes[p++] = ((encoded2 & 15) << 4) | (encoded3 >> 2);
    }
    if (p < bufferLength) {
      bytes[p++] = ((encoded3 & 3) << 6) | (encoded4 & 63);
    }
  }

  return bytes.buffer;
}

export interface QueuedOfflineSpot {
  id: string;
  userId: string;
  partyId: string;
  partyName: string;
  uploaderName: string;
  localPhotoUri: string;
  placeName: string;
  caption: string | null;
  filter: SpotPhotoFilter;
  category: string | null;
  latitude: number;
  longitude: number;
  areaName: string | null;
  unlockAtIso: string | null;
  taggedUserIds: string[];
  saveToGallery: boolean;
  queuedAt: string;
}

export interface PublishSpotInput {
  partyId: string;
  partyName: string;
  userId: string;
  uploaderName: string;
  placeName: string;
  caption: string | null;
  filter: SpotPhotoFilter;
  category: string | null;
  latitude: number;
  longitude: number;
  areaName: string | null;
  unlockAtIso: string | null;
  taggedUserIds: string[];
  saveToGallery: boolean;
  photoBuffer: ArrayBuffer;
}

export class SpotPublishValidationError extends Error {
  readonly code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.name = 'SpotPublishValidationError';
    this.code = code;
  }
}

export function isNetworkOrOfflineError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof AsyncTimeoutError) {
    return true;
  }
  if (error instanceof SpotPublishValidationError) {
    return false;
  }

  const rawCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';

  if (
    rawCode === '23514' ||
    rawCode === '23505' ||
    rawCode === '42501' ||
    rawCode.startsWith('PGRST')
  ) {
    return false;
  }

  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message?: unknown }).message ?? '')
        : typeof error === 'string'
          ? error
          : '';

  const lower = rawMessage.toLowerCase();
  if (!lower) {
    return false;
  }

  return (
    lower.includes('network request failed') ||
    lower.includes('failed to fetch') ||
    lower.includes('network error') ||
    lower.includes('network') ||
    lower.includes('offline') ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('kehabisan waktu') ||
    lower.includes('econn') ||
    lower.includes('etimedout') ||
    lower.includes('enotfound') ||
    lower.includes('socket') ||
    lower.includes('connection') ||
    lower.includes('fetch')
  );
}

/**
 * Publishes a compressed spot image buffer to Supabase Storage, creates the
 * `spots` row (with `unlock_at` or fallback tag), updates tags & gallery
 * shelves, and dispatches party push notifications.
 */
export async function publishSpotPayload(
  input: PublishSpotInput
): Promise<string> {
  const filePath = `${input.partyId}/${input.userId}_${Date.now()}_${input.filter}.jpg`;

  const { error: uploadError } = await withTimeout(
    supabase.storage.from('spot-photos').upload(filePath, input.photoBuffer, {
      contentType: 'image/jpeg',
      upsert: false,
    }),
    30_000,
    'Unggahan foto kehabisan waktu karena sinyal lemah. Coba lagi ya.'
  );

  if (uploadError) {
    const uploadMsg = uploadError.message?.trim() || 'Foto gagal diunggah.';
    if (isNetworkOrOfflineError(uploadError)) {
      throw new AsyncTimeoutError(uploadMsg);
    }
    throw new SpotPublishValidationError(`Foto gagal diunggah: ${uploadMsg}`);
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from('spot-photos').getPublicUrl(filePath);

  let insertedSpot: { id?: string } | null = null;
  let insertError: { code?: string; message?: string } | null = null;

  try {
    const baseInsertPayload = {
      party_id: input.partyId,
      user_id: input.userId,
      place_name: input.placeName,
      caption: input.caption,
      photo_url: publicUrl,
      category: input.category,
      latitude: input.latitude,
      longitude: input.longitude,
      area_name: input.areaName,
    };

    const primaryPayload =
      input.unlockAtIso !== null
        ? { ...baseInsertPayload, unlock_at: input.unlockAtIso }
        : baseInsertPayload;

    let insertResponse = await withTimeout(
      supabase
        .from('spots')
        .insert(primaryPayload)
        .select('id')
        .maybeSingle(),
      15_000,
      'Penyimpanan spot kehabisan waktu karena sinyal lemah. Coba lagi ya.'
    );

    if (
      insertResponse.error &&
      input.unlockAtIso !== null &&
      isMissingUnlockAtColumnError(insertResponse.error)
    ) {
      insertResponse = await withTimeout(
        supabase
          .from('spots')
          .insert({
            ...baseInsertPayload,
            caption: appendFallbackCapsuleTag(input.caption, input.unlockAtIso),
          })
          .select('id')
          .maybeSingle(),
        15_000,
        'Penyimpanan spot kehabisan waktu karena sinyal lemah. Coba lagi ya.'
      );
    }

    insertedSpot = insertResponse.data;
    insertError = insertResponse.error;
  } catch (err) {
    void supabase.storage.from('spot-photos').remove([filePath]);
    throw err;
  }

  if (insertError || !insertedSpot?.id) {
    void supabase.storage.from('spot-photos').remove([filePath]);
    if (isNetworkOrOfflineError(insertError)) {
      throw new AsyncTimeoutError(
        insertError?.message?.trim() || 'Gagal menyimpan karena gangguan jaringan.'
      );
    }
    const detail = insertError?.message?.trim();
    const isCategoryConstraint =
      insertError?.code === '23514' ||
      Boolean(detail?.toLowerCase().includes('category'));
    const msg = isCategoryConstraint
      ? `Kategori tidak diterima oleh database (${detail || insertError?.code}). Pastikan constraint kategori di tabel spots sudah disesuaikan.`
      : detail
        ? `Gagal menyimpan jejak spot ini: ${detail}`
        : 'Gagal menyimpan jejak spot ini. Coba lagi sebentar ya.';
    throw new SpotPublishValidationError(msg, insertError?.code);
  }

  const shelfRecipients = new Set<string>(input.taggedUserIds);
  if (input.saveToGallery) {
    shelfRecipients.add(input.userId);
  }

  await Promise.all([
    input.taggedUserIds.length > 0
      ? saveSpotTags(insertedSpot.id, input.userId, input.taggedUserIds).catch(
          () => {}
        )
      : Promise.resolve(),
    shelfRecipients.size > 0
      ? addSpotToUsersGalleryShelves(
          insertedSpot.id,
          Array.from(shelfRecipients)
        ).catch(() => {})
      : Promise.resolve(),
  ]);

  void sendNewSpotPushNotification({
    partyId: input.partyId,
    partyName: input.partyName,
    spotId: insertedSpot.id,
    spotTitle: input.placeName,
    unlockAt: input.unlockAtIso,
    taggedUserIds: input.taggedUserIds,
    actorUserId: input.userId,
    actorName: input.uploaderName,
  });

  return insertedSpot.id;
}

async function readAllQueuedSpots(): Promise<QueuedOfflineSpot[]> {
  try {
    const raw = await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QueuedOfflineSpot[]) : [];
  } catch {
    return [];
  }
}

async function writeAllQueuedSpots(
  items: readonly QueuedOfflineSpot[]
): Promise<void> {
  try {
    await AsyncStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Abaikan kegagalan tulis AsyncStorage non-fatal.
  }
}

function getOfflinePhotoDir(): Directory {
  const dir = new Directory(Paths.document, OFFLINE_PHOTO_DIR_NAME);
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

async function persistQueuePhoto(
  queueId: string,
  sourceUri: string,
  fallbackBase64?: string
): Promise<string> {
  if (Platform.OS === 'web') {
    if (sourceUri.startsWith('data:')) {
      return sourceUri;
    }
    if (fallbackBase64) {
      const clean = fallbackBase64.replace(/^data:[^;]+;base64,/, '');
      return `data:image/jpeg;base64,${clean}`;
    }
    return sourceUri;
  }

  const queueDir = getOfflinePhotoDir();
  const destFile = new File(queueDir, `${queueId}.jpg`);

  if (fallbackBase64) {
    try {
      const buffer = base64ToArrayBuffer(fallbackBase64);
      destFile.create({ overwrite: true });
      await destFile.write(new Uint8Array(buffer));
      if (destFile.exists) {
        return destFile.uri;
      }
    } catch {
      // Lanjut coba salin file langsung dari sourceUri.
    }
  }

  if (sourceUri) {
    try {
      const srcFile = new File(sourceUri);
      await srcFile.copy(destFile);
      if (destFile.exists) {
        return destFile.uri;
      }
    } catch {
      // Kembalikan sourceUri bila copy tidak tersedia.
    }
  }

  return sourceUri;
}

function deletePersistedPhoto(localUri: string): void {
  if (Platform.OS === 'web' || !localUri || localUri.startsWith('data:')) {
    return;
  }
  try {
    const targetFile = new File(localUri);
    if (targetFile.exists) {
      targetFile.delete();
    }
  } catch {
    // Abaikan kegagalan pembersihan file sementara.
  }
}

async function readQueuedPhotoBuffer(
  localPhotoUri: string
): Promise<ArrayBuffer> {
  if (localPhotoUri.startsWith('data:')) {
    return base64ToArrayBuffer(localPhotoUri);
  }

  if (Platform.OS !== 'web') {
    try {
      const file = new File(localPhotoUri);
      if (file.exists) {
        const bytes = await file.bytes();
        if (bytes.byteLength > 0) {
          return bytes.buffer;
        }
      }
    } catch {
      // Lanjut fallback ImageManipulator.
    }
  }

  const rendered = await ImageManipulator.manipulate(localPhotoUri).renderAsync();
  const saved = await rendered.saveAsync({
    compress: 0.8,
    format: SaveFormat.JPEG,
    base64: true,
  });
  if (!saved.base64) {
    throw new Error('Berkas foto antrean offline tidak dapat dibaca.');
  }
  return base64ToArrayBuffer(saved.base64);
}

/**
 * Returns queued offline spots, optionally filtered by `userId` and/or `partyId`.
 */
export async function getQueuedOfflineSpots(
  userId?: string | null,
  partyId?: string | null
): Promise<QueuedOfflineSpot[]> {
  const all = await readAllQueuedSpots();
  return all.filter((item) => {
    if (userId && item.userId !== userId) return false;
    if (partyId && item.partyId !== partyId) return false;
    return true;
  });
}

/**
 * Copies the compressed spot photo into app-persistent storage and appends the
 * complete spot payload into AsyncStorage so it survives restarts until synced.
 */
export async function enqueueOfflineSpot(params: {
  userId: string;
  partyId: string;
  partyName: string;
  uploaderName: string;
  sourcePhotoUri: string;
  photoBase64?: string;
  placeName: string;
  caption: string | null;
  filter: SpotPhotoFilter;
  category: string | null;
  latitude: number;
  longitude: number;
  areaName: string | null;
  unlockAtIso: string | null;
  taggedUserIds: string[];
  saveToGallery: boolean;
}): Promise<QueuedOfflineSpot> {
  const queueId = `offline-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const localPhotoUri = await persistQueuePhoto(
    queueId,
    params.sourcePhotoUri,
    params.photoBase64
  );

  const nextItem: QueuedOfflineSpot = {
    id: queueId,
    userId: params.userId,
    partyId: params.partyId,
    partyName: params.partyName,
    uploaderName: params.uploaderName,
    localPhotoUri,
    placeName: params.placeName,
    caption: params.caption,
    filter: params.filter,
    category: params.category,
    latitude: params.latitude,
    longitude: params.longitude,
    areaName: params.areaName,
    unlockAtIso: params.unlockAtIso,
    taggedUserIds: params.taggedUserIds,
    saveToGallery: params.saveToGallery,
    queuedAt: new Date().toISOString(),
  };

  const existing = await readAllQueuedSpots();
  await writeAllQueuedSpots([...existing, nextItem]);
  return nextItem;
}

export interface OfflineSyncResult {
  uploadedCount: number;
  remainingCount: number;
  failedDueToOffline: boolean;
  validationErrors: string[];
}

let activeSyncPromise: Promise<OfflineSyncResult> | null = null;

/**
 * Synchronizes queued offline spots for the given `(userId, partyId)` with a
 * single-flight lock to prevent duplicate uploads from concurrent triggers.
 */
export function syncOfflineSpotQueue(params: {
  userId: string;
  partyId: string;
}): Promise<OfflineSyncResult> {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  activeSyncPromise = (async (): Promise<OfflineSyncResult> => {
    const allItems = await readAllQueuedSpots();
    const matching = allItems.filter(
      (item) =>
        item.userId === params.userId && item.partyId === params.partyId
    );

    if (matching.length === 0) {
      return {
        uploadedCount: 0,
        remainingCount: 0,
        failedDueToOffline: false,
        validationErrors: [],
      };
    }

    let uploadedCount = 0;
    let failedDueToOffline = false;
    const validationErrors: string[] = [];
    const removedIds = new Set<string>();

    for (const item of matching) {
      try {
        const photoBuffer = await readQueuedPhotoBuffer(item.localPhotoUri);
        await publishSpotPayload({
          partyId: item.partyId,
          partyName: item.partyName,
          userId: item.userId,
          uploaderName: item.uploaderName,
          placeName: item.placeName,
          caption: item.caption,
          filter: item.filter,
          category: item.category,
          latitude: item.latitude,
          longitude: item.longitude,
          areaName: item.areaName,
          unlockAtIso: item.unlockAtIso,
          taggedUserIds: item.taggedUserIds,
          saveToGallery: item.saveToGallery,
          photoBuffer,
        });

        removedIds.add(item.id);
        uploadedCount += 1;
        deletePersistedPhoto(item.localPhotoUri);

        // Hapus item yang sudah terunggah segera agar retry parsial tidak mengirim ulang.
        const latestQueue = await readAllQueuedSpots();
        await writeAllQueuedSpots(
          latestQueue.filter((entry) => !removedIds.has(entry.id))
        );
      } catch (err) {
        if (isNetworkOrOfflineError(err)) {
          failedDueToOffline = true;
          break;
        }
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'Item antrean gagal diunggah.';
        validationErrors.push(message);
      }
    }

    const remainingMatching = await getQueuedOfflineSpots(
      params.userId,
      params.partyId
    );

    return {
      uploadedCount,
      remainingCount: remainingMatching.length,
      failedDueToOffline,
      validationErrors,
    };
  })().finally(() => {
    activeSyncPromise = null;
  });

  return activeSyncPromise;
}
