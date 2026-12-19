import type {
  CostoIndirecto,
  Partida,
  Presupuesto,
  ZonaPresupuesto,
} from "@/src/types/presupuesto";
import {
  calcularPresupuesto,
  nuevoId,
  normalizar,
  redondeo2,
} from "@/src/lib/presupuesto/calculo";

type Celda = string | number | null | undefined;

export interface ResultadoParseo {
  presupuesto: Presupuesto;
  avisos: string[];
  totalesArchivo?: { directos?: number; indirectos?: number; total?: number };
  /** Textos de la fila que mejor parece un encabezado; sirve para explicar un fallo. */
  encontrados: string[];
}

type Campo =
  "codigo" | "descripcion" | "cantidad" | "unidad" | "precio" | "importe";

const ROTULO: Record<Campo, string> = {
  codigo: "Código",
  descripcion: "Descripción",
  cantidad: "Cantidad",
  unidad: "Unidad",
  precio: "Precio unitario",
  importe: "Importe",
};

/** Títulos de columna ya normalizados (sin tildes, puntuación ni moneda). */
const SINONIMOS: Record<Campo, string[]> = {
  codigo: ["codigo", "cod", "item", "no", "n", "num", "numero", "id"],
  descripcion: [
    "descripcion",
    "partida",
    "concepto",
    "detalle",
    "actividad",
    "nombre",
  ],
  cantidad: ["cantidad", "cant", "qty", "cantidades"],
  unidad: ["unidad", "und", "ud", "um", "unid", "medida"],
  precio: [
    "precio unitario",
    "precio unit",
    "pu",
    "costo unitario",
    "valor unitario",
    "precio",
    "costo",
  ],
  importe: ["importe", "total", "monto", "subtotal", "valor", "importe total"],
};

const CAMPOS = Object.keys(SINONIMOS) as Campo[];

