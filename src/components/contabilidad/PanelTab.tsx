"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { Plus, FileText } from "lucide-react";
import { Bar } from "react-chartjs-2";
import {
  Chart as ChartJS,
  BarElement,
  CategoryScale,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
  type TooltipItem,
} from "chart.js";
import {
  fetchAccountBalances,
  fetchAccounts,
  fetchBankAccounts,
  fetchCuentasCriticas,
  fetchFiscalNumerals,
  fetchFlujoMensual,
  fetchJournal,
  fetchTaxSummary,
} from "@/src/lib/accounting/client";
import { alpha, chart } from "@/src/lib/chartColors";
import { moneyIn } from "@/src/lib/format";
import { aPesos } from "@/src/lib/locales/moneda";
import { cn } from "@/src/lib/utils";
import type { FiscalNumeralType } from "@/src/types/erp";
import { Badge, type BadgeProps } from "@/src/components/ui/badge";
import { Button } from "@/src/components/ui/button";
import { Card } from "@/src/components/ui/card";
import { Progress } from "@/src/components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/src/components/ui/table";
import {
  ErrorBox,
  Skeleton,
  Stat,
  hoy,
  useCarga,
  useMonedaVista,
} from "./shared";

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Tooltip,
  Legend,
);

const MESES_CORTOS = [
  "Ene",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Jul",
  "Ago",
  "Sep",
  "Oct",
  "Nov",
  "Dic",
];
const MESES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

const NCF: Record<FiscalNumeralType, string> = {
  TAX_CREDIT: "Crédito fiscal",
  CONSUMER: "Consumo",
  CREDIT_NOTE: "Notas de crédito",
  SPECIAL_REGIME: "Regímenes especiales",
  GOVERNMENT: "Gubernamental",
  TAX_CREDIT_ELECTRONIC: "E31 · Crédito fiscal electrónico",
  CONSUMER_ELECTRONIC: "E32 · Consumo electrónico",
  NORMAL: "Factura normal",
};

const POCOS_NCF = 100;

