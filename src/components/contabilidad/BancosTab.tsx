"use client";

import { useCallback, useState } from "react";
import { Landmark, Plus } from "lucide-react";
import { Badge } from "@/src/components/ui/badge";
import { Button } from "@/src/components/ui/button";
import { EmptyState } from "@/src/components/ui/empty-state";
import { fetchAccounts, fetchBankAccounts } from "@/src/lib/accounting/client";
import { moneyIn } from "@/src/lib/format";
import { AsientoDialog, type AsientoInicial } from "./AsientoDialog";
import { BancoDialog } from "./BancoDialog";
import { ErrorBox, TableSkeleton, useCarga } from "./shared";

export function BancosTab() {
  const cargar = useCallback(
    () => Promise.all([fetchBankAccounts(), fetchAccounts()]),
    [],
  );
  const { data, loading, error, noInstalado, reload } = useCarga(cargar);
  const [nuevo, setNuevo] = useState(false);
  const [apertura, setApertura] = useState<AsientoInicial | null>(null);
  const [oferta, setOferta] = useState<AsientoInicial | null>(null);

  if (error && !data)
    return (
      <ErrorBox message={error} onRetry={noInstalado ? undefined : reload} />
    );
  if (loading && !data) return <TableSkeleton rows={3} />;

  const bancos = data?.[0] ?? [];
  const cuentas = data?.[1] ?? [];
  const cuentaDe = (id: number) => cuentas.find((c) => c.id === id);

  return (
    <div className="space-y-4">
      {error && <ErrorBox message={error} onRetry={reload} />}
      {oferta && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-gold/25 bg-gold-soft px-4 py-3 text-[0.8125rem] text-ink">
          <p className="min-w-0 flex-1">
            El saldo inicial no cuenta en libros hasta que lo registres como
            asiento de apertura.
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setOferta(null)}>
              Ahora no
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setApertura(oferta);
                setOferta(null);
              }}
            >
              Preparar asiento de apertura
            </Button>
          </div>
        </div>
      )}
      <div className="flex justify-end">
        <Button onClick={() => setNuevo(true)}>
          <Plus className="h-4 w-4" /> Nueva cuenta bancaria
        </Button>
      </div>
      {bancos.length === 0 ? (
        <EmptyState
          title="Crea tu primera cuenta bancaria"
          description="Vincula cada cuenta del banco a una cuenta contable de activo para llevar su saldo en libros y conciliarla."
          action={
            <Button onClick={() => setNuevo(true)}>
              <Plus className="h-4 w-4" /> Nueva cuenta bancaria
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {bancos.map((b) => {
            const cta = cuentaDe(b.accountId);
            return (
              <article
                key={b.id}
                className="rounded-[12px] border border-rule bg-paper p-4 shadow-[0_1px_2px_rgba(7,35,75,0.04)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Landmark
                      className="h-4 w-4 shrink-0 text-ink-3"
                      aria-hidden
                    />
                    <div className="min-w-0">
                      <p className="truncate text-[0.875rem] font-semibold text-ink">
                        {b.name}
                      </p>
                      <p className="truncate text-[0.75rem] text-ink-2">
                        {b.bancoNombre ?? "—"}
                      </p>
                    </div>
                  </div>
                  <Badge variant={b.active ? "success" : "outline"}>
                    {b.active ? "Activa" : "Inactiva"}
                  </Badge>
                </div>
                <p className="eyebrow mt-4">Saldo en libros</p>
                <p className="tabular font-display text-[1.375rem] font-semibold tracking-[-0.02em] text-ink">
                  {moneyIn(b.bookBalance, b.currency)}
                </p>
                <dl className="mt-3 space-y-1 text-[0.75rem] text-ink-2">
                  <div className="flex justify-between gap-2">
                    <dt>Número</dt>
                    <dd className="tabular font-mono">{b.number ?? "—"}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt>Tipo · moneda</dt>
                    <dd className="capitalize">
                      {b.kind} · {b.currency}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt>Cuenta contable</dt>
                    <dd className="truncate">
                      {cta ? `${cta.code} · ${cta.name}` : "—"}
                    </dd>
                  </div>
                  {b.openingBalance !== 0 && (
                    <div className="flex justify-between gap-2">
                      <dt>Saldo inicial</dt>
                      <dd className="tabular">
                        {moneyIn(b.openingBalance, b.currency)}
                      </dd>
                    </div>
                  )}
                </dl>
              </article>
            );
          })}
        </div>
      )}
      <BancoDialog
        open={nuevo}
        onOpenChange={setNuevo}
        cuentas={cuentas}
        onSaved={(ini) => {
          reload();
          if (ini)
            setOferta({
              kind: "apertura",
              concept: "Saldo de apertura de cuenta bancaria",
              lines: [
                {
                  accountId: ini.cuentaId,
                  debit: ini.monto > 0 ? ini.monto : undefined,
                  credit: ini.monto < 0 ? -ini.monto : undefined,
                },
                {
                  credit: ini.monto > 0 ? ini.monto : undefined,
                  debit: ini.monto < 0 ? -ini.monto : undefined,
                },
              ],
            });
        }}
      />
      <AsientoDialog
        open={apertura !== null}
        onOpenChange={(v) => !v && setApertura(null)}
        cuentas={cuentas}
        inicial={apertura}
        onSaved={reload}
      />
    </div>
  );
}
