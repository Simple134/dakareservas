"use client";

import { useMemo } from "react";
import { useErp } from "@/src/context/ErpContext";
import {
  calcularTotales,
  type DashboardTotales,
  type LocalesDeDivision,
} from "@/src/lib/dashboard/totales";

export type { ProjectSummary } from "@/src/lib/dashboard/totales";

/* Envoltorio de `calcularTotales`: el cálculo vive en src/lib/dashboard/totales.ts.
 * Nada de lo que se muestre se inventa; si un dato no existe en Supabase se
 * omite la tarjeta. `locales` son los cobros y saldos de locales por división.
 */

export type DashboardMetrics = DashboardTotales & {
  isLoading: boolean;
  error: string | null;
  /** Facturas que existen y no entraron al censo. */
  missingInvoices: number;
};

export function useDashboardMetrics(
  locales?: Record<number, LocalesDeDivision>,
): DashboardMetrics {
  const { divisions, pendingRecords, isLoading, error } = useErp();

  return useMemo(() => {
    const items = pendingRecords?.items ?? [];
    return {
      ...calcularTotales(items, divisions, locales),
      isLoading,
      error,
      missingInvoices: Math.max(
        (pendingRecords?.totalItems ?? 0) - items.length,
        0,
      ),
    };
  }, [divisions, pendingRecords, locales, isLoading, error]);
}
