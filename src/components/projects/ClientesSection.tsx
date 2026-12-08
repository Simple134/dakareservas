"use client";

import { useState, useEffect, useMemo } from "react";
import { Users, Briefcase, Loader2 } from "lucide-react";
import { Badge } from "@/src/components/ui/badge";
import { cn } from "@/src/lib/utils";
import { moneyIn } from "@/src/lib/format";
import { useCuentasLocales } from "@/src/hooks/useCuentasLocales";
import type { Moneda } from "@/src/lib/locales/moneda";
import { AlertaAtraso } from "@/src/components/projects/AlertaAtraso";
import { SelectField } from "@/src/components/ui/native-select";
import { estadoPlanDe, textoCuotaDelMes } from "@/src/lib/locales/receivables";

const normalizar = (t: unknown) =>
  String(t ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
import { SearchInput } from "@/src/components/ui/search-input";
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from "@/src/components/ui/table";
import { fetchAdmin } from "@/src/lib/locales/fetchAdmin";

interface ClientesSectionProps {
  uniqueId?: string;
}

export function ClientesSection({ uniqueId }: ClientesSectionProps) {
  const [clientsData, setClientsData] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const { cuentas, planesError } = useCuentasLocales(uniqueId);
  const [filtroPlan, setFiltroPlan] = useState<
    "todos" | "atraso" | "pendiente" | "sinPlan"
  >("todos");

  // Atraso por cliente: suma por moneda (no se convierten) y el mayor de los días.
  // También cuenta sus locales vendidos sin plan o con atraso no calculable.
  const atrasoPorCliente = useMemo(() => {
    const mapa = new Map<
      string,
      {
        montos: Partial<Record<Moneda, number>>;
        dias: number;
        atrasado: boolean;
        sinPlan: number;
        noCalculable: number;
        pendientes: string[];
      }
    >();
    for (const c of cuentas) {
      if (!c.clienteId) continue;
      const previo = mapa.get(c.clienteId) ?? {
        montos: {},
        dias: 0,
        atrasado: false,
        sinPlan: 0,
        noCalculable: 0,
        pendientes: [],
      };
      const pend = textoCuotaDelMes(c);
      if (pend) previo.pendientes.push(`${c.nombre}: ${pend}`);
      const e = estadoPlanDe(c);
      if (e === "sinPlan") previo.sinPlan++;
      if (e === "noCalculable") previo.noCalculable++;
      if (e === "atraso" && c.atraso) {
        previo.atrasado = true;
        previo.montos[c.moneda] =
          (previo.montos[c.moneda] ?? 0) + c.atraso.montoAtrasado;
        previo.dias = Math.max(previo.dias, c.atraso.diasAtraso);
      }
      mapa.set(c.clienteId, previo);
    }
    return mapa;
  }, [cuentas]);

  useEffect(() => {
    const fetchClients = async () => {
      try {
        const queryParams = new URLSearchParams({
          type: "User",
          appId: uniqueId || "",
        });
        const res = await fetchAdmin(
          `/api/erp/appData?${queryParams.toString()}`,
        );
        if (res.ok) {
          const data = await res.json();
          // The API returns {appData: Array, organizations: Object}
          if (data.appData && Array.isArray(data.appData)) {
            setClientsData(data.appData);
          } else if (Array.isArray(data)) {
            // Fallback in case structure changes
            setClientsData(data);
          }
        } else {
          console.error("Failed to fetch clients");
        }
      } catch (error) {
        console.error("Error fetching clients:", error);
      } finally {
        setIsLoading(false);
      }
    };
    fetchClients();
  }, []);

  const getFilteredClients = () => {
    const q = normalizar(searchTerm.trim());
    return clientsData.filter((client) => {
      if (filtroPlan !== "todos") {
        const a = atrasoPorCliente.get(String(client.data?.id));
        const cumple =
          filtroPlan === "atraso"
            ? a?.atrasado
            : filtroPlan === "pendiente"
              ? a?.pendientes.length
              : a?.sinPlan;
        if (!cumple) return false;
      }
      if (!q) return true;
      const d = client.data ?? {};
      return [
        `${d.first_name ?? ""} ${d.last_name ?? ""}`,
        d.company_name,
        d.email,
        d.identification,
        d.rnc,
      ].some((v) => normalizar(v).includes(q));
    });
  };

  // Helper function to get client display name
  const getClientName = (client: any) => {
    if (client.data?.company_name) {
      return client.data.company_name;
    }
    const firstName = client.data?.first_name || "";
    const lastName = client.data?.last_name || "";
    return `${firstName} ${lastName}`.trim() || "Sin nombre";
  };

  // Helper function to check if it's a company
  const isCompany = (client: any) => {
    return !!client.data?.company_name || !!client.data?.rnc;
  };

  const clientes = getFilteredClients();

  return (
    <div className="space-y-4">
      <AlertaAtraso
        planesError={planesError}
        cuentas={cuentas}
        onVerAtrasados={() => setFiltroPlan("atraso")}
      />
      <section className="overflow-hidden rounded-[12px] border border-rule bg-paper">
        <header className="flex flex-col gap-3 border-b border-rule px-4 py-3 sm:flex-row sm:items-center">
          <h3 className="shrink-0 font-display text-[0.9375rem] font-semibold tracking-[-0.01em] text-ink">
            Clientes
          </h3>
          <SearchInput
            className="flex-1"
            value={searchTerm}
            onValueChange={setSearchTerm}
            placeholder="Buscar por nombre, empresa, correo o identificación…"
          />
          <SelectField
            label="Plan de pago"
            className="sm:w-44"
            value={filtroPlan}
            onChange={(e) => setFiltroPlan(e.target.value as typeof filtroPlan)}
          >
            <option value="todos">Todos</option>
            <option value="atraso">Solo atrasados</option>
            <option value="pendiente">Pendientes este mes</option>
            <option value="sinPlan">Sin plan</option>
          </SelectField>
          <p className="tabular shrink-0 text-[0.75rem] text-ink-3">
            {searchTerm || filtroPlan !== "todos"
              ? `${clientes.length} de ${clientsData.length}`
              : `${clientsData.length} clientes`}
          </p>
        </header>

        {isLoading ? (
          <div className="flex justify-center py-12">
            <Loader2
              className="h-5 w-5 animate-spin text-ink-3"
              aria-label="Cargando clientes"
            />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Cliente</TableHead>
                <TableHead>Correo</TableHead>
                <TableHead>Identificación</TableHead>
                <TableHead>Teléfono</TableHead>
                <TableHead>Estado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {clientsData.length === 0 ? (
                <TableEmpty colSpan={5}>
                  Este proyecto todavía no tiene clientes registrados.
                </TableEmpty>
              ) : clientes.length === 0 ? (
                <TableEmpty colSpan={5}>
                  Ningún cliente coincide con la búsqueda o el filtro.
                </TableEmpty>
              ) : (
                clientes.map((client) => {
                  const info = atrasoPorCliente.get(String(client.data?.id));
                  const atraso = info?.atrasado ? info : undefined;
                  return (
                    <TableRow
                      key={client.id}
                      className={cn(
                        atraso && "border-l-2 border-l-red-600 bg-red-50",
                      )}
                    >
                      <TableCell>
                        <div className="flex items-center gap-2.5">
                          <span
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-paper-3"
                            aria-hidden
                          >
                            {isCompany(client) ? (
                              <Briefcase
                                className="h-4 w-4 text-ink-2"
                                strokeWidth={1.75}
                              />
                            ) : (
                              <Users
                                className="h-4 w-4 text-ink-2"
                                strokeWidth={1.75}
                              />
                            )}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-[0.8125rem] font-medium text-ink">
                              {getClientName(client)}
                            </span>
                            <span className="block text-[0.75rem] text-ink-3">
                              {isCompany(client) ? "Empresa" : "Persona física"}
                            </span>
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-[0.8125rem] text-ink-2">
                        {client.data?.email || (
                          <span className="text-ink-3">Sin correo</span>
                        )}
                      </TableCell>
                      <TableCell className="tabular text-[0.8125rem] text-ink-2">
                        {isCompany(client)
                          ? client.data?.rnc
                            ? `RNC ${client.data.rnc}`
                            : "—"
                          : client.data?.identification || "—"}
                      </TableCell>
                      <TableCell className="tabular text-[0.8125rem] text-ink-2">
                        {client.data?.phone || (
                          <span className="text-ink-3">Sin teléfono</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            client.data?.status === "active"
                              ? "success"
                              : "warning"
                          }
                          dot
                        >
                          {client.data?.status === "active"
                            ? "Activo"
                            : "Pendiente"}
                        </Badge>
                        {atraso && (
                          <span className="mt-1 block text-[0.75rem] font-medium text-red-700">
                            Atrasado{" "}
                            {(["DOP", "USD"] as const)
                              .filter((m) => atraso.montos[m])
                              .map((m) => moneyIn(atraso.montos[m]!, m))
                              .join(" + ")}{" "}
                            · hasta {atraso.dias}{" "}
                            {atraso.dias === 1 ? "día" : "días"}
                          </span>
                        )}
                        {info?.pendientes.map((t) => (
                          <span
                            key={t}
                            className="mt-1 block text-[0.75rem] font-medium text-warning"
                          >
                            Pendiente · {t}
                          </span>
                        ))}
                        {info && info.sinPlan > 0 && (
                          <span className="mt-1 block text-[0.75rem] text-ink-2">
                            Sin plan de pago ({info.sinPlan}{" "}
                            {info.sinPlan === 1 ? "local" : "locales"})
                          </span>
                        )}
                        {info && info.noCalculable > 0 && (
                          <span className="mt-1 block text-[0.75rem] text-warning">
                            Atraso no calculable ({info.noCalculable}{" "}
                            {info.noCalculable === 1 ? "local" : "locales"})
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}
