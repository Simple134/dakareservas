/**
 * Prueba de maquetación de los PDF: llama a cada generador con datos
 * sintéticos y falla si dos textos de una página se pisan, si un texto sale
 * del área segura o si queda una página sin texto.
 *
 *   npx tsx scripts/pdf-layout-check.ts [directorio-de-salida]
 *
 * Área segura: 36 pt a los lados y 24 pt arriba y abajo (el pie de los
 * documentos va a 30 pt del borde). Los PDF de jsPDF se miden en mm con el
 * mismo margen convertido.
 */
import fs from "node:fs";
import path from "node:path";
import { PDFDocument, PDFFont, PDFPage } from "pdf-lib";
import { jsPDF } from "jspdf";
import { sanitizePdfText } from "@/lib/pdfText";
import { construirQuotePDF } from "@/lib/generateQuotePDF";
import { construirInvoicePDF } from "@/lib/generateInvoicePDF";
import { construirCuentasPorCobrarPDF } from "@/lib/generateCuentasPorCobrarPDF";
import { construirCuentasPorPagarPDF } from "@/lib/generateCuentasPorPagarPDF";
import { construirEstadoCuentaLocalPDF } from "@/lib/generateEstadoCuentaLocalPDF";
import { construirLocalQuotePDF } from "@/src/lib/generateLocalQuotePDF";

const SALIDA =
  process.argv[2] ??
  "/private/tmp/claude-501/-Volumes-4TB-Documents-GitHub-personal-dakareservas/6f266005-8e66-46bc-8862-78c9dbeaf859/scratchpad/pdfs/";

const SAFE_X = 36;
const SAFE_Y = 24;
const TOL = 0.5;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
}
interface Pagina {
  w: number;
  h: number;
  safeX: number;
  safeY: number;
  boxes: Box[];
}
interface Ctx {
  paginas: Map<unknown, Pagina>;
  orden: unknown[];
  errores: string[];
}
let ctx: Ctx | null = null;

function paginaDe(
  key: unknown,
  w: number,
  h: number,
  safeX: number,
  safeY: number,
) {
  if (!ctx) throw new Error("sin contexto");
  let p = ctx.paginas.get(key);
  if (!p) {
    p = { w, h, safeX, safeY, boxes: [] };
    ctx.paginas.set(key, p);
    ctx.orden.push(key);
  }
  return p;
}

// ── pdf-lib: se envuelve el drawText ya parcheado por lib/pdfText ───────────
const addPage = PDFDocument.prototype.addPage;
PDFDocument.prototype.addPage = function (...args) {
  const page = addPage.apply(this, args);
  if (ctx) {
    const { width, height } = page.getSize();
    paginaDe(page, width, height, SAFE_X, SAFE_Y);
  }
  return page;
};

const drawText = PDFPage.prototype.drawText;
PDFPage.prototype.drawText = function (text, options) {
  if (ctx) {
    const page = this as unknown as { font?: PDFFont; fontSize?: number };
    const font = options?.font ?? page.font;
    const size = options?.size ?? page.fontSize ?? 24;
    const limpio = sanitizePdfText(String(text));
    if (/[\n\r\t]/.test(limpio)) {
      ctx.errores.push(
        `salto/tab en drawText: ${JSON.stringify(limpio.slice(0, 40))}`,
      );
    }
    if (options?.maxWidth)
      ctx.errores.push("drawText con maxWidth (no se mide)");
    if (font && limpio.trim()) {
      const w = font.widthOfTextAtSize(limpio, size);
      const h = font.heightAtSize(size);
      const alto = font.heightAtSize(size, { descender: false });
      const { width, height } = this.getSize();
      const y = options?.y ?? 0;
      paginaDe(this, width, height, SAFE_X, SAFE_Y).boxes.push({
        x: options?.x ?? 0,
        y: y - (h - alto),
        w,
        h,
        text: limpio,
      });
    }
  }
  return drawText.call(this, text, options);
};

// ── jsPDF: se envuelve `text` en cada instancia nueva (unidades en mm) ──────
const MM = 25.4 / 72;
const ids = new WeakMap<object, number>();
let siguienteId = 0;
const idDoc = (d: object) => {
  if (!ids.has(d)) ids.set(d, ++siguienteId);
  return ids.get(d);
};
(jsPDF.API as { events: unknown[] }).events.push([
  "initialized",
  function (this: jsPDF) {
    envolverJsPdf(this);
  },
]);

