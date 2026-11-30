-- =====================================================================
-- Tablero Finora · Planning poker (Supabase / Postgres)
-- Se corre en Supabase → SQL Editor → pegar todo → Run, después de esquema.sql.
-- Se puede volver a correr sin romper nada: no borra datos.
--
-- Reglas que cuida el servidor (no se pueden saltear desde el navegador):
--  · el reloj lo fija la base: vence = now() + duración, y rechaza los votos fuera de plazo;
--  · los votos no se pueden leer hasta el revelado (cada uno ve solo el suyo);
--  · el quinto voto y el vencimiento no generan dos resultados (fila bloqueada y estado);
--  · la estimación y la etiqueta del sprint se guardan en la tarea en la misma transacción
--    que el resultado: si falla, no se guarda nada y la sesión no avanza.
-- La regla de votación (qué valor se guarda o si hay segunda ronda) la calcula el tablero
-- con los votos ya revelados; como todos calculan lo mismo, vale el primero que llega.
-- =====================================================================

create table if not exists public.poker_sesiones (
  id            uuid primary key default gen_random_uuid(),
  sprint        text not null,                       -- id del sprint (sprint-N): la etiqueta que reciben las tareas
  estado        text not null default 'preparacion' check (estado in
                ('preparacion', 'sala', 'lectura', 'votando', 'revelado', 'discusion', 'avance', 'pausa', 'resumen', 'cerrada')),
  version       integer not null default 0,          -- sube con cada cambio: dos cambios simultáneos no se pisan
  tarea_actual  uuid,                                -- poker_tareas.id
  duracion      integer not null default 15 check (duracion between 5 and 120),  -- segundos del reloj
  hasta         timestamptz,                         -- fin de la fase actual: reloj, debate, pausa o avance
  despues       text check (despues in ('avance', 'discusion')),  -- qué sigue al terminar la pausa del ☕
  participantes text[] not null default '{}',        -- ids de los integrantes que votan
  capacidad     numeric,                             -- horas disponibles del sprint al abrir la sala
  creada_por    text,
  creada        timestamptz not null default now(),
  cerrada       timestamptz,
  actualizado   timestamptz not null default now()
);
-- Una sola sesión abierta a la vez
create unique index if not exists poker_una_abierta on public.poker_sesiones ((true)) where estado <> 'cerrada';

create table if not exists public.poker_tareas (
  id          uuid primary key default gen_random_uuid(),
  sesion      uuid not null references public.poker_sesiones (id) on delete cascade,
  tarea       text not null,                         -- id de la tarea en el tablero
  orden       integer not null default 0,
  estado      text not null default 'pendiente' check (estado in ('pendiente', 'estimada', 'pospuesta')),
  estimacion  integer check (estimacion in (1, 2, 3, 5, 8, 13)),
  anterior    numeric,                               -- estimación que tenía la tarea al entrar a la sesión
  tipo        text,                                  -- tipo de trabajo de la tarea (para comparar después)
  excepcion   boolean not null default false,        -- entró con excepción de DoR
  regla       text not null default 'primera' check (regla in ('primera', 'segunda')),  -- regla de la próxima ronda
  estimada    timestamptz,
  unique (sesion, tarea)
);
create index if not exists poker_tareas_sesion on public.poker_tareas (sesion);

create table if not exists public.poker_rondas (
  id            uuid primary key default gen_random_uuid(),
  sesion        uuid not null references public.poker_sesiones (id) on delete cascade,
  tarea         uuid not null references public.poker_tareas (id) on delete cascade,
  numero        integer not null,
  regla         text not null check (regla in ('primera', 'segunda')),
  inicio        timestamptz not null default now(),
  vence         timestamptz not null,
  estado        text not null default 'abierta' check (estado in ('abierta', 'revelada')),
  participantes text[] not null,
  votaron       text[] not null default '{}',        -- quiénes ya votaron (sin el valor)
  votos         jsonb,                               -- { integrante: carta }: null hasta el revelado
  resultado     jsonb,                               -- { tipo: 'guardar' | 'debate', valor, regla, motivo }
  revelada      timestamptz,
  unique (tarea, numero)
);
create index if not exists poker_rondas_sesion on public.poker_rondas (sesion);

