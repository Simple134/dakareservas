/**
 * Documentos (facturas, cotizaciones, órdenes) sobre Postgres.
 *
 * El filtrado, la paginación y los agregados los resuelve la función
 * `search_pending_records`, que reproduce la semántica de
 * el endpoint de documentos del sistema anterior. Aquí solo se ensambla el JSON anidado.
 */
import { supabaseAdmin } from "@/src/lib/supabase/admin";
import { mapRecord, type Row } from "./mappers";
import { syncJournalBestEffort } from "./accounting";
import {
  assertFiscalNumeralAvailable,
  getNextInvoiceNumeral,
} from "./entities";
import type {
  PendingRecord,
  V2GetPendingRecordsResponse,
  V2GetPendingRecordsQuery,
  RecordPayload,
  InvoiceResponse,
  PayPendingRecordBody,
  PayGroupBody,
  PayGroupResult,
  PendingRecordElement,
} from "@/src/types/erp";
import { deleteFile } from "./files";
import { emisionPronesoftActiva, emitirEcfDeRegistro } from "./ecf";
import { getTasaDelDia } from "./tasaDelDia";
import { ErrorValidacionPago, repartirPago } from "@/src/lib/pagos/repartir";

/**
 * Los anidados se piden sobre la TABLA, no sobre la vista: PostgREST solo
 * infiere relaciones a partir de claves ajenas reales.
 */
const EMBED = `
  *,
  beneficiaries ( id, name, type, tax_id ),
  pending_record_elements (
    *,
    pending_record_element_taxes ( *, tax_rates ( rate ) )
  ),
  payment_records ( * )
`;

/** Columnas que solo existen en la vista de totales. */
const CALCULADAS =
  "id,subtotal,taxes_amount,amount,payments_amount,isr_retention_amount," +
  "paid,due_to_pay,net_payable,shows_itbis,state,display_state";

const fallar = (contexto: string, error: { message: string }): never => {
  throw Object.assign(new Error(`${contexto}: ${error.message}`), {
    statusCode: 500,
    error: "Database error",
    message: error.message,
  });
};

/** Trae los documentos indicados, ya con totales y estado derivado. */
async function cargarPorIds(ids: number[]): Promise<PendingRecord[]> {
  if (!ids.length) return [];

  const [base, calc] = await Promise.all([
    supabaseAdmin.from("pending_records").select(EMBED).in("id", ids),
    supabaseAdmin
      .from("pending_records_computed")
      .select(CALCULADAS)
      .in("id", ids),
  ]);
  if (base.error) fallar("cargar documentos", base.error);
  if (calc.error) fallar("cargar totales", calc.error);

  type Fila = Row & { id: number };
  const totales = new Map(
    ((calc.data ?? []) as unknown as Fila[]).map((r) => [r.id, r]),
  );
  const porId = new Map(
    // El select anidado hace que el cliente infiera una union con su tipo de
    // error; el error ya se comprobo arriba, asi que se estrecha aqui.
    ((base.data ?? []) as unknown as Fila[]).map((r) => [
      r.id,
      mapRecord({ ...r, ...(totales.get(r.id) ?? {}) }),
    ]),
  );
  // Se respeta el orden que devolvió el motor de búsqueda.
  return ids.map((id) => porId.get(id)).filter(Boolean) as PendingRecord[];
}

export async function searchPendingRecords(
  query: Record<string, unknown> | V2GetPendingRecordsQuery = {},
): Promise<V2GetPendingRecordsResponse> {
  const { data, error } = await supabaseAdmin.rpc("search_pending_records", {
    p: query,
  });
  if (error) fallar("buscar documentos", error);

  // La función ya devuelve las filas anidadas: un solo viaje en vez de dos.
  const items = ((data?.items ?? []) as unknown as Row[]).map(mapRecord);
  return {
    items,
    totalItems: data.totalItems,
    totalPages: data.totalPages,
    page: data.page,
    itemsPerPage: data.itemsPerPage,
    resume: data.resume,
  } as V2GetPendingRecordsResponse;
}

/**
 * Saldo pendiente por moneda. `resume` de `search_pending_records` suma importes
 * de monedas distintas en una sola cifra; aquí se agrupa por `currency` y `is_sell`,
 * con los mismos filtros que la lista de Finanzas.
 */
