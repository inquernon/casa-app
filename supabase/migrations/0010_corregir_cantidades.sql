-- 0010 · Corrige compras con la cantidad escrita en kg o L en un artículo que se mide en g o ml
-- (ej.: leche "1" ml por $23.200, que eran 1 L). Requiere 0009.
-- Regla: unidad g o ml, menos de 20 y precio por kilo o litro de más de $1.000.000 → se multiplica por 1000.
-- La despensa se ajusta igual. Se puede correr más de una vez: lo ya corregido no vuelve a cumplir la regla.

-- Para ver antes qué se va a corregir:
-- select name, place, purchased_on, qty, unit, price from purchases
-- where unit in ('g', 'ml') and qty > 0 and qty < 20 and price / qty * 1000 > 1000000;

do $$
declare p record;
begin
  for p in
    select * from public.purchases
    where unit in ('g', 'ml') and qty > 0 and qty < 20 and price / qty * 1000 > 1000000
  loop
    update public.purchases set qty = p.qty * 1000 where id = p.id;
    if p.trip_id is not null then
      perform public.adjust_purchase_stock(p.household_id, p.item_id, p.trip_id, p.qty * 1000 - p.qty);
    end if;
    raise notice 'Corregido: % (%): % % → % %', p.name, p.place, p.qty, p.unit, p.qty * 1000, p.unit;
  end loop;
end $$;
