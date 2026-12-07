/* Comprueba la imputación de facturas a partidas del presupuesto.
 * Uso: npx tsx scripts/avance-check.ts */
import {
  avancePorPartida,
  resolverPartida,
} from "../src/lib/presupuesto/avance";
import type { InvoiceItem } from "../src/types/erp";
import type { CategoriaPresupuesto } from "../src/types/presupuesto";

let fallos = 0;
const igual = (nombre: string, real: unknown, esperado: unknown) => {
  const ok = real === esperado;
  if (!ok) fallos++;
  console.log(
    `${ok ? "OK  " : "FAIL"} ${nombre}${ok ? "" : ` (real ${real}, esperado ${esperado})`}`,
  );
};

const cat = (id: string, name: string): CategoriaPresupuesto => ({
  id,
  name,
  amount: 0,
  percentage: 0,
});
const categorias = [
  cat("pres-a", "P01 · Limpieza"),
  cat("pres-b", "P02 · Limpieza"),
  cat("pres-c", "P17 · Conexión de tubo a desagüe en área común"),
  cat("pres-d", "P18 · Excavación"),
  cat("pres-ind-x", "Dirección técnica"),
];

const factura = (
  datos: Partial<InvoiceItem>,
  lineas: { comment?: string; quantity: number; price: number }[],
): InvoiceItem =>
  ({
    id: 1,
    type: "INVOICE",
    state: "PENDING",
    currency: "DOP",
    amount: 0,
    paid: 0,
    ...datos,
    elements: lineas.map((l) => ({ ...l, priceAfterVariation: l.price })),
  }) as unknown as InvoiceItem;

igual(
  "nombre exacto",
  resolverPartida("P18 · Excavación", categorias),
  "pres-d",
);
igual(
  "por código sin descripción",
  resolverPartida("p17 conexión", categorias),
  "pres-c",
);
igual(
  "por descripción sin código, tildes y mayúsculas",
  resolverPartida("  conexion DE tubo a  desague en area comun", categorias),
  "pres-c",
);
igual("descripción ambigua", resolverPartida("Limpieza", categorias), null);
igual(
  "código resuelve la ambigüedad",
  resolverPartida("P02", categorias),
  "pres-b",
);
igual(
  "indirecto por nombre",
  resolverPartida("direccion tecnica", categorias),
  "pres-ind-x",
);
igual("comentario vacío", resolverPartida("", categorias), null);

const avance = avancePorPartida({
  categorias,
  ventas: [
    factura({ amount: 1000, paid: 250 }, [
      { comment: "P18 · Excavación", quantity: 2, price: 100 },
      { comment: "P17", quantity: 1, price: 800 },
    ]),
    factura({ id: 2, amount: 500, paid: 0 }, [
      { comment: "texto libre", quantity: 1, price: 500 },
    ]),
    factura({ id: 3, state: "ARCHIVED", amount: 900, paid: 900 }, [
      { comment: "P18 · Excavación", quantity: 9, price: 100 },
    ]),
    factura({ id: 4, type: "QUOTE", amount: 700 }, [
      { comment: "P18 · Excavación", quantity: 7, price: 100 },
    ]),
  ],
  compras: [
    factura({ id: 5, isSell: 0, amount: 300 }, [
      { comment: "Excavación", quantity: 3, price: 100 },
    ]),
    factura({ id: 6, state: "CANCELED", amount: 300 }, [
      { comment: "Excavación", quantity: 3, price: 100 },
    ]),
  ],
});
const d = avance.porCategoria["pres-d"];
const c = avance.porCategoria["pres-c"];
igual("multi-partida: facturado P18", d.facturado, 200);
igual("multi-partida: facturado P17", c.facturado, 800);
igual("cantidad facturada P18", d.cantidadFacturada, 2);
igual("cobro parcial prorrateado P18", d.cobrado, 50);
igual("cobro parcial prorrateado P17", c.cobrado, 200);
igual("compras a gastado", d.gastado, 300);
igual("archivadas, canceladas y cotizaciones ignoradas", d.facturado, 200);
igual("sin partida: facturado", avance.sinPartida.facturado, 500);
igual("totales: facturado", avance.totales.facturado, 1000);
igual("totales: cobrado", avance.totales.cobrado, 250);

const usd = avancePorPartida({
  categorias,
  ventas: [
    factura({ currency: "USD", amount: 10, paid: 10 }, [
      { comment: "P18 · Excavación", quantity: 1, price: 10 },
    ]),
  ],
  compras: [],
});
igual(
  "USD a pesos con la tasa fija",
  usd.porCategoria["pres-d"].facturado,
  628,
);
igual("pagada completa", usd.porCategoria["pres-d"].cobrado, 628);

console.log(fallos ? `\n${fallos} fallos` : "\nTodo en orden");
process.exit(fallos ? 1 : 0);