export async function saldosPorMoneda(f: {
  divisionId: number;
  type: string;
  isSell?: boolean;
}): Promise<{ currency: string; isSell: boolean; saldo: number }[]> {
  const suma = new Map<string, number>();
  const TAM = 1000;
  for (let desde = 0; ; desde += TAM) {
    let q = supabaseAdmin
      .from("pending_records_computed")
      .select("due_to_pay, currency, is_sell")
      .eq("division_id", f.divisionId)
      .eq("type", f.type)
      .eq("state", "PENDING")
      .is("archived_at", null)
      .order("id")
      .range(desde, desde + TAM - 1);
    if (f.isSell !== undefined) q = q.eq("is_sell", f.isSell);
    if (f.type === "QUOTE" || f.type === "ORDER")
      q = q.is("source_pending_record_id", null);
    const { data, error } = await q;
    if (error) fallar("calcular saldos por moneda", error);
    for (const r of data ?? []) {
      const k = `${r.currency ?? "DOP"}|${r.is_sell ? 1 : 0}`;
      suma.set(k, (suma.get(k) ?? 0) + Number(r.due_to_pay ?? 0));
    }
    if ((data?.length ?? 0) < TAM) break;
  }
  return [...suma].map(([k, saldo]) => {
    const [currency, v] = k.split("|");
    return {
      currency,
      isSell: v === "1",
      saldo: Math.round(saldo * 100) / 100,
    };
  });
}

export async function getPendingRecordById(
  id: number,
): Promise<PendingRecord | null> {
  const [record] = await cargarPorIds([id]);
  return record ?? null;
}

type TipoNcf = NonNullable<RecordPayload["ncfType"]>;
const TIPOS_NCF: readonly TipoNcf[] = [
  "NORMAL",
  "TAX_CREDIT_ELECTRONIC",
  "CONSUMER_ELECTRONIC",
];

const rechazarNcf = (statusCode: number, mensaje: string): never => {
  throw Object.assign(new Error(mensaje), { statusCode });
};

/** El e-CF E31 exige el RNC del comprador: el de la factura o el del contacto. */
async function exigirRncParaE31(
  rnc: string | null | undefined,
  beneficiaryId: unknown,
) {
  if (rnc?.trim()) return;
  const { data } = await supabaseAdmin
    .from("beneficiaries")
    .select("tax_id")
    .eq("id", beneficiaryId as number)
    .maybeSingle();
  if (!data?.tax_id?.trim()) {
    rechazarNcf(
      400,
      "El E31 (crédito fiscal electrónico) exige el RNC del cliente. Escríbelo en la factura o en su ficha de contacto.",
    );
  }
}

/**
 * Alta de documento con sus líneas e impuestos, en una sola transacción.
 *
 * Toda factura de venta sale con número de la secuencia interna FAC- (NORMAL), sea al
 * contado o a crédito, salvo que se pida E31 o E32 con `ncfType`. El número se reserva después del alta para no quemar
 * uno si esta falla: un salto en la secuencia hay que reportarlo a la DGII.
 */
