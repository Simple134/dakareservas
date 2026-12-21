"use client";
import { DolarHoyModal } from "@/src/components/dashboard/DolarHoyModal";
import { KPICard, KPI } from "@/src/components/dashboard/KPICard";
import { ProjectCard } from "@/src/components/dashboard/ProjectCard";
import { ProjectChart } from "@/src/components/dashboard/ProjectChart";
import { BenefitsCard } from "@/src/components/dashboard/BenefitsCard";
import { PageHeader, PageBody } from "@/src/components/ui/page-header";
import { Button } from "@/src/components/ui/button";
import { useMemo, useState } from "react";
import { Plus, Loader2, AlertTriangle } from "lucide-react";
import { SearchInput } from "@/src/components/ui/search-input";
import { FilterChip } from "@/src/components/ui/filter-chip";
import { useRouter } from "next/navigation";
import { useDashboardMetrics } from "@/src/hooks/useDashboardMetrics";
import { moneyShort, moneyIn, count } from "@/src/lib/format";
import { useLocalesGlobal } from "@/src/hooks/useLocalesGlobal";

/* Hallmark · design-system: design.md · familia Workbench
 *
 * La barra de página es la compartida (`PageHeader`), no una inventada aquí con
 * `text-4xl` y dos botones con degradado azul. El único botón primario de la
 * vista es «Nuevo proyecto».
 */

const PROYECTOS_VISIBLES = 9;

const ESTADOS = [
  { value: "all", label: "Todos" },
  { value: "planning", label: "Planificación" },
  { value: "execution", label: "Ejecución" },
  { value: "completed", label: "Completado" },
] as const;

type EstadoFiltro = (typeof ESTADOS)[number]["value"];

const normalizar = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

