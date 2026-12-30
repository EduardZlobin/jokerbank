-- JokerBank: улучшение любой наклейки стоит 500$, у каждой по 17 случайных вариантов, у бриллианта 14, у туза 29, 30.12.2026.
-- Применять ПОСЛЕ выкладки сайта: старая версия не понимает адреса вида ace.png#gold.
-- Веса в сумме дают 1000: 175 = 17,5%. Варианты с узором самые редкие, вместе 7,5%, ещё 3,5% у трёх рисунков другой формы.
-- У бриллианта вместо восьми цветов остаются его кристаллы с теми же шансами,
-- у туза вместо них остальные 23 карты: чем старше карта, тем она реже.
with v(id, title, price_usd, pattern) as (values
  ('ruby', 'Рубин', 600, false), ('emerald', 'Изумруд', 600, false), ('sapphire', 'Сапфир', 600, false), ('amethyst', 'Аметист', 700, false),
  ('gold', 'Золото', 900, false), ('ice', 'Лёд', 1000, false), ('neon', 'Неон', 1300, false), ('holo', 'Голограмма', 1800, false),
  ('camo', 'Камуфляж', 2000, true), ('leopard', 'Леопард', 2000, true), ('marble', 'Мрамор', 2500, true),
  ('zebra', 'Зебра', 3000, true),
  ('cyber', 'Кибер', 4000, true), ('royal', 'Королевский', 10000, true)
)
insert into public.stickers(id, name, price_usd, image, active)
select b.id || '_' || v.id, b.name || ' · ' || v.title, v.price_usd, b.image || '#' || v.id, false
from public.stickers b join v on v.pattern or b.id not in ('diamond', 'ace')
where b.active and b.image not like '%#%'
on conflict (id) do nothing;

insert into public.sticker_upgrades(from_id, to_id, weight)
select b.id, s.id, v.weight
from (values ('ruby', 175), ('emerald', 175), ('sapphire', 175), ('amethyst', 125), ('gold', 90), ('ice', 75), ('neon', 45), ('holo', 30),
  ('camo', 20), ('leopard', 20), ('marble', 15), ('zebra', 10), ('cyber', 7), ('royal', 3)) as v(id, weight)
join public.stickers b on b.active
join public.stickers s on s.id = b.id || '_' || v.id
on conflict (from_id, to_id) do update set weight = excluded.weight;

update public.sticker_upgrades u set weight = v.weight
from (values ('gem_violet', 185), ('gem_green', 185), ('gem_white', 185), ('gem_red', 130),
  ('gem_cluster', 95), ('gem_ice', 75), ('gem_heart', 45), ('gem_star', 25)) as v(id, weight)
where u.from_id = 'diamond' and u.to_id = v.id;

with r(id, title, price_usd, weight) as (values
  ('6', 'Шестёрка', 600, 63), ('9', 'Девятка', 700, 55), ('j', 'Валет', 900, 45), ('q', 'Дама', 1200, 35), ('k', 'Король', 1600, 22), ('a', 'Туз', 2000, 15)
), c as (
  select 'card_' || r.id || m.id id, r.title || ' ' || m.title as name, r.price_usd, 'img/stickers/card-' || r.id || m.id || '.svg' image, r.weight
  from r cross join (values ('s', 'пик'), ('h', 'черв'), ('d', 'бубен'), ('c', 'треф')) as m(id, title)
  where r.id || m.id <> 'as'
), ins as (
  insert into public.stickers(id, name, price_usd, image, active) select id, name, price_usd, image, false from c on conflict (id) do nothing
)
insert into public.sticker_upgrades(from_id, to_id, weight) select 'ace', id, weight from c
on conflict (from_id, to_id) do update set weight = excluded.weight;