export async function createPendingRecord(
  payload: RecordPayload & Record<string, unknown>,
): Promise<InvoiceResponse> {
  const llevaNcf =
    payload.type === "INVOICE" &&
    (payload.isSell === true || (payload.isSell as unknown) === 1) &&
    !payload.taxId;
  const ncfType = payload.ncfType ?? "NORMAL";
  if (!TIPOS_NCF.includes(ncfType))
    rechazarNcf(400, "Tipo de comprobante inválido.");
  const clientTaxId = payload.clientTaxId?.trim() || undefined;
  if (payload.currency === "USD" && llevaNcf && ncfType !== "NORMAL")
    rechazarNcf(
      400,
      "Los comprobantes electrónicos (E31/E32) solo se emiten en pesos.",
    );
  if (llevaNcf && ncfType === "TAX_CREDIT_ELECTRONIC") {
    await exigirRncParaE31(clientTaxId, payload.beneficiaryId);
  }
  // Con Pronesoft activo, E31/E32 los numera Pronesoft: no se toca la secuencia local.
  const porPronesoft =
    llevaNcf && ncfType !== "NORMAL" && emisionPronesoftActiva();
  if (llevaNcf && !porPronesoft) await assertFiscalNumeralAvailable(ncfType);

  const { data, error } = await supabaseAdmin.rpc("create_pending_record", {
    p: payload,
  });
  if (error) fallar("crear documento", error);

  // La factura ya existe: un fallo de aquí en adelante no debe lanzar, o el
  // usuario reintenta y la duplica. Se avisa y se asigna después a mano.
  let taxId: string | undefined = data.taxId ?? undefined;
  let aviso: string | undefined;
  try {
    // El RPC no guarda `description`: se persiste aparte.
    const descripcion =
      typeof payload.description === "string" ? payload.description.trim() : "";
    if (descripcion) {
      const { error: errorDescripcion } = await supabaseAdmin
        .from("pending_records")
        .update({ description: descripcion })
        .eq("id", data.id);
      if (errorDescripcion)
        fallar("guardar la descripción de la factura", errorDescripcion);
    }

    // El RNC del cliente no comparte columna con el NCF (tax_id).
    // Con Pronesoft también se guarda el tipo pedido, para poder reintentar.
    const ecfTipo = porPronesoft
      ? ncfType === "TAX_CREDIT_ELECTRONIC"
        ? "31"
        : "32"
      : undefined;
    const archivos = archivosValidos(payload.files);
    // Tasa del documento: solo en dólares, para llevarlo a pesos con la misma cifra siempre.
    const tasa = Number(payload.exchangeRate);
    const exchangeRate =
      payload.currency === "USD" && tasa > 0 ? tasa : undefined;
    if (clientTaxId || ecfTipo || archivos.length > 0 || exchangeRate) {
      const { data: fila } = await supabaseAdmin
        .from("pending_records")
        .select("metadata")
        .eq("id", data.id)
        .maybeSingle();
      const { error: errorRnc } = await supabaseAdmin
        .from("pending_records")
        .update({
          metadata: {
            ...(fila?.metadata ?? {}),
            ...(clientTaxId && { clientTaxId }),
            ...(ecfTipo && { ecfTipo }),
            ...(exchangeRate && { exchangeRate }),
            ...(archivos.length > 0 && { files: archivos }),
          },
        })
        .eq("id", data.id);
      if (errorRnc) fallar("guardar el RNC del cliente", errorRnc);
    }

    if (llevaNcf && !taxId && !porPronesoft) {
      const ncf = await getNextInvoiceNumeral({ type: ncfType });
      const { error: errorNcf } = await supabaseAdmin
        .from("pending_records")
        .update({ tax_id: ncf })
        .eq("id", data.id);
      if (errorNcf) fallar(`guardar el NCF ${ncf} en la factura`, errorNcf);
      taxId = ncf;
    }
  } catch (e) {
    console.error(`Factura ${data.id} creada con pasos pendientes:`, e);
    aviso =
      llevaNcf && !taxId
        ? "La factura se creó sin comprobante; asígnalo desde la factura."
        : "La factura se creó, pero no se pudieron guardar algunos datos (RNC, descripción o adjuntos); revísala.";
  }
  await syncJournalBestEffort();

  // La factura ya existe: si la emisión falla, el administrador reintenta desde ella.
  let ecf: InvoiceResponse["ecf"];
  if (porPronesoft && !taxId) {
    const emision = await emitirEcfDeRegistro(
      data.id,
      ncfType === "TAX_CREDIT_ELECTRONIC" ? "31" : "32",
    );
    ecf = emision.ok ? { encf: emision.encf } : { error: emision.error };
    if (emision.ok) taxId = emision.encf;
  }

  return {
    id: data.id,
    status: data.state,
    number: taxId,
    createdAt: data.createdAt,
    ...(aviso && { aviso }),
    ...(ecf && { ecf }),
  } as InvoiceResponse;
}

/**
 * Da un número (FAC- por defecto, o E31/E32) a una factura de venta emitida sin
 * comprobante. Devuelve el número asignado.
 */
