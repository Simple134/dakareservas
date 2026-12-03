"use client";

import { useEffect, useState } from "react";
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
import { supabase } from "@/src/lib/supabase/client";
import { createBankAccount } from "@/src/lib/accounting/client";
import type {
  Account,
  BankAccountKind,
  BankCurrency,
} from "@/src/types/accounting";
import { Field, FormError, aNumero, hoy, mensaje } from "./shared";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  cuentas: Account[];
  onSaved: (saldoInicial: { cuentaId: number; monto: number } | null) => void;
}

interface Banco {
  id: number;
  nombre: string;
}

export function BancoDialog({ open, onOpenChange, cuentas, onSaved }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {open && (
          <Formulario
            onOpenChange={onOpenChange}
            cuentas={cuentas}
            onSaved={onSaved}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Formulario({ onOpenChange, cuentas, onSaved }: Omit<Props, "open">) {
  const [bancos, setBancos] = useState<Banco[]>([]);
  const [bancoId, setBancoId] = useState("");
  const [name, setName] = useState("");
  const [number, setNumber] = useState("");
  const [kind, setKind] = useState<BankAccountKind>("corriente");
  const [currency, setCurrency] = useState<BankCurrency>("DOP");
  const [accountId, setAccountId] = useState("");
  const [opening, setOpening] = useState("");
  const [openingDate, setOpeningDate] = useState(hoy());
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    supabase
      .from("bancos")
      .select("id, nombre")
      .order("nombre")
      .then(({ data, error: err }) => {
        if (!vivo) return;
        if (err) setError("No se pudo cargar el catálogo de bancos.");
        else setBancos((data ?? []) as Banco[]);
      });
    return () => {
      vivo = false;
    };
  }, []);

  const elegibles = cuentas.filter(
    (c) => c.type === "activo" && c.active && !c.isControl,
  );
  const valido = bancoId !== "" && name.trim() !== "" && accountId !== "";

  const guardar = async () => {
    setGuardando(true);
    setError(null);
    const monto = aNumero(opening);
    try {
      await createBankAccount({
        bancoId: Number(bancoId),
        name: name.trim(),
        number: number.trim() || null,
        kind,
        currency,
        accountId: Number(accountId),
        openingBalance: monto,
        openingDate: monto ? openingDate : null,
      });
      onSaved(monto ? { cuentaId: Number(accountId), monto } : null);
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
        <DialogTitle>Nueva cuenta bancaria</DialogTitle>
        <DialogDescription>
          Se vincula a una cuenta contable de activo: ahí se refleja su saldo en
          libros.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="grid gap-4 sm:grid-cols-2">
        <Field label="Banco" htmlFor="bk-banco" required>
          <NativeSelect
            id="bk-banco"
            value={bancoId}
            onChange={(e) => setBancoId(e.target.value)}
          >
            <option value="">Selecciona un banco</option>
            {bancos.map((b) => (
              <option key={b.id} value={b.id}>
                {b.nombre}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Nombre de la cuenta" htmlFor="bk-name" required>
          <Input
            id="bk-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Operaciones DOP"
          />
        </Field>
        <Field label="Número" htmlFor="bk-number">
          <Input
            id="bk-number"
            value={number}
            onChange={(e) => setNumber(e.target.value)}
            numeric
          />
        </Field>
        <Field label="Tipo" htmlFor="bk-kind">
          <NativeSelect
            id="bk-kind"
            value={kind}
            onChange={(e) => setKind(e.target.value as BankAccountKind)}
          >
            <option value="corriente">Corriente</option>
            <option value="ahorro">Ahorro</option>
          </NativeSelect>
        </Field>
        <Field label="Moneda" htmlFor="bk-cur">
          <NativeSelect
            id="bk-cur"
            value={currency}
            onChange={(e) => setCurrency(e.target.value as BankCurrency)}
          >
            <option value="DOP">DOP</option>
            <option value="USD">USD</option>
          </NativeSelect>
        </Field>
        <Field label="Cuenta contable" htmlFor="bk-acc" required>
          <NativeSelect
            id="bk-acc"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
          >
            <option value="">Selecciona una cuenta de activo</option>
            {elegibles.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} · {c.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Saldo inicial" htmlFor="bk-open">
          <Input
            id="bk-open"
            value={opening}
            onChange={(e) => setOpening(e.target.value)}
            inputMode="decimal"
            placeholder="0.00"
            numeric
          />
        </Field>
        <Field label="Fecha del saldo inicial" htmlFor="bk-date">
          <Input
            id="bk-date"
            type="date"
            value={openingDate}
            onChange={(e) => setOpeningDate(e.target.value)}
          />
        </Field>
        <p className="text-[0.75rem] leading-relaxed text-ink-2 sm:col-span-2">
          El saldo inicial es informativo: no mueve el libro. Para que cuente en
          el saldo en libros, regístralo como asiento de apertura; al guardar te
          ofreceremos prepararlo.
        </p>
        <div className="sm:col-span-2">
          <FormError message={error} />
        </div>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)}>
          Cancelar
        </Button>
        <Button onClick={guardar} disabled={!valido} loading={guardando}>
          Guardar
        </Button>
      </DialogFooter>
    </>
  );
}
