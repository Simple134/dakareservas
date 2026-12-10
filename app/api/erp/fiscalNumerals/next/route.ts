import { NextRequest, NextResponse } from "next/server";
import { getNextInvoiceNumeral } from "@/src/lib/erp";
import { emisionPronesoftActiva } from "@/src/lib/data/ecf";
import { requireAdmin } from "@/src/lib/erp/requireAdmin";
import type { ErpApiError } from "@/src/types/erp";

const TIPOS = ["TAX_CREDIT_ELECTRONIC", "CONSUMER_ELECTRONIC"] as const;

/** Reserva el siguiente e-CF (E31 o E32) para recibos de otros módulos. */
export async function POST(request: NextRequest) {
  const rechazo = await requireAdmin(request);
  if (rechazo) return rechazo;
  if (emisionPronesoftActiva()) {
    return NextResponse.json(
      {
        error:
          "Los comprobantes E31 y E32 ahora se emiten por Pronesoft; esta secuencia local ya no se usa.",
      },
      { status: 409 },
    );
  }
  try {
    const body = await request.json();
    const type = TIPOS.find((t) => t === body?.type);
    if (!type) {
      return NextResponse.json(
        { error: "Solo se admiten comprobantes E31 y E32" },
        { status: 400 },
      );
    }
    return NextResponse.json({ numero: await getNextInvoiceNumeral({ type }) });
  } catch (error: unknown) {
    console.error("Error reservando comprobante electrónico:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Error desconocido" },
      { status: (error as ErpApiError).statusCode || 500 },
    );
  }
}
