/**
 * Bixi server API - wraps the SECURITY-scoped RPCs + queries (supabase/migrations).
 * Only used in ONLINE mode. Returns plain data; the store maps it into UI state.
 */
import type { RealtimeChannel } from '@supabase/supabase-js';

import { requireSupabase } from './supabase';

export interface ServerBixiState {
  pair_id: string;
  mood: number;
  feed: number;
  water: number;
  vitals_updated_at: string;
  growth_stage: string;
  bixi_style: string | null;
  streak: number;
  best_streak: number;
  total_care_days: number;
  ever_reached_100: boolean;
  dormant: boolean;
  revive_pending: string[];
  has_companion: boolean;
  unlocked_secrets: string[];
  mood_updated_at: string;
  last_streak_day_at: string | null;
  last_both_here_at: string | null;
  updated_at: string;
  /** per-action mood bars — jsonb keyed by CareKind. `at` is ISO string. */
  care_levels?: Record<string, { v: number; at: string | null }> | null;
  /** freemium pivot (migration 0050): skins this pair owns + currently equipped */
  owned_skins?: string[] | null;
  equipped_skin?: string | null;
}

export interface ServerMember {
  pair_id: string;
  profile_id: string;
  role: string;
  bond: number;
  last_daily_at: string | null;
  last_seen_at: string | null;
  last_feed_at: string | null;
  last_water_at: string | null;
  last_pet_at: string | null;
  leave_requested_at: string | null;
  muted: boolean;
  /** per-user one-time doodle canvas unlock (migration 0050) - joined from profiles */
  doodle_unlocked?: boolean;
}

export interface InvitePreview {
  inviter_name: string;
  bixi_name: string;
  relationship_kind: string | null;
  day: number;
  expires_at: string;
}

export interface PairBundle {
  pairId: string;
  bixiName: string;
  bixiNameChangedAt: string | null;
  relationshipKind: string | null;
  hatchedAt: string | null;
  bloomedAt: string | null;
  state: ServerBixiState;
  members: (ServerMember & { display_name: string | null })[];
}

export async function getMyPairId(): Promise<string | null> {
  const sb = requireSupabase();
  const { data: auth, error: authErr } = await sb.auth.getUser();
  if (authErr) throw authErr; // transient (network/token) - caller must NOT treat as "no pair"
  const uid = auth.user?.id;
  if (!uid) return null; // authoritatively signed out
  const { data, error } = await sb
    .from('pair_members')
    .select('pair_id')
    .eq('profile_id', uid)
    .maybeSingle();
  if (error) throw error; // transient DB error - not the same as "no pair"
  return data?.pair_id ?? null; // authoritatively: this user has no pair
}

export async function getPairBundle(pairId: string): Promise<PairBundle | null> {
  const sb = requireSupabase();
  const [{ data: pair }, { data: state }, { data: members }] = await Promise.all([
    sb.from('pairs').select('*').eq('id', pairId).single(),
    sb.from('bixi_state').select('*').eq('pair_id', pairId).single(),
    sb
      .from('pair_members')
      .select('pair_id, profile_id, role, bond, last_daily_at, last_seen_at, last_feed_at, last_water_at, last_pet_at, leave_requested_at, muted, profiles(display_name, doodle_unlocked)')
      .eq('pair_id', pairId),
  ]);
  if (!pair || !state) return null;
  return {
    pairId,
    bixiName: pair.bixi_name,
    bixiNameChangedAt: pair.bixi_name_changed_at ?? null,
    relationshipKind: pair.relationship_kind,
    hatchedAt: pair.hatched_at,
    bloomedAt: pair.bloomed_at,
    state: state as ServerBixiState,
    members: (members ?? []).map((m: any) => ({
      ...m,
      display_name: m.profiles?.display_name ?? null,
      doodle_unlocked: !!m.profiles?.doodle_unlocked,
    })),
  };
}

export async function createBixi(
  name: string,
  kind: string | null,
  paired: boolean
): Promise<string> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('create_bixi', {
    p_name: name,
    p_kind: kind,
    p_paired: paired,
  });
  if (error) throw error;
  return data as string;
}

export async function createInvite(
  pairId: string
): Promise<{ token: string; code: string; expires_at: string }> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('create_invite', { p_pair: pairId });
  if (error) throw error;
  return data as { token: string; code: string; expires_at: string };
}

export async function claimInvite(token: string): Promise<string> {
  const sb = requireSupabase();
  // join_other handles both the fresh-joiner case AND switching from your own
  // solo Bixi to someone else's (releases the solo one first).
  const { data, error } = await sb.rpc('join_other', { p_token: token });
  if (error) throw error;
  return data as string;
}

