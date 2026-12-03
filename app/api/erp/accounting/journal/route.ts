import { NextRequest } from "next/server";
import { conAdmin, leerJson } from "@/src/lib/accounting/http";
import {
  createJournalEntry,
  listJournalEntries,
} from "@/src/lib/data/accounting";
import type {
  JournalEntryPayload,
  JournalKind,
  JournalStatus,
} from "@/src/types/accounting";

export const GET = (request: NextRequest) =>
  conAdmin(request, "listar los asientos", () => {
    const p = request.nextUrl.searchParams;
    return listJournalEntries({
      from: p.get("from") ?? undefined,
      to: p.get("to") ?? undefined,
      kind: (p.get("kind") as JournalKind) ?? undefined,
      status: (p.get("status") as JournalStatus) ?? undefined,
      page: p.has("page") ? Number(p.get("page")) : undefined,
      pageSize: p.has("pageSize") ? Number(p.get("pageSize")) : undefined,
    });
  });

export const POST = (request: NextRequest) =>
  conAdmin(
    request,
    "crear el asiento",
    async () =>
      createJournalEntry(await leerJson<JournalEntryPayload>(request)),
    201,
  );
