-- Recipient reads the notif on their own phone, so "you" reads more naturally
-- than seeing their own name in third person ("Waleed sent Waleeda...").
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
  select coalesce(nullif(trim(display_name),''),'your person') into v_sender from profiles where id = new.from_profile;
  select coalesce(bixi_name,'Bixi') into v_bixi from pairs where id = new.pair_id;

  v_variants := array[
    v_sender || ' sent you a gift 🎁',
    v_sender || ' just sent you a gift 🎁',
    v_sender || ' sent you a little something 🎁'
  ];
  v_body := v_variants[1 + (extract(epoch from now())::int % array_length(v_variants, 1))];

  perform send_push(array[new.to_profile], v_bixi, v_body, jsonb_build_object('type','gift_received','kind', new.kind));
  return new;
end;
$$;
