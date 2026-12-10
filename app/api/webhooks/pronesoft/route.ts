import { supabaseAdmin } from "@/src/lib/supabase/admin";
import { firmaValida } from "@/src/lib/pronesoft/webhook";

interface Evento {
  event?: string;
  businessRnc?: string;
  data?: {
    documentId?: string;
    encf?: string | null;
    status?: string;
    legalStatus?: string | null;
    dgiiMessage?: unknown;
    errorCode?: string;
    message?: string;
  };
}

/** Actualiza la fila por id de Pronesoft y, si no hay, por e-NCF. */
async function guardar(
  data: NonNullable<Evento["data"]>,
  cambios: Record<string, unknown>,
) {
  const valores = { ...cambios, updated_at: new Date().toISOString() };
  for (const [columna, valor] of [
    ["pronesoft_id", data.documentId],
    ["encf", data.encf],
  ] as const) {
    if (!valor) continue;
    const { data: filas, error } = await supabaseAdmin
      .from("ecf_documents")
      .update(valores)
      .eq(columna, valor)
      .select("id");
    if (error) return error;
    if (filas?.length) return null;
  }
  // Sin fila todavía (llegó antes que el envío): "ecf/status" lo completa luego.
  return null;
}

/** Eventos de Pronesoft: verifica la firma y guarda el estado legal del e-CF. */
export async function POST(request: Request) {
  const secreto = process.env.PRONESOFT_WEBHOOK_SECRET;
  if (!secreto) {
    return Response.json({ error: "Webhook sin configurar." }, { status: 503 });
  }

  const cuerpo = await request.text();
  let evento: Evento = {};
  try {
    evento = JSON.parse(cuerpo);
  } catch {
    // Sin JSON no hay RNC para el secreto derivado; la firma decidirá.
  }
  if (
    !firmaValida(
      cuerpo,
      request.headers.get("x-webhook-signature"),
      secreto,
      evento.businessRnc,
    )
  ) {
    return Response.json({ error: "Firma inválida." }, { status: 401 });
  }

  const data = evento.data ?? {};
  console.info("[pronesoft-webhook]", {
    evento: evento.event,
    documentId: data.documentId,
    encf: data.encf,
    status: data.status,
    legalStatus: data.legalStatus,
  });

  let error = null;
  if (evento.event === "document.status_changed") {
    error = await guardar(data, {
      status: data.status,
      legal_status: data.legalStatus ?? null,
      ...(data.encf && { encf: data.encf }),
      government_response: { dgiiMessage: data.dgiiMessage ?? null },
    });
  } else if (evento.event === "document.validation_error") {
    error = await guardar(data, {
      error: `${data.errorCode ?? "VALIDATION_ERROR"}: ${data.message ?? "sin detalle"}`,
    });
  }
  if (error) {
    // Un 500 hace que Pronesoft reintente el evento.
    console.error("[pronesoft-webhook] no se pudo guardar", error.message);
    return Response.json({ error: "No se pudo guardar el estado." }, { status: 500 });
  }
  return Response.json({ ok: true });
}
