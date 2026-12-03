import { NextRequest } from "next/server";
import { conAdmin, idDe, leerJson } from "@/src/lib/accounting/http";
import { voidJournalEntry } from "@/src/lib/data/accounting";

export const POST = async (
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) =>
  conAdmin(request, "anular el asiento", async () => {
    const id = idDe((await params).id);
    const { reason } = await leerJson<{ reason?: string }>(request);
    return voidJournalEntry(id, reason);
  });
