import type {
  EstadoFactibilidad,
  ProyectoFactibilidad,
  RespuestaFactibilidad,
} from "@/src/lib/factibilidad/calculo";
import { count, percent } from "@/src/lib/format";
import { cn } from "@/src/lib/utils";

export const ESTADO_FACTIBILIDAD: Record<
  EstadoFactibilidad,
  { texto: string; clase: string }
> = {
  viable: { texto: "Viable", clase: "text-success" },
  ajustado: { texto: "Ajustado", clase: "text-ink" },
  riesgo: { texto: "En riesgo", clase: "text-danger" },
  "sin-datos": { texto: "Sin datos", clase: "text-ink-3" },
};

/** Fracción a porcentaje con 1 decimal; sin dato muestra "—" y el motivo en el title. */
export function Porcentaje({
  valor,
  motivo,
}: {
  valor: number | null;
  motivo: string;
}) {
  if (valor === null)
    return (
      <span title={motivo} aria-label={`Sin dato: ${motivo}`}>
        —
      </span>
    );
  return <>{percent(valor * 100)}</>;
}

function Cifra({
  etiqueta,
  children,
  grande,
  tono,
}: {
  etiqueta: string;
  children: React.ReactNode;
  grande?: boolean;
  tono?: "danger" | "success";
}) {
  return (
    <div className="min-w-0">
      <dt className="eyebrow">{etiqueta}</dt>
      <dd
        className={cn(
          "tabular mt-1 font-display font-semibold tracking-[-0.02em] text-ink [overflow-wrap:anywhere]",
          grande ? "text-[1.75rem]" : "text-[1.125rem]",
          tono === "danger" && "text-danger",
          tono === "success" && "text-success",
        )}
      >
        {children}
      </dd>
    </div>
  );
}

function Barra({
  etiqueta,
  valor,
  detalle,
  peligro,
  marca,
}: {
  etiqueta: string;
  valor: number | null;
  detalle: string;
  peligro?: boolean;
  /** Fracción 0 a 1 donde se dibuja una marca (punto de equilibrio). */
  marca?: number | null;
}) {
  const pct = valor === null ? 0 : valor * 100;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-[0.8125rem]">
        <span className="text-ink-2">{etiqueta}</span>
        <span className="tabular text-ink">
          <Porcentaje valor={valor} motivo={detalle} />
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={etiqueta}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={valor === null ? undefined : Math.round(pct)}
        aria-valuetext={valor === null ? "Sin dato" : percent(pct)}
        className="relative mt-1.5 h-2 rounded-full bg-paper-3"
      >
        <div
          className={cn(
            "h-full rounded-full",
            peligro ? "bg-danger" : "bg-ink",
          )}
          style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
        />
        {marca != null && marca >= 0 && (
          <span
            aria-hidden
            title={`Punto de equilibrio ${percent(marca * 100)}`}
            className="absolute -top-1 h-4 w-0.5 bg-[#A9780F]"
            style={{ left: `${Math.min(100, marca * 100)}%` }}
          />
        )}
      </div>
      <p className="mt-1 text-[0.75rem] text-ink-3">{detalle}</p>
    </div>
  );
}

const etiquetaTasa = (t: RespuestaFactibilidad["tasa"]): string => {
  if (t.fuente === "fija") return `tasa fija RD$${t.venta.toFixed(2)}`;
  const dia = new Date(`${t.fecha}T12:00:00`)
    .toLocaleDateString("es-DO", { day: "numeric", month: "short" })
    .replace(".", "");
  return `US$1 = RD$${t.venta.toFixed(2)} (Banco Central, ${dia})`;
};

