"use client";

import { useEffect, useState } from "react";
import { fetchTasaDelDia } from "@/src/lib/accounting/client";
import type { TasaDelDia } from "@/src/types/accounting";

// Una sola consulta por carga de página, compartida entre componentes.
let consulta: Promise<TasaDelDia | null> | null = null;
let resuelta: TasaDelDia | null = null;

const cargar = () =>
  (consulta ??= fetchTasaDelDia()
    .then((t) => (resuelta = t))
    .catch(() => {
      // Un fallo no se cachea: la próxima apertura vuelve a intentarlo.
      consulta = null;
      return null;
    }));

/** "RD$61.67 por US$1 · Banco Central, 01 dic" */
export function etiquetaTasa(t: TasaDelDia): string {
  const precio = `RD$${t.venta.toFixed(2)} por US$1`;
  if (t.fuente === "fija") return `${precio} · tasa fija del sistema`;
  const [a, m, d] = t.fecha.split("-").map(Number);
  const fecha = new Date(a, m - 1, d).toLocaleDateString("es-DO", {
    day: "2-digit",
    month: "short",
  });
  return `${precio} · Banco Central, ${fecha.replace(".", "")}`;
}

export function useTasaDelDia(activo = true) {
  const [tasa, setTasa] = useState<TasaDelDia | null>(resuelta);
  // La consulta de este componente ya respondió (con tasa o con fallo).
  const [respondio, setRespondio] = useState(false);

  useEffect(() => {
    if (!activo || resuelta) return;
    let vigente = true;
    cargar().then((t) => {
      if (!vigente) return;
      setTasa(t);
      setRespondio(true);
    });
    return () => {
      vigente = false;
    };
  }, [activo]);

  // `resuelta` puede haber llegado por otro componente después del montaje.
  const actual = tasa ?? resuelta;
  return { tasa: actual, cargando: activo && !actual && !respondio };
}