export async function assignFiscalNumeral(
  id: number,
  ncfType: TipoNcf = "NORMAL",
): Promise<string> {
  const rechazar = rechazarNcf;
  if (!TIPOS_NCF.includes(ncfType))
    rechazar(400, "Tipo de comprobante inválido.");
  if (ncfType !== "NORMAL" && emisionPronesoftActiva()) {
    rechazar(
      409,
      "Los E31 y E32 se emiten por Pronesoft: usa la emisión e-CF de la factura.",
    );
  }

  const { data: factura, error } = await supabaseAdmin
    .from("pending_records")
    .select("id, type, is_sell, tax_id, archived_at, beneficiary_id, metadata")
    .eq("id", id)
    .maybeSingle();
  if (error) fallar("leer la factura", error);
  if (!factura) rechazar(404, "La factura no existe.");
  if (factura!.type !== "INVOICE" || !factura!.is_sell) {
    rechazar(400, "Solo las facturas de venta llevan comprobante fiscal.");
  }
  if (factura!.archived_at) rechazar(400, "La factura está anulada.");
  if (factura!.tax_id) {
    rechazar(409, `La factura ya tiene el NCF ${factura!.tax_id}.`);
  }

  if (ncfType === "TAX_CREDIT_ELECTRONIC") {
    await exigirRncParaE31(
      factura!.metadata?.clientTaxId,
      factura!.beneficiary_id,
    );
  }
  const ncf = await getNextInvoiceNumeral({ type: ncfType });
  // `tax_id is null` evita pisar un NCF asignado por otra petición simultánea.
  const { data: filas, error: errorNcf } = await supabaseAdmin
    .from("pending_records")
    .update({ tax_id: ncf, updated_at: new Date().toISOString() })
    .eq("id", id)
    .is("tax_id", null)
    .select("id");
  if (errorNcf) fallar(`guardar el NCF ${ncf} en la factura`, errorNcf);
  if (!filas?.length) {
    rechazar(
      409,
      `El NCF ${ncf} quedó reservado sin usar: la factura recibió otro comprobante al mismo tiempo.`,
    );
  }

  await registrarEvento(id, "invoice:updated", { new: { tax_id: ncf } });
  return ncf;
}

/** Campos de la API -> columnas. Lo que no esté aquí se ignora. */
const COLUMNAS: Record<string, string> = {
  date: "date",
  dueDate: "due_date",
  reference: "reference",
  notes: "notes",
  description: "description",
  beneficiaryId: "beneficiary_id",
  divisionId: "division_id",
  currency: "currency",
  taxId: "tax_id",
  taxInvoiceType: "tax_invoice_type",
  isSell: "is_sell",
  type: "type",
  labels: "labels",
  clientdata: "clientdata",
  metadata: "metadata",
};

/** Archivos de `metadata.files` bien formados; descarta lo que no traiga clave. */
const archivosValidos = (v: unknown): { s3Key: string; fileName: string }[] =>
  (Array.isArray(v) ? v : [])
    .filter((f) => typeof f?.s3Key === "string" && f.s3Key)
    .map((f) => ({
      s3Key: f.s3Key,
      fileName: String(f.fileName ?? "Factura"),
    }));

export async function updatePendingRecord(
  data: Partial<PendingRecord> & { id: number; appendFiles?: unknown },
): Promise<V2GetPendingRecordsResponse> {
  const { id, appendFiles, ...resto } = data as Record<string, unknown> & {
    id: number;
  };
  // `appendFiles` agrega a los adjuntos que ya tiene la factura, nunca los reemplaza.
  const nuevos = archivosValidos(appendFiles);
  if (nuevos.length > 0) {
    const { data: fila } = await supabaseAdmin
      .from("pending_records")
      .select("metadata")
      .eq("id", id)
      .maybeSingle();
    const existentes = archivosValidos(
      (fila?.metadata as { files?: unknown } | null)?.files,
    );
    resto.metadata = {
      ...((resto.metadata as Record<string, unknown> | undefined) ?? {}),
      files: [...existentes, ...nuevos],
    };
  }
  // La metadata se mezcla con la existente: un PATCH no borra clientTaxId ni archivos.
  if (resto.metadata && typeof resto.metadata === "object") {
    const { data: actual } = await supabaseAdmin
      .from("pending_records")
      .select("metadata")
      .eq("id", id)
      .maybeSingle();
    resto.metadata = {
      ...(actual?.metadata ?? {}),
      ...(resto.metadata as Record<string, unknown>),
    };
  }
  const patch: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  for (const [clave, valor] of Object.entries(resto)) {
    const columna = COLUMNAS[clave];
    if (!columna || valor === undefined) continue;
    patch[columna] =
      columna === "is_sell" ? Boolean(valor) : (valor as unknown);
  }

  // El sistema anterior archivaba con metadata.isArchived; aquí es una columna.
  const metadata = resto.metadata as Record<string, unknown> | undefined;
  if (metadata && "isArchived" in metadata) {
    patch.archived_at = metadata.isArchived ? new Date().toISOString() : null;
  }

  const { error } = await supabaseAdmin
    .from("pending_records")
    .update(patch)
    .eq("id", id);
  if (error) fallar("actualizar documento", error);

  await registrarEvento(id, "invoice:updated", { new: patch });
  await syncJournalBestEffort();
  return searchPendingRecords({ ids: [id], includeArchived: "true" });
}

