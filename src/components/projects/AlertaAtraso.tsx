"use client";

import { AlertTriangle } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { moneyIn } from "@/src/lib/format";
import {
  resumirAtrasos,
  type CuentaLocal,
} from "@/src/lib/locales/receivables";

/**
 * Cabecera de las vistas de locales: cuántos clientes están en atraso y por
 * cuánto, y cuántas cuentas no se pueden evaluar. `onVerAtrasados` aplica el
 * filtro «Solo atrasados» de la vista.
 */
export function AlertaAtraso({
  cuentas,
  onVerAtrasados,
  planesError = false,
}: {
  cuentas: CuentaLocal[];
  onVerAtrasados: () => void;
  /** Los planes no cargaron: no se muestra ningún atraso, solo el aviso. */
  planesError?: boolean;
}) {
  if (planesError)
    return (
      <p
        role="alert"
        className="rounded-[12px] border border-warning bg-paper-2 px-4 py-3 text-[0.8125rem] text-warning"
      >
        No se pudo cargar los planes de pago; el atraso no está calculado.
      </p>
    );
  const r = resumirAtrasos(cuentas);
  const monto = (["DOP", "USD"] as const)
    .filter((m) => r.montos[m])
    .map((m) => moneyIn(r.montos[m]!, m))
    .join(" + ");
  const sinSaber = [
    r.sinPlan > 0 &&
      `${r.sinPlan} ${r.sinPlan === 1 ? "local vendido sin plan de pago" : "locales vendidos sin plan de pago"}`,
    r.noCalculable > 0 && `${r.noCalculable} con atraso no calculable`,
  ].filter(Boolean);
  const montoPendiente = (["DOP", "USD"] as const)
    .filter((m) => r.montosPendientes[m])
    .map((m) => moneyIn(r.montosPendientes[m]!, m))
    .join(" + ");
  if (r.locales === 0 && sinSaber.length === 0 && r.pendientesMes === 0)
    return null;

  return (
    <div
      role="status"
      className={
        r.locales > 0
          ? "flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[12px] border border-red-200 border-l-2 border-l-red-600 bg-red-50 px-4 py-3 text-[0.8125rem] text-red-700"
          : "flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[12px] border border-rule bg-paper-2 px-4 py-3 text-[0.8125rem] text-ink-2"
      }
    >
      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        {r.locales > 0 && (
          <p className="font-medium">
            {r.clientes} {r.clientes === 1 ? "cliente" : "clientes"} en atraso ·{" "}
            {monto}
          </p>
        )}
        {r.pendientesMes > 0 && (
          <p>
            {r.pendientesMes}{" "}
            {r.pendientesMes === 1
              ? "cuota pendiente este mes"
              : "cuotas pendientes este mes"}{" "}
            · {montoPendiente}
          </p>
        )}
        {sinSaber.length > 0 && (
          <p>{sinSaber.join(" · ")}: no se sabe si están al día.</p>
        )}
      </div>
      {r.locales > 0 && (
        <Button variant="outline" size="sm" onClick={onVerAtrasados}>
          Ver atrasados
        </Button>
      )}
    </div>
  );
}
