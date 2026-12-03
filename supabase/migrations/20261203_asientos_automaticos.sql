-- Asientos automáticos: genera y mantiene el libro diario a partir de las facturas,
-- los cobros/pagos de facturas y los cobros de locales. Idempotente y aditiva:
-- no toca las tablas de origen ni crea triggers; se ejecuta con
-- `select public.sync_journal_entries()` (la app lo llama tras cada cambio).
begin;

-- ------------------------------------------------------- trazabilidad de asientos
alter table public.journal_entries add column if not exists source_hash text;

-- Un origen solo puede tener un asiento vigente; los anulados no cuentan.
create unique index if not exists journal_entries_source_active_key
  on public.journal_entries (source_type, source_id)
  where status <> 'anulado' and source_type is not null and source_id is not null;

-- ------------------------------------------- cuentas bancarias -> cuenta contable
-- public.accounts son las cuentas de pago migradas de Gestiono (payment_records.account_id).
alter table public.ledger_accounts
  add column if not exists payment_account_id integer unique references public.accounts (id);

insert into public.ledger_accounts (code, name, type, nature, parent_id, payment_account_id)
select '1.1.03.01', 'Cuenta principal', 'activo', 'deudora',
       (select id from public.ledger_accounts where code = '1.1.03'), 165
where exists (select 1 from public.accounts where id = 165)
on conflict do nothing;

insert into public.ledger_accounts (code, name, type, nature, parent_id, payment_account_id)
select '1.1.03.02', 'Cuenta secundaria', 'activo', 'deudora',
       (select id from public.ledger_accounts where code = '1.1.03'), 335
where exists (select 1 from public.accounts where id = 335)
on conflict do nothing;

