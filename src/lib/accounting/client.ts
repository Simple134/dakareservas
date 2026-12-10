/**
 * Helpers de fetch del módulo contable para componentes de cliente.
 * Mandan el token de la sesión en Authorization (no viaja en cookies).
 * Si el módulo no está instalado (503), lanzan `ModuloNoInstaladoClienteError`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/src/lib/supabase/client";
import type { RespuestaFactibilidad } from "@/src/lib/factibilidad/calculo";
import type { FiscalNumeral } from "@/src/types/erp";
import type {
  Account,
  AccountPayload,
  BalanceGeneral,
  BankAccount,
  BankAccountPayload,
  BankStatementLine,
  CuentaCritica,
  EstadoResultados,
  FlujoMensual,
  JournalEntry,
  JournalEntryPayload,
  JournalPage,
  JournalQuery,
  MatchProposal,
  Reconciliation,
  ReconciliationPayload,
  StatementLinePayload,
  SyncResult,
  TasaDelDia,
  TaxSummary,
} from "@/src/types/accounting";

/** Cliente sin tipos generados: las tablas contables no están en el esquema tipado. */
export const sbContable = supabase as unknown as SupabaseClient;

const BASE = "/api/erp/accounting";

export class ModuloNoInstaladoClienteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModuloNoInstaladoClienteError";
  }
}

async function cabeceras(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function pedir<T>(ruta: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BASE}${ruta}`, {
    ...init,
    headers: { ...(await cabeceras()), ...init.headers },
  });
  const cuerpo = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (cuerpo?.code === "NOT_INSTALLED") {
      throw new ModuloNoInstaladoClienteError(cuerpo.error);
    }
    throw new Error(cuerpo?.error ?? `Error ${res.status}`);
  }
  return cuerpo as T;
}

const enviar = (metodo: string, cuerpo?: unknown): RequestInit => ({
  method: metodo,
  body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
});

const query = (
  params: Record<string, string | number | boolean | undefined>,
) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : "";
};

export const fetchAccounts = () => pedir<Account[]>("/accounts");
export const createAccount = (p: AccountPayload) =>
  pedir<Account>("/accounts", enviar("POST", p));
export const updateAccount = (id: number, p: Partial<AccountPayload>) =>
  pedir<Account>("/accounts", enviar("PUT", { id, ...p }));

export const fetchBankAccounts = () => pedir<BankAccount[]>("/bankAccounts");
export const createBankAccount = (p: BankAccountPayload) =>
  pedir<BankAccount>("/bankAccounts", enviar("POST", p));

export const fetchJournal = (q: JournalQuery = {}) =>
  pedir<JournalPage>(`/journal${query({ ...q })}`);
export const createJournalEntry = (p: JournalEntryPayload) =>
  pedir<JournalEntry>("/journal", enviar("POST", p));
export const postJournalEntry = (id: number) =>
  pedir<JournalEntry>(`/journal/${id}/post`, enviar("POST"));
export const voidJournalEntry = (id: number, reason: string) =>
  pedir<JournalEntry>(`/journal/${id}/void`, enviar("POST", { reason }));

export const syncJournal = () => pedir<SyncResult>("/sync", enviar("POST"));

export const fetchStatementLines = (
  bankAccountId: number,
  f: { from?: string; to?: string; matched?: boolean } = {},
) => pedir<BankStatementLine[]>(`/statements${query({ bankAccountId, ...f })}`);
export const importStatementLines = (
  bankAccountId: number,
  lines: StatementLinePayload[],
) =>
  pedir<BankStatementLine[]>(
    "/statements",
    enviar("POST", { bankAccountId, lines }),
  );

export const fetchMatchProposals = (bankAccountId: number, days?: number) =>
  pedir<MatchProposal[]>(`/reconcile${query({ bankAccountId, days })}`);
export const applyMatches = (
  bankAccountId: number,
  matches: { statementLineId: number; journalLineId: number }[],
) =>
  pedir<{ applied: number }>(
    "/reconcile",
    enviar("POST", { bankAccountId, matches }),
  );

export const fetchReconciliations = (bankAccountId?: number) =>
  pedir<Reconciliation[]>(`/reconciliations${query({ bankAccountId })}`);
export const createReconciliation = (p: ReconciliationPayload) =>
  pedir<Reconciliation>("/reconciliations", enviar("POST", p));
export const closeReconciliation = (id: number) =>
  pedir<Reconciliation>(`/reconciliations/${id}/close`, enviar("POST"));

export const fetchBalanceGeneral = (asOf?: string) =>
  pedir<BalanceGeneral>(`/reports/balance${query({ asOf })}`);
export const fetchEstadoResultados = (from?: string, to?: string) =>
  pedir<EstadoResultados>(`/reports/income${query({ from, to })}`);
export const fetchFlujoMensual = (year?: number) =>
  pedir<FlujoMensual>(`/reports/monthly${query({ year })}`);
export const fetchCuentasCriticas = (limit?: number) =>
  pedir<CuentaCritica[]>(`/reports/critical${query({ limit })}`);
export const fetchTaxSummary = (year?: number) =>
  pedir<TaxSummary>(`/taxes/summary${query({ year })}`);
export const fetchFactibilidad = (divisionId?: number) =>
  pedir<RespuestaFactibilidad>(`/feasibility${query({ divisionId })}`);
export const fetchTasaDelDia = () => pedir<TasaDelDia>("/exchangeRate");

/** Secuencias NCF (ruta del ERP, fuera de /accounting). */
export async function fetchFiscalNumerals(): Promise<FiscalNumeral[]> {
  const res = await fetch("/api/erp/fiscalNumerals", {
    headers: await cabeceras(),
  });
  if (!res.ok)
    throw new Error("No se pudieron leer los comprobantes fiscales.");
  return res.json();
}

/** Saldos por cuenta (vista account_balances, solo asientos contabilizados). RLS: solo admin. */
export async function fetchAccountBalances(): Promise<Map<number, number>> {
  const { data, error } = await sbContable
    .from("account_balances")
    .select("account_id, balance");
  if (error) {
    if (error.code === "42P01" || error.code === "PGRST205") {
      throw new ModuloNoInstaladoClienteError(
        "El módulo contable no está instalado.",
      );
    }
    throw new Error("No se pudieron leer los saldos de las cuentas.");
  }
  return new Map(data.map((b) => [b.account_id as number, Number(b.balance)]));
}
