"use client";

import { useMemo, useState } from "react";
import {
  CuentaCorrienteModule,
  type CuentaCorrienteModuleProps,
  type CuentaRow,
  type FiltroPlan,
} from "./CuentaCorrienteModule";
import { AlertaAtraso } from "@/src/components/projects/AlertaAtraso";
import {
  avisosDeCuenta,
  estadoPlanDe,
  textoCuotaDelMes,
  textoNoCalculable,
} from "@/src/lib/locales/receivables";
import { generateCuentasPorCobrarPDF } from "@/lib/generateCuentasPorCobrarPDF";
import { useCuentasLocales } from "@/src/hooks/useCuentasLocales";

/* La implementación está en CuentaCorrienteModule: este módulo y su gemelo de
 * pagar eran el mismo archivo duplicado. */

interface CuentasPorCobrarModuleProps {
  projectId: string | number;
  projectName?: string;
  /** Solo los proyectos con locales en venta tienen `unique_id`. */
  uniqueId?: string;
  onVerLocal?: (localId: number) => void;
  budgetCategories?: CuentaCorrienteModuleProps["budgetCategories"];
  onChanged?: () => void;
}

export function CuentasPorCobrarModule({
  projectId,
  projectName,
  uniqueId,
  onVerLocal,
  budgetCategories,
  onChanged,
}: CuentasPorCobrarModuleProps) {
  const { cuentas, planesError, estado, reintentar } =
    useCuentasLocales(uniqueId);
  const [filtroPlan, setFiltroPlan] = useState<FiltroPlan>("todos");

  // Un local vendido es una factura más: entra en la misma tabla y totales.
  const filasLocales: CuentaRow[] = useMemo(
    () =>
      cuentas.map((c) => ({
        id: `local-${c.localId}`,
        fecha: c.fecha,
        descripcion: `${c.nombre} · Nivel ${c.nivel}`,
        detalle: c.cliente ?? "Sin cliente asignado",
        itbis: 0,
        isrRetenido: 0,
        montoTotal: c.valor,
        montoAplicado: c.cobrado,
        aplicadoDOP: c.recibidoDOP,
        balancePendiente: c.pendiente,
        moneda: c.moneda,
        localId: c.localId,
        estadoPlan: estadoPlanDe(c),
        motivoNoCalculable: c.atrasoNoCalculable
          ? textoNoCalculable[c.atrasoNoCalculable]
          : undefined,
        avisosPlan: avisosDeCuenta(c),
        pendienteMes: textoCuotaDelMes(c) ?? undefined,
        diasAtraso: c.atraso?.diasAtraso,
        montoAtrasado: c.atraso?.montoAtrasado,
      })),
    [cuentas],
  );

  return (
    <div className="space-y-4">
      {estado === "listo" && (
        <AlertaAtraso
          planesError={planesError}
          cuentas={cuentas}
          onVerAtrasados={() => setFiltroPlan("atraso")}
        />
      )}
      <CuentaCorrienteModule
        projectId={projectId}
        projectName={projectName}
        isSell
        labels={{
          total: "Total facturado",
          aplicado: "Cobrado",
          pendiente: "Pendiente por cobrar",
          vacio:
            "No hay facturas de venta ni locales vendidos en este proyecto.",
          tabla: "Detalle de cuenta por cobrar",
        }}
        onDownloadPDF={generateCuentasPorCobrarPDF}
        extraRows={filasLocales}
        extraEstado={estado}
        onRetryExtra={reintentar}
        onVerLocal={onVerLocal}
        budgetCategories={budgetCategories}
        onChanged={onChanged}
        filtroPlan={filtroPlan}
        onFiltroPlanChange={setFiltroPlan}
      />
    </div>
  );
}
