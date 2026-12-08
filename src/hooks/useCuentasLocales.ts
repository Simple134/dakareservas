"use client";

import { useCallback, useEffect, useState } from "react";
import { useAppDataRealtime } from "@/src/hooks/useAppDataRealtime";
import { leerAppDataTipo } from "@/src/lib/locales/fetch";
import { hoyRD, type PlanGuardado } from "@/src/lib/locales/atraso";
import { leerPlanes } from "@/src/lib/locales/planes";
import {
  cuentasPorCobrarDeLocales,
  type CuentaLocal,
} from "@/src/lib/locales/receivables";

type Estado = "cargando" | "listo" | "error";

/** Locales vendidos del proyecto como cuentas por cobrar. Sin `uniqueId`, vacío. */
export function useCuentasLocales(uniqueId?: string) {
  const [cuentas, setCuentas] = useState<CuentaLocal[]>([]);
  const [planes, setPlanes] = useState<PlanGuardado[]>([]);
  const [planesError, setPlanesError] = useState(false);
  const [estado, setEstado] = useState<Estado>(uniqueId ? "cargando" : "listo");
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    if (!uniqueId) return;
    const controller = new AbortController();
    Promise.all([
      Promise.all(
        ["locales", "reservas", "payments", "User"].map((t) =>
          leerAppDataTipo(uniqueId, t, controller.signal),
        ),
      ),
      leerPlanes(controller.signal).catch((e) => {
        if (controller.signal.aborted) throw e;
        console.error("Error al cargar los planes de pago:", e);
        return null;
      }),
    ])
      .then(([[locales, reservas, pagos, clientes], leidos]) => {
        setPlanes(leidos?.planes ?? []);
        setPlanesError(leidos === null);
        const calculadas = cuentasPorCobrarDeLocales(
          locales,
          reservas,
          pagos,
          clientes,
          leidos?.planes ?? [],
          hoyRD(),
          leidos?.ambiguos,
        );
        // Sin planes no se sabe nada: ni "sin plan" ni "al día".
        setCuentas(
          leidos
            ? calculadas
            : calculadas.map((c) => ({
                ...c,
                atraso: null,
                atrasoNoCalculable: "planes" as const,
              })),
        );
        setEstado("listo");
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        console.error("Error al cargar los locales por cobrar:", error);
        setEstado("error");
      });
    return () => controller.abort();
  }, [uniqueId, intento]);

  // Un cambio en cualquier tipo relevante vuelve a calcular las cuentas, sin
  // pasar por "cargando": la tabla no parpadea.
  useAppDataRealtime(uniqueId, (cambio) => {
    if (
      cambio.tipo === null ||
      ["locales", "reservas", "payments", "User"].includes(cambio.tipo)
    )
      setIntento((n) => n + 1);
  });

  const reintentar = useCallback(() => {
    setEstado("cargando");
    setIntento((n) => n + 1);
  }, []);

  return { cuentas, planes, planesError, estado, reintentar };
}
