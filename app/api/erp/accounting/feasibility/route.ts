import { NextRequest } from "next/server";
import { conAdmin } from "@/src/lib/accounting/http";
import { factibilidadDeProyectos } from "@/src/lib/data/factibilidad";

/** GET ?divisionId= (opcional: sin él, todos los proyectos). No depende de la migración contable. */
export const GET = (request: NextRequest) =>
  conAdmin(request, "calcular la factibilidad", () => {
    const id = Number(request.nextUrl.searchParams.get("divisionId"));
    return factibilidadDeProyectos(id > 0 ? id : undefined);
  });
