-- Pagos recurrentes a proveedores: cada plan genera una factura de compra por vencimiento.
-- El pago de esas facturas sigue siendo manual.
begin;

create table if not exists public.recurring_payables (
  id uuid primary key default gen_random_uuid(),
  beneficiary_id bigint not null references public.beneficiaries(id),
  -- Obligatorio: la factura de compra necesita proyecto.
  division_id bigint not null references public.divisions(id),
  description text not null,
  amount numeric(14,2) not null check (amount > 0),
  currency text not null check (currency in ('USD','DOP')),
  -- Impuesto de la línea (p. ej. ITBIS); null = sin impuesto.
  tax_rate_id bigint references public.tax_rates(id),
  frequency text not null check (frequency in ('semanal','quincenal','mensual','trimestral')),
  start_date date not null,
  end_date date,
  -- Primera fecha aún sin facturar; null cuando la serie terminó.
  next_due date,
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);

-- Una fila por vencimiento facturado: la clave única evita duplicar si el cron corre dos veces.
create table if not exists public.recurring_payable_runs (
  recurring_id uuid not null references public.recurring_payables(id) on delete cascade,
  due_date date not null,
  -- Si se borra la factura, la corrida queda: no se vuelve a generar.
  pending_record_id bigint references public.pending_records(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (recurring_id, due_date)
);

alter table public.recurring_payables enable row level security;
drop policy if exists admin_all on public.recurring_payables;
create policy admin_all on public.recurring_payables for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

alter table public.recurring_payable_runs enable row level security;
drop policy if exists admin_all on public.recurring_payable_runs;
create policy admin_all on public.recurring_payable_runs for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

commit;
