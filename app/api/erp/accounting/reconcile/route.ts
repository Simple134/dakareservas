import { NextRequest } from "next/server";
import { conAdmin, leerJson, idDe } from "@/src/lib/accounting/http";
import {
  applyMatches,
  ContabilidadError,
  proposeMatches,
} from "@/src/lib/data/accounting";

/** GET ?bankAccountId=&days=3 — propone emparejamientos, no escribe nada. */
export const GET = (request: NextRequest) =>
  conAdmin(request, "proponer la conciliación", () => {
    const p = request.nextUrl.searchParams;
    const days = p.has("days") ? Number(p.get("days")) : 3;
    if (!Number.isInteger(days) || days < 0 || days > 30) {
      throw new ContabilidadError("days debe ser un entero entre 0 y 30");
    }
    return proposeMatches(idDe(p.get("bankAccountId") ?? ""), days);
  });

/** POST { bankAccountId, matches: [{ statementLineId, journalLineId }] } */
export const POST = (request: NextRequest) =>
  conAdmin(request, "aplicar la conciliación", async () => {
    const body = await leerJson<{
      bankAccountId?: number;
      matches?: { statementLineId: number; journalLineId: number }[];
    }>(request);
    const applied = await applyMatches(
      idDe(String(body.bankAccountId)),
      body.matches ?? [],
    );
    return { applied };
  });
