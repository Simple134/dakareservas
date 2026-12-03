/**
 * Módulo contable sobre Postgres: plan de cuentas, bancos, libro diario,
 * conciliación y estados financieros.
 *
 * Solo servidor (usa la service_role). Las escrituras atómicas del libro diario
 * viven en funciones de Postgres (`create_journal_entry`, `post_journal_entry`,
 * `void_journal_entry`); aquí solo se validan y se llaman.
 *
 * Si la migración 20261202_contabilidad.sql no está aplicada, las funciones
 * lanzan `ModuloNoInstaladoError` en vez de un 500 opaco. El resumen de
 * impuestos no depende de ella: lee las facturas que ya existen.
 */
import { supabaseAdmin } from "@/src/lib/supabase/admin";
import type { Row } from "./mappers";
import type {
  Account,
  AccountPayload,
  AccountType,
  BalanceGeneral,
  BankAccount,
  BankAccountPayload,
  BankStatementLine,
  CuentaCritica,
  EstadoResultados,
  FlujoMensual,
  JournalEntry,
  JournalEntryPayload,
  JournalKind,
  JournalLine,
  JournalPage,
  JournalQuery,
  JournalStatus,
  MatchProposal,
  Reconciliation,
  ReconciliationPayload,
  StatementLinePayload,
  StatementSection,
  SyncResult,
  TaxMonth,
  TaxSummary,
} from "@/src/types/accounting";

// ------------------------------------------------------------------ errores

export class ModuloNoInstaladoError extends Error {
  constructor() {
    super(
      "El módulo contable aún no está instalado: falta aplicar la migración 20261202_contabilidad.sql",
    );
    this.name = "ModuloNoInstaladoError";
  }
}

/** Error de validación o de regla de negocio, con el status HTTP que le toca. */
export class ContabilidadError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "ContabilidadError";
  }
}

/** Relación o función inexistente: Postgres 42P01/42883, PostgREST PGRST205/PGRST202. */
const NO_INSTALADO = new Set(["42P01", "42883", "PGRST205", "PGRST202"]);

const fallar = (
  contexto: string,
  error: { message: string; code?: string },
): never => {
  const code = error.code ?? "";
  if (NO_INSTALADO.has(code)) throw new ModuloNoInstaladoError();
  if (code === "42501") throw new ContabilidadError("No autorizado", 403);
  // P0001: RAISE EXCEPTION de las funciones; el mensaje ya está en español.
  if (code === "P0001") throw new ContabilidadError(error.message, 400);
  if (code === "23505") {
    throw new ContabilidadError(
      `${contexto}: ya existe un registro igual`,
      409,
    );
  }
  if (["23503", "23514", "22P02", "22007", "22008"].includes(code)) {
    throw new ContabilidadError(`${contexto}: datos no válidos`, 400);
  }
  throw new Error(`${contexto}: ${error.message}`);
};

// ----------------------------------------------------------------- utilidades

/** Redondea a centavos. */
export const r2 = (n: number): number =>
  Math.round((n + Number.EPSILON) * 100) / 100;
const num = (v: unknown): number => r2(Number(v ?? 0));
const cents = (n: number): number => Math.round(n * 100);

const TIPOS: readonly AccountType[] = [
  "activo",
  "pasivo",
  "patrimonio",
  "ingreso",
  "costo",
  "gasto",
];
const KINDS: readonly JournalKind[] = [
  "diario",
  "ajuste",
  "depreciacion",
  "nomina",
  "cobro",
  "pago",
  "apertura",
];
const STATUSES: readonly JournalStatus[] = [
  "borrador",
  "contabilizado",
  "anulado",
];

