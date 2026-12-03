import { NextRequest } from "next/server";
import { conAdmin, leerJson } from "@/src/lib/accounting/http";
import { createBankAccount, listBankAccounts } from "@/src/lib/data/accounting";
import type { BankAccountPayload } from "@/src/types/accounting";

export const GET = (request: NextRequest) =>
  conAdmin(request, "listar las cuentas bancarias", listBankAccounts);

export const POST = (request: NextRequest) =>
  conAdmin(
    request,
    "crear la cuenta bancaria",
    async () => createBankAccount(await leerJson<BankAccountPayload>(request)),
    201,
  );
