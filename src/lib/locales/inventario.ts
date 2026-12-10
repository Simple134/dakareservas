import { esMoneda, type Moneda } from "@/src/lib/locales/moneda";
import type { AppData } from "@/src/types/erp";

export type EstadoNoVendido = "DISPONIBLE" | "RESERVADO" | "BLOQUEADO";

export interface MontoCantidad {
  monto: number;
  cantidad: number;
}

export interface InventarioMoneda {
  moneda: Moneda;
  total: MontoCantidad;
  vendido: MontoCantidad;
  porVender: MontoCantidad;
  porEstado: Record<EstadoNoVendido, MontoCantidad>;
}

const vacio = (): MontoCantidad => ({ monto: 0, cantidad: 0 });
const sumar = (a: MontoCantidad, monto: number) => {
  a.monto += monto;
  a.cantidad += 1;
};

/**
 * Valor de los locales por moneda, nunca mezcladas. Vendido es solo VENDIDO;
 * todo lo demás es por vender. Sin moneda propia el local usa la de
 * `monedaDe` (la que ya dedujo su cuenta) y, si tampoco hay, USD.
 */
export function valorDeInventario(
  locales: AppData[],
  monedaDe?: Map<number, Moneda>,
): InventarioMoneda[] {
  const porMoneda = new Map<Moneda, InventarioMoneda>();
  for (const l of locales) {
    const d = l.data ?? {};
    const moneda: Moneda = esMoneda(d.currency)
      ? d.currency
      : (monedaDe?.get(Number(d.id)) ?? "USD");
    let r = porMoneda.get(moneda);
    if (!r) {
      r = {
        moneda,
        total: vacio(),
        vendido: vacio(),
        porVender: vacio(),
        porEstado: {
          DISPONIBLE: vacio(),
          RESERVADO: vacio(),
          BLOQUEADO: vacio(),
        },
      };
      porMoneda.set(moneda, r);
    }
    const valor = Number(d.total_value) || 0;
    sumar(r.total, valor);
    if (d.status === "VENDIDO") {
      sumar(r.vendido, valor);
    } else {
      sumar(r.porVender, valor);
      if (d.status in r.porEstado)
        sumar(r.porEstado[d.status as EstadoNoVendido], valor);
    }
  }
  return (["USD", "DOP"] as const).flatMap((m) => porMoneda.get(m) ?? []);
}
