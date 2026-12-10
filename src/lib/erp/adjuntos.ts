/**
 * Adjuntos de factura (`metadata.files`) del lado del cliente. Los tipos son los
 * mismos que `politicaDeEntrega` sirve en línea; no se amplían aquí.
 */
export interface Adjunto {
  s3Key: string;
  fileName: string;
}

export const TIPOS_ADJUNTO = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/avif",
];
export const ACCEPT_ADJUNTO = TIPOS_ADJUNTO.join(",");
/** Por debajo del límite de cuerpo de las funciones de Vercel (4,5 MB). */
export const MAX_ADJUNTO_MB = 4;

/** Mensaje de error si algún archivo no sirve; `null` si todos son válidos. */
export function validarAdjuntos(archivos: File[]): string | null {
  for (const f of archivos) {
    if (!TIPOS_ADJUNTO.includes(f.type))
      return `«${f.name}» no es un PDF ni una imagen (JPG, PNG, GIF, WebP o AVIF).`;
    if (f.size > MAX_ADJUNTO_MB * 1024 * 1024)
      return `«${f.name}» pesa más de ${MAX_ADJUNTO_MB} MB.`;
  }
  return null;
}

/** Sube los archivos de uno en uno; si uno falla, lanza y no sigue. */
export async function subirAdjuntos(archivos: File[]): Promise<Adjunto[]> {
  const subidos: Adjunto[] = [];
  for (const archivo of archivos) {
    const formData = new FormData();
    formData.append("file", archivo);
    const res = await fetch("/api/erp/uploadFile", {
      method: "POST",
      body: formData,
    });
    if (!res.ok) throw new Error(`No se pudo subir «${archivo.name}»`);
    const cuerpo = await res.json();
    subidos.push({
      s3Key: cuerpo.file.public || cuerpo.file.url,
      fileName: archivo.name,
    });
  }
  return subidos;
}

/** Archivos de una factura, incluido el campo antiguo `attachedfileurl`. */
export function adjuntosDeMetadata(
  meta: Record<string, unknown> | null | undefined,
): Adjunto[] {
  if (!meta || typeof meta !== "object") return [];
  if (Array.isArray(meta.files) && meta.files.length > 0)
    return (meta.files as Partial<Adjunto>[])
      .filter((f) => typeof f?.s3Key === "string")
      .map((f) => ({
        s3Key: f.s3Key as string,
        fileName: f.fileName || "Factura",
      }));
  return typeof meta.attachedfileurl === "string" && meta.attachedfileurl
    ? [{ s3Key: meta.attachedfileurl, fileName: "Factura" }]
    : [];
}

/**
 * Sube y agrega archivos a una factura. El servidor lee los actuales y concatena
 * (`appendFiles`), así que nunca se pisan los que ya tenía.
 */
export async function adjuntarAFactura(
  facturaId: string | number,
  archivos: File[],
): Promise<void> {
  const nuevos = await subirAdjuntos(archivos);
  const res = await fetch("/api/erp/pendingRecord/update", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: Number(facturaId), appendFiles: nuevos }),
  });
  if (!res.ok) throw new Error("No se pudo guardar el adjunto en la factura");
}