const fecha = (iso: string) =>
  `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

const diasHasta = (iso: string, desde: string) =>
  Math.round(
    (Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 864e5,
  );

const dosDigitos = (n: number) => String(n).padStart(2, "0");

const compacto = new Intl.NumberFormat("es-DO", {
  notation: "compact",
  maximumFractionDigits: 1,
});

function estadoFecha(dias: number): {
  texto: string;
  variante: BadgeProps["variant"];
} {
  if (dias < 0) return { texto: "Vencido", variante: "danger" };
  if (dias === 0) return { texto: "Vence hoy", variante: "warning" };
  if (dias <= 7) return { texto: `Vence en ${dias}d`, variante: "warning" };
  return { texto: "Pendiente", variante: "default" };
}

function Tarjeta({
  titulo,
  descripcion,
  accion,
  className,
  children,
}: {
  titulo: string;
  descripcion?: string;
  accion?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className={cn("flex min-w-0 flex-col p-5", className)}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h3 className="font-display text-[0.9375rem] font-semibold tracking-[-0.01em] text-ink">
            {titulo}
          </h3>
          {descripcion && (
            <p className="mt-0.5 text-[0.75rem] text-ink-2">{descripcion}</p>
          )}
        </div>
        {accion}
      </div>
      {children}
    </Card>
  );
}

const Enlace = ({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}) => (
  <button
    type="button"
    onClick={onClick}
    className="text-[0.8125rem] font-medium text-gold-strong underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
  >
    {children}
  </button>
);

function PanelSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="Cargando">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Skeleton className="h-80 xl:col-span-2" />
        <Skeleton className="h-80" />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Skeleton className="h-64" />
        <Skeleton className="h-64" />
      </div>
    </div>
  );
}

function FlujoChart({
  meses,
  year,
}: {
  meses: { ingreso: number; salida: number }[];
  year: number;
}) {
  const { moneda, tasa } = useMonedaVista();
  const [modo, setModo] = useState<"mensual" | "acumulado">("mensual");
  const factor = moneda === "USD" && tasa ? 1 / tasa.venta : 1;
  const sinDatos = meses.every((m) => m.ingreso === 0 && m.salida === 0);

  const { ingresos, salidas } = useMemo(() => {
    let a = 0;
    let b = 0;
    const acumulado = meses.map((m) => {
      a += m.ingreso;
      b += m.salida;
      return { ingreso: a, salida: b };
    });
    const fuente = modo === "mensual" ? meses : acumulado;
    return {
      ingresos: fuente.map((m) => m.ingreso * factor),
      salidas: fuente.map((m) => m.salida * factor),
    };
  }, [meses, modo, factor]);

  const simbolo = moneda === "USD" && tasa ? "US$" : "RD$";
  const mon = moneda === "USD" && tasa ? "USD" : "DOP";
  const tipo = modo === "mensual" ? "bar" : "line";
  const serie = (
    label: string,
    data: number[],
    color: string,
  ): Record<string, unknown> => ({
    type: tipo,
    label,
    data,
    backgroundColor: alpha(color, tipo === "bar" ? 0.85 : 0.12),
    borderColor: color,
    borderWidth: tipo === "bar" ? 1 : 2,
    borderRadius: 4,
    tension: 0.25,
    pointRadius: 2,
    fill: false,
  });

  return (
    <Tarjeta
      titulo={`Flujo financiero ${year}`}
      descripcion="Ingresos frente a costos y gastos contabilizados"
      accion={
        <div
          role="group"
          aria-label="Vista del gráfico"
          className="inline-flex gap-0.5 rounded-[8px] border border-rule bg-paper p-0.5"
        >
          {(["mensual", "acumulado"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={modo === m}
              onClick={() => setModo(m)}
              className={cn(
                "rounded-[6px] px-2.5 py-1 text-[0.75rem] font-semibold capitalize transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
                modo === m ? "bg-ink text-paper" : "text-ink-2 hover:text-ink",
              )}
            >
              {m}
            </button>
          ))}
        </div>
      }
    >
      {sinDatos ? (
        <p className="flex h-64 items-center justify-center text-center text-[0.8125rem] text-ink-2">
          Aún no hay movimientos contabilizados en {year}.
        </p>
      ) : (
        <div className="relative h-64">
          <Bar
            role="img"
            aria-label={`Ingresos y costos y gastos por mes de ${year}, vista ${modo}`}
            data={{
              labels: MESES_CORTOS,
              datasets: [
                serie("Ingresos", ingresos, chart.gold),
                serie("Costos y gastos", salidas, chart.info),
              ] as never,
            }}
            options={{
              responsive: true,
              maintainAspectRatio: false,
              interaction: { mode: "index", intersect: false },
              plugins: {
                legend: { position: "top", align: "end" },
                tooltip: {
                  callbacks: {
                    label: (c: TooltipItem<"bar">) =>
                      `${c.dataset.label}: ${moneyIn(Number(c.parsed.y), mon)}`,
                  },
                },
              },
              scales: {
                x: { grid: { display: false } },
                y: {
                  beginAtZero: true,
                  ticks: {
                    callback: (v) => `${simbolo} ${compacto.format(Number(v))}`,
                  },
                },
              },
            }}
          />
        </div>
      )}
    </Tarjeta>
  );
}

export function PanelTab({ onIr }: { onIr: (tab: string) => void }) {
  const year = new Date().getFullYear();
  const mesActual = new Date().getMonth() + 1;
  const mesPrevio = mesActual === 1 ? 12 : mesActual - 1;
  const yearPrevio = mesActual === 1 ? year - 1 : year;

  const cargar = useCallback(
    () =>
      Promise.all([
        fetchBankAccounts(),
        fetchFlujoMensual(year),
        fetchTaxSummary(yearPrevio),
        fetchJournal({ status: "borrador", page: 1, pageSize: 1 }),
        // Lo que sigue es complementario: si falla, su tarjeta lo dice y el resto sigue.
        fetchFiscalNumerals().catch(() => null),
        fetchCuentasCriticas(8).catch(() => null),
        Promise.all([fetchAccounts(), fetchAccountBalances()]).catch(
          () => null,
        ),
      ]),
    [year, yearPrevio],
  );
  const { data, loading, error, noInstalado, reload } = useCarga(cargar);
  const { monto, alternar } = useMonedaVista();

  if (error && !data)
    return (
      <ErrorBox message={error} onRetry={noInstalado ? undefined : reload} />
    );
  if (loading && !data) return <PanelSkeleton />;
  if (!data) return null;

  const [bancos, flujo, impuestos, borradores, numerales, criticas, plan] =
    data;

  // Serie mensual: sirve a los KPI, al gráfico y al acumulado del año.
  const meses = flujo.months.map((m) => ({
    ingreso: m.ingreso,
    salida: m.costo + m.gasto,
  }));
  const actual = meses[mesActual - 1];
  const previo = mesActual === 1 ? null : meses[mesPrevio - 1];
  const acumuladoSalidas = meses.reduce((s, m) => s + m.salida, 0);
  const resultadoMes = actual.ingreso - actual.salida;
  const margen =
    actual.ingreso > 0 ? (resultadoMes / actual.ingreso) * 100 : null;
  const variacion =
    previo && previo.ingreso > 0
      ? ((actual.ingreso - previo.ingreso) / previo.ingreso) * 100
      : null;

  // Liquidez: cuentas bancarias; si no hay, cajas y bancos del plan contable.
  const liquidez =
    bancos.length > 0
      ? bancos
          .filter((b) => b.active)
          .map((b) => ({
            id: b.id,
            nombre: b.name,
            detalle: b.bancoNombre,
            saldo: b.bookBalance,
          }))
      : plan
        ? plan[0]
            .filter(
              (c) =>
                c.active &&
                (c.code.startsWith("1.1.01") || c.code.startsWith("1.1.03")) &&
                (plan[1].get(c.id) ?? 0) !== 0,
            )
            // account_balances no acumula subcuentas: una cuenta madre con saldo
            // tiene asientos propios (cobros sin cuenta de pago asignada).
            .map((c) => ({
              id: c.id,
              nombre: plan[0].some((h) => h.parentId === c.id)
                ? `${c.name} (sin cuenta asignada)`
                : c.name,
              detalle: c.code,
              saldo: plan[1].get(c.id) ?? 0,
            }))
        : [];
  const totalLiquidez = liquidez.reduce((s, l) => s + l.saldo, 0);
  const baseLiquidez = liquidez.reduce((s, l) => s + Math.max(l.saldo, 0), 0);
  const hayNegativos = liquidez.some((l) => l.saldo < 0);

  // Obligaciones DGII del período anterior, con vencimiento en el mes en curso.
  const hoyIso = hoy();
  const vence = (dia: number) =>
    `${year}-${dosDigitos(mesActual)}-${dosDigitos(dia)}`;
  const mesFiscal = impuestos.months.find((m) => m.month === mesPrevio);
  const itbis = mesFiscal?.itbisNeto ?? 0;
  const obligaciones: {
    clave: string;
    concepto: string;
    vence: string | null;
    importe: string;
    estado: { texto: string; variante: BadgeProps["variant"] };
  }[] = [
    {
      clave: "606",
      concepto: "Formatos 606 / 607 / 608",
      vence: vence(15),
      importe: "—",
    },
    {
      clave: "it1",
      concepto: "ITBIS (IT-1)",
      vence: vence(20),
      importe: itbis < 0 ? "Saldo a favor" : monto(itbis),
    },
    {
      clave: "ir17",
      concepto: "Retenciones (IR-17)",
      vence: vence(10),
      importe: monto(mesFiscal?.isrRetenido ?? 0),
    },
  ].map((o) => ({ ...o, estado: estadoFecha(diasHasta(o.vence, hoyIso)) }));
  const comprobantes = (numerales ?? [])
    .filter((n) => n.maxValue !== null)
    .map((n) => {
      const quedan = (n.maxValue as number) - n.nextValue + 1;
      return {
        clave: n.type,
        concepto: `NCF ${n.prefix} · ${NCF[n.type]}`,
        quedan,
        estado:
          quedan <= 0
            ? { texto: "Agotado", variante: "danger" as const }
            : quedan < POCOS_NCF
              ? { texto: "Quedan pocos", variante: "warning" as const }
              : { texto: "Vigente", variante: "success" as const },
      };
    });

  return (
    <div className="space-y-4">
      {error && <ErrorBox message={error} onRetry={reload} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[0.8125rem] text-ink-2">
          Control financiero, flujo de caja y obligaciones fiscales · Ejercicio{" "}
          {year}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => onIr("diario")}>
            <Plus className="h-4 w-4" aria-hidden />
            Nuevo asiento
          </Button>
          <Button size="sm" asChild>
            <Link href="/admin/invoice">
              <FileText className="h-4 w-4" aria-hidden />
              Nueva factura
            </Link>
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Ingresos del mes"
          value={monto(actual.ingreso)}
          onClick={alternar}
          hint={
            variacion === null
              ? "Sin datos del mes anterior"
              : `${variacion >= 0 ? "↑" : "↓"} ${Math.abs(variacion).toFixed(1)}% vs ${MESES[mesPrevio - 1]}`
          }
        />
        <Stat
          label="Costos y gastos del mes"
          value={monto(actual.salida)}
          onClick={alternar}
          hint={`Año: ${monto(acumuladoSalidas)}`}
        />
        <Stat
          label="Margen operativo"
          value={margen === null ? "—" : `${margen.toFixed(1)}%`}
          tone={margen !== null && margen < 0 ? "danger" : undefined}
          hint={`Resultado del mes ${monto(resultadoMes)}`}
        />
        <Stat
          label="Disponibilidad en bancos"
          value={monto(totalLiquidez)}
          onClick={alternar}
          hint={
            liquidez.length === 0
              ? "Sin cuentas con saldo"
              : `${liquidez.length} cuenta${liquidez.length === 1 ? "" : "s"}`
          }
        />
      </div>

      {borradores.total > 0 && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[12px] border border-warning/25 bg-warning-soft px-4 py-2.5 text-[0.8125rem] text-warning">
          {borradores.total} asiento{borradores.total === 1 ? "" : "s"} en
          borrador pendiente{borradores.total === 1 ? "" : "s"} de contabilizar.
          <button
            type="button"
            onClick={() => onIr("diario")}
            className="font-semibold underline underline-offset-2"
          >
            Ver libro diario
          </button>
        </p>
      )}

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          <FlujoChart meses={meses} year={year} />
        </div>
        <Tarjeta
          titulo="Liquidez bancaria"
          descripcion={
            bancos.length > 0
              ? "Saldo en libros por cuenta"
              : "Cajas y bancos del plan de cuentas"
          }
          accion={
            <Enlace
              onClick={() => onIr(bancos.length > 0 ? "bancos" : "cuentas")}
            >
              Ver cuentas →
            </Enlace>
          }
        >
          {liquidez.length === 0 ? (
            <p className="py-6 text-center text-[0.8125rem] text-ink-2">
              {plan === null && bancos.length === 0
                ? "No se pudieron leer los saldos de las cuentas."
                : "Aún no hay cuentas bancarias ni saldos en caja y bancos."}
            </p>
          ) : (
            <>
              <ul className="space-y-3.5">
                {liquidez.map((l) => (
                  <li key={l.id}>
                    <div className="flex items-baseline justify-between gap-3 text-[0.8125rem]">
                      <span className="min-w-0 truncate text-ink">
                        <span className="font-medium">{l.nombre}</span>
                        {l.detalle && (
                          <span className="text-ink-2"> · {l.detalle}</span>
                        )}
                      </span>
                      <span
                        className={cn(
                          "tabular shrink-0",
                          l.saldo < 0 ? "text-danger" : "text-ink",
                        )}
                      >
                        {monto(l.saldo)}
                        {l.saldo >= 0 && baseLiquidez > 0 && (
                          <span className="ml-1.5 text-[0.6875rem] text-ink-2">
                            {((l.saldo / baseLiquidez) * 100).toFixed(1)}%
                          </span>
                        )}
                      </span>
                    </div>
                    {l.saldo >= 0 && (
                      <Progress
                        className="mt-1.5"
                        value={
                          baseLiquidez > 0 ? (l.saldo / baseLiquidez) * 100 : 0
                        }
                        aria-label={`${l.nombre}: parte de la liquidez`}
                      />
                    )}
                  </li>
                ))}
              </ul>
              {hayNegativos && (
                <p className="mt-3 text-[0.75rem] text-ink-2">
                  Los saldos negativos no entran en el porcentaje.
                </p>
              )}
              <div className="mt-auto flex items-center justify-between rounded-[8px] bg-paper-2 px-3.5 py-2.5 pt-2.5">
                <span className="text-[0.8125rem] font-medium text-ink-2">
                  Total disponible
                </span>
                <span className="tabular font-display text-[1rem] font-semibold text-ink">
                  {monto(totalLiquidez)}
                </span>
              </div>
            </>
          )}
        </Tarjeta>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Tarjeta
          titulo="Próximas obligaciones DGII"
          descripcion={`Período fiscal ${MESES[mesPrevio - 1]} ${yearPrevio}`}
          accion={
            <Enlace onClick={() => onIr("impuestos")}>
              Módulo impuestos →
            </Enlace>
          }
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Concepto</TableHead>
                <TableHead>Vence</TableHead>
                <TableHead numeric>Importe</TableHead>
                <TableHead>Estado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {obligaciones.map((o) => (
                <TableRow key={o.clave}>
                  <TableCell className="font-medium">{o.concepto}</TableCell>
                  <TableCell className="tabular">
                    {o.vence ? fecha(o.vence) : "—"}
                  </TableCell>
                  <TableCell numeric className="tabular">
                    {o.importe}
                  </TableCell>
                  <TableCell>
                    <Badge variant={o.estado.variante}>{o.estado.texto}</Badge>
                  </TableCell>
                </TableRow>
              ))}
              {comprobantes.map((c) => (
                <TableRow key={c.clave}>
                  <TableCell className="font-medium">{c.concepto}</TableCell>
                  <TableCell className="tabular">—</TableCell>
                  <TableCell numeric className="tabular">
                    {c.quedan > 0 ? `${c.quedan} disponibles` : "0 disponibles"}
                  </TableCell>
                  <TableCell>
                    <Badge variant={c.estado.variante}>{c.estado.texto}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="mt-3 text-[0.75rem] text-ink-2">
            Fechas según calendario DGII; no indica si ya se declaró.
            {numerales === null && " No se pudieron leer los comprobantes NCF."}
          </p>
        </Tarjeta>

        <Tarjeta
          titulo="Cuentas críticas"
          descripcion="Cobros y pagos con saldo pendiente, por vencimiento"
        >
          {criticas === null ? (
            <p className="py-6 text-center text-[0.8125rem] text-ink-2">
              No se pudieron leer las cuentas pendientes.
            </p>
          ) : criticas.length === 0 ? (
            <p className="py-6 text-center text-[0.8125rem] text-ink-2">
              No hay cobros ni pagos con saldo pendiente.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Tercero</TableHead>
                  <TableHead>Documento</TableHead>
                  <TableHead numeric>Saldo</TableHead>
                  <TableHead>Vence</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {criticas.map((c) => {
                  const vencida = c.dueDate !== null && c.dueDate < hoyIso;
                  return (
                    <TableRow key={c.id}>
                      <TableCell>
                        <Badge
                          variant={c.tipo === "cobro" ? "success" : "info"}
                        >
                          {c.tipo === "cobro" ? "Cobro" : "Pago"}
                        </Badge>
                      </TableCell>
                      <TableCell className="max-w-[14rem] truncate font-medium">
                        {c.tercero ?? "Sin tercero"}
                      </TableCell>
                      <TableCell className="tabular text-ink-2">
                        {c.documento ?? `#${c.id}`}
                      </TableCell>
                      <TableCell numeric className="tabular">
                        {monto(aPesos(c.saldo, c.currency))}
                      </TableCell>
                      <TableCell
                        className={cn("tabular", vencida && "text-danger")}
                      >
                        {c.dueDate ? fecha(c.dueDate) : "Sin fecha"}
                        {vencida && " · vencida"}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </Tarjeta>
      </div>
    </div>
  );
}
