"use client";

import { useEffect, useState } from "react";
import type { InvoiceItem } from "@/src/types/erp";
import type {
  CategoriaPresupuesto,
  Presupuesto,
} from "@/src/types/presupuesto";
import { avancePorPartida, type Avance } from "./avance";

interface PresupuestoDivision {
  presupuesto?: Presupuesto;
  categorias: CategoriaPresupuesto[];
  avance?: Avance;
  cargando: boolean;
}

const VACIO: PresupuestoDivision = { categorias: [], cargando: false };

const facturasDe = async (
  divisionId: number,
  isSell: boolean,
  signal: AbortSignal,
): Promise<InvoiceItem[]> => {
  const params = new URLSearchParams({
    divisionId: String(divisionId),
    isSell: String(isSell),
    type: "INVOICE",
    elements: "1000",
    page: "1",
    ignoreDetailedData: "false",
  });
  const res = await fetch(`/api/erp/pendingRecord?${params}`, { signal });
  if (!res.ok) return [];
  return (await res.json()).items ?? [];
};

/** Presupuesto de un proyecto y su avance, para los diálogos que no lo reciben
 * de la página del proyecto. Solo consulta cuando `enabled`. */
export function usePresupuestoDivision(
  divisionId: number | undefined,
  enabled: boolean,
): PresupuestoDivision {
  const [estado, setEstado] = useState<PresupuestoDivision>(VACIO);

  useEffect(() => {
    if (!enabled || !divisionId) return;
    const controller = new AbortController();
    const { signal } = controller;

    (async () => {
      setEstado((prev) => ({ ...prev, cargando: true }));
      try {
        const res = await fetch(`/api/erp/divisions/${divisionId}`, { signal });
        if (!res.ok) throw new Error(`División ${divisionId}: ${res.status}`);
        const d = await res.json();
        const division = Array.isArray(d) ? d[0] : d;
        const presupuesto = division?.metadata?.presupuesto as
          | Presupuesto
          | undefined;
        const guardadas = division?.metadata?.budgetCategories;
        const categorias = Array.isArray(guardadas)
          ? (guardadas as CategoriaPresupuesto[])
          : [];
        if (!presupuesto) {
          setEstado({ categorias, cargando: false });
          return;
        }
        const [ventas, compras] = await Promise.all([
          facturasDe(divisionId, true, signal),
          facturasDe(divisionId, false, signal),
        ]);
        setEstado({
          presupuesto,
          categorias,
          avance: avancePorPartida({ categorias, ventas, compras }),
          cargando: false,
        });
      } catch (error) {
        if (signal.aborted) return;
        console.error("Error al cargar el presupuesto del proyecto:", error);
        setEstado(VACIO);
      }
    })();

    return () => controller.abort();
  }, [divisionId, enabled]);

  return estado;
}
