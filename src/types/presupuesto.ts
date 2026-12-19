/** Presupuesto por partidas de un proyecto (`divisions.metadata.presupuesto`). */

export interface Partida {
  id: string;
  codigo: string;
  descripcion: string;
  cantidad: number;
  unidad: string;
  precioUnitario: number;
  /** Importe tomado del archivo cuando no coincide con cantidad × precio; se borra al editar la partida. */
  importeFijo?: number;
}

export interface ZonaPresupuesto {
  id: string;
  nombre: string;
  partidas: Partida[];
}

export interface CostoIndirecto {
  id: string;
  nombre: string;
  /** 10 significa 10 %. */
  porcentaje: number;
  /** "directos", "fijo" (monto fijo, no depende de nada) o el id de un costo indirecto anterior en la lista. */
  base: string;
  /** Importe en la moneda del presupuesto; solo se usa cuando base === "fijo". */
  montoFijo?: number;
}

export interface Presupuesto {
  version: 1;
  zonas: ZonaPresupuesto[];
  indirectos: CostoIndirecto[];
  moneda: "DOP" | "USD";
  archivo?: string;
  /** Códigos de partidas borradas que tenían facturas; no se reutilizan, para que esas facturas no caigan en otra partida. */
  codigosRetirados?: string[];
}

/** Importes derivados; nunca se guardan, siempre salen de `calcularPresupuesto`. */
export interface PresupuestoCalculado {
  /** Importe por id de partida. */
  partidas: Record<string, number>;
  /** Subtotal por id de zona. */
  zonas: Record<string, number>;
  /** Importe por id de costo indirecto. */
  indirectos: Record<string, number>;
  directos: number;
  totalIndirectos: number;
  total: number;
}

export interface CategoriaPresupuesto {
  id: string;
  name: string;
  amount: number;
  percentage: number;
}
