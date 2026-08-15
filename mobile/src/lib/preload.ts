/**
 * Warm every heavy asset into the on-device cache during the splash/loader, so
 * videos and wardrobe art appear instantly the first time they're used (no
 * mid-app fetch from Metro/bundle). Called once from the root layout while the
 * BixiLoader is showing.
 */
import { Asset } from 'expo-asset';

const MODULES: number[] = [
  // ── Bixi clips (idle + actions, happy/sad/dormant, rituals, nose, gifts) ──
  require('../../assets/bixi/idle_happy.mp4'),
  require('../../assets/bixi/sad_idle.mp4'),
  require('../../assets/bixi/dormant_idle.mp4'),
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
  // upgraded ("Glow-Up") skin
  require('../../assets/bixi/up_idle.mp4'),
  require('../../assets/bixi/up_feed.mp4'),
  require('../../assets/bixi/up_water.mp4'),
  require('../../assets/bixi/up_pet.mp4'),
  require('../../assets/bixi/up_read.mp4'),
  require('../../assets/bixi/up_scroll.mp4'),
  require('../../assets/bixi/up_shower.mp4'),
  require('../../assets/bixi/up_stretch.mp4'),
  require('../../assets/bixi/up_sun.mp4'),
  // little ("Little Bixi") skin - day-2 growth
  require('../../assets/bixi/lil_idle.mp4'),
  require('../../assets/bixi/lil_feed.mp4'),
  require('../../assets/bixi/lil_water.mp4'),
  require('../../assets/bixi/lil_pet.mp4'),
  require('../../assets/bixi/lil_read.mp4'),
  require('../../assets/bixi/lil_shower.mp4'),
  require('../../assets/bixi/lil_stretch.mp4'),
  require('../../assets/bixi/lil_scroll.mp4'),
  require('../../assets/bixi/lil_sun.mp4'),
  // little-skin gift cinematics (give / accepted / hug)
  require('../../assets/bixi/lil_flower_give.mp4'),
  require('../../assets/bixi/lil_flower_accepted.mp4'),
  require('../../assets/bixi/lil_hug_give.mp4'),
  // growing-skin gift cinematics
  require('../../assets/bixi/up_flower_give.mp4'),
  require('../../assets/bixi/up_flower_accepted.mp4'),
  require('../../assets/bixi/up_hug_give.mp4'),
  // gifts
  require('../../assets/bixi/hug.mp4'),
  require('../../assets/bixi/hug_give.mp4'),
  require('../../assets/bixi/flower.mp4'),
  require('../../assets/bixi/flower_give.mp4'),
  require('../../assets/bixi/flower_accepted.mp4'),
  // posters (frame-0 covers)
  require('../../assets/bixi/idle_poster.jpg'),
  require('../../assets/bixi/up_idle_poster.jpg'),
  require('../../assets/bixi/lil_idle_poster.jpg'),
  require('../../assets/bixi/sad_poster.jpg'),
  require('../../assets/bixi/dormant_poster.jpg'),
  // ── key images (wardrobe + coin + tulip + splash) ──
  require('../../assets/images/coin.png'),
  require('../../assets/images/look_classic.png'),
  require('../../assets/images/look_little.png'),
  require('../../assets/images/look_glowup.png'),
  require('../../assets/images/gift_flower.png'),
  require('../../assets/images/gift_hug.png'),
  require('../../assets/images/tulip.png'),
  require('../../assets/images/splash.png'),
  // ── growth-tab milestone art (dance/song also double as onboarding heroes) ──
  require('../../assets/growth/dance.jpg'),
  require('../../assets/growth/song.jpg'),
  require('../../assets/growth/secret.jpg'),
  require('../../assets/growth/gift.jpg'),
  require('../../assets/growth/companion.jpg'),
  require('../../assets/growth/rareform.jpg'),
  require('../../assets/growth/year.jpg'),
  // ── onboarding: hatch frames + intro walkthrough (every new user) ──
  require('../../assets/bixi/hatch0.jpg'),
  require('../../assets/bixi/hatch1.jpg'),
  require('../../assets/bixi/hatchedFinal.jpg'),
  require('../../assets/images/onboard1.jpg'),
  require('../../assets/images/onboard2.jpg'),
  require('../../assets/images/onboard3.jpg'),
  // ── Home / journal care-icons ──
  require('../../assets/images/icon-water.png'),
  require('../../assets/images/icon-feed.png'),
  require('../../assets/images/icon-heart.png'),
];

let started = false;

/** Preload all heavy assets. Safe to call repeatedly; only runs once. */
export async function preloadAssets(): Promise<void> {
  if (started) return;
  started = true;
  try {
    await Asset.loadAsync(MODULES);
  } catch {
    // best-effort - never block the app on a preload hiccup
  }
}
