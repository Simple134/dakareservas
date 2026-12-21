"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { InvoiceItem } from "@/src/types/erp";
import { KPICard } from "@/src/components/dashboard/KPICard";
import { Button } from "@/src/components/ui/button";
import { ConfirmDialog } from "@/src/components/ui/confirm-dialog";
import { fetchAdmin } from "@/src/lib/locales/fetchAdmin";
import { EditInvoiceDialog } from "@/src/components/dashboard/EditInvoiceDialog";
import { SearchInput } from "@/src/components/ui/search-input";
import { NotaIndicador } from "@/src/components/ui/nota-indicador";
import { NativeSelect } from "@/src/components/ui/native-select";
import { Pagination } from "@/src/components/ui/pagination";
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/src/components/ui/table";
import { partidaSecundaria } from "@/src/lib/facturas/descripcion";
import { money, moneyIn, percent } from "@/src/lib/format";
import { TASA_USD_DOP, type Moneda } from "@/src/lib/locales/receivables";
import { cn } from "@/src/lib/utils";

/* Hallmark · design-system: design.md
 *
 * `CuentasPorCobrarModule` y `CuentasPorPagarModule` eran el mismo archivo dos
 * veces: 457 y 451 líneas cuyo `diff` completo eran cinco etiquetas, dos
 * iconos, `isSell` y el generador de PDF. Cualquier arreglo había que hacerlo
 * dos veces, y ya habían divergido —el de pagar ordenaba por `item.date` y el
 * de cobrar por `row.fecha`, que es una fecha ya formateada como texto y por
 * tanto se ordenaba mal—.
 *
 * Aquí queda una sola implementación; los dos módulos son ahora la
 * configuración de sus etiquetas.
 */

export interface CuentaRow {
  id: string;
  /** ISO. `null` en un local vendido sin reserva registrada. */
  fecha: string | null;
  descripcion: string;
  /** Segunda línea de la descripción: el cliente de un local o la partida de una factura. */
  detalle?: string;
  /** Moneda de la factura o del local. */
  moneda?: Moneda;
  /** Pesos por US$1 de una factura en dólares (`metadata.exchangeRate`). */
  tasa?: number;
  /** Presente solo en las filas que son un local vendido. */
  localId?: number;
  itbis: number;
  isrRetenido: number;
  montoTotal: number;
  montoAplicado: number;
  /** Lo aplicado ya en pesos, pago por pago; solo lo traen los locales. */
  aplicadoDOP?: number;
  balancePendiente: number;
  /** La factura original, para editarla; los locales no la traen. */
  factura?: InvoiceItem;
  /** Solo los locales con cuenta lo traen; viene de `CuentaLocal.atraso`. */
  estadoPlan?: "alDia" | "atraso" | "sinPlan" | "noCalculable";
  diasAtraso?: number;
  montoAtrasado?: number;
  /** Por qué el atraso no se puede calcular (`estadoPlan === "noCalculable"`). */
  motivoNoCalculable?: string;
  /** Advertencias que matizan el estado: pagos sin fecha, pagos previos al plan. */
  avisosPlan?: string[];
  /** Cuota de este mes sin pagar: «RD$99,330 vence 25/12/2026». */
  pendienteMes?: string;
}

export type FiltroPlan =
  "todos" | "atraso" | "pendiente" | "sinPlan" | "noCalculable";

export interface CuentaTotals {
  montoTotal: number;
  isrRetenido: number;
  montoAplicado: number;
  balancePendiente: number;
}

const ITEMS_PER_PAGE = 10;

function mapRow(item: InvoiceItem): CuentaRow {
  const comment = item.elements?.[0]?.comment;
  return {
    id: String(item.id),
    // Se guarda el ISO aparte para poder ordenar: la versión anterior ordenaba
    // por la fecha ya formateada («2/8/2026»), que como texto no ordena.
    fecha: item.date,
    moneda: item.currency === "USD" ? "USD" : "DOP",
    tasa: Number(item.metadata?.exchangeRate) > 0 ? Number(item.metadata?.exchangeRate) : undefined,
    descripcion: item.description || comment || "Sin descripción",
    detalle: partidaSecundaria(item.description, comment),
    itbis: item.taxes || 0,
    isrRetenido: item.isrTaxRetention || 0,
    montoTotal: item.amount,
    montoAplicado: item.payments?.reduce((sum, p) => sum + p.amount, 0) ?? 0,
    balancePendiente: item.dueToPay || 0,
    factura: item,
  };
}

