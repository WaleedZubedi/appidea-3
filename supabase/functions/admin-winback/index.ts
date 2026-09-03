// One-shot win-back blast to lapsed-but-reachable users. Guarded by the shared
// cron secret. Calls winback_targets() (which claims + logs), then sends a strong
// "misses + needs you" push. Number-free, same airtight rule as the rest.
// Invoke once: net.http_post to /functions/v1/admin-winback with the x-bixi-cron header.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const EXPO_PUSH = 'https://exp.host/--/api/v2/push/send';
const CRON_SECRET = '8c5f44b3eaeb67e270fc3dc8df00698952d54a629e2f8fd3';

interface Row { profile_id: string; push_token: string | null; bixi_name: string | null; }

// NO emojis (production copy).
const WINBACK = [
  '{name} misses you so much. he keeps waiting by the door - come home?',
  '{name} needs you. it got so quiet without you... come back?',
  '{name} hasn’t been the same without you. come see him?',
  '{name} keeps checking the door for you. he really misses you - come home?',
  '{name} left your spot warm. he misses you and needs you - come back?',
  '{name} has been daydreaming about the day you come back.',
  '{name} kept a little corner just the way you left it. come see him?',
  '{name} still remembers exactly how you like to say hello.',
];

function pick(seed: string, name: string): string {
  const day = new Date().getUTCDate();
  const i = (seed.charCodeAt(0) + (seed.charCodeAt(1) || 0) + day) % WINBACK.length;
  return WINBACK[i].replace(/\{name\}/g, name);
}

Deno.serve(async (req) => {
  if (req.headers.get('x-bixi-cron') !== CRON_SECRET) {
    return new Response(JSON.stringify({ error: 'forbidden' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
  }
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  const { data, error } = await supabase.rpc('winback_targets');
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });

  const messages = ((data ?? []) as Row[])
    .filter((t) => typeof t.push_token === 'string' && t.push_token.startsWith('ExponentPushToken'))
    .map((t) => { const name = t.bixi_name ?? 'Bixi'; return { to: t.push_token, sound: 'default', title: name, body: pick(t.profile_id, name), data: { type: 'winback' } }; });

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

  return new Response(JSON.stringify({ targets: messages.length, sent }), { headers: { 'Content-Type': 'application/json' } });
});
