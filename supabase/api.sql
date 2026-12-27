-- =====================================================================
-- Tablero Finora · API para agentes (Supabase / Postgres)
-- Se corre en Supabase → SQL Editor → pegar todo → Run, después de esquema.sql.
-- Se puede volver a correr sin romper nada: no borra datos.
-- =====================================================================

-- ---------- Tokens personales ----------
-- El token se muestra una sola vez al crearlo. Acá queda solo su hash SHA-256
-- (alcanza con un hash rápido: el token tiene 244 bits al azar, no es una contraseña).
create table if not exists public.api_tokens (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  nombre     text not null check (length(nombre) between 1 and 60),
  hash       text not null unique,
  final      text not null,                      -- últimos 4 caracteres, para reconocerlo en la lista
  alcances   text[] not null default '{}' check (alcances <@ array['horas', 'tarjetas']),  -- leer se puede siempre
  creado     timestamptz not null default now(),
  ultimo_uso timestamptz,
  revocado   timestamptz
);
create index if not exists api_tokens_user on public.api_tokens (user_id);

create or replace function public.api_token_crear(p_nombre text, p_alcances text[] default '{}')
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_token text; v_id uuid;
begin
  if not public.es_del_equipo() then raise exception 'Sin permiso' using errcode = '42501'; end if;
  if (select count(*) from public.api_tokens where user_id = auth.uid() and revocado is null) >= 10 then
    raise exception 'Ya tenés 10 tokens activos: revocá alguno antes de crear otro.' using errcode = 'P0001';
  end if;
  v_token := 'fin_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.api_tokens (user_id, nombre, hash, final, alcances)
  values (auth.uid(), trim(p_nombre), encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), right(v_token, 4), coalesce(p_alcances, '{}'))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token);
end;
$$;

