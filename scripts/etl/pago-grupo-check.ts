// Comprueba el reparto de pagos en grupo: npx tsx scripts/etl/pago-grupo-check.ts
import {
  ErrorValidacionPago,
  repartirPago,
} from "../../src/lib/pagos/repartir";

let fallos = 0;
const igual = (nombre: string, real: unknown, esperado: unknown) => {
  const ok = JSON.stringify(real) === JSON.stringify(esperado);
  if (!ok) fallos++;
  console.log(`${ok ? "OK  " : "FALLO"} ${nombre}`);
  if (!ok)
    console.log(
      "  real:",
      JSON.stringify(real),
      "\n  esperado:",
      JSON.stringify(esperado),
    );
};
const montos = (r: { id: number; monto: number }[]) =>
  r.map((p) => [p.id, p.monto]);

const base = [
  { id: 3, fecha: "2026-03-01", pendiente: 50 },
  { id: 1, fecha: "2026-01-01", pendiente: 100 },
  { id: 2, fecha: "2026-01-01", pendiente: 25.5 },
];

igual(
  "total (sin monto): más antigua primero, mismo día por id",
  montos(repartirPago(base)),
  [
    [1, 100],
    [2, 25.5],
    [3, 50],
  ],
);
igual("parcial: 110 → 100, 10, 0", montos(repartirPago(base, 110)), [
  [1, 100],
  [2, 10],
  [3, 0],
]);
igual(
  "parcial: restantes",
  repartirPago(base, 110).map((p) => p.restante),
  [0, 15.5, 50],
);

const tres = [
  { id: 1, fecha: "2026-01-01", pendiente: 33.33 },
  { id: 2, fecha: "2026-01-02", pendiente: 33.33 },
  { id: 3, fecha: "2026-01-03", pendiente: 33.34 },
];
const cent = repartirPago(tres, 100);
igual("centavos: 100 entre 33.33/33.33/33.34", montos(cent), [
  [1, 33.33],
  [2, 33.33],
  [3, 33.34],
]);
igual(
  "centavos: suma exacta",
  Math.round(cent.reduce((s, p) => s + p.monto * 100, 0)),
  10000,
);
igual(
  "decimales flotantes: 0.1 + 0.2",
  montos(
    repartirPago(
      [
        { id: 1, fecha: "a", pendiente: 0.1 },
        { id: 2, fecha: "b", pendiente: 0.2 },
      ],
      0.3,
    ),
  ),
  [
    [1, 0.1],
    [2, 0.2],
  ],
);

const rechaza = (nombre: string, f: () => unknown) => {
  try {
    f();
    fallos++;
    console.log(`FALLO ${nombre}: no lanzó`);
  } catch (e) {
    const ok = e instanceof ErrorValidacionPago;
    if (!ok) fallos++;
    console.log(`${ok ? "OK  " : "FALLO"} ${nombre} (${(e as Error).message})`);
  }
};
rechaza("sobrepago", () => repartirPago(base, 175.51));
rechaza("monto 0", () => repartirPago(base, 0));
rechaza("monto negativo", () => repartirPago(base, -5));
rechaza("monto NaN", () => repartirPago(base, NaN));
rechaza("factura sin saldo", () =>
  repartirPago([{ id: 1, fecha: "a", pendiente: 0 }], 1),
);
igual(
  "pago exacto al total no rechaza",
  montos(repartirPago(base, 175.5)).length,
  3,
);

console.log(fallos ? `\n${fallos} fallo(s)` : "\nTodo en orden");
process.exit(fallos ? 1 : 0);
