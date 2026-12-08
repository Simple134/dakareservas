import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/src/lib/erp/requireAdmin";
import { leerHojas } from "@/src/lib/xlsx";
import {
  filasMultiplesAPresupuesto,
  mensajeSinPartidas,
  parsearCSV,
} from "@/src/lib/presupuesto/parsear";
import { calcularPresupuesto } from "@/src/lib/presupuesto/calculo";

const MAX_BYTES = 10 * 1024 * 1024;

/** POST multipart (campo `file`): lee un presupuesto en xlsx o csv y devuelve partidas, cálculo y avisos. */
export async function POST(request: NextRequest) {
  const rechazo = await requireAdmin(request);
  if (rechazo) return rechazo;

  const error = (mensaje: string, status = 400) =>
    NextResponse.json({ error: mensaje }, { status });

  try {
    const file = (await request.formData()).get("file");
    if (!(file instanceof File))
      return error("No se proporcionó ningún archivo");
    if (file.size > MAX_BYTES) return error("El archivo supera los 10 MB");

    const nombre = file.name.toLowerCase();
    let hojas: (string | number | null)[][][];
    if (nombre.endsWith(".xlsx")) {
      try {
        hojas = leerHojas(Buffer.from(await file.arrayBuffer()));
      } catch {
        return error(
          "No se pudo leer el xlsx. Guárdalo de nuevo como .xlsx o como CSV.",
        );
      }
    } else if (nombre.endsWith(".csv") || nombre.endsWith(".txt")) {
      hojas = [parsearCSV(await file.text())];
    } else if (nombre.endsWith(".xls")) {
      return error(
        "El formato .xls antiguo no se puede leer. Guárdalo como .xlsx o como CSV.",
      );
    } else {
      return error("Formato no soportado. Sube un archivo .xlsx o .csv.");
    }

    const { presupuesto, avisos, encontrados } =
      filasMultiplesAPresupuesto(hojas);
    if (!presupuesto.zonas.some((z) => z.partidas.length > 0))
      return error(mensajeSinPartidas(encontrados));

    presupuesto.archivo = file.name;
    return NextResponse.json({
      presupuesto,
      calculo: calcularPresupuesto(presupuesto),
      avisos,
    });
  } catch (e) {
    console.error("Error leyendo el presupuesto:", e);
    return error("No se pudo leer el presupuesto", 500);
  }
}
