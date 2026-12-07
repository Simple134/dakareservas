"use client";

import { Plus, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { FilterChip } from "@/src/components/ui/filter-chip";
import { SearchInput } from "@/src/components/ui/search-input";
import { cn } from "@/src/lib/utils";
import type { Beneficiary } from "@/src/types/erp";

type Filtro = "clientes" | "organizaciones" | "proveedores" | "todos";

const FILTROS: {
  id: Filtro;
  label: string;
  tipos: Beneficiary["type"][] | null;
}[] = [
  { id: "clientes", label: "Clientes", tipos: ["CLIENT", "BOTH"] },
  {
    id: "organizaciones",
    label: "Organizaciones",
    tipos: ["ORGANIZATION", "GOVERNMENT"],
  },
  { id: "proveedores", label: "Proveedores", tipos: ["PROVIDER"] },
  { id: "todos", label: "Todos", tipos: null },
];

const ETIQUETA_TIPO: Record<Beneficiary["type"], string> = {
  CLIENT: "Cliente",
  PROVIDER: "Proveedor",
  SELLER: "Vendedor",
  ORGANIZATION: "Organización",
  BOTH: "Cliente y proveedor",
  EMPLOYEE: "Empleado",
  GOVERNMENT: "Gobierno",
  OTHER: "Otro",
};

const normalizar = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

interface Props {
  clientes: Beneficiary[];
  value: string;
  onChange: (nombre: string) => void;
  onCrearNuevo?: () => void;
}

export function ClientePicker({
  clientes,
  value,
  onChange,
  onCrearNuevo,
}: Props) {
  const id = useId();
  const listaId = `${id}-lista`;
  const raiz = useRef<HTMLDivElement>(null);
  const [abierto, setAbierto] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("clientes");
  const [activo, setActivo] = useState(0);

  const visibles = useMemo(
    () => clientes.filter((c) => !c.archived),
    [clientes],
  );

  const conteos = useMemo(() => {
    const r = {} as Record<Filtro, number>;
    for (const f of FILTROS)
      r[f.id] = f.tipos
        ? visibles.filter((c) => f.tipos!.includes(c.type)).length
        : visibles.length;
    return r;
  }, [visibles]);

  const lista = useMemo(() => {
    const tipos = FILTROS.find((f) => f.id === filtro)?.tipos;
    const q = normalizar(busqueda);
    return visibles.filter(
      (c) =>
        (!tipos || tipos.includes(c.type)) &&
        (!q ||
          normalizar(c.name).includes(q) ||
          normalizar(c.taxId ?? "").includes(q)),
    );
  }, [visibles, filtro, busqueda]);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => {
      if (!raiz.current?.contains(e.target as Node)) setAbierto(false);
    };
    document.addEventListener("mousedown", fuera);
    return () => document.removeEventListener("mousedown", fuera);
  }, [abierto]);

  const elegir = (c: Beneficiary) => {
    onChange(c.name);
    setAbierto(false);
    setBusqueda("");
  };

  const cambiarBusqueda = (v: string) => {
    setBusqueda(v);
    setActivo(0);
    setAbierto(true);
  };

  const cambiarFiltro = (f: Filtro) => {
    setFiltro(f);
    setActivo(0);
  };

  const teclado = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      setAbierto(false);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!abierto) return setAbierto(true);
      if (!lista.length) return;
      const paso = e.key === "ArrowDown" ? 1 : -1;
      setActivo((a) => (a + paso + lista.length) % lista.length);
    } else if (e.key === "Enter" && abierto) {
      e.preventDefault();
      if (lista[activo]) elegir(lista[activo]);
    }
  };

  useEffect(() => {
    if (abierto)
      document
        .getElementById(`${id}-op-${activo}`)
        ?.scrollIntoView({ block: "nearest" });
  }, [activo, abierto, id]);

  if (value && !abierto) {
    const sel = clientes.find((c) => c.name === value);
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg border border-rule-strong bg-paper px-4 py-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-ink">{value}</p>
          {sel && (
            <p className="truncate text-xs text-ink-3">
              {[sel.taxId, ETIQUETA_TIPO[sel.type]].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setAbierto(true)}
            className="rounded text-xs font-medium text-info hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-gold"
          >
            Cambiar
          </button>
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label="Quitar cliente"
            className="rounded p-0.5 text-ink-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-gold"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div ref={raiz} className="relative">
      <SearchInput
        value={busqueda}
        onValueChange={cambiarBusqueda}
        onFocus={() => setAbierto(true)}
        onKeyDown={teclado}
        placeholder="Buscar por nombre o RNC…"
        autoFocus={!!value}
        autoComplete="off"
        role="combobox"
        aria-expanded={abierto}
        aria-controls={listaId}
        aria-autocomplete="list"
        aria-label="Buscar cliente"
        aria-activedescendant={
          abierto && lista[activo] ? `${id}-op-${activo}` : undefined
        }
      />
      {abierto && (
        <div className="absolute z-20 mt-1 w-full rounded-lg border border-rule-strong bg-paper shadow-lg">
          <div className="flex flex-wrap gap-1.5 border-b border-rule p-2">
            {FILTROS.map((f) => (
              <FilterChip
                key={f.id}
                active={filtro === f.id}
                count={conteos[f.id]}
                onClick={() => cambiarFiltro(f.id)}
              >
                {f.label}
              </FilterChip>
            ))}
          </div>
          <ul
            id={listaId}
            role="listbox"
            aria-label="Clientes"
            className="max-h-64 overflow-y-auto py-1"
          >
            {lista.map((c, i) => (
              <li
                key={c.id}
                id={`${id}-op-${i}`}
                role="option"
                aria-selected={c.name === value}
                onMouseEnter={() => setActivo(i)}
                onClick={() => elegir(c)}
                className={cn(
                  "flex cursor-pointer items-center justify-between gap-3 px-3 py-2",
                  i === activo && "bg-gold-soft",
                  c.name === value && "font-medium",
                )}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm text-ink">
                    {c.name}
                  </span>
                  {c.taxId && (
                    <span className="block text-xs text-ink-3">{c.taxId}</span>
                  )}
                </span>
                <span className="shrink-0 text-[0.6875rem] text-ink-3">
                  {ETIQUETA_TIPO[c.type]}
                </span>
              </li>
            ))}
          </ul>
          {!lista.length && (
            <div className="px-3 py-4 text-center text-sm text-ink-2">
              <p>
                Ningún cliente coincide con «{busqueda}»
                {filtro !== "todos" && " en este filtro"}
              </p>
              {filtro !== "todos" && (
                <button
                  type="button"
                  onClick={() => cambiarFiltro("todos")}
                  className="mt-1 text-xs font-medium text-info hover:underline"
                >
                  Buscar en todos
                </button>
              )}
              {onCrearNuevo && (
                <button
                  type="button"
                  onClick={() => {
                    setAbierto(false);
                    onCrearNuevo();
                  }}
                  className="mx-auto mt-2 flex items-center gap-1 text-xs font-medium text-info hover:underline"
                >
                  <Plus className="h-3 w-3" />
                  Añadir nuevo Cliente
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