-- Los votos: nadie los lee directo salvo el propio; se copian a poker_rondas.votos al revelar
create table if not exists public.poker_votos (
  ronda      uuid not null references public.poker_rondas (id) on delete cascade,
  integrante text not null,
  carta      text not null check (carta in ('1', '2', '3', '5', '8', '13', '?', 'cafe')),
  en         timestamptz not null default now(),
  primary key (ronda, integrante)
);

-- ---------- Funciones ----------
-- El integrante del tablero que corresponde a quien está conectado
create or replace function public.poker_yo()
returns text
language sql stable security definer set search_path = public
as $$
  select id from public.docs
   where coleccion = 'integrantes' and data->>'userId' = auth.uid()::text
   limit 1;
$$;

create or replace function public.poker_control()
returns text
language plpgsql stable security definer set search_path = public
as $$
declare v text;
begin
  if not public.es_del_equipo() then raise exception 'Sin permiso' using errcode = '42501'; end if;
  v := public.poker_yo();
  if v is null then raise exception 'Primero sumate al tablero con tu perfil.' using errcode = '42501'; end if;
  return v;
end;
$$;

-- Hora del servidor: el tablero la usa para que todos vean la misma cuenta regresiva
create or replace function public.poker_ahora()
returns timestamptz
language sql stable
as $$ select now(); $$;

create or replace function public.poker_crear(p_sprint text, p_participantes text[], p_duracion integer default 15)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_yo text; v_id uuid;
begin
  v_yo := public.poker_control();
  if exists (select 1 from public.poker_sesiones where estado <> 'cerrada') then
    raise exception 'Ya hay una sesión de planning poker abierta.' using errcode = 'P0001';
  end if;
  insert into public.poker_sesiones (sprint, participantes, duracion, creada_por)
  values (p_sprint, coalesce(p_participantes, '{}'), coalesce(p_duracion, 15), v_yo)
  returning id into v_id;
  return v_id;
end;
$$;

-- Cambia la sesión. Si p_version no coincide (otro se adelantó), no hace nada.
-- p_cambios: estado, tarea_actual, sprint, duracion, participantes, capacidad, despues,
--            segundos (hasta = ahora + segundos), sin_hasta (hasta = null),
--            esperar (solo si ya pasó `hasta`: para los cambios automáticos).
-- p_tarea: { id, estado, regla } de una tarea de la sesión, en la misma transacción.
create or replace function public.poker_mover(p_sesion uuid, p_version integer, p_cambios jsonb, p_tarea jsonb default null)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare s public.poker_sesiones; c jsonb := coalesce(p_cambios, '{}');
begin
  perform public.poker_control();
  select * into s from public.poker_sesiones where id = p_sesion for update;
  if not found then raise exception 'La sesión no existe' using errcode = 'P0002'; end if;
  if s.estado = 'cerrada' then return false; end if;
  if p_version is not null and s.version <> p_version then return false; end if;
  if c ? 'esperar' and s.hasta is not null and now() < s.hasta then return false; end if;
  -- A votar solo se entra con poker_abrir_ronda, y al revelado con el último voto o el reloj
  if c->>'estado' in ('votando', 'revelado') then raise exception 'Cambio de estado inválido' using errcode = '22023'; end if;

  if c ? 'estado' then s.estado := c->>'estado'; end if;
  if c ? 'tarea_actual' then s.tarea_actual := nullif(c->>'tarea_actual', '')::uuid; end if;
  if c ? 'sprint' then s.sprint := c->>'sprint'; end if;
  if c ? 'duracion' then s.duracion := (c->>'duracion')::integer; end if;
  if c ? 'participantes' then s.participantes := array(select jsonb_array_elements_text(c->'participantes')); end if;
  if c ? 'capacidad' then s.capacidad := (c->>'capacidad')::numeric; end if;
  if c ? 'despues' then s.despues := c->>'despues'; end if;
  if c ? 'segundos' then s.hasta := now() + make_interval(secs => (c->>'segundos')::numeric);
  elsif c ? 'sin_hasta' or c ? 'estado' then s.hasta := null; end if;
  if s.estado = 'cerrada' then s.cerrada := now(); end if;

  update public.poker_sesiones
     set estado = s.estado, tarea_actual = s.tarea_actual, sprint = s.sprint, duracion = s.duracion,
         participantes = s.participantes, capacidad = s.capacidad, despues = s.despues, hasta = s.hasta,
         cerrada = s.cerrada, version = s.version + 1, actualizado = now()
   where id = p_sesion;

  -- Si se dejó una votación a medias (se pospuso o se cambió de tarea), se cierra sin resultado: sus votos quedan en el historial
  if s.estado <> 'votando' then
    update public.poker_rondas
       set estado = 'revelada', revelada = now(),
           votos = coalesce((select jsonb_object_agg(v.integrante, v.carta) from public.poker_votos v where v.ronda = poker_rondas.id), '{}'::jsonb)
     where sesion = p_sesion and estado = 'abierta';
  end if;

  if p_tarea is not null then
    update public.poker_tareas
       set estado = coalesce(p_tarea->>'estado', estado), regla = coalesce(p_tarea->>'regla', regla)
     where id = (p_tarea->>'id')::uuid and sesion = p_sesion;
  end if;
  return true;
