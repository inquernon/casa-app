-- 0008 · Lista editable y comidas opcionales.
-- items.skip_until: "quitar de este mercado" (no vuelve a la lista hasta esa fecha, salvo que alguien lo pida a mano).
-- "No hubo" en media mañana / media tarde: se registra la comida sin descontar nada y sin anotarla en el registro de la casa.
-- Se puede correr más de una vez.

alter table public.items add column if not exists skip_until date;

-- Al guardar el mercado, lo comprado deja de estar "quitado"
create or replace function public.save_trip(p_household uuid) returns uuid
language plpgsql security invoker set search_path = public as $$
declare tid uuid;
begin
  if not is_member(p_household) then raise exception 'Sin acceso a este hogar'; end if;
  if not exists (select 1 from purchases where household_id = p_household and trip_id is null) then
    raise exception 'No hay compras marcadas';
  end if;
  insert into shopping_trips (household_id, trip_date, total, item_count, places)
  select p_household, today_co(), coalesce(sum(price), 0), count(*), coalesce(array_agg(distinct place) filter (where place <> ''), '{}')
  from purchases where household_id = p_household and trip_id is null
  returning id into tid;
  insert into stock_movements (household_id, item_id, delta, reason, ref_id)
  select p_household, item_id, qty, 'compra', tid
  from purchases where household_id = p_household and trip_id is null and item_id is not null and qty > 0;
  update items set running_low = false, skip_until = null
  where household_id = p_household and id in (select item_id from purchases where household_id = p_household and trip_id is null);
  update purchases set trip_id = tid where household_id = p_household and trip_id is null;
  return tid;
end $$;

-- "No hubo" no ensucia el registro de la casa
create or replace function public.log_meal() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.title like 'No hubo%' then return new; end if;
    insert into house_log (household_id, log_date, kind, text, ref_id)
    values (new.household_id, new.log_date, 'preparacion',
            'Preparado (' || replace(new.meal, '_', ' ') || '): ' || coalesce(nullif(new.title, ''), 'comida'), new.id);
    return new;
  end if;
  delete from house_log where ref_id = old.id and kind = 'preparacion';
  return old;
end $$;
revoke execute on function public.log_meal() from public, authenticated;
