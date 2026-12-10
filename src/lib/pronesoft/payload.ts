/**
 * Arma el cuerpo de `ecf/submit` a partir de una factura de venta de Daka.
 * Función pura: sin red ni base. Pronesoft calcula los totales por su cuenta,
 * así que aquí se calcula el propio y se compara con el de
 * `pending_records_computed`; si difieren, no se emite.
 *
 * Primera versión: solo DOP y solo ITBIS 18 %, 16 %, 0 % o exento.
 */

export type TipoEcf = "31" | "32";

export interface LineaEcf {
  description: string;
  quantity: number;
  /** Precio guardado en la línea (sin ITBIS salvo que `includedInPrice`). */
  price: number;
  variation: number | string | null;
  taxes: { slug: string; rate: number; includedInPrice: boolean }[];
}

export interface EntradaEcf {
  tipo: TipoEcf;
  moneda: string;
  esVenta: boolean;
  /** YYYY-MM-DD en America/Santo_Domingo. */
  fecha: string;
  compradorNombre: string;
  compradorTaxId: string | null;
  /** `metadata.clientTaxId`: tiene prioridad sobre el de la ficha. */
  clientTaxId: string | null;
  lineas: LineaEcf[];
  /** `amount` de `pending_records_computed`. */
  totalEsperado: number;
}

export type ResultadoPayload =
  | { ok: true; payload: Record<string, unknown>; total: number }
  | { ok: false; error: string };

/** Desde este monto la DGII exige identificar al comprador en un E32. */
const TOPE_CONSUMO_SIN_COMPRADOR = 250_000;
const TOLERANCIA_TOTAL = 0.01;

const redondear = (n: number) => Math.round(n * 100) / 100;
const casi = (a: number, b: number) => Math.abs(a - b) < 1e-9;

/** `billingIndicator`: 1 ITBIS 18 %, 2 ITBIS 16 %, 3 tasa 0 %, 4 exento. */
function indicador(l: LineaEcf): { codigo: "1" | "2" | "3" | "4"; tasa: number } | string {
  if (!l.taxes.length) return { codigo: "4", tasa: 0 };
  if (l.taxes.length > 1 || l.taxes[0].slug.toUpperCase() !== "ITBIS") {
    return `La línea "${l.description}" lleva impuestos distintos del ITBIS (ISC, CDT u otros): aún no se pueden emitir como e-CF.`;
  }
  const { rate } = l.taxes[0];
  if (casi(rate, 0.18)) return { codigo: "1", tasa: rate };
  if (casi(rate, 0.16)) return { codigo: "2", tasa: rate };
  if (casi(rate, 0)) return { codigo: "3", tasa: 0 };
  return `La línea "${l.description}" tiene un ITBIS de ${rate * 100} %: solo se admite 18 %, 16 % o 0 %.`;
}

const sinDescuento = (v: number | string | null) =>
  v === null || v === "" || Number(String(v).replace("%", "")) === 0;

export function armarEcf(e: EntradaEcf): ResultadoPayload {
  if (!e.esVenta) return { ok: false, error: "Solo las facturas de venta se emiten como e-CF." };
  if (e.moneda !== "DOP") {
    return { ok: false, error: `Solo se emiten e-CF en pesos (DOP); esta factura está en ${e.moneda}.` };
  }
  if (!e.lineas.length) return { ok: false, error: "La factura no tiene líneas." };

  const items: Record<string, unknown>[] = [];
  const codigos = new Set<string>();
  let total = 0;
  for (const l of e.lineas) {
    const descripcion = l.description.trim();
    if (!descripcion) return { ok: false, error: "Hay una línea sin descripción." };
    if (!(l.quantity > 0) || !(l.price >= 0)) {
      return { ok: false, error: `La línea "${descripcion}" tiene cantidad o precio inválidos.` };
    }
    if (!sinDescuento(l.variation)) {
      return { ok: false, error: `La línea "${descripcion}" tiene descuento o recargo: aún no se puede emitir como e-CF.` };
    }
    const ind = indicador(l);
    if (typeof ind === "string") return { ok: false, error: ind };
    codigos.add(ind.codigo);

    // Con taxedAmountIndicator "1" Pronesoft toma el precio como ya con ITBIS.
    const incluido = l.taxes[0]?.includedInPrice ?? false;
    const unitPrice = redondear(incluido ? l.price : l.price * (1 + ind.tasa));
    const amount = redondear(l.quantity * unitPrice);
    total += amount;
    items.push({
      name: descripcion.slice(0, 80),
      quantity: l.quantity,
      unitPrice: unitPrice.toFixed(2),
      amount: amount.toFixed(2),
      unitOfMeasure: 1,
      type: "2",
      billingIndicator: ind.codigo,
    });
  }
  total = redondear(total);

  const todasGravadas = [...codigos].every((c) => c === "1" || c === "2");
  if (!todasGravadas && (codigos.has("1") || codigos.has("2"))) {
    return { ok: false, error: "No se pueden mezclar líneas gravadas con líneas exentas o de tasa 0 % en un mismo e-CF." };
  }

  // El 1e-9 absorbe el ruido de coma flotante: 118.01 - 118 no debe pasar de 0.01.
  if (Math.abs(total - e.totalEsperado) > TOLERANCIA_TOTAL + 1e-9) {
    return {
      ok: false,
      error: `El total del e-CF (${total.toFixed(2)}) no coincide con el de la factura (${e.totalEsperado.toFixed(2)}). No se emitió.`,
    };
  }

  const doc = (e.clientTaxId?.trim() || e.compradorTaxId || "").replace(/\D/g, "");
  const conDocumento = doc.length === 9 || doc.length === 11;
  const nombre = e.compradorNombre.trim();
  let buyer: Record<string, string>;
  if (e.tipo === "31") {
    if (!conDocumento) {
      return { ok: false, error: "El E31 (crédito fiscal electrónico) exige el RNC (9 dígitos) o la cédula (11) del cliente." };
    }
    buyer = { taxId: doc, name: nombre };
  } else if (conDocumento) {
    buyer = { taxId: doc, name: nombre };
  } else if (total >= TOPE_CONSUMO_SIN_COMPRADOR) {
    return { ok: false, error: "Una factura de consumo de RD$250,000 o más requiere RNC o cédula del comprador." };
  } else {
    buyer = { name: "CONSUMIDOR FINAL" };
  }
  if (!buyer.name) return { ok: false, error: "El cliente no tiene nombre." };

  return {
    ok: true,
    total,
    payload: {
      invoiceType: e.tipo,
      issueDate: e.fecha,
      // Crédito: la factura nace sin cobrar; los pagos se registran aparte.
      paymentType: "2",
      incomeType: "01",
      ...(todasGravadas ? { taxedAmountIndicator: "1" } : {}),
      paymentForms: [{ method: "4", amount: total }],
      buyer,
      items,
    },
  };
}

/** Fecha de hoy o de `fecha` en Santo Domingo, como la compara la DGII. */
export function fechaEmision(fecha: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Santo_Domingo",
  }).format(fecha);
}
