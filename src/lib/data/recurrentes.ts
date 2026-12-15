/**
 * Pagos recurrentes a proveedores (tablas `recurring_payables` y
 * `recurring_payable_runs`, migración 20261210). Solo servidor. Sin la
 * migración lanzan `ModuloNoInstaladoError`.
 */
import { supabaseAdmin } from "@/src/lib/supabase/admin";
import {
  ContabilidadError,
  ModuloNoInstaladoError,
} from "@/src/lib/data/accounting";
import {
  addPendingRecordElementTaxes,
  createPendingRecord,
} from "@/src/lib/data/records";
import { hoyRD, type Frecuencia } from "@/src/lib/locales/atraso";
import {
  FRECUENCIAS,
  loteDeVencimientos,
  primerVencimientoDesde,
  type PagoRecurrente,
} from "@/src/lib/pagos/recurrencia";

const NO_INSTALADO = new Set(["42P01", "PGRST205"]);
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

const fechaValida = (f: unknown): f is string =>
  typeof f === "string" &&
  FECHA.test(f) &&
  new Date(`${f}T00:00:00Z`).toISOString().slice(0, 10) === f;

const fallar = (error: { message: string; code?: string }): never => {
  if (NO_INSTALADO.has(error.code ?? "")) throw new ModuloNoInstaladoError();
  throw new Error(error.message);
};

// Las tablas son nuevas y no están en los tipos generados.
const tabla = (nombre: "recurring_payables" | "recurring_payable_runs") =>
  supabaseAdmin.from(nombre as never);

const mapa = (r: Record<string, unknown>): PagoRecurrente => ({
  ...(r as unknown as PagoRecurrente),
  beneficiary_id: Number(r.beneficiary_id),
  division_id: Number(r.division_id),
  tax_rate_id: r.tax_rate_id == null ? null : Number(r.tax_rate_id),
  amount: Number(r.amount),
});

export interface PagoRecurrenteInput {
  beneficiary_id: number;
  division_id: number;
  description: string;
  amount: number;
  currency: "USD" | "DOP";
  tax_rate_id?: number | null;
  frequency: Frecuencia;
  start_date: string;
  end_date?: string | null;
  notes?: string | null;
}

const entero = (v: unknown) => Number.isInteger(Number(v)) && Number(v) > 0;

function validar(input: Partial<PagoRecurrenteInput>): PagoRecurrenteInput {
  const err = (m: string) => new ContabilidadError(m, 400);
  if (!entero(input.beneficiary_id)) throw err("Elige un proveedor");
  if (!entero(input.division_id)) throw err("Elige un proyecto");
  const descripcion = String(input.description ?? "").trim();
  if (!descripcion) throw err("Escribe el concepto del pago");
  if (!(Number(input.amount) > 0))
    throw err("El monto debe ser mayor que cero");
  if (input.currency !== "USD" && input.currency !== "DOP")
    throw err("La moneda debe ser USD o DOP");
  if (!FRECUENCIAS.includes(input.frequency as Frecuencia))
    throw err("Frecuencia no válida");
  if (!fechaValida(input.start_date))
    throw err("La fecha de inicio debe tener formato AAAA-MM-DD");
  const fin = input.end_date || null;
  if (fin !== null && !fechaValida(fin))
    throw err("La fecha final debe tener formato AAAA-MM-DD");
  if (fin !== null && fin < input.start_date)
    throw err("La fecha final no puede ser anterior a la inicial");
  if (input.tax_rate_id != null && !entero(input.tax_rate_id))
    throw err("Impuesto no válido");
  return {
    beneficiary_id: Number(input.beneficiary_id),
    division_id: Number(input.division_id),
    description: descripcion.slice(0, 200),
    amount: Math.round(Number(input.amount) * 100) / 100,
    currency: input.currency,
    tax_rate_id: input.tax_rate_id == null ? null : Number(input.tax_rate_id),
    frequency: input.frequency as Frecuencia,
    start_date: input.start_date,
    end_date: fin,
    notes: input.notes ? String(input.notes) : null,
  };
}

export interface FacturaDePlan {
  id: number;
  fecha: string;
  monto: number;
  saldo: number;
}

export interface PagoRecurrenteConFacturas extends PagoRecurrente {
  /** Facturas vigentes del plan (sin anuladas), por fecha de vencimiento. */
  facturas: FacturaDePlan[];
  /** Suma de los saldos por pagar de esas facturas. */
  pendiente: number;
}

async function listarPlanes(): Promise<PagoRecurrente[]> {
  const { data, error } = await tabla("recurring_payables")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) fallar(error);
  return ((data ?? []) as Record<string, unknown>[]).map(mapa);
}

/** Planes con sus facturas y el saldo pendiente: tres consultas, sin N+1. */
export async function listarRecurrentes(): Promise<
  PagoRecurrenteConFacturas[]
