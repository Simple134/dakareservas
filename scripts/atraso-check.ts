/* Comprueba el cálculo de atraso y sus casos no calculables. Solo lógica pura.
 * Uso: npx tsx scripts/atraso-check.ts (sale con código 1 si algo falla) */
import {
  calcularAtraso,
  pagosPreviosAlPlan,
  type PlanGuardado,
} from "../src/lib/locales/atraso";
import {
  cuentasPorCobrarDeLocales,
  estadoPlanDe,
  localesAmbiguos,
  resumirAtrasos,
} from "../src/lib/locales/receivables";
import type { AppData } from "../src/types/erp";

let fallos = 0;
const ok = (nombre: string, cond: boolean, detalle = "") => {
  if (!cond) fallos++;
  console.log(
    `${cond ? "ok " : "FALLA"} ${nombre}${cond ? "" : ` ${detalle}`}`,
  );
};

const HOY = "2026-12-08";

const local = (data: Record<string, unknown>): AppData => ({
  id: 1,
  appId: 1,
  type: "locales",
  organizationId: 0,
  createdAt: "",
  updatedAt: "",
  data: { id: 1, status: "VENDIDO", ...data },
});

const plan = (p: Partial<PlanGuardado>): PlanGuardado => ({
  id: "p",
  local_id: 1,
  amount: 1000,
  currency: "DOP",
  frequency: "mensual",
  start_date: "2026-07-08",
  end_date: "2027-07-08",
  notify_client: true,
  last_notified_due: null,
  last_notified_at: null,
  notes: null,
  ...p,
});

const pagoManual = (date: string, amount: number, currency = "DOP") => ({
  id: `${date}-${amount}`,
  date,
  amount,
  currency,
});

// 1. Plan mensual iniciado hace 5 meses, un solo pago de cuota: 4 atrasadas.
{
  const a = calcularAtraso({
    plan: plan({}),
    pagos: [{ fecha: "2026-07-10", monto: 1000 }],
    pendiente: 50_000,
    hoy: HOY,
  });
  ok(
    "5 meses con 1 pago: 4 cuotas atrasadas",
    a.cuotasAtrasadas === 4 && a.montoAtrasado === 4000,
    JSON.stringify(a),
  );
}

// 2. Comportamiento actual: un pago grande fechado en/después del inicio tapa cuotas.
{
  const a = calcularAtraso({
    plan: plan({}),
    pagos: [{ fecha: "2026-07-08", monto: 5000 }],
    pendiente: 50_000,
    hoy: HOY,
  });
  ok(
    "inicial fechada en start_date tapa las cuotas (comportamiento actual)",
    !a.enAtraso,
    JSON.stringify(a),
  );
  const antes = calcularAtraso({
    plan: plan({}),
    pagos: [{ fecha: "2026-07-07", monto: 5000 }],
    pendiente: 50_000,
    hoy: HOY,
  });
  ok(
    "la misma inicial un día antes no tapa nada",
    antes.cuotasAtrasadas === 5,
    JSON.stringify(antes),
  );
}

// 3. Valor 0: no calculable.
{
  const [c] = cuentasPorCobrarDeLocales(
    [local({ total_value: 0, currency: "DOP" })],
    [],
    [],
    [],
    [plan({})],
    HOY,
  );
  ok(
    "valor 0: no calculable (sin_valor)",
    c.atrasoNoCalculable === "sin_valor" && estadoPlanDe(c) === "noCalculable",
  );
}

// 4. Moneda distinta entre plan y cuenta: no calculable y sin atraso.
{
  const [c] = cuentasPorCobrarDeLocales(
    [local({ total_value: 100_000, currency: "USD" })],
    [],
    [],
    [],
    [plan({})],
    HOY,
  );
  ok(
    "moneda distinta: no calculable",
    c.atrasoNoCalculable === "moneda" && c.atraso === null,
  );
}

// 5. Sin plan y número repetido entre proyectos.
{
  const [c] = cuentasPorCobrarDeLocales(
    [local({ total_value: 100_000, currency: "DOP" })],
    [],
    [],
    [],
    [],
    HOY,
  );
  ok("sin plan: estado sinPlan", estadoPlanDe(c) === "sinPlan");
  const [d] = cuentasPorCobrarDeLocales(
    [local({ total_value: 100_000, currency: "DOP" })],
    [],
    [],
    [],
    [plan({})],
    HOY,
    new Set([1]),
  );
  ok(
    "número repetido: plan_ambiguo, sin atraso",
    d.atrasoNoCalculable === "plan_ambiguo" && !d.atraso?.enAtraso,
  );
  ok(
    "localesAmbiguos detecta el repetido",
    localesAmbiguos([[local({})], [local({})]]).has(1),
  );
}

// 6. Pagos sin fecha: se cuentan y no entran al cálculo.
{
  const [c] = cuentasPorCobrarDeLocales(
    [
      local({
        total_value: 100_000,
        currency: "DOP",
        payments: [pagoManual("", 1000), pagoManual("2026-07-10", 1000)],
      }),
    ],
    [],
    [],
    [],
    [plan({})],
    HOY,
  );
  ok(
    "pago sin fecha: contado aparte",
    c.pagosSinFecha === 1 && c.pagos.length === 1,
  );
  const r = resumirAtrasos([c]);
  ok(
    "resumen cuenta el atraso y las fechas faltantes",
    r.locales === 1 && r.sinFecha === 1 && r.montos.DOP === 4000,
    JSON.stringify(r),
  );
}