-- ----------------------------------------------- asientos que deberían existir
-- Una fila por asiento esperado: tipo, id de origen, fecha, concepto y líneas
-- (jsonb con code/debit/credit). Se puede consultar desde el SQL Editor para
-- ver qué generará la sincronización. Sin acceso para anon/authenticated.
create or replace view public.journal_source_entries as
with
-- Facturas vigentes con el ITBIS calculado como lo hace la app
-- (cantidad x precio x tasa de los impuestos con slug ITBIS, redondeado por línea).
inv as (
  select
    r.id, r.is_sell, r.date::date as fecha, r.division_id, r.tax_id,
    b.name as beneficiario,
    round(c.amount, 2) as total,
    round(c.taxes_amount, 2) as impuestos,
    round(coalesce(c.isr_retention_amount, 0), 2) as isr,
    coalesce((
      select sum(round(e.quantity * e.price * t.rate, 2))
      from public.pending_record_elements e
      join public.pending_record_element_taxes et on et.pending_record_element_id = e.id
      join public.tax_rates t on t.id = et.tax_rate_id
      where e.pending_record_id = r.id and upper(t.slug) = 'ITBIS'
    ), 0) as itbis
  from public.pending_records r
  join public.pending_records_computed c on c.id = r.id
  left join public.beneficiaries b on b.id = r.beneficiary_id
  where r.type = 'INVOICE' and r.archived_at is null
),
facturas as (
  -- Venta: Dr CxC total / Cr ingresos (total - ITBIS - otros impuestos) / Cr ITBIS / Cr otros impuestos.
  -- Si el total difiere de subtotal + impuestos, la diferencia queda en el ingreso.
  select
    'factura_venta'::text as source_type, i.id::text as source_id, i.fecha as entry_date,
    'diario'::text as kind,
    'Factura de venta ' || coalesce(nullif(i.tax_id, ''), '#' || i.id)
      || coalesce(' · ' || i.beneficiario, '') as concept,
    i.division_id,
    jsonb_build_array(
      jsonb_build_object('code', '1.1.04', 'debit', i.total, 'credit', 0),
      jsonb_build_object('code', '4.1.02', 'debit', 0,
        'credit', i.total - i.itbis - greatest(i.impuestos - i.itbis, 0)),
      jsonb_build_object('code', '2.1.02', 'debit', 0, 'credit', i.itbis),
      jsonb_build_object('code', '2.1.05', 'debit', 0,
        'credit', greatest(i.impuestos - i.itbis, 0))
    ) as lines
  from inv i where i.is_sell
  union all
  -- Compra: Dr materiales (total - ITBIS; incluye otros impuestos y diferencias) /
  -- Dr ITBIS adelantado / Cr CxP (total - retención ISR) / Cr retención ISR.
  select
    'factura_compra', i.id::text, i.fecha, 'diario',
    'Factura de compra ' || coalesce(nullif(i.tax_id, ''), '#' || i.id)
      || coalesce(' · ' || i.beneficiario, ''),
    i.division_id,
    jsonb_build_array(
      jsonb_build_object('code', '5.1.02', 'debit', i.total - i.itbis, 'credit', 0),
      jsonb_build_object('code', '1.1.06', 'debit', i.itbis, 'credit', 0),
      jsonb_build_object('code', '2.1.01', 'debit', 0, 'credit', i.total - i.isr),
      jsonb_build_object('code', '2.1.03', 'debit', 0, 'credit', i.isr)
    )
  from inv i where not i.is_sell
),
-- Cobros y pagos de facturas vigentes. Se excluyen los pagos cancelados.
pagos as (
  select
    case when r.is_sell then 'cobro_factura' else 'pago_factura' end as source_type,
    p.id::text as source_id,
    p.date::date as entry_date,
    case when r.is_sell then 'cobro' else 'pago' end as kind,
    case when r.is_sell then 'Cobro de factura ' else 'Pago de factura ' end
      || coalesce(nullif(r.tax_id, ''), '#' || r.id) as concept,
    r.division_id,
    case when r.is_sell then
      jsonb_build_array(
        jsonb_build_object('code', coalesce(la.code, '1.1.03'), 'debit', m.monto, 'credit', 0),
        jsonb_build_object('code', '1.1.04', 'debit', 0, 'credit', m.monto))
    else
      jsonb_build_array(
        jsonb_build_object('code', '2.1.01', 'debit', m.monto, 'credit', 0),
        jsonb_build_object('code', coalesce(la.code, '1.1.03'), 'debit', 0, 'credit', m.monto))
    end as lines
  from public.payment_records p
  join public.pending_records r on r.id = p.pending_record_id
  left join public.ledger_accounts la on la.payment_account_id = p.account_id
  cross join lateral (
    select round(case when coalesce(p.currency, 'DOP') = 'DOP' then p.amount
                      else coalesce(p.amount_conversion, p.amount) end, 2) as monto
  ) m
  where r.type = 'INVOICE' and r.archived_at is null
    and upper(coalesce(p.state, 'COMPLETED'))
        not in ('CANCELLED', 'CANCELED', 'VOIDED', 'DELETED', 'REJECTED', 'FAILED')
),
-- Cobros de locales registrados en app_data (type 'payments').
cobros_app as (
  select distinct on (p.data->>'id')
    p.data->>'id' as pid,
    coalesce(
      case when left(p.data->>'created_at', 10) ~ '^\d{4}-\d{2}-\d{2}$'
           then left(p.data->>'created_at', 10)::date end,
      p.created_at::date) as fecha,
    round((p.data->>'amount')::numeric
      * case when p.data->>'currency' = 'USD'
             then case when coalesce((p.data->>'exchange_rate')::numeric, 0) > 0
                       then (p.data->>'exchange_rate')::numeric else 62.8 end
             else 1 end, 2) as monto
  from public.app_data p
  where p.type = 'payments' and p.data->>'status' = 'approved' and p.data->>'id' is not null
  order by p.data->>'id', p.id
),
-- Cobros del embudo en la tabla `payments` sin copia en app_data, de reservas conocidas.
cobros_embudo as (
  select
    p.id::text as pid,
    p.created_at::date as fecha,
    round(p.amount::numeric
      * case when p.currency = 'USD'
             then case when coalesce(p.exchange_rate, 0) > 0 then p.exchange_rate else 62.8 end
             else 1 end, 2) as monto
  from public.payments p
  where p.status = 'approved'
    and not exists (select 1 from public.app_data a
                    where a.type = 'payments' and a.data->>'id' = p.id::text)
    and exists (select 1 from public.app_data r
                where r.type = 'reservas' and r.data->>'id' = p.allocation_id::text)
),
cobros_local as (
  select
    'cobro_local'::text as source_type, c.pid as source_id, c.fecha as entry_date,
    'cobro'::text as kind, 'Cobro de local (reserva)'::text as concept,
    null::bigint as division_id,
    jsonb_build_array(
      jsonb_build_object('code', '1.1.03', 'debit', c.monto, 'credit', 0),
      jsonb_build_object('code', '2.1.06', 'debit', 0, 'credit', c.monto)) as lines
  from (select * from cobros_app union all select * from cobros_embudo) c
),
-- Pagos manuales guardados dentro del local (app_data type 'locales', data.payments[]).
-- Llevan id propio (pay_...); si faltara, se usa un md5 de local, posición, monto, moneda y fecha.
cobros_manuales as (
  select
    'cobro_local_manual'::text as source_type,
    l.id::text || ':' || coalesce(nullif(x.p->>'id', ''),
      md5(concat_ws('|', l.data->>'id', x.n, x.p->>'amount', x.p->>'currency', x.p->>'date'))) as source_id,
    coalesce(
      case when left(x.p->>'date', 10) ~ '^\d{4}-\d{2}-\d{2}$' then left(x.p->>'date', 10)::date end,
      l.created_at::date) as entry_date,
    'cobro'::text as kind,
    'Cobro de local #' || coalesce(l.data->>'id', l.id::text) || ' (manual)' as concept,
    null::bigint as division_id,
    jsonb_build_array(
      jsonb_build_object('code', '1.1.03', 'debit', m.monto, 'credit', 0),
      jsonb_build_object('code', '2.1.06', 'debit', 0, 'credit', m.monto)) as lines
  from public.app_data l
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(l.data->'payments') = 'array' then l.data->'payments' else '[]'::jsonb end
  ) with ordinality as x(p, n)
  cross join lateral (
    select round((x.p->>'amount')::numeric
      * case when x.p->>'currency' = 'USD'
             then case when coalesce((x.p->>'tasa')::numeric, 0) > 0
                       then (x.p->>'tasa')::numeric else 62.8 end
             else 1 end, 2) as monto
  ) m
  where l.type = 'locales' and (x.p->>'amount')::numeric > 0
)
select * from facturas
union all select source_type, source_id, entry_date, kind, concept, division_id, lines from pagos
union all select * from cobros_local
union all select * from cobros_manuales;

