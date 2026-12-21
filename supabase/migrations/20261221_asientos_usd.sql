-- Asientos automáticos de documentos en dólares.
-- Antes, una factura en USD se asentaba con su importe en dólares como si fueran
-- pesos. Ahora la vista `journal_source_entries` lleva a pesos total, impuestos,
-- ISR e ITBIS de los documentos USD con `metadata.exchangeRate` (62.8 si falta).
-- Es la misma vista de 20261203_asientos_automaticos.sql; solo cambia el CTE `inv`.
-- Idempotente (`create or replace view`).
--
-- DESPUÉS DE APLICARLA: ejecutar `select public.sync_journal_entries();` para que
-- se reconstruyan los asientos de los documentos USD ya existentes.
begin;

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
    -- Un documento en dólares se asienta en pesos con la tasa fijada al crearlo
    -- (metadata.exchangeRate); sin ella, la tasa fija del sistema (62.8).
    -- En pesos las expresiones son idénticas a las de 20261203: cambiar su
    -- escala (p. ej. 0 -> 0.00) cambiaría source_hash y la sincronización
    -- anularía y recrearía asientos que no cambiaron.
    case when k.usd then round(c.amount * k.tasa, 2)
         else round(c.amount, 2) end as total,
    case when k.usd then round(c.taxes_amount * k.tasa, 2)
         else round(c.taxes_amount, 2) end as impuestos,
    case when k.usd then round(coalesce(c.isr_retention_amount, 0) * k.tasa, 2)
         else round(coalesce(c.isr_retention_amount, 0), 2) end as isr,
    case when k.usd then round(k.itbis * k.tasa, 2) else k.itbis end as itbis
  from public.pending_records r
  join public.pending_records_computed c on c.id = r.id
  cross join lateral (
    select
      r.currency = 'USD' as usd,
      case when r.currency = 'USD'
        then coalesce(nullif(r.metadata->>'exchangeRate', '')::numeric, 62.8)
        else 1 end as tasa,
      coalesce((
        select sum(round(e.quantity * e.price * t.rate, 2))
        from public.pending_record_elements e
        join public.pending_record_element_taxes et on et.pending_record_element_id = e.id
        join public.tax_rates t on t.id = et.tax_rate_id
        where e.pending_record_id = r.id and upper(t.slug) = 'ITBIS'
      ), 0) as itbis
  ) k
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

commit;
