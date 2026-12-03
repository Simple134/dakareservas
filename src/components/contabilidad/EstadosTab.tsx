"use client";

import { useCallback, useState } from "react";
import { Printer } from "lucide-react";
import { Badge } from "@/src/components/ui/badge";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import {
  fetchBalanceGeneral,
  fetchEstadoResultados,
} from "@/src/lib/accounting/client";
import { shortDate } from "@/src/lib/format";
import type { StatementSection } from "@/src/types/accounting";
import {
  ErrorBox,
  Field,
  TableSkeleton,
  hoy,
  inicioDeAnio,
  useCarga,
  useMonedaVista,
} from "./shared";

function Seccion({ titulo, s }: { titulo: string; s: StatementSection }) {
  const { monto } = useMonedaVista();
  return (
    <>
      <tr className="bg-paper-2">
        <td colSpan={3} className="eyebrow px-4 py-2">
          {titulo}
        </td>
      </tr>
      {s.rows.length === 0 && (
        <tr>
          <td colSpan={3} className="px-4 py-2 text-ink-3">
            Sin movimientos.
          </td>
        </tr>
      )}
      {s.rows.map((r) => (
        <tr
          key={r.accountId}
          className="border-b border-rule print:break-inside-avoid"
        >
          <td className="tabular w-28 px-4 py-2 font-mono text-[0.75rem]">
            {r.code}
          </td>
          <td className="px-4 py-2 [overflow-wrap:anywhere]">{r.name}</td>
          <td className="tabular px-4 py-2 text-right whitespace-nowrap">
            {monto(r.amount)}
          </td>
        </tr>
      ))}
      <tr className="border-b border-rule font-semibold">
        <td colSpan={2} className="px-4 py-2">
          Total {titulo.toLowerCase()}
        </td>
        <td className="tabular px-4 py-2 text-right whitespace-nowrap">
          {monto(s.total)}
        </td>
      </tr>
    </>
  );
}

function Lienzo({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-[12px] border border-rule bg-paper print:overflow-visible print:rounded-none print:border-0">
      <div className="table-scroll print:overflow-visible">
        <table className="w-full text-[0.8125rem]">
          <tbody>{children}</tbody>
        </table>
      </div>
    </div>
  );
}

function Balance() {
  const { monto } = useMonedaVista();
  const [asOf, setAsOf] = useState(hoy());
  const cargar = useCallback(() => fetchBalanceGeneral(asOf), [asOf]);
  const { data, loading, error, reload } = useCarga(cargar);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <Field label="Fecha de corte" htmlFor="bg-corte" className="w-44">
          <Input
            id="bg-corte"
            type="date"
            value={asOf}
            onChange={(e) => e.target.value && setAsOf(e.target.value)}
          />
        </Field>
        <Button variant="outline" onClick={() => window.print()}>
          <Printer className="h-4 w-4" /> Imprimir
        </Button>
      </div>
      {error && <ErrorBox message={error} onRetry={reload} />}
      {loading && !data ? (
        <TableSkeleton rows={6} />
      ) : (
        data && (
          <>
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-[1rem] font-semibold text-ink">
                Balance general al {shortDate(data.asOf)}
              </h3>
              {data.cuadra ? (
                <Badge variant="success" dot>
                  Cuadra
                </Badge>
              ) : (
                <Badge variant="danger" dot>
                  No cuadra · diferencia {monto(data.diferencia)}
                </Badge>
              )}
            </div>
            <Lienzo>
              <Seccion titulo="Activo" s={data.activo} />
              <Seccion titulo="Pasivo" s={data.pasivo} />
              <Seccion titulo="Patrimonio" s={data.patrimonio} />
              <tr className="border-b border-rule">
                <td colSpan={2} className="px-4 py-2">
                  Resultado del período
                </td>
                <td className="tabular px-4 py-2 text-right whitespace-nowrap">
                  {monto(data.resultadoPeriodo)}
                </td>
              </tr>
              <tr className="bg-paper-2 font-semibold">
                <td colSpan={2} className="px-4 py-2.5">
                  Total pasivo + patrimonio + resultado
                </td>
                <td className="tabular px-4 py-2.5 text-right whitespace-nowrap">
                  {monto(data.totalPasivoPatrimonio)}
                </td>
              </tr>
            </Lienzo>
          </>
        )
      )}
    </section>
  );
}

function Resultados() {
  const { monto } = useMonedaVista();
  const [from, setFrom] = useState(inicioDeAnio());
  const [to, setTo] = useState(hoy());
  const cargar = useCallback(() => fetchEstadoResultados(from, to), [from, to]);
  const { data, loading, error, reload } = useCarga(cargar);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <Field label="Desde" htmlFor="er-from" className="w-44">
          <Input
            id="er-from"
            type="date"
            value={from}
            onChange={(e) => e.target.value && setFrom(e.target.value)}
          />
        </Field>
        <Field label="Hasta" htmlFor="er-to" className="w-44">
          <Input
            id="er-to"
            type="date"
            value={to}
            onChange={(e) => e.target.value && setTo(e.target.value)}
          />
        </Field>
      </div>
      {error && <ErrorBox message={error} onRetry={reload} />}
      {loading && !data ? (
        <TableSkeleton rows={6} />
      ) : (
        data && (
          <>
            <h3 className="font-display text-[1rem] font-semibold text-ink">
              Estado de resultados · {shortDate(data.from)} al{" "}
              {shortDate(data.to)}
            </h3>
            <Lienzo>
              <Seccion titulo="Ingresos" s={data.ingreso} />
              <Seccion titulo="Costos" s={data.costo} />
              <tr className="border-b border-rule font-semibold">
                <td colSpan={2} className="px-4 py-2">
                  Utilidad bruta
                </td>
                <td className="tabular px-4 py-2 text-right whitespace-nowrap">
                  {monto(data.utilidadBruta)}
                </td>
              </tr>
              <Seccion titulo="Gastos" s={data.gasto} />
              <tr className="bg-paper-2 font-semibold">
                <td colSpan={2} className="px-4 py-2.5">
                  Resultado neto (ingresos − costos − gastos)
                </td>
                <td
                  className={`tabular px-4 py-2.5 text-right whitespace-nowrap ${data.utilidadNeta < 0 ? "text-danger" : ""}`}
                >
                  {monto(data.utilidadNeta)}
                </td>
              </tr>
            </Lienzo>
          </>
        )
      )}
    </section>
  );
}

export function EstadosTab() {
  return (
    <div className="space-y-10">
      <Balance />
      <Resultados />
    </div>
  );
}
