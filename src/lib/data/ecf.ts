/**
 * Emisión de e-CF (E31/E32) por Pronesoft sobre las facturas de venta.
 *
 * Con `PRONESOFT_EMISION` distinta de "true" nada de esto se usa. Las funciones
 * no lanzan: devuelven el error para que la factura creada no se pierda y el
 * administrador pueda reintentar.
 */
import { supabaseAdmin } from "@/src/lib/supabase/admin";
import {
  ambientePronesoft,
  emitirEcf,
  estadoEcf,
  PronesoftError,
} from "@/src/lib/pronesoft/client";
import {
  armarEcf,
  fechaEmision,
  type TipoEcf,
} from "@/src/lib/pronesoft/payload";
import { syncJournalBestEffort } from "./accounting";

export const emisionPronesoftActiva = () =>
  process.env.PRONESOFT_EMISION === "true";

export type ResultadoEmision =
  | { ok: true; encf: string; tipo: TipoEcf; status: string | null }
  | { ok: false; error: string };

const mensajeDe = (e: unknown): string => {
  if (e instanceof PronesoftError) {
    const detalle = e.violations?.length
      ? ` ${JSON.stringify(e.violations)}`
      : "";
    return `${e.status}: ${e.message}${detalle}`;
  }
  return e instanceof Error ? e.message : "Error desconocido.";
};

const TABLA_FALTANTE =
  "Falta aplicar la migración 20261209_ecf_documents (tabla ecf_documents).";

type Fila = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** E31 si el cliente tiene documento válido, E32 si no; solo cuando nadie eligió. */
const tipoPorDocumento = (doc: string): TipoEcf =>
  doc.length === 9 || doc.length === 11 ? "31" : "32";

