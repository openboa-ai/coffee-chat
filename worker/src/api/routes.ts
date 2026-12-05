import { z } from "zod";
import {
  GUEST_TOKEN_PATTERN,
  parseSafeLinkedInUrl,
  randomToken,
  sanitizeReturnTo,
  timingSafeEqualString,
} from "../auth/crypto";
import {
  approveOAuthConsent,
  parseRequestedScopes,
  resolveOAuthClient,
  revokeGrantFamily,
} from "../auth/oauth21";
import {
  buildProviderAuthorizeUrl,
  exchangeProviderCallback,
  isValidProvider,
  listConfiguredProviders,
  type ProviderRuntimeDeps,
} from "../auth/providers";
import {
  OAUTH_TX_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  authenticateLegacyKey,
  authenticateSession,
  clearCookieHeader,
  createBrowserSession,
  createOAuthTxCookie,
  createPatToken,
  hasRecentAuth,
  linkIdentityToAuthor,
  readOAuthTxCookie,
  resolveOrCreateAuthorFromIdP,
  revokeAllSessions,
  revokeSession,
  unlinkIdentityFromAuthor,
} from "../auth/sessions";
import {
  LIMITS,
  createBrew,
  deleteAuthorAccount,
  deleteBean,
  exportAuthorData,
  fitsBeanByteLimit,
  getAuthorById,
  getBean,
  listBeanRevisions,
  listBeans,
  listBrews,
  manageBrew,
  readBrewPublicStatus,
  recordAuditEvent,
  saveBean,
} from "../domain/store";
import type { AppEnv } from "../env";
import {
  applySecurityHeaders,
  checkRateLimit,
  clientIpKey,
  jsonResponse,
  verifyBrowserCsrf,
} from "../security/headers";

const uuidSchema = z.uuid();
const contextKindSchema = z.enum(["decision", "experience", "principle", "thought"]);

function redirectResponse(location: string, requestUrl: URL, cookies: string[] = []): Response {
  const headers = new Headers({ Location: location });
  applySecurityHeaders(headers, requestUrl, true);
  for (const cookie of cookies) {
    headers.append("Set-Cookie", cookie);
  }
  return new Response(null, { status: 302, headers });
}

async function parseJson<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

