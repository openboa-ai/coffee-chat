const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const GUEST_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const PAT_PREFIX = "cc_pat_";
export const ACCESS_TOKEN_PREFIX = "cc_at_";
export const REFRESH_TOKEN_PREFIX = "cc_rt_";

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function randomToken(byteLength = 32): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return base64UrlEncode(bytes);
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return base64UrlEncode(new Uint8Array(digest));
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i += 1) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

export async function verifyPkceS256(codeVerifier: string, codeChallenge: string): Promise<boolean> {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(codeVerifier)) return false;
  const computed = await sha256Base64Url(codeVerifier);
  return timingSafeEqualString(computed, codeChallenge);
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function signEnvelope<T extends object>(payload: T, secret: string): Promise<string> {
  const encoded = base64UrlEncode(encoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(encoded)));
  return `${encoded}.${base64UrlEncode(sig)}`;
}

export async function verifyEnvelope<T>(token: string, secret: string): Promise<T | null> {
  const dot = token.indexOf(".");
  if (dot <= 0 || dot !== token.lastIndexOf(".")) return null;
  const encoded = token.slice(0, dot);
  const sigPart = token.slice(dot + 1);
  try {
    const key = await importHmacKey(secret);
    const expectedSig = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(encoded)));
    if (!timingSafeEqualString(base64UrlEncode(expectedSig), sigPart)) return null;
    return JSON.parse(decoder.decode(base64UrlDecode(encoded))) as T;
  } catch {
    return null;
  }
}

export interface JwkKey extends JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

export interface JwksDocument {
  keys: JwkKey[];
}

export interface VerifiedIdTokenClaims {
  iss: string;
  sub: string;
  aud: string | string[];
  exp: number;
  iat?: number;
  nonce?: string;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
  given_name?: string;
  family_name?: string;
}

export async function verifyOidcIdToken(
  idToken: string,
  jwks: JwksDocument,
  expected: {
    issuer: string | string[];
    audience: string;
    nonce?: string;
    nowSeconds?: number;
  },
): Promise<VerifiedIdTokenClaims> {
  const parts = idToken.split(".");
  if (parts.length !== 3) throw new Error("malformed_id_token");
  const [headerPart, payloadPart, sigPart] = parts;

  const header = JSON.parse(decoder.decode(base64UrlDecode(headerPart))) as { alg?: string; kid?: string };
  const payload = JSON.parse(decoder.decode(base64UrlDecode(payloadPart))) as VerifiedIdTokenClaims;

  const alg = header.alg;
  if (alg !== "RS256" && alg !== "ES256") throw new Error("unsupported_jwt_alg");

  const candidates = jwks.keys.filter(key => (!header.kid || key.kid === header.kid) && (!key.use || key.use === "sig"));
  if (!candidates.length) throw new Error("jwks_key_not_found");

  const signingInput = encoder.encode(`${headerPart}.${payloadPart}`);
  const signature = base64UrlDecode(sigPart);

  let verified = false;
  for (const jwk of candidates) {
    try {
      const importAlg = alg === "RS256"
        ? { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }
        : { name: "ECDSA", namedCurve: "P-256" };
      const verifyAlg = alg === "RS256"
        ? { name: "RSASSA-PKCS1-v1_5" }
        : { name: "ECDSA", hash: "SHA-256" };
      const cryptoKey = await crypto.subtle.importKey("jwk", jwk, importAlg, false, ["verify"]);
      if (await crypto.subtle.verify(verifyAlg, cryptoKey, signature, signingInput)) {
        verified = true;
        break;
      }
    } catch {
      continue;
    }
  }
  if (!verified) throw new Error("invalid_id_token_signature");

  const issuers = Array.isArray(expected.issuer) ? expected.issuer : [expected.issuer];
  if (!issuers.includes(payload.iss)) throw new Error("invalid_id_token_issuer");

  const audMatches = Array.isArray(payload.aud)
    ? payload.aud.includes(expected.audience)
    : payload.aud === expected.audience;
  if (!audMatches) throw new Error("invalid_id_token_audience");

  const now = expected.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= now - 30) throw new Error("expired_id_token");
  if (typeof payload.sub !== "string" || !payload.sub.trim()) throw new Error("missing_id_token_sub");
  if (expected.nonce && payload.nonce !== expected.nonce) throw new Error("invalid_id_token_nonce");

  return payload;
}

export function parseCookie(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${name}=`)) {
      return trimmed.slice(name.length + 1);
    }
  }
  return null;
}

export function sanitizeReturnTo(value: string | null | undefined, fallback = "/me"): string {
  if (!value) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
  if (/[\u0000-\u001F\u007F]/.test(value)) return fallback;
  try {
    const parsed = new URL(value, "https://coffee-chat.invalid");
    if (parsed.origin !== "https://coffee-chat.invalid") return fallback;
    if (!/^\/[A-Za-z0-9/_-]*$/.test(parsed.pathname)) return fallback;
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return fallback;
  }
}

export function isTruthyEmailVerified(value: boolean | string | undefined): boolean {
  return value === true || value === "true";
}

export function parseSafeLinkedInUrl(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:") return null;
    if (url.hostname !== "www.linkedin.com" && url.hostname !== "linkedin.com") return null;
    if (!url.pathname.startsWith("/in/")) return null;
    return `https://www.linkedin.com${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}
