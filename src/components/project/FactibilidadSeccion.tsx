"use client";

import { useCallback } from "react";
import {
  ErrorBox,
  TableSkeleton,
  useCarga,
} from "@/src/components/contabilidad/shared";
import { FactibilidadDetalle } from "@/src/components/contabilidad/FactibilidadDetalle";
import { fetchFactibilidad } from "@/src/lib/accounting/client";
import { money } from "@/src/lib/format";

/** Análisis de factibilidad del proyecto, siempre en pesos. */
export function FactibilidadSeccion({ divisionId }: { divisionId: number }) {
  const cargar = useCallback(() => fetchFactibilidad(divisionId), [divisionId]);
  const { data, loading, error, reload } = useCarga(cargar);

  if (error && !data) return <ErrorBox message={error} onRetry={reload} />;
  if (loading && !data) return <TableSkeleton rows={6} />;
  const proyecto = data?.proyectos[0];
  if (!data || !proyecto)
    return <ErrorBox message="No se encontró el proyecto." onRetry={reload} />;
  return (
    <FactibilidadDetalle
      proyecto={proyecto}
      formatear={money}
      tasa={data.tasa}
    />
  );
}
