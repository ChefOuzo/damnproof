export type SessionClaims = { tenantId: string; expiresAt: number };

export async function verifySession(header: string | null, secret: string | undefined, nowSeconds = Math.floor(Date.now() / 1000)): Promise<string | undefined> {
  if (!secret || !header?.startsWith("Bearer ")) return undefined;
  const token = header.slice("Bearer ".length);
  const parts = token.split(".");
  if (parts.length !== 2) return undefined;
  const [payload, signature] = parts;
  let claims: SessionClaims;
  try { claims = JSON.parse(new TextDecoder().decode(fromBase64Url(payload))) as SessionClaims; } catch { return undefined; }
  if (typeof claims.tenantId !== "string" || !claims.tenantId || typeof claims.expiresAt !== "number" || claims.expiresAt <= nowSeconds) return undefined;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
  const actual = fromBase64Url(signature);
  if (actual.length !== expected.length) return undefined;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) difference |= expected[index] ^ actual[index];
  return difference === 0 ? claims.tenantId : undefined;
}

function fromBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("invalid base64url");
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}
