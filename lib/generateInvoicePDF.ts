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
  PaymentRecord,
} from "@/src/types/erp";
import { getTaxRateById } from "@/lib/taxRates";

interface InvoicePDFData {
  invoice: InvoiceItem;
  beneficiary: Beneficiary | null;
  elements: PendingRecordElement[];
  payments?: PaymentRecord[];
  isSell?: boolean;
  userName: string;
  applyRetention?: boolean;
  retentionRate?: number;
  projectName?: string;
  category?: string;
}

export async function construirInvoicePDF(data: InvoicePDFData) {
  const {
    invoice,
    beneficiary,
    elements,
    payments = [],
    isSell = true,
    applyRetention = false,
    retentionRate = 0,
    projectName = "",
    category = "",
  } = data;

  const pdfDoc = await PDFDocument.create();
  let page = pdfDoc.addPage([612, 792]); // Carta
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const black = rgb(0, 0, 0);

  const { width, height } = page.getSize();
  const margin = 50;
  const right = width - margin;
  const contentW = right - margin;
  let yPosition = height - margin;

  const money = (n: number) =>
    (Number(n) || 0).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const internalNumber = `0000000${invoice.id}`.slice(-8);
  // En ventas el taxId es el NCF; el RNC del cliente vive en metadata.clientTaxId.
  const ncf = isSell ? invoice.taxId || "" : "";
  const rncCliente =
    (invoice.metadata?.clientTaxId as string | undefined) ||
    beneficiary?.taxId ||
    "";
  const invoiceNumber = isSell
    ? internalNumber
    : invoice.taxId || internalNumber;
  const invoicePrefix = isSell ? "FAVE" : "FACO";
  const fullInvoiceNumber = `${invoicePrefix}-${invoiceNumber}`;

  const invoiceDate = new Date(invoice.date).toLocaleDateString("es-DO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

  const centered = (text: string, y: number, f: typeof font, size: number) => {
    const w = Math.min(f.widthOfTextAtSize(text, size), contentW);
    dibujarAjustado(page, text, {
      x: width / 2 - w / 2,
      y,
      width: w,
      font: f,
      size,
    });
  };
  centered("DAKA DOMINICANA SRL", yPosition, fontBold, 12);
  yPosition -= 15;
  centered("Av. Universitaria Plaza Daka modulo 201", yPosition, font, 9);
  yPosition -= 12;
  centered("Telefono: 849-885-2555 / 829-673-6200", yPosition, font, 9);
  yPosition -= 12;
  centered("RNC: 132139313", yPosition, font, 9);
  yPosition -= 30;

  // Cada dato de la cabecera se parte al ancho de la página y deja 15 pt
  // bajo su última línea.
  const emit = (text: string, f: typeof font, size: number) => {
    const last = dibujarLineas(page, wrapText(text, f, size, contentW), {
      x: margin,
      y: yPosition,
      font: f,
      size,
      lineHeight: size + 2,
    });
    yPosition = last - 15;
  };

  // Leyenda según el comprobante: E31 y B (histórico) dan crédito fiscal; E32 es
  // consumo; FAC- es numeración interna sin valor fiscal.
  if (isSell && ncf) {
    const leyenda = ncf.startsWith("E32")
      ? "FACTURA DE CONSUMO ELECTRÓNICA"
      : ncf.startsWith("E") || ncf.startsWith("B")
        ? "FACTURA VÁLIDA PARA CRÉDITO FISCAL"
        : "FACTURA";
    const etiqueta = ncf.startsWith("E")
      ? "e-NCF"
      : ncf.startsWith("B")
        ? "NCF"
        : "No.";
    emit(leyenda, fontBold, 10);
    emit(`${etiqueta}: ${ncf}`, fontBold, 10);
  }

  const clientName =
    beneficiary?.name || `Beneficiario ${invoice.beneficiaryId ?? ""}`;
  emit(fullInvoiceNumber, font, 10);
  emit(`Emisión : ${invoiceDate}`, font, 9);
  emit(`Cliente: ${clientName}`, font, 9);
  emit(`RNC: ${rncCliente}`, font, 9);
  if (invoice.reference) emit(`Nº Comprobante: ${invoice.reference}`, font, 9);
  emit(`Tipo: Factura de ${isSell ? "Venta" : "Compra"}`, font, 9);
  if (projectName) emit(`Proyecto: ${projectName}`, font, 9);
  if (category) emit(`Categoría: ${category}`, font, 9);

  yPosition += 15 - 25;

  const drawDashedLine = (y: number) => {
    const dashLength = 5;
    const gapLength = 3;
    let currentX = margin;
    while (currentX < right) {
      page.drawLine({
        start: { x: currentX, y },
        end: { x: Math.min(currentX + dashLength, right), y },
        thickness: 0.5,
        color: black,
      });
      currentX += dashLength + gapLength;
    }
  };

  drawDashedLine(yPosition);
  yPosition -= 15;

  // Columnas con ancho propio; los importes van a la derecha.
  const colDesc = { x: margin, w: 312 };
  const colItbis = { x: margin + 316, w: 96 };
  const colTotal = { x: margin + 416, w: 96 };

  const drawTableHeader = (y: number) => {
    dibujarAjustado(page, "Descripción", {
      x: colDesc.x,
      y,
      width: colDesc.w,
      font: fontBold,
      size: 9,
    });
    dibujarAjustado(page, "ITBIS", {
      x: colItbis.x,
      y,
      width: colItbis.w,
      font: fontBold,
      size: 9,
      align: "right",
    });
    dibujarAjustado(page, "Impreso", {
      x: colTotal.x,
      y,
      width: colTotal.w,
      font: fontBold,
      size: 9,
      align: "right",
    });
    return y - 15;
  };
  yPosition = drawTableHeader(yPosition);

  const flujo: Flujo = { page, y: yPosition };
  const minY = 60;
  const nuevaPagina = (f: Flujo) => {
    page = pdfDoc.addPage([612, 792]);
    f.page = page;
    f.y = height - margin;
  };
  const nuevaPaginaTabla = (f: Flujo) => {
    nuevaPagina(f);
    f.y = drawTableHeader(f.y);
  };

  let subtotal = 0;
  let totalItbis = 0;

  elements.forEach((element) => {
    const itemSubtotal = (element.quantity ?? 0) * (element.price ?? 0);
    subtotal += itemSubtotal;
    const rate = getTaxRateById(element.taxes?.[0]?.taxRateId ?? 0);
    const itemItbis = itemSubtotal * rate;
    totalItbis += itemItbis;

    const base = { font, size: 9 };
    dibujarFila(
      flujo,
      [
        celdaEnvuelta(element.description, {
          ...base,
          x: colDesc.x,
          width: colDesc.w,
        }),
        celdaAjustada(`$${money(itemItbis)}`, {
          ...base,
          x: colItbis.x,
          width: colItbis.w,
          align: "right",
          minSize: 6,
        }),
        celdaAjustada(`$${money(itemSubtotal + itemItbis)}`, {
          ...base,
          x: colTotal.x,
          width: colTotal.w,
          align: "right",
          minSize: 6,
        }),
      ],
      {
        lineHeight: 11,
        minY,
        paginaY: height - margin - 15,
        nuevaPagina: nuevaPaginaTabla,
      },
    );
    flujo.y -= 4;
  });

  // Totales: se arma la lista de filas para medir el bloque y no partirlo.
  const is2PercentRetention =
    applyRetention && retentionRate > 0 && retentionRate < 0.1;
  const is10Percent =
    applyRetention && retentionRate >= 0.1 && retentionRate < 0.3;
  const pct = `${(retentionRate * 100).toFixed(0)}%`;

  type Fila = {
    label?: string;
    amount?: string;
    bold?: boolean;
    size?: number;
    adv: number;
    dashed?: boolean;
  };
  const filas: Fila[] = [
    { label: "SUBTOTAL", amount: `RD$${money(subtotal)}`, adv: 15 },
  ];
  if (totalItbis > 0 && !is2PercentRetention) {
    filas.push({ label: "ITBIS", amount: `RD$${money(totalItbis)}`, adv: 20 });
  }
  let itbisRetenido = 0;
  let retentionAmount = 0;
  if (applyRetention && retentionRate > 0) {
    if (is10Percent) {
      itbisRetenido = totalItbis;
      retentionAmount = subtotal * retentionRate;
      filas.push(
        {
          label: "Total Facturado",
          amount: `RD$${money(subtotal + totalItbis)}`,
          bold: true,
          adv: 18,
        },
        {
          label: "Itbis Retenido",
          amount: `-RD$${money(itbisRetenido)}`,
          adv: 18,
        },
        {
          label: `ISR Retenido (${pct})`,
          amount: `-RD$${money(retentionAmount)}`,
          adv: 20,
        },
      );
    } else {
      // Desde 30% el ISR se calcula sobre el ITBIS; por debajo de 10%, sobre el subtotal.
      retentionAmount =
        (retentionRate >= 0.3 ? totalItbis : subtotal) * retentionRate;
      filas.push({
        label: `ISR Retenido (${pct})`,
        amount: `-RD$${money(retentionAmount)}`,
        adv: 20,
      });
    }
  }
  let finalTotal = subtotal + totalItbis;
  if (applyRetention && retentionRate > 0) {
    if (is10Percent) finalTotal -= itbisRetenido + retentionAmount;
    else if (is2PercentRetention) finalTotal = subtotal - retentionAmount;
    else finalTotal -= retentionAmount;
  }
  filas.push(
    { dashed: true, adv: 20 },
    {
      label: is10Percent ? "TOTAL PAGO" : "TOTAL",
      amount: `RD$${money(finalTotal)}`,
      bold: true,
      size: 11,
      adv: 15,
    },
  );
  if (invoice.paid > 0) {
    filas.push({
      label: "PAGADO",
      amount: `RD$${money(invoice.paid)}`,
      adv: 15,
    });
    if (invoice.dueToPay > 0) {
      filas.push({
        label: "PENDIENTE",
        amount: `RD$${money(invoice.dueToPay)}`,
        bold: true,
        adv: 15,
      });
    }
  }

  const bloque = 10 + 20 + filas.reduce((a, f) => a + f.adv, 0);
  if (flujo.y - bloque < 50) nuevaPagina(flujo);
  yPosition = flujo.y - 10;
  drawDashedLine(yPosition);
  yPosition -= 20;

  const labelX = width - margin - 200;
  const labelW = 96;
  const amountX = labelX + labelW + 4;
  const amountW = right - amountX;
  for (const f of filas) {
    if (f.dashed) {
      drawDashedLine(yPosition);
    } else {
      const fnt = f.bold ? fontBold : font;
      dibujarAjustado(page, f.label, {
        x: labelX,
        y: yPosition,
        width: labelW,
        font: fnt,
        size: f.size ?? 10,
      });
      dibujarAjustado(page, f.amount, {
        x: amountX,
        y: yPosition,
        width: amountW,
        font: fnt,
        size: f.size ?? 10,
        align: "right",
        minSize: 6,
      });
    }
    yPosition -= f.adv;
  }
  flujo.page = page;
  flujo.y = yPosition;

  if (payments.length > 0) {
    flujo.y -= 5;
    if (flujo.y - 40 < 50) nuevaPagina(flujo);
    drawDashedLine(flujo.y);
    flujo.y -= 15;
    dibujarAjustado(page, "DETALLE DE PAGOS", {
      x: margin,
      y: flujo.y,
      width: contentW,
      font: fontBold,
      size: 9,
    });
    flujo.y -= 12;

    const payMethodLabel = (method: string) => {
      if (method === "CASH") return "Efectivo";
      if (method === "TRANSFER") return "Transferencia";
      if (method === "CARD") return "Tarjeta";
      return method ?? "";
    };

    payments.forEach((payment) => {
      const payDate = new Date(payment.date).toLocaleDateString("es-DO", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
      const method = payMethodLabel(payment.paymentMethod as string);
      const ref = payment.reference ? ` · ${payment.reference}` : "";
      dibujarFila(
        flujo,
        [
          celdaEnvuelta(`${payDate}  ${method}${ref}`, {
            font,
            size: 8,
            x: margin,
            width: amountX - 8 - margin,
            color: rgb(0.3, 0.3, 0.3),
          }),
          celdaAjustada(`RD$${money(payment.amount)}`, {
            font,
            size: 8,
            x: amountX,
            width: amountW,
            align: "right",
            color: rgb(0.1, 0.5, 0.1),
          }),
        ],
        { lineHeight: 10, minY: 50, paginaY: height - margin, nuevaPagina },
      );
      flujo.y -= 2;
    });
  }

  if (invoice.notes?.trim()) {
    flujo.y -= 5;
    if (flujo.y - 40 < 50) nuevaPagina(flujo);
    flujo.page = page;
    drawDashedLine(flujo.y);
    flujo.y -= 15;
    dibujarAjustado(page, "NOTAS", {
      x: margin,
      y: flujo.y,
      width: contentW,
      font: fontBold,
      size: 9,
    });
    flujo.y -= 12;
    dibujarFila(
      flujo,
      [
        celdaEnvuelta(invoice.notes, {
          font,
          size: 9,
          x: margin,
          width: contentW,
        }),
      ],
      { lineHeight: 11, minY: 50, paginaY: height - margin, nuevaPagina },
    );
    flujo.y -= 5;
  }

  drawDashedLine(flujo.y);

  const pdfBytes = await pdfDoc.save();
  return {
    bytes: pdfBytes,
    filename: `${fullInvoiceNumber}_${clientName.replace(/\s+/g, "_")}.pdf`,
  };
}

export async function generateInvoicePDF(data: InvoicePDFData) {
  const { bytes, filename } = await construirInvoicePDF(data);
  descargarPdf(bytes, filename);
}
