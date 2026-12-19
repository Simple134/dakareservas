"use client";

import { Plus, Upload, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/src/components/ui/button";
import { ConfirmDialog } from "@/src/components/ui/confirm-dialog";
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
import { Diferencia } from "@/src/components/project/EjecucionPresupuesto";
import { aPesos } from "@/src/lib/locales/moneda";
import type { Avance } from "@/src/lib/presupuesto/avance";
import {
  calcularPresupuesto,
  codigosDuplicados,
  codigosRetiradosEnUso,
  nombreCategoria,
  normalizar,
  nuevoId,
  PREFIJO_CATEGORIA,
  siguienteCodigo,
} from "@/src/lib/presupuesto/calculo";
import type {
  CategoriaPresupuesto,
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
    {["Facturado", "Cobrado", "Ejecutado", "Diferencia"].map((titulo) => (
      <TableHead key={titulo} numeric className="w-36">
        {titulo}
      </TableHead>
    ))}
  </>
);

/** Facturado, cobrado y ejecutado (gastado) en pesos; la diferencia es presupuesto − ejecutado. */
const CeldasAvance = ({
  facturado,
  cobrado,
  gastado,
  presupuestado,
}: {
  facturado: number;
  cobrado: number;
  gastado: number;
  presupuestado: number;
}) => (
  <>
    {[facturado, cobrado, gastado].map((monto, i) => (
      <TableCell key={i} numeric className="text-ink-2">
        {dinero(monto)}
      </TableCell>
    ))}
    <TableCell numeric>
      <Diferencia presupuestado={presupuestado} ejecutado={gastado} />
    </TableCell>
  </>
);

interface Props {
  value: Presupuesto;
  onChange: (p: Presupuesto) => void;
  readOnly?: boolean;
  /** Facturado, cobrado y gastado por partida; sin él no se muestran esas columnas. */
  avance?: Avance;
  /** Abre el selector de archivo para anexar sus partidas a esta zona. */
  onImportarAZona?: (zonaId: string) => void;
  /** Categorías guardadas fuera del presupuesto por partidas; entran en el total del proyecto. */
  extras?: CategoriaPresupuesto[];
}

export function PresupuestoEditor({
  value,
  onChange,
  readOnly = false,
  avance,
  onImportarAZona,
  extras = [],
}: Props) {
  const calc = useMemo(() => calcularPresupuesto(value), [value]);
  const conAvance = !!avance;
  const aDop = (n: number) => aPesos(n, value.moneda);
  const [zonaElegida, setZonaElegida] = useState("");
  const [aQuitar, setAQuitar] = useState<{
    nombre: string;
    facturado: number;
    gastado: number;
    aplicar: () => void;
  } | null>(null);
  const repetidos = useMemo(() => codigosDuplicados(value), [value]);
  const retirados = useMemo(() => codigosRetiradosEnUso(value), [value]);
  const avanceDe = (id: string) => ({
    facturado: avance?.porCategoria[id]?.facturado ?? 0,
    cobrado: avance?.porCategoria[id]?.cobrado ?? 0,
    gastado: avance?.porCategoria[id]?.gastado ?? 0,
  });
  const sumaAvance = (ids: string[], presupuestado: number) =>
    ids.reduce(
      (s, id) => {
        const a = avanceDe(id);
        return {
          ...s,
          facturado: s.facturado + a.facturado,
          cobrado: s.cobrado + a.cobrado,
          gastado: s.gastado + a.gastado,
        };
      },
      {
        facturado: 0,
        cobrado: 0,
        gastado: 0,
        presupuestado: aDop(presupuestado),
      },
    );
  const presupuestoExtras = extras.reduce(
    (t, c) => t + aDop(Number(c.amount) || 0),
    0,
  );
  const gastadoExtras = sumaAvance(
    extras.map((c) => c.id),
    0,
  ).gastado;
  const presupuestoTotal = aDop(calc.total) + presupuestoExtras;
  const ejecutadoTotal = avance
    ? avance.totales.gastado + avance.sinPartida.gastado
    : 0;
  const idsPartidas = (z: ZonaPresupuesto) =>
    z.partidas.map((p) => `${PREFIJO_CATEGORIA}${p.id}`);
  const idsIndirectos = value.indirectos.map(
    (i) => `${PREFIJO_CATEGORIA}ind-${i.id}`,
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

  const partidaNueva = (): Partida => ({
    id: nuevoId("p"),
    codigo: siguienteCodigo(value),
    descripcion: "",
    cantidad: 1,
    unidad: "P.A",
    precioUnitario: 0,
  });

  const agregarPartida = (zona: ZonaPresupuesto) =>
    cambiarZona(zona.id, (z) => ({
      ...z,
      partidas: [...z.partidas, partidaNueva()],
    }));

  /** Sin zonas crea «General» y deja la partida ahí. */
  const agregarPartidaEnZona = () => {
    const destino = value.zonas.find((z) => z.id === zonaElegida);
    if (destino) return agregarPartida(destino);
    if (value.zonas.length > 0) return agregarPartida(value.zonas[0]);
    onChange({
      ...value,
      zonas: [
        { id: nuevoId("z"), nombre: "General", partidas: [partidaNueva()] },
      ],
    });
  };

  /** Sin índice agrega al final; con índice, justo después de esa zona. */
  const agregarZona = (despuesDe = value.zonas.length - 1) => {
    const zonas = [...value.zonas];
    zonas.splice(despuesDe + 1, 0, {
      id: nuevoId("z"),
      nombre: "Nueva zona",
      partidas: [],
    });
    onChange({ ...value, zonas });
  };

  const cambiarIndirecto = (id: string, cambio: Partial<CostoIndirecto>) =>
    onChange({
      ...value,
      indirectos: value.indirectos.map((i) =>
        i.id === id ? { ...i, ...cambio } : i,
      ),
    });

  /** Sin facturas enlazadas quita directo; con ellas, pide confirmar antes. */
  const confirmarQuitar = (
    nombre: string,
    ids: string[],
    aplicar: () => void,
  ) => {
    const { facturado, cobrado, gastado } = sumaAvance(ids, 0);
    if (facturado + cobrado + gastado > 0)
      setAQuitar({ nombre, facturado, gastado, aplicar });
    else aplicar();
  };

  /** Códigos que no deben reutilizarse: los de partidas con facturas, o todos si no hay datos de avance. */
  const conRetirados = (partidas: Partida[]): Partial<Presupuesto> => {
    const nuevos = partidas
      .filter((p) => {
        if (!avance) return true;
        const a = avanceDe(`${PREFIJO_CATEGORIA}${p.id}`);
        return a.facturado + a.cobrado + a.gastado > 0;
      })
      .map((p) => p.codigo.trim())
      .filter(Boolean);
    if (nuevos.length === 0) return {};
    const lista = [...(value.codigosRetirados ?? [])];
    for (const c of nuevos)
      if (!lista.some((x) => normalizar(x) === normalizar(c))) lista.push(c);
    return { codigosRetirados: lista };
  };

  const quitarPartida = (zona: ZonaPresupuesto, p: Partida) =>
    confirmarQuitar(nombreCategoria(p), [`${PREFIJO_CATEGORIA}${p.id}`], () =>
      onChange({
        ...value,
        ...conRetirados([p]),
        zonas: value.zonas.map((z) =>
          z.id === zona.id
            ? { ...z, partidas: z.partidas.filter((x) => x.id !== p.id) }
            : z,
        ),
      }),
    );

  const quitarZona = (zona: ZonaPresupuesto) =>
    confirmarQuitar(`la zona ${zona.nombre}`, idsPartidas(zona), () =>
      onChange({
        ...value,
        ...conRetirados(zona.partidas),
        zonas: value.zonas.filter((z) => z.id !== zona.id),
      }),
    );

  const quitarIndirecto = (ind: CostoIndirecto) =>
    confirmarQuitar(ind.nombre, [`${PREFIJO_CATEGORIA}ind-${ind.id}`], () =>
      onChange({
        ...value,
        indirectos: value.indirectos
          .filter((i) => i.id !== ind.id)
          .map((i) => (i.base === ind.id ? { ...i, base: "directos" } : i)),
      }),
    );

  const columnas = 6 + (conAvance ? 4 : 0) + (readOnly ? 0 : 1);

  return (
    <div className="space-y-5">
      {/* El total general vive en el KPI de presupuesto del proyecto. */}
      {avance &&
        (avance.sinPartida.facturado > 0 || avance.sinPartida.gastado > 0) && (
          <p className="rounded-[8px] bg-warning-soft px-4 py-2.5 text-[0.8125rem] text-ink">
            {dinero(avance.sinPartida.facturado)} facturados y{" "}
            {dinero(avance.sinPartida.gastado)} gastados en este proyecto no
            están ligados a ninguna partida.
          </p>
        )}
      <TotalesPresupuesto
        directos={calc.directos}
        indirectos={calc.totalIndirectos}
      />
      {value.zonas.map((zona, indiceZona) => (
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
                onClick={() => quitarZona(zona)}
              />
            )}
          </header>
          <Table className={conAvance ? "min-w-[1340px]" : "min-w-[860px]"}>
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
                          state={
                            repetidos.has(normalizar(p.codigo)) ||
                            retirados.has(normalizar(p.codigo))
                              ? "error"
                              : "idle"
                          }
                          aria-describedby={`codigo-error-${p.id}`}
                          onChange={(e) =>
                            cambiarPartida(zona, p.id, {
                              codigo: e.target.value,
                            })
                          }
                        />
                        <p
                          id={`codigo-error-${p.id}`}
                          className="mt-1 text-[0.75rem] text-danger empty:hidden"
                        >
                          {repetidos.has(normalizar(p.codigo))
                            ? "Código repetido"
                            : retirados.has(normalizar(p.codigo))
                              ? "Lo usó una partida borrada con facturas"
                              : null}
                        </p>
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
                  {conAvance && (
                    <CeldasAvance
                      {...avanceDe(`${PREFIJO_CATEGORIA}${p.id}`)}
                      presupuestado={aDop(calc.partidas[p.id] ?? 0)}
                    />
                  )}
                  {!readOnly && (
                    <TableCell>
                      <BotonQuitar
                        etiqueta={`Quitar ${p.codigo}`}
                        onClick={() => quitarPartida(zona, p)}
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
                    {...sumaAvance(idsPartidas(zona), calc.zonas[zona.id])}
                  />
                )}
                {!readOnly && <TableCell />}
              </TableRow>
            </TableBody>
          </Table>
          {!readOnly && (
            <div className="flex flex-wrap gap-2 px-4 py-3">
              <Button
                variant="outline"
                size="sm"
                onClick={() => agregarPartida(zona)}
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                Agregar partida
              </Button>
              {onImportarAZona && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onImportarAZona(zona.id)}
                >
                  <Upload className="h-3.5 w-3.5" strokeWidth={2} />
                  Importar partidas a esta zona
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => agregarZona(indiceZona)}
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                Agregar zona
              </Button>
            </div>
          )}
        </section>
      ))}

      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => agregarZona()}>
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            Agregar zona
          </Button>
          {value.zonas.length > 1 && (
            <NativeSelect
              value={zonaElegida || value.zonas[0].id}
              aria-label="Zona de la nueva partida"
              className="w-56"
              onChange={(e) => setZonaElegida(e.target.value)}
            >
              {value.zonas.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.nombre}
                </option>
              ))}
            </NativeSelect>
          )}
          <Button variant="outline" size="sm" onClick={agregarPartidaEnZona}>
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            Agregar partida
          </Button>
        </div>
      )}

      <section className="overflow-hidden rounded-[12px] border border-rule bg-paper">
        <header className="border-b border-rule bg-paper-2 px-4 py-2.5">
          <h4 className="text-[0.8125rem] font-semibold uppercase tracking-[0.04em] text-ink">
            Costos indirectos
          </h4>
        </header>
        <Table className={conAvance ? "min-w-[1120px]" : "min-w-[640px]"}>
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
                ind.base === "fijo"
                  ? "Monto fijo"
                  : ind.base === "directos"
                    ? "Gastos directos"
                    : (value.indirectos.find((i) => i.id === ind.base)
                        ?.nombre ?? "Gastos directos");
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
                      ind.base === "fijo" ? (
                        dinero(ind.montoFijo ?? 0)
                      ) : (
                        `${ind.porcentaje} %`
                      )
                    ) : ind.base === "fijo" ? (
                      <NumeroInput
                        valor={ind.montoFijo ?? 0}
                        aria-label="Monto fijo"
                        onValor={(n) =>
                          cambiarIndirecto(ind.id, { montoFijo: n })
                        }
                      />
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
                          cambiarIndirecto(
                            ind.id,
                            e.target.value === "fijo"
                              ? {
                                  base: "fijo",
                                  montoFijo: calc.indirectos[ind.id] ?? 0,
                                }
                              : { base: e.target.value },
                          )
                        }
                      >
                        <option value="directos">Gastos directos</option>
                        <option value="fijo">Monto fijo (no depende)</option>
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
                    <CeldasAvance
                      {...avanceDe(`${PREFIJO_CATEGORIA}ind-${ind.id}`)}
                      presupuestado={aDop(calc.indirectos[ind.id] ?? 0)}
                    />
                  )}
                  {!readOnly && (
                    <TableCell>
                      <BotonQuitar
                        etiqueta={`Quitar ${ind.nombre}`}
                        onClick={() => quitarIndirecto(ind)}
                      />
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
            {conAvance && (
              <TableRow className="bg-paper-2 font-semibold hover:bg-paper-2">
                <TableCell colSpan={3}>Subtotal costos indirectos</TableCell>
                <TableCell numeric>{dinero(calc.totalIndirectos)}</TableCell>
                <CeldasAvance
                  {...sumaAvance(idsIndirectos, calc.totalIndirectos)}
                />
                {!readOnly && <TableCell />}
              </TableRow>
            )}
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

      {avance && (
        <section className="overflow-hidden rounded-[12px] border border-rule bg-paper">
          <header className="border-b border-rule bg-paper-2 px-4 py-2.5">
            <h4 className="text-[0.8125rem] font-semibold uppercase tracking-[0.04em] text-ink">
              Total del proyecto
            </h4>
          </header>
          <Table className="min-w-[640px]">
            <TableHeader>
              <TableRow>
                <TableHead>Concepto</TableHead>
                {["Presupuestado", "Ejecutado", "Diferencia"].map((t) => (
                  <TableHead key={t} numeric className="w-40">
                    {t}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {(
                [
                  [
                    "Gastos directos",
                    calc.directos,
                    value.zonas.flatMap(idsPartidas),
                  ],
                  ["Costos indirectos", calc.totalIndirectos, idsIndirectos],
                ] as [string, number, string[]][]
              ).map(([nombre, monto, ids]) => (
                <TableRow key={nombre}>
                  <TableCell>{nombre}</TableCell>
                  <TableCell numeric>{dinero(aDop(monto))}</TableCell>
                  <TableCell numeric>
                    {dinero(sumaAvance(ids, 0).gastado)}
                  </TableCell>
                  <TableCell numeric>
                    <Diferencia
                      presupuestado={aDop(monto)}
                      ejecutado={sumaAvance(ids, 0).gastado}
                    />
                  </TableCell>
                </TableRow>
              ))}
              {extras.length > 0 && (
                <TableRow>
                  <TableCell>Otras partidas fuera del presupuesto</TableCell>
                  <TableCell numeric>{dinero(presupuestoExtras)}</TableCell>
                  <TableCell numeric>{dinero(gastadoExtras)}</TableCell>
                  <TableCell numeric>
                    <Diferencia
                      presupuestado={presupuestoExtras}
                      ejecutado={gastadoExtras}
                    />
                  </TableCell>
                </TableRow>
              )}
              <TableRow>
                <TableCell>Gastos sin partida</TableCell>
                <TableCell numeric>{dinero(0)}</TableCell>
                <TableCell numeric>
                  {dinero(avance.sinPartida.gastado)}
                </TableCell>
                <TableCell numeric>
                  <Diferencia
                    presupuestado={0}
                    ejecutado={avance.sinPartida.gastado}
                  />
                </TableCell>
              </TableRow>
              <TableRow className="bg-paper-2 font-semibold hover:bg-paper-2">
                <TableCell>Total</TableCell>
                <TableCell numeric>{dinero(presupuestoTotal)}</TableCell>
                <TableCell numeric>{dinero(ejecutadoTotal)}</TableCell>
                <TableCell numeric>
                  <Diferencia
                    presupuestado={presupuestoTotal}
                    ejecutado={ejecutadoTotal}
                  />
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </section>
      )}

      <ConfirmDialog
        open={aQuitar !== null}
        title="Quitar con facturas enlazadas"
        description={
          aQuitar ? (
            <>
              {aQuitar.nombre} tiene {dinero(aQuitar.facturado)} facturados y{" "}
              {dinero(aQuitar.gastado)} gastados. Esas líneas de factura pasarán
              a «sin partida».
            </>
          ) : null
        }
        confirmLabel="Quitar"
        onCancel={() => setAQuitar(null)}
        onConfirm={() => {
          aQuitar?.aplicar();
          setAQuitar(null);
        }}
      />
    </div>
  );
}
