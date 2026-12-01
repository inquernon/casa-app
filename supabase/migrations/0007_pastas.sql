-- 0007 · La pasta se divide en tres artículos: pasta larga, pasta corta y pasta para sopa.
-- El artículo "Pasta" que ya existía pasa a llamarse "Pasta larga" (conserva su historial y su despensa).
-- Se puede correr más de una vez.

-- Catálogo de referencia
update public.catalog_defaults
set name = 'Pasta larga', aliases = '{pasta,espagueti,spaghetti,fideos largos}', buy_qty = 1000,
    buy_label = '2 paquetes de 500 g'
where name = 'Pasta';
insert into public.catalog_defaults (name, aliases, grp, unit, buy_qty, buy_label, every_days, place, pocket, note)
values ('Pasta corta', '{macarrones,tornillos,penne,coditos grandes}', 'Harina', 'g', 500, '1 paquete de 500 g', 30, 'D1', 'mercado', '')
on conflict (name) do nothing;
update public.catalog_defaults set grp = 'Harina' where name = 'Pasta para sopa';

-- Artículos de cada casa
update public.items
set name = 'Pasta larga', buy_qty = 1000, buy_label = '2 paquetes de 500 g',
    note = case when note = '' then 'Espagueti: para la boloñesa' else note end
where public.norm_name(name) = 'pasta';

insert into public.items (household_id, name, grp, unit, buy_qty, buy_label, every_days, pocket, place, note, sort)
select l.household_id, 'Pasta corta', 'Harina', 'g', 500, '1 paquete de 500 g', 30, 'mercado', l.place,
       'Macarrones o tornillos: para la pasta con pollo', l.sort
from public.items l
where l.name = 'Pasta larga'
  and not exists (select 1 from public.items x where x.household_id = l.household_id and public.norm_name(x.name) = 'pasta corta');

update public.items set grp = 'Harina' where public.norm_name(name) = 'pasta para sopa' and grp <> 'Harina';

-- La pasta con champiñones y pollo usa pasta corta
update public.recipe_ingredients ri
set item_id = c.id
from public.recipes r, public.items l, public.items c
where ri.recipe_id = r.id and r.name = 'Pasta con champiñones y pollo'
  and ri.item_id = l.id and l.name = 'Pasta larga'
  and c.household_id = r.household_id and c.name = 'Pasta corta';

-- Recetas de referencia (para casas nuevas)
update public.recipe_defaults
set ingredients = replace(ingredients::text, '"names": ["Pasta"]', '"names": ["Pasta larga"]')::jsonb
where name = 'Pasta boloñesa suave';
update public.recipe_defaults
set ingredients = replace(replace(ingredients::text, '"names": ["Pasta"]', '"names": ["Pasta corta"]'), '"key": "pasta"', '"key": "pasta_corta"')::jsonb
where name = 'Pasta con champiñones y pollo';

-- Casas nuevas: el catálogo inicial trae "Pasta"; se renombra antes de cargar el menú
create or replace function public.create_household_v2(p_name text, p_display_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare hh uuid;
begin
  hh := create_household(p_name, p_display_name);
  update items set name = 'Pasta larga', buy_qty = 1000, buy_label = '2 paquetes de 500 g'
  where household_id = hh and norm_name(name) = 'pasta';
  perform seed_catalog(hh);
  update items set grp = 'Harina' where household_id = hh and norm_name(name) = 'pasta para sopa';
  perform seed_menu(hh);
  return hh;
end $$;
grant execute on function public.create_household_v2(text, text) to authenticated;
