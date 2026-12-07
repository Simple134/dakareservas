/* Comprueba la deducción del tipo de proyecto.
 * Uso: npx tsx scripts/tipo-proyecto-check.ts */
import { tipoProyecto } from "../src/lib/proyectos/tipo";

let fallos = 0;
const igual = (nombre: string, real: unknown, esperado: unknown) => {
  const ok = real === esperado;
  if (!ok) fallos++;
  console.log(
    `${ok ? "OK  " : "FAIL"} ${nombre}${ok ? "" : ` (real ${real}, esperado ${esperado})`}`,
  );
};

igual("sin metadata", tipoProyecto(undefined), "obra");
igual("metadata vacía", tipoProyecto({}), "obra");
igual("con unique_id", tipoProyecto({ unique_id: "abc" }), "locales");
igual("unique_id vacío", tipoProyecto({ unique_id: "" }), "obra");
igual(
  "guardado obra gana a unique_id",
  tipoProyecto({ tipoProyecto: "obra", unique_id: "abc" }),
  "obra",
);
igual(
  "guardado locales sin unique_id",
  tipoProyecto({ tipoProyecto: "locales" }),
  "locales",
);
igual(
  "valor inválido cae al deducido",
  tipoProyecto({ tipoProyecto: "x", unique_id: "a" }),
  "locales",
);

if (fallos) {
  console.error(`${fallos} fallos`);
  process.exit(1);
}
