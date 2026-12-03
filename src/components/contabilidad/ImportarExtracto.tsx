"use client";

import { useMemo, useState } from "react";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/src/components/ui/dialog";
import { Button } from "@/src/components/ui/button";
import { Textarea } from "@/src/components/ui/textarea";
import { importStatementLines } from "@/src/lib/accounting/client";
import { shortDate } from "@/src/lib/format";
import type {
  BankCurrency,
  StatementLinePayload,
} from "@/src/types/accounting";
import { moneyIn } from "@/src/lib/format";
import { FormError, mensaje } from "./shared";

interface Fila {
  n: number;
  linea?: StatementLinePayload;
  error?: string;
}

function parseFecha(s: string): string | null {
  const t = s.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  let y: string, mo: string, d: string;
  if (m) [, y, mo, d] = m;
  else if ((m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(t))) {
    [, d, mo, y] = m;
    d = d.padStart(2, "0");
    mo = mo.padStart(2, "0");
  } else return null;
  const f = new Date(`${y}-${mo}-${d}T00:00:00Z`);
  if (
    Number.isNaN(f.getTime()) ||
    f.toISOString().slice(0, 10) !== `${y}-${mo}-${d}`
  )
    return null;
  return `${y}-${mo}-${d}`;
}

/** fecha,descripción,referencia,monto — separa por tabulador, punto y coma o coma. */
export function parsearCsv(texto: string): Fila[] {
  const filas: Fila[] = [];
  texto.split(/\r?\n/).forEach((crudo, i) => {
    if (!crudo.trim()) return;
    const sep = crudo.includes("\t") ? "\t" : crudo.includes(";") ? ";" : ",";
    const c = crudo.split(sep).map((x) => x.trim().replace(/^"|"$/g, ""));
    if (i === 0 && parseFecha(c[0]) === null && /fecha/i.test(c[0])) return;
    if (c.length !== 4) {
      filas.push({
        n: i + 1,
        error: "Debe tener 4 columnas: fecha, descripción, referencia, monto.",
      });
      return;
    }
    const fecha = parseFecha(c[0]);
    if (!fecha) {
      filas.push({
        n: i + 1,
        error: "Fecha inválida (usa AAAA-MM-DD o DD/MM/AAAA).",
      });
      return;
    }
    const monto = Number(c[3].replace(/\s/g, ""));
    if (!Number.isFinite(monto) || c[3] === "" || monto === 0) {
      filas.push({
        n: i + 1,
        error:
          "Monto inválido: usa un número distinto de cero, con punto decimal.",
      });
      return;
    }
    filas.push({
      n: i + 1,
      linea: {
        lineDate: fecha,
        description: c[1] || null,
        reference: c[2] || null,
        amount: monto,
      },
    });
  });
  return filas;
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  bankAccountId: number;
  currency: BankCurrency;
  onDone: () => void;
}

export function ImportarExtracto({ open, onOpenChange, ...rest }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        {open && <Formulario onOpenChange={onOpenChange} {...rest} />}
      </DialogContent>
    </Dialog>
  );
}

function Formulario({
  onOpenChange,
  bankAccountId,
  currency,
  onDone,
}: Omit<Props, "open">) {
  const [texto, setTexto] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const filas = useMemo(() => parsearCsv(texto), [texto]);
  const validas = filas.filter((f) => f.linea);
  const errores = filas.filter((f) => f.error);

  const importar = async () => {
    setGuardando(true);
    setError(null);
    try {
      await importStatementLines(
        bankAccountId,
        validas.map((f) => f.linea!),
      );
      onDone();
      onOpenChange(false);
    } catch (e) {
      setError(mensaje(e));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Importar extracto</DialogTitle>
        <DialogDescription>
          Pega las líneas del extracto como CSV: fecha, descripción, referencia,
          monto. Depósitos en positivo y retiros en negativo.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-3">
        <Textarea
          aria-label="Líneas del extracto en CSV"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          rows={6}
          className="font-mono text-[0.75rem]"
          placeholder={
            "2026-11-30,Depósito cliente,DEP-1021,150000.00\n2026-12-01,Pago proveedor,CHQ-88,-42500.50"
          }
        />
        {filas.length > 0 && (
          <div className="space-y-2 text-[0.8125rem]">
            <p className="text-ink-2">
              {validas.length} línea{validas.length === 1 ? "" : "s"} válida
              {validas.length === 1 ? "" : "s"}
              {errores.length > 0 && ` · ${errores.length} con errores`}
            </p>
            {errores.length > 0 && (
              <ul className="space-y-1 text-danger" role="alert">
                {errores.slice(0, 8).map((f) => (
                  <li key={f.n}>
                    Fila {f.n}: {f.error}
                  </li>
                ))}
                {errores.length > 8 && <li>y {errores.length - 8} más.</li>}
              </ul>
            )}
            {validas.length > 0 && (
              <div className="max-h-48 overflow-y-auto rounded-[8px] border border-rule">
                <table className="w-full text-[0.75rem]">
                  <tbody>
                    {validas.slice(0, 50).map((f) => (
                      <tr
                        key={f.n}
                        className="border-b border-rule last:border-0"
                      >
                        <td className="whitespace-nowrap px-2 py-1.5">
                          {shortDate(f.linea!.lineDate)}
                        </td>
                        <td className="px-2 py-1.5">{f.linea!.description}</td>
                        <td className="px-2 py-1.5 font-mono">
                          {f.linea!.reference}
                        </td>
                        <td className="tabular px-2 py-1.5 text-right">
                          {moneyIn(f.linea!.amount, currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
        <FormError message={error} />
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)}>
          Cancelar
        </Button>
        <Button
          onClick={importar}
          disabled={validas.length === 0 || errores.length > 0}
          loading={guardando}
        >
          Importar {validas.length > 0 ? validas.length : ""} línea
          {validas.length === 1 ? "" : "s"}
        </Button>
      </DialogFooter>
    </>
  );
}