function envolverJsPdf(doc: jsPDF) {
  {
    const text = doc.text.bind(doc);
    (doc as unknown as { text: unknown }).text = (
      t: string | string[],
      x: number,
      y: number,
      opts?: { align?: string },
      ...rest: unknown[]
    ) => {
      if (ctx) {
        const lineas = Array.isArray(t) ? t : [t];
        if (Array.isArray(t) || String(t).includes("\n")) {
          ctx.errores.push("jsPDF.text con varias líneas (no se mide)");
        }
        const size = doc.getFontSize();
        const pagina = (
          doc.internal as unknown as {
            getCurrentPageInfo(): { pageNumber: number };
          }
        ).getCurrentPageInfo().pageNumber;
        const cw = doc.internal.pageSize.getWidth();
        const ch = doc.internal.pageSize.getHeight();
        const p = paginaDe(
          `${idDoc(doc)}:${pagina}`,
          cw,
          ch,
          SAFE_X * MM,
          SAFE_Y * MM,
        );
        for (const l of lineas) {
          const s = String(l);
          if (!s.trim()) continue;
          const w = doc.getTextWidth(s);
          const left =
            opts?.align === "right"
              ? x - w
              : opts?.align === "center"
                ? x - w / 2
                : x;
          p.boxes.push({
            x: left,
            y: ch - y - 0.207 * size * MM,
            w,
            h: 0.925 * size * MM,
            text: s,
          });
        }
      }
      return (text as (...a: unknown[]) => unknown)(t, x, y, opts, ...rest);
    };
  }
}

// ── análisis ────────────────────────────────────────────────────────────────
interface Resultado {
  choques: number;
  fuera: number;
  vacias: number;
  errores: number;
  cajas: number;
  detalle: string[];
}

function analizar(c: Ctx): Resultado {
  const r: Resultado = {
    choques: 0,
    fuera: 0,
    vacias: 0,
    errores: c.errores.length,
    cajas: 0,
    detalle: [...c.errores.slice(0, 3)],
  };
  c.orden.forEach((k, i) => {
    const p = c.paginas.get(k)!;
    r.cajas += p.boxes.length;
    if (p.boxes.length === 0) {
      r.vacias++;
      r.detalle.push(`pág ${i + 1}: sin texto`);
    }
    for (const b of p.boxes) {
      if (b.w <= 0) continue;
      if (
        b.x < p.safeX - TOL ||
        b.x + b.w > p.w - p.safeX + TOL ||
        b.y < p.safeY - TOL ||
        b.y + b.h > p.h - p.safeY + TOL
      ) {
        r.fuera++;
        if (r.detalle.length < 6)
          r.detalle.push(
            `pág ${i + 1}: fuera «${b.text.slice(0, 30)}» x=${b.x.toFixed(0)}..${(b.x + b.w).toFixed(0)} y=${b.y.toFixed(0)}`,
          );
      }
    }
    const bs = p.boxes.filter((b) => b.w > 0);
    for (let a = 0; a < bs.length; a++) {
      for (let d = a + 1; d < bs.length; d++) {
        const A = bs[a];
        const B = bs[d];
        const ox = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x);
        const oy = Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y);
        if (ox > TOL && oy > TOL) {
          r.choques++;
          if (r.detalle.length < 6)
            r.detalle.push(
              `pág ${i + 1}: «${A.text.slice(0, 22)}» x «${B.text.slice(0, 22)}»`,
            );
        }
      }
    }
  });
  if (c.orden.length === 0) r.detalle.push("no se registró ninguna página");
  return r;
}

// ── datos sintéticos ────────────────────────────────────────────────────────
const DESC_159517 =
  "LEVANTAMIENTODEOFERTAYDEMANDADELAZONAPROYECTO PLAZA DAKA II, LA VEGA";
const T120 = "X".repeat(120);
const T120b = "Wq".repeat(60);
const RAROS = "‪Niño añejo “comillas” ‘simples’ — guión 😀 ‬ñ á é í ó ú € •";
const MIL_PALABRAS = (n: number) =>
  Array.from({ length: n }, (_, i) => `palabra${i}`).join(" ");

type Caso = { nombre: string; datos: unknown };
type Variante = { id: string; casos: Caso[] };

