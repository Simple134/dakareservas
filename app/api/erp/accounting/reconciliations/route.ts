import { NextRequest } from "next/server";
import { conAdmin, leerJson, idDe } from "@/src/lib/accounting/http";
import {
  createReconciliation,
  listReconciliations,
} from "@/src/lib/data/accounting";
import type { ReconciliationPayload } from "@/src/types/accounting";

export const GET = (request: NextRequest) =>
  conAdmin(request, "listar las conciliaciones", () => {
    const id = request.nextUrl.searchParams.get("bankAccountId");
    return listReconciliations(id ? idDe(id) : undefined);
  });

export const POST = (request: NextRequest) =>
  conAdmin(
    request,
    "crear la conciliación",
    async () =>
      createReconciliation(await leerJson<ReconciliationPayload>(request)),
    201,
  );
