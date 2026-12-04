import { nombreDeLocal } from "@/src/lib/locales/nombre";
import {
  calcularAtraso,
  type Atraso,
  type PagoFechado,
  type PlanGuardado,
} from "@/src/lib/locales/atraso";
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
  /** `null` si el local no tiene plan de pago (o el plan está en otra moneda). */
  atraso: Atraso | null;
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
      fecha: String(p.data?.created_at ?? p.createdAt ?? "").slice(0, 10),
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
  const pagosFechados: PagoFechado[] = [
    ...delEmbudo.map((p) => ({
      fecha: p.fecha,
      monto: convertir(p.monto, p.moneda, moneda, p.tasa),
    })),
    ...manuales.map((p) => ({
      fecha: String((p as { date?: string }).date ?? "").slice(0, 10),
      monto: aplicadoEn(p, moneda),
    })),
  ].filter((p) => p.fecha);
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
  };
}

export function cuentasPorCobrarDeLocales(
  locales: AppData[],
  reservas: AppData[],
  pagos: AppData[],
  clientes: AppData[] = [],
  planes: PlanGuardado[] = [],
  hoy?: string,
): CuentaLocal[] {
  return locales
    .filter((l) => ESTADOS_CON_CUENTA.includes(l.data?.status))
    .map((l) => {
      const cuenta = cuentaDeLocal(l, reservas, pagos, clientes);
      const plan = planes.find((p) => Number(p.local_id) === cuenta.localId);
      if (!plan || !hoy) return cuenta;
      if (plan.currency !== cuenta.moneda) {
        // Convertir cuotas y pagos con tasas distintas daría un atraso inventado.
        console.warn(
          `Plan del local ${cuenta.localId} en ${plan.currency} pero la cuenta está en ${cuenta.moneda}: sin atraso.`,
        );
        return cuenta;
      }
      return {
        ...cuenta,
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
