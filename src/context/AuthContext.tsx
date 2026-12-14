import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session, User } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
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
import { AppState, Platform } from 'react-native';
import { isRetroAvatarId, RETRO_AVATARS } from '@/components/RetroAvatar';
import {
  normalizeCustomCategories,
  type PartyCustomCategory,
} from '@/constants/spotCategories';
import { COLORS } from '@/constants/theme';
import { useAlert } from '@/context/AlertContext';
import { withTimeout } from '@/lib/asyncTimeout';
import {
  ensureAndroidNotificationChannel,
  registerPushTokenForUser,
  unregisterPushTokenForUser,
} from '@/lib/notifications';
import {
  isMissingEquippedStampColumnError,
  type PassportStampId,
} from '@/lib/passportStamps';
import {
  createUniqueRealtimeChannel,
  releaseRealtimeChannel,
  supabase,
} from '@/lib/supabase';

export const MAX_USER_PARTIES = 3;
const ACTIVE_PARTY_STORAGE_PREFIX = 'jejak_active_party_';
const TUTORIAL_SEEN_STORAGE_PREFIX = 'jejak_tutorial_seen_';
const EQUIPPED_STAMP_STORAGE_PREFIX = 'jejak_equipped_stamp_';

export const VIBE_STATUS_OPTIONS = [
  { emoji: '☕', text: 'Lagi Ngopi' },
  { emoji: '🛵', text: 'Lagi OTW' },
  { emoji: '💻', text: 'Lagi Nugas' },
  { emoji: '🍽️', text: 'Cari Makan' },
  { emoji: '💤', text: 'Santai Dulu' },
] as const;

export type VibeStatusInput = {
  emoji: string;
  text: string;
};

export const AVATAR_COLORS = [
  COLORS.primary,
  COLORS.secondary,
  COLORS.gold,
  '#8E7DBE',
  '#5B8FB9',
] as const;

export interface Profile {
  id: string;
  username: string | null;
  avatar_color: string | null;
  avatar_url: string | null;
  vibe_emoji?: string | null;
  vibe_text?: string | null;
  vibe_expires_at?: string | null;
  equipped_stamp?: string | null;
  has_seen_tutorial?: boolean;
  created_at: string;
}

export function getActiveProfileVibe(
  profile?: Pick<Profile, 'vibe_emoji' | 'vibe_text' | 'vibe_expires_at'> | null
): { emoji: string; text: string } | null {
  if (!profile?.vibe_emoji || !profile.vibe_expires_at) {
    return null;
  }

  const expiresMs = new Date(profile.vibe_expires_at).getTime();
  if (Number.isNaN(expiresMs) || expiresMs <= Date.now()) {
    return null;
  }

  return {
    emoji: profile.vibe_emoji,
    text: profile.vibe_text?.trim() || '',
  };
}

export type PartyCapacityTier = 2 | 5 | 10 | 20;

export interface Party {
  id: string;
  name: string;
  invite_code: string;
  max_members: number;
  created_by: string;
  custom_categories?: PartyCustomCategory[];
  created_at: string;
}

export interface PartyMember {
  id: string;
  party_id: string;
  user_id: string;
  joined_at: string;
  profile: Profile | null;
}

export interface RefreshPartyOptions {
  silentExitAlert?: boolean;
  preferredPartyId?: string;
}

export interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  party: Party | null;
  activeParty: Party | null;
  userParties: Party[];
  partyMembers: PartyMember[];
  isLoading: boolean;
  hasSeenTutorialCached: boolean;
  tutorialCacheReady: boolean;
  markTutorialCompleted: () => Promise<void>;
  refreshParty: (options?: RefreshPartyOptions) => Promise<boolean>;
  switchActiveParty: (partyId: string) => Promise<boolean>;
  updateMyVibe: (vibe: VibeStatusInput | null) => Promise<boolean>;
  updateEquippedStamp: (stampId: PassportStampId | null) => Promise<boolean>;
  updatePartyCustomCategories: (
    categories: PartyCustomCategory[]
  ) => Promise<PartyCustomCategory[]>;
  beginSelfPartyExit: (partyId: string) => void;
  clearSelfPartyExit: (partyId: string) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

