import * as Haptics from 'expo-haptics';
import { Tabs } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { type ComponentProps, type ComponentRef, useCallback } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { COLORS, FONTS } from '@/constants/theme';
import {
  type OnboardingTargetId,
  useOnboardingTour,
} from '@/context/OnboardingTourContext';

type TabScreenOptionsObject = Exclude<
  ComponentProps<typeof Tabs.Screen>['options'],
  ((...args: never[]) => unknown) | undefined
>;
type TabBarButtonFn = NonNullable<TabScreenOptionsObject['tabBarButton']>;
type TabBarButtonRenderProps = Parameters<TabBarButtonFn>[0];

function MeasuredTabButton({
  targetId,
  buttonProps,
}: {
  targetId: OnboardingTargetId;
  buttonProps: TabBarButtonRenderProps;
}) {
  const { registerTarget } = useOnboardingTour();
  const {
    onPress,
    onLongPress,
    testID,
    style,
    children,
    accessibilityLabel,
    'aria-label': ariaLabel,
    'aria-selected': ariaSelected,
  } = buttonProps;

  const handleRef = useCallback(
    (node: ComponentRef<typeof Pressable> | null) => {
      registerTarget(targetId, node);
    },
    [registerTarget, targetId]
  );

  return (
    <Pressable
      ref={handleRef}
      collapsable={false}
      onPress={onPress}
      onLongPress={onLongPress}
      testID={testID}
      accessibilityRole="tab"
      accessibilityLabel={ariaLabel ?? accessibilityLabel}
      accessibilityState={{ selected: Boolean(ariaSelected) }}
      style={[style, styles.measuredTabButton]}
    >
      {children}
    </Pressable>
  );
}

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const bottomPadding = Math.max(insets.bottom, 8);

  const renderCaptureTabButton = useCallback(
    (buttonProps: TabBarButtonRenderProps) => (
      <MeasuredTabButton targetId="tab_capture" buttonProps={buttonProps} />
    ),
    []
  );

  const renderMapTabButton = useCallback(
    (buttonProps: TabBarButtonRenderProps) => (
      <MeasuredTabButton targetId="tab_map" buttonProps={buttonProps} />
    ),
    []
  );

  const renderProfileTabButton = useCallback(
    (buttonProps: TabBarButtonRenderProps) => (
      <MeasuredTabButton targetId="tab_profile" buttonProps={buttonProps} />
    ),
    []
  );

  return (
    <Tabs
      screenListeners={{
        tabPress: () => {
          void Haptics.selectionAsync().catch(() => {});
        },
      }}
      screenOptions={{
        headerShown: false,
        sceneStyle: {
          backgroundColor: COLORS.background,
        },
        tabBarActiveTintColor: COLORS.primary,
        tabBarInactiveTintColor: COLORS.inkMuted,
        tabBarLabelStyle: {
          fontFamily: FONTS.pixelBold,
          fontSize: 10,
          letterSpacing: 0.6,
        },
        tabBarStyle: {
          backgroundColor: COLORS.surface,
          borderTopWidth: 2,
          borderTopColor: COLORS.ink,
          borderColor: COLORS.ink,
          height: 60 + bottomPadding,
          paddingTop: 6,
          paddingBottom: bottomPadding,
          elevation: 0,
          shadowOpacity: 0,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'JURNAL',
          tabBarIcon: ({ color, focused }) => (
            <SymbolView
              name={{
                ios: focused ? 'flag.fill' : 'flag',
                android: 'flag',
                web: 'flag',
              }}
              size={22}
              tintColor={color}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="capture"
        options={{
          title: 'JEPRET',
          tabBarButton: renderCaptureTabButton,
          tabBarIcon: ({ color, focused }) => (
            <SymbolView
              name={{
                ios: focused ? 'camera.fill' : 'camera',
                android: 'photo_camera',
                web: 'photo_camera',
              }}
              size={22}
              tintColor={color}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="map"
        options={{
          title: 'PETA',
          tabBarButton: renderMapTabButton,
          tabBarIcon: ({ color, focused }) => (
            <SymbolView
              name={{
                ios: focused ? 'map.fill' : 'map',
                android: 'map',
                web: 'map',
              }}
              size={22}
              tintColor={color}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'PROFIL',
          tabBarButton: renderProfileTabButton,
          tabBarIcon: ({ color, focused }) => (
            <SymbolView
              name={{
                ios: focused ? 'person.crop.square.fill' : 'person.crop.square',
                android: 'person',
                web: 'person',
              }}
              size={22}
              tintColor={color}
            />
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  measuredTabButton: {
    flex: 1,
  },
});
