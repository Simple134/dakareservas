import { NextRequest, NextResponse } from "next/server";
import { getAppData, updateAppData, deleteAppData } from "@/src/lib/erp";
import { requireAdmin } from "@/src/lib/erp/requireAdmin";
import { supabaseAdmin } from "@/src/lib/supabase/admin";
import { validarMonedasDeLocal } from "@/src/lib/locales/moneda";

const NO_INSTALADO = new Set(["42P01", "PGRST205"]);

/** Por qué un local no puede borrarse; `null` si está libre. Ante la duda, bloquea. */
async function motivoDeBloqueo(fila: {
  app_id: unknown;
  data: Record<string, unknown> | null;
}): Promise<string | null> {
  const numero = Number(fila.data?.id);
  const appId = String(fila.app_id);
  const { data: reservas, error } = await supabaseAdmin
    .from("app_data")
    .select("data")
    .eq("app_id", appId)
    .eq("type", "reservas");
  if (error) throw error;
  if ((reservas ?? []).some((r) => Number(r.data?.locales_id) === numero))
    return `El local ${numero} tiene reservas. Cancela o reasigna la reserva antes de eliminarlo.`;
  const manuales = fila.data?.payments;
  if (Array.isArray(manuales) && manuales.length > 0)
    return `El local ${numero} tiene pagos registrados. Un local con pagos no se elimina.`;
  const recibos = fila.data?.recibos;
  if (recibos && Object.keys(recibos as object).length > 0)
    return `El local ${numero} tiene recibos asignados a pagos. Un local con pagos no se elimina.`;
  // Los pagos del embudo cuelgan de una reserva: sin reservas no puede haberlos.
  const { data: planes, error: errPlanes } = await supabaseAdmin
    .from("payment_plans" as never)
    .select("local_id")
    .eq("local_id", numero);
  if (errPlanes && !NO_INSTALADO.has(errPlanes.code ?? "")) throw errPlanes;
  if (!errPlanes && (planes ?? []).length > 0)
    return `El local ${numero} tiene un plan de pago. Quítalo antes de eliminarlo.`;
  return null;
}

export async function GET(request: NextRequest) {
  const rechazo = await requireAdmin(request);
  if (rechazo) return rechazo;
  try {
    const searchParams = request.nextUrl.searchParams;
    const queryData: Record<string, string> = {};
    searchParams.forEach((value, key) => {
      queryData[key] = value;
    });

    const appId =
      searchParams.get("appId") || searchParams.get("unique_id") || "";

    const appData = await getAppData(parseInt(appId), queryData);
    return NextResponse.json(appData);
  } catch (error: unknown) {
    console.error("❌ Error fetching appData:", error);
    return NextResponse.json(
      {
        error: "Failed to fetch appData",
        details: error instanceof Error ? error.message : "Error desconocido",
      },
      { status: 500 },
    );
  }
}

export async function PATCH(request: NextRequest) {
  const rechazo = await requireAdmin(request);
  if (rechazo) return rechazo;
  try {
    const body = await request.json();
    const { id, appId, type, data, strategy } = body as {
      id: number;
      appId: number;
      type: string;
      data: Record<string, unknown>;
      strategy?: "merge" | "replace";
    };

    if (!id || !appId || !type || !data) {
      return NextResponse.json(
        { error: "id, appId, type and data are required" },
        { status: 400 },
      );
    }

    // Los recibos de pagos de la reserva se mezclan clave por clave: dos
    // sesiones asignando recibos distintos no se pisan. Un valor vacío borra la clave.
    if (
      type === "locales" &&
      data.recibos &&
      typeof data.recibos === "object" &&
      (strategy ?? "merge") === "merge"
    ) {
      const { data: actual } = await supabaseAdmin
        .from("app_data")
        .select("data")
        .eq("id", id)
        .maybeSingle();
      const mezcla: Record<string, unknown> = {
        ...((actual?.data?.recibos as Record<string, unknown>) ?? {}),
        ...(data.recibos as Record<string, unknown>),
      };
      for (const k of Object.keys(mezcla)) if (!mezcla[k]) delete mezcla[k];
      data.recibos = mezcla;
    }
    const updated = await updateAppData({ id, appId, type, data, strategy });
    return NextResponse.json(updated);
  } catch (error: unknown) {
    if (error instanceof Error && error.name === "ValidationError") {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("❌ Error updating appData:", error);
    return NextResponse.json(
      {
        error: "Failed to update appData",
        details: error instanceof Error ? error.message : "Error desconocido",
      },
      { status: 500 },
    );
  }
}

export async function DELETE(request: NextRequest) {
  const rechazo = await requireAdmin(request);
  if (rechazo) return rechazo;
  try {
    const searchParams = request.nextUrl.searchParams;
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "id is required" }, { status: 400 });
    }
    const { data: fila, error: errFila } = await supabaseAdmin
      .from("app_data")
      .select("app_id, type, data")
      .eq("id", parseInt(id))
      .maybeSingle();
    if (errFila) throw errFila;
    if (fila?.type === "locales") {
      const motivo = await motivoDeBloqueo(fila);
      if (motivo) return NextResponse.json({ error: motivo }, { status: 409 });
    }
    await deleteAppData(parseInt(id));
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    console.error("❌ Error deleting appData:", error);
    return NextResponse.json(
      {
        error: "Failed to delete appData",
        details: error instanceof Error ? error.message : "Error desconocido",
      },
      { status: 500 },
    );
  }
}

