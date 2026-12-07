import { NextRequest, NextResponse } from "next/server";
import { payPendingRecordsGroup } from "@/src/lib/erp";
import { ErrorValidacionPago } from "@/src/lib/pagos/repartir";

/**
 * 200: todas pagadas. 400: validación, no se escribió nada.
 * Fallo parcial: 207 si alguna quedó pagada, 500 si ninguna; en ambos casos el
 * cuerpo trae `pagadas` y `fallo` para que el cliente muestre qué quedó hecho.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const result = await payPendingRecordsGroup({
      pendingRecordIds: body.pendingRecordIds,
      amount: body.amount,
      paymentMethod: body.paymentMethod,
      accountId: body.accountId,
      date: body.date,
      reference: body.reference,
      description: body.description,
      metadata: body.metadata,
    });

    if (result.ok) return NextResponse.json({ success: true, data: result });
    return NextResponse.json(
      {
        success: false,
        error: "El pago en grupo quedó incompleto",
        details: result.fallo?.mensaje,
        data: result,
      },
      { status: result.pagadas.length ? 207 : 500 },
    );
  } catch (error) {
    if (error instanceof ErrorValidacionPago) {
      return NextResponse.json(
        { error: "Validation error", details: error.message },
        { status: 400 },
      );
    }
    console.error("❌ Error paying pending records group:", error);
    return NextResponse.json(
      {
        error: "Failed to pay pending records group",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 },
    );
  }
}