/** resolve a code/token to the real inviter + Bixi (no claim). */
export async function invitePreview(token: string): Promise<InvitePreview> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('invite_preview', { p_token: token });
  if (error) throw error;
  return data as InvitePreview;
}

/** server-side decay/dormancy/streak sweep for my pair (safe to call on app open). */
export async function recomputePair(pairId: string): Promise<void> {
  const sb = requireSupabase();
  await sb.rpc('recompute_pair', { p_pair: pairId });
}

/** "both here now" live moment - server enforces once per 20h. */
export async function bothHere(pairId: string): Promise<ServerBixiState> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('both_here', { p_pair: pairId });
  if (error) throw error;
  return data as ServerBixiState;
}

/** 24h cooling-off leave. Returns the ISO time the leave becomes final. */
export async function requestLeave(pairId: string): Promise<string> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('request_leave', { p_pair: pairId });
  if (error) throw error;
  return data as string;
}

export async function undoLeave(pairId: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.rpc('undo_leave', { p_pair: pairId });
  if (error) throw error;
}

/** immediate safety mute of the partner (independent of the leave timer). */
export async function setPartnerMute(pairId: string, muted: boolean): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.rpc('set_partner_mute', { p_pair: pairId, p_muted: muted });
  if (error) throw error;
}

export async function applyCare(
  pairId: string,
  kind: string,
  isDaily: boolean,
  clientActionId: string,
  note?: string
): Promise<ServerBixiState> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('apply_care', {
    p_pair: pairId,
    p_kind: kind,
    p_is_daily: isDaily,
    p_client_action_id: clientActionId,
    p_note: note ?? null,
  });
  if (error) throw error;
  return data as ServerBixiState;
}

export interface RecentCareEvent {
  kind: string;
  isDaily: boolean;
  at: number;
}

export async function fetchRecentCare(
  pairId: string,
  profileId: string,
  limit = 4
): Promise<RecentCareEvent[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('care_events')
    .select('kind, is_daily, created_at')
    .eq('pair_id', pairId)
    .eq('profile_id', profileId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []).map((r: any) => ({
    kind: r.kind,
    isDaily: !!r.is_daily,
    at: new Date(r.created_at).getTime(),
  }));
}

export interface WeeklyCareSchedule {
  weekStart: number;         // epoch ms when the current week began
  nextRotationAt: number;    // epoch ms when the next reshuffle fires
  careWeekSeq: number;       // monotonically increasing per rotation
  assignments: Record<string, string | null>; // kind → profile_id (or null for shared)
}

/** Ensure this pair has a fresh weekly schedule, rotating it if a week has
 *  elapsed. Always returns the current week's state — safe to call on every
 *  app open. Server-side deterministic shuffle seeded by (pair_id, seq). */
export async function weeklyCareSchedule(pairId: string): Promise<WeeklyCareSchedule | null> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('weekly_care_schedule', { p_pair: pairId });
  if (error) throw error;
  if (!data) return null;
  return {
    weekStart: new Date((data as any).week_start).getTime(),
    nextRotationAt: new Date((data as any).next_rotation_at).getTime(),
    careWeekSeq: Number((data as any).care_week_seq ?? 0),
    assignments: (data as any).assignments ?? {},
  };
}

export async function revive(pairId: string): Promise<ServerBixiState> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('revive', { p_pair: pairId });
  if (error) throw error;
  return data as ServerBixiState;
}

/** dev/admin-only: patch shared pair state on the server (drives realtime → both parents). */
export interface DevPatch {
  feed?: number;
  water?: number;
  bond?: number;
  streak?: number;
  growth?: string;
  dormant?: boolean;
  daily?: 'done' | 'undone';
  clearCooldowns?: boolean;
  advanceMs?: number;
}
export async function devSetState(pairId: string, p: DevPatch): Promise<ServerBixiState> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('dev_set_state', {
    p_pair: pairId,
    p_feed: p.feed ?? null,
    p_water: p.water ?? null,
    p_bond: p.bond ?? null,
    p_streak: p.streak ?? null,
    p_growth: p.growth ?? null,
    p_dormant: p.dormant ?? null,
    p_daily: p.daily ?? null,
    p_clear_cooldowns: p.clearCooldowns ?? null,
    p_advance_ms: p.advanceMs ?? null,
  });
  if (error) throw error;
  return data as ServerBixiState;
}

