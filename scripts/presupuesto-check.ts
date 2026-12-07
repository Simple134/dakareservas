/* Comprueba el parseo y el cálculo del presupuesto contra el xlsx de referencia.
 * Uso: npx tsx scripts/presupuesto-check.ts [ruta.xlsx] */
import { readFileSync } from "node:fs";
import { leerPrimeraHoja } from "../src/lib/xlsx";
import { filasAPresupuesto, parsearCSV } from "../src/lib/presupuesto/parsear";
import { plantillaPresupuestoCSV } from "../src/lib/presupuesto/plantilla";
import {
  calcularPresupuesto,
  siguienteCodigo,
  nuevoId,
} from "../src/lib/presupuesto/calculo";

const ruta =
  process.argv[2] ??
  "/Users/josuesanchezalmonte/Desktop/Presupuesto Torre Saily I - DAKA Dominicana.xlsx";

let fallos = 0;
const igual = (nombre: string, real: unknown, esperado: unknown) => {
  const ok = real === esperado;
  if (!ok) fallos++;
  console.log(
    `${ok ? "OK  " : "FAIL"} ${nombre}${ok ? "" : ` (real ${real}, esperado ${esperado})`}`,
  );
};

function revisar(etiqueta: string, filas: (string | number | null)[][]) {
  const { presupuesto: p, avisos } = filasAPresupuesto(filas);
  const c = calcularPresupuesto(p);
  igual(
    `${etiqueta}: sin avisos de totales`,
    avisos.filter((a) => !a.includes("importe distinto")).length,
    0,
  );
  igual(
    `${etiqueta}: partidas`,
    p.zonas.reduce((n, z) => n + z.partidas.length, 0),
    30,
  );
  igual(`${etiqueta}: zonas`, p.zonas.length, 3);
  igual(`${etiqueta}: indirectos`, p.indirectos.length, 5);
  const itbis = p.indirectos.find((i) => i.nombre.startsWith("ITBIS"));
  const dir = p.indirectos.find((i) => i.nombre === "Dirección técnica");
  igual(`${etiqueta}: base ITBIS = Dirección técnica`, itbis?.base, dir?.id);
  igual(
    `${etiqueta}: base Administración = directos`,
    p.indirectos[1].base,
    "directos",
  );
  igual(`${etiqueta}: directos`, c.directos, 392724.05);
  igual(`${etiqueta}: indirectos total`, c.totalIndirectos, 89541.08);
  igual(`${etiqueta}: total general`, c.total, 482265.13);
  igual(
    `${etiqueta}: subtotales`,
    p.zonas.map((z) => c.zonas[z.id]).join(" / "),
    "302971.55 / 48752.5 / 41000",
  );
  const p03 = p.zonas
    .flatMap((z) => z.partidas)
    .find((x) => x.codigo === "P03");
  igual(`${etiqueta}: P03 conserva el precio`, p03?.precioUnitario, 847.24);
  igual(`${etiqueta}: P03 importe`, c.partidas[p03!.id], 15250.4);
  return p;
}

const filas = leerPrimeraHoja(readFileSync(ruta));
const p = revisar("xlsx", filas);

const celdaCsv = (v: string | number | null) => {
  const s =
    v === null
      ? ""
      : typeof v === "number"
        ? v.toLocaleString("en-US", { maximumFractionDigits: 4 })
        : v;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = "﻿" + filas.map((f) => f.map(celdaCsv).join(",")).join("\r\n");
revisar("csv", parsearCSV(csv));
revisar(
  "csv;",
  parsearCSV(
    csv
      .split("\r\n")
      .map(
        (l) =>
          parsearCSV(l)[0]
            ?.map((x) => (/[;"]/.test(x) ? `"${x}"` : x))
            .join(";") ?? "",
      )
      .join("\n"),
  ),
);

const pl = filasAPresupuesto(parsearCSV(plantillaPresupuestoCSV()));
const cp = calcularPresupuesto(pl.presupuesto);
igual("plantilla: sin avisos", pl.avisos.length, 0);
igual("plantilla: total", cp.total, 37093.72);

// Editar la cantidad de P03 descarta el importe fijo y recalcula.
const copia = structuredClone(p);
const p03 = copia.zonas
  .flatMap((z) => z.partidas)
  .find((x) => x.codigo === "P03")!;
Object.assign(p03, { cantidad: 18, importeFijo: undefined });
igual("P03 editada", calcularPresupuesto(copia).partidas[p03.id], 15250.32);

// Agregar una partida recalcula todo como en el archivo.
const antes = calcularPresupuesto(p);
igual("siguiente código", siguienteCodigo(p), "P31");
p.zonas[0].partidas.push({
  id: nuevoId("p"),
  codigo: "P31",
  descripcion: "Prueba",
  cantidad: 2,
  unidad: "P.A",
  precioUnitario: 1000,
});
const despues = calcularPresupuesto(p);
const itbis = p.indirectos.find((i) => i.nombre.startsWith("ITBIS"))!;
igual("directos tras agregar", despues.directos, 394724.05);
igual(
  "dirección técnica tras agregar",
  despues.indirectos[p.indirectos[0].id],
  39472.41,
);
igual("ITBIS tras agregar", despues.indirectos[itbis.id], 7105.03);
igual("total tras agregar", despues.total, 394724.05 + despues.totalIndirectos);
igual("el total cambió", despues.total > antes.total, true);

console.log(fallos ? `\n${fallos} fallos` : "\nTodo OK");
process.exit(fallos ? 1 : 0);
