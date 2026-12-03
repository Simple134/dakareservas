import { NextRequest } from "next/server";
import { conAdmin, leerJson, idDe } from "@/src/lib/accounting/http";
import {
  importStatementLines,
  listStatementLines,
} from "@/src/lib/data/accounting";
import type { StatementLinePayload } from "@/src/types/accounting";

/** GET ?bankAccountId=&from=&to=&matched=true|false */
export const GET = (request: NextRequest) =>
  conAdmin(request, "listar el extracto", () => {
    const p = request.nextUrl.searchParams;
    const matched = p.get("matched");
    return listStatementLines(idDe(p.get("bankAccountId") ?? ""), {
      from: p.get("from") ?? undefined,
      to: p.get("to") ?? undefined,
      matched: matched === null ? undefined : matched === "true",
    });
  });

/** POST { bankAccountId, lines: [{ lineDate, description?, reference?, amount }] } */
export const POST = (request: NextRequest) =>
  conAdmin(
    request,
    "importar el extracto",
    async () => {
      const body = await leerJson<{
        bankAccountId?: number;
        lines?: StatementLinePayload[];
      }>(request);
      return importStatementLines(
        idDe(String(body.bankAccountId)),
        body.lines ?? [],
      );
    },
    201,
  );
