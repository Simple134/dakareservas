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
}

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
    s = /^-?\d{1,3}(,\d{3})+$/.test(s)
      ? s.replace(/,/g, "")
      : s.replace(",", ".");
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
  const sep =
    (muestra.match(/;/g)?.length ?? 0) > (muestra.match(/,/g)?.length ?? 0)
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

const esSubtotal = (a: string) => /^subtotal/.test(a);
const esDirectos = (a: string) => /^(total\s+)?gastos\s+directos/.test(a);
const esIndirectos = (a: string) =>
  /^(total\s+)?gastos\s+indirectos\s*$/.test(a);
const esTotal = (a: string) => /^total(\s+general)?\s*$/.test(a);

export function filasAPresupuesto(filas: Celda[][]): ResultadoParseo {
  const avisos: string[] = [];
  const cab = filas.findIndex((f) =>
    f.some((c) => {
      const n = normalizar(texto(c));
      return n === "codigo" || n === "partida";
    }),
  );

  const zonas: ZonaPresupuesto[] = [];
  const brutos: { nombre: string; pct: number; base: number | null }[] = [];
  const subtotales: { zona: string; valor: number }[] = [];
  const totales: ResultadoParseo["totalesArchivo"] = {};
  let zonaActual: ZonaPresupuesto | null = null;
  let enIndirectos = false;
  let ajustadas = 0;

  for (const f of filas.slice(cab + 1)) {
    const [a, b, c, d, e, g] = f;
    const rotulo = normalizar(texto(a));
    const importe = aNumero(g);
    if (!rotulo && !texto(b)) continue;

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

    if (enIndirectos) {
      const pct = aPorcentaje(b);
      if (texto(a) && pct !== null)
        brutos.push({ nombre: texto(a), pct, base: aNumero(c) });
      continue;
    }

    const cantidad = aNumero(c);
    let precio = aNumero(e);
    if (precio === null && importe !== null && cantidad)
      precio = importe / cantidad;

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
    } else if (texto(a) && !texto(b) && cantidad === null && precio === null) {
      zonaActual = { id: nuevoId("z"), nombre: texto(a), partidas: [] };
      zonas.push(zonaActual);
    }
  }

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
    let base = "directos";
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
    totalesArchivo: Object.keys(totales).length ? totales : undefined,
  };
}