export async function leavePair(pairId: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.rpc('leave_pair', { p_pair: pairId });
  if (error) throw error;
}

export async function setPushToken(token: string): Promise<void> {
  const sb = requireSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return;
  await sb.from('profiles').update({ push_token: token }).eq('id', auth.user.id);
}

export async function fetchJournal(pairId: string) {
  const sb = requireSupabase();
  const [{ data: events }, { data: miles }] = await Promise.all([
    sb.from('care_events').select('*').eq('pair_id', pairId).order('created_at', { ascending: false }).limit(100),
    sb.from('milestones').select('*').eq('pair_id', pairId).order('created_at', { ascending: false }).limit(50),
  ]);
  return { events: events ?? [], milestones: miles ?? [] };
}

/** live updates for the pair's Bixi state + presence */
/* ── sticky notes (experimental) ── */
export interface Note {
  id: string;
  author_id: string;
  body: string;
  color: string | null;
  created_at: string;
}
export async function fetchNotes(pairId: string): Promise<Note[]> {
  const sb = requireSupabase();
  // hidden_at is set the instant a report lands (migration 0049) — filter
  // server-side so BOTH keepers stop seeing a flagged note immediately.
  const { data, error } = await sb
    .from('notes')
    .select('id,author_id,body,color,created_at')
    .eq('pair_id', pairId)
    .is('hidden_at', null)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as Note[];
}

/** File a report against a note. Server-side (migration 0049): records the
 * report, auto-hides the note, blocks self-reports and re-reports. */
export async function reportNoteRpc(noteId: string, reason: string | null): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.rpc('report_note', { p_note_id: noteId, p_reason: reason });
  if (error) throw error;
}

/* ── admin: note reports ── */
export interface ReportRow {
  report_id: string;
  note_id: string;
  note_body: string;
  note_created_at: string;
  note_hidden_at: string | null;
  author_id: string;
  author_name: string | null;
  reporter_id: string;
  reporter_name: string | null;
  reason: string | null;
  reported_at: string;
  pair_id: string;
  bixi_name: string | null;
}
export async function adminListReports(): Promise<ReportRow[]> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('admin_list_reports');
  if (error) throw error;
  return (data ?? []) as ReportRow[];
}
export async function adminDeleteNote(noteId: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.rpc('admin_delete_note', { p_note_id: noteId });
  if (error) throw error;
}
export async function adminDismissReport(reportId: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.rpc('admin_dismiss_report', { p_report_id: reportId });
  if (error) throw error;
}
/** rename the shared Bixi (server enforces once / 30 days). Throws 'rename_too_soon'. */
export async function setBixiName(pairId: string, name: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.rpc('set_bixi_name', { p_pair: pairId, p_name: name });
  if (error) throw error;
}

/** switch the shared Bixi skin (Wardrobe). Server checks the 10-day-streak unlock
 * for 'upgraded'. Throws 'style_locked' if not yet earned.
 * @deprecated by the freemium pivot (migration 0050). Use `equipSkin` instead. */
export async function setBixiStyle(pairId: string, style: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.rpc('set_bixi_style', { p_pair: pairId, p_style: style });
  if (error) throw error;
}

// ── Freemium skins (migration 0050) ──────────────────────────────────────────
export interface SkinRpcResult {
  ok: boolean;
  already_owned?: boolean;
  error?: 'not_enough_coins';
  coins: number;
  price?: number;
  owned_skins: string[];
  equipped_skin: string;
}

/** Buy a skin with coins. Server holds the price map (no client spoofing).
 *  Idempotent when already owned — just equips, no charge. */
export async function buySkin(pairId: string, key: string): Promise<SkinRpcResult> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('buy_skin', { p_pair_id: pairId, p_key: key });
  if (error) throw error;
  return data as SkinRpcResult;
}

/** Equip an already-owned skin ('original' is always allowed). */
export async function equipSkin(pairId: string, key: string): Promise<SkinRpcResult> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('equip_skin', { p_pair_id: pairId, p_key: key });
  if (error) throw error;
  return data as SkinRpcResult;
}

// ── Care assignments + swap (chore-splitting mechanic) ────────────────────────
export type CareKind = 'water' | 'feed' | 'pet' | 'shower' | 'books' | 'stretch' | 'scroll' | 'sun';
export interface CareAssignments {
  [kind: string]: string | null; // profile_id owner, or null if shared (only 'pet')
}
export interface SwapRequest {
  id: string;
  offered_kind: CareKind;
  wanted_kind: CareKind;
  created_at: string;
  expires_at: string;
  from_profile?: string; // present on incoming
  to_profile?: string;   // present on outgoing
}
export interface CareState {
  assignments: CareAssignments;
  outgoing: SwapRequest | null; // MY pending outgoing request (max 1)
  incoming: SwapRequest | null; // partner's pending request TO me (max 1)
}

