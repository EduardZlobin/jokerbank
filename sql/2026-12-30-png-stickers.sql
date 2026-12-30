-- PNG-наклейки. Применять после выкладки сайта: старая версия показывает вместо картинки путь к файлу.
insert into public.stickers (id, name, price_usd, image) values
  ('bolt',     'Молния',        90,  'img/stickers/bolt.png'),
  ('ghost',    'Призрак',       110, 'img/stickers/ghost.png'),
  ('dice',     'Кости',         120, 'img/stickers/dice.png'),
  ('ace',      'Туз',           130, 'img/stickers/ace.png'),
  ('pea',      'Горох',         140, 'img/stickers/pea.png'),
  ('skull',    'Череп',         150, 'img/stickers/skull.png'),
  ('chip',     'Фишка',         160, 'img/stickers/chip.png'),
  ('rocket',   'Ракета',        170, 'img/stickers/rocket.png'),
  ('coolcat',  'Крутой кот',    190, 'img/stickers/coolcat.png'),
  ('moneybag', 'Мешок денег',   210, 'img/stickers/moneybag.png'),
  ('kozyr',    'Монета Козырь', 230, 'img/stickers/kozyr.png'),
  ('jester',   'Шут',           250, 'img/stickers/jester.png')
on conflict (id) do nothing;