const fechaCorta = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("es-DO", {
        day: "2-digit",
        month: "numeric",
        year: "numeric",
      })
    : "—";

const tiempo = (iso: string | null) => (iso ? new Date(iso).getTime() : 0);

const monedaDe = (r: CuentaRow): Moneda => r.moneda ?? "DOP";

// Los KPI y el PDF van en pesos; la tabla conserva la moneda de cada fila.
const enPesos = (monto: number, moneda: Moneda, tasa?: number) =>
  moneda === "USD" ? monto * (tasa ?? TASA_USD_DOP) : monto;

const CAMPOS = [
  "itbis",
  "isrRetenido",
  "montoTotal",
  "montoAplicado",
  "balancePendiente",
] as const;

type Sumas = Record<(typeof CAMPOS)[number], number>;

const sumar = (filas: CuentaRow[], convertir: boolean): Sumas => {
  const t: Sumas = {
    itbis: 0,
    isrRetenido: 0,
    montoTotal: 0,
    montoAplicado: 0,
    balancePendiente: 0,
  };
  for (const r of filas)
    for (const c of CAMPOS)
      t[c] +=
        convertir && c === "montoAplicado" && typeof r.aplicadoDOP === "number"
          ? r.aplicadoDOP
          : convertir
            ? enPesos(r[c], monedaDe(r), r.tasa)
            : r[c];
  return t;
};

export interface CuentaCorrienteModuleProps {
  projectId: string | number;
  projectName?: string;
  /** true = ventas (por cobrar) · false = compras (por pagar). */
  isSell: boolean;
  labels: {
    /** «Total facturado» / «Total en compras» */
    total: string;
    /** «Cobrado» / «Pagado» */
    aplicado: string;
    /** «Pendiente por cobrar» / «Pendiente por pagar» */
    pendiente: string;
    /** Texto cuando no hay ninguna fila. */
    vacio: string;
    /** Título de la tabla. */
    tabla: string;
  };
  onDownloadPDF: (datos: {
    projectName: string;
    /** `fecha` llega ya formateada para imprimirse. */
    rows: (Omit<CuentaRow, "fecha"> & { fecha: string })[];
    totals: CuentaTotals;
  }) => Promise<void>;
  /** Filas que no salen de `pendingRecord`: los locales vendidos. */
  extraRows?: CuentaRow[];
  extraEstado?: "cargando" | "listo" | "error";
  onRetryExtra?: () => void;
  onVerLocal?: (localId: number) => void;
  /** Para las partidas del diálogo de edición. */
  budgetCategories?: {
    id: string;
    name: string;
    amount: number;
    percentage: number;
  }[];
  /** Se llama tras guardar una factura, para que la página refresque sus KPI. */
  onChanged?: () => void;
  /** Filtro por estado del plan; sin él, el módulo lo guarda solo. */
  filtroPlan?: FiltroPlan;
  onFiltroPlanChange?: (f: FiltroPlan) => void;
}