-- другая форма: по три своих рисунка на наклейку
with s(base, slug, title, weight, price_usd) as (values
  ('bolt', 'cloud', 'Грозовая туча', 15, 2500), ('bolt', 'ball', 'Шаровая молния', 12, 3500), ('bolt', 'hammer', 'Молот грома', 8, 5000),
  ('chip', 'stack', 'Стопка фишек', 15, 2500), ('chip', 'plaque', 'Плашка казино', 12, 3500), ('chip', 'heart', 'Фишка-сердце', 8, 5000),
  ('coolcat', 'astro', 'Кот-космонавт', 15, 2500), ('coolcat', 'ninja', 'Кот-ниндзя', 12, 3500), ('coolcat', 'pirate', 'Кот-пират', 8, 5000),
  ('dice', 'd20', 'Двадцатигранник', 15, 2500), ('dice', 'fire', 'Горящий кубик', 12, 3500), ('dice', 'cards', 'Стакан с костями', 8, 5000),
  ('ghost', 'king', 'Призрак-король', 15, 2500), ('ghost', 'genie', 'Джинн из лампы', 12, 3500), ('ghost', 'reaper', 'Призрак с косой', 8, 5000),
  ('jester', 'hat', 'Шутовской колпак', 15, 2500), ('jester', 'box', 'Шут из табакерки', 12, 3500), ('jester', 'staff', 'Жезл шута', 8, 5000),
  ('kozyr', 'stack', 'Башня монет', 15, 2500), ('kozyr', 'bar', 'Золотой слиток', 12, 3500), ('kozyr', 'medal', 'Козырный орден', 8, 5000),
  ('moneybag', 'safe', 'Сейф', 15, 2500), ('moneybag', 'pig', 'Копилка', 12, 3500), ('moneybag', 'chest', 'Сундук с золотом', 8, 5000),
  ('pea', 'pod', 'Злой стручок', 15, 2500), ('pea', 'shooter', 'Горохострел', 12, 3500), ('pea', 'bomb', 'Горох-бомба', 8, 5000),
  ('rocket', 'ufo', 'Летающая тарелка', 15, 2500), ('rocket', 'shuttle', 'Шаттл', 12, 3500), ('rocket', 'astronaut', 'Космонавт', 8, 5000),
  ('skull', 'bones', 'Весёлый Роджер', 15, 2500), ('skull', 'sugar', 'Сахарный череп', 12, 3500), ('skull', 'flame', 'Пылающий череп', 8, 5000),
  ('star', 'comet', 'Падающая звезда', 15, 2500), ('star', 'compass', 'Роза ветров', 12, 3500), ('star', 'sheriff', 'Звезда шерифа', 8, 5000),
  ('heart', 'broken', 'Разбитое сердце', 15, 2500), ('heart', 'wings', 'Крылатое сердце', 12, 3500), ('heart', 'arrow', 'Сердце со стрелой', 8, 5000),
  ('fire', 'torch', 'Факел', 15, 2500), ('fire', 'camp', 'Костёр', 12, 3500), ('fire', 'dragon', 'Дыхание дракона', 8, 5000),
  ('cat', 'sit', 'Сидящая кошка', 15, 2500), ('cat', 'lucky', 'Кошка удачи', 12, 3500), ('cat', 'paw', 'Кошачья лапа', 8, 5000),
  ('crown', 'imperial', 'Корона империи', 15, 2500), ('crown', 'laurel', 'Лавровый венок', 12, 3500), ('crown', 'tiara', 'Тиара', 8, 5000),
  ('cosmos', 'saturn', 'Сатурн', 15, 2500), ('cosmos', 'hole', 'Чёрная дыра', 12, 3500), ('cosmos', 'moon', 'Спящая луна', 8, 5000),
  ('joker', 'masks', 'Маски театра', 15, 2500), ('joker', 'fan', 'Веер карт', 12, 3500), ('joker', 'hat', 'Шляпа фокусника', 8, 5000)
), ins as (
  insert into public.stickers(id, name, price_usd, image, active)
  select base || '_' || slug, title, price_usd, 'img/stickers/' || base || '-' || slug || '.svg', false from s on conflict (id) do nothing
)
insert into public.sticker_upgrades(from_id, to_id, weight) select base, base || '_' || slug, weight from s
on conflict (from_id, to_id) do update set weight = excluded.weight;

-- цена улучшения есть у всех, кому есть во что улучшаться
update public.stickers s set upgrade_price_usd = 500
where exists (select 1 from public.sticker_upgrades u where u.from_id = s.id);