export async function handleOAuthProviderRoutes(
  request: Request,
  env: AppEnv,
  requestUrl: URL,
  deps: ProviderRuntimeDeps,
): Promise<Response | null> {
  const path = requestUrl.pathname;

  // Upstream social provider start: GET /oauth/{linkedin|github|google}/start
  const startMatch = path.match(/^\/oauth\/(linkedin|github|google)\/start$/);
  if (startMatch && request.method === "GET") {
    const rl = await checkRateLimit(env, `oauth_start:${clientIpKey(request)}`, 30, 60);
    if (!rl.allowed) {
      return jsonResponse({ error: "rate_limited" }, requestUrl, {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSeconds) },
      });
    }

    const provider = startMatch[1];
    if (!isValidProvider(provider)) return jsonResponse({ error: "unknown_provider" }, requestUrl, { status: 404 });

    const flowParam = requestUrl.searchParams.get("flow") ?? "login";
    const flow = flowParam === "link" || flowParam === "reauth" ? flowParam : "login";
    const returnTo = sanitizeReturnTo(requestUrl.searchParams.get("return_to"), flow === "link" ? "/me/settings" : "/me");

    let authorId: string | undefined;
    if (flow === "link" || flow === "reauth") {
      const session = await authenticateSession(env.DB, request, requestUrl);
      if (!session) {
        return redirectResponse(`/login?return_to=${encodeURIComponent(returnTo)}`, requestUrl);
      }
      if (flow === "link" && !hasRecentAuth(session)) {
        return redirectResponse("/me/settings?error=reauth_required", requestUrl);
      }
      authorId = session.author_id;
    }

    const state = randomToken(24);
    const nonce = randomToken(24);
    const codeVerifier = randomToken(32);

    try {
      const authorizeUrl = await buildProviderAuthorizeUrl(env, provider, { state, nonce, codeVerifier });
      const txCookie = await createOAuthTxCookie(env, requestUrl, {
        state,
        nonce,
        code_verifier: codeVerifier,
        provider,
        flow,
        return_to: returnTo,
        author_id: authorId,
      });
      return redirectResponse(authorizeUrl, requestUrl, [txCookie]);
    } catch {
      return redirectResponse(`/login?error=provider_unavailable&provider=${provider}`, requestUrl);
    }
  }

  // Upstream social provider callback: GET /oauth/{linkedin|github|google}/callback
  const callbackMatch = path.match(/^\/oauth\/(linkedin|github|google)\/callback$/);
  if (callbackMatch && request.method === "GET") {
    const rl = await checkRateLimit(env, `oauth_cb:${clientIpKey(request)}`, 30, 60);
    if (!rl.allowed) {
      return jsonResponse({ error: "rate_limited" }, requestUrl, {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSeconds) },
      });
    }

    const provider = callbackMatch[1];
    const clearTx = clearCookieHeader(OAUTH_TX_COOKIE_NAME, requestUrl);
    if (!isValidProvider(provider)) return redirectResponse("/login?error=invalid_provider", requestUrl, [clearTx]);

    const providerError = requestUrl.searchParams.get("error");
    if (providerError) {
      return redirectResponse(`/login?error=provider_denied&provider=${provider}`, requestUrl, [clearTx]);
    }

    const code = requestUrl.searchParams.get("code") ?? "";
    const state = requestUrl.searchParams.get("state") ?? "";
    const tx = await readOAuthTxCookie(env, request, requestUrl);
    if (!tx || tx.provider !== provider || !code || !state || !timingSafeEqualString(state, tx.state)) {
      return redirectResponse("/login?error=invalid_oauth_state", requestUrl, [clearTx]);
    }

    let identity;
    try {
      identity = await exchangeProviderCallback(env, provider, {
        code,
        codeVerifier: tx.code_verifier,
        nonce: tx.nonce,
      }, deps);
    } catch {
      return redirectResponse(`/login?error=auth_exchange_failed&provider=${provider}`, requestUrl, [clearTx]);
    }

    if (tx.flow === "link") {
      const session = await authenticateSession(env.DB, request, requestUrl);
      if (!session || session.author_id !== tx.author_id || !hasRecentAuth(session)) {
        return redirectResponse("/me/settings?error=reauth_required", requestUrl, [clearTx]);
      }
      const linked = await linkIdentityToAuthor(env.DB, session.author_id, identity);
      if (!linked.ok) {
        return redirectResponse(`/me/settings?error=${linked.error}`, requestUrl, [clearTx]);
      }
      return redirectResponse(`/me/settings?linked=${provider}`, requestUrl, [clearTx]);
    }

    if (tx.flow === "reauth") {
      const session = await authenticateSession(env.DB, request, requestUrl);
      if (!session || session.author_id !== tx.author_id) {
        return redirectResponse("/login?error=session_expired", requestUrl, [clearTx]);
      }
      const owned = await env.DB.prepare(
        `SELECT author_id FROM auth_identities WHERE provider = ? AND provider_subject = ?`,
      ).bind(identity.provider, identity.provider_subject).first<{ author_id: string }>();
      if (!owned || owned.author_id !== session.author_id) {
        return redirectResponse("/me/settings?error=reauth_mismatch", requestUrl, [clearTx]);
      }
      await env.DB.prepare(`UPDATE sessions SET auth_time = CURRENT_TIMESTAMP WHERE id = ?`).bind(session.session_id).run();
      return redirectResponse(sanitizeReturnTo(tx.return_to, "/me/settings"), requestUrl, [clearTx]);
    }

    // Standard login / signup flow
    const resolved = await resolveOrCreateAuthorFromIdP(env.DB, identity);
    if (resolved.status === "email_collision") {
      return redirectResponse(
        `/login?error=account_exists&hint=${encodeURIComponent(resolved.existing_provider)}`,
        requestUrl,
        [clearTx],
      );
    }

    const session = await createBrowserSession(env.DB, resolved.author_id, request, requestUrl);
    const nextUrl = resolved.onboarding_completed
      ? sanitizeReturnTo(tx.return_to, "/me")
      : `/onboarding?return_to=${encodeURIComponent(sanitizeReturnTo(tx.return_to, "/me"))}`;
    return redirectResponse(nextUrl, requestUrl, [clearTx, session.setCookie]);
  }

  // MCP OAuth 2.1 browser authorization entry: GET /oauth/authorize
  if (path === "/oauth/authorize" && request.method === "GET") {
    const responseType = requestUrl.searchParams.get("response_type");
    const clientId = requestUrl.searchParams.get("client_id") ?? "";
    const redirectUri = requestUrl.searchParams.get("redirect_uri") ?? "";
    const codeChallenge = requestUrl.searchParams.get("code_challenge") ?? "";
    const codeChallengeMethod = requestUrl.searchParams.get("code_challenge_method") ?? "";
    const state = requestUrl.searchParams.get("state") ?? "";
    const parsedScopes = parseRequestedScopes(requestUrl.searchParams.get("scope"));
    if (!parsedScopes) {
      return jsonResponse({ error: "invalid_scope", error_description: "Requested scope is not supported." }, requestUrl, { status: 400 });
    }
    const scope = parsedScopes.join(" ");
    const resource = requestUrl.searchParams.get("resource") ?? `${env.WEB_ORIGIN}/mcp/author`;

    if (responseType !== "code" || codeChallengeMethod !== "S256" || !/^[A-Za-z0-9_-]{43,128}$/.test(codeChallenge)) {
      return jsonResponse({ error: "invalid_request", error_description: "PKCE S256 and response_type=code are required." }, requestUrl, { status: 400 });
    }
    if (resource !== `${env.WEB_ORIGIN}/mcp/author`) {
      return jsonResponse({ error: "invalid_target" }, requestUrl, { status: 400 });
    }
    const client = await resolveOAuthClient(env.DB, clientId, deps.fetchFn);
    if (!client || !client.redirect_uris.includes(redirectUri)) {
      return jsonResponse({ error: "invalid_client", error_description: "Unknown client_id or unregistered redirect_uri." }, requestUrl, { status: 400 });
    }

    const consentParams = new URLSearchParams({
      client_id: client.client_id,
      client_name: client.client_name,
      redirect_uri: redirectUri,
      code_challenge: codeChallenge,
      scope,
      resource,
    });
    if (state) consentParams.set("state", state);
    const consentTarget = `/oauth/consent?${consentParams.toString()}`;

    const session = await authenticateSession(env.DB, request, requestUrl);
    if (!session) {
      return redirectResponse(`/login?return_to=${encodeURIComponent(consentTarget)}`, requestUrl);
    }
    return redirectResponse(consentTarget, requestUrl);
  }

  return null;
}

