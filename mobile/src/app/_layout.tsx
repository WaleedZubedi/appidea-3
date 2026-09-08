import {
  Fraunces_400Regular,
  Fraunces_500Medium,
  Fraunces_600SemiBold,
} from '@expo-google-fonts/fraunces';
import {
  Fredoka_400Regular,
  Fredoka_500Medium,
  Fredoka_600SemiBold,
} from '@expo-google-fonts/fredoka';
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
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { colors } from '@/theme';
import { BixiLoader } from '@/ui/BixiLoader';
import { preloadCritical, preloadRest } from '@/lib/preload';
import { DevReset } from '@/ui/DevReset';
import { ErrorBoundary } from '@/ui/ErrorBoundary';
import { UpdateModal } from '@/ui/UpdateModal';
import { OtaWatermark } from '@/ui/OtaWatermark';
import { checkForUpdate, type UpdatePromptState } from '@/lib/appUpdate';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useBixi } from '@/game/store';
import { actHydrate } from '@/game/actions';
import { DEV_TOOLS, IS_ONLINE } from '@/lib/config';
import { useAuth } from '@/lib/session';
import { configureIAP, iapLogin, iapLogout } from '@/lib/iap';
import { identifyUser, posthog, resetAnalytics, trackScreen } from '@/lib/analytics';
import { notifStatus, registerForPush } from '@/lib/push';
import { setPushToken } from '@/lib/api';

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
  useEffect(() => {
    initAuth();
  }, [initAuth]);

  // Any signed-in user has, by definition, been past onboarding - mark the
  // intro as seen so a later sign-out (or an upgrade from a build that predates
  // the seenIntro flag) never replays the walkthrough.
  useEffect(() => {
    if (userId) useBixi.getState().markSeenIntro();
  }, [userId]);

  // RevenueCat (in-app coin purchases): configure once, then tie the SDK identity
  // to the Supabase user so the purchase webhook credits the right pair-wallet.
  useEffect(() => { configureIAP(); }, []);

  // Silent token sync: if OS permission is already granted (e.g. from onboarding,
  // or toggled directly in Settings) but we never registered/saved a token - the
  // ask-modal only fires when permission is NOT yet granted, so a user who said
  // yes some other way could otherwise never get a token on file. No UI, no ask.
  useEffect(() => {
    if (!IS_ONLINE || !userId) return;
    void (async () => {
      const { granted } = await notifStatus();
      if (!granted) return;
      const token = await registerForPush();
      if (token) { try { await setPushToken(token); } catch {} }
    })();
  }, [userId]);
  useEffect(() => {
    if (userId) void iapLogin(userId);
    else void iapLogout();
  }, [userId]);

  // Signed-in online user: refresh from server IN THE BACKGROUND. Splash no
  // longer waits for this - AsyncStorage rehydration has already restored the
  // last-known pair/vitals, and hydrate() paints authoritative server values
  // over the top when they arrive. Cuts ~0.5-3s off the splash on flaky nets.
  useEffect(() => {
    if (!IS_ONLINE) return;
    if (authReady && userId) {
      void actHydrate().catch(() => {});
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
    Fredoka_400Regular,
    Fredoka_500Medium,
    Fredoka_600SemiBold,
    HankenGrotesk_400Regular,
    HankenGrotesk_500Medium,
    HankenGrotesk_600SemiBold,
    HankenGrotesk_700Bold,
    IBMPlexMono_400Regular,
    IBMPlexMono_500Medium,
  });

  // Once fonts are ready we hand off from the native splash to our own
  // BixiLoader (same art + cute status lines) so the wait feels alive rather
  // than a frozen image. minShown is now short (800ms) - just enough to see
  // one loader message on warm launches instead of a jarring flash. On cold
  // launches the other gates take longer anyway, so 800ms is a floor not a cap.
  const [minShown, setMinShown] = useState(false);
  useEffect(() => {
    if (!fontsLoaded) return;
    SplashScreen.hideAsync().catch(() => {});
    const t = setTimeout(() => setMinShown(true), 1500);
    return () => clearTimeout(t);
  }, [fontsLoaded]);

  // Two-tier asset preload:
  //   • CRITICAL (blocks splash): idle posters/videos + core icons + splash — ~15 files.
  //   • REST (background, no block): every care/gift/ritual/other-skin/wardrobe/growth/
  //     onboarding asset. Fires the moment critical resolves so it's warm well before
  //     the user taps into anything that needs it.
  // 8s safety cap on critical (was 20s on the full set) — with only ~15 local files
  // this should always finish in a couple hundred ms in practice.
  const [criticalReady, setCriticalReady] = useState(false);
  useEffect(() => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      setCriticalReady(true);
      // fire the rest AFTER the critical batch resolves so we're not racing
      // for I/O on the same launch tick.
      void preloadRest();
    };
    preloadCritical().finally(finish);
    const t = setTimeout(finish, 8000);
    return () => clearTimeout(t);
  }, []);

  const ready = fontsLoaded && hydrated && authReady && minShown && criticalReady;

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

  // App-update check. Fetch min/latest binary version from Supabase on launch
  // and again on foreground. Soft prompts are silenced per-version via
  // AsyncStorage so we don't nag users who tapped "Not now". Hard prompts
  // ignore that (security/breaking release), always show.
  const [update, setUpdate] = useState<UpdatePromptState>({
    mode: 'none', latestVersion: '', currentVersion: '', message: null,
  });
  const [updateOpen, setUpdateOpen] = useState(false);
  useEffect(() => {
    if (!IS_ONLINE) return;
    const run = async () => {
      const s = await checkForUpdate();
      setUpdate(s);
      if (s.mode === 'none') { setUpdateOpen(false); return; }
      if (s.mode === 'hard') { setUpdateOpen(true); return; }
      // soft: skip if user dismissed this exact latestVersion already
      const dismissedFor = await AsyncStorage.getItem('bixi.updateDismissedFor').catch(() => null);
      if (dismissedFor !== s.latestVersion) setUpdateOpen(true);
    };
    void run();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void run();
    });
    return () => sub.remove();
  }, []);
  const dismissUpdate = () => {
    setUpdateOpen(false);
    if (update.mode === 'soft') {
      void AsyncStorage.setItem('bixi.updateDismissedFor', update.latestVersion).catch(() => {});
    }
  };

  if (!fontsLoaded) return null; // native splash still covers the screen

  const inner = (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: '#140e08' }, // dark - matches loader/home so no white flash on transition
          animation: 'fade',
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="onboarding" />
        <Stack.Screen name="(tabs)" />
      </Stack>
      <Tracker />
      {DEV_TOOLS && <DevReset />}
      {DEV_TOOLS && <OtaWatermark />}
      <UpdateModal
        visible={updateOpen}
        mode={update.mode}
        latestVersion={update.latestVersion}
        message={update.message}
        onDismiss={dismissUpdate}
      />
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
      <BottomSheetModalProvider>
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
      </BottomSheetModalProvider>
    </GestureHandlerRootView>
  );
}
