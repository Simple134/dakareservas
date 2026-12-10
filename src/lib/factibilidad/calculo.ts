/**
 * Análisis de factibilidad de un proyecto. Puro: todo en pesos y neto de
 * impuestos; el servidor arma la entrada y la interfaz solo presenta el resultado.
 */

export type FuenteIngreso = "locales" | "presupuesto" | "facturas" | "ninguna";

export interface InventarioFactibilidad {
  total: number;
  vendidos: number;
  reservados: number;
  disponibles: number;
  bloqueados: number;
  valorVendido: number;
  valorReservado: number;
  valorDisponible: number;
}

export interface EntradaFactibilidad {
  /** Locales: costo = presupuesto. Obra: el presupuesto es el precio al cliente y el costo es lo gastado. */
  modelo: "locales" | "obra";
  ingresoProyectado: number;
  fuenteIngreso: FuenteIngreso;
  /** Locales vendidos más ventas facturadas netas. */
  vendido: number;
  cobrado: number;
  /** Ventas facturadas vigentes, netas de impuestos. */
  facturadoNeto: number;
  costoPresupuestado: number | null;
  gastado: number;
  inventario: InventarioFactibilidad | null;
}

export type EstadoFactibilidad = "viable" | "ajustado" | "riesgo" | "sin-datos";

// Umbrales confirmados por Daka (2026-12-10): margen >= viable es "viable",
// >= ajustado es "ajustado" y por debajo es "riesgo".
export const UMBRALES_MARGEN = { viable: 0.2, ajustado: 0.1 } as const;

export interface ResultadoFactibilidad {
  gananciaProyectada: number | null;
  margenProyectado: number | null;
  roiProyectado: number | null;
  /** Fracción del inventario que hay que vender para cubrir el costo. */
  puntoEquilibrio: number | null;
  avanceVentas: number | null;
  avanceCobro: number | null;
  /** Obras: facturado / ingreso del contrato. */
  avanceFacturacion: number | null;
  ejecucionPresupuesto: number | null;
  costoRestante: number | null;
  gananciaEstimadaCierre: number | null;
  flujoCaja: number;
  estado: EstadoFactibilidad;
  motivos: string[];
}

export function clasificarFactibilidad(r: {
  margenProyectado: number | null;
}): EstadoFactibilidad {
  const m = r.margenProyectado;
  if (m === null) return "sin-datos";
  if (m >= UMBRALES_MARGEN.viable) return "viable";
  if (m >= UMBRALES_MARGEN.ajustado) return "ajustado";
  return "riesgo";
}

/** Cociente; `null` si falta el denominador o el resultado no es finito. */
const razon = (num: number | null, den: number | null): number | null => {
  if (num === null || den === null || !(den > 0)) return null;
  const v = num / den;
  return Number.isFinite(v) ? v : null;
};

export function calcularFactibilidad(
  e: EntradaFactibilidad,
): ResultadoFactibilidad {
  const obra = e.modelo === "obra";
  const costo = e.costoPresupuestado;
  // En obra el costo es lo gastado; en locales, el presupuesto.
  const costoBase = obra ? e.gastado : costo;
  const ganancia = costoBase === null ? null : e.ingresoProyectado - costoBase;
  const margen = razon(ganancia, e.ingresoProyectado);

  const motivos: string[] = [];
  if (obra) {
    if (e.fuenteIngreso === "ninguna")
      motivos.push("Sin presupuesto del contrato ni ventas facturadas");
    if (e.gastado > 0)
      motivos.push(
        "El costo es lo gastado a la fecha; si faltan compras por registrar, el margen sale más alto de lo real",
      );
    else motivos.push("Sin gastos registrados");
  } else {
    if (costo === null) motivos.push("Sin presupuesto cargado");
    if (e.fuenteIngreso === "ninguna")
      motivos.push("Sin locales ni ventas facturadas");
    if (costo !== null && e.gastado > costo)
      motivos.push("El gasto superó el presupuesto");
  }

  // Lo cobrado en locales incluye señas de reservados: entran al denominador.
  const baseCobro = obra
    ? e.vendido
    : e.vendido + (e.inventario?.valorReservado ?? 0);

  return {
    gananciaProyectada: ganancia,
    margenProyectado: margen,
    roiProyectado: razon(ganancia, costoBase),
    puntoEquilibrio: obra ? null : razon(costo, e.ingresoProyectado),
    avanceVentas: razon(e.vendido, e.ingresoProyectado),
    avanceCobro: razon(e.cobrado, baseCobro),
    avanceFacturacion: obra
      ? razon(e.facturadoNeto, e.ingresoProyectado)
      : null,
    ejecucionPresupuesto: obra ? null : razon(e.gastado, costo),
    costoRestante:
      obra || costo === null ? null : Math.max(0, costo - e.gastado),
    gananciaEstimadaCierre: obra
      ? ganancia
      : costo === null
        ? null
        : e.ingresoProyectado - Math.max(costo, e.gastado),
    flujoCaja: e.cobrado - e.gastado,
    // Una obra sin gastos no tiene costo real: el margen no dice nada.
    estado:
      obra && e.gastado <= 0
        ? "sin-datos"
        : clasificarFactibilidad({ margenProyectado: margen }),
    motivos,
  };
}

export interface ProyectoFactibilidad {
  id: number;
  nombre: string;
  tipo: "locales" | "obra";
  cliente?: string;
  status?: string;
  entrada: EntradaFactibilidad;
  resultado: ResultadoFactibilidad;
}

export interface CarteraFactibilidad {
  ingreso: number;
  costo: number;
  ganancia: number;
  /** Ganancia total sobre ingreso total; `null` sin ingresos. */
  margen: number | null;
  vendido: number;
  cobrado: number;
  gastado: number;
}

export interface RespuestaFactibilidad {
  /** Pesos por dólar usados para convertir todo. */
  tasa: { venta: number; fecha: string; fuente: "bcrd" | "fija" };
  generado: string;
  proyectos: ProyectoFactibilidad[];
  cartera: CarteraFactibilidad;
}

export function carteraDe(
  proyectos: ProyectoFactibilidad[],
): CarteraFactibilidad {
  const suma = (f: (p: ProyectoFactibilidad) => number) =>
    proyectos.reduce((s, p) => s + f(p), 0);
  const ingreso = suma((p) => p.entrada.ingresoProyectado);
  // Entran a ganancia y margen los locales con presupuesto y las obras con ingreso y gastos; el ingreso de todas suma.
  const incluidos = proyectos.filter(
    (p) =>
      p.resultado.gananciaProyectada !== null &&
      (p.entrada.modelo === "locales" ||
        (p.entrada.ingresoProyectado > 0 && p.entrada.gastado > 0)),
  );
  const ganancia = incluidos.reduce(
    (s, p) => s + (p.resultado.gananciaProyectada ?? 0),
    0,
  );
  const ingresoConCosto = incluidos.reduce(
    (s, p) => s + p.entrada.ingresoProyectado,
    0,
  );
  return {
    ingreso,
    costo: suma((p) =>
      p.entrada.modelo === "obra"
        ? p.entrada.gastado
        : (p.entrada.costoPresupuestado ?? 0),
    ),
    ganancia,
    margen: ingresoConCosto > 0 ? ganancia / ingresoConCosto : null,
    vendido: suma((p) => p.entrada.vendido),
    cobrado: suma((p) => p.entrada.cobrado),
    gastado: suma((p) => p.entrada.gastado),
  };
}
