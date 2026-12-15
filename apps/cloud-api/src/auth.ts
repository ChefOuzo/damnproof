export type SessionClaims = { tenantId: string; githubUserId?: string; expiresAt: number };

export type SignedStateClaims = { value: string; expiresAt: number };

const SESSION_COOKIE = "damnproof_session";
const STATE_COOKIE = "damnproof_oauth_state";
const INSTALL_COOKIE = "damnproof_install_state";

export async function issueSession(claims: SessionClaims, secret: string | undefined): Promise<string> {
  if (!secret) throw new Error("CONFIGURATION_REQUIRED: AUTH_SESSION_SECRET");
  return signPayload(claims, secret);
}

export async function issueSignedState(value: string, secret: string | undefined, expiresAt = Math.floor(Date.now() / 1000) + 600): Promise<string> {
  if (!secret) throw new Error("CONFIGURATION_REQUIRED: AUTH_SESSION_SECRET");
  return signPayload({ value, expiresAt }, secret);
}

export async function verifySession(header: string | null, secret: string | undefined, nowSeconds = Math.floor(Date.now() / 1000)): Promise<string | undefined> {
  const claims = await verifySessionClaims(header, secret, nowSeconds);
  return claims?.tenantId;
}

export async function verifySessionClaims(header: string | null, secret: string | undefined, nowSeconds = Math.floor(Date.now() / 1000)): Promise<SessionClaims | undefined> {
  if (!secret || !header?.startsWith("Bearer ")) return undefined;
  const claims = await verifyPayload<SessionClaims>(header.slice("Bearer ".length), secret, nowSeconds);
  return claims && typeof claims.tenantId === "string" && claims.tenantId ? claims : undefined;
}

export async function verifyCookie(cookieHeader: string | null, name: string, secret: string | undefined, nowSeconds = Math.floor(Date.now() / 1000)): Promise<string | undefined> {
  if (!secret || !cookieHeader) return undefined;
  const match = cookieHeader.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${name}=`));
  if (!match) return undefined;
  const claims = await verifyPayload<SessionClaims>(decodeURIComponent(match.slice(name.length + 1)), secret, nowSeconds);
  return claims?.tenantId;
}

export async function verifyCookieClaims(cookieHeader: string | null, name: string, secret: string | undefined, nowSeconds = Math.floor(Date.now() / 1000)): Promise<SessionClaims | undefined> {
  if (!secret || !cookieHeader) return undefined;
  const match = cookieHeader.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${name}=`));
  if (!match) return undefined;
  return verifyPayload<SessionClaims>(decodeURIComponent(match.slice(name.length + 1)), secret, nowSeconds);
}

export async function verifySignedState(token: string | undefined, secret: string | undefined, nowSeconds = Math.floor(Date.now() / 1000)): Promise<string | undefined> {
  if (!token || !secret) return undefined;
  const claims = await verifyPayload<SignedStateClaims>(token, secret, nowSeconds);
  return claims && typeof claims.value === "string" ? claims.value : undefined;
}

export function sessionCookie(token: string, maxAgeSeconds = 60 * 60 * 24 * 7): string {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Max-Age=${maxAgeSeconds}; Path=/; HttpOnly; Secure; SameSite=None`;
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=None`;
}

export function stateCookie(name: string, token: string): string {
  // GitHub completes OAuth from a different site. Keep the signed state binding
  // while allowing this short-lived HttpOnly cookie on the cross-site callback.
  return `${name}=${encodeURIComponent(token)}; Max-Age=600; Path=/; HttpOnly; Secure; SameSite=None`;
}

export function sessionCookieName(): string { return SESSION_COOKIE; }
export function oauthStateCookieName(): string { return STATE_COOKIE; }
export function installStateCookieName(): string { return INSTALL_COOKIE; }

async function signPayload(value: object, secret: string): Promise<string> {
  const payload = toBase64Url(JSON.stringify(value));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
  return `${payload}.${toBase64Url(signature)}`;
}

async function verifyPayload<T extends { expiresAt: number }>(token: string, secret: string, nowSeconds: number): Promise<T | undefined> {
  const parts = token.split(".");
  if (parts.length !== 2) return undefined;
  const [payload, signature] = parts;
  try {
    const claims = JSON.parse(new TextDecoder().decode(fromBase64Url(payload))) as T;
    if (typeof claims.expiresAt !== "number" || claims.expiresAt <= nowSeconds) return undefined;
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const expected = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
    const actual = fromBase64Url(signature);
    if (actual.length !== expected.length) return undefined;
    let difference = 0;
    for (let index = 0; index < expected.length; index += 1) difference |= expected[index] ^ actual[index];
    return difference === 0 ? claims : undefined;
  } catch { return undefined; }
}

function fromBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("invalid base64url");
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function toBase64Url(value: string | Uint8Array): string {
  const binary = typeof value === "string" ? btoa(value) : btoa(String.fromCharCode(...value));
  return binary.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
