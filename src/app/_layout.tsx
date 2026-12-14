import {
  Silkscreen_400Regular,
  Silkscreen_700Bold,
} from '@expo-google-fonts/silkscreen';
import {
  SpaceMono_400Regular,
  SpaceMono_700Bold,
} from '@expo-google-fonts/space-mono';
import { useFonts } from 'expo-font';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import * as Notifications from 'expo-notifications';
import {
  Stack,
  useGlobalSearchParams,
  useRootNavigationState,
  useRouter,
  useSegments,
} from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as Updates from 'expo-updates';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';

import { JejakWelcomeSplash } from '@/components/JejakWelcomeSplash';
import { OnboardingSpotlightTour } from '@/components/OnboardingSpotlightTour';
import { RetroNotificationBanner } from '@/components/RetroNotificationBanner';
import { COLORS, FONTS } from '@/constants/theme';
import { AlertProvider } from '@/context/AlertContext';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import {
  type InAppPartyNotification,
  NotificationProvider,
  useNotifications,
} from '@/context/NotificationContext';
import {
  OnboardingTourProvider,
  useOnboardingTour,
} from '@/context/OnboardingTourContext';

void SplashScreen.preventAutoHideAsync().catch(() => {});

interface PendingNotificationTarget {
  spotId: string;
  partyId?: string;
}

function extractNotificationTarget(
  response: Notifications.NotificationResponse | null | undefined
): PendingNotificationTarget | null {
  const data = response?.notification.request.content.data as
    | Record<string, unknown>
    | undefined;
  if (!data || typeof data.spotId !== 'string' || !data.spotId.trim()) {
    return null;
  }

  return {
    spotId: data.spotId.trim(),
    partyId:
      typeof data.partyId === 'string' && data.partyId.trim().length > 0
        ? data.partyId.trim()
        : undefined,
  };
}

