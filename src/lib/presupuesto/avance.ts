import { aPesos } from "@/src/lib/locales/moneda";
import { PREFIJO_CATEGORIA, redondeo2 } from "@/src/lib/presupuesto/calculo";
import type { InvoiceItem } from "@/src/types/erp";
import type {
  CategoriaPresupuesto,
  Presupuesto,
  PresupuestoCalculado,
} from "@/src/types/presupuesto";

export interface AvancePartida {
  facturado: number;
  /** Suma de cantidades de las líneas de venta imputadas a la partida. */
  cantidadFacturada: number;
  cobrado: number;
  gastado: number;
}

export interface Avance {
  porCategoria: Record<string, AvancePartida>;
  /** Solo líneas ligadas a una partida, para que cuadre con la suma de las filas. */
  totales: { facturado: number; cobrado: number; gastado: number };
  /** Líneas cuyo comentario no corresponde a ninguna partida. */
  sinPartida: { facturado: number; cobrado: number; gastado: number };
}

const ESTADOS_EXCLUIDOS = new Set([
  "ARCHIVED",
  "CANCELED",
  "CANCELLED",
  "VOIDED",
  "DELETED",
]);

/** Sin tildes, en minúsculas, espacios colapsados y sin el sufijo " (2)" de nombres repetidos. */
const limpiar = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/ \(\d+\)$/, "")
    .trim();

const SEPARADOR = / ·(?: |$)/;

/**
 * Id de la categoría a la que apunta el comentario de una línea, o null.
 * Orden: nombre exacto, código ("P17 · …" o "P17"), descripción sin código y
 * nombre de costo indirecto. Un código o descripción que sirve a varias
 * partidas no resuelve a ninguna.
 */
export function resolverPartida(
  comentario: string | null | undefined,
  categorias: CategoriaPresupuesto[],
): string | null {
  const texto = (comentario ?? "").replace(/\s+/g, " ").trim();
  if (!texto) return null;

  const exacta = categorias.find((c) => c.name === texto);
  if (exacta) return exacta.id;

  const unica = (coinciden: CategoriaPresupuesto[]) =>
    coinciden.length === 1 ? coinciden[0].id : null;

  const codigo = /^(P\d+)\b/i.exec(texto)?.[1].toUpperCase();
  if (codigo) {
    const porCodigo = categorias.filter(
      (c) =>
        SEPARADOR.test(c.name) &&
        c.name.split(SEPARADOR)[0].trim().toUpperCase() === codigo,
    );
    if (porCodigo.length) return unica(porCodigo);
  }

  const buscado = limpiar(texto);
  const porDescripcion = categorias.filter((c) => {
    const [, ...resto] = c.name.split(SEPARADOR);
    return limpiar(resto.length ? resto.join(" · ") : c.name) === buscado;
  });
  return unica(porDescripcion);
}

/**
 * Importe de una línea antes de impuestos: cantidad × precio tras variación.
 * `priceAfterVariation` ya trae la variación aplicada (los formularios la
 * guardan igual al precio), así que no se vuelve a aplicar `variation`.
 */
export const importeLinea = (el: {
  quantity?: number;
  price?: number;
  priceAfterVariation?: number;
}) =>
  (Number(el.quantity) || 0) *
  (Number(el.priceAfterVariation ?? el.price) || 0);

/** Factura que cuenta: sin cotizaciones ni estados anulados. */
export const esVigente = (f: { type?: string; state?: string }) =>
  (!f.type || f.type === "INVOICE") &&
  !ESTADOS_EXCLUIDOS.has(String(f.state).toUpperCase());

const vigentes = (facturas: InvoiceItem[]) => facturas.filter(esVigente);

/**
 * Facturado, cobrado y gastado por partida, en pesos (las facturas en USD se
 * llevan con la tasa fija de `aPesos`). Lo cobrado de una línea es su importe
 * por la fracción pagada del documento (paid / amount, entre 0 y 1).
 */