// Quote / Invoice ------------------------------------------------------------
function el(i: number, o: Record<string, unknown> = {}) {
  return {
    id: i,
    pendingRecordId: 1,
    resourceId: 1000 + i,
    description: `Línea ${i} de prueba`,
    quantity: 2,
    unit: "UND",
    price: 1500.5,
    variation: 0,
    taxes: [
      {
        id: i,
        pendingRecordElementId: i,
        taxRateId: 1,
        isIncludedInPrice: false,
      },
    ],
    ...o,
  };
}
function benef(
  o: Record<string, unknown> = {},
  phone = "829-555-1234",
  address = "Calle Duarte 12, La Vega",
) {
  return {
    id: 77,
    name: "Constructora Juan Pérez SRL",
    taxId: "131234567",
    contacts: [
      { id: 1, beneficiaryId: 77, type: "phone", data: phone },
      { id: 2, beneficiaryId: 77, type: "address", data: address },
    ],
    ...o,
  };
}
function record(o: Record<string, unknown> = {}) {
  return {
    id: 159517,
    date: "2026-11-30",
    beneficiaryId: 77,
    type: "ORDER",
    isSell: 0,
    taxId: null,
    reference: "REF-1",
    paid: 500,
    dueToPay: 1000,
    amount: 0,
    subTotal: 0,
    taxes: 0,
    ...o,
  };
}
function docDatos(over: {
  elements: unknown[];
  rec?: Record<string, unknown>;
  ben?: unknown;
  extra?: Record<string, unknown>;
}) {
  return {
    quote: record(over.rec),
    invoice: record(over.rec),
    beneficiary: over.ben === undefined ? benef() : over.ben,
    elements: over.elements,
    payments: [],
    documentType: "ORDER",
    isSell: false,
    userName: "Josue Sánchez",
    projectName: "PLAZA DAKA II",
    category: "Mano de obra",
    ...over.extra,
  };
}
const RET = [0, 0.02, 0.1, 0.3];

