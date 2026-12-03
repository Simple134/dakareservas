import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/src/lib/erp/requireAdmin";
import {
  ContabilidadError,
  ModuloNoInstaladoError,
} from "@/src/lib/data/accounting";

/**
 * Envoltorio común de las rutas /api/erp/accounting: exige administrador,
 * ejecuta el handler y traduce los errores del módulo a la respuesta HTTP
 * (503 si la migración no está aplicada, 4xx de validación, 500 el resto).
 */
export async function conAdmin(
  request: NextRequest,
  contexto: string,
  handler: () => Promise<unknown>,
  status = 200,
): Promise<NextResponse> {
  const rechazo = await requireAdmin(request);
  if (rechazo) return rechazo;
  try {
    return NextResponse.json(await handler(), { status });
  } catch (error: unknown) {
    if (error instanceof ModuloNoInstaladoError) {
      return NextResponse.json(
        { error: error.message, code: "NOT_INSTALLED" },
        { status: 503 },
      );
    }
    if (error instanceof ContabilidadError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error(`Error en contabilidad (${contexto}):`, error);
    return NextResponse.json(
      {
        error: `No se pudo ${contexto}`,
        details: error instanceof Error ? error.message : "Error desconocido",
      },
      { status: 500 },
    );
  }
}

/** Cuerpo JSON de la petición; un cuerpo ilegible es un 400, no un 500. */
export async function leerJson<T = Record<string, unknown>>(
  request: NextRequest,
): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw new ContabilidadError("El cuerpo debe ser JSON válido");
  }
}

/** Id numérico de un segmento de ruta. */
export function idDe(valor: string): number {
  const n = Number(valor);
  if (!Number.isInteger(n) || n <= 0)
    throw new ContabilidadError("Id no válido");
  return n;
}