export function CuentaCorrienteModule({
  projectId,
  projectName = "Proyecto",
  isSell,
  labels,
  onDownloadPDF,
  extraRows,
  extraEstado = "listo",
  onRetryExtra,
  onVerLocal,
  budgetCategories,
  onChanged,
  filtroPlan,
  onFiltroPlanChange,
}: CuentaCorrienteModuleProps) {
  const [facturas, setFacturas] = useState<CuentaRow[]>([]);
  const [cargandoFacturas, setCargandoFacturas] = useState(true);
  const [isDownloading, setIsDownloading] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState("");
  const [filtroInterno, setFiltroInterno] = useState<FiltroPlan>("todos");
  const filtro = filtroPlan ?? filtroInterno;
  const cambiarFiltro = (f: FiltroPlan) => {
    (onFiltroPlanChange ?? setFiltroInterno)(f);
    setCurrentPage(1);
  };
  const [recarga, setRecarga] = useState(0);
  const [editando, setEditando] = useState<InvoiceItem | null>(null);
  const [abriendoId, setAbriendoId] = useState<string | null>(null);

  // La lista trae las líneas, pero sin `comment` (la partida) no sirven para
  // editar: en ese caso se pide el detalle, como hace Facturación.
  const editar = useCallback(async (row: CuentaRow) => {
    if (!row.factura) return;
    setAbriendoId(row.id);
    try {
      let factura = row.factura;
      if (
        !factura.elements?.length ||
        factura.elements[0].comment === undefined
      ) {
        const res = await fetch(`/api/erp/pendingRecord/${factura.id}`);
        if (res.ok) factura = await res.json();
      }
      setEditando(factura);
    } catch (error) {
      console.error("Error al abrir la factura:", error);
    } finally {
      setAbriendoId(null);
    }
  }, []);

  const [aEliminar, setAEliminar] = useState<CuentaRow | null>(null);
  const [eliminando, setEliminando] = useState(false);

  const confirmarEliminar = async () => {
    if (!aEliminar?.factura) return;
    setEliminando(true);
    try {
      const res = await fetchAdmin(
        `/api/erp/pendingRecord/${aEliminar.factura.id}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "No se pudo eliminar la factura.");
      }
      setAEliminar(null);
      alActualizar();
    } catch (error) {
      console.error("Error al eliminar la factura:", error);
      alert(
        error instanceof Error
          ? error.message
          : "No se pudo eliminar la factura. Intenta de nuevo.",
      );
    } finally {
      setEliminando(false);
    }
  };

  const alActualizar = () => {
    setRecarga((n) => n + 1);
    onChanged?.();
  };

  useEffect(() => {
    const controller = new AbortController();

    (async () => {
      setCargandoFacturas(true);
      try {
        const params = new URLSearchParams({
          divisionId: String(projectId),
          isSell: String(isSell),
          type: "INVOICE",
          elements: "500",
          page: "1",
          ignoreDetailedData: "false",
        });
        const res = await fetch(`/api/erp/pendingRecord?${params}`, {
          signal: controller.signal,
        });
        if (res.ok) {
          const data = await res.json();
          setFacturas((data.items || []).map(mapRow));
          setCurrentPage(1);
        }
      } catch (error) {
        if (!controller.signal.aborted)
          console.error("Error al cargar la cuenta corriente:", error);
      } finally {
        if (!controller.signal.aborted) setCargandoFacturas(false);
      }
    })();

    return () => controller.abort();
  }, [projectId, isSell, recarga]);

  const isLoading = cargandoFacturas || extraEstado === "cargando";

  const allRows = useMemo(
    () =>
      [...facturas, ...(extraRows ?? [])].sort(
        (a, b) => tiempo(b.fecha) - tiempo(a.fecha),
      ),
    [facturas, extraRows],
  );

  const conEstado = (extraRows ?? []).some((r) => r.estadoPlan);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base =
      filtro === "todos"
        ? allRows
        : filtro === "pendiente"
          ? allRows.filter((r) => r.pendienteMes)
          : allRows.filter((r) => r.estadoPlan === filtro);
    if (!q) return base;
    return base.filter(
      (r) =>
        r.descripcion.toLowerCase().includes(q) ||
        (r.detalle ?? "").toLowerCase().includes(q) ||
        fechaCorta(r.fecha).includes(q),
    );
  }, [allRows, searchQuery, filtro]);

  const totals: CuentaTotals = useMemo(() => sumar(allRows, true), [allRows]);

  const porMoneda = useMemo(
    () =>
      (["DOP", "USD"] as const)
        .map((moneda) => ({
          moneda,
          sumas: sumar(
            allRows.filter((r) => monedaDe(r) === moneda),
            false,
          ),
          filas: allRows.filter((r) => monedaDe(r) === moneda).length,
        }))
        .filter((g) => g.filas > 0),
    [allRows],
  );
  const hayDolares = porMoneda.some((g) => g.moneda === "USD");

  // «RD$780 + US$1,398,516»: lo que hay detrás de una cifra convertida.
  const desglose = (campo: (typeof CAMPOS)[number]) =>
    porMoneda.map((g) => moneyIn(g.sumas[campo], g.moneda)).join(" + ");

  const columnas = 8 + (conEstado ? 1 : 0);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredRows.length / ITEMS_PER_PAGE),
  );
  const pageRows = filteredRows.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE,
  );

  const pctAplicado =
    totals.montoTotal > 0
      ? (totals.montoAplicado / totals.montoTotal) * 100
      : 0;

  const descargar = async () => {
    setIsDownloading(true);
    try {
      // El PDF pinta `fecha` tal cual, así que se le entrega formateada: en la
      // tabla la fecha se guarda en ISO para poder ordenarla.
      await onDownloadPDF({
        projectName,
        rows: allRows.map((r) => {
          const m = monedaDe(r);
          return {
            ...r,
            fecha: fechaCorta(r.fecha),
            descripcion: [
              r.descripcion,
              r.detalle,
              m === "USD" &&
                `${moneyIn(r.montoTotal, "USD")} a RD$${r.tasa ?? TASA_USD_DOP}`,
            ]
              .filter(Boolean)
              .join(" · "),
            itbis: enPesos(r.itbis, m, r.tasa),
            isrRetenido: enPesos(r.isrRetenido, m, r.tasa),
            montoTotal: enPesos(r.montoTotal, m, r.tasa),
            montoAplicado: r.aplicadoDOP ?? enPesos(r.montoAplicado, m, r.tasa),
            balancePendiente: enPesos(r.balancePendiente, m, r.tasa),
          };
        }),
        totals,
      });
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <KPICard
          loading={isLoading}
          kpi={{
            title: labels.total,
            value: money(totals.montoTotal),
            icon: "Receipt",
            hint: hayDolares
              ? `${desglose("montoTotal")} · ${allRows.length} facturas`
              : `${allRows.length} facturas`,
          }}
        />
        <KPICard
          loading={isLoading}
          kpi={{
            title: labels.aplicado,
            value: money(totals.montoAplicado),
            icon: "Wallet",
            hint:
              totals.montoTotal <= 0
                ? "Sin facturas todavía"
                : hayDolares
                  ? `${desglose("montoAplicado")} · ${percent(pctAplicado, 0)} del total`
                  : `${percent(pctAplicado, 0)} del total`,
          }}
        />
        <KPICard
          loading={isLoading}
          kpi={{
            title: labels.pendiente,
            value: money(totals.balancePendiente),
            icon: "Percent",
            hint: hayDolares
              ? `${desglose("balancePendiente")} · US$1 = RD$${TASA_USD_DOP}`
              : totals.isrRetenido > 0
                ? `Incluye ${money(totals.isrRetenido)} de ISR retenido`
                : "Sin retenciones de ISR",
          }}
        />
      </div>

      {!isLoading && totals.montoTotal > 0 && (
        <div>
          <div className="mb-1.5 flex justify-between text-[0.75rem] text-ink-2">
            <span className="tabular">
              {labels.aplicado} {percent(pctAplicado, 0)}
            </span>
            <span className="tabular">
              Pendiente {percent(100 - pctAplicado, 0)}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-paper-3">
            <div
              className="h-full rounded-full bg-ink-2"
              style={{ width: `${pctAplicado}%` }}
            />
          </div>
        </div>
      )}

      <section className="overflow-hidden rounded-[12px] border border-rule bg-paper">
        <header className="flex flex-col gap-3 border-b border-rule px-4 py-3 sm:flex-row sm:items-center">
          <h3 className="shrink-0 font-display text-[0.9375rem] font-semibold tracking-[-0.01em] text-ink">
            {labels.tabla}
          </h3>
          {!isLoading && allRows.length > 0 && (
            <>
              <SearchInput
                className="flex-1"
                value={searchQuery}
                onValueChange={(v) => {
                  setSearchQuery(v);
                  setCurrentPage(1);
                }}
                placeholder="Buscar por descripción o fecha…"
              />
              {conEstado && (
                <NativeSelect
                  aria-label="Filtrar por estado del plan"
                  className="w-44"
                  value={filtro}
                  onChange={(e) => cambiarFiltro(e.target.value as FiltroPlan)}
                >
                  <option value="todos">Todos los estados</option>
                  <option value="atraso">Solo atrasados</option>
                  <option value="pendiente">Pendientes este mes</option>
                  <option value="sinPlan">Sin plan</option>
                  <option value="noCalculable">No calculable</option>
                </NativeSelect>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={descargar}
                disabled={isDownloading}
                className="shrink-0"
              >
                {isDownloading ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="mr-1.5 h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                {isDownloading ? "Generando…" : "Descargar PDF"}
              </Button>
            </>
          )}
        </header>

        {extraEstado === "error" && (
          <div
            role="alert"
            className="flex flex-col gap-2 border-b border-rule bg-warning-soft px-4 py-3 text-[0.8125rem] text-ink sm:flex-row sm:items-center sm:justify-between"
          >
            <span>
              No se pudieron cargar los locales vendidos. La tabla y los totales
              solo incluyen las facturas.
            </span>
            {onRetryExtra && (
              <Button variant="outline" size="sm" onClick={onRetryExtra}>
                Reintentar
              </Button>
            )}
          </div>
        )}

        {isLoading ? (
          <div className="flex justify-center py-12">
            <Loader2
              className="h-5 w-5 animate-spin text-ink-3"
              aria-label="Cargando"
            />
          </div>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fecha</TableHead>
                  <TableHead className="w-full min-w-48">Descripción</TableHead>
                  <TableHead numeric>ITBIS</TableHead>
                  <TableHead numeric>ISR retenido</TableHead>
                  <TableHead numeric>Monto total</TableHead>
                  <TableHead numeric>{labels.aplicado}</TableHead>
                  <TableHead numeric>Balance</TableHead>
                  {conEstado && <TableHead>Estado</TableHead>}
                  <TableHead>
                    <span className="sr-only">Acciones</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {allRows.length === 0 ? (
                  <TableEmpty colSpan={columnas}>{labels.vacio}</TableEmpty>
                ) : filteredRows.length === 0 ? (
                  <TableEmpty colSpan={columnas}>
                    {filtro !== "todos" && !searchQuery
                      ? "Ningún local tiene ese estado."
                      : `Ningún documento coincide con «${searchQuery}».`}
                  </TableEmpty>
                ) : (
                  pageRows.map((row) => {
                    const m = monedaDe(row);
                    return (
                      <TableRow
                        key={row.id}
                        onClick={row.factura ? () => editar(row) : undefined}
                        className={cn(
                          row.factura && "cursor-pointer",
                          row.estadoPlan === "atraso" &&
                            "border-l-2 border-l-red-600 bg-red-50",
                        )}
                      >
                        <TableCell className="tabular whitespace-nowrap text-[0.75rem] text-ink-3">
                          {fechaCorta(row.fecha)}
                        </TableCell>
                        <TableCell className="text-[0.8125rem] font-medium text-ink">
                          {row.descripcion}
                          <NotaIndicador
                            nota={row.factura?.notes}
                            titulo="Nota"
                            className="ml-1 align-middle"
                          />
                          {row.detalle && (
                            <span className="block max-w-md truncate text-[0.75rem] font-normal text-ink-3">
                              {row.detalle}
                            </span>
                          )}
                        </TableCell>
                        <TableCell
                          numeric
                          className="text-[0.8125rem] text-ink-2"
                        >
                          {moneyIn(row.itbis, m)}
                        </TableCell>
                        <TableCell numeric className="text-[0.8125rem]">
                          {row.isrRetenido > 0 ? (
                            <span className="font-medium text-danger">
                              {moneyIn(row.isrRetenido, m)}
                            </span>
                          ) : (
                            <span className="text-ink-3">—</span>
                          )}
                        </TableCell>
                        <TableCell
                          numeric
                          className="text-[0.8125rem] text-ink-2"
                        >
                          {moneyIn(row.montoTotal, m)}
                        </TableCell>
                        <TableCell
                          numeric
                          className="text-[0.8125rem] font-medium text-success"
                        >
                          {moneyIn(row.montoAplicado, m)}
                        </TableCell>
                        <TableCell
                          numeric
                          className={cn(
                            "text-[0.8125rem]",
                            row.balancePendiente > 0
                              ? "font-semibold text-ink"
                              : "text-ink-3",
                          )}
                        >
                          {moneyIn(row.balancePendiente, m)}
                        </TableCell>
                        {conEstado && (
                          <TableCell className="whitespace-nowrap text-[0.8125rem]">
                            {row.estadoPlan === "atraso" ? (
                              <span className="font-medium text-red-700">
                                En atraso · {row.diasAtraso}{" "}
                                {row.diasAtraso === 1 ? "día" : "días"}
                                <span className="block text-[0.75rem] font-normal">
                                  {moneyIn(row.montoAtrasado ?? 0, m)}
                                </span>
                              </span>
                            ) : row.estadoPlan === "noCalculable" ? (
                              <span className="font-medium text-warning">
                                No calculable
                                <span className="block text-[0.75rem] font-normal">
                                  {row.motivoNoCalculable}
                                </span>
                              </span>
                            ) : row.estadoPlan === "alDia" ? (
                              <span className="text-success">Al día</span>
                            ) : row.localId !== undefined ? (
                              <span className="font-medium text-ink-2">
                                Sin plan de pago
                              </span>
                            ) : (
                              <span className="text-ink-3">—</span>
                            )}
                            {row.pendienteMes && (
                              <span className="mt-1 block text-[0.75rem] font-medium text-warning">
                                Pendiente · {row.pendienteMes}
                              </span>
                            )}
                            {row.avisosPlan?.map((aviso) => (
                              <span
                                key={aviso}
                                className="mt-1 block max-w-56 whitespace-normal text-[0.75rem] text-warning"
                              >
                                {aviso}
                              </span>
                            ))}
                          </TableCell>
                        )}
                        <TableCell className="whitespace-nowrap text-right">
                          {row.localId !== undefined && onVerLocal && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => onVerLocal(row.localId!)}
                              aria-label={`Ver el local ${row.localId} en la pestaña Locales`}
                            >
                              Ver local
                            </Button>
                          )}
                          {row.factura && (
                            <Button
                              variant="ghost"
                              size="sm"
                              loading={abriendoId === row.id}
                              disabled={abriendoId !== null}
                              onClick={(e) => {
                                e.stopPropagation();
                                editar(row);
                              }}
                              aria-label={`Editar la factura ${row.descripcion}`}
                            >
                              Editar
                            </Button>
                          )}
                          {row.factura && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-danger"
                              disabled={abriendoId !== null || eliminando}
                              onClick={(e) => {
                                e.stopPropagation();
                                setAEliminar(row);
                              }}
                              aria-label={`Eliminar la factura ${row.descripcion}`}
                            >
                              Eliminar
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
              {allRows.length > 0 && (
                <TableFooter>
                  {porMoneda.map((g) => (
                    <TableRow key={g.moneda}>
                      <TableCell
                        colSpan={2}
                        className="text-[0.75rem] font-semibold uppercase tracking-[0.06em] text-ink-2"
                      >
                        {porMoneda.length > 1 ? `Total ${g.moneda}` : "Totales"}
                      </TableCell>
                      {CAMPOS.map((campo) => (
                        <TableCell
                          key={campo}
                          numeric
                          className="text-[0.8125rem]"
                        >
                          {moneyIn(g.sumas[campo], g.moneda)}
                        </TableCell>
                      ))}
                      <TableCell />
                    </TableRow>
                  ))}
                </TableFooter>
              )}
            </Table>

            {filteredRows.length > 0 && (
              <Pagination
                page={currentPage}
                totalPages={totalPages}
                totalItems={filteredRows.length}
                perPage={ITEMS_PER_PAGE}
                noun="documentos"
                onPageChange={setCurrentPage}
              />
            )}
          </>
        )}
      </section>

      <ConfirmDialog
        open={aEliminar !== null}
        title="Eliminar factura"
        description={
          <>
            <span className="tabular font-semibold text-ink">
              {aEliminar?.descripcion || aEliminar?.factura?.id}
            </span>{" "}
            se borra por completo, junto con sus líneas, pagos registrados y
            adjuntos. No se puede deshacer.
            {isSell &&
              aEliminar?.factura?.taxId &&
              ` El NCF ${aEliminar.factura.taxId} queda sin usar en la secuencia.`}
          </>
        }
        confirmLabel="Eliminar"
        pendingLabel="Eliminando…"
        pending={eliminando}
        onConfirm={confirmarEliminar}
        onCancel={() => setAEliminar(null)}
      />

      {editando && (
        <EditInvoiceDialog
          isOpen
          onClose={() => setEditando(null)}
          record={editando}
          budgetCategories={budgetCategories}
          onUpdate={alActualizar}
        />
      )}
    </div>
  );
}
