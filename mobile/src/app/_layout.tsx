import {
  Fraunces_400Regular,
  Fraunces_500Medium,
  Fraunces_600SemiBold,
} from '@expo-google-fonts/fraunces';
import {
  HankenGrotesk_400Regular,
  HankenGrotesk_500Medium,
  HankenGrotesk_600SemiBold,
  HankenGrotesk_700Bold,
} from '@expo-google-fonts/hanken-grotesk';
import {
  IBMPlexMono_400Regular,
  IBMPlexMono_500Medium,
} from '@expo-google-fonts/ibm-plex-mono';
import { useFonts } from 'expo-font';
import { Stack, usePathname } from 'expo-router';
import { PostHogProvider } from 'posthog-react-native';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef, useState } from 'react';
import { Animated, AppState, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { colors } from '@/theme';
import { BixiLoader } from '@/ui/BixiLoader';
import { preloadAssets } from '@/lib/preload';
import { DevReset } from '@/ui/DevReset';
import { ErrorBoundary } from '@/ui/ErrorBoundary';
import { useBixi } from '@/game/store';
import { actHydrate } from '@/game/actions';
import { DEV_TOOLS, IS_ONLINE } from '@/lib/config';
import { useAuth } from '@/lib/session';
import { configureIAP, iapLogin, iapLogout } from '@/lib/iap';
import { identifyUser, posthog, resetAnalytics, trackScreen } from '@/lib/analytics';

/** fires a PostHog screen event on every route change + ties events to the
 * signed-in person (and forgets them on sign-out). */
function Tracker() {
  const pathname = usePathname();
  const userId = useAuth((s) => s.userId);
  useEffect(() => { if (pathname) trackScreen(pathname); }, [pathname]);
  useEffect(() => { if (userId) identifyUser(userId); else resetAnalytics(); }, [userId]);
  return null;
}

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const hydrated = useBixi((s) => s._hydrated);
  const authReady = useAuth((s) => s.ready);
  const userId = useAuth((s) => s.userId);
  const initAuth = useAuth((s) => s.init);
  const [synced, setSynced] = useState(!IS_ONLINE);

  useEffect(() => {
    initAuth();
  }, [initAuth]);

  // Any signed-in user has, by definition, been past onboarding — mark the
  // intro as seen so a later sign-out (or an upgrade from a build that predates
  // the seenIntro flag) never replays the walkthrough.
  useEffect(() => {
    if (userId) useBixi.getState().markSeenIntro();
  }, [userId]);

  // RevenueCat (in-app coin purchases): configure once, then tie the SDK identity
  // to the Supabase user so the purchase webhook credits the right pair-wallet.
  useEffect(() => { configureIAP(); }, []);
  useEffect(() => {
    if (userId) void iapLogin(userId);
    else void iapLogout();
  }, [userId]);

  // for a signed-in online user, pull server state before rendering routes
  useEffect(() => {
    if (!IS_ONLINE) return;
    if (authReady && userId) {
      actHydrate().catch(() => {}).finally(() => setSynced(true));
    } else if (authReady && !userId) {
      setSynced(true);
    }
  }, [authReady, userId]);

  // re-settle decay/mood when the app returns to the foreground (realtime only
  // covers changes while open; a long background makes on-screen state stale)
  useEffect(() => {
    if (!IS_ONLINE) return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void actHydrate().catch(() => {});
    });
    return () => sub.remove();
  }, []);

  const [fontsLoaded] = useFonts({
    Fraunces_400Regular,
    Fraunces_500Medium,
    Fraunces_600SemiBold,
    HankenGrotesk_400Regular,
    HankenGrotesk_500Medium,
    HankenGrotesk_600SemiBold,
    HankenGrotesk_700Bold,
    IBMPlexMono_400Regular,
    IBMPlexMono_500Medium,
  });

  // Once fonts are ready we hand off from the native splash to our own
  // BixiLoader (same art + cute status lines) so the wait feels alive rather
  // than a frozen image. minShown guarantees at least one line is readable.
  const [minShown, setMinShown] = useState(false);
  useEffect(() => {
    if (!fontsLoaded) return;
    SplashScreen.hideAsync().catch(() => {});
    const t = setTimeout(() => setMinShown(true), 3000);
    return () => clearTimeout(t);
  }, [fontsLoaded]);

  // preload every heavy asset (videos + wardrobe art) during the loader so they
  // appear instantly in-app. Safety timeout so a slow dev Metro can't hang splash.
  const [assetsReady, setAssetsReady] = useState(false);
  useEffect(() => {
    let done = false;
    const finish = () => { if (!done) { done = true; setAssetsReady(true); } };
    preloadAssets().finally(finish);
    const t = setTimeout(finish, 20000);
    return () => clearTimeout(t);
  }, []);

  const ready = fontsLoaded && hydrated && authReady && synced && minShown && assetsReady;

  // keep the loader on top and cross-fade it out only AFTER the home has mounted
  // + painted underneath, so there's never a bare/blank frame between the two.
  const [showLoader, setShowLoader] = useState(true);
  const loaderOpacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => {
      Animated.timing(loaderOpacity, { toValue: 0, duration: 350, useNativeDriver: true })
        .start(() => setShowLoader(false));
    }, 280); // let the home paint its first frame first
    return () => clearTimeout(t);
  }, [ready, loaderOpacity]);

  if (!fontsLoaded) return null; // native splash still covers the screen

  const inner = (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: '#140e08' }, // dark — matches loader/home so no white flash on transition
          animation: 'fade',
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="onboarding" />
        <Stack.Screen name="(tabs)" />
      </Stack>
      <Tracker />
      {DEV_TOOLS && <DevReset />}
    </SafeAreaProvider>
  );

  const app = ready
    ? (posthog ? (
      <PostHogProvider client={posthog} autocapture={{ captureTouches: true, captureScreens: false }}>
        {inner}
      </PostHogProvider>
    ) : inner)
    : null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: '#140e08' }}>
      <ErrorBoundary>
        {app}
        {showLoader && (
          <Animated.View
            style={[StyleSheet.absoluteFill, { opacity: loaderOpacity }]}
            pointerEvents={ready ? 'none' : 'auto'}
          >
            <BixiLoader />
          </Animated.View>
        )}
      </ErrorBoundary>
    </GestureHandlerRootView>
  );
}
