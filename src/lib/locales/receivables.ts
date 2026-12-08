import { nombreDeLocal } from "@/src/lib/locales/nombre";
import {
  calcularAtraso,
  fechaRD,
  pagosPreviosAlPlan,
  type Atraso,
  type PagoFechado,
  type PlanGuardado,
} from "@/src/lib/locales/atraso";
import { moneyIn } from "@/src/lib/format";
import type { AppData } from "@/src/types/erp";
import {
  TASA_USD_DOP,
  aplicadoEn,
  convertir,
  esMoneda,
  otraMoneda,
  type Moneda,
} from "@/src/lib/locales/moneda";

export { TASA_USD_DOP };
export type { Moneda };

// Solo la venta cerrada es deuda del cliente: una reserva todavía puede caerse.
const ESTADOS_CON_CUENTA = ["VENDIDO"];

export interface CuentaLocal {
  localId: number;
  /** Nombre que se muestra: el propio del local o "Local #id". */
  nombre: string;
  nivel: number;
  estado: string;
  cliente: string | null;
  /** Fecha de la reserva que originó la venta; `null` si no tiene reserva. */
  fecha: string | null;
  moneda: Moneda;
  valor: number;
  cobrado: number;
  pendiente: number;
  /** Progreso del cobro, 0 a 100, en la moneda del local. */
  progreso: number;
  /**
   * Efectivo recibido en cada moneda, sin convertir.
   */
  recibido: Record<Moneda, number>;
  /** Todo lo recibido llevado a pesos pago por pago, cada uno con su tasa. */
  recibidoDOP: number;
  /** Cada pago con su fecha, ya en la moneda de la cuenta. */
  pagos: PagoFechado[];
  /** Id del cliente de la reserva, tal como se compara con `clientes[].data.id`. */
  clienteId: string | null;
  /** `null` si el local no tiene plan de pago o el atraso no se puede calcular (ver `atrasoNoCalculable`). */
  atraso: Atraso | null;
  /** Por qué un plan existente no da un atraso confiable; `null` si sí o si no hay plan. */
  atrasoNoCalculable: MotivoNoCalculable | null;
  /** Pagos sin fecha: no entran al atraso. */
  pagosSinFecha: number;
  /** Pagos de cuota anteriores al inicio del plan; no cuentan para el atraso. */
  pagosPrevios: { cantidad: number; desde: string | null } | null;
}

export type MotivoNoCalculable =
  "moneda" | "sin_valor" | "plan_ambiguo" | "planes";

export type EstadoPlan = "atraso" | "alDia" | "sinPlan" | "noCalculable";

export const estadoPlanDe = (c: CuentaLocal): EstadoPlan =>
  c.atrasoNoCalculable
    ? "noCalculable"
    : !c.atraso
      ? "sinPlan"
      : c.atraso.enAtraso
        ? "atraso"
        : "alDia";

export const textoNoCalculable: Record<MotivoNoCalculable, string> = {
  moneda: "el plan está en otra moneda que el local",
  sin_valor: "el local no tiene valor total",
  plan_ambiguo: "el número de local se repite en otro proyecto",
  planes: "no se pudieron cargar los planes de pago",
};

/** «RD$99,330 vence 25/12/2026» si la cuenta tiene la cuota de este mes sin pagar. */
export function textoCuotaDelMes(c: CuentaLocal): string | null {
  const q = c.atraso?.cuotaDelMes;
  if (!q || c.atrasoNoCalculable) return null;
  const [a, m, d] = q.fecha.split("-");
  return `${moneyIn(q.monto, c.moneda)} vence ${d}/${m}/${a}`;
}

/** Advertencias que explican por qué un atraso puede no reflejar la realidad. */
export function avisosDeCuenta(c: CuentaLocal): string[] {
  const avisos: string[] = [];
  if (c.pagosSinFecha > 0)
    avisos.push(
      `${c.pagosSinFecha} ${c.pagosSinFecha === 1 ? "pago sin fecha no cuenta" : "pagos sin fecha no cuentan"} para el atraso.`,
    );
  // Los pagos anteriores al plan no se avisan: el dueño confirmó que las
  // fechas de inicio son correctas y esos pagos no son cuotas del plan.
  return avisos;
}