export async function handleBrowserApiRoutes(
  request: Request,
  env: AppEnv,
  requestUrl: URL,
  deps: ProviderRuntimeDeps,
): Promise<{ response: Response; authKind: "none" | "session" | "legacy_viewer" } | null> {
  const path = requestUrl.pathname;
  const method = request.method;

  // Legacy GET/OPTIONS /me compatibility for legacy viewer_digest keys
  if (path === "/me" && (method === "OPTIONS" || request.headers.has("Authorization"))) {
    const origin = request.headers.get("Origin");
    const headers = new Headers({ Vary: "Origin" });
    applySecurityHeaders(headers, requestUrl, true);
    if (origin === env.WEB_ORIGIN) headers.set("Access-Control-Allow-Origin", origin);
    if (method === "OPTIONS") {
      if (origin !== env.WEB_ORIGIN) return { response: new Response(null, { status: 403, headers }), authKind: "none" };
      headers.set("Access-Control-Allow-Methods", "GET");
      headers.set("Access-Control-Allow-Headers", "Authorization");
      return { response: new Response(null, { status: 204, headers }), authKind: "none" };
    }
    if (method !== "GET") {
      headers.set("Allow", "GET, OPTIONS");
      return { response: new Response(null, { status: 405, headers }), authKind: "none" };
    }
    const bearer = request.headers.get("Authorization")?.match(/^Bearer\s+([^\s]+)$/i)?.[1] ?? "";
    const viewer = await authenticateLegacyKey(env.DB, bearer, "viewer");
    if (!viewer) {
      return { response: Response.json({ error: "invalid_viewer_key" }, { status: 401, headers }), authKind: "none" };
    }
    const [beansRes, brewsRes] = await Promise.all([
      listBeans(env.DB, viewer.author_id, { limit: 100, includeText: true }),
      listBrews(env.DB, viewer.author_id, { limit: 100 }),
    ]);
    return {
      response: Response.json({
        display_name: viewer.display_name,
        beans: beansRes.beans,
        brews: brewsRes.brews,
      }, { headers }),
      authKind: "legacy_viewer",
    };
  }

  if (!path.startsWith("/api/")) return null;

  // Public unauthenticated endpoints under /api/
  if (path === "/api/health" && method === "GET") {
    return {
      response: jsonResponse({ ok: true, service: "coffee-chat", web_origin: env.WEB_ORIGIN }, requestUrl),
      authKind: "none",
    };
  }

  if (path === "/api/auth/providers" && method === "GET") {
    return {
      response: jsonResponse({ providers: listConfiguredProviders(env), web_origin: env.WEB_ORIGIN }, requestUrl),
      authKind: "none",
    };
  }

  if (path === "/api/brew/status" && method === "POST") {
    const rl = await checkRateLimit(env, `brew_status:${clientIpKey(request)}`, 60, 60);
    if (!rl.allowed) {
      return {
        response: jsonResponse({ error: "rate_limited" }, requestUrl, {
          status: 429,
          headers: { "Retry-After": String(rl.retryAfterSeconds) },
        }),
        authKind: "none",
      };
    }
    const body = await parseJson<{ token?: unknown }>(request);
    if (!body || typeof body.token !== "string" || !GUEST_TOKEN_PATTERN.test(body.token)) {
      return { response: jsonResponse({ state: "invalid" }, requestUrl, { status: 400 }), authKind: "none" };
    }
    const status = await readBrewPublicStatus(env.DB, body.token);
    return { response: jsonResponse(status, requestUrl), authKind: "none" };
  }

  // Enforce CSRF check on all mutating browser API routes
  if (method !== "GET" && method !== "HEAD" && !verifyBrowserCsrf(request, env.WEB_ORIGIN)) {
    return { response: jsonResponse({ error: "csrf_rejected" }, requestUrl, { status: 403 }), authKind: "none" };
  }

  // All remaining /api/* endpoints require a verified browser session
  const session = await authenticateSession(env.DB, request, requestUrl);
  if (!session) {
    return { response: jsonResponse({ error: "unauthenticated" }, requestUrl, { status: 401 }), authKind: "none" };
  }

  if (method !== "GET") {
    const rl = await checkRateLimit(env, `api_write:${session.author_id}`, 120, 60);
    if (!rl.allowed) {
      return {
        response: jsonResponse({ error: "rate_limited" }, requestUrl, {
          status: 429,
          headers: { "Retry-After": String(rl.retryAfterSeconds) },
        }),
        authKind: "session",
      };
    }
  }

  const authorId = session.author_id;

  // Logout routes
  if (path === "/api/auth/logout" && method === "POST") {
    await revokeSession(env.DB, session.session_id, authorId);
    const resp = jsonResponse({ ok: true }, requestUrl);
    resp.headers.append("Set-Cookie", clearCookieHeader(SESSION_COOKIE_NAME, requestUrl));
    return { response: resp, authKind: "session" };
  }
  if (path === "/api/auth/logout-all" && method === "POST") {
    await revokeAllSessions(env.DB, authorId);
    const resp = jsonResponse({ ok: true }, requestUrl);
    resp.headers.append("Set-Cookie", clearCookieHeader(SESSION_COOKIE_NAME, requestUrl));
    return { response: resp, authKind: "session" };
  }

  // MCP OAuth 2.1 consent approval endpoint
  if (path === "/api/oauth/consent" && method === "POST") {
    const body = await parseJson<{
      approve?: boolean;
      client_id?: string;
      redirect_uri?: string;
      code_challenge?: string;
      state?: string;
      scope?: string;
      resource?: string;
    }>(request);
    if (!body?.client_id || !body?.redirect_uri || !body?.code_challenge) {
      return { response: jsonResponse({ error: "invalid_request" }, requestUrl, { status: 400 }), authKind: "session" };
    }
    if (!body.approve) {
      const client = await resolveOAuthClient(env.DB, body.client_id, deps.fetchFn);
      if (!client || !client.redirect_uris.includes(body.redirect_uri)) {
        return { response: jsonResponse({ error: "invalid_client_or_redirect" }, requestUrl, { status: 400 }), authKind: "session" };
      }
      const deniedUrl = new URL(body.redirect_uri);
      deniedUrl.searchParams.set("error", "access_denied");
      if (body.state) deniedUrl.searchParams.set("state", body.state);
      return { response: jsonResponse({ redirect_url: deniedUrl.href }, requestUrl), authKind: "session" };
    }
    const result = await approveOAuthConsent(env, authorId, {
      client_id: body.client_id,
      redirect_uri: body.redirect_uri,
      code_challenge: body.code_challenge,
      state: body.state,
      scope: body.scope,
      resource: body.resource,
    }, deps.fetchFn);
    if (!result.ok) {
      return { response: jsonResponse({ error: result.error }, requestUrl, { status: 400 }), authKind: "session" };
    }
    return { response: jsonResponse({ redirect_url: result.redirect_url }, requestUrl), authKind: "session" };
  }

  // Profile / Account routes (/api/me)
  if (path === "/api/me" && method === "GET") {
    const author = await getAuthorById(env.DB, authorId);
    if (!author) return { response: jsonResponse({ error: "not_found" }, requestUrl, { status: 404 }), authKind: "session" };
    const identities = (await env.DB.prepare(
      `SELECT id, provider, email, email_verified, linked_at FROM auth_identities WHERE author_id = ? ORDER BY linked_at ASC`,
    ).bind(authorId).all<{ id: string; provider: string; email: string | null; email_verified: number; linked_at: string }>()).results;
    const nowIso = new Date().toISOString();
    const [beansCount, brewsCount] = await env.DB.batch<{ cnt: number }>([
      env.DB.prepare(`SELECT COUNT(*) AS cnt FROM beans WHERE owner_id = ?`).bind(authorId),
      env.DB.prepare(
        `SELECT COUNT(*) AS cnt FROM brews WHERE owner_id = ? AND active = 1 AND (expires_at IS NULL OR julianday(expires_at) > julianday(?))`,
      ).bind(authorId, nowIso),
    ]);
    return {
      response: jsonResponse({
        author: {
          ...author,
          onboarding_completed: Boolean(author.onboarding_completed),
        },
        identities: identities.map(i => ({ ...i, email_verified: Boolean(i.email_verified) })),
        bean_count: beansCount.results[0]?.cnt ?? 0,
        active_brew_count: brewsCount.results[0]?.cnt ?? 0,
        has_recent_auth: hasRecentAuth(session),
      }, requestUrl),
      authKind: "session",
    };
  }

  if (path === "/api/me" && method === "PATCH") {
    const body = await parseJson<{
      display_name?: unknown;
      linkedin_url?: unknown;
      locale?: unknown;
      onboarding_completed?: unknown;
    }>(request);
    if (!body) return { response: jsonResponse({ error: "invalid_json" }, requestUrl, { status: 400 }), authKind: "session" };

    const current = await getAuthorById(env.DB, authorId);
    if (!current) return { response: jsonResponse({ error: "not_found" }, requestUrl, { status: 404 }), authKind: "session" };

    let nextName = current.display_name;
    if (body.display_name !== undefined) {
      if (typeof body.display_name !== "string" || !body.display_name.trim() || body.display_name.trim().length > 80) {
        return { response: jsonResponse({ error: "invalid_display_name" }, requestUrl, { status: 400 }), authKind: "session" };
      }
      nextName = body.display_name.trim();
    }

    let nextLinkedIn = current.linkedin_url;
    if (body.linkedin_url !== undefined) {
      if (body.linkedin_url === null || body.linkedin_url === "") {
        nextLinkedIn = null;
      } else if (typeof body.linkedin_url === "string") {
        const parsed = parseSafeLinkedInUrl(body.linkedin_url);
        if (!parsed) return { response: jsonResponse({ error: "invalid_linkedin_url" }, requestUrl, { status: 400 }), authKind: "session" };
        nextLinkedIn = parsed;
      } else {
        return { response: jsonResponse({ error: "invalid_linkedin_url" }, requestUrl, { status: 400 }), authKind: "session" };
      }
    }

    let nextLocale = current.locale;
    if (body.locale !== undefined) {
      if (body.locale !== "en" && body.locale !== "ko") {
        return { response: jsonResponse({ error: "invalid_locale" }, requestUrl, { status: 400 }), authKind: "session" };
      }
      nextLocale = body.locale;
    }

    const nextOnboarding = body.onboarding_completed === true ? 1 : current.onboarding_completed;

    await env.DB.prepare(
      `UPDATE authors SET display_name = ?, linkedin_url = ?, locale = ?, onboarding_completed = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
    ).bind(nextName, nextLinkedIn, nextLocale, nextOnboarding, authorId).run();
    await recordAuditEvent(env.DB, authorId, "profile.updated", "author", authorId);

    const updated = await getAuthorById(env.DB, authorId);
    return {
      response: jsonResponse({ author: updated ? { ...updated, onboarding_completed: Boolean(updated.onboarding_completed) } : null }, requestUrl),
      authKind: "session",
    };
  }

  if (path === "/api/me/export" && method === "GET") {
    const data = await exportAuthorData(env.DB, authorId);
    if (!data) return { response: jsonResponse({ error: "not_found" }, requestUrl, { status: 404 }), authKind: "session" };
    return {
      response: jsonResponse(data, requestUrl, {
        headers: { "Content-Disposition": `attachment; filename="coffee-chat-export.json"` },
      }),
      authKind: "session",
    };
  }

  if (path === "/api/me" && method === "DELETE") {
    if (!hasRecentAuth(session)) {
      return { response: jsonResponse({ error: "reauth_required" }, requestUrl, { status: 403 }), authKind: "session" };
    }
    const body = await parseJson<{ confirm?: unknown }>(request);
    if (body?.confirm !== "DELETE") {
      return { response: jsonResponse({ error: "confirmation_required" }, requestUrl, { status: 400 }), authKind: "session" };
    }
    await deleteAuthorAccount(env.DB, authorId);
    const resp = jsonResponse({ deleted: true }, requestUrl);
    resp.headers.append("Set-Cookie", clearCookieHeader(SESSION_COOKIE_NAME, requestUrl));
    return { response: resp, authKind: "session" };
  }

  // Beans REST endpoints
  if (path === "/api/beans" && method === "GET") {
    const visibility = requestUrl.searchParams.get("visibility") as "shared" | "archived" | "all" | null;
    const tag = requestUrl.searchParams.get("tag") ?? undefined;
    const cursor = requestUrl.searchParams.get("cursor");
    const limit = Number.parseInt(requestUrl.searchParams.get("limit") ?? "100", 10) || 100;
    const data = await listBeans(env.DB, authorId, {
      visibility: visibility ?? "all",
      tag,
      offset: cursor ? Math.max(Number.parseInt(cursor, 10) || 0, 0) : 0,
      limit,
      includeText: true,
    });
    return { response: jsonResponse(data, requestUrl), authKind: "session" };
  }

  if (path === "/api/beans" && method === "POST") {
    const body = await parseJson<{
      id?: string;
      title?: string;
      summary?: string;
      approved_text?: string;
      tags?: string[];
      context_kind?: string;
      approved_consent?: boolean;
    }>(request);
    if (!body?.approved_consent) {
      return { response: jsonResponse({ error: "explicit_consent_required" }, requestUrl, { status: 400 }), authKind: "session" };
    }
    if (typeof body.approved_text !== "string" || !body.approved_text.trim() || body.approved_text.length > LIMITS.MAX_BEAN_TEXT_CHARS || !fitsBeanByteLimit(body.approved_text)) {
      return { response: jsonResponse({ error: "invalid_approved_text" }, requestUrl, { status: 400 }), authKind: "session" };
    }
    const id = body.id && uuidSchema.safeParse(body.id).success ? body.id : crypto.randomUUID();
    const kind = contextKindSchema.safeParse(body.context_kind).success
      ? (body.context_kind as "decision" | "experience" | "principle" | "thought")
      : "decision";

    const result = await saveBean(env.DB, authorId, {
      id,
      title: body.title,
      summary: body.summary,
      approved_text: body.approved_text,
      tags: Array.isArray(body.tags) ? body.tags : [],
      context_kind: kind,
      expected_revision: 0,
      source: "web_mypage",
    });
    const statusCode = result.state === "saved" ? 201 : result.state === "quota_exceeded" ? 422 : 409;
    return { response: jsonResponse(result, requestUrl, { status: statusCode }), authKind: "session" };
  }

  const beanRevisionsMatch = path.match(/^\/api\/beans\/([^/]+)\/revisions$/);
  if (beanRevisionsMatch && method === "GET") {
    const beanId = beanRevisionsMatch[1];
    if (!uuidSchema.safeParse(beanId).success) return { response: jsonResponse({ error: "invalid_id" }, requestUrl, { status: 400 }), authKind: "session" };
    const revisions = await listBeanRevisions(env.DB, authorId, beanId);
    return { response: jsonResponse({ revisions }, requestUrl), authKind: "session" };
  }

  const beanRestoreMatch = path.match(/^\/api\/beans\/([^/]+)\/restore$/);
  if (beanRestoreMatch && method === "POST") {
    const beanId = beanRestoreMatch[1];
    const body = await parseJson<{ target_revision?: number; expected_revision?: number; approved_consent?: boolean }>(request);
    if (!uuidSchema.safeParse(beanId).success || !body?.approved_consent || typeof body.target_revision !== "number" || typeof body.expected_revision !== "number") {
      return { response: jsonResponse({ error: "invalid_request" }, requestUrl, { status: 400 }), authKind: "session" };
    }
    const historical = await getBean(env.DB, authorId, beanId, body.target_revision);
    if (historical.state !== "ok") {
      return { response: jsonResponse({ error: "revision_not_found" }, requestUrl, { status: 404 }), authKind: "session" };
    }
    const saved = await saveBean(env.DB, authorId, {
      id: beanId,
      title: historical.bean.title,
      summary: historical.bean.summary,
      approved_text: historical.bean.approved_text,
      tags: historical.bean.tags,
      context_kind: historical.bean.context_kind,
      expected_revision: body.expected_revision,
      source: "web_mypage",
    });
    return { response: jsonResponse(saved, requestUrl, { status: saved.state === "saved" ? 200 : 409 }), authKind: "session" };
  }

  const beanMatch = path.match(/^\/api\/beans\/([^/]+)$/);
  if (beanMatch) {
    const beanId = beanMatch[1];
    if (!uuidSchema.safeParse(beanId).success) return { response: jsonResponse({ error: "invalid_id" }, requestUrl, { status: 400 }), authKind: "session" };

    if (method === "GET") {
      const result = await getBean(env.DB, authorId, beanId);
      return { response: jsonResponse(result, requestUrl, { status: result.state === "ok" ? 200 : 404 }), authKind: "session" };
    }
    if (method === "PATCH") {
      const body = await parseJson<{
        title?: string;
        summary?: string;
        approved_text?: string;
        tags?: string[];
        context_kind?: string;
        visibility?: "shared" | "archived";
        expected_revision?: number;
        approved_consent?: boolean;
      }>(request);
      if (!body?.approved_consent || typeof body.expected_revision !== "number" || body.expected_revision < 1) {
        return { response: jsonResponse({ error: "explicit_consent_and_revision_required" }, requestUrl, { status: 400 }), authKind: "session" };
      }
      if (typeof body.approved_text !== "string" || !body.approved_text.trim() || body.approved_text.length > LIMITS.MAX_BEAN_TEXT_CHARS || !fitsBeanByteLimit(body.approved_text)) {
        return { response: jsonResponse({ error: "invalid_approved_text" }, requestUrl, { status: 400 }), authKind: "session" };
      }
      const kind = contextKindSchema.safeParse(body.context_kind).success
        ? (body.context_kind as "decision" | "experience" | "principle" | "thought")
        : "decision";
      const result = await saveBean(env.DB, authorId, {
        id: beanId,
        title: body.title,
        summary: body.summary,
        approved_text: body.approved_text,
        tags: Array.isArray(body.tags) ? body.tags : [],
        context_kind: kind,
        visibility: body.visibility === "archived" ? "archived" : "shared",
        expected_revision: body.expected_revision,
        source: "web_mypage",
      });
      return { response: jsonResponse(result, requestUrl, { status: result.state === "saved" ? 200 : 409 }), authKind: "session" };
    }
    if (method === "DELETE") {
      const body = await parseJson<{ mode?: "archive" | "permanent"; expected_revision?: number }>(request);
      const mode = body?.mode === "permanent" ? "permanent" : "archive";
      const expectedRevision = body?.expected_revision;
      if (typeof expectedRevision !== "number" || expectedRevision < 1) {
        return { response: jsonResponse({ error: "expected_revision_required" }, requestUrl, { status: 400 }), authKind: "session" };
      }
      const result = await deleteBean(env.DB, authorId, beanId, expectedRevision, mode);
      const status = result.state === "archived" || result.state === "deleted" ? 200 : result.state === "unavailable" ? 404 : 409;
      return { response: jsonResponse(result, requestUrl, { status }), authKind: "session" };
    }
  }

  // Brews REST endpoints
  if (path === "/api/brews" && method === "GET") {
    const state = (requestUrl.searchParams.get("state") as "all" | "active" | "inactive" | "expired" | null) ?? "all";
    const cursor = requestUrl.searchParams.get("cursor");
    const limit = Number.parseInt(requestUrl.searchParams.get("limit") ?? "100", 10) || 100;
    const offset = cursor ? Math.max(Number.parseInt(cursor, 10) || 0, 0) : 0;
    const data = await listBrews(env.DB, authorId, { limit, offset, state });
    return { response: jsonResponse(data, requestUrl), authKind: "session" };
  }

  if (path === "/api/brews" && method === "POST") {
    const body = await parseJson<{
      id?: string;
      label?: string | null;
      note_for_guest?: string | null;
      close_on_finish?: boolean;
      expires_in_days?: number | null;
    }>(request);
    const id = body?.id && uuidSchema.safeParse(body.id).success ? body.id : crypto.randomUUID();
    const created = await createBrew(env.DB, authorId, env.WEB_ORIGIN, {
      id,
      label: body?.label ?? null,
      note_for_guest: body?.note_for_guest ?? null,
      close_on_finish: Boolean(body?.close_on_finish),
      expires_in_days: typeof body?.expires_in_days === "number" ? body.expires_in_days : null,
    });
    const status = "url" in created ? 201 : created.state === "quota_exceeded" ? 422 : created.state === "conflict" ? 409 : 200;
    return { response: jsonResponse(created, requestUrl, { status }), authKind: "session" };
  }

  const brewMatch = path.match(/^\/api\/brews\/([^/]+)$/);
  if (brewMatch) {
    const brewId = brewMatch[1];
    if (!uuidSchema.safeParse(brewId).success) return { response: jsonResponse({ error: "invalid_id" }, requestUrl, { status: 400 }), authKind: "session" };

    if (method === "PATCH") {
      const body = await parseJson<{
        action?: "deactivate" | "reactivate" | "update";
        label?: string | null;
        note_for_guest?: string | null;
        close_on_finish?: boolean;
        expires_in_days?: number | null;
      }>(request);
      const action = body?.action === "deactivate" || body?.action === "reactivate" ? body.action : "update";
      const result = await manageBrew(env.DB, authorId, brewId, action, {
        label: body?.label,
        note_for_guest: body?.note_for_guest,
        close_on_finish: body?.close_on_finish,
        expires_in_days: body?.expires_in_days,
      });
      return { response: jsonResponse(result, requestUrl, { status: result.state === "unavailable" ? 404 : 200 }), authKind: "session" };
    }
    if (method === "DELETE") {
      const result = await manageBrew(env.DB, authorId, brewId, "delete");
      return { response: jsonResponse(result, requestUrl, { status: result.state === "deleted" ? 200 : 404 }), authKind: "session" };
    }
  }

  // Security & Settings overview + revocation endpoints
  if (path === "/api/security/overview" && method === "GET") {
    const [identities, grants, pats, sessionsRes, auditRes] = await env.DB.batch<unknown>([
      env.DB.prepare(`SELECT id, provider, email, email_verified, linked_at FROM auth_identities WHERE author_id = ? ORDER BY linked_at ASC`).bind(authorId),
      env.DB.prepare(`SELECT id, client_id, client_name, scopes_json, created_at, last_used_at, revoked_at FROM oauth_grants WHERE author_id = ? AND revoked_at IS NULL ORDER BY created_at DESC`).bind(authorId),
      env.DB.prepare(`SELECT id, name, token_prefix, scopes_json, expires_at, last_used_at, created_at FROM pat_tokens WHERE author_id = ? AND revoked_at IS NULL ORDER BY created_at DESC`).bind(authorId),
      env.DB.prepare(`SELECT id, user_agent_class, auth_time, created_at, last_seen_at, expires_at FROM sessions WHERE author_id = ? ORDER BY last_seen_at DESC`).bind(authorId),
      env.DB.prepare(`SELECT id, event_type, target_type, target_id, metadata_json, created_at FROM audit_events WHERE author_id = ? ORDER BY created_at DESC LIMIT 100`).bind(authorId),
    ]);
    return {
      response: jsonResponse({
        has_recent_auth: hasRecentAuth(session),
        current_session_id: session.session_id,
        identities: (identities.results as Array<Record<string, unknown>>).map(i => ({ ...i, email_verified: Boolean(i.email_verified) })),
        grants: (grants.results as Array<{ scopes_json: string } & Record<string, unknown>>).map(g => ({
          ...g,
          scopes: JSON.parse(g.scopes_json) as string[],
        })),
        pats: (pats.results as Array<{ scopes_json: string } & Record<string, unknown>>).map(p => ({
          ...p,
          scopes: JSON.parse(p.scopes_json) as string[],
        })),
        sessions: sessionsRes.results,
        audit_events: (auditRes.results as Array<{ metadata_json: string } & Record<string, unknown>>).map(e => ({
          ...e,
          metadata: JSON.parse(e.metadata_json) as Record<string, unknown>,
        })),
      }, requestUrl),
      authKind: "session",
    };
  }

  if (path === "/api/security/pats" && method === "POST") {
    const body = await parseJson<{ name?: string; expires_in_days?: number | null; scopes?: string[] }>(request);
    if (!body?.name?.trim()) {
      return { response: jsonResponse({ error: "invalid_pat_name" }, requestUrl, { status: 400 }), authKind: "session" };
    }
    const created = await createPatToken(env.DB, authorId, {
      name: body.name,
      expires_in_days: typeof body.expires_in_days === "number" ? body.expires_in_days : null,
      scopes: Array.isArray(body.scopes) ? body.scopes : undefined,
    });
    return { response: jsonResponse(created, requestUrl, { status: created.ok ? 201 : 422 }), authKind: "session" };
  }

  const patDeleteMatch = path.match(/^\/api\/security\/pats\/([^/]+)$/);
  if (patDeleteMatch && method === "DELETE") {
    const patId = patDeleteMatch[1];
    const updated = await env.DB.prepare(
      `UPDATE pat_tokens SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND author_id = ? AND revoked_at IS NULL RETURNING id`,
    ).bind(patId, authorId).first();
    if (updated) await recordAuditEvent(env.DB, authorId, "pat.revoked", "pat", patId);
    return { response: jsonResponse({ revoked: Boolean(updated) }, requestUrl, { status: updated ? 200 : 404 }), authKind: "session" };
  }

  const grantDeleteMatch = path.match(/^\/api\/security\/grants\/([^/]+)$/);
  if (grantDeleteMatch && method === "DELETE") {
    const revoked = await revokeGrantFamily(env.DB, grantDeleteMatch[1], authorId);
    return { response: jsonResponse({ revoked }, requestUrl, { status: revoked ? 200 : 404 }), authKind: "session" };
  }

  const sessionDeleteMatch = path.match(/^\/api\/security\/sessions\/([^/]+)$/);
  if (sessionDeleteMatch && method === "DELETE") {
    const revoked = await revokeSession(env.DB, sessionDeleteMatch[1], authorId);
    return { response: jsonResponse({ revoked }, requestUrl, { status: revoked ? 200 : 404 }), authKind: "session" };
  }

  const identityDeleteMatch = path.match(/^\/api\/security\/identities\/([^/]+)$/);
  if (identityDeleteMatch && method === "DELETE") {
    if (!hasRecentAuth(session)) {
      return { response: jsonResponse({ error: "reauth_required" }, requestUrl, { status: 403 }), authKind: "session" };
    }
    const result = await unlinkIdentityFromAuthor(env.DB, authorId, identityDeleteMatch[1]);
    const status = result.ok ? 200 : result.error === "last_identity" ? 409 : 404;
    return { response: jsonResponse(result, requestUrl, { status }), authKind: "session" };
  }

  return { response: jsonResponse({ error: "not_found" }, requestUrl, { status: 404 }), authKind: "session" };
}
