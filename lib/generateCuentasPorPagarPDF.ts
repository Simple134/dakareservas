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

export interface CuentaRowPDF {
  fecha: string;
  descripcion: string;
  montoTotal: number;
  montoAplicado: number;
  balancePendiente: number;
}

export interface CuentasPorPagarPDFData {
  projectName: string;
  rows: CuentaRowPDF[];
  totals: {
    montoTotal: number;
    montoAplicado: number;
    balancePendiente: number;
  };
}

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 40;
const CONTENT_W = PAGE_W - MARGIN * 2;

// Cada columna tiene ancho propio con 4 pt de hueco; los importes van a la
// derecha y caben 12 dígitos con decimales.
const COL_FECHA = { x: MARGIN, w: 56 };
const COL_DESC = { x: 100, w: 226 };
const COL_TOTAL = { x: 330, w: 78 };
const COL_APLIC = { x: 412, w: 78 };
const COL_PEND = { x: PAGE_W - MARGIN - 78, w: 78 };

const BLACK = rgb(0, 0, 0);
const GRAY = rgb(0.45, 0.45, 0.45);
const GOLD = rgb(0.55, 0.42, 0.08);
const GREEN = rgb(0.1, 0.48, 0.15);
const BALANCE = rgb(0.8, 0.35, 0.0);
const LGRAY = rgb(0.75, 0.75, 0.75);

type Page = ReturnType<PDFDocument["addPage"]>;
type Columna = { x: number; w: number };

