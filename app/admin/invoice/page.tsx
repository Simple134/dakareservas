"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Filter,
  Eye,
  Edit2,
  Trash2,
  Archive,
  Download,
  X,
  TrendingUp,
  ShoppingCart,
  Clock,
  Image as ImageIcon,
  History,
  Plus,
  Receipt,
} from "lucide-react";
import { PageHeader, PageBody } from "@/src/components/ui/page-header";
import { Button } from "@/src/components/ui/button";
import { Badge } from "@/src/components/ui/badge";
import { SearchInput } from "@/src/components/ui/search-input";
import { ConfirmDialog } from "@/src/components/ui/confirm-dialog";
import { Pagination } from "@/src/components/ui/pagination";
import { TabsBar } from "@/src/components/ui/tabs-bar";
import { FilterChip, FilterGroup } from "@/src/components/ui/filter-chip";
import { KPICard } from "@/src/components/dashboard/KPICard";
import { MenuButton } from "@/src/components/ui/menu-button";
import { DocumentDetailModal } from "@/src/components/dashboard/DocumentDetailModal";
import { FilePreviewModal } from "@/src/components/dashboard/FilePreviewModal";
import {
  PagosRecurrentes,
  type AccionFactura,
} from "@/src/components/dashboard/PagosRecurrentes";
import { AccionesAdjuntos } from "@/src/components/dashboard/AdjuntosFactura";
import {
  adjuntarAFactura,
  adjuntosDeMetadata,
  type Adjunto,
} from "@/src/lib/erp/adjuntos";
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from "@/src/components/ui/table";
import { money, count as fmtCount } from "@/src/lib/format";
import { cn } from "@/src/lib/utils";

type BadgeVariant =
  "default" | "outline" | "brand" | "success" | "warning" | "danger" | "info";

const DOC_TABS = [
  { id: "QUOTE", label: "Cotizaciones" },
  { id: "ORDER", label: "Órdenes" },
  { id: "INVOICE", label: "Facturas" },
  { id: "HISTORY", label: "Historial", icon: History },
] as const;

const NUEVOS_DOCUMENTOS = [
  { transaccion: "sale", documento: "quote", label: "Cotización de venta" },
  {
    transaccion: "purchase",
    documento: "quote",
    label: "Cotización de compra",
  },
  { transaccion: "sale", documento: "order", label: "Orden de venta" },
  { transaccion: "purchase", documento: "order", label: "Orden de compra" },
  { transaccion: "sale", documento: "invoice", label: "Factura de venta" },
  { transaccion: "purchase", documento: "invoice", label: "Factura de compra" },
] as const;
import type {
  InvoiceItem,
  InvoicesResponse,
  Beneficiary,
  Division,
  PaymentRecord,
} from "@/src/types/erp";
import { useErp } from "@/src/context/ErpContext";
import { partidaSecundaria } from "@/src/lib/facturas/descripcion";
import { CreateInvoiceDialog } from "@/src/components/dashboard/CreateInvoice";
import { EditInvoiceDialog } from "@/src/components/dashboard/EditInvoiceDialog";
import { generateQuotePDF } from "@/lib/generateQuotePDF";
import { generateInvoicePDF } from "@/lib/generateInvoicePDF";
import { PayInvoiceModal } from "@/src/components/dashboard/PayInvoiceModal";
import {
  PayGroupModal,
  type FacturaGrupo,
} from "@/src/components/dashboard/PayGroupModal";
import { ConvertModal } from "@/src/components/dashboard/ConvertModal";
import { fetchAdmin } from "@/src/lib/locales/fetchAdmin";
import { useAuth } from "@/src/context/AuthContext";
import { NotaIndicador } from "@/src/components/ui/nota-indicador";
import { supabase } from "@/src/lib/supabase/client";
import type { Presupuesto } from "@/src/types/presupuesto";

interface InvoiceDisplay {
  id: string;
  beneficiaryId: number;
  invoiceNumber: string;
  notes?: string;
  projectName: string;
  /** Partida de la factura, cuando difiere de la descripción. */
  partida?: string;
  clientName?: string;
  supplierName?: string;
  date: string;
  dueDate: string;
  amount: number;
  paid: number;
  dueToPay: number;
  currency?: string;
  status: string;
  type: string;
  documentType: string;
  /** Venta con comprobante fiscal ya asignado. */
  hasNcf: boolean;
  attachedFiles: Adjunto[];
  reference?: string;
  payments?: PaymentRecord[];
}

/* La misma fila de acciones se pintaba dos veces —una en la tabla de
 * escritorio y otra en la tarjeta de móvil— con seis botones duplicados en
 * cada sitio. Al extraerla, añadir o quitar una acción se hace una sola vez.
 */
type TipoNcf =
  "NORMAL" | "TAX_CREDIT" | "TAX_CREDIT_ELECTRONIC" | "CONSUMER_ELECTRONIC";
const NOMBRE_NCF: Record<TipoNcf, string> = {
  NORMAL: "Normal (FAC-)",
  TAX_CREDIT: "B01 · Crédito fiscal",
  TAX_CREDIT_ELECTRONIC: "E31 · Crédito fiscal electrónico",
  CONSUMER_ELECTRONIC: "E32 · Consumo electrónico",
};

