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
