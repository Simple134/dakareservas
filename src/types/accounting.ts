/** Tipos del módulo contable (plan de cuentas, libro diario, conciliación). */

export type AccountType =
  "activo" | "pasivo" | "patrimonio" | "ingreso" | "costo" | "gasto";
export type AccountNature = "deudora" | "acreedora";

export interface Account {
  id: number;
  code: string;
  name: string;
  type: AccountType;
  nature: AccountNature;
  parentId: number | null;
  isControl: boolean;
  active: boolean;
}

export interface AccountPayload {
  code: string;
  name: string;
  type: AccountType;
  nature: AccountNature;
  parentId?: number | null;
  isControl?: boolean;
  active?: boolean;
}

export type BankAccountKind = "corriente" | "ahorro";
export type BankCurrency = "DOP" | "USD";

export interface BankAccount {
  id: number;
  bancoId: number;
  bancoNombre: string | null;
  name: string;
  number: string | null;
  kind: BankAccountKind;
  currency: BankCurrency;
  accountId: number;
  openingBalance: number;
  openingDate: string | null;
  active: boolean;
  /** Saldo en libros: el de la cuenta contable vinculada (solo contabilizados). */
  bookBalance: number;
}

export interface BankAccountPayload {
  bancoId: number;
  name: string;
  number?: string | null;
  kind?: BankAccountKind;
  currency?: BankCurrency;
  accountId: number;
  openingBalance?: number;
  openingDate?: string | null;
}

export type JournalKind =
  | "diario"
  | "ajuste"
  | "depreciacion"
  | "nomina"
  | "cobro"
  | "pago"
  | "apertura";
export type JournalStatus = "borrador" | "contabilizado" | "anulado";

export interface JournalLine {
  id: number;
  entryId: number;
  accountId: number;
  accountCode: string | null;
  accountName: string | null;
  debit: number;
  credit: number;
  description: string | null;
}

export interface JournalEntry {
  id: number;
  entryDate: string;
  kind: JournalKind;
  concept: string;
  status: JournalStatus;
  sourceType: string | null;
  sourceId: string | null;
  divisionId: number | null;
  createdBy: string | null;
  createdAt: string;
  voidedReason: string | null;
  lines: JournalLine[];
  totalDebit: number;
  totalCredit: number;
}

export interface JournalLinePayload {
  accountId: number;
  debit?: number;
  credit?: number;
  description?: string | null;
}

export interface JournalEntryPayload {
  entryDate: string;
  kind?: JournalKind;
  concept: string;
  /** "contabilizado" lo registra ya posteado. Por defecto, borrador. */
  status?: "borrador" | "contabilizado";
  sourceType?: string | null;
  sourceId?: string | null;
  divisionId?: number | null;
  lines: JournalLinePayload[];
}

export interface JournalQuery {
  from?: string;
  to?: string;
  kind?: JournalKind;
  status?: JournalStatus;
  page?: number;
  pageSize?: number;
}

export interface JournalPage {
  items: JournalEntry[];
  total: number;
  page: number;
  pageSize: number;
}

export interface BankStatementLine {
  id: number;
  bankAccountId: number;
  lineDate: string;
  description: string | null;
  reference: string | null;
  /** Con signo: positivo = depósito, negativo = retiro. */
  amount: number;
  matchedLineId: number | null;
  reconciliationId: number | null;
  importedAt: string;
}

export interface StatementLinePayload {
  lineDate: string;
  description?: string | null;
  reference?: string | null;
  amount: number;
}

export interface MatchProposal {
  statementLineId: number;
  journalLineId: number;
  entryId: number;
  entryDate: string;
  concept: string;
  amount: number;
  /** Días de diferencia entre el extracto y el asiento. */
  daysApart: number;
  referenceMatch: boolean;
}

export type ReconciliationStatus = "abierta" | "cerrada";

export interface Reconciliation {
  id: number;
  bankAccountId: number;
  periodEnd: string;
  statementBalance: number;
  bookBalance: number;
  inTransit: number;
  difference: number;
  status: ReconciliationStatus;
  notes: string | null;
  closedBy: string | null;
  closedAt: string | null;
}

export interface ReconciliationPayload {
  bankAccountId: number;
  periodEnd: string;
  statementBalance: number;
  inTransit?: number;
  notes?: string | null;
}

export interface StatementAccountRow {
  accountId: number;
  code: string;
  name: string;
  amount: number;
}

export interface StatementSection {
  type: AccountType;
  rows: StatementAccountRow[];
  total: number;
}

export interface BalanceGeneral {
  asOf: string;
  activo: StatementSection;
  pasivo: StatementSection;
  patrimonio: StatementSection;
  /** Ingresos − costos − gastos acumulados hasta la fecha (no hay cierre de ejercicio). */
  resultadoPeriodo: number;
  totalPasivoPatrimonio: number;
  /** activo = pasivo + patrimonio + resultado del período */
  cuadra: boolean;
  diferencia: number;
}

export interface EstadoResultados {
  from: string;
  to: string;
  ingreso: StatementSection;
  costo: StatementSection;
  gasto: StatementSection;
  utilidadBruta: number;
  utilidadNeta: number;
}

export interface TaxMonth {
  /** 1..12 */
  month: number;
  itbisVentas: number;
  itbisCompras: number;
  /** itbisVentas − itbisCompras: positivo = a pagar, negativo = a favor. */
  itbisNeto: number;
  isrRetenido: number;
}

export interface TaxSummary {
  year: number;
  months: TaxMonth[];
  totals: Omit<TaxMonth, "month">;
}

export interface FlujoMes {
  /** 1..12 */
  month: number;
  ingreso: number;
  costo: number;
  gasto: number;
}

export interface FlujoMensual {
  year: number;
  months: FlujoMes[];
}

/** Factura con saldo pendiente. `saldo` está en `currency`, la moneda del documento. */
export interface CuentaCritica {
  id: number;
  tipo: "cobro" | "pago";
  tercero: string | null;
  documento: string | null;
  saldo: number;
  currency: string;
  /** YYYY-MM-DD */
  dueDate: string | null;
}

/** Tasa de referencia USD/DOP del Banco Central; `fija` si no se pudo consultar. */
export interface TasaDelDia {
  compra: number;
  venta: number;
  /** YYYY-MM-DD */
  fecha: string;
  fuente: "bcrd" | "fija";
}

/** Resultado de `sync_journal_entries`. */
export interface SyncResult {
  creados: number;
  anulados: number;
  sin_cambios: number;
  errores: number;
  detalle_errores: { tipo: string; origen: string; error: string }[];
}
