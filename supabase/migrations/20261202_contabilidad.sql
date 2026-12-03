-- Módulo contable: plan de cuentas, bancos, libro diario, conciliación.
-- Idempotente. Usa ledger_accounts: public.accounts ya existe (cuentas de pago migradas de Gestiono).
begin;

-- ---------------------------------------------------------------- cuentas
create table if not exists public.ledger_accounts (
  id bigint generated always as identity primary key,
  code text not null unique,
  name text not null,
  type text not null check (type in ('activo','pasivo','patrimonio','ingreso','costo','gasto')),
  nature text not null check (nature in ('deudora','acreedora')),
  parent_id bigint references public.ledger_accounts (id),
  is_control boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists ledger_accounts_parent_idx on public.ledger_accounts (parent_id);

create table if not exists public.bank_accounts (
  id bigint generated always as identity primary key,
  banco_id bigint not null references public.bancos (id),
  name text not null,
  number text,
  kind text not null default 'corriente' check (kind in ('corriente','ahorro')),
  currency text not null default 'DOP' check (currency in ('DOP','USD')),
  account_id bigint not null references public.ledger_accounts (id),
  opening_balance numeric(18,2) not null default 0,
  opening_date date,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
-- Cada cuenta bancaria lleva su propia cuenta contable: la conciliación
-- busca los movimientos del banco por esa cuenta.
create unique index if not exists bank_accounts_account_id_key
  on public.bank_accounts (account_id);

-- ------------------------------------------------------------ libro diario
create table if not exists public.journal_entries (
  id bigint generated always as identity primary key,
  entry_date date not null,
  kind text not null default 'diario'
    check (kind in ('diario','ajuste','depreciacion','nomina','cobro','pago','apertura')),
  concept text not null,
  status text not null default 'borrador'
    check (status in ('borrador','contabilizado','anulado')),
  source_type text,
  source_id text,
  division_id bigint,
  created_by uuid,
  created_at timestamptz not null default now(),
  voided_reason text
);
create index if not exists journal_entries_date_idx on public.journal_entries (entry_date);
create index if not exists journal_entries_source_idx on public.journal_entries (source_type, source_id);

-- divisions.id es un entero heredado de Gestiono; la FK se añade solo si encaja.
do $$
begin
  alter table public.journal_entries
    add constraint journal_entries_division_id_fkey
    foreign key (division_id) references public.divisions (id) on delete set null;
exception
  when duplicate_object then null;
  when others then
    raise notice 'journal_entries.division_id queda sin FK: %', sqlerrm;
end $$;

create table if not exists public.journal_lines (
  id bigint generated always as identity primary key,
  entry_id bigint not null references public.journal_entries (id) on delete cascade,
  account_id bigint not null references public.ledger_accounts (id),
  debit numeric(18,2) not null default 0,
  credit numeric(18,2) not null default 0,
  description text,
  check (debit >= 0 and credit >= 0 and ((debit = 0) <> (credit = 0)))
);
create index if not exists journal_lines_entry_idx on public.journal_lines (entry_id);
create index if not exists journal_lines_account_idx on public.journal_lines (account_id);

-- ------------------------------------------------------------ conciliación
create table if not exists public.reconciliations (
  id bigint generated always as identity primary key,
  bank_account_id bigint not null references public.bank_accounts (id),
  period_end date not null,
  statement_balance numeric(18,2) not null,
  book_balance numeric(18,2) not null,
  in_transit numeric(18,2) not null default 0,
  difference numeric(18,2) generated always as (statement_balance - book_balance - in_transit) stored,
  status text not null default 'abierta' check (status in ('abierta','cerrada')),
  notes text,
  closed_by uuid,
  closed_at timestamptz,
  unique (bank_account_id, period_end)
);

create table if not exists public.bank_statement_lines (
  id bigint generated always as identity primary key,
  bank_account_id bigint not null references public.bank_accounts (id),
  line_date date not null,
  description text,
  reference text,
  -- Con signo: positivo = depósito, negativo = retiro.
  amount numeric(18,2) not null,
  matched_line_id bigint references public.journal_lines (id) on delete set null,
  reconciliation_id bigint references public.reconciliations (id) on delete set null,
  imported_at timestamptz not null default now()
);
create index if not exists bank_statement_lines_bank_idx
  on public.bank_statement_lines (bank_account_id, line_date);
-- Un asiento solo puede conciliarse con una línea del extracto.
create unique index if not exists bank_statement_lines_matched_key
  on public.bank_statement_lines (matched_line_id) where matched_line_id is not null;

-- Tipo de cambio de un cobro (pesos por dólar al momento del pago).
alter table public.payments add column if not exists exchange_rate numeric(12,4);
comment on column public.payments.exchange_rate is
  'Pesos dominicanos por dólar al momento del pago.';

-- ------------------------------------------------------------------ saldos
create or replace view public.account_balances
with (security_invoker = on) as
select
  a.id as account_id,
  a.code,
  a.name,
  a.type,
  a.nature,
  coalesce(sum(x.debit), 0)::numeric(18,2) as debit,
  coalesce(sum(x.credit), 0)::numeric(18,2) as credit,
  (case when a.nature = 'deudora'
        then coalesce(sum(x.debit), 0) - coalesce(sum(x.credit), 0)
        else coalesce(sum(x.credit), 0) - coalesce(sum(x.debit), 0) end)::numeric(18,2) as balance
from public.ledger_accounts a
left join (
  select l.account_id, l.debit, l.credit
  from public.journal_lines l
  join public.journal_entries e on e.id = l.entry_id
  where e.status = 'contabilizado'
) x on x.account_id = a.id
group by a.id, a.code, a.name, a.type, a.nature;

-- --------------------------------------------------------------------- RLS
do $$
declare t text;
begin
  foreach t in array array['ledger_accounts','bank_accounts','journal_entries','journal_lines',
                           'bank_statement_lines','reconciliations']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists admin_all on public.%I', t);
    execute format(
      'create policy admin_all on public.%I for all to authenticated
         using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- --------------------------------------------------------------- funciones
-- SECURITY DEFINER: solo service_role o un administrador pueden ejecutarlas.

create or replace function public.create_journal_entry(p_entry jsonb, p_lines jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id bigint;
  v_count int;
  v_debit numeric(18,2);
  v_credit numeric(18,2);
  v_status text := coalesce(nullif(p_entry->>'status', ''), 'borrador');
begin
  if coalesce(auth.role(), '') <> 'service_role' and not public.is_admin() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  if v_status not in ('borrador','contabilizado') then
    raise exception 'Estado inicial inválido: %', v_status;
  end if;
  if jsonb_typeof(p_lines) <> 'array' then
    raise exception 'Las líneas deben ser un arreglo';
  end if;

  select count(*), coalesce(sum(debit), 0), coalesce(sum(credit), 0)
    into v_count, v_debit, v_credit
  from jsonb_to_recordset(p_lines) as l(debit numeric, credit numeric);

  if v_count < 2 then
    raise exception 'El asiento necesita al menos dos líneas';
  end if;
  if v_debit = 0 or v_credit = 0 then
    raise exception 'El asiento no puede tener total cero';
  end if;
  if v_debit <> v_credit then
    raise exception 'El asiento no cuadra: débitos % y créditos %', v_debit, v_credit;
  end if;

  insert into public.journal_entries
    (entry_date, kind, concept, status, source_type, source_id, division_id, created_by)
  values (
    (p_entry->>'entry_date')::date,
    coalesce(nullif(p_entry->>'kind', ''), 'diario'),
    p_entry->>'concept',
    v_status,
    nullif(p_entry->>'source_type', ''),
    nullif(p_entry->>'source_id', ''),
    nullif(p_entry->>'division_id', '')::bigint,
    nullif(p_entry->>'created_by', '')::uuid
  )
  returning id into v_id;

  insert into public.journal_lines (entry_id, account_id, debit, credit, description)
  select v_id, l.account_id, coalesce(l.debit, 0), coalesce(l.credit, 0), l.description
  from jsonb_to_recordset(p_lines)
    as l(account_id bigint, debit numeric, credit numeric, description text);

  return v_id;
end $$;

create or replace function public.post_journal_entry(p_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_count int;
  v_debit numeric(18,2);
  v_credit numeric(18,2);
begin
  if coalesce(auth.role(), '') <> 'service_role' and not public.is_admin() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  select status into v_status from public.journal_entries where id = p_id for update;
  if not found then
    raise exception 'El asiento % no existe', p_id;
  end if;
  if v_status <> 'borrador' then
    raise exception 'Solo se puede contabilizar un borrador (estado actual: %)', v_status;
  end if;
  select count(*), coalesce(sum(debit), 0), coalesce(sum(credit), 0)
    into v_count, v_debit, v_credit
  from public.journal_lines where entry_id = p_id;
  if v_count < 2 or v_debit = 0 or v_debit <> v_credit then
    raise exception 'El asiento % no cuadra: débitos % y créditos %', p_id, v_debit, v_credit;
  end if;
  update public.journal_entries set status = 'contabilizado' where id = p_id;
end $$;

create or replace function public.void_journal_entry(p_id bigint, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  if coalesce(auth.role(), '') <> 'service_role' and not public.is_admin() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'Indica el motivo de la anulación';
  end if;
  select status into v_status from public.journal_entries where id = p_id for update;
  if not found then
    raise exception 'El asiento % no existe', p_id;
  end if;
  if v_status = 'anulado' then
    raise exception 'El asiento % ya está anulado', p_id;
  end if;
  update public.journal_entries
     set status = 'anulado', voided_reason = btrim(p_reason)
   where id = p_id;
  -- Un asiento anulado deja de contar: libera la conciliación que lo usaba.
  update public.bank_statement_lines
     set matched_line_id = null
   where reconciliation_id is null
     and matched_line_id in (select id from public.journal_lines where entry_id = p_id);
end $$;

revoke execute on function public.create_journal_entry(jsonb, jsonb) from public, anon;
revoke execute on function public.post_journal_entry(bigint) from public, anon;
revoke execute on function public.void_journal_entry(bigint, text) from public, anon;
grant execute on function public.create_journal_entry(jsonb, jsonb) to authenticated, service_role;
grant execute on function public.post_journal_entry(bigint) to authenticated, service_role;
grant execute on function public.void_journal_entry(bigint, text) to authenticated, service_role;

-- ------------------------------------------------------ plan de cuentas base
insert into public.ledger_accounts (code, name, type, nature, is_control) values
  ('1',      'Activo',                                  'activo',     'deudora',   false),
  ('1.1',    'Activos corrientes',                      'activo',     'deudora',   false),
  ('1.1.01', 'Caja general',                            'activo',     'deudora',   false),
  ('1.1.02', 'Caja chica',                              'activo',     'deudora',   false),
  ('1.1.03', 'Bancos',                                  'activo',     'deudora',   true),
  ('1.1.04', 'Cuentas por cobrar clientes',             'activo',     'deudora',   true),
  ('1.1.05', 'Otras cuentas por cobrar',                'activo',     'deudora',   false),
  ('1.1.06', 'ITBIS adelantado (por compensar)',        'activo',     'deudora',   false),
  ('1.1.07', 'Anticipos de ISR',                        'activo',     'deudora',   false),
  ('1.1.08', 'Inventario de materiales',                'activo',     'deudora',   false),
  ('1.1.09', 'Obras en proceso',                        'activo',     'deudora',   false),
  ('1.1.10', 'Gastos pagados por adelantado',           'activo',     'deudora',   false),
  ('1.2',    'Activos no corrientes',                   'activo',     'deudora',   false),
  ('1.2.01', 'Terrenos',                                'activo',     'deudora',   false),
  ('1.2.02', 'Edificaciones',                           'activo',     'deudora',   false),
  ('1.2.03', 'Maquinaria y equipos',                    'activo',     'deudora',   false),
  ('1.2.04', 'Mobiliario y equipo de oficina',          'activo',     'deudora',   false),
  ('1.2.05', 'Vehículos',                               'activo',     'deudora',   false),
  ('1.2.06', 'Depreciación acumulada',                  'activo',     'acreedora', false),
  ('2',      'Pasivo',                                  'pasivo',     'acreedora', false),
  ('2.1',    'Pasivos corrientes',                      'pasivo',     'acreedora', false),
  ('2.1.01', 'Cuentas por pagar proveedores',           'pasivo',     'acreedora', true),
  ('2.1.02', 'ITBIS por pagar',                         'pasivo',     'acreedora', false),
  ('2.1.03', 'Retenciones de ISR por pagar',            'pasivo',     'acreedora', false),
  ('2.1.04', 'Retenciones de ITBIS por pagar',          'pasivo',     'acreedora', false),
  ('2.1.05', 'Impuesto sobre la renta por pagar',       'pasivo',     'acreedora', false),
  ('2.1.06', 'Anticipos de clientes',                   'pasivo',     'acreedora', false),
  ('2.1.07', 'Nómina por pagar',                        'pasivo',     'acreedora', false),
  ('2.1.08', 'TSS y AFP por pagar',                     'pasivo',     'acreedora', false),
  ('2.2',    'Pasivos no corrientes',                   'pasivo',     'acreedora', false),
  ('2.2.01', 'Préstamos bancarios a largo plazo',       'pasivo',     'acreedora', false),
  ('3',      'Patrimonio',                              'patrimonio', 'acreedora', false),
  ('3.1',    'Capital',                                 'patrimonio', 'acreedora', false),
  ('3.1.01', 'Capital social',                          'patrimonio', 'acreedora', false),
  ('3.1.02', 'Reserva legal',                           'patrimonio', 'acreedora', false),
  ('3.2',    'Resultados',                              'patrimonio', 'acreedora', false),
  ('3.2.01', 'Resultados acumulados',                   'patrimonio', 'acreedora', false),
  ('3.2.02', 'Resultado del ejercicio',                 'patrimonio', 'acreedora', false),
  ('4',      'Ingresos',                                'ingreso',    'acreedora', false),
  ('4.1',    'Ingresos operacionales',                  'ingreso',    'acreedora', false),
  ('4.1.01', 'Ventas de locales',                       'ingreso',    'acreedora', false),
  ('4.1.02', 'Ingresos por servicios',                  'ingreso',    'acreedora', false),
  ('4.2',    'Otros ingresos',                          'ingreso',    'acreedora', false),
  ('4.2.01', 'Ingresos financieros',                    'ingreso',    'acreedora', false),
  ('4.2.02', 'Otros ingresos',                          'ingreso',    'acreedora', false),
  ('5',      'Costos',                                  'costo',      'deudora',   false),
  ('5.1',    'Costo de ventas',                         'costo',      'deudora',   false),
  ('5.1.01', 'Costo de ventas de locales',              'costo',      'deudora',   false),
  ('5.1.02', 'Materiales de construcción',              'costo',      'deudora',   false),
  ('5.1.03', 'Mano de obra directa',                    'costo',      'deudora',   false),
  ('5.1.04', 'Subcontratos',                            'costo',      'deudora',   false),
  ('6',      'Gastos',                                  'gasto',      'deudora',   false),
  ('6.1',    'Gastos administrativos',                  'gasto',      'deudora',   false),
  ('6.1.01', 'Sueldos y salarios',                      'gasto',      'deudora',   false),
  ('6.1.02', 'Alquileres',                              'gasto',      'deudora',   false),
  ('6.1.03', 'Servicios públicos',                      'gasto',      'deudora',   false),
  ('6.1.04', 'Honorarios profesionales',                'gasto',      'deudora',   false),
  ('6.1.05', 'Publicidad y mercadeo',                   'gasto',      'deudora',   false),
  ('6.1.06', 'Depreciación',                            'gasto',      'deudora',   false),
  ('6.1.07', 'Gastos de oficina',                       'gasto',      'deudora',   false),
  ('6.1.08', 'Impuestos y tasas',                       'gasto',      'deudora',   false),
  ('6.2',    'Gastos financieros',                      'gasto',      'deudora',   false),
  ('6.2.01', 'Intereses bancarios',                     'gasto',      'deudora',   false),
  ('6.2.02', 'Comisiones bancarias',                    'gasto',      'deudora',   false),
  ('6.2.03', 'Otros gastos',                            'gasto',      'deudora',   false)
on conflict (code) do nothing;

-- Jerarquía por código: '1.1.03' cuelga de '1.1'. Solo rellena los que no tienen padre.
update public.ledger_accounts c
   set parent_id = p.id
  from public.ledger_accounts p
 where c.parent_id is null
   and c.code like '%.%'
   and p.code = regexp_replace(c.code, '\.[^.]+$', '');

commit;
