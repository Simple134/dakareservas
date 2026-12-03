import { NextRequest } from "next/server";
import { conAdmin } from "@/src/lib/accounting/http";
import { syncJournal } from "@/src/lib/data/accounting";

export const POST = (request: NextRequest) =>
  conAdmin(request, "sincronizar los asientos", syncJournal);
