"use client";

import { Fragment, useCallback, useState } from "react";
import { ChevronDown, ChevronRight, Plus, RefreshCw } from "lucide-react";
import { Badge } from "@/src/components/ui/badge";
import { Button } from "@/src/components/ui/button";
import { EmptyState } from "@/src/components/ui/empty-state";
import { Input } from "@/src/components/ui/input";
import { SelectField } from "@/src/components/ui/native-select";
import {
  fetchAccounts,
  fetchJournal,
  postJournalEntry,
  syncJournal,
} from "@/src/lib/accounting/client";
import { shortDate } from "@/src/lib/format";
import type {
  JournalEntry,
  JournalKind,
  JournalStatus,
} from "@/src/types/accounting";
import { AnularDialog } from "./AnularDialog";
import { AsientoDialog } from "./AsientoDialog";
import {
  ErrorBox,
  Field,
  TIPO_ASIENTO,
  TableSkeleton,
  dop,
  mensaje,
  useCarga,
} from "./shared";

const ESTADO: Record<
  JournalStatus,
  { label: string; variant: "warning" | "success" | "outline" }
> = {
  borrador: { label: "Borrador", variant: "warning" },
  contabilizado: { label: "Contabilizado", variant: "success" },
  anulado: { label: "Anulado", variant: "outline" },
};

const ORIGEN: Record<string, string> = {
  factura_venta: "Factura de venta",
  factura_compra: "Factura de compra",
  cobro_factura: "Cobro de factura",
  pago_factura: "Pago de factura",
  cobro_local: "Cobro de local",
  cobro_local_manual: "Cobro de local (manual)",
};

const TAM = 25;

