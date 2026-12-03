"use client";

import { useState } from "react";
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
import { createAccount, updateAccount } from "@/src/lib/accounting/client";
import type {
  Account,
  AccountNature,
  AccountType,
} from "@/src/types/accounting";
import { Field, FormError, TIPO_CUENTA, mensaje } from "./shared";

const NATURALEZA_POR_TIPO: Record<AccountType, AccountNature> = {
  activo: "deudora",
  costo: "deudora",
  gasto: "deudora",
  pasivo: "acreedora",
  patrimonio: "acreedora",
  ingreso: "acreedora",
};

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  cuenta: Account | null;
  cuentas: Account[];
  onSaved: () => void;
}

export function CuentaDialog(props: Props) {
  // Remonta el formulario al abrir otra cuenta para partir de sus valores.
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent>
        <Formulario key={props.cuenta?.id ?? "nueva"} {...props} />
      </DialogContent>
    </Dialog>
  );
}

function Formulario({ onOpenChange, cuenta, cuentas, onSaved }: Props) {
  const [code, setCode] = useState(cuenta?.code ?? "");
  const [name, setName] = useState(cuenta?.name ?? "");
  const [type, setType] = useState<AccountType>(cuenta?.type ?? "activo");
  const [nature, setNature] = useState<AccountNature>(
    cuenta?.nature ?? "deudora",
  );
  const [parentId, setParentId] = useState(
    cuenta?.parentId ? String(cuenta.parentId) : "",
  );
  const [isControl, setIsControl] = useState(cuenta?.isControl ?? false);
  const [active, setActive] = useState(cuenta?.active ?? true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const valido = code.trim() !== "" && name.trim() !== "";

  const guardar = async () => {
    setGuardando(true);
    setError(null);
    const payload = {
      code: code.trim(),
      name: name.trim(),
      type,
      nature,
      parentId: parentId ? Number(parentId) : null,
      isControl,
      active,
    };
    try {
      if (cuenta) await updateAccount(cuenta.id, payload);
      else await createAccount(payload);
      onSaved();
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
        <DialogTitle>{cuenta ? "Editar cuenta" : "Nueva cuenta"}</DialogTitle>
        <DialogDescription>
          Las cuentas de control agrupan a otras y no reciben asientos
          directamente.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="grid gap-4 sm:grid-cols-2">
        <Field label="Código" htmlFor="cta-code" required>
          <Input
            id="cta-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="1.1.03.01"
            numeric
          />
        </Field>
        <Field label="Nombre" htmlFor="cta-name" required>
          <Input
            id="cta-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label="Tipo" htmlFor="cta-type">
          <NativeSelect
            id="cta-type"
            value={type}
            onChange={(e) => {
              const t = e.target.value as AccountType;
              setType(t);
              setNature(NATURALEZA_POR_TIPO[t]);
            }}
          >
            {Object.entries(TIPO_CUENTA).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Naturaleza" htmlFor="cta-nature">
          <NativeSelect
            id="cta-nature"
            value={nature}
            onChange={(e) => setNature(e.target.value as AccountNature)}
          >
            <option value="deudora">Deudora</option>
            <option value="acreedora">Acreedora</option>
          </NativeSelect>
        </Field>
        <Field
          label="Cuenta padre"
          htmlFor="cta-parent"
          className="sm:col-span-2"
        >
          <NativeSelect
            id="cta-parent"
            value={parentId}
            onChange={(e) => setParentId(e.target.value)}
          >
            <option value="">Sin padre</option>
            {cuentas
              .filter((c) => c.id !== cuenta?.id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.name}
                </option>
              ))}
          </NativeSelect>
        </Field>
        <label className="flex items-center gap-2 text-[0.8125rem] text-ink">
          <input
            type="checkbox"
            checked={isControl}
            onChange={(e) => setIsControl(e.target.checked)}
            className="h-4 w-4 accent-[var(--color-gold-strong)]"
          />
          Cuenta de control
        </label>
        <label className="flex items-center gap-2 text-[0.8125rem] text-ink">
          <input
            type="checkbox"
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
            className="h-4 w-4 accent-[var(--color-gold-strong)]"
          />
          Activa
        </label>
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
