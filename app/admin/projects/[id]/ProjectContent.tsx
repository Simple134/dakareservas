"use client";

import { useRouter } from "next/navigation";
import {
  MapPin,
  FileText,
  Calculator,
  CreditCard,
  Banknote,
  Users,
  Briefcase,
  Loader2,
  Pencil,
  HardHat,
  Receipt,
  Scale,
} from "lucide-react";
import { BudgetModule } from "@/src/components/project/BudgetModule";
import { FinancesModule } from "@/src/components/project/FinancesModule";
import { useState, useEffect, useMemo } from "react";
import { PurchaseDropdown } from "@/src/components/project/PurchaseDropdown";
import { SaleDropdown } from "@/src/components/project/SaleDropdown";
import { CreateInvoiceDialog } from "@/src/components/dashboard/CreateInvoice";
import { PageHeader, PageBody } from "@/src/components/ui/page-header";
import { Button } from "@/src/components/ui/button";
import { Badge } from "@/src/components/ui/badge";
import { TabsBar } from "@/src/components/ui/tabs-bar";
import { EmptyState } from "@/src/components/ui/empty-state";
import { KPICard } from "@/src/components/dashboard/KPICard";
import { money, moneyIn, percent } from "@/src/lib/format";
import { leerAppDataTipo } from "@/src/lib/locales/fetch";
import { TASA_USD_DOP, cobradoEnLocales } from "@/src/lib/locales/receivables";
import { aPesos } from "@/src/lib/locales/moneda";
import { Division, DivisionWithBalance, InvoiceItem } from "@/src/types/erp";
import type {
  Presupuesto,
  CategoriaPresupuesto,
} from "@/src/types/presupuesto";
import {
  avancePorPartida,
  resumenEjecucion,
} from "@/src/lib/presupuesto/avance";
import { PersonnelModule } from "@/src/components/project/PersonnelModule";
import { LocalesSection } from "@/src/components/projects/LocalesSection";
import { ClientesSection } from "@/src/components/projects/ClientesSection";
import { EditProjectModal } from "@/src/components/project/EditProjectModal";
import { useErp } from "@/src/context/ErpContext";
import { useAppDataRealtime } from "@/src/hooks/useAppDataRealtime";
import { useCuentasLocales } from "@/src/hooks/useCuentasLocales";
import { CuentasPorCobrarModule } from "@/src/components/project/CuentasPorCobrarModule";
import { ETIQUETA_TIPO, tipoProyecto } from "@/src/lib/proyectos/tipo";
import { FactibilidadSeccion } from "@/src/components/project/FactibilidadSeccion";
import { CuentasPorPagarModule } from "@/src/components/project/CuentasPorPagarModule";

/* Las secciones eran un desplegable dentro de una tarjeta titulada «Secciones
 * del Proyecto»: dos clics y un contenedor entero para lo que en el resto de la
 * aplicación es una barra de pestañas. Se pasa a `TabsBar`, la misma que usan
 * Facturas, Items y Configuración.
 *
 * Se han eliminado además tres secciones muertas que estaban comentadas aquí
 * pero cuyo contenido seguía en el archivo: «Ingresos/Pagos» repartía el
 * presupuesto en 30 % / 40 % inventados, «Contrataciones» listaba «Constructora
 * ABC» e «Instalaciones XYZ», y «Materiales» y «Costos Indirectos» nunca se
 * llegaron a construir. */
