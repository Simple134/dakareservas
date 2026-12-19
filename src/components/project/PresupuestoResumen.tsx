"use client";

import { useMemo } from "react";
import {
  dinero,
  TotalesPresupuesto,
} from "@/src/components/project/PresupuestoEditor";
import {
  BarraEjecucion,
  Diferencia,
} from "@/src/components/project/EjecucionPresupuesto";
import type { Avance } from "@/src/lib/presupuesto/avance";
import {
  calcularPresupuesto,
  PREFIJO_CATEGORIA,
} from "@/src/lib/presupuesto/calculo";
import { aPesos } from "@/src/lib/locales/moneda";
import type { Presupuesto } from "@/src/types/presupuesto";

interface FilaProps {
  codigo?: string;
  nombre: string;
  /** Importe en la moneda del presupuesto, tal como se muestra. */
  importe: number;
  /** Importe llevado a pesos, comparable con lo gastado. */
  presupuestado: number;
  gastado: number;
}

function Fila({ codigo, nombre, importe, presupuestado, gastado }: FilaProps) {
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
      <BarraEjecucion presupuestado={presupuestado} ejecutado={gastado} />
      {(presupuestado > 0 || gastado > 0) && (
        <div className="mt-1 flex justify-end text-[0.75rem]">
          <Diferencia presupuestado={presupuestado} ejecutado={gastado} />
        </div>
      )}
    </li>
  );
}

function Grupo({
  titulo,
  subtotal,
  presupuestado,
  ejecutado,
  children,
}: {
  titulo: string;
  subtotal: number;
  presupuestado: number;
  ejecutado: number;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-[12px] border border-rule bg-paper">
      <header className="flex items-center justify-between gap-3 border-b border-rule bg-paper-2 px-4 py-2.5">
        <h4 className="min-w-0 truncate text-[0.8125rem] font-semibold uppercase tracking-[0.04em] text-ink">
          {titulo}
        </h4>
        <span className="flex shrink-0 flex-wrap items-baseline justify-end gap-x-4 text-[0.8125rem] font-semibold">
          <span className="tabular font-mono text-ink">{dinero(subtotal)}</span>
          <span className="tabular font-mono text-ink-2">
            Ejecutado {dinero(ejecutado)}
          </span>
          <Diferencia presupuestado={presupuestado} ejecutado={ejecutado} />
        </span>
      </header>
      <ul className="divide-y divide-rule">{children}</ul>
    </section>
  );
}

export function PresupuestoResumen({
  presupuesto,
  avance,
}: {
  presupuesto: Presupuesto;
  avance?: Avance;
}) {
  const calc = useMemo(() => calcularPresupuesto(presupuesto), [presupuesto]);
  const aDop = (n: number) => aPesos(n, presupuesto.moneda);
  const avanceDe = (id: string) => ({
    gastado: avance?.porCategoria[id]?.gastado ?? 0,
  });
  const gastadoEn = (ids: string[]) =>
    ids.reduce((s, id) => s + avanceDe(id).gastado, 0);
  const idsIndirectos = presupuesto.indirectos.map(
    (i) => `${PREFIJO_CATEGORIA}ind-${i.id}`,
  );
  const sinPartida = avance?.sinPartida.gastado ?? 0;

  return (
    <div className="space-y-5">
      <TotalesPresupuesto
        directos={calc.directos}
        indirectos={calc.totalIndirectos}
      />
      {presupuesto.zonas.map((zona) => (
        <Grupo
          key={zona.id}
          titulo={zona.nombre}
          subtotal={calc.zonas[zona.id]}
          presupuestado={aDop(calc.zonas[zona.id])}
          ejecutado={gastadoEn(
            zona.partidas.map((p) => `${PREFIJO_CATEGORIA}${p.id}`),
          )}
        >
          {zona.partidas.map((p) => (
            <Fila
              key={p.id}
              codigo={p.codigo}
              nombre={p.descripcion}
              importe={calc.partidas[p.id] ?? 0}
              presupuestado={aDop(calc.partidas[p.id] ?? 0)}
              {...avanceDe(`${PREFIJO_CATEGORIA}${p.id}`)}
            />
          ))}
          {zona.partidas.length === 0 && (
            <li className="px-4 py-3 text-[0.8125rem] text-ink-3">
              Esta zona no tiene partidas.
            </li>
          )}
        </Grupo>
      ))}
      <Grupo
        titulo="Costos indirectos"
        subtotal={calc.totalIndirectos}
        presupuestado={aDop(calc.totalIndirectos)}
        ejecutado={gastadoEn(idsIndirectos)}
      >
        {presupuesto.indirectos.map((ind) => (
          <Fila
            key={ind.id}
            nombre={
              ind.base === "fijo"
                ? ind.nombre
                : `${ind.nombre} (${ind.porcentaje} %)`
            }
            importe={calc.indirectos[ind.id] ?? 0}
            presupuestado={aDop(calc.indirectos[ind.id] ?? 0)}
            {...avanceDe(`${PREFIJO_CATEGORIA}ind-${ind.id}`)}
          />
        ))}
      </Grupo>
      {sinPartida > 0 && (
        <Grupo
          titulo="Gastos sin partida"
          subtotal={0}
          presupuestado={0}
          ejecutado={sinPartida}
        >
          <li className="px-4 py-3 text-[0.8125rem] text-ink-2">
            Compras del proyecto cuyo comentario no corresponde a ninguna
            partida. Cuentan como pérdida hasta que se ligan a una.
          </li>
        </Grupo>
      )}
    </div>
  );
}
