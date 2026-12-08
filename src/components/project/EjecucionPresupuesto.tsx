"use client";

import { dinero } from "@/src/components/project/PresupuestoEditor";
import type { ResumenEjecucion } from "@/src/lib/presupuesto/avance";
import { cn } from "@/src/lib/utils";

/** Presupuestado − ejecutado: rojo con «Pérdida» si es negativo, verde con «Disponible» si no. */
export function Diferencia({
  presupuestado,
  ejecutado,
  className,
}: {
  presupuestado: number;
  ejecutado: number;
  className?: string;
}) {
  const d = Math.round((presupuestado - ejecutado) * 100) / 100;
  return (
    <span
      className={cn(
        "tabular font-mono",
        d < 0 ? "text-danger" : d > 0 ? "text-success" : "text-ink-2",
        className,
      )}
    >
      {d !== 0 && (
        <span className="mr-1 font-sans text-[0.6875rem] uppercase tracking-[0.04em]">
          {d < 0 ? "Pérdida" : "Disponible"}
        </span>
      )}
      {dinero(Math.abs(d))}
    </span>
  );
}

/** Barra de avance de lo ejecutado: llena y roja al pasarse del presupuesto. */
export function BarraEjecucion({
  presupuestado,
  ejecutado,
}: {
  presupuestado: number;
  ejecutado: number;
}) {
  if (presupuestado <= 0 && ejecutado <= 0)
    return <p className="mt-1.5 text-[0.75rem] text-ink-3">Sin importe</p>;
  const excedido = ejecutado > presupuestado + 0.005;
  const pct =
    presupuestado > 0 ? Math.round((ejecutado / presupuestado) * 100) : 100;
  return (
    <>
      <div
        role="img"
        aria-label={excedido ? "Presupuesto excedido" : `${pct} % ejecutado`}
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-paper-3"
      >
        <div
          className={cn(
            "h-full rounded-full",
            excedido ? "bg-danger" : "bg-gold",
          )}
          style={{ width: `${Math.min(100, pct)}%` }}
        />
      </div>
      <p
        className={cn(
          "tabular mt-1.5 text-[0.75rem]",
          excedido ? "text-danger" : "text-ink-2",
        )}
      >
        {pct} % ejecutado · {dinero(ejecutado)} de {dinero(presupuestado)}
        {excedido && <> · Excedido por {dinero(ejecutado - presupuestado)}</>}
      </p>
    </>
  );
}

/** Tarjetas del encabezado: presupuesto, ejecutado, diferencia y partidas excedidas. */
export function ResumenEjecucionTarjetas({
  resumen,
  nota,
}: {
  resumen: ResumenEjecucion;
  nota?: string;
}) {
  const perdida = resumen.diferencia < 0;
  const tarjetas: { etiqueta: string; valor: React.ReactNode }[] = [
    { etiqueta: "Presupuesto total", valor: dinero(resumen.presupuestado) },
    { etiqueta: "Ejecutado total", valor: dinero(resumen.ejecutado) },
    {
      etiqueta: perdida ? "Pérdida total" : "Disponible total",
      valor: (
        <span className={perdida ? "text-danger" : "text-success"}>
          {dinero(Math.abs(resumen.diferencia))}
        </span>
      ),
    },
    {
      etiqueta: "Partidas excedidas",
      valor: (
        <span className={resumen.excedidas > 0 ? "text-danger" : undefined}>
          {resumen.excedidas}
        </span>
      ),
    },
  ];
  return (
    <div className="space-y-2">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tarjetas.map((t) => (
          <div
            key={t.etiqueta}
            className="rounded-[12px] border border-rule bg-paper px-4 py-3"
          >
            <dt className="text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-ink-3">
              {t.etiqueta}
            </dt>
            <dd className="tabular mt-1 font-mono text-lg font-semibold text-ink">
              {t.valor}
            </dd>
          </div>
        ))}
      </dl>
      {resumen.sinPartida > 0 && (
        <p className="text-[0.75rem] text-ink-2">
          El ejecutado incluye {dinero(resumen.sinPartida)} en compras sin
          partida.
        </p>
      )}
      {nota && <p className="text-[0.75rem] text-ink-2">{nota}</p>}
    </div>
  );
}
