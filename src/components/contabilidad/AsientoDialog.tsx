"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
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
import { Input } from "@/src/components/ui/input";
import { NativeSelect } from "@/src/components/ui/native-select";
import { createJournalEntry } from "@/src/lib/accounting/client";
import type { Account, JournalKind } from "@/src/types/accounting";
import {
  Field,
  FormError,
  TIPO_ASIENTO,
  aNumero,
  dop,
  hoy,
  mensaje,
} from "./shared";

export interface AsientoInicial {
  kind?: JournalKind;
  concept?: string;
  lines?: { accountId?: number; debit?: number; credit?: number }[];
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  cuentas: Account[];
  inicial?: AsientoInicial | null;
  onSaved: () => void;
}

interface Linea {
  accountId: string;
  debit: string;
  credit: string;
  description: string;
}

const vacia = (): Linea => ({
  accountId: "",
  debit: "",
  credit: "",
  description: "",
});
const texto = (n?: number) => (n ? String(n) : "");

export function AsientoDialog(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-w-3xl">
        {props.open && <Formulario {...props} />}
      </DialogContent>
    </Dialog>
  );
}

function Formulario({ onOpenChange, cuentas, inicial, onSaved }: Props) {
  const [fecha, setFecha] = useState(hoy());
  const [kind, setKind] = useState<JournalKind>(inicial?.kind ?? "diario");
  const [concept, setConcept] = useState(inicial?.concept ?? "");
  const [lineas, setLineas] = useState<Linea[]>(() =>
    inicial?.lines?.length
      ? inicial.lines.map((l) => ({
          accountId: l.accountId ? String(l.accountId) : "",
          debit: texto(l.debit),
          credit: texto(l.credit),
          description: "",
        }))
      : [vacia(), vacia()],
  );
  const [guardando, setGuardando] = useState<
    null | "borrador" | "contabilizado"
  >(null);
  const [error, setError] = useState<string | null>(null);

  const cambiar = (i: number, parche: Partial<Linea>) =>
    setLineas((ls) => ls.map((l, j) => (j === i ? { ...l, ...parche } : l)));

  const debito = lineas.reduce((s, l) => s + aNumero(l.debit), 0);
  const credito = lineas.reduce((s, l) => s + aNumero(l.credit), 0);
  const diferencia = Math.round((debito - credito) * 100) / 100;
  const conCuenta = lineas.filter((l) => l.accountId);
  const cuadra =
    diferencia === 0 &&
    debito > 0 &&
    conCuenta.length >= 2 &&
    lineas.every(
      (l) => !(aNumero(l.debit) || aNumero(l.credit)) || l.accountId,
    ) &&
    lineas.every((l) => !(aNumero(l.debit) && aNumero(l.credit)));
  const valido = cuadra && concept.trim() !== "";

  const guardar = async (status: "borrador" | "contabilizado") => {
    setGuardando(status);
    setError(null);
    try {
      await createJournalEntry({
        entryDate: fecha,
        kind,
        concept: concept.trim(),
        status,
        lines: lineas
          .filter((l) => l.accountId)
          .map((l) => ({
            accountId: Number(l.accountId),
            debit: aNumero(l.debit),
            credit: aNumero(l.credit),
            description: l.description.trim() || null,
          })),
      });
      onSaved();
      onOpenChange(false);
    } catch (e) {
      setError(mensaje(e));
    } finally {
      setGuardando(null);
    }
  };

  const elegibles = cuentas.filter((c) => c.active && !c.isControl);

  return (
    <>
      <DialogHeader>
        <DialogTitle>Nuevo asiento</DialogTitle>
        <DialogDescription>
          El débito y el crédito deben sumar lo mismo para poder guardarlo.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-[10rem_10rem_1fr]">
          <Field label="Fecha" htmlFor="as-fecha" required>
            <Input
              id="as-fecha"
              type="date"
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
            />
          </Field>
          <Field label="Tipo" htmlFor="as-kind">
            <NativeSelect
              id="as-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as JournalKind)}
            >
              {Object.entries(TIPO_ASIENTO).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Concepto" htmlFor="as-concept" required>
            <Input
              id="as-concept"
              value={concept}
              onChange={(e) => setConcept(e.target.value)}
            />
          </Field>
        </div>

        <div className="space-y-2">
          <div className="hidden grid-cols-[1fr_7rem_7rem_2rem] gap-2 sm:grid">
            <span className="eyebrow">Cuenta</span>
            <span className="eyebrow text-right">Débito</span>
            <span className="eyebrow text-right">Crédito</span>
            <span />
          </div>
          {lineas.map((l, i) => (
            <div
              key={i}
              className="grid gap-2 sm:grid-cols-[1fr_7rem_7rem_2rem]"
            >
              <div className="space-y-1.5">
                <NativeSelect
                  aria-label={`Cuenta de la línea ${i + 1}`}
                  value={l.accountId}
                  onChange={(e) => cambiar(i, { accountId: e.target.value })}
                >
                  <option value="">Selecciona una cuenta</option>
                  {elegibles.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.name}
                    </option>
                  ))}
                </NativeSelect>
                <Input
                  aria-label={`Descripción de la línea ${i + 1}`}
                  value={l.description}
                  onChange={(e) => cambiar(i, { description: e.target.value })}
                  placeholder="Descripción (opcional)"
                  className="h-9"
                />
              </div>
              <Input
                aria-label={`Débito de la línea ${i + 1}`}
                numeric
                inputMode="decimal"
                value={l.debit}
                onChange={(e) =>
                  cambiar(i, {
                    debit: e.target.value,
                    credit: e.target.value ? "" : l.credit,
                  })
                }
                placeholder="0.00"
              />
              <Input
                aria-label={`Crédito de la línea ${i + 1}`}
                numeric
                inputMode="decimal"
                value={l.credit}
                onChange={(e) =>
                  cambiar(i, {
                    credit: e.target.value,
                    debit: e.target.value ? "" : l.debit,
                  })
                }
                placeholder="0.00"
              />
              <Button
                variant="ghost"
                size="iconSm"
                className="self-start sm:mt-1"
                disabled={lineas.length <= 2}
                onClick={() => setLineas((ls) => ls.filter((_, j) => j !== i))}
                aria-label={`Quitar línea ${i + 1}`}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setLineas((ls) => [...ls, vacia()])}
          >
            <Plus className="h-4 w-4" /> Agregar línea
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] bg-paper-2 px-3 py-2 text-[0.8125rem]">
          <span className="tabular">
            Débito {dop(debito)} · Crédito {dop(credito)}
          </span>
          <span
            className={
              diferencia === 0 && debito > 0
                ? "font-semibold text-success"
                : "font-semibold text-danger"
            }
          >
            {diferencia === 0 && debito > 0
              ? "Cuadrado"
              : `Diferencia ${dop(Math.abs(diferencia))}`}
          </span>
        </div>
        <FormError message={error} />
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)}>
          Cancelar
        </Button>
        <Button
          variant="secondary"
          disabled={!valido || guardando !== null}
          loading={guardando === "borrador"}
          onClick={() => guardar("borrador")}
        >
          Guardar borrador
        </Button>
        <Button
          disabled={!valido || guardando !== null}
          loading={guardando === "contabilizado"}
          onClick={() => guardar("contabilizado")}
        >
          Guardar y contabilizar
        </Button>
      </DialogFooter>
    </>
  );
}
