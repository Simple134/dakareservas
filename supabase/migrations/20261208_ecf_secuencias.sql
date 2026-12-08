-- Secuencias locales de comprobantes electrónicos (no se emiten a la DGII).
-- E31 crédito fiscal electrónico y E32 consumo electrónico, desde 1, sin tope.
-- El check original de `type` no conocía CONSUMER_ELECTRONIC: sin este cambio
-- la primera factura E32 falla al crear su secuencia.
begin;

alter table public.fiscal_numerals drop constraint if exists fiscal_numerals_type_check;
alter table public.fiscal_numerals
  add constraint fiscal_numerals_type_check check (type in (
    'GOVERNMENT', 'CONSUMER', 'TAX_CREDIT', 'CREDIT_NOTE',
    'TAX_CREDIT_ELECTRONIC', 'CONSUMER_ELECTRONIC', 'SPECIAL_REGIME'
  ));

insert into public.fiscal_numerals (type, prefix, next_value, max_value)
values
  ('TAX_CREDIT_ELECTRONIC', 'E31', 1, null),
  ('CONSUMER_ELECTRONIC', 'E32', 1, null)
on conflict (type) do nothing;

commit;