function variantesDoc(): Variante[] {
  const v: Variante[] = [];
  v.push({
    id: "a-desc-159517",
    casos: [
      {
        nombre: "orden",
        datos: docDatos({
          elements: [el(1, { description: DESC_159517, unit: "UND" })],
        }),
      },
      {
        nombre: "factura-venta",
        datos: docDatos({
          elements: [el(1, { description: DESC_159517 })],
          rec: { type: "INVOICE", isSell: 1, taxId: "FAC-0000159" },
          extra: { isSell: true, documentType: "QUOTE" },
        }),
      },
      {
        nombre: "factura-historica-b01",
        datos: docDatos({
          elements: [el(1, { description: DESC_159517 })],
          rec: { type: "INVOICE", isSell: 1, taxId: "B0100000159" },
          extra: { isSell: true, documentType: "QUOTE" },
        }),
      },
      {
        nombre: "factura-e32-con-notas",
        datos: docDatos({
          elements: [el(1, { description: DESC_159517 })],
          rec: {
            type: "INVOICE",
            isSell: 1,
            taxId: "E320000000001",
            notes: `${"Pago acordado en tres cuotas, sujeto a entrega de planos. ".repeat(40)}\nLínea aparte con LEVANTAMIENTODEOFERTAPRELIMINARDEOBRASYMOVIMIENTODETIERRAS`,
          },
          extra: { isSell: true, documentType: "QUOTE" },
        }),
      },
    ],
  });
  const payB = [
    {
      id: 1,
      type: "PAYMENT",
      amount: 100,
      date: "2026-11-30",
      paymentMethod: "TRANSFER",
      currency: "DOP",
      reference: T120b,
    },
  ];
  v.push({
    id: "b-token-120",
    casos: RET.map((r) => ({
      nombre: `ret${r}`,
      datos: docDatos({
        elements: [
          el(1, { description: T120, unit: T120b, resourceId: 123456789012 }),
        ],
        rec: { reference: T120, taxId: T120b },
        ben: benef({ name: T120, taxId: T120b }, T120b, T120),
        extra: {
          userName: T120,
          projectName: T120b,
          category: T120,
          payments: payB,
          applyRetention: r > 0,
          retentionRate: r,
          isSell: r !== 0.1,
        },
      }),
    })),
  });
  v.push({
    id: "c-saltos-tab",
    casos: [
      {
        nombre: "nl-tab",
        datos: docDatos({
          elements: [
            el(1, {
              description:
                "Línea uno\nLínea\tdos\r\ntres\t\t\tcuatro con bastante texto para que parta " +
                MIL_PALABRAS(8),
              unit: "M\n2",
            }),
          ],
          ben: benef(
            { name: "Juan\nPérez\tSRL" },
            "829\t555\n1234",
            "Calle 1\nEsq. 2\tLa Vega",
          ),
        }),
      },
    ],
  });
  v.push({
    id: "d-60-lineas",
    casos: RET.map((r) => ({
      nombre: `ret${r}`,
      datos: docDatos({
        elements: Array.from({ length: 60 }, (_, i) =>
          el(i + 1, {
            description:
              i % 7 === 0 ? MIL_PALABRAS(10) : `Material ${i} cemento gris`,
            quantity: i + 0.25,
          }),
        ),
        extra: {
          applyRetention: r > 0,
          retentionRate: r,
          payments: Array.from({ length: 25 }, (_, i) => ({
            id: i,
            type: "PAYMENT",
            amount: 100 + i,
            date: "2026-11-30",
            paymentMethod: "CASH",
            currency: "DOP",
            reference: `R${i}`,
          })),
        },
      }),
    })),
  });
  v.push({
    id: "e-30-renglones-final",
    casos: Array.from({ length: 60 }, (_, k) => ({
      nombre: `k${k}`,
      datos: docDatos({
        elements: [
          ...Array.from({ length: k }, (_, i) => el(i + 1)),
          el(k + 1, { description: MIL_PALABRAS(120) }),
        ],
        extra: {
          applyRetention: true,
          retentionRate: 0.1,
          payments: [
            {
              id: 1,
              type: "PAYMENT",
              amount: 5,
              date: "2026-11-30",
              paymentMethod: "CARD",
              currency: "DOP",
            },
          ],
        },
      }),
    })),
  });
  v.push({
    id: "f-montos-12-digitos",
    casos: RET.map((r) => ({
      nombre: `ret${r}`,
      datos: docDatos({
        elements: [
          el(1, { price: 999999999999.99, quantity: 1234567.891 }),
          el(2, { price: 0.01, quantity: 0.333333 }),
        ],
        rec: { paid: 999999999999.99, dueToPay: 999999999999.99 },
        extra: {
          applyRetention: r > 0,
          retentionRate: r,
          payments: [
            {
              id: 1,
              type: "PAYMENT",
              amount: 999999999999.99,
              date: "2026-11-30",
              paymentMethod: "TRANSFER",
              currency: "DOP",
            },
          ],
        },
      }),
    })),
  });
  v.push({
    id: "h-usd-con-tasa",
    casos: [
      ...RET.map((r) => ({
        nombre: `ret${r}`,
        datos: docDatos({
          elements: [
            el(1, { price: 999999999999.99, quantity: 1234 }),
            el(2, { price: 1250.5, quantity: 3 }),
          ],
          rec: {
            currency: "USD",
            metadata: { exchangeRate: 62.8123 },
            paid: 500,
            dueToPay: 1000,
          },
          extra: { applyRetention: r > 0, retentionRate: r },
        }),
      })),
      ...Array.from({ length: 40 }, (_, k) => ({
        nombre: `k${k}`,
        datos: docDatos({
          elements: Array.from({ length: k }, (_, i) => el(i + 1)),
          rec: { currency: "USD", metadata: { exchangeRate: 62.8 } },
          extra: { applyRetention: true, retentionRate: 0.1 },
        }),
      })),
    ],
  });
  v.push({
    id: "g-vacios-nulos",
    casos: [
      {
        nombre: "vacios",
        datos: docDatos({
          elements: [
            el(1, { description: "", unit: "", resourceId: undefined }),
          ],
          rec: { reference: "", taxId: "" },
          ben: benef({ name: "", taxId: "" }, "", ""),
          extra: { userName: "", projectName: "", category: "" },
        }),
      },
      {
        nombre: "nulos",
        datos: docDatos({
          elements: [
            el(1, {
              description: null,
              unit: null,
              comment: null,
              resourceId: null,
              taxes: undefined,
            }),
          ],
          rec: { reference: null, taxId: null, beneficiaryId: null },
          ben: null,
          extra: {
            userName: null,
            projectName: null,
            category: null,
            payments: undefined,
          },
        }),
      },
      { nombre: "sin-lineas", datos: docDatos({ elements: [] }) },
    ],
  });
  v.push({
    id: "h-caracteres-raros",
    casos: [
      {
        nombre: "raros",
        datos: docDatos({
          elements: [el(1, { description: RAROS, unit: RAROS })],
          rec: { reference: RAROS },
          ben: benef({ name: RAROS }, RAROS, RAROS),
          extra: { userName: RAROS, projectName: RAROS, category: RAROS },
        }),
      },
    ],
  });
  // Factura por segmentos: presupuesto con zonas, partidas largas, indirecto y una línea suelta.
  const partida = (id: string, codigo: string, descripcion: string) => ({
    id,
    codigo,
    descripcion,
    cantidad: 3,
    unidad: "M2",
    precioUnitario: 1500.5,
  });
  const presupuesto = {
    version: 1,
    moneda: "DOP",
    zonas: [
      {
        id: "z1",
        nombre: "Movimiento de tierras y preliminares del terreno",
        partidas: Array.from({ length: 14 }, (_, i) =>
          partida(
            `a${i}`,
            `P${String(i + 1).padStart(2, "0")}`,
            i === 2 ? DESC_159517 : `Excavación tipo ${i + 1} con equipo`,
          ),
        ),
      },
      {
        id: "z2",
        nombre: "Estructura",
        partidas: Array.from({ length: 12 }, (_, i) =>
          partida(`b${i}`, `P${i + 20}`, `Hormigón armado columna ${i + 1}`),
        ),
      },
      {
        id: "z3",
        nombre: "Vacía sin líneas",
        partidas: [partida("c0", "P90", "No facturada")],
      },
    ],
    indirectos: [
      {
        id: "i1",
        nombre: "Dirección técnica",
        porcentaje: 10,
        base: "directos",
      },
      { id: "i2", nombre: "Imprevistos", porcentaje: 3.5, base: "directos" },
    ],
  };
  const lineaPres = (i: number, comment: string, over = {}) =>
    el(i, {
      comment,
      description: comment.split(" · ")[1] ?? comment,
      ...over,
    });
  const elementosPres = [
    ...presupuesto.zonas[1].partidas.map((p, i) =>
      lineaPres(100 + i, `${p.codigo} · ${p.descripcion}`),
    ),
    ...presupuesto.zonas[0].partidas.map((p, i) =>
      lineaPres(i + 1, `${p.codigo} · ${p.descripcion}`),
    ),
    lineaPres(200, "Pago a cuenta de obra", { description: T120 }),
    lineaPres(201, "Dirección técnica"),
    lineaPres(202, "Imprevistos"),
  ];
  v.push({
    id: "i-presupuesto",
    casos: [
      {
        nombre: "sin-partidas-resueltas",
        datos: docDatos({
          elements: [lineaPres(1, "Título genérico")],
          rec: { type: "INVOICE", isSell: 1 },
          extra: { isSell: true, presupuesto },
        }),
      },
      {
        nombre: "por-segmentos",
        datos: docDatos({
          elements: elementosPres,
          rec: { type: "INVOICE", isSell: 1, taxId: "E310000000001" },
          extra: { isSell: true, presupuesto },
        }),
      },
    ],
  });
  return v;
}

