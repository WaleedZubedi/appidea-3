/**
 * Warm heavy assets into the on-device cache. Split into two tiers so splash
 * only blocks on the ~10 files needed for Home's first paint; the other ~70
 * fire in the background right after the app becomes interactive.
 *
 * WHY THE SPLIT: for the first ~2s after boot, the user only sees the current
 * skin's idle poster/video + the action-rail icons + the coin badge. Care /
 * gift / ritual / other-skin videos aren't rendered until the user taps into
 * them (or upgrades), which happens seconds later at earliest — plenty of time
 * for the background wave to warm them up.
 */
import { Asset } from 'expo-asset';

// Blocks splash. Everything Home renders in its first paint:
//   • current-skin idle posters (BixiHero picks one at render time)
//   • the sad + dormant posters (BixiHero mounts these too)
//   • current-skin idle videos (first frame shown before video plays)
//   • care-action icons + coin (visible on Home instantly)
//   • splash art itself (used elsewhere at boot)
// This is a superset that guarantees Home never gets a black frame regardless
// of the user's active skin (we don't know it yet at splash time).
const CRITICAL: number[] = [
  require('../../assets/bixi/idle_poster.jpg'),
  require('../../assets/bixi/up_idle_poster.jpg'),
  require('../../assets/bixi/lil_idle_poster.jpg'),
  require('../../assets/bixi/sad_poster.jpg'),
  require('../../assets/bixi/dormant_poster.jpg'),
  require('../../assets/bixi/idle_happy.mp4'),
  require('../../assets/bixi/up_idle.mp4'),
  require('../../assets/bixi/lil_idle.mp4'),
  require('../../assets/bixi/sad_idle.mp4'),
  require('../../assets/bixi/dormant_idle.mp4'),
  require('../../assets/images/coin.png'),
  require('../../assets/images/icon-water.png'),
  require('../../assets/images/icon-feed.png'),
  require('../../assets/images/icon-heart.png'),
  require('../../assets/images/splash.png'),
];

// Everything else. Fires after the app is interactive; users won't notice.
// Includes: care action videos, gift cinematics, ritual clips, other-skin
// clips beyond idle, wardrobe covers, growth-tab art, onboarding heroes.
const REST: number[] = [
  require('../../assets/bixi/both_here.mp4'),
  require('../../assets/bixi/feed.mp4'),
  require('../../assets/bixi/feed2.mp4'),
  require('../../assets/bixi/water.mp4'),
  require('../../assets/bixi/pet.mp4'),
  require('../../assets/bixi/read.mp4'),
  require('../../assets/bixi/scroll.mp4'),
  require('../../assets/bixi/shower.mp4'),
  require('../../assets/bixi/stretch.mp4'),
  require('../../assets/bixi/sun.mp4'),
  require('../../assets/bixi/sad_feed.mp4'),
  require('../../assets/bixi/sad_water.mp4'),
  require('../../assets/bixi/sad_pet.mp4'),
  require('../../assets/bixi/sad_read.mp4'),
  require('../../assets/bixi/sad_scroll.mp4'),
  require('../../assets/bixi/sad_shower.mp4'),
  require('../../assets/bixi/sad_stretch.mp4'),
  require('../../assets/bixi/sad_sun.mp4'),
  require('../../assets/bixi/ritual1.mp4'),
  require('../../assets/bixi/ritual2.mp4'),
  require('../../assets/bixi/ritual3.mp4'),
  require('../../assets/bixi/ritual4.mp4'),
  require('../../assets/bixi/ritual5.mp4'),
  require('../../assets/bixi/ritual6.mp4'),
  require('../../assets/bixi/up_feed.mp4'),
  require('../../assets/bixi/up_water.mp4'),
  require('../../assets/bixi/up_pet.mp4'),
  require('../../assets/bixi/up_read.mp4'),
  require('../../assets/bixi/up_scroll.mp4'),
  require('../../assets/bixi/up_shower.mp4'),
  require('../../assets/bixi/up_stretch.mp4'),
  require('../../assets/bixi/up_sun.mp4'),
  require('../../assets/bixi/lil_feed.mp4'),
  require('../../assets/bixi/lil_water.mp4'),
  require('../../assets/bixi/lil_pet.mp4'),
  require('../../assets/bixi/lil_read.mp4'),
  require('../../assets/bixi/lil_shower.mp4'),
  require('../../assets/bixi/lil_stretch.mp4'),
  require('../../assets/bixi/lil_scroll.mp4'),
  require('../../assets/bixi/lil_sun.mp4'),
  require('../../assets/bixi/lil_flower_give.mp4'),
  require('../../assets/bixi/lil_flower_accepted.mp4'),
  require('../../assets/bixi/lil_hug_give.mp4'),
  require('../../assets/bixi/up_flower_give.mp4'),
  require('../../assets/bixi/up_flower_accepted.mp4'),
  require('../../assets/bixi/up_hug_give.mp4'),
  require('../../assets/bixi/hug.mp4'),
  require('../../assets/bixi/hug_give.mp4'),
  require('../../assets/bixi/flower.mp4'),
  require('../../assets/bixi/flower_give.mp4'),
  require('../../assets/bixi/flower_accepted.mp4'),
  require('../../assets/images/look_classic.png'),
  require('../../assets/images/look_little.png'),
  require('../../assets/images/look_glowup.png'),
  require('../../assets/images/gift_flower.png'),
  require('../../assets/images/gift_hug.png'),
  require('../../assets/images/tulip.png'),
  require('../../assets/growth/companion.jpg'),
  require('../../assets/growth/rareform.jpg'),
  require('../../assets/growth/year.jpg'),
  require('../../assets/bixi/hatch0.jpg'),
  require('../../assets/bixi/hatch1.jpg'),
  require('../../assets/bixi/hatchedFinal.jpg'),
  require('../../assets/models/bixi-idle.glb'),
  require('../../assets/models/bixi-stretch.glb'),
  require('../../assets/models/bixi-long.glb'),
  require('../../assets/images/onboard1.jpg'),
  require('../../assets/images/onboard2.jpg'),
  require('../../assets/images/onboard3.jpg'),
];

let criticalStarted = false;
let restStarted = false;

/** Warm just the Home first-paint set. Safe to call repeatedly; runs once. */
export async function preloadCritical(): Promise<void> {
  if (criticalStarted) return;
  criticalStarted = true;
  try {
    await Asset.loadAsync(CRITICAL);
  } catch {
    // best-effort - never block boot on a preload hiccup
  }
}

/** Warm everything else in the background - fire and forget after boot. */
export async function preloadRest(): Promise<void> {
  if (restStarted) return;
  restStarted = true;
  try {
    await Asset.loadAsync(REST);
  } catch {
    /* best-effort */
  }
}

/** Legacy full-preload. Kept for any callers that still expect it. */
export async function preloadAssets(): Promise<void> {
  await Promise.all([preloadCritical(), preloadRest()]);
}
