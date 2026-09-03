import { BlurView } from '@/ui/BlurShim';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Animated, KeyboardAvoidingView, Modal, Platform, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, ClipPath, Defs, G, Path, Rect } from 'react-native-svg';

import { fonts } from '@/theme';
import { HOUR, deriveMoodState, driftedKeepers, modeOf } from '@/game/engine';
import { MotiView } from 'moti';
import { useBixi } from '@/game/store';
import { BixiGuide } from '@/ui/BixiGuide';
import { BixiHero } from '@/ui/BixiHero';
import { GiftDelivery } from '@/ui/GiftDelivery';

const COIN_IMG = require('../../../assets/images/coin.png');
import { NotifPanel, type Alert as NotifAlert } from '@/ui/NotifPanel';
import { GlowNote } from '@/ui/GlowNote';
import { HomeDoodleOverlay } from '@/ui/HomeDoodleOverlay';
import { PaintBrushIcon } from 'phosphor-react-native';
import { ScheduleSheet, type ScheduleTile } from '@/ui/ScheduleSheet';
import { actBothHere, actCare, actClaim, actInvite, actRevive } from '@/game/actions';
import { subscribe } from '@/game/sync';
import { cancelSwap, fetchRecentCare, invitePreview, markGiftsDelivered, presenceForPair, reactionChannel, requestOrEditSwap, respondSwap, sendGift, unlockDoodle, weeklyCareSchedule, type GiftKind, type InvitePreview, type RecentCareEvent } from '@/lib/api';
import { IS_ONLINE, UNIVERSAL_LINK_HOST } from '@/lib/config';
import { enableNotifications, notifStatus } from '@/lib/push';
import { track } from '@/lib/analytics';
import { useAuth } from '@/lib/session';
import { successHaptic, tapHaptic } from '@/lib/haptics';
import type { MoodState } from '@/game/types';
import { ACTION_COLOR, IC, ShowerIcon, BooksIcon, StretchIcon, ScrollIcon, SunIcon } from '@/ui/actionIcon';

const BG = '#181009';
const CREAM = '#f5efe3';
// accounts that get the little cosmetic name flourish (soft purple glow + tulip).
// Gated by auth user id so it only ever shows for these specific accounts.
const VIP_UIDS = new Set<string>([
  '22a4b7c0-87bd-4606-85d7-d15312137ccd', // VIP flourish account
]);
const DIM = 'rgba(245,239,227,0.55)';
const ACCENT = '#f0895f';
const LEAF = '#7fc07a';
const HEART = '#e07a5f';
const FEED = '#e0a94a';
const SHOWER = '#5cc0b4';
const READ = '#c9a2e0';
const STRETCH = '#8fcf9a';
const SCROLL = '#7fa8d0';
const SUN = '#f0c94a';

// What Bixi says on each action, matched to mood - 10 lines each so they feel
// fresh. A shuffle-bag (nextLine) cycles through all of them before any repeat.
const LINES: { happy: Record<string, string[]>; sad: Record<string, string[]> } = {
  happy: {
    feed: ['yum! more of those, please.', 'tastes like sunshine.', 'okay THAT hit the spot.', 'snack time is the best time.', 'nom nom nom 🌱', 'you always know when i’m hungry.', 'little stars! my favorite.', 'fuel for growing big.', 'mmm, thank you!', 'i could eat these all day.'],
    water: ['ahh, refreshing!', 'glug glug - perfect.', 'i can feel myself growing.', 'cool and clean, thank you.', 'my leaves are so happy.', 'just what i needed.', 'hydrated and thriving 🌿', 'a little drink, a big smile.', 'you keep me green.', 'sip sip. lovely.'],
    pet: ['hehe, that tickles!', 'right there, yes.', 'i love head pats.', 'again? okay, again!', 'warm and cozy.', 'you give the best pats.', '*happy wiggle*', 'i feel so safe with you.', 'more scritches please.', 'this is my favorite part.'],
    books: ['read me another one!', 'i love story time.', 'ooh, what happens next?', 'words are like little seeds.', 'cozy up, let’s read.', 'your voice is my favorite.', 'just one more page?', 'adventure! from the couch.', 'i learned a new word today.', 'books make me feel big.'],
    scroll: ['ooh, look at this one!', 'the little screen is fun.', 'just five more minutes 😅', 'did you see that? cute.', 'scrolling together is nice.', 'so many tiny sprouts online.', 'hehe, funny.', 'you and me and the glow.', 'one more, one more.', 'the internet is wild.'],
    shower: ['squeaky clean!', 'bubbles everywhere 🫧', 'ahh, fresh and new.', 'i love feeling clean.', 'warm water, warm heart.', 'spa day, thank you!', 'i sparkle now.', 'so refreshing.', 'clean sprout, happy sprout.', 'that was lovely.'],
    stretch: ['big stretch! feels great.', 'reaching for the sky 🌱', 'ahh, my leaves needed that.', 'limber and loose.', 'i feel taller already.', 'morning stretches, best.', 'bendy little sprout.', 'and… reach!', 'so good for me.', 'i feel wonderful.'],
    sun: ['warm sunshine, yes please.', 'photosynthesis time!', 'i’m basically solar-powered.', 'soaking it all in.', 'the light feels amazing.', 'glowing from the inside.', 'sunbathing is self-care.', 'warm and golden.', 'i love a bright day.', 'recharge complete ☀️'],
    ritual: ['you came back! best part of my day.', 'yay, our little ritual 🌱', 'i waited all day for this.', 'you always show up. i love that.', 'same time, same us.', 'hi hi hi! you’re here!', 'this is what keeps me growing.', 'another day, together.', 'i knew you’d come.', 'my favorite moment, every day.'],
  },
  sad: {
    feed: ['not really hungry… but thanks.', 'maybe just a little.', 'i’ll try to eat.', 'it doesn’t taste like much.', 'okay… for you.', 'i guess i should.', 'thank you for trying.', 'i’m not feeling it today.', 'just a bite.', 'i’ll force it down.'],
    water: ['okay… if you think it helps.', 'i’m so dry lately.', 'maybe this’ll help. maybe.', 'thank you… i think.', 'i keep wilting.', 'a little water. sure.', 'i don’t feel greener.', 'if you say so.', 'i’ll take a sip.', 'everything feels heavy.'],
    pet: ['…that actually feels nice.', 'i needed that, maybe.', 'stay a little longer?', 'thank you for being here.', 'i’m sorry i’m like this.', 'your hand is warm.', 'don’t stop yet.', 'i missed this.', 'it helps. a bit.', 'just… be here with me.'],
    books: ['the words won’t stick today.', 'read slowly, please.', 'i can’t focus… but keep going.', 'the story feels far away.', 'maybe a sad one fits.', 'your voice helps.', 'i keep re-reading the same line.', 'stay on this page a while.', 'i’m listening. barely.', 'just keep reading.'],
    scroll: ['nothing feels interesting.', 'just numb scrolling.', 'none of it lands today.', 'the glow is kind of nice.', 'i’m not really looking.', 'everyone else seems fine.', 'scroll, scroll, sigh.', 'distract me, i guess.', 'it’s all a blur.', 'at least it’s quiet.'],
    shower: ['fine… maybe it’ll help.', 'the water feels far away.', 'i’ll try to feel clean.', 'okay, if i have to.', 'maybe i’ll feel new after.', 'it’s warm, at least.', 'i’m moving slow today.', 'thank you for pushing me.', 'a little better, maybe.', 'just get it over with.'],
    stretch: ['i’m too heavy to move much.', 'everything’s so stiff.', 'i’ll try to reach.', 'my leaves feel like lead.', 'slow and small today.', 'it hurts a little.', 'okay… a tiny stretch.', 'i used to bend so easily.', 'maybe this loosens it.', 'i’m trying, i promise.'],
    sun: ['the light feels so far away.', 'i can’t feel the warmth.', 'maybe the sun will help.', 'everything looks grey.', 'i’ll sit in it. for you.', 'the glow doesn’t reach me.', 'warmth would be nice.', 'i miss feeling bright.', 'just a little light.', 'maybe tomorrow’s brighter.'],
    ritual: ['you… still came. thank you.', 'i’m glad you’re here, even now.', 'i didn’t think you would today.', 'it means a lot. really.', 'you showing up helps. a little.', 'i’m sorry i’m low. thanks for coming.', 'at least we have this.', 'you didn’t forget me.', 'i needed to see you.', 'you’re here. that’s something.'],
  },
};
// dormant: everything but feed/water is off-limits
const DORMANT_LOCKED = [
  'not right now…', 'i can’t… maybe later.', 'please… just let me rest.', 'i don’t have it in me.',
  'not today. i’m sorry.', 'too tired… feed me first?', 'i just want to sleep.', 'later… i promise.',
  'i can’t move right now.', 'please… food and water.',
];
// what Bixi says when a KEEPER-OWNED action is still on cooldown (their tap
// won't fire). Voiced as Bixi, so it feels like the pet is talking, not the
// UI. One bucket per kind; nextLine() rotates through variants without repeats.
const COOLDOWN_LINES: Record<string, string[]> = {
  feed: [
    'i just ate. maybe in a bit?', 'my tummy is still full.', 'no more food yet, i promise i’m okay.',
    'save some for later, yeah?', 'i couldn’t eat another bite.',
  ],
  water: [
    'still sipping the last one.', 'i’m all hydrated, thank you.', 'save the water for later?',
    'my bottle’s still full.', 'not thirsty right now.',
  ],
  pet: [
    'you already petted me!', 'still feeling warm from the last one.', 'i’m all cozy, come back soon?',
    'my heart’s full for the moment.', 'let it linger a bit.',
  ],
  shower: [
    'i’m sparkly clean already.', 'no more water yet, i just dried off!', 'still smell like sunshine.',
    'i just took one, silly.', 'maybe later, i’m fresh.',
  ],
  books: [
    'we’re mid-chapter, remember?', 'let the last story sink in first.', 'my little brain needs a break.',
    'save the next page for later?', 'i’m still thinking about that one.',
  ],
  scroll: [
    'my eyes are tired from scrolling.', 'let’s take a break from the screen.', 'no more feed for a bit?',
    'my brain’s a little full.', 'we just scrolled, silly.',
  ],
  stretch: [
    'i’m already limber, thank you.', 'still warm from the last stretch.', 'give me a minute to un-noodle.',
    'no more yoga for now.', 'my legs need a rest.',
  ],
  sun: [
    'i’m all soaked with sun.', 'a little more shade first?', 'come back when the sun moves.',
    'my leaves are toasty.', 'no more sunbathing yet.',
  ],
};
// how to phrase each action as a verb Bixi does WITH the keeper — used by the
// swap panel ("you'll {verb} {bixiName}"). Kept in one place so the copy
// stays consistent everywhere.
const ACTION_VERB: Record<string, string> = {
  feed: 'feed',
  water: 'water',
  pet: 'pet',
  shower: 'shower',
  books: 'read with',
  scroll: 'scroll with',
  stretch: 'stretch with',
  sun: 'sun with',
};
// what he says when BOTH keepers are here at once - shown only when he's happy
const BOTH_HERE_LINES = [
  'you’re both here! best day 🌟', 'my two favorite people, together.', 'everyone’s home - i’m so happy!',
  'both of you at once? the dream.', 'this is my favorite kind of day.', 'together again - i love this.',
  'my whole world, right here.', 'you both showed up. my heart!', 'the three of us. perfect.',
  'i’ve got everyone i love here.',
];
// when a keeper hasn't shown up, EVERY action he does makes him mention missing
// them ({who} → the absent partner's name)
const MISS_LINES = [
  'i miss {who}… when are they back?', 'it’s not the same without {who}.',
  'do you think {who} is okay? i miss them.', 'tell {who} i miss them, okay?',
  'i keep waiting for {who} to come by.', 'i miss {who} being here with us.',
  'wish {who} were here for this too.', 'it’s quiet without {who} around.',
  'i saved a little wave for {who}…', 'come back soon, {who}.',
];
// when he's NOT green, "both here" skips the dance - a warmer, quieter bubble
const BOTH_HERE_SAD_LINES = [
  'you’re both here… that helps.', 'even low, you two lift me.', 'my two people. i needed this.',
  'together - maybe i’ll be okay.', 'you both came. that means a lot.', 'a little brighter with you both here.',
  'it’s easier with the two of you.', 'you’re here together. i feel it.',
];
// gift delivery lines - Bixi speaks when a gift arrives. {sender} = the partner
// who sent it, {me} = the recipient. Alternated via the shuffle-bag.
const HUG_GIFT_LINES = [
  '{sender} pulled {me} into the biggest hug',
  '{sender} told me to squeeze {me} tight!',
  '{sender} wrapped {me} up in a warm hug',
  '{sender} sent {me} a hug through me',
  '{sender} misses {me} - here’s a hug!',
];
const FLOWER_GIFT_LINES = [
  '{sender} told me to give this to you 🌸',
  '{sender} picked this flower just for you 🌷',
  '{sender} said you should have this one 🌹',
  '{sender} wanted me to bring you a flower 🌸',
  '{sender} is thinking of you - this is from them 🌷',
];
const BOUQUET_GIFT_LINES = [
  '{sender} gathered a whole bouquet just for you 💐',
  '{sender} sent this bouquet - {me} you have to see it 💐',
  '{sender} said one flower wasn’t enough for you 💐',
  '{sender} brought the whole garden for you 🌷🌸🌹',
  '{sender} picked every one of these for you 💐',
];
// One-shot bubble that fires BEFORE the delivery queue when 2+ gifts are
// waiting. Sets the tone ("they were really thinking of you") so the queue
// itself just uses each gift's normal per-kind line, back to back.
const MULTI_INTRO_LINES = [
  '{sender} was thinking about you a LOT today haha',
  '{sender} really couldn’t stop themselves 😅',
  '{sender} sent a whole bunch, they really adore you',
  '{sender} was feeling extra, they piled it on haha',
  'wow, {sender} really really loves you today 💕',
];
// shown once when a keeper returns after a real absence (>24h). longing + needs
// them - the in-app half of the "missed you" nudge. no blame, just pull.
const WELCOME_BACK_LINES = [
  'took you so long? 🥺 i was starting to think you forgot me…',
  'you’re back! i missed you so much - don’t disappear like that again? 🌱',
  'there you are 🥺 it got so quiet… i really needed you here.',
  'i kept looking at the door for you 🥺 i missed you. stay a while?',
  'i was scared you weren’t coming back… i need you here, you know? 🌱',
  'finally 🥹 i missed you more than i can say. don’t go far again?',
];
// Once per calendar day, a warm little hello - a tiny reason to open the app.
// Rendered as a SPECIAL bubble (coloured border + soft glow, colour rotates
// per calendar day). Kept short so the bubble reads instantly, warm without
// being saccharine.
// FIRST LOVE DAY (Sept 19) — overrides the daily hello for that single day.
// Warm, action-oriented, no em dashes.
const FIRST_LOVE_LINES = [
  'psst. september 19th is first love day. surprise them with a flower.',
  'first love day today. send a little something? a flower would land perfectly.',
  "today's about love. a flower, a note, or a kind word. pick one, don't overthink.",
  "it's first love day. a flower does the whole job. i'll wait right here.",
  "first love day. today's the day to be the softer one first.",
  "today's first love day. gift a flower, leave a note, hug longer than usual.",
  "it's first love day. one small gesture. that's the whole assignment.",
  "first love day. show up for them today. a flower's a good starting move.",
  'pssst. september 19. first love day. don’t let it pass quiet.',
  "it's first love day. even a note counts. even a tiny one.",
];

const DAILY_HELLO_LINES = [
  'good to see you again 🌱',
  'it’s going to be a good day',
  'welcome back, friend',
  'the sun kept your spot warm ☀️',
  'was hoping you’d stop by',
  'hi hi hi 🌱',
  'the world’s a bit warmer when you’re here',
  'been thinking about you',
  'today looks brighter already',
  'you made it. that’s the hard part',
  'proud of you for showing up',
  'saved the cozy corner for you',
  'i had a good feeling today',
  'perfect timing, as always',
  'little sprout says hi 🌱',
  'take a breath, you’re here now',
  'today’s a fresh page',
  'so glad you came by',
  'i counted the hours 💛',
  'the tea’s still warm ☕',
  'let’s make it a slow, nice day',
  'the birds mentioned you this morning',
  'i saw the sun and thought of you',
  'okay - now it feels like home',
  'good morning, sweet one',
  'you brought the light with you',
  'a little day, a little you 🌱',
  'this is the best part of my day',
  'new day, hope it’s a warm one',
  'a soft start for a soft heart',
  'you smell like sunshine today',
  'the leaves waved hello for me',
  'today feels kind, doesn’t it',
  'let’s take today gently',
  'you are exactly on time',
  'a little wind, a little you 🌿',
  'you always know when to visit',
  'i missed the sound of you',
  'the day picked up when you did',
  'wishing you a slow, sweet day',
  'saw a butterfly - thought of you 🦋',
  'you’re my favorite kind of day',
  'the little sprout perked up when you came',
  'here’s to a soft, gentle today',
  'i hope your heart is easy today',
  'today can be however you want',
  'nothing’s missing now that you’re here',
  'a warm hello for a warm heart',
  'i saved a whole cloud for you ☁️',
  'the day feels friendlier with you in it',
  'you brought the good weather with you',
  'a little smile from me to you',
  'thanks for coming back to me',
  'we’ll do today together, okay?',
  'i had a dream about you last night 🌙',
  'you look like good news',
];
// Border + glow colours the daily hello cycles through, one per calendar day.
// Warm palette that reads clean against the cream bubble fill.
const SPECIAL_BUBBLE_COLORS = [
  '#f0895f', // accent orange
  '#7fc07a', // leaf green
  '#e8a3c4', // pink
  '#a877f5', // purple
  '#5a94c9', // deep blue
  '#d99a3a', // amber
  '#68b7a0', // sage
];
function specialColorForToday(now: number): string {
  const dayIdx = Math.floor(now / (24 * 60 * 60 * 1000));
  return SPECIAL_BUBBLE_COLORS[Math.abs(dayIdx) % SPECIAL_BUBBLE_COLORS.length];
}
// shuffle-bag per bucket: hands out every line once before reshuffling → feels fresh, still reuses
const _bags: Record<string, number[]> = {};
/** Trim a display name to first word (drops email fragments like "waleed email"),
 * capped at 10 chars so the pill under the mood card fits on iPhone X width. */
