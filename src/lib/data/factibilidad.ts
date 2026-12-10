/**
 * Factibilidad de proyectos, derivada de datos existentes (divisiones, locales
 * en app_data, pagos del embudo y facturas vigentes). Sin tablas propias.
 */
import { supabaseAdmin } from "@/src/lib/supabase/admin";
import {
  carteraDe,
  calcularFactibilidad,
  type EntradaFactibilidad,
  type InventarioFactibilidad,
  type ProyectoFactibilidad,
  type RespuestaFactibilidad,
} from "@/src/lib/factibilidad/calculo";
import { aPesos, esMoneda, type Moneda } from "@/src/lib/locales/moneda";
import {
  cobradoEnLocales,
  cuentasPorCobrarDeLocales,
} from "@/src/lib/locales/receivables";
import { esVigente } from "@/src/lib/presupuesto/avance";
import { tipoProyecto } from "@/src/lib/proyectos/tipo";
import type { AppData } from "@/src/types/erp";
import { getDivisions, pagoDelEmbudoComoAppData } from "./entities";
import type { Row } from "./mappers";
import { getTasaDelDia } from "./tasaDelDia";

const PAGINA = 1000;
const LOTE_IDS = 200;

const fallar = (contexto: string, error: { message: string }): never => {
  throw new Error(`${contexto}: ${error.message}`);
};

/** Lee todas las filas de una consulta paginada; PostgREST corta en 1000. */
async function leerTodo(
  contexto: string,
  pagina: (
    desde: number,
    hasta: number,
  ) => PromiseLike<{
    data: unknown[] | null;
    error: { message: string } | null;
  }>,
): Promise<Row[]> {
  const filas: Row[] = [];
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await pagina(desde, desde + PAGINA - 1);
    if (error) fallar(contexto, error);
    filas.push(...((data ?? []) as Row[]));
    if ((data ?? []).length < PAGINA) return filas;
  }
}

interface Factura {
  divisionId: number;
  venta: boolean;
  moneda: string;
  subtotal: number;
  /** Cobrado neto de impuestos: paid x subtotal / amount. */
  paidNeto: number;
  vigente: boolean;
}

/** Facturas con proyecto, con totales y estado de la vista; una pasada sin N+1. */
async function leerFacturas(divisionId?: number): Promise<Factura[]> {
  const base = await leerTodo("leer facturas", (d, h) => {
    let q = supabaseAdmin
      .from("pending_records")
      .select("id,division_id,is_sell,currency,type")
      .not("division_id", "is", null)
      .order("id")
      .range(d, h);
    if (divisionId) q = q.eq("division_id", divisionId);
    return q;
  });
  if (!base.length) return [];

  const ids = base.map((r) => r.id as number);
  const calculadas = new Map<number, Row>();
  for (let i = 0; i < ids.length; i += LOTE_IDS) {
    const { data, error } = await supabaseAdmin
      .from("pending_records_computed")
      .select("id,subtotal,amount,paid,state")
      .in("id", ids.slice(i, i + LOTE_IDS));
    if (error) fallar("leer totales de facturas", error);
    for (const r of (data ?? []) as Row[]) calculadas.set(r.id, r);
  }

  return base.map((r) => {
    const c = calculadas.get(r.id);
    const subtotal = Number(c?.subtotal) || 0;
    const amount = Number(c?.amount) || 0;
    const paid = Number(c?.paid) || 0;
    return {
      divisionId: r.division_id,
      venta: Boolean(r.is_sell),
      moneda: r.currency ?? "DOP",
      subtotal,
      paidNeto: amount > 0 ? (paid * subtotal) / amount : paid,
      vigente: esVigente({ type: r.type, state: c?.state }),
    };
  });
}

type PorTipo = Record<"locales" | "reservas" | "payments", AppData[]>;

const vacio = (): PorTipo => ({ locales: [], reservas: [], payments: [] });

/** app_data de todos los proyectos en una consulta, más los pagos del embudo en otra. */
async function leerAppDataDe(appIds: string[]): Promise<Map<string, PorTipo>> {
  const porApp = new Map<string, PorTipo>();
  if (!appIds.length) return porApp;

  const filas = await leerTodo("leer locales", (d, h) =>
    supabaseAdmin
      .from("app_data")
      .select("*")
      .in("app_id", appIds)
      .in("type", ["locales", "reservas", "payments"])
      .order("id")
      .range(d, h),
  );
  for (const r of filas) {
    const grupo = porApp.get(String(r.app_id)) ?? vacio();
    porApp.set(String(r.app_id), grupo);
    (grupo[r.type as keyof PorTipo] ??= []).push({
      id: r.id,
      appId: Number(r.app_id),
      type: r.type,
      organizationId: r.organization_id,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      data: r.data ?? {},
    } as AppData);
  }

  // Misma regla que la página del proyecto: pagos del embudo sin copia en app_data.
  try {
    const appDeReserva = new Map<string, string>();
    for (const [appId, g] of porApp)
      for (const r of g.reservas)
        if (r.data?.id) appDeReserva.set(String(r.data.id), appId);
    const reservaIds = [...appDeReserva.keys()];
    for (let i = 0; i < reservaIds.length; i += LOTE_IDS) {
      const { data, error } = await supabaseAdmin
        .from("payments")
        .select("*")
        .in("allocation_id", reservaIds.slice(i, i + LOTE_IDS));
      if (error) throw error;
      for (const p of (data ?? []) as Row[]) {
        const appId = appDeReserva.get(String(p.allocation_id));
        const g = appId ? porApp.get(appId) : undefined;
        if (!appId || !g) continue;
        if (g.payments.some((x) => x.data?.id === p.id)) continue;
        g.payments.push(pagoDelEmbudoComoAppData(p, appId));
      }
    }
  } catch (error) {
    console.error("No se pudieron leer los pagos del embudo:", error);
  }
  return porApp;
}