const fmt = (n: number) =>
  `$${(Number(n) || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

function hLine(page: Page, y: number, color = LGRAY, thick = 0.5) {
  page.drawLine({
    start: { x: MARGIN, y },
    end: { x: PAGE_W - MARGIN, y },
    thickness: thick,
    color,
  });
}

export async function construirCuentasPorPagarPDF(data: CuentasPorPagarPDFData) {
  const { rows, totals } = data;
  const projectName = data.projectName ?? "";

  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const today = new Date().toLocaleDateString("es-DO", {
    day: "numeric",
    month: "numeric",
    year: "numeric",
  });

  const LINE_H = 12;
  const ROW_PAD = 8;
  const MIN_Y = MARGIN + 40;
  const S = 8;

  const drawPageHeader = (page: Page): number => {
    let y = PAGE_H - MARGIN;
    page.drawText("DAKA DOMINICANA SRL", {
      x: MARGIN,
      y,
      size: 10,
      font: fontBold,
      color: BLACK,
    });
    const titleX = PAGE_W - MARGIN - 185;
    page.drawText("ESTADO DE CUENTA POR PAGAR", {
      x: titleX,
      y,
      size: 9,
      font: fontBold,
      color: BLACK,
    });

    y -= 14;
    page.drawText("Av. Universitaria Plaza Daka modulo 201", {
      x: MARGIN,
      y,
      size: 8,
      font,
      color: GRAY,
    });
    page.drawText(`Fecha   ${today}`, {
      x: titleX,
      y,
      size: 8,
      font,
      color: GRAY,
    });

    y -= 12;
    page.drawText("Telefono: 829-885-2555 / 829-573-6200.", {
      x: MARGIN,
      y,
      size: 8,
      font,
      color: GRAY,
    });

    y -= 12;
    page.drawText("RNC:  132139313", {
      x: MARGIN,
      y,
      size: 8,
      font,
      color: GRAY,
    });

    y -= 14;
    hLine(page, y, LGRAY, 0.5);
    return y;
  };

  // Recuadro de la primera página: el proyecto se parte si es largo y los tres
  // importes ocupan un tercio del ancho cada uno.
  const drawInfoBox = (page: Page, y: number): number => {
    y -= 10;
    page.drawText("DAKA DOMINICANA", {
      x: MARGIN,
      y,
      size: 8,
      font: fontBold,
      color: GOLD,
    });

    y -= 14;
    const projectLines = wrapText(projectName, font, 8, CONTENT_W - 66);
    const boxH = 50 + (projectLines.length - 1) * 10;
    page.drawRectangle({
      x: MARGIN,
      y: y - boxH,
      width: CONTENT_W,
      height: boxH,
      borderColor: BLACK,
      borderWidth: 0.8,
      color: rgb(1, 1, 1),
    });

    const r1y = y - 14;
    page.drawText("Proyecto:", {
      x: MARGIN + 8,
      y: r1y,
      size: 8,
      font: fontBold,
      color: BLACK,
    });
    dibujarLineas(page, projectLines, {
      x: MARGIN + 58,
      y: r1y,
      font,
      size: 8,
      lineHeight: 10,
    });

    const r2y = r1y - 16 - (projectLines.length - 1) * 10;
    const kpis: [string, number, ReturnType<typeof rgb>][] = [
      ["Total Compras:", totals.montoTotal, BLACK],
      ["Total Pagado:", totals.montoAplicado, GREEN],
      ["Balance por Pagar:", totals.balancePendiente, BALANCE],
    ];
    kpis.forEach(([label, value, color], i) => {
      const gx = MARGIN + 8 + i * 168;
      dibujarAjustado(page, label, {
        x: gx,
        y: r2y,
        width: 68,
        font: fontBold,
        size: 8,
      });
      dibujarAjustado(page, fmt(value), {
        x: gx + 72,
        y: r2y,
        width: 90,
        font,
        size: 8,
        color,
        minSize: 5,
      });
    });

    return y - boxH - 14;
  };

  const drawTableHeader = (page: Page, y: number): number => {
    const head = (
      label: string,
      c: Columna,
      align: "left" | "right" = "left",
    ) =>
      dibujarAjustado(page, label, {
        x: c.x,
        y,
        width: c.w,
        font: fontBold,
        size: S,
        align,
      });
    head("Fecha", COL_FECHA);
    head("Descripción", COL_DESC);
    head("Monto Total", COL_TOTAL, "right");
    head("Monto Pagado", COL_APLIC, "right");
    head("Blce Pendiente", COL_PEND, "right");
    hLine(page, y - 4, BLACK, 0.8);
    return y - 8;
  };

  let page = pdfDoc.addPage([PAGE_W, PAGE_H]);
  const flujo: Flujo = { page, y: 0 };
  let y = drawPageHeader(page);
  y = drawInfoBox(page, y);
  y = drawTableHeader(page, y);
  flujo.y = y - ROW_PAD / 2;

  const nuevaPagina = (f: Flujo) => {
    page = pdfDoc.addPage([PAGE_W, PAGE_H]);
    f.page = page;
    let ny = PAGE_H - MARGIN;
    page.drawText("ESTADO DE CUENTA POR PAGAR — continuación", {
      x: MARGIN,
      y: ny,
      size: 8,
      font: fontBold,
      color: GRAY,
    });
    ny -= 14;
    hLine(page, ny, LGRAY);
    ny -= 8;
    f.y = drawTableHeader(page, ny) - ROW_PAD / 2;
  };
  const paginaY = PAGE_H - MARGIN - 14 - 8 - 8 - ROW_PAD / 2;

  for (const row of rows) {
    const base = { font, size: S };
    const money = (n: number, color: ReturnType<typeof rgb>, c: Columna) =>
      celdaAjustada(fmt(n), {
        ...base,
        x: c.x,
        width: c.w,
        align: "right",
        color,
        minSize: 5,
      });
    dibujarFila(
      flujo,
      [
        celdaAjustada(row.fecha, {
          ...base,
          x: COL_FECHA.x,
          width: COL_FECHA.w,
          color: GRAY,
        }),
        celdaEnvuelta(row.descripcion, {
          ...base,
          x: COL_DESC.x,
          width: COL_DESC.w,
          color: BLACK,
        }),
        money(row.montoTotal, BLACK, COL_TOTAL),
        money(
          row.montoAplicado,
          row.montoAplicado > 0 ? GREEN : GRAY,
          COL_APLIC,
        ),
        money(
          row.balancePendiente,
          row.balancePendiente > 0 ? BALANCE : GRAY,
          COL_PEND,
        ),
      ],
      { lineHeight: LINE_H, minY: MIN_Y, paginaY, nuevaPagina },
    );
    flujo.y -= ROW_PAD / 2;
  }

  // Fila de totales: si no cabe bajo la última fila, va a una página nueva.
  if (flujo.y - 30 < MARGIN) nuevaPagina(flujo);
  page = flujo.page;
  y = flujo.y + ROW_PAD / 2 - 4;
  hLine(page, y, BLACK, 0.8);
  y -= 14;

  page.drawText("TOTAL", {
    x: COL_FECHA.x,
    y,
    size: S,
    font: fontBold,
    color: BLACK,
  });
  const total = (n: number, color: ReturnType<typeof rgb>, c: Columna) =>
    dibujarAjustado(page, fmt(n), {
      x: c.x,
      y,
      width: c.w,
      font: fontBold,
      size: S,
      color,
      align: "right",
      minSize: 5,
    });
  total(totals.montoTotal, BLACK, COL_TOTAL);
  total(totals.montoAplicado, GREEN, COL_APLIC);
  total(totals.balancePendiente, BALANCE, COL_PEND);

  // «N Pag M» se estampa al final, cuando ya se sabe cuántas páginas hay.
  const pages = pdfDoc.getPages();
  pages.forEach((p, i) => {
    const label = `${i + 1} Pag ${pages.length}`;
    p.drawText(label, {
      x: PAGE_W - MARGIN - font.widthOfTextAtSize(label, 8),
      y: i === 0 ? PAGE_H - MARGIN - 26 : PAGE_H - MARGIN,
      size: 8,
      font,
      color: GRAY,
    });
  });

  const safeName = projectName
    .replace(/\s+/g, "_")
    .replace(/[^a-zA-Z0-9_-]/g, "");
  return {
    bytes: await pdfDoc.save(),
    filename: `Cuentas_Por_Pagar_${safeName}_${today.replace(/\//g, "-")}.pdf`,
  };
}

export async function generateCuentasPorPagarPDF(data: CuentasPorPagarPDFData) {
  const { bytes, filename } = await construirCuentasPorPagarPDF(data);
  descargarPdf(bytes, filename);
}
