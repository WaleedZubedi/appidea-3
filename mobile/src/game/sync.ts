/**
 * Online sync layer. Maps server state → the Zustand store and runs the RPC-backed
 * actions. Only invoked when IS_ONLINE. Offline mode never touches this file.
 */
import * as api from '@/lib/api';
import { IS_ONLINE } from '@/lib/config';
import { useAuth } from '@/lib/session';

import { interactionByKey } from './content/interactions';
import { REACTION_BLOOM, REACTION_HATCH, REACTION_REVIVE } from './content/dialogue';
import { useBixi } from './store';
import type { BixiStyle, CareLevels, GrowthStage, RelationshipKind, SkinKey } from './types';
import { CARE_KINDS } from './types';

// Freemium pivot (migration 0050): server may return `bixi_style` or
// `equipped_skin` values that a legacy build doesn't render. Coerce down to a
// known variant so BixiHero/GiftDelivery's exhaustive maps don't blow up.
const KNOWN_STYLES = new Set<BixiStyle>(['original', 'little', 'upgraded', 'glasses', 'radiant', 'legendary']);
const KNOWN_SKINS = new Set<SkinKey>(['original', 'little', 'upgraded', 'glasses', 'radiant', 'legendary']);
const coerceStyle = (s: string | null | undefined): BixiStyle =>
  s && KNOWN_STYLES.has(s as BixiStyle) ? (s as BixiStyle) : 'original';
const coerceSkin = (s: string | null | undefined): SkinKey =>
  s && KNOWN_SKINS.has(s as SkinKey) ? (s as SkinKey) : 'original';
const coerceOwned = (arr: string[] | null | undefined): SkinKey[] => {
  const out = new Set<SkinKey>(['original']);
  for (const k of arr ?? []) if (KNOWN_SKINS.has(k as SkinKey)) out.add(k as SkinKey);
  return Array.from(out);
};

/** Convert the server's jsonb care_levels (ISO `at`) into client `CareLevels` (epoch ms `at`). */
function toClientCareLevels(server: api.ServerBixiState['care_levels'], fallbackAt: number): CareLevels {
  const out = {} as CareLevels;
  for (const k of CARE_KINDS) {
    const entry = server?.[k];
    const at = entry?.at ? new Date(entry.at).getTime() : fallbackAt;
    out[k] = { v: Number(entry?.v ?? 0), at: Number.isFinite(at) ? at : fallbackAt };
  }
  return out;
}

const toMs = (iso: string | null) => (iso ? new Date(iso).getTime() : null);

let _c = 0;
const newActionId = () => `${Date.now().toString(36)}-${(_c++).toString(36)}`;