end;
$$;

-- Abre una ronda de votación para la tarea actual: el reloj lo fija el servidor
create or replace function public.poker_abrir_ronda(p_sesion uuid, p_version integer, p_esperar boolean default false)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare s public.poker_sesiones; t public.poker_tareas; v_id uuid; v_num integer;
begin
  perform public.poker_control();
  select * into s from public.poker_sesiones where id = p_sesion for update;
  if not found then raise exception 'La sesión no existe' using errcode = 'P0002'; end if;
  if s.version <> p_version or s.estado not in ('lectura', 'discusion', 'revelado') then return null; end if;
  if p_esperar and s.hasta is not null and now() < s.hasta then return null; end if;
  select * into t from public.poker_tareas where id = s.tarea_actual;
  if not found then raise exception 'No hay una tarea elegida' using errcode = 'P0002'; end if;
  if cardinality(s.participantes) = 0 then raise exception 'La sesión no tiene participantes' using errcode = 'P0001'; end if;
  select coalesce(max(numero), 0) + 1 into v_num from public.poker_rondas where tarea = t.id;
  insert into public.poker_rondas (sesion, tarea, numero, regla, vence, participantes)
  values (s.id, t.id, v_num, t.regla, now() + make_interval(secs => s.duracion), s.participantes)
  returning id into v_id;
  update public.poker_sesiones
     set estado = 'votando', hasta = now() + make_interval(secs => s.duracion), version = version + 1, actualizado = now()
   where id = s.id;
  return v_id;
end;
$$;

