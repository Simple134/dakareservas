"use client";

import { useCallback, useState } from "react";
import { Upload } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { EmptyState } from "@/src/components/ui/empty-state";
import { SelectField } from "@/src/components/ui/native-select";
import {
  applyMatches,
  fetchBankAccounts,
  fetchMatchProposals,
  fetchStatementLines,
  sbContable,
} from "@/src/lib/accounting/client";
import { moneyIn, shortDate } from "@/src/lib/format";
import type {
  BankAccount,
  BankStatementLine,
  MatchProposal,
} from "@/src/types/accounting";
import { CierreConciliacion } from "./CierreConciliacion";
import { ImportarExtracto } from "./ImportarExtracto";
import {
  ErrorBox,
  FormError,
  TableSkeleton,
  mensaje,
  useCarga,
} from "./shared";

interface LineaLibro {
  id: number;
  fecha: string;
  concepto: string;
  monto: number;
}

/** Líneas contabilizadas de la cuenta contable del banco, con signo de banco (débito = depósito). */
async function leerLibro(accountId: number): Promise<LineaLibro[]> {
  const { data, error } = await sbContable
    .from("journal_lines")
    .select(
      "id, debit, credit, journal_entries!inner(entry_date, concept, status)",
    )
    .eq("account_id", accountId)
    .eq("journal_entries.status", "contabilizado")
    .order("id", { ascending: false })
    .limit(500);
  if (error) throw new Error("No se pudo leer el libro de la cuenta bancaria.");
  return (data ?? []).map((l) => {
    const e = (
      Array.isArray(l.journal_entries)
        ? l.journal_entries[0]
        : l.journal_entries
    ) as { entry_date: string; concept: string };
    return {
      id: l.id as number,
      fecha: e.entry_date,
      concepto: e.concept,
      monto: Math.round((Number(l.debit) - Number(l.credit)) * 100) / 100,
    };
  });
}

export function ConciliacionTab() {
  const cargarBancos = useCallback(() => fetchBankAccounts(), []);
  const bancosCarga = useCarga(cargarBancos);
  const [elegido, setElegido] = useState("");

  if (bancosCarga.error && !bancosCarga.data)
    return (
      <ErrorBox
        message={bancosCarga.error}
        onRetry={bancosCarga.noInstalado ? undefined : bancosCarga.reload}
      />
    );
  if (bancosCarga.loading && !bancosCarga.data)
    return <TableSkeleton rows={4} />;

  const bancos = (bancosCarga.data ?? []).filter((b) => b.active);
  if (bancos.length === 0)
    return (
      <EmptyState
        title="Primero crea una cuenta bancaria"
        description="Para conciliar necesitas una cuenta bancaria vinculada a una cuenta contable. Créala en la pestaña Bancos."
      />
    );
  const banco = bancos.find((b) => String(b.id) === elegido) ?? bancos[0];

  return (
    <div className="space-y-4">
      <SelectField
        label="Cuenta bancaria"
        className="max-w-sm"
        value={String(banco.id)}
        onChange={(e) => setElegido(e.target.value)}
      >
        {bancos.map((b) => (
          <option key={b.id} value={b.id}>
            {b.bancoNombre ?? "Banco"} · {b.name} ({b.currency})
          </option>
        ))}
      </SelectField>
      <Conciliar key={banco.id} banco={banco} />
      <CierreConciliacion key={`c${banco.id}`} banco={banco} />
    </div>
  );
}