function AccionDoc({
  label,
  onClick,
  children,
  tono = "neutro",
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  tono?: "neutro" | "peligro";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={cn(
        "rounded-[6px] p-1.5 transition-colors duration-[120ms]",
        "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-gold",
        tono === "peligro"
          ? "text-ink-3 hover:bg-danger-soft hover:text-danger"
          : "text-ink-3 hover:bg-paper-3 hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

function CasillaSeleccion({
  label,
  checked,
  indeterminate,
  onChange,
}: {
  label: string;
  checked: boolean;
  indeterminate?: boolean;
  onChange: (marcada: boolean) => void;
}) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={checked}
      ref={(el) => {
        if (el) el.indeterminate = Boolean(indeterminate);
      }}
      onChange={(e) => onChange(e.target.checked)}
      onClick={(e) => e.stopPropagation()}
      className="h-4 w-4 cursor-pointer rounded accent-[#A9780F] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
    />
  );
}

const nombreDocumento = (tipo: string | null) =>
  ({ quote: "cotización", invoice: "factura", order: "orden" })[
    (tipo ?? "").toLowerCase()
  ] ?? "documento";

function AccionesDocumento({
  invoice,
  enHistorial,
  onVer,
  onPdf,
  onEditar,
  onEliminar,
  onArchivar,
  onComprobante,
  onAdjuntar,
  onAsignarNcf,
}: {
  invoice: InvoiceDisplay;
  enHistorial: boolean;
  onVer: (i: InvoiceDisplay) => void;
  onPdf: (i: InvoiceDisplay) => void;
  onEditar: (i: InvoiceDisplay) => void;
  onEliminar: (
    id: string,
    numero: string,
    tipoDoc: string,
    conNcf?: boolean,
  ) => void;
  onArchivar: (id: string, numero: string, tipoDoc: string) => void;
  onComprobante: (url: string, nombre?: string) => void;
  onAdjuntar: (i: InvoiceDisplay, archivos: File[]) => Promise<void>;
  onAsignarNcf: (i: InvoiceDisplay, type: TipoNcf) => void;
}) {
  const faltaNcf =
    invoice.type === "sale" &&
    invoice.documentType.toLowerCase() === "invoice" &&
    !invoice.hasNcf;
  return (
    <>
      <AccionDoc label="Ver documento" onClick={() => onVer(invoice)}>
        <Eye className="h-4 w-4" strokeWidth={1.75} />
      </AccionDoc>
      <AccionDoc label="Descargar PDF" onClick={() => onPdf(invoice)}>
        <Download className="h-4 w-4" strokeWidth={1.75} />
      </AccionDoc>
      {!enHistorial && faltaNcf && (
        <MenuButton
          label={<Receipt className="h-4 w-4" strokeWidth={1.75} />}
          variant="ghost"
          size="sm"
          width="w-64"
          options={(Object.keys(NOMBRE_NCF) as TipoNcf[]).map((t) => ({
            label: NOMBRE_NCF[t],
            onSelect: () => onAsignarNcf(invoice, t),
          }))}
        />
      )}
      {!enHistorial && (
        <>
          <AccionDoc label="Editar" onClick={() => onEditar(invoice)}>
            <Edit2 className="h-4 w-4" strokeWidth={1.75} />
          </AccionDoc>
          {invoice.documentType.toLowerCase() !== "quote" && (
            <AccionDoc
              label="Archivar"
              onClick={() =>
                onArchivar(
                  invoice.id,
                  invoice.invoiceNumber,
                  invoice.documentType,
                )
              }
            >
              <Archive className="h-4 w-4" strokeWidth={1.75} />
            </AccionDoc>
          )}
        </>
      )}
      <AccionDoc
        label="Eliminar"
        tono="peligro"
        onClick={() =>
          onEliminar(
            invoice.id,
            invoice.invoiceNumber,
            invoice.documentType,
            invoice.type === "sale" && invoice.hasNcf,
          )
        }
      >
        <Trash2 className="h-4 w-4" strokeWidth={1.75} />
      </AccionDoc>
      <AccionesAdjuntos
        archivos={invoice.attachedFiles}
        onVer={onComprobante}
        onAdjuntar={
          enHistorial ? undefined : (archivos) => onAdjuntar(invoice, archivos)
        }
      />
    </>
  );
}

function mapErpToInvoice(
  erpInvoice: InvoiceItem,
  beneficiariesMap: Record<number, string> = {},
  divisions: Division[] = [],
  beneficiaryIsrMap: Record<number, number> = {},
): InvoiceDisplay {
  const beneficiaryName =
    beneficiariesMap[erpInvoice.beneficiaryId] ||
    `Beneficiario ${erpInvoice.beneficiaryId}`;
  const division = divisions.find((d) => d.id === erpInvoice.divisionId);

  let status = "pending";

  if (erpInvoice.dueToPay === 0 || erpInvoice.paid >= erpInvoice.amount) {
    status = "paid";
  } else if (erpInvoice.dueDate) {
    const dueDate = new Date(erpInvoice.dueDate);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (dueDate < today && erpInvoice.dueToPay > 0) {
      status = "overdue";
    }
  } else if (erpInvoice.state === "DRAFT" || erpInvoice.state === "PENDING") {
    status = "draft";
  }

  const attachedFiles = adjuntosDeMetadata(erpInvoice.metadata);
  let displayAmount = erpInvoice.dueToPay;
  const isPurchase = erpInvoice.isSell === 0;
  const isrRate = beneficiaryIsrMap[erpInvoice.beneficiaryId] || 0;
  if (isPurchase && isrRate > 0) {
    if (isrRate >= 0.1 && isrRate < 0.3) {
      // 10%: Full retention — ITBIS retained + ISR on subtotal
      const isrAmount = erpInvoice.subTotal * isrRate;
      const itbisRetenido = erpInvoice.taxes;
      displayAmount =
        erpInvoice.subTotal + erpInvoice.taxes - itbisRetenido - isrAmount;
    } else if (isrRate >= 0.3) {
      // 30%: ISR applied to ITBIS
      const isrAmount = erpInvoice.taxes * isrRate;
      displayAmount = erpInvoice.subTotal + erpInvoice.taxes - isrAmount;
    } else {
      // 2%: ISR on subtotal only, no ITBIS
      const isrAmount = erpInvoice.subTotal * isrRate;
      displayAmount = erpInvoice.subTotal - isrAmount;
    }
  }

  const elementTitle = erpInvoice.elements?.[0]?.comment;

  return {
    id: String(erpInvoice.id),
    beneficiaryId: erpInvoice.beneficiaryId,
    invoiceNumber: erpInvoice.taxId || `INV-${erpInvoice.id}`,
    notes: erpInvoice.notes,
    hasNcf: Boolean(erpInvoice.taxId),
    projectName:
      erpInvoice.description ||
      elementTitle ||
      division?.name ||
      "Sin proyecto",
    partida: partidaSecundaria(erpInvoice.description, elementTitle),
    clientName: erpInvoice.isSell ? beneficiaryName : undefined,
    supplierName: !erpInvoice.isSell ? beneficiaryName : undefined,
    date: erpInvoice.date
      ? new Date(erpInvoice.date).toISOString().split("T")[0]
      : new Date().toISOString().split("T")[0],
    dueDate: erpInvoice.dueDate
      ? new Date(erpInvoice.dueDate).toISOString().split("T")[0]
      : erpInvoice.date
        ? new Date(erpInvoice.date).toISOString().split("T")[0]
        : new Date().toISOString().split("T")[0],
    amount: displayAmount,
    paid: erpInvoice.paid || 0,
    dueToPay: erpInvoice.dueToPay || 0,
    currency: erpInvoice.currency,
    status: status,
    type: erpInvoice.isSell === 1 ? "sale" : "purchase",
    documentType:
      erpInvoice.type === "QUOTE"
        ? "QUOTE"
        : erpInvoice.type === "ORDER"
          ? "ORDER"
          : "INVOICE",
    attachedFiles,
    reference: erpInvoice.reference || undefined,
    payments: erpInvoice.payments || [],
  };
}

export default function InvoicesPage() {
  // useSearchParams exige un límite de Suspense para no romper el prerender.
  return (
    <Suspense fallback={null}>
      <InvoicesContent />
    </Suspense>
  );
}

/** `?tipo=compras` abre las facturas de compra con saldo; `?tipo=ventas`, las de venta. */
const FILTRO_POR_TIPO = { compras: "false", ventas: "true" } as const;

function InvoicesContent() {
  const tipo = useSearchParams().get("tipo");
  const filtroTipo =
    tipo === "compras" || tipo === "ventas" ? FILTRO_POR_TIPO[tipo] : null;
  const { divisions, isLoading: isLoadingContext } = useErp();
  const { user } = useAuth();
  const [invoices, setInvoices] = useState<InvoiceDisplay[]>([]);
  const [rawInvoices, setRawInvoices] = useState<InvoiceItem[]>([]);
  const [registrosExtra, setRegistrosExtra] = useState<InvoiceItem[]>([]);
  const [isLoadingInvoices, setIsLoadingInvoices] = useState(true);
  const [isLoadingBeneficiaries, setIsLoadingBeneficiaries] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [resume, setResume] = useState<{
    toCharge: number;
    totalCharged: number;
    toPay: number;
    totalPaid: number;
    toChargeRecordsCount: number;
    toPayRecordsCount: number;
  }>({
    toCharge: 0,
    totalCharged: 0,
    toPay: 0,
    totalPaid: 0,
    toChargeRecordsCount: 0,
    toPayRecordsCount: 0,
  });
  const [itemsPerPage] = useState(10);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedType, setSelectedType] = useState("all");
  const [selectedDocumentType, setSelectedDocumentType] = useState("all");
  const [activeTab, setActiveTab] = useState<
    "QUOTE" | "INVOICE" | "ORDER" | "HISTORY"
  >(filtroTipo ? "INVOICE" : "QUOTE");

  // History tab state
  const [historyFromDate, setHistoryFromDate] = useState(() => {
    const now = new Date();
    const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
    return firstDay.toISOString();
  });
  const [historyToDate, setHistoryToDate] = useState(() => {
    const now = new Date();
    const lastDay = new Date(
      now.getFullYear(),
      now.getMonth() + 1,
      0,
      23,
      59,
      59,
      999,
    );
    return lastDay.toISOString();
  });
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTotalPages, setHistoryTotalPages] = useState(1);
  const [historyInvoices, setHistoryInvoices] = useState<InvoiceDisplay[]>([]);
  const [historyRawInvoices, setHistoryRawInvoices] = useState<InvoiceItem[]>(
    [],
  );
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [isSellFilter, setIsSellFilter] = useState<"all" | "true" | "false">(
    filtroTipo ?? "all",
  );
  // La página sigue montada al ir de Facturas a Por pagar: se sincroniza con el enlace.
  const tipoPrevio = useRef(tipo);
  useEffect(() => {
    if (tipoPrevio.current === tipo) return;
    tipoPrevio.current = tipo;
    setActiveTab(filtroTipo ? "INVOICE" : "QUOTE");
    setIsSellFilter(filtroTipo ?? "all");
    setCurrentPage(1);
  }, [tipo, filtroTipo]);
  const [showWithImages, setShowWithImages] = useState(false);
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [beneficiariesMap, setBeneficiariesMap] = useState<
    Record<number, string>
  >({});
  const [beneficiaryIsrMap, setBeneficiaryIsrMap] = useState<
    Record<number, number>
  >({});
  const [refreshKey, setRefreshKey] = useState(0);
  // Tras pagar o editar, las facturas traídas para el panel recurrente quedan viejas.
  useEffect(() => setRegistrosExtra([]), [refreshKey]);
  const [createDialogState, setCreateDialogState] = useState<{
    isOpen: boolean;
    documentType: "invoice" | "quote" | "order";
    transactionType: "sale" | "purchase";
  }>({
    isOpen: false,
    documentType: "invoice",
    transactionType: "sale",
  });
  const [deleteModalState, setDeleteModalState] = useState<{
    isOpen: boolean;
    invoiceId: string | null;
    invoiceNumber: string | null;
    documentType: string | null;
    modo: "eliminar" | "archivar";
    conNcf: boolean;
  }>({
    isOpen: false,
    invoiceId: null,
    invoiceNumber: null,
    documentType: null,
    modo: "eliminar",
    conNcf: false,
  });
  const [isDeleting, setIsDeleting] = useState(false);
  const [viewModalState, setViewModalState] = useState<{
    isOpen: boolean;
    invoice: InvoiceDisplay | null;
  }>({
    isOpen: false,
    invoice: null,
  });

  const [seleccion, setSeleccion] = useState<{
    clave: string;
    items: InvoiceDisplay[];
  }>({ clave: "", items: [] });
  const [cargandoTodas, setCargandoTodas] = useState(false);
  const [errorTodas, setErrorTodas] = useState<string | null>(null);
  // Copia de la selección al abrir: refrescar la lista no debe cerrar el modal.
  const [grupo, setGrupo] = useState<{
    type: "sale" | "purchase";
    beneficiaryName: string;
    currency?: string;
    invoices: FacturaGrupo[];
  } | null>(null);
  const [payModalState, setPayModalState] = useState<{
    isOpen: boolean;
    invoice: InvoiceDisplay | null;
  }>({
    isOpen: false,
    invoice: null,
  });
  const [editModalState, setEditModalState] = useState<{
    isOpen: boolean;
    record: InvoiceItem | null;
  }>({
    isOpen: false,
    record: null,
  });

  const [convertModalState, setConvertModalState] = useState<{
    isOpen: boolean;
    invoiceId: string | null;
    invoiceNumber: string | null;
  }>({
    isOpen: false,
    invoiceId: null,
    invoiceNumber: null,
  });

  const [imagePreviewState, setImagePreviewState] = useState<{
    isOpen: boolean;
    imageUrl: string | null;
    fileName?: string | null;
  }>({
    isOpen: false,
    imageUrl: null,
    fileName: null,
  });

  useEffect(() => {
    const fetchBeneficiaries = async () => {
      setIsLoadingBeneficiaries(true);
      try {
        const response = await fetch("/api/erp/beneficiaries");
        if (response.ok) {
          const beneficiaries: Beneficiary[] = await response.json();
          const map: Record<number, string> = {};
          const isrMap: Record<number, number> = {};
          beneficiaries.forEach((b) => {
            map[b.id] = b.name;
            const isr = b.metadata?.isrTaxRetention;
            if (isr) {
              isrMap[b.id] = Number(isr);
            }
          });
          setBeneficiariesMap(map);
          setBeneficiaryIsrMap(isrMap);
        }
      } catch (error) {
        console.error("Error fetching beneficiaries:", error);
      } finally {
        setIsLoadingBeneficiaries(false);
      }
    };
    fetchBeneficiaries();
  }, []);

  useEffect(() => {
    const fetchInvoices = async () => {
      setIsLoadingInvoices(true);
      try {
        // Facturas: todo lo no saldado, también las vencidas (PAST_DUE); el
        // Historial muestra las COMPLETED.
        const params = new URLSearchParams({
          search: "",
          ignoreDetailedData: "false",
          state: activeTab === "INVOICE" ? "COMPLETED" : "PENDING",
          ...(activeTab === "INVOICE" && { stateMethod: "!=" }),
          amount: "0",
          type: activeTab,
          isSell: isSellFilter === "all" ? "" : isSellFilter,
          elements: String(itemsPerPage),
          page: String(currentPage),
        });

        const advancedSearch: {
          field: string;
          method: string;
          value: string;
        }[] = [];
        if (activeTab === "QUOTE" || activeTab === "ORDER") {
          advancedSearch.push({
            field: "sourcePendingRecordId",
            method: "is null",
            value: "",
          });
        }
        if (showWithImages) {
          advancedSearch.push({
            field: "$files",
            method: "is not null",
            value: "",
          });
        }
        if (advancedSearch.length > 0) {
          params.append("advancedSearch", JSON.stringify(advancedSearch));
        }

        const response = await fetch(
          `/api/erp/pendingRecord?${params.toString()}`,
        );

        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data: InvoicesResponse = await response.json();
        setRawInvoices(data.items || []);
        setTotalPages(data.totalPages || 1);
        setTotalItems(data.totalItems || 0);

        // Guardar resume data del API
        if (data.resume) {
          setResume({
            toCharge: data.resume.toCharge || 0,
            totalCharged: data.resume.totalCharged || 0,
            toPay: data.resume.toPay || 0,
            totalPaid: data.resume.totalPaid || 0,
            toChargeRecordsCount: data.resume.toChargeRecordsCount || 0,
            toPayRecordsCount: data.resume.toPayRecordsCount || 0,
          });
        }
      } catch (error) {
        console.error("❌ Error fetching invoices:", error);
      } finally {
        setIsLoadingInvoices(false);
      }
    };

    if (activeTab !== "HISTORY") {
      fetchInvoices();
    }
  }, [
    currentPage,
    itemsPerPage,
    refreshKey,
    activeTab,
    isSellFilter,
    showWithImages,
  ]);

  // Fetch history (paid) invoices
  useEffect(() => {
    if (activeTab !== "HISTORY") return;

    const fetchHistory = async () => {
      setIsLoadingHistory(true);
      try {
        const params = new URLSearchParams({
          itemsPerPage: "10",
          amountMethod: "ALL",
          amount: "0",
          fromDate: historyFromDate,
          state: "COMPLETED",
          toDate: historyToDate,
          page: String(historyPage),
        });

        const response = await fetch(
          `/api/erp/pendingRecord?${params.toString()}`,
        );

        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data: InvoicesResponse = await response.json();
        setHistoryRawInvoices(data.items || []);
        setHistoryTotalPages(data.totalPages || 1);
      } catch (error) {
        console.error("❌ Error fetching history:", error);
      } finally {
        setIsLoadingHistory(false);
      }
    };

    fetchHistory();
  }, [activeTab, historyFromDate, historyToDate, historyPage, refreshKey]);

  // Map history raw invoices to display format
  useEffect(() => {
    if (activeTab !== "HISTORY") return;
    const mapped = historyRawInvoices.map((item) =>
      mapErpToInvoice(item, beneficiariesMap, divisions, beneficiaryIsrMap),
    );
    const sorted = mapped.sort((a, b) => {
      const dateA = new Date(a.date).getTime();
      const dateB = new Date(b.date).getTime();
      return dateB - dateA;
    });
    setHistoryInvoices(sorted);
  }, [
    historyRawInvoices,
    beneficiariesMap,
    divisions,
    beneficiaryIsrMap,
    activeTab,
  ]);

  useEffect(() => {
    const mapped = rawInvoices.map((item) =>
      mapErpToInvoice(item, beneficiariesMap, divisions, beneficiaryIsrMap),
    );

    // Sort by date descending (newest first)
    const sorted = mapped.sort((a, b) => {
      const dateA = new Date(a.date).getTime();
      const dateB = new Date(b.date).getTime();
      return dateB - dateA; // Descending order
    });

    setInvoices(sorted);
  }, [rawInvoices, beneficiariesMap, divisions, beneficiaryIsrMap]);

  const isLoading =
    isLoadingInvoices || isLoadingBeneficiaries || isLoadingContext;

  const filteredInvoices = invoices.filter((invoice) => {
    const matchesSearch =
      invoice.invoiceNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
      invoice.projectName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (invoice.partida?.toLowerCase().includes(searchTerm.toLowerCase()) ??
        false) ||
      (invoice.clientName?.toLowerCase().includes(searchTerm.toLowerCase()) ??
        false) ||
      (invoice.supplierName?.toLowerCase().includes(searchTerm.toLowerCase()) ??
        false);

    const matchesType = selectedType === "all" || invoice.type === selectedType;
    const matchesDocumentType =
      selectedDocumentType === "all" ||
      invoice.documentType === selectedDocumentType;
    const matchesStatus =
      selectedStatuses.length === 0 ||
      selectedStatuses.includes(invoice.status);

    return matchesSearch && matchesType && matchesDocumentType && matchesStatus;
  });

  // Recalculate resume totals with corrected ISR (subtotal-based + ITBIS retention)
  const { correctedToPay, correctedToCharge } = (() => {
    let toPay = 0;
    let toCharge = 0;
    rawInvoices.forEach((inv) => {
      const isPurchase = inv.isSell === 0;
      const isrRate = beneficiaryIsrMap[inv.beneficiaryId] || 0;
      let amount = inv.dueToPay;
      if (isPurchase && isrRate > 0) {
        if (isrRate >= 0.1 && isrRate < 0.3) {
          // 10%: Full retention
          const isrAmount = inv.subTotal * isrRate;
          const itbisRetenido = inv.taxes;
          amount = inv.subTotal + inv.taxes - itbisRetenido - isrAmount;
        } else if (isrRate >= 0.3) {
          // 30%: ISR on ITBIS
          const isrAmount = inv.taxes * isrRate;
          amount = inv.subTotal + inv.taxes - isrAmount;
        } else {
          // 2%: ISR on subtotal only
          const isrAmount = inv.subTotal * isrRate;
          amount = inv.subTotal - isrAmount;
        }
      }
      if (isPurchase) {
        toPay += amount;
      } else {
        toCharge += amount;
      }
    });
    return { correctedToPay: toPay, correctedToCharge: toCharge };
  })();
  const totalSalesToCharge = correctedToCharge;
  const totalPurchasesToPay = correctedToPay;
  const pendingRecordsCount =
    resume.toChargeRecordsCount + resume.toPayRecordsCount;

  // La selección sobrevive al cambio de página, pero cualquier cambio de pestaña,
  // filtro, búsqueda o recarga la descarta.
  const claveVista = JSON.stringify([
    activeTab,
    isSellFilter,
    showWithImages,
    searchTerm,
    selectedType,
    selectedDocumentType,
    selectedStatuses,
    refreshKey,
  ]);
  const puedeSeleccionar = (inv: InvoiceDisplay) =>
    activeTab === "INVOICE" &&
    inv.documentType === "INVOICE" &&
    inv.dueToPay > 0;
  const elegibles = filteredInvoices.filter(puedeSeleccionar);
  const seleccionadas = seleccion.clave === claveVista ? seleccion.items : [];
  const idsSeleccionados = new Set(seleccionadas.map((i) => i.id));
  const enOtrasPaginas = seleccionadas.filter(
    (i) => !invoices.some((x) => x.id === i.id),
  ).length;
  const fijarSeleccion = (items: InvoiceDisplay[]) => {
    setErrorTodas(null);
    setSeleccion({ clave: claveVista, items });
  };
  const alternarFactura = (inv: InvoiceDisplay, marcada: boolean) =>
    fijarSeleccion(
      marcada
        ? [...seleccionadas, inv]
        : seleccionadas.filter((x) => x.id !== inv.id),
    );
  const alternarPagina = (marcada: boolean) => {
    const enPagina = new Set(elegibles.map((i) => i.id));
    fijarSeleccion(
      marcada
        ? [
            ...seleccionadas,
            ...elegibles.filter((i) => !idsSeleccionados.has(i.id)),
          ]
        : seleccionadas.filter((i) => !enPagina.has(i.id)),
    );
  };
  const mismoGrupo = (a: InvoiceDisplay, b: InvoiceDisplay) =>
    a.beneficiaryId === b.beneficiaryId &&
    a.type === b.type &&
    (a.currency ?? "DOP") === (b.currency ?? "DOP");
  const primera = seleccionadas[0];
  const motivoBloqueo = !primera
    ? null
    : seleccionadas.some((i) => i.beneficiaryId !== primera.beneficiaryId)
      ? "Mezcla clientes o proveedores distintos"
      : seleccionadas.some((i) => i.type !== primera.type)
        ? "Mezcla ventas y compras"
        : seleccionadas.some((i) => !mismoGrupo(i, primera))
          ? "Mezcla monedas distintas"
          : seleccionadas.length < 2
            ? "Selecciona al menos dos facturas"
            : null;
  const totalSeleccion = seleccionadas.reduce((s, i) => s + i.dueToPay, 0);
  // Trae del servidor todas las facturas con saldo del beneficiario, no solo las de la página.
  const seleccionarTodasDe = async (ref: InvoiceDisplay) => {
    const clave = claveVista;
    setCargandoTodas(true);
    setErrorTodas(null);
    try {
      const params = new URLSearchParams({
        search: "",
        ignoreDetailedData: "false",
        type: "INVOICE",
        beneficiaryId: String(ref.beneficiaryId),
        elements: "500",
        page: "1",
      });
      const response = await fetch(`/api/erp/pendingRecord?${params}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data: InvoicesResponse = await response.json();
      const todas = (data.items || [])
        .map((item) =>
          mapErpToInvoice(item, beneficiariesMap, divisions, beneficiaryIsrMap),
        )
        .filter(
          (i) =>
            i.dueToPay > 0 &&
            i.documentType === "INVOICE" &&
            mismoGrupo(i, ref),
        );
      // Si la vista cambió mientras cargaba, la clave ya no coincide y se descarta.
      setSeleccion({ clave, items: todas });
    } catch (error) {
      console.error("Error al cargar las facturas del beneficiario:", error);
      setErrorTodas("No se pudieron cargar las facturas del beneficiario.");
    } finally {
      setCargandoTodas(false);
    }
  };

  /* Los estados pasan de pares de clases sueltas a las variantes del sistema:
   * la misma escala que usan el dashboard y la ficha de proyecto, para que
   * «pagada» tenga el mismo verde en las tres pantallas. */
  const getStatusBadge = (
    status: string,
  ): { label: string; variant: BadgeVariant } => {
    const statusConfig: Record<
      string,
      { label: string; variant: BadgeVariant }
    > = {
      paid: { label: "Pagada", variant: "success" },
      pending: { label: "Pendiente", variant: "warning" },
      overdue: { label: "Vencida", variant: "danger" },
      draft: { label: "Borrador", variant: "default" },
    };

    return statusConfig[status] ?? statusConfig.draft;
  };

  const getTypeBadge = (
    type: string,
  ): { label: string; variant: BadgeVariant } =>
    type === "sale"
      ? { label: "Venta", variant: "success" }
      : { label: "Compra", variant: "info" };

  const toggleStatus = (status: string) => {
    setSelectedStatuses((prev) =>
      prev.includes(status)
        ? prev.filter((s) => s !== status)
        : [...prev, status],
    );
  };

  const hasActiveFilters =
    selectedType !== "all" ||
    selectedDocumentType !== "all" ||
    selectedStatuses.length > 0 ||
    searchTerm !== "";

  const clearFilters = () => {
    setSearchTerm("");
    setSelectedType("all");
    setSelectedDocumentType("all");
    setSelectedStatuses([]);
    setShowWithImages(false);
  };

  const handleCreateInvoice = (
    transactionType: "sale" | "purchase",
    documentType: "invoice" | "quote" | "order",
  ) => {
    setCreateDialogState({
      isOpen: true,
      transactionType,
      documentType,
    });
  };

  const handleInvoiceCreated = () => {
    setRefreshKey((prev) => prev + 1);
  };

  const handleAsignarNcf = async (invoice: InvoiceDisplay, type: TipoNcf) => {
    // Consume un número de la secuencia y no se puede deshacer.
    const seguro = window.confirm(
      `Se asignará el siguiente comprobante ${NOMBRE_NCF[type]} a la factura de ${invoice.clientName ?? "este cliente"}. El número queda usado y no se puede retirar. ¿Asignarlo?`,
    );
    if (!seguro) return;
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      const res = await fetch(`/api/erp/pendingRecord/${invoice.id}/ncf`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ type }),
      });
      const cuerpo = await res.json();
      if (!res.ok) throw new Error(cuerpo.error);
      setRefreshKey((prev) => prev + 1);
    } catch (error) {
      alert(
        `No se pudo asignar el NCF: ${error instanceof Error ? error.message : "error desconocido"}`,
      );
    }
  };

  const abrirConfirmacion =
    (modo: "eliminar" | "archivar") =>
    (
      invoiceId: string,
      invoiceNumber: string,
      documentType: string,
      conNcf = false,
    ) =>
      setDeleteModalState({
        isOpen: true,
        invoiceId,
        invoiceNumber,
        documentType,
        modo,
        conNcf,
      });
  const handleDeleteClick = abrirConfirmacion("eliminar");
  const handleArchiveClick = abrirConfirmacion("archivar");

  const handlePayInvoice = (invoice: InvoiceDisplay) => {
    setPayModalState({
      isOpen: true,
      invoice,
    });
    handleViewClose();
  };

  const handleDeleteConfirm = async () => {
    if (!deleteModalState.invoiceId) return;
    const eliminar = deleteModalState.modo === "eliminar";

    setIsDeleting(true);
    try {
      const response = await (eliminar ? fetchAdmin : fetch)(
        `/api/erp/pendingRecord/${deleteModalState.invoiceId}`,
        { method: eliminar ? "DELETE" : "PATCH" },
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        console.error("Error response:", errorData);
        throw new Error(
          errorData.error && eliminar
            ? errorData.error
            : errorData.details || "No se pudo completar la acción.",
        );
      }

      handleDeleteCancel();
      setRefreshKey((prev) => prev + 1);
    } catch (error) {
      console.error("❌ Error deleting invoice:", error);
      alert(
        error instanceof Error
          ? error.message
          : "No se pudo completar la acción. Intenta de nuevo.",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDeleteCancel = () => {
    setDeleteModalState((prev) => ({
      ...prev,
      isOpen: false,
      invoiceId: null,
      invoiceNumber: null,
      documentType: null,
    }));
  };

  const handleViewClick = (invoice: InvoiceDisplay) => {
    setViewModalState({
      isOpen: true,
      invoice,
    });
  };

  const handleViewClose = () => {
    setViewModalState({
      isOpen: false,
      invoice: null,
    });
  };

  // Historial carga sus documentos aparte (historyRawInvoices): se busca en ambas listas.
  const buscarRegistro = (id: string) =>
    rawInvoices.find((r) => String(r.id) === id) ??
    historyRawInvoices.find((r) => String(r.id) === id) ??
    registrosExtra.find((r) => String(r.id) === id);

  // Factura de un pago recurrente: puede no estar en la página cargada.
  const accionFacturaRecurrente = async (id: number, accion: AccionFactura) => {
    let registro = buscarRegistro(String(id));
    if (!registro) {
      const res = await fetch(`/api/erp/pendingRecord/${id}`);
      if (!res.ok) {
        alert("No se pudo abrir la factura.");
        return;
      }
      registro = (await res.json()) as InvoiceItem;
      const nuevo = registro;
      setRegistrosExtra((prev) => [
        ...prev.filter((r) => r.id !== nuevo.id),
        nuevo,
      ]);
    }
    const factura = mapErpToInvoice(
      registro,
      beneficiariesMap,
      divisions,
      beneficiaryIsrMap,
    );
    if (accion === "ver") handleViewClick(factura);
    else if (accion === "pagar") handlePayInvoice(factura);
    else if (accion === "editar")
      setEditModalState({ isOpen: true, record: registro });
    else handleDownloadPDF(factura, registro);
  };

  const handleEditClick = (invoice: InvoiceDisplay) => {
    const fullRecord = buscarRegistro(invoice.id);
    if (fullRecord) {
      setEditModalState({
        isOpen: true,
        record: fullRecord,
      });
    }
  };

  const handleAdjuntar = async (invoice: InvoiceDisplay, archivos: File[]) => {
    await adjuntarAFactura(invoice.id, archivos);
    setRefreshKey((prev) => prev + 1);
  };

  const handleEditClose = () => {
    setEditModalState({
      isOpen: false,
      record: null,
    });
  };

  const handleConvertRecord = async (
    invoiceId: string,
    newType: "ORDER" | "INVOICE",
    metadata?: {
      files: { s3Key: string; fileName: string }[];
      reference?: string;
    },
  ) => {
    try {
      // 1. Buscar el registro original completo
      const originalRecord = rawInvoices.find(
        (r) => String(r.id) === invoiceId,
      );
      if (!originalRecord) {
        throw new Error("No se encontró el registro original");
      }

      // 2. Si no tiene elements, obtenerlos del API
      let recordWithElements = originalRecord;
      if (!originalRecord.elements || originalRecord.elements.length === 0) {
        const detailsResponse = await fetch(
          `/api/erp/pendingRecord/${originalRecord.id}`,
        );
        if (detailsResponse.ok) {
          recordWithElements = await detailsResponse.json();
        }
      }

      // 3. Crear el nuevo registro con los datos del original
      const createFromData = {
        description: recordWithElements.description,
        notes: recordWithElements.notes,
        divisionId: recordWithElements.divisionId,
        beneficiaryId: recordWithElements.beneficiaryId,
        type: newType,
        isSell: Boolean(recordWithElements.isSell), // Convertir 0/1 a boolean
        date: recordWithElements.date,
        dueDate: recordWithElements.dueDate,
        currency: recordWithElements.currency,
        generateTaxId: "none",
        taxId: "",
        updatePrices: false,
        createFirstInvoice: false,
        sourcePendingRecordId: recordWithElements.id,
        clientdata:
          typeof recordWithElements.clientdata === "object" &&
          recordWithElements.clientdata !== null
            ? recordWithElements.clientdata
            : undefined,
        metadata: {
          ...(recordWithElements.metadata || {}),
          ...(metadata ? { files: metadata.files } : {}),
        },
        ...(metadata?.reference ? { reference: metadata.reference } : {}),
        elements:
          recordWithElements.elements?.map((el) => ({
            description: el.description,
            unit: el.unit,
            quantity: el.quantity,
            price: el.price,
            variation: el.variation,
            ...(el.resourceId ? { resourceId: el.resourceId } : {}), // ← Solo incluir si existe
            taxes: el.taxes?.map((tax) => ({ taxRateId: tax.taxRateId })) ?? [],
          })) ?? [],
      };

      const response = await fetch(`/api/erp/pendingRecord`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(createFromData),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.details || "Error al convertir el documento");
      }
      const creado = await response.json().catch(() => null);
      if (creado?.data?.aviso) alert(creado.data.aviso);

      // 4. Refresh list
      setRefreshKey((prev) => prev + 1);
    } catch (error) {
      console.error("❌ Error converting record:", error);
      alert(
        error instanceof Error
          ? error.message
          : "Error al convertir el documento.",
      );
    }
  };

  const handleDownloadPDF = async (
    invoice: InvoiceDisplay,
    registro?: InvoiceItem,
  ) => {
    try {
      const fullRecord = registro ?? buscarRegistro(invoice.id);
      if (!fullRecord) {
        throw new Error("No se pudo encontrar el registro completo");
      }

      // Fetch full details including elements if not present
      let recordWithElements = fullRecord;
      if (!fullRecord.elements || fullRecord.elements.length === 0) {
        const detailsResponse = await fetch(
          `/api/erp/pendingRecord/${fullRecord.id}`,
        );
        if (detailsResponse.ok) {
          recordWithElements = await detailsResponse.json();
        }
      }

      // Fetch beneficiary details
      const beneficiaryResponse = await fetch(
        `/api/erp/beneficiaries?withContacts=true`,
      );
      let beneficiary = null;
      if (beneficiaryResponse.ok) {
        const beneficiaries = await beneficiaryResponse.json();
        beneficiary =
          beneficiaries.find(
            (b: Beneficiary) => b.id === fullRecord.beneficiaryId,
          ) || null;
      }

      // Check if it's a purchase record with ISR retention
      const isPurchase = recordWithElements.isSell === 0;
      const isrRate = beneficiary?.metadata?.isrTaxRetention
        ? Number(beneficiary.metadata.isrTaxRetention)
        : 0;
      const hasRetention = isPurchase && isrRate > 0;

      // Generate PDF directly, automatically applying retention if present
      await generatePDFForRecord(
        recordWithElements,
        beneficiary,
        hasRetention,
        hasRetention ? isrRate : 0,
      );
    } catch (error) {
      console.error("❌ Error generating PDF:", error);
      alert(
        error instanceof Error
          ? error.message
          : "Error al generar el PDF. Por favor, intenta de nuevo.",
      );
    }
  };

  const generatePDFForRecord = async (
    recordWithElements: InvoiceItem,
    beneficiary: Beneficiary | null,
    applyRetention: boolean,
    retentionRate: number,
  ) => {
    // Check if it is a Local Quotation
    const isLocalQuotation =
      (recordWithElements.reference &&
        recordWithElements.reference.toLowerCase().includes("local")) ||
      (typeof recordWithElements.clientdata !== "string" &&
        recordWithElements.clientdata?.quotationType === "LOCAL_COMMERCIAL");
    if (
      isLocalQuotation &&
      recordWithElements.clientdata &&
      typeof recordWithElements.clientdata !== "string"
    ) {
      // Parse local specific data
      const clientData = recordWithElements.clientdata;
      let localInfo;
      let paymentPlan;

      try {
        localInfo =
          typeof clientData.localInfo === "string"
            ? JSON.parse(clientData.localInfo)
            : clientData.localInfo;

        paymentPlan =
          typeof clientData.paymentPlan === "string"
            ? JSON.parse(clientData.paymentPlan)
            : clientData.paymentPlan;
      } catch (e) {
        console.error("Error parsing local data:", e);
        throw new Error("Datos de cotización de local inválidos");
      }

      const { generateLocalQuotePDF } =
        await import("@/src/lib/generateLocalQuotePDF");

      // Get project name
      const division = divisions.find(
        (d) => d.id === recordWithElements.divisionId,
      );
      await generateLocalQuotePDF({
        localData: {
          id: Number(clientData.localId),
          level: localInfo.level,
          area_mt2: localInfo.area,
          price_per_mt2: localInfo.pricePerM2,
          total_value: localInfo.totalValue,
          status: "DISPONIBLE",
        },
        beneficiary,
        projectName: division?.name || "",
        paymentPlan: paymentPlan,
        quotationDate: recordWithElements.date,
      });
    } else {
      const division = divisions.find(
        (d) => d.id === recordWithElements.divisionId,
      );
      const projectName = division?.name || "";
      const category = recordWithElements.elements?.[0]?.comment || "";

      if (recordWithElements.type === "INVOICE") {
        await generateInvoicePDF({
          invoice: recordWithElements,
          beneficiary,
          elements: recordWithElements.elements || [],
          payments: recordWithElements.payments || [],
          isSell: recordWithElements.isSell === 1,
          userName: user?.user_metadata?.full_name || user?.email || "",
          applyRetention,
          retentionRate,
          projectName,
          category,
          presupuesto: division?.metadata?.presupuesto as unknown as
            Presupuesto | undefined,
        });
      } else {
        await generateQuotePDF({
          quote: recordWithElements,
          beneficiary,
          elements: recordWithElements.elements || [],
          documentType: recordWithElements.type as "QUOTE" | "ORDER",
          isSell: recordWithElements.isSell === 1,
          userName: user?.user_metadata?.full_name || user?.email || "",
          applyRetention,
          retentionRate,
          projectName,
          category,
        });
      }
    }
  };

  const TITULO: Record<string, { title: string; description: string }> = {
    QUOTE: {
      title: "Cotizaciones",
      description:
        "Propuestas emitidas y recibidas, antes de convertirse en orden o factura.",
    },
    ORDER: {
      title: "Órdenes",
      description: "Órdenes de compra y de venta en curso.",
    },
    INVOICE: {
      title: "Facturas",
      description: "Documentos fiscales de venta y de compra.",
    },
    HISTORY: {
      title: "Historial",
      description:
        "Todos los documentos del período, incluidos los cerrados y archivados.",
    },
  };

  const porPagar = tipo === "compras" && activeTab === "INVOICE";
  const encabezado = porPagar
    ? {
        title: "Por pagar",
        description: "Facturas de compra con saldo pendiente a proveedores.",
      }
    : (TITULO[activeTab] ?? TITULO.INVOICE);

  return (
    <>
      <PageHeader
        title={encabezado.title}
        description={encabezado.description}
        actions={
          <MenuButton
            label="Crear documento"
            icon={Plus}
            variant="default"
            options={NUEVOS_DOCUMENTOS.map((opcion) => ({
              label: opcion.label,
              icon: opcion.transaccion === "sale" ? TrendingUp : ShoppingCart,
              tone: opcion.transaccion === "sale" ? "success" : "info",
              onSelect: () =>
                handleCreateInvoice(opcion.transaccion, opcion.documento),
            }))}
          />
        }
      />

      <PageBody className="space-y-5">
        <TabsBar
          tabs={DOC_TABS}
          value={activeTab}
          onChange={(id) => {
            setActiveTab(id);
            if (id === "HISTORY") setHistoryPage(1);
          }}
          aria-label="Tipos de documento"
        />

        {/* KPIs — en Historial el rango de fechas ocupa su sitio */}
        {activeTab !== "HISTORY" ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <KPICard
              loading={isLoading}
              kpi={{
                title: "Ventas por cobrar",
                value: money(totalSalesToCharge),
                icon: "TrendingUp",
                hint: "Saldo pendiente de clientes",
              }}
            />
            <KPICard
              loading={isLoading}
              kpi={{
                title: "Compras por pagar",
                value: money(totalPurchasesToPay),
                icon: "Wallet",
                hint: "Saldo pendiente a proveedores",
              }}
            />
            <KPICard
              loading={isLoading}
              kpi={{
                title: "Documentos pendientes",
                value: fmtCount(pendingRecordsCount),
                icon: "Receipt",
                hint: "Sin saldar en esta vista",
              }}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 rounded-[12px] border border-rule bg-paper p-4 sm:grid-cols-2 sm:max-w-lg">
            <div>
              <label htmlFor="desde" className="eyebrow mb-1.5 block">
                Desde
              </label>
              <input
                id="desde"
                type="date"
                value={historyFromDate.split("T")[0]}
                onChange={(e) => {
                  const d = new Date(e.target.value + "T04:00:00.000Z");
                  setHistoryFromDate(d.toISOString());
                  setHistoryPage(1);
                }}
                className="tabular h-10 w-full rounded-[8px] border border-rule-strong bg-paper px-3 text-[0.8125rem] text-ink transition-colors duration-[120ms] hover:border-ink-3 focus:border-gold focus:outline-2 focus:outline-offset-[-1px] focus:outline-gold"
              />
            </div>
            <div>
              <label htmlFor="hasta" className="eyebrow mb-1.5 block">
                Hasta
              </label>
              <input
                id="hasta"
                type="date"
                value={historyToDate.split("T")[0]}
                onChange={(e) => {
                  const d = new Date(e.target.value + "T23:59:59.999Z");
                  setHistoryToDate(d.toISOString());
                  setHistoryPage(1);
                }}
                className="tabular h-10 w-full rounded-[8px] border border-rule-strong bg-paper px-3 text-[0.8125rem] text-ink transition-colors duration-[120ms] hover:border-ink-3 focus:border-gold focus:outline-2 focus:outline-offset-[-1px] focus:outline-gold"
              />
            </div>
          </div>
        )}

        {porPagar && (
          <PagosRecurrentes
            onAccionFactura={accionFacturaRecurrente}
            refreshKey={refreshKey}
            onCambio={() => setRefreshKey((k) => k + 1)}
          />
        )}

        {/* Búsqueda y filtros */}
        {activeTab !== "HISTORY" && (
          <section className="space-y-4 rounded-[12px] border border-rule bg-paper p-4">
            <div className="flex flex-col gap-2 sm:flex-row">
              <SearchInput
                className="flex-1"
                value={searchTerm}
                onValueChange={setSearchTerm}
                placeholder="Buscar por número, proyecto, cliente o proveedor…"
              />
              <Button
                variant={isFilterOpen ? "secondary" : "outline"}
                onClick={() => setIsFilterOpen(!isFilterOpen)}
              >
                <Filter className="mr-1.5 h-4 w-4" strokeWidth={1.75} />
                Filtros
                {(hasActiveFilters || showWithImages) && (
                  <span className="tabular ml-1.5 rounded-full bg-gold-soft px-1.5 text-[0.6875rem] font-semibold text-gold-strong">
                    {(selectedType !== "all" ? 1 : 0) +
                      (selectedDocumentType !== "all" ? 1 : 0) +
                      selectedStatuses.length +
                      (showWithImages ? 1 : 0)}
                  </span>
                )}
              </Button>
            </div>

            {/* Filtros activos: cada uno se quita pulsándolo */}
            {(hasActiveFilters || showWithImages) && (
              <div className="flex flex-wrap gap-1.5">
                {selectedType !== "all" && (
                  <FilterChip active onClick={() => setSelectedType("all")}>
                    {selectedType === "sale" ? "Ventas" : "Compras"}
                    <X className="h-3 w-3" />
                  </FilterChip>
                )}
                {selectedDocumentType !== "all" && (
                  <FilterChip
                    active
                    onClick={() => setSelectedDocumentType("all")}
                  >
                    {selectedDocumentType === "quote"
                      ? "Cotizaciones"
                      : selectedDocumentType === "order"
                        ? "Órdenes"
                        : "Facturas"}
                    <X className="h-3 w-3" />
                  </FilterChip>
                )}
                {showWithImages && (
                  <FilterChip active onClick={() => setShowWithImages(false)}>
                    Con comprobante
                    <X className="h-3 w-3" />
                  </FilterChip>
                )}
                {selectedStatuses.map((status) => (
                  <FilterChip
                    key={status}
                    active
                    onClick={() => toggleStatus(status)}
                  >
                    {getStatusBadge(status).label}
                    <X className="h-3 w-3" />
                  </FilterChip>
                ))}
              </div>
            )}

            {isFilterOpen && (
              <div className="grid gap-5 border-t border-rule pt-4 md:grid-cols-3">
                <FilterGroup label="Transacción" icon={TrendingUp}>
                  <FilterChip
                    active={isSellFilter === "all"}
                    onClick={() => setIsSellFilter("all")}
                  >
                    Todas
                  </FilterChip>
                  <FilterChip
                    icon={TrendingUp}
                    active={isSellFilter === "true"}
                    onClick={() => setIsSellFilter("true")}
                  >
                    Ventas
                  </FilterChip>
                  <FilterChip
                    icon={ShoppingCart}
                    active={isSellFilter === "false"}
                    onClick={() => setIsSellFilter("false")}
                  >
                    Compras
                  </FilterChip>
                </FilterGroup>

                <FilterGroup label="Estado" icon={Clock}>
                  {(["paid", "pending", "overdue", "draft"] as const).map(
                    (estado) => (
                      <FilterChip
                        key={estado}
                        active={selectedStatuses.includes(estado)}
                        count={
                          invoices.filter((i) => i.status === estado).length
                        }
                        onClick={() => toggleStatus(estado)}
                      >
                        {getStatusBadge(estado).label}
                      </FilterChip>
                    ),
                  )}
                </FilterGroup>

                <FilterGroup label="Extras" icon={ImageIcon}>
                  <FilterChip
                    icon={ImageIcon}
                    active={showWithImages}
                    onClick={() => setShowWithImages(!showWithImages)}
                  >
                    Con comprobante
                  </FilterChip>
                </FilterGroup>

                <div className="md:col-span-3">
                  <Button variant="ghost" size="sm" onClick={clearFilters}>
                    <X className="mr-1.5 h-3.5 w-3.5" />
                    Limpiar filtros
                  </Button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Listado */}
        <section className="overflow-hidden rounded-[12px] border border-rule bg-paper">
          <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule px-4 py-3">
            <h2 className="font-display text-[0.9375rem] font-semibold tracking-[-0.01em] text-ink">
              {encabezado.title}
            </h2>
            <p className="tabular text-[0.75rem] text-ink-3">
              {fmtCount(
                (activeTab === "HISTORY" ? historyInvoices : filteredInvoices)
                  .length,
              )}{" "}
              documentos
            </p>
          </header>

          {/* Móvil: la tabla de nueve columnas no cabe por debajo de md. */}
          <ul className="divide-y divide-rule md:hidden">
            {(activeTab === "HISTORY" ? isLoadingHistory : isLoading) ? (
              Array.from({ length: 3 }).map((_, idx) => (
                <li key={idx} className="space-y-2 px-4 py-3" aria-busy>
                  <div className="h-3 w-24 animate-pulse rounded bg-paper-3" />
                  <div className="h-3 w-40 animate-pulse rounded bg-paper-3" />
                  <div className="h-3 w-20 animate-pulse rounded bg-paper-3" />
                </li>
              ))
            ) : (activeTab === "HISTORY" ? historyInvoices : filteredInvoices)
                .length === 0 ? (
              <li className="px-4 py-10 text-center text-[0.8125rem] text-ink-3">
                No se encontraron documentos.
              </li>
            ) : (
              (activeTab === "HISTORY"
                ? historyInvoices
                : filteredInvoices
              ).map((invoice) => {
                const statusBadge = getStatusBadge(invoice.status);
                const typeBadge = getTypeBadge(invoice.type);
                return (
                  <li key={invoice.id} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      {puedeSeleccionar(invoice) && (
                        <CasillaSeleccion
                          label={`Seleccionar factura ${invoice.invoiceNumber}`}
                          checked={idsSeleccionados.has(invoice.id)}
                          onChange={(m) => alternarFactura(invoice, m)}
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="tabular flex items-center gap-1 truncate text-[0.8125rem] font-medium text-ink">
                          {invoice.invoiceNumber}
                          <NotaIndicador
                            nota={invoice.notes}
                            titulo="Nota de la factura"
                          />
                        </p>
                        <p className="truncate text-[0.75rem] text-ink-3">
                          {invoice.projectName}
                        </p>
                        {invoice.partida && (
                          <p className="truncate text-[0.75rem] text-ink-3">
                            {invoice.partida}
                          </p>
                        )}
                      </div>
                      <Badge variant={typeBadge.variant}>
                        {typeBadge.label}
                      </Badge>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-3">
                      <span
                        className={cn(
                          "tabular font-mono text-[0.8125rem] font-semibold",
                          invoice.type === "sale" ? "text-success" : "text-ink",
                        )}
                      >
                        {invoice.type === "sale" ? "+" : "−"}
                        {money(invoice.amount)}
                      </span>
                      <Badge variant={statusBadge.variant} dot>
                        {statusBadge.label}
                      </Badge>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-3 text-[0.75rem] text-ink-3">
                      <span className="truncate">
                        {invoice.clientName || invoice.supplierName}
                      </span>
                      <span className="tabular shrink-0">{invoice.date}</span>
                    </div>
                    <div className="mt-2.5 flex items-center gap-0.5 border-t border-rule pt-2">
                      <AccionesDocumento
                        invoice={invoice}
                        enHistorial={activeTab === "HISTORY"}
                        onVer={handleViewClick}
                        onPdf={handleDownloadPDF}
                        onEditar={handleEditClick}
                        onEliminar={handleDeleteClick}
                        onArchivar={handleArchiveClick}
                        onAsignarNcf={handleAsignarNcf}
                        onAdjuntar={handleAdjuntar}
                        onComprobante={(url, nombre) =>
                          setImagePreviewState({
                            isOpen: true,
                            imageUrl: url,
                            fileName: nombre,
                          })
                        }
                      />
                    </div>
                  </li>
                );
              })
            )}
          </ul>

          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  {activeTab === "INVOICE" && (
                    <TableHead className="w-10">
                      <CasillaSeleccion
                        label="Seleccionar todas las facturas con saldo"
                        checked={
                          elegibles.length > 0 &&
                          elegibles.every((i) => idsSeleccionados.has(i.id))
                        }
                        indeterminate={
                          elegibles.some((i) => idsSeleccionados.has(i.id)) &&
                          !elegibles.every((i) => idsSeleccionados.has(i.id))
                        }
                        onChange={alternarPagina}
                      />
                    </TableHead>
                  )}
                  <TableHead>Número</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Proyecto</TableHead>
                  <TableHead>Cliente / Proveedor</TableHead>
                  <TableHead>Fecha</TableHead>
                  <TableHead>Vencimiento</TableHead>
                  <TableHead numeric>Monto</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead className="text-right">Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(activeTab === "HISTORY" ? isLoadingHistory : isLoading) ? (
                  Array.from({ length: 5 }).map((_, idx) => (
                    <TableRow key={idx} aria-busy>
                      {Array.from({
                        length: activeTab === "INVOICE" ? 10 : 9,
                      }).map((__, j) => (
                        <TableCell key={j}>
                          <div className="h-3 w-full animate-pulse rounded bg-paper-3" />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : (activeTab === "HISTORY"
                    ? historyInvoices
                    : filteredInvoices
                  ).length === 0 ? (
                  <TableEmpty colSpan={activeTab === "INVOICE" ? 10 : 9}>
                    No se encontraron documentos con estos filtros.
                  </TableEmpty>
                ) : (
                  (activeTab === "HISTORY"
                    ? historyInvoices
                    : filteredInvoices
                  ).map((invoice) => {
                    const statusBadge = getStatusBadge(invoice.status);
                    const typeBadge = getTypeBadge(invoice.type);
                    return (
                      <TableRow
                        key={invoice.id}
                        data-state={
                          idsSeleccionados.has(invoice.id)
                            ? "selected"
                            : undefined
                        }
                      >
                        {activeTab === "INVOICE" && (
                          <TableCell className="w-10">
                            {puedeSeleccionar(invoice) && (
                              <CasillaSeleccion
                                label={`Seleccionar factura ${invoice.invoiceNumber}`}
                                checked={idsSeleccionados.has(invoice.id)}
                                onChange={(m) => alternarFactura(invoice, m)}
                              />
                            )}
                          </TableCell>
                        )}
                        <TableCell className="tabular text-[0.8125rem] font-medium text-ink">
                          {invoice.invoiceNumber}
                          <NotaIndicador
                            nota={invoice.notes}
                            titulo="Nota de la factura"
                          />
                        </TableCell>
                        <TableCell>
                          <Badge variant={typeBadge.variant}>
                            {typeBadge.label}
                          </Badge>
                        </TableCell>
                        <TableCell className="max-w-48 truncate text-[0.8125rem] text-ink-2">
                          {invoice.projectName}
                          {invoice.partida && (
                            <span className="block truncate text-[0.75rem] text-ink-3">
                              {invoice.partida}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="max-w-48 truncate text-[0.8125rem] text-ink-2">
                          {invoice.clientName || invoice.supplierName}
                        </TableCell>
                        <TableCell className="tabular text-[0.8125rem] text-ink-2">
                          {invoice.date}
                        </TableCell>
                        <TableCell className="tabular text-[0.8125rem] text-ink-2">
                          {invoice.dueDate}
                        </TableCell>
                        <TableCell
                          numeric
                          className={cn(
                            "text-[0.8125rem] font-semibold",
                            invoice.type === "sale"
                              ? "text-success"
                              : "text-ink",
                          )}
                        >
                          {invoice.type === "sale" ? "+" : "−"}
                          {money(invoice.amount)}
                        </TableCell>
                        <TableCell>
                          <Badge variant={statusBadge.variant} dot>
                            {statusBadge.label}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center justify-end gap-0.5">
                            <AccionesDocumento
                              invoice={invoice}
                              enHistorial={activeTab === "HISTORY"}
                              onVer={handleViewClick}
                              onPdf={handleDownloadPDF}
                              onEditar={handleEditClick}
                              onEliminar={handleDeleteClick}
                              onArchivar={handleArchiveClick}
                              onAsignarNcf={handleAsignarNcf}
                              onAdjuntar={handleAdjuntar}
                              onComprobante={(url, nombre) =>
                                setImagePreviewState({
                                  isOpen: true,
                                  imageUrl: url,
                                  fileName: nombre,
                                })
                              }
                            />
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>

          {activeTab !== "HISTORY" && (
            <Pagination
              page={currentPage}
              totalPages={totalPages}
              totalItems={totalItems}
              perPage={itemsPerPage}
              noun="documentos"
              onPageChange={setCurrentPage}
            />
          )}
          {activeTab === "HISTORY" && (
            <Pagination
              page={historyPage}
              totalPages={historyTotalPages}
              noun="documentos"
              onPageChange={setHistoryPage}
            />
          )}
        </section>

        {seleccionadas.length > 0 && (
          <div
            role="region"
            aria-label="Selección de facturas"
            className="sticky bottom-4 z-20 flex flex-wrap items-center gap-3 rounded-[12px] border border-rule-strong bg-paper px-4 py-3 shadow-lg"
          >
            <p className="tabular text-[0.8125rem] text-ink">
              {fmtCount(seleccionadas.length)}{" "}
              {seleccionadas.length === 1 ? "factura" : "facturas"} ·{" "}
              <span className="font-semibold">
                {money(totalSeleccion)} pendiente
              </span>
              {enOtrasPaginas > 0 &&
                ` · ${fmtCount(enOtrasPaginas)} en otras páginas`}
            </p>
            {errorTodas && (
              <p role="alert" className="text-[0.75rem] text-danger">
                {errorTodas}
              </p>
            )}
            {motivoBloqueo && (
              <p role="status" className="text-[0.75rem] text-danger">
                {motivoBloqueo}
              </p>
            )}
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {primera && (
                <Button
                  variant="outline"
                  disabled={cargandoTodas}
                  onClick={() => seleccionarTodasDe(primera)}
                >
                  {cargandoTodas
                    ? "Cargando…"
                    : `Seleccionar todas de ${primera.clientName ?? primera.supplierName}`}
                </Button>
              )}
              <Button variant="outline" onClick={() => fijarSeleccion([])}>
                Limpiar
              </Button>
              <Button
                disabled={Boolean(motivoBloqueo)}
                onClick={() =>
                  setGrupo({
                    type: primera.type as "sale" | "purchase",
                    beneficiaryName: (primera.clientName ??
                      primera.supplierName) as string,
                    currency: primera.currency,
                    invoices: seleccionadas.map((i) => ({
                      id: Number(i.id),
                      invoiceNumber: i.invoiceNumber,
                      date: i.date,
                      dueToPay: i.dueToPay,
                    })),
                  })
                }
              >
                Pagar en grupo
              </Button>
            </div>
          </div>
        )}

        {grupo && (
          <PayGroupModal
            isOpen
            onClose={() => setGrupo(null)}
            {...grupo}
            onSuccess={() => {
              setGrupo(null);
              setRefreshKey((prev) => prev + 1);
            }}
            onPartial={() => setRefreshKey((prev) => prev + 1)}
          />
        )}

        <CreateInvoiceDialog
          isOpen={createDialogState.isOpen}
          onClose={() =>
            setCreateDialogState((prev) => ({ ...prev, isOpen: false }))
          }
          documentType={createDialogState.documentType}
          transactionType={createDialogState.transactionType}
          onCreateInvoice={handleInvoiceCreated}
        />
      </PageBody>

      {/* Delete Confirmation Modal */}
      <ConfirmDialog
        open={deleteModalState.isOpen}
        title={
          deleteModalState.modo === "archivar"
            ? "Archivar documento"
            : `Eliminar ${nombreDocumento(deleteModalState.documentType)}`
        }
        description={
          deleteModalState.modo === "archivar" ? (
            <>
              El documento{" "}
              <span className="tabular font-semibold text-ink">
                {deleteModalState.invoiceNumber}
              </span>{" "}
              deja de aparecer en el listado. No se borra: sigue en el
              historial, porque es un documento fiscal.
            </>
          ) : (
            <>
              <span className="tabular font-semibold text-ink">
                {deleteModalState.invoiceNumber}
              </span>{" "}
              se borra por completo, junto con sus líneas, pagos registrados y
              adjuntos. No se puede deshacer.
              {deleteModalState.conNcf &&
                ` El NCF ${deleteModalState.invoiceNumber} queda sin usar en la secuencia.`}
            </>
          )
        }
        confirmLabel={
          deleteModalState.modo === "archivar" ? "Archivar" : "Eliminar"
        }
        pendingLabel={
          deleteModalState.modo === "archivar" ? "Archivando…" : "Eliminando…"
        }
        pending={isDeleting}
        onConfirm={handleDeleteConfirm}
        onCancel={handleDeleteCancel}
      />

      <DocumentDetailModal
        open={viewModalState.isOpen}
        onClose={handleViewClose}
        invoice={viewModalState.invoice}
        onEdit={(invoice) => {
          handleViewClose();
          handleEditClick(invoice as InvoiceDisplay);
        }}
        onPay={(invoice) => handlePayInvoice(invoice as InvoiceDisplay)}
        onConvertToOrder={(invoice) => {
          handleConvertRecord(invoice.id, "ORDER");
          handleViewClose();
        }}
        onConvertToInvoice={(invoice) => {
          handleViewClose();
          setConvertModalState({
            isOpen: true,
            invoiceId: invoice.id,
            invoiceNumber: invoice.invoiceNumber,
          });
        }}
      />

      {/* Edit Invoice Modal */}
      {editModalState.isOpen && editModalState.record && (
        <EditInvoiceDialog
          isOpen={editModalState.isOpen}
          onClose={handleEditClose}
          record={editModalState.record}
          onUpdate={handleInvoiceCreated}
        />
      )}

      {/* Pay Invoice Modal */}
      {payModalState.isOpen && payModalState.invoice && (
        <PayInvoiceModal
          isOpen={payModalState.isOpen}
          onClose={() => setPayModalState({ isOpen: false, invoice: null })}
          invoice={{
            id: payModalState.invoice.id,
            invoiceNumber: payModalState.invoice.invoiceNumber,
            clientName: payModalState.invoice.clientName,
            supplierName: payModalState.invoice.supplierName,
            amount: payModalState.invoice.amount,
            paid: payModalState.invoice.paid,
            dueToPay: payModalState.invoice.dueToPay,
            type: payModalState.invoice.type as "sale" | "purchase",
            reference: payModalState.invoice.reference,
            currency: payModalState.invoice.currency,
          }}
          onPaymentSuccess={() => {
            setRefreshKey((prev) => prev + 1);
            setPayModalState({ isOpen: false, invoice: null });
          }}
        />
      )}

      {/* Convert Modal (Order -> Invoice) */}
      {convertModalState.isOpen && (
        <ConvertModal
          isOpen={convertModalState.isOpen}
          onClose={() =>
            setConvertModalState({
              isOpen: false,
              invoiceId: null,
              invoiceNumber: null,
            })
          }
          invoiceNumber={convertModalState.invoiceNumber || ""}
          onConfirm={async (convertData) => {
            if (convertModalState.invoiceId) {
              await handleConvertRecord(
                convertModalState.invoiceId,
                "INVOICE",
                convertData,
              );
            }
          }}
        />
      )}
      {/* File Preview Modal */}
      <FilePreviewModal
        open={imagePreviewState.isOpen}
        onClose={() =>
          setImagePreviewState({
            isOpen: false,
            imageUrl: null,
            fileName: null,
          })
        }
        fileUrl={imagePreviewState.imageUrl}
        fileName={imagePreviewState.fileName}
      />
    </>
  );
}