// Cuentas por cobrar / pagar -------------------------------------------------
function fila(o: Record<string, unknown> = {}) {
  return {
    fecha: "30/11/2026",
    descripcion: "Cuota 3 del local",
    montoTotal: 12000.5,
    montoAplicado: 4000,
    balancePendiente: 8000.5,
    ...o,
  };
}
function cuentas(
  rows: unknown[],
  projectName = "PLAZA DAKA II",
  totals?: Record<string, number>,
) {
  return {
    projectName,
    rows,
    totals: totals ?? {
      montoTotal: 12000.5 * rows.length,
      montoAplicado: 4000 * rows.length,
      balancePendiente: 8000.5 * rows.length,
    },
  };
}
const BIG = 999999999999.99;
function variantesCuentas(): Variante[] {
  return [
    {
      id: "a-desc-159517",
      casos: [
        {
          nombre: "x",
          datos: cuentas([fila({ descripcion: DESC_159517 })], "PLAZA DAKA II"),
        },
      ],
    },
    {
      id: "b-token-120",
      casos: [
        {
          nombre: "x",
          datos: cuentas([fila({ descripcion: T120, fecha: T120b })], T120),
        },
      ],
    },
    {
      id: "c-saltos-tab",
      casos: [
        {
          nombre: "x",
          datos: cuentas(
            [
              fila({
                descripcion: "uno\ndos\ttres\r\ncuatro " + MIL_PALABRAS(6),
                fecha: "30\n11",
              }),
            ],
            "PLAZA\nDAKA\tII",
          ),
        },
      ],
    },
    {
      id: "d-60-lineas",
      casos: [
        {
          nombre: "x",
          datos: cuentas(
            Array.from({ length: 60 }, (_, i) =>
              fila({
                descripcion: i % 5 === 0 ? MIL_PALABRAS(15) : `Factura ${i}`,
              }),
            ),
          ),
        },
      ],
    },
    {
      id: "e-30-renglones-final",
      casos: Array.from({ length: 60 }, (_, k) => ({
        nombre: `k${k}`,
        datos: cuentas([
          ...Array.from({ length: k }, (_, i) =>
            fila({ descripcion: `Factura ${i}` }),
          ),
          fila({ descripcion: MIL_PALABRAS(120) }),
        ]),
      })),
    },
    {
      id: "f-montos-12-digitos",
      casos: [
        {
          nombre: "x",
          datos: cuentas(
            [
              fila({
                montoTotal: BIG,
                montoAplicado: BIG,
                balancePendiente: BIG,
              }),
            ],
            "PLAZA DAKA II",
            {
              montoTotal: BIG * 3,
              montoAplicado: BIG * 3,
              balancePendiente: BIG * 3,
            },
          ),
        },
      ],
    },
    {
      id: "g-vacios-nulos",
      casos: [
        {
          nombre: "vacios",
          datos: cuentas([fila({ descripcion: "", fecha: "" })], ""),
        },
        {
          nombre: "nulos",
          datos: cuentas(
            [fila({ descripcion: null, fecha: null })],
            null as never,
          ),
        },
        { nombre: "sin-filas", datos: cuentas([]) },
      ],
    },
    {
      id: "h-caracteres-raros",
      casos: [
        {
          nombre: "x",
          datos: cuentas([fila({ descripcion: RAROS, fecha: RAROS })], RAROS),
        },
      ],
    },
  ];
}

