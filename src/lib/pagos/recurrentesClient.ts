import { fetchAdmin } from "@/src/lib/locales/fetchAdmin";
import type { PagoRecurrente } from "@/src/lib/pagos/recurrencia";

export type PagoRecurrenteForm = Pick<
  PagoRecurrente,
  | "beneficiary_id"
  | "division_id"
  | "description"
  | "amount"
  | "currency"
  | "tax_rate_id"
  | "frequency"
  | "start_date"
  | "end_date"
  | "notes"
>;

async function enviar(
  metodo: "POST" | "PATCH",
  cuerpo: Record<string, unknown>,
): Promise<PagoRecurrente> {
  const res = await fetchAdmin("/api/erp/recurringPayables", {
    method: metodo,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
  const datos = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(datos?.error ?? `Error ${res.status}`);
  return datos;
}

/** `installed: false` cuando la migración no está aplicada. */
export async function leerRecurrentes(): Promise<{
  installed: boolean;
  items: PagoRecurrente[];
}> {
  const res = await fetchAdmin("/api/erp/recurringPayables");
  if (!res.ok) throw new Error(`pagos recurrentes ${res.status}`);
  const datos = await res.json();
  return {
    installed: datos.installed !== false,
    items: Array.isArray(datos.items) ? datos.items : [],
  };
}

export const crearRecurrente = (datos: PagoRecurrenteForm) =>
  enviar("POST", datos);

export const actualizarRecurrente = (
  id: string,
  cambios: Partial<PagoRecurrenteForm> & { active?: boolean },
) => enviar("PATCH", { id, ...cambios });

export async function eliminarRecurrente(id: string): Promise<void> {
  const res = await fetchAdmin(
    `/api/erp/recurringPayables?id=${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
  if (!res.ok) {
    const datos = await res.json().catch(() => ({}));
    throw new Error(datos?.error ?? `Error ${res.status}`);
  }
}