export async function archivePendingRecord(
  id: number,
): Promise<V2GetPendingRecordsResponse> {
  const { error } = await supabaseAdmin
    .from("pending_records")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", id);
  if (error) fallar("archivar documento", error);
  await syncJournalBestEffort();
  return searchPendingRecords({ ids: [id], includeArchived: "true" });
}

export class DocumentoNoEncontradoError extends Error {
  constructor() {
    super("El documento no existe o ya fue eliminado.");
  }
}

export class DocumentoConEcfError extends Error {
  constructor() {
    super(
      "Este documento tiene un e-CF emitido ante la DGII. No se puede eliminar: anúlalo con una nota de crédito.",
    );
  }
}

/** Quita de Storage los adjuntos que ningún otro documento sigue usando. */
async function borrarAdjuntos(id: number, archivos: { s3Key: string }[]) {
  for (const { s3Key } of archivos) {
    try {
      // Una conversión puede haber copiado la metadata: no se borra lo compartido.
      const { count } = await supabaseAdmin
        .from("pending_records")
        .select("id", { count: "exact", head: true })
        .neq("id", id)
        .contains("metadata", { files: [{ s3Key }] });
      if (count) continue;
      await deleteFile(s3Key);
    } catch (e) {
      console.error(`adjunto ${s3Key} no eliminado:`, e);
    }
  }
}

/** Borra el documento con sus líneas, pagos y adjuntos. Un e-CF vivo lo impide. */
export async function deletePendingRecord(
  id: number,
): Promise<V2GetPendingRecordsResponse> {
  const { data: fila, error: errLeer } = await supabaseAdmin
    .from("pending_records")
    .select("id, metadata")
    .eq("id", id)
    .maybeSingle();
  if (errLeer) fallar("leer documento", errLeer);
  if (!fila) throw new DocumentoNoEncontradoError();

  // Sin la tabla (migración sin aplicar) no hay e-CF que proteger.
  const { data: ecfs, error: errEcf } = await supabaseAdmin
    .from("ecf_documents")
    .select("id, error, legal_status")
    .eq("pending_record_id", id);
  if (errEcf && errEcf.code !== "42P01" && errEcf.code !== "PGRST205") {
    fallar("leer e-CF", errEcf);
  }
  const vivo = (ecfs ?? []).some(
    (e) => !e.error && !["REJECTED", "ERROR"].includes(e.legal_status ?? ""),
  );
  if (vivo) throw new DocumentoConEcfError();
  if (ecfs?.length) {
    const { error } = await supabaseAdmin
      .from("ecf_documents")
      .delete()
      .eq("pending_record_id", id);
    if (error) fallar("eliminar e-CF descartados", error);
  }

  const { error } = await supabaseAdmin
    .from("pending_records")
    .delete()
    .eq("id", id);
  if (error) fallar("eliminar documento", error);

  await borrarAdjuntos(
    id,
    archivosValidos((fila.metadata as { files?: unknown } | null)?.files),
  );
  await syncJournalBestEffort();
  return {
    items: [],
    totalItems: 0,
    totalPages: 0,
    page: 1,
    itemsPerPage: 25,
    resume: {},
  } as unknown as V2GetPendingRecordsResponse;
}

// ------------------------------------------------------------------- líneas

export async function createPendingRecordElement(data: {
  pendingRecordId: number;
  description: string;
  quantity: number;
  unit: string;
  price: number;
  variation: number | string;
  comment?: string | null;
}): Promise<V2GetPendingRecordsResponse> {
  const { count } = await supabaseAdmin
    .from("pending_record_elements")
    .select("*", { count: "exact", head: true })
    .eq("pending_record_id", data.pendingRecordId);

  const { error } = await supabaseAdmin.from("pending_record_elements").insert({
    pending_record_id: data.pendingRecordId,
    description: data.description,
    quantity: data.quantity,
    unit: data.unit || "UNIT",
    price: data.price,
    variation: String(data.variation ?? 0),
    price_after_variation: data.price,
    comment: data.comment ?? null,
    position: count ?? 0,
  });
  if (error) fallar("crear línea", error);
  return searchPendingRecords({
    ids: [data.pendingRecordId],
    includeArchived: "true",
  });
}

