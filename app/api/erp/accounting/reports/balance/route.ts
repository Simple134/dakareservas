import { NextRequest } from "next/server";
import { conAdmin } from "@/src/lib/accounting/http";
import { balanceGeneral } from "@/src/lib/data/accounting";

/** GET ?asOf=AAAA-MM-DD (por defecto, hoy). */
export const GET = (request: NextRequest) =>
  conAdmin(request, "generar el balance general", () =>
    balanceGeneral(
      request.nextUrl.searchParams.get("asOf") ??
        new Date().toISOString().slice(0, 10),
    ),
  );