function RootNavigator({ fontsReady }: { fontsReady: boolean }) {
  const {
    session,
    party,
    userParties,
    switchActiveParty,
    profile,
    isLoading,
    hasSeenTutorialCached,
    tutorialCacheReady,
    markTutorialCompleted,
  } = useAuth();
  const { activeBanner, dismissBanner, markAsRead } = useNotifications();
  const {
    welcomeSplashDone,
    markWelcomeSplashDone,
    tourMode,
    autoTriggeredThisSession,
    startAutoTour,
    closeTour,
  } = useOnboardingTour();
  const [splashDismissed, setSplashDismissed] = useState(false);
  const pendingNotificationTargetRef =
    useRef<PendingNotificationTarget | null>(null);
  const readyForNotificationNavRef = useRef(false);
  const segments = useSegments();
  const params = useGlobalSearchParams<{ mode?: string }>();
  const router = useRouter();
  const rootNavigationState = useRootNavigationState();
  const isNavigationReady = Boolean(rootNavigationState?.key);
  const isIndexTabFocused = segments[0] === '(tabs)' && !segments[1];

  useEffect(() => {
    if (fontsReady) {
      void SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsReady]);

  const handleSplashFinish = useCallback(() => {
    setSplashDismissed(true);
    markWelcomeSplashDone();
  }, [markWelcomeSplashDone]);

  useEffect(() => {
    const shouldAutoStart =
      welcomeSplashDone &&
      splashDismissed &&
      !isLoading &&
      Boolean(session?.user) &&
      Boolean(party) &&
      tutorialCacheReady &&
      !hasSeenTutorialCached &&
      profile?.has_seen_tutorial === false &&
      !autoTriggeredThisSession &&
      tourMode === null &&
      isIndexTabFocused;

    if (!shouldAutoStart) {
      return;
    }

    const timer = setTimeout(() => {
      startAutoTour();
    }, 320);

    return () => {
      clearTimeout(timer);
    };
  }, [
    welcomeSplashDone,
    splashDismissed,
    isLoading,
    session?.user,
    party,
    tutorialCacheReady,
    hasSeenTutorialCached,
    profile?.has_seen_tutorial,
    autoTriggeredThisSession,
    tourMode,
    isIndexTabFocused,
    startAutoTour,
  ]);

  const handleFinishTour = useCallback(() => {
    closeTour();
    void markTutorialCompleted();
  }, [closeTour, markTutorialCompleted]);

  const handlePressNotificationBanner = useCallback(
    (item: InAppPartyNotification) => {
      void Haptics.selectionAsync().catch(() => {});
      markAsRead(item.id);
      dismissBanner();
      if (item.spotId) {
        router.push({ pathname: '/spot/[id]', params: { id: item.spotId } });
      }
    },
    [dismissBanner, markAsRead, router]
  );

  const isReadyForNotificationNav =
    isNavigationReady &&
    !isLoading &&
    Boolean(session?.user) &&
    Boolean(party) &&
    splashDismissed;

  const openNotificationTarget = useCallback(
    (target: PendingNotificationTarget) => {
      if (Platform.OS !== 'web') {
        Notifications.clearLastNotificationResponse();
      }

      const activePartyId = party?.id;
      const needsPartySwitch =
        Boolean(target.partyId) &&
        target.partyId !== activePartyId &&
        userParties.some((p) => p.id === target.partyId);

      if (needsPartySwitch && target.partyId) {
        void switchActiveParty(target.partyId).finally(() => {
          router.push({
            pathname: '/spot/[id]',
            params: { id: target.spotId },
          });
        });
        return;
      }

      router.push({ pathname: '/spot/[id]', params: { id: target.spotId } });
    },
    [party?.id, userParties, switchActiveParty, router]
  );

  useEffect(() => {
    readyForNotificationNavRef.current = isReadyForNotificationNav;
    if (!isReadyForNotificationNav) {
      return;
    }

    const pendingTarget =
      pendingNotificationTargetRef.current ??
      (Platform.OS !== 'web'
        ? extractNotificationTarget(Notifications.getLastNotificationResponse())
        : null);

    if (!pendingTarget) {
      return;
    }

    pendingNotificationTargetRef.current = null;
    openNotificationTarget(pendingTarget);
  }, [isReadyForNotificationNav, openNotificationTarget]);

  useEffect(() => {
    if (Platform.OS === 'web') return;

    const subscription = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        const nextTarget = extractNotificationTarget(response);
        if (!nextTarget) {
          return;
        }

        if (readyForNotificationNavRef.current) {
          pendingNotificationTargetRef.current = null;
          openNotificationTarget(nextTarget);
        } else {
          pendingNotificationTargetRef.current = nextTarget;
        }
      }
    );

    return () => {
      subscription.remove();
    };
  }, [openNotificationTarget]);

  useEffect(() => {
    if (!isNavigationReady || isLoading) return;

    const inAuthGroup = segments[0] === '(auth)';
    const authScreen = segments[1];
    const inTabsGroup = segments[0] === '(tabs)';
    const inSpotRoute = segments[0] === 'spot';
    const inGalleryRoute = segments[0] === 'gallery';
    const isAddingParty =
      inAuthGroup && authScreen === 'party' && params.mode === 'add';

    if (!session) {
      if (!inAuthGroup || authScreen !== 'login') {
        router.replace('/(auth)/login');
      }
      return;
    }

    if (!party) {
      if (!inAuthGroup || authScreen !== 'party') {
        router.replace('/(auth)/party');
      }
      return;
    }

    if (!inTabsGroup && !isAddingParty && !inSpotRoute && !inGalleryRoute) {
      router.replace('/');
    }
  }, [
    isNavigationReady,
    isLoading,
    session,
    party,
    segments,
    params.mode,
    router,
  ]);

  return (
    <View style={styles.container}>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: COLORS.background },
        }}
      >
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="gallery" />
        <Stack.Screen name="spot/[id]" />
      </Stack>

      {isLoading && splashDismissed ? (
        <View style={[StyleSheet.absoluteFill, styles.loadingOverlay]}>
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.loadingText}>Memuat Jejak...</Text>
        </View>
      ) : null}

      <RetroNotificationBanner
        notification={
          splashDismissed &&
          Boolean(session?.user) &&
          Boolean(party) &&
          tourMode === null
            ? activeBanner
            : null
        }
        onPress={handlePressNotificationBanner}
        onDismiss={dismissBanner}
      />

      <OnboardingSpotlightTour
        visible={tourMode !== null && isIndexTabFocused && splashDismissed}
        onComplete={handleFinishTour}
        onSkip={handleFinishTour}
      />

      {!splashDismissed ? (
        <JejakWelcomeSplash
          readyToDismiss={!isLoading && isNavigationReady}
          onFinish={handleSplashFinish}
        />
      ) : null}
    </View>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    ...Ionicons.font,
    Silkscreen_400Regular,
    Silkscreen_700Bold,
    SpaceMono_400Regular,
    SpaceMono_700Bold,
  });

  useEffect(() => {
    if (__DEV__ || Platform.OS === 'web' || !Updates.isEnabled) {
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const update = await Updates.checkForUpdateAsync();
        if (!cancelled && update.isAvailable) {
          await Updates.fetchUpdateAsync();
        }
      } catch {
        // Abaikan kegagalan pengecekan pembaruan OTA di latar belakang.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const fontsReady = fontsLoaded || Boolean(fontError);

  if (!fontsReady) {
    return null;
  }

  return (
    <AlertProvider>
      <AuthProvider>
        <NotificationProvider>
          <OnboardingTourProvider>
            <StatusBar style="dark" />
            <RootNavigator fontsReady={fontsReady} />
          </OnboardingTourProvider>
        </NotificationProvider>
      </AuthProvider>
    </AlertProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  loadingOverlay: {
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    fontFamily: FONTS.mono,
    fontSize: 13,
    color: COLORS.inkMuted,
  },
});