const COLUMNAS_LINEA: Record<string, string> = {
  description: "description",
  quantity: "quantity",
  unit: "unit",
  price: "price",
  variation: "variation",
  comment: "comment",
  resourceId: "resource_id",
};

export async function updatePendingRecordElement(
  data: Partial<PendingRecordElement> & { id: number },
): Promise<V2GetPendingRecordsResponse> {
  const { id, pendingRecordId, ...resto } = data as Record<string, unknown> & {
    id: number;
    pendingRecordId?: number;
  };
  const patch: Record<string, unknown> = {};
  for (const [clave, valor] of Object.entries(resto)) {
    const columna = COLUMNAS_LINEA[clave];
    if (!columna || valor === undefined) continue;
    patch[columna] = columna === "variation" ? String(valor) : valor;
  }
  if (patch.price !== undefined) patch.price_after_variation = patch.price;

  const { data: fila, error } = await supabaseAdmin
    .from("pending_record_elements")
    .update(patch)
    .eq("id", id)
    .select("pending_record_id")
    .single();
  if (error) fallar("actualizar línea", error);

  return searchPendingRecords({
    ids: [pendingRecordId ?? fila!.pending_record_id],
    includeArchived: "true",
  });
}

export async function deletePendingRecordElement(data: {
  elementId: number;
  pendingRecordId: number;
}): Promise<V2GetPendingRecordsResponse> {
  const { error } = await supabaseAdmin
    .from("pending_record_elements")
    .delete()
    .eq("id", data.elementId);
  if (error) fallar("eliminar línea", error);
  return searchPendingRecords({
    ids: [data.pendingRecordId],
    includeArchived: "true",
  });
}

export async function addPendingRecordElementTaxes(data: {
  pendingRecordElementId: number;
  taxRateId: number;
}) {
  const { error } = await supabaseAdmin
    .from("pending_record_element_taxes")
    .upsert(
      {
        pending_record_element_id: data.pendingRecordElementId,
        tax_rate_id: data.taxRateId,
        is_included_in_price: false,
      },
      { onConflict: "pending_record_element_id,tax_rate_id" },
    );
  if (error) fallar("añadir impuesto a la línea", error);
  return { success: true };
}

export async function removePendingRecordElementTaxes(data: {
  pendingRecordElementId: number;
  taxRateId: number;
}) {
  const { error } = await supabaseAdmin
    .from("pending_record_element_taxes")
    .delete()
    .eq("pending_record_element_id", data.pendingRecordElementId)
    .eq("tax_rate_id", data.taxRateId);
  if (error) fallar("quitar impuesto de la línea", error);
  return { success: true };
}

// -------------------------------------------------------------------- pagos

async function pagarSinSync(data: PayPendingRecordBody) {
  const { error } = await supabaseAdmin.rpc("pay_pending_record", { p: data });
  if (error) fallar("registrar pago", error);
  await registrarEvento(data.pendingRecordId, "invoice:paid", {
    amount: data.amount,
  });
}

export async function payPendingRecord(
  data: PayPendingRecordBody,
): Promise<PayPendingRecordBody> {
  await pagarSinSync(data);
  await syncJournalBestEffort();
  return data;
}

const ESTADOS_NO_PAGABLES = [
  "CANCELLED",
  "CANCELED",
  "VOIDED",
  "DELETED",
  "REJECTED",
  "FAILED",
  "PAID",
];

/**
 * Un pago repartido entre varias facturas del mismo beneficiario, de la más
 * antigua a la más reciente. Los pagos son secuenciales: si uno falla se
 * detiene y se informa qué quedó pagado. Los errores de validación lanzan
 * `ErrorValidacionPago` antes de escribir nada.
 */