function Conciliar({ banco }: { banco: BankAccount }) {
  const cargar = useCallback(
    () =>
      Promise.all([fetchStatementLines(banco.id), leerLibro(banco.accountId)]),
    [banco.id, banco.accountId],
  );
  const { data, loading, error, reload } = useCarga(cargar);
  const [importar, setImportar] = useState(false);
  const [dias, setDias] = useState("3");
  const [propuestas, setPropuestas] = useState<MatchProposal[] | null>(null);
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [buscando, setBuscando] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [accionError, setAccionError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const m = (v: number) => moneyIn(v, banco.currency);
  const clave = (p: MatchProposal) => `${p.statementLineId}:${p.journalLineId}`;

  const proponer = async () => {
    setBuscando(true);
    setAccionError(null);
    setAviso(null);
    try {
      const r = await fetchMatchProposals(banco.id, Number(dias));
      setPropuestas(r);
      setMarcadas(new Set(r.map(clave)));
    } catch (e) {
      setAccionError(mensaje(e));
    } finally {
      setBuscando(false);
    }
  };

  const aplicar = async () => {
    setAplicando(true);
    setAccionError(null);
    try {
      const sel = (propuestas ?? []).filter((p) => marcadas.has(clave(p)));
      const r = await applyMatches(
        banco.id,
        sel.map((p) => ({
          statementLineId: p.statementLineId,
          journalLineId: p.journalLineId,
        })),
      );
      setAviso(
        `Se aplicaron ${r.applied} emparejamiento${r.applied === 1 ? "" : "s"}.`,
      );
      setPropuestas(null);
      reload();
    } catch (e) {
      setAccionError(mensaje(e));
    } finally {
      setAplicando(false);
    }
  };

  if (error && !data) return <ErrorBox message={error} onRetry={reload} />;
  if (loading && !data) return <TableSkeleton rows={4} />;

  const extracto: BankStatementLine[] = data?.[0] ?? [];
  const libro = data?.[1] ?? [];
  const usadas = new Set(
    extracto.map((l) => l.matchedLineId).filter((x) => x !== null),
  );
  const extractoPend = extracto.filter((l) => l.matchedLineId === null);
  const libroPend = libro.filter((l) => !usadas.has(l.id));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Button variant="outline" onClick={() => setImportar(true)}>
          <Upload className="h-4 w-4" /> Importar extracto
        </Button>
        <SelectField
          label="Tolerancia de días"
          className="w-36"
          value={dias}
          onChange={(e) => setDias(e.target.value)}
        >
          {["0", "3", "7", "10"].map((d) => (
            <option key={d} value={d}>
              ±{d} días
            </option>
          ))}
        </SelectField>
        <Button
          onClick={proponer}
          loading={buscando}
          disabled={extractoPend.length === 0}
        >
          Proponer emparejamientos
        </Button>
      </div>
      {error && <ErrorBox message={error} onRetry={reload} />}
      <FormError message={accionError} />
      {aviso && (
        <p role="status" className="text-[0.8125rem] text-success">
          {aviso}
        </p>
      )}

      {propuestas && (
        <section className="rounded-[12px] border border-rule bg-paper p-4">
          {propuestas.length === 0 ? (
            <p className="text-[0.8125rem] text-ink-2">
              No hay coincidencias con esa tolerancia. Prueba con más días o
              revisa que los asientos estén contabilizados.
            </p>
          ) : (
            <>
              <ul className="divide-y divide-rule text-[0.8125rem]">
                {propuestas.map((p) => {
                  const ext = extracto.find((l) => l.id === p.statementLineId);
                  return (
                    <li key={clave(p)} className="flex items-start gap-3 py-2">
                      <input
                        type="checkbox"
                        className="mt-1 h-4 w-4 accent-[var(--color-gold-strong)]"
                        checked={marcadas.has(clave(p))}
                        onChange={(e) =>
                          setMarcadas((s) => {
                            const n = new Set(s);
                            if (e.target.checked) n.add(clave(p));
                            else n.delete(clave(p));
                            return n;
                          })
                        }
                        aria-label={`Emparejar ${p.concept}`}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate">
                          {ext
                            ? `${shortDate(ext.lineDate)} · ${ext.description ?? "Sin descripción"}`
                            : `Extracto #${p.statementLineId}`}
                          <span className="text-ink-3"> ↔ </span>
                          {shortDate(p.entryDate)} · {p.concept}
                        </p>
                        <p className="text-[0.75rem] text-ink-3">
                          {p.daysApart === 0
                            ? "Misma fecha"
                            : `${p.daysApart} día${p.daysApart === 1 ? "" : "s"} de diferencia`}
                          {p.referenceMatch && " · referencia coincide"}
                        </p>
                      </div>
                      <span className="tabular font-medium">{m(p.amount)}</span>
                    </li>
                  );
                })}
              </ul>
              <div className="mt-3 flex justify-end">
                <Button
                  onClick={aplicar}
                  loading={aplicando}
                  disabled={marcadas.size === 0}
                >
                  Aplicar {marcadas.size} seleccionado
                  {marcadas.size === 1 ? "" : "s"}
                </Button>
              </div>
            </>
          )}
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Columna
          titulo="Extracto sin conciliar"
          vacio="Sin líneas pendientes. Importa un extracto para empezar a conciliar."
        >
          {extractoPend.map((l) => (
            <Fila
              key={l.id}
              fecha={l.lineDate}
              texto={
                [l.description, l.reference].filter(Boolean).join(" · ") ||
                "Sin descripción"
              }
              monto={m(l.amount)}
            />
          ))}
        </Columna>
        <Columna
          titulo="Libro sin conciliar"
          vacio="Todas las líneas del libro están emparejadas."
        >
          {libroPend.map((l) => (
            <Fila
              key={l.id}
              fecha={l.fecha}
              texto={l.concepto}
              monto={m(l.monto)}
            />
          ))}
        </Columna>
      </div>

      <ImportarExtracto
        open={importar}
        onOpenChange={setImportar}
        bankAccountId={banco.id}
        currency={banco.currency}
        onDone={reload}
      />
    </div>
  );
}

function Columna({
  titulo,
  vacio,
  children,
}: {
  titulo: string;
  vacio: string;
  children: React.ReactNode[];
}) {
  return (
    <section className="rounded-[12px] border border-rule bg-paper">
      <h3 className="border-b border-rule px-4 py-3 font-display text-[0.9375rem] font-semibold text-ink">
        {titulo}{" "}
        <span className="tabular text-[0.75rem] font-normal text-ink-3">
          {children.length}
        </span>
      </h3>
      {children.length === 0 ? (
        <p className="px-4 py-6 text-center text-[0.8125rem] text-ink-3">
          {vacio}
        </p>
      ) : (
        <ul className="max-h-80 divide-y divide-rule overflow-y-auto text-[0.8125rem]">
          {children}
        </ul>
      )}
    </section>
  );
}

function Fila({
  fecha,
  texto,
  monto,
}: {
  fecha: string;
  texto: string;
  monto: string;
}) {
  return (
    <li className="flex items-center gap-3 px-4 py-2">
      <span className="w-24 shrink-0 text-ink-2">{shortDate(fecha)}</span>
      <span className="min-w-0 flex-1 truncate">{texto}</span>
      <span className="tabular">{monto}</span>
    </li>
  );
}
