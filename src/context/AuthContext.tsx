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
import { Platform } from 'react-native';
import { COLORS } from '@/constants/theme';
import { useAlert } from '@/context/AlertContext';
import { registerPushTokenForUser } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';

export const MAX_USER_PARTIES = 3;
const ACTIVE_PARTY_STORAGE_PREFIX = 'jejak_active_party_';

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
  refreshParty: (options?: RefreshPartyOptions) => Promise<boolean>;
  switchActiveParty: (partyId: string) => Promise<boolean>;
  updateMyVibe: (vibe: VibeStatusInput | null) => Promise<boolean>;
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

function pickDefaultAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

async function fetchProfileForUser(targetUser: User): Promise<Profile | null> {
  const { data: existingProfile, error: selectError } = await supabase
    .from('profiles')
    .select(
      'id, username, avatar_color, avatar_url, vibe_emoji, vibe_text, vibe_expires_at, created_at'
    )
    .eq('id', targetUser.id)
    .maybeSingle();

  if (existingProfile) {
    return existingProfile as Profile;
  }

  if (selectError) {
    return null;
  }

  const meta = targetUser.user_metadata ?? {};
  const fallbackUsername =
    typeof meta.username === 'string' && meta.username.trim().length > 0
      ? meta.username.trim()
      : (targetUser.email?.split('@')[0] ?? 'Penjelajah');
  const fallbackColor =
    typeof meta.avatar_color === 'string' && meta.avatar_color.length > 0
      ? meta.avatar_color
      : pickDefaultAvatarColor(targetUser.id);

  const { data: createdProfile } = await supabase
    .from('profiles')
    .upsert(
      {
        id: targetUser.id,
        username: fallbackUsername,
        avatar_color: fallbackColor,
      },
      { onConflict: 'id' }
    )
    .select(
      'id, username, avatar_color, avatar_url, vibe_emoji, vibe_text, vibe_expires_at, created_at'
    )
    .maybeSingle();

  return (createdProfile as Profile | null) ?? null;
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
    .select('id, name, invite_code, max_members, created_by, created_at')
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
    const { data: profileRows } = await supabase
      .from('profiles')
      .select(
        'id, username, avatar_color, avatar_url, vibe_emoji, vibe_text, vibe_expires_at, created_at'
      )
      .in('id', userIds);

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

  const loadedUserIdRef = useRef<string | null>(null);
  const registeredPushUserIdRef = useRef<string | null>(null);
  const requestSeqRef = useRef<number>(0);
  const activePartyIdRef = useRef<string | null>(null);
  const currentMembershipIdRef = useRef<string | null>(null);
  const selfExitPartyIdRef = useRef<string | null>(null);
  const notifiedRemovedPartyIdRef = useRef<string | null>(null);

  const beginSelfPartyExit = useCallback((partyId: string) => {
    selfExitPartyIdRef.current = partyId;
  }, []);

  const clearSelfPartyExit = useCallback((partyId: string) => {
    if (selfExitPartyIdRef.current === partyId) {
      selfExitPartyIdRef.current = null;
    }
  }, []);

  const syncUserData = useCallback(async (targetUser: User, showLoading: boolean) => {
    const requestId = ++requestSeqRef.current;
    if (showLoading) {
      setIsLoading(true);
    }

    try {
      const [nextProfile, partyData] = await Promise.all([
        fetchProfileForUser(targetUser),
        fetchPartyForUser(targetUser.id),
      ]);

      if (requestSeqRef.current !== requestId) {
        return;
      }

      loadedUserIdRef.current = targetUser.id;
      setProfile(nextProfile);

      if (registeredPushUserIdRef.current !== targetUser.id) {
        registeredPushUserIdRef.current = targetUser.id;
        void registerPushTokenForUser(targetUser.id);
      }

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
  }, []);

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
        activePartyIdRef.current = null;
        currentMembershipIdRef.current = null;
        selfExitPartyIdRef.current = null;
        notifiedRemovedPartyIdRef.current = null;
        setProfile(null);
        setParty(null);
        setUserParties([]);
        setPartyMembers([]);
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

      setProfile(nextProfile);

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
    if (!activePartyId || !activeUserId) return;

    let isSubscribed = true;

    const channel = supabase
      .channel(`party-sync-${activePartyId}-${activeUserId}`)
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
      void supabase.removeChannel(channel);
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

  const signOut = useCallback(async () => {
    requestSeqRef.current += 1;
    loadedUserIdRef.current = null;
    registeredPushUserIdRef.current = null;
    activePartyIdRef.current = null;
    currentMembershipIdRef.current = null;
    selfExitPartyIdRef.current = null;
    notifiedRemovedPartyIdRef.current = null;
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
    setParty(null);
    setUserParties([]);
    setPartyMembers([]);
  }, []);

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
      refreshParty,
      switchActiveParty,
      updateMyVibe,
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
      refreshParty,
      switchActiveParty,
      updateMyVibe,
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
