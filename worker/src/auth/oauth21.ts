import type { AppEnv } from "../env";
import { LIMITS, recordAuditEvent } from "../domain/store";
import { jsonResponse } from "../security/headers";
import {
  ACCESS_TOKEN_PREFIX,
  REFRESH_TOKEN_PREFIX,
  randomToken,
  sha256Hex,
  verifyPkceS256,
} from "./crypto";
import { authenticateLegacyKey, authenticatePatToken } from "./sessions";

export const ALLOWED_MCP_SCOPES = ["beans:read", "beans:write", "brews:manage"] as const;
const ACCESS_TOKEN_TTL_SECONDS = 3600;
const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;
const AUTH_CODE_TTL_SECONDS = 120;

export function protectedResourceMetadata(webOrigin: string) {
  return {
    resource: `${webOrigin}/mcp/author`,
    authorization_servers: [webOrigin],
    scopes_supported: [...ALLOWED_MCP_SCOPES],
    bearer_methods_supported: ["header"],
    resource_documentation: "https://github.com/openboa-ai/coffee-chat/blob/main/START.md",
  };
}

export function authorizationServerMetadata(webOrigin: string) {
  return {
    issuer: webOrigin,
    authorization_endpoint: `${webOrigin}/oauth/authorize`,
    token_endpoint: `${webOrigin}/oauth/token`,
    registration_endpoint: `${webOrigin}/oauth/register`,
    revocation_endpoint: `${webOrigin}/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    scopes_supported: [...ALLOWED_MCP_SCOPES],
    client_id_metadata_document_supported: true,
  };
}

export function isAllowedOAuthRedirectUri(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.hash) return false;
    if (url.protocol === "https:") return true;
    if (url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]")) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function parseRequestedScopes(raw: string | null | undefined): string[] | null {
  if (!raw?.trim()) return [...ALLOWED_MCP_SCOPES];
  const allowed = new Set<string>(ALLOWED_MCP_SCOPES);
  const requested = raw.trim().split(/\s+/).filter(Boolean);
  if (requested.some(scope => !allowed.has(scope))) {
    return null;
  }
  return [...new Set(requested)];
}

function isSafeCimdUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    if (
      host === "localhost"
      || host.endsWith(".local")
      || host.endsWith(".internal")
      || /^(\d{1,3}\.){3}\d{1,3}$/.test(host)
      || host.includes(":")
    ) {
      return false;
    }
    return url.pathname.length > 1;
  } catch {
    return false;
  }
}

export async function registerOAuthClient(db: D1Database, request: Request, requestUrl: URL): Promise<Response> {
  let body: { client_name?: unknown; redirect_uris?: unknown; token_endpoint_auth_method?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: "invalid_client_metadata" }, requestUrl, { status: 400 });
  }

  const redirectUris = Array.isArray(body.redirect_uris)
    ? body.redirect_uris.filter((v): v is string => typeof v === "string" && isAllowedOAuthRedirectUri(v))
    : [];
  if (!redirectUris.length || redirectUris.length !== (Array.isArray(body.redirect_uris) ? body.redirect_uris.length : 0)) {
    return jsonResponse({ error: "invalid_redirect_uri" }, requestUrl, { status: 400 });
  }

  const clientName = typeof body.client_name === "string" && body.client_name.trim()
    ? body.client_name.trim().slice(0, 80)
    : "MCP Client";
  const clientId = `cc_client_${randomToken(18)}`;

  await db.prepare(
    `INSERT INTO oauth_clients (client_id, client_name, redirect_uris_json, token_endpoint_auth_method, client_type)
     VALUES (?, ?, ?, 'none', 'dcr')`,
  ).bind(clientId, clientName, JSON.stringify(redirectUris)).run();

  return jsonResponse({
    client_id: clientId,
    client_name: clientName,
    redirect_uris: redirectUris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  }, requestUrl, { status: 201 });
}

export async function resolveOAuthClient(
  db: D1Database,
  clientId: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ client_id: string; client_name: string; redirect_uris: string[] } | null> {
  const row = await db.prepare(
    `SELECT client_id, client_name, redirect_uris_json FROM oauth_clients WHERE client_id = ?`,
  ).bind(clientId).first<{ client_id: string; client_name: string; redirect_uris_json: string }>();

  if (row) {
    return {
      client_id: row.client_id,
      client_name: row.client_name,
      redirect_uris: JSON.parse(row.redirect_uris_json) as string[],
    };
  }

  // Support Client ID Metadata Documents (HTTPS URL client_id) with strict SSRF protection.
  if (!isSafeCimdUrl(clientId)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const resp = await fetchFn(clientId, {
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: controller.signal,
    });
    if (!resp.ok || !resp.body) return null;
    const reader = resp.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    const maxBytes = 16_384;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
    const combined = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const rawText = new TextDecoder().decode(combined);
    const doc = JSON.parse(rawText) as { client_id?: string; client_name?: string; redirect_uris?: unknown };
    if (doc.client_id !== clientId) return null;
    const redirectUris = Array.isArray(doc.redirect_uris)
      ? doc.redirect_uris.filter((v): v is string => typeof v === "string" && isAllowedOAuthRedirectUri(v))
      : [];
    if (!redirectUris.length) return null;
    const clientName = typeof doc.client_name === "string" && doc.client_name.trim()
      ? doc.client_name.trim().slice(0, 80)
      : new URL(clientId).hostname;

    await db.prepare(
      `INSERT OR IGNORE INTO oauth_clients (client_id, client_name, redirect_uris_json, client_type)
       VALUES (?, ?, ?, 'cimd')`,
    ).bind(clientId, clientName, JSON.stringify(redirectUris)).run();

    return { client_id: clientId, client_name: clientName, redirect_uris: redirectUris };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function approveOAuthConsent(
  env: AppEnv,
  authorId: string,
  input: {
    client_id: string;
    redirect_uri: string;
    code_challenge: string;
    state?: string;
    scope?: string;
    resource?: string;
  },
  fetchFn: typeof fetch = fetch,
): Promise<{ ok: true; redirect_url: string } | { ok: false; error: string }> {
  const client = await resolveOAuthClient(env.DB, input.client_id, fetchFn);
  if (!client || !client.redirect_uris.includes(input.redirect_uri)) {
    return { ok: false, error: "invalid_client_or_redirect" };
  }
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(input.code_challenge)) {
    return { ok: false, error: "invalid_code_challenge" };
  }
  const expectedResource = `${env.WEB_ORIGIN}/mcp/author`;
  const resource = input.resource?.trim() || expectedResource;
  if (resource !== expectedResource) {
    return { ok: false, error: "invalid_resource" };
  }

  const activeGrants = await env.DB.prepare(
    `SELECT COUNT(*) AS cnt FROM oauth_grants WHERE author_id = ? AND revoked_at IS NULL`,
  ).bind(authorId).first<{ cnt: number }>();
  if ((activeGrants?.cnt ?? 0) >= LIMITS.MAX_GRANTS_PER_AUTHOR) {
    return { ok: false, error: "grant_quota_exceeded" };
  }

  const scopes = parseRequestedScopes(input.scope);
  if (!scopes) {
    return { ok: false, error: "invalid_scope" };
  }
  const grantId = crypto.randomUUID();
  const rawCode = randomToken(32);
  const codeDigest = await sha256Hex(rawCode);
  const expiresAt = new Date(Date.now() + AUTH_CODE_TTL_SECONDS * 1000).toISOString();

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO oauth_grants (id, author_id, client_id, client_name, scopes_json)
       VALUES (?, ?, ?, ?, ?)`,
    ).bind(grantId, authorId, client.client_id, client.client_name, JSON.stringify(scopes)),
    env.DB.prepare(
      `INSERT INTO oauth_codes (code_digest, grant_id, author_id, client_id, redirect_uri, code_challenge, resource, scopes_json, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(codeDigest, grantId, authorId, client.client_id, input.redirect_uri, input.code_challenge, resource, JSON.stringify(scopes), expiresAt),
  ]);

  await recordAuditEvent(env.DB, authorId, "oauth.grant_approved", "oauth_grant", grantId, {
    client_name: client.client_name,
  });

  const redirect = new URL(input.redirect_uri);
  redirect.searchParams.set("code", rawCode);
  if (input.state) redirect.searchParams.set("state", input.state);
  return { ok: true, redirect_url: redirect.href };
}

async function issueTokenPair(
  db: D1Database,
  grantId: string,
  authorId: string,
  scopes: string[],
) {
  const accessToken = `${ACCESS_TOKEN_PREFIX}${randomToken(32)}`;
  const refreshToken = `${REFRESH_TOKEN_PREFIX}${randomToken(32)}`;
  const accessDigest = await sha256Hex(accessToken);
  const refreshDigest = await sha256Hex(refreshToken);
  const accessExpires = new Date(Date.now() + ACCESS_TOKEN_TTL_SECONDS * 1000).toISOString();
  const refreshExpires = new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000).toISOString();
  const scopesJson = JSON.stringify(scopes);

  await db.batch([
    db.prepare(
      `INSERT INTO oauth_tokens (id, grant_id, author_id, token_kind, token_digest, scopes_json, expires_at)
       VALUES (?, ?, ?, 'access', ?, ?, ?)`,
    ).bind(crypto.randomUUID(), grantId, authorId, accessDigest, scopesJson, accessExpires),
    db.prepare(
      `INSERT INTO oauth_tokens (id, grant_id, author_id, token_kind, token_digest, scopes_json, expires_at)
       VALUES (?, ?, ?, 'refresh', ?, ?, ?)`,
    ).bind(crypto.randomUUID(), grantId, authorId, refreshDigest, scopesJson, refreshExpires),
    db.prepare(`UPDATE oauth_grants SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?`).bind(grantId),
  ]);

  return {
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
    refresh_token: refreshToken,
    scope: scopes.join(" "),
  };
}

export async function handleOAuthTokenEndpoint(
  env: AppEnv,
  request: Request,
  requestUrl: URL,
): Promise<Response> {
  let params: URLSearchParams;
  const contentType = request.headers.get("Content-Type") ?? "";
  try {
    if (contentType.includes("application/json")) {
      const json = (await request.json()) as Record<string, string>;
      params = new URLSearchParams(json);
    } else {
      params = new URLSearchParams(await request.text());
    }
  } catch {
    return jsonResponse({ error: "invalid_request" }, requestUrl, { status: 400 });
  }

  const grantType = params.get("grant_type");

  if (grantType === "authorization_code") {
    const code = params.get("code") ?? "";
    const clientId = params.get("client_id") ?? "";
    const redirectUri = params.get("redirect_uri") ?? "";
    const codeVerifier = params.get("code_verifier") ?? "";
    if (!code || !clientId || !redirectUri || !codeVerifier) {
      return jsonResponse({ error: "invalid_request" }, requestUrl, { status: 400 });
    }
    const digest = await sha256Hex(code);
    const consumed = await env.DB.prepare(
      `UPDATE oauth_codes SET consumed_at = CURRENT_TIMESTAMP
       WHERE code_digest = ? AND consumed_at IS NULL
       RETURNING grant_id, author_id, client_id, redirect_uri, code_challenge, scopes_json, expires_at`,
    ).bind(digest).first<{
      grant_id: string; author_id: string; client_id: string; redirect_uri: string;
      code_challenge: string; scopes_json: string; expires_at: string;
    }>();

    if (!consumed) {
      return jsonResponse({ error: "invalid_grant" }, requestUrl, { status: 400 });
    }
    if (
      consumed.client_id !== clientId
      || consumed.redirect_uri !== redirectUri
      || Date.parse(consumed.expires_at) <= Date.now()
      || !(await verifyPkceS256(codeVerifier, consumed.code_challenge))
    ) {
      await revokeGrantFamily(env.DB, consumed.grant_id, consumed.author_id);
      return jsonResponse({ error: "invalid_grant" }, requestUrl, { status: 400 });
    }

    const pair = await issueTokenPair(
      env.DB,
      consumed.grant_id,
      consumed.author_id,
      JSON.parse(consumed.scopes_json) as string[],
    );
    return jsonResponse(pair, requestUrl, { status: 200 });
  }

  if (grantType === "refresh_token") {
    const refreshToken = params.get("refresh_token") ?? "";
    if (!refreshToken.startsWith(REFRESH_TOKEN_PREFIX)) {
      return jsonResponse({ error: "invalid_grant" }, requestUrl, { status: 400 });
    }
    const digest = await sha256Hex(refreshToken);
    const tokenRow = await env.DB.prepare(
      `SELECT t.id, t.grant_id, t.author_id, t.scopes_json, t.expires_at, t.used_at, t.revoked_at, g.revoked_at AS grant_revoked_at
       FROM oauth_tokens AS t
       JOIN oauth_grants AS g ON g.id = t.grant_id
       WHERE t.token_digest = ? AND t.token_kind = 'refresh'`,
    ).bind(digest).first<{
      id: string; grant_id: string; author_id: string; scopes_json: string;
      expires_at: string; used_at: string | null; revoked_at: string | null; grant_revoked_at: string | null;
    }>();

    if (!tokenRow) return jsonResponse({ error: "invalid_grant" }, requestUrl, { status: 400 });

    // Reuse detection: presenting an already-rotated refresh token revokes the entire grant family!
    if (tokenRow.used_at) {
      await revokeGrantFamily(env.DB, tokenRow.grant_id, tokenRow.author_id);
      await recordAuditEvent(env.DB, tokenRow.author_id, "oauth.refresh_reuse_detected", "oauth_grant", tokenRow.grant_id);
      return jsonResponse({ error: "invalid_grant" }, requestUrl, { status: 400 });
    }

    if (tokenRow.revoked_at || tokenRow.grant_revoked_at || Date.parse(tokenRow.expires_at) <= Date.now()) {
      return jsonResponse({ error: "invalid_grant" }, requestUrl, { status: 400 });
    }

    const rotated = await env.DB.prepare(
      `UPDATE oauth_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ? AND used_at IS NULL RETURNING id`,
    ).bind(tokenRow.id).first();
    if (!rotated) {
      await revokeGrantFamily(env.DB, tokenRow.grant_id, tokenRow.author_id);
      return jsonResponse({ error: "invalid_grant" }, requestUrl, { status: 400 });
    }

    const pair = await issueTokenPair(
      env.DB,
      tokenRow.grant_id,
      tokenRow.author_id,
      JSON.parse(tokenRow.scopes_json) as string[],
    );
    return jsonResponse(pair, requestUrl, { status: 200 });
  }

  return jsonResponse({ error: "unsupported_grant_type" }, requestUrl, { status: 400 });
}

export async function revokeGrantFamily(db: D1Database, grantId: string, authorId: string): Promise<boolean> {
  const results = await db.batch([
    db.prepare(`UPDATE oauth_grants SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND author_id = ? RETURNING id`).bind(grantId, authorId),
    db.prepare(`UPDATE oauth_tokens SET revoked_at = CURRENT_TIMESTAMP WHERE grant_id = ? AND author_id = ?`).bind(grantId, authorId),
  ]);
  const updated = (results[0].results?.length ?? 0) > 0;
  if (updated) {
    await recordAuditEvent(db, authorId, "oauth.grant_revoked", "oauth_grant", grantId);
  }
  return updated;
}

export async function handleOAuthRevokeEndpoint(
  env: AppEnv,
  request: Request,
  requestUrl: URL,
): Promise<Response> {
  const raw = await request.text();
  const params = new URLSearchParams(raw);
  const token = params.get("token") ?? "";
  if (token) {
    const digest = await sha256Hex(token);
    const row = await env.DB.prepare(
      `SELECT grant_id, author_id FROM oauth_tokens WHERE token_digest = ?`,
    ).bind(digest).first<{ grant_id: string; author_id: string }>();
    if (row) {
      await revokeGrantFamily(env.DB, row.grant_id, row.author_id);
    }
  }
  // RFC 7009: always return 200 OK even if token was already invalid/unknown.
  return jsonResponse({ revoked: true }, requestUrl, { status: 200 });
}

export interface AuthenticatedMcpAuthor {
  author_id: string;
  display_name: string;
  auth_kind: "oauth" | "pat" | "legacy_writer";
  scopes: string[];
}

export async function authenticateMcpAuthor(
  db: D1Database,
  request: Request,
): Promise<AuthenticatedMcpAuthor | null> {
  const auth = request.headers.get("Authorization");
  const match = auth?.match(/^Bearer\s+([^\s]+)$/i);
  if (!match) return null;
  const token = match[1];

  if (token.startsWith(ACCESS_TOKEN_PREFIX)) {
    const digest = await sha256Hex(token);
    const row = await db.prepare(
      `SELECT t.grant_id, t.author_id, a.display_name, t.scopes_json, t.expires_at, t.revoked_at, g.revoked_at AS grant_revoked_at
       FROM oauth_tokens AS t
       JOIN oauth_grants AS g ON g.id = t.grant_id
       JOIN authors AS a ON a.id = t.author_id
       WHERE t.token_digest = ? AND t.token_kind = 'access'`,
    ).bind(digest).first<{
      grant_id: string; author_id: string; display_name: string; scopes_json: string;
      expires_at: string; revoked_at: string | null; grant_revoked_at: string | null;
    }>();
    if (!row || row.revoked_at || row.grant_revoked_at || Date.parse(row.expires_at) <= Date.now()) {
      return null;
    }
    await db.prepare(`UPDATE oauth_grants SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?`).bind(row.grant_id).run();
    return {
      author_id: row.author_id,
      display_name: row.display_name,
      auth_kind: "oauth",
      scopes: JSON.parse(row.scopes_json) as string[],
    };
  }

  const pat = await authenticatePatToken(db, token);
  if (pat) return pat;

  const legacy = await authenticateLegacyKey(db, token, "writer");
  if (legacy && legacy.auth_kind === "legacy_writer") {
    return {
      author_id: legacy.author_id,
      display_name: legacy.display_name,
      auth_kind: "legacy_writer",
      scopes: legacy.scopes,
    };
  }

  return null;
}
