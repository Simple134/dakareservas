/* Descripción de una factura a partir de sus líneas. Función pura: la usan el
 * diálogo de alta y el de edición, y `scripts/descripcion-factura-check.ts`. */

interface LineaDescribible {
  description?: string;
  comment?: string | null;
}

/** La partida de la línea como segunda línea del título de una factura, o
 * undefined si no hay o repite la descripción (sin distinguir mayúsculas). */
export const partidaSecundaria = (
  description?: string | null,
  comment?: string | null,
): string | undefined => {
  const d = description?.trim();
  const c = comment?.trim();
  if (!d || !c || d.toLowerCase() === c.toLowerCase()) return undefined;
  return c;
};

const MAX = 160;
const SEPARADOR = " · ";
const CODIGO = /^([^\d\s]*)(\d+)$/;

/** «P01 · Desmontaje» -> «P01»; null si el texto no tiene forma de partida. */
const codigoDe = (comment: string): string | null => {
  const i = comment.indexOf(SEPARADOR);
  if (i <= 0) return null;
  return comment.slice(0, i).trim() || null;
};

/** ["P01","P02","P03","P05"] -> "P01–P03, P05". Solo une códigos consecutivos
 * con el mismo prefijo y la misma cantidad de dígitos. */
function comprimirCodigos(codigos: string[]): string {
  const tramos: { ini: string; fin: string }[] = [];
  for (const c of codigos) {
    const ultimo = tramos[tramos.length - 1];
    if (ultimo && sigue(ultimo.fin, c)) ultimo.fin = c;
    else tramos.push({ ini: c, fin: c });
  }
  return tramos
    .map((t) => (t.ini === t.fin ? t.ini : `${t.ini}–${t.fin}`))
    .join(", ");
}

const sigue = (previo: string, actual: string): boolean => {
  const a = CODIGO.exec(previo);
  const b = CODIGO.exec(actual);
  return (
    !!a &&
    !!b &&
    a[1] === b[1] &&
    a[2].length === b[2].length &&
    Number(b[2]) === Number(a[2]) + 1
  );
};

const recortar = (texto: string) =>
  texto.length > MAX ? `${texto.slice(0, MAX - 1).trimEnd()}…` : texto;

export function describirFactura({
  proyecto,
  lineas,
  tituloGeneral,
}: {
  proyecto?: string;
  lineas: LineaDescribible[];
  tituloGeneral?: string;
}): string {
  const prefijo = proyecto?.trim() ? `${proyecto.trim()}${SEPARADOR}` : "";

  const titulo = tituloGeneral?.trim();
  if (titulo) return recortar(prefijo + titulo);

  // Una partida distinta por código, en orden de aparición.
  const partidas = new Map<string, string>();
  for (const l of lineas) {
    const comment = l.comment?.trim();
    const codigo = comment ? codigoDe(comment) : null;
    if (comment && codigo && !partidas.has(codigo))
      partidas.set(codigo, comment);
  }

  if (partidas.size === 1) return recortar(prefijo + [...partidas.values()][0]);
  if (partidas.size > 1)
    return recortar(
      `${prefijo}${partidas.size} partidas del presupuesto (${comprimirCodigos([...partidas.keys()])})`,
    );

  const descripciones = lineas
    .map((l) => l.description?.trim())
    .filter((d): d is string => Boolean(d));
  if (descripciones.length === 0) return prefijo.replace(/ · $/, "");
  const mostradas = descripciones.slice(0, 3).join(", ");
  const resto = descripciones.length - 3;
  return recortar(
    prefijo + (resto > 0 ? `${mostradas} y ${resto} más` : mostradas),
  );
}
