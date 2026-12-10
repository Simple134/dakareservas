"use client";

import { useRef, useState } from "react";
import { Image as ImageIcon, Loader2, Paperclip, Upload, X } from "lucide-react";
import { MenuButton } from "@/src/components/ui/menu-button";
import { cn } from "@/src/lib/utils";
import {
  ACCEPT_ADJUNTO,
  MAX_ADJUNTO_MB,
  validarAdjuntos,
  type Adjunto,
} from "@/src/lib/erp/adjuntos";

const kb = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** Selector de archivos del formulario de factura: lista con botón para quitar cada uno. */
export function AdjuntosPicker({
  archivos,
  onChange,
  disabled,
}: {
  archivos: File[];
  onChange: (archivos: File[]) => void;
  disabled?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const entrada = useRef<HTMLInputElement>(null);

  const agregar = (lista: FileList | null) => {
    const nuevos = Array.from(lista ?? []);
    if (entrada.current) entrada.current.value = "";
    if (nuevos.length === 0) return;
    const problema = validarAdjuntos(nuevos);
    setError(problema);
    if (!problema) onChange([...archivos, ...nuevos]);
  };

  return (
    <div className="bg-paper border border-rule rounded-lg p-6">
      <h3 className="text-lg font-semibold text-ink mb-1">Facturas adjuntas</h3>
      <p className="text-xs text-ink-3 mb-4">
        PDF o imagen, hasta {MAX_ADJUNTO_MB} MB cada uno. Opcional.
      </p>
      <input
        ref={entrada}
        type="file"
        multiple
        accept={ACCEPT_ADJUNTO}
        className="sr-only"
        id="adjuntos-factura"
        disabled={disabled}
        onChange={(e) => agregar(e.target.files)}
      />
      <label
        htmlFor="adjuntos-factura"
        className={cn(
          "inline-flex h-10 cursor-pointer items-center gap-2 rounded-[8px] border border-rule-strong bg-paper px-3 text-[0.8125rem] font-medium text-ink",
          "transition-colors duration-[120ms] hover:border-ink-3",
          "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-gold",
          disabled && "pointer-events-none opacity-50",
        )}
      >
        <Upload className="h-4 w-4" strokeWidth={1.75} />
        Elegir archivos
      </label>
      {error && (
        <p role="alert" className="mt-2 text-[0.75rem] text-danger">
          {error}
        </p>
      )}
      {archivos.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {archivos.map((f, i) => (
            <li
              key={`${f.name}-${i}`}
              className="flex items-center gap-2 rounded-[8px] border border-rule bg-paper-2 px-3 py-1.5 text-[0.8125rem]"
            >
              <Paperclip
                className="h-4 w-4 shrink-0 text-ink-3"
                strokeWidth={1.75}
                aria-hidden
              />
              <span className="min-w-0 flex-1 truncate text-ink">{f.name}</span>
              <span className="tabular shrink-0 text-[0.75rem] text-ink-3">
                {kb(f.size)}
              </span>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onChange(archivos.filter((_, j) => j !== i))}
                aria-label={`Quitar ${f.name}`}
                className="rounded-[6px] p-1 text-ink-3 transition-colors duration-[120ms] hover:bg-danger-soft hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-gold"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const botonAccion =
  "rounded-[6px] p-1.5 text-ink-3 transition-colors duration-[120ms] hover:bg-paper-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-gold";

/**
 * Acciones de adjuntos en una fila de factura: ver cada archivo y «Adjuntar factura».
 * Con varios archivos, «Ver» abre una lista.
 */
export function AccionesAdjuntos({
  archivos,
  onVer,
  onAdjuntar,
}: {
  archivos: Adjunto[];
  onVer: (url: string, nombre?: string) => void;
  /** Debe lanzar si falla; aquí solo se muestra el estado de espera y el error. */
  onAdjuntar?: (archivos: File[]) => Promise<void>;
}) {
  const entrada = useRef<HTMLInputElement>(null);
  const [subiendo, setSubiendo] = useState(false);

  const elegir = async (lista: FileList | null) => {
    const nuevos = Array.from(lista ?? []);
    if (entrada.current) entrada.current.value = "";
    if (nuevos.length === 0 || !onAdjuntar) return;
    const problema = validarAdjuntos(nuevos);
    if (problema) {
      window.alert(problema);
      return;
    }
    setSubiendo(true);
    try {
      await onAdjuntar(nuevos);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "No se pudo adjuntar");
    } finally {
      setSubiendo(false);
    }
  };

  return (
    <>
      {archivos.length === 1 && (
        <button
          type="button"
          title="Ver factura adjunta"
          aria-label="Ver factura adjunta"
          onClick={() => onVer(archivos[0].s3Key, archivos[0].fileName)}
          className={botonAccion}
        >
          <ImageIcon className="h-4 w-4" strokeWidth={1.75} />
        </button>
      )}
      {archivos.length > 1 && (
        <MenuButton
          label={
            <span className="inline-flex items-center gap-1">
              <ImageIcon className="h-4 w-4" strokeWidth={1.75} />
              <span className="tabular text-[0.75rem]">{archivos.length}</span>
            </span>
          }
          variant="ghost"
          size="sm"
          width="w-64"
          options={archivos.map((f) => ({
            label: f.fileName,
            onSelect: () => onVer(f.s3Key, f.fileName),
          }))}
        />
      )}
      {onAdjuntar && (
        <>
          <input
            ref={entrada}
            type="file"
            multiple
            accept={ACCEPT_ADJUNTO}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => elegir(e.target.files)}
          />
          <button
            type="button"
            title="Adjuntar factura"
            aria-label="Adjuntar factura"
            disabled={subiendo}
            onClick={() => entrada.current?.click()}
            className={cn(botonAccion, subiendo && "opacity-50")}
          >
            {subiendo ? (
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
            ) : (
              <Paperclip className="h-4 w-4" strokeWidth={1.75} />
            )}
          </button>
        </>
      )}
    </>
  );
}