// Estado de cuenta de local ---------------------------------------------------
function filaE(o: Record<string, unknown> = {}) {
  return {
    pagoId: "p1",
    appDataId: null,
    documento: "RIRD-0000031",
    metodo: "Transferencia",
    tasa: 58.5,
    descripcion: "Cuota 3",
    monto: 1000,
    moneda: "USD",
    fecha: "2026-11-30",
    montoTotal: 100000,
    montoAplicado: 1000,
    balance: 99000,
    comprobante: null,
    ...o,
  };
}
function estado(
  filas: unknown[],
  o: Record<string, unknown> = {},
  cliente: unknown = {
    nombre: "Juan Pérez",
    identificacion: "001-1234567-8",
    email: "a@b.com",
  },
) {
  return {
    localId: 203,
    nombre: "Local 203",
    codigo: "M-203",
    nivel: 2,
    area: 45.5,
    precioM2: 2500,
    valor: 113750,
    moneda: "USD",
    cliente,
    filas,
    totalRecibido: 1000 * (filas as unknown[]).length,
    pendiente: 99000,
    progreso: 10,
    recibido: { USD: 0, DOP: 0 },
    ...o,
  };
}
const LOGO = fs.readFileSync(
  path.join(process.cwd(), "public/pdf/logo-daka.png"),
);
function variantesEstado(): Variante[] {
  const wrap = (e: unknown, proyecto?: string) => ({
    estado: e,
    opciones: { proyecto, logo: LOGO },
  });
  return [
    {
      id: "a-desc-159517",
      casos: [
        {
          nombre: "x",
          datos: wrap(
            estado([filaE({ descripcion: DESC_159517 })]),
            "PLAZA DAKA II",
          ),
        },
      ],
    },
    {
      id: "b-token-120",
      casos: [
        {
          nombre: "x",
          datos: wrap(
            estado(
              [
                filaE({
                  descripcion: T120,
                  metodo: T120b,
                  documento: T120,
                  fecha: T120b,
                }),
              ],
              { codigo: T120b },
              { nombre: T120, identificacion: T120b, email: T120 },
            ),
            T120,
          ),
        },
      ],
    },
    {
      id: "c-saltos-tab",
      casos: [
        {
          nombre: "x",
          datos: wrap(
            estado(
              [
                filaE({
                  descripcion: "uno\ndos\ttres\r\ncuatro " + MIL_PALABRAS(6),
                  metodo: "Trans\nferencia\tx",
                }),
              ],
              {},
              { nombre: "Juan\nPérez", identificacion: "1\t2", email: "" },
            ),
            "PLAZA\nDAKA",
          ),
        },
      ],
    },
    {
      id: "d-60-lineas",
      casos: [
        {
          nombre: "x",
          datos: wrap(
            estado(
              Array.from({ length: 60 }, (_, i) =>
                filaE({
                  descripcion: i % 5 === 0 ? MIL_PALABRAS(15) : `Pago ${i}`,
                  moneda: i % 2 ? "DOP" : "USD",
                }),
              ),
              {},
            ),
            "PLAZA DAKA II",
          ),
        },
      ],
    },
    {
      id: "e-30-renglones-final",
      casos: Array.from({ length: 60 }, (_, k) => ({
        nombre: `k${k}`,
        datos: wrap(
          estado([
            ...Array.from({ length: k }, (_, i) =>
              filaE({ descripcion: `Pago ${i}` }),
            ),
            filaE({ descripcion: MIL_PALABRAS(120) }),
          ]),
          "PLAZA DAKA II",
        ),
      })),
    },
    {
      id: "f-montos-12-digitos",
      casos: [
        {
          nombre: "x",
          datos: wrap(
            estado(
              [
                filaE({
                  montoTotal: BIG,
                  montoAplicado: BIG,
                  balance: BIG,
                  monto: BIG,
                  moneda: "DOP",
                  tasa: 58.123,
                }),
              ],
              {
                valor: BIG,
                precioM2: BIG,
                area: 1234567.891,
                totalRecibido: BIG,
                pendiente: BIG,
              },
            ),
            "PLAZA DAKA II",
          ),
        },
      ],
    },
    {
      id: "g-vacios-nulos",
      casos: [
        {
          nombre: "vacios",
          datos: wrap(
            estado(
              [
                filaE({
                  descripcion: "",
                  metodo: "",
                  documento: "",
                  tasa: null,
                }),
              ],
              {},
              null,
            ),
          ),
        },
        {
          nombre: "nulos",
          datos: wrap(
            estado(
              [
                filaE({
                  descripcion: null,
                  metodo: null,
                  documento: null,
                  tasa: null,
                }),
              ],
              {},
              null,
            ),
          ),
        },
        { nombre: "sin-filas", datos: wrap(estado([]), "") },
      ],
    },
    {
      id: "h-caracteres-raros",
      casos: [
        {
          nombre: "x",
          datos: wrap(
            estado(
              [filaE({ descripcion: RAROS, metodo: RAROS, documento: RAROS })],
              { codigo: RAROS },
              { nombre: RAROS, identificacion: RAROS, email: "" },
            ),
            RAROS,
          ),
        },
      ],
    },
  ];
}

