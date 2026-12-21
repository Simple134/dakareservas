import type { Division, PendingRecord } from "@/src/types/erp";
import { aPesos } from "@/src/lib/locales/moneda";
import { esVigente } from "@/src/lib/presupuesto/avance";

/* Todo el cálculo del dashboard, sin React. Cada cifra sale de los items con
 * `aPesos`; `resume` no se usa porque incluiría los proyectos de prueba.
 */

/** Divisiones "Ejemplo" archivadas: sus facturas no cuentan en ningún total. */
export const PROYECTOS_DE_PRUEBA: ReadonlySet<number> = new Set([
  869, 881, 883, 894,
]);

export type ProjectSummary = {
  id: number;
  name: string;
  client: string | null;
  location: string | null;
  status: "planning" | "execution" | "completed";
  /** Presupuesto en pesos: la suma de las partidas guardadas, o metadata.budget si no hay. */
  budget: number;
  /** Compras del proyecto, netas de impuestos, en pesos. */
  spent: number;
  /** Ventas facturadas al cliente del proyecto. */
  invoiced: number;
  /** Cobrado: facturas de venta más lo recibido en locales. */
  collected: number;
  /** Valor de los locales vendidos, en pesos. */
  soldValue: number;
  /** Locales vendidos. */
  soldCount: number;
  /* collected / budget, acotado a 100. `null` si no hay presupuesto.
   *
   * Solo queda por compatibilidad: la ficha y la pestaña Presupuesto miden el
   * avance como gastado (`spent`) ÷ presupuesto, no con este campo. */
  consumption: number | null;
  invoiceCount: number;
};

/** Lo de locales de un proyecto, ya en pesos. */
export type LocalesDeDivision = {
  /** Recibido por locales vendidos y reservados. */
  cobrado: number;
  /** Saldo de los vendidos. */
  pendiente: number;
  /** Valor de los vendidos. */
  valor: number;
  vendidos: number;
};

export type DashboardTotales = {
  projects: ProjectSummary[];
  activeProjects: number;
  /** Facturas vigentes del censo, sin proyectos de prueba. */
  records: PendingRecord[];
  /** Facturas de venta. */
  salesCount: number;
  /** Ventas más compras. */
  invoiceCount: number;
  /** Ventas: subtotal sin impuestos. Solo facturas, sin locales. */
  salesNet: number;
  /** Compras: subtotal sin impuestos. */
  purchasesNet: number;
  grossMargin: number;
  /** grossMargin / salesNet, en porcentaje. */
  grossMarginPct: number;
  /** Por cobrar de facturas de venta (puede ser negativo: pagos de más). */
  toChargeInvoices: number;
  toChargeLocales: number;
  toCharge: number;
  /** Parte de `toChargeInvoices` que viene de proyectos archivados. */
  toChargeArchived: number;
  toChargeCount: number;
  toPay: number;
  /** Parte de `toPay` que viene de proyectos archivados. */
  toPayArchived: number;
  toPayCount: number;
  collectedInvoices: number;
  collectedLocales: number;
  collected: number;
  paid: number;
  taxesCollected: number;
  taxesPaid: number;
};

const ESTADOS: Record<string, ProjectSummary["status"]> = {
  planificación: "planning",
  planificacion: "planning",
  planning: "planning",
  ejecución: "execution",
  ejecucion: "execution",
  execution: "execution",
  completado: "completed",
  completed: "completed",
  complete: "completed",
};

