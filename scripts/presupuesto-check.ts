/* Comprueba el parseo y el cálculo del presupuesto contra el xlsx de referencia.
 * Uso: npx tsx scripts/presupuesto-check.ts [ruta.xlsx] */
import { existsSync, readFileSync } from "node:fs";
import { leerPrimeraHoja } from "../src/lib/xlsx";
import {
  aNumero,
  filasAPresupuesto,
  filasMultiplesAPresupuesto,
  mensajeSinPartidas,
  parsearCSV,
} from "../src/lib/presupuesto/parsear";
import { plantillaPresupuestoCSV } from "../src/lib/presupuesto/plantilla";
import {
  anexarPresupuesto,
  calcularPresupuesto,
  codigosDuplicados,
  codigosEnConflicto,
  siguienteCodigo,
  nuevoId,
} from "../src/lib/presupuesto/calculo";
import type { Partida, Presupuesto } from "../src/types/presupuesto";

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
    avisos.filter(
      (a) => !a.includes("importe distinto") && !a.startsWith("Columnas"),
    ).length,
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

// El xlsx de referencia vive fuera del repo: sin él se omiten las pruebas que lo usan.
const hayXlsx = existsSync(ruta);
if (!hayXlsx) console.log(`SKIP xlsx de referencia (no existe ${ruta})`);
const filas = hayXlsx ? leerPrimeraHoja(readFileSync(ruta)) : [];
const p = hayXlsx ? revisar("xlsx", filas) : null;

if (p) {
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
}

const pl = filasAPresupuesto(parsearCSV(plantillaPresupuestoCSV()));
const cp = calcularPresupuesto(pl.presupuesto);
igual(
  "plantilla: sin avisos de totales",
  pl.avisos.filter((a) => !a.startsWith("Columnas")).length,
  0,
);
igual(
  "plantilla: avisa las columnas reconocidas",
  pl.avisos.some((a) => a.startsWith("Columnas reconocidas")),
  true,
);
igual("plantilla: total", cp.total, 37093.72);

if (p) {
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
  igual(
    "total tras agregar",
    despues.total,
    394724.05 + despues.totalIndirectos,
  );
  igual("el total cambió", despues.total > antes.total, true);
}

// Formatos distintos al de la plantilla.
const resumir = (filas: (string | number | null)[][]) => {
  const r = filasAPresupuesto(filas);
  const partidas = r.presupuesto.zonas.flatMap((z) => z.partidas);
  return { r, partidas, c: calcularPresupuesto(r.presupuesto) };
};

// 1. Otro orden de columnas y otros títulos.
{
  const { r, partidas, c } = resumir([
    ["Descripción", "Und", "Cant.", "P.U.", "Total"],
    ["Excavación", "M3", 10, 100, 1000],
    ["Relleno", "M3", 5, 50.5, 252.5],
  ]);
  igual("otro orden: partidas", partidas.length, 2);
  igual("otro orden: unidad", partidas[0].unidad, "M3");
  igual("otro orden: precio", partidas[1].precioUnitario, 50.5);
  igual("otro orden: directos", c.directos, 1252.5);
  igual(
    "otro orden: código automático",
    partidas.map((x) => x.codigo).join(),
    "P01,P02",
  );
  igual(
    "otro orden: avisa columnas",
    r.avisos.some(
      (a) => a.startsWith("Columnas reconocidas") && a.includes("Unidad (B)"),
    ),
    true,
  );
}

// 2. CSV con «;» y solo concepto + monto.
{
  const { r, partidas, c } = resumir(
    parsearCSV(
      "Concepto;Monto\nPintura;RD$ 1,500.00\nPiso;2.500,00\nTOTAL;4000\n",
    ),
  );
  igual("concepto/monto: partidas", partidas.length, 2);
  igual("concepto/monto: cantidad 1", partidas[0].cantidad, 1);
  igual("concepto/monto: directos", c.directos, 4000);
  igual(
    "concepto/monto: avisa que usó el importe",
    r.avisos.some((a) => a.includes("cantidad 1")),
    true,
  );
}

