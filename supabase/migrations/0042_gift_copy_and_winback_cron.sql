-- Gift push copy: unified for hug/flower - reads more like a personal message
-- ("Waleed sent Waleeda a gift 🎁"). Gift emoji is intentional here (product
-- decision on this notif type only; other pushes stay emoji-free).
create or replace function public.on_hug_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sender text;
  v_recipient text;
  v_bixi text;
  v_variants text[];
  v_body text;
begin
  select coalesce(nullif(trim(display_name),''),'your person') into v_sender    from profiles where id = new.from_profile;
  select coalesce(nullif(trim(display_name),''),'you')          into v_recipient from profiles where id = new.to_profile;
  select coalesce(bixi_name,'Bixi') into v_bixi from pairs where id = new.pair_id;

  v_variants := array[
    v_sender || ' sent ' || v_recipient || ' a gift 🎁',
    v_sender || ' just sent ' || v_recipient || ' a gift 🎁',
    v_sender || ' sent ' || v_recipient || ' a little something 🎁'
  ];
  v_body := v_variants[1 + (extract(epoch from now())::int % array_length(v_variants, 1))];

  perform send_push(array[new.to_profile], v_bixi, v_body, jsonb_build_object('type','gift_received','kind', new.kind));
  return new;
end;
$$;

-- Winback cron: every 3 days at 18:00 UTC. Safe to re-apply (unschedules first).
do $$
begin
  if exists (select 1 from cron.job where jobname = 'bixi-winback') then
    perform cron.unschedule('bixi-winback');
  end if;
end $$;

select cron.schedule(
  'bixi-winback',
  '0 18 */3 * *',
  $c$
  select net.http_post(
    url     := 'https://mvyktmxkhwigrrftsbpn.supabase.co/functions/v1/admin-winback',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-bixi-cron', '8c5f44b3eaeb67e270fc3dc8df00698952d54a629e2f8fd3'
    ),
    body    := '{}'::jsonb
  );
  $c$
);
