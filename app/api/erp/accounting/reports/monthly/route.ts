import { NextRequest } from "next/server";
import { conAdmin } from "@/src/lib/accounting/http";
import { flujoMensual } from "@/src/lib/data/accounting";

/** GET ?year= (por defecto, el año en curso). */
export const GET = (request: NextRequest) =>
  conAdmin(request, "generar el flujo mensual", () =>
    flujoMensual(
      Number(
        request.nextUrl.searchParams.get("year") ?? new Date().getFullYear(),
      ),
    ),
  );