// 3. Encabezado en la fila 5 tras títulos del documento.
{
  const { r, partidas, c } = resumir([
    ["PRESUPUESTO TORRE X"],
    ["Cliente: Daka"],
    [],
    ["Fecha: 2026-12-01"],
    [
      "Item",
      "Descripción de la partida",
      "Cantidad",
      "U/M",
      "Precio unitario RD$",
      "Importe RD$",
    ],
    ["ZONA A"],
    [1, "Demolición", 2, "P.A", 500, 1000],
    [2, "Acabado", 3, "M2", 100, 300],
  ]);
  igual("encabezado en fila 5: partidas", partidas.length, 2);
  igual("encabezado en fila 5: zona", r.presupuesto.zonas[0].nombre, "ZONA A");
  igual("encabezado en fila 5: directos", c.directos, 1300);
  igual("encabezado en fila 5: código del archivo", partidas[0].codigo, "1");
}

// 4. Sin nada reconocible: no se importa basura y el mensaje dice qué se encontró.
{
  const hoja = [
    ["Foo", "Bar"],
    ["x", "y"],
  ];
  const r = filasMultiplesAPresupuesto([hoja]);
  igual(
    "basura: sin partidas",
    r.presupuesto.zonas.some((z) => z.partidas.length),
    false,
  );
  igual(
    "basura: mensaje con lo encontrado",
    mensajeSinPartidas(r.encontrados).includes("Foo, Bar"),
    true,
  );
}

// 5. Varias hojas: gana la que más partidas trae.
{
  const r = filasMultiplesAPresupuesto([
    [["Portada"]],
    [
      ["Código", "Partida", "Cantidad", "Precio", "Importe"],
      ["P01", "Algo", 1, 10, 10],
    ],
    [
      ["Código", "Partida", "Cantidad", "Precio", "Importe"],
      ["P01", "Uno", 1, 10, 10],
      ["P02", "Dos", 1, 20, 20],
    ],
  ]);
  igual(
    "hojas: toma la de más partidas",
    r.presupuesto.zonas[0]?.partidas.length,
    2,
  );
  igual("hojas: lo avisa", r.avisos[0].includes("hoja 3 de 3"), true);
  const empate = filasMultiplesAPresupuesto([
    [
      ["Concepto", "Monto"],
      ["A", 10],
    ],
    [
      ["Concepto", "Monto"],
      ["B", 500],
    ],
  ]);
  igual(
    "hojas: empate gana el mayor directo",
    empate.presupuesto.zonas[0].partidas[0].descripcion,
    "B",
  );
}

// 6. Subtotales y totales con otras grafías no son partidas.
{
  const { partidas, c } = resumir([
    ["Código", "Partida", "Cantidad", "Unidad", "Precio unitario", "Importe"],
    ["ZONA 1"],
    ["P01", "Algo", 2, "M2", 100, 200],
    ["Sub-total zona 1", "", "", "", "", 200],
    ["Sub total", "", "", "", "", 200],
    ["Suma", "", "", "", "", 200],
    ["Total zona 1", "", "", "", "", 200],
    ["Costos directos", "", "", "", "", 200],
    ["TOTALES", "", "", "", "", 200],
  ]);
  igual("subtotales: solo una partida", partidas.length, 1);
  igual("subtotales: directos", c.directos, 200);
}

// 7. Partida + Descripción: la primera es el código.
{
  const { partidas, c } = resumir([
    ["Partida", "Descripción", "Unidad", "Cantidad", "P.U.", "Total"],
    ["1.01", "Excavación", "M3", 10, 100, 1000],
    ["1.02", "Relleno", "M3", 5, 50, 250],
  ]);
  igual("partida+descripción: código", partidas[0].codigo, "1.01");
  igual(
    "partida+descripción: descripción",
    partidas[0].descripcion,
    "Excavación",
  );
  igual("partida+descripción: directos", c.directos, 1250);
}

