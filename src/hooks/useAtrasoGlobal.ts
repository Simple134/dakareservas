"use client";

import { useEffect, useState } from "react";
import { useErp } from "@/src/context/ErpContext";
import { hoyRD } from "@/src/lib/locales/atraso";
import { leerAppDataTipo } from "@/src/lib/locales/fetch";
import { leerPlanes } from "@/src/lib/locales/planes";
import type { Moneda } from "@/src/lib/locales/moneda";
import { cuentasPorCobrarDeLocales } from "@/src/lib/locales/receivables";

export interface ResumenAtraso {
  clientes: number;
  locales: number;
  montos: Partial<Record<Moneda, number>>;
}

const VACIO: ResumenAtraso = { clientes: 0, locales: 0, montos: {} };

/** Clientes en atraso de todos los proyectos con locales; sin planes, todo en cero. */
export function useAtrasoGlobal() {
  const { divisions } = useErp();
  const [resumen, setResumen] = useState<ResumenAtraso>(VACIO);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    const ids = divisions
      .map((d) => d.metadata?.unique_id as string | undefined)
      .filter((id): id is string => Boolean(id));
    const controller = new AbortController();
    (async () => {
      const planes =
        ids.length > 0
          ? await leerPlanes(controller.signal).catch(() => [])
          : [];
      if (planes.length === 0) return VACIO;
      const clientes = new Set<string>();
      const resumen: ResumenAtraso = { clientes: 0, locales: 0, montos: {} };
      for (const id of ids) {
        const [locales, reservas, pagos, usuarios] = await Promise.all(
          ["locales", "reservas", "payments", "User"].map((t) =>
            leerAppDataTipo(id, t, controller.signal),
          ),
        );
        for (const c of cuentasPorCobrarDeLocales(
          locales,
          reservas,
          pagos,
          usuarios,
          planes,
          hoyRD(),
        )) {
          if (!c.atraso?.enAtraso) continue;
          resumen.locales++;
          clientes.add(`${id}:${c.clienteId ?? `local-${c.localId}`}`);
          resumen.montos[c.moneda] =
            (resumen.montos[c.moneda] ?? 0) + c.atraso.montoAtrasado;
        }
      }
      resumen.clientes = clientes.size;
      return resumen;
    })()
      .then(setResumen)
      .catch((error) => {
        if (!controller.signal.aborted)
          console.error("Error al calcular los atrasos:", error);
      })
      .finally(() => {
        if (!controller.signal.aborted) setCargando(false);
      });
    return () => controller.abort();
  }, [divisions]);

  return { resumen, cargando };
}
