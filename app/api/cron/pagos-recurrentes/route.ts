import { NextRequest, NextResponse } from "next/server";
import { ModuloNoInstaladoError } from "@/src/lib/data/accounting";
import { generarPendientes } from "@/src/lib/data/recurrentes";
import { hoyRD } from "@/src/lib/locales/atraso";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto) {
    return NextResponse.json(
      { error: "CRON_SECRET no está configurado" },
      { status: 500 },
    );
  }
  if (request.headers.get("authorization") !== `Bearer ${secreto}`) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const dryRun = request.nextUrl.searchParams.get("dryRun") === "1";
  const hoy = hoyRD();

  try {
    // createPendingRecord ya sincroniza el diario tras cada factura.
    const resultado = await generarPendientes(hoy, dryRun);
    return NextResponse.json({
      hoy,
      dryRun,
      ...resultado,
      ...(dryRun && { generaria: resultado.detalle.length }),
    });
  } catch (error) {
    if (error instanceof ModuloNoInstaladoError) {
      return NextResponse.json({ instalado: false, generadas: 0 });
    }
    console.error("Error en el cron de pagos recurrentes:", error);
    return NextResponse.json(
      { error: "No se pudieron generar los pagos recurrentes" },
      { status: 500 },
    );
  }
}
