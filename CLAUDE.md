# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
yarn dev          # Start dev server at localhost:3000
yarn build        # Production build
yarn lint         # ESLint check
yarn type         # TypeScript check (npx tsc --noEmit)
yarn format       # Prettier formatting
```

No test suite is configured in this project.

## Architecture Overview

**Next.js 16 App Router** real estate investment management platform for Daka Dominicana (`reservas.dakadominicana.com`).

**Supabase is the single source of truth** — auth, real-time, and all relational data:
the sales funnel (reservations, locales, profiles, payments) and the ERP
(divisions/projects, invoices, invoice lines, taxes, beneficiaries, resources).

The app previously read its financial data from Gestiono, an external API. That
dependency was removed in August 2026: the historical data was migrated into Postgres
and every endpoint now resolves against Supabase. The one-shot migration tooling lives
in `scripts/etl/` and is the only place that still talks to the old API.

### Route Structure

| Route                                                | Purpose                                                                   |
| ---------------------------------------------------- | ------------------------------------------------------------------------- |
| `app/page.tsx`                                       | Kiosk display — shows real-time sale notifications via Supabase Realtime  |
| `app/login/`                                         | Auth entry                                                                |
| `app/admin/`                                         | Full admin dashboard (role-gated)                                         |
| `app/admin/projects/[id]/`                           | Project detail with financial modules                                     |
| `app/user/[id]/`                                     | Client investment view                                                    |
| `app/api/erp/`                                       | Server-side ERP endpoints (invoices, beneficiaries, divisions, resources) |
| `app/formulario/`                                    | Client intake form                                                        |
| `app/seleccion-producto/` + `app/confirmacion/[id]/` | Sales funnel                                                              |

### Auth Flow

`AuthContext` (`src/context/AuthContext.tsx`) wraps the app. On load it calls `supabase.auth.getUser()` and fetches role from the `profiles` table. Role is either `"admin"` or `"user"`.

- Admins redirect to `/admin`
- Users redirect to `/user/[id]`

Both pages guard themselves with a `roleLoaded` check before rendering — avoid rendering role-gated content until `roleLoaded === true`.

### ERP Data Layer

All ERP data access is server-side. **Never import `src/lib/supabase/admin.ts` from a
client component** — it uses the service-role key and bypasses RLS.

- `src/lib/erp/endpoints.ts` — the API the route handlers consume
- `src/lib/data/` — `records.ts` (documents), `entities.ts` (beneficiaries, divisions,
  resources, taxes, appData), `files.ts` (Supabase Storage), `mappers.ts` (Postgres rows
  → the shape the UI expects)
- `app/api/erp/` — Next.js route handlers

Money is `numeric` in Postgres, never float. Totals, the derived invoice `state` and the
ISR retention all come from the `pending_records_computed` view — that view is the single
source of truth, so don't recompute them in components.

Filtering, pagination and the `resume` aggregate are resolved by the
`search_pending_records` Postgres function. Writes that must be atomic
(`create_pending_record`, `pay_pending_record`, `create_from_pending_record`,
`next_fiscal_numeral`) are Postgres functions too.

Fiscal receipts (NCF): the sequences live in `fiscal_numerals` and are edited in
Configuración → Comprobantes (`/api/erp/fiscalNumerals`). A sale invoice takes B01 by default,
or E31 (`TAX_CREDIT_ELECTRONIC`) / E32 (`CONSUMER_ELECTRONIC`) when `ncfType` asks for it, in
`createPendingRecord` (`src/lib/data/records.ts`), reserved with a compare-and-swap update in
`getNextInvoiceNumeral`. E-numbers are local sequences (prefix + 10 digits, `formatNcf`), not
emitted to the DGII; E31 requires the buyer's RNC. `pending_records.tax_id` holds only the NCF;
the client's RNC goes in `metadata.clientTaxId`. Locale payment receipts reserve E31/E32 through
`POST /api/erp/fiscalNumerals/next`; plain receipts are RIRD- (7 digits, unique per project,
`siguienteRecibo`). The `next_fiscal_numeral` Postgres function is not called by the app.

Accounting module (migration `20261202_contabilidad.sql`, applied 2026-12-02): chart of
accounts in `ledger_accounts` (`public.accounts` is the Gestiono payment-accounts table, unrelated), bank accounts, journal (`create/post/void_journal_entry` are SECURITY DEFINER
functions; entries must balance), bank reconciliation and financial statements.
Data layer in `src/lib/data/accounting.ts`, routes under `app/api/erp/accounting/`
(wrapped by `src/lib/accounting/http.ts`), client helpers in `src/lib/accounting/client.ts`.
Without the migration the routes answer 503 `NOT_INSTALLED` (`ModuloNoInstaladoError`);
`taxes/summary` works regardless, it reads existing invoices.
Automatic entries (migration `20261203_asientos_automaticos.sql`): `sync_journal_entries()` rebuilds
the entries for sale/purchase invoices, invoice payments and locale payments (view
`journal_source_entries`), idempotent via `journal_entries.source_hash`; changed or
cancelled sources void the old entry and create a new one. `syncJournalBestEffort()` runs after
invoice/payment/appData writes (never fails the request); the Diario tab has a manual button.

Day exchange rate: `src/lib/data/tasaDelDia.ts` reads the Banco Central reference xlsx
(sell rate, 6 h cache, falls back to `TASA_USD_DOP` = 62.8), served by
`/api/erp/accounting/exchangeRate` and read client-side with `useTasaDelDia`. Used by the
RD$/US$ toggle in Contabilidad and as the default rate for new locale payments. Banco
Popular blocks server requests (Incapsula), so it can't be the source.

Planes de pago y atraso (migration `20261204_planes_de_pago.sql`, applied 2026-12-03): `payment_plans`
holds one recurring plan per sold locale (amount, frequency, start/end, `notify_client`,
`last_notified_due`). The calculation is pure and lives in `src/lib/locales/atraso.ts`: a quota is
overdue the day after its date, and the overdue amount is cumulative (`quotas due x amount - paid since
start`, capped at the locale's pending balance). `cuentasPorCobrarDeLocales` fills `CuentaLocal.atraso`;
components read it, never recompute. Routes: `/api/erp/paymentPlans` (answers `installed:false` without
the table). A daily Vercel cron (`vercel.json`) calls `/api/cron/atrasos`, which emails the client once
per oldest-overdue quota (`?dryRun=1` lists without sending). Plan start dates are correct by the
owner's rule: payments before `start_date` don't count. "Pendiente" (`cuotaDelMes`) is the current
month's unpaid quota and is separate from atraso; the cron only looks at `enAtraso`.
`/api/erp/appData` requires an admin on every method; client code calls it through
`fetchAdmin` (`src/lib/locales/fetchAdmin.ts`).

Cuentas por pagar y pagos recurrentes: "Por pagar" in the sidebar and the dashboard KPIs link to
`/admin/invoice?tipo=compras` (`tipo=ventas` for receivables); the invoices page presets the Facturas tab and
`isSellFilter` from that param and shows the recurring-payments panel (`PagosRecurrentes`). Attachments: `metadata.files`
is an array of `{s3Key, fileName}`; `CreateInvoice` uploads before creating (`files` in the payload, persisted by
`createPendingRecord`), and existing invoices append through `PATCH /api/erp/pendingRecord/update` with `appendFiles`
(`updatePendingRecord` concatenates, never replaces). Client helpers in `src/lib/erp/adjuntos.ts` (PDF/images only,
4 MB per file, under Vercel's body limit). Recurring payables (migration `20261210_pagos_recurrentes.sql`, applied
2026-12-09): `recurring_payables` + `recurring_payable_runs` (unique per due date = idempotency, the claim is inserted before
the invoice). Pure calendar in `src/lib/pagos/recurrencia.ts` (reuses `fechasDeCuotas`, always from `start_date`; `next_due`
is the lower bound, max 12 invoices per plan per run; pausing/resuming or editing the schedule resets `next_due` to the
first date from today). Data in `src/lib/data/recurrentes.ts`, route `/api/erp/recurringPayables` (admin, answers
`installed:false` without the tables), daily cron `/api/cron/pagos-recurrentes` (Bearer `CRON_SECRET`, `?dryRun=1` writes
nothing). Each due date creates one purchase invoice via `createPendingRecord`; paying it stays manual. Creating a plan
also invoices its past due dates right away (`generarDePlan`, same engine as the cron). The panel shows "Pendiente"
while any generated invoice has a balance (`listarRecurrentes` joins runs → `pending_records_computed`), with
Pagar/Ver/Editar/PDF per invoice wired to the invoices page handlers. Check:
`npx tsx scripts/recurrencia-check.ts`.

Deleting a document: "Eliminar" (FinancesModule and `/admin/invoice`, also in Historial) calls
`DELETE /api/erp/pendingRecord/[id]` (admin, via `fetchAdmin`) → `deletePendingRecord`: hard delete
(lines, taxes, payments and events cascade), removes attachments from Storage unless another document
references the same `s3Key`, and the journal sync voids its entries. A live e-CF (`ecf_documents` without
error and not REJECTED/ERROR) blocks it with 409. "Archivar" (PATCH, `archived_at`) stays for non-quotes.

Group payment (Facturas tab): `payPendingRecordsGroup` (`src/lib/data/records.ts`, route
`/api/erp/pendingRecord/payGroup`) validates everything first (same beneficiary, isSell and
currency, balance > 0), splits the amount oldest-first with `src/lib/pagos/repartir.ts`, then calls
`pay_pending_record` once per invoice with a shared `metadata.groupPaymentId`. Not atomic: on a
mid-way failure it stops and returns which invoices were paid (HTTP 207). One journal sync at the end.

Project budget by line items: `divisions.metadata.presupuesto` (zones → partidas, indirect costs
with % and base) is the source; `budget` and `budgetCategories` (`pres-*` ids, name
`"P01 · Descripción"`) are derived from it by `src/lib/presupuesto/calculo.ts` on every save.
Categories without the `pres-` prefix are extras kept and added to `budget`. Import xlsx/csv via
`/api/erp/budget/parse` (`src/lib/presupuesto/parsear.ts`, `src/lib/xlsx.ts`). Check:
`npx tsx scripts/presupuesto-check.ts`.
Invoice lines link to a partida through `pending_record_elements.comment`;
`src/lib/presupuesto/avance.ts` resolves it (`resolverPartida`: exact name, code, description,
indirect) and computes facturado / cobrado / gastado per partida (`avancePorPartida`, sales and
purchases, net of tax, DOP). Check: `npx tsx scripts/avance-check.ts`.

Pronesoft e-CF (E31/E32), behind `PRONESOFT_EMISION=true` (default off: nothing changes). The client
(`src/lib/pronesoft/client.ts`) is fail-closed: it throws without `PRONESOFT_API_URL`,
`PRONESOFT_ENVIRONMENT`, `PRONESOFT_TENANT_ID`, `PRONESOFT_CLIENT_ID` or `PRONESOFT_CLIENT_SECRET`, and
always sends `x-tenant-id` (without it the API acts as the parent company). `payload.ts` builds the
submit body (pure; prices go with ITBIS included, `taxedAmountIndicator: "1"`) and refuses to emit if its
total differs from `pending_records_computed.amount` by more than 0.01. `src/lib/data/ecf.ts` emits,
stores the result in `ecf_documents` and sets `pending_records.tax_id = encf`;
`createPendingRecord` skips the local E31/E32 sequence when the flag is on and returns an `ecf` result
(the invoice exists even if emission fails; retry at `/api/erp/ecf/emit`, sync at `/api/erp/ecf/status`).
Webhook: `app/api/webhooks/pronesoft` (HMAC-SHA256, plain or derived secret). First version is DOP and
ITBIS 18/16/0/exempt only; USD, ISC/CDT, line discounts and mixed taxed/exempt lines are rejected.
Migration `20261209_ecf_documents.sql` applied 2026-12-09, but the company is not certified with the DGII yet:
do not enable the flag in production. Check: `npx tsx scripts/ecf-check.ts`.

Dashboard totals (`/admin`): `calcularTotales` in `src/lib/dashboard/totales.ts` is the pure calculation behind
`useDashboardMetrics`; everything is summed from the invoice items with `aPesos` (not from `resume`, which includes
test projects). Invoices of `PROYECTOS_DE_PRUEBA` (the archived "Ejemplo" divisions) are excluded from every total,
count and chart. Receivable/payable use `dueToPay` as is (it can be negative). "Archived" means an invoice whose division
is not in `divisions` (active only); it stays in the total and is shown as a breakdown. Locales (collected and balance
of sold units, per division, from `useLocalesGlobal`) are added to Cobrado/Por cobrar and the project cards, never to
`salesNet`/margin. Check: `npx tsx scripts/dashboard-totales-check.ts`.

Documentos en USD: cotizaciones, órdenes y facturas (compra y venta) se crean y editan en US$ desde `CreateInvoice` /
`EditInvoiceDialog` (selector y tasa en `MonedaDocumento.tsx`, tasa del día precargada y editable). La tasa del documento
es `metadata.exchangeRate` (pesos por US$1, solo en USD; `createPendingRecord` y `updatePendingRecord` la persisten sin
borrar el resto de la metadata). Los importes del documento quedan en su moneda; el equivalente en pesos se calcula con esa
tasa (`aPesos(monto, moneda, tasa)`) en el dashboard, el avance por partida, Cuenta corriente y los PDF (que añaden
"Tasa · Total en pesos"). E31/E32 solo en pesos. `search_pending_records.resume` mezcla monedas, así que los KPI de
Finanzas leen `saldos` (`saldosPorMoneda`, pedido con `conSaldos=true` a `/api/erp/pendingRecord`): pesos como cifra y
dólares aparte, nunca sumados. Los pagos mandan `currency` y, en USD, `amountConversion` (monto x tasa del día; el pago
en grupo lo calcula en el servidor). `20261221_asientos_usd.sql` (aplicada 2026-12-21) hace que el diario asiente los USD en
pesos con la tasa del documento (62.8 si falta); en pesos la vista produce exactamente el mismo
texto que antes, porque cambiar la escala de un número cambia `source_hash` y la sincronización
recrearía asientos. En el formulario la tasa no se edita: en US$ es siempre la de venta del día.

Verification scripts in `scripts/etl/`: `reconcile.mjs` (totals and states against the
migrated source), `smoke.mjs` (functional writes, creates and cleans up after itself).

### Component Organization

```
src/components/
  dashboard/     # Admin overview: DashboardView, KPICard, CreateInvoice, PayInvoiceModal, etc.
  project/       # Project detail tabs: FinancesModule, BudgetModule, CuentasPorCobrar/PagarModule, PersonnelModule, MaterialsModule
  projects/      # LocalesSection (units), ClientesSection (buyers)
  charts/        # Chart.js / Recharts wrappers
  ui/            # Radix-based primitives (shadcn-style)