const SECTIONS = [
  { id: "presupuesto-general", label: "Presupuesto", icon: Calculator },
  { id: "facturacion", label: "Facturación", icon: FileText },
  { id: "cuentas-cobrar", label: "Por cobrar", icon: Receipt },
  { id: "cuentas-pagar", label: "Por pagar", icon: Banknote },
  { id: "gastos", label: "Gastos", icon: CreditCard },
  { id: "mano-obra", label: "Mano de obra", icon: HardHat },
  { id: "clientes", label: "Clientes", icon: Users },
  { id: "locales", label: "Locales", icon: Briefcase },
  { id: "factibilidad", label: "Factibilidad", icon: Scale },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

/* Pestañas de venta de locales: las obras por contrato no las tienen. */
const SECCIONES_LOCALES: SectionId[] = ["clientes", "locales"];

interface ProjectContentProps {
  initialDivision: DivisionWithBalance;
  projectId: string;
  /** Sección pedida con `?section=`; si no existe, se abre Presupuesto. */
  seccionInicial?: string;
}

export function ProjectContent({
  initialDivision,
  projectId,
  seccionInicial,
}: ProjectContentProps) {
  const router = useRouter();
  const { refreshDivisions } = useErp();
  const [division, setDivision] = useState<DivisionWithBalance | null>(
    initialDivision,
  );
  const [selectedSection, setSelectedSection] = useState<SectionId>(() => {
    const pedida = SECTIONS.find((s) => s.id === seccionInicial)?.id;
    const visible =
      pedida &&
      (!SECCIONES_LOCALES.includes(pedida) ||
        tipoProyecto(initialDivision.metadata) === "locales");
    return visible ? pedida : "presupuesto-general";
  });
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [financeRefreshKey, setFinanceRefreshKey] = useState(0);
  const [localBuscado, setLocalBuscado] = useState("");

  // Expenses State
  const [expensesTotal, setExpensesTotal] = useState<number>(0);
  const [isLoadingExpenses, setIsLoadingExpenses] = useState<boolean>(false);

  // Sales invoices for BudgetModule progress
  const [salesInvoices, setSalesInvoices] = useState<InvoiceItem[]>([]);
  const [purchaseInvoices, setPurchaseInvoices] = useState<InvoiceItem[]>([]);

  // Facturado, cobrado y gastado por partida; lo consumen el presupuesto y las facturas.
  const avancePartidas = useMemo(() => {
    const guardadas = division?.metadata?.budgetCategories;
    const categorias = Array.isArray(guardadas)
      ? (guardadas as unknown as CategoriaPresupuesto[])
      : [];
    return avancePorPartida({
      categorias,
      ventas: salesInvoices,
      compras: purchaseInvoices,
    });
  }, [division?.metadata?.budgetCategories, salesInvoices, purchaseInvoices]);

  const cobradoFacturas = useMemo(
    () =>
      salesInvoices.reduce(
        (sum, inv) => sum + aPesos(inv.paid || 0, inv.currency),
        0,
      ),
    [salesInvoices],
  );

  const [cobradoLocales, setCobradoLocales] = useState({
    USD: 0,
    DOP: 0,
    enPesos: 0,
  });
  const [cobroTick, setCobroTick] = useState(0);
  const esLocales = tipoProyecto(division?.metadata) === "locales";
  // Una obra no lee locales, reservas ni pagos aunque tenga `unique_id`.
  const uniqueId = esLocales
    ? (division?.metadata?.unique_id as string) || ""
    : "";
  const secciones = useMemo(
    () =>
      esLocales
        ? SECTIONS
        : SECTIONS.filter((s) => !SECCIONES_LOCALES.includes(s.id)),
    [esLocales],
  );

  // Se relee al cambiar de pestaña: un pago aprobado en Locales mueve el KPI.
  useEffect(() => {
    if (!uniqueId) return;
    const controller = new AbortController();
    Promise.all(
      ["locales", "reservas", "payments"].map((t) =>
        leerAppDataTipo(uniqueId, t, controller.signal),
      ),
    )
      .then(([locales, reservas, pagos]) =>
        setCobradoLocales(cobradoEnLocales(locales, reservas, pagos)),
      )
      .catch((error) => {
        if (!controller.signal.aborted)
          console.error("Error al cargar lo cobrado en locales:", error);
      });
    return () => controller.abort();
  }, [uniqueId, selectedSection, cobroTick]);

  useAppDataRealtime(uniqueId || undefined, () => setCobroTick((n) => n + 1));

  // El presupuesto está en pesos: lo cobrado en locales ya viene convertido.
  const totalExecuted = cobradoFacturas + cobradoLocales.enPesos;
  /* Lo pendiente sale de las mismas filas que la pestaña "Por cobrar"
   * (facturas de venta + locales vendidos). Antes era presupuesto menos
   * cobrado, que contaba como pendiente lo que aún no se había facturado. */
  const { cuentas: cuentasLocales } = useCuentasLocales(uniqueId || undefined);
  const pendienteCobro =
    salesInvoices.reduce(
      (sum, inv) => sum + aPesos(inv.dueToPay || 0, inv.currency),
      0,
    ) +
    cuentasLocales.reduce(
      (sum, c) =>
        sum + (c.moneda === "USD" ? c.pendiente * TASA_USD_DOP : c.pendiente),
      0,
    );
  const hayCobroEnLocales = cobradoLocales.USD > 0 || cobradoLocales.DOP > 0;

  useEffect(() => {
    const fetchExpenses = async () => {
      if (selectedSection === "gastos" && division?.id) {
        setIsLoadingExpenses(true);
        try {
          /* Filtraba por `state: "PAID"`, un estado que no existe (los
           * reales son PENDING · PAST_DUE · COMPLETED · ARCHIVED), así que el
           * total de gastos de todos los proyectos salía en cero. Sin filtro
           * de estado, `toPay + totalPaid` es el gasto total en compras. */
          const params = new URLSearchParams({
            divisionId: String(division.id),
            isSell: "false",
            type: "INVOICE",
          });

          const res = await fetch(
            `/api/erp/pendingRecord?${params.toString()}`,
          );
          if (res.ok) {
            const data = await res.json();
            if (data.resume) {
              const total =
                (data.resume.toPay || 0) + (data.resume.totalPaid || 0);
              setExpensesTotal(total);
            }
          }
        } catch (error) {
          console.error("Error fetching expenses:", error);
        } finally {
          setIsLoadingExpenses(false);
        }
      }
    };
    fetchExpenses();
  }, [selectedSection, division?.id]);

  // Facturas de venta y de compra con sus líneas, para imputarlas a las partidas.
  // Se relee al cambiar de pestaña: un pago registrado en Por cobrar mueve los KPI.
  useEffect(() => {
    if (!division?.id) return;
    const cargar = async (isSell: boolean): Promise<InvoiceItem[] | null> => {
      try {
        const params = new URLSearchParams({
          divisionId: String(division.id),
          isSell: String(isSell),
          type: "INVOICE",
          ignoreDetailedData: "false",
          elements: "1000",
          page: "1",
        });
        const res = await fetch(`/api/erp/pendingRecord?${params.toString()}`);
        if (!res.ok) return null;
        const data = await res.json();
        return data.items || [];
      } catch (error) {
        console.error("Error fetching invoices for budget:", error);
        return null;
      }
    };
    void Promise.all([cargar(true), cargar(false)]).then(
      ([ventas, compras]) => {
        if (ventas) setSalesInvoices(ventas);
        if (compras) setPurchaseInvoices(compras);
      },
    );
  }, [division?.id, financeRefreshKey, selectedSection]);

  // Estado unificado para manejar todos los documentos
  const [documentDialogState, setDocumentDialogState] = useState<{
    isOpen: boolean;
    documentType: "quote" | "order" | "invoice";
    transactionType: "sale" | "purchase";
  }>({
    isOpen: false,
    documentType: "quote",
    transactionType: "sale",
  });

  const statusVariant = (
    status: string,
  ): "info" | "success" | "default" | "warning" => {
    switch (status) {
      case "planning":
        return "info";
      case "execution":
        return "success";
      case "completed":
        return "default";
      default:
        return "warning";
    }
  };

  const getStatusText = (status: string) => {
    switch (status) {
      case "planning":
        return "Planificación";
      case "execution":
        return "Ejecución";
      case "completed":
        return "Completado";
      default:
        return status;
    }
  };

  const project = division
    ? {
        id: division.id,
        name: division.name,
        client: (division.metadata?.client as string) || "Cliente Desconocido",
        location:
          (division.metadata?.location as string) || "Ubicación desconocida",
        status: (division.metadata?.status as string) || "planning",
        totalBudget: (division.metadata?.budget as number) || 0,
        executedBudget: division.monthlyExpenses || 0,
        completionPercentage:
          (division.metadata?.completionPercentage as number) || 0,
        profitMargin: (division.metadata?.profitMargin as number) || 0,
        startDate:
          (division.metadata?.startDate as string) || new Date().toISOString(),
        endDate:
          (division.metadata?.endDate as string) || new Date().toISOString(),
        budgetCategories:
          (division.metadata?.budgetCategories as unknown as Array<{
            id: string;
            name: string;
            amount: number;
            percentage: number;
          }>) || [],
        uniqueId,
      }
    : null;

  if (!project) {
    return (
      <PageBody>
        <EmptyState
          title="Proyecto no encontrado"
          description="El proyecto ya no existe o fue archivado."
          action={
            <Button variant="outline" size="sm" onClick={() => router.back()}>
              Volver
            </Button>
          }
        />
      </PageBody>
    );
  }

  // Mismo cálculo que el encabezado de la pestaña Presupuesto: gastado, no cobrado.
  const ejecucion = resumenEjecucion({
    presupuesto: {
      moneda:
        (
          division?.metadata?.presupuesto as
            { moneda?: "DOP" | "USD" } | undefined
        )?.moneda ?? "DOP",
    },
    // Con partidas, el total sale de las categorías derivadas. Proyecto heredado
    // sin partidas: metadata.budget es el presupuesto, igual que en su pestaña.
    ...(division?.metadata?.presupuesto
      ? {
          total: 0,
          importes: {},
          extras: project.budgetCategories as unknown as CategoriaPresupuesto[],
        }
      : {
          total: project.totalBudget,
          importes: Object.fromEntries(
            project.budgetCategories.map((c) => [c.id, Number(c.amount) || 0]),
          ),
        }),
    avance: avancePartidas,
  });
  const avance =
    ejecucion.presupuestado > 0
      ? (ejecucion.ejecutado / ejecucion.presupuestado) * 100
      : null;
  const excedido = avance !== null && avance > 100;

  return (
    <>
      <PageHeader
        eyebrow={project.client}
        title={project.name}
        description={
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            {project.location}
          </span>
        }
        actions={
          <>
            <Badge variant="default">
              {ETIQUETA_TIPO[tipoProyecto(division?.metadata)]}
            </Badge>
            <Badge variant={statusVariant(project.status)} dot>
              {getStatusText(project.status)}
            </Badge>
            <Button
              variant="ghost"
              size="iconSm"
              onClick={() => setIsEditModalOpen(true)}
              title="Editar proyecto"
              aria-label="Editar proyecto"
            >
              <Pencil className="h-4 w-4" strokeWidth={1.75} />
            </Button>
            <PurchaseDropdown
              onQuotationClick={() =>
                setDocumentDialogState({
                  isOpen: true,
                  documentType: "quote",
                  transactionType: "purchase",
                })
              }
              onPurchaseOrderClick={() =>
                setDocumentDialogState({
                  isOpen: true,
                  documentType: "order",
                  transactionType: "purchase",
                })
              }
              onInvoiceClick={() =>
                setDocumentDialogState({
                  isOpen: true,
                  documentType: "invoice",
                  transactionType: "purchase",
                })
              }
            />
            <SaleDropdown
              onQuotationClick={() =>
                setDocumentDialogState({
                  isOpen: true,
                  documentType: "quote",
                  transactionType: "sale",
                })
              }
              onInvoiceClick={() =>
                setDocumentDialogState({
                  isOpen: true,
                  documentType: "invoice",
                  transactionType: "sale",
                })
              }
            />
          </>
        }
      />

      <PageBody className="space-y-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KPICard
            kpi={{
              title: "Presupuesto",
              value:
                ejecucion.presupuestado > 0
                  ? money(ejecucion.presupuestado)
                  : "—",
              icon: "Wallet",
              hint:
                ejecucion.presupuestado > 0
                  ? `${project.budgetCategories.filter((c) => !c.id?.startsWith("pres-ind-")).length} partidas`
                  : "Sin presupuesto registrado",
            }}
          />
          <KPICard
            kpi={{
              title: "Cobrado al cliente",
              value: money(totalExecuted),
              icon: "TrendingUp",
              hint: hayCobroEnLocales
                ? `Facturas ${money(cobradoFacturas)} · locales ${[
                    cobradoLocales.USD > 0 &&
                      moneyIn(cobradoLocales.USD, "USD"),
                    cobradoLocales.DOP > 0 &&
                      moneyIn(cobradoLocales.DOP, "DOP"),
                  ]
                    .filter(Boolean)
                    .join(" + ")}`
                : `${salesInvoices.length} facturas de venta`,
            }}
          />
          <KPICard
            kpi={{
              title: "Avance ejecutado",
              value: avance === null ? "—" : percent(avance, 0),
              icon: "BarChart",
              hint:
                avance === null
                  ? "Necesita un presupuesto para calcularse"
                  : excedido
                    ? `Excedido por ${money(ejecucion.ejecutado - ejecucion.presupuestado)}`
                    : `Gastado ${money(ejecucion.ejecutado)} de ${money(ejecucion.presupuestado)}`,
              tone: excedido ? "danger" : undefined,
            }}
          />
          <KPICard
            kpi={{
              title: "Pendiente de cobro",
              value: money(pendienteCobro),
              icon: "Receipt",
              hint: esLocales
                ? "Facturas y locales vendidos con saldo por cobrar"
                : "Facturas de venta con saldo por cobrar",
            }}
          />
        </div>

        <TabsBar
          tabs={secciones}
          value={selectedSection}
          onChange={(seccion) => {
            setLocalBuscado("");
            setSelectedSection(seccion);
          }}
          aria-label="Secciones del proyecto"
        />

        <div className="space-y-5">
          {selectedSection === "presupuesto-general" && (
            <BudgetModule
              projectId={project?.id ?? 0}
              divisionId={division?.id ?? 0}
              categories={project?.budgetCategories}
              totalBudget={project?.totalBudget}
              divisionData={division as Division}
              avance={avancePartidas}
              onUpdate={() => {
                // Refresh division data after updating budget categories
                const fetchDivision = async () => {
                  if (!projectId) return;
                  try {
                    const res = await fetch(`/api/erp/divisions/${projectId}`);
                    if (res.ok) {
                      const data = await res.json();
                      const divData = Array.isArray(data) ? data[0] : data;
                      setDivision(divData);
                    }
                  } catch (error) {
                    console.error("Error refreshing division:", error);
                  }
                };
                fetchDivision();
              }}
            />
          )}

          {selectedSection === "facturacion" && (
            <FinancesModule
              projectId={project?.id ?? 0}
              budgetCategories={project?.budgetCategories}
              presupuesto={
                division?.metadata?.presupuesto as unknown as
                  | Presupuesto
                  | undefined
              }
              refreshTrigger={financeRefreshKey}
              onConvertSaleToInvoice={async (title, amount) => {
                const currentBudget =
                  (division?.metadata?.budget as number) || 0;
                const currentCategories =
                  (division?.metadata?.budgetCategories as unknown as Array<{
                    id: string;
                    name: string;
                    amount: number;
                    percentage: number;
                  }>) || [];
                const newCategory = {
                  id: `cat_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
                  name: title,
                  amount,
                  percentage: 0,
                };
                try {
                  const patchRes = await fetch("/api/erp/divisions", {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      id: division?.id,
                      metadata: {
                        ...division?.metadata,
                        budget: currentBudget + amount,
                        budgetCategories: [...currentCategories, newCategory],
                      },
                    }),
                  });
                  if (!patchRes.ok) {
                    throw new Error(
                      `Error al actualizar presupuesto (${patchRes.status})`,
                    );
                  }
                  const res = await fetch(`/api/erp/divisions/${projectId}`);
                  if (res.ok) {
                    const d = await res.json();
                    setDivision(Array.isArray(d) ? d[0] : d);
                  }
                } catch (error) {
                  console.error(
                    "Error updating budget on invoice conversion:",
                    error,
                  );
                }
              }}
            />
          )}

          {selectedSection === "cuentas-cobrar" && (
            <CuentasPorCobrarModule
              projectId={project?.id ?? 0}
              projectName={project?.name ?? ""}
              uniqueId={project.uniqueId || undefined}
              onVerLocal={(localId) => {
                setLocalBuscado(String(localId));
                setSelectedSection("locales");
              }}
              budgetCategories={project?.budgetCategories}
              onChanged={() => setFinanceRefreshKey((prev) => prev + 1)}
            />
          )}

          {selectedSection === "cuentas-pagar" && (
            <CuentasPorPagarModule
              projectId={project?.id ?? 0}
              projectName={project?.name ?? ""}
              budgetCategories={project?.budgetCategories}
              onChanged={() => setFinanceRefreshKey((prev) => prev + 1)}
            />
          )}

          {selectedSection === "gastos" && (
            <section className="rounded-[12px] border border-rule bg-paper">
              <header className="border-b border-rule px-5 py-4">
                <h2 className="font-display text-[0.9375rem] font-semibold tracking-[-0.01em] text-ink">
                  Gastos del proyecto
                </h2>
                <p className="mt-0.5 text-[0.8125rem] text-ink-2">
                  Suma de las facturas de compra imputadas a este proyecto.
                </p>
              </header>
              <div className="flex items-baseline justify-between gap-4 px-5 py-5">
                <span className="text-[0.8125rem] text-ink-2">
                  Total en compras
                </span>
                <span className="tabular font-display text-[1.5rem] font-semibold leading-none text-ink">
                  {isLoadingExpenses ? (
                    <Loader2
                      className="h-5 w-5 animate-spin text-ink-3"
                      aria-label="Calculando"
                    />
                  ) : (
                    money(expensesTotal)
                  )}
                </span>
              </div>
              <p className="border-t border-rule px-5 py-3 text-[0.75rem] text-ink-3">
                {expensesTotal > 0
                  ? "El desglose por partida está en la pestaña Por pagar."
                  : "Todavía no hay facturas de compra en este proyecto."}
              </p>
            </section>
          )}

          {selectedSection === "mano-obra" && (
            <PersonnelModule projectId={project?.id ?? ""} />
          )}

          {selectedSection === "locales" && (
            <LocalesSection
              projectName={division?.name || ""}
              projectId={projectId}
              projectEndDate={project.endDate}
              uniqueId={project.uniqueId}
              initialSearch={localBuscado}
            />
          )}

          {selectedSection === "clientes" && (
            <ClientesSection uniqueId={project.uniqueId} />
          )}

          {selectedSection === "factibilidad" && (
            <FactibilidadSeccion divisionId={project.id} />
          )}
          {/* Diálogo unificado para crear documentos */}
          <CreateInvoiceDialog
            isOpen={documentDialogState.isOpen}
            onClose={() =>
              setDocumentDialogState((prev) => ({ ...prev, isOpen: false }))
            }
            documentType={documentDialogState.documentType}
            transactionType={documentDialogState.transactionType}
            projectId={projectId}
            budgetCategories={project?.budgetCategories}
            presupuesto={
              (division?.metadata?.presupuesto as unknown as
                Presupuesto | undefined) ?? undefined
            }
            avance={avancePartidas}
            onCreateInvoice={async () => {
              // Budget categories are only added when a SALE quote is converted
              // to an invoice via ConvertModal → onConvertSaleToInvoice.
              // Direct document creation (purchase or sale) does not modify categories.
              setFinanceRefreshKey((prev) => prev + 1);
            }}
          />

          {/* Modal para editar proyecto */}
          <EditProjectModal
            isOpen={isEditModalOpen}
            onClose={() => setIsEditModalOpen(false)}
            divisionId={division?.id ?? 0}
            metadata={division?.metadata}
            currentData={{
              name: project?.name || "",
              client: project?.client || "",
              location: project?.location || "",
              status: project?.status || "planning",
              projectType:
                (division?.metadata?.projectType as string) || "Residencial",
              permissionCategory:
                (division?.metadata?.permissionCategory as string) || "Mayor",
              totalBudget: project?.totalBudget || 0,
              startDate: project?.startDate || "",
              endDate: project?.endDate || "",
              description: (division?.metadata?.description as string) || "",
            }}
            onSave={() => {
              const fetchDivision = async () => {
                if (!projectId) return;
                try {
                  const res = await fetch(`/api/erp/divisions/${projectId}`);
                  if (res.ok) {
                    const data = await res.json();
                    const divData = Array.isArray(data) ? data[0] : data;
                    setDivision(divData);
                  }
                } catch (error) {
                  console.error("Error refreshing division:", error);
                }
              };
              fetchDivision();
            }}
            onDelete={async () => {
              // El contexto carga las divisiones una sola vez al montar: sin
              // esto el proyecto eliminado seguía en el side-rail y en el
              // dashboard hasta recargar la página a mano.
              await refreshDivisions();
              router.push("/admin");
            }}
          />
        </div>
      </PageBody>
    </>
  );
}
