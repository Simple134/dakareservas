"use client";

import { useMemo } from "react";
import {
  dinero,
  TotalesPresupuesto,
} from "@/src/components/project/PresupuestoEditor";
import type { Avance } from "@/src/lib/presupuesto/avance";
import { calcularPresupuesto } from "@/src/lib/presupuesto/calculo";
import type { Presupuesto } from "@/src/types/presupuesto";

interface FilaProps {
  codigo?: string;
  nombre: string;
  importe: number;
  facturado: number;
  cobrado: number;
  gastado: number;
}

const porcentaje = (parte: number, todo: number) =>
  Math.min(100, Math.max(0, (parte / todo) * 100));

function Fila({
  codigo,
  nombre,
  importe,
  facturado,
  cobrado,
  gastado,
}: FilaProps) {
  const titulo = codigo ? `${codigo} · ${nombre}` : nombre;
  return (
    <li className="px-4 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <span
          className="min-w-0 truncate text-[0.8125rem] text-ink"
          title={titulo}
        >
          {codigo && <span className="font-mono text-ink-2">{codigo} · </span>}
          {nombre}
        </span>
        <span className="tabular shrink-0 font-mono text-[0.8125rem] font-medium text-ink">
          {dinero(importe)}
        </span>
      </div>
      {importe > 0 ? (
        <>
          <div
            role="img"
            aria-label={`${Math.round((facturado / importe) * 100)} % facturado, ${Math.round((cobrado / importe) * 100)} % cobrado`}
            className="relative mt-2 h-1.5 overflow-hidden rounded-full bg-paper-3"
          >
            <div
              className="absolute inset-y-0 left-0 bg-gold/30"
              style={{ width: `${porcentaje(facturado, importe)}%` }}
            />
            <div
              className="absolute inset-y-0 left-0 bg-gold"
              style={{
                width: `${porcentaje(Math.min(cobrado, facturado), importe)}%`,
              }}
            />
          </div>
          <p className="tabular mt-1.5 text-[0.75rem] text-ink-2">
            {Math.round((facturado / importe) * 100)} % facturado ·{" "}
            {dinero(cobrado)} cobrado
            {gastado > 0 && <> · {dinero(gastado)} gastado</>}
          </p>
        </>
      ) : (
        <p className="mt-1.5 text-[0.75rem] text-ink-3">Sin importe</p>
      )}
    </li>
  );
}

function Grupo({
  titulo,
  subtotal,
  children,
}: {
  titulo: string;
  subtotal: number;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-[12px] border border-rule bg-paper">
      <header className="flex items-center justify-between gap-3 border-b border-rule bg-paper-2 px-4 py-2.5">
        <h4 className="min-w-0 truncate text-[0.8125rem] font-semibold uppercase tracking-[0.04em] text-ink">
          {titulo}
        </h4>
        <span className="tabular shrink-0 font-mono text-[0.8125rem] font-semibold text-ink">
          {dinero(subtotal)}
        </span>
      </header>
      <ul className="divide-y divide-rule">{children}</ul>
    </section>
  );
}

const Leyenda = () => (
  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.75rem] text-ink-2">
    {[
      ["Facturado", "bg-gold/30"],
      ["Cobrado", "bg-gold"],
    ].map(([texto, color]) => (
      <span key={texto} className="inline-flex items-center gap-1.5">
        <span aria-hidden className={`h-1.5 w-4 rounded-full ${color}`} />
        {texto}
      </span>
    ))}
  </div>
);

export function PresupuestoResumen({
  presupuesto,
  avance,
}: {
  presupuesto: Presupuesto;
  avance?: Avance;
}) {
  const calc = useMemo(() => calcularPresupuesto(presupuesto), [presupuesto]);
  const avanceDe = (id: string) => ({
    facturado: avance?.porCategoria[id]?.facturado ?? 0,
    cobrado: avance?.porCategoria[id]?.cobrado ?? 0,
    gastado: avance?.porCategoria[id]?.gastado ?? 0,
  });

  return (
    <div className="space-y-5">
      <TotalesPresupuesto
        directos={calc.directos}
        indirectos={calc.totalIndirectos}
      />
      <Leyenda />
      {presupuesto.zonas.map((zona) => (
        <Grupo
          key={zona.id}
          titulo={zona.nombre}
          subtotal={calc.zonas[zona.id]}
        >
          {zona.partidas.map((p) => (
            <Fila
              key={p.id}
              codigo={p.codigo}
              nombre={p.descripcion}
              importe={calc.partidas[p.id] ?? 0}
              {...avanceDe(`pres-${p.id}`)}
            />
          ))}
          {zona.partidas.length === 0 && (
            <li className="px-4 py-3 text-[0.8125rem] text-ink-3">
              Esta zona no tiene partidas.
            </li>
          )}
        </Grupo>
      ))}
      <Grupo titulo="Costos indirectos" subtotal={calc.totalIndirectos}>
        {presupuesto.indirectos.map((ind) => (
          <Fila
            key={ind.id}
            nombre={`${ind.nombre} (${ind.porcentaje} %)`}
            importe={calc.indirectos[ind.id] ?? 0}
            {...avanceDe(`pres-ind-${ind.id}`)}
          />
        ))}
      </Grupo>
    </div>
  );
}