// Cotización de local (jsPDF) -------------------------------------------------
function cuota(i: number, o: Record<string, unknown> = {}) {
  return {
    number: i,
    dueDate: "2026-12-30",
    amount: 1500.5,
    description: `Cuota ${i}`,
    ...o,
  };
}
function localQ(o: {
  cuotas: unknown[];
  name?: string | null;
  taxId?: string | null;
  project?: string;
  total?: number;
  price?: number;
  area?: number;
  sep?: number;
  notes?: string;
}) {
  return {
    localData: {
      id: 203,
      level: 2,
      area_mt2: o.area ?? 45.5,
      price_per_mt2: o.price ?? 2500,
      total_value: o.total ?? 113750,
      status: "DISPONIBLE",
    },
    beneficiary:
      o.name === null
        ? null
        : {
            id: 1,
            name: o.name ?? "Juan Pérez",
            taxId: o.taxId === undefined ? "001-1234567-8" : o.taxId,
          },
    projectName: o.project ?? "PLAZA DAKA II",
    paymentPlan: {
      separation10: o.sep ?? 11375,
      separation45: o.sep ?? 51187.5,
      remainingCapital: 1,
      numberOfInstallments: o.cuotas.length,
      installmentAmount: 1,
      installments: o.cuotas,
    },
    notes: o.notes,
    quotationDate: "2026-11-30",
  };
}
function variantesLocal(): Variante[] {
  return [
    {
      id: "a-desc-159517",
      casos: [
        {
          nombre: "x",
          datos: localQ({
            cuotas: [cuota(1)],
            project: "PLAZA DAKA II, LA VEGA",
          }),
        },
      ],
    },
    {
      id: "b-token-120",
      casos: [
        {
          nombre: "x",
          datos: localQ({
            cuotas: [cuota(1, { dueDate: T120 })],
            name: T120,
            taxId: T120b,
            project: T120,
          }),
        },
      ],
    },
    {
      id: "c-saltos-tab",
      casos: [
        {
          nombre: "x",
          datos: localQ({
            cuotas: [cuota(1, { dueDate: "30\n12\t2026" })],
            name: "Juan\nPérez\tSRL",
            taxId: "1\n2",
            project: "PLAZA\nDAKA",
          }),
        },
      ],
    },
    {
      id: "d-60-lineas",
      casos: [
        {
          nombre: "x",
          datos: localQ({
            cuotas: Array.from({ length: 60 }, (_, i) => cuota(i + 1)),
          }),
        },
      ],
    },
    {
      id: "f-montos-12-digitos",
      casos: [
        {
          nombre: "x",
          datos: localQ({
            cuotas: [cuota(1, { amount: BIG }), cuota(2, { amount: BIG })],
            total: BIG,
            price: BIG,
            area: 1234567.891,
            sep: BIG,
          }),
        },
      ],
    },
    {
      id: "g-vacios-nulos",
      casos: [
        {
          nombre: "vacios",
          datos: localQ({
            cuotas: [cuota(1, { dueDate: "" })],
            name: "",
            taxId: "",
            project: "",
          }),
        },
        {
          nombre: "nulos",
          datos: localQ({
            cuotas: [cuota(1, { dueDate: null })],
            name: null,
            project: null as never,
          }),
        },
        { nombre: "sin-cuotas", datos: localQ({ cuotas: [] }) },
      ],
    },
    {
      id: "i-observaciones",
      casos: [
        {
          nombre: "larga",
          datos: localQ({
            cuotas: [cuota(1), cuota(2)],
            notes: `${"Entrega sujeta a firma del contrato de promesa. ".repeat(30)}\nLínea aparte con LEVANTAMIENTODEOFERTAPRELIMINARDEOBRASYMOVIMIENTODETIERRASYMAS`,
          }),
        },
        {
          nombre: "larga-con-60-cuotas",
          datos: localQ({
            cuotas: Array.from({ length: 60 }, (_, i) => cuota(i + 1)),
            notes: "Nota de varias líneas. ".repeat(80),
          }),
        },
      ],
    },
    {
      id: "h-caracteres-raros",
      casos: [
        {
          nombre: "x",
          datos: localQ({
            cuotas: [cuota(1, { dueDate: RAROS })],
            name: RAROS,
            taxId: RAROS,
            project: RAROS,
          }),
        },
      ],
    },
  ];
}