export interface ResumenAtrasos {
  /** Clientes distintos en atraso (sin cliente: cada local cuenta aparte). */
  clientes: number;
  locales: number;
  montos: Partial<Record<Moneda, number>>;
  sinPlan: number;
  noCalculable: number;
  sinFecha: number;
  /** Cuotas de este mes aún sin pagar y su monto por moneda. */
  pendientesMes: number;
  montosPendientes: Partial<Record<Moneda, number>>;
}

/** Una sola cuenta de atrasos para banners, dashboard y pruebas. */
export function resumirAtrasos(cuentas: CuentaLocal[]): ResumenAtrasos {
  const clientes = new Set<string>();
  const r: ResumenAtrasos = {
    clientes: 0,
    locales: 0,
    montos: {},
    sinPlan: 0,
    noCalculable: 0,
    sinFecha: 0,
    pendientesMes: 0,
    montosPendientes: {},
  };
  for (const c of cuentas) {
    if (c.atraso?.cuotaDelMes && !c.atrasoNoCalculable) {
      r.pendientesMes++;
      r.montosPendientes[c.moneda] =
        (r.montosPendientes[c.moneda] ?? 0) + c.atraso.cuotaDelMes.monto;
    }
    const e = estadoPlanDe(c);
    if (e === "sinPlan") r.sinPlan++;
    if (e === "noCalculable") r.noCalculable++;
    if (c.pagosSinFecha > 0) r.sinFecha++;
    if (e !== "atraso" || !c.atraso) continue;
    r.locales++;
    clientes.add(c.clienteId ?? `local-${c.localId}`);
    r.montos[c.moneda] = (r.montos[c.moneda] ?? 0) + c.atraso.montoAtrasado;
  }
  r.clientes = clientes.size;
  return r;
}

/**
 * Números de local VENDIDOS en más de un proyecto. `payment_plans.local_id`
 * es único sin proyecto: un plan con ese número se aplicaría a ambos.
 */
export function localesAmbiguos(porProyecto: AppData[][]): Set<number> {
  const vistos = new Set<number>();
  const repetidos = new Set<number>();
  for (const locales of porProyecto) {
    const ids = new Set(
      locales
        .filter((l) => ESTADOS_CON_CUENTA.includes(l.data?.status))
        .map((l) => Number(l.data?.id)),
    );
    for (const id of ids) (vistos.has(id) ? repetidos : vistos).add(id);
  }
  return repetidos;
}

export interface TotalMoneda {
  moneda: Moneda;
  locales: number;
  valor: number;
  cobrado: number;
  pendiente: number;
}

const nombreCliente = (cliente: AppData | undefined): string | null => {
  if (!cliente) return null;
  const d = cliente.data ?? {};
  if (d.company_name) return String(d.company_name);
  return `${d.first_name ?? ""} ${d.last_name ?? ""}`.trim() || null;
};

