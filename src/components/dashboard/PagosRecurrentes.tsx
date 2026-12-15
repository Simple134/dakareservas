"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { Pause, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/src/components/ui/badge";
import { Button } from "@/src/components/ui/button";
import { ConfirmDialog } from "@/src/components/ui/confirm-dialog";
import { Input } from "@/src/components/ui/input";
import { Modal } from "@/src/components/ui/modal";
import { NativeSelect } from "@/src/components/ui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/src/components/ui/table";
import { useErp } from "@/src/context/ErpContext";
import { hoyRD, type Frecuencia } from "@/src/lib/locales/atraso";
import {
  FRECUENCIAS,
  NOMBRE_FRECUENCIA,
  type PagoRecurrente,
} from "@/src/lib/pagos/recurrencia";
import {
  actualizarRecurrente,
  crearRecurrente,
  eliminarRecurrente,
  leerRecurrentes,
  type PagoRecurrenteConFacturas,
  type PagoRecurrenteForm,
} from "@/src/lib/pagos/recurrentesClient";
import type { Beneficiary, TaxRate } from "@/src/types/erp";

export type AccionFactura = "ver" | "pagar" | "editar" | "pdf";

const fecha = (f: string | null) =>
  f
    ? new Intl.DateTimeFormat("es-DO", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(`${f}T00:00:00Z`))
    : "—";

const monto = (n: number, moneda: "USD" | "DOP") =>
  new Intl.NumberFormat("es-DO", {
    style: "currency",
    currency: moneda,
  }).format(n);

const vacio = (): PagoRecurrenteForm => ({
  beneficiary_id: 0,
  division_id: 0,
  description: "",
  amount: 0,
  currency: "DOP",
  tax_rate_id: null,
  frequency: "mensual",
  start_date: hoyRD(),
  end_date: null,
  notes: null,
});

function Campo({
  etiqueta,
  children,
}: {
  etiqueta: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block min-w-0">
      <span className="eyebrow mb-1.5 block">{etiqueta}</span>
      {children}
    </label>
  );
}