/** Valida 'YYYY-MM-DD' como fecha real. */
export function parseDate(valor: unknown, campo: string): string {
  const s = typeof valor === "string" ? valor : "";
  const d = new Date(`${s}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(s) ||
    Number.isNaN(d.getTime()) ||
    d.toISOString().slice(0, 10) !== s
  ) {
    throw new ContabilidadError(
      `${campo} debe ser una fecha AAAA-MM-DD válida`,
    );
  }
  return s;
}

function entero(valor: unknown, campo: string): number {
  const n = Number(valor);
  if (!Number.isInteger(n) || n <= 0) {
    throw new ContabilidadError(`${campo} no es válido`);
  }
  return n;
}

function importe(valor: unknown, campo: string): number {
  const n = Number(valor);
  if (valor === null || valor === "" || !Number.isFinite(n)) {
    throw new ContabilidadError(`${campo} debe ser un número`);
  }
  return r2(n);
}

const texto = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : null;

/** Pagina una consulta de PostgREST (tope de 1000 filas por petición). */
async function traerTodo(
  contexto: string,
  consulta: (
    desde: number,
    hasta: number,
  ) => PromiseLike<{
    data: Row[] | null;
    error: { message: string; code?: string } | null;
  }>,
): Promise<Row[]> {
  const PAGINA = 1000;
  const filas: Row[] = [];
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await consulta(desde, desde + PAGINA - 1);
    if (error) fallar(contexto, error);
    filas.push(...(data ?? []));
    if ((data ?? []).length < PAGINA) return filas;
  }
}

// ------------------------------------------------------------------- cuentas

const mapAccount = (r: Row): Account => ({
  id: r.id,
  code: r.code,
  name: r.name,
  type: r.type,
  nature: r.nature,
  parentId: r.parent_id ?? null,
  isControl: Boolean(r.is_control),
  active: Boolean(r.active),
});

function validarCuenta(p: Partial<AccountPayload>, completa: boolean): Row {
  const fila: Row = {};
  if (completa || p.code !== undefined) {
    const code = texto(p.code);
    if (!code || !/^\d+(\.\d+)*$/.test(code)) {
      throw new ContabilidadError("El código debe ser numérico, p. ej. 1.1.01");
    }
    fila.code = code;
  }
  if (completa || p.name !== undefined) {
    const name = texto(p.name);
    if (!name) throw new ContabilidadError("El nombre es obligatorio");
    fila.name = name;
  }
  if (completa || p.type !== undefined) {
    if (!TIPOS.includes(p.type as AccountType)) {
      throw new ContabilidadError("Tipo de cuenta no válido");
    }
    fila.type = p.type;
  }
  if (completa || p.nature !== undefined) {
    if (p.nature !== "deudora" && p.nature !== "acreedora") {
      throw new ContabilidadError("Naturaleza no válida");
    }
    fila.nature = p.nature;
  }
  if (p.parentId !== undefined) {
    fila.parent_id =
      p.parentId === null ? null : entero(p.parentId, "La cuenta padre");
  }
  if (p.isControl !== undefined) fila.is_control = Boolean(p.isControl);
  if (p.active !== undefined) fila.active = Boolean(p.active);
  return fila;
}

export async function listAccounts(): Promise<Account[]> {
  const { data, error } = await supabaseAdmin
    .from("ledger_accounts")
    .select("*")
    .order("code", { ascending: true });
  if (error) fallar("listar cuentas", error);
  return (data ?? []).map(mapAccount);
}

export async function createAccount(payload: AccountPayload): Promise<Account> {
  const { data, error } = await supabaseAdmin
    .from("ledger_accounts")
    .insert(validarCuenta(payload, true))
    .select("*")
    .single();
  if (error) fallar("crear cuenta", error);
  return mapAccount(data);
}

export async function updateAccount(
  id: number,
  payload: Partial<AccountPayload>,
): Promise<Account> {
  const fila = validarCuenta(payload, false);
  if (fila.parent_id === id) {
    throw new ContabilidadError("Una cuenta no puede ser su propio padre");
  }
  if (!Object.keys(fila).length)
    throw new ContabilidadError("Nada que actualizar");
  const { data, error } = await supabaseAdmin
    .from("ledger_accounts")
    .update(fila)
    .eq("id", id)
    .select("*")
    .maybeSingle();
  if (error) fallar("actualizar cuenta", error);
  if (!data) throw new ContabilidadError("La cuenta no existe", 404);
  return mapAccount(data);
}

// ------------------------------------------------------------------- libro

interface LineaMayor {
  account_id: number;
  entry_date: string;
  debit: number;
  credit: number;
}

/** Líneas de asientos contabilizados, opcionalmente acotadas por fecha y cuenta. */
async function lineasContabilizadas(filtro: {
  from?: string;
  to?: string;
  accountId?: number;
}): Promise<LineaMayor[]> {
  const filas = await traerTodo("leer el libro mayor", (desde, hasta) => {
    let q = supabaseAdmin
      .from("journal_lines")
      .select(
        "id, account_id, debit, credit, journal_entries!inner(entry_date, status)",
      )
      .eq("journal_entries.status", "contabilizado");
    if (filtro.from) q = q.gte("journal_entries.entry_date", filtro.from);
    if (filtro.to) q = q.lte("journal_entries.entry_date", filtro.to);
    if (filtro.accountId) q = q.eq("account_id", filtro.accountId);
    return q.order("id").range(desde, hasta);
  });
  return filas.map((l) => ({
    account_id: l.account_id,
    entry_date: l.journal_entries.entry_date,
    debit: Number(l.debit),
    credit: Number(l.credit),
  }));
}

/** Saldo de una cuenta a una fecha, con el signo de su naturaleza. */
async function saldoContable(accountId: number, asOf: string): Promise<number> {
  const { data, error } = await supabaseAdmin
    .from("ledger_accounts")
    .select("nature")
    .eq("id", accountId)
    .maybeSingle();
  if (error) fallar("leer cuenta", error);
  if (!data) throw new ContabilidadError("La cuenta contable no existe", 404);
  const lineas = await lineasContabilizadas({ to: asOf, accountId });
  const neto =
    lineas.reduce((s, l) => s + cents(l.debit) - cents(l.credit), 0) / 100;
  return r2(data.nature === "deudora" ? neto : -neto);
}

const mapLine = (r: Row): JournalLine => ({
  id: r.id,
  entryId: r.entry_id,
  accountId: r.account_id,
  accountCode: r.accounts?.code ?? null,
  accountName: r.accounts?.name ?? null,
  debit: num(r.debit),
  credit: num(r.credit),
  description: r.description ?? null,
});

const mapEntry = (r: Row): JournalEntry => {
  const lines: JournalLine[] = (r.journal_lines ?? [])
    .map(mapLine)
    .sort((a: JournalLine, b: JournalLine) => a.id - b.id);
  return {
    id: r.id,
    entryDate: r.entry_date,
    kind: r.kind,
    concept: r.concept,
    status: r.status,
    sourceType: r.source_type ?? null,
    sourceId: r.source_id ?? null,
    divisionId: r.division_id ?? null,
    createdBy: r.created_by ?? null,
    createdAt: r.created_at,
    voidedReason: r.voided_reason ?? null,
    lines,
    totalDebit: r2(lines.reduce((s, l) => s + l.debit, 0)),
    totalCredit: r2(lines.reduce((s, l) => s + l.credit, 0)),
  };
};

const ENTRY_SELECT =
  "*, journal_lines ( *, accounts:ledger_accounts ( code, name ) )";

export async function listJournalEntries(
  q: JournalQuery = {},
): Promise<JournalPage> {
  const page = Math.max(1, Math.floor(q.page ?? 1));
  const pageSize = Math.min(200, Math.max(1, Math.floor(q.pageSize ?? 50)));
  let query = supabaseAdmin
    .from("journal_entries")
    .select(ENTRY_SELECT, { count: "exact" });
  if (q.from) query = query.gte("entry_date", parseDate(q.from, "from"));
  if (q.to) query = query.lte("entry_date", parseDate(q.to, "to"));
  if (q.kind) {
    if (!KINDS.includes(q.kind))
      throw new ContabilidadError("Tipo de asiento no válido");
    query = query.eq("kind", q.kind);
  }
  if (q.status) {
    if (!STATUSES.includes(q.status))
      throw new ContabilidadError("Estado no válido");
    query = query.eq("status", q.status);
  }
  const { data, error, count } = await query
    .order("entry_date", { ascending: false })
    .order("id", { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (error) fallar("listar asientos", error);
  return {
    items: (data ?? []).map(mapEntry),
    total: count ?? 0,
    page,
    pageSize,
  };
}

export async function getJournalEntry(id: number): Promise<JournalEntry> {
  const { data, error } = await supabaseAdmin
    .from("journal_entries")
    .select(ENTRY_SELECT)
    .eq("id", id)
    .maybeSingle();
  if (error) fallar("leer asiento", error);
  if (!data) throw new ContabilidadError("El asiento no existe", 404);
  return mapEntry(data);
}

export async function createJournalEntry(
  payload: JournalEntryPayload,
  createdBy?: string | null,
): Promise<JournalEntry> {
  const entryDate = parseDate(payload.entryDate, "La fecha");
  const concept = texto(payload.concept);
  if (!concept) throw new ContabilidadError("El concepto es obligatorio");
  const kind = payload.kind ?? "diario";
  if (!KINDS.includes(kind))
    throw new ContabilidadError("Tipo de asiento no válido");
  const status = payload.status ?? "borrador";
  if (status !== "borrador" && status !== "contabilizado") {
    throw new ContabilidadError(
      "El estado inicial debe ser borrador o contabilizado",
    );
  }
  if (!Array.isArray(payload.lines) || payload.lines.length < 2) {
    throw new ContabilidadError("El asiento necesita al menos dos líneas");
  }

  let debitos = 0;
  let creditos = 0;
  const lines = payload.lines.map((l, i) => {
    const debit = importe(l.debit ?? 0, `Débito de la línea ${i + 1}`);
    const credit = importe(l.credit ?? 0, `Crédito de la línea ${i + 1}`);
    if (debit < 0 || credit < 0 || debit > 0 === credit > 0) {
      throw new ContabilidadError(
        `La línea ${i + 1} debe tener un solo importe positivo, en débito o en crédito`,
      );
    }
    debitos += cents(debit);
    creditos += cents(credit);
    return {
      account_id: entero(l.accountId, `La cuenta de la línea ${i + 1}`),
      debit,
      credit,
      description: texto(l.description),
    };
  });
  if (debitos !== creditos) {
    throw new ContabilidadError(
      `El asiento no cuadra: débitos ${debitos / 100} y créditos ${creditos / 100}`,
    );
  }

  const { data, error } = await supabaseAdmin.rpc("create_journal_entry", {
    p_entry: {
      entry_date: entryDate,
      kind,
      concept,
      status,
      source_type: texto(payload.sourceType),
      source_id: texto(payload.sourceId),
      division_id:
        payload.divisionId == null
          ? null
          : entero(payload.divisionId, "El proyecto"),
      created_by: createdBy ?? null,
    },
    p_lines: lines,
  });
  if (error) fallar("crear asiento", error);
  return getJournalEntry(Number(data));
}

export async function postJournalEntry(id: number): Promise<JournalEntry> {
  const { error } = await supabaseAdmin.rpc("post_journal_entry", { p_id: id });
  if (error) fallar("contabilizar asiento", error);
  return getJournalEntry(id);
}

export async function voidJournalEntry(
  id: number,
  reason: unknown,
): Promise<JournalEntry> {
  const motivo = texto(reason);
  if (!motivo) throw new ContabilidadError("Indica el motivo de la anulación");
  const { error } = await supabaseAdmin.rpc("void_journal_entry", {
    p_id: id,
    p_reason: motivo,
  });
  if (error) fallar("anular asiento", error);
  return getJournalEntry(id);
}

// ------------------------------------------------------------------- bancos

const mapBankAccount = (r: Row, bookBalance: number): BankAccount => ({
  id: r.id,
  bancoId: r.banco_id,
  bancoNombre: r.bancos?.nombre ?? null,
  name: r.name,
  number: r.number ?? null,
  kind: r.kind,
  currency: r.currency,
  accountId: r.account_id,
  openingBalance: num(r.opening_balance),
  openingDate: r.opening_date ?? null,
  active: Boolean(r.active),
  bookBalance,
});

export async function listBankAccounts(): Promise<BankAccount[]> {
  const { data, error } = await supabaseAdmin
    .from("bank_accounts")
    .select("*, bancos ( nombre )")
    .order("id", { ascending: true });
  if (error) fallar("listar cuentas bancarias", error);
  const filas = data ?? [];
  const saldos = new Map<number, number>();
  if (filas.length) {
    const { data: bal, error: errBal } = await supabaseAdmin
      .from("account_balances")
      .select("account_id, balance")
      .in(
        "account_id",
        filas.map((f: Row) => f.account_id),
      );
    if (errBal) fallar("leer saldos", errBal);
    for (const b of bal ?? []) saldos.set(b.account_id, num(b.balance));
  }
  return filas.map((f: Row) =>
    mapBankAccount(f, saldos.get(f.account_id) ?? 0),
  );
}

export async function createBankAccount(
  p: BankAccountPayload,
): Promise<BankAccount> {
  const name = texto(p.name);
  if (!name) throw new ContabilidadError("El nombre es obligatorio");
  const kind = p.kind ?? "corriente";
  const currency = p.currency ?? "DOP";
  if (kind !== "corriente" && kind !== "ahorro") {
    throw new ContabilidadError("Tipo de cuenta bancaria no válido");
  }
  if (currency !== "DOP" && currency !== "USD") {
    throw new ContabilidadError("Moneda no válida");
  }
  const { data, error } = await supabaseAdmin
    .from("bank_accounts")
    .insert({
      banco_id: entero(p.bancoId, "El banco"),
      name,
      number: texto(p.number),
      kind,
      currency,
      account_id: entero(p.accountId, "La cuenta contable"),
      opening_balance:
        p.openingBalance == null
          ? 0
          : importe(p.openingBalance, "El saldo inicial"),
      opening_date: p.openingDate
        ? parseDate(p.openingDate, "La fecha inicial")
        : null,
    })
    .select("*, bancos ( nombre )")
    .single();
  if (error) fallar("crear cuenta bancaria", error);
  const { data: bal } = await supabaseAdmin
    .from("account_balances")
    .select("balance")
    .eq("account_id", data.account_id)
    .maybeSingle();
  return mapBankAccount(data, num(bal?.balance));
}

async function getBankAccountRow(id: number): Promise<Row> {
  const { data, error } = await supabaseAdmin
    .from("bank_accounts")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) fallar("leer cuenta bancaria", error);
  if (!data) throw new ContabilidadError("La cuenta bancaria no existe", 404);
  return data;
}

// --------------------------------------------------------------- extractos

const mapStatementLine = (r: Row): BankStatementLine => ({
  id: r.id,
  bankAccountId: r.bank_account_id,
  lineDate: r.line_date,
  description: r.description ?? null,
  reference: r.reference ?? null,
  amount: num(r.amount),
  matchedLineId: r.matched_line_id ?? null,
  reconciliationId: r.reconciliation_id ?? null,
  importedAt: r.imported_at,
});

export async function importStatementLines(
  bankAccountId: number,
  lines: StatementLinePayload[],
): Promise<BankStatementLine[]> {
  if (!Array.isArray(lines) || !lines.length) {
    throw new ContabilidadError("No hay líneas para importar");
  }
  if (lines.length > 2000) {
    throw new ContabilidadError("Máximo 2000 líneas por importación");
  }
  await getBankAccountRow(bankAccountId);
  const filas = lines.map((l, i) => {
    const amount = importe(l.amount, `El importe de la línea ${i + 1}`);
    if (amount === 0)
      throw new ContabilidadError(`La línea ${i + 1} tiene importe cero`);
    return {
      bank_account_id: bankAccountId,
      line_date: parseDate(l.lineDate, `La fecha de la línea ${i + 1}`),
      description: texto(l.description),
      reference: texto(l.reference),
      amount,
    };
  });
  const { data, error } = await supabaseAdmin
    .from("bank_statement_lines")
    .insert(filas)
    .select("*");
  if (error) fallar("importar extracto", error);
  return (data ?? []).map(mapStatementLine);
}

export async function listStatementLines(
  bankAccountId: number,
  filtro: { from?: string; to?: string; matched?: boolean } = {},
): Promise<BankStatementLine[]> {
  const filas = await traerTodo("listar extracto", (desde, hasta) => {
    let q = supabaseAdmin
      .from("bank_statement_lines")
      .select("*")
      .eq("bank_account_id", bankAccountId);
    if (filtro.from) q = q.gte("line_date", parseDate(filtro.from, "from"));
    if (filtro.to) q = q.lte("line_date", parseDate(filtro.to, "to"));
    if (filtro.matched === true) q = q.not("matched_line_id", "is", null);
    if (filtro.matched === false) q = q.is("matched_line_id", null);
    return q.order("line_date").order("id").range(desde, hasta);
  });
  return filas.map(mapStatementLine);
}

const diasEntre = (a: string, b: string): number =>
  Math.abs(Math.round((Date.parse(a) - Date.parse(b)) / 86_400_000));

const norm = (s: unknown): string =>
  String(s ?? "")
    .trim()
    .toLowerCase();

/**
 * Propone emparejamientos entre el extracto sin conciliar y las líneas del
 * libro en la cuenta contable del banco: mismo importe exacto y fecha a ±`dias`.
 * Si el extracto trae referencia y el asiento tiene `source_id`, deben coincidir.
 * No escribe nada: se aplica con `applyMatches`.
 */
export async function proposeMatches(
  bankAccountId: number,
  dias = 3,
): Promise<MatchProposal[]> {
  const banco = await getBankAccountRow(bankAccountId);
  const sinConciliar = (
    await listStatementLines(bankAccountId, { matched: false })
  ).filter((l) => l.reconciliationId === null);
  if (!sinConciliar.length) return [];

  const fechas = sinConciliar.map((l) => Date.parse(l.lineDate));
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const margen = dias * 86_400_000;
  const desde = iso(Math.min(...fechas) - margen);
  const hasta = iso(Math.max(...fechas) + margen);

  const [libro, usadas] = await Promise.all([
    traerTodo("leer el libro", (a, b) =>
      supabaseAdmin
        .from("journal_lines")
        .select(
          "id, entry_id, debit, credit, journal_entries!inner(entry_date, concept, status, source_id)",
        )
        .eq("account_id", banco.account_id)
        .eq("journal_entries.status", "contabilizado")
        .gte("journal_entries.entry_date", desde)
        .lte("journal_entries.entry_date", hasta)
        .order("id")
        .range(a, b),
    ),
    traerTodo("leer emparejamientos", (a, b) =>
      supabaseAdmin
        .from("bank_statement_lines")
        .select("id, matched_line_id")
        .eq("bank_account_id", bankAccountId)
        .not("matched_line_id", "is", null)
        .order("id")
        .range(a, b),
    ),
  ]);
  const ocupadas = new Set(usadas.map((u) => u.matched_line_id));

  const candidatos: (MatchProposal & { _s: number; _j: number })[] = [];
  for (const s of sinConciliar) {
    for (const j of libro) {
      if (ocupadas.has(j.id)) continue;
      // El banco es una cuenta deudora: depósito = débito, retiro = crédito.
      const monto = r2(Number(j.debit) - Number(j.credit));
      if (cents(monto) !== cents(s.amount)) continue;
      const e = j.journal_entries;
      const dif = diasEntre(s.lineDate, e.entry_date);
      if (dif > dias) continue;
      const ambas = norm(s.reference) !== "" && norm(e.source_id) !== "";
      if (ambas && norm(s.reference) !== norm(e.source_id)) continue;
      candidatos.push({
        statementLineId: s.id,
        journalLineId: j.id,
        entryId: j.entry_id,
        entryDate: e.entry_date,
        concept: e.concept,
        amount: monto,
        daysApart: dif,
        referenceMatch: ambas,
        _s: s.id,
        _j: j.id,
      });
    }
  }
  // Voraz: primero las coincidencias por referencia y las más cercanas en fecha.
  candidatos.sort(
    (a, b) =>
      Number(b.referenceMatch) - Number(a.referenceMatch) ||
      a.daysApart - b.daysApart,
  );
  const sUsada = new Set<number>();
  const jUsada = new Set<number>();
  const propuestas: MatchProposal[] = [];
  for (const { _s, _j, ...p } of candidatos) {
    if (sUsada.has(_s) || jUsada.has(_j)) continue;
    sUsada.add(_s);
    jUsada.add(_j);
    propuestas.push(p);
  }
  return propuestas;
}

/** Aplica emparejamientos confirmados. Revalida importe y cuenta de cada par. */
export async function applyMatches(
  bankAccountId: number,
  pares: { statementLineId: number; journalLineId: number }[],
): Promise<number> {
  if (!Array.isArray(pares) || !pares.length) {
    throw new ContabilidadError("No hay emparejamientos que aplicar");
  }
  const banco = await getBankAccountRow(bankAccountId);
  let aplicados = 0;
  for (const par of pares) {
    const sId = entero(par.statementLineId, "La línea del extracto");
    const jId = entero(par.journalLineId, "La línea del libro");
    const [{ data: s, error: eS }, { data: j, error: eJ }] = await Promise.all([
      supabaseAdmin
        .from("bank_statement_lines")
        .select("id, amount, matched_line_id, reconciliation_id")
        .eq("id", sId)
        .eq("bank_account_id", bankAccountId)
        .maybeSingle(),
      supabaseAdmin
        .from("journal_lines")
        .select("id, account_id, debit, credit, journal_entries!inner(status)")
        .eq("id", jId)
        .maybeSingle(),
    ]);
    if (eS) fallar("leer línea del extracto", eS);
    if (eJ) fallar("leer línea del libro", eJ);
    if (!s || !j)
      throw new ContabilidadError(
        "Emparejamiento con líneas inexistentes",
        404,
      );
    if (s.matched_line_id !== null || s.reconciliation_id !== null) {
      throw new ContabilidadError(
        `La línea ${sId} del extracto ya está conciliada`,
        409,
      );
    }
    if (
      j.account_id !== banco.account_id ||
      (j.journal_entries as unknown as { status: string }).status !==
        "contabilizado"
    ) {
      throw new ContabilidadError(
        `La línea ${jId} del libro no es un movimiento contabilizado de esta cuenta`,
      );
    }
    if (cents(Number(j.debit) - Number(j.credit)) !== cents(Number(s.amount))) {
      throw new ContabilidadError(
        `Los importes de ${sId} y ${jId} no coinciden`,
      );
    }
    const { error } = await supabaseAdmin
      .from("bank_statement_lines")
      .update({ matched_line_id: jId })
      .eq("id", sId)
      .is("matched_line_id", null);
    if (error) fallar("aplicar emparejamiento", error);
    aplicados++;
  }
  return aplicados;
}

// ------------------------------------------------------------ conciliaciones

const mapReconciliation = (r: Row): Reconciliation => ({
  id: r.id,
  bankAccountId: r.bank_account_id,
  periodEnd: r.period_end,
  statementBalance: num(r.statement_balance),
  bookBalance: num(r.book_balance),
  inTransit: num(r.in_transit),
  difference: num(r.difference),
  status: r.status,
  notes: r.notes ?? null,
  closedBy: r.closed_by ?? null,
  closedAt: r.closed_at ?? null,
});

export async function listReconciliations(
  bankAccountId?: number,
): Promise<Reconciliation[]> {
  let q = supabaseAdmin.from("reconciliations").select("*");
  if (bankAccountId) q = q.eq("bank_account_id", bankAccountId);
  const { data, error } = await q.order("period_end", { ascending: false });
  if (error) fallar("listar conciliaciones", error);
  return (data ?? []).map(mapReconciliation);
}

export async function createReconciliation(
  p: ReconciliationPayload,
): Promise<Reconciliation> {
  const bankAccountId = entero(p.bankAccountId, "La cuenta bancaria");
  const periodEnd = parseDate(p.periodEnd, "El cierre del período");
  const banco = await getBankAccountRow(bankAccountId);
  const bookBalance = await saldoContable(banco.account_id, periodEnd);
  const { data, error } = await supabaseAdmin
    .from("reconciliations")
    .insert({
      bank_account_id: bankAccountId,
      period_end: periodEnd,
      statement_balance: importe(p.statementBalance, "El saldo del extracto"),
      book_balance: bookBalance,
      in_transit:
        p.inTransit == null
          ? 0
          : importe(p.inTransit, "Los valores en tránsito"),
      notes: texto(p.notes),
    })
    .select("*")
    .single();
  if (error) fallar("crear conciliación", error);
  return mapReconciliation(data);
}

/** Cierra la conciliación solo si la diferencia es cero. */
export async function closeReconciliation(
  id: number,
  closedBy?: string | null,
): Promise<Reconciliation> {
  const { data: rec, error: errRec } = await supabaseAdmin
    .from("reconciliations")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (errRec) fallar("leer conciliación", errRec);
  if (!rec) throw new ContabilidadError("La conciliación no existe", 404);
  if (rec.status === "cerrada") {
    throw new ContabilidadError("La conciliación ya está cerrada", 409);
  }
  if (cents(Number(rec.difference)) !== 0) {
    throw new ContabilidadError(
      `No se puede cerrar con una diferencia de ${num(rec.difference)}`,
      409,
    );
  }
  const { data, error } = await supabaseAdmin
    .from("reconciliations")
    .update({
      status: "cerrada",
      closed_by: closedBy ?? null,
      closed_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("status", "abierta")
    .select("*")
    .maybeSingle();
  if (error) fallar("cerrar conciliación", error);
  if (!data)
    throw new ContabilidadError("La conciliación ya está cerrada", 409);
  // Las líneas emparejadas hasta el cierre quedan fijadas a esta conciliación.
  const { error: errLineas } = await supabaseAdmin
    .from("bank_statement_lines")
    .update({ reconciliation_id: id })
    .eq("bank_account_id", rec.bank_account_id)
    .not("matched_line_id", "is", null)
    .is("reconciliation_id", null)
    .lte("line_date", rec.period_end);
  if (errLineas) fallar("fijar líneas conciliadas", errLineas);
  return mapReconciliation(data);
}

// ----------------------------------------------------- estados financieros

const NATURALEZA_DEUDORA = new Set<AccountType>(["activo", "costo", "gasto"]);

/** Acumula el mayor por cuenta y arma una sección por tipo, con el signo natural del tipo. */
async function seccionesPorTipo(filtro: { from?: string; to?: string }) {
  const [cuentas, lineas] = await Promise.all([
    listAccounts(),
    lineasContabilizadas(filtro),
  ]);
  const neto = new Map<number, number>();
  for (const l of lineas) {
    neto.set(
      l.account_id,
      (neto.get(l.account_id) ?? 0) + cents(l.debit) - cents(l.credit),
    );
  }
  const seccion = (type: AccountType): StatementSection => {
    const signo = NATURALEZA_DEUDORA.has(type) ? 1 : -1;
    const rows = cuentas
      .filter((c) => c.type === type && (neto.get(c.id) ?? 0) !== 0)
      .map((c) => ({
        accountId: c.id,
        code: c.code,
        name: c.name,
        amount: ((neto.get(c.id) ?? 0) * signo) / 100,
      }));
    return {
      type,
      rows,
      total: r2(rows.reduce((s, r) => s + cents(r.amount), 0) / 100),
    };
  };
  return seccion;
}

export async function balanceGeneral(asOf: string): Promise<BalanceGeneral> {
  const fecha = parseDate(asOf, "asOf");
  const seccion = await seccionesPorTipo({ to: fecha });
  const activo = seccion("activo");
  const pasivo = seccion("pasivo");
  const patrimonio = seccion("patrimonio");
  const resultadoPeriodo = r2(
    seccion("ingreso").total - seccion("costo").total - seccion("gasto").total,
  );
  const totalPasivoPatrimonio = r2(
    pasivo.total + patrimonio.total + resultadoPeriodo,
  );
  const diferencia = r2(activo.total - totalPasivoPatrimonio);
  return {
    asOf: fecha,
    activo,
    pasivo,
    patrimonio,
    resultadoPeriodo,
    totalPasivoPatrimonio,
    cuadra: cents(diferencia) === 0,
    diferencia,
  };
}

export async function estadoResultados(
  from: string,
  to: string,
): Promise<EstadoResultados> {
  const desde = parseDate(from, "from");
  const hasta = parseDate(to, "to");
  if (desde > hasta)
    throw new ContabilidadError("from no puede ser posterior a to");
  const seccion = await seccionesPorTipo({ from: desde, to: hasta });
  const ingreso = seccion("ingreso");
  const costo = seccion("costo");
  const gasto = seccion("gasto");
  return {
    from: desde,
    to: hasta,
    ingreso,
    costo,
    gasto,
    utilidadBruta: r2(ingreso.total - costo.total),
    utilidadNeta: r2(ingreso.total - costo.total - gasto.total),
  };
}

/** Ingresos, costos y gastos contabilizados por mes del año (signo natural de cada tipo). */
export async function flujoMensual(year: number): Promise<FlujoMensual> {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new ContabilidadError("El año no es válido");
  }
  const [cuentas, lineas] = await Promise.all([
    listAccounts(),
    lineasContabilizadas({ from: `${year}-01-01`, to: `${year}-12-31` }),
  ]);
  const tipoDe = new Map(cuentas.map((c) => [c.id, c.type]));
  const meses = Array.from({ length: 12 }, () => ({
    ingreso: 0,
    costo: 0,
    gasto: 0,
  }));
  for (const l of lineas) {
    const tipo = tipoDe.get(l.account_id);
    const m = meses[Number(l.entry_date.slice(5, 7)) - 1];
    if (!m) continue;
    if (tipo === "ingreso") m.ingreso += cents(l.credit) - cents(l.debit);
    else if (tipo === "costo" || tipo === "gasto")
      m[tipo] += cents(l.debit) - cents(l.credit);
  }
  return {
    year,
    months: meses.map((m, i) => ({
      month: i + 1,
      ingreso: m.ingreso / 100,
      costo: m.costo / 100,
      gasto: m.gasto / 100,
    })),
  };
}

// ---------------------------------------------------------------- impuestos

/**
 * ITBIS e ISR por mes a partir de las facturas existentes (no requiere la
 * migración contable). Solo `INVOICE` no archivadas; el mes sale de la fecha
 * del documento, no de la del pago.
 *  - ITBIS ventas / compras: suma cantidad × precio × tasa de los impuestos
 *    cuyo `slug` es ITBIS en cada línea (misma cuenta que hace `mapElement`).
 *  - ISR retenido: `isr_retention_amount` de `pending_records_computed`, solo en compras.
 */
export async function taxSummary(year: number): Promise<TaxSummary> {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new ContabilidadError("El año no es válido");
  }
  const docs = await traerTodo("leer facturas", (a, b) =>
    supabaseAdmin
      .from("pending_records")
      .select(
        "id, date, is_sell, pending_record_elements ( quantity, price, pending_record_element_taxes ( tax_rates ( slug, rate ) ) )",
      )
      .eq("type", "INVOICE")
      .is("archived_at", null)
      .gte("date", `${year}-01-01`)
      .lt("date", `${year + 1}-01-01`)
      .order("id")
      .range(a, b),
  );

  const meses = Array.from({ length: 12 }, (_, i) => ({
    month: i + 1,
    ventas: 0,
    compras: 0,
    isr: 0,
  }));
  const mesDe = (d: Row) => meses[Number(String(d.date).slice(5, 7)) - 1];

  for (const d of docs) {
    const m = mesDe(d);
    if (!m) continue;
    let itbis = 0;
    for (const el of d.pending_record_elements ?? []) {
      for (const t of el.pending_record_element_taxes ?? []) {
        if (String(t.tax_rates?.slug).toUpperCase() !== "ITBIS") continue;
        itbis += cents(
          Number(el.quantity ?? 0) *
            Number(el.price ?? 0) *
            Number(t.tax_rates?.rate ?? 0),
        );
      }
    }
    if (d.is_sell) m.ventas += itbis;
    else m.compras += itbis;
  }

  const compras = docs.filter((d) => !d.is_sell);
  const porId = new Map<number, Row>(compras.map((d) => [d.id, d]));
  const ids = [...porId.keys()];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabaseAdmin
      .from("pending_records_computed")
      .select("id, isr_retention_amount")
      .in("id", ids.slice(i, i + 200));
    if (error) fallar("leer retenciones", error);
    for (const r of data ?? []) {
      const m = mesDe(porId.get(r.id) as Row);
      if (m) m.isr += cents(Number(r.isr_retention_amount ?? 0));
    }
  }

  const months: TaxMonth[] = meses.map((m) => ({
    month: m.month,
    itbisVentas: m.ventas / 100,
    itbisCompras: m.compras / 100,
    itbisNeto: (m.ventas - m.compras) / 100,
    isrRetenido: m.isr / 100,
  }));
  const suma = (k: keyof Omit<TaxMonth, "month">) =>
    r2(months.reduce((s, m) => s + cents(m[k]), 0) / 100);
  return {
    year,
    months,
    totals: {
      itbisVentas: suma("itbisVentas"),
      itbisCompras: suma("itbisCompras"),
      itbisNeto: suma("itbisNeto"),
      isrRetenido: suma("isrRetenido"),
    },
  };
}

// ------------------------------------------------------------ sincronización

/**
 * Genera, actualiza y anula los asientos que salen de las facturas, sus cobros
 * y pagos, y los cobros de locales (`sync_journal_entries`). Es idempotente.
 */
export async function syncJournal(): Promise<SyncResult> {
  const { data, error } = await supabaseAdmin.rpc("sync_journal_entries");
  if (error) fallar("sincronizar asientos", error);
  return data as SyncResult;
}

/** Igual que `syncJournal`, pero nunca falla: se llama tras guardar facturas o cobros. */
export async function syncJournalBestEffort(): Promise<void> {
  try {
    await syncJournal();
  } catch (error) {
    console.error("No se pudieron sincronizar los asientos:", error);
  }
}

// ----------------------------------------------------------- cuentas críticas

/**
 * Facturas (venta y compra) con saldo pendiente, por vencimiento: las vencidas
 * primero y las que no tienen fecha al final. El saldo sale de la vista
 * `pending_records_computed`, en la moneda del documento.
 */
export async function cuentasCriticas(limit = 8): Promise<CuentaCritica[]> {
  const pendientes = await traerTodo("leer saldos pendientes", (a, b) =>
    supabaseAdmin
      .from("pending_records_computed")
      .select("id, due_to_pay")
      .in("state", ["PENDING", "PAST_DUE"])
      .gt("due_to_pay", 0)
      .order("id")
      .range(a, b),
  );
  const saldo = new Map<number, number>(
    pendientes.map((r) => [r.id, Number(r.due_to_pay)]),
  );
  const ids = [...saldo.keys()];
  const docs: Row[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabaseAdmin
      .from("pending_records")
      .select(
        "id, is_sell, due_date, currency, tax_id, reference, beneficiaries ( name )",
      )
      .eq("type", "INVOICE")
      .is("archived_at", null)
      .in("id", ids.slice(i, i + 200));
    if (error) fallar("leer facturas pendientes", error);
    docs.push(...(data ?? []));
  }
  return docs
    .map((d) => ({
      id: d.id as number,
      tipo: (d.is_sell ? "cobro" : "pago") as CuentaCritica["tipo"],
      tercero: (d.beneficiaries?.name as string | undefined) ?? null,
      documento: (d.tax_id || d.reference || null) as string | null,
      saldo: r2(saldo.get(d.id) ?? 0),
      currency: (d.currency ?? "DOP") as string,
      dueDate: d.due_date ? String(d.due_date).slice(0, 10) : null,
    }))
    .sort((a, b) =>
      a.dueDate === b.dueDate
        ? a.id - b.id
        : !a.dueDate
          ? 1
          : !b.dueDate
            ? -1
            : a.dueDate < b.dueDate
              ? -1
              : 1,
    )
    .slice(0, limit);
}
