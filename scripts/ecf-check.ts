/* Comprueba el armado del e-CF (Pronesoft) y la firma del webhook. Solo lógica pura.
 * Uso: npx tsx scripts/ecf-check.ts (sale con código 1 si algo falla) */
import { createHash, createHmac } from "node:crypto";
import {
  armarEcf,
  type EntradaEcf,
  type LineaEcf,
} from "../src/lib/pronesoft/payload";
import { firmaValida } from "../src/lib/pronesoft/webhook";

let fallos = 0;
const ok = (nombre: string, cond: boolean, detalle = "") => {
  if (!cond) fallos++;
  console.log(`${cond ? "ok " : "FALLA"} ${nombre}${cond ? "" : ` ${detalle}`}`);
};

const itbis = (rate: number, includedInPrice = false) => ({
  slug: "ITBIS",
  rate,
  includedInPrice,
});
const linea = (over: Partial<LineaEcf> = {}): LineaEcf => ({
  description: "Reserva de local",
  quantity: 1,
  price: 100,
  variation: 0,
  taxes: [itbis(0.18)],
  ...over,
});
const base = (over: Partial<EntradaEcf> = {}): EntradaEcf => ({
  tipo: "31",
  moneda: "DOP",
  esVenta: true,
  fecha: "2026-12-09",
  compradorNombre: "Cliente SRL",
  compradorTaxId: "132139313",
  clientTaxId: null,
  lineas: [linea()],
  totalEsperado: 118,
  ...over,
});
const primero = (r: ReturnType<typeof armarEcf>) =>
  r.ok ? (r.payload.items as Record<string, unknown>[])[0] : null;

// ITBIS fuera del precio: 100 + 18 % = 118
let r = armarEcf(base());
ok("ITBIS aparte: unitPrice 118.00", r.ok && primero(r)?.unitPrice === "118.00");
ok("ITBIS aparte: indicador 1 y taxedAmountIndicator", r.ok && primero(r)?.billingIndicator === "1" && r.payload.taxedAmountIndicator === "1");
ok("tipo de ítem 2 y crédito", r.ok && primero(r)?.type === "2" && r.payload.paymentType === "2");

// ITBIS incluido en el precio: 118 queda 118
r = armarEcf(base({ lineas: [linea({ price: 118, taxes: [itbis(0.18, true)] })] }));
ok("ITBIS incluido: unitPrice 118.00, total 118", r.ok && primero(r)?.unitPrice === "118.00" && r.total === 118);

// 16 %
r = armarEcf(base({ lineas: [linea({ taxes: [itbis(0.16)] })], totalEsperado: 116 }));
ok("ITBIS 16 %: indicador 2, 116.00", r.ok && primero(r)?.billingIndicator === "2" && primero(r)?.unitPrice === "116.00");

// Exento (sin impuestos): sin taxedAmountIndicator
r = armarEcf(base({ lineas: [linea({ taxes: [] })], totalEsperado: 100 }));
ok("Exento: indicador 4 sin taxedAmountIndicator", r.ok && primero(r)?.billingIndicator === "4" && !("taxedAmountIndicator" in r.payload));

// Mezcla gravado + exento
r = armarEcf(base({ lineas: [linea(), linea({ taxes: [] })], totalEsperado: 218 }));
ok("Mezcla gravado y exento rechazada", !r.ok);

// Cantidad > 1
r = armarEcf(base({ lineas: [linea({ quantity: 3 })], totalEsperado: 354 }));
ok("Cantidad 3: total 354", r.ok && r.total === 354);

// E31 sin RNC
r = armarEcf(base({ compradorTaxId: null }));
ok("E31 sin RNC rechazado", !r.ok);
r = armarEcf(base({ compradorTaxId: "123" }));
ok("E31 con RNC corto rechazado", !r.ok);

// clientTaxId manda sobre el de la ficha
r = armarEcf(base({ clientTaxId: "001-1234567-8", compradorTaxId: "132139313" }));
ok("clientTaxId tiene prioridad", r.ok && (r.payload.buyer as { taxId: string }).taxId === "00112345678");

// E32
r = armarEcf(base({ tipo: "32", compradorTaxId: null }));
ok("E32 consumidor final", r.ok && JSON.stringify(r.payload.buyer) === '{"name":"CONSUMIDOR FINAL"}');
r = armarEcf(base({ tipo: "32", compradorTaxId: null, lineas: [linea({ price: 250_000 / 1.18 })], totalEsperado: 250_000 }));
ok("E32 >= 250k sin comprador rechazado", !r.ok);
r = armarEcf(base({ tipo: "32", lineas: [linea({ price: 250_000 / 1.18 })], totalEsperado: 250_000 }));
ok("E32 >= 250k con comprador acepta", r.ok);

// Rechazos
r = armarEcf(base({ moneda: "USD" }));
ok("USD rechazado", !r.ok);
r = armarEcf(base({ lineas: [linea({ taxes: [{ slug: "ISC", rate: 0.1, includedInPrice: false }] })] }));
ok("ISC rechazado", !r.ok);
r = armarEcf(base({ lineas: [linea({ taxes: [itbis(0.18), { slug: "CDT", rate: 0.02, includedInPrice: false }] })] }));
ok("ITBIS + CDT rechazado", !r.ok);
r = armarEcf(base({ lineas: [linea({ variation: "10%" })] }));
ok("Descuento rechazado", !r.ok);
r = armarEcf(base({ totalEsperado: 120 }));
ok("Total distinto rechazado", !r.ok);
r = armarEcf(base({ totalEsperado: 118.01 }));
ok("Diferencia de 0.01 tolerada", r.ok);
r = armarEcf(base({ esVenta: false }));
ok("Compra rechazada", !r.ok);

// Nombre cortado a 80
r = armarEcf(base({ lineas: [linea({ description: "x".repeat(120) })] }));
ok("Nombre truncado a 80", r.ok && String(primero(r)?.name).length === 80);

// Firma del webhook
const cuerpo = JSON.stringify({ event: "document.status_changed", businessRnc: "132139313" });
const firmar = (clave: string) => `sha256=${createHmac("sha256", clave).update(cuerpo).digest("hex")}`;
const derivado = createHash("sha256").update("secreto132139313").digest("hex");
ok("Firma con secreto plano", firmaValida(cuerpo, firmar("secreto"), "secreto", "132139313"));
ok("Firma con secreto derivado", firmaValida(cuerpo, firmar(derivado), "secreto", "132139313"));
ok("Derivado sin RNC rechazado", !firmaValida(cuerpo, firmar(derivado), "secreto"));
ok("Firma errónea rechazada", !firmaValida(cuerpo, firmar("otro"), "secreto", "132139313"));
ok("Sin cabecera rechazada", !firmaValida(cuerpo, null, "secreto"));
ok("Firma de largo distinto rechazada", !firmaValida(cuerpo, "sha256=abcd", "secreto"));

console.log(fallos ? `\n${fallos} fallo(s)` : "\ntodo ok");
process.exit(fallos ? 1 : 0);
