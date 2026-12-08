import { Beneficiary } from "@/src/types/erp";
import {
  descargarPdf,
  fitText,
  sanitizePdfText,
  wrapText,
} from "@/lib/pdfText";

interface LocalData {
  id: number;
  level: number;
  area_mt2: number;
  price_per_mt2: number;
  total_value: number;
  currency?: "USD" | "DOP";
  separation_10?: number;
  separation_45?: number;
  status: string;
}

interface PaymentPlan {
  separation10: number;
  separation45: number;
  remainingCapital: number;
  numberOfInstallments: number;
  installmentAmount: number;
  installments: {
    number: number;
    dueDate: string;
    amount: number;
    description: string;
  }[];
}

interface GenerateLocalQuotePDFParams {
  localData: LocalData;
  beneficiary: Beneficiary | null;
  projectName: string;
  paymentPlan: PaymentPlan;
  notes?: string;
  quotationDate?: string; // Optional, can default to now if not provided, but usually passed
}

export const construirLocalQuotePDF = async ({
  localData,
  beneficiary,
  projectName,
  paymentPlan,
  notes,
  quotationDate = new Date().toISOString(),
}: GenerateLocalQuotePDFParams) => {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF();

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat("es-ES", {
      style: "currency",
      currency: localData.currency ?? "USD",
      minimumFractionDigits: 2,
    }).format(Number(amount) || 0);
  };

  const primaryBlue: [number, number, number] = [7, 35, 75]; // #07234B
  const lightGray: [number, number, number] = [240, 240, 240];
  const darkGray: [number, number, number] = [64, 64, 64];

  // Anchos en mm; los tamaños de letra, en pt. Mide con la fuente activa.
  const medir = {
    widthOfTextAtSize: (t: string, size: number) =>
      (doc.getStringUnitWidth(t) * size) / doc.internal.scaleFactor,
  };
  const PAGE_BOTTOM = 285;
  const LEFT = 15;
  const RIGHT = 195;

  // Una línea dentro de una columna: baja el tamaño y, si no cabe, recorta.
  const fit = (
    text: unknown,
    x: number,
    y: number,
    width: number,
    size: number,
    align: "left" | "right" = "left",
  ) => {
    doc.setFontSize(size);
    const f = fitText(text, medir, size, width);
    doc.setFontSize(f.size);
    if (f.text) {
      doc.text(
        f.text,
        align === "right" ? x + width : x,
        y,
        align === "right" ? { align: "right" } : undefined,
      );
    }
    doc.setFontSize(size);
  };

  // Varias líneas con tope: lo que sobra se recorta con «...» en la última.
  const lineas = (text: unknown, size: number, width: number, max: number) => {
    doc.setFontSize(size);
    const todas = wrapText(text, medir, size, width);
    if (todas.length <= max) return todas;
    const resto = todas.slice(max - 1).join(" ");
    return [
      ...todas.slice(0, max - 1),
      fitText(resto, medir, size, width, { minSize: size }).text,
    ];
  };

  const texto = (v: unknown) => sanitizePdfText(String(v ?? ""));

  doc.setFillColor(...primaryBlue);
  doc.rect(0, 0, 210, 40, "F");

  doc.setFontSize(24);
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.text("DAKA", 15, 20);

  doc.setFontSize(10);
  doc.setFont("helvetica", "normal");
  doc.text("DAKA DOMINICANA LTD.", 15, 27);
  doc.text("Av. 33 Guerrero 1102 Plaza", 15, 32);
  doc.text("Teléfono: 849-804-3500 y", 15, 37);

  // El nombre del proyecto ocupa la mitad derecha del banner, hasta 4 líneas.
  doc.setFont("helvetica", "bold");
  lineas(texto(projectName).toUpperCase(), 12, 80, 4).forEach((l, i) => {
    doc.text(l, 115, 17 + i * 6);
  });

  doc.setFillColor(...primaryBlue);
  doc.rect(15, 45, 180, 8, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(11);
  fit(`COTIZACIÓN DE LOCAL ${localData.id}`, 20, 50, 170, 11);

  // Cliente: cada dato ocupa las líneas que necesite y empuja lo que sigue.
  doc.setTextColor(...darkGray);
  let y = 60;
  doc.setFont("helvetica", "bold");
  doc.text("CLIENTE:", 20, y);
  doc.setFont("helvetica", "normal");
  const nombre = lineas(beneficiary?.name, 11, 150, 3);
  nombre.forEach((l, i) => doc.text(l, 45, y + i * 5));
  y += (nombre.length - 1) * 5;

  if (beneficiary?.taxId) {
    y += 6;
    doc.text("CÉDULA:", 20, y);
    const cedula = lineas(beneficiary.taxId, 11, 150, 2);
    cedula.forEach((l, i) => doc.text(l, 45, y + i * 5));
    y += (cedula.length - 1) * 5;
  }

  y += 6;
  doc.text("COTIZADO:", 20, y);
  fit(new Date(quotationDate).toLocaleDateString("es-DO"), 45, y, 150, 11);

  y += 8;
  doc.setFont("helvetica", "bold");
  doc.text("ACTIVIDAD DE LOCAL:", 20, y);
  doc.setFont("helvetica", "normal");
  const actividad: [string, string][] = [
    ["PRECIO M/2:", formatCurrency(localData.price_per_mt2)],
    ["M/2:", (Number(localData.area_mt2) || 0).toFixed(2)],
    ["VALOR EN US$:", formatCurrency(localData.total_value)],
  ];
  y += 12;
  for (const [etiqueta, valor] of actividad) {
    doc.text(etiqueta, 20, y);
    fit(valor, 70, y, RIGHT - 70, 11);
    y += 6;
  }

  y += 0;
  doc.setFillColor(...primaryBlue);
  doc.rect(15, y, 180, 8, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.text("MÉTODO DE PAGO PARA CAPITAL: US$", 20, y + 5);

  doc.setTextColor(...darkGray);
  doc.setFont("helvetica", "normal");
  y += 15;
  doc.text(`SEPARACIÓN (10%):`, 20, y);
  fit(formatCurrency(paymentPlan.separation10), 80, y, RIGHT - 80, 11);

  y += 6;
  doc.text(`COMPLETIVO (45%):`, 20, y);
  fit(formatCurrency(paymentPlan.separation45), 80, y, RIGHT - 80, 11);

  // Columnas de la tabla de cuotas; los importes van a la derecha.
  const C_FECHA = { x: 20, w: 40 };
  const C_ESPEC = { x: 64, w: 40 };
  const C_CUOTA = { x: 108, w: 20 };
  const C_TOTAL = { x: 132, w: 61 };

  const cabeceraCuotas = (top: number) => {
    doc.setFillColor(...lightGray);
    doc.rect(15, top, 180, 8, "F");
    doc.setTextColor(...darkGray);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text("FECHA DE PAGO", C_FECHA.x, top + 5);
    doc.text("ESPECIFICACION", C_ESPEC.x, top + 5);
    doc.text("CUOTA", C_CUOTA.x, top + 5);
    doc.text("TOTAL US$", C_TOTAL.x + C_TOTAL.w, top + 5, { align: "right" });
    doc.setFont("helvetica", "normal");
    return top + 10;
  };

  y = cabeceraCuotas(y + 10);

  paymentPlan.installments.forEach((installment) => {
    if (y > 270) {
      doc.addPage();
      y = cabeceraCuotas(15);
    }

    fit(installment.dueDate, C_FECHA.x, y, C_FECHA.w, 11);
    doc.text(`CUOTA`, C_ESPEC.x, y);
    fit(installment.number, C_CUOTA.x, y, C_CUOTA.w, 11);
    fit(
      formatCurrency(installment.amount),
      C_TOTAL.x,
      y,
      C_TOTAL.w,
      11,
      "right",
    );

    y += 6;
  });

  y += 5;
  if (y + 8 > PAGE_BOTTOM) {
    doc.addPage();
    y = 15;
  }
  doc.setFillColor(...primaryBlue);
  doc.rect(LEFT, y, 180, 8, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.text("TOTAL:", C_CUOTA.x, y + 5);
  fit(
    formatCurrency(localData.total_value),
    C_TOTAL.x,
    y + 5,
    C_TOTAL.w,
    11,
    "right",
  );

  // Observaciones: se parten al ancho y paginan línea a línea.
  if (notes?.trim()) {
    y += 14;
    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...darkGray);
    if (y + 12 > PAGE_BOTTOM) {
      doc.addPage();
      y = 20;
    }
    doc.text("OBSERVACIONES:", 20, y);
    doc.setFont("helvetica", "normal");
    y += 6;
    for (const linea of wrapText(notes, medir, 10, RIGHT - 20 - 5)) {
      if (y > PAGE_BOTTOM) {
        doc.addPage();
        y = 20;
        doc.setFontSize(10);
        doc.setFont("helvetica", "normal");
        doc.setTextColor(...darkGray);
      }
      doc.text(linea, 20, y);
      y += 5;
    }
  }

  return {
    bytes: new Uint8Array(doc.output("arraybuffer")),
    filename: `Cotizacion_Local_${localData.id}_${beneficiary?.name || "Cliente"}.pdf`,
  };
};

export const generateLocalQuotePDF = async (
  params: GenerateLocalQuotePDFParams,
) => {
  const { bytes, filename } = await construirLocalQuotePDF(params);
  descargarPdf(bytes, filename);
};
