/**
 * Detección de atraso de un plan de pago. Puro: sin React, DOM ni Supabase.
 * Las fechas son strings `YYYY-MM-DD` y toda la aritmética es en UTC a
 * medianoche, para que la zona horaria del servidor o del navegador no mueva un día.
 */

export type Frecuencia = "semanal" | "quincenal" | "mensual" | "trimestral";

export interface PlanDePago {
  amount: number;
  frequency: Frecuencia;
  start_date: string;
  end_date: string;
}

/** Fila de `payment_plans` tal como la devuelve la API. */
export interface PlanGuardado extends PlanDePago {
  id: string;
  local_id: number;
  currency: "USD" | "DOP";
  notify_client: boolean;
  last_notified_due: string | null;
  last_notified_at: string | null;
  notes: string | null;
}

export interface PagoFechado {
  fecha: string;
  /** Ya en la moneda de la cuenta. */
  monto: number;
}

export interface Atraso {
  enAtraso: boolean;
  montoAtrasado: number;
  cuotasAtrasadas: number;
  diasAtraso: number;
  totalCuotas: number;
  cuotasVencidas: number;
  esperado: number;
  pagadoDesdeInicio: number;
  /** Fecha de la cuota más antigua que el acumulado pagado no cubre. */
  cuotaMasAntiguaPendiente: string | null;
  proximaCuota: string | null;
  /** Cuota de este mes que aún no vence (fecha >= hoy) y el pagado no cubre; no afecta a `enAtraso`. */
  cuotaDelMes: { fecha: string; monto: number } | null;
}

const EPS = 0.005;
const DIA_MS = 86_400_000;

const aUTC = (f: string): number => {
  const [y, m, d] = f.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};

const aFecha = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

const sumarDias = (f: string, dias: number): string =>
  aFecha(aUTC(f) + dias * DIA_MS);

/** Suma meses desde la fecha original; el día 29-31 cae en el último día del mes que no lo tiene. */
const sumarMeses = (f: string, meses: number): string => {
  const [y, m, d] = f.split("-").map(Number);
  const destino = m - 1 + meses;
  const ultimo = new Date(Date.UTC(y, destino + 1, 0)).getUTCDate();
  return aFecha(Date.UTC(y, destino, Math.min(d, ultimo)));
};

export const diasEntre = (desde: string, hasta: string): number =>
  Math.round((aUTC(hasta) - aUTC(desde)) / DIA_MS);

/** Hoy en República Dominicana, `YYYY-MM-DD`. */
export const hoyRD = (): string =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Santo_Domingo",
  }).format(new Date());

/**
 * Día en República Dominicana de un instante ISO (`created_at` viene en UTC:
 * un pago de las 10 pm de allá caería un día adelantado). Un valor que no es
 * un instante completo se toma como ya fechado.
 */
export const fechaRD = (iso: string): string => {
  const d = new Date(iso);
  return iso.length > 10 && !Number.isNaN(d.getTime())
    ? new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Santo_Domingo",
      }).format(d)
    : iso.slice(0, 10);
};

/** Fechas de las cuotas: la primera es `start_date` y `end_date` es inclusivo. */
export function fechasDeCuotas(plan: PlanDePago): string[] {
  const fechas: string[] = [];
  // Tope defensivo: un plan semanal de décadas no debe colgar la pantalla.
  for (let i = 0; i < 2000; i++) {
    const f =
      plan.frequency === "semanal"
        ? sumarDias(plan.start_date, 7 * i)
        : plan.frequency === "quincenal"
          ? sumarDias(plan.start_date, 15 * i)
          : plan.frequency === "mensual"
            ? sumarMeses(plan.start_date, i)
            : sumarMeses(plan.start_date, 3 * i);
    if (f > plan.end_date) break;
    fechas.push(f);
  }
  return fechas;
}

export function calcularAtraso(params: {
  plan: PlanDePago;
  pagos: PagoFechado[];
  pendiente: number;
  hoy: string;
}): Atraso {
  const { plan, pagos, pendiente, hoy } = params;
  const cuotas = fechasDeCuotas(plan);
  // La cuota vence el día siguiente a su fecha: el mismo día todavía no es atraso.
  const vencidas = cuotas.filter((f) => f < hoy);
  const esperado = vencidas.length * plan.amount;
  const pagadoDesdeInicio = pagos
    .filter((p) => p.fecha >= plan.start_date)
    .reduce((s, p) => s + p.monto, 0);

  const bruto = Math.min(esperado - pagadoDesdeInicio, pendiente);
  const montoAtrasado = bruto > EPS ? Math.round(bruto * 100) / 100 : 0;
  const enAtraso = montoAtrasado > 0;

  let cuotaMasAntiguaPendiente: string | null = null;
  if (enAtraso) {
    let acumulado = 0;
    for (const f of vencidas) {
      acumulado += plan.amount;
      if (acumulado > pagadoDesdeInicio + EPS) {
        cuotaMasAntiguaPendiente = f;
        break;
      }
    }
  }

  // Lo pagado por encima de lo esperado adelanta cuotas: no hay pendiente si cubre la de este mes.
  const fechaDelMes = cuotas.find(
    (f) => f >= hoy && f.slice(0, 7) === hoy.slice(0, 7),
  );
  const sobrante = Math.max(0, pagadoDesdeInicio - esperado);
  const montoDelMes = Math.min(plan.amount - sobrante, pendiente);
  const cuotaDelMes =
    fechaDelMes && montoDelMes > EPS
      ? { fecha: fechaDelMes, monto: Math.round(montoDelMes * 100) / 100 }
      : null;

  return {
    enAtraso,
    montoAtrasado,
    cuotasAtrasadas: enAtraso
      ? Math.ceil((montoAtrasado - EPS) / plan.amount)
      : 0,
    diasAtraso: cuotaMasAntiguaPendiente
      ? diasEntre(cuotaMasAntiguaPendiente, hoy)
      : 0,
    totalCuotas: cuotas.length,
    cuotasVencidas: vencidas.length,
    esperado,
    pagadoDesdeInicio,
    cuotaMasAntiguaPendiente,
    proximaCuota: cuotas.find((f) => f >= hoy) ?? null,
    cuotaDelMes,
  };
}

/**
 * Pagos anteriores a `start_date` cuyo monto es múltiplo de la cuota (±0,5 %: con 1 % un abono de 200 000 pasaba por dos cuotas de 99 330).
 * No cuentan para el atraso: si hay varios, lo más probable es que el plan se
 * cargó tarde. Solo avisa; no cambia `calcularAtraso`.
 */
export function pagosPreviosAlPlan(
  plan: Pick<PlanDePago, "amount" | "start_date">,
  pagos: PagoFechado[],
): { cantidad: number; desde: string | null } {
  if (!(plan.amount > 0)) return { cantidad: 0, desde: null };
  const previos = pagos.filter((p) => {
    if (p.fecha >= plan.start_date) return false;
    const k = Math.round(p.monto / plan.amount);
    return (
      k >= 1 && Math.abs(p.monto - k * plan.amount) <= k * plan.amount * 0.005
    );
  });
  return {
    cantidad: previos.length,
    desde: previos.map((p) => p.fecha).sort()[0] ?? null,
  };
}
