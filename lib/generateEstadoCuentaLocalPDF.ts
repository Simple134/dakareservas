import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import {
  celdaAjustada,
  celdaEnvuelta,
  descargarPdf,
  dibujarAjustado,
  dibujarFila,
  dibujarLineas,
  wrapText,
  type Flujo,
} from "@/lib/pdfText";
import {
  fechaCorta,
  importe,
  type EstadoDeCuenta,
} from "@/src/lib/locales/statement";

// Carta apaisada: ocho columnas no caben en vertical sin partir los importes.
const PAGE_W = 792;
const PAGE_H = 612;
const MARGIN = 36;
const RIGHT = PAGE_W - MARGIN;
const CONTENT_W = PAGE_W - MARGIN * 2;

// Cada columna tiene ancho propio con 4 pt de hueco; los importes van a la
// derecha y caben 12 dígitos con su moneda.
const COL_DOC = { x: MARGIN, w: 72 };
const COL_METODO = { x: 112, w: 112 };
const COL_TASA = { x: 228, w: 36 };
const COL_DESC = { x: 268, w: 176 };
const COL_FECHA = { x: 448, w: 56 };
const COL_TOTAL = { x: 508, w: 80 };
const COL_APLICADO = { x: 592, w: 80 };
const COL_PENDIENTE = { x: RIGHT - 80, w: 80 };

const BLACK = rgb(0, 0, 0);
const GRAY = rgb(0.4, 0.4, 0.4);
const RULE = rgb(0.78, 0.78, 0.78);
const NAVY = rgb(0.05, 0.16, 0.42);

const FIRMA_CARGO = "GERENTE GENERAL Y ADMINISTRATIVO";
const FIRMA_NOMBRE = "EDWIN RAMOS";
const TELEFONOS = "Telefono: 829-885-2555 / 829-573-6200.";

type Page = ReturnType<PDFDocument["addPage"]>;
type Font = Awaited<ReturnType<PDFDocument["embedFont"]>>;
type Columna = { x: number; w: number };

export interface OpcionesEstadoPDF {
  /** Nombre del proyecto, bajo los teléfonos. */
  proyecto?: string;
  /** PNG del logo. Sin él, la cabecera va solo con el nombre de la empresa. */
  logo?: Uint8Array | ArrayBuffer;
  emitido?: Date;
}

