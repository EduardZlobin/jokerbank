-- JokerBank: уровни карт, инвентарь наклеек, улучшение алмаза и пресеты расположения, 30.12.2026.
-- Применять ДО выкладки сайта: новая версия сайта читает cards.layout и новые таблицы.
-- Пороги, цены и шансы лежат в таблицах, менять их можно без правки кода.

/* ---------- уровни карт ---------- */
create table if not exists public.card_levels (
  level text primary key,
  sort int not null unique,
  need_count int not null check (need_count >= 0),     -- операций за всё время карты
  need_usd numeric not null check (need_usd >= 0),     -- на какую сумму, в долларах
  price_usd numeric not null check (price_usd >= 0)
);
insert into public.card_levels(level, sort, need_count, need_usd, price_usd) values
  ('Basic', 0, 0, 0, 0), ('Bronze', 1, 20, 5000, 100), ('Silver', 2, 50, 15000, 250), ('Gold', 3, 120, 40000, 600)
on conflict (level) do nothing;
alter table public.card_levels enable row level security;
revoke all on public.card_levels from anon, authenticated;

-- Считаются оплаты, покупки и переводы другим людям. Переводы самому себе и плата за уровень не считаются.
-- Сумма пересчитывается в доллары по курсу того дня, поэтому прогресс не уменьшается.
create or replace function public._card_turnover(p_card uuid, out n int, out usd numeric)
language sql stable security definer set search_path to 'public' as $$
  select count(*)::int, coalesce(sum(r.sent_amount * case when r.sent_currency = 'USD' then 1 else
    (select h.value from rates_history h where h.code = r.sent_currency order by (h.day <= r.created_at::date) desc, abs(h.day - r.created_at::date) limit 1) /
    (select h.value from rates_history h where h.code = 'USD' order by (h.day <= r.created_at::date) desc, abs(h.day - r.created_at::date) limit 1)
  end), 0)
  from receipts r
  where r.sender_card_id = p_card
    and not (r.type = 'card_transfer' and r.recipient_discord_id is not distinct from r.sender_discord_id)
    and not (r.type = 'card_purchase' and r.description like 'Повышение уровня до %')
$$;