export function cuentaDeLocal(
  local: AppData,
  reservas: AppData[],
  pagos: AppData[],
  clientes: AppData[] = [],
): CuentaLocal {
  const delLocal = reservas.filter(
    (r) => r.data?.locales_id === local.data?.id,
  );
  const reserva =
    delLocal.find((r) => r.data?.status === "approved") ?? delLocal[0];
  const idsReserva = new Set(delLocal.map((r) => r.data?.id));

  const cobradoPor: Record<Moneda, number> = { USD: 0, DOP: 0 };
  // Pagos de la reserva con su tasa (`exchange_rate`), si la traen.
  // Los que no la traen se suman aparte y se convierten juntos, a la fija.
  const sinTasa: Record<Moneda, number> = { USD: 0, DOP: 0 };
  const conTasa: { monto: number; moneda: Moneda; tasa: number }[] = [];
  const delEmbudo: {
    fecha: string;
    monto: number;
    moneda: Moneda;
    tasa: number;
  }[] = [];
  for (const p of pagos) {
    if (p.data?.status !== "approved") continue;
    if (!idsReserva.has(p.data?.allocation_id)) continue;
    if (!esMoneda(p.data?.currency)) continue;
    const monto = Number(p.data?.amount) || 0;
    cobradoPor[p.data.currency] += monto;
    const tasa = Number(p.data?.exchange_rate);
    if (tasa > 0) conTasa.push({ monto, moneda: p.data.currency, tasa });
    else sinTasa[p.data.currency] += monto;
    delEmbudo.push({
      fecha: fechaRD(String(p.data?.created_at ?? p.createdAt ?? "")),
      monto,
      moneda: p.data.currency,
      tasa,
    });
  }

  // La reserva dice USD incluso en locales que se cobran en pesos (el 107),
  // así que manda la moneda en la que el cliente está pagando de verdad.
  const monedaReserva: Moneda = esMoneda(reserva?.data?.currency)
    ? reserva.data.currency
    : "USD";
  const inferida: Moneda =
    cobradoPor.USD > 0 && cobradoPor.DOP > 0
      ? monedaReserva
      : cobradoPor.DOP > 0
        ? "DOP"
        : cobradoPor.USD > 0
          ? "USD"
          : monedaReserva;
  // Si el local declara su moneda, esa manda sobre lo que se deduce de los pagos.
  const moneda: Moneda = esMoneda(local.data?.currency)
    ? local.data.currency
    : inferida;

  // Lo cobrado por la reserva llevado a `hacia`, cada pago con su tasa.
  const enMonedaReserva = (hacia: Moneda): number => {
    const otra = otraMoneda(hacia);
    return (
      cobradoPor[hacia] +
      convertir(sinTasa[otra], otra, hacia) +
      conTasa
        .filter((p) => p.moneda === otra)
        .reduce((s, p) => s + convertir(p.monto, otra, hacia, p.tasa), 0)
    );
  };

  // Los pagos manuales del modal «Pagos» se guardan dentro del propio local,
  // cada uno en su moneda; aquí se llevan a la moneda del local con su tasa.
  const manuales = (
    (local.data?.payments as
      { amount: number; currency?: unknown; tasa?: number }[] | undefined) ?? []
  ).filter((p) => Number(p.amount) > 0);
  // Misma conversión que `cobrado`, pero pago por pago para poder fecharlos.
  const pagosTodos: PagoFechado[] = [
    ...delEmbudo.map((p) => ({
      fecha: p.fecha,
      monto: convertir(p.monto, p.moneda, moneda, p.tasa),
    })),
    ...manuales.map((p) => ({
      fecha: String((p as { date?: string }).date ?? "").slice(0, 10),
      monto: aplicadoEn(p, moneda),
    })),
  ];
  const pagosFechados = pagosTodos.filter((p) => p.fecha);
  const pagosSinFecha = pagosTodos.length - pagosFechados.length;
  const aplicadoManual = manuales.reduce(
    (s, p) => s + aplicadoEn(p, moneda),
    0,
  );
  const recibido: Record<Moneda, number> = { ...cobradoPor };
  for (const p of manuales) {
    recibido[esMoneda(p.currency) ? p.currency : moneda] += Number(p.amount);
  }

  // Cada pago a su tasa; el que no la trae, a la fija.
  const recibidoDOP =
    Math.round(
      (enMonedaReserva("DOP") +
        manuales.reduce(
          (s, p) =>
            s +
            convertir(
              Number(p.amount),
              esMoneda(p.currency) ? p.currency : moneda,
              "DOP",
              p.tasa,
            ),
          0,
        )) *
        100,
    ) / 100;

  const valor = Number(local.data?.total_value) || 0;
  const cobrado =
    Math.round((enMonedaReserva(moneda) + aplicadoManual) * 100) / 100;
  const clienteId =
    reserva?.data?.persona_fisica_id || reserva?.data?.persona_juridica_id;
  const pendiente = Math.max(0, Math.round((valor - cobrado) * 100) / 100);

  return {
    localId: Number(local.data?.id),
    nombre: nombreDeLocal(local.data),
    nivel: Number(local.data?.level),
    estado: String(local.data?.status ?? ""),
    cliente:
      nombreCliente(clientes.find((c) => c.data?.id === clienteId)) ??
      (local.data?.clientName ? String(local.data.clientName) : null),
    fecha: reserva?.data?.created_at ? String(reserva.data.created_at) : null,
    moneda,
    valor,
    cobrado,
    pendiente,
    progreso: valor > 0 ? Math.min(100, (cobrado / valor) * 100) : 0,
    recibido,
    recibidoDOP,
    pagos: pagosFechados,
    clienteId: clienteId ? String(clienteId) : null,
    atraso: null,
    atrasoNoCalculable: null,
    pagosSinFecha,
    pagosPrevios: null,
  };
}

