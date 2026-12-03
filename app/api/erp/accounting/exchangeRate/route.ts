import { NextRequest } from "next/server";
import { conAdmin } from "@/src/lib/accounting/http";
import { getTasaDelDia } from "@/src/lib/data/tasaDelDia";

/** GET: tasa de referencia del día del Banco Central (valor venta). */
export const GET = (request: NextRequest) =>
  conAdmin(request, "consultar la tasa del día", () => getTasaDelDia());
