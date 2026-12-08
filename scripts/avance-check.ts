/* Comprueba la imputación de facturas a partidas del presupuesto.
 * Uso: npx tsx scripts/avance-check.ts */
import {
  avancePorPartida,
  importesPorCategoria,
  resolverPartida,
  resumenEjecucion,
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

// Diferencia contra el presupuesto: una partida de 10,000 con 12,000 gastados pierde 2,000.
const dif = avancePorPartida({
  categorias,
  ventas: [],
  compras: [
    factura({ isSell: 0 }, [
      { comment: "P18 · Excavación", quantity: 1, price: 12000 },
      { comment: "P01", quantity: 1, price: 3000 },
      { comment: "nada que ver", quantity: 2, price: 500 },
    ]),
  ],
});
igual("sin partida: gastado", dif.sinPartida.gastado, 1000);
igual("totales.gastado solo cuenta lo ligado", dif.totales.gastado, 15000);
const base = {
  presupuesto: { moneda: "DOP" as const },
  total: 14000,
  importes: { "pres-d": 10000, "pres-a": 4000 },
  avance: dif,
};
const res = resumenEjecucion(base);
igual("resumen: presupuestado", res.presupuestado, 14000);
igual("resumen: ejecutado incluye sin partida", res.ejecutado, 16000);
igual("resumen: diferencia negativa es pérdida", res.diferencia, -2000);
igual("resumen: una sola excedida", res.excedidas, 1);
igual("resumen: sin partida", res.sinPartida, 1000);
const enUsd = resumenEjecucion({
  ...base,
  presupuesto: { moneda: "USD" },
  total: 1000,
  importes: { "pres-d": 1000 },
});
igual("resumen USD: presupuesto en pesos", enUsd.presupuestado, 62800);
igual("resumen USD: diferencia en pesos", enUsd.diferencia, 62800 - 16000);
igual(
  "importesPorCategoria: ids con prefijo",
  Object.keys(
    importesPorCategoria(
      {
        version: 1,
        moneda: "DOP",
        zonas: [
          {
            id: "z",
            nombre: "Z",
            partidas: [
              {
                id: "p1",
                codigo: "P01",
                descripcion: "x",
                cantidad: 1,
                unidad: "u",
                precioUnitario: 5,
              },
            ],
          },
        ],
        indirectos: [
          { id: "i1", nombre: "I", porcentaje: 10, base: "directos" },
        ],
      },
      {
        partidas: { p1: 5 },
        zonas: { z: 5 },
        indirectos: { i1: 0.5 },
        directos: 5,
        totalIndirectos: 0.5,
        total: 5.5,
      },
    ),
  ).join(),
  "pres-p1,pres-ind-i1",
);

console.log(fallos ? `\n${fallos} fallos` : "\nTodo en orden");
process.exit(fallos ? 1 : 0);
