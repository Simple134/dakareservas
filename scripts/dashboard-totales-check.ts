/* Comprueba los totales del dashboard con datos sintéticos.
 * Uso: npx tsx scripts/dashboard-totales-check.ts */
import {
  calcularTotales,
  PROYECTOS_DE_PRUEBA,
} from "../src/lib/dashboard/totales";
import type { Division, PendingRecord } from "../src/types/erp";

let fallos = 0;
const igual = (nombre: string, real: unknown, esperado: unknown) => {
  const ok = Math.abs(Number(real) - Number(esperado)) < 1e-6;
  if (!ok) fallos++;
  console.log(
    `${ok ? "OK  " : "FAIL"} ${nombre}${ok ? "" : ` (real ${real}, esperado ${esperado})`}`,
  );
};

let n = 0;
const factura = (p: Record<string, unknown>): PendingRecord =>
  ({
    id: ++n,
    divisionId: 1,
    isSell: 1,
    currency: "DOP",
    state: "PENDING",
    amount: 0,
    subTotal: 0,
    taxes: 0,
    paid: 0,
    dueToPay: 0,
    ...p,
  }) as unknown as PendingRecord;
const division = (id: number): Division =>
  ({
    id,
    name: `P${id}`,
    type: "PROJECT",
    metadata: {},
  }) as unknown as Division;

const divisiones = [division(1), division(183)];
const items = [
  factura({ subTotal: 100, taxes: 18, amount: 118, paid: 18, dueToPay: 100 }),
  factura({ divisionId: 183, subTotal: 50, amount: 50, dueToPay: -779.64 }),
  // Archivado: no está en `divisions`.
  factura({ divisionId: 700, subTotal: 10, amount: 10, dueToPay: 10 }),
  factura({ currency: "USD", subTotal: 1, amount: 1, dueToPay: 1, paid: 0 }),
  // Prueba: fuera de todo.
  factura({ divisionId: 869, subTotal: 9999, dueToPay: 9999, paid: 9999 }),
  // Compras.
  factura({
    isSell: 0,
    subTotal: 40,
    taxes: 7,
    amount: 47,
    paid: 7,
    dueToPay: 40,
  }),
  factura({ isSell: 0, divisionId: 700, subTotal: 5, amount: 5, dueToPay: 5 }),
] as PendingRecord[];

const locales = {
  1: { cobrado: 300, pendiente: 700, valor: 1000, vendidos: 2 },
};
const t = calcularTotales(items, divisiones, locales);

igual(
  "PROYECTOS_DE_PRUEBA no incluye 871",
  PROYECTOS_DE_PRUEBA.has(871) ? 1 : 0,
  0,
);
igual("registros sin pruebas", t.records.length, 6);
igual("facturas de venta", t.salesCount, 4);
igual("ventas + compras", t.invoiceCount, 6);
igual("salesNet (USD a 62.8, sin locales)", t.salesNet, 100 + 50 + 10 + 62.8);
igual("purchasesNet", t.purchasesNet, 45);
igual("margen", t.grossMargin, 222.8 - 45);
igual(
  "por cobrar facturas (negativo tal cual)",
  t.toChargeInvoices,
  100 - 779.64 + 10 + 62.8,
);
igual("por cobrar suma locales", t.toCharge, t.toChargeInvoices + 700);
igual("conteo pendiente (dueToPay > 0)", t.toChargeCount, 3);
igual("archivado por cobrar (700 no activa, 183 sí)", t.toChargeArchived, 10);
igual("por pagar", t.toPay, 45);
igual("archivado por pagar", t.toPayArchived, 5);
igual("conteo por pagar", t.toPayCount, 2);
igual("cobrado facturas", t.collectedInvoices, 18);
igual("cobrado suma locales", t.collected, 318);
igual("pagado", t.paid, 7);
igual("ITBIS cobrado", t.taxesCollected, 18);
igual("ITBIS pagado", t.taxesPaid, 7);
const p1 = t.projects.find((p) => p.id === 1)!;
igual("proyecto: cobrado incluye locales", p1.collected, 318);
igual("proyecto: valor vendido", p1.soldValue, 1000);
igual("proyecto: vendidos", p1.soldCount, 2);
igual("proyecto: facturado sin locales", p1.invoiced, 118 + 62.8);

const vacias = calcularTotales(items, []);
igual("divisions vacío: nada archivado (cobrar)", vacias.toChargeArchived, 0);
igual("divisions vacío: nada archivado (pagar)", vacias.toPayArchived, 0);
igual(
  "divisions vacío: sigue en el total",
  vacias.toChargeInvoices,
  t.toChargeInvoices,
);

if (fallos) {
  console.error(`${fallos} fallos`);
  process.exit(1);
}
