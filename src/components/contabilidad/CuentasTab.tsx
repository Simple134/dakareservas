"use client";

import { useCallback, useMemo, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { Badge } from "@/src/components/ui/badge";
import { Button } from "@/src/components/ui/button";
import { EmptyState } from "@/src/components/ui/empty-state";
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
import {
  fetchAccountBalances,
  fetchAccounts,
} from "@/src/lib/accounting/client";
import type { Account } from "@/src/types/accounting";
import { CuentaDialog } from "./CuentaDialog";
import { ErrorBox, TIPO_CUENTA, TableSkeleton, dop, useCarga } from "./shared";

const porCodigo = (a: Account, b: Account) =>
  a.code.localeCompare(b.code, "es", { numeric: true });

export function CuentasTab() {
  const cargar = useCallback(
    () => Promise.all([fetchAccounts(), fetchAccountBalances()]),
    [],
  );
  const { data, loading, error, noInstalado, reload } = useCarga(cargar);
  const [q, setQ] = useState("");
  const [editando, setEditando] = useState<Account | null>(null);
  const [abierto, setAbierto] = useState(false);

  const cuentas = useMemo(() => [...(data?.[0] ?? [])].sort(porCodigo), [data]);
  const saldos = data?.[1];

  const profundidad = useMemo(() => {
    const porId = new Map(cuentas.map((c) => [c.id, c]));
    const calc = (c: Account): number => {
      let d = 0;
      let p = c.parentId ? porId.get(c.parentId) : undefined;
      while (p && d < 8) {
        d++;
        p = p.parentId ? porId.get(p.parentId) : undefined;
      }
      return d;
    };
    return new Map(cuentas.map((c) => [c.id, calc(c)]));
  }, [cuentas]);

  const filtradas = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t
      ? cuentas.filter(
          (c) =>
            c.code.toLowerCase().includes(t) ||
            c.name.toLowerCase().includes(t),
        )
      : cuentas;
  }, [cuentas, q]);

  const abrir = (c: Account | null) => {
    setEditando(c);
    setAbierto(true);
  };

  if (error && !data)
    return (
      <ErrorBox message={error} onRetry={noInstalado ? undefined : reload} />
    );
  if (loading && !data) return <TableSkeleton rows={8} />;
  if (cuentas.length === 0)
    return (
      <>
        <EmptyState
          title="Aún no hay cuentas contables"
          description="Crea la primera cuenta para empezar a armar tu plan de cuentas."
          action={
            <Button onClick={() => abrir(null)}>
              <Plus className="h-4 w-4" /> Nueva cuenta
            </Button>
          }
        />
        <CuentaDialog
          open={abierto}
          onOpenChange={setAbierto}
          cuenta={null}
          cuentas={cuentas}
          onSaved={reload}
        />
      </>
    );

  return (
    <div className="space-y-4">
      {error && <ErrorBox message={error} onRetry={reload} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchInput
          value={q}
          onValueChange={setQ}
          placeholder="Buscar por código o nombre"
          className="w-full sm:w-72"
        />
        <Button onClick={() => abrir(null)}>
          <Plus className="h-4 w-4" /> Nueva cuenta
        </Button>
      </div>
      <div className="rounded-[12px] border border-rule bg-paper">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Código</TableHead>
              <TableHead>Nombre</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Naturaleza</TableHead>
              <TableHead className="text-right">Saldo</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtradas.length === 0 && (
              <TableEmpty colSpan={6}>
                Ninguna cuenta coincide con la búsqueda.
              </TableEmpty>
            )}
            {filtradas.map((c) => (
              <TableRow key={c.id} className={c.active ? "" : "opacity-55"}>
                <TableCell className="tabular font-mono text-[0.75rem]">
                  {c.code}
                </TableCell>
                <TableCell>
                  <span
                    className={c.isControl ? "font-semibold" : ""}
                    style={{
                      paddingLeft: `${(q ? 0 : (profundidad.get(c.id) ?? 0)) * 16}px`,
                    }}
                  >
                    {c.name}
                  </span>
                  {!c.active && (
                    <Badge variant="outline" className="ml-2">
                      Inactiva
                    </Badge>
                  )}
                </TableCell>
                <TableCell>{TIPO_CUENTA[c.type]}</TableCell>
                <TableCell className="capitalize">{c.nature}</TableCell>
                <TableCell className="tabular text-right">
                  {c.isControl ? "—" : dop(saldos?.get(c.id) ?? 0)}
                </TableCell>
                <TableCell>
                  <Button
                    variant="ghost"
                    size="iconSm"
                    onClick={() => abrir(c)}
                    aria-label={`Editar ${c.name}`}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <CuentaDialog
        open={abierto}
        onOpenChange={setAbierto}
        cuenta={editando}
        cuentas={cuentas}
        onSaved={reload}
      />
    </div>
  );
}
