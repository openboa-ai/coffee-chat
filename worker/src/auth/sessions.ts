import type { AppEnv } from "../env";
import { LIMITS, recordAuditEvent } from "../domain/store";
import {
  GUEST_TOKEN_PATTERN,
  PAT_PREFIX,
  parseCookie,
  randomToken,
  sha256Hex,
  signEnvelope,
  verifyEnvelope,
} from "./crypto";
import type { OAuthProviderName, VerifiedProviderIdentity } from "./providers";

export const SESSION_COOKIE_NAME = "__Host-cc_session";
export const OAUTH_TX_COOKIE_NAME = "__Host-cc_oauth_tx";
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
export const SESSION_IDLE_MS = 14 * 24 * 60 * 60 * 1000;
export const RECENT_AUTH_WINDOW_MS = 10 * 60 * 1000;
export const OAUTH_TX_TTL_SECONDS = 10 * 60;

export interface AuthenticatedSession {
  session_id: string;
  author_id: string;
  display_name: string;
  auth_time: string;
  expires_at: string;
}

export interface OAuthTxEnvelope {
  state: string;
  nonce: string;
  code_verifier: string;
  provider: OAuthProviderName;
  flow: "login" | "link" | "reauth";
  return_to: string;
  author_id?: string;
  exp: number;
}

function txSecret(env: AppEnv): string {
  // Production MUST configure OAUTH_TX_SECRET via `wrangler secret put`.
  // Local dev/test falls back to a deterministic process-local value only when WEB_ORIGIN is loopback.
  if (env.OAUTH_TX_SECRET && env.OAUTH_TX_SECRET.length >= 16) return env.OAUTH_TX_SECRET;
  const url = new URL(env.WEB_ORIGIN);
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
    return "coffee-chat-local-dev-tx-secret-only";
  }
  throw new Error("missing_oauth_tx_secret");
}

function cookieAttributes(requestUrl: URL, maxAgeSeconds: number): string {
  const isHttps = requestUrl.protocol === "https:";
  const secure = isHttps ? "; Secure" : "";
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

export function cookieNameFor(baseHostName: string, requestUrl: URL): string {
  // __Host- prefix requires HTTPS in browsers; drop prefix strictly on localhost HTTP dev.
  if (requestUrl.protocol === "https:") return baseHostName;
  return baseHostName.replace(/^__Host-/, "");
}

export function classifyUserAgent(request: Request): string {
  const ua = (request.headers.get("User-Agent") ?? "").toLowerCase();
  if (ua.includes("mobile") || ua.includes("iphone") || ua.includes("android")) return "mobile-browser";
  if (ua.includes("safari") && !ua.includes("chrome")) return "safari";
  if (ua.includes("chrome") || ua.includes("edg")) return "chromium";
  if (ua.includes("firefox")) return "firefox";
  return "browser";
}

export async function createOAuthTxCookie(
  env: AppEnv,
  requestUrl: URL,
  payload: Omit<OAuthTxEnvelope, "exp">,
): Promise<string> {
  const envelope: OAuthTxEnvelope = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + OAUTH_TX_TTL_SECONDS,
  };
  const signed = await signEnvelope(envelope, txSecret(env));
  const name = cookieNameFor(OAUTH_TX_COOKIE_NAME, requestUrl);
  return `${name}=${signed}; ${cookieAttributes(requestUrl, OAUTH_TX_TTL_SECONDS)}`;
}

export async function readOAuthTxCookie(
  env: AppEnv,
  request: Request,
  requestUrl: URL,
): Promise<OAuthTxEnvelope | null> {
  const name = cookieNameFor(OAUTH_TX_COOKIE_NAME, requestUrl);
  const raw = parseCookie(request, name);
  if (!raw) return null;
  const envelope = await verifyEnvelope<OAuthTxEnvelope>(raw, txSecret(env));
  if (!envelope) return null;
  if (typeof envelope.exp !== "number" || envelope.exp < Math.floor(Date.now() / 1000)) return null;
  return envelope;
}

