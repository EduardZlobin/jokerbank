-- JokerBank: улучшение любой наклейки стоит 500$, у каждой по 8 случайных вариантов, 30.12.2026.
-- Применять ПОСЛЕ выкладки сайта: старая версия не понимает адреса вида ace.png#gold.
-- У бриллианта остаются свои 8 кристаллов.
with v(id, title, price_usd, weight) as (values
  ('ruby', 'Рубин', 600, 20), ('emerald', 'Изумруд', 600, 20), ('sapphire', 'Сапфир', 600, 20), ('amethyst', 'Аметист', 700, 14),
  ('gold', 'Золото', 900, 10), ('ice', 'Лёд', 1000, 8), ('neon', 'Неон', 1300, 5), ('holo', 'Голограмма', 1800, 3)
), base as (
  select id, name, image from public.stickers where active and id <> 'diamond' and image not like '%#%'
), made as (
  insert into public.stickers(id, name, price_usd, image, active)
  select b.id || '_' || v.id, b.name || ' · ' || v.title, v.price_usd, b.image || '#' || v.id, false from base b cross join v
  on conflict (id) do nothing returning id
)
select count(*) as added from made;

insert into public.sticker_upgrades(from_id, to_id, weight)
select b.id, s.id, v.weight
from (values ('ruby', 20), ('emerald', 20), ('sapphire', 20), ('amethyst', 14), ('gold', 10), ('ice', 8), ('neon', 5), ('holo', 3)) as v(id, weight)
join public.stickers b on b.active and b.id <> 'diamond'
join public.stickers s on s.id = b.id || '_' || v.id
on conflict do nothing;

-- цена улучшения есть у всех, кому есть во что улучшаться
update public.stickers s set upgrade_price_usd = 500
where exists (select 1 from public.sticker_upgrades u where u.from_id = s.id);