revoke all on public.journal_source_entries from public, anon, authenticated;

-- ------------------------------------------------------------- sincronización
create or replace function public.sync_journal_entries()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_id bigint;
  v_debit numeric(18,2);
  v_credit numeric(18,2);
  v_n int;
  v_found int;
  v_anulo boolean;
  v_creo boolean;
  v_creados int := 0;
  v_anulados int := 0;
  v_sin int := 0;
  v_errores int := 0;
  v_detalle jsonb := '[]'::jsonb;
  v_tipos constant text[] := array['factura_venta','factura_compra','cobro_factura',
    'pago_factura','cobro_local','cobro_local_manual'];
begin
  if coalesce(auth.role(), '') <> 'service_role' and not public.is_admin() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  -- Une lo esperado (vista) con lo vigente en el diario, por (tipo, id de origen).
  for r in
    select
      coalesce(c.source_type, e.source_type) as st,
      coalesce(c.source_id, e.source_id) as sid,
      e.id as eid, e.source_hash as ehash,
      c.source_type as ctype, c.entry_date, c.kind, c.concept, c.division_id, c.lines,
      md5(c.entry_date::text || '|' || coalesce(c.division_id::text, '') || '|' || c.lines::text) as chash
    from public.journal_source_entries c
    full join (
      select id, source_type, source_id, source_hash
      from public.journal_entries
      where status <> 'anulado' and source_type = any (v_tipos)
    ) e on e.source_type = c.source_type and e.source_id = c.source_id
  loop
    v_anulo := false;
    v_creo := false;
    begin
      if r.eid is not null and r.ctype is null then
        perform public.void_journal_entry(r.eid, 'Sincronización: el documento fue anulado');
        v_anulo := true;
      else
        if r.eid is not null then
          if r.ehash is not distinct from r.chash then
            v_sin := v_sin + 1;
            continue;
          end if;
          perform public.void_journal_entry(r.eid, 'Sincronización: el documento cambió');
          v_anulo := true;
        end if;

        select coalesce(sum(debit), 0), coalesce(sum(credit), 0)
          into v_debit, v_credit
        from jsonb_to_recordset(r.lines) as l(debit numeric, credit numeric);
        -- Documento por RD$0: no lleva asiento, no es un error.
        if v_debit = 0 and v_credit = 0 then
          if v_anulo then v_anulados := v_anulados + 1; else v_sin := v_sin + 1; end if;
          continue;
        end if;
        if exists (select 1 from jsonb_to_recordset(r.lines) as l(debit numeric, credit numeric)
                   where l.debit < 0 or l.credit < 0) then
          raise exception 'Hay importes negativos (el total no alcanza para los impuestos)';
        end if;
        if v_debit = 0 or v_debit <> v_credit then
          raise exception 'No cuadra o es cero: débitos %, créditos %', v_debit, v_credit;
        end if;

        insert into public.journal_entries
          (entry_date, kind, concept, status, source_type, source_id, division_id, source_hash)
        values (r.entry_date, r.kind, r.concept, 'contabilizado', r.st, r.sid, r.division_id, r.chash)
        returning id into v_id;

        insert into public.journal_lines (entry_id, account_id, debit, credit)
        select v_id, a.id, l.debit, l.credit
        from jsonb_to_recordset(r.lines) as l(code text, debit numeric, credit numeric)
        join public.ledger_accounts a on a.code = l.code
        where l.debit > 0 or l.credit > 0;
        get diagnostics v_n = row_count;
        select count(*) into v_found
        from jsonb_to_recordset(r.lines) as l(debit numeric, credit numeric)
        where l.debit > 0 or l.credit > 0;
        if v_n <> v_found then
          raise exception 'Falta una cuenta del plan en el asiento';
        end if;
        v_creo := true;
      end if;
      if v_anulo then v_anulados := v_anulados + 1; end if;
      if v_creo then v_creados := v_creados + 1; end if;
    exception when others then
      -- El subbloque deshace anulación e inserción de esta fila; el resto sigue.
      v_errores := v_errores + 1;
      if jsonb_array_length(v_detalle) < 20 then
        v_detalle := v_detalle || jsonb_build_object(
          'tipo', r.st, 'origen', r.sid, 'error', sqlerrm);
      end if;
    end;
  end loop;

  return jsonb_build_object(
    'creados', v_creados, 'anulados', v_anulados,
    'sin_cambios', v_sin, 'errores', v_errores, 'detalle_errores', v_detalle);
end $$;

revoke execute on function public.sync_journal_entries() from public, anon;
grant execute on function public.sync_journal_entries() to authenticated, service_role;

commit;
