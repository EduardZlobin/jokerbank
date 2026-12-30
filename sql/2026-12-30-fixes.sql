-- JokerBank: исправления базы, 30.12.2026.
-- Скрипт правит уже созданные функции на месте. Если нужный фрагмент не найден, он останавливается и ничего не меняет.

do $mig$
declare
  f record; e record; def text;
begin
  -- 1. Магазин вызывал несуществующую функцию quote(): падала любая покупка. Правильное имя: _quote().
  for f in select p.oid, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname in ('shop_buy_color','shop_buy_effect','shop_buy_platinum','shop_buy_sticker','shop_edit_number')
  loop
    def := pg_get_functiondef(f.oid);
    if position(' from quote(' in def) = 0 then raise exception 'quote() не найден в %', f.proname; end if;
    execute replace(def, ' from quote(', ' from _quote(');
  end loop;

  -- 2. Точечные правки в остальных функциях.
  for e in select * from (values
    -- номер мог совпасть с чужой картой: вместо внятной ошибки вылетала ошибка базы
    ('shop_edit_number', '  update cards set',
     $n$  if exists(select 1 from cards where number = v_new) then return jsonb_build_object('ok',false,'error','number_taken'); end if;
  update cards set$n$),
    -- при выводе в другой валюте кешбек округлялся до 2 знаков, и мелкие суммы сгорали
    ('shop_withdraw_cashback', 'round(v_amt * v_fr / v_tr, 2)', 'round(v_amt * v_fr / v_tr, 4)'),
    -- два одновременных запроса с одним external_ref могли зачислить выплату дважды
    ('merchant_payout', '  select id into rid from receipts',
     $n$  perform pg_advisory_xact_lock(hashtextextended(m.id::text || ':' || p_external_ref, 0));
  select id into rid from receipts$n$),
    -- платные цвета можно было получить бесплатно при создании карты
    ('create_card', '  perform pg_advisory_xact_lock',
     $n$  if p_color is null or p_color not in ('black','white','pink') then raise exception 'bad_color'; end if;
  perform pg_advisory_xact_lock$n$),
    -- сумма меньше 0.0001 округлялась до нуля и создавала пустой перевод
    ('transfer_between_cards', 'if p_amount is null or p_amount <= 0 then', 'if p_amount is null or round(p_amount,4) <= 0 then'),
    -- discord_id берётся из данных, которые при входе не через Discord задаёт сам пользователь
    ('handle_new_user', '  insert into profiles',
     $n$  if coalesce(new.raw_app_meta_data->>'provider','discord') <> 'discord' then return new; end if;
  insert into profiles$n$)
  ) v(fn, old, new)
  loop
    select pg_get_functiondef(p.oid) into strict def from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname = e.fn;
    if position(e.old in def) = 0 then raise exception 'фрагмент не найден в %', e.fn; end if;
    execute replace(def, e.old, e.new);
  end loop;
end $mig$;

-- 3. Сайт не мог прочитать наклейки, эффекты, кешбек и счётчик замен: на новые столбцы не было прав.
grant select (number_edit_count, number_edited_positions, cashback_balance, effects, stickers)
  on public.cards to authenticated;

-- 4. Каталоги магазина мог менять кто угодно, включая цены. Оставляем только чтение.
alter table public.stickers enable row level security;
alter table public.card_effects enable row level security;
create policy p_stickers on public.stickers for select to anon, authenticated using (true);
create policy p_card_effects on public.card_effects for select to anon, authenticated using (true);
revoke all on public.stickers, public.card_effects from anon, authenticated;
grant select on public.stickers, public.card_effects to anon, authenticated;

-- 5. Функции магазина нужны только вошедшим, а триггерные функции не нужны через API никому.
do $acl$
declare f record;
begin
  for f in select p.oid::regprocedure sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and (p.proname like 'shop\_%' or p.proname in ('accrue_cashback','handle_new_user'))
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    if f.proname like 'shop\_%' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $acl$;
