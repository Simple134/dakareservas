/** Un proyecto vende locales a varios compradores o es una obra por contrato
 * que se factura a un único cliente por partidas del presupuesto. */
export type TipoProyecto = "locales" | "obra";

export const ETIQUETA_TIPO: Record<TipoProyecto, string> = {
  locales: "Venta de locales",
  obra: "Obra por contrato",
};

/** Lo guardado en `metadata.tipoProyecto`; si falta, los proyectos con
 * `unique_id` (los que venden locales) son "locales" y el resto "obra". */
export function tipoProyecto(
  metadata?: Record<string, unknown> | null,
): TipoProyecto {
  const guardado = metadata?.tipoProyecto;
  if (guardado === "locales" || guardado === "obra") return guardado;
  return metadata?.unique_id ? "locales" : "obra";
}
