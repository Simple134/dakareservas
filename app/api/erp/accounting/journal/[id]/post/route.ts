import { NextRequest } from "next/server";
import { conAdmin, idDe } from "@/src/lib/accounting/http";
import { postJournalEntry } from "@/src/lib/data/accounting";

export const POST = async (
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) =>
  conAdmin(request, "contabilizar el asiento", async () =>
    postJournalEntry(idDe((await params).id)),
  );
