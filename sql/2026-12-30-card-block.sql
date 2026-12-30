-- JokerBank: CVV и блокировка карты, 30.12.2026.
alter table public.cards
  add column if not exists blocked boolean not null default false,
  add column if not exists cvv text not null default lpad(floor(random() * 1000)::int::text, 3, '0');
grant select (blocked, cvv) on public.cards to authenticated;

-- С заблокированной карты нельзя списать ничего и никакой функцией. Зачисления проходят.
create or replace function public._cards_block_guard()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if old.blocked and (new.balance < old.balance or new.cashback_balance < old.cashback_balance) then
    raise exception 'card_blocked';
  end if;
  return new;
end $$;
revoke execute on function public._cards_block_guard() from public, anon, authenticated;
drop trigger if exists cards_block_guard on public.cards;
create trigger cards_block_guard before update on public.cards
  for each row execute function public._cards_block_guard();

-- Заблокировать можно сразу, разблокировать только с PIN.
create or replace function public.card_set_blocked(p_card uuid, p_blocked boolean, p_pin text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_me text := me(); err text;
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  perform 1 from cards where id = p_card and owner_discord_id = v_me for update;
  if not found then raise exception 'card_not_found'; end if;
  if p_blocked is not true then
    err := _pin_ok(p_card, p_pin);
    if err is not null then return jsonb_build_object('ok',false,'error',err); end if;
  end if;
  update cards set blocked = coalesce(p_blocked, false) where id = p_card;
  return jsonb_build_object('ok',true,'blocked',coalesce(p_blocked, false));
end $$;
revoke execute on function public.card_set_blocked(uuid, boolean, text) from public, anon;
grant execute on function public.card_set_blocked(uuid, boolean, text) to authenticated;