function inventarioDe(
  locales: AppData[],
  reservas: AppData[],
  pagos: AppData[],
  tasa: number,
): InventarioFactibilidad | null {
  if (!locales.length) return null;
  const monedaDe = new Map<number, Moneda>(
    cuentasPorCobrarDeLocales(locales, reservas, pagos).map((c) => [
      c.localId,
      c.moneda,
    ]),
  );
  const inv: InventarioFactibilidad = {
    total: locales.length,
    vendidos: 0,
    reservados: 0,
    disponibles: 0,
    bloqueados: 0,
    valorVendido: 0,
    valorReservado: 0,
    valorDisponible: 0,
  };
  for (const l of locales) {
    const d = l.data ?? {};
    const moneda = esMoneda(d.currency)
      ? d.currency
      : (monedaDe.get(Number(d.id)) ?? "USD");
    const valor = aPesos(Number(d.total_value) || 0, moneda, tasa);
    switch (d.status) {
      case "VENDIDO":
        inv.vendidos++;
        inv.valorVendido += valor;
        break;
      case "RESERVADO":
        inv.reservados++;
        inv.valorReservado += valor;
        break;
      case "BLOQUEADO":
        inv.bloqueados++;
        break;
      default:
        inv.disponibles++;
        inv.valorDisponible += valor;
    }
  }
  return inv;
}

/** Análisis de todos los proyectos activos, o de uno si se indica `divisionId`. */
export async function factibilidadDeProyectos(
  divisionId?: number,
): Promise<RespuestaFactibilidad> {
  const [tasaDia, divisiones, facturas] = await Promise.all([
    getTasaDelDia(),
    getDivisions(),
    leerFacturas(divisionId),
  ]);
  const tasa = tasaDia.venta;
  const proyectos = divisiones.filter(
    (d) =>
      (d.type as string) === "PROJECT" && (!divisionId || d.id === divisionId),
  );

  const metaDe = (d: (typeof proyectos)[number]) =>
    (d.metadata ?? {}) as Record<string, unknown>;
  const uniqueIds = proyectos
    .filter((d) => tipoProyecto(metaDe(d)) === "locales")
    .map((d) => String(metaDe(d).unique_id ?? ""))
    .filter(Boolean);
  const appData = await leerAppDataDe([...new Set(uniqueIds)]);

  const salida: ProyectoFactibilidad[] = proyectos.map((d) => {
    const meta = metaDe(d);
    const tipo = tipoProyecto(meta);
    const { locales, reservas, payments } =
      (tipo === "locales" && appData.get(String(meta.unique_id ?? ""))) ||
      vacio();

    let facturadoNeto = 0;
    let cobradoFacturas = 0;
    let gastado = 0;
    for (const f of facturas) {
      if (f.divisionId !== d.id || !f.vigente) continue;
      if (f.venta) {
        facturadoNeto += aPesos(f.subtotal, f.moneda, tasa);
        cobradoFacturas += aPesos(f.paidNeto, f.moneda, tasa);
      } else gastado += aPesos(f.subtotal, f.moneda, tasa);
    }

    const inventario = inventarioDe(locales, reservas, payments, tasa);
    const cobradoLocales = inventario
      ? cobradoEnLocales(locales, reservas, payments).enPesos
      : 0;

    // metadata.budget ya incluye el presupuesto por partidas más extras, en la moneda del presupuesto.
    const monedaPresupuesto = (
      meta.presupuesto as { moneda?: string } | undefined
    )?.moneda;
    const budget = aPesos(Number(meta.budget) || 0, monedaPresupuesto, tasa);
    const obra = tipo === "obra";

    // En obra el presupuesto es el precio al cliente, no el costo.
    const fuenteIngreso: EntradaFactibilidad["fuenteIngreso"] = inventario
      ? "locales"
      : obra && budget > 0
        ? "presupuesto"
        : facturadoNeto > 0
          ? "facturas"
          : "ninguna";
    const ingresoProyectado = inventario
      ? inventario.valorVendido +
        inventario.valorReservado +
        inventario.valorDisponible
      : fuenteIngreso === "presupuesto"
        ? budget
        : facturadoNeto;
    const entrada: EntradaFactibilidad = {
      modelo: obra ? "obra" : "locales",
      ingresoProyectado,
      fuenteIngreso,
      vendido: (inventario?.valorVendido ?? 0) + facturadoNeto,
      cobrado: cobradoLocales + cobradoFacturas,
      facturadoNeto,
      costoPresupuestado: !obra && budget > 0 ? budget : null,
      gastado,
      inventario,
    };
    return {
      id: d.id,
      nombre: d.name,
      tipo,
      cliente: typeof meta.client === "string" ? meta.client : undefined,
      status: typeof meta.status === "string" ? meta.status : undefined,
      entrada,
      resultado: calcularFactibilidad(entrada),
    };
  });

  return {
    tasa: { venta: tasa, fecha: tasaDia.fecha, fuente: tasaDia.fuente },
    generado: new Date().toISOString(),
    proyectos: salida,
    cartera: carteraDe(salida),
  };
}
