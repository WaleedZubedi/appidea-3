import * as AppleAuthentication from 'expo-apple-authentication';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import {
  Dimensions,
  Keyboard,
  KeyboardAvoidingView,
  LayoutAnimation,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  UIManager,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';

import { fonts } from '@/theme';
import { actClaim, actHydrate } from '@/game/actions';
import { useBixi } from '@/game/store';
import { useAuth } from '@/lib/session';
import { identifyUser, track } from '@/lib/analytics';
import { GOOGLE_SIGNIN, PRIVACY_URL, TERMS_URL } from '@/lib/config';
import { Txt } from '@/ui/primitives';

const HERO = require('../../../assets/images/signup_hero.jpg');
// Responsive hero: shrinks aggressively on small phones so the form + social
// buttons stay above the fold. iPhone SE (667pt) got the "buttons hidden" bug
// when hero was a flat 40%. Tiered:
//   • SE/small (<700): 16%   → ~107pt, leaves ~460pt for the form
//   • mini (700-800):  26%
//   • standard (800-900): 34%
//   • Pro Max (900+):  38%
// Also compact form paddings on small screens (see SMALL below).
const SCREEN_H = Dimensions.get('window').height;
const SMALL = SCREEN_H < 700;
const HERO_H = Math.round(
  SCREEN_H < 700 ? SCREEN_H * 0.16
  : SCREEN_H < 800 ? SCREEN_H * 0.26
  : SCREEN_H < 900 ? SCREEN_H * 0.34
  : SCREEN_H * 0.38
);
const FIELD_H = SMALL ? 46 : 52;
const FIELD_GAP = SMALL ? 8 : 12;
const CTA_H = SMALL ? 50 : 56;
const SOCIAL_H = SMALL ? 44 : 46;

/* ── same tokens as the Home screen ── */
const BG = '#181009';
const CREAM = '#f5efe3';
const DIM = 'rgba(245,239,227,0.55)';
const FAINT = 'rgba(245,239,227,0.38)';
const ACCENT = '#f0895f';
const LEAF = '#7fc07a';
const SURFACE = 'rgba(12,8,4,0.42)';
const SURFACE_LINE = 'rgba(245,239,227,0.18)';
const ICON = 'rgba(245,239,227,0.62)';

function UserIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Circle cx={12} cy={8} r={3.6} stroke={ICON} strokeWidth={1.8} fill="none" />
      <Path d="M5 20 C5 15.6 8.1 13.5 12 13.5 C15.9 13.5 19 15.6 19 20" stroke={ICON} strokeWidth={1.8} strokeLinecap="round" fill="none" />
    </Svg>
  );
}
function MailIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Rect x={3} y={5} width={18} height={14} rx={3} stroke={ICON} strokeWidth={1.8} fill="none" />
      <Path d="M4 7 L12 13 L20 7" stroke={ICON} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}
function LockIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Rect x={5} y={10} width={14} height={10} rx={2.6} stroke={ICON} strokeWidth={1.8} fill="none" />
      <Path d="M8 10 V8 a4 4 0 0 1 8 0 V10" stroke={ICON} strokeWidth={1.8} strokeLinecap="round" fill="none" />
    </Svg>
  );
}
function EyeIcon({ off }: { off?: boolean }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Path d="M2 12 C4.5 7 8 5 12 5 C16 5 19.5 7 22 12 C19.5 17 16 19 12 19 C8 19 4.5 17 2 12 Z" stroke={FAINT} strokeWidth={1.7} fill="none" />
      <Circle cx={12} cy={12} r={3.1} stroke={FAINT} strokeWidth={1.7} fill="none" />
      {off ? <Line x1={4} y1={4} x2={20} y2={20} stroke={FAINT} strokeWidth={1.7} strokeLinecap="round" /> : null}
    </Svg>
  );
}
// Sketched sparkles flanking the brand - three little diamond twinkles.
function Sparkles() {
  return (
    <Svg width={30} height={44} viewBox="0 0 30 44">
      <Path d="M8 6 L9 10 L13 11 L9 12 L8 16 L7 12 L3 11 L7 10 Z" fill={FAINT} />
      <Path d="M20 20 L20.7 22.5 L23 23 L20.7 23.5 L20 26 L19.3 23.5 L17 23 L19.3 22.5 Z" fill={FAINT} />
      <Path d="M5 30 L5.7 32.5 L8 33 L5.7 33.5 L5 36 L4.3 33.5 L2 33 L4.3 32.5 Z" fill={FAINT} />
    </Svg>
  );
}
// Sketched heart outline, hand-drawn feel - sits to the right of the brand.
function SketchHeart() {
  return (
    <Svg width={32} height={30} viewBox="0 0 32 30">
      <Path
        d="M16 26 C16 26 4 18 4 10.5 A5.5 5.5 0 0 1 16 8 A5.5 5.5 0 0 1 28 10.5 C28 18 16 26 16 26 Z"
        stroke={ACCENT}
        strokeWidth={1.6}
        strokeLinejoin="round"
        strokeLinecap="round"
        fill="none"
      />
    </Svg>
  );
}

