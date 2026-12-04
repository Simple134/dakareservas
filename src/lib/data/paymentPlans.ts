/**
 * Planes de pago por local (tabla `payment_plans`, migración 20261204).
 * Solo servidor. Sin la migración, lanzan `ModuloNoInstaladoError` y quien
 * llama degrada a "sin plan".
 */
import { supabaseAdmin } from "@/src/lib/supabase/admin";
import {
  ContabilidadError,
  ModuloNoInstaladoError,
} from "@/src/lib/data/accounting";
import type { Frecuencia, PlanGuardado } from "@/src/lib/locales/atraso";

export interface PlanInput {
  local_id: number;
  amount: number;
  currency: "USD" | "DOP";
  frequency: Frecuencia;
  start_date: string;
  end_date: string;
  notify_client?: boolean;
  notes?: string | null;
}

const FRECUENCIAS: readonly string[] = [
  "semanal",
  "quincenal",
  "mensual",
  "trimestral",
];
const NO_INSTALADO = new Set(["42P01", "PGRST205"]);
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

const fechaValida = (f: unknown): f is string =>
  typeof f === "string" &&
  FECHA.test(f) &&
  new Date(`${f}T00:00:00Z`).toISOString().slice(0, 10) === f;

const fallar = (error: { message: string; code?: string }): never => {
  if (NO_INSTALADO.has(error.code ?? "")) throw new ModuloNoInstaladoError();
  throw new Error(error.message);
};

const mapPlan = (r: Record<string, unknown>): PlanGuardado => ({
  ...(r as unknown as PlanGuardado),
  local_id: Number(r.local_id),
  amount: Number(r.amount),
});

export async function listPlans(): Promise<PlanGuardado[]> {
  const { data, error } = await supabaseAdmin
    .from("payment_plans" as never)
    .select("*");
  if (error) fallar(error);
  return ((data ?? []) as Record<string, unknown>[]).map(mapPlan);
}

export function validarPlan(input: Partial<PlanInput>): PlanInput {
  const err = (m: string) => new ContabilidadError(m, 400);
  if (!Number.isInteger(Number(input.local_id)) || Number(input.local_id) <= 0)
    throw err("Local inválido");
  if (!(Number(input.amount) > 0))
    throw err("El monto debe ser mayor que cero");
  if (input.currency !== "USD" && input.currency !== "DOP")
    throw err("La moneda debe ser USD o DOP");
  if (!FRECUENCIAS.includes(String(input.frequency)))
    throw err("Frecuencia no válida");
  if (!fechaValida(input.start_date) || !fechaValida(input.end_date))
    throw err("Las fechas deben tener formato AAAA-MM-DD");
  if (input.end_date < input.start_date)
    throw err("La fecha final no puede ser anterior a la inicial");
  return {
    local_id: Number(input.local_id),
    amount: Math.round(Number(input.amount) * 100) / 100,
    currency: input.currency,
    frequency: input.frequency as Frecuencia,
    start_date: input.start_date,
    end_date: input.end_date,
    notify_client: input.notify_client !== false,
    notes: input.notes ? String(input.notes) : null,
  };
}

export async function upsertPlan(input: Partial<PlanInput>) {
  const plan = validarPlan(input);
  // Cambiar el calendario reinicia el aviso: la deuda anterior ya no es comparable.
  const { data, error } = await supabaseAdmin
    .from("payment_plans" as never)
    .upsert(
      {
        ...plan,
        last_notified_due: null,
        last_notified_at: null,
        updated_at: new Date().toISOString(),
      } as never,
      { onConflict: "local_id" },
    )
    .select("*")
    .single();
  if (error) fallar(error);
  return mapPlan(data as unknown as Record<string, unknown>);
}

export async function deletePlan(localId: number): Promise<void> {
  if (!Number.isInteger(localId) || localId <= 0)
    throw new ContabilidadError("Local inválido", 400);
  const { error } = await supabaseAdmin
    .from("payment_plans" as never)
    .delete()
    .eq("local_id", localId);
  if (error) fallar(error);
}

/** Marca el aviso enviado; solo toca lo necesario para no repetirlo. */
export async function marcarAvisado(localId: number, cuota: string) {
  const { error } = await supabaseAdmin
    .from("payment_plans" as never)
    .update({
      last_notified_due: cuota,
      last_notified_at: new Date().toISOString(),
    } as never)
    .eq("local_id", localId);
  if (error) fallar(error);
}
