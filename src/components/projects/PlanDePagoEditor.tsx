"use client";

import { useId, useMemo, useState } from "react";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { NativeSelect } from "@/src/components/ui/native-select";
import { ModalSection } from "@/src/components/ui/modal";
import {
  fechasDeCuotas,
  type Atraso,
  type Frecuencia,
  type PlanGuardado,
} from "@/src/lib/locales/atraso";
import { guardarPlan, quitarPlan } from "@/src/lib/locales/planes";
import { fechaCorta, importe } from "@/src/lib/locales/statement";
import type { Moneda } from "@/src/lib/locales/moneda";

const FRECUENCIAS: { value: Frecuencia; label: string }[] = [
  { value: "semanal", label: "Semanal" },
  { value: "quincenal", label: "Quincenal" },
  { value: "mensual", label: "Mensual" },
  { value: "trimestral", label: "Trimestral" },
];

interface Props {
  localId: number;
  moneda: Moneda;
  plan: PlanGuardado | null;
  /** Estado ya calculado en `cuentasPorCobrarDeLocales`; no se recalcula aquí. */
  atraso: Atraso | null;
  /** Falta la migración o no se pudo leer: el editor no puede guardar. */
  onCambio: () => void;
}

function Campo({
  label,
  children,
}: {
  label: string;
  children: (id: string) => React.ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="eyebrow mb-1.5 block">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

export function PlanDePagoEditor({
  localId,
  moneda,
  plan,
  atraso,
  onCambio,
}: Props) {
  const [monto, setMonto] = useState(plan ? String(plan.amount) : "");
  const [frecuencia, setFrecuencia] = useState<Frecuencia>(
    plan?.frequency ?? "mensual",
  );
  const [inicio, setInicio] = useState(plan?.start_date ?? "");
  const [fin, setFin] = useState(plan?.end_date ?? "");
  const [avisar, setAvisar] = useState(plan?.notify_client ?? true);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  const fechas = useMemo(
    () =>
      Number(monto) > 0 && inicio && fin && fin >= inicio
        ? fechasDeCuotas({
            amount: Number(monto),
            frequency: frecuencia,
            start_date: inicio,
            end_date: fin,
          })
        : [],
    [monto, frecuencia, inicio, fin],
  );

  const guardar = async () => {
    setError("");
    if (!(Number(monto) > 0))
      return setError("Indica un monto mayor que cero.");
    if (!inicio || !fin)
      return setError("Indica la fecha de inicio y la final.");
    if (fin < inicio)
      return setError("La fecha final no puede ser anterior a la inicial.");
    setOcupado(true);
    try {
      await guardarPlan({
        local_id: localId,
        amount: Number(monto),
        currency: moneda,
        frequency: frecuencia,
        start_date: inicio,
        end_date: fin,
        notify_client: avisar,
      });
      onCambio();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el plan.");
    } finally {
      setOcupado(false);
    }
  };

  const quitar = async () => {
    setError("");
    setOcupado(true);
    try {
      await quitarPlan(localId);
      setMonto("");
      setInicio("");
      setFin("");
      onCambio();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo quitar el plan.");
    } finally {
      setOcupado(false);
    }
  };

  return (
    <ModalSection
      title="Plan de pago"
      description="Cuota recurrente que el cliente se comprometió a pagar. Si se atrasa, el local sale en rojo."
    >
      <div className="rounded-[8px] border border-rule bg-paper-2 p-4 space-y-4">
        {plan &&
          (atraso?.enAtraso ? (
            <p
              role="status"
              className="rounded-[8px] border-l-2 border-l-red-600 bg-red-50 px-3 py-2 text-[0.8125rem] font-medium text-red-700"
            >
              En atraso: {importe(atraso.montoAtrasado, moneda)} ·{" "}
              {atraso.diasAtraso} {atraso.diasAtraso === 1 ? "día" : "días"} (
              {atraso.cuotasAtrasadas}{" "}
              {atraso.cuotasAtrasadas === 1 ? "cuota" : "cuotas"})
            </p>
          ) : atraso ? (
            <p
              role="status"
              className="rounded-[8px] bg-success-soft px-3 py-2 text-[0.8125rem] text-success"
            >
              Al día
              {atraso.proximaCuota
                ? ` · próxima cuota ${fechaCorta(atraso.proximaCuota)}`
                : ""}
            </p>
          ) : (
            <p className="text-[0.8125rem] text-ink-3">
              El plan está en otra moneda que la cuenta: no se calcula atraso.
            </p>
          ))}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Campo label={`Monto de la cuota (${moneda})`}>
            {(id) => (
              <Input
                id={id}
                type="number"
                numeric
                min="0"
                step="0.01"
                value={monto}
                onChange={(e) => setMonto(e.target.value)}
              />
            )}
          </Campo>
          <Campo label="Frecuencia">
            {(id) => (
              <NativeSelect
                id={id}
                value={frecuencia}
                onChange={(e) => setFrecuencia(e.target.value as Frecuencia)}
              >
                {FRECUENCIAS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Campo>
          <Campo label="Primera cuota">
            {(id) => (
              <Input
                id={id}
                type="date"
                value={inicio}
                onChange={(e) => setInicio(e.target.value)}
              />
            )}
          </Campo>
          <Campo label="Fecha final">
            {(id) => (
              <Input
                id={id}
                type="date"
                value={fin}
                onChange={(e) => setFin(e.target.value)}
              />
            )}
          </Campo>
        </div>

        <label className="flex items-center gap-2 text-[0.8125rem] text-ink">
          <input
            type="checkbox"
            checked={avisar}
            onChange={(e) => setAvisar(e.target.checked)}
            className="h-4 w-4"
          />
          Enviar recordatorio al cliente
        </label>

        {fechas.length > 0 && (
          <div>
            <p className="eyebrow mb-1.5">
              Calendario · {fechas.length}{" "}
              {fechas.length === 1 ? "cuota" : "cuotas"}
            </p>
            <ul className="tabular flex max-h-28 flex-wrap gap-1.5 overflow-y-auto text-[0.75rem] text-ink-2">
              {fechas.map((f) => (
                <li
                  key={f}
                  className="rounded-[6px] border border-rule bg-paper px-2 py-0.5"
                >
                  {fechaCorta(f)}
                </li>
              ))}
            </ul>
          </div>
        )}

        {error && (
          <p role="alert" className="text-[0.8125rem] text-danger">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          {plan && (
            <Button variant="ghost" onClick={quitar} disabled={ocupado}>
              Quitar plan
            </Button>
          )}
          <Button onClick={guardar} disabled={ocupado}>
            {ocupado ? "Guardando…" : "Guardar plan"}
          </Button>
        </div>
      </div>
    </ModalSection>
  );
}
