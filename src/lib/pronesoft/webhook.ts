import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const PREFIJO = "sha256=";

const hmacValido = (cuerpo: string, firma: Buffer, secreto: string) => {
  const esperada = createHmac("sha256", secreto).update(cuerpo).digest();
  // timingSafeEqual lanza si los largos difieren.
  return firma.length === esperada.length && timingSafeEqual(firma, esperada);
};

/**
 * Pronesoft firma el cuerpo crudo: `sha256=` + HMAC-SHA256 en hex. Para empresas
 * asociadas el secreto puede ser derivado: sha256hex(secreto + RNC). Se acepta
 * la firma hecha con cualquiera de los dos.
 */
export function firmaValida(
  cuerpoCrudo: string,
  cabecera: string | null,
  secreto: string,
  businessRnc?: string | null,
): boolean {
  if (!cabecera?.startsWith(PREFIJO)) return false;
  const firma = Buffer.from(cabecera.slice(PREFIJO.length), "hex");
  if (hmacValido(cuerpoCrudo, firma, secreto)) return true;
  if (!businessRnc) return false;
  const derivado = createHash("sha256")
    .update(secreto + businessRnc)
    .digest("hex");
  return hmacValido(cuerpoCrudo, firma, derivado);
}