export function DiarioTab() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [kind, setKind] = useState<JournalKind | "">("");
  const [status, setStatus] = useState<JournalStatus | "">("");
  const [page, setPage] = useState(1);
  const cargar = useCallback(
    () =>
      Promise.all([
        fetchJournal({
          from: from || undefined,
          to: to || undefined,
          kind: kind || undefined,
          status: status || undefined,
          page,
          pageSize: TAM,
        }),
        fetchAccounts(),
      ]),
    [from, to, kind, status, page],
  );
  const { data, loading, error, noInstalado, reload } = useCarga(cargar);
  const [abiertos, setAbiertos] = useState<Set<number>>(new Set());
  const [nuevo, setNuevo] = useState(false);
  const [anulando, setAnulando] = useState<JournalEntry | null>(null);
  const [accionError, setAccionError] = useState<string | null>(null);
  const [trabajando, setTrabajando] = useState<number | null>(null);
  const [sincronizando, setSincronizando] = useState(false);
  const [resultado, setResultado] = useState<string | null>(null);

  const sincronizar = async () => {
    setSincronizando(true);
    setAccionError(null);
    setResultado(null);
    try {
      const r = await syncJournal();
      setResultado(
        `Sincronizado: ${r.creados} creados, ${r.anulados} anulados, ${r.sin_cambios} sin cambios` +
          (r.errores ? `, ${r.errores} con error` : "") +
          ".",
      );
      if (r.errores)
        setAccionError(
          r.detalle_errores
            .map((d) => `${ORIGEN[d.tipo] ?? d.tipo} ${d.origen}: ${d.error}`)
            .join(" · "),
        );
      reload();
    } catch (e) {
      setAccionError(mensaje(e));
    } finally {
      setSincronizando(false);
    }
  };

  const filtrar =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(1);
    };

  const contabilizar = async (id: number) => {
    setTrabajando(id);
    setAccionError(null);
    try {
      await postJournalEntry(id);
      reload();
    } catch (e) {
      setAccionError(mensaje(e));
    } finally {
      setTrabajando(null);
    }
  };

  const alternar = (id: number) =>
    setAbiertos((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });

  if (error && !data)
    return (
      <ErrorBox message={error} onRetry={noInstalado ? undefined : reload} />
    );

  const pagina = data?.[0];
  const cuentas = data?.[1] ?? [];
  const items = pagina?.items ?? [];
  const hayFiltros = Boolean(from || to || kind || status);
  const totalPaginas = pagina ? Math.max(1, Math.ceil(pagina.total / TAM)) : 1;
  const sumD = items
    .filter((e) => e.status === "contabilizado")
    .reduce((s, e) => s + e.totalDebit, 0);
  const sumC = items
    .filter((e) => e.status === "contabilizado")
    .reduce((s, e) => s + e.totalCredit, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Desde" htmlFor="dj-from" className="w-40">
          <Input
            id="dj-from"
            type="date"
            value={from}
            onChange={(e) => filtrar(setFrom)(e.target.value)}
          />
        </Field>
        <Field label="Hasta" htmlFor="dj-to" className="w-40">
          <Input
            id="dj-to"
            type="date"
            value={to}
            onChange={(e) => filtrar(setTo)(e.target.value)}
          />
        </Field>
        <SelectField
          label="Tipo"
          className="w-40"
          value={kind}
          onChange={(e) => filtrar(setKind)(e.target.value as JournalKind | "")}
        >
          <option value="">Todos</option>
          {Object.entries(TIPO_ASIENTO).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Estado"
          className="w-44"
          value={status}
          onChange={(e) =>
            filtrar(setStatus)(e.target.value as JournalStatus | "")
          }
        >
          <option value="">Todos</option>
          <option value="borrador">Borrador</option>
          <option value="contabilizado">Contabilizado</option>
          <option value="anulado">Anulado</option>
        </SelectField>
        <Button
          className="ml-auto"
          variant="outline"
          loading={sincronizando}
          onClick={sincronizar}
        >
          <RefreshCw className="h-4 w-4" /> Sincronizar con facturas y cobros
        </Button>
        <Button onClick={() => setNuevo(true)}>
          <Plus className="h-4 w-4" /> Nuevo asiento
        </Button>
      </div>
      {resultado && <p className="text-[0.8125rem] text-ink-2">{resultado}</p>}

      {error && <ErrorBox message={error} onRetry={reload} />}
      {accionError && <ErrorBox message={accionError} />}

      {loading && !data ? (
        <TableSkeleton rows={6} />
      ) : items.length === 0 ? (
        <EmptyState
          title={
            hayFiltros
              ? "Ningún asiento coincide con los filtros"
              : "Todavía no hay asientos"
          }
          description={
            hayFiltros
              ? "Ajusta las fechas, el tipo o el estado."
              : "Registra el primer asiento: un movimiento con débito y crédito iguales."
          }
          action={
            hayFiltros ? undefined : (
              <Button onClick={() => setNuevo(true)}>
                <Plus className="h-4 w-4" /> Nuevo asiento
              </Button>
            )
          }
        />
      ) : (
        <div className="overflow-hidden rounded-[12px] border border-rule bg-paper">
          <div className="table-scroll">
            <table className="w-full text-[0.8125rem]">
              <thead className="bg-paper-2 text-left">
                <tr className="border-b border-rule">
                  <th className="w-8 px-3 py-2.5" />
                  <th className="eyebrow px-3 py-2.5">N.º</th>
                  <th className="eyebrow px-3 py-2.5">Fecha</th>
                  <th className="eyebrow px-3 py-2.5">Concepto</th>
                  <th className="eyebrow px-3 py-2.5">Tipo</th>
                  <th className="eyebrow px-3 py-2.5">Estado</th>
                  <th className="eyebrow px-3 py-2.5 text-right">Débito</th>
                  <th className="eyebrow px-3 py-2.5 text-right">Crédito</th>
                  <th className="px-3 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {items.map((e) => {
                  const abierto = abiertos.has(e.id);
                  const est = ESTADO[e.status];
                  return (
                    <Fragment key={e.id}>
                      <tr className="border-b border-rule">
                        <td className="px-3 py-2.5">
                          <button
                            onClick={() => alternar(e.id)}
                            aria-expanded={abierto}
                            aria-label={`${abierto ? "Ocultar" : "Ver"} líneas del asiento ${e.id}`}
                            className="text-ink-3 hover:text-ink"
                          >
                            {abierto ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronRight className="h-4 w-4" />
                            )}
                          </button>
                        </td>
                        <td className="tabular px-3 py-2.5 font-mono text-[0.75rem]">
                          {e.id}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          {shortDate(e.entryDate)}
                        </td>
                        <td className="px-3 py-2.5">{e.concept}</td>
                        <td className="px-3 py-2.5">
                          {(e.sourceType && ORIGEN[e.sourceType]) ||
                            TIPO_ASIENTO[e.kind]}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge variant={est.variant} dot>
                            {est.label}
                          </Badge>
                        </td>
                        <td className="tabular px-3 py-2.5 text-right">
                          {dop(e.totalDebit)}
                        </td>
                        <td className="tabular px-3 py-2.5 text-right">
                          {dop(e.totalCredit)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right">
                          {e.status === "borrador" && (
                            <Button
                              size="xs"
                              variant="outline"
                              loading={trabajando === e.id}
                              onClick={() => contabilizar(e.id)}
                            >
                              Contabilizar
                            </Button>
                          )}
                          {e.status === "contabilizado" && (
                            <Button
                              size="xs"
                              variant="destructive"
                              onClick={() => setAnulando(e)}
                            >
                              Anular
                            </Button>
                          )}
                        </td>
                      </tr>
                      {abierto && (
                        <tr className="border-b border-rule bg-paper-2">
                          <td />
                          <td colSpan={8} className="px-3 py-3">
                            {e.status === "anulado" && e.voidedReason && (
                              <p className="mb-2 text-[0.75rem] text-ink-2">
                                Motivo de anulación: {e.voidedReason}
                              </p>
                            )}
                            <table className="w-full text-[0.75rem]">
                              <tbody>
                                {e.lines.map((l) => (
                                  <tr key={l.id}>
                                    <td className="tabular w-28 py-1 font-mono">
                                      {l.accountCode}
                                    </td>
                                    <td className="py-1">
                                      {l.accountName}
                                      {l.description && (
                                        <span className="text-ink-3">
                                          {" "}
                                          · {l.description}
                                        </span>
                                      )}
                                    </td>
                                    <td className="tabular w-32 py-1 text-right">
                                      {l.debit ? dop(l.debit) : ""}
                                    </td>
                                    <td className="tabular w-32 py-1 text-right">
                                      {l.credit ? dop(l.credit) : ""}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-paper-2 font-semibold">
                  <td
                    colSpan={6}
                    className="px-3 py-2.5 text-right text-[0.75rem] text-ink-2"
                  >
                    Total contabilizado de esta página
                  </td>
                  <td className="tabular px-3 py-2.5 text-right">
                    {dop(sumD)}
                  </td>
                  <td className="tabular px-3 py-2.5 text-right">
                    {dop(sumC)}
                  </td>
                  <td className="px-3 py-2.5 text-[0.75rem]">
                    {Math.round((sumD - sumC) * 100) === 0 ? (
                      <span className="text-success">Débito = Crédito</span>
                    ) : (
                      <span className="text-danger">Descuadre</span>
                    )}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {pagina && pagina.total > TAM && (
        <div className="flex items-center justify-between text-[0.8125rem] text-ink-2">
          <span>
            Página {page} de {totalPaginas} · {pagina.total} asientos
          </span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              Anterior
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={page >= totalPaginas}
              onClick={() => setPage(page + 1)}
            >
              Siguiente
            </Button>
          </div>
        </div>
      )}

      <AsientoDialog
        open={nuevo}
        onOpenChange={setNuevo}
        cuentas={cuentas}
        onSaved={reload}
      />
      <AnularDialog
        entry={anulando}
        onClose={() => setAnulando(null)}
        onDone={reload}
      />
    </div>
  );
}