export async function getCareState(pairId: string): Promise<CareState> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('get_care_state', { p_pair: pairId });
  if (error) throw error;
  const d = (data ?? {}) as { assignments?: CareAssignments; outgoing?: SwapRequest | null; incoming?: SwapRequest | null };
  return {
    assignments: d.assignments ?? {},
    outgoing: d.outgoing ?? null,
    incoming: d.incoming ?? null,
  };
}

/** Create or edit MY pending swap request. Throws:
 *  pet_shared_not_swappable | same_kind | you_do_not_own_offered
 *  | partner_does_not_own_wanted | already_swapped_today */
export async function requestOrEditSwap(pairId: string, offered: CareKind, wanted: CareKind): Promise<string> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('request_or_edit_swap', {
    p_pair: pairId, p_offered: offered, p_wanted: wanted,
  });
  if (error) throw error;
  return data as string;
}

export async function respondSwap(requestId: string, accept: boolean): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.rpc('respond_swap', { p_request: requestId, p_accept: accept });
  if (error) throw error;
}

export async function cancelSwap(requestId: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.rpc('cancel_swap', { p_request: requestId });
  if (error) throw error;
}

export type GiftKind = 'hug' | 'flower' | 'bouquet';
export interface GiftResult { ok: boolean; charged: 'free' | 'coins'; coins: number }
export interface GiftState { coins: number; free_used: GiftKind[]; pending: GiftKind[]; sent_pending: boolean; sent_pending_kinds: GiftKind[] }

/** send a gift (hug|flower) to the co-parent. Server enforces the 10-day unlock,
 * one-free-ever per user, then 5 shared coins, atomically.
 * Throws gift_locked | no_partner | insufficient_coins. */
export async function sendGift(pairId: string, kind: GiftKind): Promise<GiftResult> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('send_gift', { p_pair: pairId, p_kind: kind });
  if (error) throw error;
  return data as GiftResult;
}

/** mark my pending incoming gifts as delivered (after they play). */
export async function markGiftsDelivered(pairId: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.rpc('mark_gifts_delivered', { p_pair: pairId });
  if (error) throw error;
}

/** shared coin wallet + which gift kinds I've used my free on + pending incoming. */
export async function giftState(pairId: string): Promise<GiftState> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('gift_state', { p_pair: pairId });
  if (error) throw error;
  return data as GiftState;
}

export async function addNote(pairId: string, body: string, color: string): Promise<void> {
  const sb = requireSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) throw new Error('not signed in');
  const { error } = await sb.from('notes').insert({ pair_id: pairId, author_id: auth.user.id, body, color });
  if (error) throw error;
}
export async function deleteNote(id: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from('notes').delete().eq('id', id);
  if (error) throw error;
}
let _noteChannelSeq = 0;
export function subscribeToNotes(pairId: string, onChange: () => void): RealtimeChannel {
  const sb = requireSupabase();
  // unique topic per subscriber - Home and the panel both watch notes, and two
  // channels with the same name collide ("cannot add postgres_changes callback
  // after subscribe()").
  return sb
    .channel(`notes:${pairId}:${++_noteChannelSeq}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notes', filter: `pair_id=eq.${pairId}` }, onChange)
    .subscribe();
}

let _pairChannelSeq = 0;
export function subscribeToPair(pairId: string, onChange: () => void): RealtimeChannel {
  const sb = requireSupabase();
  // unique topic per subscriber (Home sync + Journal both watch the pair) so
  // two channels never collide on the same name.
  return sb
    .channel(`pair:${pairId}:${++_pairChannelSeq}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bixi_state', filter: `pair_id=eq.${pairId}` }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'pair_members', filter: `pair_id=eq.${pairId}` }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'hugs', filter: `pair_id=eq.${pairId}` }, onChange)
    // care assignments + swap requests: mirror any change so the rail greys/ungreys
    // instantly on both phones and swap banners appear/dismiss without a manual pull.
    .on('postgres_changes', { event: '*', schema: 'public', table: 'care_assignments', filter: `pair_id=eq.${pairId}` }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'care_swap_requests', filter: `pair_id=eq.${pairId}` }, onChange)
    .subscribe();
}

