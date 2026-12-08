-- Factura "Normal": secuencia interna sin valor fiscal (FAC-0000001), desde 1.
-- Los comprobantes B ya no se emiten; las facturas históricas con B01 no se tocan.
begin;

alter table public.fiscal_numerals drop constraint if exists fiscal_numerals_type_check;
alter table public.fiscal_numerals
  add constraint fiscal_numerals_type_check check (type in (
    'GOVERNMENT', 'CONSUMER', 'TAX_CREDIT', 'CREDIT_NOTE',
    'TAX_CREDIT_ELECTRONIC', 'CONSUMER_ELECTRONIC', 'SPECIAL_REGIME', 'NORMAL'
  ));

insert into public.fiscal_numerals (type, prefix, next_value, max_value)
values ('NORMAL', 'FAC-', 1, null)
on conflict (type) do nothing;

commit;
