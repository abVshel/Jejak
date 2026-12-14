import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  isMissingEquippedStampColumnError,
} from '@/lib/passportStamps';
import { supabase } from '@/lib/supabase';
import { isMissingUnlockAtColumnError } from '@/lib/timeCapsule';

const LOCAL_SPOT_TAGS_KEY = 'jejak_local_spot_tags_v1';
const LOCAL_GALLERY_ITEMS_KEY = 'jejak_local_gallery_items_v1';

export interface SpotTagRecord {
  id: string;
  spot_id: string;
  tagged_user_id: string;
  tagged_by: string;
  created_at: string;
  taggedUsername?: string | null;
  taggerUsername?: string | null;
}

export interface GalleryShelfSpot {
  galleryItemId: string;
  spotId: string;
  addedAt: string;
  spot: {
    id: string;
    party_id: string;
    user_id: string;
    place_name: string;
    caption: string | null;
    photo_url: string;
    category?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    area_name: string | null;
    unlock_at?: string | null;
    created_at: string;
    authorUsername: string;
    authorEquippedStamp?: string | null;
  };
  taggedByUserId: string | null;
  taggedByUsername: string | null;
  taggedUsernames: string[];
  isFromTag: boolean;
}

interface RawUserGalleryItemRow {
  id: string;
  user_id: string;
  spot_id: string;
  created_at: string;
}

interface RawProfileSnippet {
  id: string;
  username: string | null;
  equipped_stamp?: string | null;
}

export function isMissingGalleryOrTagTableError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  if (error.code === '42P01' || error.code === 'PGRST205') {
    return true;
  }
  const msg = error.message?.toLowerCase() ?? '';
  return (
    msg.includes('spot_tags') ||
    msg.includes('user_gallery_items') ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

async function readJsonStorage<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

async function writeJsonStorage<T>(key: string, value: T): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Abaikan kegagalan cache lokal non-kritis.
  }
}

async function batchFetchProfileSnippets(
  userIds: string[]
): Promise<Map<string, RawProfileSnippet>> {
  const map = new Map<string, RawProfileSnippet>();
  const uniqueIds = Array.from(
    new Set(userIds.filter((id) => typeof id === 'string' && id.length > 0))
  );
  if (uniqueIds.length === 0) return map;

  let { data, error } = await supabase
    .from('profiles')
    .select('id, username, equipped_stamp')
    .in('id', uniqueIds);

  if (error && isMissingEquippedStampColumnError(error)) {
    const fallback = await supabase
      .from('profiles')
      .select('id, username')
      .in('id', uniqueIds);
    data = (fallback.data ?? []).map((row) => ({
      ...row,
      equipped_stamp: null,
    })) as unknown as typeof data;
    error = fallback.error;
  }

  if (!error && Array.isArray(data)) {
    for (const row of data as RawProfileSnippet[]) {
      if (row?.id) {
        map.set(row.id, row);
      }
    }
  }

  return map;
}

export async function saveSpotTags(
  spotId: string,
  taggedByUserId: string,
  taggedUserIds: string[]
): Promise<void> {
  const uniqueTargets = Array.from(
    new Set(
      taggedUserIds.filter(
        (id) => typeof id === 'string' && id.length > 0 && id !== taggedByUserId
      )
    )
  );
  if (!spotId || uniqueTargets.length === 0) return;

  const rows = uniqueTargets.map((targetId) => ({
    spot_id: spotId,
    tagged_user_id: targetId,
    tagged_by: taggedByUserId,
  }));

  const { error } = await supabase.from('spot_tags').insert(rows);

  if (!error) return;

  if (isMissingGalleryOrTagTableError(error)) {
    const existing = await readJsonStorage<SpotTagRecord[]>(
      LOCAL_SPOT_TAGS_KEY,
      []
    );
    const nowIso = new Date().toISOString();
    const next = [...existing];
    for (const targetId of uniqueTargets) {
      const already = next.some(
        (item) =>
          item.spot_id === spotId && item.tagged_user_id === targetId
      );
      if (!already) {
        next.push({
          id: `local-tag-${spotId}-${targetId}`,
          spot_id: spotId,
          tagged_user_id: targetId,
          tagged_by: taggedByUserId,
          created_at: nowIso,
        });
      }
    }
    await writeJsonStorage(LOCAL_SPOT_TAGS_KEY, next);
    return;
  }

  // Abaikan duplicate constraint bila sebagian tag sudah tersimpan.
  if (error.code !== '23505') {
    console.warn('[gallery] Gagal menyimpan tag teman:', error);
  }
}

