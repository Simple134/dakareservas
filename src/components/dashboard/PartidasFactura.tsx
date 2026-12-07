"use client";

import { useMemo, useState } from "react";
import { Button } from "@/src/components/ui/button";
import { Modal } from "@/src/components/ui/modal";
import { NativeSelect } from "@/src/components/ui/native-select";
import { resolverPartida, type Avance } from "@/src/lib/presupuesto/avance";
import {
  calcularPresupuesto,
  categoriasDesdePresupuesto,
  redondeo2,
} from "@/src/lib/presupuesto/calculo";
import type {
  CategoriaPresupuesto,
  Presupuesto,
} from "@/src/types/presupuesto";

/** Precios y pendientes con céntimos: una línea de factura no admite redondeo a pesos. */
const money = (valor: number) =>
  new Intl.NumberFormat("es-DO", {
    style: "currency",
    currency: "DOP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(valor || 0);

/** Por debajo de este resto la partida cuenta como facturada (céntimos de redondeo). */
const TOLERANCIA = 1;

/** Unidades que ofrece el selector de las líneas de factura. */
export const UNIDADES = [
  "UND",
  "M²",
  "ML",
  "M³",
  "GL",
  "PA",
  "P²",
  "PL",
  "KG",
  "LB",
  "TON",
  "LT",
  "GL (líq)",
  "ROLLO",
  "SACO",
  "CUBETA",
  "LÁMINA",
  "VARILLA",
];

/** Lleva la unidad de una partida ("P.A", "M2") a la del selector; si no hay, se conserva tal cual. */
export function unidadFactura(unidad: string): string {
  const clave = unidad
    .toUpperCase()
    .replace(/[\s.]/g, "")
    .replace(/([MP])2$/, "$1²")
    .replace(/([MP])3$/, "$1³");
  return UNIDADES.find((u) => u === clave) ?? (unidad.trim() || "UND");
}

/** Opción extra para que el selector de unidad muestre una unidad fuera de la lista. */
export const unidadFueraDeLista = (unidad: string | undefined) =>
  unidad && !UNIDADES.includes(unidad) ? unidad : null;

interface PartidaSelectProps {
  id: string;
  comentario: string | null | undefined;
  categorias: CategoriaPresupuesto[];
  onChange: (nombre: string) => void;
}

/** Partida de una línea. El valor mostrado sale de resolver el comentario guardado; no lo reescribe. */
export function PartidaSelect({
  id,
  comentario,
  categorias,
  onChange,
}: PartidaSelectProps) {
  const texto = (comentario ?? "").trim();
  const resuelta = categorias.find(
    (c) => c.id === resolverPartida(texto, categorias),
  );
  const valor = resuelta?.name ?? texto;
  const ajena = texto && !resuelta;
  return (
    <div>
      <label htmlFor={id} className="text-xs text-ink-3">
        Partida
      </label>
      <NativeSelect
        id={id}
        value={valor}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Sin partida (usa el título general)</option>
        {ajena && <option value={texto}>{texto}</option>}
        {categorias.map((c) => (
          <option key={c.id} value={c.name}>
            {c.name}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

export interface LineaDePresupuesto {
  nombre: string;
  cantidad: number;
  unidad: string;
  precio: number;
}

interface FilaPendiente extends LineaDePresupuesto {
  id: string;
  codigo: string;
  descripcion: string;
  importe: number;
  completa: boolean;
}

/** Pendiente de facturar de una partida o indirecto, a partir de lo ya facturado. */
function pendiente(
  presupuestado: number,
  facturado: number,
  cantidad: number,
  cantidadFacturada: number,
  precio: number,
  fijo: boolean,
): Pick<FilaPendiente, "cantidad" | "precio" | "importe" | "completa"> {
  const importe = redondeo2(presupuestado - facturado);
  if (importe < TOLERANCIA)
    return { cantidad: 0, precio, importe: 0, completa: true };
  // Sin cantidad o precio (indirectos) solo queda facturar el monto.
  if (fijo) return { cantidad: 1, precio: importe, importe, completa: false };
  // Una factura antigua pudo cobrar la partida como 1 × total: el importe manda.
  const porCantidad = Math.max(0, cantidad - cantidadFacturada);
  const porImporte = precio > 0 ? importe / precio : 0;
  const falta = redondeo2(Math.min(porCantidad, porImporte));
  return {
    cantidad: falta,
    precio,
    importe: redondeo2(falta * precio),
    completa: falta <= 0 || falta * precio < TOLERANCIA,
  };
}

interface ModalProps {
  open: boolean;
  onClose: () => void;
  presupuesto: Presupuesto;
  avance: Avance;
  onAgregar: (lineas: LineaDePresupuesto[]) => void;
}

export function AgregarDesdePresupuestoModal({
  open,
  onClose,
  presupuesto,
  avance,
  onAgregar,
}: ModalProps) {
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());

  const grupos = useMemo(() => {
    const calc = calcularPresupuesto(presupuesto);
    const nombres = new Map(
      categoriasDesdePresupuesto(presupuesto, calc).map((c) => [c.id, c.name]),
    );
    const av = (id: string) =>
      avance.porCategoria[id] ?? { facturado: 0, cantidadFacturada: 0 };

    const zonas = presupuesto.zonas.map((z) => ({
      titulo: z.nombre,
      filas: z.partidas.map((p): FilaPendiente => {
        const id = `pres-${p.id}`;
        const a = av(id);
        return {
          id,
          codigo: p.codigo,
          descripcion: p.descripcion,
          nombre: nombres.get(id) ?? `${p.codigo} · ${p.descripcion}`,
          unidad: unidadFactura(p.unidad),
          ...pendiente(
            calc.partidas[p.id] ?? 0,
            a.facturado,
            p.cantidad,
            a.cantidadFacturada,
            p.precioUnitario,
            // Un importe fijo del archivo conserva cantidad × precio; el tope por importe lo ajusta.
            p.cantidad <= 0 || p.precioUnitario <= 0,
          ),
        };
      }),
    }));
    const indirectos = presupuesto.indirectos.map((i): FilaPendiente => {
      const id = `pres-ind-${i.id}`;
      return {
        id,
        codigo: "",
        descripcion: i.nombre,
        nombre: nombres.get(id) ?? i.nombre,
        unidad: "UND",
        ...pendiente(
          calc.indirectos[i.id] ?? 0,
          av(id).facturado,
          1,
          0,
          0,
          true,
        ),
      };
    });
    return [
      ...zonas,
      ...(indirectos.length
        ? [{ titulo: "Costos indirectos", filas: indirectos }]
        : []),
    ].filter((g) => g.filas.length > 0);
  }, [presupuesto, avance]);

  const filas = grupos.flatMap((g) => g.filas);
  const pendientes = filas.filter((f) => !f.completa);

  const alternar = (id: string, valor: boolean) =>
    setMarcadas((actual) => {
      const nuevo = new Set(actual);
      if (valor) nuevo.add(id);
      else nuevo.delete(id);
      return nuevo;
    });

  const cerrar = () => {
    setMarcadas(new Set());
    onClose();
  };

  const confirmar = () => {
    onAgregar(
      pendientes
        .filter((f) => marcadas.has(f.id))
        .map(({ nombre, cantidad, unidad, precio }) => ({
          nombre,
          cantidad,
          unidad,
          precio,
        })),
    );
    cerrar();
  };

  const todas = pendientes.length > 0 && marcadas.size === pendientes.length;

  return (
    <Modal
      open={open}
      onClose={cerrar}
      size="xl"
      title="Agregar desde el presupuesto"
      description="Cada partida propone lo que falta por facturar; la cantidad se puede ajustar en la factura."
      footer={
        <>
          <Button type="button" variant="outline" onClick={cerrar}>
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={confirmar}
            disabled={marcadas.size === 0}
          >
            {marcadas.size === 1
              ? "Agregar 1 partida"
              : `Agregar ${marcadas.size} partidas`}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <label className="flex items-center gap-2 text-[0.8125rem] font-medium text-ink">
          <input
            type="checkbox"
            checked={todas}
            disabled={pendientes.length === 0}
            onChange={(e) =>
              setMarcadas(
                e.target.checked
                  ? new Set(pendientes.map((f) => f.id))
                  : new Set(),
              )
            }
            className="h-4 w-4 accent-[var(--color-gold-strong)]"
          />
          Seleccionar todas las pendientes
        </label>

        {grupos.map((grupo) => (
          <section
            key={grupo.titulo}
            className="overflow-hidden rounded-[12px] border border-rule"
          >
            <h4 className="border-b border-rule bg-paper-2 px-4 py-2 text-[0.8125rem] font-semibold uppercase tracking-[0.04em] text-ink">
              {grupo.titulo}
            </h4>
            <ul className="divide-y divide-rule">
              {grupo.filas.map((f) => (
                <li key={f.id}>
                  <label
                    className={`grid cursor-pointer grid-cols-[auto_1fr] items-start gap-x-3 gap-y-1 px-4 py-2.5 text-[0.8125rem] sm:grid-cols-[auto_1fr_auto_auto_auto] sm:items-center ${f.completa ? "cursor-not-allowed opacity-60" : "hover:bg-paper-2"}`}
                  >
                    <input
                      type="checkbox"
                      checked={marcadas.has(f.id)}
                      disabled={f.completa}
                      onChange={(e) => alternar(f.id, e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[var(--color-gold-strong)] sm:mt-0"
                    />
                    <span className="min-w-0 text-ink">
                      {f.codigo && (
                        <span className="mr-1.5 font-mono text-ink-2">
                          {f.codigo} ·
                        </span>
                      )}
                      {f.descripcion}
                    </span>
                    {f.completa ? (
                      <span className="col-start-2 text-ink-3 sm:col-span-3 sm:col-start-3 sm:text-right">
                        Facturada
                      </span>
                    ) : (
                      <>
                        <span className="tabular col-start-2 font-mono text-ink-2 sm:col-start-3 sm:text-right">
                          {f.cantidad} {f.unidad}
                        </span>
                        <span className="tabular col-start-2 font-mono text-ink-2 sm:col-start-4 sm:text-right">
                          {money(f.precio)}
                        </span>
                        <span className="tabular col-start-2 font-mono font-medium text-ink sm:col-start-5 sm:text-right">
                          {money(f.importe)}
                        </span>
                      </>
                    )}
                  </label>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}
