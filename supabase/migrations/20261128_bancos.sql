-- Catálogo de bancos para elegir la cuenta que recibió un pago.
create table if not exists public.bancos (
  id bigint generated always as identity primary key,
  nombre text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists bancos_nombre_key on public.bancos (lower(nombre));
alter table public.bancos enable row level security;
drop policy if exists admin_all on public.bancos;
create policy admin_all on public.bancos for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
insert into public.bancos (nombre) values
  ('Banco Popular Dominicano'),('Banreservas'),('BHD'),('Scotiabank'),
  ('Banco Santa Cruz'),('Banesco'),('Banco Promerica'),('Banco Caribe'),
  ('Banco Vimenca'),('Banco López de Haro'),('Banco BDI'),('Banco Ademi'),
  ('Banco Lafise'),
  ('Asociación Popular de Ahorros y Préstamos'),
  ('Asociación Cibao de Ahorros y Préstamos')
on conflict do nothing;