export async function addSpotToUsersGalleryShelves(
  spotId: string,
  userIds: string[]
): Promise<void> {
  const uniqueUsers = Array.from(
    new Set(userIds.filter((id) => typeof id === 'string' && id.length > 0))
  );
  if (!spotId || uniqueUsers.length === 0) return;

  const rows = uniqueUsers.map((uid) => ({
    user_id: uid,
    spot_id: spotId,
  }));

  const { error } = await supabase
    .from('user_gallery_items')
    .upsert(rows, { onConflict: 'user_id,spot_id', ignoreDuplicates: true });

  if (!error) return;

  if (isMissingGalleryOrTagTableError(error)) {
    const existing = await readJsonStorage<RawUserGalleryItemRow[]>(
      LOCAL_GALLERY_ITEMS_KEY,
      []
    );
    const nowIso = new Date().toISOString();
    const next = [...existing];
    for (const uid of uniqueUsers) {
      const exists = next.some(
        (item) => item.user_id === uid && item.spot_id === spotId
      );
      if (!exists) {
        next.unshift({
          id: `local-gal-${uid}-${spotId}`,
          user_id: uid,
          spot_id: spotId,
          created_at: nowIso,
        });
      }
    }
    await writeJsonStorage(LOCAL_GALLERY_ITEMS_KEY, next);
    return;
  }

  // Fallback bila schema memakai primary key berbeda tanpa unique (user_id, spot_id)
  if (error.code === '42P10') {
    for (const row of rows) {
      const { error: singleError } = await supabase
        .from('user_gallery_items')
        .insert(row);
      if (singleError && singleError.code !== '23505') {
        console.warn('[gallery] Gagal insert rak galeri:', singleError);
      }
    }
    return;
  }

  if (error.code !== '23505') {
    console.warn('[gallery] Gagal menyimpan ke rak galeri:', error);
  }
}

export async function addSpotToGalleryShelf(
  userId: string,
  spotId: string
): Promise<boolean> {
  if (!userId || !spotId) return false;

  const { error } = await supabase
    .from('user_gallery_items')
    .upsert(
      { user_id: userId, spot_id: spotId },
      { onConflict: 'user_id,spot_id', ignoreDuplicates: true }
    );

  if (!error) return true;

  if (isMissingGalleryOrTagTableError(error)) {
    const existing = await readJsonStorage<RawUserGalleryItemRow[]>(
      LOCAL_GALLERY_ITEMS_KEY,
      []
    );
    if (!existing.some((i) => i.user_id === userId && i.spot_id === spotId)) {
      existing.unshift({
        id: `local-gal-${userId}-${spotId}`,
        user_id: userId,
        spot_id: spotId,
        created_at: new Date().toISOString(),
      });
      await writeJsonStorage(LOCAL_GALLERY_ITEMS_KEY, existing);
    }
    return true;
  }

  if (error.code === '42P10') {
    const { error: insertErr } = await supabase
      .from('user_gallery_items')
      .insert({ user_id: userId, spot_id: spotId });
    return !insertErr || insertErr.code === '23505';
  }

  return error.code === '23505';
}

