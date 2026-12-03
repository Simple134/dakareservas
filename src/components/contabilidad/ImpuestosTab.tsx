"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { Badge } from "@/src/components/ui/badge";
import { SelectField } from "@/src/components/ui/native-select";
import { fetchTaxSummary } from "@/src/lib/accounting/client";
import { ErrorBox, TableSkeleton, dop, useCarga } from "./shared";

const MESES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];

export function ImpuestosTab() {
  const actual = new Date().getFullYear();
  const [year, setYear] = useState(actual);
  const cargar = useCallback(() => fetchTaxSummary(year), [year]);
  const { data, loading, error, noInstalado, reload } = useCarga(cargar);

  return (
    <div className="space-y-4">
      <SelectField
        label="Año"
        className="w-32"
        value={String(year)}
        onChange={(e) => setYear(Number(e.target.value))}
      >
        {Array.from({ length: 5 }, (_, i) => actual - i).map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </SelectField>

      {error && (
        <ErrorBox message={error} onRetry={noInstalado ? undefined : reload} />
      )}
      {loading && !data ? (
        <TableSkeleton rows={6} />
      ) : (
        data && (
          <div className="overflow-hidden rounded-[12px] border border-rule bg-paper">
            <div className="table-scroll">
              <table className="w-full text-[0.8125rem]">
                <thead className="bg-paper-2 text-left">
                  <tr className="border-b border-rule">
                    <th className="eyebrow px-4 py-2.5">Mes</th>
                    <th className="eyebrow px-4 py-2.5 text-right">
                      ITBIS ventas
                    </th>
                    <th className="eyebrow px-4 py-2.5 text-right">
                      ITBIS compras
                    </th>
                    <th className="eyebrow px-4 py-2.5 text-right">
                      ITBIS neto
                    </th>
                    <th className="eyebrow px-4 py-2.5 text-right">
                      ISR retenido
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.months.map((mes) => (
                    <tr key={mes.month} className="border-b border-rule">
                      <td className="px-4 py-2.5">{MESES[mes.month - 1]}</td>
                      <td className="tabular px-4 py-2.5 text-right">
                        {dop(mes.itbisVentas)}
                      </td>
                      <td className="tabular px-4 py-2.5 text-right">
                        {dop(mes.itbisCompras)}
                      </td>
                      <td
                        className={`tabular px-4 py-2.5 text-right ${mes.itbisNeto < 0 ? "text-success" : ""}`}
                      >
                        {dop(mes.itbisNeto)}
                      </td>
                      <td className="tabular px-4 py-2.5 text-right">
                        {dop(mes.isrRetenido)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-paper-2 font-semibold">
                    <td className="px-4 py-2.5">Total {data.year}</td>
                    <td className="tabular px-4 py-2.5 text-right">
                      {dop(data.totals.itbisVentas)}
                    </td>
                    <td className="tabular px-4 py-2.5 text-right">
                      {dop(data.totals.itbisCompras)}
                    </td>
                    <td className="tabular px-4 py-2.5 text-right">
                      {dop(data.totals.itbisNeto)}
                    </td>
                    <td className="tabular px-4 py-2.5 text-right">
                      {dop(data.totals.isrRetenido)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="border-t border-rule px-4 py-2.5 text-[0.75rem] text-ink-3">
              ITBIS neto positivo es a pagar; en verde, saldo a favor.
            </p>
          </div>
        )
      )}

      <p className="text-[0.8125rem] text-ink-2">
        Las secuencias de comprobantes fiscales (NCF) se administran en{" "}
        <Link
          href="/admin/settings"
          className="font-medium text-gold-strong underline underline-offset-2"
        >
          Configuración → Comprobantes
        </Link>
        .
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        {[
          {
            t: "Formatos 606, 607 y 608",
            d: "Exportación a TXT para la DGII.",
          },
          {
            t: "Comprobantes electrónicos (e-CF)",
            d: "Emisión y transmisión a la DGII.",
          },
        ].map((x) => (
          <div
            key={x.t}
            className="rounded-[12px] border border-dashed border-rule-strong bg-paper-2 p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-[0.875rem] font-semibold text-ink">{x.t}</p>
              <Badge variant="outline">Próximamente</Badge>
            </div>
            <p className="mt-1 text-[0.8125rem] text-ink-2">
              {x.d} Aún no está disponible.
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