/** metadata llega como objeto o como texto JSON según el origen de la fila. */
function leerMetadata(division: Division): Record<string, unknown> {
  const meta = division.metadata as unknown;
  if (!meta) return {};
  if (typeof meta === "string") {
    try {
      return JSON.parse(meta) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return meta as Record<string, unknown>;
}

function texto(valor: unknown): string | null {
  const s = String(valor ?? "").trim();
  return s.length > 0 ? s : null;
}

function normalizarEstado(valor: unknown): ProjectSummary["status"] {
  const clave = String(valor ?? "")
    .trim()
    .toLowerCase();
  return ESTADOS[clave] ?? "planning";
}

export function calcularTotales(
  allItems: PendingRecord[],
  divisions: Division[],
  locales: Record<number, LocalesDeDivision> = {},
): DashboardTotales {
  const items = allItems.filter((i) => !PROYECTOS_DE_PRUEBA.has(i.divisionId));
  // `divisions` trae solo las no archivadas: vacío significa que no cargó.
  const activas = new Set(divisions.map((d) => d.id));
  const archivada = (i: PendingRecord) =>
    activas.size > 0 && Boolean(i.divisionId) && !activas.has(i.divisionId);

  // Acumuladores por división en una sola pasada sobre las facturas.
  type Acc = {
    spent: number;
    invoiced: number;
    collected: number;
    count: number;
  };
  const porDivision = new Map<number, Acc>();
  const acc = (id: number): Acc => {
    const previo = porDivision.get(id);
    if (previo) return previo;
    const nuevo = { spent: 0, invoiced: 0, collected: 0, count: 0 };
    porDivision.set(id, nuevo);
    return nuevo;
  };

  const t = {
    salesCount: 0,
    salesNet: 0,
    purchasesNet: 0,
    toChargeInvoices: 0,
    toChargeArchived: 0,
    toChargeCount: 0,
    toPay: 0,
    toPayArchived: 0,
    toPayCount: 0,
    collectedInvoices: 0,
    paid: 0,
    taxesCollected: 0,
    taxesPaid: 0,
  };

  for (const item of items) {
    // isSell se serializa como 0/1, no como booleano.
    const esVenta = Number(item.isSell) === 1;
    // Un documento en dólares se lleva a pesos con la tasa que se le fijó al crearlo.
    const tasa = Number(item.metadata?.exchangeRate) || null;
    const subTotal = aPesos(item.subTotal, item.currency, tasa);
    const debe = aPesos(item.dueToPay, item.currency, tasa);
    const pagado = aPesos(item.paid, item.currency, tasa);
    const impuestos = aPesos(item.taxes, item.currency, tasa);
    const pendiente = item.dueToPay > 0 ? 1 : 0;
    const arch = archivada(item) ? debe : 0;

    if (esVenta) {
      t.salesCount += 1;
      t.salesNet += subTotal;
      t.toChargeInvoices += debe;
      t.toChargeArchived += arch;
      t.toChargeCount += pendiente;
      t.collectedInvoices += pagado;
      t.taxesCollected += impuestos;
    } else {
      t.purchasesNet += subTotal;
      t.toPay += debe;
      t.toPayArchived += arch;
      t.toPayCount += pendiente;
      t.paid += pagado;
      t.taxesPaid += impuestos;
    }

    if (item.divisionId) {
      const a = acc(item.divisionId);
      a.count += 1;
      if (esVenta) {
        a.invoiced += aPesos(item.amount, item.currency, tasa);
        a.collected += pagado;
      } else if (esVigente(item)) {
        // Mismo filtro que el avance por partida: sin anuladas ni cotizaciones.
        a.spent += subTotal;
      }
    }
  }

  const projects: ProjectSummary[] = divisions
    .filter((d) => (d.type as string) === "PROJECT")
    .map((d) => {
      const meta = leerMetadata(d);
      // En pesos y con el mismo origen que el KPI del proyecto: las categorías
      // si tiene presupuesto por partidas, o metadata.budget en los heredados.
      const moneda = (meta.presupuesto as { moneda?: string } | undefined)
        ?.moneda;
      const categorias =
        meta.presupuesto && Array.isArray(meta.budgetCategories)
          ? (meta.budgetCategories as { amount?: unknown }[])
          : [];
      const budget = categorias.length
        ? categorias.reduce(
            (s, c) => s + aPesos(Number(c.amount) || 0, moneda),
            0,
          )
        : aPesos(Number(meta.budget) || 0, moneda);
      const a = porDivision.get(d.id) ?? {
        spent: 0,
        invoiced: 0,
        collected: 0,
        count: 0,
      };
      const l = locales[d.id];
      const collected = a.collected + (l?.cobrado ?? 0);
      return {
        id: d.id,
        name: d.name.trim(),
        client: texto(meta.client),
        location: texto(meta.location),
        status: normalizarEstado(meta.status),
        budget,
        spent: a.spent,
        invoiced: a.invoiced,
        collected,
        soldValue: l?.valor ?? 0,
        soldCount: l?.vendidos ?? 0,
        consumption:
          budget > 0 ? Math.min((collected / budget) * 100, 100) : null,
        invoiceCount: a.count,
      };
    })
    // Los que más se mueven primero: es un tablero de trabajo, no un índice.
    .sort((a, b) => b.invoiceCount - a.invoiceCount || b.budget - a.budget);

  const ls = Object.values(locales);
  const sumar = (f: (l: LocalesDeDivision) => number) =>
    ls.reduce((s, l) => s + f(l), 0);
  const collectedLocales = sumar((l) => l.cobrado);
  const toChargeLocales = sumar((l) => l.pendiente);
  const grossMargin = t.salesNet - t.purchasesNet;

  return {
    ...t,
    projects,
    activeProjects: projects.filter((p) => p.status === "execution").length,
    records: items,
    invoiceCount: items.length,
    grossMargin,
    grossMarginPct: t.salesNet > 0 ? (grossMargin / t.salesNet) * 100 : 0,
    toChargeLocales,
    toCharge: t.toChargeInvoices + toChargeLocales,
    collectedLocales,
    collected: t.collectedInvoices + collectedLocales,
  };
}
