import { plantillaPresupuestoCSV } from "@/src/lib/presupuesto/plantilla";
import { supabase } from "@/src/lib/supabase/client";
import type {
  Presupuesto,
  PresupuestoCalculado,
} from "@/src/types/presupuesto";

export interface PresupuestoImportado {
  presupuesto: Presupuesto;
  calculo: PresupuestoCalculado;
  avisos: string[];
}

/** Sube un xlsx/csv a la ruta de lectura; lanza con el mensaje del servidor si no se reconoce. */
export async function importarPresupuesto(
  file: File,
): Promise<PresupuestoImportado> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const body = new FormData();
  body.append("file", file);
  const res = await fetch("/api/erp/budget/parse", {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body,
  });
  const cuerpo = await res.json().catch(() => ({}));
  if (!res.ok)
    throw new Error(
      cuerpo?.error ?? `No se pudo leer el archivo (${res.status})`,
    );
  return cuerpo as PresupuestoImportado;
}

export function descargarPlantillaPresupuesto() {
  const url = URL.createObjectURL(
    new Blob([plantillaPresupuestoCSV()], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "plantilla_presupuesto.csv";
  a.click();
  URL.revokeObjectURL(url);
}
