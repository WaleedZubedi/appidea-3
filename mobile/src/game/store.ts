/**
 * Bixi store (Zustand + AsyncStorage). Client-side simulation for this build.
 * A single device can still experience "paired" via dev partner-simulation actions
 * (setPartnerPresence / simulatePartnerReturn) - there's no real 2nd device yet.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { dailyForIndex } from './content/daily';
import { interactionByKey } from './content/interactions';
import {
  ceilingFor,
  computeWellbeing,
  DAY,
  driftedKeepers,
  GRADUATION_STREAK,
  HOUR,
  MOOD,
  modeOf,
  PENALTY,
  simulateElapsed,
  STAGE_META,
  stageForStreak,
  STREAK_WINDOW_HOURS,
  VITALS,
} from './engine';
import type {
  BixiState,
  GrowthStage,
  JournalEntry,
  Mode,
  RelationshipKind,
} from './types';

let _idc = 0;
const newId = () => `${Date.now().toString(36)}-${(_idc++).toString(36)}`;

interface Reaction {
  video?: 'feed' | 'water' | 'tap' | 'revive';
  line?: string;
  at: number;
}

/** Local-only doodle drawn on top of the home page. Persisted via zustand
 * so the drawing survives app restarts. Paths carry the raw SVG `d` string
 * built in screen coords, plus color + width per stroke. */
export interface HomeDoodleStroke {
  d: string;
  color: string;
  width: number;
  // Optional brush kind. Absent = plain marker (default). 'crayon' = wider,
  // semi-transparent stroke with waxy layering.
  kind?: 'crayon';
  // NEW: perfect-freehand outline paths are `fill`-based polygons, not stroked
  // lines. Old strokes (missing this flag) render via the legacy stroke path.
  filled?: boolean;
  // Raw input points captured while drawing. Only present on strokes drawn
  // after the eraser landed; older persisted strokes lack this and fall back
  // to bbox-only hit-detection. Kept in screen coords, decimated by the
  // stroke engine so payload stays modest.
  pts?: { x: number; y: number }[];
}
/** Preset sticker placed on the doodle canvas. `stickerId` is a key in
 * DOODLE_STICKERS (see HomeDoodleOverlay). Position + scale are in screen
 * space; the sticker image renders centred at (x,y) at `scale`× its natural
 * size. The legacy `kind` field is retained for backward compat with old
 * persisted stickers (heart/bouquet/star/smiley/rainbow/butterfly) — those
 * still render via the small SVG fallback if present, else are ignored. */
export interface HomeDoodleSticker {
  id: string;
  stickerId?: string;
  kind?: 'heart' | 'bouquet' | 'star' | 'smiley' | 'rainbow' | 'butterfly';
  x: number;
  y: number;
  scale: number;
}
export interface HomeDoodle {
  paths: HomeDoodleStroke[];
  stickers?: HomeDoodleSticker[];
}

