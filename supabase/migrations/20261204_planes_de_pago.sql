-- Planes de pago recurrentes por local vendido, para detectar atrasos y avisar al cliente.
begin;

create table if not exists public.payment_plans (
  id uuid primary key default gen_random_uuid(),
  -- Id lógico del local (`app_data.data.id`), no la fila de app_data.
  local_id bigint not null unique,
  amount numeric(14,2) not null check (amount > 0),
  currency text not null check (currency in ('USD','DOP')),
  frequency text not null check (frequency in ('semanal','quincenal','mensual','trimestral')),
  start_date date not null,
  end_date date not null,
  notify_client boolean not null default true,
  -- Fecha de la cuota más antigua ya avisada: evita repetir el correo cada día.
  last_notified_due date,
  last_notified_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);

alter table public.payment_plans enable row level security;
drop policy if exists admin_all on public.payment_plans;
create policy admin_all on public.payment_plans for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

commit;