async function readStoredActivePartyId(userId: string): Promise<string | null> {
  const key = `${ACTIVE_PARTY_STORAGE_PREFIX}${userId}`;
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage === 'undefined') return null;
      return localStorage.getItem(key);
    }
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

async function writeStoredActivePartyId(
  userId: string,
  partyId: string | null
): Promise<void> {
  const key = `${ACTIVE_PARTY_STORAGE_PREFIX}${userId}`;
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage === 'undefined') return;
      if (partyId) {
        localStorage.setItem(key, partyId);
      } else {
        localStorage.removeItem(key);
      }
      return;
    }

    if (partyId) {
      await SecureStore.setItemAsync(key, partyId);
    } else {
      await SecureStore.deleteItemAsync(key);
    }
  } catch {
    // Abaikan kegagalan penyimpanan lokal non-kritis.
  }
}

async function readStoredTutorialSeen(userId: string): Promise<boolean> {
  const key = `${TUTORIAL_SEEN_STORAGE_PREFIX}${userId}`;
  try {
    const value = await AsyncStorage.getItem(key);
    return value === 'true';
  } catch {
    return false;
  }
}

async function writeStoredTutorialSeen(
  userId: string,
  seen: boolean
): Promise<void> {
  const key = `${TUTORIAL_SEEN_STORAGE_PREFIX}${userId}`;
  try {
    if (seen) {
      await AsyncStorage.setItem(key, 'true');
    } else {
      await AsyncStorage.removeItem(key);
    }
  } catch {
    // Abaikan kegagalan cache tutorial lokal non-kritis.
  }
}

async function readStoredEquippedStamp(userId: string): Promise<string | null> {
  const key = `${EQUIPPED_STAMP_STORAGE_PREFIX}${userId}`;
  try {
    const value = await AsyncStorage.getItem(key);
    return value && value.trim().length > 0 ? value.trim() : null;
  } catch {
    return null;
  }
}

async function writeStoredEquippedStamp(
  userId: string,
  stampId: string | null
): Promise<void> {
  const key = `${EQUIPPED_STAMP_STORAGE_PREFIX}${userId}`;
  try {
    if (stampId) {
      await AsyncStorage.setItem(key, stampId);
    } else {
      await AsyncStorage.removeItem(key);
    }
  } catch {
    // Abaikan kegagalan cache lokal non-kritis.
  }
}

const SELF_PROFILE_SELECT_WITH_STAMP =
  'id, username, avatar_color, avatar_url, vibe_emoji, vibe_text, vibe_expires_at, equipped_stamp, has_seen_tutorial, created_at';
const SELF_PROFILE_SELECT_LEGACY =
  'id, username, avatar_color, avatar_url, vibe_emoji, vibe_text, vibe_expires_at, has_seen_tutorial, created_at';
const MEMBER_PROFILE_SELECT_WITH_STAMP =
  'id, username, avatar_color, avatar_url, vibe_emoji, vibe_text, vibe_expires_at, equipped_stamp, created_at';
const MEMBER_PROFILE_SELECT_LEGACY =
  'id, username, avatar_color, avatar_url, vibe_emoji, vibe_text, vibe_expires_at, created_at';

function pickDefaultAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function normalizeProfileRow(raw: unknown): Profile | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.id !== 'string') return null;

  return {
    id: row.id,
    username: typeof row.username === 'string' ? row.username : null,
    avatar_color: typeof row.avatar_color === 'string' ? row.avatar_color : null,
    avatar_url: typeof row.avatar_url === 'string' ? row.avatar_url : null,
    vibe_emoji: typeof row.vibe_emoji === 'string' ? row.vibe_emoji : null,
    vibe_text: typeof row.vibe_text === 'string' ? row.vibe_text : null,
    vibe_expires_at:
      typeof row.vibe_expires_at === 'string' ? row.vibe_expires_at : null,
    equipped_stamp:
      typeof row.equipped_stamp === 'string' ? row.equipped_stamp : null,
    has_seen_tutorial:
      typeof row.has_seen_tutorial === 'boolean'
        ? row.has_seen_tutorial
        : undefined,
    created_at:
      typeof row.created_at === 'string'
        ? row.created_at
        : new Date().toISOString(),
  };
}

