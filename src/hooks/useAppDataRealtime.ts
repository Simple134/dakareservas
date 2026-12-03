"use client";

import { useEffect, useId, useRef } from "react";
import type { RealtimePostgresChangesPayload } from "@supabase/supabase-js";
import { supabase } from "@/src/lib/supabase/client";
import type { AppData } from "@/src/types/erp";

type FilaAppData = {
  id: number;
  app_id: string;
  type: string;
  organization_id?: number | null;
  created_at?: string;
  updated_at?: string;
  data?: Record<string, unknown> | null;
};

export type CambioAppData =
  | { evento: "INSERT" | "UPDATE"; tipo: string; fila: AppData }
  | { evento: "DELETE"; tipo: string | null; id: number };

const aAppData = (r: FilaAppData): AppData =>
  ({
    id: r.id,
    appId: Number(r.app_id),
    type: r.type,
    organizationId: r.organization_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    data: r.data ?? {},
  }) as AppData;

/**
 * Aplica un cambio de `app_data` a la lista de un tipo. Las listas se leen por
 * la API con service role, así que sin esto una segunda sesión solo veía los
 * cambios al recargar.
 */
export function aplicarCambio(
  lista: AppData[],
  tipo: string,
  cambio: CambioAppData,
): AppData[] {
  if (cambio.evento === "DELETE")
    return lista.some((x) => x.id === cambio.id)
      ? lista.filter((x) => x.id !== cambio.id)
      : lista;
  if (cambio.tipo !== tipo) return lista;
  const existe = lista.some((x) => x.id === cambio.fila.id);
  return existe
    ? lista.map((x) => (x.id === cambio.fila.id ? cambio.fila : x))
    : [...lista, cambio.fila];
}

/**
 * Se suscribe a los cambios de `app_data` del proyecto (`app_id` = `uniqueId`).
 * Un DELETE de otro proyecto llega igual, pero solo trae el `id`: las listas
 * lo ignoran si no lo contienen, y `useCuentasLocales` recalcula sin costo.
 * Requiere que la tabla esté en la publicación `supabase_realtime` y que la
 * sesión pueda leerla por RLS: ver `supabase/migrations/`.
 */
export function useAppDataRealtime(
  uniqueId: string | undefined,
  onCambio: (cambio: CambioAppData) => void,
) {
  // El callback cambia en cada render; el canal no debe reabrirse por eso.
  const ultimo = useRef(onCambio);
  const instancia = useId();
  useEffect(() => {
    ultimo.current = onCambio;
  });

  useEffect(() => {
    if (!uniqueId) return;
    const canal = supabase
      // Un nombre por suscriptor: dos canales con el mismo tema en la misma
      // página hacen que Realtime responda «mismatch between server and
      // client bindings».
      .channel(`app_data:${uniqueId}:${instancia}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "app_data",
          // Sin `filter`: Supabase no entrega los DELETE de un canal filtrado,
          // porque el registro viejo solo trae la clave primaria. El proyecto
          // se filtra aquí abajo.
        },
        (p: RealtimePostgresChangesPayload<FilaAppData>) => {
          if (p.eventType === "DELETE") {
            const viejo = p.old as Partial<FilaAppData>;
            if (viejo.id != null)
              ultimo.current({
                evento: "DELETE",
                tipo: viejo.type ?? null,
                id: viejo.id,
              });
            return;
          }
          const fila = p.new as FilaAppData;
          if (String(fila.app_id) !== uniqueId) return;
          ultimo.current({
            evento: p.eventType,
            tipo: fila.type,
            fila: aAppData(fila),
          });
        },
      )
      .subscribe((estado, error) => {
        if (estado === "CHANNEL_ERROR" || estado === "TIMED_OUT")
          console.error("Realtime de app_data no disponible:", estado, error);
      });
    return () => {
      supabase.removeChannel(canal);
    };
  }, [uniqueId, instancia]);
}
