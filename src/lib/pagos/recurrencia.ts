/**
 * Fechas de los pagos recurrentes. Puro: sin React, DOM ni Supabase.
 * Reutiliza el calendario de los planes de pago (`fechasDeCuotas`), que calcula
 * siempre desde `start_date` para que un día 31 no se desplace de mes en mes.
 */
import { fechasDeCuotas, type Frecuencia } from "@/src/lib/locales/atraso";

export const MAX_POR_CORRIDA = 12;

export interface CalendarioRecurrente {
  frequency: Frecuencia;
  start_date: string;
  end_date: string | null;
  /** Primera fecha aún sin generar; `null` cuando la serie ya terminó. */
  next_due: string | null;
}

/** Fechas de la serie hasta `limite`; sin fin se mira dos años más allá. */
function serie(plan: CalendarioRecurrente, limite: string): string[] {
  const horizonte = `${Number(limite.slice(0, 4)) + 2}-12-31`;
  const fin = plan.end_date ?? horizonte;
  return fechasDeCuotas({
    amount: 0,
    frequency: plan.frequency,
    start_date: plan.start_date,
    end_date: fin,
  });
}

/** Primera fecha de la serie igual o posterior a `desde`; `null` si ya terminó. */
export function primerVencimientoDesde(
  plan: Omit<CalendarioRecurrente, "next_due">,
  desde: string,
): string | null {
  return (
    serie({ ...plan, next_due: null }, desde).find((f) => f >= desde) ?? null
  );
}

export interface LoteRecurrente {
  /** Fechas a facturar ahora: vencidas, sin factura previa y dentro del tope. */
  fechas: string[];
  /** Valor para `next_due` tras procesar el lote; `undefined` si no hubo lote. */
  siguiente: string | null | undefined;
  /** Había más fechas vencidas que el tope: quedan para la próxima corrida. */
  truncado: boolean;
}

/**
 * Qué facturar hoy. Parte de `next_due` (cota inferior) y nunca pasa de
 * `end_date` ni de hoy. Las fechas con corrida registrada se saltan.
 */
export function loteDeVencimientos(
  plan: CalendarioRecurrente,
  hoy: string,
  yaGeneradas: Iterable<string> = [],
  tope: number = MAX_POR_CORRIDA,
): LoteRecurrente {
  if (!plan.next_due)
    return { fechas: [], siguiente: undefined, truncado: false };
  const hasta = plan.end_date && plan.end_date < hoy ? plan.end_date : hoy;
  const todas = serie(plan, hoy);
  const vencidas = todas.filter((f) => f >= plan.next_due! && f <= hasta);
  const lote = vencidas.slice(0, tope);
  if (lote.length === 0)
    return { fechas: [], siguiente: undefined, truncado: false };
  const hechas = new Set(yaGeneradas);
  const ultima = lote[lote.length - 1];
  return {
    fechas: lote.filter((f) => !hechas.has(f)),
    siguiente: todas.find((f) => f > ultima) ?? null,
    truncado: vencidas.length > lote.length,
  };
}

/** Fila de `recurring_payables` tal como la devuelve la API. */
export interface PagoRecurrente extends CalendarioRecurrente {
  id: string;
  beneficiary_id: number;
  division_id: number;
  description: string;
  amount: number;
  currency: "USD" | "DOP";
  tax_rate_id: number | null;
  active: boolean;
  notes: string | null;
}

export const FRECUENCIAS: readonly Frecuencia[] = [
  "semanal",
  "quincenal",
  "mensual",
  "trimestral",
];

export const NOMBRE_FRECUENCIA: Record<Frecuencia, string> = {
  semanal: "Semanal",
  quincenal: "Quincenal",
  mensual: "Mensual",
  trimestral: "Trimestral",
};
