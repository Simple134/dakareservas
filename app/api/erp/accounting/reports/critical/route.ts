import { NextRequest } from "next/server";
import { conAdmin } from "@/src/lib/accounting/http";
import { cuentasCriticas } from "@/src/lib/data/accounting";

/** GET ?limit= (por defecto 8, máximo 50). */
export const GET = (request: NextRequest) =>
  conAdmin(request, "listar las cuentas críticas", () => {
    const limit = Number(request.nextUrl.searchParams.get("limit") ?? 8);
    return cuentasCriticas(
      Number.isInteger(limit) ? Math.min(Math.max(limit, 1), 50) : 8,
    );
  });
