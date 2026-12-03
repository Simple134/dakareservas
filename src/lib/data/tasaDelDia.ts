import { inflateRawSync } from "node:zlib";
import { TASA_USD_DOP } from "@/src/lib/locales/moneda";
import type { TasaDelDia } from "@/src/types/accounting";

const URL_BCRD =
  "https://cdn.bancentral.gov.do/documents/estadisticas/mercado-cambiario/documents/TASA_DOLAR_REFERENCIA_MC.xlsx";
const TTL_OK = 6 * 60 * 60 * 1000;
const TTL_FALLO = 10 * 60 * 1000;
const MESES = [
  "Ene",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Jul",
  "Ago",
  "Sep",
  "Oct",
  "Nov",
  "Dic",
];

/** Lee los archivos de un zip usando el central directory (los tamaños del local header pueden venir en 0). */
function leerZip(buf: Buffer, nombres: string[]): Map<string, string> {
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
    out.set(nombre, (metodo === 8 ? inflateRawSync(datos) : datos).toString("utf8"));
  }
  return out;
}

const atributos = (s: string): Record<string, string> => {
  const r: Record<string, string> = {};
  for (const m of s.matchAll(/([\w:]+)\s*=\s*"([^"]*)"/g)) r[m[1]] = m[2];
  return r;
};

function parsear(xlsx: Buffer): Omit<TasaDelDia, "fuente"> {
  const archivos = leerZip(xlsx, [
    "xl/sharedStrings.xml",
    "xl/worksheets/sheet1.xml",
  ]);
  const hoja = archivos.get("xl/worksheets/sheet1.xml");
  const compartidas = archivos.get("xl/sharedStrings.xml");
  if (!hoja || !compartidas) throw new Error("faltan hojas en el xlsx");

  const textos = [...compartidas.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(
    (m) =>
      [...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
        .map((t) => t[1])
        .join(""),
  );

  let ultima: Omit<TasaDelDia, "fuente"> | null = null;
  for (const fila of hoja.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const celdas: Record<string, string> = {};
    for (const c of fila[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = atributos(c[1]);
      const col = a.r?.match(/^[A-Z]+/)?.[0];
      const v = c[2]?.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      if (!col || v === undefined) continue;
      celdas[col] = a.t === "s" ? (textos[Number(v)] ?? "") : v;
    }
    const compra = Number(celdas.D);
    const venta = Number(celdas.E);
    const anio = Number(celdas.A);
    const mes = MESES.indexOf((celdas.B ?? "").trim().slice(0, 3));
    const dia = Number(celdas.C);
    if (!(compra > 0) || !(venta > 0) || !anio || mes < 0 || !dia) continue;
    ultima = {
      compra,
      venta,
      fecha: `${anio}-${String(mes + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`,
    };
  }
  if (!ultima) throw new Error("sin filas con tasa");
  return ultima;
}

async function descargar(): Promise<TasaDelDia> {
  const res = await fetch(URL_BCRD, {
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`BCRD respondió ${res.status}`);
  const t = parsear(Buffer.from(await res.arrayBuffer()));
  const fueraDeRango = (v: number) => v < 30 || v > 150;
  if (fueraDeRango(t.compra) || fueraDeRango(t.venta))
    throw new Error(`tasa fuera de rango: ${t.compra}/${t.venta}`);
  return { ...t, fuente: "bcrd" };
}

let cache: { valor: TasaDelDia; expira: number } | null = null;
let enVuelo: Promise<TasaDelDia> | null = null;

/** Tasa de referencia del Banco Central (venta); si falla, la tasa fija del sistema. */
export function getTasaDelDia(): Promise<TasaDelDia> {
  if (cache && cache.expira > Date.now()) return Promise.resolve(cache.valor);
  enVuelo ??= descargar()
    .then((valor) => {
      cache = { valor, expira: Date.now() + TTL_OK };
      return valor;
    })
    .catch((e: unknown) => {
      console.warn("[tasaDelDia] se usa la tasa fija:", e);
      const valor: TasaDelDia = {
        compra: TASA_USD_DOP,
        venta: TASA_USD_DOP,
        fecha: new Date().toLocaleDateString("en-CA"),
        fuente: "fija",
      };
      cache = { valor, expira: Date.now() + TTL_FALLO };
      return valor;
    })
    .finally(() => {
      enVuelo = null;
    });
  return enVuelo;
}
