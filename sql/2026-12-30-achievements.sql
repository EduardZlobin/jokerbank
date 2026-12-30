-- JokerBank: ачивки с наградами.
-- Выполнение считает база по картам и чекам, награда выплачивается один раз на человека.
-- Чтобы поменять награду или скрыть ачивку, достаточно поправить строку в таблице achievements.

create table if not exists public.achievements (
  id text primary key,
  title text not null,
  description text not null,
  goal int not null default 1 check (goal > 0),
  reward_usd numeric not null check (reward_usd > 0),
  sort int not null,
  needs_service boolean not null default false,  -- показывать, только когда к банку подключён хотя бы один сервис
  active boolean not null default true
);

create table if not exists public.user_achievements (
  discord_id text not null references public.profiles(discord_id) on delete cascade,
  achievement_id text not null references public.achievements(id),
  receipt_id text references public.receipts(id),
  claimed_at timestamptz not null default now(),
  primary key (discord_id, achievement_id)       -- вторую выплату не пропустит сама таблица
);
create index if not exists user_achievements_achievement_idx on public.user_achievements(achievement_id);
create index if not exists user_achievements_receipt_idx on public.user_achievements(receipt_id);

-- Прямого доступа из браузера нет, только через две функции ниже.
alter table public.achievements enable row level security;
alter table public.user_achievements enable row level security;
revoke all on public.achievements, public.user_achievements from anon, authenticated;

insert into public.achievements(id, title, description, goal, reward_usd, sort, needs_service) values
  ('first_card',     'Добро пожаловать',   'Откройте первую карту',                          1, 1,  10, false),
  ('transfer_first', 'Щедрая душа',        'Переведите деньги другому человеку',             1, 1,  20, false),
  ('received_first', 'Подарок судьбы',     'Получите перевод от другого человека',           1, 1,  30, false),
  ('note',           'С запиской',         'Добавьте комментарий к переводу другому',        1, 1,  40, false),
  ('exchange',       'Меняла',             'Сделайте перевод между разными валютами',        1, 2,  50, false),
  ('lucky_777',      'Джекпот',            'Переведите другому человеку ровно 777',          1, 2,  60, false),
  ('kzr',            'Козырь в рукаве',    'Откройте карту в Козырях',                       1, 2,  70, false),
  ('sticker_first',  'Первая наклейка',    'Купите наклейку на карту',                       1, 2,  80, false),
  ('color',          'Новый имидж',        'Смените цвет карты',                             1, 3,  90, false),
  ('number',         'Красивый номер',     'Замените цифру в номере карты',                  1, 3, 100, false),
  ('currencies_3',   'Валютчик',           'Держите карты в трёх разных валютах',            3, 3, 110, false),
  ('cards_3',        'Веер',               'Откройте три карты',                             3, 5, 120, false),
  ('brands_4',       'Полный комплект',    'Соберите карты всех четырёх компаний',           4, 5, 130, false),
  ('stickers_5',     'Стикермания',        'Купите пять наклеек',                            5, 5, 140, false),
  ('effect',         'Спецэффекты',        'Купите эффект для карты',                        1, 5, 150, false),
  ('transfers_10',   'Рука дающего',       'Сделайте десять переводов другим людям',        10, 5, 160, false),
  ('friends_3',      'Душа компании',      'Переведите деньги трём разным людям',            3, 5, 170, false),
  ('veteran',        'Старожил',           'Проведите с банком 30 дней',                    30, 5, 180, false),
  ('platinum',       'Платиновый клиент',  'Получите статус Platinum',                       1, 10, 190, false),
  ('payout_first',   'Первая выплата',     'Получите выплату от подключённого сервиса',      1, 1, 200, true),
  ('payment_first',  'Первая покупка',     'Оплатите заказ на подключённом сервисе',         1, 2, 210, true),
  ('cashback',       'Копейка рубль бережёт', 'Выведите кешбек на карту',                    1, 2, 220, true),
  ('payments_10',    'Постоянный клиент',  'Сделайте десять оплат на сервисах',             10, 5, 230, true),
  ('collector',      'Коллекционер',       'Заберите награды за десять ачивок',             10, 10, 240, false)
on conflict (id) do nothing;

-- Сколько человек уже сделал по каждой ачивке.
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
           count(*) filter (where recipient = 'JokerBank Shop' and description like 'Смена цвета%') colors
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
    ('received_first', r.gifts), ('cashback', r.cashback), ('payout_first', r.payouts),
    ('veteran', (select floor(extract(epoch from now() - p.created_at) / 86400)::bigint from profiles p where p.discord_id = p_me)),
    ('collector', (select count(*) from user_achievements u where u.discord_id = p_me))
  ) as v(id, n)
$function$;

-- Список для профиля.
create or replace function public.achievements_list()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare v_me text := me();
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id, 'title', a.title, 'description', a.description, 'goal', a.goal, 'reward_usd', a.reward_usd,
      'progress', case when u.claimed_at is not null then a.goal else least(a.goal, coalesce(p.progress, 0)) end,
      'claimed_at', u.claimed_at) order by a.sort), '[]'::jsonb)
    from achievements a
    left join _achievement_progress(v_me) p on p.id = a.id
    left join user_achievements u on u.achievement_id = a.id and u.discord_id = v_me
    where u.claimed_at is not null
       or (a.active and (not a.needs_service or exists(select 1 from merchants m where m.active))));
end $function$;

-- Забрать награду на свою карту. Награда в долларах переводится в валюту карты без комиссии.
create or replace function public.achievement_claim(p_id text, p_card uuid)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $function$
declare v_me text := me(); a achievements%rowtype; c cards%rowtype; v_rate numeric; v_recv numeric; v_rid text;
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  select * into a from achievements where id = p_id and active;
  if not found then return jsonb_build_object('ok',false,'error','achievement_not_found'); end if;
  if coalesce((select progress from _achievement_progress(v_me) where id = a.id), 0) < a.goal then
    return jsonb_build_object('ok',false,'error','achievement_not_earned');
  end if;
  select * into c from cards where id = p_card and owner_discord_id = v_me for update;
  if not found then raise exception 'card_not_found'; end if;
  if c.currency = 'USD' then v_recv := round(a.reward_usd, 4);
  else
    v_rate := _cross('USD', c.currency);
    if v_rate is null then raise exception 'rates_unavailable'; end if;
    v_recv := round(a.reward_usd * v_rate, 4);
  end if;
  -- одновременный второй запрос ждёт здесь и получает отказ
  insert into user_achievements(discord_id, achievement_id) values (v_me, a.id) on conflict do nothing;
  if not found then return jsonb_build_object('ok',false,'error','already_claimed'); end if;
  update cards set balance = balance + v_recv where id = c.id;
  v_rid := _receipt('topup', 'Ачивки JokerBank', c.name || ' ••' || right(c.number,4), null, c.id, null, v_me,
                    a.reward_usd, 'USD', v_recv, c.currency, 0, 0, v_rate, 'Ачивка «' || a.title || '»', null);
  update user_achievements set receipt_id = v_rid where discord_id = v_me and achievement_id = a.id;
  return jsonb_build_object('ok',true,'received',v_recv,'currency',c.currency,'receipt_id',v_rid);
end $function$;

revoke all on function public._achievement_progress(text) from public, anon, authenticated;
revoke all on function public.achievements_list() from public, anon;
revoke all on function public.achievement_claim(text, uuid) from public, anon;
grant execute on function public.achievements_list() to authenticated;
grant execute on function public.achievement_claim(text, uuid) to authenticated;
