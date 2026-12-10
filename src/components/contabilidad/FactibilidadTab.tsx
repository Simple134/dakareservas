"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { fetchFactibilidad } from "@/src/lib/accounting/client";
import { percent } from "@/src/lib/format";
import {
  ESTADO_FACTIBILIDAD,
  FactibilidadDetalle,
  Porcentaje,
} from "./FactibilidadDetalle";
import {
  ErrorBox,
  Stat,
  TableSkeleton,
  useCarga,
  useMonedaVista,
} from "./shared";
import { cn } from "@/src/lib/utils";

const COLUMNAS = [
  "Proyecto",
  "Ingreso proyectado",
  "Costo",
  "Ganancia",
  "Margen",
  "ROI",
  "Vendido",
  "Ejecución",
  "Estado",
];

export function FactibilidadTab() {
  const { monto } = useMonedaVista();
  const cargar = useCallback(() => fetchFactibilidad(), []);
  const { data, loading, error, reload } = useCarga(cargar);
  const [elegido, setElegido] = useState<number | null>(null);

  const filas = useMemo(
    () =>
      [...(data?.proyectos ?? [])].sort(
        (a, b) =>
          (b.resultado.gananciaProyectada ?? -Infinity) -
          (a.resultado.gananciaProyectada ?? -Infinity),
      ),
    [data],
  );

  if (error && !data) return <ErrorBox message={error} onRetry={reload} />;
  if (loading && !data) return <TableSkeleton rows={6} />;
  if (!data) return null;

  const proyecto = filas.find((p) => p.id === elegido);
  if (proyecto) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="outline" onClick={() => setElegido(null)}>
            <ArrowLeft className="h-4 w-4" aria-hidden /> Volver a proyectos
          </Button>
          <Link
            href={`/admin/projects/${proyecto.id}?section=factibilidad`}
            className="inline-flex min-h-11 items-center text-[0.8125rem] font-semibold text-ink underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            Abrir proyecto
          </Link>
        </div>
        <FactibilidadDetalle
          proyecto={proyecto}
          formatear={monto}
          tasa={data.tasa}
        />
      </div>
    );
  }

  const c = data.cartera;
  return (
    <div className="space-y-4">
      {error && <ErrorBox message={error} onRetry={reload} />}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Ingreso proyectado" value={monto(c.ingreso)} />
        <Stat
          label="Costo"
          hint="Presupuesto en locales, gastado en obras"
          value={monto(c.costo)}
        />
        <Stat
          label="Ganancia proyectada"
          value={monto(c.ganancia)}
          tone={c.ganancia < 0 ? "danger" : undefined}
        />
        <Stat
          label="Margen ponderado"
          value={c.margen === null ? "—" : percent(c.margen * 100)}
          hint="Ganancia total sobre ingreso total"
        />
      </div>

      {filas.length === 0 ? (
        <p className="rounded-[12px] border border-rule bg-paper px-4 py-6 text-center text-[0.8125rem] text-ink-2">
          No hay proyectos activos.
        </p>
      ) : (
        <div className="overflow-hidden rounded-[12px] border border-rule bg-paper">
          <div className="table-scroll overflow-x-auto">
            <table className="w-full min-w-[56rem] text-[0.8125rem]">
              <thead className="bg-paper-2 text-left">
                <tr>
                  {COLUMNAS.map((t, i) => (
                    <th
                      key={t}
                      scope="col"
                      className={cn(
                        "eyebrow px-4 py-2",
                        i > 0 && i < 8 && "text-right",
                      )}
                    >
                      {t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filas.map((p) => {
                  const r = p.resultado;
                  const estado = ESTADO_FACTIBILIDAD[r.estado];
                  const costo =
                    p.entrada.modelo === "obra"
                      ? p.entrada.gastado
                      : p.entrada.costoPresupuestado;
                  return (
                    <tr
                      key={p.id}
                      onClick={() => setElegido(p.id)}
                      className="cursor-pointer border-b border-rule last:border-0 hover:bg-paper-2"
                    >
                      <td className="px-4 py-1">
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            setElegido(p.id);
                          }}
                          className="min-h-11 text-left font-semibold text-ink [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                        >
                          {p.nombre}
                        </button>
                      </td>
                      <td className="tabular px-4 py-2 text-right whitespace-nowrap">
                        {monto(p.entrada.ingresoProyectado)}
                      </td>
                      <td className="tabular px-4 py-2 text-right whitespace-nowrap">
                        {costo === null ? (
                          <span title="Sin presupuesto cargado">—</span>
                        ) : (
                          monto(costo)
                        )}
                      </td>
                      <td
                        className={cn(
                          "tabular px-4 py-2 text-right whitespace-nowrap",
                          (r.gananciaProyectada ?? 0) < 0 && "text-danger",
                        )}
                      >
                        {r.gananciaProyectada === null ? (
                          <span title="Sin presupuesto cargado">—</span>
                        ) : (
                          monto(r.gananciaProyectada)
                        )}
                      </td>
                      <td className="tabular px-4 py-2 text-right">
                        <Porcentaje
                          valor={r.margenProyectado}
                          motivo="Faltan presupuesto o ingreso proyectado"
                        />
                      </td>
                      <td className="tabular px-4 py-2 text-right">
                        <Porcentaje
                          valor={r.roiProyectado}
                          motivo="Sin presupuesto cargado"
                        />
                      </td>
                      <td className="tabular px-4 py-2 text-right">
                        <Porcentaje
                          valor={r.avanceVentas}
                          motivo="Sin ingreso proyectado"
                        />
                      </td>
                      <td
                        className={cn(
                          "tabular px-4 py-2 text-right",
                          (r.ejecucionPresupuesto ?? 0) > 1 && "text-danger",
                        )}
                      >
                        <Porcentaje
                          valor={r.ejecucionPresupuesto}
                          motivo="Sin presupuesto cargado"
                        />
                      </td>
                      <td
                        className={cn(
                          "px-4 py-2 font-semibold whitespace-nowrap",
                          estado.clase,
                        )}
                      >
                        {estado.texto}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
