import { NextRequest, NextResponse } from "next/server";
import {
  archivePendingRecord,
  deletePendingRecord,
  getPendingRecordById,
} from "@/src/lib/erp";
import { requireAdmin } from "@/src/lib/erp/requireAdmin";
import {
  DocumentoConEcfError,
  DocumentoNoEncontradoError,
} from "@/src/lib/data/records";

/**
 * GET - Detalle de un documento con sus líneas y pagos.
 *
 * Esta ruta no exportaba GET, pero cinco sitios de la UI se lo pedían
 * (FinancesModule.tsx:699,727,822 y app/admin/invoice/page.tsx:783,863) y
 * recibían un 405, así que el detalle solo funcionaba cuando el listado ya
 * había traído `elements`.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const recordId = parseInt(id, 10);

    if (isNaN(recordId)) {
      return NextResponse.json({ error: "Invalid record ID" }, { status: 400 });
    }

    const record = await getPendingRecordById(recordId);
    if (!record) {
      return NextResponse.json({ error: "Record not found" }, { status: 404 });
    }

    // La UI consume el documento directamente, sin envoltorio.
    return NextResponse.json(record);
  } catch (error) {
    console.error("Error fetching pending record:", error);
    return NextResponse.json(
      {
        error: "Failed to fetch pending record",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 },
    );
  }
}

/**
 * PATCH - Archive a pending record (soft delete)
 * Sets metadata.disabled = true
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const recordId = parseInt(id, 10);

    if (isNaN(recordId)) {
      return NextResponse.json({ error: "Invalid record ID" }, { status: 400 });
    }

    const result = await archivePendingRecord(recordId);

    return NextResponse.json({
      success: true,
      data: result,
    });
  } catch (error) {
    console.error("❌ Error archiving pending record:", error);
    return NextResponse.json(
      {
        error: "Failed to archive pending record",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 },
    );
  }
}

/**
 * DELETE - Permanently delete a pending record
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const rechazo = await requireAdmin(request);
  if (rechazo) return rechazo;
  try {
    const { id } = await params;
    const recordId = parseInt(id, 10);

    if (isNaN(recordId)) {
      return NextResponse.json({ error: "Invalid record ID" }, { status: 400 });
    }

    const result = await deletePendingRecord(recordId);

    return NextResponse.json({
      success: true,
      data: result,
    });
  } catch (error) {
    if (error instanceof DocumentoNoEncontradoError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof DocumentoConEcfError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("❌ Error deleting pending record:", error);
    return NextResponse.json(
      {
        error: "No se pudo eliminar el documento.",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 },
    );
  }
}
