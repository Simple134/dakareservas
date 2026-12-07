"use client";

import {
  CuentaCorrienteModule,
  type CuentaCorrienteModuleProps,
} from "./CuentaCorrienteModule";
import { generateCuentasPorPagarPDF } from "@/lib/generateCuentasPorPagarPDF";

interface CuentasPorPagarModuleProps {
  projectId: string | number;
  projectName?: string;
  budgetCategories?: CuentaCorrienteModuleProps["budgetCategories"];
  onChanged?: () => void;
}

export function CuentasPorPagarModule({
  projectId,
  projectName,
  budgetCategories,
  onChanged,
}: CuentasPorPagarModuleProps) {
  return (
    <CuentaCorrienteModule
      projectId={projectId}
      projectName={projectName}
      isSell={false}
      labels={{
        total: "Total en compras",
        aplicado: "Pagado",
        pendiente: "Pendiente por pagar",
        vacio: "No hay facturas de compra en este proyecto.",
        tabla: "Detalle de cuenta por pagar",
      }}
      onDownloadPDF={generateCuentasPorPagarPDF}
      budgetCategories={budgetCategories}
      onChanged={onChanged}
    />
  );
}
