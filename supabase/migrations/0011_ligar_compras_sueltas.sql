-- 0011 · Ligar compras "extra" (sin artículo del catálogo) al artículo que sí existe.
-- Así la lista sabe que ya se compró y no lo vuelve a pedir, y la despensa lo suma.
-- Se puede correr más de una vez.

create or replace function public.link_purchases(p_item uuid, p_ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare it items%rowtype; p record; n int := 0;
begin
  select * into it from items where id = p_item;
  if it.id is null or not is_member(it.household_id) then raise exception 'No se encontró el artículo'; end if;
  for p in
    select * from purchases
    where id = any(p_ids) and household_id = it.household_id and item_id is null
    order by purchased_on
  loop
    -- Solo puede haber una compra abierta (sin guardar) por artículo
    if p.trip_id is null and exists (select 1 from purchases where item_id = p_item and trip_id is null) then
      continue;
    end if;
    update purchases set item_id = p_item, name = it.name, grp = it.grp, pocket = it.pocket where id = p.id;
    if p.trip_id is not null and p.qty > 0 and p.unit = it.unit then
      insert into stock_movements (household_id, item_id, delta, reason, ref_id, note)
      values (it.household_id, p_item, p.qty, 'compra', p.trip_id, 'Compra ligada al artículo');
    end if;
    n := n + 1;
  end loop;
  if n > 0 then
    update items set running_low = false,
      skip_until = null
    where id = p_item
      and exists (select 1 from purchases where item_id = p_item and trip_id is not null and purchased_on >= today_co() - 1);
  end if;
  return n;
end $$;
revoke execute on function public.link_purchases(uuid, uuid[]) from public;
grant execute on function public.link_purchases(uuid, uuid[]) to authenticated;
