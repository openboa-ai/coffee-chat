import { createMcpHandler } from "agents/mcp/server";
import { handleBrowserApiRoutes, handleOAuthProviderRoutes } from "./api/routes";
import {
  authenticateMcpAuthor,
  authorizationServerMetadata,
  handleOAuthRevokeEndpoint,
  handleOAuthTokenEndpoint,
  protectedResourceMetadata,
  registerOAuthClient,
} from "./auth/oauth21";
import type { ProviderRuntimeDeps } from "./auth/providers";
import type { AppEnv } from "./env";
import { makeAuthorMcpServer, makeGuestMcpServer } from "./mcp/servers";
import {
  applySecurityHeaders,
  checkRateLimit,
  clientIpKey,
  jsonResponse,
  logSafeEvent,
  type SafeLogRecord,
} from "./security/headers";

export function createWorkerHandler(deps: ProviderRuntimeDeps = {}): ExportedHandler<AppEnv> {
  return {
    async fetch(request, env, ctx) {
      const started = Date.now();
      const requestId = crypto.randomUUID();
      const requestUrl = new URL(request.url);
      const path = requestUrl.pathname;
      let authKind: SafeLogRecord["auth_kind"] = "none";
      let errorCode: string | undefined;

      const finish = (response: Response): Response => {
        logSafeEvent({
          request_id: requestId,
          route: path,
          method: request.method,
          status: response.status,
          auth_kind: authKind,
          latency_ms: Date.now() - started,
          ...(errorCode ? { error_code: errorCode } : {}),
        });
        return response;
      };

      try {
        // 1. OAuth 2.1 Discovery & Metadata endpoints (RFC 9728 / RFC 8414)
        if (path === "/.well-known/oauth-protected-resource" && request.method === "GET") {
          return finish(jsonResponse(protectedResourceMetadata(env.WEB_ORIGIN), requestUrl));
        }
        if (path === "/.well-known/oauth-authorization-server" && request.method === "GET") {
          return finish(jsonResponse(authorizationServerMetadata(env.WEB_ORIGIN), requestUrl));
        }

        // 2. OAuth 2.1 Authorization Server Machine Endpoints
        if (path === "/oauth/register" && request.method === "POST") {
          const rl = await checkRateLimit(env, `oauth_dcr:${clientIpKey(request)}`, 20, 60);
          if (!rl.allowed) {
            errorCode = "rate_limited";
            return finish(jsonResponse({ error: "rate_limited" }, requestUrl, {
              status: 429,
              headers: { "Retry-After": String(rl.retryAfterSeconds) },
            }));
          }
          return finish(await registerOAuthClient(env.DB, request, requestUrl));
        }
        if (path === "/oauth/token" && request.method === "POST") {
          const rl = await checkRateLimit(env, `oauth_token:${clientIpKey(request)}`, 30, 60);
          if (!rl.allowed) {
            errorCode = "rate_limited";
            return finish(jsonResponse({ error: "rate_limited" }, requestUrl, {
              status: 429,
              headers: { "Retry-After": String(rl.retryAfterSeconds) },
            }));
          }
          return finish(await handleOAuthTokenEndpoint(env, request, requestUrl));
        }
        if (path === "/oauth/revoke" && request.method === "POST") {
          return finish(await handleOAuthRevokeEndpoint(env, request, requestUrl));
        }

        // 3. Upstream IdP OAuth & MCP Browser Authorize Routes
        const oauthResponse = await handleOAuthProviderRoutes(request, env, requestUrl, deps);
        if (oauthResponse) return finish(oauthResponse);

        // 4. Physically Isolated Guest MCP Endpoint (/mcp/guest)
        if (path === "/mcp/guest") {
          const rl = await checkRateLimit(env, `mcp_guest:${clientIpKey(request)}`, 60, 60);
          if (!rl.allowed) {
            errorCode = "rate_limited";
            return finish(jsonResponse({ error: "rate_limited" }, requestUrl, {
              status: 429,
              headers: { "Retry-After": String(rl.retryAfterSeconds) },
            }));
          }
          const handle = createMcpHandler(() => makeGuestMcpServer(env), { route: "/mcp/guest", corsOptions: false });
          const raw = await handle(request, env, ctx);
          const headers = new Headers(raw.headers);
          applySecurityHeaders(headers, requestUrl, true);
          return finish(new Response(raw.body, { status: raw.status, headers }));
        }

        // 5. Physically Isolated Author MCP Endpoint (/mcp/author)
        if (path === "/mcp/author") {
          const author = await authenticateMcpAuthor(env.DB, request);
          if (!author) {
            errorCode = "unauthorized";
            return finish(jsonResponse({ error: "unauthorized" }, requestUrl, {
              status: 401,
              headers: {
                "WWW-Authenticate": `Bearer resource_metadata="${env.WEB_ORIGIN}/.well-known/oauth-protected-resource"`,
              },
            }));
          }
          authKind = author.auth_kind;
          const rl = await checkRateLimit(env, `mcp_author:${author.author_id}`, 120, 60);
          if (!rl.allowed) {
            errorCode = "rate_limited";
            return finish(jsonResponse({ error: "rate_limited" }, requestUrl, {
              status: 429,
              headers: { "Retry-After": String(rl.retryAfterSeconds) },
            }));
          }
          const handle = createMcpHandler(() => makeAuthorMcpServer(env, author.author_id, author.scopes), { route: "/mcp/author", corsOptions: false });
          const raw = await handle(request, env, ctx);
          const headers = new Headers(raw.headers);
          applySecurityHeaders(headers, requestUrl, true);
          return finish(new Response(raw.body, { status: raw.status, headers }));
        }

        // 6. Legacy /mcp compatibility route (unauthenticated -> guest; verified writer -> author)
        if (path === "/mcp") {
          if (request.headers.has("Authorization")) {
            const author = await authenticateMcpAuthor(env.DB, request);
            if (!author) {
              errorCode = "invalid_writer_key";
              return finish(jsonResponse({ error: "invalid_writer_key" }, requestUrl, {
                status: 401,
                headers: {
                  "WWW-Authenticate": `Bearer resource_metadata="${env.WEB_ORIGIN}/.well-known/oauth-protected-resource"`,
                },
              }));
            }
            authKind = author.auth_kind;
            const rl = await checkRateLimit(env, `mcp_author:${author.author_id}`, 120, 60);
            if (!rl.allowed) {
              errorCode = "rate_limited";
              return finish(jsonResponse({ error: "rate_limited" }, requestUrl, {
                status: 429,
                headers: { "Retry-After": String(rl.retryAfterSeconds) },
              }));
            }
            const handle = createMcpHandler(() => makeAuthorMcpServer(env, author.author_id, author.scopes), { route: "/mcp", corsOptions: false });
            const raw = await handle(request, env, ctx);
            const headers = new Headers(raw.headers);
            applySecurityHeaders(headers, requestUrl, true);
            return finish(new Response(raw.body, { status: raw.status, headers }));
          }
          const rl = await checkRateLimit(env, `mcp_guest:${clientIpKey(request)}`, 60, 60);
          if (!rl.allowed) {
            errorCode = "rate_limited";
            return finish(jsonResponse({ error: "rate_limited" }, requestUrl, {
              status: 429,
              headers: { "Retry-After": String(rl.retryAfterSeconds) },
            }));
          }
          const handle = createMcpHandler(() => makeGuestMcpServer(env), { route: "/mcp", corsOptions: false });
          const raw = await handle(request, env, ctx);
          const headers = new Headers(raw.headers);
          applySecurityHeaders(headers, requestUrl, true);
          return finish(new Response(raw.body, { status: raw.status, headers }));
        }

        // 7. Browser REST API & Legacy /me route
        const apiOutcome = await handleBrowserApiRoutes(request, env, requestUrl, deps);
        if (apiOutcome) {
          authKind = apiOutcome.authKind;
          return finish(apiOutcome.response);
        }

        // 8. Static SPA Assets (when bound in Workers Static Assets)
        if (env.ASSETS) {
          const assetResp = await env.ASSETS.fetch(request);
          const headers = new Headers(assetResp.headers);
          applySecurityHeaders(headers, requestUrl, false);
          return finish(new Response(assetResp.body, { status: assetResp.status, headers }));
        }

        return finish(jsonResponse({ error: "not_found" }, requestUrl, { status: 404 }));
      } catch {
        errorCode = "internal_error";
        return finish(jsonResponse({ error: "operation_failed" }, requestUrl, { status: 503 }));
      }
    },
  };
}

export default createWorkerHandler();
