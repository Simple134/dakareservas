"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/src/lib/supabase/client";
import { BANCOS } from "./bancos";

const porNombre = (a: string, b: string) => a.localeCompare(b, "es");

/** Bancos de la tabla `bancos`; si no se puede leer, la lista de respaldo. */
export function useBancos() {
  const [bancos, setBancos] = useState<string[]>([...BANCOS]);

  useEffect(() => {
    let vivo = true;
    supabase
      .from("bancos")
      .select("nombre")
      .then(({ data, error }) => {
        if (!vivo || error || !data?.length) return;
        setBancos(data.map((b) => b.nombre as string).sort(porNombre));
      });
    return () => {
      vivo = false;
    };
  }, []);

  /** Guarda un banco nuevo y devuelve el nombre tal como quedó en la lista. */
  const agregar = useCallback(
    async (nombre: string): Promise<string> => {
      const limpio = nombre.trim().replace(/\s+/g, " ");
      if (!limpio) throw new Error("Escribe el nombre del banco.");
      const existente = bancos.find(
        (b) => b.toLowerCase() === limpio.toLowerCase(),
      );
      if (existente) return existente;
      const { error } = await supabase
        .from("bancos")
        .insert({ nombre: limpio });
      if (error) throw new Error("No se pudo guardar el banco.");
      setBancos((lista) => [...lista, limpio].sort(porNombre));
      return limpio;
    },
    [bancos],
  );

  return { bancos, agregar };
}