> {
  const planes = await listarPlanes();
  if (!planes.length) return [];

  const { data: corridas, error } = await tabla("recurring_payable_runs")
    .select("recurring_id, due_date, pending_record_id")
    .not("pending_record_id", "is", null);
  if (error) fallar(error);
  const filas = (corridas ?? []) as unknown as {
    recurring_id: string;
    due_date: string;
    pending_record_id: number;
  }[];

  const ids = [...new Set(filas.map((c) => Number(c.pending_record_id)))];
  const saldos = new Map<number, { monto: number; saldo: number }>();
  if (ids.length) {
    const [calc, vigentes] = await Promise.all([
      supabaseAdmin
        .from("pending_records_computed")
        .select("id,amount,due_to_pay")
        .in("id", ids),
      supabaseAdmin
        .from("pending_records")
        .select("id")
        .in("id", ids)
        .is("archived_at", null),
    ]);
    if (calc.error) fallar(calc.error);
    if (vigentes.error) fallar(vigentes.error);
    const activas = new Set((vigentes.data ?? []).map((r) => Number(r.id)));
    for (const r of (calc.data ?? []) as unknown as Record<string, unknown>[]) {
      const id = Number(r.id);
      if (activas.has(id))
        saldos.set(id, {
          monto: Number(r.amount),
          saldo: Number(r.due_to_pay),
        });
    }
  }

  return planes.map((plan) => {
    const facturas = filas
      .filter(
        (c) =>
          c.recurring_id === plan.id && saldos.has(Number(c.pending_record_id)),
      )
      .map((c) => ({
        id: Number(c.pending_record_id),
        fecha: c.due_date,
        ...saldos.get(Number(c.pending_record_id))!,
      }))
      .sort((x, y) => x.fecha.localeCompare(y.fecha));
    const pendiente = facturas.reduce(
      (t, f) => (f.saldo > 0.005 ? t + f.saldo : t),
      0,
    );
    return { ...plan, facturas, pendiente };
  });
}

/**
 * Crea el plan y factura ya los vencimientos ≤ hoy. La generación es best-effort:
 * si falla, el plan queda creado y el error viaja en `generacion.errores`.
 */
export async function crearRecurrente(input: Partial<PagoRecurrenteInput>) {
  const plan = validar(input);
  const { data, error } = await tabla("recurring_payables")
    .insert({
      ...plan,
      next_due: plan.start_date,
      active: true,
    } as never)
    .select("*")
    .single();
  if (error) fallar(error);
  const creado = mapa(data as unknown as Record<string, unknown>);

  const generacion: ResultadoGeneracion = {
    planes: 1,
    generadas: 0,
    detalle: [],
    errores: [],
  };
  try {
    await generarDePlan(creado, hoyRD(), false, generacion);
  } catch (e) {
    generacion.errores.push({
      id: creado.id,
      error: e instanceof Error ? e.message : "Error desconocido",
    });
  }

  const { data: actual } = await tabla("recurring_payables")
    .select("*")
    .eq("id", creado.id)
    .maybeSingle();
  return {
    plan: actual ? mapa(actual as unknown as Record<string, unknown>) : creado,
    generacion,
  };
}

/**
 * Edita o pausa/reanuda. Cambiar el calendario o reanudar recoloca `next_due`
 * en la primera fecha desde hoy: reanudar no factura de golpe lo que pasó
 * mientras estuvo en pausa.
 */
export async function actualizarRecurrente(
  id: string,
  cambios: Partial<PagoRecurrenteInput> & { active?: boolean },
) {
  const { data: actual, error: errorLectura } = await tabla(
    "recurring_payables",
  )
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (errorLectura) fallar(errorLectura);
  if (!actual)
    throw new ContabilidadError("Pago recurrente no encontrado", 404);
  const previo = mapa(actual as unknown as Record<string, unknown>);

  const { active, ...campos } = cambios;
  const completo = validar({ ...previo, ...campos });
  const calendarioCambia =
    completo.frequency !== previo.frequency ||
    completo.start_date !== previo.start_date ||
    completo.end_date !== previo.end_date;
  const reanuda = active === true && !previo.active;

  const parche: Record<string, unknown> = {
    ...completo,
    updated_at: new Date().toISOString(),
  };
  if (typeof active === "boolean") parche.active = active;
  if (calendarioCambia || reanuda)
    parche.next_due = primerVencimientoDesde(
      { ...completo, end_date: completo.end_date ?? null },
      hoyRD(),
    );

  const { data, error } = await tabla("recurring_payables")
    .update(parche as never)
    .eq("id", id)
    .select("*")
    .single();
  if (error) fallar(error);
  return mapa(data as unknown as Record<string, unknown>);
}

/** Borra el plan y sus corridas; las facturas ya generadas se quedan. */
export async function eliminarRecurrente(id: string): Promise<void> {
  const { error } = await tabla("recurring_payables").delete().eq("id", id);
  if (error) fallar(error);
}

