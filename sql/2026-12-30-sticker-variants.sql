-- JokerBank: улучшение любой наклейки стоит 500$, у каждой по 14 случайных вариантов, 30.12.2026.
-- Применять ПОСЛЕ выкладки сайта: старая версия не понимает адреса вида ace.png#gold.
-- Веса в сумме дают 1000: 185 = 18,5%. Варианты с узором самые редкие, вместе 7,5%.
-- У бриллианта вместо восьми цветов остаются его кристаллы с теми же шансами.
with v(id, title, price_usd, pattern) as (values
  ('ruby', 'Рубин', 600, false), ('emerald', 'Изумруд', 600, false), ('sapphire', 'Сапфир', 600, false), ('amethyst', 'Аметист', 700, false),
  ('gold', 'Золото', 900, false), ('ice', 'Лёд', 1000, false), ('neon', 'Неон', 1300, false), ('holo', 'Голограмма', 1800, false),
  ('camo', 'Камуфляж', 2000, true), ('leopard', 'Леопард', 2000, true), ('marble', 'Мрамор', 2500, true),
  ('cyber', 'Кибер', 3500, true), ('magma', 'Магма', 5000, true), ('galaxy', 'Галактика', 10000, true)
)
insert into public.stickers(id, name, price_usd, image, active)
select b.id || '_' || v.id, b.name || ' · ' || v.title, v.price_usd, b.image || '#' || v.id, false
from public.stickers b join v on v.pattern or b.id <> 'diamond'
where b.active and b.image not like '%#%'
on conflict (id) do nothing;

insert into public.sticker_upgrades(from_id, to_id, weight)
select b.id, s.id, v.weight
from (values ('ruby', 185), ('emerald', 185), ('sapphire', 185), ('amethyst', 130), ('gold', 95), ('ice', 75), ('neon', 45), ('holo', 25),
  ('camo', 20), ('leopard', 20), ('marble', 15), ('cyber', 10), ('magma', 7), ('galaxy', 3)) as v(id, weight)
join public.stickers b on b.active
join public.stickers s on s.id = b.id || '_' || v.id
on conflict (from_id, to_id) do update set weight = excluded.weight;

update public.sticker_upgrades u set weight = v.weight
from (values ('gem_violet', 185), ('gem_green', 185), ('gem_white', 185), ('gem_red', 130),
  ('gem_cluster', 95), ('gem_ice', 75), ('gem_heart', 45), ('gem_star', 25)) as v(id, weight)
where u.from_id = 'diamond' and u.to_id = v.id;

-- цена улучшения есть у всех, кому есть во что улучшаться
update public.stickers s set upgrade_price_usd = 500
where exists (select 1 from public.sticker_upgrades u where u.from_id = s.id);
