/* Comprueba las fechas y el lote de los pagos recurrentes.
 * Uso: npx tsx scripts/recurrencia-check.ts */
import {
  loteDeVencimientos,
  primerVencimientoDesde,
  type CalendarioRecurrente,
} from "../src/lib/pagos/recurrencia";

let fallos = 0;
const igual = (nombre: string, real: unknown, esperado: unknown) => {
  const r = JSON.stringify(real);
  const e = JSON.stringify(esperado);
  const ok = r === e;
  if (!ok) fallos++;
  console.log(`${ok ? "OK  " : "FAIL"} ${nombre}${ok ? "" : ` (real ${r}, esperado ${e})`}`);
};

const plan = (p: Partial<CalendarioRecurrente>): CalendarioRecurrente => ({
  frequency: "mensual",
  start_date: "2026-01-31",
  end_date: null,
  next_due: "2026-01-31",
  ...p,
});

const m = loteDeVencimientos(plan({}), "2026-05-01");
igual("mensual desde el 31", m.fechas, ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
igual("mensual: siguiente conserva el 31", m.siguiente, "2026-05-31");

const q = loteDeVencimientos(
  plan({ frequency: "quincenal", start_date: "2026-01-01", next_due: "2026-01-01" }),
  "2026-02-01",
);
igual("quincenal cada 15 días", q.fechas, ["2026-01-01", "2026-01-16", "2026-01-31"]);
igual("quincenal siguiente", q.siguiente, "2026-02-15");

const fin = loteDeVencimientos(plan({ end_date: "2026-03-15" }), "2026-12-01");
igual("no pasa de end_date", fin.fechas, ["2026-01-31", "2026-02-28"]);
igual("serie terminada: siguiente null", fin.siguiente, null);

const dup = loteDeVencimientos(plan({}), "2026-05-01", ["2026-02-28", "2026-04-30"]);
igual("saltea fechas ya generadas", dup.fechas, ["2026-01-31", "2026-03-31"]);
igual("las saltadas igual avanzan next_due", dup.siguiente, "2026-05-31");

const tope = loteDeVencimientos(
  plan({ frequency: "semanal", start_date: "2025-01-06", next_due: "2025-01-06" }),
  "2026-12-09",
);
igual("tope de 12 por corrida", tope.fechas.length, 12);
igual("tope: truncado", tope.truncado, true);
igual("tope: sigue en la fecha 13", tope.siguiente, "2025-03-31");

const futuro = loteDeVencimientos(plan({ start_date: "2027-01-01", next_due: "2027-01-01" }), "2026-12-09");
igual("inicio futuro: nada", futuro.fechas, []);
igual("inicio futuro: no toca next_due", futuro.siguiente, undefined);

const reanudar = plan({ start_date: "2026-01-31", next_due: "2026-01-31" });
igual("reanudar: primera fecha >= hoy", primerVencimientoDesde(reanudar, "2026-12-09"), "2026-12-31");
igual(
  "reanudar con fin pasado: null",
  primerVencimientoDesde({ ...reanudar, end_date: "2026-06-01" }, "2026-12-09"),
  null,
);

const sinNext = loteDeVencimientos(plan({ next_due: null }), "2026-12-09");
igual("next_due null: nada", sinNext.fechas, []);

const hoyMismo = loteDeVencimientos(plan({ next_due: "2026-04-30" }), "2026-04-30");
igual("vence hoy: se factura", hoyMismo.fechas, ["2026-04-30"]);

if (fallos) {
  console.error(`\n${fallos} fallo(s)`);
  process.exit(1);
}
console.log("\nTodo en orden");
