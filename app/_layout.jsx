import { useEffect, useRef, useState } from 'react';
import * as Notifications from 'expo-notifications';
import { View, StyleSheet, ActivityIndicator } from 'react-native';
import { Stack, useRouter, useSegments, useRootNavigationState } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { Ionicons } from '@expo/vector-icons';
import { Urbanist_600SemiBold, Urbanist_700Bold } from '@expo-google-fonts/urbanist';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
} from '@expo-google-fonts/plus-jakarta-sans';
import { AuthProvider, useAuth } from '../src/state/auth.jsx';
import { OnboardingProvider } from '../src/state/onboarding.jsx';
import { PlanProvider, usePlan } from '../src/state/plan.jsx';
import { LocaleProvider, useT } from '../src/state/locale.jsx';
import { BookProvider } from '../src/state/book.jsx';
import { ToastProvider } from '../src/components/Toast.jsx';
import { PlanLock } from '../src/components/PlanLock.jsx';
import { AppUpdate } from '../src/components/AppUpdate.jsx';
import { colors, type } from '../src/theme.js';
import { registerForPush } from '../src/lib/push.js';

/**
 * Root layout: providers, navigation chrome, and the one guard that decides which of the
 * three worlds the app is in — signed out, signed in without a store, or running.
 */

/**
 * Redirects rather than conditionally rendering trees.
 *
 * Conditional trees unmount every screen on a state change, so a token refresh landing
 * mid-navigation would throw the user back to the root. Redirecting keeps the navigator
 * intact and only moves where the user is standing.
 */
const RouteGuard = () => {
  const { status, user } = useAuth();
  const { needsOnboarding } = usePlan();
  const segments = useSegments();
  const router = useRouter();
  // Navigating before the navigator has mounted is a no-op that silently drops the route.
  const navigationReady = Boolean(useRootNavigationState()?.key);

  useEffect(() => {
    if (!navigationReady || status === 'loading') return;

    const group = segments[0];
    const inAuth = group === '(auth)';
    const inOnboarding = group === 'onboarding';
    // The bare launch route (`app/index.jsx`, segments `[]`) is only ever a splash while the
    // session is read — nobody should be left sitting on it. A returning merchant cold-starts
    // here with a saved session, so an authenticated user at the root must be moved on, not
    // just one who happens to be on an auth or onboarding screen.
    const atLaunch = group === undefined;

    if (status === 'unauthenticated') {
      if (!inAuth) router.replace('/(auth)/welcome');
      return;
    }

    // Signed in but no store yet: the product has nothing to show until one exists.
    const hasStore = Boolean(user?.businesses?.length) && !needsOnboarding;
    if (!hasStore && user) {
      if (!inOnboarding) router.replace('/onboarding');
      return;
    }

    if (inAuth || atLaunch || (inOnboarding && hasStore)) router.replace('/(tabs)');
  }, [navigationReady, status, user, needsOnboarding, segments, router]);

  return null;
};

/**
 * Order and store alerts on the phone: registers this session for push once a store
 * exists, and opens the order/product a tapped alert is about (also from a cold start).
 */
const PushBridge = () => {
  const { status, user, businessId } = useAuth();
  const router = useRouter();
  const navigationReady = Boolean(useRootNavigationState()?.key);
  const response = Notifications.useLastNotificationResponse();
  const handled = useRef(null);
  const ready = status === 'authenticated' && Boolean(businessId) && Boolean(user?.businesses?.length);

  useEffect(() => {
    if (ready) registerForPush();
  }, [ready]);

  useEffect(() => {
    const id = response?.notification?.request?.identifier;
    if (!ready || !navigationReady || !id || handled.current === id) return;
    handled.current = id;
    const link = response.notification.request.content.data?.link;
    router.push(typeof link === 'string' && link.startsWith('/') ? link : '/notifications');
  }, [ready, navigationReady, response, router]);

  return null;
};

const Boot = () => (
  <View style={styles.boot}>
    <ActivityIndicator color={colors.accent600} size="large" />
  </View>
);

