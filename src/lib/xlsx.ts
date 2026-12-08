import { inflateRawSync } from "node:zlib";

/** Lee los archivos de un zip usando el central directory (los tamaños del local header pueden venir en 0). */
export function leerZip(buf: Buffer, nombres: string[]): Map<string, string> {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("zip sin End Of Central Directory");
  const total = buf.readUInt16LE(eocd + 10);
  let pos = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, string>();
  for (let n = 0; n < total; n++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50)
      throw new Error("central directory corrupto");
    const metodo = buf.readUInt16LE(pos + 10);
    const comprimido = buf.readUInt32LE(pos + 20);
    const largoNombre = buf.readUInt16LE(pos + 28);
    const largoExtra = buf.readUInt16LE(pos + 30);
    const largoComentario = buf.readUInt16LE(pos + 32);
    const offsetLocal = buf.readUInt32LE(pos + 42);
    const nombre = buf.toString("utf8", pos + 46, pos + 46 + largoNombre);
    pos += 46 + largoNombre + largoExtra + largoComentario;
    if (!nombres.includes(nombre)) continue;
    const inicio =
      offsetLocal +
      30 +
      buf.readUInt16LE(offsetLocal + 26) +
      buf.readUInt16LE(offsetLocal + 28);
    const datos = buf.subarray(inicio, inicio + comprimido);
    if (metodo !== 0 && metodo !== 8)
      throw new Error(`método de compresión ${metodo} no soportado`);
    out.set(
      nombre,
      (metodo === 8 ? inflateRawSync(datos) : datos).toString("utf8"),
    );
  }
  return out;
}

const ENTIDADES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function desescapar(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const cod =
        e[1].toLowerCase() === "x"
          ? parseInt(e.slice(2), 16)
          : Number(e.slice(1));
      return Number.isFinite(cod) ? String.fromCodePoint(cod) : m;
    }
    return ENTIDADES[e.toLowerCase()] ?? m;
  });
}

const textoDe = (xml: string): string =>
  [...xml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
    .map((t) => desescapar(t[1]))
    .join("");

/** "AB12" -> índice de columna base 0 (A = 0). */
function indiceColumna(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/[^A-Z]/gi, "").toUpperCase())
    n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

type Hoja = (string | number | null)[][];

const rutaDe = (destino: string) =>
  destino.startsWith("/")
    ? destino.slice(1)
    : `xl/${destino.replace(/^\.\//, "")}`;

/** Todas las hojas del libro, en orden, como matrices fila x columna; las celdas vacías quedan en null. */
export function leerHojas(buf: Buffer): Hoja[] {
  const base = leerZip(buf, [
    "xl/workbook.xml",
    "xl/_rels/workbook.xml.rels",
    "xl/sharedStrings.xml",
    "xl/worksheets/sheet1.xml",
  ]);

  const libro = base.get("xl/workbook.xml");
  const rels = base.get("xl/_rels/workbook.xml.rels");
  const rutas: string[] = [];
  for (const sh of libro?.matchAll(/<sheet\b[^>]*>/g) ?? []) {
    const rid = sh[0].match(/\br:id="([^"]+)"/)?.[1];
    if (!rid || !rels) continue;
    for (const r of rels.matchAll(/<Relationship\b[^>]*>/g)) {
      if (!new RegExp(`\\bId="${rid}"`).test(r[0])) continue;
      const destino = r[0].match(/\bTarget="([^"]+)"/)?.[1];
      if (destino) rutas.push(rutaDe(destino));
    }
  }
  if (rutas.length === 0) rutas.push("xl/worksheets/sheet1.xml");

  const faltan = rutas.filter((r) => !base.has(r));
  const extra = faltan.length
    ? leerZip(buf, faltan)
    : new Map<string, string>();
  const xmls = rutas
    .map((r) => base.get(r) ?? extra.get(r))
    .filter((x): x is string => x !== undefined);
  if (xmls.length === 0) throw new Error("el xlsx no tiene hojas legibles");

  const compartidas = base.get("xl/sharedStrings.xml");
  const textos = compartidas
    ? [...compartidas.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) =>
        textoDe(m[1]),
      )
    : [];

  const filaDeHoja = (hoja: string): Hoja => {
    const filas: Hoja = [];
    let siguienteFila = 0;
    for (const fila of hoja.matchAll(
      /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g,
    )) {
      const numero = fila[1].match(/\br="(\d+)"/)?.[1];
      const idx = numero ? Number(numero) - 1 : siguienteFila;
      siguienteFila = idx + 1;
      const celdas: (string | number | null)[] = [];
      let siguienteCol = 0;
      for (const c of (fila[2] ?? "").matchAll(
        /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
      )) {
        const ref = c[1].match(/\br="([A-Z]+)\d+"/i)?.[1];
        const col = ref ? indiceColumna(ref) : siguienteCol;
        siguienteCol = col + 1;
        const tipo = c[1].match(/\bt="(\w+)"/)?.[1];
        const cuerpo = c[2] ?? "";
        let valor: string | number | null = null;
        if (tipo === "inlineStr") {
          valor = textoDe(cuerpo);
        } else {
          const v = cuerpo.match(/<v>([\s\S]*?)<\/v>/)?.[1];
          // <v></v> vacío es celda vacía; Number("") daría 0.
          if (v !== undefined && v.trim() !== "") {
            if (tipo === "s") valor = textos[Number(v)] ?? "";
            else if (tipo === "str" || tipo === "e") valor = desescapar(v);
            else if (tipo === "b") valor = Number(v);
            else valor = Number.isFinite(Number(v)) ? Number(v) : desescapar(v);
          }
        }
        if (valor === null || valor === "") continue;
        while (celdas.length < col) celdas.push(null);
        celdas[col] = valor;
      }
      while (filas.length < idx) filas.push([]);
      filas[idx] = celdas;
    }
    return filas;
  };
  return xmls.map(filaDeHoja);
}

/** Primera hoja del libro. */
export function leerPrimeraHoja(buf: Buffer): Hoja {
  return leerHojas(buf)[0];
}
