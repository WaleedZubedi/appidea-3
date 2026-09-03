-- ============================================================================
-- Gifts (hug/flower) never pushed to the recipient - send_gift() only inserted
-- into `hugs`; delivery relied entirely on a realtime subscription that only
-- fires while the recipient's app is open. Fixes the "sender sees it, receiver
-- doesn't" gap by firing a real push the instant a gift row is inserted.
-- No emojis (production copy), matches the airtight rules used elsewhere.
-- ============================================================================
create or replace function public.notify_gift_recipient()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token text;
  v_bixi_name text;
  v_from_name text;
  v_variants text[];
  v_body text;
begin
  select push_token into v_token from profiles where id = new.to_profile;
  if v_token is null or v_token not like 'ExponentPushToken%' then
    return new;
  end if;

  select bixi_name into v_bixi_name from pairs where id = new.pair_id;
  select display_name into v_from_name from profiles where id = new.from_profile;
  v_bixi_name := coalesce(v_bixi_name, 'Bixi');
  v_from_name := coalesce(v_from_name, 'Your person');

  if new.kind = 'flower' then
    v_variants := array[
      v_from_name || ' sent ' || v_bixi_name || ' a flower. open the app to see it bloom.',
      v_from_name || ' left a flower for ' || v_bixi_name || '. come take a look.',
      'a flower just arrived from ' || v_from_name || '. ' || v_bixi_name || ' can''t wait for you to see it.'
    ];
  else
    v_variants := array[
      v_from_name || ' sent ' || v_bixi_name || ' a hug.',
      v_from_name || ' sent a hug your way. open the app to feel it.',
      'a hug just arrived from ' || v_from_name || '.'
    ];
  end if;

  v_body := v_variants[1 + (extract(epoch from now())::int % array_length(v_variants, 1))];

  perform net.http_post(
    url     := 'https://exp.host/--/api/v2/push/send',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
    body    := jsonb_build_object(
      'to', v_token,
      'sound', 'default',
      'title', v_bixi_name,
      'body', v_body,
      'data', jsonb_build_object('type', 'gift_received', 'kind', new.kind)
    )
  );

  insert into notif_log(profile_id, type) values (new.to_profile, 'gift_' || new.kind);

  return new;
end;
$$;
revoke execute on function public.notify_gift_recipient() from anon, authenticated, public;

drop trigger if exists trg_notify_gift on public.hugs;
create trigger trg_notify_gift
after insert on public.hugs
for each row execute function public.notify_gift_recipient();
