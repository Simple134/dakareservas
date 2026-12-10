import { NextRequest, NextResponse } from "next/server";
import {
  emisionPronesoftActiva,
  emitirEcfDeRegistro,
} from "@/src/lib/data/ecf";
import { requireAdmin } from "@/src/lib/erp/requireAdmin";

/** Emite (o reintenta) el e-CF de una factura de venta ya creada. */
export async function POST(request: NextRequest) {
  const rechazo = await requireAdmin(request);
  if (rechazo) return rechazo;
  if (!emisionPronesoftActiva()) {
    return NextResponse.json({ error: "Emisión e-CF desactivada" }, { status: 409 });
  }
  const body = await request.json().catch(() => ({}));
  const id = Number(body?.pendingRecordId);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "Falta pendingRecordId" }, { status: 400 });
  }
  const tipo = body?.tipo === "31" || body?.tipo === "32" ? body.tipo : undefined;
  const r = await emitirEcfDeRegistro(id, tipo);
  return r.ok
    ? NextResponse.json(r)
    : NextResponse.json({ error: r.error }, { status: 422 });
}
