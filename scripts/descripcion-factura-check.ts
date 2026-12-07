/* Comprueba la descripción generada para una factura.
 * Uso: npx tsx scripts/descripcion-factura-check.ts */
import { describirFactura } from "../src/lib/facturas/descripcion";

let fallos = 0;
const igual = (nombre: string, real: unknown, esperado: unknown) => {
  const ok = real === esperado;
  if (!ok) fallos++;
  console.log(
    `${ok ? "OK  " : "FAIL"} ${nombre}${ok ? "" : ` (real «${real}», esperado «${esperado}»)`}`,
  );
};

const partida = (comment: string) => ({ description: "x", comment });
const codigos = (...n: number[]) =>
  n.map((i) => partida(`P${String(i).padStart(2, "0")} · Trabajo ${i}`));

igual(
  "título general manda y lleva proyecto",
  describirFactura({
    proyecto: "Torre A",
    tituloGeneral: "Avance de obra",
    lineas: codigos(1, 2),
  }),
  "Torre A · Avance de obra",
);
igual(
  "una partida: comentario completo",
  describirFactura({
    proyecto: "Torre A",
    lineas: [partida("P01 · Desmontaje y montaje de toldo")],
  }),
  "Torre A · P01 · Desmontaje y montaje de toldo",
);
igual(
  "la misma partida repetida cuenta una vez",
  describirFactura({
    proyecto: "Torre A",
    lineas: [partida("P01 · Toldo"), partida("P01 · Toldo")],
  }),
  "Torre A · P01 · Toldo",
);
igual(
  "rango consecutivo",
  describirFactura({
    proyecto: "Torre A",
    lineas: codigos(1, 2, 3, 4, 5, 6, 7, 8, 9),
  }),
  "Torre A · 9 partidas del presupuesto (P01–P09)",
);
igual(
  "rangos y sueltos",
  describirFactura({ proyecto: "Torre A", lineas: codigos(1, 2, 3, 5, 10) }),
  "Torre A · 5 partidas del presupuesto (P01–P03, P05, P10)",
);
igual(
  "sin partida: descripciones de las líneas",
  describirFactura({
    proyecto: "Torre A",
    lineas: [{ description: "Cemento" }, { description: "Arena" }],
  }),
  "Torre A · Cemento, Arena",
);
igual(
  "más de tres descripciones",
  describirFactura({
    lineas: ["a", "b", "c", "d", "e"].map((description) => ({ description })),
  }),
  "a, b, c y 2 más",
);
igual(
  "tope de 160 caracteres",
  describirFactura({ tituloGeneral: "x".repeat(300), lineas: [] }).length <= 160,
  true,
);

if (fallos > 0) {
  console.error(`\n${fallos} fallo(s)`);
  process.exit(1);
}