/**
 * Crea un local nuevo. El id de la fila lo asigna la base (nunca el cliente:
 * un id ajeno pisaría la fila de otro proyecto) y el número de local
 * (`data.id`) no puede repetirse dentro del proyecto.
 */
export async function POST(request: NextRequest) {
  const rechazo = await requireAdmin(request);
  if (rechazo) return rechazo;
  try {
    const { appId, type, data } = (await request.json()) as {
      appId?: number | string;
      type?: string;
      data?: Record<string, unknown>;
    };
    if (!appId || type !== "locales" || !data) {
      return NextResponse.json(
        {
          error:
            "Solo se pueden crear locales: appId, type y data son obligatorios",
        },
        { status: 400 },
      );
    }
    const numero = Number(data.id);
    if (!Number.isInteger(numero) || numero <= 0) {
      return NextResponse.json(
        { error: "El número del local debe ser un entero mayor que cero" },
        { status: 400 },
      );
    }
    if (
      !["DISPONIBLE", "RESERVADO", "VENDIDO", "BLOQUEADO"].includes(
        String(data.status),
      )
    )
      return NextResponse.json(
        { error: "Estado de local inválido" },
        { status: 400 },
      );
    const problema = validarMonedasDeLocal(data);
    if (problema)
      return NextResponse.json({ error: problema }, { status: 400 });

    const { data: existentes, error: errExistentes } = await supabaseAdmin
      .from("app_data")
      .select("data")
      .eq("app_id", String(appId))
      .eq("type", "locales");
    if (errExistentes) throw errExistentes;
    if ((existentes ?? []).some((f) => Number(f.data?.id) === numero)) {
      return NextResponse.json(
        { error: `Ya existe el local ${numero} en este proyecto` },
        { status: 409 },
      );
    }

    const permitidos = [
      "name",
      "level",
      "area_mt2",
      "price_per_mt2",
      "total_value",
      "currency",
      "separation_10",
      "separation_45",
      "status",
    ] as const;
    const limpio: Record<string, unknown> = { id: numero };
    for (const k of permitidos) if (data[k] !== undefined) limpio[k] = data[k];
    const fila = { app_id: String(appId), type, data: limpio };
    // app_data.id sale de app_data_id_seq: nunca se manda desde aquí.
    const { data: creada, error } = await supabaseAdmin
      .from("app_data")
      .insert(fila)
      .select("*")
      .single();
    if (error || !creada) throw error ?? new Error("Sin fila creada");
    return NextResponse.json({
      id: creada.id,
      appId: Number(creada.app_id),
      type: creada.type,
      organizationId: creada.organization_id,
      createdAt: creada.created_at,
      updatedAt: creada.updated_at,
      data: creada.data ?? {},
    });
  } catch (error: unknown) {
    console.error("❌ Error creating appData:", error);
    return NextResponse.json(
      {
        error: "Failed to create appData",
        details: error instanceof Error ? error.message : "Error desconocido",
      },
      { status: 500 },
    );
  }
}
