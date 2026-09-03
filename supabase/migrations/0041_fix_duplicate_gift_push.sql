-- Undo 0040's separate trigger: on_hug_insert() already existed live (not in any
-- migration file) and already pushed on gift insert via send_push(). Adding a
-- second trigger caused a duplicate push per gift. Fix in place instead: patch
-- the original to drop the emoji and distinguish hug/flower, remove the dupe.
create or replace function public.on_hug_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sender text;
  v_bixi text;
  v_variants text[];
  v_body text;
begin
  select coalesce(nullif(trim(display_name),''),'Your person') into v_sender from profiles where id = new.from_profile;
  select coalesce(bixi_name,'Bixi') into v_bixi from pairs where id = new.pair_id;

  if new.kind = 'flower' then
    v_variants := array[
      v_sender || ' sent ' || v_bixi || ' a flower. open the app to see it bloom.',
      v_sender || ' left a flower for ' || v_bixi || '. come take a look.',
      'a flower just arrived from ' || v_sender || '. ' || v_bixi || ' can''t wait for you to see it.'
    ];
  else
    v_variants := array[
      v_sender || ' sent ' || v_bixi || ' a hug.',
      v_sender || ' sent a hug your way. open the app to feel it.',
      'a hug just arrived from ' || v_sender || '.'
    ];
  end if;

  v_body := v_variants[1 + (extract(epoch from now())::int % array_length(v_variants, 1))];

  perform send_push(array[new.to_profile], v_bixi, v_body, jsonb_build_object('type', 'gift_received', 'kind', new.kind));
  return new;
end;
$$;

drop trigger if exists trg_notify_gift on public.hugs;
drop function if exists public.notify_gift_recipient();