export async function construirEstadoCuentaLocalPDF(
  estado: EstadoDeCuenta,
  opciones: OpcionesEstadoPDF = {},
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = opciones.logo ? await pdf.embedPng(opciones.logo) : null;

  const emitido = (opciones.emitido ?? new Date()).toLocaleDateString("es-DO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  const ultimoRecibo =
    [...estado.filas].reverse().find((f) => f.documento)?.documento ?? "";

  const S = 7.5;
  const LINE = 10;
  const PIE = MARGIN + 70;
  const BLOQUE_TITULO = 200;
  const cx = RIGHT - BLOQUE_TITULO / 2;

  const centrado = (
    page: Page,
    texto: string,
    y: number,
    f: Font,
    size = 8,
  ) => {
    const w = Math.min(f.widthOfTextAtSize(texto, size), BLOQUE_TITULO);
    dibujarAjustado(page, texto, {
      x: cx - w / 2,
      y,
      width: w,
      font: f,
      size,
      minSize: 6,
    });
  };

  const regla = (page: Page, y: number, grosor = 0.5, color = RULE) =>
    page.drawLine({
      start: { x: MARGIN, y },
      end: { x: RIGHT, y },
      thickness: grosor,
      color,
    });

  const cabeceraTabla = (page: Page, y: number) => {
    const t = (texto: string, c: Columna, align?: "left" | "right") =>
      dibujarAjustado(page, texto, {
        x: c.x,
        y,
        width: c.w,
        font: bold,
        size: S,
        align,
      });
    t("Documento", COL_DOC);
    t("Método de pago", COL_METODO);
    t("Tasa", COL_TASA);
    t("Descripción", COL_DESC);
    t("Fecha", COL_FECHA);
    t("Monto total", COL_TOTAL, "right");
    t("Monto aplicado", COL_APLICADO, "right");
    t("Blce pendiente", COL_PENDIENTE, "right");
    regla(page, y - 5, 0.8, BLACK);
    return y - 18;
  };

  let page = pdf.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN;

  if (logo) {
    const alto = 46;
    const ancho = (logo.width / logo.height) * alto;
    page.drawImage(logo, {
      x: MARGIN,
      y: y - alto,
      width: ancho,
      height: alto,
    });
  }
  centrado(page, "ESTADO DE CUENTA DETALLADO", y - 10, bold);
  if (ultimoRecibo) centrado(page, `No. ${ultimoRecibo}`, y - 22, font);
  centrado(page, emitido, y - 34, font);

  y -= 64;
  page.drawText("DAKA DOMINICANA SRL", {
    x: MARGIN,
    y,
    size: 8,
    font: bold,
    color: BLACK,
  });
  y -= 22;
  page.drawText(TELEFONOS, { x: MARGIN, y, size: 8, font, color: BLACK });
  if (opciones.proyecto) {
    y = dibujarLineas(
      page,
      wrapText(opciones.proyecto.toUpperCase(), bold, 7.5, CONTENT_W),
      {
        x: MARGIN,
        y: y - 18,
        font: bold,
        size: 7.5,
        lineHeight: 10,
        color: NAVY,
      },
    );
  }

  y -= 24;
  const ficha: [string, string][] = [
    [`Monto local ${estado.codigo}`, importe(estado.valor, estado.moneda)],
    ["Cantidad mt2:", estado.area.toFixed(2)],
    ["Precio mt2:", importe(estado.precioM2, estado.moneda)],
  ];
  if (estado.cliente) {
    ficha.push(["Cliente:", estado.cliente.nombre]);
    if (estado.cliente.identificacion) {
      ficha.push(["Cédula / RNC:", estado.cliente.identificacion]);
    }
  }
  const valorX = MARGIN + 110;
  for (const [etiqueta, valor] of ficha) {
    dibujarAjustado(page, etiqueta, {
      x: MARGIN,
      y,
      width: 106,
      font: bold,
      size: 8,
    });
    y = dibujarLineas(
      page,
      wrapText(
        valor,
        etiqueta.startsWith("Monto") ? bold : font,
        8,
        RIGHT - valorX,
      ),
      {
        x: valorX,
        y,
        font: etiqueta.startsWith("Monto") ? bold : font,
        size: 8,
        lineHeight: 10,
      },
    );
    y -= 12;
  }

  y -= 14;
  y = cabeceraTabla(page, y);

  const flujo: Flujo = { page, y };
  const nuevaPagina = (f: Flujo) => {
    page = pdf.addPage([PAGE_W, PAGE_H]);
    f.page = page;
    const top = PAGE_H - MARGIN;
    dibujarLineas(
      page,
      wrapText(
        `ESTADO DE CUENTA ${estado.codigo}, continuación`,
        bold,
        8,
        CONTENT_W - 80,
      ).slice(0, 1),
      { x: MARGIN, y: top, font: bold, size: 8, lineHeight: 10, color: GRAY },
    );
    f.y = cabeceraTabla(page, top - 20);
  };
  const paginaY = PAGE_H - MARGIN - 38;

  for (const fila of estado.filas) {
    // Un pago en la otra moneda deja constancia de lo recibido y su tasa.
    const original =
      fila.moneda !== estado.moneda
        ? ` (recibido ${importe(fila.monto, fila.moneda)}${fila.tasa ? ` a tasa ${fila.tasa.toFixed(2)}` : ""})`
        : "";
    const base = { font, size: S, color: BLACK };
    const dinero = (n: number, c: Columna) =>
      celdaAjustada(importe(n, estado.moneda), {
        ...base,
        x: c.x,
        width: c.w,
        align: "right",
        minSize: 5,
      });
    dibujarFila(
      flujo,
      [
        celdaAjustada(fila.documento || "-", {
          ...base,
          x: COL_DOC.x,
          width: COL_DOC.w,
        }),
        celdaEnvuelta(fila.metodo || "-", {
          ...base,
          x: COL_METODO.x,
          width: COL_METODO.w,
        }),
        celdaAjustada(fila.tasa ? fila.tasa.toFixed(2) : "-", {
          ...base,
          x: COL_TASA.x,
          width: COL_TASA.w,
        }),
        celdaEnvuelta(`${fila.descripcion || "-"}${original}`, {
          ...base,
          x: COL_DESC.x,
          width: COL_DESC.w,
        }),
        celdaAjustada(fechaCorta(fila.fecha ?? ""), {
          ...base,
          x: COL_FECHA.x,
          width: COL_FECHA.w,
        }),
        dinero(fila.montoTotal, COL_TOTAL),
        dinero(fila.montoAplicado, COL_APLICADO),
        dinero(fila.balance, COL_PENDIENTE),
      ],
      { lineHeight: LINE, minY: PIE, paginaY, nuevaPagina },
    );
    flujo.y -= 5;
  }

  if (estado.filas.length === 0) {
    flujo.page.drawText("Sin pagos registrados.", {
      x: COL_DOC.x,
      y: flujo.y,
      size: S,
      font,
      color: GRAY,
    });
    flujo.y -= LINE + 5;
  }

  // Totales y firma van juntos en la última página: si no caben, página nueva.
  if (flujo.y - 12 < MARGIN + 60) nuevaPagina(flujo);
  page = flujo.page;
  y = flujo.y;
  regla(page, y + 4, 0.8, BLACK);
  y -= 12;
  page.drawText("Total recibido", { x: COL_DOC.x, y, size: 8, font: bold });
  dibujarAjustado(page, importe(estado.totalRecibido, estado.moneda), {
    x: COL_APLICADO.x,
    y,
    width: COL_APLICADO.w,
    font: bold,
    size: 8,
    align: "right",
    minSize: 5,
  });
  dibujarAjustado(page, importe(estado.pendiente, estado.moneda), {
    x: COL_PENDIENTE.x,
    y,
    width: COL_PENDIENTE.w,
    font: bold,
    size: 8,
    align: "right",
    minSize: 5,
  });

  const firmaX = MARGIN + 110;
  page.drawLine({
    start: { x: firmaX - 85, y: MARGIN + 28 },
    end: { x: firmaX + 85, y: MARGIN + 28 },
    thickness: 0.5,
    color: BLACK,
  });
  const centradoEn = (texto: string, yy: number, f: Font) =>
    page.drawText(texto, {
      x: firmaX - f.widthOfTextAtSize(texto, 8) / 2,
      y: yy,
      size: 8,
      font: f,
      color: BLACK,
    });
  centradoEn(FIRMA_CARGO, MARGIN + 16, font);
  centradoEn(FIRMA_NOMBRE, MARGIN + 5, bold);

  // «N Pag M» se estampa al final. En la primera página va bajo la fecha; en
  // las demás, arriba a la derecha, fuera de la tabla.
  const paginas = pdf.getPages();
  paginas.forEach((p, i) => {
    const etiqueta = `${i + 1} Pag ${paginas.length}`;
    if (i === 0) {
      centrado(p, etiqueta, PAGE_H - MARGIN - 50, font);
    } else {
      p.drawText(etiqueta, {
        x: RIGHT - font.widthOfTextAtSize(etiqueta, 8),
        y: PAGE_H - MARGIN,
        size: 8,
        font,
        color: BLACK,
      });
    }
  });

  return pdf.save();
}

export const nombreArchivoEstado = (estado: EstadoDeCuenta): string =>
  `Estado_de_cuenta_${estado.codigo}.pdf`;

/** Solo en el navegador: genera el PDF y lo descarga. */
export async function descargarEstadoCuentaLocalPDF(
  estado: EstadoDeCuenta,
  proyecto?: string,
): Promise<void> {
  const res = await fetch("/pdf/logo-daka.png");
  const logo = res.ok ? await res.arrayBuffer() : undefined;
  const bytes = await construirEstadoCuentaLocalPDF(estado, { proyecto, logo });
  descargarPdf(bytes, nombreArchivoEstado(estado));
}
