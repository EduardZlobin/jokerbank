-- JokerBank: узоры на картах, 30.12.2026. Применять ДО выкладки сайта: новая версия читает cards.pattern.
-- Купленный узор подходит ко всем своим картам. Цена 0: доступен всем.
create table if not exists public.card_patterns (
  id text primary key,
  name text not null,
  price_usd numeric not null check (price_usd >= 0),
  sort int not null,
  active boolean not null default true
);
insert into public.card_patterns(id, name, price_usd, sort) values
  ('stripes', 'Полосы', 0, 0), ('none', 'Без узора', 0, 1), ('waves', 'Волны', 100, 2), ('rhombs', 'Ромбики', 100, 3),
  ('dots', 'Точки', 100, 4), ('zigzag', 'Зигзаг', 100, 5), ('grid', 'Клетка', 100, 6), ('honey', 'Соты', 150, 7), ('suits', 'Масти', 200, 8)
on conflict (id) do nothing;
create table if not exists public.user_patterns (
  discord_id text not null references public.profiles(discord_id) on delete cascade,
  pattern_id text not null references public.card_patterns(id),
  bought_at timestamptz not null default now(),
  primary key (discord_id, pattern_id)
);
create index if not exists user_patterns_pattern_idx on public.user_patterns(pattern_id);
alter table public.card_patterns enable row level security;
alter table public.user_patterns enable row level security;
revoke all on public.card_patterns, public.user_patterns from anon, authenticated;
grant select on public.card_patterns, public.user_patterns to authenticated;
drop policy if exists p_card_patterns on public.card_patterns;
create policy p_card_patterns on public.card_patterns for select to authenticated using (true);
drop policy if exists p_user_patterns on public.user_patterns;
create policy p_user_patterns on public.user_patterns for select to authenticated using (discord_id = (select me()));

alter table public.cards add column if not exists pattern text not null default 'stripes' references public.card_patterns(id);
grant select (pattern) on public.cards to authenticated;

create or replace function public.card_set_pattern(p_card uuid, p_pattern text, p_buy boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_me text := me(); c record; l record; q record; v_charged numeric := 0;
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  select * into c from cards where id = p_card and owner_discord_id = v_me for update;
  if not found then raise exception 'card_not_found'; end if;
  select * into l from card_patterns where id = p_pattern;
  if not found then return jsonb_build_object('ok',false,'error','pattern_not_found'); end if;
  if l.price_usd > 0 and not exists(select 1 from user_patterns where discord_id = v_me and pattern_id = l.id) then
    if not l.active then return jsonb_build_object('ok',false,'error','pattern_not_found'); end if;
    if p_buy is not true then return jsonb_build_object('ok',false,'error','pattern_not_owned'); end if;
    select * into q from _quote(c.currency, 'USD', l.price_usd);
    if c.balance < q.sent then return jsonb_build_object('ok',false,'error','insufficient_funds'); end if;
    -- одновременная покупка с другой карты: пресет уже есть, второй раз не платим
    insert into user_patterns(discord_id, pattern_id) values (v_me, l.id) on conflict do nothing;
    if found then
      v_charged := q.sent;
      update cards set balance = balance - q.sent where id = p_card;
      perform _receipt('card_purchase', c.name || ' ••' || right(c.number,4), 'JokerBank Shop', p_card, null, v_me, null,
        q.sent, c.currency, l.price_usd, 'USD', q.fee_pct, q.fee, q.rate, 'Покупка узора «' || l.name || '»', null);
    end if;
  end if;
  update cards set pattern = l.id where id = p_card;
  return jsonb_build_object('ok',true,'charged',v_charged,'currency',c.currency);
end $$;

revoke all on function public.card_set_pattern(uuid, text, boolean) from public, anon;
grant execute on function public.card_set_pattern(uuid, text, boolean) to authenticated;
