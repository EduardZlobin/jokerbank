-- JokerBank: перемещение, поворот и размер наклеек одним сохранением, 30.12.2026.
create or replace function public.shop_transform_sticker(
  p_card uuid, p_index int, p_x numeric, p_y numeric, p_rot numeric, p_scale numeric)
returns jsonb language plpgsql security definer
set search_path to 'public' as $$
declare v_me text := me(); c record; s jsonb;
begin
  if v_me is null then raise exception 'not_authenticated'; end if;
  select * into c from cards where id = p_card and owner_discord_id = v_me for update;
  if not found then raise exception 'card_not_found'; end if;
  if p_index is null or p_index < 0 or p_index >= jsonb_array_length(c.stickers) then
    return jsonb_build_object('ok',false,'error','bad_index');
  end if;
  if p_x is null or p_y is null or p_rot is null or p_scale is null
     or 'NaN'::numeric in (p_x, p_y, p_rot, p_scale) or abs(p_rot) > 100000 then
    return jsonb_build_object('ok',false,'error','bad_transform');
  end if;
  s := (c.stickers -> p_index) || jsonb_build_object(
    'x', round(least(100, greatest(0, p_x)), 2),
    'y', round(least(100, greatest(0, p_y)), 2),
    'rot', round(mod(p_rot, 360), 1),
    'scale', round(least(3, greatest(0.5, p_scale)), 3));
  update cards set stickers = jsonb_set(c.stickers, array[p_index::text], s) where id = p_card;
  return jsonb_build_object('ok',true,'sticker',s);
end $$;
revoke execute on function public.shop_transform_sticker(uuid,int,numeric,numeric,numeric,numeric) from public, anon;
grant execute on function public.shop_transform_sticker(uuid,int,numeric,numeric,numeric,numeric) to authenticated;