function applyBundle(b: api.PairBundle, uid: string | null) {
  const prev = useBixi.getState();
  const self = b.members.find((m) => m.profile_id === uid);
  const usedThisCycle: Record<string, Record<string, number>> = {};
  if (self?.last_daily_at) {
    usedThisCycle[self.profile_id] = { __daily__: toMs(self.last_daily_at)! };
  }
  // Server-driven cooldown reset: if the server nulled a category timestamp
  // (last_feed_at / last_water_at / last_pet_at), clear the matching entries
  // in this device's local actionAt map so the buttons unlock immediately.
  // Enables "reset cooldowns for pair X" from the DB without touching device
  // storage. Bond covers all 6 bond kinds (they share last_pet_at server-side).
  const BOND_KINDS = ['books', 'scroll', 'pet', 'shower', 'stretch', 'sun'];
  const nextActionAt = { ...(prev.actionAt ?? {}) };
  let actionAtChanged = false;
  if (self) {
    if (self.last_feed_at == null && nextActionAt.feed != null) {
      delete nextActionAt.feed; actionAtChanged = true;
    }
    if (self.last_water_at == null && nextActionAt.water != null) {
      delete nextActionAt.water; actionAtChanged = true;
    }
    if (self.last_pet_at == null) {
      for (const k of BOND_KINDS) if (nextActionAt[k] != null) { delete nextActionAt[k]; actionAtChanged = true; }
    }
  }
  // creator-side bloom payoff: if THIS pair just went from unbloomed → bloomed
  // (partner claimed the invite), fire the bloom reaction on next sight (Area 1).
  const justBloomed =
    prev.pairId === b.pairId && prev.bloomedAt == null && b.bloomedAt != null &&
    b.members.length >= 2;
  useBixi.setState({
    pairId: b.pairId,
    bixiName: b.bixiName,
    bixiNameChangedAt: toMs(b.bixiNameChangedAt),
    relationshipKind: (b.relationshipKind as RelationshipKind) ?? null,
    createdAt: toMs(b.hatchedAt),
    bloomedAt: toMs(b.bloomedAt),
    ...(justBloomed
      ? { reaction: { line: REACTION_BLOOM, at: Date.now() }, inviteCode: null, inviteToken: null }
      : {}),
    keepers: b.members.map((m) => ({
      id: m.profile_id,
      // keep the REAL display name (email prefix for password signups) so the
      // Home greeting can show the user's name, not "You"/the Bixi's nickname
      name: m.display_name ?? (m.profile_id === uid ? 'You' : 'Your person'),
      isSelf: m.profile_id === uid,
      bond: Number(m.bond ?? 20),
      lastDailyAt: toMs(m.last_daily_at),
      lastSeenAt: toMs(m.last_seen_at),
      lastFeedAt: toMs(m.last_feed_at),
      lastWaterAt: toMs(m.last_water_at),
      lastPetAt: toMs(m.last_pet_at),
      leaveRequestedAt: toMs(m.leave_requested_at),
      muted: m.muted ?? false,
    })),
    mood: Number(b.state.mood),
    feed: Number(b.state.feed),
    water: Number(b.state.water),
    vitalsUpdatedAt: toMs(b.state.vitals_updated_at) ?? Date.now(),
    careLevels: toClientCareLevels(b.state.care_levels, toMs(b.state.vitals_updated_at) ?? Date.now()),
    growthStage: b.state.growth_stage as GrowthStage,
    bixiStyle: coerceStyle(b.state.bixi_style),
    ownedSkins: coerceOwned(b.state.owned_skins),
    equippedSkin: coerceSkin(b.state.equipped_skin ?? b.state.bixi_style),
    streak: b.state.streak,
    bestStreak: b.state.best_streak,
    lastStreakDayAt: toMs(b.state.last_streak_day_at) ?? 0, // cycle boundary → per-parent check-in UI
    totalCareDays: b.state.total_care_days,
    everReached100Streak: b.state.ever_reached_100,
    dormant: b.state.dormant,
    revivePending: b.state.revive_pending,
    hasCompanion: b.state.has_companion,
    unlockedSecrets: b.state.unlocked_secrets,
    onboarded: true,
    usedThisCycle,
    doodleUnlocked: !!self?.doodle_unlocked,
    ...(actionAtChanged ? { actionAt: nextActionAt } : {}),
  });
}

/**
 * Apply the authoritative `bixi_state` an action RPC already returns - so the
 * actor's meters/mood/streak update on the SAME round-trip, instead of waiting
 * for a second `hydrate()` (that lag was why phone-1 updated after the partner).
 */
function applyServerState(st: api.ServerBixiState) {
  useBixi.setState({
    mood: Number(st.mood),
    feed: Number(st.feed),
    water: Number(st.water),
    vitalsUpdatedAt: toMs(st.vitals_updated_at) ?? Date.now(),
    careLevels: toClientCareLevels(st.care_levels, toMs(st.vitals_updated_at) ?? Date.now()),
    growthStage: st.growth_stage as GrowthStage,
    bixiStyle: coerceStyle(st.bixi_style),
    ownedSkins: coerceOwned(st.owned_skins),
    equippedSkin: coerceSkin(st.equipped_skin ?? st.bixi_style),
    streak: st.streak,
    bestStreak: st.best_streak,
    lastStreakDayAt: toMs(st.last_streak_day_at) ?? 0,
    totalCareDays: st.total_care_days,
    everReached100Streak: st.ever_reached_100,
    dormant: st.dormant,
    revivePending: st.revive_pending,
    hasCompanion: st.has_companion,
    unlockedSecrets: st.unlocked_secrets,
  });
}

/**
 * Pull the full authoritative state for my pair (or clear if I have none yet).
 * PURE READ - never writes, so a realtime-triggered hydrate can't re-trigger
 * realtime (that infinite loop was the source of the lag). Decay is settled
 * separately by `settle()` on app-open + the 15-min cron.
 */