export async function emitirEcfDeRegistro(
  pendingRecordId: number,
  tipoPedido?: TipoEcf,
): Promise<ResultadoEmision> {
  try {
    const ambiente = ambientePronesoft();

    const [{ data: r, error: errR }, { data: calc, error: errC }] =
      await Promise.all([
        supabaseAdmin
          .from("pending_records")
          .select(
            `id, type, is_sell, date, currency, archived_at, metadata,
             beneficiaries ( name, tax_id ),
             pending_record_elements (
               description, quantity, price, variation, position,
               pending_record_element_taxes ( is_included_in_price, tax_rates ( slug, rate ) )
             )`,
          )
          .eq("id", pendingRecordId)
          .maybeSingle(),
        supabaseAdmin
          .from("pending_records_computed")
          .select("amount")
          .eq("id", pendingRecordId)
          .maybeSingle(),
      ]);
    if (errR || errC) return { ok: false, error: (errR ?? errC)!.message };
    const reg = r as Fila | null;
    if (!reg || !calc) return { ok: false, error: "La factura no existe." };
    if (reg.type !== "INVOICE" || !reg.is_sell) {
      return { ok: false, error: "Solo las facturas de venta se emiten como e-CF." };
    }
    if (reg.archived_at) return { ok: false, error: "La factura está anulada." };

    const { data: previos, error: errPrevios } = await supabaseAdmin
      .from("ecf_documents")
      .select("id, tipo, encf, error, legal_status, pronesoft_id")
      .eq("pending_record_id", pendingRecordId)
      .order("created_at", { ascending: false });
    if (errPrevios) {
      return {
        ok: false,
        error: errPrevios.code === "42P01" ? TABLA_FALTANTE : errPrevios.message,
      };
    }
    const filas = (previos ?? []) as Fila[];

    const clientTaxId: string | null = reg.metadata?.clientTaxId ?? null;
    const benef = reg.beneficiaries as Fila | null;
    const tipo: TipoEcf =
      tipoPedido ??
      (reg.metadata?.ecfTipo as TipoEcf | undefined) ??
      (filas[0]?.tipo as TipoEcf | undefined) ??
      tipoPorDocumento(
        (clientTaxId?.trim() || benef?.tax_id || "").replace(/\D/g, ""),
      );

    // Ya emitido y vivo: no se vuelve a emitir.
    const vivo = filas.find(
      (f) =>
        f.tipo === tipo &&
        !f.error &&
        !["REJECTED", "ERROR"].includes(f.legal_status ?? ""),
    );
    if (vivo?.encf) {
      return { ok: true, encf: vivo.encf, tipo, status: null };
    }

    const elementos = ((reg.pending_record_elements ?? []) as Fila[])
      .slice()
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    const armado = armarEcf({
      tipo,
      moneda: reg.currency ?? "DOP",
      esVenta: true,
      fecha: fechaEmision(new Date(reg.date)),
      compradorNombre: benef?.name ?? "",
      compradorTaxId: benef?.tax_id ?? null,
      clientTaxId,
      totalEsperado: Number(calc.amount),
      lineas: elementos.map((e) => ({
        description: e.description ?? "",
        quantity: Number(e.quantity),
        price: Number(e.price),
        variation: e.variation ?? null,
        taxes: ((e.pending_record_element_taxes ?? []) as Fila[]).map((t) => ({
          slug: t.tax_rates?.slug ?? "",
          rate: Number(t.tax_rates?.rate ?? 0),
          includedInPrice: Boolean(t.is_included_in_price),
        })),
      })),
    });
    if (!armado.ok) return armado;

    // Reutiliza el intento en vuelo (sin error ni e-NCF): el Idempotency-Key
    // repetido devuelve el mismo e-NCF aunque el envío anterior sí llegara.
    let docId: string | undefined = vivo?.id;
    if (!docId) {
      const { data: nuevo, error } = await supabaseAdmin
        .from("ecf_documents")
        .insert({ pending_record_id: pendingRecordId, tipo, ambiente })
        .select("id")
        .single();
      if (error) {
        return {
          ok: false,
          error:
            error.code === "23505"
              ? "Esta factura ya tiene un e-CF en proceso."
              : error.code === "42P01"
                ? TABLA_FALTANTE
                : error.message,
        };
      }
      docId = nuevo.id as string;
    }

    // Un rechazo definitivo (400/422 o rechazo de la DGII) deja la clave
    // inservible: repetirla devolvería el mismo resultado. Se cambia por intento.
    const muertos = filas.filter(
      (f) =>
        f.tipo === tipo &&
        (["REJECTED", "ERROR"].includes(f.legal_status ?? "") ||
          /^(400|422):/.test(f.error ?? "")),
    ).length;
    const clave = `daka-${pendingRecordId}-${tipo}${muertos ? `-${muertos}` : ""}`;

    try {
      const r = await emitirEcf(armado.payload, clave);
      const { error: errGuardar } = await supabaseAdmin
        .from("ecf_documents")
        .update({
          pronesoft_id: r.id,
          encf: r.encf,
          status: r.status,
          security_code: r.securityCode,
          stamp_url: r.documentStampUrl,
          signature_date: r.signatureDate,
          error: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", docId);
      const { error: errNcf } = await supabaseAdmin
        .from("pending_records")
        .update({ tax_id: r.encf, updated_at: new Date().toISOString() })
        .eq("id", pendingRecordId);
      if (errGuardar || errNcf) {
        // El e-CF ya existe en Pronesoft: se avisa para completarlo con el estado.
        console.error(`e-CF ${r.encf} emitido, datos sin guardar:`, errGuardar ?? errNcf);
      }
      await syncJournalBestEffort();
      return { ok: true, encf: r.encf, tipo, status: r.status };
    } catch (e) {
      const mensaje = mensajeDe(e);
      // 409 en curso o fallo de red: el envío puede haber llegado, así que la fila
      // sigue viva (sin error) para reutilizar la clave en el reintento.
      const ambiguo =
        e instanceof PronesoftError && (e.status === 0 || e.status >= 500 || e.status === 409);
      if (!ambiguo) {
        await supabaseAdmin
          .from("ecf_documents")
          .update({ error: mensaje, updated_at: new Date().toISOString() })
          .eq("id", docId);
      }
      return { ok: false, error: mensaje };
    }
  } catch (e) {
    return { ok: false, error: mensajeDe(e) };
  }
}

/** Consulta el estado en Pronesoft del e-CF vivo de la factura y lo guarda. */
export async function sincronizarEstadoEcf(
  pendingRecordId: number,
): Promise<
  | { ok: true; encf: string | null; status: string; legalStatus: string | null }
  | { ok: false; error: string }
> {
  try {
    const { data, error } = await supabaseAdmin
      .from("ecf_documents")
      .select("id, pronesoft_id")
      .eq("pending_record_id", pendingRecordId)
      .not("pronesoft_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) {
      return { ok: false, error: error.code === "42P01" ? TABLA_FALTANTE : error.message };
    }
    if (!data) return { ok: false, error: "La factura no tiene e-CF emitido." };

    const e = await estadoEcf(data.pronesoft_id);
    const { error: errGuardar } = await supabaseAdmin
      .from("ecf_documents")
      .update({
        status: e.status,
        legal_status: e.legalStatus,
        encf: e.encf,
        security_code: e.securityCode,
        stamp_url: e.documentStampUrl,
        signature_date: e.signatureDate,
        government_response: e.governmentResponse ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id);
    if (errGuardar) return { ok: false, error: errGuardar.message };
    return { ok: true, encf: e.encf, status: e.status, legalStatus: e.legalStatus };
  } catch (e) {
    return { ok: false, error: mensajeDe(e) };
  }
}
