"use client";

import { useEffect, useState } from "react";
import { useErp } from "@/src/context/ErpContext";
import { hoyRD } from "@/src/lib/locales/atraso";
import { leerAppDataTipo } from "@/src/lib/locales/fetch";
import { leerPlanes } from "@/src/lib/locales/planes";
import { aPesos, type Moneda } from "@/src/lib/locales/moneda";
import {
  cobradoEnLocales,
  cuentasPorCobrarDeLocales,
  resumirAtrasos,
} from "@/src/lib/locales/receivables";
import { tipoProyecto } from "@/src/lib/proyectos/tipo";
import type { LocalesDeDivision } from "@/src/lib/dashboard/totales";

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

const sinResolver = (): ResumenAtraso => ({
  ...VACIO,
  montos: {},
  montosPendientes: {},
});

type Resultado = {
  resumen: ResumenAtraso;
  porDivision: Record<number, LocalesDeDivision>;
  planesError: boolean;
};

/** Locales de todos los proyectos: cobros y saldos por división, y atrasos. */
export function useLocalesGlobal() {
  const { divisions, isLoading } = useErp();
  const [resultado, setResultado] = useState<Resultado>({
    resumen: VACIO,
    porDivision: {},
    planesError: false,
  });
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    // Con las divisiones aún en camino, "sin locales" sería un cero falso.
    if (isLoading) return;
    const proyectos = divisions
      .filter((d) => tipoProyecto(d.metadata) === "locales")
      .map((d) => ({ id: d.id, uniqueId: d.metadata?.unique_id as string }))
      .filter((p) => Boolean(p.uniqueId));
    const controller = new AbortController();
    (async (): Promise<Resultado> => {
      const vacio = { resumen: VACIO, porDivision: {}, planesError: false };
      if (proyectos.length === 0) return vacio;
      const [leidos, datos] = await Promise.all([
        leerPlanes(controller.signal).catch((e) => {
          if (controller.signal.aborted) throw e;
          console.error("Error al cargar los planes de pago:", e);
          return null;
        }),
        Promise.all(
          proyectos.map(async (p) => ({
            id: p.id,
            tablas: await Promise.all(
              ["locales", "reservas", "payments", "User"].map((t) =>
                leerAppDataTipo(p.uniqueId, t, controller.signal),
              ),
            ),
          })),
        ),
      ]);
      const resumen = sinResolver();
      const porDivision: Record<number, LocalesDeDivision> = {};
      for (const { id, tablas } of datos) {
        const [locales, reservas, pagos, usuarios] = tablas;
        const cuentas = cuentasPorCobrarDeLocales(
          locales,
          reservas,
          pagos,
          usuarios,
          leidos?.planes ?? [],
          hoyRD(),
          leidos?.ambiguos,
        );
        porDivision[id] = {
          cobrado: cobradoEnLocales(locales, reservas, pagos).enPesos,
          pendiente: cuentas.reduce(
            (s, c) => s + aPesos(c.pendiente, c.moneda),
            0,
          ),
          valor: cuentas.reduce((s, c) => s + aPesos(c.valor, c.moneda), 0),
          vendidos: cuentas.length,
        };
        // Sin planes no se sabe nada: ni "sin plan" ni "al día".
        if (!leidos) continue;
        const r = resumirAtrasos(cuentas);
        resumen.clientes += r.clientes;
        resumen.locales += r.locales;
        resumen.sinPlan += r.sinPlan;
        resumen.noCalculable += r.noCalculable;
        resumen.sinFecha += r.sinFecha;
        resumen.pendientesMes += r.pendientesMes;
        for (const m of ["USD", "DOP"] as const) {
          if (r.montosPendientes[m])
            resumen.montosPendientes[m] =
              (resumen.montosPendientes[m] ?? 0) + r.montosPendientes[m]!;
          if (r.montos[m])
            resumen.montos[m] = (resumen.montos[m] ?? 0) + r.montos[m]!;
        }
      }
      return { resumen, porDivision, planesError: !leidos };
    })()
      .then((r) => {
        setResultado(r);
        setError(false);
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        console.error("Error al cargar los locales:", e);
        setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setCargando(false);
      });
    return () => controller.abort();
  }, [divisions, isLoading]);

  return {
    resumen: resultado.resumen,
    porDivision: resultado.porDivision,
    planesError: resultado.planesError,
    cargando,
    error,
  };
}
