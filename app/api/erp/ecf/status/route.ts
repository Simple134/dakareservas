import { NextRequest, NextResponse } from "next/server";
import {
  emisionPronesoftActiva,
  sincronizarEstadoEcf,
} from "@/src/lib/data/ecf";
import { requireAdmin } from "@/src/lib/erp/requireAdmin";

/** Consulta en Pronesoft el estado del e-CF de la factura y lo guarda. */
export async function GET(request: NextRequest) {
  const rechazo = await requireAdmin(request);
  if (rechazo) return rechazo;
  if (!emisionPronesoftActiva()) {
    return NextResponse.json({ error: "Emisión e-CF desactivada" }, { status: 409 });
  }
  const id = Number(request.nextUrl.searchParams.get("pendingRecordId"));
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "Falta pendingRecordId" }, { status: 400 });
  }
  const r = await sincronizarEstadoEcf(id);
  return r.ok
    ? NextResponse.json(r)
    : NextResponse.json({ error: r.error }, { status: 422 });
}
