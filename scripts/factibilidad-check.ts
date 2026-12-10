/* Comprueba el cálculo de factibilidad de proyectos.
 * Uso: npx tsx scripts/factibilidad-check.ts */
import {
  calcularFactibilidad,
  clasificarFactibilidad,
  type EntradaFactibilidad,
} from "../src/lib/factibilidad/calculo";

let fallos = 0;
const igual = (nombre: string, real: unknown, esperado: unknown) => {
  const ok =
    typeof real === "number" && typeof esperado === "number"
      ? Math.abs(real - esperado) < 1e-9
      : real === esperado;
  if (!ok) fallos++;
  console.log(
    `${ok ? "OK  " : "FAIL"} ${nombre}${ok ? "" : ` (real ${real}, esperado ${esperado})`}`,
  );
};

const base: EntradaFactibilidad = {
  modelo: "locales",
  ingresoProyectado: 1000,
  fuenteIngreso: "locales",
  vendido: 400,
  cobrado: 200,
  facturadoNeto: 0,
  costoPresupuestado: 700,
  gastado: 350,
  inventario: null,
};

const normal = calcularFactibilidad(base);
igual("normal: ganancia", normal.gananciaProyectada, 300);
igual("normal: margen", normal.margenProyectado, 0.3);
igual("normal: roi", normal.roiProyectado, 300 / 700);
igual("normal: punto de equilibrio", normal.puntoEquilibrio, 0.7);
igual("normal: avance ventas", normal.avanceVentas, 0.4);
igual("normal: avance cobro", normal.avanceCobro, 0.5);
igual("normal: ejecución", normal.ejecucionPresupuesto, 0.5);
igual("normal: costo restante", normal.costoRestante, 350);
igual("normal: ganancia al cierre", normal.gananciaEstimadaCierre, 300);
igual("normal: flujo de caja", normal.flujoCaja, -150);
igual("normal: estado", normal.estado, "viable");
igual("normal: sin motivos", normal.motivos.length, 0);

const sinPresupuesto = calcularFactibilidad({
  ...base,
  costoPresupuestado: null,
});
igual(
  "sin presupuesto: ganancia null",
  sinPresupuesto.gananciaProyectada,
  null,
);
igual("sin presupuesto: roi null", sinPresupuesto.roiProyectado, null);
igual(
  "sin presupuesto: ejecución null",
  sinPresupuesto.ejecucionPresupuesto,
  null,
);
igual("sin presupuesto: estado", sinPresupuesto.estado, "sin-datos");
igual(
  "sin presupuesto: motivo",
  sinPresupuesto.motivos.includes("Sin presupuesto cargado"),
  true,
);

const sinIngresos = calcularFactibilidad({
  ...base,
  ingresoProyectado: 0,
  fuenteIngreso: "ninguna",
  vendido: 0,
  cobrado: 0,
});
igual("sin ingresos: margen null", sinIngresos.margenProyectado, null);
igual("sin ingresos: equilibrio null", sinIngresos.puntoEquilibrio, null);
igual("sin ingresos: avance ventas null", sinIngresos.avanceVentas, null);
igual("sin ingresos: avance cobro null", sinIngresos.avanceCobro, null);
igual("sin ingresos: ganancia", sinIngresos.gananciaProyectada, -700);
igual("sin ingresos: estado", sinIngresos.estado, "sin-datos");
igual(
  "sin ingresos: motivo",
  sinIngresos.motivos.includes("Sin locales ni ventas facturadas"),
  true,
);

const excedido = calcularFactibilidad({ ...base, gastado: 800 });
igual("gasto > presupuesto: restante 0", excedido.costoRestante, 0);
igual(
  "gasto > presupuesto: ganancia al cierre",
  excedido.gananciaEstimadaCierre,
  200,
);
igual(
  "gasto > presupuesto: ganancia proyectada intacta",
  excedido.gananciaProyectada,
  300,
);
igual(
  "gasto > presupuesto: ejecución",
  excedido.ejecucionPresupuesto,
  800 / 700,
);
igual(
  "gasto > presupuesto: motivo",
  excedido.motivos.includes("El gasto superó el presupuesto"),
  true,
);

