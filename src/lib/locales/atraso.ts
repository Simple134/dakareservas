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
  };
}