export async function payPendingRecordsGroup(
  body: PayGroupBody,
): Promise<PayGroupResult> {
  if (!["CASH", "TRANSFER", "CARD"].includes(body.paymentMethod)) {
    throw new ErrorValidacionPago("Método de pago no válido");
  }
  const ids = [
    ...new Set(
      Array.isArray(body.pendingRecordIds) ? body.pendingRecordIds : [],
    ),
  ];
  if (ids.length < 2) {
    throw new ErrorValidacionPago("Selecciona al menos dos facturas");
  }

  const facturas = await cargarPorIds(ids);
  if (facturas.length !== ids.length) {
    throw new ErrorValidacionPago("Alguna factura no existe");
  }
  if (facturas.some((f) => f.type !== "INVOICE")) {
    throw new ErrorValidacionPago("Solo se pueden pagar facturas");
  }
  if (new Set(facturas.map((f) => f.beneficiaryId)).size > 1) {
    throw new ErrorValidacionPago(
      "Las facturas son de distintos beneficiarios",
    );
  }
  if (new Set(facturas.map((f) => f.isSell)).size > 1) {
    throw new ErrorValidacionPago("No se mezclan ventas y compras");
  }
  if (new Set(facturas.map((f) => f.currency ?? "DOP")).size > 1) {
    throw new ErrorValidacionPago("Las facturas están en monedas distintas");
  }
  if (facturas.some((f) => ESTADOS_NO_PAGABLES.includes(String(f.state)))) {
    throw new ErrorValidacionPago("Hay facturas canceladas o ya pagadas");
  }

  const reparto = repartirPago(
    facturas.map((f) => ({
      id: f.id,
      fecha: String(f.date ?? ""),
      pendiente: f.dueToPay,
    })),
    body.amount,
  ).filter((p) => p.monto > 0);

  const groupPaymentId = crypto.randomUUID();
  const metadata = {
    ...body.metadata,
    groupPaymentId,
    groupInvoiceIds: reparto.map((p) => p.id),
  };
  // En dólares cada pago lleva su equivalente en pesos con la tasa del día.
  const esUsd = facturas[0].currency === "USD";
  const tasaPago = esUsd ? (await getTasaDelDia()).venta : 0;
  const pagadas: PayGroupResult["pagadas"] = [];
  let resultado: PayGroupResult = { ok: true, groupPaymentId, pagadas };

  for (const parte of reparto) {
    try {
      await pagarSinSync({
        pendingRecordId: parte.id,
        paymentMethod: body.paymentMethod,
        accountId: body.accountId ?? 165,
        amount: parte.monto,
        reference: body.reference,
        description: body.description,
        state: "COMPLETED",
        date: body.date,
        metadata,
        ...(esUsd && {
          currency: "USD" as const,
          amountConversion: Math.round(parte.monto * tasaPago * 100) / 100,
        }),
      });
      pagadas.push({ id: parte.id, monto: parte.monto });
    } catch (e) {
      resultado = {
        ok: false,
        groupPaymentId,
        pagadas,
        fallo: {
          id: parte.id,
          mensaje: e instanceof Error ? e.message : String(e),
        },
      };
      break;
    }
  }

  if (pagadas.length) await syncJournalBestEffort();
  return resultado;
}

/** Conversión cotización -> orden -> factura, clonando líneas e impuestos. */
export async function createFromPendingRecord(data: {
  id: number;
  type: "ORDER" | "INVOICE";
}): Promise<InvoiceResponse> {
  const { data: nuevo, error } = await supabaseAdmin.rpc(
    "create_from_pending_record",
    { p_source_id: data.id, p_type: data.type },
  );
  if (error) fallar("convertir documento", error);
  await syncJournalBestEffort();
  return {
    id: nuevo.id,
    status: nuevo.state,
    createdAt: nuevo.createdAt,
  } as InvoiceResponse;
}

// ----------------------------------------------------------------- eventos

async function registrarEvento(
  pendingRecordId: number,
  type: string,
  payload: Record<string, unknown>,
) {
  // La auditoría no debe tumbar la operación que la origina.
  const { error } = await supabaseAdmin
    .from("record_events")
    .insert({ pending_record_id: pendingRecordId, type, payload });
  if (error) console.error(`auditoría (${type}): ${error.message}`);
}

export async function getRecordEvents(pendingRecordId: number) {
  const { data, error } = await supabaseAdmin
    .from("record_events")
    .select("*")
    .eq("pending_record_id", pendingRecordId)
    .order("created_at", { ascending: false });
  if (error) fallar("leer auditoría", error);
  return (data ?? []).map((e: Row) => ({
    id: String(e.id),
    organizationId: "",
    createdAt: e.created_at,
    type: e.type,
    payload: { invoiceId: String(pendingRecordId), ...(e.payload ?? {}) },
    bySystem: e.by_system,
    details: e.details ?? undefined,
  }));
}