export function clearCookieHeader(baseHostName: string, requestUrl: URL): string {
  const name = cookieNameFor(baseHostName, requestUrl);
  return `${name}=; ${cookieAttributes(requestUrl, 0)}`;
}

export async function createBrowserSession(
  db: D1Database,
  authorId: string,
  request: Request,
  requestUrl: URL,
): Promise<{ sessionId: string; setCookie: string }> {
  const sessionId = crypto.randomUUID();
  const rawToken = randomToken(32);
  const digest = await sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
  const uaClass = classifyUserAgent(request);

  await db.prepare(
    `INSERT INTO sessions (id, author_id, token_digest, user_agent_class, expires_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).bind(sessionId, authorId, digest, uaClass, expiresAt).run();

  const name = cookieNameFor(SESSION_COOKIE_NAME, requestUrl);
  return {
    sessionId,
    setCookie: `${name}=${rawToken}; ${cookieAttributes(requestUrl, SESSION_TTL_SECONDS)}`,
  };
}

export async function authenticateSession(
  db: D1Database,
  request: Request,
  requestUrl: URL,
): Promise<AuthenticatedSession | null> {
  const name = cookieNameFor(SESSION_COOKIE_NAME, requestUrl);
  const token = parseCookie(request, name);
  if (!token || !GUEST_TOKEN_PATTERN.test(token)) return null;
  const digest = await sha256Hex(token);

  const row = await db.prepare(
    `SELECT s.id AS session_id, s.author_id, a.display_name, s.auth_time, s.last_seen_at, s.expires_at
     FROM sessions AS s
     JOIN authors AS a ON a.id = s.author_id
     WHERE s.token_digest = ?`,
  ).bind(digest).first<{
    session_id: string;
    author_id: string;
    display_name: string;
    auth_time: string;
    last_seen_at: string;
    expires_at: string;
  }>();

  if (!row) return null;
  const now = Date.now();
  const expiresMs = Date.parse(row.expires_at);
  const lastSeenMs = Date.parse(row.last_seen_at);
  if (Number.isNaN(expiresMs) || expiresMs <= now || (!Number.isNaN(lastSeenMs) && now - lastSeenMs > SESSION_IDLE_MS)) {
    await db.prepare(`DELETE FROM sessions WHERE id = ?`).bind(row.session_id).run();
    return null;
  }

  // Refresh sliding last_seen_at at most once every 5 minutes to avoid unnecessary D1 writes.
  if (Number.isNaN(lastSeenMs) || now - lastSeenMs > 5 * 60_000) {
    await db.prepare(`UPDATE sessions SET last_seen_at = CURRENT_TIMESTAMP WHERE id = ?`).bind(row.session_id).run();
  }

  return {
    session_id: row.session_id,
    author_id: row.author_id,
    display_name: row.display_name,
    auth_time: row.auth_time,
    expires_at: row.expires_at,
  };
}

export function hasRecentAuth(session: AuthenticatedSession, nowMs = Date.now()): boolean {
  const authMs = Date.parse(session.auth_time);
  return !Number.isNaN(authMs) && nowMs - authMs <= RECENT_AUTH_WINDOW_MS;
}

export async function revokeSession(db: D1Database, sessionId: string, authorId: string): Promise<boolean> {
  const deleted = await db.prepare(`DELETE FROM sessions WHERE id = ? AND author_id = ? RETURNING id`)
    .bind(sessionId, authorId).first();
  if (deleted) {
    await recordAuditEvent(db, authorId, "auth.logout", "session", sessionId);
  }
  return Boolean(deleted);
}

export async function revokeAllSessions(db: D1Database, authorId: string): Promise<void> {
  await db.prepare(`DELETE FROM sessions WHERE author_id = ?`).bind(authorId).run();
  await recordAuditEvent(db, authorId, "auth.logout_all", "author", authorId);
}

export type IdentityResolutionResult =
  | { status: "authenticated"; author_id: string; is_new: boolean; onboarding_completed: boolean }
  | { status: "email_collision"; existing_provider: string };

/**
 * Resolves an upstream verified IdP identity strictly by (provider, provider_subject).
 * NEVER auto-links across distinct IdPs on email match (prevents Pre-Account Takeover).
 */
export async function resolveOrCreateAuthorFromIdP(
  db: D1Database,
  identity: VerifiedProviderIdentity,
): Promise<IdentityResolutionResult> {
  const existing = await db.prepare(
    `SELECT i.author_id, a.onboarding_completed
     FROM auth_identities AS i
     JOIN authors AS a ON a.id = i.author_id
     WHERE i.provider = ? AND i.provider_subject = ?`,
  ).bind(identity.provider, identity.provider_subject).first<{
    author_id: string;
    onboarding_completed: number;
  }>();

  if (existing) {
    await recordAuditEvent(db, existing.author_id, "auth.login", "identity", identity.provider, {
      provider: identity.provider,
    });
    return {
      status: "authenticated",
      author_id: existing.author_id,
      is_new: false,
      onboarding_completed: Boolean(existing.onboarding_completed),
    };
  }

  // Check for verified email collision with another existing author -> refuse silent merge!
  if (identity.email && identity.email_verified) {
    const emailOwner = await db.prepare(
      `SELECT a.id, (SELECT provider FROM auth_identities WHERE author_id = a.id LIMIT 1) AS provider
       FROM authors AS a
       WHERE lower(a.primary_email) = lower(?)`,
    ).bind(identity.email).first<{ id: string; provider: string | null }>();

    if (emailOwner) {
      return {
        status: "email_collision",
        existing_provider: emailOwner.provider ?? "existing",
      };
    }
  }

  const authorId = crypto.randomUUID();
  const displayName = (identity.suggested_name?.trim() || "Coffee Chat Author").slice(0, 80);
  const primaryEmail = identity.email && identity.email_verified ? identity.email : null;

  await db.batch([
    db.prepare(
      `INSERT INTO authors (id, display_name, primary_email, onboarding_completed)
       VALUES (?, ?, ?, 0)`,
    ).bind(authorId, displayName, primaryEmail),
    db.prepare(
      `INSERT INTO auth_identities (id, author_id, provider, provider_subject, email, email_verified)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).bind(
      crypto.randomUUID(),
      authorId,
      identity.provider,
      identity.provider_subject,
      identity.email,
      Number(identity.email_verified),
    ),
  ]);

  await recordAuditEvent(db, authorId, "auth.signup", "identity", identity.provider, {
    provider: identity.provider,
  });

  return {
    status: "authenticated",
    author_id: authorId,
    is_new: true,
    onboarding_completed: false,
  };
}