// 7. Local 115 con datos reales: el plan se cargó tarde.
{
  const cuota = 99_330;
  const previos = [
    ["2025-03-24", 62_700],
    ["2025-05-01", 200_000],
    ["2025-06-05", 243_980],
    ["2025-06-30", 287_960],
    ["2025-08-05", cuota],
    ["2025-09-02", cuota],
  ] as const;
  const recientes = [
    "2026-04-27",
    "2026-05-28",
    "2026-07-01",
    "2026-07-31",
    "2026-08-31",
    "2026-10-19",
    "2026-10-29",
    "2026-12-03",
  ];
  const payments = [
    ...previos.map(([d, m]) => pagoManual(d, m)),
    ...recientes.map((d) => pagoManual(d, cuota)),
  ];
  const calcular = (start: string) =>
    cuentasPorCobrarDeLocales(
      [local({ id: 115, total_value: 7_946_400, currency: "DOP", payments })],
      [],
      [],
      [],
      [
        plan({
          local_id: 115,
          amount: cuota,
          start_date: start,
          end_date: "2027-12-25",
        }),
      ],
      HOY,
    )[0];
  const tarde = calcular("2026-08-25");
  ok(
    "115 con inicio 2026-08-25: 0 atrasadas",
    tarde.atraso?.cuotasAtrasadas === 0,
    JSON.stringify(tarde.atraso),
  );
  ok(
    "115 avisa de 6 pagos previos desde 2025-08-05",
    tarde.pagosPrevios?.cantidad === 6 &&
      tarde.pagosPrevios.desde === "2025-08-05",
    JSON.stringify(tarde.pagosPrevios),
  );
  const real = calcular("2025-12-25");
  ok(
    "115 con inicio 2025-12-25: 4 atrasadas",
    real.atraso?.cuotasAtrasadas === 4,
    JSON.stringify(real.atraso),
  );
  ok(
    "sin pagos previos no hay aviso",
    pagosPreviosAlPlan(
      { amount: cuota, start_date: "2025-12-25" },
      real.pagos.filter((p) => p.fecha >= "2025-12-25"),
    ).cantidad === 0,
  );
}

// 8. Cuota pendiente del mes (no cambia enAtraso).
{
  const p115 = {
    amount: 99_330,
    frequency: "mensual" as const,
    start_date: "2026-08-25",
    end_date: "2027-12-25",
  };
  const pagos = ["2026-08-31", "2026-10-19", "2026-10-29", "2026-12-03"].map(
    (fecha) => ({ fecha, monto: 99_330 }),
  );
  const a = calcularAtraso({
    plan: p115,
    pagos,
    pendiente: 6_158_460,
    hoy: HOY,
  });
  ok(
    "115: no atrasado y cuota de diciembre pendiente",
    !a.enAtraso &&
      a.cuotaDelMes?.fecha === "2026-12-25" &&
      a.cuotaDelMes.monto === 99_330,
    JSON.stringify(a),
  );
  const adelantado = calcularAtraso({
    plan: p115,
    pagos: [...pagos, { fecha: "2026-12-04", monto: 99_330 }],
    pendiente: 6_059_130,
    hoy: HOY,
  });
  ok(
    "pago adelantado cubre diciembre: sin pendiente",
    adelantado.cuotaDelMes === null,
    JSON.stringify(adelantado),
  );
  const parcial = calcularAtraso({
    plan: p115,
    pagos: [...pagos, { fecha: "2026-12-04", monto: 30_000 }],
    pendiente: 6_128_460,
    hoy: HOY,
  });
  ok(
    "excedente parcial baja el monto pendiente",
    parcial.cuotaDelMes?.monto === 69_330,
    JSON.stringify(parcial.cuotaDelMes),
  );
  const pasada = calcularAtraso({
    plan: p115,
    pagos,
    pendiente: 6_158_460,
    hoy: "2026-12-27",
  });
  ok(
    "hoy 27-dic sin pagar: atraso y sin cuota del mes",
    pasada.enAtraso && pasada.cuotaDelMes === null,
    JSON.stringify(pasada),
  );
}

// 9. Pago del embudo a las 10 pm de RD (02:30 UTC del día siguiente): cuenta en su día local.
{
  const reserva: AppData = {
    ...local({}),
    id: 7,
    type: "reservas",
    data: { id: "r1", locales_id: 1, status: "approved", currency: "DOP" },
  };
  const pago: AppData = {
    ...local({}),
    id: 8,
    type: "payments",
    data: {
      id: "p1",
      allocation_id: "r1",
      status: "approved",
      currency: "DOP",
      amount: 1000,
      created_at: "2026-12-03T02:30:00.000Z",
    },
  };
  const [c] = cuentasPorCobrarDeLocales(
    [local({ total_value: 100_000, currency: "DOP" })],
    [reserva],
    [pago],
    [],
    [],
    HOY,
  );
  ok(
    "pago del embudo se fecha en hora de RD",
    c.pagos[0]?.fecha === "2026-12-02",
    JSON.stringify(c.pagos),
  );
}

if (fallos > 0) {
  console.error(`\n${fallos} comprobaciones fallaron.`);
  process.exit(1);
}
console.log("\nTodo en orden.");
