import { PDFFont, PDFPage, rgb, type Color } from "pdf-lib";

/**
 * Las fuentes estándar de pdf-lib (Helvetica y compañía) codifican en WinAnsi,
 * que no puede representar caracteres invisibles de control bidireccional ni la
 * mayoría de la puntuación tipográfica. Los datos migrados traen ese tipo de
 * basura invisible (pegada desde Excel o WhatsApp) en descripciones y nombres,
 * y al dibujarla pdf-lib lanza `WinAnsi cannot encode "‪" (0x202a)`.
 *
 * Caracteres extra sobre Latin-1 que WinAnsi sí admite.
 */
const WIN_ANSI_EXTRA = new Set([
  0x20ac, 0x201a, 0x0192, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160,
  0x2039, 0x0152, 0x017d, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x017e,
  0x0178, 0x2022,
]);

const REPLACEMENTS: Record<string, string> = {
  " ": " ", // espacio duro
  "‘": "'",
  "’": "'",
  "“": '"',
  "”": '"',
  "–": "-",
  "—": "-",
  "−": "-",
  "‑": "-", // guión duro (iPhone)
  "‐": "-",
};

/** Deja el texto en algo que WinAnsi pueda codificar sin lanzar. */
export function sanitizePdfText(text: string): string {
  let out = "";
  for (const ch of text) {
    const mapped = REPLACEMENTS[ch];
    if (mapped !== undefined) {
      out += mapped;
      continue;
    }
    const code = ch.codePointAt(0)!;
    // Controles C0/C1, marcas bidi, joiners y BOM: se descartan.
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      out += ch === "\n" || ch === "\r" || ch === "\t" ? ch : "";
      continue;
    }
    if (code <= 0xff || WIN_ANSI_EXTRA.has(code)) {
      out += ch;
      continue;
    }
    if (
      (code >= 0x200b && code <= 0x200f) ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2060 && code <= 0x206f) ||
      code === 0xfeff
    ) {
      continue;
    }
    out += "?";
  }
  return out;
}

/**
 * Parchea `drawText` y `widthOfTextAtSize` una sola vez, en lugar de envolver a
 * mano los ~130 `drawText` repartidos por los generadores. Se aplica al importar
 * este módulo; el patch es idempotente.
 */
const PATCHED = Symbol.for("daka.pdfTextSanitized");
type Patchable = { [PATCHED]?: boolean };

if (!(PDFPage.prototype as Patchable)[PATCHED]) {
  const drawText = PDFPage.prototype.drawText;
  PDFPage.prototype.drawText = function (text, options) {
    return drawText.call(this, sanitizePdfText(String(text)), options);
  };
  (PDFPage.prototype as Patchable)[PATCHED] = true;

  const widthOf = PDFFont.prototype.widthOfTextAtSize;
  PDFFont.prototype.widthOfTextAtSize = function (text, size) {
    return widthOf.call(this, sanitizePdfText(String(text)), size);
  };
}