export default function Auth() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { signInWithPassword, signUpWithPassword, signInWithProvider, signInWithApple, resetPassword } = useAuth();
  const [appleAvailable, setAppleAvailable] = useState(false);
  useEffect(() => { AppleAuthentication.isAvailableAsync().then(setAppleAvailable).catch(() => {}); }, []);
  const params = useLocalSearchParams<{ invite?: string; inviter?: string; bixi?: string }>();
  const invite = params.invite ? String(params.invite) : null;
  const inviterName = (params.inviter && String(params.inviter)) || 'Your person';
  const bixiName = (params.bixi && String(params.bixi)) || 'their Bixi';
  const [mode, setMode] = useState<'up' | 'in'>('up');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [kbOpen, setKbOpen] = useState(false);

  // collapse the hero when the keyboard is up so the fields + button get the
  // whole screen (no more keyboard covering them)
  useEffect(() => {
    if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
      UIManager.setLayoutAnimationEnabledExperimental(true);
    }
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s = Keyboard.addListener(showEvt, () => { LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); setKbOpen(true); });
    const h = Keyboard.addListener(hideEvt, () => { LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); setKbOpen(false); });
    return () => { s.remove(); h.remove(); };
  }, []);

  const isUp = mode === 'up';
  const canSubmit =
    email.trim().length >= 4 && password.length >= 6 && (!isUp || username.trim().length >= 1);

  const friendlyAuthError = (m: string): string => {
    const s = m.toLowerCase();
    if (s.includes('already registered') || s.includes('already exists')) return 'That email already has an account - sign in instead.';
    if (s.includes('invalid login')) return 'Wrong email or password.';
    if (s.includes('not confirmed')) return 'Email confirmation is still on for this project - turn it off in Supabase, or sign in.';
    if (s.includes('for security') || s.includes('rate')) return 'Hang on a few seconds, then try again.';
    return m;
  };

  const afterAuth = async () => {
    useBixi.getState().markSeenIntro();
    const uid = useAuth.getState().userId;
    if (uid) identifyUser(uid, { email: email.trim().toLowerCase() });
    track(isUp ? 'signed_up' : 'signed_in');
    if (invite) {
      try {
        await actClaim(invite);
        router.replace('/(tabs)');
        return;
      } catch {
        /* used/expired - fall through */
      }
    }
    if (isUp) {
      router.replace('/onboarding/name');
      return;
    }
    await actHydrate();
    const pid = useBixi.getState().pairId;
    router.replace(pid ? '/(tabs)' : '/onboarding/name');
  };

  const submit = async () => {
    if (!canSubmit || busy) return;
    setErr(null);
    setNotice(null); // dismiss any stale "reset email sent" notice
    setBusy(true);
    const em = email.trim().toLowerCase();
    if (isUp) {
      const res = await signUpWithPassword(em, password, username.trim());
      setBusy(false);
      if (res.error) return setErr(friendlyAuthError(res.error));
      await afterAuth();
    } else {
      const e = await signInWithPassword(em, password);
      setBusy(false);
      if (e) return setErr(friendlyAuthError(e));
      await afterAuth();
    }
  };

  const forgotPw = async () => {
    if (busy) return;
    const em = email.trim().toLowerCase();
    setNotice(null);
    if (em.length < 4 || !em.includes('@')) {
      return setErr('Type your email above first, then tap “Forgot password”.');
    }
    setErr(null);
    setBusy(true);
    const res = await resetPassword(em);
    setBusy(false);
    if (res.error) return setErr(friendlyAuthError(res.error));
    setNotice('Sent! Check your email for a link to reset your password 🌱');
  };

  // OAuth users may be new OR returning → always hydrate to route correctly
  const afterOAuth = async () => {
    useBixi.getState().markSeenIntro();
    const uid = useAuth.getState().userId;
    if (uid) identifyUser(uid);
    track('signed_in');
    if (invite) {
      try { await actClaim(invite); router.replace('/(tabs)'); return; } catch { /* used/expired */ }
    }
    await actHydrate();
    const pid = useBixi.getState().pairId;
    router.replace(pid ? '/(tabs)' : '/onboarding/name');
  };

  const handleApple = async () => {
    if (busy) return;
    setErr(null);
    setBusy(true);
    const e = await signInWithApple();
    setBusy(false);
    if (e && e !== 'cancelled') return setErr(friendlyAuthError(e));
    if (!e) await afterOAuth();
  };

  const handleGoogle = async () => {
    if (busy) return;
    setErr(null);
    setBusy(true);
    const e = await signInWithProvider('google');
    setBusy(false);
    if (e && e !== 'cancelled') return setErr(friendlyAuthError(e));
    if (!e) await afterOAuth();
  };

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          contentContainerStyle={[styles.scroll, { paddingTop: kbOpen ? insets.top + 8 : 0, paddingBottom: insets.bottom + 20 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          // Allow bounce/scroll so any residual overflow on the very smallest
          // screens is still reachable. Sizing above should prevent overflow in
          // the common case, but bouncing is the safety net.
          bounces={true}
        >
          {/* ── hero: Bixi singing (collapses when the keyboard opens) ── */}
          <View style={[styles.hero, { height: kbOpen ? 0 : HERO_H }]}>
            <Image source={HERO} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="center" cachePolicy="memory-disk" priority="high" />
            <LinearGradient colors={['rgba(24,16,9,0.35)', 'rgba(24,16,9,0)', 'rgba(24,16,9,0.1)']} locations={[0, 0.4, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
            <Svg width="100%" height={54} viewBox="0 0 100 16" preserveAspectRatio="none" style={styles.curve}>
              <Path d="M0,0 Q50,20 100,0 L100,16 L0,16 Z" fill={BG} />
            </Svg>
          </View>

          <View style={styles.body}>
            <View style={styles.brandRow}>
              <Sparkles />
              <View style={styles.brandInline}>
                <Txt style={styles.eyebrowInline}>{isUp ? 'WELCOME TO' : 'WELCOME BACK TO'}</Txt>
                <Txt style={styles.brand}>Bixi</Txt>
              </View>
              <SketchHeart />
            </View>
            <Txt style={styles.sub}>
              {isUp
                ? 'A tiny companion for the moments you share.'
                : 'See how your Bixi’s been getting on while you were away.'}
            </Txt>

            {invite ? (
              <View style={styles.inviteBanner}>
                <Txt style={styles.inviteBannerTitle}>{inviterName} & {bixiName} are waiting for you 🌱</Txt>
                <Txt style={styles.inviteBannerSub}>Create your account to join and raise {bixiName} together.</Txt>
              </View>
            ) : null}

            {isUp ? (
              <View style={styles.field}>
                <UserIcon />
                <TextInput
                  value={username}
                  onChangeText={setUsername}
                  placeholder="your name"
                  placeholderTextColor={FAINT}
                  autoCapitalize="words"
                  autoCorrect={false}
                  maxLength={24}
                  textContentType="none"
                  autoComplete="off"
                  importantForAutofill="no"
                  keyboardAppearance="dark"
                  selectionColor={ACCENT}
                  style={styles.input}
                />
              </View>
            ) : null}

            <View style={styles.field}>
              <MailIcon />
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="you@email.com"
                placeholderTextColor={FAINT}
                autoCapitalize="none"
                keyboardType="email-address"
                autoCorrect={false}
                textContentType="none"
                autoComplete="off"
                importantForAutofill="no"
                keyboardAppearance="dark"
                selectionColor={ACCENT}
                style={styles.input}
              />
            </View>

            <View style={styles.field}>
              <LockIcon />
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="password (min 6 characters)"
                placeholderTextColor={FAINT}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry={!show}
                textContentType="none"
                autoComplete="off"
                importantForAutofill="no"
                passwordRules=""
                keyboardAppearance="dark"
                selectionColor={ACCENT}
                onSubmitEditing={submit}
                style={styles.input}
              />
              <Pressable onPress={() => setShow((v) => !v)} hitSlop={10}>
                <EyeIcon off={show} />
              </Pressable>
            </View>

            {!isUp ? (
              <Pressable onPress={forgotPw} hitSlop={8} style={{ alignSelf: 'flex-end', marginTop: 10 }}>
                <Txt style={{ color: ACCENT, fontSize: 13, fontWeight: '600' }}>Forgot password?</Txt>
              </Pressable>
            ) : null}

            {err ? <Txt style={styles.error}>{err}</Txt> : null}
            {notice ? <Txt style={[styles.error, { color: '#7fc07a' }]}>{notice}</Txt> : null}

            <Pressable
              onPress={submit}
              style={({ pressed }) => [styles.ctaWrap, (!canSubmit || busy) && styles.ctaDim, pressed && styles.ctaPressed]}
            >
              <LinearGradient colors={['#f5a06d', '#e0703f', '#d05730']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.cta}>
                <Txt style={styles.ctaLabel}>{busy ? 'One moment…' : isUp ? 'Create our account' : 'Sign in'}</Txt>
                <View style={styles.ctaArrow}>
                  <Svg width={20} height={20} viewBox="0 0 24 24">
                    <Path d="M4 12 H18 M12 6 L18 12 L12 18" stroke="#fff" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
                  </Svg>
                </View>
              </LinearGradient>
            </Pressable>

            {/* switch sign in <-> create account, right under the CTA so it's
                never buried below the fold */}
            <View style={styles.switchRow}>
              <Txt style={styles.switchText}>{isUp ? 'Already have an account? ' : 'New here? '}</Txt>
              <Pressable onPress={() => { setErr(null); setNotice(null); setMode(isUp ? 'in' : 'up'); }} hitSlop={8}>
                <Txt style={styles.switchLink}>{isUp ? 'Sign in' : 'Create one'}</Txt>
              </Pressable>
            </View>

            {/* Legal text sits above the social buttons so the buttons can hug the
                bottom of the screen. Still visible before ANY sign-in action. */}
            <Txt style={styles.legalLine}>
              By continuing you agree to our{' '}
              <Txt style={styles.legalLink} onPress={() => Linking.openURL(TERMS_URL)}>Terms</Txt>
              {' '}and{' '}
              <Txt style={styles.legalLink} onPress={() => Linking.openURL(PRIVACY_URL)}>Privacy Policy</Txt>.
            </Txt>

            {/* ── social sign-in: compact side-by-side under a single label ── */}
            {(Platform.OS === 'ios' && appleAvailable) || GOOGLE_SIGNIN ? (
              <View style={styles.socialSection}>
                <Txt style={styles.socialLabel}>sign in with</Txt>
                <View style={styles.socialRow}>
                  {Platform.OS === 'ios' && appleAvailable ? (
                    <View style={styles.socialHalf}>
                      <AppleAuthentication.AppleAuthenticationButton
                        buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                        buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
                        cornerRadius={12}
                        style={StyleSheet.absoluteFill}
                        onPress={handleApple}
                      />
                    </View>
                  ) : null}
                  {GOOGLE_SIGNIN ? (
                    <Pressable
                      onPress={handleGoogle}
                      disabled={busy}
                      style={({ pressed }) => [styles.googleBtnHalf, pressed && { opacity: 0.9 }]}
                    >
                      <Svg width={18} height={18} viewBox="0 0 48 48">
                        <Path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3c-1.6 4.7-6.1 8-11.3 8-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.6 6.1 29.6 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.5-.4-3.5z" />
                        <Path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 16 19 13 24 13c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.6 6.1 29.6 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
                        <Path fill="#4CAF50" d="M24 44c5.5 0 10.5-2.1 14.3-5.6l-6.6-5.6C29.7 34.6 27 35.6 24 35.6c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.6 39.6 16.2 44 24 44z" />
                        <Path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.3-2.3 4.3-4.3 5.6l6.6 5.6C41.4 36.9 44 31.1 44 24c0-1.3-.1-2.5-.4-3.5z" />
                      </Svg>
                      <Txt style={styles.googleTxtSmall}>Google</Txt>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  flex: { flex: 1 },
  scroll: { flexGrow: 1 },

  hero: { width: '100%', backgroundColor: '#20140b', overflow: 'hidden' },
  curve: { position: 'absolute', left: 0, right: 0, bottom: -1 },

  body: { paddingHorizontal: 26, marginTop: -6, alignItems: 'center' },
  eyebrow: { fontFamily: fonts.mono, fontSize: 11, letterSpacing: 2.5, color: ACCENT, marginBottom: 2 },
  // Inline "WELCOME TO" tucked to the left of Bixi (saves a full row of vertical space).
  brandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 6 },
  brandInline: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  eyebrowInline: {
    fontFamily: fonts.mono, fontSize: 9.5, letterSpacing: 2, color: ACCENT,
    lineHeight: 12, textAlign: 'right', marginBottom: 6,
  },
  brand: { fontFamily: fonts.serifSemibold, fontSize: 34, lineHeight: 38, color: CREAM, letterSpacing: -0.5 },
  sub: { fontFamily: fonts.sans, fontSize: 14, lineHeight: 20, color: DIM, marginTop: 6, textAlign: 'center', maxWidth: '92%' },

  inviteBanner: {
    alignSelf: 'stretch', backgroundColor: 'rgba(240,137,95,0.12)',
    borderWidth: 1, borderColor: 'rgba(240,137,95,0.4)',
    borderRadius: 14, paddingVertical: 12, paddingHorizontal: 16, marginTop: 16,
  },
  inviteBannerTitle: { fontFamily: fonts.sansBold, fontSize: 15, color: CREAM, textAlign: 'center' },
  inviteBannerSub: { fontFamily: fonts.sans, fontSize: 13, color: DIM, textAlign: 'center', marginTop: 3, lineHeight: 18 },

  field: {
    alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: SURFACE, borderWidth: 1, borderColor: SURFACE_LINE,
    borderRadius: 14, paddingHorizontal: 16, height: FIELD_H, marginTop: FIELD_GAP,
  },
  input: { flex: 1, fontFamily: fonts.sans, fontSize: 16, color: CREAM, height: '100%' },

  error: { fontFamily: fonts.sans, fontSize: 13.5, color: '#ffb3a0', textAlign: 'center', marginTop: 12 },

  ctaWrap: {
    alignSelf: 'stretch', marginTop: SMALL ? 14 : 18, height: CTA_H, borderRadius: 18, overflow: 'hidden',
    shadowColor: ACCENT, shadowOpacity: 0.45, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 9,
  },
  ctaDim: { opacity: 0.5 },
  ctaPressed: { transform: [{ scale: 0.99 }] },
  cta: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  ctaLabel: { fontFamily: fonts.sansBold, fontSize: 17, color: '#fff', letterSpacing: 0.3 },
  ctaArrow: { position: 'absolute', right: 22 },

  socialSection: { alignSelf: 'stretch', marginTop: SMALL ? 14 : 20 },
  socialLabel: {
    fontFamily: fonts.mono, fontSize: 11, letterSpacing: 2.2, color: FAINT,
    textAlign: 'center', marginBottom: SMALL ? 8 : 12, textTransform: 'uppercase',
  },
  socialRow: { flexDirection: 'row', gap: 10 },
  // Apple button is native - wrap it in a sized View so it takes half-width in the row.
  socialHalf: { flex: 1, height: SOCIAL_H },
  googleBtnHalf: {
    flex: 1, height: SOCIAL_H, borderRadius: 12, backgroundColor: '#fff',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  googleTxtSmall: { fontFamily: fonts.sansBold, fontSize: 14.5, color: '#1f1f1f' },

  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  switchText: { fontFamily: fonts.sans, fontSize: 14.5, color: DIM },
  switchLink: { fontFamily: fonts.sansBold, fontSize: 14.5, color: ACCENT },

  legalLine: { fontFamily: fonts.sans, fontSize: 11.5, color: FAINT, textAlign: 'center', marginTop: 14, lineHeight: 17 },
  legalLink: { fontFamily: fonts.sansSemibold, color: CREAM },
});
