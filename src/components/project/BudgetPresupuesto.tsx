"use client";

import { Division } from "@/src/types/erp";
import { Pencil, Save, Upload, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { PresupuestoEditor } from "@/src/components/project/PresupuestoEditor";
import { PresupuestoResumen } from "@/src/components/project/PresupuestoResumen";
import { Button } from "@/src/components/ui/button";
import { Switch } from "@/src/components/ui/switch";
import { ResumenEjecucionTarjetas } from "@/src/components/project/EjecucionPresupuesto";
import {
  anexarPartidasAZona,
  anexarPresupuesto,
  calcularPresupuesto,
  categoriasDesdePresupuesto,
  codigosEnConflicto,
  PREFIJO_CATEGORIA,
} from "@/src/lib/presupuesto/calculo";
import {
  importesPorCategoria,
  resumenEjecucion,
  type Avance,
} from "@/src/lib/presupuesto/avance";
import { TASA_USD_DOP } from "@/src/lib/locales/moneda";
import { importarPresupuesto } from "@/src/lib/presupuesto/client";
import { money } from "@/src/lib/format";
import type {
  CategoriaPresupuesto,
  Presupuesto,
} from "@/src/types/presupuesto";

interface Props {
  divisionId: number;
  divisionData?: Division;
  avance?: Avance;
  onUpdate?: () => void;
}

/** Categorías guardadas que no vienen del presupuesto (p. ej. cotizaciones convertidas en factura). */
const extrasDe = (metadata: Record<string, unknown> | undefined) =>
  (Array.isArray(metadata?.budgetCategories)
    ? (metadata.budgetCategories as CategoriaPresupuesto[])
    : []
  ).filter((c) => !String(c.id).startsWith(PREFIJO_CATEGORIA));

const CLAVE_VISTA = "presupuesto:vista-detallada";

export function BudgetPresupuesto({
  divisionId,
  divisionData,
  avance,
  onUpdate,
}: Props) {
  const metadata = divisionData?.metadata;
  const guardado = metadata?.presupuesto as unknown as Presupuesto;
  // null = sin cambios pendientes: se muestra lo guardado.
  const [cambios, setBorrador] = useState<Presupuesto | null>(null);
  const borrador = cambios ?? guardado;
  const editando = cambios !== null;
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [exito, setExito] = useState(false);
  const archivoRef = useRef<HTMLInputElement>(null);
  const [detallada, setDetallada] = useState(false);

  // Se lee tras montar para no desajustar la hidratación.
  useEffect(() => {
    setDetallada(localStorage.getItem(CLAVE_VISTA) === "1");
  }, []);

  const cambiarVista = (valor: boolean) => {
    setDetallada(valor);
    localStorage.setItem(CLAVE_VISTA, valor ? "1" : "0");
  };

  const extras = useMemo(() => extrasDe(metadata), [metadata]);
  const totalExtras = extras.reduce((s, c) => s + (Number(c.amount) || 0), 0);
  const calculo = useMemo(() => calcularPresupuesto(borrador), [borrador]);
  const hayConflictos = useMemo(
    () => codigosEnConflicto(borrador).size > 0,
    [borrador],
  );

  const resumen = useMemo(
    () =>
      avance &&
      resumenEjecucion({
        presupuesto: borrador,
        total: calculo.total,
        importes: importesPorCategoria(borrador, calculo),
        avance,
        extras,
      }),
    [avance, borrador, calculo, extras],
  );

  // Zona destino de la importación en curso; null anexa zonas e indirectos del archivo.
  const zonaDestino = useRef<string | null>(null);

  const importar = async (file: File) => {
    setError(null);
    const zona = zonaDestino.current;
    try {
      const r = await importarPresupuesto(file);
      setBorrador((actual) =>
        zona
          ? anexarPartidasAZona(actual ?? guardado, r.presupuesto, zona)
          : anexarPresupuesto(actual ?? guardado, r.presupuesto),
      );
      setAvisos(r.avisos);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo leer el archivo");
    }
  };

  const cancelar = () => {
    setBorrador(null);
    setAvisos([]);
    setError(null);
  };

  const guardar = async () => {
    if (hayConflictos) {
      setError(
        "Hay códigos de partida repetidos o ya usados por partidas borradas con facturas. Corrígelos para guardar.",
      );
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      const response = await fetch("/api/erp/divisions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: divisionId,
          metadata: {
            ...metadata,
            presupuesto: borrador,
            budget: calculo.total + totalExtras,
            budgetCategories: [
              ...categoriasDesdePresupuesto(borrador, calculo),
              ...extras,
            ],
          },
        }),
      });
      if (!response.ok) throw new Error("Error al guardar el presupuesto");
      setBorrador(null);
      setAvisos([]);
      setExito(true);
      onUpdate?.();
      setTimeout(() => setExito(false), 3000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error desconocido");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <section className="space-y-4">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h3 className="font-display text-[0.9375rem] font-semibold tracking-[-0.01em] text-ink">
            Presupuesto por partidas
          </h3>
          <p className="mt-0.5 text-[0.75rem] text-ink-2">
            Lo ejecutado de cada partida sale de las compras imputadas a ella;
            lo facturado y cobrado, de las ventas.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Switch
            checked={detallada || editando}
            onCheckedChange={cambiarVista}
            disabled={editando}
            label="Vista detallada"
            className="mr-2"
          />
          <input
            ref={archivoRef}
            type="file"
            accept=".xlsx,.xls,.csv,.txt"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void importar(file);
              else zonaDestino.current = null;
            }}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              zonaDestino.current = null;
              archivoRef.current?.click();
            }}
            disabled={guardando}
          >
            <Upload className="mr-1.5 h-3.5 w-3.5" />
            Importar partidas
          </Button>
          {editando ? (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={cancelar}
                disabled={guardando}
              >
                <X className="mr-1.5 h-3.5 w-3.5" />
                Cancelar
              </Button>
              <Button
                size="sm"
                onClick={guardar}
                loading={guardando}
                disabled={hayConflictos}
              >
                <Save className="mr-1.5 h-3.5 w-3.5" strokeWidth={2} />
                Guardar presupuesto
              </Button>
            </>
          ) : (
            <Button size="sm" onClick={() => setBorrador(guardado)}>
              <Pencil className="mr-1.5 h-3.5 w-3.5" strokeWidth={2} />
              Editar presupuesto
            </Button>
          )}
        </div>
      </header>

      {error && (
        <p className="rounded-[8px] bg-danger-soft px-4 py-2.5 text-[0.8125rem] text-danger">
          {error}
        </p>
      )}
      {exito && (
        <p className="rounded-[8px] bg-success-soft px-4 py-2.5 text-[0.8125rem] text-success">
          Presupuesto actualizado.
        </p>
      )}
      {avisos.length > 0 && (
        <ul className="list-disc space-y-1 rounded-[8px] bg-warning-soft px-8 py-3 text-[0.8125rem] text-ink">
          {avisos.map((aviso) => (
            <li key={aviso}>{aviso}</li>
          ))}
        </ul>
      )}

      {resumen && (
        <ResumenEjecucionTarjetas
          resumen={resumen}
          nota={
            borrador.moneda === "USD"
              ? `El presupuesto está en US$; se compara en RD$ con la tasa fija de ${TASA_USD_DOP} RD$ por US$.`
              : undefined
          }
        />
      )}

      {editando || detallada ? (
        <PresupuestoEditor
          value={borrador}
          onChange={setBorrador}
          readOnly={!editando}
          avance={avance}
          extras={extras}
          onImportarAZona={(id) => {
            zonaDestino.current = id;
            archivoRef.current?.click();
          }}
        />
      ) : (
        <PresupuestoResumen presupuesto={borrador} avance={avance} />
      )}

      {extras.length > 0 && (
        <div className="rounded-[12px] border border-rule bg-paper px-4 py-3">
          <h4 className="text-[0.8125rem] font-semibold text-ink">
            Otras partidas fuera del presupuesto importado
          </h4>
          <ul className="mt-2 divide-y divide-rule text-[0.8125rem]">
            {extras.map((c) => (
              <li key={c.id} className="flex justify-between gap-3 py-1.5">
                <span className="min-w-0 truncate text-ink">{c.name}</span>
                <span className="tabular font-mono text-ink-2">
                  {money(Number(c.amount) || 0)}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[0.75rem] text-ink-2">
            Presupuesto total del proyecto:{" "}
            <span className="tabular font-mono font-semibold text-ink">
              {money(calculo.total + totalExtras)}
            </span>
          </p>
        </div>
      )}
    </section>
  );
}