/** Pagos recurrentes a proveedores: cada vencimiento genera una factura de compra. */
export function PagosRecurrentes({
  onAccionFactura,
  refreshKey = 0,
  onCambio,
}: {
  /** Acciones sobre una factura generada, las mismas que en el listado. */
  onAccionFactura?: (id: number, accion: AccionFactura) => void;
  /** Cambia cuando la página pagó o editó facturas: recalcula "Pendiente". */
  refreshKey?: number;
  /** Se llama tras crear un plan que generó facturas. */
  onCambio?: () => void;
}) {
  const { divisions } = useErp();
  const [items, setItems] = useState<PagoRecurrenteConFacturas[]>([]);
  const [aviso, setAviso] = useState<string | null>(null);
  const [instalado, setInstalado] = useState(true);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [proveedores, setProveedores] = useState<Beneficiary[]>([]);
  const [impuestos, setImpuestos] = useState<TaxRate[]>([]);
  const [edicion, setEdicion] = useState<{
    id: string | null;
    datos: PagoRecurrenteForm;
  } | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);
  const [aEliminar, setAEliminar] = useState<PagoRecurrente | null>(null);

  const cargar = useCallback(async () => {
    try {
      const r = await leerRecurrentes();
      setItems(r.items);
      setInstalado(r.installed);
      setError(null);
    } catch {
      setError("No se pudieron cargar los pagos recurrentes.");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar, refreshKey]);

  useEffect(() => {
    fetch("/api/erp/beneficiaries")
      .then((r) => (r.ok ? r.json() : []))
      .then((b: Beneficiary[]) =>
        setProveedores(
          (Array.isArray(b) ? b : []).filter((x) => x.type !== "CLIENT"),
        ),
      )
      .catch(() => setProveedores([]));
    fetch("/api/erp/taxes")
      .then((r) => (r.ok ? r.json() : []))
      .then((t: TaxRate[]) => setImpuestos(Array.isArray(t) ? t : []))
      .catch(() => setImpuestos([]));
  }, []);

  const nombreProveedor = useMemo(
    () => new Map(proveedores.map((p) => [p.id, p.name])),
    [proveedores],
  );
  const nombreProyecto = useMemo(
    () => new Map(divisions.map((d) => [d.id, d.name])),
    [divisions],
  );

  const guardar = async () => {
    if (!edicion) return;
    setGuardando(true);
    setErrorForm(null);
    try {
      const { id, datos } = edicion;
      if (id) await actualizarRecurrente(id, datos);
      else {
        const { generadas, errores } = await crearRecurrente(datos);
        setAviso(
          errores.length
            ? `Se crearon ${generadas} facturas; falló una: ${errores[0]}. Se reintenta mañana.`
            : generadas
              ? `Se ${generadas === 1 ? "creó 1 factura" : `crearon ${generadas} facturas`} por pagar.`
              : null,
        );
        if (generadas) onCambio?.();
      }
      setEdicion(null);
      await cargar();
    } catch (e) {
      setErrorForm(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setGuardando(false);
    }
  };

  const alternar = async (p: PagoRecurrente) => {
    try {
      await actualizarRecurrente(p.id, { active: !p.active });
      await cargar();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo actualizar");
    }
  };

  const eliminar = async () => {
    if (!aEliminar) return;
    setGuardando(true);
    try {
      await eliminarRecurrente(aEliminar.id);
      setAEliminar(null);
      await cargar();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo eliminar");
      setAEliminar(null);
    } finally {
      setGuardando(false);
    }
  };

  const set = <K extends keyof PagoRecurrenteForm>(
    k: K,
    v: PagoRecurrenteForm[K],
  ) => setEdicion((e) => (e ? { ...e, datos: { ...e.datos, [k]: v } } : e));

  const estado = (p: PagoRecurrenteConFacturas) =>
    !p.active ? (
      <Badge variant="default">En pausa</Badge>
    ) : p.pendiente > 0 ? (
      <Badge variant="warning">Pendiente</Badge>
    ) : p.next_due ? (
      <Badge variant="success">Activo</Badge>
    ) : (
      <Badge variant="outline">Finalizado</Badge>
    );

  const accion =
    "rounded-[6px] p-1.5 text-ink-3 transition-colors duration-[120ms] hover:bg-paper-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-gold";
  const d = edicion?.datos;

  return (
    <section
      aria-labelledby="pagos-recurrentes"
      className="space-y-4 rounded-[12px] border border-rule bg-paper p-4"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2
            id="pagos-recurrentes"
            className="font-display text-[1rem] font-semibold text-ink"
          >
            Pagos recurrentes
          </h2>
          <p className="mt-0.5 text-[0.8125rem] text-ink-2">
            Cada vencimiento crea una factura de compra. El pago se registra a
            mano.
          </p>
        </div>
        {instalado && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setErrorForm(null);
              setEdicion({ id: null, datos: vacio() });
            }}
          >
            <Plus className="mr-1.5 h-4 w-4" strokeWidth={1.75} />
            Nuevo pago recurrente
          </Button>
        )}
      </div>

      {error && (
        <p role="alert" className="text-[0.8125rem] text-danger">
          {error}
        </p>
      )}
      {aviso && (
        <p role="status" className="text-[0.8125rem] text-ink-2">
          {aviso}
        </p>
      )}

      {!instalado ? (
        <p className="rounded-[8px] border border-rule bg-paper-2 px-3 py-2 text-[0.8125rem] text-ink-2">
          Falta aplicar la migración 20261210_pagos_recurrentes. Hasta entonces
          no se pueden programar pagos.
        </p>
      ) : cargando ? (
        <p className="text-[0.8125rem] text-ink-3">Cargando…</p>
      ) : items.length === 0 ? (
        <p className="text-[0.8125rem] text-ink-2">
          Todavía no hay pagos recurrentes. Crea uno para alquileres, servicios
          o cuotas fijas a proveedores.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Proveedor</TableHead>
                <TableHead>Concepto</TableHead>
                <TableHead numeric>Monto</TableHead>
                <TableHead>Frecuencia</TableHead>
                <TableHead>Próximo vencimiento</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead className="w-28">
                  <span className="sr-only">Acciones</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((p) => {
                const porPagar = p.facturas.filter((f) => f.saldo > 0.005);
                return (
                  <Fragment key={p.id}>
                    <TableRow>
                      <TableCell className="text-[0.8125rem] font-medium text-ink">
                        {nombreProveedor.get(p.beneficiary_id) ??
                          `Proveedor ${p.beneficiary_id}`}
                      </TableCell>
                      <TableCell className="text-[0.8125rem]">
                        {p.description}
                        <span className="block text-[0.75rem] text-ink-3">
                          {nombreProyecto.get(p.division_id) ?? ""}
                        </span>
                      </TableCell>
                      <TableCell numeric className="text-[0.8125rem]">
                        {monto(p.amount, p.currency)}
                      </TableCell>
                      <TableCell className="text-[0.8125rem]">
                        {NOMBRE_FRECUENCIA[p.frequency]}
                      </TableCell>
                      <TableCell className="tabular whitespace-nowrap text-[0.8125rem]">
                        {fecha(p.next_due)}
                      </TableCell>
                      <TableCell>
                        {estado(p)}
                        {p.active && p.pendiente > 0 && (
                          <span className="tabular mt-1 block text-[0.75rem] text-ink-2">
                            {monto(p.pendiente, p.currency)}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        <button
                          type="button"
                          className={accion}
                          title={p.active ? "Pausar" : "Reanudar"}
                          aria-label={p.active ? "Pausar" : "Reanudar"}
                          onClick={() => alternar(p)}
                        >
                          {p.active ? (
                            <Pause className="h-4 w-4" strokeWidth={1.75} />
                          ) : (
                            <Play className="h-4 w-4" strokeWidth={1.75} />
                          )}
                        </button>
                        <button
                          type="button"
                          className={accion}
                          title="Editar"
                          aria-label="Editar"
                          onClick={() => {
                            setErrorForm(null);
                            setEdicion({
                              id: p.id,
                              datos: {
                                beneficiary_id: p.beneficiary_id,
                                division_id: p.division_id,
                                description: p.description,
                                amount: p.amount,
                                currency: p.currency,
                                tax_rate_id: p.tax_rate_id,
                                frequency: p.frequency,
                                start_date: p.start_date,
                                end_date: p.end_date,
                                notes: p.notes,
                              },
                            });
                          }}
                        >
                          <Pencil className="h-4 w-4" strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          className={`${accion} hover:bg-danger-soft hover:text-danger`}
                          title="Eliminar"
                          aria-label="Eliminar"
                          onClick={() => setAEliminar(p)}
                        >
                          <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                        </button>
                      </TableCell>
                    </TableRow>
                    {porPagar.length > 0 && (
                      <TableRow>
                        <TableCell colSpan={7} className="bg-paper-2 py-2">
                          <ul className="space-y-1">
                            {porPagar.map((f) => (
                              <li
                                key={f.id}
                                className="flex items-center gap-3 text-[0.75rem] text-ink-2"
                              >
                                <span className="tabular w-28">
                                  Vence {fecha(f.fecha)}
                                </span>
                                <span className="tabular">
                                  {monto(f.saldo, p.currency)}
                                </span>
                                {onAccionFactura && (
                                  <span className="ml-auto flex items-center gap-1">
                                    <Button
                                      size="sm"
                                      onClick={() =>
                                        onAccionFactura(f.id, "pagar")
                                      }
                                    >
                                      Pagar
                                    </Button>
                                    {(["ver", "editar", "pdf"] as const).map(
                                      (a) => (
                                        <button
                                          key={a}
                                          type="button"
                                          className="rounded-[6px] px-2 py-0.5 text-gold-strong underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-gold"
                                          onClick={() =>
                                            onAccionFactura(f.id, a)
                                          }
                                        >
                                          {a === "pdf"
                                            ? "PDF"
                                            : a === "ver"
                                              ? "Ver"
                                              : "Editar"}
                                        </button>
                                      ),
                                    )}
                                  </span>
                                )}
                              </li>
                            ))}
                          </ul>
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <Modal
        open={edicion !== null}
        onClose={() => setEdicion(null)}
        busy={guardando}
        size="md"
        title={edicion?.id ? "Editar pago recurrente" : "Nuevo pago recurrente"}
        description="Se crea una factura de compra en cada vencimiento."
        footer={
          <>
            {errorForm && (
              <p
                role="alert"
                className="mr-auto text-[0.75rem] text-danger sm:max-w-xs"
              >
                {errorForm}
              </p>
            )}
            <Button
              variant="outline"
              onClick={() => setEdicion(null)}
              disabled={guardando}
            >
              Cancelar
            </Button>
            <Button onClick={guardar} loading={guardando} disabled={guardando}>
              Guardar
            </Button>
          </>
        }
      >
        {d && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Campo etiqueta="Proveedor">
              <NativeSelect
                value={d.beneficiary_id || ""}
                onChange={(e) => set("beneficiary_id", Number(e.target.value))}
              >
                <option value="">Elige un proveedor</option>
                {proveedores.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </NativeSelect>
            </Campo>
            <Campo etiqueta="Proyecto">
              <NativeSelect
                value={d.division_id || ""}
                onChange={(e) => set("division_id", Number(e.target.value))}
              >
                <option value="">Elige un proyecto</option>
                {divisions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </NativeSelect>
            </Campo>
            <div className="sm:col-span-2">
              <Campo etiqueta="Concepto">
                <Input
                  value={d.description}
                  maxLength={200}
                  placeholder="Alquiler de oficina"
                  onChange={(e) => set("description", e.target.value)}
                />
              </Campo>
            </div>
            <Campo etiqueta="Monto">
              <Input
                numeric
                type="number"
                min="0"
                step="0.01"
                value={d.amount || ""}
                onChange={(e) => set("amount", Number(e.target.value))}
              />
            </Campo>
            <Campo etiqueta="Moneda">
              <NativeSelect
                value={d.currency}
                onChange={(e) =>
                  set("currency", e.target.value as "DOP" | "USD")
                }
              >
                <option value="DOP">DOP</option>
                <option value="USD">USD</option>
              </NativeSelect>
            </Campo>
            <Campo etiqueta="Impuesto">
              <NativeSelect
                value={d.tax_rate_id ?? ""}
                onChange={(e) =>
                  set(
                    "tax_rate_id",
                    e.target.value ? Number(e.target.value) : null,
                  )
                }
              >
                <option value="">Sin impuesto</option>
                {impuestos.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.slug} ({(t.rate * 100).toFixed(0)}%)
                  </option>
                ))}
              </NativeSelect>
            </Campo>
            <Campo etiqueta="Frecuencia">
              <NativeSelect
                value={d.frequency}
                onChange={(e) => set("frequency", e.target.value as Frecuencia)}
              >
                {FRECUENCIAS.map((f) => (
                  <option key={f} value={f}>
                    {NOMBRE_FRECUENCIA[f]}
                  </option>
                ))}
              </NativeSelect>
            </Campo>
            <Campo etiqueta="Inicio">
              <Input
                type="date"
                value={d.start_date}
                onChange={(e) => set("start_date", e.target.value)}
              />
            </Campo>
            <Campo etiqueta="Fin (opcional)">
              <Input
                type="date"
                value={d.end_date ?? ""}
                onChange={(e) => set("end_date", e.target.value || null)}
              />
            </Campo>
            {d.start_date < hoyRD() && !edicion?.id && (
              <p className="text-[0.75rem] text-ink-2 sm:col-span-2">
                El inicio ya pasó: al guardar se crean las facturas vencidas
                desde esa fecha, hasta 12; el resto lo completa la corrida
                diaria.
              </p>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={aEliminar !== null}
        title="Eliminar pago recurrente"
        description={
          aEliminar ? (
            <>
              Se elimina «{aEliminar.description}» y no se generarán más
              facturas. Las ya creadas se quedan.
            </>
          ) : null
        }
        confirmLabel="Eliminar"
        pendingLabel="Eliminando…"
        pending={guardando}
        onConfirm={eliminar}
        onCancel={() => setAEliminar(null)}
      />
    </section>
  );
}