export async function hydrate(): Promise<string | null> {
  if (!IS_ONLINE) return null;
  const uid = useAuth.getState().userId;
  let pairId: string | null;
  try {
    pairId = await api.getMyPairId();
  } catch {
    // transient read failure (network / token refresh): keep the persisted pair
    // so the routing Gate doesn't bounce a real user to onboarding.
    return useBixi.getState().pairId;
  }
  if (!pairId) {
    useBixi.setState({ pairId: null }); // authoritative: no pair → onboarding is correct
    return null;
  }
  const b = await api.getPairBundle(pairId);
  if (b) applyBundle(b, uid);
  // shared wallet + any gifts waiting (best-effort - never block hydrate)
  try {
    const g = await api.giftState(pairId);
    useBixi.setState({ walletCoins: g.coins, freeGiftsUsed: g.free_used ?? [], pendingGifts: g.pending ?? [], giftSentPending: g.sent_pending ?? false, giftSentPendingKinds: g.sent_pending_kinds ?? [] });
  } catch {}
  // care ownership + pending swap requests (best-effort - never block hydrate).
  // Realtime keeps them fresh after the first load.
  try {
    const c = await api.getCareState(pairId);
    useBixi.getState().setCareState(c.assignments, c.outgoing, c.incoming);
  } catch {}
  return pairId;
}

/** settle server-side decay/dormancy ONCE (app open / foreground), then hydrate. */
export async function settle(): Promise<void> {
  if (!IS_ONLINE) return;
  let pairId: string | null;
  try {
    pairId = await api.getMyPairId();
  } catch {
    return; // transient read failure - keep current state, retry next open
  }
  if (pairId) await api.recomputePair(pairId).catch(() => {});
  // ALWAYS reconcile: hydrate rewrites the store's pairId to the truth (or clears
  // it). This heals a stale pairId left over from a join/leave - the source of
  // the `not_a_member` errors when an RPC fired against a pair we'd left.
  await hydrate().catch(() => {});
}

export async function onlineHatch(
  paired: boolean,
  name: string,
  kind: string | null
): Promise<string> {
  // Retry once after a short delay. First-hatch right after Google/Apple OAuth
  // sometimes races: the session token has landed on the client but the JWT
  // hasn't reached the RPC yet (or the handle_new_user trigger is still
  // populating profiles). A second attempt clears both cases. Don't retry
  // 'already_has_bixi' - that's a real duplicate, not transient.
  const attempt = () => api.createBixi(name, kind && kind.length ? kind : null, paired);
  let pairId: string;
  try {
    pairId = await attempt();
  } catch (e) {
    const msg = (e as { message?: string })?.message ?? '';
    if (msg.includes('already_has_bixi')) throw e;
    await new Promise((r) => setTimeout(r, 1200));
    pairId = await attempt();
  }
  // Set the pair id immediately so leaving the hatch screen is instant (was
  // waiting on hydrate + createInvite → the long load after the final frame).
  // Also seed OPTIMISTIC happy vitals + a self keeper so the ~1s until hydrate()
  // completes doesn't render the stale initialState (mood=25 = 'drifting',
  // empty keepers) — that flash was users seeing a sad Bixi right after
  // hatching. Real values from the server overwrite these when hydrate lands.
  const now = Date.now();
  const uid = useAuth.getState().userId;
  useBixi.setState({
    pairId,
    onboarded: true,
    reaction: { line: REACTION_HATCH, at: now },
    createdAt: now,
    bixiName: (name || 'Bixi').trim().slice(0, 24) || 'Bixi',
    relationshipKind: (kind as RelationshipKind) ?? null,
    // A fresh hatch is thriving (mood >= 65) - matches how create_bixi's
    // _recompute_wellbeing initializes the server-side row.
    mood: 60,
    moodUpdatedAt: now,
    feed: 60,
    water: 60,
    vitalsUpdatedAt: now,
    // Seed 8 bars to match the server's handle_new_pair trigger (7.5 each = 60 mood).
    careLevels: toClientCareLevels(
      Object.fromEntries(CARE_KINDS.map((k) => [k, { v: 7.5, at: new Date(now).toISOString() }])),
      now
    ),
    growthStage: 'egg',
    streak: 0,
    bestStreak: 0,
    totalCareDays: 0,
    dormant: false,
    revivePending: [],
    unlockedSecrets: [],
    hasCompanion: false,
    // Seed self as the only keeper (partner joins later via invite claim).
    // Prevents driftedKeepers() from returning stale/empty and causing weird UI.
    keepers: uid ? [{
      id: uid,
      name: 'You',
      isSelf: true,
      bond: 20,
      lastDailyAt: null,
      lastSeenAt: now,
      lastFeedAt: null,
      lastWaterAt: null,
      lastPetAt: null,
      leaveRequestedAt: null,
      muted: false,
    }] : [],
  });
  // full state + the invite code load in the background - don't block navigation
  void hydrate().catch(() => {});
  if (paired) {
    void api
      .createInvite(pairId)
      .then((inv) => useBixi.setState({ inviteCode: inv.code, inviteToken: inv.token }))
      .catch(() => {});
  }
  return pairId;
}