export function FactibilidadDetalle({
  proyecto,
  formatear,
  tasa,
}: {
  proyecto: ProyectoFactibilidad;
  formatear: (dop: number) => string;
  tasa?: RespuestaFactibilidad["tasa"];
}) {
  const { entrada: e, resultado: r } = proyecto;
  const estado = ESTADO_FACTIBILIDAD[r.estado];
  const dinero = (v: number | null, motivo: string) =>
    v === null ? <span title={motivo}>—</span> : formatear(v);
  const sinPresupuesto = "Sin presupuesto cargado";
  const sinIngreso = "Sin ingreso proyectado";
  const inv = e.inventario;
  const obra = e.modelo === "obra";
  const costo = obra ? e.gastado : e.costoPresupuestado;

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h3 className="font-display text-[1.125rem] font-semibold text-ink [overflow-wrap:anywhere]">
            {proyecto.nombre}
          </h3>
          <span className={cn("text-[0.8125rem] font-semibold", estado.clase)}>
            {estado.texto}
          </span>
        </div>
        {r.motivos.length > 0 && (
          <ul className="space-y-0.5 text-[0.8125rem] text-ink-2">
            {r.motivos.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        )}
      </header>

      <section aria-labelledby="fact-proyectado" className="space-y-3">
        <h4 id="fact-proyectado" className="eyebrow">
          Proyectado
        </h4>
        <dl className="grid gap-x-6 gap-y-4 rounded-[12px] border border-rule bg-paper p-4 sm:grid-cols-3">
          <div className="sm:col-span-3">
            <Cifra
              etiqueta="Ganancia proyectada"
              grande
              tono={
                r.gananciaProyectada === null
                  ? undefined
                  : r.gananciaProyectada < 0
                    ? "danger"
                    : "success"
              }
            >
              {dinero(r.gananciaProyectada, sinPresupuesto)}
            </Cifra>
          </div>
          <Cifra
            etiqueta={obra ? "Ingreso del contrato" : "Ingreso proyectado"}
          >
            {formatear(e.ingresoProyectado)}
          </Cifra>
          <Cifra
            etiqueta={
              obra ? "Costo (gastado a la fecha)" : "Costo presupuestado"
            }
          >
            {dinero(costo, sinPresupuesto)}
          </Cifra>
          <Cifra etiqueta="Margen">
            <Porcentaje
              valor={r.margenProyectado}
              motivo={costo === null ? sinPresupuesto : sinIngreso}
            />
          </Cifra>
          <Cifra etiqueta="ROI">
            <Porcentaje
              valor={r.roiProyectado}
              motivo={obra ? "Sin gastos registrados" : sinPresupuesto}
            />
          </Cifra>
          {!obra && (
            <Cifra etiqueta="Punto de equilibrio">
              <Porcentaje
                valor={r.puntoEquilibrio}
                motivo={costo === null ? sinPresupuesto : sinIngreso}
              />
            </Cifra>
          )}
        </dl>
      </section>

      <section aria-labelledby="fact-real" className="space-y-3">
        <h4 id="fact-real" className="eyebrow">
          Real a la fecha
        </h4>
        <dl className="grid gap-x-6 gap-y-4 rounded-[12px] border border-rule bg-paper p-4 sm:grid-cols-3">
          <Cifra etiqueta="Vendido">{formatear(e.vendido)}</Cifra>
          <Cifra etiqueta="Cobrado">{formatear(e.cobrado)}</Cifra>
          <Cifra etiqueta="Gastado">{formatear(e.gastado)}</Cifra>
          <Cifra
            etiqueta="Flujo de caja"
            tono={r.flujoCaja < 0 ? "danger" : undefined}
          >
            {formatear(r.flujoCaja)}
          </Cifra>
          {!obra && (
            <Cifra etiqueta="Costo restante">
              {dinero(r.costoRestante, sinPresupuesto)}
            </Cifra>
          )}
          <Cifra
            etiqueta="Ganancia estimada al cierre"
            tono={
              r.gananciaEstimadaCierre !== null && r.gananciaEstimadaCierre < 0
                ? "danger"
                : undefined
            }
          >
            {dinero(r.gananciaEstimadaCierre, sinPresupuesto)}
          </Cifra>
          {e.fuenteIngreso === "locales" && e.facturadoNeto > 0 && (
            <Cifra etiqueta="Otras ventas facturadas">
              {formatear(e.facturadoNeto)}
            </Cifra>
          )}
        </dl>
      </section>

      <section aria-labelledby="fact-avance" className="space-y-4">
        <h4 id="fact-avance" className="eyebrow">
          Avance
        </h4>
        <div className="space-y-4 rounded-[12px] border border-rule bg-paper p-4">
          {obra ? (
            <Barra
              etiqueta="Facturado del contrato"
              valor={r.avanceFacturacion}
              detalle={
                r.avanceFacturacion === null
                  ? sinIngreso
                  : `${formatear(e.facturadoNeto)} de ${formatear(e.ingresoProyectado)}`
              }
            />
          ) : (
            <Barra
              etiqueta="Ventas"
              valor={r.avanceVentas}
              marca={r.puntoEquilibrio}
              detalle={
                r.avanceVentas === null
                  ? sinIngreso
                  : `${formatear(e.vendido)} de ${formatear(e.ingresoProyectado)}. La marca dorada es el punto de equilibrio.`
              }
            />
          )}
          <Barra
            etiqueta={
              obra
                ? "Cobrado de lo facturado"
                : "Cobrado de lo vendido y reservado"
            }
            valor={r.avanceCobro}
            detalle={
              r.avanceCobro === null
                ? "Todavía no hay ventas"
                : `${formatear(e.cobrado)} cobrados`
            }
          />
          {!obra && (
            <Barra
              etiqueta="Ejecución del presupuesto"
              valor={r.ejecucionPresupuesto}
              peligro={(r.ejecucionPresupuesto ?? 0) > 1}
              detalle={
                r.ejecucionPresupuesto === null
                  ? sinPresupuesto
                  : `${formatear(e.gastado)} de ${formatear(e.costoPresupuestado ?? 0)}`
              }
            />
          )}
        </div>
      </section>

      {inv && (
        <section aria-labelledby="fact-inventario" className="space-y-3">
          <h4 id="fact-inventario" className="eyebrow">
            Inventario de locales
          </h4>
          <div className="overflow-hidden rounded-[12px] border border-rule bg-paper">
            <div className="table-scroll">
              <table className="w-full text-[0.8125rem]">
                <thead className="bg-paper-2 text-left">
                  <tr>
                    <th className="eyebrow px-4 py-2">Estado</th>
                    <th className="eyebrow px-4 py-2 text-right">Locales</th>
                    <th className="eyebrow px-4 py-2 text-right">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ["Vendidos", inv.vendidos, inv.valorVendido],
                      ["Reservados", inv.reservados, inv.valorReservado],
                      ["Disponibles", inv.disponibles, inv.valorDisponible],
                    ] as const
                  ).map(([nombre, n, valor]) => (
                    <tr key={nombre} className="border-b border-rule">
                      <td className="px-4 py-2">{nombre}</td>
                      <td className="tabular px-4 py-2 text-right">
                        {count(n)}
                      </td>
                      <td className="tabular px-4 py-2 text-right whitespace-nowrap">
                        {formatear(valor)}
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td className="px-4 py-2">
                      Bloqueados (fuera del ingreso)
                    </td>
                    <td className="tabular px-4 py-2 text-right">
                      {count(inv.bloqueados)}
                    </td>
                    <td className="px-4 py-2 text-right text-ink-3">
                      <span title="No se valoran">—</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      <section
        aria-labelledby="fact-calculo"
        className="space-y-1.5 text-[0.75rem] text-ink-3"
      >
        <h4 id="fact-calculo" className="eyebrow">
          Cómo se calcula
        </h4>
        <ul className="list-disc space-y-1 pl-4">
          <li>
            {e.fuenteIngreso === "locales"
              ? "Ingreso proyectado: valor de todos los locales del proyecto, menos los bloqueados."
              : e.fuenteIngreso === "presupuesto"
                ? "Ingreso del contrato: el presupuesto del proyecto es el precio al cliente."
                : e.fuenteIngreso === "facturas"
                  ? "Ingreso proyectado: ventas facturadas vigentes, netas de ITBIS."
                  : "Ingreso proyectado: el proyecto no tiene presupuesto, locales ni ventas facturadas."}
          </li>
          {obra ? (
            <li>
              Costo: lo gastado a la fecha en facturas de compra vigentes, netas
              de ITBIS. ROI: ganancia / gastado.
            </li>
          ) : (
            <>
              <li>
                Costo presupuestado: presupuesto del proyecto (partidas y costos
                indirectos, más extras).
              </li>
              <li>Gastado: facturas de compra vigentes, netas de ITBIS.</li>
              <li>
                Punto de equilibrio: parte del ingreso que hay que vender para
                cubrir el costo.
              </li>
            </>
          )}
          <li>
            Cobrado: pagos de locales (incluidas señas de reservados) más lo
            cobrado en facturas de venta vigentes, neto de ITBIS.
          </li>
          <li>Margen: ganancia / ingreso.</li>
          {tasa && <li>Tasa usada: {etiquetaTasa(tasa)}.</li>}
        </ul>
      </section>
    </div>
  );
}
