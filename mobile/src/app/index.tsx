import { Redirect } from 'expo-router';

import { IS_ONLINE } from '@/lib/config';
import { useAuth } from '@/lib/session';
import { useBixi } from '@/game/store';

export default function Gate() {
  const onboarded = useBixi((s) => s.onboarded);
  const createdAt = useBixi((s) => s.createdAt);
  const pairId = useBixi((s) => s.pairId);
  const seenIntro = useBixi((s) => s.seenIntro);
  const userId = useAuth((s) => s.userId);

  if (IS_ONLINE) {
    // first-ever open → intro walkthrough; anyone who's been here before (incl.
    // signed-out returning users) → straight to auth, no walkthrough again
    if (!userId) return <Redirect href={seenIntro ? '/onboarding/auth' : '/onboarding/intro'} />;
    if (pairId) return <Redirect href="/(tabs)" />;
    return <Redirect href="/onboarding/name" />; // signed in, no Bixi yet → name → hatch → home
  }

  // offline demo
  if (onboarded && createdAt) return <Redirect href="/(tabs)" />;
  return <Redirect href="/onboarding/intro" />;
}