const conBloqueados = calcularFactibilidad({
  ...base,
  ingresoProyectado: 900,
  costoPresupuestado: 750,
  vendido: 300,
  inventario: {
    total: 10,
    vendidos: 3,
    reservados: 2,
    disponibles: 3,
    bloqueados: 2,
    valorVendido: 300,
    valorReservado: 200,
    valorDisponible: 400,
  },
});
igual("bloqueados: ganancia", conBloqueados.gananciaProyectada, 150);
igual("bloqueados: margen", conBloqueados.margenProyectado, 150 / 900);
igual("bloqueados: estado", conBloqueados.estado, "ajustado");

igual(
  "clasifica 0.2",
  clasificarFactibilidad({ margenProyectado: 0.2 }),
  "viable",
);
igual(
  "clasifica 0.1",
  clasificarFactibilidad({ margenProyectado: 0.1 }),
  "ajustado",
);
igual(
  "clasifica 0.05",
  clasificarFactibilidad({ margenProyectado: 0.05 }),
  "riesgo",
);
igual(
  "clasifica negativo",
  clasificarFactibilidad({ margenProyectado: -0.3 }),
  "riesgo",
);

igual(
  "reservados: cobro sobre vendido + reservado",
  conBloqueados.avanceCobro,
  200 / 500,
);

const obra: EntradaFactibilidad = {
  modelo: "obra",
  ingresoProyectado: 1000,
  fuenteIngreso: "presupuesto",
  vendido: 400,
  cobrado: 300,
  facturadoNeto: 400,
  costoPresupuestado: null,
  gastado: 600,
  inventario: null,
};
const conGasto = calcularFactibilidad(obra);
igual("obra: ganancia", conGasto.gananciaProyectada, 400);
igual("obra: margen", conGasto.margenProyectado, 0.4);
igual("obra: roi", conGasto.roiProyectado, 400 / 600);
igual("obra: sin punto de equilibrio", conGasto.puntoEquilibrio, null);
igual("obra: sin ejecución", conGasto.ejecucionPresupuesto, null);
igual("obra: sin costo restante", conGasto.costoRestante, null);
igual("obra: ganancia al cierre", conGasto.gananciaEstimadaCierre, 400);
igual("obra: avance facturación", conGasto.avanceFacturacion, 0.4);
igual("obra: cobro sobre facturado", conGasto.avanceCobro, 0.75);
igual("obra: estado", conGasto.estado, "viable");
igual("obra: aviso de costo parcial", conGasto.motivos.length, 1);

const sinGasto = calcularFactibilidad({ ...obra, gastado: 0 });
igual("obra sin gasto: ganancia", sinGasto.gananciaProyectada, 1000);
igual("obra sin gasto: roi null", sinGasto.roiProyectado, null);
igual("obra sin gasto: estado sin-datos", sinGasto.estado, "sin-datos");
igual("obra sin gasto: margen se muestra", sinGasto.margenProyectado, 1);
igual("obra sin gasto: motivo", sinGasto.motivos[0], "Sin gastos registrados");

const sinBudget = calcularFactibilidad({
  ...obra,
  ingresoProyectado: 0,
  fuenteIngreso: "ninguna",
  vendido: 0,
  facturadoNeto: 0,
  cobrado: 0,
});
igual("obra sin budget: margen null", sinBudget.margenProyectado, null);
igual(
  "obra sin budget: avance facturación null",
  sinBudget.avanceFacturacion,
  null,
);
igual("obra sin budget: estado", sinBudget.estado, "sin-datos");

if (fallos) {
  console.error(`\n${fallos} fallo(s)`);
  process.exit(1);
}
console.log("\nTodo en orden");