interface Store extends BixiState {
  _hydrated: boolean;
  reaction: Reaction | null;
  lastStreakDayAt: number;
  /** this device's last-use epoch per action kind → drives the 60-min button cooldowns */
  actionAt: Record<string, number>;
  /** epoch this device last read the shared notes → drives the "left you a note" hint */
  notesReadAt: number;
  /** true once the intro walkthrough has been seen (or the user has signed in);
   * survives sign-out + reset so returning users skip straight to auth */
  seenIntro: boolean;
  markSeenIntro: () => void;
  /** true once the one-time "poke his nose" hint has been shown on Home */
  noseHintSeen: boolean;
  markNoseHintSeen: () => void;
  /** shared wallet + gift state (server-derived, refreshed on hydrate) */
  walletCoins: number;
  freeGiftsUsed: string[];   // gift kinds this user has used their free on
  pendingGifts: string[];    // incoming gift kinds waiting to play
  giftSentPending: boolean;  // true while ANY gift I sent hasn't been received yet
  giftSentPendingKinds: string[];  // per-kind: which gift kinds I have out unopened; enables one-of-each concurrent sends
  /** timestamp of the last request to open the "Get Bixi coins" IAP sheet.
   * Any page that hits an insufficient-coins wall bumps this + navigates to
   * the Gifts tab; gift.tsx watches it and opens the sheet on change. */
  openBuyCoinsAt: number;
  requestOpenBuyCoins: () => void;
  /** per-user one-time unlock for the doodle canvas (200 coins from shared wallet).
   * Server-authoritative via profiles.doodle_unlocked (migration 0050). */
  doodleUnlocked: boolean;
  setDoodleUnlocked: (v: boolean) => void;
  /** local-only home-page doodle overlay. Persisted so the drawing survives
   * app restarts. Cleared via the Delete button in the overlay. Not synced. */
  homeDoodle: HomeDoodle | null;
  setHomeDoodle: (v: HomeDoodle | null) => void;
  /** last time the "send a gift" nav hint was shown (re-shown every 48h) */
  giftHintAt: number;
  markGiftHintShown: () => void;
  /** highest streak the user has acknowledged in the Growth tab - drives the
   * "new milestone" glow on the growth nav icon */
  growthSeenStreak: number;
  markGrowthSeen: () => void;
  /** high-water mark for the auto-skin upgrade: the SKIN_TIER req number we
   * last auto-set the user to. Used to avoid re-firing the "i'm growing"
   * dialog every render and to skip auto-upgrade after a manual switch. */
  lastAutoSkinReq: number;
  /** care_week_seq (from server) we last displayed the full-screen weekly
   * schedule modal for. When the server reports a higher seq, the modal
   * pops once. Persisted so re-opening the app doesn't re-show it. */
  weeklyScheduleSeenSeq: number;
  /** epoch ms when the current week's rotation happens next (from server).
   * Drives the "changes in Xd" copy. Refreshed on each weekly_care_schedule call. */
  weeklyRotationAt: number;
  /** last care_week_seq we received from the server, used by the schedule
   * sheet to know which seq to mark as "seen" when the user dismisses it. */
  weeklyCareSeq: number;
  /** user opted out of the weekly schedule sheet appearing on each launch.
   * Persisted. They can still open it manually from You → This week. */
  hideWeeklyScheduleSheet: boolean;
  setHideWeeklyScheduleSheet: (v: boolean) => void;
  /** notification soft-ask cadence: ask every 5th app open (OS-gated - see
   * maybeAskNotifications), regardless of prior declines. */
  appOpenCount: number;
  noteAppOpen: () => void;
  /** "your note is sent" reassurance modal. Skipped once the user checks the
   * "don't show again" box - preferences persist via zustand/AsyncStorage. */
  noteSentHintDismissed: boolean;
  dismissNoteSentHint: () => void;
  /** the activity anchor (last-care epoch) we last showed the "welcome back" bubble
   * for - dedupes so a returning user is greeted once per real absence */
  welcomeBackAnchor: number;
  markWelcomeBack: (anchor: number) => void;
  /** epoch ms of the last "daily hello" special bubble - dedupes to once per
   * calendar day so users only get the warm greeting the first time they open
   * the app each day. */
  lastDailyHelloAt: number;
  markDailyHello: () => void;
  /** care ownership map (pair-level): kind → profile_id or null (shared). Only
   * the owner can perform the action; partners see it greyed out. Rebalanced
   * only via swap requests. Empty {} = still loading / solo mode. */
  careAssignments: Record<string, string | null>;
  /** my pending outgoing swap request (max 1). Editable via the same RPC. */
  mySwap: { id: string; offered: string; wanted: string; createdAt: number; expiresAt: number } | null;
  /** partner's pending swap request TO me (max 1). Drives the Home banner. */
  incomingSwap: { id: string; offered: string; wanted: string; fromProfile: string; createdAt: number; expiresAt: number } | null;
  setCareState: (a: Record<string, string | null>, out: any, inc: any) => void;

  // lifecycle
  createBixi: (mode: Mode, name: string, kind: RelationshipKind) => void;
  hatch: () => void;
  reset: () => void;