export interface ResultadoGeneracion {
  planes: number;
  generadas: number;
  detalle: {
    id: string;
    descripcion: string;
    fecha: string;
    facturaId?: number;
  }[];
  errores: { id: string; fecha?: string; error: string }[];
}

/**
 * Crea una factura de compra por cada vencimiento ≤ hoy sin corrida previa.
 * Con `dryRun` solo lista lo que haría: no escribe nada, ni siquiera la reserva.
 */
export async function generarPendientes(
  hoy: string,
  dryRun = false,
): Promise<ResultadoGeneracion> {
  const resultado: ResultadoGeneracion = {
    planes: 0,
    generadas: 0,
    detalle: [],
    errores: [],
  };
  const planes = (await listarPlanes()).filter((p) => p.active);
  resultado.planes = planes.length;

  for (const plan of planes) await generarDePlan(plan, hoy, dryRun, resultado);
  return resultado;
}

/**
 * Factura los vencimientos ≤ hoy de un plan y avanza su `next_due`. Los errores
 * de crear la factura se acumulan en `resultado`; los de la reserva se lanzan.
 */
export async function generarDePlan(
  plan: PagoRecurrente,
  hoy: string,
  dryRun: boolean,
  resultado: ResultadoGeneracion,
): Promise<void> {
  const { data: corridas, error } = await tabla("recurring_payable_runs")
    .select("due_date")
    .eq("recurring_id", plan.id);
  if (error) fallar(error);
  const hechas = ((corridas ?? []) as unknown as { due_date: string }[]).map(
    (c) => c.due_date,
  );
  const lote = loteDeVencimientos(plan, hoy, hechas);
  if (lote.siguiente === undefined) return;

  let siguiente = lote.siguiente;
  let fallo = false;
  for (const fecha of lote.fechas) {
    if (dryRun) {
      resultado.detalle.push({
        id: plan.id,
        descripcion: plan.description,
        fecha,
      });
      continue;
    }
    // La reserva va primero: si dos corridas coinciden, la segunda choca con
    // la clave única y no duplica la factura.
    const { error: errorReserva } = await tabla(
      "recurring_payable_runs",
    ).insert({ recurring_id: plan.id, due_date: fecha } as never);
    if (errorReserva) {
      if (errorReserva.code === "23505") continue;
      fallar(errorReserva);
    }
    try {
      const facturaId = await crearFactura(plan, fecha);
      await tabla("recurring_payable_runs")
        .update({ pending_record_id: facturaId } as never)
        .eq("recurring_id", plan.id)
        .eq("due_date", fecha);
      resultado.generadas++;
      resultado.detalle.push({
        id: plan.id,
        descripcion: plan.description,
        fecha,
        facturaId,
      });
    } catch (e) {
      await tabla("recurring_payable_runs")
        .delete()
        .eq("recurring_id", plan.id)
        .eq("due_date", fecha);
      resultado.errores.push({
        id: plan.id,
        fecha,
        error: e instanceof Error ? e.message : "Error desconocido",
      });
      // Se conserva el orden: la fecha fallida se reintenta mañana.
      siguiente = fecha;
      fallo = true;
      break;
    }
  }
  if (dryRun) return;
  const { error: errorAvance } = await tabla("recurring_payables")
    .update({
      next_due: siguiente,
      updated_at: new Date().toISOString(),
    } as never)
    .eq("id", plan.id);
  if (errorAvance && !fallo) fallar(errorAvance);
}

async function crearFactura(plan: PagoRecurrente, fecha: string) {
  const dia = `${fecha}T00:00:00.000Z`;
  const creada = await createPendingRecord({
    type: "INVOICE",
    isSell: false,
    divisionId: plan.division_id,
    beneficiaryId: plan.beneficiary_id,
    currency: plan.currency,
    isInstantDelivery: false,
    date: dia,
    dueDate: dia,
    description: plan.description,
    notes: plan.notes ?? undefined,
    elements: [
      {
        description: plan.description,
        comment: plan.description,
        quantity: 1,
        price: plan.amount,
        unit: "UND",
        variation: 0,
        taxes: plan.tax_rate_id ? [{ taxRateId: plan.tax_rate_id }] : [],
      },
    ],
  } as unknown as Parameters<typeof createPendingRecord>[0]);
  const facturaId = Number(creada.id);

  // CreateInvoice también añade el impuesto por separado tras crear la factura.
  if (plan.tax_rate_id) {
    const { data: lineas } = await supabaseAdmin
      .from("pending_record_elements")
      .select("id")
      .eq("pending_record_id", facturaId);
    for (const l of lineas ?? [])
      await addPendingRecordElementTaxes({
        pendingRecordElementId: l.id,
        taxRateId: plan.tax_rate_id,
      });
  }
  return facturaId;
}
