import { createHmac, timingSafeEqual } from "node:crypto";

export const ACTIONS = ["publish", "edit", "reject"] as const;
export type Action = (typeof ACTIONS)[number];

export function isAction(value: string): value is Action {
  return (ACTIONS as readonly string[]).includes(value);
}

export interface ActionClaims {
  /** GID du produit Shopify. */
  productId: string;
  action: Action;
}

export class ActionTokenError extends Error {
  constructor(public readonly reason: "invalid" | "expired") {
    super(reason === "expired" ? "Lien expiré." : "Lien invalide.");
    this.name = "ActionTokenError";
  }
}

const HEADER = Buffer.from(
  JSON.stringify({ alg: "HS256", typ: "JWT" }),
).toString("base64url");

function sign(data: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(data).digest();
}

/** JWT HS256 lié à un produit et à une action : un lien « Rejeter » ne peut pas publier. */
export function signActionToken(
  claims: ActionClaims,
  secret: string,
  ttlSeconds: number,
  now: Date = new Date(),
): string {
  const iat = Math.floor(now.getTime() / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      sub: claims.productId,
      act: claims.action,
      iat,
      exp: iat + ttlSeconds,
    }),
  ).toString("base64url");
  const data = `${HEADER}.${payload}`;
  return `${data}.${sign(data, secret).toString("base64url")}`;
}

export function verifyActionToken(
  token: string,
  secret: string,
  now: Date = new Date(),
): ActionClaims {
  const [header, payload, signature, ...rest] = token.split(".");
  // L'en-tête doit être exactement le nôtre : aucun autre algorithme (`none`...) n'est accepté.
  if (
    !header ||
    !payload ||
    !signature ||
    rest.length > 0 ||
    header !== HEADER
  ) {
    throw new ActionTokenError("invalid");
  }
  const expected = sign(`${header}.${payload}`, secret);
  const received = Buffer.from(signature, "base64url");
  if (
    received.length !== expected.length ||
    !timingSafeEqual(received, expected)
  ) {
    throw new ActionTokenError("invalid");
  }
  let claims: { sub?: unknown; act?: unknown; exp?: unknown };
  try {
    claims = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as typeof claims;
  } catch {
    throw new ActionTokenError("invalid");
  }
  const { sub, act, exp } = claims;
  if (typeof sub !== "string" || typeof act !== "string" || !isAction(act)) {
    throw new ActionTokenError("invalid");
  }
  if (typeof exp !== "number" || exp * 1000 <= now.getTime())
    throw new ActionTokenError("expired");
  return { productId: sub, action: act };
}
