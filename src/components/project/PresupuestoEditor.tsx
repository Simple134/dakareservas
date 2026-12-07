"use client";

import { Plus, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { NativeSelect } from "@/src/components/ui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/src/components/ui/table";
import type { Avance } from "@/src/lib/presupuesto/avance";
import {
  calcularPresupuesto,
  nuevoId,
  siguienteCodigo,
} from "@/src/lib/presupuesto/calculo";
import type {
  CostoIndirecto,
  Partida,
  Presupuesto,
  ZonaPresupuesto,
} from "@/src/types/presupuesto";

const moneda = new Intl.NumberFormat("es-DO", {
  style: "currency",
  currency: "DOP",
  minimumFractionDigits: 2,
});
export const dinero = (n: number) => moneda.format(n || 0);

/** Tarjetas de gastos directos e indirectos; las usan el editor y el resumen. */
export function TotalesPresupuesto({
  directos,
  indirectos,
}: {
  directos: number;
  indirectos: number;
}) {
  const tarjetas: [string, number][] = [
    ["Gastos directos", directos],
    ["Gastos indirectos", indirectos],
  ];
  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      {tarjetas.map(([etiqueta, monto]) => (
        <div
          key={etiqueta}
          className="rounded-[12px] border border-rule bg-paper px-4 py-3"
        >
          <dt className="text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-ink-3">
            {etiqueta}
          </dt>
          <dd className="tabular mt-1 font-mono text-lg font-semibold text-ink">
            {dinero(monto)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Input numérico que conserva lo escrito mientras es parcial ("0.", "1e"). */
function NumeroInput({
  valor,
  onValor,
  ...props
}: {
  valor: number;
  onValor: (n: number) => void;
} & Omit<React.ComponentProps<typeof Input>, "value" | "onChange" | "type">) {
  // null = mostrar el valor de fuera; mientras se escribe se conserva el texto parcial.
  const [escrito, setEscrito] = useState<string | null>(null);
  const texto = escrito ?? (valor ? String(valor) : "");
  return (
    <Input
      {...props}
      type="number"
      numeric
      min="0"
      step="any"
      value={texto}
      onBlur={() => setEscrito(null)}
      onChange={(e) => {
        setEscrito(e.target.value);
        onValor(parseFloat(e.target.value) || 0);
      }}
    />
  );
}

function BotonQuitar({
  etiqueta,
  onClick,
}: {
  etiqueta: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={etiqueta}
      className="rounded-[6px] p-1.5 text-ink-3 transition-colors duration-[120ms] hover:bg-danger-soft hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-gold"
    >
      <X className="h-4 w-4" strokeWidth={1.75} />
    </button>
  );
}

const CabecerasAvance = () => (
  <>
    {["Facturado", "Cobrado", "Gastado"].map((titulo) => (
      <TableHead key={titulo} numeric className="w-36">
        {titulo}
      </TableHead>
    ))}
  </>
);

const CeldasAvance = ({
  facturado,
  cobrado,
  gastado,
}: {
  facturado: number;
  cobrado: number;
  gastado: number;
}) => (
  <>
    {[facturado, cobrado, gastado].map((monto, i) => (
      <TableCell key={i} numeric className="text-ink-2">
        {dinero(monto)}
      </TableCell>
    ))}
  </>
);

interface Props {
  value: Presupuesto;
  onChange: (p: Presupuesto) => void;
  readOnly?: boolean;
  /** Facturado, cobrado y gastado por partida; sin él no se muestran esas columnas. */
  avance?: Avance;
}

export function PresupuestoEditor({
  value,
  onChange,
  readOnly = false,
  avance,
}: Props) {
  const calc = useMemo(() => calcularPresupuesto(value), [value]);
  const conAvance = !!avance;
  const avanceDe = (id: string) => ({
    facturado: avance?.porCategoria[id]?.facturado ?? 0,
    cobrado: avance?.porCategoria[id]?.cobrado ?? 0,
    gastado: avance?.porCategoria[id]?.gastado ?? 0,
  });
  const sumaAvance = (ids: string[]) =>
    ids.reduce(
      (s, id) => {
        const a = avanceDe(id);
        return {
          facturado: s.facturado + a.facturado,
          cobrado: s.cobrado + a.cobrado,
          gastado: s.gastado + a.gastado,
        };
      },
      { facturado: 0, cobrado: 0, gastado: 0 },
    );

  const cambiarZona = (
    id: string,
    cambio: (z: ZonaPresupuesto) => ZonaPresupuesto,
  ) =>
    onChange({
      ...value,
      zonas: value.zonas.map((z) => (z.id === id ? cambio(z) : z)),
    });

  const cambiarPartida = (
    zona: ZonaPresupuesto,
    id: string,
    cambio: Partial<Partida>,
  ) =>
    cambiarZona(zona.id, (z) => ({
      ...z,
      partidas: z.partidas.map((p) => (p.id === id ? { ...p, ...cambio } : p)),
    }));

  const agregarPartida = (zona: ZonaPresupuesto) =>
    cambiarZona(zona.id, (z) => ({
      ...z,
      partidas: [
        ...z.partidas,
        {
          id: nuevoId("p"),
          codigo: siguienteCodigo(value),
          descripcion: "",
          cantidad: 1,
          unidad: "P.A",
          precioUnitario: 0,
        },
      ],
    }));

  const cambiarIndirecto = (id: string, cambio: Partial<CostoIndirecto>) =>
    onChange({
      ...value,
      indirectos: value.indirectos.map((i) =>
        i.id === id ? { ...i, ...cambio } : i,
      ),
    });

  const quitarIndirecto = (id: string) =>
    onChange({
      ...value,
      indirectos: value.indirectos
        .filter((i) => i.id !== id)
        .map((i) => (i.base === id ? { ...i, base: "directos" } : i)),
    });

  const columnas = 6 + (conAvance ? 3 : 0) + (readOnly ? 0 : 1);

  return (
    <div className="space-y-5">
      {/* El total general vive en el KPI de presupuesto del proyecto. */}
      {avance && avance.sinPartida.facturado > 0 && (
        <p className="rounded-[8px] bg-warning-soft px-4 py-2.5 text-[0.8125rem] text-ink">
          {dinero(avance.sinPartida.facturado)} facturados en este proyecto no
          están ligados a ninguna partida.
        </p>
      )}
      <TotalesPresupuesto
        directos={calc.directos}
        indirectos={calc.totalIndirectos}
      />
      {value.zonas.map((zona) => (
        <section
          key={zona.id}
          className="overflow-hidden rounded-[12px] border border-rule bg-paper"
        >
          <header className="flex items-center justify-between gap-3 border-b border-rule bg-paper-2 px-4 py-2.5">
            {readOnly ? (
              <h4 className="text-[0.8125rem] font-semibold uppercase tracking-[0.04em] text-ink">
                {zona.nombre}
              </h4>
            ) : (
              <Input
                value={zona.nombre}
                aria-label="Nombre de la zona"
                className="max-w-sm font-semibold"
                onChange={(e) =>
                  cambiarZona(zona.id, (z) => ({
                    ...z,
                    nombre: e.target.value,
                  }))
                }
              />
            )}
            {!readOnly && (
              <BotonQuitar
                etiqueta={`Quitar la zona ${zona.nombre}`}
                onClick={() =>
                  onChange({
                    ...value,
                    zonas: value.zonas.filter((z) => z.id !== zona.id),
                  })
                }
              />
            )}
          </header>
          <Table className={conAvance ? "min-w-[1200px]" : "min-w-[860px]"}>
            <TableHeader>
              <TableRow>
                <TableHead className="w-24">Código</TableHead>
                <TableHead>Partida</TableHead>
                <TableHead numeric className="w-28">
                  Cantidad
                </TableHead>
                <TableHead className="w-24">Unidad</TableHead>
                <TableHead numeric className="w-36">
                  Precio unitario
                </TableHead>
                <TableHead numeric className="w-36">
                  Importe
                </TableHead>
                {conAvance && <CabecerasAvance />}
                {!readOnly && <TableHead className="w-12" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {zona.partidas.map((p) => (
                <TableRow key={p.id}>
                  {readOnly ? (
                    <>
                      <TableCell className="font-mono text-ink-2">
                        {p.codigo}
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {p.descripcion}
                      </TableCell>
                      <TableCell numeric>{p.cantidad}</TableCell>
                      <TableCell>{p.unidad}</TableCell>
                      <TableCell numeric>{dinero(p.precioUnitario)}</TableCell>
                    </>
                  ) : (
                    <>
                      <TableCell>
                        <Input
                          value={p.codigo}
                          aria-label="Código"
                          onChange={(e) =>
                            cambiarPartida(zona, p.id, {
                              codigo: e.target.value,
                            })
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          value={p.descripcion}
                          aria-label="Descripción de la partida"
                          onChange={(e) =>
                            cambiarPartida(zona, p.id, {
                              descripcion: e.target.value,
                            })
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <NumeroInput
                          valor={p.cantidad}
                          aria-label="Cantidad"
                          onValor={(n) =>
                            cambiarPartida(zona, p.id, {
                              cantidad: n,
                              importeFijo: undefined,
                            })
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          value={p.unidad}
                          aria-label="Unidad"
                          onChange={(e) =>
                            cambiarPartida(zona, p.id, {
                              unidad: e.target.value,
                            })
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <NumeroInput
                          valor={p.precioUnitario}
                          aria-label="Precio unitario"
                          onValor={(n) =>
                            cambiarPartida(zona, p.id, {
                              precioUnitario: n,
                              importeFijo: undefined,
                            })
                          }
                        />
                      </TableCell>
                    </>
                  )}
                  <TableCell numeric className="font-medium">
                    {p.importeFijo !== undefined && (
                      <span
                        title="Importe tomado del archivo"
                        aria-label="Importe tomado del archivo"
                        className="mr-1 text-ink-3"
                      >
                        *
                      </span>
                    )}
                    {dinero(calc.partidas[p.id])}
                  </TableCell>
                  {conAvance && <CeldasAvance {...avanceDe(`pres-${p.id}`)} />}
                  {!readOnly && (
                    <TableCell>
                      <BotonQuitar
                        etiqueta={`Quitar ${p.codigo}`}
                        onClick={() =>
                          cambiarZona(zona.id, (z) => ({
                            ...z,
                            partidas: z.partidas.filter((x) => x.id !== p.id),
                          }))
                        }
                      />
                    </TableCell>
                  )}
                </TableRow>
              ))}
              {zona.partidas.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={columnas}
                    className="text-center text-ink-3"
                  >
                    Esta zona no tiene partidas.
                  </TableCell>
                </TableRow>
              )}
              <TableRow className="bg-paper-2 font-semibold hover:bg-paper-2">
                <TableCell colSpan={5}>Subtotal {zona.nombre}</TableCell>
                <TableCell numeric>{dinero(calc.zonas[zona.id])}</TableCell>
                {conAvance && (
                  <CeldasAvance
                    {...sumaAvance(zona.partidas.map((p) => `pres-${p.id}`))}
                  />
                )}
                {!readOnly && <TableCell />}
              </TableRow>
            </TableBody>
          </Table>
          {!readOnly && (
            <div className="px-4 py-3">
              <Button
                variant="outline"
                size="sm"
                onClick={() => agregarPartida(zona)}
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                Agregar partida
              </Button>
            </div>
          )}
        </section>
      ))}

      {!readOnly && (
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            onChange({
              ...value,
              zonas: [
                ...value.zonas,
                { id: nuevoId("z"), nombre: "Nueva zona", partidas: [] },
              ],
            })
          }
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          Agregar zona
        </Button>
      )}

      <section className="overflow-hidden rounded-[12px] border border-rule bg-paper">
        <header className="border-b border-rule bg-paper-2 px-4 py-2.5">
          <h4 className="text-[0.8125rem] font-semibold uppercase tracking-[0.04em] text-ink">
            Costos indirectos
          </h4>
        </header>
        <Table className={conAvance ? "min-w-[980px]" : "min-w-[640px]"}>
          <TableHeader>
            <TableRow>
              <TableHead>Concepto</TableHead>
              <TableHead numeric className="w-28">
                %
              </TableHead>
              <TableHead className="w-56">Base</TableHead>
              <TableHead numeric className="w-36">
                Importe
              </TableHead>
              {conAvance && <CabecerasAvance />}
              {!readOnly && <TableHead className="w-12" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {value.indirectos.map((ind, idx) => {
              const anteriores = value.indirectos.slice(0, idx);
              const nombreBase =
                ind.base === "directos"
                  ? "Gastos directos"
                  : (value.indirectos.find((i) => i.id === ind.base)?.nombre ??
                    "Gastos directos");
              return (
                <TableRow key={ind.id}>
                  <TableCell>
                    {readOnly ? (
                      ind.nombre
                    ) : (
                      <Input
                        value={ind.nombre}
                        aria-label="Concepto"
                        onChange={(e) =>
                          cambiarIndirecto(ind.id, { nombre: e.target.value })
                        }
                      />
                    )}
                  </TableCell>
                  <TableCell numeric>
                    {readOnly ? (
                      `${ind.porcentaje} %`
                    ) : (
                      <NumeroInput
                        valor={ind.porcentaje}
                        aria-label="Porcentaje"
                        onValor={(n) =>
                          cambiarIndirecto(ind.id, { porcentaje: n })
                        }
                      />
                    )}
                  </TableCell>
                  <TableCell>
                    {readOnly ? (
                      nombreBase
                    ) : (
                      <NativeSelect
                        value={ind.base}
                        aria-label="Base de cálculo"
                        onChange={(e) =>
                          cambiarIndirecto(ind.id, { base: e.target.value })
                        }
                      >
                        <option value="directos">Gastos directos</option>
                        {anteriores.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.nombre}
                          </option>
                        ))}
                      </NativeSelect>
                    )}
                  </TableCell>
                  <TableCell numeric className="font-medium">
                    {dinero(calc.indirectos[ind.id])}
                  </TableCell>
                  {conAvance && (
                    <CeldasAvance {...avanceDe(`pres-ind-${ind.id}`)} />
                  )}
                  {!readOnly && (
                    <TableCell>
                      <BotonQuitar
                        etiqueta={`Quitar ${ind.nombre}`}
                        onClick={() => quitarIndirecto(ind.id)}
                      />
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        {!readOnly && (
          <div className="px-4 py-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                onChange({
                  ...value,
                  indirectos: [
                    ...value.indirectos,
                    {
                      id: nuevoId("i"),
                      nombre: "Nuevo costo",
                      porcentaje: 0,
                      base: "directos",
                    },
                  ],
                })
              }
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              Agregar costo indirecto
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