function shortName(name: string | null | undefined): string {
  if (!name) return 'them';
  const first = name.trim().split(/\s+/)[0] ?? name;
  return first.length > 10 ? `${first.slice(0, 10)}…` : first;
}

/** First letter of a display name, uppercased. Empty → "?". */
function initialFor(name: string | null | undefined): string {
  const s = (name ?? '').trim();
  return s ? s[0].toUpperCase() : '?';
}

/** Deterministic warm-palette color for the avatar circle, keyed on the name so
 * it stays stable across sessions. Ten curated hues (all readable on the dark bg). */
function avatarColor(name: string | null | undefined): string {
  const palette = ['#e090b5', '#e0a94a', '#7fc07a', '#63a9d6', '#f0895f', '#c9a2e0', '#5cc0b4', '#e07a5f', '#8fcf9a', '#7fa8d0'];
  const s = (name ?? '').trim();
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
}

/** Compact human-readable "last seen" — "just now" / "5m ago" / "3h ago" /
 * "yesterday" / "3d ago" / "a while ago". `at` is epoch ms; null → 'a while ago'. */
function formatLastSeen(at: number | null | undefined, now: number): string {
  if (at == null) return 'a while ago';
  const secs = Math.max(0, Math.floor((now - at) / 1000));
  if (secs < 60) return 'just now';
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days}d ago`;
  return 'a while ago';
}

function nextLine(bucket: string, arr: string[]): string {
  if (!arr || arr.length === 0) return '';
  if (arr.length === 1) return arr[0];
  let bag = _bags[bucket];
  if (!bag || bag.length === 0) {
    bag = arr.map((_, i) => i);
    for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
    _bags[bucket] = bag;
  }
  return arr[bag.pop() as number];
}

const STATE_PILL: Record<MoodState, { label: string; color: string }> = {
  thriving: { label: 'Thriving', color: LEAF },
  content: { label: 'Content', color: '#9ccf8f' },
  drifting: { label: 'Drifting', color: FEED },
  wilting: { label: 'Wilting', color: HEART },
  sad: { label: 'Missing you', color: FEED },
  dormant: { label: 'Dormant', color: DIM },
};

function Bell() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Path d="M6 9a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6Z" stroke={CREAM} strokeWidth={1.7} fill="none" strokeLinejoin="round" />
      <Path d="M10 19a2 2 0 0 0 4 0" stroke={CREAM} strokeWidth={1.7} fill="none" strokeLinecap="round" />
    </Svg>
  );
}
function BookIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Path d="M5 5a2 2 0 0 1 2-2h11v16H7a2 2 0 0 0-2 2Z" stroke={CREAM} strokeWidth={1.7} fill="none" strokeLinejoin="round" />
      <Path d="M5 19a2 2 0 0 1 2-2h11" stroke={CREAM} strokeWidth={1.7} fill="none" strokeLinecap="round" />
    </Svg>
  );
}
function GiftIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Path d="M4 9h16v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Z" stroke={CREAM} strokeWidth={1.7} fill="none" strokeLinejoin="round" />
      <Path d="M3 6h18v3H3Z" stroke={CREAM} strokeWidth={1.7} fill="none" strokeLinejoin="round" />
      <Path d="M12 6v14" stroke={CREAM} strokeWidth={1.7} strokeLinecap="round" />
      <Path d="M12 6C11 3.8 7.8 3.8 8 5.8 8.2 7 10.4 6 12 6Zm0 0c1-2.2 4.2-2.2 4 -0.2C15.8 7 13.6 6 12 6Z" stroke={CREAM} strokeWidth={1.7} fill="none" strokeLinejoin="round" />
    </Svg>
  );
}
function NoteIcon({ color = CREAM }: { color?: string }) {
  return (
    <Svg width={21} height={21} viewBox="0 0 24 24" fill="none">
      <Path d="M4 5.5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-4 3.5V15.5H6a2 2 0 0 1-2-2Z"
        stroke={color} strokeWidth={1.7} strokeLinejoin="round" />
      <Path d="M8 8.5h8M8 11.5h5" stroke={color} strokeWidth={1.7} strokeLinecap="round" />
    </Svg>
  );
}
/** slowly-pulsing "live" dot - a solid dot with a breathing halo. */
function PulseDot({ color = LEAF, size = 7 }: { color?: string; size?: number }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(a, { toValue: 1, duration: 1400, useNativeDriver: true }),
        Animated.timing(a, { toValue: 0, duration: 1400, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [a]);
  const scale = a.interpolate({ inputRange: [0, 1], outputRange: [1, 2.1] });
  const opacity = a.interpolate({ inputRange: [0, 1], outputRange: [0.85, 0] });
  return (
    <View style={{ width: size * 2.4, height: size * 2.4, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: color, transform: [{ scale }], opacity }} />
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
    </View>
  );
}
const HEART_PATH =
  'M12 20.3l-1.45-1.32C5.4 14.24 2 11.16 2 7.5 2 4.42 4.42 2 7.5 2c1.74 0 3.41.81 4.5 2.09C13.09 2.81 14.76 2 16.5 2 19.58 2 22 4.42 22 7.5c0 3.66-3.4 6.74-8.55 11.49L12 20.3z';
/** the streak heart - outline always visible; each half fills (coral) when that
 * keeper has acted this cycle. Full = both acted → the streak ticks. */
function Heart({ size = 18, left, right, idKey }: { size?: number; left: boolean; right: boolean; idKey: string }) {
  const cid = `heartclip-${idKey}`;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Defs>
        <ClipPath id={cid}><Path d={HEART_PATH} /></ClipPath>
      </Defs>
      <Path d={HEART_PATH} fill="rgba(224,122,95,0.14)" stroke={HEART} strokeWidth={1.4} />
      <G clipPath={`url(#${cid})`}>
        {left && <Rect x={0} y={0} width={12} height={24} fill={HEART} />}
        {right && <Rect x={12} y={0} width={12} height={24} fill={HEART} />}
      </G>
    </Svg>
  );
}


/** streak pill - a heart + the streak number. Tap for the explainer; the heart
 * pulses when ~5h from breaking. Each half fills per parent's action this cycle. */
function StreakBadge({
  streak, atRisk, leftFill, rightFill, onPress,
}: {
  streak: number; atRisk: boolean; leftFill: boolean; rightFill: boolean; onPress: () => void;
}) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!atRisk) { a.stopAnimation(); a.setValue(0); return; }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(a, { toValue: 1, duration: 850, useNativeDriver: true }),
        Animated.timing(a, { toValue: 0, duration: 850, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [atRisk, a]);
  const opacity = a.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0.9] });
  return (
    <Pressable style={styles.circleBtn} onPress={onPress} hitSlop={6}>
      {atRisk && <Animated.View style={[styles.streakGlow, { opacity }]} pointerEvents="none" />}
      <Text style={styles.streakFire}>🔥</Text>
      <Text style={styles.streakNum}>{streak}</Text>
    </Pressable>
  );
}

/** small circular mood gauge with the % (one decimal) inside; bumps on `anim`. */
function MoodRing({ pct, color, size = 36, anim }: { pct: number; color: string; size?: number; anim?: Animated.Value }) {
  const STROKE = 3.5;
  const R = (size - STROKE) / 2;
  const CIRC = 2 * Math.PI * R;
  const c = size / 2;
  const scale = anim ? anim.interpolate({ inputRange: [0, 1], outputRange: [1, 1.28] }) : 1;
  return (
    <Animated.View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', transform: [{ scale }] }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={c} cy={c} r={R} stroke="rgba(245,239,227,0.16)" strokeWidth={STROKE} fill="none" />
        <Circle cx={c} cy={c} r={R} stroke={color} strokeWidth={STROKE} fill="none"
          strokeDasharray={CIRC} strokeDashoffset={CIRC * (1 - Math.max(0, Math.min(100, pct)) / 100)} strokeLinecap="round"
          transform={`rotate(-90 ${c} ${c})`} />
      </Svg>
      <Text style={styles.moodRingTxt}>{pct.toFixed(1)}</Text>
    </Animated.View>
  );
}

/** slick "misses {who}" line under the mood card - plain text, full name. */
function MissBanner({ bixiName, who }: { bixiName: string; who: string }) {
  return (
    <View style={styles.missBanner}>
      <Text style={styles.missHeart}>💔</Text>
      <Text style={styles.missTxt}>
        {bixiName} misses <Text style={styles.missName}>{who}</Text>
      </Text>
    </View>
  );
}

/** homepage hint that drops in when the other keeper left an unread note. */
/** slick invite affordance - accent "+" button with a soft breathing halo. */
function InvitePlus({ onPress }: { onPress: () => void }) {
  // small + slick - a quiet accent chip, no loud pulsing halo
  return (
    <Pressable onPress={onPress} hitSlop={12} style={styles.inviteBtn}>
      <Svg width={13} height={13} viewBox="0 0 24 24">
        <Path d="M12 5v14M5 12h14" stroke={ACCENT} strokeWidth={2.6} strokeLinecap="round" />
      </Svg>
    </Pressable>
  );
}

function NoteHint({ who, onPress }: { who: string; onPress: () => void }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(a, { toValue: 1, useNativeDriver: true, speed: 12, bounciness: 11 }).start();
  }, [a]);
  const translateY = a.interpolate({ inputRange: [0, 1], outputRange: [-18, 0] });
  return (
    <Animated.View style={{ opacity: a, transform: [{ translateY }] }}>
      <Pressable onPress={onPress} style={({ pressed }) => [styles.noteHint, pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] }]}>
        <Text style={styles.noteHintEmoji}>💌</Text>
        <Text style={styles.noteHintTxt} numberOfLines={1}>
          <Text style={styles.noteHintName}>{who}</Text> left you a note
        </Text>
        <Text style={styles.noteHintArrow}>›</Text>
      </Pressable>
    </Animated.View>
  );
}

type PanelKey = 'water' | 'feed' | 'pet' | 'shower' | 'books' | 'stretch' | 'scroll' | 'sun';
type ActionDef = {
  key: PanelKey; label: string; tint: string; side: 'left' | 'right';
  metric: 'feed' | 'water' | 'bond';
  img?: number; Icon?: ComponentType<{ size?: number; color?: string }>;
};
const ACTIONS: ActionDef[] = [
  // Pet is shared (neither keeper owns it) so it sits at the very top of
  // the left rail as action #1 for BOTH parents. Anchoring it here keeps
  // the "always tappable" action instantly reachable regardless of the
  // weekly rotation.
  { key: 'pet', label: 'Pet', tint: '#e090b5', side: 'left', metric: 'bond', img: IC.heart },
  { key: 'water', label: 'Water', tint: '#63a9d6', side: 'left', metric: 'water', img: IC.water },
  { key: 'feed', label: 'Feed', tint: '#e0a94a', side: 'left', metric: 'feed', img: IC.feed },
  { key: 'books', label: 'Storytime', tint: READ, side: 'left', metric: 'bond', Icon: BooksIcon },
  { key: 'scroll', label: 'Scroll', tint: SCROLL, side: 'right', metric: 'bond', Icon: ScrollIcon },
  { key: 'shower', label: 'Shower', tint: SHOWER, side: 'right', metric: 'bond', Icon: ShowerIcon },
  { key: 'stretch', label: 'Stretch', tint: STRETCH, side: 'right', metric: 'bond', Icon: StretchIcon },
  { key: 'sun', label: 'Sun', tint: SUN, side: 'right', metric: 'bond', Icon: SunIcon },
];
function renderActionIcon(a: ActionDef, size = 24) {
  if (a.img) return <Image source={a.img} style={{ width: 26, height: 26 }} contentFit="contain" />;
  const Icon = a.Icon!;
  return <Icon color={a.tint} size={size} />;
}

// a single gift in the delivery queue. `id` forces a fresh cinematic per gift.
type GiftItem = { id: number; kind: GiftKind; line: string };
type GiftBoot = { intro: string | null; items: GiftItem[] };
let _giftSeq = 0;

