/** Serie E (electrónica): 10 dígitos tras el prefijo. B (histórica): 8. Interna (FAC-): 7. */
export const formatNcf = (prefix: string, value: number): string =>
  `${prefix}${String(value).padStart(prefix.startsWith("E") ? 10 : prefix.startsWith("B") ? 8 : 7, "0")}`;