export function DashboardView() {
  const [dolarAbierto, setDolarAbierto] = useState(false);
  const {
    resumen: atraso,
    porDivision,
    cargando: cargandoLocales,
    error: errorLocales,
    planesError,
  } = useLocalesGlobal();
  const m = useDashboardMetrics(porDivision);
  const router = useRouter();
  const errorAtraso = errorLocales || planesError;
  const montoAtrasado =
    (["DOP", "USD"] as const)
      .filter((mo) => atraso.montos[mo])
      .map((mo) => moneyIn(atraso.montos[mo]!, mo))
      .join(" + ") || "Sin atrasos";

  const sinSaber = [
    atraso.pendientesMes > 0 &&
      `${count(atraso.pendientesMes)} cuotas pendientes este mes`,
    atraso.sinPlan > 0 && `${count(atraso.sinPlan)} sin plan`,
    atraso.noCalculable > 0 && `${count(atraso.noCalculable)} no calculables`,
  ].filter(Boolean);

  // Sin locales, facturas solas no son el total: se muestra "—", no media cifra.
  const sinLocales = "No se pudieron cargar los locales";
  const archivado = (monto: number) => ({
    label: "De proyectos archivados (incluido en el total)",
    value: moneyShort(monto),
  });

  const kpis: KPI[] = [
    {
      title: "Facturado a clientes",
      value: moneyShort(m.salesNet),
      icon: "TrendingUp",
      hint: `${count(m.salesCount)} facturas de venta · neto de impuestos, sin locales`,
    },
    {
      title: "Cobrado",
      value: errorLocales ? "—" : moneyShort(m.collected),
      icon: "Wallet",
      hint: errorLocales ? sinLocales : "Incluye locales vendidos y reservados",
      detalle: errorLocales
        ? undefined
        : [
            { label: "Facturas", value: moneyShort(m.collectedInvoices) },
            { label: "Locales", value: moneyShort(m.collectedLocales) },
          ],
    },
    {
      title: "Por cobrar",
      value: errorLocales ? "—" : moneyShort(m.toCharge),
      icon: "Receipt",
      href: "/admin/invoice?tipo=ventas",
      hint: errorLocales
        ? sinLocales
        : `${count(m.toChargeCount)} facturas pendientes`,
      detalle: errorLocales
        ? undefined
        : [
            { label: "Facturas", value: moneyShort(m.toChargeInvoices) },
            { label: "Locales", value: moneyShort(m.toChargeLocales) },
            ...(m.toChargeArchived > 0 ? [archivado(m.toChargeArchived)] : []),
          ],
    },
    {
      title: "Por pagar",
      value: moneyShort(m.toPay),
      icon: "Wallet",
      href: "/admin/invoice?tipo=compras",
      hint: `${count(m.toPayCount)} documentos pendientes`,
      detalle: m.toPayArchived > 0 ? [archivado(m.toPayArchived)] : undefined,
    },
    {
      title: "Proyectos en ejecución",
      value: m.activeProjects,
      icon: "Building2",
      hint: `${count(m.projects.length)} proyectos registrados`,
    },
    {
      title: "Clientes en atraso",
      value: errorAtraso ? "—" : atraso.clientes,
      icon: "Users",
      hint: errorAtraso
        ? "No se pudo calcular"
        : (atraso.clientes > 0
            ? `${montoAtrasado} · ${count(atraso.locales)} locales`
            : "Ningún plan de pago atrasado") +
          (sinSaber.length > 0 ? ` · ${sinSaber.join(", ")}` : ""),
    },
  ];

  const avisos = [
    m.error && `${m.error}. Las cifras mostradas pueden estar incompletas.`,
    errorLocales &&
      "No se pudieron cargar los locales. Las tarjetas y el gráfico pueden estar incompletos.",
    m.missingInvoices > 0 &&
      `Faltan ${count(m.missingInvoices)} facturas por cargar. Las cifras están incompletas.`,
  ].filter(Boolean);

  const [busqueda, setBusqueda] = useState("");
  const [estado, setEstado] = useState<EstadoFiltro>("all");
  const [verTodos, setVerTodos] = useState(false);

  const filtrando = busqueda.trim() !== "" || estado !== "all";

  const coincidencias = useMemo(() => {
    const q = normalizar(busqueda.trim());
    return m.projects.filter((p) => {
      if (estado !== "all" && p.status !== estado) return false;
      if (!q) return true;
      return normalizar(
        [p.name, p.client, p.location].filter(Boolean).join(" "),
      ).includes(q);
    });
  }, [m.projects, busqueda, estado]);

  // Al filtrar se busca en toda la cartera; sin filtro se acota a los más activos.
  const proyectos =
    filtrando || verTodos
      ? coincidencias
      : coincidencias.slice(0, PROYECTOS_VISIBLES);

  const conteoEstado = (v: EstadoFiltro) =>
    v === "all"
      ? m.projects.length
      : m.projects.filter((p) => p.status === v).length;

  return (
    <>
      <DolarHoyModal
        open={dolarAbierto}
        onClose={() => setDolarAbierto(false)}
      />
      <PageHeader
        title="Panel ejecutivo"
        description="Cartera de proyectos, facturación y cobranza de Daka Dominicana."
        actions={
          <>
            <Button variant="ghost" onClick={() => setDolarAbierto(true)}>
              Dólar hoy
            </Button>
            <Button onClick={() => router.push("/admin/projects/create")}>
              <Plus className="mr-1.5 h-4 w-4" strokeWidth={2} />
              Crear proyecto
            </Button>
          </>
        }
      />

      <PageBody className="space-y-5">
        {avisos.length > 0 && (
          <div className="flex items-start gap-2.5 rounded-[8px] border border-danger/20 bg-danger-soft px-4 py-3">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-danger"
              strokeWidth={1.75}
              aria-hidden
            />
            <div className="space-y-0.5 text-[0.8125rem] text-danger">
              {avisos.map((a) => (
                <p key={String(a)}>{a}</p>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {kpis.map((kpi) => (
            <KPICard
              key={kpi.title}
              kpi={kpi}
              loading={
                m.isLoading ||
                (["Cobrado", "Por cobrar", "Clientes en atraso"].includes(
                  kpi.title,
                ) &&
                  cargandoLocales)
              }
            />
          ))}
        </div>

        {m.isLoading ? (
          <div className="flex min-h-[280px] items-center justify-center rounded-[12px] border border-rule bg-paper">
            <Loader2
              className="h-6 w-6 animate-spin text-gold"
              aria-label="Cargando datos del ERP"
            />
          </div>
        ) : (
          <>
            <BenefitsCard
              salesNet={m.salesNet}
              purchasesNet={m.purchasesNet}
              grossMargin={m.grossMargin}
              grossMarginPct={m.grossMarginPct}
              taxesCollected={m.taxesCollected}
              taxesPaid={m.taxesPaid}
              invoiceCount={m.invoiceCount}
            />

            <ProjectChart records={m.records} projects={m.projects} />

            <section className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule pb-2">
                <h2 className="font-display text-[1rem] font-semibold tracking-[-0.01em] text-ink">
                  Proyectos
                </h2>
                <p className="tabular text-[0.75rem] text-ink-3">
                  {proyectos.length === m.projects.length
                    ? `${count(m.projects.length)} en total`
                    : `${count(proyectos.length)} de ${count(m.projects.length)}`}
                </p>
              </div>

              {m.projects.length > 0 && (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <SearchInput
                    value={busqueda}
                    onValueChange={setBusqueda}
                    placeholder="Buscar por nombre, cliente o ubicación…"
                    aria-label="Buscar proyectos"
                    className="sm:w-80"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {ESTADOS.map((e) => (
                      <FilterChip
                        key={e.value}
                        active={estado === e.value}
                        count={conteoEstado(e.value)}
                        onClick={() => setEstado(e.value)}
                      >
                        {e.label}
                      </FilterChip>
                    ))}
                  </div>
                </div>
              )}

              {m.projects.length > 0 && proyectos.length === 0 ? (
                <div className="rounded-[12px] border border-rule bg-paper px-6 py-12 text-center">
                  <p className="text-[0.875rem] text-ink-2">
                    Ningún proyecto coincide con el filtro.
                  </p>
                  <Button
                    variant="ghost"
                    className="mt-3"
                    onClick={() => {
                      setBusqueda("");
                      setEstado("all");
                    }}
                  >
                    Limpiar filtros
                  </Button>
                </div>
              ) : m.projects.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {proyectos.map((project) => (
                    <ProjectCard
                      key={project.id}
                      project={project}
                      onSelect={(p) => router.push(`/admin/projects/${p.id}`)}
                    />
                  ))}
                </div>
              ) : (
                <div className="rounded-[12px] border border-rule bg-paper px-6 py-12 text-center">
                  <p className="text-[0.875rem] text-ink-2">
                    Todavía no hay proyectos registrados.
                  </p>
                  <Button
                    className="mt-4"
                    onClick={() => router.push("/admin/projects/create")}
                  >
                    <Plus className="mr-1.5 h-4 w-4" strokeWidth={2} />
                    Crear el primer proyecto
                  </Button>
                </div>
              )}

              {!filtrando && coincidencias.length > PROYECTOS_VISIBLES && (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-[0.75rem] text-ink-3">
                    {verTodos
                      ? "Se muestran todos los proyectos."
                      : `Se muestran los ${PROYECTOS_VISIBLES} proyectos con más actividad facturada.`}
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setVerTodos((v) => !v)}
                  >
                    {verTodos ? "Mostrar menos" : "Mostrar todos"}
                  </Button>
                </div>
              )}
            </section>
          </>
        )}
      </PageBody>
    </>
  );
}
