"use client";

import { useId, useState } from "react";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { NativeSelect } from "@/src/components/ui/native-select";
import { FieldError, Modal } from "@/src/components/ui/modal";
import type { AppData } from "@/src/types/erp";
import { fetchAdmin } from "@/src/lib/locales/fetchAdmin";

const ESTADOS = [
  ["DISPONIBLE", "Disponible"],
  ["RESERVADO", "Reservado"],
  ["VENDIDO", "Vendido"],
  ["BLOQUEADO", "Bloqueado"],
] as const;

function Campo({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: (id: string) => React.ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="eyebrow mb-1.5 block">
        {label}
      </label>
      {children(id)}
      <FieldError>{error}</FieldError>
    </div>
  );
}

const redondear = (n: number) => Math.round(n * 100) / 100;

interface Props {
  appId: string;
  /** Locales ya cargados del proyecto: de ahí salen el número sugerido y los repetidos. */
  locales: AppData[];
  onClose: () => void;
  onCreado: (local: AppData) => void;
}

export function AddLocalModal({ appId, locales, onClose, onCreado }: Props) {
  const sugerido =
    Math.max(0, ...locales.map((l) => Number(l.data?.id) || 0)) + 1;
  const [form, setForm] = useState({
    id: String(sugerido),
    name: "",
    level: "",
    area: "",
    total: "",
    currency: "USD",
    status: "DISPONIBLE",
  });
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  const cambiar = (campo: keyof typeof form, v: string) =>
    setForm((f) => ({ ...f, [campo]: v }));

  const guardar = async () => {
    const e: Record<string, string> = {};
    const id = Number(form.id);
    if (!Number.isInteger(id) || id <= 0)
      e.id = "Indica un número entero mayor que cero.";
    else if (locales.some((l) => Number(l.data?.id) === id))
      e.id = `El local ${id} ya existe en este proyecto.`;
    if (form.level === "" || !Number.isInteger(Number(form.level)))
      e.level = "Indica el nivel.";
    if (!(Number(form.area) > 0)) e.area = "Indica el área en m².";
    if (!(Number(form.total) > 0)) e.total = "Indica el valor total.";
    setErrores(e);
    if (Object.keys(e).length > 0) return;

    const total = Number(form.total);
    const area = Number(form.area);
    setGuardando(true);
    setError("");
    try {
      const res = await fetchAdmin("/api/erp/appData", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appId: Number(appId),
          type: "locales",
          data: {
            id,
            ...(form.name.trim() && { name: form.name.trim() }),
            level: Number(form.level),
            area_mt2: area,
            price_per_mt2: redondear(total / area),
            total_value: total,
            currency: form.currency,
            separation_10: redondear(total * 0.1),
            separation_45: redondear(total * 0.45),
            status: form.status,
          },
        }),
      });
      const cuerpo = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(cuerpo?.error ?? `Error ${res.status}`);
      onCreado(cuerpo as AppData);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No se pudo crear el local.",
      );
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      busy={guardando}
      title="Agregar local"
      description="El local queda solo en este proyecto; el formulario público de reservas no lo ofrece."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={guardando}>
            Cancelar
          </Button>
          <Button onClick={guardar} loading={guardando}>
            Crear local
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Campo label="Número de local" error={errores.id}>
          {(id) => (
            <Input
              id={id}
              type="number"
              numeric
              min="1"
              value={form.id}
              onChange={(e) => cambiar("id", e.target.value)}
              state={errores.id ? "error" : "idle"}
            />
          )}
        </Campo>
        <Campo label="Nombre (opcional)">
          {(id) => (
            <Input
              id={id}
              value={form.name}
              maxLength={80}
              onChange={(e) => cambiar("name", e.target.value)}
            />
          )}
        </Campo>
        <Campo label="Nivel" error={errores.level}>
          {(id) => (
            <Input
              id={id}
              type="number"
              numeric
              value={form.level}
              onChange={(e) => cambiar("level", e.target.value)}
              state={errores.level ? "error" : "idle"}
            />
          )}
        </Campo>
        <Campo label="Área (m²)" error={errores.area}>
          {(id) => (
            <Input
              id={id}
              type="number"
              numeric
              min="0"
              step="0.01"
              value={form.area}
              onChange={(e) => cambiar("area", e.target.value)}
              state={errores.area ? "error" : "idle"}
            />
          )}
        </Campo>
        <Campo label="Valor total" error={errores.total}>
          {(id) => (
            <Input
              id={id}
              type="number"
              numeric
              min="0"
              step="0.01"
              value={form.total}
              onChange={(e) => cambiar("total", e.target.value)}
              state={errores.total ? "error" : "idle"}
            />
          )}
        </Campo>
        <Campo label="Moneda">
          {(id) => (
            <NativeSelect
              id={id}
              value={form.currency}
              onChange={(e) => cambiar("currency", e.target.value)}
            >
              <option value="USD">Dólares (US$)</option>
              <option value="DOP">Pesos (RD$)</option>
            </NativeSelect>
          )}
        </Campo>
        <Campo label="Estado">
          {(id) => (
            <NativeSelect
              id={id}
              value={form.status}
              onChange={(e) => cambiar("status", e.target.value)}
            >
              {ESTADOS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </NativeSelect>
          )}
        </Campo>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-[0.8125rem] text-danger">
          {error}
        </p>
      )}
    </Modal>
  );
}
