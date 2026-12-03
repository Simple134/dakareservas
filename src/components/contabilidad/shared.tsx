"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertTriangle } from "lucide-react";
import {
  ModuloNoInstaladoClienteError,
  fetchTasaDelDia,
} from "@/src/lib/accounting/client";
import { Label } from "@/src/components/ui/label";
import { cn } from "@/src/lib/utils";
import { moneyIn } from "@/src/lib/format";
import type {
  AccountType,
  JournalKind,
  TasaDelDia,
} from "@/src/types/accounting";

export const NO_INSTALADO =
  "El módulo contable aún no está instalado en la base de datos. Aplica la migración 20261202_contabilidad.sql y vuelve a cargar.";

export const mensaje = (e: unknown): string =>
  e instanceof Error ? e.message : "Ocurrió un error inesperado.";

export const hoy = (): string => new Date().toLocaleDateString("en-CA");

export const inicioDeAnio = (): string => `${new Date().getFullYear()}-01-01`;

export const dop = (v: number) => moneyIn(v, "DOP");

type MonedaVista = "DOP" | "USD";

interface MonedaVistaValor {
  moneda: MonedaVista;
  tasa: TasaDelDia | null;
  alternar: () => void;
  /** Formatea un monto en DOP en la moneda elegida (USD con la tasa venta del día). */
  monto: (v: number) => string;
  etiquetaTasa: string;
}

const CLAVE_MONEDA = "contabilidad.moneda";

const MonedaVistaContext = createContext<MonedaVistaValor>({
  moneda: "DOP",
  tasa: null,
  alternar: () => {},
  monto: dop,
  etiquetaTasa: "",
});

export const useMonedaVista = () => useContext(MonedaVistaContext);

const etiquetaDe = (t: TasaDelDia | null): string => {
  if (!t) return "";
  if (t.fuente === "fija") return `tasa fija RD$${t.venta.toFixed(2)}`;
  const dia = new Date(`${t.fecha}T12:00:00`).toLocaleDateString("es-DO", {
    day: "numeric",
    month: "short",
  });
  return `US$1 = RD$${t.venta.toFixed(2)} · Banco Central, ${dia.replace(".", "")}`;
};

export function MonedaVistaProvider({ children }: { children: ReactNode }) {
  const [moneda, setMoneda] = useState<MonedaVista>("DOP");
  const [tasa, setTasa] = useState<TasaDelDia | null>(null);

  useEffect(() => {
    let vivo = true;
    const guardada = localStorage.getItem(CLAVE_MONEDA);
    fetchTasaDelDia()
      .then((t) => {
        if (!vivo) return;
        setTasa(t);
        if (guardada === "USD") setMoneda("USD");
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, []);

  const alternar = useCallback(() => {
    if (!tasa) return;
    const siguiente = moneda === "DOP" ? "USD" : "DOP";
    setMoneda(siguiente);
    localStorage.setItem(CLAVE_MONEDA, siguiente);
  }, [tasa, moneda]);

  const valor = useMemo<MonedaVistaValor>(
    () => ({
      moneda,
      tasa,
      alternar,
      monto: (v) =>
        moneda === "USD" && tasa ? moneyIn(v / tasa.venta, "USD") : dop(v),
      etiquetaTasa: etiquetaDe(tasa),
    }),
    [moneda, tasa, alternar],
  );

  return (
    <MonedaVistaContext.Provider value={valor}>
      {children}
    </MonedaVistaContext.Provider>
  );
}

export const TIPO_CUENTA: Record<AccountType, string> = {
  activo: "Activo",
  pasivo: "Pasivo",
  patrimonio: "Patrimonio",
  ingreso: "Ingreso",
  costo: "Costo",
  gasto: "Gasto",
};

export const TIPO_ASIENTO: Record<JournalKind, string> = {
  diario: "Diario",
  ajuste: "Ajuste",
  depreciacion: "Depreciación",
  nomina: "Nómina",
  cobro: "Cobro",
  pago: "Pago",
  apertura: "Apertura",
};

export interface Carga<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  noInstalado: boolean;
  reload: () => void;
}

/** Carga un recurso; `fn` debe ser estable (useCallback) o cambiar solo cuando cambian sus parámetros. */
export function useCarga<T>(fn: () => Promise<T>): Carga<T> {
  const [estado, setEstado] = useState<Omit<Carga<T>, "reload">>({
    data: null,
    loading: true,
    error: null,
    noInstalado: false,
  });
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  const ultimo = useRef(0);

  useEffect(() => {
    const id = ++ultimo.current;
    fn()
      .then((data) => {
        if (id === ultimo.current)
          setEstado({ data, loading: false, error: null, noInstalado: false });
      })
      .catch((e: unknown) => {
        if (id !== ultimo.current) return;
        const noInstalado = e instanceof ModuloNoInstaladoClienteError;
        setEstado((s) => ({
          data: s.data,
          loading: false,
          error: noInstalado ? NO_INSTALADO : mensaje(e),
          noInstalado,
        }));
      });
  }, [fn, tick]);

  return { ...estado, reload };
}

export function ErrorBox({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-[12px] border border-danger/25 bg-danger-soft px-4 py-3 text-[0.8125rem] text-danger"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1">{message}</p>
      {onRetry && (
        <button
          onClick={onRetry}
          className="shrink-0 font-semibold underline underline-offset-2"
        >
          Reintentar
        </button>
      )}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn("animate-pulse rounded-[8px] bg-paper-3", className)}
      aria-hidden
    />
  );
}

export function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2" role="status" aria-label="Cargando">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

/** Campo de formulario: etiqueta + control + mensaje. */
export function Field({
  label,
  htmlFor,
  required,
  hint,
  className,
  children,
}: {
  label: string;
  htmlFor?: string;
  required?: boolean;
  hint?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={htmlFor} required={required}>
        {label}
      </Label>
      {children}
      {hint && <p className="text-[0.75rem] text-ink-3">{hint}</p>}
    </div>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone,
  onClick,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "danger" | "success";
  onClick?: () => void;
}) {
  const { moneda } = useMonedaVista();
  const caja = "rounded-[12px] border border-rule bg-paper px-4 py-3.5";
  const contenido = (
    <>
      <p className="eyebrow">{label}</p>
      <p
        className={cn(
          "tabular mt-1.5 font-display text-[1.375rem] font-semibold tracking-[-0.02em] text-ink",
          tone === "danger" && "text-danger",
          tone === "success" && "text-success",
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-1 text-[0.75rem] text-ink-2">{hint}</p>}
    </>
  );
  if (!onClick) return <div className={caja}>{contenido}</div>;
  const accion = moneda === "DOP" ? "Ver en US$" : "Ver en RD$";
  return (
    <button
      type="button"
      onClick={onClick}
      title={accion}
      aria-label={`${label}: ${value}. ${accion}`}
      className={cn(
        caja,
        "w-full text-left transition-colors hover:border-ink-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
      )}
    >
      {contenido}
    </button>
  );
}

/** Mensaje de error dentro de un diálogo, junto al botón de guardar. */
export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-[0.8125rem] text-danger">
      {message}
    </p>
  );
}

export const aNumero = (s: string): number => {
  const n = Number(s.replace(/[\s,]/g, ""));
  return Number.isFinite(n) ? n : 0;
};
