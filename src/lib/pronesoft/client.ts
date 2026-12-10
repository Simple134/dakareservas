/**
 * Cliente de la API REST de Pronesoft (e-CF). Solo corre en el servidor: usa el
 * client secret, que nunca debe llegar al navegador.
 *
 * Sin valores por defecto a propósito: un ambiente o un tenant omitido no puede
 * caer en sandbox ni, peor, emitir a nombre de la cuenta principal.
 */

export interface RespuestaEmision {
  id: string;
  status: string;
  encf: string;
  securityCode: string | null;
  documentStampUrl: string | null;
  signatureDate: string | null;
  stampDate: string | null;
  sequenceConsumed?: boolean;
}

export interface EstadoEcf {
  id?: string;
  status: string;
  legalStatus: string | null;
  encf: string | null;
  trackId?: string | null;
  governmentResponse: unknown;
  securityCode: string | null;
  documentStampUrl: string | null;
  signatureDate: string | null;
}

export class PronesoftError extends Error {
  constructor(
    message: string,
    /** Estado HTTP; 0 si la llamada no llegó a Pronesoft. */
    readonly status: number,
    readonly code?: string,
    readonly violations?: unknown[],
  ) {
    super(message);
    this.name = "PronesoftError";
  }
}

interface Config {
  api: string;
  ambiente: string;
  tenant: string;
  clientId: string;
  clientSecret: string;
}

const VARIABLES = {
  api: "PRONESOFT_API_URL",
  ambiente: "PRONESOFT_ENVIRONMENT",
  tenant: "PRONESOFT_TENANT_ID",
  clientId: "PRONESOFT_CLIENT_ID",
  clientSecret: "PRONESOFT_CLIENT_SECRET",
} as const;

/** Falla si falta cualquier variable; sin `x-tenant-id` la API actúa como la cuenta principal. */
export function configPronesoft(): Config {
  const faltan = Object.values(VARIABLES).filter((v) => !process.env[v]?.trim());
  if (faltan.length) {
    throw new PronesoftError(
      `Falta configurar Pronesoft: ${faltan.join(", ")}.`,
      0,
      "CONFIG",
    );
  }
  const v = (nombre: string) => process.env[nombre]!.trim();
  return {
    api: `${v(VARIABLES.api).replace(/\/+$/, "")}/api/v1`,
    ambiente: v(VARIABLES.ambiente),
    tenant: v(VARIABLES.tenant),
    clientId: v(VARIABLES.clientId),
    clientSecret: v(VARIABLES.clientSecret),
  };
}

/** Ambiente configurado (CerteCF, eCF…); lanza si falta. */
export const ambientePronesoft = () => configPronesoft().ambiente;

let cache: { token: string; vence: number } | null = null;

async function token(cfg: Config, forzar = false): Promise<string> {
  // Se renueva 5 minutos antes de que venza.
  if (!forzar && cache && cache.vence - Date.now() > 5 * 60_000) {
    return cache.token;
  }
  const res = await fetch(`${cfg.api}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      clientId: cfg.clientId,
      clientSecret: cfg.clientSecret,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.accessToken) {
    throw new PronesoftError(
      `Pronesoft no entregó token (${res.status}).`,
      res.status,
    );
  }
  cache = {
    token: j.accessToken,
    vence: Date.now() + (j.expiresIn ?? 3600) * 1000,
  };
  return cache.token;
}

async function llamar<T>(
  ruta: string,
  init: RequestInit = {},
  cfg = configPronesoft(),
): Promise<T> {
  for (const intento of [0, 1]) {
    let res: Response;
    try {
      res = await fetch(`${cfg.api}/${cfg.ambiente}${ruta}`, {
        ...init,
        headers: {
          ...init.headers,
          Authorization: `Bearer ${await token(cfg, intento === 1)}`,
          "Content-Type": "application/json",
          "x-tenant-id": cfg.tenant,
        },
        signal: AbortSignal.timeout(30_000),
      });
    } catch (e) {
      if (e instanceof PronesoftError) throw e;
      throw new PronesoftError(
        `No se pudo contactar a Pronesoft: ${e instanceof Error ? e.message : "error de red"}.`,
        0,
        "RED",
      );
    }
    // Un 401 con token en caché es un token revocado: se pide otro, una sola vez.
    if (res.status === 401 && intento === 0) continue;
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new PronesoftError(
        j.message ?? j.error ?? "sin detalle",
        res.status,
        typeof j.code === "string" ? j.code : undefined,
        Array.isArray(j.violations) ? j.violations : undefined,
      );
    }
    return j as T;
  }
  throw new PronesoftError("Pronesoft rechazó el token.", 401);
}

/**
 * El `Idempotency-Key` evita emitir dos veces ante un reintento: repetirlo
 * devuelve el mismo e-NCF. Un 409 SUBMISSION_IN_PROGRESS significa "reintenta luego".
 */
export function emitirEcf(
  payload: Record<string, unknown>,
  idempotencyKey: string,
) {
  return llamar<RespuestaEmision>("/ecf/submit", {
    method: "POST",
    headers: { "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(payload),
  });
}

export function estadoEcf(id: string) {
  return llamar<EstadoEcf>(`/ecf/status/${encodeURIComponent(id)}`);
}
