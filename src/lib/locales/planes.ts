import { supabase } from "@/src/lib/supabase/client";
import type { PlanGuardado } from "@/src/lib/locales/atraso";

async function cabeceras(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

/** Planes de pago; sin la migración o sin sesión devuelve vacío: todo queda "sin plan". */
export async function leerPlanes(
  signal?: AbortSignal,
): Promise<PlanGuardado[]> {
  const res = await fetch("/api/erp/paymentPlans", {
    headers: await cabeceras(),
    signal,
  });
  if (!res.ok) return [];
  const cuerpo = await res.json().catch(() => ({}));
  return Array.isArray(cuerpo.plans) ? cuerpo.plans : [];
}

export async function guardarPlan(
  plan: Pick<
    PlanGuardado,
    | "local_id"
    | "amount"
    | "currency"
    | "frequency"
    | "start_date"
    | "end_date"
    | "notify_client"
  >,
): Promise<PlanGuardado> {
  const res = await fetch("/api/erp/paymentPlans", {
    method: "PUT",
    headers: await cabeceras(),
    body: JSON.stringify(plan),
  });
  const cuerpo = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(cuerpo?.error ?? `Error ${res.status}`);
  return cuerpo;
}

export async function quitarPlan(localId: number): Promise<void> {
  const res = await fetch(`/api/erp/paymentPlans?localId=${localId}`, {
    method: "DELETE",
    headers: await cabeceras(),
  });
  if (!res.ok) {
    const cuerpo = await res.json().catch(() => ({}));
    throw new Error(cuerpo?.error ?? `Error ${res.status}`);
  }
}