// ── ejecución ───────────────────────────────────────────────────────────────
type Bytes = Uint8Array | ArrayBuffer;
const generadores: {
  id: string;
  variantes: Variante[];
  run: (d: never) => Promise<Bytes>;
}[] = [
  {
    id: "quote",
    variantes: variantesDoc(),
    run: async (d) => (await construirQuotePDF(d)).bytes,
  },
  {
    id: "invoice",
    variantes: variantesDoc(),
    run: async (d) => (await construirInvoicePDF(d)).bytes,
  },
  {
    id: "cobrar",
    variantes: variantesCuentas(),
    run: async (d) => (await construirCuentasPorCobrarPDF(d)).bytes,
  },
  {
    id: "pagar",
    variantes: variantesCuentas(),
    run: async (d) => (await construirCuentasPorPagarPDF(d)).bytes,
  },
  {
    id: "estado-local",
    variantes: variantesEstado(),
    run: async (d: { estado: never; opciones: never }) =>
      construirEstadoCuentaLocalPDF(d.estado, d.opciones),
  },
  {
    id: "cotizacion-local",
    variantes: variantesLocal(),
    run: async (d) => (await construirLocalQuotePDF(d)).bytes,
  },
];

async function main() {
  fs.mkdirSync(SALIDA, { recursive: true });
  for (const f of fs.readdirSync(SALIDA)) {
    if (/__.*\.pdf$/.test(f)) fs.unlinkSync(path.join(SALIDA, f));
  }
  const totales: Record<string, number> = {};
  let fallos = 0;
  for (const g of generadores) {
    totales[g.id] = 0;
    for (const v of g.variantes) {
      const agg: Resultado = {
        choques: 0,
        fuera: 0,
        vacias: 0,
        errores: 0,
        cajas: 0,
        detalle: [],
      };
      let guardado = false;
      const casosFallidos: string[] = [];
      for (const caso of v.casos) {
        ctx = { paginas: new Map(), orden: [], errores: [] };
        let bytes: Bytes | null = null;
        let r: Resultado;
        try {
          bytes = await g.run(caso.datos as never);
          r = analizar(ctx);
          if (r.cajas === 0) {
            r.errores++;
            r.detalle.push("0 cajas registradas: medición rota");
          }
        } catch (e) {
          r = {
            choques: 0,
            fuera: 0,
            vacias: 0,
            errores: 1,
            cajas: 0,
            detalle: [`EXCEPCIÓN: ${(e as Error).message.slice(0, 80)}`],
          };
        }
        ctx = null;
        const mal = r.choques + r.fuera + r.vacias + r.errores > 0;
        // En barridos se guarda el primer caso que falla; si no falla ninguno, el último.
        const esUltimo = caso === v.casos[v.casos.length - 1];
        if (bytes && ((mal && !guardado) || (!guardado && esUltimo))) {
          const nombre = `${g.id}__${v.id}${v.casos.length > 1 ? `__${caso.nombre}` : ""}.pdf`;
          fs.writeFileSync(
            path.join(SALIDA, nombre),
            bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes,
          );
          guardado = true;
        }
        agg.choques += r.choques;
        agg.fuera += r.fuera;
        agg.vacias += r.vacias;
        agg.errores += r.errores;
        agg.cajas += r.cajas;
        if (mal) {
          casosFallidos.push(caso.nombre);
          if (agg.detalle.length < 4)
            agg.detalle.push(`[${caso.nombre}] ${r.detalle[0] ?? ""}`);
        }
      }
      const mal = agg.choques + agg.fuera + agg.vacias + agg.errores > 0;
      if (mal) fallos++;
      totales[g.id] += agg.choques;
      console.log(
        `${mal ? "FALLA" : "ok   "} ${g.id.padEnd(16)} ${v.id.padEnd(22)} choques=${agg.choques} fuera=${agg.fuera} vacias=${agg.vacias} errores=${agg.errores} casos_fallidos=${casosFallidos.length}/${v.casos.length}`,
      );
      for (const d of agg.detalle) console.log(`        ${d}`);
    }
  }
  console.log("\nChoques por generador:", JSON.stringify(totales));
  console.log(`PDF en ${SALIDA}`);
  console.log(
    fallos
      ? `FALLO: ${fallos} variantes con problemas`
      : "OK: 0 choques, 0 fuera de márgenes",
  );
  process.exit(fallos ? 1 : 0);
}

main();
