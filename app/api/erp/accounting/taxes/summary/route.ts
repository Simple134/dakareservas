import { NextRequest } from "next/server";
import { conAdmin } from "@/src/lib/accounting/http";
import { taxSummary } from "@/src/lib/data/accounting";

/** GET ?year=AAAA (por defecto, el año en curso). */
export const GET = (request: NextRequest) =>
  conAdmin(request, "resumir los impuestos", () =>
    taxSummary(
      Number(
        request.nextUrl.searchParams.get("year") ?? new Date().getFullYear(),
      ),
    ),
  );
