-- 0009 · Corregir compras ya guardadas y unir artículos repetidos.
-- update_purchase / delete_purchase: cambian una compra de un mercado guardado y mantienen al día
--   la despensa, el total del mercado y el gasto en Dinero de quien lo guardó.
-- merge_items: pasa todo el historial de un artículo repetido al que se queda y borra el repetido.
-- Se puede correr más de una vez.

-- Recalcula total, cantidad de artículos y lugares de un mercado, y su gasto en Dinero
create or replace function public.refresh_trip(p_trip uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  select count(*) into n from purchases where trip_id = p_trip;
  if n = 0 then
    delete from house_log where ref_id = p_trip and kind = 'mercado';
    delete from shopping_trips where id = p_trip;   -- borra también su gasto en Dinero
    return;
  end if;
  update shopping_trips t set
    total = x.total, item_count = x.n, places = x.places
  from (select coalesce(sum(price), 0) as total, count(*) as n,
               coalesce(array_agg(distinct place) filter (where place <> ''), '{}') as places
        from purchases where trip_id = p_trip) x
  where t.id = p_trip;
  update money_tx m set amount = t.total, note = 'Mercado ' || array_to_string(t.places, ', ')
  from shopping_trips t where t.id = p_trip and m.trip_id = p_trip and t.total > 0;
end $$;
revoke execute on function public.refresh_trip(uuid) from public, authenticated;

-- Mueve la entrada de despensa de una compra guardada: de old_qty a new_qty
create or replace function public.adjust_purchase_stock(p_household uuid, p_item uuid, p_trip uuid, p_delta numeric) returns void
language plpgsql security definer set search_path = public as $$
declare mid uuid;
begin
  if p_item is null or p_delta = 0 then return; end if;
  select id into mid from stock_movements
  where household_id = p_household and item_id = p_item and ref_id = p_trip and reason = 'compra'
  order by created_at limit 1;
  if mid is null then
    insert into stock_movements (household_id, item_id, delta, reason, ref_id, note)
    values (p_household, p_item, p_delta, 'compra', p_trip, 'Corrección de compra');
  else
    update stock_movements set delta = delta + p_delta where id = mid;
    delete from stock_movements where id = mid and delta = 0;
  end if;
end $$;
revoke execute on function public.adjust_purchase_stock(uuid, uuid, uuid, numeric) from public, authenticated;

create or replace function public.update_purchase(p_id uuid, p_qty numeric, p_price numeric, p_place text, p_date date default null)
returns void
language plpgsql security definer set search_path = public as $$
declare p purchases%rowtype;
begin
  select * into p from purchases where id = p_id;
  if p.id is null or not is_member(p.household_id) then raise exception 'No se encontró la compra'; end if;
  if p_qty is null or p_qty < 0 then raise exception 'La cantidad no puede ser negativa'; end if;
  if p_price is null or p_price < 0 then raise exception 'El valor no puede ser negativo'; end if;
  update purchases set qty = p_qty, price = p_price, place = btrim(coalesce(p_place, '')),
         purchased_on = coalesce(p_date, purchased_on)
  where id = p_id;
  if p.trip_id is not null then
    perform adjust_purchase_stock(p.household_id, p.item_id, p.trip_id, p_qty - p.qty);
    perform refresh_trip(p.trip_id);
  end if;
end $$;
revoke execute on function public.update_purchase(uuid, numeric, numeric, text, date) from public;
grant execute on function public.update_purchase(uuid, numeric, numeric, text, date) to authenticated;

create or replace function public.delete_purchase(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p purchases%rowtype;
begin
  select * into p from purchases where id = p_id;
  if p.id is null or not is_member(p.household_id) then raise exception 'No se encontró la compra'; end if;
  delete from purchases where id = p_id;
  if p.trip_id is not null then
    perform adjust_purchase_stock(p.household_id, p.item_id, p.trip_id, -p.qty);
    perform refresh_trip(p.trip_id);
  end if;
end $$;
revoke execute on function public.delete_purchase(uuid) from public;
grant execute on function public.delete_purchase(uuid) to authenticated;

-- Unir repetidos: todo lo de p_drop pasa a p_keep y p_drop se borra
create or replace function public.merge_items(p_keep uuid, p_drop uuid) returns void
language plpgsql security definer set search_path = public as $$
declare k items%rowtype; d items%rowtype;
begin
  select * into k from items where id = p_keep;
  select * into d from items where id = p_drop;
  if k.id is null or d.id is null or k.household_id <> d.household_id or not is_member(k.household_id) then
    raise exception 'No se encontraron los dos artículos en esta casa';
  end if;
  if p_keep = p_drop then raise exception 'Es el mismo artículo'; end if;
  if k.unit <> d.unit and exists (select 1 from stock_movements where item_id = p_drop) then
    raise exception 'No se pueden unir: "%" se mide en % y "%" en %', k.name, k.unit, d.name, d.unit;
  end if;
  if exists (select 1 from purchases where item_id = p_keep and trip_id is null)
     and exists (select 1 from purchases where item_id = p_drop and trip_id is null) then
    raise exception 'Los dos están marcados en el mercado abierto: desmarca uno antes de unirlos';
  end if;
  update purchases set item_id = p_keep, name = k.name where item_id = p_drop;
  update stock_movements set item_id = p_keep where item_id = p_drop;
  update recipe_ingredients set item_id = p_keep where item_id = p_drop;
  update house_log set ref_id = p_keep where ref_id = p_drop;
  update items set running_low = k.running_low or d.running_low,
                   active = k.active or d.active,
                   note = case when k.note = '' then d.note else k.note end
  where id = p_keep;
  delete from items where id = p_drop;
end $$;
revoke execute on function public.merge_items(uuid, uuid) from public;
grant execute on function public.merge_items(uuid, uuid) to authenticated;

-- Para encontrar repetidos a mano en el SQL Editor:
-- select a.name, b.name from items a join items b on a.household_id = b.household_id and a.id < b.id
-- where public.norm_name(a.name) = public.norm_name(b.name);
