-- 0006 · Calendario: pagos, mercados, tareas y recordatorios (con repetición), registro automático de la casa
-- y enlace privado para Google Calendar (alertas 3, 2 y 1 días antes y el mismo día).
-- Un evento repetido se guarda una sola vez; cada vez que se cumple queda en event_done.
-- Al marcar un pago como hecho, la app puede anotar el gasto en Dinero de quien lo pagó.
-- Se puede correr más de una vez.

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  kind text not null default 'pago' check (kind in ('pago', 'mercado', 'tarea', 'recordatorio')),
  title text not null check (btrim(title) <> ''),
  start_date date not null,                                -- primera fecha (o la única)
  repeat text not null default 'no' check (repeat in ('no', 'semanal', 'quincenal', 'mensual', 'anual')),
  until_date date,                                         -- última fecha posible (null = sin fin)
  amount numeric check (amount is null or amount >= 0),    -- valor de referencia del pago
  amount_fixed boolean not null default true,              -- false = el valor cambia cada vez (servicios)
  category text not null default 'Otro',                   -- categoría de gasto en Dinero
  assignee uuid references auth.users(id) on delete set null,  -- null = los dos
  private boolean not null default false,                  -- true = solo lo ve quien lo creó
  note text not null default '',
  active boolean not null default true,
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists events_household on public.events (household_id);