/** Solo en el navegador: baja los bytes de un PDF como archivo. */
export function descargarPdf(bytes: Uint8Array, filename: string): void {
  const url = URL.createObjectURL(
    new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Lo único que wrapText/fitText piden a una fuente (pdf-lib o jsPDF). */
export interface Medible {
  widthOfTextAtSize(text: string, size: number): number;
}

/** Texto de cualquier cosa que llegue de la base: null y undefined son vacío. */
const comoTexto = (v: unknown): string => (v == null ? "" : String(v));

/**
 * Parte `text` en líneas que nunca superan `maxWidth`. Corta por cualquier
 * espacio en blanco; un `\n` fuerza salto de línea y `\t` cuenta como espacio.
 * Un token más ancho que la columna (p. ej. «LEVANTAMIENTODEOFERTA...») se
 * parte por caracteres, con «-» al cortar cuando cabe. `drawText` de pdf-lib
 * con `maxWidth` solo parte por espacios, por eso no se usa.
 */
export function wrapText(
  text: unknown,
  font: Medible,
  size: number,
  maxWidth: number,
): string[] {
  const ancho = (t: string) => font.widthOfTextAtSize(t, size);
  const limite = Math.max(maxWidth, 1);
  const lineas: string[] = [];

  for (const parrafo of sanitizePdfText(comoTexto(text)).split(/\r\n|\r|\n/)) {
    let actual = "";
    for (const token of parrafo.split(/\s+/).filter(Boolean)) {
      const candidata = actual ? `${actual} ${token}` : token;
      if (ancho(candidata) <= limite) {
        actual = candidata;
        continue;
      }
      if (actual) lineas.push(actual);
      actual = "";
      let trozo = "";
      for (const ch of token) {
        // Se reserva sitio para el guion: así el corte siempre se nota.
        if (trozo && ancho(`${trozo}${ch}-`) > limite) {
          lineas.push(ancho(`${trozo}-`) <= limite ? `${trozo}-` : trozo);
          trozo = "";
        }
        trozo += ch;
      }
      actual = trozo;
    }
    lineas.push(actual);
  }

  while (lineas.length > 1 && lineas[lineas.length - 1] === "") lineas.pop();
  while (lineas.length > 1 && lineas[0] === "") lineas.shift();
  return lineas;
}

/**
 * Para celdas de una sola línea: baja el tamaño hasta `minSize` y, si aun así
 * no cabe, recorta con «...». Devuelve el tamaño con el que hay que dibujar.
 */
export function fitText(
  text: unknown,
  font: Medible,
  size: number,
  maxWidth: number,
  { minSize = 6 }: { minSize?: number } = {},
): { text: string; size: number } {
  const limpio = sanitizePdfText(comoTexto(text)).replace(/\s+/g, " ").trim();
  let tam = size;
  while (tam > minSize && font.widthOfTextAtSize(limpio, tam) > maxWidth) {
    tam = Math.max(minSize, tam - 0.5);
  }
  if (font.widthOfTextAtSize(limpio, tam) <= maxWidth) {
    return { text: limpio, size: tam };
  }
  const chars = Array.from(limpio);
  while (
    chars.length > 0 &&
    font.widthOfTextAtSize(`${chars.join("")}...`, tam) > maxWidth
  ) {
    chars.pop();
  }
  return { text: `${chars.join("")}...`, size: tam };
}

/** X donde empieza un texto que debe terminar en `colRight`. */
export const rightAlignedX = (
  text: string,
  font: PDFFont,
  size: number,
  colRight: number,
): number => colRight - font.widthOfTextAtSize(text, size);

/** Una celda de tabla ya medida: cada elemento de `lines` es una línea. */
export interface Celda {
  x: number;
  width: number;
  lines: string[];
  font: PDFFont;
  size: number;
  color?: Color;
  align?: "left" | "right";
}

interface OpcionesCelda {
  x: number;
  width: number;
  font: PDFFont;
  size: number;
  color?: Color;
  align?: "left" | "right";
  minSize?: number;
}

/** Celda de varias líneas (descripciones, códigos). */
export const celdaEnvuelta = (text: unknown, o: OpcionesCelda): Celda => ({
  ...o,
  lines: wrapText(text, o.font, o.size, o.width),
});

/** Celda de una línea (cantidades, importes, unidades). */
export const celdaAjustada = (text: unknown, o: OpcionesCelda): Celda => {
  const ajustado = fitText(text, o.font, o.size, o.width, {
    minSize: o.minSize,
  });
  return { ...o, lines: [ajustado.text], size: ajustado.size };
};

/** Posición de escritura: `y` es la línea base de la próxima línea. */
export interface Flujo {
  page: PDFPage;
  y: number;
}

/**
 * Dibuja una fila de tabla. Si no cabe en lo que queda de página pero sí en
 * una nueva, salta antes de dibujarla; si es más alta que una página entera,
 * la parte línea a línea. `nuevaPagina` debe dejar `flujo.page` y `flujo.y` en
 * la página nueva (con su cabecera de tabla si la lleva), con `y === paginaY`. Al terminar, `y`
 * queda en la línea base que seguiría a la última línea.
 */
export function dibujarFila(
  flujo: Flujo,
  celdas: Celda[],
  o: {
    lineHeight: number;
    minY: number;
    /** `y` de la primera línea en una página de continuación. */
    paginaY: number;
    nuevaPagina: (f: Flujo) => void;
  },
): void {
  const n = Math.max(1, ...celdas.map((c) => c.lines.length));
  const cabe = (y: number) => y - (n - 1) * o.lineHeight >= o.minY;
  if (!cabe(flujo.y) && cabe(o.paginaY) && flujo.y < o.paginaY) {
    o.nuevaPagina(flujo);
  }
  for (let i = 0; i < n; i++) {
    if (flujo.y < o.minY) o.nuevaPagina(flujo);
    for (const c of celdas) {
      const linea = c.lines[i];
      if (!linea) continue;
      const x =
        c.align === "right"
          ? c.x + c.width - c.font.widthOfTextAtSize(linea, c.size)
          : c.x;
      flujo.page.drawText(linea, {
        x,
        y: flujo.y,
        size: c.size,
        font: c.font,
        color: c.color ?? rgb(0, 0, 0),
      });
    }
    flujo.y -= o.lineHeight;
  }
}

/**
 * Dibuja `lines` una bajo otra desde `y` y devuelve la `y` de la última línea.
 * Para cabeceras y bloques cortos que no cruzan de página.
 */
export function dibujarLineas(
  page: PDFPage,
  lines: string[],
  o: {
    x: number;
    y: number;
    font: PDFFont;
    size: number;
    lineHeight: number;
    color?: Color;
    /** Con `right`, `x` es el borde derecho de las líneas. */
    align?: "left" | "right";
  },
): number {
  lines.forEach((linea, i) => {
    if (!linea) return;
    page.drawText(linea, {
      x:
        o.align === "right"
          ? o.x - o.font.widthOfTextAtSize(linea, o.size)
          : o.x,
      y: o.y - i * o.lineHeight,
      size: o.size,
      font: o.font,
      color: o.color ?? rgb(0, 0, 0),
    });
  });
  return o.y - (lines.length - 1) * o.lineHeight;
}

/** Texto de una línea ajustado a una columna, alineado a la izquierda o derecha. */
export function dibujarAjustado(
  page: PDFPage,
  text: unknown,
  o: {
    x: number;
    y: number;
    width: number;
    font: PDFFont;
    size: number;
    color?: Color;
    align?: "left" | "right";
    minSize?: number;
  },
): void {
  const f = fitText(text, o.font, o.size, o.width, { minSize: o.minSize });
  if (!f.text) return;
  page.drawText(f.text, {
    x:
      o.align === "right"
        ? rightAlignedX(f.text, o.font, f.size, o.x + o.width)
        : o.x,
    y: o.y,
    size: f.size,
    font: o.font,
    color: o.color ?? rgb(0, 0, 0),
  });
}