const limpiarTitulo = (v: Celda): string =>
  normalizar(texto(v) === "#" ? "no" : texto(v))
    .replace(/(rd|us)?\$/g, "")
    .replace(/[^a-z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Campo que nombra un título de columna: exacto o con el sinónimo como primera palabra(s). */
function campoDe(v: Celda): Campo | null {
  const t = limpiarTitulo(v);
  if (!t) return null;
  for (const campo of CAMPOS) if (SINONIMOS[campo].includes(t)) return campo;
  for (const campo of CAMPOS)
    if (SINONIMOS[campo].some((x) => x.length > 3 && t.startsWith(`${x} `)))
      return campo;
  return null;
}

type Columnas = Partial<Record<Campo, number>>;

const letraColumna = (i: number) => {
  let n = i + 1;
  let l = "";
  while (n > 0) {
    l = String.fromCharCode(65 + ((n - 1) % 26)) + l;
    n = Math.floor((n - 1) / 26);
  }
  return l;
};

function columnasDe(fila: Celda[]): Columnas {
  const cols: Columnas = {};
  let partida: number | undefined;
  fila.forEach((c, i) => {
    // «Partida» es ambiguo: nombra el código o la descripción según qué otras columnas haya.
    if (limpiarTitulo(c) === "partida") {
      partida ??= i;
      return;
    }
    const campo = campoDe(c);
    if (campo && cols[campo] === undefined) cols[campo] = i;
  });
  if (partida !== undefined) {
    if (cols.descripcion === undefined) cols.descripcion = partida;
    else if (cols.codigo === undefined) cols.codigo = partida;
  }
  return cols;
}

const puntaje = (cols: Columnas) => Object.keys(cols).length;
const esCabecera = (cols: Columnas) =>
  puntaje(cols) >= 2 &&
  (cols.descripcion !== undefined || cols.codigo !== undefined);

/** Fila de encabezados con más títulos conocidos (la primera si empatan), en las primeras 40 filas. */
function detectarCabecera(
  filas: Celda[][],
): { indice: number; cols: Columnas } | null {
  let mejor: { indice: number; cols: Columnas } | null = null;
  filas.slice(0, 40).forEach((f, indice) => {
    const cols = columnasDe(f);
    if (esCabecera(cols) && (!mejor || puntaje(cols) > puntaje(mejor.cols)))
      mejor = { indice, cols };
  });
  return mejor;
}

/** Textos de la primera fila con dos o más celdas de texto, para decir qué se encontró. */
function encabezadosEncontrados(filas: Celda[][]): string[] {
  for (const f of filas.slice(0, 15)) {
    const textos = f.map(texto).filter((t) => t && aNumero(t) === null);
    if (textos.length >= 2) return textos.slice(0, 8);
  }
  return [];
}

export const mensajeSinPartidas = (encontrados: string[]) =>
  `No se encontró ninguna partida. Se esperaban encabezados como Código, Descripción (o Partida/Concepto), Cantidad, Unidad, Precio unitario e Importe (o Total/Monto). ${
    encontrados.length
      ? `Encabezados encontrados: ${encontrados.join(", ")}.`
      : "No se encontró ninguna fila de encabezados."
  }`;

/** Número desde texto con formato: "1,234.56", "RD$ 1.234,56", "12,5". */
export function aNumero(v: Celda): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  let s = v.replace(/(rd|us)?\$/gi, "").replace(/[\s ]/g, "");
  if (!/^-?[\d.,]+$/.test(s)) return null;
  const coma = s.lastIndexOf(",");
  const punto = s.lastIndexOf(".");
  if (coma >= 0 && punto >= 0) {
    s =
      coma > punto
        ? s.replace(/\./g, "").replace(",", ".")
        : s.replace(/,/g, "");
  } else if (coma >= 0) {
    // "1,234" son miles; "12,5" o "0,76" son decimales.
    // Un grupo inicial que empiece en 0 ("0,500") es decimal.
    s = /^-?[1-9]\d{0,2}(,\d{3})+$/.test(s)
      ? s.replace(/,/g, "")
      : s.replace(",", ".");
  } else if (/^-?\d{1,3}(\.\d{3}){2,}$/.test(s)) {
    // "1.234.567": varios puntos solo pueden ser miles.
    s = s.replace(/\./g, "");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Porcentaje como 10 para "10%", "10" o 0.1 (las celdas con formato % llegan como fracción). */
function aPorcentaje(v: Celda): number | null {
  if (typeof v === "string" && v.trim().endsWith("%")) {
    const n = aNumero(v.replace("%", ""));
    return n === null ? null : Math.round(n * 10000) / 10000;
  }
  const n = aNumero(v);
  if (n === null || n < 0) return null;
  return Math.round((n > 0 && n < 1 ? n * 100 : n) * 10000) / 10000;
}

const texto = (v: Celda): string =>
  v === null || v === undefined ? "" : String(v).trim();

export function parsearCSV(contenido: string): string[][] {
  const t = contenido.replace(/^﻿/, "");
  const muestra = t
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .slice(0, 10)
    .join("\n")
    .replace(/"[^"]*"/g, "");
  // Separador más frecuente en la muestra; la coma gana los empates.
  const cuenta = (c: string) => muestra.split(c).length - 1;
  const sep =
    cuenta("\t") > Math.max(cuenta(";"), cuenta(","))
      ? "\t"
      : cuenta(";") > cuenta(",")
        ? ";"
        : ",";

  const filas: string[][] = [];
  let fila: string[] = [];
  let campo = "";
  let entrecomillado = false;
  const cerrarFila = () => {
    fila.push(campo);
    campo = "";
    if (fila.some((c) => c.trim())) filas.push(fila.map((c) => c.trim()));
    fila = [];
  };
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (entrecomillado) {
      if (ch === '"' && t[i + 1] === '"') {
        campo += '"';
        i++;
      } else if (ch === '"') entrecomillado = false;
      else campo += ch;
    } else if (ch === '"') entrecomillado = true;
    else if (ch === sep) {
      fila.push(campo);
      campo = "";
    } else if (ch === "\n") cerrarFila();
    else if (ch !== "\r") campo += ch;
  }
  if (campo || fila.length) cerrarFila();
  return filas;
}

const esSubtotal = (a: string) => /^sub[\s-]?total/.test(a);
const esDirectos = (a: string) =>
  /^(total\s+)?(gastos|costos?)\s+directos?\b/.test(a);
const esIndirectos = (a: string) =>
  /^(total\s+)?gastos\s+indirectos\s*$/.test(a);
const esTotal = (a: string) => /^total(\s+general)?\s*$/.test(a);

export function filasAPresupuesto(filas: Celda[][]): ResultadoParseo {
  const avisos: string[] = [];
  const encabezado = detectarCabecera(filas);
  const cab = encabezado?.indice ?? -1;
  // Sin encabezado reconocible se usa el orden de la plantilla: A..F.
  const col: Columnas = encabezado?.cols ?? {
    codigo: 0,
    descripcion: 1,
    cantidad: 2,
    unidad: 3,
    precio: 4,
    importe: 5,
  };
  if (encabezado) {
    const reconocidas = CAMPOS.filter((c) => col[c] !== undefined).map(
      (c) => `${ROTULO[c]} (${letraColumna(col[c]!)})`,
    );
    avisos.push(
      `Columnas reconocidas en la fila ${cab + 1}: ${reconocidas.join(", ")}.`,
    );
    if (col.cantidad === undefined && col.precio === undefined)
      avisos.push(
        "El archivo no trae cantidad ni precio unitario: cada partida se importó con cantidad 1 y su importe como precio.",
      );
  } else {
    avisos.push(
      "No se reconocieron encabezados; se usó el orden estándar: código, partida, cantidad, unidad, precio unitario, importe.",
    );
  }
  const en = (f: Celda[], campo: Campo) =>
    col[campo] === undefined ? undefined : f[col[campo]!];

  const zonas: ZonaPresupuesto[] = [];
  const brutos: {
    nombre: string;
    pct: number;
    base: number | null;
    fijo?: number;
  }[] = [];
  const subtotales: { zona: string; valor: number }[] = [];
  const totales: ResultadoParseo["totalesArchivo"] = {};
  let zonaActual: ZonaPresupuesto | null = null;
  let enIndirectos = false;
  let ajustadas = 0;
  const sinCantidad: string[] = [];

  for (const f of filas.slice(cab + 1)) {
    const a = en(f, "codigo");
    const b = en(f, "descripcion");
    const c = en(f, "cantidad");
    const d = en(f, "unidad");
    const e = en(f, "precio");
    const importe = aNumero(en(f, "importe"));
    // Sin columna de código el rótulo («Subtotal», «Total»…) viene en la descripción.
    const rotulo = normalizar(texto(a) || texto(b));
    if (!rotulo) continue;
    // Un encabezado repetido (uno por zona) no es zona ni partida.
    if (encabezado && esCabecera(columnasDe(f))) continue;

    if (esSubtotal(rotulo)) {
      if (zonaActual && importe !== null)
        subtotales.push({ zona: zonaActual.id, valor: importe });
      continue;
    }
    if (esDirectos(rotulo)) {
      if (importe !== null) totales.directos = importe;
      continue;
    }
    if (esIndirectos(rotulo)) {
      if (importe !== null) totales.indirectos = importe;
      continue;
    }
    if (esTotal(rotulo)) {
      if (importe !== null) totales.total = importe;
      continue;
    }
    if (/^costos\s+indirectos/.test(rotulo)) {
      enIndirectos = true;
      continue;
    }
    // Sumas y totales sueltos («Total zona», «Suma») no son partidas.
    if (/^(total(es)?|suma)\b/.test(rotulo)) continue;

    if (enIndirectos) {
      const pct = aPorcentaje(b);
      if (texto(a) && importe && !pct)
        brutos.push({ nombre: texto(a), pct: 0, base: null, fijo: importe });
      else if (texto(a) && pct !== null)
        brutos.push({ nombre: texto(a), pct, base: aNumero(c) });
      continue;
    }

    let cantidad = aNumero(c);
    let precio = aNumero(e);
    if (precio === null && importe !== null && cantidad)
      precio = importe / cantidad;
    if (cantidad === 0 && importe) {
      sinCantidad.push(texto(a) || texto(b));
      continue;
    }
    // Solo importe: una unidad global al importe.
    if (cantidad === null && precio === null && importe !== null) {
      cantidad = 1;
      precio = importe;
    }

    if (cantidad !== null && precio !== null) {
      if (!zonaActual) {
        zonaActual = { id: nuevoId("z"), nombre: "General", partidas: [] };
        zonas.push(zonaActual);
      }
      // Los precios del archivo suelen venir truncados a 2 decimales: si cantidad × precio
      // no reproduce el importe, se conserva el precio y se fija el importe del archivo.
      const importeFijo =
        importe !== null && Math.abs(cantidad * precio - importe) > 0.005
          ? importe
          : undefined;
      if (importeFijo !== undefined) ajustadas++;
      const partida: Partida = {
        id: nuevoId("p"),
        codigo: texto(b) ? texto(a) : "",
        descripcion: texto(b) || texto(a),
        cantidad,
        unidad: texto(d),
        precioUnitario: precio,
        ...(importeFijo !== undefined && { importeFijo }),
      };
      zonaActual.partidas.push(partida);
    } else if (
      // Con columna de código el rótulo de zona va en ella, o es «A | PRELIMINARES»:
      // letra del grupo y nombre, sin cifras. Sin columna de código, en la descripción.
      (col.codigo !== undefined
        ? texto(a) && (!texto(b) || importe === null)
        : texto(b)) &&
      cantidad === null &&
      precio === null
    ) {
      zonaActual = {
        id: nuevoId("z"),
        nombre: texto(b) || texto(a),
        partidas: [],
      };
      zonas.push(zonaActual);
    }
  }

  if (sinCantidad.length)
    avisos.push(
      `Se omitieron ${sinCantidad.length} filas con cantidad 0 pero con importe: ${sinCantidad.slice(0, 5).join(", ")}${sinCantidad.length > 5 ? "…" : ""}.`,
    );
  if (ajustadas)
    avisos.push(
      `${ajustadas} partidas del archivo tienen un importe distinto de cantidad × precio; se respetó el importe del archivo.`,
    );

  // Partidas sin código: P## correlativo tras el mayor existente.
  const parcial: Presupuesto = {
    version: 1,
    zonas,
    indirectos: [],
    moneda: "DOP",
  };
  let max = 0;
  for (const z of zonas)
    for (const p of z.partidas) {
      const n = /^P(\d+)$/i.exec(p.codigo)?.[1];
      if (n) max = Math.max(max, Number(n));
    }
  for (const z of zonas)
    for (const p of z.partidas)
      if (!p.codigo) p.codigo = `P${String(++max).padStart(2, "0")}`;

  const directos = calcularPresupuesto(parcial).directos;
  const indirectos: CostoIndirecto[] = [];
  const importes: number[] = [];
  for (const br of brutos) {
    let base = br.fijo ? "fijo" : "directos";
    if (br.base !== null && Math.abs(br.base - directos) > 0.01) {
      const i = importes.findIndex((m) => Math.abs(m - br.base!) <= 0.01);
      if (i >= 0) base = indirectos[i].id;
      else
        avisos.push(
          `No se pudo inferir la base de «${br.nombre}»; se usó Gastos directos.`,
        );
    }
    const ind: CostoIndirecto = {
      id: nuevoId("i"),
      nombre: br.nombre,
      porcentaje: br.pct,
      base,
      ...(br.fijo ? { montoFijo: br.fijo } : {}),
    };
    indirectos.push(ind);
    importes.push(
      calcularPresupuesto({ ...parcial, indirectos }).indirectos[ind.id],
    );
  }

  const presupuesto: Presupuesto = { ...parcial, indirectos };
  const calc = calcularPresupuesto(presupuesto);

  const difiere = (calculado: number, archivo: number | undefined) =>
    archivo !== undefined && Math.abs(redondeo2(calculado) - archivo) > 0.01;
  const fmt = (n: number) =>
    n.toLocaleString("es-DO", { minimumFractionDigits: 2 });
  for (const s of subtotales) {
    const z = zonas.find((x) => x.id === s.zona);
    if (z && difiere(calc.zonas[z.id], s.valor))
      avisos.push(
        `El subtotal de «${z.nombre}» en el archivo (${fmt(s.valor)}) difiere del calculado (${fmt(calc.zonas[z.id])}).`,
      );
  }
  if (difiere(calc.directos, totales.directos))
    avisos.push(
      `Los gastos directos del archivo (${fmt(totales.directos!)}) difieren del calculado (${fmt(calc.directos)}).`,
    );
  if (difiere(calc.totalIndirectos, totales.indirectos))
    avisos.push(
      `Los gastos indirectos del archivo (${fmt(totales.indirectos!)}) difieren del calculado (${fmt(calc.totalIndirectos)}).`,
    );
  if (difiere(calc.total, totales.total))
    avisos.push(
      `El total general del archivo (${fmt(totales.total!)}) difiere del calculado (${fmt(calc.total)}).`,
    );

  return {
    presupuesto,
    avisos,
    encontrados: encabezadosEncontrados(filas),
    totalesArchivo: Object.keys(totales).length ? totales : undefined,
  };
}

/**
 * Prueba cada hoja en orden y se queda con la primera que trae partidas.
 * Si ninguna las trae devuelve la primera hoja para explicar el fallo.
 */
export function filasMultiplesAPresupuesto(
  hojas: Celda[][][],
): ResultadoParseo {
  const resultados = hojas.map((h) => filasAPresupuesto(h));
  // La hoja con más partidas gana; a igualdad, la de mayor gasto directo.
  const medidas = resultados.map((r) => ({
    n: r.presupuesto.zonas.reduce((t, z) => t + z.partidas.length, 0),
    directos: calcularPresupuesto(r.presupuesto).directos,
  }));
  let i = -1;
  medidas.forEach((m, k) => {
    if (
      m.n > 0 &&
      (i < 0 ||
        m.n > medidas[i].n ||
        (m.n === medidas[i].n && m.directos > medidas[i].directos))
    )
      i = k;
  });
  if (i < 0) return resultados[0] ?? filasAPresupuesto([]);
  if (resultados.length > 1)
    resultados[i].avisos.unshift(
      `Se leyó la hoja ${i + 1} de ${resultados.length}, la que más partidas trae.`,
    );
  return resultados[i];
}
