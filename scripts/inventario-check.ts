/* Comprueba el valor del inventario de locales por moneda y estado.
 * Uso: npx tsx scripts/inventario-check.ts */
import { valorDeInventario } from "../src/lib/locales/inventario";
import type { AppData } from "../src/types/erp";

const l = (
  id: number,
  status: string,
  total_value: number,
  currency?: string,
) => ({ data: { id, status, total_value, currency } }) as unknown as AppData;

let fallos = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fallos++;
  console.log(`${c ? "OK  " : "FAIL"} ${m}`);
};

const r = valorDeInventario([
  l(1, "VENDIDO", 100, "USD"),
  l(2, "DISPONIBLE", 50, "USD"),
  l(3, "RESERVADO", 20, "USD"),
  l(4, "BLOQUEADO", 5, "USD"),
  l(5, "VENDIDO", 6000, "DOP"),
  l(6, "DISPONIBLE", 3000, "DOP"),
  l(7, "DISPONIBLE", 10),
]);
const usd = r.find((x) => x.moneda === "USD")!;
const dop = r.find((x) => x.moneda === "DOP")!;
ok(r.length === 2, "dos monedas separadas");
ok(
  usd.total.monto === 185 && usd.total.cantidad === 5,
  "USD total, con local sin moneda como USD",
);
ok(usd.vendido.monto === 100 && usd.vendido.cantidad === 1, "USD vendido");
ok(
  usd.porVender.monto === 85 && usd.porVender.cantidad === 4,
  "USD por vender",
);
ok(
  usd.porEstado.DISPONIBLE.monto === 60 &&
    usd.porEstado.RESERVADO.monto === 20 &&
    usd.porEstado.BLOQUEADO.cantidad === 1,
  "USD desglose por estado",
);
ok(
  dop.total.monto === 9000 &&
    dop.vendido.monto === 6000 &&
    dop.porVender.monto === 3000,
  "DOP separado",
);

const m = valorDeInventario(
  [l(9, "DISPONIBLE", 7)],
  new Map([[9, "DOP" as const]]),
);
ok(m.length === 1 && m[0].moneda === "DOP", "moneda deducida por la cuenta");
ok(valorDeInventario([]).length === 0, "lista vacía");

if (fallos) process.exit(1);