export async function removeSpotFromGalleryShelf(
  userId: string,
  spotId: string
): Promise<boolean> {
  if (!userId || !spotId) return false;

  const { error } = await supabase
    .from('user_gallery_items')
    .delete()
    .eq('user_id', userId)
    .eq('spot_id', spotId);

  if (!error) return true;

  if (isMissingGalleryOrTagTableError(error)) {
    const existing = await readJsonStorage<RawUserGalleryItemRow[]>(
      LOCAL_GALLERY_ITEMS_KEY,
      []
    );
    const filtered = existing.filter(
      (item) => !(item.user_id === userId && item.spot_id === spotId)
    );
    await writeJsonStorage(LOCAL_GALLERY_ITEMS_KEY, filtered);
    return true;
  }

  return false;
}

export async function isSpotInUserGallery(
  userId: string,
  spotId: string
): Promise<boolean> {
  if (!userId || !spotId) return false;

  const { data, error } = await supabase
    .from('user_gallery_items')
    .select('id')
    .eq('user_id', userId)
    .eq('spot_id', spotId)
    .maybeSingle();

  if (!error) {
    return Boolean(data?.id);
  }

  if (isMissingGalleryOrTagTableError(error)) {
    const existing = await readJsonStorage<RawUserGalleryItemRow[]>(
      LOCAL_GALLERY_ITEMS_KEY,
      []
    );
    return existing.some(
      (item) => item.user_id === userId && item.spot_id === spotId
    );
  }

  return false;
}

export async function fetchUserGalleryCount(userId: string): Promise<number> {
  if (!userId) return 0;

  const { count, error } = await supabase
    .from('user_gallery_items')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId);

  if (!error && typeof count === 'number') {
    return count;
  }

  if (isMissingGalleryOrTagTableError(error)) {
    const existing = await readJsonStorage<RawUserGalleryItemRow[]>(
      LOCAL_GALLERY_ITEMS_KEY,
      []
    );
    return existing.filter((item) => item.user_id === userId).length;
  }

  return 0;
}

export async function fetchSpotTagsMap(
  spotIds: string[]
): Promise<Map<string, SpotTagRecord[]>> {
  const result = new Map<string, SpotTagRecord[]>();
  const uniqueSpotIds = Array.from(
    new Set(spotIds.filter((id) => typeof id === 'string' && id.length > 0))
  );
  if (uniqueSpotIds.length === 0) return result;

  let rawRows: SpotTagRecord[] = [];
  const { data, error } = await supabase
    .from('spot_tags')
    .select('id, spot_id, tagged_user_id, tagged_by, created_at')
    .in('spot_id', uniqueSpotIds)
    .order('created_at', { ascending: true });

  if (!error && Array.isArray(data)) {
    rawRows = data as SpotTagRecord[];
  } else if (isMissingGalleryOrTagTableError(error)) {
    const localRows = await readJsonStorage<SpotTagRecord[]>(
      LOCAL_SPOT_TAGS_KEY,
      []
    );
    const idSet = new Set(uniqueSpotIds);
    rawRows = localRows.filter((row) => idSet.has(row.spot_id));
  } else {
    return result;
  }

  if (rawRows.length === 0) return result;

  const profileIds: string[] = [];
  for (const row of rawRows) {
    profileIds.push(row.tagged_user_id, row.tagged_by);
  }
  const profileMap = await batchFetchProfileSnippets(profileIds);

  for (const row of rawRows) {
    const taggedProfile = profileMap.get(row.tagged_user_id);
    const taggerProfile = profileMap.get(row.tagged_by);
    const enriched: SpotTagRecord = {
      ...row,
      taggedUsername: taggedProfile?.username?.trim() || 'Teman party',
      taggerUsername: taggerProfile?.username?.trim() || 'Teman party',
    };
    const bucket = result.get(row.spot_id);
    if (bucket) {
      bucket.push(enriched);
    } else {
      result.set(row.spot_id, [enriched]);
    }
  }

  return result;
}