/**
 * Ephemeral reaction relay - one parent triggers a ritual / care / "both here"
 * clip and the OTHER parent's Bixi plays it too. Uses Realtime broadcast (no DB
 * write, no hydrate), so it's instant and can't loop back on the sender
 * (`self: false`). Payload is just a cue key; each phone maps it to its own
 * mood-appropriate clip.
 */
export interface ReactionCue {
  key: string;
}
export function reactionChannel(
  pairId: string,
  onCue: (cue: ReactionCue) => void
): { channel: RealtimeChannel; send: (key: string) => void } {
  const sb = requireSupabase();
  const ch = sb.channel(`react:${pairId}`, { config: { broadcast: { self: false } } });
  ch.on('broadcast', { event: 'cue' }, (msg) => {
    const c = (msg?.payload ?? null) as ReactionCue | null;
    if (c && typeof c.key === 'string') onCue({ key: c.key });
  }).subscribe();
  return {
    channel: ch,
    send: (key: string) => {
      void ch.send({ type: 'broadcast', event: 'cue', payload: { key } });
    },
  };
}

/** presence channel for the "both here now" moment - reports how many keepers are live. */
export function presenceForPair(
  pairId: string,
  uid: string,
  onCount: (n: number) => void
): RealtimeChannel {
  const sb = requireSupabase();
  const ch = sb.channel(`online:${pairId}`, { config: { presence: { key: uid } } });
  ch.on('presence', { event: 'sync' }, () => {
    onCount(Object.keys(ch.presenceState()).length);
  }).subscribe((status) => {
    if (status === 'SUBSCRIBED') void ch.track({ at: Date.now() });
  });
  return ch;
}

// ---------------------------------------------------------------------------
// Doodles (send-and-forget drawings between coparents).
// Feature unlocks per user for 200 coins from the shared wallet, one-time.
// Sender draws → sends → recipient sees once → dismisses → row is deleted.
// See migration 0050_doodles for schema + RPC definitions.
// ---------------------------------------------------------------------------

export type DoodleStrokes = { paths: { d: string; color: string; width: number }[] };
export type PendingDoodle = { id: string; from_id: string; strokes: DoodleStrokes; created_at: string };

export async function unlockDoodle(pairId: string): Promise<{ ok: boolean; coins: number | null; error: string | null }> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('unlock_doodle', { p_pair_id: pairId });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return { ok: !!row?.unlocked, coins: row?.coins ?? null, error: row?.error ?? null };
}

export async function sendDoodle(pairId: string, strokes: DoodleStrokes): Promise<{ id: string | null; error: string | null }> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('send_doodle', { p_pair_id: pairId, p_strokes: strokes });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return { id: row?.id ?? null, error: row?.error ?? null };
}

export async function fetchPendingDoodles(pairId: string): Promise<PendingDoodle[]> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('fetch_pending_doodles', { p_pair_id: pairId });
  if (error) throw error;
  return (data ?? []) as PendingDoodle[];
}

export async function markDoodleSeen(doodleId: string): Promise<boolean> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('mark_doodle_seen', { p_doodle_id: doodleId });
  if (error) throw error;
  return !!data;
}

// ---------------------------------------------------------------------------
// Shared home doodle canvas (migration 0050_pair_doodles). Both coparents draw
// on ONE canvas: strokes + stickers are jsonb blobs on `pair_doodles`, realtime
// broadcasts every change, "clear" wipes both sides.
// ---------------------------------------------------------------------------

export type PairDoodleRow = {
  paths: unknown;
  stickers: unknown;
  updated_by: string | null;
  updated_at: string | null;
};

export async function getPairDoodle(): Promise<PairDoodleRow | null> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('get_pair_doodle_v1');
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return (row as PairDoodleRow | undefined) ?? null;
}

export async function upsertPairDoodle(paths: unknown, stickers: unknown): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.rpc('upsert_pair_doodle_v1', {
    p_paths: paths ?? [],
    p_stickers: stickers ?? [],
  });
  if (error) throw error;
}

export async function clearPairDoodle(): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.rpc('clear_pair_doodle_v1');
  if (error) throw error;
}

let _doodleChannelSeq = 0;
export function subscribeToPairDoodle(
  pairId: string,
  onChange: (row: PairDoodleRow) => void
): RealtimeChannel {
  const sb = requireSupabase();
  return sb
    .channel(`doodle:${pairId}:${++_doodleChannelSeq}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'pair_doodles', filter: `pair_id=eq.${pairId}` },
      (payload) => {
        const row = (payload.new as PairDoodleRow | null) ?? (payload.old as PairDoodleRow | null);
        if (row) onChange(row);
      }
    )
    .subscribe();
}
