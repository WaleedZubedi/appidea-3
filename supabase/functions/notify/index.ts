// Bixi notification dispatcher (15-min cron). Two nudges. No numbers, no quiet hours.
//  1) Away: "{bixi} misses you" — away >7h since last CARE action, <=1/20h. via away_nudge_targets
//  2) Co-parent invite for SOLO users — every 3 days. via coparent_nudge_targets
//
// NOTE (2026-08-24): a 3rd nudge "care_ready" was built + deployed briefly,
// then pulled per Waleed request ("don't annoy people"). The DB pieces
// (care_ready_targets RPC, last_care_ready_nudge_at column, CARE_READY copy
// in migration 0048) are LEFT IN PLACE and inert. To re-enable, add back the
// call to `care_ready_targets` and the CARE_READY copy list. See UPDATES.md
// "Before next build" section.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const EXPO_PUSH = 'https://exp.host/--/api/v2/push/send';
const CRON_SECRET = '8c5f44b3eaeb67e270fc3dc8df00698952d54a629e2f8fd3';

interface Row { profile_id: string; push_token: string | null; bixi_name: string | null; }

// AWAY — {bixi} misses you. cute, number-free, gentle pull to come back. NEVER names hours. NO emojis (production copy).
const AWAY = [
  '{name} misses you. come say hi?',
  '{name} is waiting by the door for you.',
  '{name} keeps peeking out the window, hoping it’s you.',
  '{name} saved you the sunny spot. come sit with him?',
  '{name} misses you. he’s been humming your favorite song.',
  '{name} curled up by the door to wait for you.',
  '{name} misses your voice. pop in and say hi?',
  '{name} left a little space right next to him, just for you.',
  '{name} looks up every time the door creaks. come home?',
  '{name} misses you. a tiny hello would make his whole day.',
  '{name} was daydreaming about you again.',
  '{name} keeps glancing at the door, hoping you’ll walk in.',
  '{name} has been thinking about you all day.',
  '{name} is quietly hoping you’ll swing by.',
  '{name} tucked away a little thought of you, just in case you forgot he’s here.',
  '{name} has been extra quiet without you around.',
  '{name} was just about to nap, but he’s holding out for you first.',
  '{name} keeps one eye on the door, just for you.',
];
// gentle co-parent invite (solo users). NO emojis.
const COPARENT = [
  '{name} loves you, and he blooms brightest with two. invite your person?',
  'psst - {name} would love a second person to grow with. add a co-parent?',
  '{name} is even happier when he’s raised together. want to invite someone?',
  '{name} has room for one more heart. invite your person to raise him with you?',
  '{name} would grow so much faster with two people loving him.',
  'raising {name} alone? he’d love a partner in this.',
];

function pick(arr: string[], seed: string, name: string): string {
  const day = new Date().getUTCDate();
  const i = (seed.charCodeAt(0) + (seed.charCodeAt(1) || 0) + day) % arr.length;
  return arr[i].replace(/\{name\}/g, name);
}

async function push(messages: Array<Record<string, unknown>>): Promise<number> {
  let sent = 0;
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100);
    const res = await fetch(EXPO_PUSH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(chunk),
    });
    if (res.ok) sent += chunk.length;
  }
  return sent;
}

Deno.serve(async (req) => {
  if (req.headers.get('x-bixi-cron') !== CRON_SECRET) {
    return new Response(JSON.stringify({ error: 'forbidden' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
  }
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  // 1) away — {bixi} misses you
  const { data: away, error: e1 } = await supabase.rpc('away_nudge_targets');
  if (e1) return new Response(JSON.stringify({ error: e1.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  const awayMsgs = ((away ?? []) as Row[])
    .filter((t) => typeof t.push_token === 'string' && t.push_token.startsWith('ExponentPushToken'))
    .map((t) => { const name = t.bixi_name ?? 'Bixi'; return { to: t.push_token, sound: 'default', title: name, body: pick(AWAY, t.profile_id, name), data: { type: 'away_nudge' } }; });

  // 2) co-parent invite (solo)
  const { data: solo, error: e2 } = await supabase.rpc('coparent_nudge_targets');
  if (e2) return new Response(JSON.stringify({ error: e2.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  const soloMsgs = ((solo ?? []) as Row[])
    .filter((s) => typeof s.push_token === 'string' && s.push_token.startsWith('ExponentPushToken'))
    .map((s) => { const name = s.bixi_name ?? 'Bixi'; return { to: s.push_token, sound: 'default', title: name, body: pick(COPARENT, s.profile_id, name), data: { type: 'coparent_nudge' } }; });

  const awaySent = await push(awayMsgs);
  const coparentSent = await push(soloMsgs);

  return new Response(JSON.stringify({ away: awayMsgs.length, away_sent: awaySent, coparent: soloMsgs.length, coparent_sent: coparentSent }), { headers: { 'Content-Type': 'application/json' } });
});
