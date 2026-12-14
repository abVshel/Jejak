import { createClient, type SupportedStorage } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { AppState, Platform } from 'react-native';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'Missing Supabase credentials. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in your .env file.'
  );
}

/**
 * Custom storage adapter backed by Expo SecureStore on iOS/Android,
 * with a safe localStorage fallback on web and no-op during SSR.
 */
const ExpoSecureStoreAdapter: SupportedStorage = {
  getItem: async (key: string): Promise<string | null> => {
    if (Platform.OS === 'web') {
      if (typeof localStorage === 'undefined') {
        return null;
      }
      return localStorage.getItem(key);
    }
    return SecureStore.getItemAsync(key);
  },
  setItem: async (key: string, value: string): Promise<void> => {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, value);
      }
      return;
    }
    await SecureStore.setItemAsync(key, value);
  },
  removeItem: async (key: string): Promise<void> => {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
      }
      return;
    }
    await SecureStore.deleteItemAsync(key);
  },
};

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: ExpoSecureStoreAdapter,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: Platform.OS === 'web',
  },
});

let realtimeChannelCounter = 0;

/**
 * Creates a fresh Realtime channel with a unique topic per effect cycle so rapid
 * remounts or asynchronous cleanups never reuse an already-subscribed channel.
 */
export function createUniqueRealtimeChannel(baseTopic: string) {
  realtimeChannelCounter += 1;
  return supabase.channel(
    `${baseTopic}-${Date.now()}-${realtimeChannelCounter}`
  );
}

/**
 * Unsubscribes and removes a Realtime channel on cleanup, falling back to a direct
 * teardown if unsubscribe resolves outside an 'ok' status.
 */
export function releaseRealtimeChannel(
  channel: ReturnType<typeof supabase.channel>
): void {
  void supabase
    .removeChannel(channel)
    .then((status) => {
      if (status !== 'ok') {
        channel.teardown();
      }
    })
    .catch(() => {
      channel.teardown();
    });
}

if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      void supabase.auth.startAutoRefresh();
    } else {
      void supabase.auth.stopAutoRefresh();
    }
  });
}
