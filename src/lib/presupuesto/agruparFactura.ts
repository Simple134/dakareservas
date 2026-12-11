import { resolverPartida } from "@/src/lib/presupuesto/avance";
import {
  categoriasDesdePresupuesto,
  PREFIJO_CATEGORIA,
  redondeo2,
} from "@/src/lib/presupuesto/calculo";
import type {
  CostoIndirecto,
  Partida,
  Presupuesto,
} from "@/src/types/presupuesto";

/** Lo mínimo que se pide a una línea de factura para agruparla. */
interface LineaFactura {
  quantity?: number;
  price?: number;
  comment?: string | null;
}

export interface LineaAgrupada<T> {
  elemento: T;
  /** Cantidad × precio, sin ITBIS. */
  importe: number;
  partida?: Partida;
  indirecto?: CostoIndirecto;
}

export interface ZonaAgrupada<T> {
  id: string;
  nombre: string;
  lineas: LineaAgrupada<T>[];
  subtotal: number;
}

export interface FacturaAgrupada<T> {
  /** Zonas del presupuesto, en su orden, solo las que tienen líneas. */
  zonas: ZonaAgrupada<T>[];
  /** Líneas cuyo comentario no resuelve a ninguna partida ni indirecto. */
  otros: LineaAgrupada<T>[];
  subtotalOtros: number;
  /** Zonas + otros. */
  subtotalDirectos: number;
  indirectos: LineaAgrupada<T>[];
  subtotalIndirectos: number;
  /** Líneas ligadas a una partida; con 0 no vale la pena agrupar. */
  conPartida: number;
}

const importeDe = (e: LineaFactura) =>
  redondeo2((Number(e.quantity) || 0) * (Number(e.price) || 0));

const suma = (ls: { importe: number }[]) =>
  redondeo2(ls.reduce((a, l) => a + l.importe, 0));

/** Reparte las líneas de una factura por zona del presupuesto, para imprimirla como él. */
export function agruparFactura<T extends LineaFactura>(
  elementos: T[],
  presupuesto: Presupuesto,
): FacturaAgrupada<T> {
  const categorias = categoriasDesdePresupuesto(presupuesto);
  const prefijoInd = `${PREFIJO_CATEGORIA}ind-`;

  const partidas = new Map<
    string,
    { zona: number; orden: number; p: Partida }
  >();
  presupuesto.zonas.forEach((z, zona) =>
    z.partidas.forEach((p, orden) => partidas.set(p.id, { zona, orden, p })),
  );
  const indirectos = new Map(presupuesto.indirectos.map((i) => [i.id, i]));

  const porZona = presupuesto.zonas.map(
    () => [] as (LineaAgrupada<T> & { orden: number })[],
  );
  const otros: LineaAgrupada<T>[] = [];
  const lineasInd: LineaAgrupada<T>[] = [];
  let conPartida = 0;

  for (const elemento of elementos) {
    const base = { elemento, importe: importeDe(elemento) };
    const id = resolverPartida(elemento.comment, categorias);
    const ind = id?.startsWith(prefijoInd)
      ? indirectos.get(id.slice(prefijoInd.length))
      : undefined;
    const ubic =
      id && !ind ? partidas.get(id.slice(PREFIJO_CATEGORIA.length)) : undefined;
    if (ind) lineasInd.push({ ...base, indirecto: ind });
    else if (ubic) {
      conPartida++;
      porZona[ubic.zona].push({ ...base, partida: ubic.p, orden: ubic.orden });
    } else otros.push(base);
  }

  const zonas = presupuesto.zonas
    .map((z, i) => {
      // sort es estable: dentro de una partida se conserva el orden de la factura.
      const lineas = porZona[i].sort((a, b) => a.orden - b.orden);
      return { id: z.id, nombre: z.nombre, lineas, subtotal: suma(lineas) };
    })
    .filter((z) => z.lineas.length > 0);

  const subtotalOtros = suma(otros);
  return {
    zonas,
    otros,
    subtotalOtros,
    subtotalDirectos: redondeo2(
      zonas.reduce((a, z) => a + z.subtotal, 0) + subtotalOtros,
    ),
    indirectos: lineasInd,
    subtotalIndirectos: suma(lineasInd),
    conPartida,
  };
}
