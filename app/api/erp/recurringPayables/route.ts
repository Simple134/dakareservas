import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/src/lib/erp/requireAdmin";
import {
  ContabilidadError,
  ModuloNoInstaladoError,
} from "@/src/lib/data/accounting";
import {
  actualizarRecurrente,
  crearRecurrente,
  eliminarRecurrente,
  listarRecurrentes,
} from "@/src/lib/data/recurrentes";

function errorDe(error: unknown, contexto: string) {
  if (error instanceof ModuloNoInstaladoError) {
    return NextResponse.json(
      {
        error: "Los pagos recurrentes aún no están instalados",
        code: "NOT_INSTALLED",
      },
      { status: 503 },
    );
  }
  if (error instanceof ContabilidadError) {
    return NextResponse.json(
      { error: error.message },
      { status: error.status },
    );
  }
  console.error(`Error en pagos recurrentes (${contexto}):`, error);
  return NextResponse.json(
    {
      error: `No se pudo ${contexto}`,
      details: error instanceof Error ? error.message : "Error desconocido",
    },
    { status: 500 },
  );
}

export async function GET(request: NextRequest) {
  const rechazo = await requireAdmin(request);
  if (rechazo) return rechazo;
  try {
    return NextResponse.json({
      installed: true,
      items: await listarRecurrentes(),
    });
  } catch (error: unknown) {
    if (error instanceof ModuloNoInstaladoError) {
      return NextResponse.json({ installed: false, items: [] });
    }
    return errorDe(error, "cargar los pagos recurrentes");
  }
}

export async function POST(request: NextRequest) {
  const rechazo = await requireAdmin(request);
  if (rechazo) return rechazo;
  try {
    const body = await request.json().catch(() => null);
    return NextResponse.json(await crearRecurrente(body ?? {}));
  } catch (error: unknown) {
    return errorDe(error, "crear el pago recurrente");
  }
}

export async function PATCH(request: NextRequest) {
  const rechazo = await requireAdmin(request);
  if (rechazo) return rechazo;
  try {
    const { id, ...cambios } = (await request.json().catch(() => ({}))) as {
      id?: string;
    } & Record<string, unknown>;
    if (!id) throw new ContabilidadError("Falta el id", 400);
    return NextResponse.json(await actualizarRecurrente(id, cambios));
  } catch (error: unknown) {
    return errorDe(error, "guardar el pago recurrente");
  }
}

export async function DELETE(request: NextRequest) {
  const rechazo = await requireAdmin(request);
  if (rechazo) return rechazo;
  try {
    const id = request.nextUrl.searchParams.get("id");
    if (!id) throw new ContabilidadError("Falta el id", 400);
    await eliminarRecurrente(id);
    return NextResponse.json({ ok: true });
  } catch (error: unknown) {
    return errorDe(error, "eliminar el pago recurrente");
  }
}
