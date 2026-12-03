"use client";

import { useCallback, useState } from "react";
import { Badge } from "@/src/components/ui/badge";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import {
  closeReconciliation,
  createReconciliation,
  fetchReconciliations,
} from "@/src/lib/accounting/client";
import { moneyIn, shortDate } from "@/src/lib/format";
import type { BankAccount } from "@/src/types/accounting";
import {
  ErrorBox,
  Field,
  FormError,
  Skeleton,
  aNumero,
  hoy,
  mensaje,
  useCarga,
} from "./shared";

export function CierreConciliacion({ banco }: { banco: BankAccount }) {
  const cargar = useCallback(() => fetchReconciliations(banco.id), [banco.id]);
  const { data, loading, error, reload } = useCarga(cargar);
  const [periodEnd, setPeriodEnd] = useState(hoy());
  const [saldo, setSaldo] = useState("");
  const [transito, setTransito] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [cerrando, setCerrando] = useState<number | null>(null);
  const [accionError, setAccionError] = useState<string | null>(null);
  const m = (v: number) => moneyIn(v, banco.currency);

  const crear = async () => {
    setGuardando(true);
    setAccionError(null);
    try {
      await createReconciliation({
        bankAccountId: banco.id,
        periodEnd,
        statementBalance: aNumero(saldo),
        inTransit: aNumero(transito),
      });
      setSaldo("");
      setTransito("");
      reload();
    } catch (e) {
      setAccionError(mensaje(e));
    } finally {
      setGuardando(false);
    }
  };

  const cerrar = async (id: number) => {
    setCerrando(id);
    setAccionError(null);
    try {
      await closeReconciliation(id);
      reload();
    } catch (e) {
      setAccionError(mensaje(e));
    } finally {
      setCerrando(null);
    }
  };

  return (
    <section className="space-y-4 rounded-[12px] border border-rule bg-paper p-4">
      <div>
        <h3 className="font-display text-[0.9375rem] font-semibold text-ink">
          Conciliación del período
        </h3>
        <p className="text-[0.8125rem] text-ink-2">
          Compara el saldo del extracto con el saldo en libros a la fecha de
          corte. Solo se puede cerrar cuando la diferencia es cero.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-4">
        <Field label="Fin del período" htmlFor="cc-fin">
          <Input
            id="cc-fin"
            type="date"
            value={periodEnd}
            onChange={(e) => setPeriodEnd(e.target.value)}
          />
        </Field>
        <Field label="Saldo según banco" htmlFor="cc-saldo">
          <Input
            id="cc-saldo"
            numeric
            inputMode="decimal"
            value={saldo}
            onChange={(e) => setSaldo(e.target.value)}
            placeholder="0.00"
          />
        </Field>
        <Field
          label="En tránsito"
          htmlFor="cc-trans"
          hint="Cheques o depósitos aún no reflejados"
        >
          <Input
            id="cc-trans"
            numeric
            inputMode="decimal"
            value={transito}
            onChange={(e) => setTransito(e.target.value)}
            placeholder="0.00"
          />
        </Field>
        <div className="flex items-start sm:pt-[1.625rem]">
          <Button
            onClick={crear}
            disabled={saldo.trim() === ""}
            loading={guardando}
          >
            Crear conciliación
          </Button>
        </div>
      </div>
      <FormError message={accionError} />

      <div>
        <h4 className="eyebrow mb-2">Historial</h4>
        {error && <ErrorBox message={error} onRetry={reload} />}
        {loading && !data ? (
          <Skeleton className="h-16 w-full" />
        ) : (data ?? []).length === 0 ? (
          <p className="text-[0.8125rem] text-ink-3">
            Aún no hay conciliaciones para esta cuenta.
          </p>
        ) : (
          <div className="table-scroll">
            <table className="w-full text-[0.8125rem]">
              <thead>
                <tr className="border-b border-rule text-left">
                  <th className="eyebrow py-2 pr-3">Corte</th>
                  <th className="eyebrow py-2 pr-3 text-right">Según banco</th>
                  <th className="eyebrow py-2 pr-3 text-right">En libros</th>
                  <th className="eyebrow py-2 pr-3 text-right">En tránsito</th>
                  <th className="eyebrow py-2 pr-3 text-right">Diferencia</th>
                  <th className="eyebrow py-2 pr-3">Estado</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(data ?? []).map((r) => (
                  <tr key={r.id} className="border-b border-rule last:border-0">
                    <td className="whitespace-nowrap py-2 pr-3">
                      {shortDate(r.periodEnd)}
                    </td>
                    <td className="tabular py-2 pr-3 text-right">
                      {m(r.statementBalance)}
                    </td>
                    <td className="tabular py-2 pr-3 text-right">
                      {m(r.bookBalance)}
                    </td>
                    <td className="tabular py-2 pr-3 text-right">
                      {m(r.inTransit)}
                    </td>
                    <td
                      className={`tabular py-2 pr-3 text-right font-semibold ${r.difference === 0 ? "text-success" : "text-danger"}`}
                    >
                      {m(r.difference)}
                    </td>
                    <td className="py-2 pr-3">
                      <Badge
                        variant={r.status === "cerrada" ? "success" : "warning"}
                        dot
                      >
                        {r.status === "cerrada" ? "Cerrada" : "Abierta"}
                      </Badge>
                    </td>
                    <td className="py-2 text-right">
                      {r.status === "abierta" && (
                        <Button
                          size="xs"
                          variant="outline"
                          disabled={r.difference !== 0}
                          loading={cerrando === r.id}
                          onClick={() => cerrar(r.id)}
                          title={
                            r.difference !== 0
                              ? "La diferencia debe ser cero para cerrar"
                              : undefined
                          }
                        >
                          Cerrar
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
