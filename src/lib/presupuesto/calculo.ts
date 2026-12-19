import type {
  CategoriaPresupuesto,
  Partida,
  Presupuesto,
  PresupuestoCalculado,
} from "@/src/types/presupuesto";

/** Redondeo a centavos; el toPrecision absorbe el error binario (39272.405 sube a .41). */
export function redondeo2(x: number): number {
  if (!Number.isFinite(x)) return 0;
  const centavos = Math.round(Math.abs(Number((x * 100).toPrecision(14))));
  return (x < 0 ? -centavos : centavos) / 100;
}

export const PREFIJO_CATEGORIA = "pres-";

export function nuevoId(prefijo: string): string {
  return `${prefijo}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-3)}`;
}

export function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

export function calcularPresupuesto(p: Presupuesto): PresupuestoCalculado {
  const partidas: Record<string, number> = {};
  const zonas: Record<string, number> = {};
  let directos = 0;
  for (const zona of p.zonas) {
    let subtotal = 0;
    for (const partida of zona.partidas) {
      const importe =
        partida.importeFijo ??
        redondeo2(partida.cantidad * partida.precioUnitario);
      partidas[partida.id] = importe;
      subtotal += importe;
    }
    zonas[zona.id] = redondeo2(subtotal);
    directos += subtotal;
  }
  directos = redondeo2(directos);

  const indirectos: Record<string, number> = {};
  let totalIndirectos = 0;
  for (const ind of p.indirectos) {
    // Una base que no sea un indirecto anterior cae a los gastos directos.
    const importe =
      ind.base === "fijo"
        ? redondeo2(ind.montoFijo ?? 0)
        : redondeo2(
            ((indirectos[ind.base] ?? directos) * ind.porcentaje) / 100,
          );
    indirectos[ind.id] = importe;
    totalIndirectos += importe;
  }
  totalIndirectos = redondeo2(totalIndirectos);

  return {
    partidas,
    zonas,
    indirectos,
    directos,
    totalIndirectos,
    total: redondeo2(directos + totalIndirectos),
  };
}

export function nombreCategoria(
  partida: Pick<Partida, "codigo" | "descripcion">,
) {
  return `${partida.codigo} · ${partida.descripcion}`.trim();
}

/** Categorías de presupuesto (las que enlazan facturas por nombre) a partir de las partidas e indirectos. */
export function categoriasDesdePresupuesto(
  p: Presupuesto,
  calc: PresupuestoCalculado = calcularPresupuesto(p),
): CategoriaPresupuesto[] {
  const usados = new Set<string>();
  const unico = (nombre: string) => {
    let n = nombre;
    for (let i = 2; usados.has(n); i++) n = `${nombre} (${i})`;
    usados.add(n);
    return n;
  };
  const porcentaje = (monto: number) =>
    calc.total > 0 ? (monto / calc.total) * 100 : 0;

  const categorias: CategoriaPresupuesto[] = [];
  for (const zona of p.zonas) {
    for (const partida of zona.partidas) {
      const amount = calc.partidas[partida.id] ?? 0;
      categorias.push({
        id: `${PREFIJO_CATEGORIA}${partida.id}`,
        name: unico(nombreCategoria(partida)),
        amount,
        percentage: porcentaje(amount),
      });
    }
  }
  for (const ind of p.indirectos) {
    const amount = calc.indirectos[ind.id] ?? 0;
    categorias.push({
      id: `${PREFIJO_CATEGORIA}ind-${ind.id}`,
      name: unico(ind.nombre),
      amount,
      percentage: porcentaje(amount),
    });
  }
  return categorias;
}

/** Códigos normalizados que usan varias partidas; los vacíos se ignoran. */
export function codigosDuplicados(p: Presupuesto): Set<string> {
  const vistos = new Set<string>();
  const repetidos = new Set<string>();
  for (const zona of p.zonas)
    for (const partida of zona.partidas) {
      const codigo = normalizar(partida.codigo);
      if (!codigo) continue;
      if (vistos.has(codigo)) repetidos.add(codigo);
      vistos.add(codigo);
    }
  return repetidos;
}