create or replace function public.card_level_info(p_card uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_me text := me(); v_level text; t record;
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  select level into v_level from cards where id = p_card and owner_discord_id = v_me;
  if not found then raise exception 'card_not_found'; end if;
  select * into t from _card_turnover(p_card);
  return jsonb_build_object('level', v_level, 'count', t.n, 'usd', trunc(t.usd, 2),
    'levels', (select jsonb_agg(to_jsonb(l) - 'sort' order by l.sort) from card_levels l));
end $$;

create or replace function public.card_level_up(p_card uuid)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_me text := me(); c cards%rowtype; l card_levels%rowtype; t record; q record;
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  select * into c from cards where id = p_card and owner_discord_id = v_me for update;
  if not found then raise exception 'card_not_found'; end if;
  -- у Platinum строки в card_levels нет, поэтому следующего уровня не найдётся
  select * into l from card_levels where sort > (select sort from card_levels where level = c.level) order by sort limit 1;
  if not found then return jsonb_build_object('ok',false,'error','max_level'); end if;
  select * into t from _card_turnover(p_card);
  if t.n < l.need_count or t.usd < l.need_usd then return jsonb_build_object('ok',false,'error','level_not_ready'); end if;
  select * into q from _quote(c.currency, 'USD', l.price_usd);
  if c.balance < q.sent then return jsonb_build_object('ok',false,'error','insufficient_funds'); end if;
  update cards set balance = balance - q.sent, level = l.level where id = p_card;
  perform _receipt('card_purchase', c.name || ' ••' || right(c.number,4), 'JokerBank Shop', p_card, null, v_me, null,
    q.sent, c.currency, l.price_usd, 'USD', q.fee_pct, q.fee, q.rate, 'Повышение уровня до ' || l.level, null);
  return jsonb_build_object('ok',true,'level',l.level,'charged',q.sent,'currency',c.currency);
end $$;

/* ---------- инвентарь наклеек ---------- */
create table if not exists public.user_stickers (
  discord_id text not null references public.profiles(discord_id) on delete cascade,
  sticker_id text not null references public.stickers(id),
  qty int not null check (qty > 0),
  primary key (discord_id, sticker_id)
);
create index if not exists user_stickers_sticker_idx on public.user_stickers(sticker_id);
alter table public.user_stickers enable row level security;
revoke all on public.user_stickers from anon, authenticated;
grant select on public.user_stickers to authenticated;
drop policy if exists p_user_stickers on public.user_stickers;
create policy p_user_stickers on public.user_stickers for select to authenticated using (discord_id = (select me()));

create or replace function public._sticker_add(p_user text, p_sticker text)
returns void language sql security definer set search_path to 'public' as $$
  insert into user_stickers(discord_id, sticker_id, qty) values (p_user, p_sticker, 1)
  on conflict (discord_id, sticker_id) do update set qty = user_stickers.qty + 1
$$;

-- Забирает одну штуку. false, если наклейки в инвентаре нет.
create or replace function public._sticker_take(p_user text, p_sticker text)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare v int;
begin
  select qty into v from user_stickers where discord_id = p_user and sticker_id = p_sticker for update;
  if not found then return false; end if;
  if v = 1 then delete from user_stickers where discord_id = p_user and sticker_id = p_sticker;
  else update user_stickers set qty = qty - 1 where discord_id = p_user and sticker_id = p_sticker; end if;
  return true;
end $$;

-- Купленная наклейка попадает в инвентарь, а не сразу на карту.
create or replace function public.shop_buy_sticker(p_card uuid, p_sticker text)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_me text := me(); c record; s record; q record;
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  select * into c from cards where id = p_card and owner_discord_id = v_me for update;
  if not found then raise exception 'card_not_found'; end if;
  select * into s from stickers where id = p_sticker and active;
  if not found then return jsonb_build_object('ok',false,'error','sticker_not_found'); end if;
  select * into q from _quote(c.currency, 'USD', s.price_usd);
  if c.balance < q.sent then return jsonb_build_object('ok',false,'error','insufficient_funds'); end if;
  update cards set balance = balance - q.sent where id = p_card;
  perform _sticker_add(v_me, s.id);
  perform _receipt('card_purchase', c.name || ' ••' || right(c.number,4), 'JokerBank Shop', p_card, null, v_me, null,
    q.sent, c.currency, s.price_usd, 'USD', q.fee_pct, q.fee, q.rate, 'Покупка наклейки «' || s.name || '»', null);
  return jsonb_build_object('ok',true,'charged',q.sent,'currency',c.currency);
end $$;

create or replace function public.sticker_place(p_card uuid, p_sticker text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_me text := me(); c record; v_image text; v_placed int;
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  select * into c from cards where id = p_card and owner_discord_id = v_me for update;
  if not found then raise exception 'card_not_found'; end if;
  v_placed := jsonb_array_length(c.stickers);
  if v_placed >= (case when c.level = 'Platinum' then 5 else 2 end) then
    return jsonb_build_object('ok',false,'error','sticker_limit');
  end if;
  if not _sticker_take(v_me, p_sticker) then return jsonb_build_object('ok',false,'error','not_in_inventory'); end if;
  select image into v_image from stickers where id = p_sticker;
  update cards set stickers = stickers || jsonb_build_object('sticker', p_sticker, 'image', v_image,
    'x', round((50 + random()*20 - 10)::numeric, 2), 'y', round((50 + random()*20 - 10)::numeric, 2),
    'rot', round((random()*30 - 15)::numeric, 1), 'scale', 1) where id = p_card;
  return jsonb_build_object('ok',true,'index',v_placed);
end $$;

-- Снятая наклейка возвращается в инвентарь.
create or replace function public.shop_remove_sticker(p_card uuid, p_index integer)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_me text := me(); c record; v_sticker text;
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  select * into c from cards where id = p_card and owner_discord_id = v_me for update;
  if not found then raise exception 'card_not_found'; end if;
  if p_index is null or p_index < 0 or p_index >= jsonb_array_length(c.stickers) then
    return jsonb_build_object('ok',false,'error','bad_index');
  end if;
  select id into v_sticker from stickers where id = c.stickers -> p_index ->> 'sticker';
  update cards set stickers = stickers - p_index where id = p_card;
  if v_sticker is not null then perform _sticker_add(v_me, v_sticker); end if;
  return jsonb_build_object('ok',true);
end $$;

/* ---------- улучшение наклеек: одна превращается в случайную из списка ---------- */
create table if not exists public.sticker_upgrades (
  from_id text not null references public.stickers(id),
  to_id text not null references public.stickers(id),
  weight int not null check (weight > 0),
  primary key (from_id, to_id)
);
create index if not exists sticker_upgrades_to_idx on public.sticker_upgrades(to_id);
alter table public.stickers add column if not exists upgrade_price_usd numeric check (upgrade_price_usd > 0);
alter table public.sticker_upgrades enable row level security;
revoke all on public.sticker_upgrades from anon, authenticated;
grant select on public.sticker_upgrades to authenticated;
drop policy if exists p_sticker_upgrades on public.sticker_upgrades;
create policy p_sticker_upgrades on public.sticker_upgrades for select to authenticated using (true);

-- active = false: в магазине кристаллы не продаются, их можно получить только улучшением
insert into public.stickers(id, name, price_usd, image, active) values
  ('gem_violet',  'Фиолетовый алмаз',   300,  'img/stickers/gem-violet.svg',  false),
  ('gem_green',   'Зелёный алмаз',      300,  'img/stickers/gem-green.svg',   false),
  ('gem_white',   'Белый алмаз',        300,  'img/stickers/gem-white.svg',   false),
  ('gem_red',     'Красный алмаз',      400,  'img/stickers/gem-red.svg',     false),
  ('gem_cluster', 'Аметистовая друза',  600,  'img/stickers/gem-cluster.svg', false),
  ('gem_ice',     'Ледяной кристалл',   700,  'img/stickers/gem-ice.svg',     false),
  ('gem_heart',   'Кристальное сердце', 1000, 'img/stickers/gem-heart.svg',   false),
  ('gem_star',    'Звёздный кристалл',  1500, 'img/stickers/gem-star.svg',    false)
on conflict (id) do nothing;
insert into public.sticker_upgrades(from_id, to_id, weight) values
  ('diamond','gem_violet',20), ('diamond','gem_green',20), ('diamond','gem_white',20), ('diamond','gem_red',14),
  ('diamond','gem_cluster',10), ('diamond','gem_ice',8), ('diamond','gem_heart',5), ('diamond','gem_star',3)
on conflict do nothing;
update public.stickers set upgrade_price_usd = 100 where id = 'diamond' and upgrade_price_usd is null;

create or replace function public.sticker_upgrade(p_card uuid, p_sticker text)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_me text := me(); c record; s record; q record; v_new record;
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  select * into c from cards where id = p_card and owner_discord_id = v_me for update;
  if not found then raise exception 'card_not_found'; end if;
  select * into s from stickers where id = p_sticker and upgrade_price_usd is not null;
  if not found then return jsonb_build_object('ok',false,'error','not_upgradable'); end if;
  -- -ln(1-r)/вес: наименьшее значение выпадает с шансом, равным доле веса
  select t.id, t.name, t.image into v_new from
    (select u.to_id, -ln(1 - random()) / u.weight as roll from sticker_upgrades u where u.from_id = s.id) x
    join stickers t on t.id = x.to_id order by x.roll limit 1;
  if not found then return jsonb_build_object('ok',false,'error','not_upgradable'); end if;
  select * into q from _quote(c.currency, 'USD', s.upgrade_price_usd);
  if c.balance < q.sent then return jsonb_build_object('ok',false,'error','insufficient_funds'); end if;
  if not _sticker_take(v_me, s.id) then return jsonb_build_object('ok',false,'error','not_in_inventory'); end if;
  update cards set balance = balance - q.sent where id = p_card;
  perform _sticker_add(v_me, v_new.id);
  perform _receipt('card_purchase', c.name || ' ••' || right(c.number,4), 'JokerBank Shop', p_card, null, v_me, null,
    q.sent, c.currency, s.upgrade_price_usd, 'USD', q.fee_pct, q.fee, q.rate, 'Улучшение наклейки «' || s.name || '»', null);
  return jsonb_build_object('ok',true,'sticker',v_new.id,'name',v_new.name,'image',v_new.image,'charged',q.sent,'currency',c.currency);
end $$;

/* ---------- пресеты расположения: купленный подходит ко всем своим картам ---------- */
create table if not exists public.card_layouts (
  id text primary key,
  name text not null,
  price_usd numeric not null check (price_usd >= 0),   -- 0: доступен всем
  sort int not null,
  active boolean not null default true
);
insert into public.card_layouts(id, name, price_usd, sort) values
  ('classic', 'Классика',         0,   0),
  ('mirror',  'Зеркало',          100, 1),
  ('balance', 'Баланс сверху',    100, 2),
  ('center',  'По центру',        150, 3),
  ('number',  'Крупный номер',    150, 4),
  ('bottom',  'Место для наклеек', 200, 5)
on conflict (id) do nothing;
create table if not exists public.user_layouts (
  discord_id text not null references public.profiles(discord_id) on delete cascade,
  layout_id text not null references public.card_layouts(id),
  bought_at timestamptz not null default now(),
  primary key (discord_id, layout_id)
);
create index if not exists user_layouts_layout_idx on public.user_layouts(layout_id);
alter table public.card_layouts enable row level security;
alter table public.user_layouts enable row level security;
revoke all on public.card_layouts, public.user_layouts from anon, authenticated;
grant select on public.card_layouts, public.user_layouts to authenticated;
drop policy if exists p_card_layouts on public.card_layouts;
create policy p_card_layouts on public.card_layouts for select to authenticated using (true);
drop policy if exists p_user_layouts on public.user_layouts;
create policy p_user_layouts on public.user_layouts for select to authenticated using (discord_id = (select me()));

alter table public.cards add column if not exists layout text not null default 'classic' references public.card_layouts(id);
grant select (layout) on public.cards to authenticated;

-- Ставит пресет на карту. Если он ещё не куплен, сначала покупает его с этой же карты.
-- p_buy = false не даёт списать деньги, если страница считала пресет купленным по ошибке.
create or replace function public.card_set_layout(p_card uuid, p_layout text, p_buy boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_me text := me(); c record; l record; q record; v_charged numeric := 0;
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  select * into c from cards where id = p_card and owner_discord_id = v_me for update;
  if not found then raise exception 'card_not_found'; end if;
  select * into l from card_layouts where id = p_layout;
  if not found then return jsonb_build_object('ok',false,'error','layout_not_found'); end if;
  if l.price_usd > 0 and not exists(select 1 from user_layouts where discord_id = v_me and layout_id = l.id) then
    if not l.active then return jsonb_build_object('ok',false,'error','layout_not_found'); end if;
    if p_buy is not true then return jsonb_build_object('ok',false,'error','layout_not_owned'); end if;
    select * into q from _quote(c.currency, 'USD', l.price_usd);
    if c.balance < q.sent then return jsonb_build_object('ok',false,'error','insufficient_funds'); end if;
    -- одновременная покупка с другой карты: пресет уже есть, второй раз не платим
    insert into user_layouts(discord_id, layout_id) values (v_me, l.id) on conflict do nothing;
    if found then
      v_charged := q.sent;
      update cards set balance = balance - q.sent where id = p_card;
      perform _receipt('card_purchase', c.name || ' ••' || right(c.number,4), 'JokerBank Shop', p_card, null, v_me, null,
        q.sent, c.currency, l.price_usd, 'USD', q.fee_pct, q.fee, q.rate, 'Покупка расположения «' || l.name || '»', null);
    end if;
  end if;
  update cards set layout = l.id where id = p_card;
  return jsonb_build_object('ok',true,'charged',v_charged,'currency',c.currency);
end $$;

/* ---------- ачивки за уровни ---------- */
insert into public.achievements(id, title, description, goal, reward_usd, sort) values
  ('level_bronze', 'Бронзовый век',   'Поднимите карту до уровня Bronze', 1, 5,  191),
  ('level_silver', 'Серебряная жила', 'Поднимите карту до уровня Silver', 1, 10, 192),
  ('level_gold',   'Золотой запас',   'Поднимите карту до уровня Gold',   1, 25, 193)
on conflict (id) do nothing;

-- Прежняя функция, добавлены три уровня. Считаем по чекам: переход на Platinum не отменяет выполненное.
create or replace function public._achievement_progress(p_me text)
returns table(id text, progress int)
language sql stable security definer set search_path to 'public' as $function$
  with c as (
    select count(*) cards, count(distinct currency) currencies, count(distinct brand) brands,
           count(*) filter (where currency = 'KZR') kzr, count(*) filter (where level = 'Platinum') platinum,
           coalesce(sum(number_edit_count), 0) digits
      from cards where owner_discord_id = p_me
  ), s as (  -- исходящие
    select count(*) filter (where type = 'card_transfer' and recipient_discord_id <> p_me) transfers,
           count(distinct recipient_discord_id) filter (where type = 'card_transfer' and recipient_discord_id <> p_me) friends,
           count(*) filter (where type = 'card_transfer' and recipient_discord_id <> p_me and trim(coalesce(description, '')) <> '') notes,
           count(*) filter (where type = 'card_transfer' and recipient_discord_id <> p_me and sent_amount = 777) lucky,
           count(*) filter (where type = 'card_transfer' and sent_currency <> received_currency) exchanges,
           count(*) filter (where type = 'payment') payments,
           count(*) filter (where recipient = 'JokerBank Shop' and description like 'Покупка наклейки %') stickers,
           count(*) filter (where recipient = 'JokerBank Shop' and description like 'Покупка эффекта %') effects,
           count(*) filter (where recipient = 'JokerBank Shop' and description like 'Смена цвета%') colors,
           count(*) filter (where type = 'card_purchase' and recipient = 'JokerBank Shop' and description = 'Повышение уровня до Bronze') bronze,
           count(*) filter (where type = 'card_purchase' and recipient = 'JokerBank Shop' and description = 'Повышение уровня до Silver') silver,
           count(*) filter (where type = 'card_purchase' and recipient = 'JokerBank Shop' and description = 'Повышение уровня до Gold') gold
      from receipts where sender_discord_id = p_me
  ), r as (  -- входящие
    select count(*) filter (where type = 'card_transfer' and sender_discord_id <> p_me) gifts,
           count(*) filter (where type = 'topup' and sender = 'Кешбек JokerBank') cashback,
           count(*) filter (where type = 'topup' and sender not in ('Кешбек JokerBank', 'Ачивки JokerBank')) payouts
      from receipts where recipient_discord_id = p_me
  )
  select v.id, v.n::int from c, s, r, lateral (values
    ('first_card', c.cards), ('cards_3', c.cards), ('currencies_3', c.currencies), ('brands_4', c.brands),
    ('kzr', c.kzr), ('platinum', c.platinum), ('number', c.digits),
    ('transfer_first', s.transfers), ('transfers_10', s.transfers), ('friends_3', s.friends), ('note', s.notes),
    ('lucky_777', s.lucky), ('exchange', s.exchanges), ('payment_first', s.payments), ('payments_10', s.payments),
    ('sticker_first', s.stickers), ('stickers_5', s.stickers), ('effect', s.effects), ('color', s.colors),
    ('level_bronze', s.bronze), ('level_silver', s.silver), ('level_gold', s.gold),
    ('received_first', r.gifts), ('cashback', r.cashback), ('payout_first', r.payouts),
    ('veteran', (select floor(extract(epoch from now() - p.created_at) / 86400)::bigint from profiles p where p.discord_id = p_me)),
    ('collector', (select count(*) from user_achievements u where u.discord_id = p_me))
  ) as v(id, n)
$function$;

/* ---------- доступ к функциям ---------- */
revoke all on function public._card_turnover(uuid), public._sticker_add(text, text), public._sticker_take(text, text),
  public._achievement_progress(text) from public, anon, authenticated;
revoke all on function public.card_level_info(uuid), public.card_level_up(uuid), public.sticker_place(uuid, text),
  public.sticker_upgrade(uuid, text), public.card_set_layout(uuid, text, boolean),
  public.shop_buy_sticker(uuid, text), public.shop_remove_sticker(uuid, integer) from public, anon;
grant execute on function public.card_level_info(uuid), public.card_level_up(uuid), public.sticker_place(uuid, text),
  public.sticker_upgrade(uuid, text), public.card_set_layout(uuid, text, boolean),
  public.shop_buy_sticker(uuid, text), public.shop_remove_sticker(uuid, integer) to authenticated;
