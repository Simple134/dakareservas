import { NextRequest } from "next/server";
import { conAdmin, idDe } from "@/src/lib/accounting/http";
import { closeReconciliation } from "@/src/lib/data/accounting";

export const POST = async (
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) =>
  conAdmin(request, "cerrar la conciliación", async () =>
    closeReconciliation(idDe((await params).id)),
  );
