/** Reparto de un pago en grupo entre facturas, de la más antigua a la más reciente. */

export class ErrorValidacionPago extends Error {
  readonly statusCode = 400;
}

export interface FacturaPendiente {
  id: number;
  fecha: string;
  pendiente: number;
}

export interface PartePago {
  id: number;
  monto: number;
  /** Lo que queda por pagar de la factura tras este pago. */
  restante: number;
}

const aCentavos = (n: number) => Math.round(n * 100);

/**
 * Reparte `monto` (por defecto, todo lo pendiente) en centavos exactos.
 * Devuelve todas las facturas ordenadas por fecha e id; las que no alcanza el
 * monto quedan con `monto: 0`.
 */
export function repartirPago(
  facturas: FacturaPendiente[],
  monto?: number,
): PartePago[] {
  if (facturas.some((f) => !(aCentavos(f.pendiente) > 0))) {
    throw new ErrorValidacionPago("Hay facturas sin saldo pendiente");
  }
  const totalCent = facturas.reduce((s, f) => s + aCentavos(f.pendiente), 0);
  const montoCent = monto === undefined ? totalCent : aCentavos(monto);

  if (!Number.isFinite(montoCent) || montoCent <= 0) {
    throw new ErrorValidacionPago("El monto debe ser mayor a 0");
  }
  if (montoCent > totalCent) {
    throw new ErrorValidacionPago(
      "El monto no puede ser mayor al total pendiente",
    );
  }

  const orden = [...facturas].sort(
    (a, b) => a.fecha.localeCompare(b.fecha) || a.id - b.id,
  );
  let resto = montoCent;
  return orden.map((f) => {
    const pend = aCentavos(f.pendiente);
    const parte = Math.min(pend, resto);
    resto -= parte;
    return { id: f.id, monto: parte / 100, restante: (pend - parte) / 100 };
  });
}