async function fetchProfileForUser(targetUser: User): Promise<Profile | null> {
  let { data: existingProfile, error: selectError } = await supabase
    .from('profiles')
    .select(SELF_PROFILE_SELECT_WITH_STAMP)
    .eq('id', targetUser.id)
    .maybeSingle();

  let usedStampFallback = false;
  if (selectError && isMissingEquippedStampColumnError(selectError)) {
    usedStampFallback = true;
    const fallback = await supabase
      .from('profiles')
      .select(SELF_PROFILE_SELECT_LEGACY)
      .eq('id', targetUser.id)
      .maybeSingle();
    existingProfile = fallback.data
      ? ({
          ...fallback.data,
          equipped_stamp: null,
        } as unknown as typeof existingProfile)
      : null;
    selectError = fallback.error;
  }

  if (existingProfile) {
    const normalized = normalizeProfileRow(existingProfile);
    if (normalized && usedStampFallback) {
      normalized.equipped_stamp = await readStoredEquippedStamp(targetUser.id);
    } else if (normalized) {
      void writeStoredEquippedStamp(
        targetUser.id,
        normalized.equipped_stamp ?? null
      );
    }
    return normalized;
  }

  if (selectError) {
    return null;
  }

  const meta = targetUser.user_metadata ?? {};
  const fallbackUsername =
    typeof meta.username === 'string' && meta.username.trim().length > 0
      ? meta.username.trim()
      : (targetUser.email?.split('@')[0] ?? 'Penjelajah');
  const defaultAvatarIndex =
    Math.abs(
      Array.from(targetUser.id).reduce(
        (acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0,
        0
      )
    ) % RETRO_AVATARS.length;
  const fallbackAvatarId =
    typeof meta.avatar_url === 'string' && isRetroAvatarId(meta.avatar_url)
      ? meta.avatar_url
      : RETRO_AVATARS[defaultAvatarIndex].id;
  const fallbackColor =
    typeof meta.avatar_color === 'string' && meta.avatar_color.length > 0
      ? meta.avatar_color
      : pickDefaultAvatarColor(targetUser.id);

  let { data: createdProfile, error: upsertError } = await supabase
    .from('profiles')
    .upsert(
      {
        id: targetUser.id,
        username: fallbackUsername,
        avatar_url: fallbackAvatarId,
        avatar_color: fallbackColor,
        has_seen_tutorial: false,
      },
      { onConflict: 'id' }
    )
    .select(SELF_PROFILE_SELECT_WITH_STAMP)
    .maybeSingle();

  if (upsertError && isMissingEquippedStampColumnError(upsertError)) {
    const fallbackCreate = await supabase
      .from('profiles')
      .upsert(
        {
          id: targetUser.id,
          username: fallbackUsername,
          avatar_url: fallbackAvatarId,
          avatar_color: fallbackColor,
          has_seen_tutorial: false,
        },
        { onConflict: 'id' }
      )
      .select(SELF_PROFILE_SELECT_LEGACY)
      .maybeSingle();
    createdProfile = fallbackCreate.data
      ? ({
          ...fallbackCreate.data,
          equipped_stamp: null,
        } as unknown as typeof createdProfile)
      : null;
  }

  return normalizeProfileRow(createdProfile);
}

type FetchPartyResult =
  | {
      status: 'ok';
      party: Party;
      userParties: Party[];
      members: PartyMember[];
    }
  | {
      status: 'none';
    }
  | {
      status: 'error';
    };

async function fetchPartyForUser(
  userId: string,
  preferredPartyId?: string | null
): Promise<FetchPartyResult> {
  const { data: memberships, error: membershipError } = await supabase
    .from('party_members')
    .select('party_id, joined_at')
    .eq('user_id', userId)
    .order('joined_at', { ascending: false });

  if (membershipError) {
    return { status: 'error' };
  }

  if (!memberships || memberships.length === 0) {
    await writeStoredActivePartyId(userId, null);
    return { status: 'none' };
  }

  const orderedPartyIds = memberships.map((item) => item.party_id);
  const { data: partyRows, error: partyError } = await supabase
    .from('parties')
    .select(
      'id, name, invite_code, max_members, created_by, custom_categories, created_at'
    )
    .in('id', orderedPartyIds);

  if (partyError) {
    return { status: 'error' };
  }

  if (!partyRows || partyRows.length === 0) {
    return { status: 'none' };
  }

  const partyById = new Map<string, Party>();
  for (const row of partyRows) {
    partyById.set(row.id, {
      ...(row as Party),
      created_by: typeof row.created_by === 'string' ? row.created_by : '',
      custom_categories: normalizeCustomCategories(
        (row as { custom_categories?: unknown }).custom_categories
      ),
      max_members:
        typeof row.max_members === 'number' && row.max_members > 0
          ? row.max_members
          : 5,
    });
  }

  const userParties: Party[] = [];
  for (const partyId of orderedPartyIds) {
    const partyItem = partyById.get(partyId);
    if (partyItem) {
      userParties.push(partyItem);
    }
    if (userParties.length >= MAX_USER_PARTIES) {
      break;
    }
  }

  if (userParties.length === 0) {
    return { status: 'none' };
  }

  const storedPartyId =
    preferredPartyId ?? (await readStoredActivePartyId(userId));
  const resolvedActiveParty =
    (storedPartyId
      ? userParties.find((item) => item.id === storedPartyId)
      : undefined) ?? userParties[0];

  await writeStoredActivePartyId(userId, resolvedActiveParty.id);

  const { data: rawMembers } = await supabase
    .from('party_members')
    .select('id, party_id, user_id, joined_at')
    .eq('party_id', resolvedActiveParty.id)
    .order('joined_at', { ascending: true });

  const memberRows = rawMembers ?? [];
  const userIds = memberRows.map((m) => m.user_id);

  let profilesById = new Map<string, Profile>();
  if (userIds.length > 0) {
    let { data: profileRows, error: membersProfilesError } = await supabase
      .from('profiles')
      .select(MEMBER_PROFILE_SELECT_WITH_STAMP)
      .in('id', userIds);

    if (
      membersProfilesError &&
      isMissingEquippedStampColumnError(membersProfilesError)
    ) {
      const fallback = await supabase
        .from('profiles')
        .select(MEMBER_PROFILE_SELECT_LEGACY)
        .in('id', userIds);
      profileRows = (fallback.data ?? []).map((row) => ({
        ...row,
        equipped_stamp: null,
      })) as unknown as typeof profileRows;
    }

    if (profileRows) {
      profilesById = new Map(
        (profileRows as Profile[]).map((item) => [item.id, item])
      );
    }
  }

  const members: PartyMember[] = memberRows.map((row) => ({
    id: row.id,
    party_id: row.party_id,
    user_id: row.user_id,
    joined_at: row.joined_at,
    profile: profilesById.get(row.user_id) ?? null,
  }));

  return {
    status: 'ok',
    party: resolvedActiveParty,
    userParties,
    members,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { showAlert } = useAlert();
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [party, setParty] = useState<Party | null>(null);
  const [userParties, setUserParties] = useState<Party[]>([]);
  const [partyMembers, setPartyMembers] = useState<PartyMember[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [hasSeenTutorialCached, setHasSeenTutorialCached] = useState(false);
  const [tutorialCacheReady, setTutorialCacheReady] = useState(false);

  const loadedUserIdRef = useRef<string | null>(null);
  const registeredPushUserIdRef = useRef<string | null>(null);
  const pushRegistrationInFlightRef = useRef<string | null>(null);
  const requestSeqRef = useRef<number>(0);
  const activePartyIdRef = useRef<string | null>(null);
  const currentMembershipIdRef = useRef<string | null>(null);
  const selfExitPartyIdRef = useRef<string | null>(null);
  const notifiedRemovedPartyIdRef = useRef<string | null>(null);
  const hasSeenTutorialCachedRef = useRef<boolean>(false);

  useEffect(() => {
    hasSeenTutorialCachedRef.current = hasSeenTutorialCached;
  }, [hasSeenTutorialCached]);

  const beginSelfPartyExit = useCallback((partyId: string) => {
    selfExitPartyIdRef.current = partyId;
  }, []);

  const clearSelfPartyExit = useCallback((partyId: string) => {
    if (selfExitPartyIdRef.current === partyId) {
      selfExitPartyIdRef.current = null;
    }
  }, []);

  const ensurePushRegistration = useCallback((userId: string) => {
    if (
      !userId ||
      registeredPushUserIdRef.current === userId ||
      pushRegistrationInFlightRef.current === userId
    ) {
      return;
    }

    pushRegistrationInFlightRef.current = userId;
    void registerPushTokenForUser(userId).then((token) => {
      if (pushRegistrationInFlightRef.current === userId) {
        pushRegistrationInFlightRef.current = null;
      }
      if (token && loadedUserIdRef.current === userId) {
        registeredPushUserIdRef.current = userId;
      }
    });
  }, []);

  useEffect(() => {
    void ensureAndroidNotificationChannel();
  }, []);

  const syncUserData = useCallback(async (targetUser: User, showLoading: boolean) => {
    const requestId = ++requestSeqRef.current;
    if (showLoading) {
      setIsLoading(true);
    }

    try {
      const [nextProfileRaw, partyData, cachedSeen] = await Promise.all([
        fetchProfileForUser(targetUser),
        fetchPartyForUser(targetUser.id),
        readStoredTutorialSeen(targetUser.id),
      ]);

      if (requestSeqRef.current !== requestId) {
        return;
      }

      loadedUserIdRef.current = targetUser.id;
      let resolvedProfile = nextProfileRaw;

      if (resolvedProfile?.has_seen_tutorial === true && !cachedSeen) {
        void writeStoredTutorialSeen(targetUser.id, true);
      }

      if (cachedSeen && resolvedProfile?.has_seen_tutorial === false) {
        resolvedProfile = { ...resolvedProfile, has_seen_tutorial: true };
        void supabase
          .from('profiles')
          .update({ has_seen_tutorial: true })
          .eq('id', targetUser.id);
      }

      const effectiveCachedSeen =
        cachedSeen || resolvedProfile?.has_seen_tutorial === true;

      setProfile(resolvedProfile);
      setHasSeenTutorialCached(effectiveCachedSeen);
      setTutorialCacheReady(true);

      ensurePushRegistration(targetUser.id);

      if (partyData.status === 'ok') {
        const myMembership = partyData.members.find(
          (m) => m.user_id === targetUser.id
        );
        activePartyIdRef.current = partyData.party.id;
        currentMembershipIdRef.current = myMembership?.id ?? null;
        notifiedRemovedPartyIdRef.current = null;
        setParty(partyData.party);
        setUserParties(partyData.userParties);
        setPartyMembers(partyData.members);
      } else if (partyData.status === 'none') {
        activePartyIdRef.current = null;
        currentMembershipIdRef.current = null;
        setParty(null);
        setUserParties([]);
        setPartyMembers([]);
      }
    } finally {
      if (requestSeqRef.current === requestId) {
        setIsLoading(false);
      }
    }
  }, [ensurePushRegistration]);

  useEffect(() => {
    let isMounted = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!isMounted) return;

      setSession(nextSession);

      if (!nextSession?.user) {
        requestSeqRef.current += 1;
        loadedUserIdRef.current = null;
        registeredPushUserIdRef.current = null;
        pushRegistrationInFlightRef.current = null;
        activePartyIdRef.current = null;
        currentMembershipIdRef.current = null;
        selfExitPartyIdRef.current = null;
        notifiedRemovedPartyIdRef.current = null;
        setProfile(null);
        setParty(null);
        setUserParties([]);
        setPartyMembers([]);
        setHasSeenTutorialCached(false);
        setTutorialCacheReady(false);
        setIsLoading(false);
        return;
      }

      if (
        event === 'TOKEN_REFRESHED' &&
        loadedUserIdRef.current === nextSession.user.id
      ) {
        return;
      }

      const isNewUser = loadedUserIdRef.current !== nextSession.user.id;
      void syncUserData(nextSession.user, isNewUser);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [syncUserData]);

  const refreshParty = useCallback(
    async (options?: RefreshPartyOptions): Promise<boolean> => {
      const currentUser = session?.user;
      const previousPartyId = activePartyIdRef.current;

      if (!currentUser) {
        activePartyIdRef.current = null;
        currentMembershipIdRef.current = null;
        setParty(null);
        setUserParties([]);
        setPartyMembers([]);
        return false;
      }

      const [nextProfile, partyData] = await Promise.all([
        fetchProfileForUser(currentUser),
        fetchPartyForUser(currentUser.id, options?.preferredPartyId),
      ]);

      setProfile((prev) => {
        if (!nextProfile) return prev;
        if (
          (prev?.has_seen_tutorial === true ||
            hasSeenTutorialCachedRef.current) &&
          nextProfile.has_seen_tutorial === false
        ) {
          return { ...nextProfile, has_seen_tutorial: true };
        }
        return nextProfile;
      });

      if (partyData.status === 'error') {
        return Boolean(previousPartyId);
      }

      if (partyData.status === 'ok') {
        const previousStillExists = previousPartyId
          ? partyData.userParties.some((p) => p.id === previousPartyId)
          : true;

        if (
          previousPartyId &&
          !previousStillExists &&
          !options?.silentExitAlert &&
          selfExitPartyIdRef.current !== previousPartyId &&
          notifiedRemovedPartyIdRef.current !== previousPartyId
        ) {
          notifiedRemovedPartyIdRef.current = previousPartyId;
          showAlert({
            title: 'Info Party',
            message:
              'Kamu sudah tidak tergabung di party ini atau party telah dibubarkan.',
          });
        }

        if (selfExitPartyIdRef.current === previousPartyId) {
          selfExitPartyIdRef.current = null;
        }

        const myMembership = partyData.members.find(
          (m) => m.user_id === currentUser.id
        );
        activePartyIdRef.current = partyData.party.id;
        currentMembershipIdRef.current = myMembership?.id ?? null;
        if (partyData.party.id !== previousPartyId && !previousStillExists) {
          // Biarkan state removal alert tetap terekam agar tidak muncul ganda.
        } else {
          notifiedRemovedPartyIdRef.current = null;
        }
        setParty(partyData.party);
        setUserParties(partyData.userParties);
        setPartyMembers(partyData.members);
        return true;
      }

      activePartyIdRef.current = null;
      currentMembershipIdRef.current = null;
      setParty(null);
      setUserParties([]);
      setPartyMembers([]);

      if (
        previousPartyId &&
        !options?.silentExitAlert &&
        selfExitPartyIdRef.current !== previousPartyId &&
        notifiedRemovedPartyIdRef.current !== previousPartyId
      ) {
        notifiedRemovedPartyIdRef.current = previousPartyId;
        showAlert({
          title: 'Info Party',
          message:
            'Kamu sudah tidak tergabung di party ini atau party telah dibubarkan.',
        });
      }

      if (selfExitPartyIdRef.current === previousPartyId) {
        selfExitPartyIdRef.current = null;
      }

      return false;
    },
    [session?.user, showAlert]
  );

  const activePartyId = party?.id ?? null;
  const activeUserId = session?.user?.id ?? null;

  useEffect(() => {
    if (!activeUserId || Platform.OS === 'web') return;

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        ensurePushRegistration(activeUserId);
      }
    });

    return () => {
      subscription.remove();
    };
  }, [activeUserId, ensurePushRegistration]);

  useEffect(() => {
    if (!activePartyId || !activeUserId) return;

    let isSubscribed = true;

    const channel = createUniqueRealtimeChannel(
      `party-sync-${activePartyId}-${activeUserId}`
    )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'parties',
          filter: `id=eq.${activePartyId}`,
        },
        (payload) => {
          if (!isSubscribed) return;
          const updatedRow = payload.new as {
            id?: string;
            name?: string;
            max_members?: number;
            custom_categories?: unknown;
          } | null;
          if (!updatedRow || updatedRow.id !== activePartyId) {
            return;
          }

          const nextCategories = normalizeCustomCategories(
            updatedRow.custom_categories
          );
          setParty((prev) =>
            prev && prev.id === activePartyId
              ? {
                  ...prev,
                  name: updatedRow.name ?? prev.name,
                  max_members:
                    typeof updatedRow.max_members === 'number' &&
                    updatedRow.max_members > 0
                      ? updatedRow.max_members
                      : prev.max_members,
                  custom_categories: nextCategories,
                }
              : prev
          );
          setUserParties((prev) =>
            prev.map((item) =>
              item.id === activePartyId
                ? {
                    ...item,
                    name: updatedRow.name ?? item.name,
                    max_members:
                      typeof updatedRow.max_members === 'number' &&
                      updatedRow.max_members > 0
                        ? updatedRow.max_members
                        : item.max_members,
                    custom_categories: nextCategories,
                  }
                : item
            )
          );
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'parties',
          filter: `id=eq.${activePartyId}`,
        },
        () => {
          if (!isSubscribed) return;
          void refreshParty();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'party_members',
          filter: `party_id=eq.${activePartyId}`,
        },
        (payload) => {
          if (!isSubscribed) return;
          const oldRow = payload.old as {
            id?: string;
            user_id?: string;
          } | null;

          const removedCurrentUser =
            oldRow?.user_id === activeUserId ||
            (Boolean(oldRow?.id) &&
              currentMembershipIdRef.current !== null &&
              oldRow?.id === currentMembershipIdRef.current);
          const hasUnknownOldRow = !oldRow?.user_id && !oldRow?.id;

          if (removedCurrentUser || hasUnknownOldRow) {
            void refreshParty();
            return;
          }

          void refreshParty({ silentExitAlert: true });
        }
      )
      .subscribe();

    return () => {
      isSubscribed = false;
      releaseRealtimeChannel(channel);
    };
  }, [activePartyId, activeUserId, refreshParty]);

  const switchActiveParty = useCallback(
    async (partyId: string): Promise<boolean> => {
      const currentUser = session?.user;
      if (!currentUser) return false;

      await writeStoredActivePartyId(currentUser.id, partyId);
      return refreshParty({
        preferredPartyId: partyId,
        silentExitAlert: true,
      });
    },
    [session?.user, refreshParty]
  );

  const updateMyVibe = useCallback(
    async (vibe: VibeStatusInput | null): Promise<boolean> => {
      const currentUser = session?.user;
      if (!currentUser) return false;

      const nextEmoji = vibe?.emoji ?? null;
      const nextText = vibe?.text ?? null;
      const nextExpiresAt = vibe
        ? new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString()
        : null;

      const previousProfile = profile;
      const previousMembers = partyMembers;

      setProfile((prev) =>
        prev
          ? {
              ...prev,
              vibe_emoji: nextEmoji,
              vibe_text: nextText,
              vibe_expires_at: nextExpiresAt,
            }
          : prev
      );
      setPartyMembers((prev) =>
        prev.map((member) =>
          member.user_id === currentUser.id && member.profile
            ? {
                ...member,
                profile: {
                  ...member.profile,
                  vibe_emoji: nextEmoji,
                  vibe_text: nextText,
                  vibe_expires_at: nextExpiresAt,
                },
              }
            : member
        )
      );

      try {
        const { error } = await supabase
          .from('profiles')
          .update({
            vibe_emoji: nextEmoji,
            vibe_text: nextText,
            vibe_expires_at: nextExpiresAt,
          })
          .eq('id', currentUser.id);

        if (error) {
          throw error;
        }
        return true;
      } catch {
        setProfile(previousProfile);
        setPartyMembers(previousMembers);
        showAlert({
          title: 'Gagal Mengatur Status',
          message: 'Status vibe belum tersimpan. Coba lagi sebentar ya.',
        });
        return false;
      }
    },
    [session?.user, profile, partyMembers, showAlert]
  );

  const updateEquippedStamp = useCallback(
    async (stampId: PassportStampId | null): Promise<boolean> => {
      const currentUser = session?.user;
      if (!currentUser) return false;

      const previousProfile = profile;
      const previousMembers = partyMembers;

      setProfile((prev) =>
        prev ? { ...prev, equipped_stamp: stampId } : prev
      );
      setPartyMembers((prev) =>
        prev.map((member) =>
          member.user_id === currentUser.id && member.profile
            ? {
                ...member,
                profile: {
                  ...member.profile,
                  equipped_stamp: stampId,
                },
              }
            : member
        )
      );

      try {
        const { error } = await supabase
          .from('profiles')
          .update({ equipped_stamp: stampId })
          .eq('id', currentUser.id);

        if (error) {
          if (isMissingEquippedStampColumnError(error)) {
            await writeStoredEquippedStamp(currentUser.id, stampId);
            return true;
          }
          throw error;
        }

        await writeStoredEquippedStamp(currentUser.id, stampId);
        return true;
      } catch {
        setProfile(previousProfile);
        setPartyMembers(previousMembers);
        showAlert({
          title: 'Gagal Memasang Stempel',
          message: 'Stempel paspor belum tersimpan. Coba lagi sebentar ya.',
        });
        return false;
      }
    },
    [session?.user, profile, partyMembers, showAlert]
  );

  const updatePartyCustomCategories = useCallback(
    async (
      categories: PartyCustomCategory[]
    ): Promise<PartyCustomCategory[]> => {
      const currentUser = session?.user;
      if (!currentUser || !party || party.created_by !== currentUser.id) {
        throw new Error(
          'Hanya ketua party yang bisa memperbarui kategori party.'
        );
      }

      const normalized = normalizeCustomCategories(categories);
      const targetPartyId = party.id;

      const { data, error } = await supabase
        .from('parties')
        .update({ custom_categories: normalized })
        .eq('id', targetPartyId)
        .select('id, custom_categories')
        .maybeSingle();

      if (error || !data) {
        throw new Error(
          'Gagal menyimpan kategori ke database. Pastikan izin update tabel parties aktif.'
        );
      }

      const confirmedCategories = normalizeCustomCategories(
        (data as { custom_categories?: unknown }).custom_categories
      );

      setParty((prev) =>
        prev && prev.id === targetPartyId
          ? { ...prev, custom_categories: confirmedCategories }
          : prev
      );
      setUserParties((prev) =>
        prev.map((item) =>
          item.id === targetPartyId
            ? { ...item, custom_categories: confirmedCategories }
            : item
        )
      );

      return confirmedCategories;
    },
    [session?.user, party]
  );

  const markTutorialCompleted = useCallback(async () => {
    const currentUser = session?.user;
    if (!currentUser) return;

    setHasSeenTutorialCached(true);
    setTutorialCacheReady(true);
    setProfile((prev) =>
      prev ? { ...prev, has_seen_tutorial: true } : prev
    );

    await writeStoredTutorialSeen(currentUser.id, true);

    try {
      await supabase
        .from('profiles')
        .update({ has_seen_tutorial: true })
        .eq('id', currentUser.id);
    } catch {
      // Cache lokal tetap terjaga bila koneksi sedang bermasalah.
    }
  }, [session?.user]);

  const signOut = useCallback(async () => {
    const currentUserId = loadedUserIdRef.current ?? session?.user?.id ?? null;

    requestSeqRef.current += 1;
    loadedUserIdRef.current = null;
    registeredPushUserIdRef.current = null;
    pushRegistrationInFlightRef.current = null;
    activePartyIdRef.current = null;
    currentMembershipIdRef.current = null;
    selfExitPartyIdRef.current = null;
    notifiedRemovedPartyIdRef.current = null;

    if (currentUserId) {
      await withTimeout(
        unregisterPushTokenForUser(currentUserId),
        3_500,
        'LOGOUT_PUSH_CLEANUP_TIMEOUT'
      ).catch(() => {});
    }

    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
    setParty(null);
    setUserParties([]);
    setPartyMembers([]);
    setHasSeenTutorialCached(false);
    setTutorialCacheReady(false);
  }, [session]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      party,
      activeParty: party,
      userParties,
      partyMembers,
      isLoading,
      hasSeenTutorialCached,
      tutorialCacheReady,
      markTutorialCompleted,
      refreshParty,
      switchActiveParty,
      updateMyVibe,
      updateEquippedStamp,
      updatePartyCustomCategories,
      beginSelfPartyExit,
      clearSelfPartyExit,
      signOut,
    }),
    [
      session,
      profile,
      party,
      userParties,
      partyMembers,
      isLoading,
      hasSeenTutorialCached,
      tutorialCacheReady,
      markTutorialCompleted,
      refreshParty,
      switchActiveParty,
      updateMyVibe,
      updateEquippedStamp,
      updatePartyCustomCategories,
      beginSelfPartyExit,
      clearSelfPartyExit,
      signOut,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return context;
}
