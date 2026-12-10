"use client";

import { nombreDeLocal } from "@/src/lib/locales/nombre";
import { useState, useEffect } from "react";
import {
  aplicarCambio,
  useAppDataRealtime,
} from "@/src/hooks/useAppDataRealtime";
import {
  FileText,
  Pencil,
  CreditCard,
  BookOpen,
  X,
  Plus,
  Trash2,
} from "lucide-react";
import { Badge } from "@/src/components/ui/badge";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { SearchInput } from "@/src/components/ui/search-input";
import { SelectField } from "@/src/components/ui/native-select";
import { EmptyState } from "@/src/components/ui/empty-state";
import { cn } from "@/src/lib/utils";
import { LocalQuotationDialog } from "@/src/components/projects/LocalQuotationDialog";
import { EditLocalModal } from "@/src/components/projects/EditLocalModal";
import { LocalPaymentsModal } from "@/src/components/projects/LocalPaymentsModal";
import { LocalReservaModal } from "@/src/components/projects/LocalReservaModal";
import type { AppData } from "@/src/types/erp";
import { AlertaAtraso } from "@/src/components/projects/AlertaAtraso";
import { AddLocalModal } from "@/src/components/projects/AddLocalModal";
import { ConfirmDialog } from "@/src/components/ui/confirm-dialog";
import {
  avisosDeCuenta,
  cuentaDeLocal,
  estadoPlanDe,
  textoCuotaDelMes,
  textoNoCalculable,
  totalesPorMoneda,
} from "@/src/lib/locales/receivables";
import { moneyIn } from "@/src/lib/format";
import { valorDeInventario } from "@/src/lib/locales/inventario";
import { leerPlanes } from "@/src/lib/locales/planes";