export async function onlineCare(key: string) {
  const pid = useBixi.getState().pairId;
  if (!pid) return;
  const def = interactionByKey(key);
  const now = Date.now();
  // instant feedback that can't overshoot: play the reaction and light our own
  // streak contribution. The meters/mood come from the authoritative apply_care
  // response below (no optimistic number bump → no spike-then-drop).
  useBixi.setState((s) => ({
    reaction: { video: def?.video, line: def?.line, at: now },
    keepers: s.keepers.map((k) => (k.isSelf ? { ...k, lastSeenAt: now } : k)),
  }));
  try {
    const st = await api.applyCare(pid, key, false, newActionId());
    applyServerState(st); // authoritative meters/mood/streak on the same round-trip
  } catch (e) {
    // server enforces the graduated cooldown; a client tap that raced past the
    // client-side gate lands here. Swallow it — the next hydrate re-syncs the
    // real `at` so the button locks properly.
    const msg = (e as { message?: string })?.message ?? '';
    if (!/cooldown_active/i.test(msg)) throw e;
  }
  void hydrate();       // reconcile member details (bond, partner last_seen) in the background
}

export async function onlineDaily() {
  const pid = useBixi.getState().pairId;
  if (!pid) return;
  await api.applyCare(pid, 'daily', true, newActionId());
  await hydrate();
}

export async function onlineRevive() {
  const pid = useBixi.getState().pairId;
  if (!pid) return;
  const st = await api.revive(pid);
  if (!st.dormant) useBixi.setState({ reaction: { video: 'revive', line: REACTION_REVIVE, at: Date.now() } });
  applyServerState(st);
  void hydrate();
}

export async function onlineInvite(): Promise<string> {
  const pid = useBixi.getState().pairId;
  if (!pid) throw new Error('no pair');
  const inv = await api.createInvite(pid);
  useBixi.setState({ inviteCode: inv.code, inviteToken: inv.token });
  return inv.code;
}

/** "both here now" - server enforces the once-per-20h bonus; fire the moment only when granted. */
export async function onlineBothHere(): Promise<void> {
  const s = useBixi.getState();
  if (!s.pairId) return;
  const before = s.mood;
  const st = await api.bothHere(s.pairId);
  const granted =
    st.last_both_here_at != null &&
    Date.now() - new Date(st.last_both_here_at).getTime() < 15_000;
  await hydrate();
  if (granted && Number(st.mood) >= before) {
    useBixi.setState({
      reaction: { line: 'You’re both here. Right now. Best day 🌟', at: Date.now() },
    });
  }
}

export async function onlineRequestLeave(): Promise<string | null> {
  const pid = useBixi.getState().pairId;
  if (!pid) return null;
  const effective = await api.requestLeave(pid);
  await hydrate();
  return effective;
}

export async function onlineUndoLeave(): Promise<void> {
  const pid = useBixi.getState().pairId;
  if (!pid) return;
  await api.undoLeave(pid);
  await hydrate();
}

export async function onlineSetMute(muted: boolean): Promise<void> {
  const pid = useBixi.getState().pairId;
  if (!pid) return;
  await api.setPartnerMute(pid, muted);
  await hydrate();
}

// permanent reasons a claim can't succeed - everything else is treated as transient
const CLAIM_TERMINAL = /invalid_invite|invite_used|invite_expired|cannot_join_own_bixi|already_has_bixi|leave_partner_first|pair_full/i;

export async function onlineClaim(token: string): Promise<void> {
  try {
    await api.claimInvite(token);
  } catch (e) {
    const m = (e as { message?: string })?.message ?? '';
    if (CLAIM_TERMINAL.test(m)) throw e; // real, permanent reason → surface it
    // transient (auth session not propagated yet right after sign-up, or a network
    // blip) → wait a beat and retry once, so the joiner doesn't see a false error
    await new Promise((r) => setTimeout(r, 700));
    await api.claimInvite(token);
  }
  useBixi.setState({ reaction: { line: REACTION_BLOOM, at: Date.now() } });
  // never let a transient post-claim hydrate hiccup make a SUCCESSFUL join look
  // failed - and make sure we land on a FULLY populated pair before navigating
  // home (a half-loaded state was crashing the home screen right after joining).
  await hydrate().catch(() => {});
  if (!useBixi.getState().pairId) await hydrate().catch(() => {});
}

export async function onlineLeave() {
  const pid = useBixi.getState().pairId;
  if (!pid) return;
  await api.leavePair(pid);
  await hydrate();
}