  // care
  _applyGain: (
    keeperId: string,
    baseGain: number,
    usedKey: string,
    video?: 'feed' | 'water' | 'tap' | 'revive',
    line?: string,
    isDaily?: boolean
  ) => void;
  doInteraction: (key: string) => { ok: boolean; message?: string };
  doDaily: () => { ok: boolean; message?: string };
  leaveNote: (note: string) => void;
  revive: (keeperId?: string) => { ok: boolean; message?: string };

  // pairing (simulated)
  generateInvite: () => string;
  acceptCoParent: (partnerName: string) => void; // simulate the join → bloom

  // dev / presence simulation (single-device demo)
  setPartnerPresence: (present: boolean) => void;
  simulatePartnerReturn: () => void;

  // housekeeping
  tick: () => void;
  clearReaction: () => void;
  setNotificationsAsked: () => void;
  /** record that this device just used `kind` (starts its 60-min cooldown) */
  noteAction: (kind: string) => void;
  /** mark the shared notes as seen (clears the homepage hint) */
  markNotesRead: () => void;
  setBixiName: (name: string) => void;
}

function initialState(): BixiState {
  return {
    pairId: null,
    bixiName: 'Bixi',
    bixiNameChangedAt: null,
    relationshipKind: null,
    createdAt: null,
    bloomedAt: null,
    keepers: [],
    mood: MOOD.soloStart,
    moodUpdatedAt: Date.now(),
    feed: VITALS.hatchVital,
    water: VITALS.hatchVital,
    vitalsUpdatedAt: Date.now(),
    growthStage: 'egg',
    bixiStyle: 'original',
    ownedSkins: ['original'],
    equippedSkin: 'original',
    streak: 0,
    bestStreak: 0,
    totalCareDays: 0,
    everReached100Streak: false,
    usedThisCycle: {},
    dormant: false,
    revivePending: [],
    unlockedSecrets: [],
    hasCompanion: false,
    journal: [],
    inviteCode: null,
    inviteToken: null,
    inviteCreatedAt: null,
    onboarded: false,
    notificationsAsked: false,
  };
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function makeCode(): string {
  let s = '';
  for (let i = 0; i < 4; i++)
    s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return `BIXI-${s}`;
}

function usedRecently(
  state: BixiState,
  keeperId: string,
  key: string,
  now: number
): boolean {
  const used = state.usedThisCycle[keeperId]?.[key];
  return used != null && now - used < STREAK_WINDOW_HOURS * HOUR;
}

function pushJournal(list: JournalEntry[], e: JournalEntry): JournalEntry[] {
  return [e, ...list].slice(0, 200);
}

export const useBixi = create<Store>()(
  persist(
    (set, get) => ({
      ...initialState(),
      _hydrated: false,
      reaction: null,
      lastStreakDayAt: 0,
      actionAt: {},
      notesReadAt: 0,
      seenIntro: false,
      markSeenIntro: () => set({ seenIntro: true }),
      noseHintSeen: false,
      markNoseHintSeen: () => set({ noseHintSeen: true }),
      walletCoins: 0,
      freeGiftsUsed: [],
      pendingGifts: [],
      giftSentPending: false,
      giftSentPendingKinds: [],
      openBuyCoinsAt: 0,
      requestOpenBuyCoins: () => set({ openBuyCoinsAt: Date.now() }),
      doodleUnlocked: false,
      setDoodleUnlocked: (v: boolean) => set({ doodleUnlocked: v }),
      homeDoodle: null,
      setHomeDoodle: (v: HomeDoodle | null) => set({ homeDoodle: v }),
      giftHintAt: 0,
      markGiftHintShown: () => set({ giftHintAt: Date.now() }),
      growthSeenStreak: 0,
      markGrowthSeen: () => set({ growthSeenStreak: get().bestStreak ?? 0 }),
      lastAutoSkinReq: 0,
      weeklyScheduleSeenSeq: -1,
      weeklyRotationAt: 0,
      weeklyCareSeq: 0,
      hideWeeklyScheduleSheet: false,
      setHideWeeklyScheduleSheet: (v: boolean) => set({ hideWeeklyScheduleSheet: v }),
      appOpenCount: 0,
      noteAppOpen: () => set((s) => ({ appOpenCount: s.appOpenCount + 1 })),
      noteSentHintDismissed: false,
      dismissNoteSentHint: () => set({ noteSentHintDismissed: true }),
      lastDailyHelloAt: 0,
      markDailyHello: () => set({ lastDailyHelloAt: Date.now() }),
      careAssignments: {},
      mySwap: null,
      incomingSwap: null,
      setCareState: (assignments, outgoing, incoming) => set({
        careAssignments: assignments ?? {},
        mySwap: outgoing ? {
          id: outgoing.id,
          offered: outgoing.offered_kind,
          wanted: outgoing.wanted_kind,
          createdAt: new Date(outgoing.created_at).getTime(),
          expiresAt: new Date(outgoing.expires_at).getTime(),
        } : null,
        incomingSwap: incoming ? {
          id: incoming.id,
          offered: incoming.offered_kind,
          wanted: incoming.wanted_kind,
          fromProfile: incoming.from_profile,
          createdAt: new Date(incoming.created_at).getTime(),
          expiresAt: new Date(incoming.expires_at).getTime(),
        } : null,
      }),
      welcomeBackAnchor: 0,
      markWelcomeBack: (anchor) => set({ welcomeBackAnchor: anchor }),

      createBixi: (mode, name, kind) => {
        const now = Date.now();
        set({
          ...initialState(),
          noseHintSeen: false, // every freshly-created Bixi gets the nose hint once
          bixiName: name?.trim() ? name.trim() : 'Bixi',
          relationshipKind: kind,
          keepers: [
            {
              id: 'self',
              name: 'You',
              isSelf: true,
              lastDailyAt: null,
              lastSeenAt: null,
              bond: VITALS.bondStart,
            },
          ],
          feed: VITALS.hatchVital,
          water: VITALS.hatchVital,
          vitalsUpdatedAt: now,
          mood: computeWellbeing(VITALS.hatchVital, VITALS.hatchVital, [
            { id: 'self', name: 'You', isSelf: true, lastDailyAt: null, lastSeenAt: null, bond: VITALS.bondStart },
          ], MOOD.soloCeiling),
          moodUpdatedAt: now,
          onboarded: true,
          inviteCode: mode === 'paired' ? makeCode() : null,
          inviteCreatedAt: mode === 'paired' ? now : null,
        });
      },

      hatch: () => {
        const now = Date.now();
        const s = get();
        if (s.createdAt) return;
        set({
          createdAt: now,
          moodUpdatedAt: now,
          keepers: s.keepers.map((k) => (k.isSelf ? { ...k, lastSeenAt: now } : k)),
          reaction: { video: undefined, line: 'Oh! …hello. You\'re my person.', at: now },
          journal: pushJournal(s.journal, {
            id: newId(),
            at: now,
            kind: 'hatch',
            text: 'Specimen Nº01 emerged. Day 001. Mint, alert, mildly dramatic.',
            keepsake: true,
          }),
        });
      },

      doInteraction: (key) => {
        const now = Date.now();
        const s = get();
        const def = interactionByKey(key);
        if (!def) return { ok: false, message: 'Unknown interaction' };
        if (!def.available)
          return { ok: false, message: `${def.label} is coming soon.` };

        // dormant → this counts as a revive pet, not a normal interaction
        if (s.dormant) return get().revive('self');

        const mode = modeOf(s.keepers);
        // paired gentle refusal: won't fully accept care while the other is long gone
        const drifted = driftedKeepers(s, now);
        if (mode === 'paired' && drifted.some((k) => k.isSelf === false)) {
          // he's sad; still let the present keeper interact but note it
        }
        if (usedRecently(s, 'self', key, now))
          return { ok: false, message: `Already did that today ✓` };

        // feed / water refill their vital; everything else builds Bond (a pet)
        if (key === 'feed' || key === 'water') {
          const ceiling = ceilingFor(s);
          const feed = key === 'feed' ? Math.min(100, s.feed + VITALS.feedRefill) : s.feed;
          const water = key === 'water' ? Math.min(100, s.water + VITALS.waterRefill) : s.water;
          const keepers = s.keepers.map((k) => (k.isSelf ? { ...k, lastSeenAt: now } : k));
          const usedMap = { ...(s.usedThisCycle['self'] ?? {}), [key]: now };
          set({
            feed,
            water,
            vitalsUpdatedAt: now,
            mood: computeWellbeing(feed, water, keepers, ceiling),
            moodUpdatedAt: now,
            keepers,
            usedThisCycle: { ...s.usedThisCycle, self: usedMap },
            reaction: { video: def.video, line: def.line, at: now },
          });
          return { ok: true };
        }

        get()._applyGain('self', VITALS.bondPet, key, def.video, def.line);
        return { ok: true };
      },

      doDaily: () => {
        const now = Date.now();
        const s = get();
        if (s.dormant) return get().revive('self');
        if (usedRecently(s, 'self', '__daily__', now))
          return { ok: false, message: "You've done today's interaction ✓" };

        const daily = dailyForIndex(Math.floor(now / DAY));
        get()._applyGain('self', VITALS.bondDaily, '__daily__', undefined, daily.line, true);
        return { ok: true };
      },

      // internal-ish: apply a BOND gain (+ streak/growth on the daily), recompute wellbeing.
      _applyGain: (
        keeperId: string,
        bondGain: number,
        usedKey: string,
        video?: 'feed' | 'water' | 'tap' | 'revive',
        line?: string,
        isDaily?: boolean
      ) => {
        const now = Date.now();
        get().tick(); // settle vitals/state first
        const s = get();
        const mode = modeOf(s.keepers);
        const ceiling = ceilingFor(s);
        const usedMap = { ...(s.usedThisCycle[keeperId] ?? {}) };
        const me = s.keepers.find((k) => k.id === keeperId);

        // update keeper: bond gain (with a one-time -10 penalty if returning after >24h absence)
        const keepers = s.keepers.map((k) => {
          if (k.id !== keeperId) return k;
          let bond = k.bond ?? VITALS.bondStart;
          if (mode === 'paired' && k.lastSeenAt != null && now - k.lastSeenAt > 24 * HOUR) {
            bond = Math.max(0, bond - PENALTY.sad); // bond_absence_penalty
          }
          bond = Math.min(VITALS.bondMax, bond + bondGain);
          return { ...k, bond, lastSeenAt: now, lastDailyAt: isDaily ? now : k.lastDailyAt };
        });

        usedMap[usedKey] = now;
        const nextMood = computeWellbeing(s.feed, s.water, keepers, ceiling);

        const patch: Partial<Store> = {
          mood: nextMood,
          moodUpdatedAt: now,
          keepers,
          usedThisCycle: { ...s.usedThisCycle, [keeperId]: usedMap },
          reaction: { video, line, at: now },
        };

        // streak advance on the daily
        if (isDaily) {
          const withKeepers = { ...s, keepers } as BixiState;
          const complete =
            mode === 'solo'
              ? true
              : withKeepers.keepers.every(
                  (k) => k.lastDailyAt != null && now - k.lastDailyAt < STREAK_WINDOW_HOURS * HOUR
                );
          const newCycle = now - s.lastStreakDayAt > 20 * HOUR;
          if (complete && newCycle) {
            const streak = s.streak + 1;
            patch.streak = streak;
            patch.bestStreak = Math.max(s.bestStreak, streak);
            patch.totalCareDays = s.totalCareDays + 1;
            patch.lastStreakDayAt = now;

            // growth (permanent, unbroken-streak gated)
            const paired = mode === 'paired';
            const earned = stageForStreak(streak, paired);
            if (STAGE_META[earned].index > STAGE_META[s.growthStage].index) {
              patch.growthStage = earned;
              patch.journal = pushJournal(s.journal, {
                id: newId(),
                at: now,
                kind: 'growth',
                text: `Growth stage reached: ${STAGE_META[earned].label} ${STAGE_META[earned].emoji} (Day ${streak} streak).`,
                keepsake: true,
              });
              if (earned === 'fullbloom') {
                patch.hasCompanion = true;
                patch.unlockedSecrets = Array.from(
                  new Set([...s.unlockedSecrets, 'companion'])
                );
              }
            }
            // graduation
            if (streak >= GRADUATION_STREAK && paired && !s.everReached100Streak) {
              patch.everReached100Streak = true;
            }
          }
          // daily journal (keepsake) + daily-log
          const daily = dailyForIndex(Math.floor(now / DAY));
          patch.journal = pushJournal(patch.journal ?? s.journal, {
            id: newId(),
            at: now,
            kind: 'daily',
            by: keeperId,
            text: `${me?.name ?? 'A keeper'} shared today's moment - ${daily.label} ${daily.emoji}.`,
            keepsake: true,
          });
        }

        // secret unlocks by mood
        const secrets = new Set(patch.unlockedSecrets ?? s.unlockedSecrets);
        if (nextMood >= MOOD.secretAt) secrets.add('secret1');
        if (nextMood >= MOOD.danceAt) secrets.add('dance');
        patch.unlockedSecrets = Array.from(secrets);

        set(patch as Partial<Store>);
      },

      leaveNote: (note) => {
        const now = Date.now();
        const s = get();
        if (!note.trim()) return;
        set({
          journal: pushJournal(s.journal, {
            id: newId(),
            at: now,
            kind: 'note',
            by: 'self',
            text: 'A note was pressed into the journal.',
            note: note.trim(),
            keepsake: true,
          }),
        });
      },

      revive: (keeperId = 'self') => {
        const now = Date.now();
        const s = get();
        if (!s.dormant) return { ok: false, message: 'Bixi is awake.' };
        const mode = modeOf(s.keepers);

        let pending = s.revivePending.filter((id) => id !== keeperId);
        const keepers = s.keepers.map((k) =>
          k.id === keeperId ? { ...k, lastSeenAt: now } : k
        );

        if (mode === 'paired' && pending.length > 0) {
          // still need the other keeper
          const waitingFor = s.keepers.find((k) => k.id === pending[0]);
          set({ revivePending: pending, keepers });
          return {
            ok: false,
            message: `Bixi stirs… but he won't fully wake until ${
              waitingFor?.name ?? 'your person'
            } comes back too.`,
          };
        }

        // complete revive - he comes back starving (vitals floored to the revive level)
        const ceiling = ceilingFor(s);
        const feed = Math.max(s.feed, VITALS.reviveVital);
        const water = Math.max(s.water, VITALS.reviveVital);
        set({
          dormant: false,
          revivePending: [],
          keepers,
          feed,
          water,
          vitalsUpdatedAt: now,
          mood: computeWellbeing(feed, water, keepers, ceiling),
          moodUpdatedAt: now,
          reaction: { video: 'revive', line: 'You came back. You came *back*.', at: now },
          journal: pushJournal(s.journal, {
            id: newId(),
            at: now,
            kind: 'revive',
            text: 'Revived. He blinked, then bloomed back toward the light.',
            keepsake: true,
          }),
        });
        return { ok: true };
      },

      generateInvite: () => {
        const code = makeCode();
        set({ inviteCode: code, inviteCreatedAt: Date.now() });
        return code;
      },

      acceptCoParent: (partnerName) => {
        const now = Date.now();
        const s = get();
        if (s.keepers.length >= 2) return;
        const name = partnerName?.trim() || 'Your person';
        const ceiling = MOOD.pairedCeiling;
        const keepers = [
          ...s.keepers,
          {
            id: 'partner',
            name,
            isSelf: false,
            lastDailyAt: null,
            lastSeenAt: now, // they just joined → present
            bond: VITALS.bondStart,
          },
        ];
        const feed = Math.max(s.feed, VITALS.bloomVital);
        const water = Math.max(s.water, VITALS.bloomVital);
        set({
          keepers,
          feed,
          water,
          vitalsUpdatedAt: now,
          bloomedAt: now,
          inviteCode: null,
          mood: computeWellbeing(feed, water, keepers, ceiling),
          moodUpdatedAt: now,
          reaction: { video: undefined, line: 'There are two of you now. I can feel it 🌸', at: now },
          journal: pushJournal(s.journal, {
            id: newId(),
            at: now,
            kind: 'bloom',
            text: `${name} joined. Bixi bloomed - the second keeper has arrived.`,
            keepsake: true,
          }),
        });
      },

      setPartnerPresence: (present) => {
        const now = Date.now();
        const s = get();
        set({
          keepers: s.keepers.map((k) =>
            k.isSelf
              ? k
              : { ...k, lastSeenAt: present ? now : now - 2 * DAY }
          ),
        });
        get().tick();
      },

      simulatePartnerReturn: () => {
        const s = get();
        if (s.dormant) {
          get().revive('partner');
        } else {
          get().setPartnerPresence(true);
        }
      },

      tick: () => {
        const now = Date.now();
        const s = get();
        if (!s.createdAt) return;
        const patch = simulateElapsed(s, now);
        if (Object.keys(patch).length) set(patch as Partial<Store>);
      },

      clearReaction: () => set({ reaction: null }),
      setNotificationsAsked: () => set({ notificationsAsked: true }),
      noteAction: (kind) => set((s) => ({ actionAt: { ...s.actionAt, [kind]: Date.now() } })),
      markNotesRead: () => set({ notesReadAt: Date.now() }),
      setBixiName: (name) => {
        const clean = name.trim().slice(0, 20);
        if (clean) set({ bixiName: clean, bixiNameChangedAt: Date.now() });
      },
      reset: () => set({ ...initialState(), reaction: null, lastStreakDayAt: 0, actionAt: {}, notesReadAt: 0, appOpenCount: 0, noteSentHintDismissed: false, lastDailyHelloAt: 0, welcomeBackAnchor: 0, weeklyScheduleSeenSeq: -1, weeklyRotationAt: 0, weeklyCareSeq: 0, hideWeeklyScheduleSheet: false, careAssignments: {}, ownedSkins: ['original'], equippedSkin: 'original' }),
    }),
    {
      name: 'bixi-store-v1',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => {
        // Excluded from persist so a stale cached value can never flash the wrong
        // visual state before the server hydrate lands. Every launch pulls these
        // from the server via hydrate() — the source of truth.
        const {
          _hydrated,
          reaction,
          openBuyCoinsAt,
          mood,
          feed,
          water,
          vitalsUpdatedAt,
          moodUpdatedAt,
          careLevels,
          dormant,
          revivePending,
          ...rest
        } = s as Store;
        void _hydrated;
        void reaction;
        void openBuyCoinsAt;
        void mood;
        void feed;
        void water;
        void vitalsUpdatedAt;
        void moodUpdatedAt;
        void careLevels;
        void dormant;
        void revivePending;
        return rest as Store;
      },
      onRehydrateStorage: () => (state) => {
        // Restore safe defaults for the volatile fields we don't persist. This
        // is what BixiHero renders during the ~200ms between app open and the
        // first server hydrate; anything happy-band works and prevents a sad
        // flash on rehydrate for accounts whose real server mood is fine.
        const defaults = initialState();
        const now = Date.now();
        useBixi.setState({
          _hydrated: true,
          openBuyCoinsAt: 0,
          mood: defaults.mood,
          feed: defaults.feed,
          water: defaults.water,
          vitalsUpdatedAt: now,
          moodUpdatedAt: now,
          careLevels: undefined,
          dormant: false,
          revivePending: [],
        });
        state?.tick?.();
      },
    }
  )
);
