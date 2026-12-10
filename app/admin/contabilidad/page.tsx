"use client";

import { useState } from "react";
import { PageBody, PageHeader } from "@/src/components/ui/page-header";
import { TabsBar, type TabDef } from "@/src/components/ui/tabs-bar";
import { BancosTab } from "@/src/components/contabilidad/BancosTab";
import { ConciliacionTab } from "@/src/components/contabilidad/ConciliacionTab";
import { CuentasTab } from "@/src/components/contabilidad/CuentasTab";
import { DiarioTab } from "@/src/components/contabilidad/DiarioTab";
import { FactibilidadTab } from "@/src/components/contabilidad/FactibilidadTab";
import { EstadosTab } from "@/src/components/contabilidad/EstadosTab";
import { ImpuestosTab } from "@/src/components/contabilidad/ImpuestosTab";
import { PanelTab } from "@/src/components/contabilidad/PanelTab";
import {
  MonedaVistaProvider,
  useMonedaVista,
} from "@/src/components/contabilidad/shared";
import { cn } from "@/src/lib/utils";

// El layout de /admin ya exige rol admin y espera `roleLoaded` antes de renderizar.
const TABS = [
  { id: "panel", label: "Panel" },
  { id: "factibilidad", label: "Factibilidad" },
  { id: "cuentas", label: "Plan de cuentas" },
  { id: "bancos", label: "Bancos" },
  { id: "diario", label: "Libro diario" },
  { id: "conciliacion", label: "Conciliación" },
  { id: "impuestos", label: "Impuestos" },
  { id: "estados", label: "Estados financieros" },
] as const satisfies readonly TabDef[];

type TabId = (typeof TABS)[number]["id"];

function SelectorMoneda() {
  const { moneda, tasa, alternar, etiquetaTasa } = useMonedaVista();
  const opcion = (m: "DOP" | "USD", texto: string) => (
    <button
      type="button"
      aria-pressed={moneda === m}
      disabled={!tasa}
      onClick={moneda === m ? undefined : alternar}
      className={cn(
        "rounded-[6px] px-2.5 py-1 text-[0.75rem] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-60",
        moneda === m ? "bg-ink text-paper" : "text-ink-2 hover:text-ink",
      )}
    >
      {texto}
    </button>
  );
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <div
        role="group"
        aria-label="Moneda de visualización"
        className="inline-flex gap-0.5 rounded-[8px] border border-rule bg-paper p-0.5"
      >
        {opcion("DOP", "RD$")}
        {opcion("USD", "US$")}
      </div>
      {moneda === "USD" && etiquetaTasa && (
        <p className="text-[0.75rem] text-ink-2">{etiquetaTasa}</p>
      )}
    </div>
  );
}

function ContabilidadContenido() {
  const [tab, setTab] = useState<TabId>("panel");

  return (
    <>
      <PageHeader
        title="Contabilidad"
        description="Plan de cuentas, bancos, libro diario, conciliación e impuestos."
      />
      <PageBody className="space-y-5">
        <SelectorMoneda />
        <TabsBar
          tabs={TABS}
          value={tab}
          onChange={setTab}
          aria-label="Secciones de contabilidad"
        />
        {tab === "panel" && <PanelTab onIr={(t) => setTab(t as TabId)} />}
        {tab === "cuentas" && <CuentasTab />}
        {tab === "bancos" && <BancosTab />}
        {tab === "diario" && <DiarioTab />}
        {tab === "conciliacion" && <ConciliacionTab />}
        {tab === "impuestos" && <ImpuestosTab />}
        {tab === "estados" && <EstadosTab />}
        {tab === "factibilidad" && <FactibilidadTab />}
      </PageBody>
    </>
  );
}

export default function ContabilidadPage() {
  return (
    <MonedaVistaProvider>
      <ContabilidadContenido />
    </MonedaVistaProvider>
  );
}
