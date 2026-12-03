import { NextRequest } from "next/server";
import { conAdmin } from "@/src/lib/accounting/http";
import { estadoResultados } from "@/src/lib/data/accounting";

/** GET ?from=&to= (por defecto, del 1 de enero del año en curso a hoy). */
export const GET = (request: NextRequest) =>
  conAdmin(request, "generar el estado de resultados", () => {
    const hoy = new Date().toISOString().slice(0, 10);
    const p = request.nextUrl.searchParams;
    return estadoResultados(
      p.get("from") ?? `${hoy.slice(0, 4)}-01-01`,
      p.get("to") ?? hoy,
    );
  });
