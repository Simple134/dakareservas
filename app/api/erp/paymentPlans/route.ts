import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/src/lib/erp/requireAdmin";
import {
  ContabilidadError,
  ModuloNoInstaladoError,
} from "@/src/lib/data/accounting";
import {
  deletePlan,
  listPlans,
  localesAmbiguosDeProyectos,
  upsertPlan,
} from "@/src/lib/data/paymentPlans";

function errorDe(error: unknown, contexto: string) {
  if (error instanceof ModuloNoInstaladoError) {
    return NextResponse.json(
      { error: "Los planes de pago aún no están instalados", code: "NOT_INSTALLED" },
      { status: 503 },
    );
  }
  if (error instanceof ContabilidadError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(`Error en planes de pago (${contexto}):`, error);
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
    const plans = await listPlans();
    return NextResponse.json({
      installed: true,
      plans,
      ambiguos: await localesAmbiguosDeProyectos(),
    });
  } catch (error: unknown) {
    // Sin la migración la pantalla sigue funcionando: todo queda "sin plan".
    if (error instanceof ModuloNoInstaladoError) {
      return NextResponse.json({ installed: false, plans: [], ambiguos: [] });
    }
    return errorDe(error, "cargar los planes de pago");
  }
}

export async function PUT(request: NextRequest) {
  const rechazo = await requireAdmin(request);
  if (rechazo) return rechazo;
  try {
    const body = await request.json().catch(() => null);
    return NextResponse.json(await upsertPlan(body ?? {}));
  } catch (error: unknown) {
    return errorDe(error, "guardar el plan de pago");
  }
}

export async function DELETE(request: NextRequest) {
  const rechazo = await requireAdmin(request);
  if (rechazo) return rechazo;
  try {
    await deletePlan(Number(request.nextUrl.searchParams.get("localId")));
    return NextResponse.json({ ok: true });
  } catch (error: unknown) {
    return errorDe(error, "quitar el plan de pago");
  }
}