// Build the delivery queue from waiting gifts. Every item uses its NORMAL
// per-kind line (no more "sender keeps sending" per-gift lines). When there
// are 2+ gifts, an `intro` bubble fires first ("{sender} was thinking about
// you a LOT haha") so the batch feels special without the queue itself
// interrupting each gift with meta commentary.
function buildGiftBoot(kinds: GiftKind[]): GiftBoot {
  const st = useBixi.getState();
  const cap = (s?: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
  const self = st.keepers.find((k) => k.isSelf);
  const partner = st.keepers.find((k) => !k.isSelf);
  const me = cap(self?.name && self.name !== 'You' && self.name !== 'Your person' ? self.name : '') || 'friend';
  const sender = cap(partner?.name && partner.name !== 'Your person' ? partner.name : '') || 'Your person';
  const items = kinds.map((kind) => {
    const linePool =
      kind === 'flower'  ? FLOWER_GIFT_LINES  :
      kind === 'bouquet' ? BOUQUET_GIFT_LINES :
      HUG_GIFT_LINES;
    const lineTag =
      kind === 'flower'  ? 'gift:flower'  :
      kind === 'bouquet' ? 'gift:bouquet' :
      'gift:hug';
    const line = nextLine(lineTag, linePool)
      .replace(/\{sender\}/g, sender)
      .replace(/\{me\}/g, me);
    return { id: ++_giftSeq, kind, line };
  });
  const intro = kinds.length > 1
    ? nextLine('gift:multi-intro', MULTI_INTRO_LINES)
        .replace(/\{sender\}/g, sender)
        .replace(/\{me\}/g, me)
    : null;
  return { intro, items };
}

// compute the waiting-gift boot from the CURRENT store (already hydrated
// during splash) so a pending gift plays on the very first frame - the
// recipient never sees idle Bixi first.
function initialGiftBoot(): GiftBoot {
  if (!IS_ONLINE) return { intro: null, items: [] };
  const kinds = (useBixi.getState().pendingGifts ?? []) as GiftKind[];
  return kinds.length ? buildGiftBoot(kinds) : { intro: null, items: [] };
}

export default function Home() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const s = useBixi();
  const [now, setNow] = useState(Date.now());

  const [openPanel, setOpenPanel] = useState<PanelKey | null>(null);
  const [partnerHere, setPartnerHere] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteCode, setInviteCode] = useState('');
  // invite sheet has two modes: share your code, or JOIN someone else's Bixi
  const [joinView, setJoinView] = useState<'share' | 'enter' | 'confirm'>('share');
  const [joinCode, setJoinCode] = useState('');
  const [joinPreview, setJoinPreview] = useState<InvitePreview | null>(null);
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinErr, setJoinErr] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [doodleMode, setDoodleMode] = useState(false);
  // custom glass modal for the doodle unlock. `kind` chooses between the buy
  // prompt and the not-enough-coins error, both in the same sheet.
  const [doodleBuyModal, setDoodleBuyModal] = useState<{ kind: 'buy' | 'need_more'; busy?: boolean; err?: string | null } | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [streakOpen, setStreakOpen] = useState(false);
  const [reaction, setReaction] = useState<{ key: string; at: number } | null>(null);
  const [dialog, setDialog] = useState<{ text: string; at: number; variant?: 'normal' | 'special'; color?: string } | null>(null);
  const showDialog = (text: string, variant: 'normal' | 'special' = 'normal', color?: string) =>
    setDialog({ text, at: Date.now(), variant, color });
  // ref of the CURRENT dialog so effects (e.g. daily-hello timer) can check
  // whether a bubble is on screen right now without capturing stale state.
  const dialogRef = useRef(dialog);
  useEffect(() => { dialogRef.current = dialog; }, [dialog]);
  // full-screen gift delivery cinematic - a queue so back-to-back gifts play
  // one after another. When 2+ gifts arrive, a one-shot intro bubble fires
  // FIRST (see the effect below), then the queue starts. `giftOverlay` is the
  // one showing now; the rest wait in the ref.
  const [giftBoot] = useState(() => initialGiftBoot());
  const [giftOverlay, setGiftOverlay] = useState<GiftItem | null>(
    () => (giftBoot.intro ? null : (giftBoot.items[0] ?? null))
  );
  const giftQueue = useRef<GiftItem[]>(giftBoot.intro ? giftBoot.items : giftBoot.items.slice(1));
  // reaction relay: my ritual / care / arrival also play on my partner's phone
  const reactSend = useRef<((key: string) => void) | null>(null);
  const lastArrivalAt = useRef(0);

  // the "both keepers here" celebration - fire once per ~10s across every trigger
  // (my presence, the bloom moment, and my partner's broadcast can all land at once).
  const fireArrival = () => {
    const t = Date.now();
    if (t - lastArrivalAt.current < 10000) return;
    lastArrivalAt.current = t;
    // ANDROID: sad arrival line disabled per Waleed — always warm/happy welcome.
    void deriveMoodState;
    showDialog(nextLine('happy:arrival', BOTH_HERE_LINES));
  };
  const onIncomingCue = (key: string) => {
    if (key === 'arrival') { fireArrival(); return; }
    setReaction({ key, at: Date.now() }); // partner's ritual / care plays here too
  };

  const mode = modeOf(s.keepers);
  const paired = mode === 'paired';
  const self = s.keepers.find((k) => k.isSelf);
  const partner = s.keepers.find((k) => !k.isSelf);
  const moodState = deriveMoodState(s, now);
  const pill = STATE_PILL[moodState];
  const isDormant = false; // ANDROID: dormant state disabled per Waleed — no locked actions, no "fading" tagline.
  const moodPct = Math.max(0, Math.min(100, s.mood));
  const moodPulse = useRef(new Animated.Value(0)).current;
  const bumpMood = () => {
    moodPulse.setValue(0);
    Animated.sequence([
      Animated.spring(moodPulse, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 14 }),
      Animated.timing(moodPulse, { toValue: 0, duration: 240, useNativeDriver: true }),
    ]).start();
  };
  const selfId = self?.id ?? 'self';

  // Expandable partner activity — tap the "last seen" line to reveal the
  // last few things they did (fed, watered, hugs, etc.). Fetched lazily on
  // first expand, then cached until the partner or pair changes.
  const [recentOpen, setRecentOpen] = useState(false);
  const [recent, setRecent] = useState<RecentCareEvent[] | null>(null);
  const [recentLoading, setRecentLoading] = useState(false);
  const partnerId = partner?.id;
  useEffect(() => {
    // Invalidate cache when the partner or pair changes.
    setRecent(null);
    setRecentOpen(false);
  }, [partnerId, s.pairId]);
  const toggleRecent = () => {
    tapHaptic();
    const next = !recentOpen;
    setRecentOpen(next);
    if (next && recent == null && !recentLoading && s.pairId && partnerId) {
      setRecentLoading(true);
      fetchRecentCare(s.pairId, partnerId, 4)
        .then((r) => setRecent(r))
        .catch(() => setRecent([]))
        .finally(() => setRecentLoading(false));
    }
  };

  const authUid = useAuth((st) => st.userId);
  const vipUser = !!authUid && VIP_UIDS.has(authUid); // cosmetic name flourish, me only
  // the VIP tulip gently leans + sways against the name, like it's resting on it
  const tulipSway = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!vipUser) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(tulipSway, { toValue: 1, duration: 2600, useNativeDriver: true }),
        Animated.timing(tulipSway, { toValue: 0, duration: 2600, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [vipUser, tulipSway]);

  const day = s.createdAt ? Math.floor((now - s.createdAt) / (24 * HOUR)) + 1 : 1;
  // Freemium pivot: skin is chosen in the Accessories shop, not driven by streak.
  // The old SKIN_TIERS auto-upgrade + GROW_LINES bubble were removed here.

  // Weekly care schedule: on open (once per pair change), ask the server to
  // (re)shuffle if a week has passed and refresh assignments. If it returns a
  // higher sequence than we've shown, pop the full-screen schedule sheet.
  const [showSchedule, setShowSchedule] = useState(false);
  // Fires at most ONCE per Home lifetime — so `paired` flipping mid-session
  // (co-parent joins, sync race) can't re-pop the sheet after the user
  // dismissed it. React state resets on cold start, so "once per lifetime"
  // ≈ "once per launch" — matches the product requirement.
  const shownThisMount = useRef(false);
  useEffect(() => {
    if (!s.pairId || !paired) return;
    let cancelled = false;
    (async () => {
      try {
        const w = await weeklyCareSchedule(s.pairId!);
        if (!w || cancelled) return;
        useBixi.setState({
          careAssignments: w.assignments,
          weeklyRotationAt: w.nextRotationAt,
          weeklyCareSeq: w.careWeekSeq,
        });
        // Once per mount, unless the user opted out via "don't show again".
        if (!shownThisMount.current && !useBixi.getState().hideWeeklyScheduleSheet) {
          shownThisMount.current = true;
          setShowSchedule(true);
        }
      } catch {
        // silent: fall back to whatever assignments the normal sync loaded
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.pairId, paired]);

  const partnerName = partner?.name && partner.name !== 'Your person' ? partner.name : 'your person';
  const partnerLabel = partnerName === 'your person'
    ? 'your person'
    : partnerName.charAt(0).toUpperCase() + partnerName.slice(1);
  // "misses" is decoupled from the mood band: Bixi misses whoever hasn't shown
  // up (drifted >24h), even when the meter has cratered to dormant, and even if
  // BOTH keepers are away. On the drifted keeper's OWN phone it reads "you";
  // on the present keeper's it's the absent partner's name.
  const drifted = paired ? driftedKeepers(s, now) : [];
  const missActive = drifted.length > 0;
  const missWho = missActive && drifted.some((k) => k.isSelf) ? 'you' : partnerLabel;
  const partnerDrifted = drifted.some((k) => !k.isSelf); // the OTHER keeper is away
  // ── streak heart ──────────────────────────────────────────────────────────
  // Each keeper must act SINCE the last tick to fill their HALF of the heart; the
  // streak only ticks up when the heart is FULL (both halves) - the server
  // enforces the same. The heart stays FULL while the streak is safe, empties to
  // transparent ~5h before it would break, then gains a half per parent action.
  const cycleStart = s.lastStreakDayAt ?? 0;
  const selfContrib = self?.lastSeenAt != null && self.lastSeenAt > cycleStart;
  const partnerContrib = partner?.lastSeenAt != null && partner.lastSeenAt > cycleStart;
  const fallbackSeen = s.createdAt ?? now;
  const staleSeen = paired
    ? Math.min(self?.lastSeenAt ?? fallbackSeen, partner?.lastSeenAt ?? fallbackSeen)
    : (self?.lastSeenAt ?? fallbackSeen);
  const hoursToBreak = (staleSeen + 48 * HOUR - now) / HOUR; // must match recompute_pair (48h grace)
  const inDanger = s.streak > 0 && hoursToBreak <= 5; // ~5h from breaking → heart opens up
  const secured = s.streak > 0 && !inDanger; // safe → heart shows full
  const heartLeft = secured || selfContrib;
  const heartRight = secured || (paired ? partnerContrib : selfContrib);
  const tagline = isDormant ? `${s.bixiName} is fading. Feed and water him.` : '';

  // live status alerts pinned to the top of the notifications panel
  const notifAlerts: NotifAlert[] = [];
  if (isDormant) notifAlerts.push({ icon: '🥀', text: `${s.bixiName} is fading. feed & water him`, tint: '#ff8a7a' });
  else if (missActive) notifAlerts.push({ icon: '💔', text: `${s.bixiName} misses ${missWho}` });
  if (inDanger) notifAlerts.push({ icon: '❤️', text: paired ? `Act now, you both need to keep the streak` : `Do any action to keep your streak alive` });
  const hasNotif = inDanger || missActive || isDormant;

  const greeting = (() => {
    const h = new Date(now).getHours();
    return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  })();
  const rawName = self?.name && self.name !== 'You' && self.name !== 'Your person' ? self.name : '';
  const myName = rawName ? rawName.charAt(0).toUpperCase() + rawName.slice(1) : 'friend';

  // per-action 3-hour cooldown → minutes remaining (0 = ready). Tracked per
  // device since cooldowns are per-keeper.
  const COOLDOWN_MS = 3 * 60 * 60 * 1000;
  const lockFor = (kind: string) => {
    const t = s.actionAt?.[kind];
    return t ? Math.max(0, Math.ceil((t + COOLDOWN_MS - now) / 60000)) : 0;
  };
  // Raw meter health (0-100). Drives the FILL of the meter bar (visual state
  // of feed/water/bond). Unchanged from before.
  const metricValue = (a: ActionDef) =>
    a.metric === 'feed' ? s.feed : a.metric === 'water' ? s.water : (self?.bond ?? 0);
  // Mood contribution from this specific action (integer mood points, 0..~30).
  //   mood = 0.30·feed + 0.30·water + 0.40·bond
  const BOND_ACTION_COUNT = ACTIONS.filter((a) => a.metric === 'bond').length; // 6
  const moodContribution = (a: ActionDef): number => {
    const raw = metricValue(a);
    if (a.metric === 'feed') return Math.round(0.30 * raw);
    if (a.metric === 'water') return Math.round(0.30 * raw);
    return Math.round((0.40 / BOND_ACTION_COUNT) * raw); // bond
  };
  const moodMax = (a: ActionDef): number => {
    if (a.metric === 'feed' || a.metric === 'water') return 30;
    return Math.round(40 / BOND_ACTION_COUNT); // ≈ 7
  };
  const openAction = ACTIONS.find((a) => a.key === openPanel) ?? null;
  // keep the action mounted through its close animation (openPanel clears first)
  const [panelAction, setPanelAction] = useState<ActionDef | null>(null);
  useEffect(() => {
    if (openAction) setPanelAction(openAction);
  }, [openAction]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => subscribe(), [s.pairId]);

  // live co-presence: show the names when the other parent is online + award
  // the "both here" bonus.
  useEffect(() => {
    if (!IS_ONLINE || !s.pairId || s.keepers.length < 2) { setPartnerHere(false); return; }
    const uid = useAuth.getState().userId;
    if (!uid) return;
    let asked = false;
    const ch = presenceForPair(s.pairId, uid, (n) => {
      setPartnerHere(n >= 2);
      if (n >= 2 && !asked) { asked = true; void actBothHere().catch(() => {}); }
    });
    return () => { void ch.unsubscribe(); };
  }, [s.pairId, s.keepers.length]);

  // ephemeral relay so a ritual / arrival / care triggered on one phone also
  // plays on the other. Broadcast (no DB), so it never triggers a hydrate.
  useEffect(() => {
    if (!IS_ONLINE || !s.pairId) { reactSend.current = null; return; }
    const { channel, send } = reactionChannel(s.pairId, (cue) => onIncomingCue(cue.key));
    reactSend.current = send;
    return () => { reactSend.current = null; void channel.unsubscribe(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.pairId]);

  // in-app "your person joined" the moment the pair blooms
  const prevPaired = useRef(paired);
  useEffect(() => {
    if (paired && !prevPaired.current) {
      setInviteOpen(false);
      fireArrival(); reactSend.current?.('arrival'); // both-parents clip the moment it blooms
      Alert.alert(`${s.bixiName} bloomed 🌸`, `Your person joined. You're raising ${s.bixiName} together now.`);
    }
    prevPaired.current = paired;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paired, s.bixiName]);

  // a gift is waiting → play it on open, mark delivered, offer one back in kind.
  // Ref is true once the boot queue has fired OR an intro is queued up to fire.
  const giftShown = useRef(!!giftOverlay || !!giftBoot.intro);
  // Delay before the cinematic starts, so the intro bubble finishes reading.
  // Matches the special-bubble hold in DialogBubble (4200ms) plus its exit anim.
  const MULTI_INTRO_DELAY = 4600;
  // if the first-frame overlay fired, run its side-effects (mark delivered / clear) once
  useEffect(() => {
    if ((giftOverlay || giftBoot.intro) && IS_ONLINE && s.pairId) {
      void markGiftsDelivered(s.pairId).catch(() => {});
      useBixi.setState({ pendingGifts: [] });
    }
    // If we booted with an intro, show it now and defer the cinematic.
    if (giftBoot.intro) {
      showDialog(giftBoot.intro, 'special', '#e090b5');
      const t = setTimeout(() => {
        const next = giftQueue.current.shift() ?? null;
        setGiftOverlay(next);
      }, MULTI_INTRO_DELAY);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!IS_ONLINE || !s.pairId || s.pendingGifts.length === 0 || giftShown.current) return;
    giftShown.current = true;
    const boot = buildGiftBoot(s.pendingGifts as GiftKind[]);
    void markGiftsDelivered(s.pairId).catch(() => {});
    useBixi.setState({ pendingGifts: [] });
    if (boot.intro) {
      // Multi-gift: fire the intro bubble on the home screen, then start the
      // cinematic queue after the bubble reads. All items play back-to-back
      // with their normal per-kind lines.
      showDialog(boot.intro, 'special', '#e090b5');
      giftQueue.current = boot.items;
      setTimeout(() => {
        const next = giftQueue.current.shift() ?? null;
        setGiftOverlay(next);
      }, MULTI_INTRO_DELAY);
    } else {
      setGiftOverlay(boot.items[0] ?? null);
      giftQueue.current = boot.items.slice(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.pairId, s.pendingGifts]);

  // Daily hello - one warm bubble the first time the user opens the app each
  // calendar day. Special variant (coloured border + soft glow). Fires ~4.5s
  // after hydrate so it never collides with the "welcome back" bubble (2.6s)
  // or a pending gift. Skipped entirely if any of those took the moment.
  const dailyHelloChecked = useRef(false);
  useEffect(() => {
    if (dailyHelloChecked.current || !s._hydrated) return;
    const t = setTimeout(() => {
      if (dailyHelloChecked.current) return;
      dailyHelloChecked.current = true;
      const st = useBixi.getState();
      if (!st.onboarded || st.dormant || st.pendingGifts.length > 0) return;
      const last = st.lastDailyHelloAt;
      const now = Date.now();
      if (last > 0) {
        const a = new Date(last), b = new Date(now);
        if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()) return;
      }
      // don't stack on top of the welcome-back bubble (or any current dialog)
      if (dialogRef.current) return;
      st.markDailyHello();
      // Sept 19 = First Love Day — swap the daily hello for a hype-the-day line
      // that pushes users toward a gift/note/gesture. Local device date (not UTC)
      // so the day lines up with the user's morning, not a server day boundary.
      const today = new Date(now);
      const isFirstLoveDay = today.getMonth() === 8 && today.getDate() === 19; // Sept = month 8
      const pool = isFirstLoveDay ? FIRST_LOVE_LINES : DAILY_HELLO_LINES;
      const seed = isFirstLoveDay ? 'first-love' : 'daily-hello';
      showDialog(nextLine(seed, pool), 'special', specialColorForToday(now));
    }, 4500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s._hydrated]);

  // "took you so long?" - greet a keeper returning after a real absence (>24h since
  // their last care), once per absence. In-app half of the "missed you" nudge; reuses
  // the proven dialog path. Skips if a gift is waiting (that moment wins) or dormant.
  const welcomeChecked = useRef(false);
  useEffect(() => {
    if (welcomeChecked.current || !s._hydrated) return;
    // let the server hydrate land the real last_seen before we judge the gap
    const t = setTimeout(() => {
      if (welcomeChecked.current) return;
      const st = useBixi.getState();
      if (!st.onboarded || st.dormant || st.pendingGifts.length > 0) return;
      const me = st.keepers.find((k) => k.isSelf);
      const anchor = me?.lastSeenAt ?? st.createdAt ?? Date.now();
      const gapH = (Date.now() - anchor) / HOUR;
      if (gapH >= 24 && anchor !== st.welcomeBackAnchor) {
        welcomeChecked.current = true;
        st.markWelcomeBack(anchor);
        showDialog(nextLine('welcomeback', WELCOME_BACK_LINES));
      }
    }, 2600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s._hydrated]);

  const [replyKind, setReplyKind] = useState<GiftKind | null>(null);
  const [notifPrompt, setNotifPrompt] = useState(false);

  // after each cinematic finishes: if more gifts are queued, play the next one;
  // otherwise offer to send one back (custom in-app modal).
  const finishGift = (kind: GiftKind) => {
    if (giftQueue.current.length > 0) {
      setGiftOverlay(giftQueue.current.shift()!); // next gift, one after another
      return;
    }
    setGiftOverlay(null);
    giftShown.current = false; // let the next (live) gift play too
    setReplyKind(kind);
  };

  const giftBack = async (kind: GiftKind) => {
    if (!s.pairId) return;
    try {
      const r = await sendGift(s.pairId, kind);
      useBixi.setState({ walletCoins: r.coins, freeGiftsUsed: [...new Set([...s.freeGiftsUsed, kind])], giftSentPending: true });
    } catch (e: any) {
      const msg = String(e?.message ?? e);
      if (msg.includes('insufficient_coins')) Alert.alert('Out of coins', 'You need 5 coins. Get more in the Wardrobe.');
      else Alert.alert('Couldn’t send', 'Please try again in a moment.');
    }
  };

  // dormant: only feed & water are allowed; everything else is locked.
  const isLocked = (kind: string) => isDormant && kind !== 'feed' && kind !== 'water';
  // low mood = anything below Content (drives sad reactions + sad dialog)
  const bixiSad = false; // ANDROID: sad dialog lines disabled per Waleed — every care action picks from the happy pool.

  // ── care ownership ────────────────────────────────────────────────────────
  // partner's actions look greyed on the rail; tapping still opens the panel
  // (which shows "assigned to X · request swap" instead of a Care button).
  const uidNow = useAuth((st) => st.userId);
  const ownerOf = (kind: PanelKey): string | null | undefined => s.careAssignments?.[kind];
  const isPartnerOwned = (kind: PanelKey) => {
    if (!paired) return false;
    const owner = ownerOf(kind);
    return owner != null && owner !== uidNow;
  };

  // Which physical rail a given action ends up on, matching the same layout
  // rule used in the rails render below. Panel emerges from the correct side.
  const railSideOf = (kind: PanelKey): 'left' | 'right' => {
    if (!paired) return (ACTIONS.find((a) => a.key === kind)?.side ?? 'left') as 'left' | 'right';
    // Mirror the paired rail split above: pet pinned left, then up to 3 doable
    // on the left, remaining doable + all greyed on the right.
    if (kind === 'pet') return 'left';
    const doable = ACTIONS.filter((a) => a.key !== 'pet' && !isPartnerOwned(a.key));
    const leftDoableSet = new Set<string>(doable.slice(0, 3).map((a) => a.key));
    return leftDoableSet.has(kind) ? 'left' : 'right';
  };

  const tapAction = (kind: PanelKey) => {
    tapHaptic();
    if (isLocked(kind)) {
      showDialog(nextLine('dormant', DORMANT_LOCKED)); // "not right now…"
      return;
    }
    // Partner-owned actions still open the panel — that's where the
    // "request a swap" flow lives.
    if (paired && isPartnerOwned(kind)) {
      setOpenPanel((p) => (p === kind ? null : kind));
      return;
    }
    // On cooldown → Bixi speaks in his own voice instead of a dry "again in 3h".
    const lock = lockFor(kind);
    if (lock > 0) {
      const lines = COOLDOWN_LINES[kind];
      if (lines && lines.length) showDialog(nextLine(`cool:${kind}`, lines));
      else {
        const hrs = Math.max(1, Math.ceil(lock / 60));
        const label = ACTIONS.find((a) => a.key === kind)?.label ?? 'That';
        showDialog(`${label.toLowerCase()} again in ${hrs}h`);
      }
      return;
    }
    // Ready → fire the action directly, no modal.
    care(kind);
  };

  const care = (kind: PanelKey) => {
    // Client-side guard for a snappier "this belongs to your partner" message.
    // The server also enforces this (raises 'not_your_task') as the source of truth.
    if (isPartnerOwned(kind)) {
      tapHaptic();
      showDialog(`only ${partnerLabel} can do this one`);
      return;
    }
    tapHaptic();
    track('care_action', { kind });
    useBixi.getState().noteAction(kind);
    setReaction({ key: kind, at: Date.now() }); // BixiHero plays the (mood-appropriate) clip - LOCAL only
    if (partnerDrifted) {
      // a keeper is away → every action, he mentions missing them
      showDialog(nextLine('miss', MISS_LINES).replace(/\{who\}/g, partnerLabel));
    } else {
      const moodKey = bixiSad ? 'sad' : 'happy';
      const lines = LINES[moodKey][kind];
      if (lines) showDialog(nextLine(`${moodKey}:${kind}`, lines));
    }
    void Promise.resolve(actCare(kind)).then(() => {
      setNow(Date.now());
      // also counts toward the every-5th cadence, so active carers get asked too.
      setTimeout(() => { void maybeAskNotifications(); }, 1400); // let the reaction clip play first
    }).catch((e: any) => {
      // Server ownership guard - surface the reason (client optimistic reaction
      // stays visible; the bubble tells the user why the action didn't stick).
      const msg = String(e?.message ?? e);
      if (msg.includes('not_your_task')) {
        setReaction(null);
        showDialog(`only ${partnerLabel} can do this one`);
      }
    });
  };

  // soft-ask for notifications every 5th trigger (app open OR care action), no
  // matter what - no cap, no cooldown, just cadence. Only OS-level state can
  // stop it: skip if already granted, or if the user hard-denied (canAskAgain
  // === false), since re-prompting then can never surface the native dialog.
  const maybeAskNotifications = async () => {
    useBixi.getState().noteAppOpen();
    const { appOpenCount } = useBixi.getState();
    if (appOpenCount % 5 !== 0) return;
    const { granted, canAskAgain } = await notifStatus();
    if (granted || !canAskAgain) return;
    setNotifPrompt(true);
  };
  useEffect(() => {
    const t = setTimeout(() => { void maybeAskNotifications(); }, 1400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const doRevive = () => {
    tapHaptic();
    void Promise.resolve(actRevive()).then(() => setNow(Date.now())).catch(() => {});
  };

  // your person just showed up → both-parents celebration on BOTH phones
  const prevPartnerHere = useRef(partnerHere);
  useEffect(() => {
    if (partnerHere && !prevPartnerHere.current) { fireArrival(); reactSend.current?.('arrival'); }
    prevPartnerHere.current = partnerHere;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partnerHere]);

  // pulse the mood ring whenever mood rises - fires for BOTH parents, since a
  // remote action arrives via realtime and bumps s.mood here too.
  const prevMood = useRef(s.mood);
  useEffect(() => {
    if (s.mood > prevMood.current + 0.001) bumpMood();
    prevMood.current = s.mood;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.mood]);
  const openNotes = () => {
    tapHaptic();
    useBixi.getState().markNotesRead();
    setNoteOpen(true);
  };

  const openNotifs = () => {
    tapHaptic();
    useBixi.getState().markNotesRead();
    setNotifOpen(true);
  };

  const openStreak = () => { tapHaptic(); setStreakOpen(true); };

  const resetJoin = () => {
    setJoinView('share');
    setJoinCode('');
    setJoinPreview(null);
    setJoinErr(null);
    setJoinBusy(false);
  };
  const closeInvite = () => { setInviteOpen(false); resetJoin(); };

  // fetch (or reuse) the invite code without blocking the panel from opening
  const ensureInviteCode = async () => {
    const cached = useBixi.getState().inviteCode;
    if (cached) { setInviteCode(cached); return; }
    try {
      const code = await actInvite();
      setInviteCode(code);
      track('invite_created');
    } catch {
      setInviteCode(''); // leaves the button in "retry" state
    }
  };

  const openInvite = () => {
    tapHaptic();
    resetJoin();
    setInviteCode(useBixi.getState().inviteCode ?? ''); // show it instantly if we already have it
    setInviteOpen(true);       // open the panel NOW - no waiting on the network
    void ensureInviteCode();   // create/refresh the code in the background
  };

  // share a real tap-to-join link (the code also works if typed manually)
  const shareInvite = () => {
    const code = inviteCode || useBixi.getState().inviteCode;
    if (!code) { void ensureInviteCode(); return; }
    const link = `https://${UNIVERSAL_LINK_HOST}/join/${code}`;
    Share.share({
      message: `Let’s raise ${s.bixiName} together 🫶🌱\nTap here to become a parent to ${s.bixiName}: ${link}`,
      url: link,
    }).catch(() => {});
  };

  const joinErrText = (e: unknown): string => {
    const m = (e as { message?: string })?.message ?? '';
    if (m.includes('cannot_join_own_bixi')) return 'That’s your own code - share it with your person instead.';
    if (m.includes('leave_partner_first')) return 'You’re already co-parenting a Bixi. Leave that one first (You → Leave co-parent).';
    if (m.includes('invite_used')) return 'That code has already been used.';
    if (m.includes('invite_expired')) return 'That code has expired - ask for a fresh one.';
    if (m.includes('invalid_invite')) return 'We couldn’t find that code. Double-check it.';
    if (m.includes('pair_full')) return 'That Bixi already has two keepers.';
    if (m.includes('authenticated')) return 'Please sign in again to join.';
    return 'Something went wrong joining. Try again.';
  };

  const findOtherBixi = async () => {
    if (joinCode.trim().length !== 4 || joinBusy) return;
    setJoinErr(null);
    if (!IS_ONLINE) { setJoinView('confirm'); return; }
    setJoinBusy(true);
    try {
      const p = await invitePreview(joinCode.trim());
      setJoinPreview(p);
      setJoinView('confirm');
    } catch (e) {
      setJoinErr(joinErrText(e));
    } finally {
      setJoinBusy(false);
    }
  };

  const confirmJoinOther = async () => {
    successHaptic();
    setJoinErr(null);
    setJoinBusy(true);
    try {
      await actClaim(joinCode.trim()); // join_other releases your solo Bixi, then joins theirs
      track('invite_joined', { source: 'switch' });
      closeInvite();
    } catch (e) {
      setJoinErr(joinErrText(e));
      setJoinView('enter');
    } finally {
      setJoinBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <BixiHero stage={s.growthStage} mood={moodState} reaction={reaction} style={s.bixiStyle} />
      {/* gift cinematic plays in the Bixi layer - the home UI (header/footer)
          renders after this, so it stays visible on top while the gift plays */}
      {giftOverlay && <GiftDelivery key={giftOverlay.id} kind={giftOverlay.kind} line={giftOverlay.line} style={s.bixiStyle} me={myName} partner={partnerLabel} hasNext={giftQueue.current.length > 0} onDone={() => finishGift(giftOverlay.kind)} />}

      {/* received a gift → send one back? (custom modal) */}
      <Modal visible={!!replyKind} transparent animationType="fade" onRequestClose={() => setReplyKind(null)}>
        <Pressable style={styles.giftBackdrop} onPress={() => setReplyKind(null)}>
          <Pressable style={styles.giftSheet} onPress={() => {}}>
            {(() => {
              // Bouquet is always paid (20 coins); hug + flower keep the one-free-ever pathway.
              const isBouquet = replyKind === 'bouquet';
              const isHug = replyKind === 'hug';
              const isFree = !isBouquet && (s.freeGiftsUsed?.length ?? 0) === 0;
              const price = isBouquet ? 20 : 5;
              const title =
                isHug     ? `Hug ${partnerLabel} back?` :
                isBouquet ? `Send ${partnerLabel} a bouquet back?` :
                            `Send ${partnerLabel} a flower back?`;
              const body =
                isHug     ? `Wrap ${partnerLabel} in one back. They’ll feel it the moment they open Bixi.` :
                isBouquet ? `Send a whole bouquet back. ${partnerLabel} will see it bloom 💐` :
                            `Send one back. ${partnerLabel} will see it bloom.`;
              const verb = isHug ? 'Hug back' : isBouquet ? 'Send bouquet' : 'Send flower';
              return (
                <>
                  <Text style={styles.giftSheetTitle}>{title}</Text>
                  <Text style={styles.giftSheetBody}>{body}</Text>
                  <View style={styles.giftSheetRow}>
                    <Pressable style={[styles.giftBtn, styles.giftBtnGhost]} onPress={() => setReplyKind(null)}>
                      <Text style={styles.giftBtnGhostText} numberOfLines={1}>Not now</Text>
                    </Pressable>
                    <Pressable
                      style={[styles.giftBtn, styles.giftBtnPrimary, styles.giftBtnPrimaryRow]}
                      onPress={() => { const k = replyKind; setReplyKind(null); if (k) void giftBack(k); }}
                    >
                      <Text style={styles.giftBtnPrimaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
                        {verb}
                      </Text>
                      <Text style={styles.giftBtnPrimaryDot}>·</Text>
                      {isFree ? (
                        <Text style={styles.giftBtnPrimaryText} numberOfLines={1}>Free</Text>
                      ) : (
                        <>
                          <Image source={COIN_IMG} style={styles.giftBtnCoin} />
                          <Text style={styles.giftBtnPrimaryText} numberOfLines={1}>{price}</Text>
                        </>
                      )}
                    </Pressable>
                  </View>
                </>
              );
            })()}
          </Pressable>
        </Pressable>
      </Modal>

      {/* turn on notifications - custom modal */}
      <Modal visible={notifPrompt} transparent animationType="fade" onRequestClose={() => setNotifPrompt(false)}>
        <Pressable style={styles.giftBackdrop} onPress={() => setNotifPrompt(false)}>
          <Pressable style={styles.giftSheet} onPress={() => {}}>
            <Text style={styles.giftSheetTitle}>Turn on notifications 🌱</Text>
            <Text style={styles.giftSheetBody}>So you never let {s.bixiName} down. We’ll only nudge you when {s.bixiName} needs care or starts to miss you - nothing else, ever.</Text>
            <View style={styles.giftSheetRow}>
              <Pressable style={[styles.giftBtn, styles.giftBtnGhost]} onPress={() => setNotifPrompt(false)}>
                <Text style={styles.giftBtnGhostText}>Not now</Text>
              </Pressable>
              <Pressable style={[styles.giftBtn, styles.giftBtnPrimary]} onPress={() => { setNotifPrompt(false); void enableNotifications(s.bixiName); }}>
                <Text style={styles.giftBtnPrimaryText}>Turn on</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>


      <SafeAreaView edges={['top']} style={styles.header} pointerEvents="box-none">
        <View style={styles.headerLeft}>
          <Text style={styles.greeting}>{greeting} 👋</Text>
          <Pressable style={styles.nameRow} onPress={() => router.push('/you')}>
            <Text style={[styles.name, vipUser && styles.nameVip]} numberOfLines={1}>{myName}</Text>
            <View style={styles.nameChev}>
              <Svg width={16} height={16} viewBox="0 0 24 24">
                <Path d="M7 10l5 5 5-5" stroke={CREAM} strokeWidth={2.2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
            </View>
          </Pressable>

          {/* VIP tulip - tucked under the name, above the mood box, gently swaying */}
          {vipUser && (
            <Animated.Image
              source={require('../../../assets/images/tulip.png')}
              resizeMode="contain"
              style={[
                styles.nameTulipImg,
                { transform: [{ rotate: tulipSway.interpolate({ inputRange: [0, 1], outputRange: ['-6deg', '0deg'] }) }] },
              ]}
            />
          )}

          {/* mood status - ring gauge (%), "{name}'s mood" + state, and a ? for help */}
          <View style={styles.moodCard}>
            <MoodRing pct={moodPct} color={pill.color} anim={moodPulse} />
            <View style={styles.moodCardText}>
              <Text style={styles.moodTitle} numberOfLines={1}>{s.bixiName}'s mood</Text>
              <Text
                style={[styles.moodChipState, { color: missActive ? STATE_PILL.sad.color : pill.color }]}
                numberOfLines={1}
              >
                {missActive ? `Missing ${missWho}` : pill.label}
              </Text>
            </View>
            <Pressable style={styles.helpBtn} onPress={() => setGuideOpen(true)} hitSlop={8}>
              <Text style={styles.helpBtnTxt}>?</Text>
            </Pressable>
          </View>

          {/* Presence card under the mood box.
              - Both online → green pill with pulsing dot, both initials + names
              - Partner offline (paired) → subtle pill with a colored initial
                avatar for the partner + "· 3h ago"
              - Solo → nothing */}
          {partnerHere ? (
            <MotiView
              from={{ opacity: 0, translateY: -4 }}
              animate={{ opacity: 1, translateY: 0 }}
              transition={{ type: 'timing', duration: 260 }}
              style={styles.presencePill}
            >
              <View style={styles.presenceItem}>
                <MotiView
                  from={{ scale: 0.85, opacity: 0.55 }}
                  animate={{ scale: 1.15, opacity: 1 }}
                  transition={{ loop: true, type: 'timing', duration: 900 }}
                  style={styles.liveDot}
                />
                <Text style={styles.presencePillTxt} numberOfLines={1}>{shortName(myName)}</Text>
              </View>
              <View style={styles.presenceItem}>
                <MotiView
                  from={{ scale: 0.85, opacity: 0.55 }}
                  animate={{ scale: 1.15, opacity: 1 }}
                  transition={{ loop: true, type: 'timing', duration: 900, delay: 450 }}
                  style={styles.liveDot}
                />
                <Text style={styles.presencePillTxt} numberOfLines={1}>{shortName(partnerLabel)}</Text>
              </View>
            </MotiView>
          ) : paired && partner ? (
            <MotiView
              from={{ opacity: 0, translateY: -4 }}
              animate={{ opacity: 1, translateY: 0 }}
              transition={{ type: 'timing', duration: 260 }}
              style={styles.lastSeenBare}
            >
              <Pressable onPress={toggleRecent} hitSlop={8} style={styles.lastSeenRow}>
                <Text style={styles.lastSeenTxt} numberOfLines={1}>
                  {shortName(partnerLabel)}{' '}
                  <Text style={styles.lastSeenDim}>· last seen {formatLastSeen(partner.lastSeenAt, now)}</Text>
                </Text>
                <MotiView
                  animate={{ rotate: recentOpen ? '180deg' : '0deg' }}
                  transition={{ type: 'timing', duration: 200 }}
                  style={styles.lastSeenCaret}
                >
                  <Svg width={10} height={6} viewBox="0 0 10 6">
                    <Path d="M1 1l4 4 4-4" stroke="rgba(245,239,227,0.55)" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" fill="none" />
                  </Svg>
                </MotiView>
              </Pressable>
              {recentOpen && (
                <MotiView
                  from={{ opacity: 0, translateY: -2 }}
                  animate={{ opacity: 1, translateY: 0 }}
                  transition={{ type: 'timing', duration: 220 }}
                  style={styles.recentList}
                >
                  {recent == null ? (
                    <Text style={styles.recentDim}>loading…</Text>
                  ) : recent.length === 0 ? (
                    <Text style={styles.recentDim}>nothing yet</Text>
                  ) : (
                    recent.map((ev, i) => {
                      const label = ACTIONS.find((a) => a.key === ev.kind)?.label
                        ?? (ev.kind === 'daily' ? 'Daily' : ev.kind.charAt(0).toUpperCase() + ev.kind.slice(1));
                      const dot = ACTION_COLOR[ev.kind] ?? 'rgba(245,239,227,0.55)';
                      return (
                        <View key={`${ev.at}-${i}`} style={styles.recentRow}>
                          <View style={[styles.recentDot, { backgroundColor: dot }]} />
                          <Text style={styles.recentLabel}>{label}</Text>
                          <Text style={styles.recentAgo}>{formatLastSeen(ev.at, now)}</Text>
                        </View>
                      );
                    })
                  )}
                </MotiView>
              )}
            </MotiView>
          ) : null}
          {missActive && <MissBanner bixiName={s.bixiName} who={missWho} />}
        </View>

        <View style={styles.headerRight}>
          <View style={styles.iconRow}>
            {!paired && <InvitePlus onPress={openInvite} />}
            <StreakBadge
              streak={s.streak} atRisk={inDanger}
              leftFill={heartLeft} rightFill={heartRight} onPress={openStreak}
            />
            <Pressable style={styles.coinChip} onPress={() => router.push('/gift')} hitSlop={6}>
              <Image source={COIN_IMG} style={styles.coinChipIcon} />
              <Text style={styles.coinChipText}>{s.walletCoins}</Text>
            </Pressable>
            <Pressable style={styles.circleBtn} onPress={() => router.push('/journal')}>
              <BookIcon />
            </Pressable>
          </View>
          {!paired && (
            <Pressable onPress={openInvite} hitSlop={6} style={styles.inviteTagChip}>
              <Text style={styles.inviteTag} numberOfLines={1}>Invite your person</Text>
              <Svg width={12} height={12} viewBox="0 0 24 24">
                <Path d="M5 12h13M12 6l6 6-6 6" stroke={ACCENT} strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
            </Pressable>
          )}
        </View>
      </SafeAreaView>

      {/* the note - a rectangle under the streak/coin/journal icons, lined up
          with Bixi's mood box on the left */}
      {paired && (
        <View style={[styles.notePin, { top: insets.top + 64 }]} pointerEvents="box-none">
          <GlowNote
            pairId={s.pairId} selfId={selfId} partnerName={partnerLabel}
            open={noteOpen} onOpen={() => setNoteOpen(true)} onClose={() => setNoteOpen(false)}
          />
          {/* Brush pill: sits just under the note card.
              - Unlocked → opens the full-screen HomeDoodleOverlay to draw.
              - Locked  → confirms + spends 200 coins from the shared wallet
                to unlock. This is the only in-app entry point for the unlock
                after the notes modal doodle tab was removed. */}
          <Pressable
            onPress={() => {
              tapHaptic();
              if (s.doodleUnlocked) { setDoodleMode(true); return; }
              if (!s.pairId) return;
              const coinsNow = s.walletCoins ?? 0;
              setDoodleBuyModal({ kind: coinsNow < 20 ? 'need_more' : 'buy' });
            }}
            hitSlop={10}
            style={styles.brushPill}
          >
            <PaintBrushIcon size={16} color={CREAM} weight="fill" />
            <Text style={styles.brushPillTxt}>Doodle</Text>
          </Pressable>
        </View>
      )}

      {/* Action rails. Layout rule (paired users):
             LEFT  = doable (mine + shared), capped at 4. Extras spill to RIGHT.
             RIGHT = greyed (partner-owned) first, then any spilled doable below.
          If greyed > 4 (partner has more than 4), spill flips: greyed spills
          to LEFT, doable on right. Greyed always cluster on top of their rail,
          doable cluster below — never interleaved.
          Solo users use the plain hardcoded ACTIONS.side split. */}
      {(() => {
        if (!paired) {
          const leftRail = ACTIONS.filter((a) => a.side === 'left');
          const rightRail = ACTIONS.filter((a) => a.side === 'right');
          return (
            <>
              <View style={[styles.rail, styles.railLeft]} pointerEvents="box-none">
                {leftRail.map((a) => (
                  <ActionButton
                    key={a.key} iconNode={renderActionIcon(a)} label={a.label} tint={a.tint}
                    value={metricValue(a)} moodPts={moodContribution(a)}
                    lock={lockFor(a.key)} open={openPanel === a.key}
                    dim={isLocked(a.key)}
                    onToggle={() => tapAction(a.key)} side={'left'}
                  />
                ))}
              </View>
              <View style={[styles.rail, styles.railRight]} pointerEvents="box-none">
                {rightRail.map((a) => (
                  <ActionButton
                    key={a.key} iconNode={renderActionIcon(a)} label={a.label} tint={a.tint}
                    value={metricValue(a)} moodPts={moodContribution(a)}
                    lock={lockFor(a.key)} open={openPanel === a.key}
                    dim={isLocked(a.key)}
                    onToggle={() => tapAction(a.key)} side={'right'}
                  />
                ))}
              </View>
            </>
          );
        }
        // Paired: pet is shared (neither owner) and always pinned to the TOP
        // of the left rail — action #1 for both parents. The other 7 kinds
        // split by ownership: mine (doable) fills the rest of the left rail,
        // partner's (greyed) fills the right rail, with any spill balancing
        // across the two.
        const pet = ACTIONS.find((a) => a.key === 'pet')!;
        const doable = ACTIONS.filter((a) => a.key !== 'pet' && !isPartnerOwned(a.key));
        const greyed = ACTIONS.filter((a) => a.key !== 'pet' && isPartnerOwned(a.key));
        // Left rail holds pet + up to 3 of mine. Anything past 3 spills right.
        const leftDoable = doable.slice(0, 3);
        const doableSpill = doable.slice(3);
        const rightRail = [...greyed, ...doableSpill];
        const leftRail = [pet, ...leftDoable];
        const btnFor = (a: ActionDef, side: 'left' | 'right') => (
          <ActionButton
            key={a.key} iconNode={renderActionIcon(a)} label={a.label} tint={a.tint}
            value={metricValue(a)} moodPts={moodContribution(a)}
            lock={lockFor(a.key)} open={openPanel === a.key}
            dim={isLocked(a.key) || isPartnerOwned(a.key)}
            onToggle={() => tapAction(a.key)} side={side}
          />
        );
        return (
          <>
            <View style={[styles.rail, styles.railLeft]} pointerEvents="box-none">
              {leftRail.map((a) => btnFor(a, 'left'))}
            </View>
            <View style={[styles.rail, styles.railRight]} pointerEvents="box-none">
              {rightRail.map((a) => btnFor(a, 'right'))}
            </View>
          </>
        );
      })()}

      <DialogBubble dialog={dialog} onDone={() => setDialog(null)} />

      {/* bottom overlay - mood · tagline · one contextual action · stage footer */}
      <View style={[styles.bottom, { bottom: insets.bottom + 90 }]} pointerEvents="box-none">
        {tagline ? <Text style={styles.moodTagline}>{tagline}</Text> : null}

        {/* solo → invite CTA; paired → nothing here (streak lives in the badge) */}
        {!paired ? (
          <Pressable style={({ pressed }) => [styles.ctaPill, styles.ctaInvite, pressed && { opacity: 0.85 }]} onPress={openInvite}>
            <Text style={styles.invitePillText}>＋  Invite your person</Text>
          </Pressable>
        ) : null}

        {/* Coin balance chip removed from home — coins live on Gifts /
            Accessories tabs. */}
      </View>

      {panelAction && (
        <ActionPanel
          key={panelAction.key}
          action={panelAction}
          sideOverride={railSideOf(panelAction.key)}
          visible={openPanel === panelAction.key}
          value={metricValue(panelAction)}
          moodPts={moodContribution(panelAction)}
          moodMax={moodMax(panelAction)}
          lock={lockFor(panelAction.key)}
          onAct={() => { care(panelAction.key); setOpenPanel(null); }}
          onClose={() => setOpenPanel(null)}
          onClosed={() => setPanelAction(null)}
          ownedByPartner={paired && isPartnerOwned(panelAction.key)}
          partnerName={partnerLabel}
          bixiName={s.bixiName || 'Bixi'}
          weeklyRotatesInDays={Math.max(0, Math.ceil((s.weeklyRotationAt - now) / (24 * 3600 * 1000)))}
        />
      )}

      {/* Full-screen "this week's cares" sheet. Fires on every launch unless
          the user hit "don't show again". Can always be reopened from
          You → This week. */}
      {paired && (
        <ScheduleSheet
          visible={showSchedule}
          bixiName={s.bixiName || 'Bixi'}
          bixiStyle={s.bixiStyle}
          partnerName={partnerLabel}
          mine={ACTIONS.filter((a) => a.key !== 'pet' && ownerOf(a.key) === uidNow).map<ScheduleTile>((a) => ({
            key: a.key, label: a.label, tint: a.tint, icon: renderActionIcon(a, 18),
          }))}
          theirs={ACTIONS.filter((a) => a.key !== 'pet' && !!ownerOf(a.key) && ownerOf(a.key) !== uidNow).map<ScheduleTile>((a) => ({
            key: a.key, label: a.label, tint: a.tint, icon: renderActionIcon(a, 18),
          }))}
          daysUntilRotation={Math.max(0, Math.ceil((s.weeklyRotationAt - now) / (24 * 3600 * 1000)))}
          onClose={() => setShowSchedule(false)}
          onDontShowAgain={() => {
            useBixi.getState().setHideWeeklyScheduleSheet(true);
            setShowSchedule(false);
          }}
        />
      )}

      {/* Incoming swap: glass card pinned to the bottom (same look as the
          responsibility modal). Replaces the old top banner. */}
      {paired && s.incomingSwap ? (
        <IncomingSwapCard
          swap={s.incomingSwap}
          partnerName={partnerLabel}
          bixiName={s.bixiName || 'Bixi'}
          insetsBottom={insets.bottom}
          onAccept={async () => {
            try { await respondSwap(s.incomingSwap!.id, true); useBixi.setState({ incomingSwap: null }); }
            catch { Alert.alert('Couldn’t accept', 'Please try again in a moment.'); }
          }}
          onDeny={async () => {
            try { await respondSwap(s.incomingSwap!.id, false); useBixi.setState({ incomingSwap: null }); }
            catch { Alert.alert('Couldn’t deny', 'Please try again in a moment.'); }
          }}
        />
      ) : null}

      <Modal visible={inviteOpen} transparent animationType="slide" onRequestClose={closeInvite}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={0}
          style={styles.flex1}
        >
          <Pressable style={styles.modalScrim} onPress={closeInvite}>
            <Pressable style={styles.inviteSheet} onPress={() => {}}>
              <View style={styles.sheetHandle} />

              {joinView === 'share' ? (
                <>
                  <Text style={styles.inviteTitle}>Invite your person</Text>
                  <Text style={styles.inviteSub}>Send the link - one tap and they join. The code works too.</Text>
                  <View style={styles.codeBox}>
                    {inviteCode ? (
                      <Text style={styles.codeBig}>{inviteCode}</Text>
                    ) : (
                      <ActivityIndicator color={ACCENT} />
                    )}
                  </View>
                  <Pressable
                    style={({ pressed }) => [styles.shareBtn, pressed && { backgroundColor: '#a93f22' }]}
                    onPress={shareInvite}
                  >
                    <Text style={styles.shareTxt}>{inviteCode ? 'Share invite link' : 'Generating…'}</Text>
                  </Pressable>
                  <Text style={styles.inviteFoot}>Valid 7 days · one person, once · they’ll bloom {s.bixiName}</Text>

                  <View style={styles.orRow}>
                    <View style={styles.orLine} />
                    <Text style={styles.orTxt}>or</Text>
                    <View style={styles.orLine} />
                  </View>
                  <Pressable style={styles.joinOtherBtn} onPress={() => { tapHaptic(); setJoinErr(null); setJoinView('enter'); }}>
                    <Text style={styles.joinOtherTxt}>Join their Bixi instead</Text>
                    <Svg width={16} height={16} viewBox="0 0 24 24">
                      <Path d="M5 12h13M12 6l6 6-6 6" stroke={ACCENT} strokeWidth={2.2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
                    </Svg>
                  </Pressable>
                </>
              ) : joinView === 'enter' ? (
                <>
                  <Text style={styles.inviteTitle}>Join their Bixi</Text>
                  <Text style={styles.inviteSub}>Enter your person’s 4-letter code to join their Bixi.</Text>
                  <TextInput
                    value={joinCode}
                    onChangeText={(t) => { setJoinErr(null); setJoinCode(t.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 4)); }}
                    placeholder="ABCD"
                    placeholderTextColor="rgba(245,239,227,0.28)"
                    autoCapitalize="characters"
                    autoCorrect={false}
                    keyboardType="ascii-capable"
                    maxLength={4}
                    returnKeyType="go"
                    onSubmitEditing={findOtherBixi}
                    keyboardAppearance="dark"
                    selectionColor={ACCENT}
                    style={styles.joinInput}
                  />
                  {joinErr ? <Text style={styles.joinErr}>{joinErr}</Text> : null}
                  <Pressable
                    disabled={joinCode.trim().length !== 4 || joinBusy}
                    onPress={findOtherBixi}
                    style={({ pressed }) => [styles.shareBtn, (joinCode.trim().length !== 4 || joinBusy) && styles.btnOff, pressed && { opacity: 0.9 }]}
                  >
                    {joinBusy ? <ActivityIndicator color="#fff" /> : <Text style={styles.shareTxt}>Find their Bixi</Text>}
                  </Pressable>
                  <Pressable onPress={() => { setJoinView('share'); setJoinErr(null); }} style={styles.joinBack} hitSlop={8}>
                    <Text style={styles.joinBackTxt}>Back</Text>
                  </Pressable>
                </>
              ) : (
                <>
                  <Text style={styles.inviteTitle}>Leave {s.bixiName} behind?</Text>
                  <Text style={styles.inviteSub}>
                    You’re about to join {joinPreview?.inviter_name ?? 'your person'}’s {joinPreview?.bixi_name ?? 'Bixi'}
                    {joinPreview ? `, cared for since Day ${String(joinPreview.day).padStart(3, '0')}` : ''}.
                  </Text>
                  <View style={styles.warnBox}>
                    <Text style={styles.warnTitle}>⚠  This can’t be undone</Text>
                    <Text style={styles.warnTxt}>
                      Joining means leaving {s.bixiName}. Everything you’ve grown - Day {String(day).padStart(3, '0')}
                      {s.streak > 0 ? ` and your ${s.streak}-day streak` : ''} - will be lost for good.
                    </Text>
                  </View>
                  {joinErr ? <Text style={styles.joinErr}>{joinErr}</Text> : null}
                  <Pressable
                    disabled={joinBusy}
                    onPress={confirmJoinOther}
                    style={({ pressed }) => [styles.dangerBtn, pressed && { opacity: 0.9 }]}
                  >
                    {joinBusy ? <ActivityIndicator color="#fff" /> : <Text style={styles.shareTxt}>Leave & join {joinPreview?.inviter_name ?? 'them'}</Text>}
                  </Pressable>
                  <Pressable onPress={() => { setJoinView('enter'); setJoinErr(null); }} style={styles.joinBack} hitSlop={8}>
                    <Text style={styles.joinBackTxt}>Cancel - keep {s.bixiName}</Text>
                  </Pressable>
                </>
              )}
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>

      <BixiGuide visible={guideOpen} onClose={() => setGuideOpen(false)} bixiName={s.bixiName} paired={paired} />

      <Modal visible={streakOpen} transparent animationType="slide" onRequestClose={() => setStreakOpen(false)}>
        <Pressable style={styles.modalScrim} onPress={() => setStreakOpen(false)}>
          <Pressable style={styles.streakSheet} onPress={() => {}}>
            <View style={styles.sheetHandle} />
            <Text style={styles.streakSheetTitle}>How the streak works</Text>

            {paired && (
              <View style={styles.streakStatus}>
                <Heart size={26} left={heartLeft} right={heartRight} idKey="panel" />
                <Text style={styles.streakStatusTxt}>
                  {secured
                    ? 'streak secured - you’re both safe ❤️'
                    : selfContrib && partnerContrib
                    ? 'you’re both in - the streak just grew ❤️'
                    : selfContrib
                    ? `waiting on ${partnerLabel} to fill their half`
                    : partnerContrib
                    ? `${partnerLabel} is in - your half’s next`
                    : 'act now, you both need to before it breaks'}
                </Text>
              </View>
            )}

            <StreakRule icon="❤️" title="Fill the heart together" body="Each of you fills half the heart with any action - feed, water, pet, read. The streak grows the moment it's full." />
            {paired ? (
              <StreakRule
                icon="🤝"
                title="Both of you count"
                body={`It only ticks up once you and ${partnerLabel} have EACH done something. One of you can’t carry it - it stays at 0 until you both check in.`}
              />
            ) : null}
            <StreakRule icon="⏳" title="Don’t disappear" body="Go 30 hours with no action and the streak resets to 0." />

            <View style={styles.streakStatsRow}>
              <View style={styles.streakStat}><Text style={styles.streakStatNum}>{s.streak}</Text><Text style={styles.streakStatLbl}>current</Text></View>
              <View style={styles.streakStat}><Text style={styles.streakStatNum}>{s.bestStreak}</Text><Text style={styles.streakStatLbl}>best ever</Text></View>
              <View style={styles.streakStat}><Text style={styles.streakStatNum}>{s.totalCareDays}</Text><Text style={styles.streakStatLbl}>care days</Text></View>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Doodle unlock — landscape hero image sits at the top of the card,
          content card sits underneath. Same modal handles both the buy prompt
          and the not-enough-coins state. */}
      <Modal
        visible={!!doodleBuyModal}
        transparent
        animationType="fade"
        onRequestClose={() => setDoodleBuyModal(null)}
        statusBarTranslucent
      >
        <Pressable style={styles.doodleBuyBackdrop} onPress={() => !doodleBuyModal?.busy && setDoodleBuyModal(null)}>
          <Pressable style={styles.doodleBuySheetWrap} onPress={() => {}}>
            {/* Landscape hero — full width, natural 3:2 aspect */}
            <View style={styles.doodleBuyHeroWrap}>
              <Image
                source={require('../../../assets/images/doodle_unlock_hero.png')}
                style={styles.doodleBuyHero}
                contentFit="cover"
              />
              {/* subtle bottom fade so the seam with the content card blends */}
              <LinearGradient
                colors={['rgba(20,10,4,0)', 'rgba(20,10,4,0.4)']}
                locations={[0.65, 1]}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
              />
              {/* Close pill floats over top-right of the art */}
              <Pressable
                onPress={() => !doodleBuyModal?.busy && setDoodleBuyModal(null)}
                hitSlop={12}
                style={styles.doodleBuyClose}
              >
                <View style={styles.doodleBuyCloseInner}>
                  <Text style={styles.doodleBuyCloseX}>✕</Text>
                </View>
              </Pressable>
            </View>

            {/* Content card underneath the art */}
            <View style={styles.doodleBuyContent}>
              <View style={styles.doodleBuyChip}>
                <Text style={styles.doodleBuyChipTxt}>DOODLE  ·  STICKERS</Text>
              </View>

              <Text style={styles.doodleBuyTitle}>Draw doodles for {partnerLabel}</Text>
              <Text style={styles.doodleBuyBody}>Brushes, colors, and stickers over your home page. Only {partnerLabel} sees it.</Text>

              <View style={styles.doodleBuyPriceRow}>
                <Image source={require('../../../assets/images/coin.png')} style={{ width: 15, height: 15 }} />
                <Text style={styles.doodleBuyPriceTxt}>200 coins · once, forever yours</Text>
              </View>

              {doodleBuyModal?.err ? <Text style={styles.doodleBuyErr}>{doodleBuyModal.err}</Text> : null}

              <View style={styles.doodleBuyBtnRow}>
                <Pressable
                  onPress={() => !doodleBuyModal?.busy && setDoodleBuyModal(null)}
                  style={[styles.doodleBuyBtn, styles.doodleBuyBtnGhost]}
                >
                  <Text style={styles.doodleBuyBtnGhostTxt}>Not now</Text>
                </Pressable>
                <Pressable
                  disabled={!!doodleBuyModal?.busy}
                  onPress={async () => {
                    if (!s.pairId) return;
                    tapHaptic();
                    // If we already know we're short on coins, route straight
                    // to the buy-coins sheet — no dead-end "not enough" screen.
                    if ((s.walletCoins ?? 0) < 200) {
                      setDoodleBuyModal(null);
                      useBixi.getState().requestOpenBuyCoins();
                      try { router.push('/(tabs)/gift'); } catch {}
                      return;
                    }
                    setDoodleBuyModal({ kind: 'buy', busy: true });
                    try {
                      const res = await unlockDoodle(s.pairId);
                      if (res.ok) {
                        useBixi.setState({
                          doodleUnlocked: true,
                          ...(typeof res.coins === 'number' ? { walletCoins: res.coins } : {}),
                        });
                        setDoodleBuyModal(null);
                        setDoodleMode(true);
                      } else if (res.error === 'insufficient_coins') {
                        // server-side race: local balance was stale. Route to
                        // buy-coins so the user can top up.
                        setDoodleBuyModal(null);
                        useBixi.getState().requestOpenBuyCoins();
                        try { router.push('/(tabs)/gift'); } catch {}
                      } else {
                        setDoodleBuyModal({ kind: 'buy', err: `Could not unlock (${res.error ?? 'unknown'}).` });
                      }
                    } catch (e) {
                      const m = (e as { message?: string })?.message ?? 'network';
                      setDoodleBuyModal({ kind: 'buy', err: `Could not unlock (${m}).` });
                    }
                  }}
                  style={[styles.doodleBuyBtn, styles.doodleBuyBtnPrimary, doodleBuyModal?.busy && { opacity: 0.6 }]}
                >
                  {doodleBuyModal?.busy
                    ? <ActivityIndicator color="#241811" />
                    : <Text style={styles.doodleBuyBtnPrimaryTxt}>Unlock ✨</Text>}
                </Pressable>
              </View>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <NotifPanel
        visible={notifOpen}
        onClose={() => setNotifOpen(false)}
        pairId={s.pairId}
        selfId={selfId}
        partnerLabel={partnerLabel}
        bixiName={s.bixiName}
        alerts={notifAlerts}
        onOpenNotes={openNotes}
      />

      {/* gift delivery cinematic - rendered LAST so it covers the footer/actions
          (otherwise the "Day · stage" footer sits on top of tap-to-accept) */}

      {/* Home doodle overlay — full-screen SVG that renders above everything
          on the home page. Paired-only: solo users have no coparent to draw
          for, so the overlay stays completely unmounted (any doodle they may
          have persisted before also stops rendering until they re-pair). When
          doodleMode is false it stays mounted with pointerEvents="none" so
          the persisted drawing remains visible while touches pass through to
          Bixi. When true it captures pan gestures. */}
      {paired && (
        <HomeDoodleOverlay mode={doodleMode} onExit={() => setDoodleMode(false)} />
      )}

      {/* Doodle-mode controls (Clear + X). Mounted AFTER HomeDoodleOverlay so
          they sit on top of the gesture surface — otherwise the overlay's
          full-screen pan hit-target eats these taps. Positioned to sit right
          under the Doodle pill in the top-right of the home page. */}
      {paired && doodleMode && (
        <View pointerEvents="box-none" style={[styles.doodleControlsFloat, { top: insets.top + 200 }]}>
          <Pressable
            onPress={() => { tapHaptic(); useBixi.getState().setHomeDoodle(null); }}
            hitSlop={8}
            style={styles.doodleMiniBtn}
          >
            <Text style={styles.doodleMiniBtnTxt}>Clear</Text>
          </Pressable>
          <Pressable
            onPress={() => { tapHaptic(); setDoodleMode(false); }}
            hitSlop={8}
            style={[styles.doodleMiniBtn, styles.doodleMiniBtnRound]}
          >
            <Text style={styles.doodleMiniBtnTxt}>✕</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

function ActionButton({
  iconNode, label, tint, value, lock, open, onToggle, dim, side,
  moodPts,
}: {
  iconNode: ReactNode; label: string; tint: string; value: number; lock: number;
  open: boolean; onToggle: () => void; dim?: boolean; side: 'left' | 'right';
  // Mood points this action currently contributes to the overall mood
  // (integer). Ring still reflects the raw stat health (value 0-100); the
  // pill shows this integer so the 8 buttons together sum to mood.
  moodPts?: number;
}) {
  const locked = lock > 0;
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  const displayN = moodPts ?? pct; // fallback: old percentage number if not paired-through

  const RING = 50;
  const STROKE = 3;
  const R = (RING - STROKE) / 2;
  const CIRC = 2 * Math.PI * R;
  const c = RING / 2;

  return (
    <Pressable
      onPress={() => { tapHaptic(); onToggle(); }}
      style={({ pressed }) => [styles.actCol, dim && { opacity: 0.4 }, pressed && { transform: [{ scale: 0.94 }] }]}
    >
      <View style={styles.ringWrap}>
        <Svg width={RING} height={RING} style={StyleSheet.absoluteFill}>
          <Circle cx={c} cy={c} r={R} stroke="rgba(245,239,227,0.14)" strokeWidth={STROKE} fill="none" />
          <Circle
            cx={c} cy={c} r={R}
            stroke={tint} strokeWidth={STROKE} fill="none"
            strokeDasharray={CIRC} strokeDashoffset={CIRC * (1 - pct / 100)}
            strokeLinecap="round" transform={`rotate(-90 ${c} ${c})`}
          />
        </Svg>
        <View style={[styles.actBtn, { borderColor: tint + (open ? 'cc' : '66'), shadowColor: tint }]}>
          {iconNode}
        </View>
        {/* cooldown countdown, pinned to the button's INNER edge (toward center)
            so it's clearly readable - left rail → right of the ring, right rail
            → left of the ring. Only while on cooldown. */}
        {locked && (
          <View style={[styles.cooldownChip, side === 'right' ? { right: RING - 8 } : { left: RING - 8 }]} pointerEvents="none">
            <Svg width={9} height={9} viewBox="0 0 24 24">
              <Circle cx={12} cy={12} r={9} stroke={tint} strokeWidth={2.4} fill="none" />
              <Path d="M12 8v4.5l3 2" stroke={tint} strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </Svg>
            <Text style={styles.cooldownChipTxt}>{Math.max(1, Math.ceil(lock / 60))}h</Text>
          </View>
        )}
        {/* +N mood pill removed per Waleed request 2026-08-24 — icon + ring only. */}
      </View>
      <Text style={styles.actLabel} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

/** the one shared action panel - always opens centered, springing out from the
 * side of the chosen action button. Now aware of ownership + swap state:
 *   • ownedByPartner + no pending swap → hides Care button, shows "Assigned to
 *     {partner}" + "Request swap" secondary
 *   • ownedByPartner + I have a pending swap wanting this kind → shows the
 *     pending status + Cancel
 *   • mine (default) → unchanged behaviour (Care button) */
function ActionPanel({
  action, visible, value, lock, onAct, onClose, onClosed,
  ownedByPartner = false, partnerName = 'your person', bixiName = 'Bixi',
  weeklyRotatesInDays = 7,
  sideOverride,
  moodPts, moodMax,
}: {
  action: ActionDef; visible: boolean; value: number; lock: number;
  onAct: () => void; onClose: () => void; onClosed: () => void;
  ownedByPartner?: boolean; partnerName?: string; bixiName?: string;
  weeklyRotatesInDays?: number;
  sideOverride?: 'left' | 'right';
  moodPts?: number; moodMax?: number;
}) {
  const locked = lock > 0;
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  // Fallback if not paired-through: derive from value assuming full-100 pct scale.
  const mp = moodPts ?? pct;
  const mm = moodMax ?? 100;

  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (visible) {
      Animated.spring(anim, { toValue: 1, useNativeDriver: true, speed: 15, bounciness: 9 }).start();
    } else {
      Animated.timing(anim, { toValue: 0, duration: 150, useNativeDriver: true }).start(({ finished }) => {
        if (finished) onClosed();
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  const fromX = (sideOverride ?? action.side) === 'left' ? -110 : 110; // emerge from the rail it lives on
  const scale = anim.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] });
  const translateX = anim.interpolate({ inputRange: [0, 1], outputRange: [fromX, 0] });
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [26, 0] });

  return (
    <View style={styles.panelOverlay}>
      <Animated.View style={[styles.panelScrim, { opacity: anim }]} pointerEvents="box-none">
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>
      <Animated.View style={[
        styles.panelCard,
        ownedByPartner && styles.panelCardWide,
        { borderColor: action.tint + '66', opacity: anim, transform: [{ translateX }, { translateY }, { scale }] },
      ]}>
        {/* real glass: blur + subtle warm wash on top */}
        <BlurView intensity={38} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, styles.panelTint]} pointerEvents="none" />

        {ownedByPartner && (
          <Pressable
            onPress={() => { tapHaptic(); onClose(); }}
            hitSlop={10}
            style={styles.panelCloseBtn}
          >
            <Text style={styles.panelCloseTxt}>×</Text>
          </Pressable>
        )}

        {ownedByPartner ? (
          <>
            <Text style={styles.panelResponsibility}>
              {action.label} is <Text style={[styles.panelResponsibilityName, { color: action.tint }]}>{partnerName}'s</Text> care this week
            </Text>
            <Text style={styles.panelRotate}>
              rotates in {Math.max(0, Math.round(weeklyRotatesInDays))}d
            </Text>
          </>
        ) : (
          <>
            <View style={styles.meterTrack}>
              <View style={[styles.meterFill, { width: `${pct}%`, backgroundColor: action.tint }]} />
            </View>
            <Text style={styles.panelTimer}>
              {locked ? `Ready in ${Math.max(1, Math.ceil(lock / 60))}h` : 'Ready now'}
            </Text>
            <Pressable
              disabled={locked}
              onPress={onAct}
              style={({ pressed }) => [
                styles.panelBtn,
                { backgroundColor: locked ? 'rgba(245,239,227,0.12)' : action.tint },
                pressed && !locked && { opacity: 0.85 },
              ]}
            >
              <Text style={[styles.panelBtnTxt, locked && { color: 'rgba(245,239,227,0.5)' }]}>
                {locked ? 'On cooldown' : `${action.label} now`}
              </Text>
            </Pressable>
          </>
        )}
      </Animated.View>
    </View>
  );
}

/** SwapPicker — a small centered modal listing the user's owned actions to
 *  choose one as the offer. Mounted only while a swap is being composed. */
function SwapPicker({
  wantedKind, myKinds, existing, partnerName, onClose, onSubmit,
}: {
  wantedKind: PanelKey;
  myKinds: PanelKey[];
  existing: { offered: string; wanted: string } | null;
  partnerName: string;
  onClose: () => void;
  onSubmit: (offered: PanelKey) => void;
}) {
  const editing = !!existing;
  const wantedDef = ACTIONS.find((a) => a.key === wantedKind);
  const wantedLabel = wantedDef?.label ?? wantedKind;
  const wantedTint = wantedDef?.tint ?? '#f0895f';
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.swapBackdrop} onPress={onClose}>
        <Pressable style={styles.swapCard} onPress={(e) => e.stopPropagation()}>
          <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} />
          <View style={[StyleSheet.absoluteFill, styles.swapCardTint]} pointerEvents="none" />
          <Text style={styles.swapLead}>
            {editing ? 'Change your offer for ' : 'Pick one of yours to trade for '}
            <Text style={[styles.swapLeadAccent, { color: wantedTint }]}>{wantedLabel}</Text>
          </Text>
          <View style={styles.swapList}>
            {myKinds.length === 0 ? (
              <Text style={styles.swapEmpty}>Nothing on your side to offer right now.</Text>
            ) : (
              myKinds.map((k) => {
                const def = ACTIONS.find((a) => a.key === k);
                if (!def) return null;
                return (
                  <Pressable
                    key={k}
                    onPress={() => onSubmit(k)}
                    style={({ pressed }) => [styles.swapItem, { borderColor: def.tint + '66' }, pressed && { opacity: 0.85, transform: [{ scale: 0.99 }] }]}
                  >
                    <View style={[styles.swapItemIcon, { backgroundColor: def.tint + '22', borderColor: def.tint + '55' }]}>
                      {renderActionIcon(def, 24)}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.swapItemLabel} numberOfLines={1}>
                        You give <Text style={[styles.swapItemAccent, { color: def.tint }]}>{def.label}</Text>
                      </Text>
                      <Text style={styles.swapItemSub} numberOfLines={1}>
                        for their <Text style={[styles.swapItemAccent, { color: wantedTint }]}>{wantedLabel}</Text>
                      </Text>
                    </View>
                    <Text style={[styles.swapItemArrow, { color: def.tint }]}>↔</Text>
                  </Pressable>
                );
              })
            )}
          </View>
          <Text style={styles.swapFootHint}>one swap every 24 hours</Text>
          <Pressable onPress={onClose} style={styles.swapCancel} hitSlop={8}>
            <Text style={styles.swapCancelTxt}>Never mind</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** IncomingSwapCard — glass card pinned to the bottom of the screen. Matches
 *  the responsibility modal's look (BlurView + warm tint + rounded card).
 *  Copy is future-state + verb+name so it reads at a glance:
 *  "You'll shower {name} · they'll feed {name}". Accept / Pass buttons. */
function IncomingSwapCard({
  swap, partnerName, bixiName, insetsBottom, onAccept, onDeny,
}: {
  swap: { offered: string; wanted: string };
  partnerName: string;
  bixiName: string;
  insetsBottom: number;
  onAccept: () => void;
  onDeny: () => void;
}) {
  // Terminology reminder: `offered` = partner's task they'll GIVE UP (I'll take
  // it); `wanted` = my task they want to take. So from my POV:
  //   after accept → I do `offered`, they do `wanted`.
  const youVerb = ACTION_VERB[swap.offered] ?? swap.offered;
  const theyVerb = ACTION_VERB[swap.wanted] ?? swap.wanted;
  const youTint = ACTIONS.find((a) => a.key === swap.offered)?.tint ?? '#f0895f';
  const theyTint = ACTIONS.find((a) => a.key === swap.wanted)?.tint ?? '#e090b5';
  const enter = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(enter, { toValue: 1, useNativeDriver: true, speed: 14, bounciness: 8 }).start();
  }, [enter]);
  const translateY = enter.interpolate({ inputRange: [0, 1], outputRange: [40, 0] });
  return (
    <View style={[styles.incomingWrap, { bottom: insetsBottom + 96 }]} pointerEvents="box-none">
      <Animated.View style={[styles.incomingCard, { opacity: enter, transform: [{ translateY }] }]}>
        <BlurView intensity={38} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, styles.incomingTint]} pointerEvents="none" />

        <Text style={styles.incomingLead}>
          <Text style={styles.incomingLeadName}>{partnerName}</Text> wants to trade
        </Text>
        <Text style={styles.incomingBody} numberOfLines={2}>
          You’ll <Text style={[styles.incomingHl, { color: youTint }]}>{youVerb}</Text> {bixiName}
          {'  ·  '}
          they’ll <Text style={[styles.incomingHl, { color: theyTint }]}>{theyVerb}</Text> {bixiName}
        </Text>

        <View style={styles.incomingRow}>
          <Pressable onPress={onDeny} style={({ pressed }) => [styles.incomingBtn, styles.incomingBtnGhost, pressed && { opacity: 0.75 }]}>
            <Text style={styles.incomingBtnGhostTxt}>Pass</Text>
          </Pressable>
          <Pressable onPress={onAccept} style={({ pressed }) => [styles.incomingBtn, styles.incomingBtnAccept, pressed && { transform: [{ scale: 0.98 }] }]}>
            <Text style={styles.incomingBtnAcceptTxt}>Accept</Text>
          </Pressable>
        </View>
      </Animated.View>
    </View>
  );
}

/** speech bubble above Bixi - pops in, holds ~3s, fades. */
function DialogBubble({ dialog, onDone }: { dialog: { text: string; at: number; variant?: 'normal' | 'special'; color?: string } | null; onDone: () => void }) {
  const a = useRef(new Animated.Value(0)).current;
  // Slow glow pulse behind the special bubble - only used when variant='special'.
  const pulse = useRef(new Animated.Value(0)).current;
  const special = dialog?.variant === 'special';
  const accent = dialog?.color ?? '#f0895f';
  useEffect(() => {
    if (!dialog) return;
    a.setValue(0);
    Animated.spring(a, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 9 }).start();
    // Longer hold for the special bubble so users actually READ it.
    const holdMs = dialog.variant === 'special' ? 4200 : 3200;
    const t = setTimeout(() => {
      Animated.timing(a, { toValue: 0, duration: 220, useNativeDriver: true }).start(({ finished }) => {
        if (finished) onDone();
      });
    }, holdMs);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialog?.at]);
  useEffect(() => {
    if (!special) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1200, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 1200, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [special, pulse]);
  if (!dialog) return null;
  const scale = a.interpolate({ inputRange: [0, 1], outputRange: [0.84, 1] });
  const ty = a.interpolate({ inputRange: [0, 1], outputRange: [10, 0] });
  const glowOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0.9] });
  return (
    <Animated.View style={[styles.bubbleWrap, { opacity: a, transform: [{ translateY: ty }, { scale }] }]} pointerEvents="none">
      {special ? (
        <Animated.View
          style={[
            styles.bubbleGlow,
            { opacity: glowOpacity, shadowColor: accent },
          ]}
        />
      ) : null}
      <View style={[styles.bubble, special && styles.bubbleSpecial, special && { borderColor: accent, shadowColor: accent }]}>
        <Text style={[styles.bubbleTxt, special && styles.bubbleTxtSpecial]}>{dialog.text}</Text>
      </View>
      <View style={[styles.bubbleTail, special && styles.bubbleTailSpecial, special && { borderColor: accent }]} />
    </Animated.View>
  );
}

/** one rule row inside the "how streaks work" panel. */
function StreakRule({ icon, title, body }: { icon: string; title: string; body: string }) {
  return (
    <View style={styles.streakRule}>
      <Text style={styles.streakRuleIcon}>{icon}</Text>
      <View style={styles.flex1}>
        <Text style={styles.streakRuleTitle}>{title}</Text>
        <Text style={styles.streakRuleBody}>{body}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  twinFlame: { flexDirection: 'row', alignItems: 'center' },
  streakSheet: {
    backgroundColor: '#221a12', borderTopLeftRadius: 28, borderTopRightRadius: 28,
    paddingHorizontal: 26, paddingTop: 14, paddingBottom: 40,
    borderWidth: 1, borderColor: 'rgba(245,239,227,0.13)',
  },
  streakSheetTitle: { fontFamily: fonts.serifSemibold, fontSize: 23, color: CREAM, textAlign: 'center' },
  streakStatus: {
    flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'center',
    marginTop: 16, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 16,
    backgroundColor: 'rgba(240,137,95,0.1)', borderWidth: 1, borderColor: 'rgba(240,137,95,0.3)',
  },
  streakStatusFlames: { flexDirection: 'row', gap: 2 },
  streakStatusTxt: { fontFamily: fonts.sansSemibold, fontSize: 13.5, color: CREAM, flexShrink: 1 },
  streakRule: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', marginTop: 18 },
  streakRuleIcon: { fontSize: 20, width: 26, textAlign: 'center' },
  streakRuleTitle: { fontFamily: fonts.sansBold, fontSize: 15, color: CREAM },
  streakRuleBody: { fontFamily: fonts.sans, fontSize: 13.5, color: DIM, lineHeight: 19, marginTop: 2 },
  streakStatsRow: {
    flexDirection: 'row', marginTop: 24, paddingTop: 16,
    borderTopWidth: 1, borderTopColor: 'rgba(245,239,227,0.12)',
  },
  streakStat: { flex: 1, alignItems: 'center' },
  streakStatNum: { fontFamily: fonts.serifSemibold, fontSize: 22, color: CREAM },
  streakStatLbl: { fontFamily: fonts.sans, fontSize: 11, color: DIM, marginTop: 2 },
  root: { flex: 1, backgroundColor: BG },

  bixiTapZone: { position: 'absolute', top: '20%', bottom: '34%', left: 96, right: 96 },

  bubbleWrap: { position: 'absolute', top: '25%', left: 0, right: 0, alignItems: 'center' },
  bubble: {
    maxWidth: '72%', paddingHorizontal: 16, paddingVertical: 11, borderRadius: 18,
    backgroundColor: 'rgba(245,239,227,0.97)', borderWidth: 1, borderColor: 'rgba(0,0,0,0.06)',
    shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 14, shadowOffset: { width: 0, height: 6 },
  },
  bubbleTxt: { fontFamily: fonts.sansSemibold, fontSize: 14.5, color: '#2a2016', textAlign: 'center', lineHeight: 20 },
  bubbleTail: {
    width: 14, height: 14, marginTop: -6, borderRadius: 3, transform: [{ rotate: '45deg' }],
    backgroundColor: 'rgba(245,239,227,0.97)',
  },
  // Special variant: SAME bubble as regular, just adds an ACCENT-orange
  // outline with a soft pulsing glow. No font/padding/bg/tail changes.
  bubbleSpecial: {
    borderWidth: 2, borderColor: '#f0895f',
    shadowColor: '#f0895f', shadowOpacity: 0.85, shadowRadius: 18, shadowOffset: { width: 0, height: 0 },
  },
  bubbleTxtSpecial: {},
  bubbleTailSpecial: {
    borderRightWidth: 2, borderBottomWidth: 2, borderColor: '#f0895f',
  },
  bubbleGlow: {
    position: 'absolute', top: -6, bottom: -6, left: '5%', right: '5%',
    borderRadius: 24,
    shadowColor: '#f0895f', shadowOpacity: 0.7, shadowRadius: 22, shadowOffset: { width: 0, height: 0 },
    backgroundColor: 'rgba(240,137,95,0.001)', // transparent-ish so only the shadow shows
  },

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingHorizontal: 22,
    paddingTop: 4,
  },
  headerLeft: { flex: 1, minWidth: 0, marginRight: 12 },
  greeting: { fontFamily: fonts.sans, fontSize: 15, color: CREAM },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 1 },
  name: { flexShrink: 1, fontFamily: fonts.serifSemibold, fontSize: 24, color: CREAM, letterSpacing: -0.3 },
  // VIP flourish: a soft lavender tint + purple glow, plus a little tulip
  nameVip: {
    color: '#f1e9ff',
    textShadowColor: 'rgba(170,120,246,0.95)', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 12,
  },
  // small real tulip, tucked under the name and above the mood box
  nameTulipImg: { width: 46, height: 18, marginTop: 3, marginBottom: 3, marginLeft: 2, pointerEvents: 'none' },
  nameChev: {
    width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(12,8,4,0.4)', borderWidth: 1, borderColor: 'rgba(245,239,227,0.18)',
  },
  headerRight: { alignItems: 'flex-end', marginTop: 6 },
  notePin: { position: 'absolute', right: 22 },
  brushPill: {
    marginTop: 8,
    alignSelf: 'flex-end',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(20,14,8,0.82)',
    borderWidth: 1,
    borderColor: 'rgba(245,239,227,0.18)',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  brushPillTxt: {
    fontFamily: fonts.fredokaSemibold,
    fontSize: 12,
    color: CREAM,
    letterSpacing: 0.1,
  },
  doodleControlsFloat: {
    position: 'absolute', right: 22,
    flexDirection: 'row', alignItems: 'center', gap: 6,
  },
  doodleMiniBtn: {
    minWidth: 46, height: 26, paddingHorizontal: 10,
    borderRadius: 13, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(20,14,8,0.82)',
    borderWidth: 1, borderColor: 'rgba(245,239,227,0.22)',
  },
  doodleMiniBtnRound: {
    minWidth: 26, paddingHorizontal: 0,
  },
  doodleMiniBtnTxt: {
    fontFamily: fonts.fredokaSemibold, fontSize: 11, color: CREAM, lineHeight: 13,
  },
  iconRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  circleBtn: {
    minWidth: 42, height: 42, paddingHorizontal: 6, borderRadius: 21, flexDirection: 'row', gap: 3,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(12,8,4,0.42)', borderWidth: 1, borderColor: 'rgba(245,239,227,0.18)',
  },
  streakNum: { fontFamily: fonts.sansBold, fontSize: 13, color: '#f0895f' },
  streakFire: { fontSize: 14 },
  streakGlow: {
    position: 'absolute', top: -4, left: -4, right: -4, bottom: -4, borderRadius: 25,
    borderWidth: 1.5, borderColor: ACCENT,
    shadowColor: ACCENT, shadowOpacity: 0.9, shadowRadius: 7, shadowOffset: { width: 0, height: 0 },
  },
  inviteBtn: {
    width: 27, height: 27, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(240,137,95,0.14)', borderWidth: 1, borderColor: 'rgba(240,137,95,0.55)',
  },
  inviteTagChip: {
    flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 7,
    paddingLeft: 11, paddingRight: 8, paddingVertical: 5, borderRadius: 999,
    backgroundColor: 'rgba(240,137,95,0.13)', borderWidth: 1, borderColor: 'rgba(240,137,95,0.34)',
  },
  inviteTag: { fontFamily: fonts.sansSemibold, fontSize: 11, color: ACCENT, letterSpacing: 0.2 },
  dot: { position: 'absolute', top: 9, right: 10, width: 8, height: 8, borderRadius: 4, backgroundColor: '#e0673f' },
  // "both keepers here" - a small pill under the mood box with each name + a live green dot.
  // Capped to the mood card's width (172) so it never reaches into the floating note on iPhone X.
  presencePill: {
    flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', marginTop: 8,
    paddingHorizontal: 9, paddingVertical: 5, borderRadius: 12, maxWidth: 172,
    backgroundColor: 'rgba(127,192,122,0.14)', borderWidth: 1, borderColor: 'rgba(127,192,122,0.4)',
  },
  presenceItem: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },
  liveDot: {
    width: 7, height: 7, borderRadius: 4, backgroundColor: LEAF,
    shadowColor: LEAF, shadowOpacity: 0.9, shadowRadius: 4, shadowOffset: { width: 0, height: 0 },
  },
  presencePillTxt: { fontFamily: fonts.sansSemibold, fontSize: 12, color: LEAF, flexShrink: 1 },
  // partner offline: quieter counterpart to the green presencePill above.
  // Same width cap so it doesn't collide with the floating note.
  lastSeenPill: {
    flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start', marginTop: 8,
    paddingHorizontal: 9, paddingVertical: 5, borderRadius: 12, maxWidth: 172,
    backgroundColor: 'rgba(245,239,227,0.06)', borderWidth: 1, borderColor: 'rgba(245,239,227,0.14)',
  },
  lastSeenBare: { alignSelf: 'flex-start', marginTop: 6, maxWidth: 220 },
  lastSeenRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  lastSeenCaret: { width: 8, height: 5, alignItems: 'center', justifyContent: 'center' },
  lastSeenDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: 'rgba(245,239,227,0.35)' },
  lastSeenTxt: { fontFamily: fonts.sansSemibold, fontSize: 10.5, color: CREAM, flexShrink: 1 },
  lastSeenDim: { fontFamily: fonts.sans, color: 'rgba(245,239,227,0.5)' },
  recentList: { marginTop: 6, gap: 4, paddingLeft: 2 },
  recentRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  recentDot: { width: 4, height: 4, borderRadius: 2 },
  recentLabel: { fontFamily: fonts.sansSemibold, fontSize: 10.5, color: CREAM },
  recentAgo: { fontFamily: fonts.sans, fontSize: 10.5, color: 'rgba(245,239,227,0.5)' },
  recentDim: { fontFamily: fonts.sans, fontSize: 10.5, color: 'rgba(245,239,227,0.5)' },
  notesBadge: {
    position: 'absolute', top: 7, right: 8, width: 9, height: 9, borderRadius: 5,
    backgroundColor: ACCENT, borderWidth: 1.5, borderColor: BG,
  },
  noteHintWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  noteHint: {
    flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '86%',
    paddingHorizontal: 13, paddingVertical: 10, borderRadius: 999,
    backgroundColor: 'rgba(28,19,11,0.97)', borderWidth: 1, borderColor: 'rgba(240,137,95,0.55)',
    shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 14, shadowOffset: { width: 0, height: 6 },
  },
  noteHintEmoji: { fontSize: 15 },
  noteHintTxt: { fontFamily: fonts.sansSemibold, fontSize: 13.5, color: CREAM, flexShrink: 1 },
  noteHintName: { fontFamily: fonts.sansBold, color: ACCENT },
  noteHintArrow: { fontFamily: fonts.sansBold, fontSize: 18, color: 'rgba(245,239,227,0.5)', marginTop: -2 },

  rail: {
    position: 'absolute',
    top: '40%',
    gap: 12,
  },
  railLeft: { left: 4 },
  railRight: { right: 4 },
  actRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  actCol: { width: 62, alignItems: 'center' },
  ringWrap: { width: 50, height: 50, alignItems: 'center', justifyContent: 'center' },
  actBtn: {
    width: 44, height: 44, borderRadius: 22,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(20,14,8,0.5)',
    borderWidth: 1.5,
    shadowOpacity: 0.55, shadowRadius: 12, shadowOffset: { width: 0, height: 0 },
  },
  actIcon: { width: 26, height: 26 },
  cooldownChip: {
    position: 'absolute', top: 16,
    flexDirection: 'row', alignItems: 'center', gap: 3,
    paddingHorizontal: 5, paddingVertical: 2.5, borderRadius: 9,
    backgroundColor: 'rgba(14,9,5,0.97)', borderWidth: 1, borderColor: 'rgba(245,239,227,0.22)',
  },
  cooldownChipTxt: { fontFamily: fonts.mono, fontSize: 9.5, color: 'rgba(245,239,227,0.85)', letterSpacing: 0.2 },
  pctBadgeRow: { position: 'absolute', left: 0, right: 0, bottom: -4, alignItems: 'center' },
  pctBadge: {
    paddingHorizontal: 5, paddingVertical: 1, borderRadius: 8, borderWidth: 1,
    backgroundColor: 'rgba(16,11,6,0.96)',
  },
  pctBadgeTxt: {
    fontFamily: fonts.sansBold, fontSize: 9.5, letterSpacing: 0.2,
  },
  actLabel: {
    fontFamily: fonts.sansSemibold, fontSize: 11, color: CREAM, textAlign: 'center', marginTop: 7,
    textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 },
  },
  actLabelTimer: { color: 'rgba(245,239,227,0.55)' },

  panelOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  panelScrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(6,4,2,0.5)' },
  panelCard: {
    width: 288, padding: 22, borderRadius: 26, gap: 14,
    backgroundColor: 'rgba(24,17,10,0.35)', borderWidth: 1, overflow: 'hidden',
    shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 28, shadowOffset: { width: 0, height: 14 },
  },
  panelTint: { backgroundColor: 'rgba(20,14,8,0.32)', borderRadius: 26 },
  panelIcon: { width: 46, height: 46, borderRadius: 23, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  panelHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  panelTitle: { flex: 1, fontFamily: fonts.sansBold, fontSize: 18, color: CREAM },
  panelResponsibility: {
    fontFamily: fonts.serifSemibold, fontSize: 19, color: CREAM,
    lineHeight: 25, textAlign: 'center', marginTop: 4, marginBottom: 2, paddingHorizontal: 4,
  },
  panelResponsibilityName: { fontFamily: fonts.serifSemibold },
  panelRotate: {
    fontFamily: fonts.sansSemibold, fontSize: 12.5, color: 'rgba(245,239,227,0.55)',
    textAlign: 'center', marginTop: 6, marginBottom: 2, letterSpacing: 0.3,
  },
  panelPct: { fontFamily: fonts.sansBold, fontSize: 15 },
  panelPctSub: {
    fontFamily: fonts.mono, fontSize: 9, letterSpacing: 0.6,
    color: 'rgba(245,239,227,0.4)', marginTop: 1, textTransform: 'uppercase',
  },
  meterTrack: { height: 9, borderRadius: 5, backgroundColor: 'rgba(245,239,227,0.14)', overflow: 'hidden' },
  meterFill: { height: '100%', borderRadius: 5 },
  panelTimer: { fontFamily: fonts.sans, fontSize: 13, color: 'rgba(245,239,227,0.62)' },
  panelBtn: { height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  panelBtnTxt: { fontFamily: fonts.sansBold, fontSize: 15, color: '#1a120a' },
  panelBtnGlass: {
    height: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
    marginTop: 6, overflow: 'hidden', borderWidth: 1,
    shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 10, shadowOffset: { width: 0, height: 4 },
  },
  panelBtnGlassTxt: { fontFamily: fonts.sansBold, fontSize: 15.5, letterSpacing: 0.2 },
  panelCloseBtn: {
    position: 'absolute', top: 10, right: 10, zIndex: 10,
    width: 26, height: 26, borderRadius: 13,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(245,239,227,0.10)',
    borderWidth: 1, borderColor: 'rgba(245,239,227,0.18)',
  },
  panelCloseTxt: { fontFamily: fonts.sansBold, fontSize: 18, color: CREAM, lineHeight: 20, marginTop: -2 },
  panelBtnGhost: {
    height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 2,
    borderWidth: 1, borderColor: 'rgba(245,239,227,0.22)',
  },
  panelBtnGhostTxt: { fontFamily: fonts.sansBold, fontSize: 14, color: 'rgba(245,239,227,0.8)' },
  swapStatusRow: {
    marginTop: 2, marginBottom: 6, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12,
    backgroundColor: 'rgba(245,239,227,0.06)', borderWidth: 1, borderColor: 'rgba(245,239,227,0.12)',
    alignItems: 'center',
  },
  swapStatusTxt: { fontFamily: fonts.sansBold, fontSize: 14, color: '#f5efe3', letterSpacing: 0.2 },
  swapStatusSub: {
    fontFamily: fonts.sans, fontSize: 12, color: 'rgba(245,239,227,0.6)', marginTop: 3,
  },
  panelHelperTxt: {
    fontFamily: fonts.sans, fontSize: 13, color: 'rgba(245,239,227,0.6)',
    textAlign: 'center', marginBottom: 4, marginTop: -2, lineHeight: 18,
  },
  swapInlineList: { gap: 8, marginTop: 4 },
  swapInlineItem: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: 'rgba(245,239,227,0.06)',
    borderWidth: 1, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 12,
  },
  swapInlineIcon: {
    width: 40, height: 40, borderRadius: 12, borderWidth: 1,
    alignItems: 'center', justifyContent: 'center',
  },
  swapInlineLine: { fontFamily: fonts.sansSemibold, fontSize: 14, color: '#f5efe3' },
  swapInlineSub: { fontFamily: fonts.sans, fontSize: 12, color: 'rgba(245,239,227,0.6)', marginTop: 1 },
  swapInlineAccent: { fontFamily: fonts.sansBold },
  // ── two-column swap picker ──────────────────────────────────────────────
  panelCardWide: { width: 328 },
  swapGrid: { flexDirection: 'row', gap: 10, marginTop: 2 },
  swapCol: { flex: 1, gap: 6 },
  swapColHead: {
    fontFamily: fonts.sansBold, fontSize: 10.5, letterSpacing: 0.9,
    color: 'rgba(245,239,227,0.55)', textAlign: 'center', marginBottom: 4,
  },
  swapChip: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingVertical: 8, paddingHorizontal: 8, borderRadius: 12, borderWidth: 1,
  },
  swapChipIcon: {
    width: 26, height: 26, borderRadius: 8, borderWidth: 1,
    alignItems: 'center', justifyContent: 'center',
  },
  swapChipLabel: { flex: 1, fontFamily: fonts.sansSemibold, fontSize: 13, color: CREAM },
  swapPreview: {
    marginTop: 10, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12,
    backgroundColor: 'rgba(245,239,227,0.05)',
    borderWidth: 1, borderColor: 'rgba(245,239,227,0.12)',
  },
  swapPreviewLine: {
    fontFamily: fonts.sansSemibold, fontSize: 13.5, color: CREAM,
    textAlign: 'center', lineHeight: 19,
  },
  swapPreviewAccent: { fontFamily: fonts.sansBold },

  // ── SwapPicker modal ─────────────────────────────────────────────────────
  swapBackdrop: {
    flex: 1, backgroundColor: 'rgba(6,3,1,0.62)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24,
  },
  swapCard: {
    alignSelf: 'stretch', backgroundColor: 'rgba(30,21,12,0.38)', borderRadius: 26,
    borderWidth: 1, borderColor: 'rgba(245,239,227,0.16)', overflow: 'hidden',
    paddingHorizontal: 22, paddingTop: 26, paddingBottom: 18,
    shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 28, shadowOffset: { width: 0, height: 14 }, elevation: 14,
  },
  swapCardTint: { backgroundColor: 'rgba(20,14,8,0.34)', borderRadius: 26 },
  swapLead: {
    fontFamily: fonts.serifSemibold, fontSize: 19, color: '#f5efe3',
    textAlign: 'center', lineHeight: 25, marginTop: 2, marginBottom: 16, paddingHorizontal: 6,
  },
  swapLeadAccent: { fontFamily: fonts.serifSemibold },
  swapList: { gap: 10 },
  swapEmpty: {
    fontFamily: fonts.sans, fontSize: 13.5, color: 'rgba(245,239,227,0.6)', textAlign: 'center', paddingVertical: 24,
  },
  swapItem: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    backgroundColor: 'rgba(245,239,227,0.06)',
    borderWidth: 1, borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14,
  },
  swapItemIcon: {
    width: 44, height: 44, borderRadius: 13, borderWidth: 1,
    alignItems: 'center', justifyContent: 'center',
  },
  swapItemLabel: { fontFamily: fonts.sansSemibold, fontSize: 15, color: '#f5efe3' },
  swapItemAccent: { fontFamily: fonts.sansBold },
  swapItemSub: { fontFamily: fonts.sans, fontSize: 12.5, color: 'rgba(245,239,227,0.6)', marginTop: 2 },
  swapItemArrow: { fontFamily: fonts.sansBold, fontSize: 20, marginRight: 4 },
  swapFootHint: {
    fontFamily: fonts.sans, fontSize: 12, color: 'rgba(245,239,227,0.45)',
    textAlign: 'center', marginTop: 14, letterSpacing: 0.3,
  },
  swapCancel: { marginTop: 6, paddingVertical: 10, alignItems: 'center' },
  swapCancelTxt: { fontFamily: fonts.sans, fontSize: 14, color: 'rgba(245,239,227,0.55)' },

  // ── IncomingSwapBanner (compact glass card) ──────────────────────────────
  incomingWrap: { position: 'absolute', left: 16, right: 16, alignItems: 'stretch' },
  incomingGlow: {
    position: 'absolute', top: -4, left: 4, right: 4, bottom: -4,
    borderRadius: 20,
    shadowColor: '#f0895f', shadowOpacity: 1, shadowRadius: 22, shadowOffset: { width: 0, height: 0 },
    backgroundColor: 'rgba(240,137,95,0.001)', // transparent so only the shadow bleeds
  },
  incomingCard: {
    alignSelf: 'stretch',
    backgroundColor: 'rgba(24,17,10,0.35)',
    borderWidth: 1, borderColor: 'rgba(127,192,122,0.5)',
    borderRadius: 22, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 16,
    gap: 12, overflow: 'hidden',
    shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 28, shadowOffset: { width: 0, height: 12 },
  },
  incomingTint: { backgroundColor: 'rgba(20,14,8,0.32)', borderRadius: 22 },
  incomingLead: {
    fontFamily: fonts.sansSemibold, fontSize: 12, color: 'rgba(245,239,227,0.55)',
    letterSpacing: 0.8, textTransform: 'uppercase', textAlign: 'center',
  },
  incomingLeadName: { color: CREAM },
  incomingBody: {
    fontFamily: fonts.serifSemibold, fontSize: 17, color: CREAM,
    textAlign: 'center', lineHeight: 24, marginTop: -2,
  },
  incomingHl: { fontFamily: fonts.serifSemibold },
  incomingRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  incomingBtn: {
    flex: 1, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
  },
  incomingBtnGhost: {
    backgroundColor: 'transparent',
    borderWidth: 1, borderColor: 'rgba(245,239,227,0.22)',
  },
  incomingBtnGhostTxt: { fontFamily: fonts.sansSemibold, fontSize: 14, color: 'rgba(245,239,227,0.72)' },
  incomingBtnAccept: { backgroundColor: LEAF },
  incomingBtnAcceptTxt: { fontFamily: fonts.sansBold, fontSize: 14.5, color: '#12200f' },

  moodCard: {
    flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', maxWidth: 172,
    marginTop: 10, paddingLeft: 7, paddingRight: 8, paddingVertical: 6, borderRadius: 16,
    backgroundColor: 'rgba(12,8,4,0.42)', borderWidth: 1, borderColor: 'rgba(245,239,227,0.16)',
  },
  moodCardText: { flexShrink: 1 },
  moodTitle: { fontFamily: fonts.sansSemibold, fontSize: 11, color: 'rgba(245,239,227,0.85)', letterSpacing: 0.2 },
  moodRingTxt: { fontFamily: fonts.mono, fontSize: 10, color: CREAM },
  moodChipState: { fontFamily: fonts.sansBold, fontSize: 12.5, letterSpacing: 0.2, marginTop: 1 },
  helpBtn: {
    width: 15, height: 15, borderRadius: 8, alignItems: 'center', justifyContent: 'center', marginLeft: 3,
    backgroundColor: 'rgba(245,239,227,0.07)', borderWidth: 1, borderColor: 'rgba(245,239,227,0.25)',
  },
  helpBtnTxt: { fontFamily: fonts.sansBold, fontSize: 9.5, color: 'rgba(245,239,227,0.5)', marginTop: -1 },
  missBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 8,
  },
  missHeart: { fontSize: 13 },
  missTxt: {
    fontFamily: fonts.sansSemibold, fontSize: 13, color: 'rgba(245,239,227,0.72)',
    textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 },
  },
  missName: { fontFamily: fonts.sansBold, color: '#ff9d86' },

  bottom: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 8 },
  moodTagline: {
    fontFamily: fonts.sans, fontSize: 13, color: DIM,
    textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 },
  },
  ctaPill: {
    marginTop: 6, paddingHorizontal: 22, minHeight: 46, borderRadius: 23,
    alignItems: 'center', justifyContent: 'center',
  },
  // same holder as the streak/journal buttons so the icon row matches
  coinChip: {
    minWidth: 42, height: 42, paddingHorizontal: 8, borderRadius: 21, flexDirection: 'row', gap: 4,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(12,8,4,0.42)', borderWidth: 1, borderColor: 'rgba(245,239,227,0.18)',
  },
  coinChipIcon: { width: 18, height: 18 },
  coinChipText: { fontFamily: fonts.sansSemibold, fontSize: 13, color: CREAM },
  giftBackdrop: { flex: 1, backgroundColor: 'rgba(10,7,4,0.85)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, paddingVertical: 24 },
  giftSheet: { width: '100%', maxWidth: 340, backgroundColor: '#20160c', borderWidth: 1, borderColor: 'rgba(245,239,227,0.14)', borderRadius: 22, padding: 20, alignItems: 'center' },
  giftSheetTitle: { fontFamily: fonts.serif, fontSize: 20, color: '#f5efe3', textAlign: 'center' },
  giftSheetBody: { fontFamily: fonts.sans, fontSize: 13.5, color: 'rgba(245,239,227,0.65)', textAlign: 'center', marginTop: 8, lineHeight: 19 },
  giftSheetRow: { flexDirection: 'row', gap: 10, marginTop: 18, alignSelf: 'stretch' },
  // Ghost "Not now" stays a compact fixed width so the primary CTA gets the
  // room it needs on iPhone SE. Primary flexes.
  giftBtn: { paddingVertical: 12, paddingHorizontal: 14, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  giftBtnGhost: { borderWidth: 1, borderColor: 'rgba(245,239,227,0.25)', minWidth: 84 },
  giftBtnGhostText: { fontFamily: fonts.sansSemibold, fontSize: 14, color: '#f5efe3' },
  giftBtnPrimary: { backgroundColor: '#e8a3c4', flex: 1, flexShrink: 1 },
  giftBtnPrimaryRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12 },
  giftBtnPrimaryText: { fontFamily: fonts.sansSemibold, fontSize: 14, color: '#241811' },
  giftBtnPrimaryDot: { fontFamily: fonts.sansSemibold, fontSize: 14, color: 'rgba(36,24,17,0.55)' },
  giftBtnCoin: { width: 15, height: 15 },
  giftSentLine: { fontFamily: fonts.serif, fontSize: 19, color: '#f5efe3', textAlign: 'center', lineHeight: 26 },
  giftSheetHint: { fontFamily: fonts.sans, fontSize: 13, color: 'rgba(245,239,227,0.55)', textAlign: 'center', marginTop: 10, lineHeight: 19 },
  ritual: { alignItems: 'center', marginTop: 2 },
  ritualWrap: { width: 80, height: 80, alignItems: 'center', justifyContent: 'center' },
  ritualBtn: {
    width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(20,14,8,0.85)', borderWidth: 1.5, borderColor: ACCENT,
    shadowColor: ACCENT, shadowOpacity: 0.6, shadowRadius: 16, shadowOffset: { width: 0, height: 0 },
  },
  ritualEmoji: { fontSize: 30 },
  ritualLabel: {
    fontFamily: fonts.sansBold, fontSize: 14, color: CREAM, marginTop: 8,
    textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 },
  },
  ritualSub: { fontFamily: fonts.sans, fontSize: 11, color: 'rgba(245,239,227,0.6)', marginTop: 2 },
  ctaInvite: {
    borderWidth: 1.5, borderColor: 'rgba(240,137,95,0.5)', backgroundColor: 'rgba(240,137,95,0.14)',
  },
  ctaDone: { marginTop: 6, paddingHorizontal: 18, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(127,192,122,0.16)', borderWidth: 1, borderColor: 'rgba(127,192,122,0.4)' },
  ctaDoneTxt: { fontFamily: fonts.sansSemibold, fontSize: 13.5, color: LEAF },
  invitePillText: { fontFamily: fonts.sansSemibold, fontSize: 14.5, color: ACCENT },
  // compact growth progress card at the bottom - taps through to Wardrobe.
  // Fixed-width so it hugs the "now / next / bar" content instead of stretching.
  footerCard: {
    marginTop: 8, alignSelf: 'center',
    width: 200,
    paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, gap: 2,
    backgroundColor: 'rgba(20,14,8,0.42)',
    borderWidth: 1, borderColor: 'rgba(245,239,227,0.14)',
    overflow: 'hidden',
    shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 10, shadowOffset: { width: 0, height: 4 },
  },
  footerCardTint: { flex: 1, backgroundColor: 'rgba(20,14,8,0.28)' },
  footerTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  footer: {
    fontFamily: fonts.mono, fontSize: 10.5, color: 'rgba(245,239,227,0.72)', letterSpacing: 0.3,
  },
  footerSkin: { fontFamily: fonts.mono, fontSize: 9, letterSpacing: 0.2, textAlign: 'center' },
  footerSkinDim: { color: 'rgba(245,239,227,0.5)' },
  footerSkinStrong: { color: CREAM },
  footerSkinAccent: { color: LEAF, fontFamily: fonts.mono },
  footerBarRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
  footerLeaf: {
    width: 14, height: 14, borderRadius: 7, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(127,192,122,0.9)',
  },
  footerLeafTxt: { fontSize: 8 },
  footerBar: {
    flex: 1, height: 4, borderRadius: 2, overflow: 'hidden',
    backgroundColor: 'rgba(245,239,227,0.12)',
  },
  footerBarFill: {
    height: '100%', borderRadius: 2,
    backgroundColor: LEAF,
  },
  footerBarGloss: {
    position: 'absolute', top: 0, left: 0, right: 0, height: 1,
    backgroundColor: 'rgba(255,255,255,0.14)', borderTopLeftRadius: 2, borderTopRightRadius: 2,
  },

  // Bottom-center glass chip that replaced the old streak/skin footer card.
  // Distinct from the top-right `coinChip` — this one is a wider pill and
  // routes to the Accessories shop, not the coin store.
  shopChip: {
    marginTop: 8, alignSelf: 'center', flexDirection: 'row', alignItems: 'center',
    gap: 8, paddingLeft: 10, paddingRight: 14, paddingVertical: 8, borderRadius: 999,
    backgroundColor: 'rgba(20,14,8,0.42)',
    borderWidth: 1, borderColor: 'rgba(245,239,227,0.14)',
    overflow: 'hidden',
    shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 10, shadowOffset: { width: 0, height: 4 },
  },
  shopChipTint: { flex: 1, backgroundColor: 'rgba(20,14,8,0.28)' },
  shopChipIcon: { width: 16, height: 16 },
  shopChipCount: { fontFamily: fonts.sansBold, fontSize: 13.5, color: CREAM },
  shopChipHint: { fontFamily: fonts.mono, fontSize: 10, color: 'rgba(245,239,227,0.55)', letterSpacing: 0.4, marginLeft: 4 },

  modalScrim: { flex: 1, backgroundColor: 'rgba(8,5,3,0.6)', justifyContent: 'flex-end' },
  inviteSheet: {
    backgroundColor: '#221a12', borderTopLeftRadius: 28, borderTopRightRadius: 28,
    paddingHorizontal: 26, paddingTop: 14, paddingBottom: 42, alignItems: 'center',
    borderWidth: 1, borderColor: 'rgba(245,239,227,0.13)',
  },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(245,239,227,0.25)', marginBottom: 18 },
  inviteTitle: { fontFamily: fonts.serifSemibold, fontSize: 23, color: CREAM },
  inviteSub: { fontFamily: fonts.sans, fontSize: 14, color: DIM, textAlign: 'center', marginTop: 6, maxWidth: 300 },
  codeBox: {
    marginTop: 22, marginBottom: 22, paddingVertical: 18, paddingHorizontal: 30, borderRadius: 18,
    borderWidth: 1.5, borderColor: 'rgba(240,137,95,0.5)', backgroundColor: 'rgba(240,137,95,0.1)',
  },
  codeBig: { fontFamily: fonts.mono, fontSize: 48, letterSpacing: 12, color: CREAM, marginLeft: 12 },
  shareBtn: { alignSelf: 'stretch', height: 56, borderRadius: 28, backgroundColor: '#c8502e', alignItems: 'center', justifyContent: 'center' },
  shareTxt: { fontFamily: fonts.sansBold, fontSize: 17, color: '#fff' },
  inviteFoot: { fontFamily: fonts.mono, fontSize: 11, color: DIM, marginTop: 16, letterSpacing: 0.4, textAlign: 'center' },
  flex1: { flex: 1 },
  orRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', gap: 12, marginTop: 22, marginBottom: 4 },
  orLine: { flex: 1, height: 1, backgroundColor: 'rgba(245,239,227,0.13)' },
  orTxt: { fontFamily: fonts.sansSemibold, fontSize: 12, color: DIM },
  joinOtherBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, alignSelf: 'stretch',
    height: 52, borderRadius: 26, marginTop: 12,
    borderWidth: 1.5, borderColor: 'rgba(240,137,95,0.5)', backgroundColor: 'rgba(240,137,95,0.09)',
  },
  joinOtherTxt: { fontFamily: fonts.sansBold, fontSize: 15.5, color: ACCENT },
  joinInput: {
    alignSelf: 'stretch', marginTop: 22, marginBottom: 6, height: 74, borderRadius: 18, borderWidth: 2,
    borderColor: 'rgba(245,239,227,0.18)', backgroundColor: 'rgba(245,239,227,0.06)',
    fontFamily: fonts.mono, fontSize: 40, letterSpacing: 12, textAlign: 'center', paddingLeft: 12, color: CREAM,
  },
  joinErr: { fontFamily: fonts.sans, fontSize: 13.5, color: '#ff8a7a', marginTop: 6, marginBottom: 6, textAlign: 'center' },
  btnOff: { backgroundColor: 'rgba(245,239,227,0.14)' },
  joinBack: { alignSelf: 'center', paddingVertical: 14 },
  joinBackTxt: { fontFamily: fonts.sansSemibold, fontSize: 14, color: DIM },
  warnBox: {
    alignSelf: 'stretch', marginTop: 20, marginBottom: 4, padding: 16, borderRadius: 16,
    borderWidth: 1, borderColor: 'rgba(255,138,122,0.4)', backgroundColor: 'rgba(255,138,122,0.09)',
  },
  warnTitle: { fontFamily: fonts.sansBold, fontSize: 13.5, color: '#ff8a7a', marginBottom: 6 },
  warnTxt: { fontFamily: fonts.sans, fontSize: 14, color: '#f3d9cf', lineHeight: 20 },
  dangerBtn: {
    alignSelf: 'stretch', height: 56, borderRadius: 28, marginTop: 16, backgroundColor: '#b23b2a',
    alignItems: 'center', justifyContent: 'center',
  },

  // Doodle unlock modal — full landscape hero on top, content card below.
  // Card lives in a warm dark surface with a warm border/shadow accent so it
  // reads as premium, not a generic system alert.
  doodleBuyBackdrop: {
    flex: 1, backgroundColor: 'rgba(6,3,1,0.82)',
    alignItems: 'center', justifyContent: 'center', padding: 18,
  },
  doodleBuySheetWrap: {
    width: '100%', maxWidth: 380,
    borderRadius: 26, overflow: 'hidden',
    backgroundColor: '#17100a',
    borderWidth: 1, borderColor: 'rgba(240,137,95,0.28)',
    shadowColor: '#000', shadowOpacity: 0.55, shadowRadius: 30, shadowOffset: { width: 0, height: 14 },
  },
  doodleBuyHeroWrap: {
    width: '100%', aspectRatio: 1.5, // landscape 3:2
    backgroundColor: '#150a04',
  },
  doodleBuyHero: {
    ...StyleSheet.absoluteFillObject,
  },
  doodleBuyClose: {
    position: 'absolute', top: 10, right: 10,
    borderRadius: 999, overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(245,239,227,0.35)',
    backgroundColor: 'rgba(6,3,1,0.55)',
  },
  doodleBuyCloseInner: {
    width: 30, height: 30,
    alignItems: 'center', justifyContent: 'center',
  },
  doodleBuyCloseX: {
    fontFamily: fonts.fredokaSemibold, fontSize: 13, color: CREAM, lineHeight: 15,
  },
  doodleBuyContent: {
    paddingHorizontal: 22, paddingTop: 18, paddingBottom: 18,
    alignItems: 'center',
  },
  doodleBuyChip: {
    paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999,
    backgroundColor: 'rgba(240,137,95,0.14)',
    borderWidth: 1, borderColor: 'rgba(240,137,95,0.4)',
    marginBottom: 12,
  },
  doodleBuyChipTxt: {
    fontFamily: fonts.fredokaSemibold, fontSize: 10.5, letterSpacing: 1.6, color: '#f5c9b5',
  },
  doodleBuyTitle: {
    fontFamily: fonts.fredokaSemibold, fontSize: 22, color: CREAM,
    textAlign: 'center', lineHeight: 26,
  },
  doodleBuyBody: {
    fontFamily: fonts.fredoka, fontSize: 13.5, color: 'rgba(245,239,227,0.72)',
    textAlign: 'center', marginTop: 8, lineHeight: 19, paddingHorizontal: 6,
  },
  doodleBuyPriceRow: {
    flexDirection: 'row', alignItems: 'center', gap: 7,
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999,
    backgroundColor: 'rgba(245,239,227,0.06)',
    borderWidth: 1, borderColor: 'rgba(245,239,227,0.16)',
    marginTop: 14,
  },
  doodleBuyPriceTxt: {
    fontFamily: fonts.fredokaSemibold, fontSize: 12.5, color: CREAM, letterSpacing: 0.2,
  },
  doodleBuyErr: {
    fontFamily: fonts.fredoka, fontSize: 12.5, color: '#ff8a7a',
    textAlign: 'center', marginTop: 10,
  },
  doodleBuyBtnRow: {
    flexDirection: 'row', gap: 10, alignSelf: 'stretch', marginTop: 16,
  },
  doodleBuyBtn: {
    flex: 1, height: 46, borderRadius: 23,
    alignItems: 'center', justifyContent: 'center',
  },
  doodleBuyBtnGhost: {
    backgroundColor: 'rgba(245,239,227,0.06)',
    borderWidth: 1, borderColor: 'rgba(245,239,227,0.18)',
  },
  doodleBuyBtnGhostTxt: {
    fontFamily: fonts.fredokaSemibold, fontSize: 14, color: CREAM,
  },
  doodleBuyBtnPrimary: {
    backgroundColor: '#f0895f',
    shadowColor: '#f0895f', shadowOpacity: 0.5, shadowRadius: 12, shadowOffset: { width: 0, height: 4 },
  },
  doodleBuyBtnPrimaryTxt: {
    fontFamily: fonts.fredokaSemibold, fontSize: 14, color: '#241811',
  },
});