// 8. Números, separador por tab y cantidad 0.
{
  igual("aNumero 0,500", aNumero("0,500"), 0.5);
  igual("aNumero 1,234", aNumero("1,234"), 1234);
  igual("aNumero 1.234.567", aNumero("1.234.567"), 1234567);
  igual("aNumero 12,345,678", aNumero("12,345,678"), 12345678);
  const tab = parsearCSV("Concepto\tMonto\nPintura\t1500\n");
  igual("tab: columnas", tab[0].length, 2);
  const { r, partidas } = resumir([
    ["Concepto", "Cantidad", "Precio", "Importe"],
    ["Con cantidad", 1, 10, 10],
    ["Sin cantidad", 0, 10, 500],
  ]);
  igual("cantidad 0: se omite", partidas.length, 1);
  igual(
    "cantidad 0: se avisa",
    r.avisos.some((a) => a.includes("cantidad 0")),
    true,
  );
}

// 9. Códigos únicos y códigos retirados.
{
  const partida = (codigo: string): Partida => ({
    id: nuevoId("p"),
    codigo,
    descripcion: codigo,
    cantidad: 1,
    unidad: "P.A",
    precioUnitario: 10,
  });
  const presupuesto = (
    codigos: string[],
    codigosRetirados?: string[],
  ): Presupuesto => ({
    version: 1,
    zonas: [{ id: "z1", nombre: "A", partidas: codigos.map(partida) }],
    indirectos: [],
    moneda: "DOP",
    codigosRetirados,
  });
  igual(
    "duplicados: detecta mayúsculas y espacios",
    [
      ...codigosDuplicados(presupuesto(["P01", " p01 ", "P02", "", " "])),
    ].join(),
    "p01",
  );
  igual(
    "duplicados: sin repetidos",
    codigosDuplicados(presupuesto(["P01", "P02", "", ""])).size,
    0,
  );
  igual(
    "conflicto: código igual a uno retirado",
    [...codigosEnConflicto(presupuesto(["P01", "p02"], ["P02"]))].join(),
    "p02",
  );
  igual(
    "siguiente código salta un retirado",
    siguienteCodigo(presupuesto(["P01"], ["P05"])),
    "P06",
  );
  const base = presupuesto(["P01"], ["P02"]);
  const anexado = anexarPresupuesto(base, presupuesto(["P02", "P01"]));
  igual(
    "anexar: reasigna el código retirado y el repetido",
    anexado.zonas[0].partidas.map((x) => x.codigo).join(),
    "P01,P03,P04",
  );
  igual(
    "anexar: conserva los códigos retirados",
    anexado.codigosRetirados?.join(),
    "P02",
  );
}

// Indirecto de monto fijo: no depende de nada y otro puede usarlo como base.
{
  const fijo: Presupuesto = {
    version: 1,
    moneda: "DOP",
    zonas: [
      {
        id: "z1",
        nombre: "Z",
        partidas: [
          {
            id: "p1",
            codigo: "P01",
            descripcion: "x",
            cantidad: 1,
            unidad: "UND",
            precioUnitario: 100000,
          },
        ],
      },
    ],
    indirectos: [
      {
        id: "f",
        nombre: "Fijo",
        porcentaje: 0,
        base: "fijo",
        montoFijo: 50000,
      },
      { id: "d", nombre: "Sobre fijo", porcentaje: 10, base: "f" },
    ],
  };
  const c = calcularPresupuesto(fijo);
  igual("fijo: importe", c.indirectos.f, 50000);
  igual("fijo: otro indirecto sobre el fijo", c.indirectos.d, 5000);
  igual("fijo: total", c.total, 155000);
}

console.log(fallos ? `\n${fallos} fallos` : "\nTodo OK");
process.exit(fallos ? 1 : 0);