export function avancePorPartida({
  categorias,
  ventas,
  compras,
}: {
  categorias: CategoriaPresupuesto[];
  ventas: InvoiceItem[];
  compras: InvoiceItem[];
}): Avance {
  const porCategoria: Record<string, AvancePartida> = {};
  for (const c of categorias)
    porCategoria[c.id] = {
      facturado: 0,
      cantidadFacturada: 0,
      cobrado: 0,
      gastado: 0,
    };
  const totales = { facturado: 0, cobrado: 0, gastado: 0 };
  const sinPartida = { facturado: 0, cobrado: 0, gastado: 0 };

  const cache = new Map<string, string | null>();
  const resolver = (comentario: string | null | undefined) => {
    const clave = comentario ?? "";
    if (!cache.has(clave))
      cache.set(clave, resolverPartida(comentario, categorias));
    return cache.get(clave) ?? null;
  };

  for (const venta of vigentes(ventas)) {
    const amount = Number(venta.amount) || 0;
    const fraccion =
      amount > 0
        ? Math.min(1, Math.max(0, (Number(venta.paid) || 0) / amount))
        : 0;
    for (const el of venta.elements ?? []) {
      const importe = aPesos(
        importeLinea(el),
        venta.currency,
        Number(venta.metadata?.exchangeRate) || null,
      );
      const cobrado = importe * fraccion;
      const id = resolver(el.comment);
      const destino = id ? porCategoria[id] : null;
      if (destino) {
        destino.facturado += importe;
        destino.cobrado += cobrado;
        destino.cantidadFacturada += Number(el.quantity) || 0;
        totales.facturado += importe;
        totales.cobrado += cobrado;
      } else {
        sinPartida.facturado += importe;
        sinPartida.cobrado += cobrado;
      }
    }
  }

  for (const compra of vigentes(compras)) {
    for (const el of compra.elements ?? []) {
      const importe = aPesos(
        importeLinea(el),
        compra.currency,
        Number(compra.metadata?.exchangeRate) || null,
      );
      const id = resolver(el.comment);
      const destino = id ? porCategoria[id] : null;
      if (destino) {
        destino.gastado += importe;
        totales.gastado += importe;
      } else {
        sinPartida.gastado += importe;
      }
    }
  }

  for (const p of Object.values(porCategoria)) {
    p.facturado = redondeo2(p.facturado);
    p.cobrado = redondeo2(p.cobrado);
    p.gastado = redondeo2(p.gastado);
  }
  for (const grupo of [totales, sinPartida]) {
    grupo.facturado = redondeo2(grupo.facturado);
    grupo.cobrado = redondeo2(grupo.cobrado);
    grupo.gastado = redondeo2(grupo.gastado);
  }
  return { porCategoria, totales, sinPartida };
}

export interface ResumenEjecucion {
  presupuestado: number;
  /** Gastado en partidas más compras sin partida, en pesos. */
  ejecutado: number;
  /** Presupuestado − ejecutado; negativo es pérdida. */
  diferencia: number;
  excedidas: number;
  sinPartida: number;
}

/**
 * Presupuesto contra gasto real del proyecto, en pesos. El presupuesto en USD
 * se lleva a pesos con la misma tasa fija que las facturas para no restar
 * monedas distintas. `extras` son categorías guardadas fuera del presupuesto
 * por partidas; también entran en `avance`.
 */
export function resumenEjecucion({
  presupuesto,
  total,
  importes,
  avance,
  extras = [],
}: {
  presupuesto: Pick<Presupuesto, "moneda">;
  /** Total presupuestado (directos + indirectos) en la moneda del presupuesto. */
  total: number;
  /** Importe por id de categoría (`pres-…`) en la moneda del presupuesto. */
  importes: Record<string, number>;
  avance: Avance;
  extras?: CategoriaPresupuesto[];
}): ResumenEjecucion {
  const aDop = (n: number) => aPesos(n, presupuesto.moneda);
  const todos = { ...importes };
  let presupuestado = aDop(total);
  for (const c of extras) {
    todos[c.id] = Number(c.amount) || 0;
    presupuestado += aDop(todos[c.id]);
  }
  const excedidas = Object.entries(todos).filter(
    ([id, importe]) =>
      (avance.porCategoria[id]?.gastado ?? 0) > aDop(importe) + 0.005,
  ).length;
  const ejecutado = redondeo2(
    avance.totales.gastado + avance.sinPartida.gastado,
  );
  presupuestado = redondeo2(presupuestado);
  return {
    presupuestado,
    ejecutado,
    diferencia: redondeo2(presupuestado - ejecutado),
    excedidas,
    sinPartida: avance.sinPartida.gastado,
  };
}

/** Importe por id de categoría (`pres-…`) de un presupuesto ya calculado. */
export function importesPorCategoria(
  p: Presupuesto,
  calc: PresupuestoCalculado,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const z of p.zonas)
    for (const x of z.partidas)
      out[`${PREFIJO_CATEGORIA}${x.id}`] = calc.partidas[x.id] ?? 0;
  for (const i of p.indirectos)
    out[`${PREFIJO_CATEGORIA}ind-${i.id}`] = calc.indirectos[i.id] ?? 0;
  return out;
}
