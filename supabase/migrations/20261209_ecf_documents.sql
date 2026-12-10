-- e-CF emitidos por Pronesoft (E31 y E32). Solo escribe el servidor con la
-- service role, que se salta el RLS: la tabla no tiene políticas.
-- Aplicada 2026-12-09; con PRONESOFT_EMISION apagada la app no la toca.
begin;

create table if not exists public.ecf_documents (
  id                uuid primary key default gen_random_uuid(),
  pending_record_id bigint not null references public.pending_records(id),
  tipo              text not null check (tipo in ('31', '32')),
  ambiente          text not null,
  pronesoft_id      text unique,
  encf              text,
  status            text,
  legal_status      text,
  security_code     text,
  stamp_url         text,
  signature_date    timestamptz,
  government_response jsonb,
  error             text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- Una factura tiene un solo e-CF vivo por tipo. Uno con error de envío o
-- rechazado por la DGII no cuenta, para poder emitir de nuevo.
create unique index if not exists ecf_documents_registro_tipo_vivo
  on public.ecf_documents (pending_record_id, tipo)
  where error is null and coalesce(legal_status, '') not in ('REJECTED', 'ERROR');

create index if not exists ecf_documents_encf on public.ecf_documents (encf);

alter table public.ecf_documents enable row level security;

commit;