const normalizar = (t: unknown) =>
  String(t ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
import { useCuentasLocales } from "@/src/hooks/useCuentasLocales";
import { esPagoEliminado } from "@/src/lib/locales/pagosReserva";
import { fetchAdmin } from "@/src/lib/locales/fetchAdmin";

interface LocalesSectionProps {
  projectName: string;
  projectId: string;
  projectEndDate?: string;
  uniqueId?: string;
  /** Número de local con el que abrir la búsqueda ya filtrada. */
  initialSearch?: string;
}

export function LocalesSection({
  projectName,
  projectId,
  projectEndDate,
  uniqueId,
  initialSearch = "",
}: LocalesSectionProps) {
  const [localesData, setLocalesData] = useState<AppData[]>([]);
  const [reservasData, setReservasData] = useState<AppData[]>([]);
  const [paymentsData, setPaymentsData] = useState<AppData[]>([]);
  const [clientesData, setClientesData] = useState<AppData[]>([]);
  // El atraso sale de las cuentas por cobrar: aquí solo se lee, no se recalcula.
  const {
    cuentas: cuentasAtraso,
    planes,
    planesError,
    estado: estadoCuentas,
    reintentar: recargarAtraso,
  } = useCuentasLocales(uniqueId);

  // Filters
  const [searchTerm, setSearchTerm] = useState(initialSearch);
  const [selectedLevel, setSelectedLevel] = useState<string>("all");
  const [selectedStatus, setSelectedStatus] = useState<string>("all");
  const [minPrice, setMinPrice] = useState<string>("");
  const [maxPrice, setMaxPrice] = useState<string>("");
  const [minArea, setMinArea] = useState<string>("");
  const [maxArea, setMaxArea] = useState<string>("");
  const [filtroPlan, setFiltroPlan] = useState<
    "todos" | "atraso" | "pendiente" | "sinPlan"
  >("todos");

  // Con una carga fallida las listas pueden estar incompletas: no se borra nada.
  const [errorCarga, setErrorCarga] = useState(false);
  const [agregando, setAgregando] = useState(false);
  const [porEliminar, setPorEliminar] = useState<AppData | null>(null);
  const [verificando, setVerificando] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  const [avisoLocales, setAvisoLocales] = useState<{
    tipo: "ok" | "error";
    texto: string;
  } | null>(null);

  // Dialog state
  const [quotationDialog, setQuotationDialog] = useState<{
    isOpen: boolean;
    selectedLocal: Record<string, unknown> | null;
  }>({ isOpen: false, selectedLocal: null });

  const [editModal, setEditModal] = useState<{
    isOpen: boolean;
    local: AppData | null;
  }>({ isOpen: false, local: null });

  const [paymentsModal, setPaymentsModal] = useState<{
    isOpen: boolean;
    local: AppData | null;
  }>({ isOpen: false, local: null });

  const [reservaModal, setReservaModal] = useState<{
    isOpen: boolean;
    local: AppData | null;
  }>({ isOpen: false, local: null });

  useEffect(() => {
    if (!uniqueId) return;

    const fetchByType = async (type: string): Promise<AppData[]> => {
      const params = new URLSearchParams({ type, appId: uniqueId });
      const res = await fetchAdmin(`/api/erp/appData?${params.toString()}`);
      if (!res.ok) throw new Error(`appData ${type}: ${res.status}`);
      const data = await res.json();
      if (data.appData && Array.isArray(data.appData)) return data.appData;
      if (Array.isArray(data)) return data;
      return [];
    };

    Promise.all([
      fetchByType("locales"),
      fetchByType("reservas"),
      fetchByType("payments"),
      fetchByType("User"),
    ])
      .then(([locales, reservas, payments, clientes]) => {
        setLocalesData(locales);
        setReservasData(reservas);
        setPaymentsData(payments.filter((p) => !esPagoEliminado(p)));
        setClientesData(clientes);
        setErrorCarga(false);
      })
      .catch((err) => {
        console.error("Error fetching locales data:", err);
        setErrorCarga(true);
      });
  }, [uniqueId]);

  // Los cambios hechos desde otra sesión llegan por Realtime.
  useAppDataRealtime(uniqueId || undefined, (cambio) => {
    setLocalesData((prev) => aplicarCambio(prev, "locales", cambio));
    setReservasData((prev) => aplicarCambio(prev, "reservas", cambio));
    setClientesData((prev) => aplicarCambio(prev, "User", cambio));
    setPaymentsData((prev) =>
      aplicarCambio(prev, "payments", cambio).filter(
        (p) => !esPagoEliminado(p),
      ),
    );
  });

  const getReservaForLocal = (local: AppData): AppData | undefined =>
    reservasData.find((r) => r.data?.locales_id === local.data?.id);

  const getPaymentsForReserva = (reserva: AppData): AppData[] =>
    paymentsData.filter((p) => p.data?.allocation_id === reserva.data?.id);

  const getFilteredLocales = () =>
    localesData.filter((local) => {
      if (searchTerm) {
        const q = normalizar(searchTerm.trim());
        const cliente = cuentaDeLocal(
          local,
          reservasData,
          paymentsData,
          clientesData,
        ).cliente;
        const hay = [local.data?.id, local.data?.name, cliente].some((v) =>
          normalizar(v).includes(q),
        );
        if (!hay) return false;
      }
      if (filtroPlan !== "todos") {
        const c = cuentasAtraso.find(
          (c) => c.localId === Number(local.data?.id),
        );
        if (!c) return false;
        if (
          filtroPlan === "pendiente"
            ? !textoCuotaDelMes(c)
            : estadoPlanDe(c) !== filtroPlan
        )
          return false;
      }
      if (
        selectedLevel !== "all" &&
        local.data?.level?.toString() !== selectedLevel
      )
        return false;
      if (selectedStatus !== "all" && local.data?.status !== selectedStatus)
        return false;
      if (minPrice && local.data?.total_value < parseFloat(minPrice))
        return false;
      if (maxPrice && local.data?.total_value > parseFloat(maxPrice))
        return false;
      if (minArea && local.data?.area_mt2 < parseFloat(minArea)) return false;
      if (maxArea && local.data?.area_mt2 > parseFloat(maxArea)) return false;
      return true;
    });

  const statusVariant = (
    status: string,
  ): "success" | "warning" | "info" | "danger" | "default" => {
    switch (status) {
      case "VENDIDO":
        return "success";
      case "RESERVADO":
        return "warning";
      case "DISPONIBLE":
        return "info";
      case "BLOQUEADO":
        return "danger";
      default:
        return "default";
    }
  };

  /* La tarjeta entera iba teñida del color del estado (`bg-success-soft/50`
   * y compañía): una rejilla de veinte locales era un mosaico de cuatro
   * colores donde nada destacaba. El estado queda en la etiqueta y en un
   * filete lateral fino. */
  const statusRail = (status: string) => {
    switch (status) {
      case "VENDIDO":
        return "border-l-success";
      case "RESERVADO":
        return "border-l-warning";
      case "BLOQUEADO":
        return "border-l-danger";
      default:
        return "border-l-info";
    }
  };

  const hasPaymentsView = (status: string) =>
    ["VENDIDO", "RESERVADO", "BLOQUEADO"].includes(status);

  const fmtAmt = (amount: number, currency: "USD" | "DOP") =>
    new Intl.NumberFormat("es-DO", {
      style: "currency",
      currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(amount);

  const handleLocalSaved = (updatedLocal: AppData) => {
    setLocalesData((prev) =>
      prev.map((l) => (l.id === updatedLocal.id ? updatedLocal : l)),
    );
    setEditModal({ isOpen: false, local: null });
  };

  // El modal sigue abierto tras guardar: lo siguiente suele ser enviar el estado.
  const handlePaymentsSaved = (updatedLocal: AppData) => {
    setLocalesData((prev) =>
      prev.map((l) => (l.id === updatedLocal.id ? updatedLocal : l)),
    );
    recargarAtraso();
  };

  const handleReservaUpdated = (updated: AppData) => {
    setReservasData((prev) =>
      prev.map((r) => (r.id === updated.id ? updated : r)),
    );
  };

  const handlePaymentUpdated = (updated: AppData) => {
    setPaymentsData((prev) =>
      prev.map((p) => (p.id === updated.id ? updated : p)),
    );
    recargarAtraso();
  };

  const handlePaymentDeleted = (id: number) => {
    setPaymentsData((prev) => prev.filter((p) => p.id !== id));
    recargarAtraso();
  };

  /** Motivo por el que un local no se puede borrar, o `null` si no tiene nada colgado. */
  const motivoDeBloqueo = async (local: AppData): Promise<string | null> => {
    if (errorCarga)
      return "Los datos del proyecto no cargaron completos. Recarga la página antes de eliminar.";
    const id = String(local.data?.id);
    const reservas = reservasData.filter(
      (r) => String(r.data?.locales_id) === id,
    );
    if (reservas.length > 0)
      return `El local ${id} tiene ${reservas.length} ${reservas.length === 1 ? "reserva" : "reservas"}. Cancela o reasigna la reserva antes de eliminarlo.`;
    const manuales = (local.data?.payments as unknown[] | undefined) ?? [];
    if (manuales.length > 0)
      return `El local ${id} tiene ${manuales.length} ${manuales.length === 1 ? "pago registrado" : "pagos registrados"}. Un local con pagos no se elimina.`;
    // Si no se puede leer la lista de planes no se sabe: se trata como bloqueado.
    let planes;
    try {
      planes = (await leerPlanes()).planes;
    } catch {
      return "No se pudo verificar si el local tiene plan de pago. Intenta de nuevo.";
    }
    if (planes.some((p) => Number(p.local_id) === Number(id)))
      return `El local ${id} tiene un plan de pago. Quítalo desde Pagos antes de eliminarlo.`;
    return null;
  };

  const pedirEliminar = async (local: AppData) => {
    setAvisoLocales(null);
    setVerificando(true);
    try {
      const motivo = await motivoDeBloqueo(local);
      if (motivo) setAvisoLocales({ tipo: "error", texto: motivo });
      else setPorEliminar(local);
    } finally {
      setVerificando(false);
    }
  };

  const eliminarLocal = async () => {
    if (!porEliminar) return;
    setEliminando(true);
    try {
      const res = await fetchAdmin(`/api/erp/appData?id=${porEliminar.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const cuerpo = await res.json().catch(() => ({}));
        throw new Error(
          res.status === 409 ? cuerpo.error : `appData ${res.status}`,
        );
      }
      setLocalesData((prev) => prev.filter((l) => l.id !== porEliminar.id));
      setAvisoLocales({
        tipo: "ok",
        texto: `Local ${porEliminar.data?.id} eliminado.`,
      });
    } catch (error) {
      console.error("Error al eliminar el local:", error);
      setAvisoLocales({
        tipo: "error",
        texto:
          error instanceof Error && !error.message.startsWith("appData")
            ? error.message
            : "No se pudo eliminar el local. Intenta de nuevo.",
      });
    } finally {
      setEliminando(false);
      setPorEliminar(null);
    }
  };

  const filtered = getFilteredLocales();

  const filtrosActivos =
    Boolean(searchTerm) ||
    filtroPlan !== "todos" ||
    selectedLevel !== "all" ||
    selectedStatus !== "all" ||
    Boolean(minPrice) ||
    Boolean(maxPrice) ||
    Boolean(minArea) ||
    Boolean(maxArea);

  const limpiarFiltros = () => {
    setSearchTerm("");
    setFiltroPlan("todos");
    setSelectedLevel("all");
    setSelectedStatus("all");
    setMinPrice("");
    setMaxPrice("");
    setMinArea("");
    setMaxArea("");
  };

  const cuenta = (estado: string) =>
    filtered.filter((l) => l.data?.status === estado).length;

  // Todo el proyecto (locales vendidos), no la lista filtrada.
  const totales = totalesPorMoneda(cuentasAtraso);
  // Valor de todos los locales; los vendidos conservan la moneda de su cuenta.
  const inventario = valorDeInventario(
    localesData,
    new Map(cuentasAtraso.map((c) => [c.localId, c.moneda])),
  );
  const montos = [
    ["Cobrado", "cobrado"],
    ["Pendiente por cobrar", "pendiente"],
  ] as const;

  return (
    <>
      <div className="space-y-4">
        <AlertaAtraso
          planesError={planesError}
          cuentas={cuentasAtraso}
          onVerAtrasados={() => setFiltroPlan("atraso")}
        />
        {avisoLocales && (
          <p
            role={avisoLocales.tipo === "error" ? "alert" : "status"}
            className={
              avisoLocales.tipo === "error"
                ? "rounded-[8px] bg-danger-soft px-3 py-2 text-[0.8125rem] text-danger"
                : "rounded-[8px] bg-success-soft px-3 py-2 text-[0.8125rem] text-success"
            }
          >
            {avisoLocales.texto}
          </p>
        )}
        {/* Los cuatro recuentos eran bloques de color entero — verde, ámbar,
            azul y rojo a la vez, con la cifra del mismo tono que el fondo. El
            estado lo lleva el punto de la etiqueta, no la superficie. */}
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          {(
            [
              ["Vendidos", "VENDIDO", "success"],
              ["Reservados", "RESERVADO", "warning"],
              ["Disponibles", "DISPONIBLE", "info"],
              ["Bloqueados", "BLOQUEADO", "danger"],
            ] as const
          ).map(([label, estado, variante]) => (
            <div
              key={estado}
              className="rounded-[12px] border border-rule bg-paper p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="eyebrow truncate">{label}</p>
                <span
                  className={cn(
                    "h-1.5 w-1.5 shrink-0 rounded-full",
                    variante === "success" && "bg-success",
                    variante === "warning" && "bg-warning",
                    variante === "info" && "bg-info",
                    variante === "danger" && "bg-danger",
                  )}
                  aria-hidden
                />
              </div>
              <p className="tabular mt-2 font-display text-[1.75rem] font-semibold leading-none tracking-[-0.02em] text-ink">
                {cuenta(estado)}
              </p>
            </div>
          ))}
        </div>

        {/* Valor de todo el proyecto, no de la lista filtrada. */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {(
            [
              ["Valor total", "total"],
              ["Vendido", "vendido"],
              ["Por vender", "porVender"],
            ] as const
          ).map(([label, campo]) => (
            <div
              key={campo}
              className="rounded-[12px] border border-rule bg-paper p-4"
            >
              <p className="eyebrow truncate">{label}</p>
              {inventario.every((inv) => inv[campo].cantidad === 0) ? (
                <p className="tabular mt-2 font-display text-[1.75rem] font-semibold leading-none tracking-[-0.02em] text-ink">
                  {moneyIn(0, "USD")}
                </p>
              ) : (
                inventario
                  .filter((inv) => inv[campo].cantidad > 0)
                  .map((inv, i) => (
                    <div key={inv.moneda} className={i > 0 ? "mt-3" : "mt-2"}>
                      <p
                        className={cn(
                          "tabular font-display font-semibold leading-none tracking-[-0.02em] text-ink",
                          i === 0 ? "text-[1.75rem]" : "text-[1.125rem]",
                        )}
                      >
                        {moneyIn(inv[campo].monto, inv.moneda)}
                      </p>
                      <p className="tabular mt-1 text-[0.75rem] text-ink-3">
                        {inv[campo].cantidad === 1
                          ? "1 local"
                          : `${inv[campo].cantidad} locales`}
                      </p>
                      {campo === "porVender" &&
                        (
                          [
                            ["Disponibles", "DISPONIBLE"],
                            ["Reservados", "RESERVADO"],
                            ["Bloqueados", "BLOQUEADO"],
                          ] as const
                        ).map(
                          ([nombre, estado]) =>
                            inv.porEstado[estado].cantidad > 0 && (
                              <p
                                key={estado}
                                className="tabular flex justify-between gap-2 text-[0.75rem] text-ink-3"
                              >
                                <span>
                                  {nombre} ({inv.porEstado[estado].cantidad})
                                </span>
                                <span>
                                  {moneyIn(
                                    inv.porEstado[estado].monto,
                                    inv.moneda,
                                  )}
                                </span>
                              </p>
                            ),
                        )}
                    </div>
                  ))
              )}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {montos.map(([label, campo]) => (
            <div
              key={campo}
              className="rounded-[12px] border border-rule bg-paper p-4"
            >
              <p className="eyebrow truncate">{label}</p>
              {estadoCuentas === "cargando" ? (
                <p className="tabular mt-2 font-display text-[1.75rem] font-semibold leading-none text-ink-3">
                  …
                </p>
              ) : estadoCuentas === "error" ? (
                <p className="tabular mt-2 font-display text-[1.75rem] font-semibold leading-none text-ink-3">
                  —
                </p>
              ) : totales.length === 0 ? (
                <p className="tabular mt-2 font-display text-[1.75rem] font-semibold leading-none tracking-[-0.02em] text-ink">
                  {moneyIn(0, "USD")}
                </p>
              ) : (
                totales.map((t, i) => (
                  <div key={t.moneda} className={i > 0 ? "mt-1.5" : "mt-2"}>
                    <p
                      className={cn(
                        "tabular font-display font-semibold leading-none tracking-[-0.02em] text-ink",
                        i === 0 ? "text-[1.75rem]" : "text-[1.125rem]",
                      )}
                    >
                      {moneyIn(t[campo], t.moneda)}
                    </p>
                    {campo === "cobrado" && t.valor > 0 && (
                      <p className="mt-1 text-[0.75rem] text-ink-3">
                        {Math.round((t.cobrado / t.valor) * 100)}% del vendido
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          ))}
        </div>

        {/* Filtros */}
        <section className="space-y-4 rounded-[12px] border border-rule bg-paper p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <h3 className="shrink-0 font-display text-[0.9375rem] font-semibold tracking-[-0.01em] text-ink">
              Locales comerciales
            </h3>
            <SearchInput
              className="flex-1"
              value={searchTerm}
              onValueChange={setSearchTerm}
              placeholder="Buscar por número, nombre o cliente…"
            />
            <p className="tabular shrink-0 text-[0.75rem] text-ink-3">
              {filtrosActivos
                ? `${filtered.length} de ${localesData.length}`
                : `${localesData.length} locales`}
            </p>
            {uniqueId && (
              <Button size="sm" onClick={() => setAgregando(true)}>
                <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                Agregar local
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
            <SelectField
              label="Nivel"
              value={selectedLevel}
              onChange={(e) => setSelectedLevel(e.target.value)}
            >
              <option value="all">Todos los niveles</option>
              {Array.from(new Set(localesData.map((l) => l.data?.level)))
                .sort()
                .map((level) => (
                  <option key={level} value={level}>
                    Nivel {level}
                  </option>
                ))}
            </SelectField>

            <SelectField
              label="Estado"
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
            >
              <option value="all">Todos los estados</option>
              <option value="DISPONIBLE">Disponible</option>
              <option value="RESERVADO">Reservado</option>
              <option value="VENDIDO">Vendido</option>
              <option value="BLOQUEADO">Bloqueado</option>
            </SelectField>

            <SelectField
              label="Plan de pago"
              value={filtroPlan}
              onChange={(e) =>
                setFiltroPlan(e.target.value as typeof filtroPlan)
              }
            >
              <option value="todos">Todos</option>
              <option value="atraso">Solo atrasados</option>
              <option value="pendiente">Pendientes este mes</option>
              <option value="sinPlan">Sin plan</option>
            </SelectField>

            <div>
              <p className="eyebrow mb-1.5">Precio total</p>
              <div className="flex gap-2">
                <Input
                  type="number"
                  numeric
                  placeholder="Mín"
                  aria-label="Precio mínimo"
                  value={minPrice}
                  onChange={(e) => setMinPrice(e.target.value)}
                />
                <Input
                  type="number"
                  numeric
                  placeholder="Máx"
                  aria-label="Precio máximo"
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(e.target.value)}
                />
              </div>
            </div>

            <div>
              <p className="eyebrow mb-1.5">Área (m²)</p>
              <div className="flex gap-2">
                <Input
                  type="number"
                  numeric
                  placeholder="Mín"
                  aria-label="Área mínima"
                  value={minArea}
                  onChange={(e) => setMinArea(e.target.value)}
                />
                <Input
                  type="number"
                  numeric
                  placeholder="Máx"
                  aria-label="Área máxima"
                  value={maxArea}
                  onChange={(e) => setMaxArea(e.target.value)}
                />
              </div>
            </div>
          </div>

          {filtrosActivos && (
            <div className="flex justify-end border-t border-rule pt-3">
              <Button variant="ghost" size="sm" onClick={limpiarFiltros}>
                <X className="mr-1.5 h-3.5 w-3.5" />
                Limpiar filtros
              </Button>
            </div>
          )}
        </section>

        {/* Locales Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((local) => {
            // Mismo cálculo que la pestaña «Por cobrar»: las cifras no pueden diferir.
            const cuenta = cuentaDeLocal(
              local,
              reservasData,
              paymentsData,
              clientesData,
            );
            const paidByCurrency = cuenta.recibido;
            const totalValue = local.data?.total_value || 0;
            const reserva = getReservaForLocal(local);
            const paymentCurrency = cuenta.moneda;
            const paidPct = Math.round(cuenta.progreso);
            const showPayments = hasPaymentsView(local.data?.status);
            const cuentaPlan = cuentasAtraso.find(
              (c) => c.localId === cuenta.localId,
            );
            const atraso = cuentaPlan?.atraso ?? null;
            const estadoPlan = cuentaPlan ? estadoPlanDe(cuentaPlan) : null;
            const atrasado = estadoPlan === "atraso";

            return (
              <div
                key={local.id}
                className={cn(
                  "rounded-[12px] border border-l-2 border-rule bg-paper p-4",
                  "shadow-[0_1px_2px_rgba(7,35,75,0.04)]",
                  statusRail(local.data?.status || ""),
                  atrasado && "border-l-red-600 bg-red-50",
                )}
              >
                {/* Card header */}
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <h4 className="font-display text-[0.9375rem] font-semibold tracking-[-0.01em] text-ink">
                      {nombreDeLocal(local.data)}
                    </h4>
                    <p className="text-[0.75rem] text-ink-3">
                      Nivel {local.data?.level}
                    </p>
                    {atraso?.enAtraso && estadoPlan === "atraso" && (
                      <span className="mt-1 inline-block rounded-[6px] border border-red-200 bg-red-50 px-2 py-0.5 text-[0.75rem] font-medium text-red-700">
                        Atrasado · {atraso.diasAtraso}{" "}
                        {atraso.diasAtraso === 1 ? "día" : "días"}
                      </span>
                    )}
                    {cuentaPlan && textoCuotaDelMes(cuentaPlan) && (
                      <span className="mt-1 ml-1 inline-block rounded-[6px] border border-warning bg-paper-2 px-2 py-0.5 text-[0.75rem] font-medium text-warning">
                        Pendiente · {textoCuotaDelMes(cuentaPlan)}
                      </span>
                    )}
                    {estadoPlan === "sinPlan" && (
                      <span className="mt-1 inline-block rounded-[6px] border border-rule bg-paper-2 px-2 py-0.5 text-[0.75rem] font-medium text-ink-2">
                        Sin plan de pago
                      </span>
                    )}
                    {cuentaPlan?.atrasoNoCalculable && (
                      <span className="mt-1 inline-block rounded-[6px] border border-warning bg-paper-2 px-2 py-0.5 text-[0.75rem] font-medium text-warning">
                        No calculable:{" "}
                        {textoNoCalculable[cuentaPlan.atrasoNoCalculable]}
                      </span>
                    )}
                    {cuentaPlan &&
                      avisosDeCuenta(cuentaPlan).map((aviso) => (
                        <p
                          key={aviso}
                          className="mt-1 max-w-xs text-[0.75rem] text-warning"
                        >
                          {aviso}
                        </p>
                      ))}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge
                      variant={statusVariant(local.data?.status || "")}
                      dot
                    >
                      {local.data?.status}
                    </Badge>
                    {/* Edit button — always visible */}
                    <button
                      onClick={() => setEditModal({ isOpen: true, local })}
                      className="p-1.5 text-ink-3 hover:text-ink-2 hover:bg-paper/60 rounded-lg transition-colors"
                      title="Editar local"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => pedirEliminar(local)}
                      disabled={verificando}
                      className="p-1.5 text-ink-3 hover:text-danger hover:bg-paper/60 rounded-lg transition-colors disabled:opacity-50"
                      title="Eliminar local"
                      aria-label={`Eliminar el local ${local.data?.id}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Client info (if assigned) */}
                {local.data?.clientName && (
                  <p className="text-xs text-ink-2 mb-2 font-medium">
                    Cliente: {local.data.clientName}
                  </p>
                )}

                {/* Financial info */}
                <div className="space-y-1.5">
                  <div className="flex justify-between text-sm">
                    <span className="text-ink-2">Área:</span>
                    <span className="font-semibold text-ink">
                      {local.data?.area_mt2?.toFixed(2)} m²
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-ink-2">Precio/m²:</span>
                    <span className="font-semibold text-ink">
                      {fmtAmt(local.data?.price_per_mt2 || 0, paymentCurrency)}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm border-t pt-1.5 mt-1">
                    <span className="text-ink-2 font-medium">Valor Total:</span>
                    <span className="font-bold text-ink">
                      {fmtAmt(totalValue, paymentCurrency)}
                    </span>
                  </div>
                  {local.data?.separation_10 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-ink-2">Separación:</span>
                      <span className="font-semibold text-ink-2">
                        {fmtAmt(local.data.separation_10, paymentCurrency)}
                      </span>
                    </div>
                  )}
                  {local.data?.separation_45 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-ink-2">Inicial:</span>
                      <span className="font-semibold text-ink-2">
                        {fmtAmt(local.data.separation_45, paymentCurrency)}
                      </span>
                    </div>
                  )}
                </div>

                {/* Payment progress (for VENDIDO/RESERVADO/BLOQUEADO) */}
                {showPayments && totalValue > 0 && (
                  <div className="mt-3 pt-2 border-t border-current/10">
                    <div className="flex justify-between text-xs text-ink-3 mb-1">
                      <span>
                        Pagado{" "}
                        {[
                          paidByCurrency.USD > 0 &&
                            fmtAmt(paidByCurrency.USD, "USD"),
                          paidByCurrency.DOP > 0 &&
                            fmtAmt(paidByCurrency.DOP, "DOP"),
                        ]
                          .filter(Boolean)
                          .join(" + ") || "—"}{" "}
                        {paidPct > 0 && (
                          <span className="text-success font-medium">
                            ({paidPct}%)
                          </span>
                        )}
                      </span>
                      <span>
                        Pendiente {fmtAmt(cuenta.pendiente, paymentCurrency)}
                      </span>
                    </div>
                    <div className="h-1.5 bg-paper/50 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-success rounded-full transition-all duration-500"
                        style={{ width: `${paidPct}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Action buttons */}
                <div className="mt-4 flex gap-2">
                  {local.data?.status === "DISPONIBLE" && (
                    <button
                      onClick={() =>
                        setQuotationDialog({
                          isOpen: true,
                          selectedLocal: {
                            ...local.data,
                            currency: paymentCurrency,
                          } as Record<string, unknown>,
                        })
                      }
                      className="flex-1 px-3 py-2 bg-info text-white rounded-lg hover:bg-info transition-colors font-medium flex items-center justify-center gap-1.5 text-sm"
                    >
                      <FileText className="w-4 h-4" />
                      Cotizar
                    </button>
                  )}

                  {reserva && (
                    <button
                      onClick={() => setReservaModal({ isOpen: true, local })}
                      className="flex-1 px-3 py-2 bg-info text-white rounded-lg hover:bg-info transition-colors font-medium flex items-center justify-center gap-1.5 text-sm"
                    >
                      <BookOpen className="w-4 h-4" />
                      Reserva
                    </button>
                  )}

                  {showPayments && (
                    <button
                      onClick={() => setPaymentsModal({ isOpen: true, local })}
                      className="flex-1 px-3 py-2 bg-shell text-white rounded-lg hover:bg-shell-3 transition-colors font-medium flex items-center justify-center gap-1.5 text-sm"
                    >
                      <CreditCard className="w-4 h-4" />
                      Pagos
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {localesData.length === 0 && (
          <EmptyState
            title="No hay locales registrados"
            description="Este proyecto todavía no tiene unidades comerciales cargadas."
          />
        )}
        {localesData.length > 0 && filtered.length === 0 && (
          <EmptyState
            title="Ningún local coincide con los filtros"
            action={
              <Button variant="outline" size="sm" onClick={limpiarFiltros}>
                Limpiar filtros
              </Button>
            }
          />
        )}
      </div>

      {agregando && uniqueId && (
        <AddLocalModal
          appId={uniqueId}
          locales={localesData}
          onClose={() => setAgregando(false)}
          onCreado={(nuevo) => {
            setLocalesData((prev) =>
              prev.some((l) => l.id === nuevo.id) ? prev : [...prev, nuevo],
            );
            setAgregando(false);
            setAvisoLocales({
              tipo: "ok",
              texto: `Local ${nuevo.data?.id} creado.`,
            });
          }}
        />
      )}

      <ConfirmDialog
        open={porEliminar !== null}
        title="Eliminar local"
        description={
          porEliminar
            ? `Se elimina el local ${porEliminar.data?.id} (${nombreDeLocal(porEliminar.data)}) de este proyecto. No tiene reservas, pagos ni plan de pago.`
            : ""
        }
        confirmLabel="Eliminar local"
        pendingLabel="Eliminando…"
        pending={eliminando}
        onConfirm={eliminarLocal}
        onCancel={() => setPorEliminar(null)}
      />

      {/* Quotation Dialog */}
      <LocalQuotationDialog
        isOpen={quotationDialog.isOpen}
        onClose={() =>
          setQuotationDialog({ isOpen: false, selectedLocal: null })
        }
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        localData={quotationDialog.selectedLocal as any}
        projectName={projectName}
        projectId={projectId}
        projectEndDate={projectEndDate}
      />

      {/* Edit Local Modal */}
      {editModal.isOpen && editModal.local && (
        <EditLocalModal
          key={editModal.local.id}
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          local={editModal.local as any}
          monedaActual={
            cuentaDeLocal(editModal.local, reservasData, paymentsData).moneda
          }
          onClose={() => setEditModal({ isOpen: false, local: null })}
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          onSave={(u: any) => handleLocalSaved(u as AppData)}
        />
      )}

      {/* Payments Modal */}
      {paymentsModal.isOpen && paymentsModal.local && (
        <LocalPaymentsModal
          local={paymentsModal.local}
          locales={localesData}
          reservas={reservasData}
          pagos={paymentsData}
          clientes={clientesData}
          projectName={projectName}
          appId={uniqueId ?? ""}
          onClose={() => setPaymentsModal({ isOpen: false, local: null })}
          onSaved={handlePaymentsSaved}
          onPagoActualizado={handlePaymentUpdated}
          onPagoEliminado={handlePaymentDeleted}
          plan={
            planes.find(
              (p) => p.local_id === Number(paymentsModal.local?.data?.id),
            ) ?? null
          }
          cuenta={
            cuentasAtraso.find(
              (c) => c.localId === Number(paymentsModal.local?.data?.id),
            ) ?? null
          }
          onPlanCambiado={recargarAtraso}
        />
      )}

      {/* Reserva Modal */}
      {reservaModal.isOpen &&
        reservaModal.local &&
        (() => {
          const reserva = getReservaForLocal(reservaModal.local);
          if (!reserva) return null;
          const payments = getPaymentsForReserva(reserva);
          const local = reservaModal.local;
          return (
            <LocalReservaModal
              localId={local.data?.id as number}
              localLevel={local.data?.level as number}
              localArea={local.data?.area_mt2 as number}
              reserva={reserva}
              payments={payments}
              onClose={() => setReservaModal({ isOpen: false, local: null })}
              onReservaUpdated={handleReservaUpdated}
              onPaymentUpdated={handlePaymentUpdated}
              onPaymentDeleted={handlePaymentDeleted}
            />
          );
        })()}
    </>
  );
}
