import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/src/lib/supabase/admin";
import { getAppData } from "@/src/lib/data/entities";
import { listPlans, marcarAvisado } from "@/src/lib/data/paymentPlans";
import { ModuloNoInstaladoError } from "@/src/lib/data/accounting";
import { hoyRD } from "@/src/lib/locales/atraso";
import { cuentasPorCobrarDeLocales } from "@/src/lib/locales/receivables";
import { sendPaymentReminderEmail } from "@/src/lib/email";
import { moneyIn } from "@/src/lib/format";

export const dynamic = "force-dynamic";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const fechaLarga = (f: string) =>
  new Intl.DateTimeFormat("es-DO", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(`${f}T00:00:00Z`));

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
    let planes;
    try {
      planes = await listPlans();
    } catch (error) {
      if (error instanceof ModuloNoInstaladoError) {
        return NextResponse.json({ instalado: false, enviados: 0 });
      }
      throw error;
    }
    const conAviso = planes.filter((p) => p.notify_client);
    if (conAviso.length === 0) {
      return NextResponse.json({ hoy, dryRun, planes: planes.length, enAtraso: 0, enviados: 0, omitidos: 0, fallidos: 0, detalle: [] });
    }

    const { data: apps, error } = await supabaseAdmin
      .from("app_data")
      .select("app_id")
      .eq("type", "locales");
    if (error) throw error;
    const appIds = [...new Set((apps ?? []).map((a) => String(a.app_id)))];

    let enAtraso = 0;
    let omitidos = 0;
    let fallidos = 0;
    const detalle: Record<string, unknown>[] = [];

    for (const appId of appIds) {
      const { appData } = await getAppData(appId);
      const de = (t: string) => appData.filter((f) => f.type === t);
      const cuentas = cuentasPorCobrarDeLocales(
        de("locales"),
        de("reservas"),
        de("payments"),
        de("User"),
        conAviso,
        hoy,
      );
      for (const cuenta of cuentas) {
        const a = cuenta.atraso;
        if (!a?.enAtraso || !a.cuotaMasAntiguaPendiente) continue;
        enAtraso++;
        const plan = conAviso.find((p) => p.local_id === cuenta.localId)!;
        const email = String(
          de("User").find((c) => String(c.data?.id) === cuenta.clienteId)?.data
            ?.email ?? "",
        ).trim();
        const yaAvisado =
          plan.last_notified_due !== null &&
          a.cuotaMasAntiguaPendiente <= plan.last_notified_due;
        if (yaAvisado || !EMAIL.test(email)) {
          omitidos++;
          continue;
        }
        const item = {
          localId: cuenta.localId,
          local: cuenta.nombre,
          email,
          montoAtrasado: a.montoAtrasado,
          cuotaMasAntigua: a.cuotaMasAntiguaPendiente,
        };
        if (dryRun) {
          detalle.push(item);
          continue;
        }
        const resultado = await sendPaymentReminderEmail({
          email,
          name: cuenta.cliente ?? "cliente",
          local: cuenta.nombre,
          montoAtrasado: moneyIn(a.montoAtrasado, cuenta.moneda),
          cuotasAtrasadas: a.cuotasAtrasadas,
          cuotaMasAntigua: fechaLarga(a.cuotaMasAntiguaPendiente),
          proximaCuota: a.proximaCuota ? fechaLarga(a.proximaCuota) : null,
        });
        if (!resultado.success) {
          fallidos++;
          continue;
        }
        try {
          await marcarAvisado(cuenta.localId, a.cuotaMasAntiguaPendiente);
        } catch (e) {
          // El correo ya salió; sin la marca se repetiría mañana, así que se reporta.
          console.error(`Aviso enviado pero sin marcar (local ${cuenta.localId}):`, e);
          fallidos++;
          continue;
        }
        detalle.push(item);
      }
    }

    return NextResponse.json({
      hoy,
      dryRun,
      planes: planes.length,
      enAtraso,
      [dryRun ? "enviaria" : "enviados"]: detalle.length,
      omitidos,
      fallidos,
      detalle,
    });
  } catch (error) {
    console.error("Error en el cron de atrasos:", error);
    return NextResponse.json(
      { error: "No se pudieron procesar los atrasos" },
      { status: 500 },
    );
  }
}