export async function onlineSetBixiName(name: string): Promise<void> {
  const pid = useBixi.getState().pairId;
  if (!pid) throw new Error('no pair');
  await api.setBixiName(pid, name);
  await hydrate();
}

/** dev/admin-only: patch shared state on the server, then hydrate (realtime does the rest). */
export async function onlineDevSetState(p: api.DevPatch): Promise<void> {
  if (!IS_ONLINE) return;
  const pid = useBixi.getState().pairId;
  if (!pid) return;
  await api.devSetState(pid, p);
  await hydrate();
}

export function subscribe(): (() => void) | undefined {
  if (!IS_ONLINE) return undefined;
  const pid = useBixi.getState().pairId;
  if (!pid) return undefined;
  // a single action writes bixi_state AND pair_members → a burst of change
  // events. Coalesce them into ONE hydrate so both phones re-render once, not
  // three times (that thrash was part of the "everything freezes" report).
  let t: ReturnType<typeof setTimeout> | null = null;
  const ch = api.subscribeToPair(pid, () => {
    if (t) clearTimeout(t);
    t = setTimeout(() => { t = null; void hydrate(); }, 250);
  });
  const cleanupDoodle = attachDoodleSync(pid);
  return () => {
    if (t) clearTimeout(t);
    void ch.unsubscribe();
    cleanupDoodle();
  };
}

// ---------------------------------------------------------------------------
// Shared home doodle canvas sync.
// - initial fetch: server truth wins; if server has none but I have a local
//   cache from before this feature, seed the server with my cache
// - realtime: apply incoming rows (skip my own echoes via updated_by)
// - local → server: debounced push on any homeDoodle change, guarded to skip
//   the re-emission caused by applying a remote row
// ---------------------------------------------------------------------------
function attachDoodleSync(pairId: string): () => void {
  const myId = useAuth.getState().userId;
  let ready = false;
  let pushTimer: ReturnType<typeof setTimeout> | null = null;
  let lastRemoteJson = '__init__';
  let prevDoodle = useBixi.getState().homeDoodle;

  const jsonOf = (d: typeof prevDoodle) =>
    JSON.stringify({ paths: d?.paths ?? [], stickers: d?.stickers ?? [] });

  // 1) initial sync — server truth wins, else seed with local cache
  void (async () => {
    try {
      const row = await api.getPairDoodle();
      const local = useBixi.getState().homeDoodle;
      const localHasContent = !!(local && ((local.paths?.length ?? 0) > 0 || (local.stickers?.length ?? 0) > 0));
      if (row && (((row.paths as unknown[])?.length ?? 0) > 0 || ((row.stickers as unknown[])?.length ?? 0) > 0)) {
        const next = { paths: (row.paths as any[]) ?? [], stickers: (row.stickers as any[]) ?? [] };
        lastRemoteJson = jsonOf(next);
        useBixi.setState({ homeDoodle: next });
        prevDoodle = next;
      } else if (localHasContent) {
        lastRemoteJson = jsonOf(local);
        await api.upsertPairDoodle(local!.paths ?? [], local!.stickers ?? []).catch(() => {});
      } else {
        lastRemoteJson = jsonOf(null);
      }
    } catch { /* ignore — offline or transient */ }
    finally { ready = true; }
  })();

  // 2) realtime → local
  const ch = api.subscribeToPairDoodle(pairId, (row) => {
    if (row.updated_by && myId && row.updated_by === myId) return;
    const paths = (row.paths as any[]) ?? [];
    const stickers = (row.stickers as any[]) ?? [];
    const next = paths.length === 0 && stickers.length === 0
      ? null
      : { paths, stickers };
    lastRemoteJson = jsonOf(next);
    useBixi.setState({ homeDoodle: next });
    prevDoodle = next;
  });

  // 3) local → server
  const unsubStore = useBixi.subscribe((state) => {
    const cur = state.homeDoodle;
    if (cur === prevDoodle) return;
    prevDoodle = cur;
    if (!ready) return;
    const json = jsonOf(cur);
    if (json === lastRemoteJson) return;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      pushTimer = null;
      const isEmpty = (cur?.paths?.length ?? 0) === 0 && (cur?.stickers?.length ?? 0) === 0;
      const p = isEmpty ? api.clearPairDoodle() : api.upsertPairDoodle(cur?.paths ?? [], cur?.stickers ?? []);
      p.then(() => { lastRemoteJson = json; }).catch(() => {});
    }, 350);
  });

  return () => {
    if (pushTimer) clearTimeout(pushTimer);
    void ch.unsubscribe();
    unsubStore();
  };
}