/** Códigos normalizados de partidas vigentes que coinciden con uno retirado. */
export function codigosRetiradosEnUso(p: Presupuesto): Set<string> {
  const retirados = new Set((p.codigosRetirados ?? []).map(normalizar));
  const enUso = new Set<string>();
  for (const zona of p.zonas)
    for (const partida of zona.partidas) {
      const codigo = normalizar(partida.codigo);
      if (codigo && retirados.has(codigo)) enUso.add(codigo);
    }
  return enUso;
}

/** Repetidos o retirados: cualquiera impide guardar, porque las facturas enlazan por código. */
export function codigosEnConflicto(p: Presupuesto): Set<string> {
  return new Set([...codigosDuplicados(p), ...codigosRetiradosEnUso(p)]);
}

/** Siguiente código libre con el formato P01, P02… (P31 tras P30); cuenta también los retirados. */
export function siguienteCodigo(p: Presupuesto): string {
  let max = 0;
  const considerar = (codigo: string) => {
    const n = /^P(\d+)$/i.exec(codigo.trim())?.[1];
    if (n) max = Math.max(max, Number(n));
  };
  for (const zona of p.zonas)
    for (const partida of zona.partidas) considerar(partida.codigo);
  for (const codigo of p.codigosRetirados ?? []) considerar(codigo);
  return `P${String(max + 1).padStart(2, "0")}`;
}

/** ¿El código ya lo usa una partida o lo retiró una partida borrada? */
function codigoUsado(p: Presupuesto, codigo: string): boolean {
  const buscado = normalizar(codigo);
  return (
    (p.codigosRetirados ?? []).some((c) => normalizar(c) === buscado) ||
    p.zonas.some((z) =>
      z.partidas.some((x) => normalizar(x.codigo) === buscado),
    )
  );
}

/** Anexa un presupuesto importado: zonas e indirectos con el mismo nombre se fusionan. */
export function anexarPresupuesto(
  base: Presupuesto,
  nuevo: Presupuesto,
): Presupuesto {
  const zonas = base.zonas.map((z) => ({ ...z, partidas: [...z.partidas] }));
  const resultado: Presupuesto = {
    ...base,
    zonas,
    indirectos: base.indirectos.map((x) => ({ ...x })),
  };
  for (const zn of nuevo.zonas) {
    let destino = zonas.find(
      (z) => normalizar(z.nombre) === normalizar(zn.nombre),
    );
    if (!destino) {
      destino = { id: zn.id, nombre: zn.nombre, partidas: [] };
      zonas.push(destino);
    }
    for (const partida of zn.partidas) {
      // El código identifica la partida en el proyecto: si ya existe, se reasigna.
      destino.partidas.push({
        ...partida,
        codigo: codigoUsado(resultado, partida.codigo)
          ? siguienteCodigo(resultado)
          : partida.codigo,
      });
    }
  }

  const idFinal = new Map<string, string>();
  for (const ind of nuevo.indirectos) {
    const existente = resultado.indirectos.find(
      (x) => normalizar(x.nombre) === normalizar(ind.nombre),
    );
    if (existente) {
      existente.porcentaje = ind.porcentaje;
      if (ind.base === "fijo") {
        existente.base = "fijo";
        existente.montoFijo = ind.montoFijo;
      }
      idFinal.set(ind.id, existente.id);
    } else {
      idFinal.set(ind.id, ind.id);
      resultado.indirectos.push({
        ...ind,
        base:
          ind.base === "directos" || ind.base === "fijo"
            ? ind.base
            : (idFinal.get(ind.base) ?? "directos"),
      });
    }
  }
  return resultado;
}

/** Anexa todas las partidas del presupuesto importado a una zona existente, ignorando sus zonas e indirectos. */
export function anexarPartidasAZona(
  base: Presupuesto,
  nuevo: Presupuesto,
  zonaId: string,
): Presupuesto {
  const zonas = base.zonas.map((z) => ({ ...z, partidas: [...z.partidas] }));
  const destino = zonas.find((z) => z.id === zonaId);
  if (!destino) return base;
  const resultado: Presupuesto = { ...base, zonas };
  for (const partida of nuevo.zonas.flatMap((z) => z.partidas)) {
    destino.partidas.push({
      ...partida,
      codigo: codigoUsado(resultado, partida.codigo)
        ? siguienteCodigo(resultado)
        : partida.codigo,
    });
  }
  return resultado;
}
