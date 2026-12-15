-- ============================================================================
-- PRUEBA de avisos de transferencias BanCoppel (SOLO PRUEBAS)
-- Tablas aparte para poder borrarlas sin tocar nada de CrediPhone.
-- Para quitar la prueba:
--   drop table if exists public.prueba_transferencias;
--   drop table if exists public.prueba_transferencias_llaves;
-- ============================================================================

create table if not exists public.prueba_transferencias (
  id             uuid primary key default gen_random_uuid(),
  recibido_at    timestamptz not null default now(),
  aviso_at       timestamptz,
  app            text,
  titulo         text,
  texto          text,
  monto          numeric(12,2),
  clave_unica    text not null unique,
  repeticiones   integer not null default 1,
  confirmado     boolean not null default false,
  confirmado_por text,
  confirmado_at  timestamptz
);

create index if not exists prueba_transferencias_recibido_idx
  on public.prueba_transferencias (recibido_at desc);

-- Solo se guarda el hash SHA-256 de cada llave, nunca la llave.
create table if not exists public.prueba_transferencias_llaves (
  id          uuid primary key default gen_random_uuid(),
  tipo        text not null check (tipo in ('pagina', 'celular')),
  llave_hash  text not null unique,
  nota        text,
  activa      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- Seguridad: RLS activo y SIN políticas. Nadie entra con la llave pública
-- de Supabase; solo el servidor de CrediPhone (service role) lee y escribe.
alter table public.prueba_transferencias enable row level security;
alter table public.prueba_transferencias_llaves enable row level security;
revoke all on public.prueba_transferencias from anon, authenticated;
revoke all on public.prueba_transferencias_llaves from anon, authenticated;

comment on table public.prueba_transferencias is
  'SOLO PRUEBAS: avisos de BanCoppel enviados desde el celular lector. Se puede borrar.';
comment on table public.prueba_transferencias_llaves is
  'SOLO PRUEBAS: hashes de llaves de acceso a la página y al envío del celular.';
