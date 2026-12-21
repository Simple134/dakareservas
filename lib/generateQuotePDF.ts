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
import type {
  InvoiceItem,
  PendingRecordElement,
  Beneficiary,
} from "@/src/types/erp";
import { getTaxRateById } from "@/lib/taxRates";

interface QuotePDFData {
  quote: InvoiceItem;
  beneficiary: Beneficiary | null;
  elements: PendingRecordElement[];
  documentType?: "QUOTE" | "ORDER";
  isSell?: boolean;
  userName?: string;
  applyRetention?: boolean;
  retentionRate?: number;
  projectName?: string;
  category?: string;
}

export async function construirQuotePDF(data: QuotePDFData) {
  const {
    quote,
    beneficiary,
    elements,
    documentType = "QUOTE",
    isSell = true,
    userName = "",
    applyRetention = false,
    retentionRate = 0,
    projectName = "",
    category = "",
  } = data;

  // Documento en dólares: símbolo US$ y, si hay tasa, el total en pesos.
  const esUsd = quote.currency === "USD";
  const sim = esUsd ? "US$" : "RD$";
  const tasaDoc = Number(quote.metadata?.exchangeRate);

  const pdfDoc = await PDFDocument.create();
  let page = pdfDoc.addPage([612, 792]); // Carta
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const black = rgb(0, 0, 0);

  const { width, height } = page.getSize();
  const margin = 50;
  const right = width - margin;
  let yPosition = height - margin;

  const money = (n: number) =>
    (Number(n) || 0).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const quoteNumber = quote.taxId || `000000${quote.id}`.slice(-6);
  const quoteDate = new Date(quote.date).toLocaleDateString("es-DO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

  // Izquierda: la empresa. Derecha: el documento, con medio ancho de página
  // como máximo para no invadir a la empresa.
  const leftStartY = yPosition;
  page.drawText("Daka Dominicana SRL", {
    x: margin,
    y: yPosition,
    size: 12,
    font: fontBold,
    color: black,
  });
  yPosition -= 15;
  page.drawText("Av. Universitaria Plaza Daka módulo 201", {
    x: margin,
    y: yPosition,
    size: 9,
    font,
    color: black,
  });
  yPosition -= 12;
  page.drawText("Teléfono: 829-758-9474 / 829-780-2848", {
    x: margin,
    y: yPosition,
    size: 9,
    font,
    color: black,
  });

  const rightW = width / 2 - margin;
  let rightYPosition = leftStartY;

  let documentLabel: string;
  if (documentType === "ORDER") {
    documentLabel = isSell ? "ORDEN DE VENTA" : "ORDEN DE COMPRA";
  } else {
    documentLabel = isSell ? "COTIZACION DE VENTA" : "COTIZACION DE COMPRA";
  }

  const rightLines = (
    text: string,
    f: typeof font,
    size: number,
    lh: number,
  ) => {
    const lines = wrapText(text, f, size, rightW);
    const last = dibujarLineas(page, lines, {
      x: right,
      y: rightYPosition,
      font: f,
      size,
      lineHeight: lh,
      align: "right",
    });
    rightYPosition = last;
  };

  rightLines(`${documentLabel} Nº${quoteNumber}`, fontBold, 11, 13);
  rightYPosition -= 15;

  page.drawText("De fecha", {
    x: width - margin - 200,
    y: rightYPosition,
    size: 9,
    font,
    color: black,
  });
  page.drawText(quoteDate, {
    x: width - margin - 80,
    y: rightYPosition,
    size: 9,
    font,
    color: black,
  });
  rightYPosition -= 12;
  page.drawText("Válido por 10 días", {
    x: width - margin - 200,
    y: rightYPosition,
    size: 9,
    font,
    color: black,
  });

  if (projectName) {
    rightYPosition -= 12;
    rightLines(`Proyecto: ${projectName}`, font, 9, 11);
  }
  if (category) {
    rightYPosition -= 12;
    rightLines(`Categoría: ${category}`, font, 9, 11);
  }

  yPosition = Math.min(yPosition, rightYPosition) - 30;

  const clientName =
    beneficiary?.name || `Beneficiario ${quote.beneficiaryId ?? ""}`;
  const clientPhone =
    beneficiary?.contacts?.find((c) => c.type === "phone")?.data || "";
  const clientAddress =
    beneficiary?.contacts?.find((c) => c.type === "address")?.data || "";

  page.drawText("A:", {
    x: margin,
    y: yPosition,
    size: 10,
    font: fontBold,
    color: black,
  });

  const clientX = margin + 30;
  const clientW = right - clientX;
  yPosition = dibujarLineas(
    page,
    wrapText(
      `[${quote.beneficiaryId ?? ""}]  ${clientName}`,
      font,
      10,
      clientW,
    ),
    { x: clientX, y: yPosition, font, size: 10, lineHeight: 12 },
  );

  if (clientPhone) {
    yPosition = dibujarLineas(
      page,
      wrapText(`TEL: ${clientPhone}`, font, 9, clientW),
      { x: clientX, y: yPosition - 15, font, size: 9, lineHeight: 11 },
    );
  }
  if (clientAddress) {
    yPosition = dibujarLineas(page, wrapText(clientAddress, font, 9, clientW), {
      x: clientX,
      y: yPosition - 15,
      font,
      size: 9,
      lineHeight: 11,
    });
  }

  if (documentType === "QUOTE" && !isSell) {
    yPosition -= 25;
    page.drawText("Favor cotizarnos lo siguiente:", {
      x: margin,
      y: yPosition,
      size: 10,
      font: fontBold,
      color: black,
    });
    yPosition -= 20;
  } else {
    yPosition -= 15;
  }

  page.drawLine({
    start: { x: margin, y: yPosition },
    end: { x: right, y: yPosition },
    thickness: 1,
    color: black,
  });
  yPosition -= 15;

  // Columnas con ancho propio y 4 pt de hueco; los importes van a la derecha.
  const cols = {
    ref: { x: margin, w: 24 },
    cod: { x: margin + 28, w: 32 },
    desc: { x: margin + 64, w: 170 },
    cant: { x: margin + 238, w: 34 },
    und: { x: margin + 276, w: 40 },
    precio: { x: margin + 320, w: 62 },
    itbis: { x: margin + 386, w: 62 },
    total: { x: margin + 452, w: 60 },
  };

  const drawTableHeader = (pg: typeof page, y: number) => {
    const head: [string, { x: number; w: number }, boolean?][] = [
      ["Ref.", cols.ref],
      ["Cod.", cols.cod],
      ["Descripcion", cols.desc],
      ["Cant", cols.cant],
      ["Und", cols.und],
      ["Precio", cols.precio, true],
      ["ITBIS", cols.itbis, true],
      ["Total", cols.total, true],
    ];
    for (const [label, c, derecha] of head) {
      dibujarAjustado(pg, label, {
        x: c.x,
        y,
        width: c.w,
        font: fontBold,
        size: 8,
        align: derecha ? "right" : "left",
      });
    }
    pg.drawLine({
      start: { x: margin, y: y - 15 },
      end: { x: right, y: y - 15 },
      thickness: 0.5,
      color: black,
    });
    return y - 30;
  };

  yPosition = drawTableHeader(page, yPosition);

  const flujo: Flujo = { page, y: yPosition };
  const minY = 70;
  const paginaY = height - margin - 30;
  const nuevaPagina = (f: Flujo) => {
    page = pdfDoc.addPage([612, 792]);
    f.page = page;
    f.y = drawTableHeader(page, height - margin);
  };

  let totalAmount = 0;
  let totalItbis = 0;

  elements.forEach((element, index) => {
    const itemSubtotal = (element.quantity ?? 0) * (element.price ?? 0);
    totalAmount += itemSubtotal;
    const rate = getTaxRateById(element.taxes?.[0]?.taxRateId ?? 0);
    const itemItbis = itemSubtotal * rate;
    totalItbis += itemItbis;

    const base = { font, size: 8 };
    const money8 = { ...base, align: "right" as const, minSize: 5 };
    const cells = [
      celdaAjustada(index + 1, { ...base, x: cols.ref.x, width: cols.ref.w }),
      celdaEnvuelta(element.resourceId ?? "", {
        ...base,
        x: cols.cod.x,
        width: cols.cod.w,
      }),
      celdaEnvuelta(element.description, {
        ...base,
        x: cols.desc.x,
        width: cols.desc.w,
      }),
      celdaAjustada(element.quantity ?? "", {
        ...base,
        x: cols.cant.x,
        width: cols.cant.w,
      }),
      celdaAjustada(element.unit, {
        ...base,
        x: cols.und.x,
        width: cols.und.w,
      }),
      celdaAjustada(money(element.price), {
        ...money8,
        x: cols.precio.x,
        width: cols.precio.w,
      }),
      celdaAjustada(money(itemItbis), {
        ...money8,
        x: cols.itbis.x,
        width: cols.itbis.w,
      }),
      celdaAjustada(money(itemSubtotal + itemItbis), {
        ...money8,
        x: cols.total.x,
        width: cols.total.w,
      }),
    ];
    dibujarFila(flujo, cells, { lineHeight: 10, minY, paginaY, nuevaPagina });
    flujo.y -= 5;
  });

  // Observaciones de la cotización, paginadas por su altura real.
  if (quote.notes?.trim()) {
    const notaPagina = (f: Flujo) => {
      page = pdfDoc.addPage([612, 792]);
      f.page = page;
      f.y = height - margin;
    };
    if (flujo.y - 40 < minY) notaPagina(flujo);
    flujo.page = page;
    dibujarAjustado(page, "Observaciones", {
      x: margin,
      y: flujo.y,
      width: right - margin,
      font: fontBold,
      size: 9,
    });
    flujo.y -= 12;
    dibujarFila(
      flujo,
      [
        celdaEnvuelta(quote.notes, {
          font,
          size: 9,
          x: margin,
          width: right - margin,
        }),
      ],
      {
        lineHeight: 11,
        minY,
        paginaY: height - margin,
        nuevaPagina: notaPagina,
      },
    );
    flujo.y -= 10;
  }

  // Totales y firmas: se calculan primero cuántas filas hay para saber si
  // el bloque entero cabe en lo que queda de la página.
  const is2PercentRetention =
    applyRetention && retentionRate > 0 && retentionRate < 0.1;
  const is10Percent =
    applyRetention && retentionRate >= 0.1 && retentionRate < 0.3;
  const grandTotal = totalAmount + totalItbis;
  const pct = `${(retentionRate * 100).toFixed(0)}%`;

  const totalRows: { label: string; amount: string; bold?: boolean }[] = [
    { label: `SUBTOTAL ${sim}`, amount: money(totalAmount) },
  ];
  if (totalItbis > 0 && !is2PercentRetention) {
    totalRows.push({ label: `ITBIS ${sim}`, amount: money(totalItbis) });
  }
  let finalTotal = grandTotal;
  if (applyRetention && retentionRate > 0) {
    if (is10Percent) {
      const isr = totalAmount * retentionRate;
      finalTotal = grandTotal - totalItbis - isr;
      totalRows.push(
        { label: "Total Facturado", amount: money(grandTotal), bold: true },
        { label: "Itbis Retenido", amount: `-${money(totalItbis)}` },
        { label: `ISR Retenido (${pct})`, amount: `-${money(isr)}` },
      );
    } else if (is2PercentRetention) {
      const isr = totalAmount * retentionRate;
      finalTotal = totalAmount - isr;
      totalRows.push({
        label: `ISR Retenido (${pct})`,
        amount: `-${money(isr)}`,
      });
    } else {
      const isr = totalItbis * retentionRate;
      finalTotal = grandTotal - isr;
      totalRows.push({
        label: `ISR Retenido (${pct})`,
        amount: `-${money(isr)}`,
      });
    }
  }

  const receivedByX = width / 2 + 20;
  const signLines = wrapText(
    `Realizado por: ${userName ?? ""}`,
    font,
    10,
    receivedByX - 8 - margin,
  );
  const blockHeight =
    40 +
    (signLines.length - 1) * 12 +
    15 +
    25 +
    totalRows.length * 18 +
    5 +
    (esUsd && tasaDoc > 0 ? 14 : 0);
  if (flujo.y - blockHeight < 45) {
    page = pdfDoc.addPage([612, 792]);
    flujo.y = height - margin;
    yPosition = flujo.y;
  } else {
    yPosition = flujo.y;
  }

  yPosition -= 40;
  const lastSignY = dibujarLineas(page, signLines, {
    x: margin,
    y: yPosition,
    font,
    size: 10,
    lineHeight: 12,
  });
  page.drawText("Recibido Por:", {
    x: receivedByX,
    y: yPosition,
    size: 10,
    font,
    color: black,
  });

  yPosition = lastSignY - 15;
  page.drawLine({
    start: { x: margin, y: yPosition },
    end: { x: right, y: yPosition },
    thickness: 0.5,
    color: black,
  });

  yPosition -= 25;
  const labelX = width - margin - 250;
  const labelW = 108;
  const amountX = labelX + labelW + 8;
  const amountW = right - amountX;
  const drawTotal = (
    label: string,
    amount: string,
    bold: boolean,
    size: number,
  ) => {
    const f = bold ? fontBold : font;
    dibujarAjustado(page, label, {
      x: labelX,
      y: yPosition + 5,
      width: labelW,
      font: f,
      size,
    });
    dibujarAjustado(page, amount, {
      x: amountX,
      y: yPosition + 5,
      width: amountW,
      font: f,
      size,
      align: "right",
      minSize: 6,
    });
    yPosition -= 18;
  };
  for (const r of totalRows) drawTotal(r.label, r.amount, !!r.bold, 10);
  drawTotal(
    is10Percent ? `TOTAL PAGO ${sim}` : `TOTAL ${sim}`,
    money(finalTotal),
    true,
    11,
  );

  // La línea de cierre va justo bajo la fila TOTAL.
  yPosition += 18;
  page.drawLine({
    start: { x: margin, y: yPosition },
    end: { x: right, y: yPosition },
    thickness: 1,
    color: black,
  });

  if (esUsd && tasaDoc > 0) {
    dibujarAjustado(
      page,
      `Tasa: RD$${money(tasaDoc)} por US$1 · Total en pesos: RD$${money(finalTotal * tasaDoc)}`,
      {
        x: margin,
        y: yPosition - 12,
        width: right - margin,
        font,
        size: 8,
        align: "right",
        minSize: 6,
      },
    );
  }

  const now = new Date();
  const printed = `Impreso al ${now.toLocaleDateString("es-DO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  })} ${now.toLocaleTimeString("es-DO", {
    hour: "2-digit",
    minute: "2-digit",
  })}`;
  pdfDoc.getPages().forEach((pg, i) => {
    const footer = `${printed}. Pág. ${String(i + 1).padStart(3, "0")}`;
    pg.drawText(footer, {
      x: right - font.widthOfTextAtSize(footer, 8),
      y: 30,
      size: 8,
      font,
      color: black,
    });
  });

  const pdfBytes = await pdfDoc.save();
  return {
    bytes: pdfBytes,
    filename: `${documentLabel}_${quoteNumber}_${clientName.replace(/\s+/g, "_")}.pdf`,
  };
}

export async function generateQuotePDF(data: QuotePDFData) {
  const { bytes, filename } = await construirQuotePDF(data);
  descargarPdf(bytes, filename);
}
