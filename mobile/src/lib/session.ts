/**
 * Auth session (online mode). Plain email + password - no email confirmation code.
 * Apple/Google sign-in via the OAuth browser flow once those providers are enabled
 * in Supabase. Offline mode → no auth.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { create } from 'zustand';

import { IS_ONLINE } from './config';
import { supabase } from './supabase';

interface AuthState {
  ready: boolean;
  userId: string | null;
  online: boolean;
  init: () => Promise<void>;
  signUpWithPassword: (email: string, password: string, name?: string) => Promise<{ error?: string }>;
  signInWithPassword: (email: string, password: string) => Promise<string | null>;
  signInWithProvider: (provider: 'apple' | 'google') => Promise<string | null>;
  signInWithApple: () => Promise<string | null>; // native iOS "Sign in with Apple"
  resetPassword: (email: string) => Promise<{ error?: string }>;
  signOut: () => Promise<void>;
}

export const useAuth = create<AuthState>((set) => ({
  ready: !IS_ONLINE,
  userId: null,
  online: IS_ONLINE,

  init: async () => {
    if (!supabase) {
      set({ ready: true, userId: null });
      return;
    }

    // Read any persisted session UP FRONT and recover its user id. A returning
    // user whose access token expired (e.g. overnight) opening the app offline
    // or on flaky signal must NOT look logged-out: Supabase keeps the refreshable
    // token in storage but getSession()/INITIAL_SESSION resolve to a null session
    // when the refresh can't reach the network. We optimistically trust the
    // stored user id and only drop to null on an EXPLICIT sign-out (or when there
    // is genuinely nothing stored). The token refreshes silently once online.
    let storedUid: string | null = null;
    try {
      const keys = await AsyncStorage.getAllKeys();
      const key = keys.find((k) => k.startsWith('sb-') && k.endsWith('-auth-token'));
      if (key) {
        const raw = await AsyncStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          storedUid = parsed?.user?.id ?? parsed?.currentSession?.user?.id ?? null;
        }
      }
    } catch { /* ignore */ }
    const hasStored = !!storedUid;

    // `settled` only guards getSession + the safety timeout from overriding a
    // state the auth listener has already produced.
    let settled = false;
    const settle = (uid: string | null) => { settled = true; set({ userId: uid, ready: true }); };

    // Source of truth. Fires INITIAL_SESSION on subscribe, then on every refresh
    // / sign-in / sign-out. A real session always wins; an explicit SIGNED_OUT
    // clears us; any other no-session event keeps the optimistic stored user.
    supabase.auth.onAuthStateChange((event, session) => {
      const uid = session?.user?.id ?? null;
      if (uid) return settle(uid);
      if (event === 'SIGNED_OUT') return settle(null);
      settle(hasStored ? storedUid : null);
    });

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (settled) return;
        settle(data.session?.user?.id ?? (hasStored ? storedUid : null));
      })
      .catch(() => {});

    // Safety net so the splash never hangs (longer when we KNOW a session exists).
    // Resolves to the stored user - never a false null - when a session is stored.
    setTimeout(() => { if (!settled) settle(hasStored ? storedUid : null); }, hasStored ? 12000 : 4000);
  },

  signUpWithPassword: async (email, password, name) => {
    if (!supabase) return { error: 'offline' };
    // `name` flows to profiles.display_name via the handle_new_user trigger
    // (coalesce(raw_user_meta_data->>'name', email prefix)) → shows in-app.
    const trimmed = name?.trim();
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: trimmed ? { data: { name: trimmed } } : undefined,
    });
    if (error) return { error: error.message };
    if (data.session) return {}; // signed in immediately (email confirmation off)
    // No session means "Confirm email" is still enabled on the project. With no
    // code UI, sign the user straight in (works once confirmation is turned off).
    const { error: inErr } = await supabase.auth.signInWithPassword({ email, password });
    return inErr ? { error: inErr.message } : {};
  },

  signInWithPassword: async (email, password) => {
    if (!supabase) return 'offline';
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return error?.message ?? null;
  },

  signInWithProvider: async (provider) => {
    if (!supabase) return 'offline';
    // Hardcoded to match Supabase's Redirect URLs whitelist exactly.
    // `Linking.createURL('/auth-callback')` returns `bixi:///auth-callback`
    // (three slashes because the path starts with /), which doesn't match
    // the whitelisted `bixi://auth-callback` (two slashes), causing Supabase
    // to fall back to the Site URL - user lands on bixi.world.
    const redirectTo = 'bixi://auth-callback';
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo, skipBrowserRedirect: true },
    });
    if (error) return error.message;
    if (!data?.url) return 'no auth url';
    const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (res.type !== 'success' || !res.url) return 'cancelled';
    // Extract just the `?code=` value. Passing the full URL to
    // exchangeCodeForSession can trip newer supabase-js versions into looking up
    // the wrong verifier, which surfaces as "invalid flow state" from the server.
    let code: string | null = null;
    try {
      code = new URL(res.url).searchParams.get('code');
    } catch { /* URL parse failed - fall through to 'no code' */ }
    if (!code) return 'no code returned';
    const { error: exErr } = await supabase.auth.exchangeCodeForSession(code);
    return exErr?.message ?? null;
  },

  signInWithApple: async () => {
    if (!supabase) return 'offline';
    try {
      const cred = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      });
      if (!cred.identityToken) return 'No Apple token returned';
      const { error } = await supabase.auth.signInWithIdToken({
        provider: 'apple',
        token: cred.identityToken,
      });
      if (error) return error.message;
      // Apple only returns the name on the FIRST authorization - persist it now.
      const name = `${cred.fullName?.givenName ?? ''} ${cred.fullName?.familyName ?? ''}`.trim();
      if (name) {
        try { await supabase.rpc('set_display_name', { p_name: name }); } catch {}
      }
      // Hand the one-time auth code to the server so it can store a refresh token
      // and revoke it if the user later deletes their account (Guideline 5.1.1(v)).
      // Best-effort - never block sign-in on it.
      if (cred.authorizationCode) {
        try { await supabase.functions.invoke('apple-link', { body: { code: cred.authorizationCode } }); } catch {}
      }
      return null;
    } catch (e) {
      const err = e as { code?: string; message?: string };
      if (err?.code === 'ERR_REQUEST_CANCELED') return 'cancelled';
      return err?.message ?? 'Apple sign-in failed';
    }
  },

  resetPassword: async (email) => {
    if (!supabase) return { error: 'offline' };
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: 'https://bixi.world/reset',
    });
    return error ? { error: error.message } : {};
  },

  signOut: async () => {
    if (supabase) await supabase.auth.signOut();
    set({ userId: null });
  },
}));