export function cuentasPorCobrarDeLocales(
  locales: AppData[],
  reservas: AppData[],
  pagos: AppData[],
  clientes: AppData[] = [],
  planes: PlanGuardado[] = [],
  hoy?: string,
  /** Números de local repetidos entre proyectos: su plan no es confiable aquí. */
  ambiguos: ReadonlySet<number> = new Set(),
): CuentaLocal[] {
  return locales
    .filter((l) => ESTADOS_CON_CUENTA.includes(l.data?.status))
    .map((l) => {
      const cuenta = cuentaDeLocal(l, reservas, pagos, clientes);
      const plan = planes.find((p) => Number(p.local_id) === cuenta.localId);
      if (!plan || !hoy) return cuenta;
      const pagosPrevios = pagosPreviosAlPlan(plan, cuenta.pagos);
      const base = {
        ...cuenta,
        pagosPrevios: pagosPrevios.cantidad > 0 ? pagosPrevios : null,
      };
      if (ambiguos.has(cuenta.localId))
        return { ...base, atrasoNoCalculable: "plan_ambiguo" as const };
      // Convertir cuotas y pagos con tasas distintas daría un atraso inventado.
      if (plan.currency !== cuenta.moneda)
        return { ...base, atrasoNoCalculable: "moneda" as const };
      return {
        ...base,
        // Sin valor, `pendiente` es 0 y el tope anula cualquier atraso.
        atrasoNoCalculable: cuenta.valor > 0 ? null : ("sin_valor" as const),
        atraso: calcularAtraso({
          plan,
          pagos: cuenta.pagos,
          pendiente: cuenta.pendiente,
          hoy,
        }),
      };
    })
    .sort((a, b) => a.localId - b.localId);
}

export function totalesPorMoneda(cuentas: CuentaLocal[]): TotalMoneda[] {
  return (["USD", "DOP"] as const)
    .map((moneda) => {
      const filas = cuentas.filter((c) => c.moneda === moneda);
      return {
        moneda,
        locales: filas.length,
        valor: filas.reduce((s, c) => s + c.valor, 0),
        cobrado: filas.reduce((s, c) => s + c.cobrado, 0),
        pendiente: filas.reduce((s, c) => s + c.pendiente, 0),
      };
    })
    .filter((t) => t.locales > 0);
}

/**
 * Todo lo ya recibido por locales, vendidos o reservados: el desglose por
 * moneda sin convertir y `enPesos`, convertido pago por pago.
 */
export function cobradoEnLocales(
  locales: AppData[],
  reservas: AppData[],
  pagos: AppData[],
): Record<Moneda, number> & { enPesos: number } {
  const total = { USD: 0, DOP: 0, enPesos: 0 };
  for (const local of locales) {
    const c = cuentaDeLocal(local, reservas, pagos);
    total.USD += c.recibido.USD;
    total.DOP += c.recibido.DOP;
    total.enPesos += c.recibidoDOP;
  }
  return total;
}