const Navigation = () => {
  const { isLoading } = useAuth();
  const t = useT();

  return (
    <>
      <RouteGuard />
      <PushBridge />
      {isLoading ? <Boot /> : null}
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.canvas },
          headerShadowVisible: false,
          headerTintColor: colors.ink900,
          headerTitleStyle: { ...type.heading, color: colors.ink900 },
          headerBackTitle: t('Back'),
          contentStyle: { backgroundColor: colors.canvas },
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="onboarding" options={{ headerShown: false, gestureEnabled: false }} />

        <Stack.Screen name="orders/[orderId]" options={{ title: t('Order') }} />
        <Stack.Screen name="products/[productId]" options={{ title: t('Product') }} />
        <Stack.Screen name="products/new" options={{ title: t('New product'), presentation: 'modal' }} />
        <Stack.Screen name="products/smart-stock" options={{ title: "Smart Stock Entry" }} />
        <Stack.Screen name="products/import" options={{ title: t('Import products') }} />
        <Stack.Screen name="products/scan-card" options={{ title: t('Counter scan card') }} />
        <Stack.Screen name="customers/[customerId]" options={{ title: t('Customer') }} />
        <Stack.Screen name="instagram/new" options={{ title: t('New automation'), presentation: 'modal' }} />
        <Stack.Screen name="instagram/[ruleId]" options={{ title: t('Automation') }} />
        <Stack.Screen name="categories/index" options={{ title: t('Categories') }} />
        <Stack.Screen name="coupons/index" options={{ title: t('Coupons') }} />
        <Stack.Screen name="loyalty/index" options={{ title: t('Punch card') }} />
        <Stack.Screen name="loyalty/setup" options={{ title: t('Set up punch card'), presentation: 'modal' }} />
        <Stack.Screen name="loyalty/google" options={{ title: t('Get your shop on Google') }} />
        <Stack.Screen name="analytics" options={{ title: t('Analytics') }} />
        <Stack.Screen name="notifications" options={{ title: t('Activity') }} />
        <Stack.Screen name="help" options={{ title: t('Help') }} />
        <Stack.Screen name="settings/store" options={{ title: t('Store details & payments') }} />
        <Stack.Screen name="settings/storefront" options={{ title: t('Storefront') }} />
        <Stack.Screen name="settings/qr-poster" options={{ title: t('Shop QR poster') }} />
        <Stack.Screen name="settings/delivery" options={{ title: t('Delivery') }} />
        <Stack.Screen name="settings/restaurant" options={{ title: t('Restaurant') }} />
        <Stack.Screen name="settings/licences" options={{ title: t('Shop licences & GST') }} />
        <Stack.Screen name="settings/policies/index" options={{ title: t('Policies') }} />
        <Stack.Screen name="settings/policies/[type]" options={{ title: t('Policy') }} />
        <Stack.Screen name="settings/profile" options={{ title: t('Profile') }} />
        <Stack.Screen name="settings/security" options={{ title: t('Password and devices') }} />
        <Stack.Screen name="settings/verify-email" options={{ title: t('Verify email') }} />
        <Stack.Screen name="settings/subscription" options={{ title: t('Subscription') }} />
        <Stack.Screen name="settings/domain" options={{ title: t('Custom domain') }} />
        <Stack.Screen name="settings/delete-account" options={{ title: t('Delete account') }} />
        <Stack.Screen name="settings/language" options={{ title: t('Language') }} />
        <Stack.Screen name="book/index" options={{ title: t('Bill book') }} />
        <Stack.Screen name="book/entry" options={{ title: t('New bill'), presentation: 'modal' }} />
        <Stack.Screen name="khata/index" options={{ title: t('Khata') }} />
        <Stack.Screen name="book/report" options={{ title: t('Reports') }} />
        <Stack.Screen name="book/accounts" options={{ title: t('GST & accounts') }} />
        <Stack.Screen name="book/search" options={{ title: t('Search') }} />
        <Stack.Screen name="book/detail" options={{ title: t('Entry details') }} />
        <Stack.Screen name="book/saved" options={{ title: t('Transaction saved'), presentation: 'modal' }} />
        <Stack.Screen name="khata/[partyId]" options={{ title: t('Customer') }} />
        <Stack.Screen name="staff/index" options={{ title: t('Staff attendance') }} />
        <Stack.Screen name="garage/index" options={{ title: t('Garage') }} />
        <Stack.Screen name="staff/[staffId]" options={{ title: t('Staff') }} />
      </Stack>
      {/* Over every screen once the plan lapses, except account deletion: see PlanLock. */}
      <PlanLock />
      {/* Last, so "Update required" sits above everything, the plan lock included. */}
      <AppUpdate />
    </>
  );
};

export default function RootLayout() {
  /**
   * Nothing renders until the brand faces are in memory.
   *
   * Android does not synthesise weights for custom families, and a first paint in the
   * system font followed by a swap would reflow every line of text on screen. A held boot
   * screen for a few hundred milliseconds is the cheaper trade.
   */
  const [fontsLoaded, fontError] = useFonts({
    // In a real build these seven are already inside the app (the expo-font plugin in
    // app.json), so this finds them loaded at once. Loading them at startup instead could
    // outlast the 2s ceiling below on a cold start, and an icon drawn before its font is
    // blank for the whole session. This call remains for Expo Go, which has no build step.
    ...Ionicons.font,
    Urbanist_600SemiBold,
    Urbanist_700Bold,
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  });

  // A hard ceiling on how long fonts may hold the app hostage. On a cold start the native
  // font load can stall past what a merchant will wait; after this we render in the system
  // face rather than showing a spinner forever, and the real fonts swap in when they arrive.
  const [fontTimedOut, setFontTimedOut] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setFontTimedOut(true), 2000);
    return () => clearTimeout(timer);
  }, []);

  const ready = fontsLoaded || Boolean(fontError) || fontTimedOut;

  if (!ready) {
    return (
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <Boot />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <LocaleProvider>
      <AuthProvider>
        <PlanProvider>
          <ToastProvider>
            {/* Above the navigator: the account and code screens (auth group) and the
                rest of setup (onboarding group) share one draft. */}
            <OnboardingProvider>
              <BookProvider>
                <Navigation />
              </BookProvider>
            </OnboardingProvider>
          </ToastProvider>
        </PlanProvider>
      </AuthProvider>
      </LocaleProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  boot: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.canvas,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
});