-- Revela una ronda (uso interno): copia los votos y pasa la sesión a «revelado»
create or replace function public.poker_cerrar_ronda(p_ronda uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare r public.poker_rondas;
begin
  update public.poker_rondas
     set estado = 'revelada', revelada = now(),
         votos = coalesce((select jsonb_object_agg(integrante, carta) from public.poker_votos where ronda = p_ronda), '{}'::jsonb)
   where id = p_ronda and estado = 'abierta'
  returning * into r;
  if not found then return; end if;
  update public.poker_sesiones
     set estado = 'revelado', hasta = null, version = version + 1, actualizado = now()
   where id = r.sesion and tarea_actual = r.tarea and estado = 'votando';
end;
$$;

-- Votar (o cambiar el voto) mientras la ronda esté abierta. El último voto que falta la revela.
create or replace function public.poker_votar(p_ronda uuid, p_carta text)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare v_yo text; r public.poker_rondas; v_votaron text[];
begin
  v_yo := public.poker_control();
  select * into r from public.poker_rondas where id = p_ronda for update;
  if not found then raise exception 'La ronda no existe' using errcode = 'P0002'; end if;
  if r.estado <> 'abierta' then raise exception 'La votación ya se cerró.' using errcode = 'P0001'; end if;
  if now() > r.vence then raise exception 'El tiempo para votar terminó.' using errcode = 'P0001'; end if;
  if not (v_yo = any (r.participantes)) then raise exception 'No participás de esta sesión.' using errcode = '42501'; end if;
  insert into public.poker_votos (ronda, integrante, carta) values (p_ronda, v_yo, p_carta)
  on conflict (ronda, integrante) do update set carta = excluded.carta, en = now();
  select array_agg(integrante order by en) into v_votaron from public.poker_votos where ronda = p_ronda;
  update public.poker_rondas set votaron = v_votaron where id = p_ronda;
  if (select count(*) from unnest(r.participantes) p where p = any (v_votaron)) >= cardinality(r.participantes) then
    perform public.poker_cerrar_ronda(p_ronda);
  end if;
  return true;
end;
$$;

-- Revela la ronda si ya venció el reloj o si votaron todos. Si ya estaba revelada, no hace nada.
create or replace function public.poker_revelar(p_ronda uuid)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare r public.poker_rondas;
begin
  perform public.poker_control();
  select * into r from public.poker_rondas where id = p_ronda for update;
  if not found or r.estado <> 'abierta' then return false; end if;
  if now() < r.vence and (select count(*) from unnest(r.participantes) p where p = any (r.votaron)) < cardinality(r.participantes) then
    return false;
  end if;
  perform public.poker_cerrar_ronda(p_ronda);
  return true;
end;
$$;

-- Guarda el resultado de una ronda revelada. Si es «guardar», en la misma transacción:
-- la estimación y la etiqueta del sprint en la tarea, y la sesión pasa al avance (o a la pausa del ☕).
-- p_resultado: { tipo: 'guardar' | 'debate', valor, regla, motivo, listo_por }
create or replace function public.poker_resolver(p_ronda uuid, p_resultado jsonb)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_yo text; r public.poker_rondas; s public.poker_sesiones; t public.poker_tareas;
  v_tipo text := p_resultado->>'tipo'; v_valor integer; v_cafe boolean; v_actual boolean;
  v_data jsonb; v_etq jsonb; v_hist jsonb; v_ahora text;
begin
  v_yo := public.poker_control();
  select * into r from public.poker_rondas where id = p_ronda for update;
  if not found or r.estado <> 'revelada' or r.resultado is not null then return false; end if;
  if v_tipo not in ('guardar', 'debate') then raise exception 'Resultado inválido' using errcode = '22023'; end if;
  select * into s from public.poker_sesiones where id = r.sesion for update;
  select * into t from public.poker_tareas where id = r.tarea for update;
  v_cafe := exists (select 1 from jsonb_each_text(coalesce(r.votos, '{}')) x where x.value = 'cafe');
  v_actual := s.estado = 'revelado' and s.tarea_actual = r.tarea;

  if v_tipo = 'guardar' then
    v_valor := (p_resultado->>'valor')::integer;
    if v_valor is null or v_valor not in (1, 2, 3, 5, 8, 13) then raise exception 'Estimación inválida' using errcode = '22023'; end if;
  end if;

  update public.poker_rondas set resultado = p_resultado where id = p_ronda;
  if not v_actual then return true; end if;   -- la sesión ya siguió (se pospuso o se volvió atrás): queda en el historial

  if v_tipo = 'guardar' then
    select data into v_data from public.docs where coleccion = 'tareas' and id = t.tarea for update;
    if not found then raise exception 'La tarea ya no existe en el tablero.' using errcode = 'P0002'; end if;
    v_ahora := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
    -- Etiquetas: se saca cualquier otro sprint y se pone el de la sesión
    select coalesce(jsonb_agg(e), '[]'::jsonb) into v_etq
      from jsonb_array_elements_text(case when jsonb_typeof(v_data->'etiquetas') = 'array' then v_data->'etiquetas' else '[]'::jsonb end) e
     where e !~ '^sprint-[0-9]+$';
    v_etq := v_etq || to_jsonb(s.sprint);
    -- Historial: se agrega el evento y quedan los últimos 40
    v_hist := (case when jsonb_typeof(v_data->'historial') = 'array' then v_data->'historial' else '[]'::jsonb end)
      || jsonb_build_array(jsonb_build_object('en', v_ahora, 'quien', null, 'por', 'poker',
           'que', format('la estimó en %s pts en el planning poker (ronda %s)', v_valor, r.numero)));
    select jsonb_agg(e order by i) into v_hist
      from jsonb_array_elements(v_hist) with ordinality x(e, i)
     where i > jsonb_array_length(v_hist) - 40;
    v_data := jsonb_build_object('estimacion', v_valor, 'etiquetas', v_etq, 'historial', v_hist,
      'paraRevisar', v_valor = 13, 'actualizadaEn', v_ahora);
    -- Con la estimación cumple la DoR: queda Lista (el PO la eligió para la sesión)
    if coalesce((p_resultado->>'listo_por'), '') <> '' then
      v_data := v_data || jsonb_build_object('dorOk', jsonb_build_object('por', p_resultado->>'listo_por', 'en', v_ahora, 'via', 'poker'));
    end if;
    update public.docs set data = data || v_data where coleccion = 'tareas' and id = t.tarea;

    update public.poker_tareas set estado = 'estimada', estimacion = v_valor, estimada = now(), regla = 'primera' where id = t.id;
    update public.poker_sesiones
       set estado = case when v_cafe then 'pausa' else 'avance' end,
           despues = case when v_cafe then 'avance' else null end,
           hasta = now() + make_interval(secs => case when v_cafe then 180 else 5 end),
           version = version + 1, actualizado = now()
     where id = s.id;
  else
    update public.poker_tareas set regla = coalesce(p_resultado->>'regla', regla) where id = t.id;
    update public.poker_sesiones
       set estado = case when v_cafe then 'pausa' else 'discusion' end,
           despues = case when v_cafe then 'discusion' else null end,
           hasta = now() + make_interval(secs => case when v_cafe then 180 else 60 end),
           version = version + 1, actualizado = now()
     where id = s.id;
  end if;
  return true;
end;
$$;

-- ---------- Permisos ----------
revoke all on public.poker_sesiones, public.poker_tareas, public.poker_rondas, public.poker_votos from anon;
revoke all on public.poker_sesiones, public.poker_tareas, public.poker_rondas, public.poker_votos from authenticated;
grant select on public.poker_sesiones, public.poker_rondas to authenticated;
grant select, insert, update, delete on public.poker_tareas to authenticated;
grant select on public.poker_votos to authenticated;

alter table public.poker_sesiones enable row level security;
alter table public.poker_tareas enable row level security;
alter table public.poker_rondas enable row level security;
alter table public.poker_votos enable row level security;

drop policy if exists "equipo lee sesiones" on public.poker_sesiones;
drop policy if exists "equipo lee rondas" on public.poker_rondas;
drop policy if exists "equipo arma tareas" on public.poker_tareas;
drop policy if exists "cada uno ve su voto" on public.poker_votos;
create policy "equipo lee sesiones" on public.poker_sesiones for select to authenticated using ((select public.es_del_equipo()));
create policy "equipo lee rondas"   on public.poker_rondas   for select to authenticated using ((select public.es_del_equipo()));
-- Las tareas de la sesión se arman desde el tablero (preparación): el equipo las agrega, ordena y quita
create policy "equipo arma tareas"  on public.poker_tareas   for all    to authenticated
  using ((select public.es_del_equipo())) with check ((select public.es_del_equipo()));
-- Votos ocultos: cada uno ve solo el suyo (para recuperarlo si recarga la página)
create policy "cada uno ve su voto" on public.poker_votos    for select to authenticated
  using ((select public.es_del_equipo()) and integrante = (select public.poker_yo()));

revoke all on function public.poker_yo() from public, anon;
revoke all on function public.poker_control() from public, anon, authenticated;
revoke all on function public.poker_ahora() from public, anon;
revoke all on function public.poker_crear(text, text[], integer) from public, anon;
revoke all on function public.poker_mover(uuid, integer, jsonb, jsonb) from public, anon;
revoke all on function public.poker_abrir_ronda(uuid, integer, boolean) from public, anon;
revoke all on function public.poker_cerrar_ronda(uuid) from public, anon, authenticated;
revoke all on function public.poker_votar(uuid, text) from public, anon;
revoke all on function public.poker_revelar(uuid) from public, anon;
revoke all on function public.poker_resolver(uuid, jsonb) from public, anon;
grant execute on function public.poker_yo() to authenticated;
grant execute on function public.poker_ahora() to authenticated;
grant execute on function public.poker_crear(text, text[], integer) to authenticated;
grant execute on function public.poker_mover(uuid, integer, jsonb, jsonb) to authenticated;
grant execute on function public.poker_abrir_ronda(uuid, integer, boolean) to authenticated;
grant execute on function public.poker_votar(uuid, text) to authenticated;
grant execute on function public.poker_revelar(uuid) to authenticated;
grant execute on function public.poker_resolver(uuid, jsonb) to authenticated;

-- ---------- Tiempo real (los votos no: se ven al revelar, desde poker_rondas) ----------
alter table public.poker_sesiones replica identity full;
alter table public.poker_tareas replica identity full;
alter table public.poker_rondas replica identity full;
do $$ begin alter publication supabase_realtime add table public.poker_sesiones; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.poker_tareas; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.poker_rondas; exception when duplicate_object then null; end $$;
