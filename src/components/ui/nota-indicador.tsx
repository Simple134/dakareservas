"use client";

import { StickyNote } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { cn } from "@/src/lib/utils";

/**
 * Icono que abre la nota de un registro. Popover y no tooltip: en táctil no hay
 * hover, y la nota tiene que poder leerse igual. Sin texto no pinta nada.
 */
export function NotaIndicador({
  nota,
  titulo = "Nota",
  className,
}: {
  nota: string | null | undefined;
  titulo?: string;
  className?: string;
}) {
  const texto = nota?.trim();
  if (!texto) return null;
  return (
    <Popover>
      <PopoverTrigger
        type="button"
        title={texto.length > 120 ? `${texto.slice(0, 117)}…` : texto}
        aria-label={`Ver ${titulo.toLowerCase()}`}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "inline-flex size-6 shrink-0 items-center justify-center rounded text-ink-3 hover:bg-paper-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold",
          className,
        )}
      >
        <StickyNote className="size-4" aria-hidden />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-w-sm border-rule bg-paper text-ink"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="mb-1 text-xs font-medium uppercase tracking-wide text-ink-3">
          {titulo}
        </p>
        <p className="whitespace-pre-wrap break-words text-sm">{texto}</p>
      </PopoverContent>
    </Popover>
  );
}
