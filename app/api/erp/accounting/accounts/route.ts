import { NextRequest } from "next/server";
import { conAdmin, leerJson } from "@/src/lib/accounting/http";
import {
  ContabilidadError,
  createAccount,
  listAccounts,
  updateAccount,
} from "@/src/lib/data/accounting";
import type { AccountPayload } from "@/src/types/accounting";

export const GET = (request: NextRequest) =>
  conAdmin(request, "listar las cuentas", listAccounts);

export const POST = (request: NextRequest) =>
  conAdmin(
    request,
    "crear la cuenta",
    async () => createAccount(await leerJson<AccountPayload>(request)),
    201,
  );

/** PUT con `id` en el cuerpo: actualiza los campos enviados. */
export const PUT = (request: NextRequest) =>
  conAdmin(request, "actualizar la cuenta", async () => {
    const { id, ...resto } = await leerJson<
      Partial<AccountPayload> & { id?: number }
    >(request);
    if (!Number.isInteger(id) || (id as number) <= 0) {
      throw new ContabilidadError("Falta el id de la cuenta");
    }
    return updateAccount(id as number, resto);
  });