```

### PDF Generation

PDF files live in `lib/` (root-level, not `src/lib/`):

- `generateInvoicePDF.ts`, `generateQuotePDF.ts` — for ERP invoices/quotes
- `generateCuentasPorCobrarPDF.ts`, `generateCuentasPorPagarPDF.ts` — for accounts modules

Every text in a PDF goes through `wrapText` / `fitText` (`lib/pdfText.ts`) with an
explicit column width, never a bare `drawText` with variable text: descriptions wrap
(long tokens are cut by character), single-line cells shrink then truncate, and amounts are
right-aligned in their column. Table rows go through `dibujarFila` so they paginate by
their real height. Each generator exposes `construir*PDF` (bytes + filename, no DOM) next
to the download wrapper. Run `npx tsx scripts/pdf-layout-check.ts` (writes sample PDFs to
the scratchpad dir or the path you pass) before accepting any change in
`lib/generate*PDF.ts` or `src/lib/generateLocalQuotePDF.ts`: it must report 0 overlaps and
0 out-of-margin texts.

Tax rate constants are in `lib/taxRates.ts`. Dominican Republic taxes: ITBIS 18%/16%, ISC 10%, CDT 2%. ISR retention (10%) is applied on vendor invoices.

### Key Domain Concepts

- **locales** — commercial units (Supabase table), each has level, area, price, status
- **persona_fisica / persona_juridica** — individual vs. corporate buyers
- **product_allocations** — reservations linking a buyer to a product; `status: "approved"` triggers the kiosk celebration animation
- **PendingRecord** — an invoice, quote or order; `isSell: true` = sale, `isSell: false` = purchase.
  Serialized to the UI with `isSell` as `0`/`1`, not boolean — several components compare
  with `=== 0` / `=== 1`
- **Division** — a project. The `[id]` in `/admin/projects/[id]` _is_ the division id;
  project metadata (client, status, budget, budgetCategories…) lives in `divisions.metadata`

### Environment Variables

```
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY           # server-only; required, the app refuses to boot without it
RESEND_API_KEY                      # for email actions in src/actions/
NEXT_PUBLIC_SITE_URL
API_AUTH_REQUIRED                   # optional; "true" makes proxy.ts guard /api/erp/*
CRON_SECRET                         # required by /api/cron/atrasos (Bearer); without it the route answers 500
PRONESOFT_EMISION                   # "true" turns on e-CF emission through Pronesoft; default off
PRONESOFT_API_URL                   # e.g. https://api.ecf.pronesoft.com (no default)
PRONESOFT_ENVIRONMENT               # TesteCF | CerteCF | eCF (no default)
PRONESOFT_TENANT_ID                 # Daka's RNC; sent as x-tenant-id, required
PRONESOFT_CLIENT_ID                 # server-only
PRONESOFT_CLIENT_SECRET             # server-only
PRONESOFT_WEBHOOK_SECRET            # verifies /api/webhooks/pronesoft; without it the route answers 503
```

The `GESTIONO_*` variables are no longer read by the app. `scripts/etl/` still needs them
if the migration tooling is ever re-run.

### Styling

Tailwind CSS v4 is the primary styling approach. Bootstrap 5 is also imported globally (legacy) — prefer Tailwind for new work. Brand gold color: `#A9780F`. Dark background: `#131E29`.

The `src/components/ui/` components follow shadcn/ui patterns with `clsx` + `tailwind-merge` via `src/lib/utils.ts`.