create table if not exists public.event_done (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  occurrence date not null,                                -- fecha de la repetición que se cumplió
  done_by uuid default auth.uid() references auth.users(id) on delete set null,
  done_on date not null default public.today_co(),
  amount numeric check (amount is null or amount >= 0),
  money_tx_id uuid references public.money_tx(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (event_id, occurrence)
);

-- Visibilidad: los eventos privados solo los ve quien los creó
create or replace function public.can_see_event(e uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from events where id = e and is_member(household_id) and (not private or created_by = auth.uid()))
$$;

alter table public.events enable row level security;
alter table public.event_done enable row level security;
drop policy if exists "calendario: ver" on public.events;
create policy "calendario: ver" on public.events for select
  using (is_member(household_id) and (not private or created_by = auth.uid()));
drop policy if exists "calendario: crear" on public.events;
create policy "calendario: crear" on public.events for insert
  with check (is_member(household_id) and created_by = auth.uid());
drop policy if exists "calendario: editar" on public.events;
create policy "calendario: editar" on public.events for update
  using (is_member(household_id) and (not private or created_by = auth.uid()))
  with check (is_member(household_id) and (not private or created_by = auth.uid()));
drop policy if exists "calendario: borrar" on public.events;
create policy "calendario: borrar" on public.events for delete
  using (is_member(household_id) and (not private or created_by = auth.uid()));
drop policy if exists "calendario: cumplidos" on public.event_done;
create policy "calendario: cumplidos" on public.event_done for all
  using (is_member(household_id) and can_see_event(event_id))
  with check (is_member(household_id) and can_see_event(event_id));

-- ---------- Registro automático de la casa ----------
create table if not exists public.house_log (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  log_date date not null default public.today_co(),
  kind text not null check (kind in ('mercado', 'acabando', 'agotado', 'preparacion')),
  text text not null,
  ref_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists house_log_day on public.house_log (household_id, log_date desc);
alter table public.house_log enable row level security;
drop policy if exists "registro: ver" on public.house_log;
create policy "registro: ver" on public.house_log for select using (is_member(household_id));
-- Solo escriben los disparadores (security definer); nadie lo edita a mano.

create or replace function public.log_trip() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into house_log (household_id, log_date, kind, text, ref_id)
  values (new.household_id, new.trip_date, 'mercado',
          'Mercado guardado: ' || new.item_count || ' artículos, $' || replace(to_char(new.total, 'FM999,999,999,990'), ',', '.') ||
          case when cardinality(new.places) > 0 then ' en ' || array_to_string(new.places, ', ') else '' end, new.id);
  return new;
end $$;
drop trigger if exists log_trip on public.shopping_trips;
create trigger log_trip after insert on public.shopping_trips for each row execute function public.log_trip();

create or replace function public.log_running_low() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.running_low and not old.running_low then
    insert into house_log (household_id, kind, text, ref_id)
    values (new.household_id, 'acabando', new.name || ' se está acabando', new.id);
  end if;
  return new;
end $$;
drop trigger if exists log_running_low on public.items;
create trigger log_running_low after update of running_low on public.items for each row execute function public.log_running_low();

-- Agotado: un movimiento de salida deja la despensa en 0 (antes había algo)
create or replace function public.log_out_of_stock() returns trigger
language plpgsql security definer set search_path = public as $$
declare after_qty numeric; nm text;
begin
  if new.delta >= 0 or new.item_id is null then return new; end if;
  select coalesce(sum(delta), 0) into after_qty from stock_movements where item_id = new.item_id;
  if after_qty <= 0 and after_qty - new.delta > 0 then
    select name into nm from items where id = new.item_id;
    insert into house_log (household_id, kind, text, ref_id)
    values (new.household_id, 'agotado', nm || ' se agotó', new.item_id);
  end if;
  return new;
end $$;
drop trigger if exists log_out_of_stock on public.stock_movements;
create trigger log_out_of_stock after insert on public.stock_movements for each row execute function public.log_out_of_stock();

create or replace function public.log_meal() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into house_log (household_id, log_date, kind, text, ref_id)
    values (new.household_id, new.log_date, 'preparacion',
            'Preparado (' || replace(new.meal, '_', ' ') || '): ' || coalesce(nullif(new.title, ''), 'comida'), new.id);
    return new;
  end if;
  delete from house_log where ref_id = old.id and kind = 'preparacion';
  return old;
end $$;
drop trigger if exists log_meal on public.meal_logs;
create trigger log_meal after insert or delete on public.meal_logs for each row execute function public.log_meal();

revoke execute on function public.log_trip(), public.log_running_low(), public.log_out_of_stock(), public.log_meal() from public, authenticated;

-- Lo que ya había pasado: mercados guardados
insert into public.house_log (household_id, log_date, kind, text, ref_id)
select t.household_id, t.trip_date, 'mercado',
       'Mercado guardado: ' || t.item_count || ' artículos, $' || replace(to_char(t.total, 'FM999,999,999,990'), ',', '.') ||
       case when cardinality(t.places) > 0 then ' en ' || array_to_string(t.places, ', ') else '' end, t.id
from public.shopping_trips t
where not exists (select 1 from public.house_log l where l.ref_id = t.id and l.kind = 'mercado');

do $$
declare t text;
begin
  foreach t in array array['events', 'event_done', 'house_log'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- ---------- Enlace privado para Google Calendar ----------
-- Un enlace por persona: trae los eventos de la casa y los privados de esa persona.
-- Solo la persona ve su enlace; quien lo tenga puede leer ese calendario, por eso se puede cambiar.
create table if not exists public.ics_tokens (
  user_id uuid primary key references auth.users(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table public.ics_tokens enable row level security;
drop policy if exists "enlace: solo el dueño" on public.ics_tokens;
create policy "enlace: solo el dueño" on public.ics_tokens for select using (user_id = auth.uid());

create or replace function public.ics_token(p_household uuid, p_renew boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  if not is_member(p_household) then raise exception 'Sin acceso a este hogar'; end if;
  insert into ics_tokens (user_id, household_id) values (auth.uid(), p_household)
  on conflict (user_id) do update set household_id = excluded.household_id,
    token = case when p_renew then gen_random_uuid() else ics_tokens.token end
  returning token into t;
  return t;
end $$;
revoke execute on function public.ics_token(uuid, boolean) from public;
grant execute on function public.ics_token(uuid, boolean) to authenticated;

-- Fechas de un evento (misma regla que la app: mensual y anual se ajustan al último día del mes)
create or replace function public.event_dates(e public.events, p_from date, p_to date) returns setof date
language sql stable set search_path = public as $$
  with n as (
    select g as k from generate_series(0, case e.repeat when 'no' then 0 when 'semanal' then 600 when 'quincenal' then 300
                                                     when 'mensual' then 150 else 15 end) g
  ), d as (
    select case e.repeat
      when 'semanal' then e.start_date + 7 * k
      when 'quincenal' then e.start_date + 15 * k
      when 'mensual' then (date_trunc('month', e.start_date) + make_interval(months => k))::date
        + least(extract(day from e.start_date)::int,
                extract(day from (date_trunc('month', e.start_date) + make_interval(months => k + 1) - interval '1 day'))::int) - 1
      when 'anual' then (date_trunc('month', e.start_date) + make_interval(years => k))::date
        + least(extract(day from e.start_date)::int,
                extract(day from (date_trunc('month', e.start_date) + make_interval(years => k, months => 1) - interval '1 day'))::int) - 1
      else e.start_date end as day
    from n
  )
  select day from d
  where e.active and day between p_from and least(p_to, coalesce(e.until_date, p_to))
$$;

-- Lo que va al calendario de Google: desde hace 30 días hasta dentro de 13 meses, sin lo ya cumplido.
create or replace function public.ics_items(p_token uuid)
returns table (uid text, day date, kind text, title text, description text)
language sql stable security definer set search_path = public as $$
  with me as (select user_id, household_id from ics_tokens where token = p_token)
  select e.id || '-' || to_char(d, 'YYYYMMDD'),
         d,
         e.kind,
         case e.kind when 'pago' then 'Pagar: ' when 'mercado' then 'Mercar: ' else '' end || e.title
           || case when e.kind = 'pago' and e.amount is not null
                   then ' (' || case when e.amount_fixed then '' else '≈ ' end || '$' || replace(to_char(e.amount, 'FM999,999,999,990'), ',', '.') || ')'
                   else '' end,
         concat_ws(E'\n',
           nullif(e.note, ''),
           (select 'Responsable: ' || m.display_name from household_members m where m.user_id = e.assignee and m.household_id = e.household_id),
           'Márcalo como hecho en la app de la casa.')
  from me
  join events e on e.household_id = me.household_id and (not e.private or e.created_by = me.user_id)
  cross join lateral event_dates(e, today_co() - 30, today_co() + 400) d
  where not exists (select 1 from event_done x where x.event_id = e.id and x.occurrence = d)
  order by d
$$;
revoke execute on function public.ics_items(uuid) from public;
grant execute on function public.ics_items(uuid) to anon, authenticated;
