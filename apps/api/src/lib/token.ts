import { createHmac, timingSafeEqual } from "node:crypto";

interface SessionClaims {
  sub: string;
  exp: number;
  iss: "sahaj";
}

/** Minimal HS256 JWT (no dependency). Replace with Cognito/real JWT in staging. */
export function signSessionToken(sessionId: string, secret: string, ttlSeconds = 1800): string {
  const header = { alg: "HS256", typ: "JWT" };
  const payload: SessionClaims = {
    sub: sessionId,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    iss: "sahaj",
  };

  const data = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const signature = createHmac("sha256", secret).update(data).digest("base64url");
  return `${data}.${signature}`;
}

export function verifySessionToken(token: string, secret: string): SessionClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  if (!header || !payload || !signature) return null;

  const expected = createHmac("sha256", secret).update(`${header}.${payload}`).digest("base64url");

  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as SessionClaims;
    if (claims.iss !== "sahaj") return null;
    if (claims.exp * 1000 < Date.now()) return null;
    return claims;
  } catch {
    return null;
  }
}

function b64url(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}
