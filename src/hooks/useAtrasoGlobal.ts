"use client";

import { useEffect, useState } from "react";
import { useErp } from "@/src/context/ErpContext";
import { hoyRD } from "@/src/lib/locales/atraso";
import { leerAppDataTipo } from "@/src/lib/locales/fetch";
import { leerPlanes } from "@/src/lib/locales/planes";
import type { Moneda } from "@/src/lib/locales/moneda";
import {
  cuentasPorCobrarDeLocales,
  resumirAtrasos,
} from "@/src/lib/locales/receivables";

export interface ResumenAtraso {
  clientes: number;
  locales: number;
  montos: Partial<Record<Moneda, number>>;
  /** Locales vendidos sin plan: su atraso no se puede saber. */
  sinPlan: number;
  /** Con plan, pero sin atraso confiable (moneda distinta, sin valor o número repetido). */
  noCalculable: number;
  /** Cuentas con pagos sin fecha, que no entran al cálculo. */
  sinFecha: number;
  /** Cuotas de este mes aún sin pagar, y su monto por moneda. */
  pendientesMes: number;
  montosPendientes: Partial<Record<Moneda, number>>;
}

const VACIO: ResumenAtraso = {
  clientes: 0,
  locales: 0,
  montos: {},
  sinPlan: 0,
  noCalculable: 0,
  sinFecha: 0,
  pendientesMes: 0,
  montosPendientes: {},
};

/** Atrasos de todos los proyectos con locales, más lo que no se pudo calcular. */
export function useAtrasoGlobal() {
  const { divisions } = useErp();
  const [resumen, setResumen] = useState<ResumenAtraso>(VACIO);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    const ids = divisions
      .map((d) => d.metadata?.unique_id as string | undefined)
      .filter((id): id is string => Boolean(id));
    const controller = new AbortController();
    (async () => {
      if (ids.length === 0) return VACIO;
      const { planes, ambiguos } = await leerPlanes(controller.signal);
      const datos = await Promise.all(
        ids.map(async (id) => ({
          tablas: await Promise.all(
            ["locales", "reservas", "payments", "User"].map((t) =>
              leerAppDataTipo(id, t, controller.signal),
            ),
          ),
        })),
      );
      const resumen: ResumenAtraso = { ...VACIO, montos: {} };
      for (const { tablas } of datos) {
        const [locales, reservas, pagos, usuarios] = tablas;
        const r = resumirAtrasos(
          cuentasPorCobrarDeLocales(
            locales,
            reservas,
            pagos,
            usuarios,
            planes,
            hoyRD(),
            ambiguos,
          ),
        );
        resumen.clientes += r.clientes;
        resumen.locales += r.locales;
        resumen.sinPlan += r.sinPlan;
        resumen.noCalculable += r.noCalculable;
        resumen.sinFecha += r.sinFecha;
        resumen.pendientesMes += r.pendientesMes;
        for (const m of ["USD", "DOP"] as const)
          if (r.montosPendientes[m])
            resumen.montosPendientes[m] =
              (resumen.montosPendientes[m] ?? 0) + r.montosPendientes[m]!;
        for (const m of ["USD", "DOP"] as const)
          if (r.montos[m])
            resumen.montos[m] = (resumen.montos[m] ?? 0) + r.montos[m]!;
      }
      return resumen;
    })()
      .then((r) => {
        setResumen(r);
        setError(false);
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        console.error("Error al calcular los atrasos:", e);
        setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setCargando(false);
      });
    return () => controller.abort();
  }, [divisions]);

  return { resumen, cargando, error };
}
