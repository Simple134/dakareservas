# Migraciones

Las funciones y vistas de Postgres se crearon durante la migración a Supabase y
hasta ahora vivían **solo en el servidor**, sin copia en el repo. Este directorio
existe para que un cambio en ellas quede versionado.

Aplicadas fuera de aquí (ya en producción): `pending_records_computed`,
`create_pending_record`, `pay_pending_record`, `create_from_pending_record`,
`next_fiscal_numeral`. Volcarlas con:

    select pg_get_functiondef(oid) from pg_proc where proname = '<nombre>';

## Aplicadas desde esta sesión

- `search_pending_records_devuelve_items` (2026-08-22) — la función devuelve las
  filas anidadas además de `ids`, para que `/api/erp/pendingRecord` resuelva en
  un solo viaje en vez de dos. Registrada en `supabase_migrations.schema_migrations`.
- `sanitize_invisible_chars` + `clean_text_no_null_coercion` (2026-08-26) —
  `public.clean_text(text)` quita caracteres invisibles (bidi `U+202A..U+202E`,
  ZWSP, BOM) y normaliza espacios duros y guiones no-ASCII; `public.tg_clean_text()`
  es un trigger genérico que recibe los nombres de columna en `TG_ARGV` y se aplica
  a `beneficiary_contacts`, `beneficiaries`, `pending_records`,
  `pending_record_elements`, `divisions`, `resources` y `payment_records`.
  Motivo: un teléfono pegado desde iPhone traía `U+202A`, y las fuentes WinAnsi de
  pdf-lib no lo pueden codificar — la generación de PDF lanzaba. La defensa en el
  renderizado vive en `lib/pdfText.ts`; esto limpia el origen. `clean_text` **no**
  hace `btrim` ni convierte `''` en `NULL`, para no violar restricciones `NOT NULL`.
- `app_data_realtime` (2026-11-26) — agrega `public.app_data` a la publicación
  `supabase_realtime`, que solo tenía `product_allocations`. Sin esto, los cambios
  en locales, reservas y pagos de un proyecto no llegaban a otras sesiones. La
  lectura la cubre la política `admin_all` (`is_admin()`). Aplicada desde el SQL
  Editor del dashboard; el SQL está en `20261126_app_data_realtime.sql`.
- `20261202_contabilidad` (2026-12-02, aplicada desde el SQL Editor). Módulo contable: `ledger_accounts` (no `accounts`, que ya existía para las cuentas de pago de Gestiono)
  (con plan de cuentas dominicano base), `bank_accounts`, `journal_entries`,
  `journal_lines`, `bank_statement_lines`, `reconciliations`, la vista
  `account_balances`, las funciones `create_journal_entry`, `post_journal_entry` y
  `void_journal_entry`, y `payments.exchange_rate`. Si falta en un entorno, las rutas
  `/api/erp/accounting/*` responden 503 `NOT_INSTALLED` (el resumen de impuestos
  funciona igual, lee las facturas existentes).
- `20261203_asientos_automaticos` (2026-12-03, pendiente de aplicar). Asientos automáticos:
  `journal_entries.source_hash` e índice único parcial por (`source_type`, `source_id`) vigente,
  `ledger_accounts.payment_account_id` con subcuentas 1.1.03.01 (cuenta 165) y 1.1.03.02 (335),
  la vista `journal_source_entries` (lo que debería existir) y `sync_journal_entries()`, que crea,
  anula y recrea los asientos de facturas, cobros/pagos de facturas y cobros de locales.
  Sin triggers: la app la llama tras guardar (`syncJournalBestEffort`) y desde el botón del Diario.
- `20261204_planes_de_pago` (aplicada 2026-12-03 desde el SQL Editor). Tabla `payment_plans`: un plan de pago
  recurrente por local vendido (monto, frecuencia, inicio y fin, aviso al cliente). Alimenta la detección
  de atraso (`src/lib/locales/atraso.ts`) y el cron `/api/cron/atrasos`. Sin ella, las rutas responden
  "sin plan" y nada se rompe.
- `20261210_pagos_recurrentes` (aplicada 2026-12-09). Tablas `recurring_payables` y `recurring_payable_runs`:
  pagos recurrentes a proveedores que generan una factura de compra por vencimiento (cron
  `/api/cron/pagos-recurrentes`). Sin ellas, `/api/erp/recurringPayables` responde `installed:false`.
- `20261209_ecf_documents` (aplicada 2026-12-09 desde el SQL Editor). Tabla `ecf_documents`: e-CF (E31/E32)
  emitidos por Pronesoft, uno vivo por factura y tipo. Solo la escribe el servidor con la service role
  (RLS sin políticas). La app no la usa mientras `PRONESOFT_EMISION` esté apagada.