create or replace function public.api_token_revocar(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  update public.api_tokens set revocado = coalesce(revocado, now()) where id = p_id and user_id = auth.uid();
  if not found then raise exception 'El token no existe' using errcode = 'P0002'; end if;
end;
$$;

-- La usa solo el servidor de la API. Devuelve null si el token no sirve: no existe, está revocado
-- o su dueño ya no es del equipo. p_anotar = false no escribe nada (vistas previas).
create or replace function public.api_entrar(p_hash text, p_anotar boolean default true)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare t public.api_tokens;
begin
  select a.* into t
    from public.api_tokens a
    join auth.users u on u.id = a.user_id and u.email_confirmed_at is not null
    join public.equipo_permitido p on p.email = lower(u.email)
   where a.hash = p_hash and a.revocado is null;
  if not found then return null; end if;
  if p_anotar and (t.ultimo_uso is null or t.ultimo_uso < now() - interval '1 minute') then
    update public.api_tokens set ultimo_uso = now() where id = t.id;
  end if;
  return jsonb_build_object('usuario', t.user_id, 'alcances', to_jsonb(t.alcances));
end;
$$;

-- ---------- Permisos ----------
-- Cada uno ve solo sus tokens, y nunca el hash. Se crean y revocan con las funciones de arriba.
alter table public.api_tokens enable row level security;
revoke all on public.api_tokens from public, anon, authenticated;
grant select (id, user_id, nombre, final, alcances, creado, ultimo_uso, revocado) on public.api_tokens to authenticated;
drop policy if exists "cada uno ve sus tokens" on public.api_tokens;
create policy "cada uno ve sus tokens" on public.api_tokens for select to authenticated
  using (user_id = (select auth.uid()) and (select public.es_del_equipo()));

revoke all on function public.api_token_crear(text, text[]) from public, anon;
revoke all on function public.api_token_revocar(uuid) from public, anon;
revoke all on function public.api_entrar(text, boolean) from public, anon, authenticated;
grant execute on function public.api_token_crear(text, text[]) to authenticated;
grant execute on function public.api_token_revocar(uuid) to authenticated;
grant execute on function public.api_entrar(text, boolean) to service_role;

-- =====================================================================
-- Escrituras: todas pasan por acá, a nombre del integrante dueño del token
-- =====================================================================

-- p_ops: lista de operaciones; cada una es una lista de escrituras { tipo, col, id, data, visto }.
-- Cada operación se guarda entera o nada, y una que falla no frena a las demás.
--  · crear: solo horas. cambiar: horas y tareas (fusión de primer nivel, como actualizar_doc). Nunca borra.
--  · visto: el `actualizado` que leyó el servidor. Si alguien cambió el documento en el medio, da «conflicto»
--    y el servidor vuelve a leer y reintenta: así no se pisan cambios.
--  · horas: no se guarda una franja superpuesta con otra del mismo integrante (dos pedidos a la vez se ordenan).
create or replace function public.api_guardar(p_usuario uuid, p_ops jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_op jsonb; e jsonb; v_res jsonb := '[]'; v_tocados text[] := '{}'; v_nuevos text[];
  v_previo public.docs; v_data jsonb; v_choca text;
begin
  -- Desde acá auth.uid() es el dueño del token: vale para es_del_equipo() y para docs.actualizado_por
  perform set_config('request.jwt.claims', json_build_object('sub', p_usuario, 'role', 'authenticated')::text, true);
  if not public.es_del_equipo() then raise exception 'Sin permiso' using errcode = '42501'; end if;

  for v_op in select * from jsonb_array_elements(p_ops) loop
    v_nuevos := '{}'; v_choca := null;
    begin
      for e in select * from jsonb_array_elements(v_op) loop
        if not (e->>'col' = 'horas' or (e->>'col' = 'tareas' and e->>'tipo' = 'cambiar')) then
          raise exception 'Escritura no permitida' using errcode = '42501';
        end if;
        if e->>'tipo' = 'crear' then
          v_previo := null; v_data := e->'data';
        else
          select * into v_previo from public.docs where coleccion = e->>'col' and id = e->>'id' for update;
          if not found or (v_previo.actualizado <> (e->>'visto')::timestamptz and not (e->>'col') || '/' || (e->>'id') = any (v_tocados)) then
            raise exception 'conflicto' using errcode = 'FA001';
          end if;
          v_data := v_previo.data || (e->'data');
        end if;
        if e->>'col' = 'horas' and (v_previo.id is null or (v_previo.data->>'inicio', v_previo.data->>'fin') is distinct from (v_data->>'inicio', v_data->>'fin')) then
          perform pg_advisory_xact_lock(hashtextextended('horas:' || (v_data->>'miembro'), 0));
          select id into v_choca from public.docs
           where coleccion = 'horas' and id <> e->>'id' and data->>'miembro' = v_data->>'miembro'
             and (data->>'inicio')::timestamptz < (v_data->>'fin')::timestamptz
             and (data->>'fin')::timestamptz > (v_data->>'inicio')::timestamptz
           order by data->>'inicio' limit 1;
          if v_choca is not null then raise exception 'superpuesta' using errcode = 'FA002'; end if;
        end if;
        if e->>'tipo' = 'crear' then
          insert into public.docs (coleccion, id, data) values (e->>'col', e->>'id', v_data);
        else
          update public.docs set data = v_data where coleccion = e->>'col' and id = e->>'id';
        end if;
        v_nuevos := v_nuevos || ((e->>'col') || '/' || (e->>'id'));
      end loop;
      v_tocados := v_tocados || v_nuevos;
      v_res := v_res || '[{"ok": true}]'::jsonb;
    exception
      when sqlstate 'FA001' then v_res := v_res || '[{"error": "conflicto"}]'::jsonb;
      when sqlstate 'FA002' then v_res := v_res || jsonb_build_array(jsonb_build_object('error', 'superpuesta', 'id', v_choca));
    end;
  end loop;
  return v_res;
end;
$$;

-- ---------- Idempotencia ----------
-- Un reintento con la misma Idempotency-Key devuelve la primera respuesta, sin volver a guardar. Vale 7 días.
create table if not exists public.api_idempotencia (
  user_id   uuid not null references auth.users (id) on delete cascade,
  clave     text not null check (length(clave) between 1 and 200),
  huella    text not null,             -- hash del pedido: la misma clave con otro pedido es un error
  respuesta jsonb,                     -- null: todavía en proceso (o el servidor se cortó)
  creado    timestamptz not null default now(),
  primary key (user_id, clave)
);
alter table public.api_idempotencia enable row level security;
revoke all on public.api_idempotencia from public, anon, authenticated;

-- null: la clave es nueva y quedó tomada
create or replace function public.api_idem_tomar(p_usuario uuid, p_clave text, p_huella text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare x public.api_idempotencia;
begin
  delete from public.api_idempotencia where creado < now() - interval '7 days';
  insert into public.api_idempotencia (user_id, clave, huella) values (p_usuario, p_clave, p_huella) on conflict do nothing;
  if found then return null; end if;
  select * into x from public.api_idempotencia where user_id = p_usuario and clave = p_clave;
  return jsonb_build_object('igual', x.huella = p_huella, 'respuesta', x.respuesta);
end;
$$;
-- Con p_respuesta null libera la clave: no se guardó nada y se puede corregir y reintentar
create or replace function public.api_idem_cerrar(p_usuario uuid, p_clave text, p_respuesta jsonb)
returns void
language sql security definer set search_path = public
as $$
  delete from public.api_idempotencia where p_respuesta is null and user_id = p_usuario and clave = p_clave;
  update public.api_idempotencia set respuesta = p_respuesta where p_respuesta is not null and user_id = p_usuario and clave = p_clave;
$$;

revoke all on function public.api_guardar(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.api_idem_tomar(uuid, text, text) from public, anon, authenticated;
revoke all on function public.api_idem_cerrar(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.api_guardar(uuid, jsonb) to service_role;
grant execute on function public.api_idem_tomar(uuid, text, text) to service_role;
grant execute on function public.api_idem_cerrar(uuid, text, jsonb) to service_role;
