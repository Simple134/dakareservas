const celda = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Plantilla CSV con una zona de ejemplo y los costos indirectos estándar. */
export function plantillaPresupuestoCSV(): string {
  const filas: (string | number)[][] = [
    [
      "Código",
      "Partida",
      "Cantidad",
      "Unidad",
      "Precio unitario RD$",
      "Importe RD$",
    ],
    ["ZONA 1 / EXTERIOR"],
    ["P01", "Desmontaje y montaje de toldo", 1, "P.A", 12386.61, 12386.61],
    ["P02", "Impermeabilizante elastomérico", 18, "M²", 990, 17820],
    ["Subtotal zona 1", "", "", "", "", 30206.61],
    ["GASTOS DIRECTOS", "", "", "", "", 30206.61],
    ["COSTOS INDIRECTOS"],
    ["Dirección técnica", "10%", 30206.61, "", "", 3020.66],
    ["Administración", "3%", 30206.61, "", "", 906.2],
    ["Transporte", "3%", 30206.61, "", "", 906.2],
    ["ITBIS dirección técnica", "18%", 3020.66, "", "", 543.72],
    ["Imprevistos", "5%", 30206.61, "", "", 1510.33],
    ["GASTOS INDIRECTOS", "", "", "", "", 6887.11],
    ["TOTAL GENERAL", "", "", "", "", 37093.72],
  ];
  return "﻿" + filas.map((f) => f.map(celda).join(",")).join("\r\n");
}
