import { supabase } from '@/lib/supabase';

export const GLOBAL_SPOT_WARNING_THRESHOLD = 3800;
export const GLOBAL_SPOT_LIMIT_THRESHOLD = 4500;

export type CleanupTimeRange = 'older_than_7d' | 'older_than_30d' | 'all';

/**
 * Extracts the storage object key inside the `spot-photos` bucket from a URL.
 */
export function extractSpotStoragePath(photoUrl: string): string | null {
  const marker = '/spot-photos/';
  const index = photoUrl.indexOf(marker);
  if (index === -1) {
    return null;
  }

  const rawPath = photoUrl.slice(index + marker.length).split('?')[0];
  if (!rawPath) return null;

  try {
    return decodeURIComponent(rawPath);
  } catch {
    return rawPath;
  }
}

/**
 * Queries global active spot count using Supabase RPC `get_global_spot_count`.
 */
export async function fetchGlobalSpotCount(): Promise<number | null> {
  try {
    const { data, error } = await supabase.rpc('get_global_spot_count');
    if (error) {
      return null;
    }

    const parsed =
      typeof data === 'number'
        ? data
        : typeof data === 'string'
          ? Number(data)
          : null;

    return parsed !== null && Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Deletes party spots matching the selected time range: first removes files
 * from the `spot-photos` bucket, then deletes the rows from `spots`.
 */
export async function cleanupPartySpots(
  partyId: string,
  range: CleanupTimeRange
): Promise<number> {
  let query = supabase
    .from('spots')
    .select('id, photo_url, created_at')
    .eq('party_id', partyId);

  if (range === 'older_than_7d') {
    const cutoff = new Date(
      Date.now() - 7 * 24 * 60 * 60 * 1000
    ).toISOString();
    query = query.lt('created_at', cutoff);
  } else if (range === 'older_than_30d') {
    const cutoff = new Date(
      Date.now() - 30 * 24 * 60 * 60 * 1000
    ).toISOString();
    query = query.lt('created_at', cutoff);
  }

  const { data: matchingSpots, error: fetchError } = await query;
  if (fetchError || !matchingSpots) {
    throw fetchError ?? new Error('Gagal membaca daftar foto party.');
  }

  const spotIds: string[] = [];
  const pathSet = new Set<string>();

  for (const row of matchingSpots) {
    if (typeof row.id === 'string') {
      spotIds.push(row.id);
    }
    if (typeof row.photo_url === 'string') {
      const storagePath = extractSpotStoragePath(row.photo_url);
      if (storagePath) {
        pathSet.add(storagePath);
      }
    }
  }

  if (range === 'all') {
    try {
      const { data: bucketFiles } = await supabase.storage
        .from('spot-photos')
        .list(partyId, { limit: 1000 });

      if (bucketFiles && bucketFiles.length > 0) {
        for (const file of bucketFiles) {
          if (file.name && file.id !== null) {
            pathSet.add(`${partyId}/${file.name}`);
          }
        }
      }
    } catch {
      // Tetap lanjut menghapus path yang diperoleh dari URL spots.
    }
  }

  const storagePaths = Array.from(pathSet);
  if (storagePaths.length > 0) {
    const STORAGE_CHUNK_SIZE = 100;
    for (let i = 0; i < storagePaths.length; i += STORAGE_CHUNK_SIZE) {
      const chunk = storagePaths.slice(i, i + STORAGE_CHUNK_SIZE);
      const { error: removeError } = await supabase.storage
        .from('spot-photos')
        .remove(chunk);

      if (removeError) {
        throw removeError;
      }
    }
  }

  if (spotIds.length === 0) {
    return 0;
  }

  let deletedCount = 0;
  const SPOT_CHUNK_SIZE = 150;
  for (let i = 0; i < spotIds.length; i += SPOT_CHUNK_SIZE) {
    const chunk = spotIds.slice(i, i + SPOT_CHUNK_SIZE);
    const { error: deleteError } = await supabase
      .from('spots')
      .delete()
      .eq('party_id', partyId)
      .in('id', chunk);

    if (deleteError) {
      throw deleteError;
    }
    deletedCount += chunk.length;
  }

  return deletedCount;
}
