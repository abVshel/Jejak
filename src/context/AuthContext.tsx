import type { Session, User } from '@supabase/supabase-js';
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
import { COLORS } from '@/constants/theme';
import { useAlert } from '@/context/AlertContext';
import { supabase } from '@/lib/supabase';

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
  created_at: string;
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
}

export interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  party: Party | null;
  partyMembers: PartyMember[];
  isLoading: boolean;
  refreshParty: (options?: RefreshPartyOptions) => Promise<boolean>;
  beginSelfPartyExit: (partyId: string) => void;
  clearSelfPartyExit: (partyId: string) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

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
    .select('id, username, avatar_color, avatar_url, created_at')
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
    .select('id, username, avatar_color, avatar_url, created_at')
    .maybeSingle();

  return (createdProfile as Profile | null) ?? null;
}

type FetchPartyResult =
  | {
      status: 'ok';
      party: Party;
      members: PartyMember[];
    }
  | {
      status: 'none';
    }
  | {
      status: 'error';
    };

async function fetchPartyForUser(userId: string): Promise<FetchPartyResult> {
  const { data: membership, error: membershipError } = await supabase
    .from('party_members')
    .select('party_id')
    .eq('user_id', userId)
    .order('joined_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (membershipError) {
    return { status: 'error' };
  }

  if (!membership?.party_id) {
    return { status: 'none' };
  }

  const { data: partyRow, error: partyError } = await supabase
    .from('parties')
    .select('id, name, invite_code, max_members, created_by, created_at')
    .eq('id', membership.party_id)
    .maybeSingle();

  if (partyError) {
    return { status: 'error' };
  }

  if (!partyRow) {
    return { status: 'none' };
  }

  const normalizedParty: Party = {
    ...(partyRow as Party),
    max_members:
      typeof partyRow.max_members === 'number' && partyRow.max_members > 0
        ? partyRow.max_members
        : 5,
  };

  const { data: rawMembers } = await supabase
    .from('party_members')
    .select('id, party_id, user_id, joined_at')
    .eq('party_id', partyRow.id)
    .order('joined_at', { ascending: true });

  const memberRows = rawMembers ?? [];
  const userIds = memberRows.map((m) => m.user_id);

  let profilesById = new Map<string, Profile>();
  if (userIds.length > 0) {
    const { data: profileRows } = await supabase
      .from('profiles')
      .select('id, username, avatar_color, avatar_url, created_at')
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
    party: normalizedParty,
    members,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { showAlert } = useAlert();
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [party, setParty] = useState<Party | null>(null);
  const [partyMembers, setPartyMembers] = useState<PartyMember[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const loadedUserIdRef = useRef<string | null>(null);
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

      if (partyData.status === 'ok') {
        const myMembership = partyData.members.find(
          (m) => m.user_id === targetUser.id
        );
        activePartyIdRef.current = partyData.party.id;
        currentMembershipIdRef.current = myMembership?.id ?? null;
        notifiedRemovedPartyIdRef.current = null;
        setParty(partyData.party);
        setPartyMembers(partyData.members);
      } else if (partyData.status === 'none') {
        activePartyIdRef.current = null;
        currentMembershipIdRef.current = null;
        setParty(null);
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
        activePartyIdRef.current = null;
        currentMembershipIdRef.current = null;
        selfExitPartyIdRef.current = null;
        notifiedRemovedPartyIdRef.current = null;
        setProfile(null);
        setParty(null);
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
        setPartyMembers([]);
        return false;
      }

      const [nextProfile, partyData] = await Promise.all([
        fetchProfileForUser(currentUser),
        fetchPartyForUser(currentUser.id),
      ]);

      setProfile(nextProfile);

      if (partyData.status === 'error') {
        return Boolean(previousPartyId);
      }

      if (partyData.status === 'ok') {
        const myMembership = partyData.members.find(
          (m) => m.user_id === currentUser.id
        );
        activePartyIdRef.current = partyData.party.id;
        currentMembershipIdRef.current = myMembership?.id ?? null;
        notifiedRemovedPartyIdRef.current = null;
        setParty(partyData.party);
        setPartyMembers(partyData.members);
        return true;
      }

      activePartyIdRef.current = null;
      currentMembershipIdRef.current = null;
      setParty(null);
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

  const signOut = useCallback(async () => {
    requestSeqRef.current += 1;
    loadedUserIdRef.current = null;
    activePartyIdRef.current = null;
    currentMembershipIdRef.current = null;
    selfExitPartyIdRef.current = null;
    notifiedRemovedPartyIdRef.current = null;
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
    setParty(null);
    setPartyMembers([]);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      party,
      partyMembers,
      isLoading,
      refreshParty,
      beginSelfPartyExit,
      clearSelfPartyExit,
      signOut,
    }),
    [
      session,
      profile,
      party,
      partyMembers,
      isLoading,
      refreshParty,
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