export async function fetchUserGalleryShelfItems(
  userId: string
): Promise<{ items: GalleryShelfSpot[]; hasError: boolean }> {
  if (!userId) {
    return { items: [], hasError: false };
  }

  let rawGalleryRows: RawUserGalleryItemRow[] = [];
  const { data, error } = await supabase
    .from('user_gallery_items')
    .select('id, user_id, spot_id, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (!error && Array.isArray(data)) {
    rawGalleryRows = data as RawUserGalleryItemRow[];
  } else if (isMissingGalleryOrTagTableError(error)) {
    const localRows = await readJsonStorage<RawUserGalleryItemRow[]>(
      LOCAL_GALLERY_ITEMS_KEY,
      []
    );
    rawGalleryRows = localRows
      .filter((row) => row.user_id === userId)
      .sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
  } else {
    return { items: [], hasError: true };
  }

  if (rawGalleryRows.length === 0) {
    return { items: [], hasError: false };
  }

  const spotIds = Array.from(new Set(rawGalleryRows.map((row) => row.spot_id)));

  let { data: spotsData, error: spotsError } = await supabase
    .from('spots')
    .select(
      'id, party_id, user_id, place_name, caption, photo_url, category, latitude, longitude, area_name, unlock_at, created_at'
    )
    .in('id', spotIds);

  if (spotsError && isMissingUnlockAtColumnError(spotsError)) {
    const fallback = await supabase
      .from('spots')
      .select(
        'id, party_id, user_id, place_name, caption, photo_url, category, latitude, longitude, area_name, created_at'
      )
      .in('id', spotIds);
    spotsData = (fallback.data ?? []).map((row) => ({
      ...row,
      unlock_at: null,
    })) as unknown as typeof spotsData;
    spotsError = fallback.error;
  }

  if (spotsError || !Array.isArray(spotsData)) {
    return { items: [], hasError: true };
  }

  type RawSpotRow = {
    id: string;
    party_id: string;
    user_id: string;
    place_name: string;
    caption: string | null;
    photo_url: string;
    category?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    area_name: string | null;
    unlock_at?: string | null;
    created_at: string;
  };

  const spotsById = new Map<string, RawSpotRow>(
    (spotsData as RawSpotRow[]).map((s) => [s.id, s])
  );

  const [tagsBySpotId, authorProfiles] = await Promise.all([
    fetchSpotTagsMap(spotIds),
    batchFetchProfileSnippets(
      (spotsData as RawSpotRow[]).map((spot) => spot.user_id)
    ),
  ]);

  const resolved: GalleryShelfSpot[] = [];
  for (const row of rawGalleryRows) {
    const spotRow = spotsById.get(row.spot_id);
    if (!spotRow) continue;

    const authorProfile = authorProfiles.get(spotRow.user_id);
    const authorUsername = authorProfile?.username?.trim() || 'Penjelajah';
    const spotTags = tagsBySpotId.get(row.spot_id) ?? [];
    const tagForViewer = spotTags.find((tag) => tag.tagged_user_id === userId);
    const taggedUsernames = Array.from(
      new Set(
        spotTags
          .map((tag) => tag.taggedUsername?.trim())
          .filter((name): name is string => Boolean(name && name.length > 0))
      )
    );
    const isFromTag = Boolean(
      tagForViewer &&
        (tagForViewer.tagged_by !== userId || spotRow.user_id !== userId)
    );

    resolved.push({
      galleryItemId: row.id,
      spotId: row.spot_id,
      addedAt: row.created_at,
      spot: {
        ...spotRow,
        authorUsername,
        authorEquippedStamp: authorProfile?.equipped_stamp ?? null,
      },
      taggedByUserId: tagForViewer?.tagged_by ?? (isFromTag ? spotRow.user_id : null),
      taggedByUsername: isFromTag
        ? (tagForViewer?.taggerUsername?.trim() || authorUsername)
        : null,
      taggedUsernames,
      isFromTag,
    });
  }

  return { items: resolved, hasError: false };
}