export async function linkIdentityToAuthor(
  db: D1Database,
  authorId: string,
  identity: VerifiedProviderIdentity,
): Promise<{ ok: true } | { ok: false; error: "already_linked_other" | "already_linked_self" }> {
  const existing = await db.prepare(
    `SELECT author_id FROM auth_identities WHERE provider = ? AND provider_subject = ?`,
  ).bind(identity.provider, identity.provider_subject).first<{ author_id: string }>();

  if (existing) {
    return existing.author_id === authorId
      ? { ok: false, error: "already_linked_self" }
      : { ok: false, error: "already_linked_other" };
  }

  await db.prepare(
    `INSERT INTO auth_identities (id, author_id, provider, provider_subject, email, email_verified)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).bind(
    crypto.randomUUID(),
    authorId,
    identity.provider,
    identity.provider_subject,
    identity.email,
    Number(identity.email_verified),
  ).run();

  await recordAuditEvent(db, authorId, "auth.identity_linked", "identity", identity.provider, {
    provider: identity.provider,
  });
  return { ok: true };
}

export async function unlinkIdentityFromAuthor(
  db: D1Database,
  authorId: string,
  identityId: string,
): Promise<{ ok: true } | { ok: false; error: "last_identity" | "not_found" }> {
  const deleted = await db.prepare(
    `DELETE FROM auth_identities
     WHERE id = ? AND author_id = ?
       AND (SELECT COUNT(*) FROM auth_identities WHERE author_id = ?) > 1
     RETURNING provider`,
  ).bind(identityId, authorId, authorId).first<{ provider: string }>();

  if (deleted) {
    await recordAuditEvent(db, authorId, "auth.identity_unlinked", "identity", deleted.provider, {
      provider: deleted.provider,
    });
    return { ok: true };
  }

  const remaining = await db.prepare(
    `SELECT id FROM auth_identities WHERE id = ? AND author_id = ?`,
  ).bind(identityId, authorId).first<{ id: string }>();
  return remaining ? { ok: false, error: "last_identity" } : { ok: false, error: "not_found" };
}

export async function createPatToken(
  db: D1Database,
  authorId: string,
  input: { name: string; expires_in_days?: number | null; scopes?: string[] },
) {
  const count = await db.prepare(
    `SELECT COUNT(*) AS cnt FROM pat_tokens WHERE author_id = ? AND revoked_at IS NULL`,
  ).bind(authorId).first<{ cnt: number }>();
  if ((count?.cnt ?? 0) >= LIMITS.MAX_PATS_PER_AUTHOR) {
    return { ok: false as const, error: "quota_exceeded" as const };
  }

  const id = crypto.randomUUID();
  const raw = `${PAT_PREFIX}${randomToken(32)}`;
  const digest = await sha256Hex(raw);
  const prefix = raw.slice(0, 14);
  const scopes = input.scopes?.length ? input.scopes : ["beans:read", "beans:write", "brews:manage"];
  const expiresAt = input.expires_in_days && input.expires_in_days > 0
    ? new Date(Date.now() + Math.min(input.expires_in_days, 365) * 86_400_000).toISOString()
    : null;

  await db.prepare(
    `INSERT INTO pat_tokens (id, author_id, name, token_prefix, token_digest, scopes_json, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).bind(id, authorId, input.name.trim().slice(0, 80), prefix, digest, JSON.stringify(scopes), expiresAt).run();

  await recordAuditEvent(db, authorId, "pat.created", "pat", id, { has_expiry: Boolean(expiresAt) });

  return {
    ok: true as const,
    id,
    name: input.name.trim().slice(0, 80),
    token_prefix: prefix,
    token: raw,
    scopes,
    expires_at: expiresAt,
  };
}

export async function authenticatePatToken(db: D1Database, bearerValue: string) {
  if (!bearerValue.startsWith(PAT_PREFIX) || bearerValue.length < PAT_PREFIX.length + 32) return null;
  const digest = await sha256Hex(bearerValue);
  const row = await db.prepare(
    `SELECT p.id, p.author_id, a.display_name, p.scopes_json, p.expires_at, p.revoked_at
     FROM pat_tokens AS p
     JOIN authors AS a ON a.id = p.author_id
     WHERE p.token_digest = ?`,
  ).bind(digest).first<{
    id: string; author_id: string; display_name: string; scopes_json: string;
    expires_at: string | null; revoked_at: string | null;
  }>();

  if (!row || row.revoked_at) return null;
  if (row.expires_at && Date.parse(row.expires_at) <= Date.now()) return null;

  await db.prepare(`UPDATE pat_tokens SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?`).bind(row.id).run();
  return {
    author_id: row.author_id,
    display_name: row.display_name,
    auth_kind: "pat" as const,
    scopes: JSON.parse(row.scopes_json) as string[],
  };
}

export async function authenticateLegacyKey(
  db: D1Database,
  bearerValue: string,
  role: "writer" | "viewer",
) {
  if (!GUEST_TOKEN_PATTERN.test(bearerValue)) return null;
  const digest = await sha256Hex(bearerValue);
  const column = role === "writer" ? "writer_digest" : "viewer_digest";
  const row = await db.prepare(
    `SELECT id, display_name FROM authors WHERE ${column} = ?`,
  ).bind(digest).first<{ id: string; display_name: string }>();
  if (!row) return null;
  return {
    author_id: row.id,
    display_name: row.display_name,
    auth_kind: role === "writer" ? ("legacy_writer" as const) : ("legacy_viewer" as const),
    scopes: role === "writer" ? ["beans:read", "beans:write", "brews:manage"] : ["beans:read"],
  };
}
