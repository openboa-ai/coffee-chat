# Coffee Chat Security Architecture & Threat Model

**Status:** Canonical security specification (`v1.0`).  
**Owner:** Worker auth/MCP boundary (`worker/src/auth/`, `worker/src/mcp/`, `worker/src/security/`) and web CSP/CSRF boundary (`web/`).

---

## 1. Security Invariants

1. **Endpoint-Enforced Role Isolation:** `/mcp/guest` never registers owner tools and ignores `Authorization` headers. `/mcp/author` never accepts guest Brew tokens and enforces verified OAuth 2.1 or PAT credentials on every call.
2. **Authoritative Row-Level Scoping:** Every D1 query reading or mutating author resources binds `owner_id = ?` derived strictly from the verified session, OAuth grant, or PAT—never from client-supplied owner IDs.
3. **Zero Silent Account Merging:** Sign-in identities resolve strictly by `(provider, provider_subject)`. Matching email addresses across different identity providers never merge accounts automatically.
4. **Zero Raw Credential Storage or Logging:** All session cookies, OAuth access/refresh tokens, PATs, legacy keys, and Brew invitation tokens are 256-bit CSPRNG values stored exclusively as SHA-256 hex digests. Application logs and `audit_events` never record raw tokens, authorization codes, client secrets, Bean bodies, or guest transcripts.
5. **Untrusted Data Containment:** Guest queries, Bean bodies, LinkedIn URLs/excerpts, and link labels are treated strictly as untrusted data at both the API layer (text-only safe rendering + CSP) and the skill layer (quoted evidence only; zero command execution).

---

## 2. Upstream Identity Providers (LinkedIn · GitHub · Google)

| Provider | Protocol | Scopes | Immutable Subject | Verification Requirements |
| --- | --- | --- | --- | --- |
| **LinkedIn** | OpenID Connect | `openid profile email` | ID Token `sub` | Verify RS256 JWT signature against LinkedIn JWKS, `iss`, `aud`, `exp`, `nonce`; require `email_verified === true` when recording primary email. |
| **GitHub** | OAuth 2.0 | `read:user user:email` | Numeric `String(user.id)` | Exchange code server-side; query `/user` and `/user/emails`; accept only `primary && verified` email (or `null` if private). |
| **Google** | OpenID Connect | `openid profile email` | ID Token `sub` | Verify RS256 JWT signature against Google JWKS, `iss`, `aud`, `exp`, `nonce`; require `email_verified === true`. |

### OAuth Transaction Binding
Every upstream authorization redirect creates an opaque, signed/hashed transaction bound in `__Host-cc_oauth_tx` (`HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600`) recording `{ state, nonce, code_verifier, provider, flow ("login" | "link" | "reauth"), return_to }`.
- `return_to` accepts only allowlisted relative paths (`^\/[a-zA-Z0-9/_-]*(\?[a-zA-Z0-9=&_-]*)?$`, rejecting `//`, scheme prefixes, or backslashes) to eliminate open redirects.
- Callback validates `state` using constant-time comparison (`crypto.subtle.timingSafeEqual`), consumes the transaction once (single-use anti-replay), and clears `__Host-cc_oauth_tx`.

### Account Linking & Lockout Prevention
- **New IdP, email collides with existing author:** Reject sign-in with `409` / `/login?error=account_exists&hint=<existing_provider>` so the user signs into their existing account first and explicitly links the new IdP.
- **Explicit linking (`flow = "link"`):** Requires valid `__Host-cc_session` with `now - session.auth_time <= 600s` (recent authentication).
- **Unlinking:** Rejected with `409 last_identity` if the author has only one linked identity in `auth_identities`.

---

## 3. Browser Sessions, Cookies, CSRF & HTTP Headers

- **Cookie:** `__Host-cc_session=<base64url-32-bytes>; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`.
- **Storage:** SHA-256 digest stored in `sessions` with `expires_at` (absolute 30d) and `last_seen_at` (sliding idle check 14d).
- **CSRF Defense on `/api/*` (`POST`, `PATCH`, `PUT`, `DELETE`):**
  1. Require `Origin === env.WEB_ORIGIN` (except `/api/brew/status`, which is stateless and non-mutating).
  2. If `Sec-Fetch-Site` header is present, require `same-origin`.
  3. Require custom header `X-Coffee-Chat-CSRF: 1` (impossible from plain cross-site HTML forms).
- **Security Headers on Web & API Responses:**
  - `Content-Security-Policy`: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`
  - `Referrer-Policy: no-referrer`
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: DENY`
  - `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload` (on HTTPS responses)
  - `Cache-Control: no-store` on all `/api/*`, `/oauth/*`, and `/mcp/*` responses.

---

## 4. MCP OAuth 2.1 Authorization Server

Coffee Chat exposes a compliant OAuth 2.1 authorization server for `/mcp/author`:

1. **Discovery Metadata:**
   - `GET /.well-known/oauth-protected-resource` (`RFC 9728`) advertising `resource: "${WEB_ORIGIN}/mcp/author"`, `authorization_servers: [WEB_ORIGIN]`, `scopes_supported: ["beans:read", "beans:write", "brews:manage"]`, `bearer_methods_supported: ["header"]`.
   - `GET /.well-known/oauth-authorization-server` (`RFC 8414`) advertising `authorization_endpoint`, `token_endpoint`, `registration_endpoint`, `revocation_endpoint`, `code_challenge_methods_supported: ["S256"]`, `grant_types_supported: ["authorization_code", "refresh_token"]`.
2. **Client Registration & Validation:**
   - `POST /oauth/register` (`RFC 7591`) validates `redirect_uris` (HTTPS or `http://127.0.0.1` / `http://localhost` loopback only — rejecting `javascript:`, wildcards, and arbitrary cleartext hosts).
   - Supports Client ID Metadata Documents (HTTPS URL `client_id`) with strict SSRF protection (block private/loopback IP literals, require HTTPS, cap response size `<= 16KB` and timeout `<= 3s`).
3. **Authorization & Explicit Consent (`GET/POST /oauth/authorize`):**
   - Requires `response_type=code`, `code_challenge_method=S256`, valid `code_challenge`, exact `redirect_uri` match, and valid `resource` (if supplied, must equal `${WEB_ORIGIN}/mcp/author`).
   - Unauthenticated users are redirected to `/login?return_to=...`, then shown `/oauth/consent` displaying client name, redirect origin, and requested scopes. Auto-approval for unseen clients is forbidden.
   - Issues a single-use authorization code (`TTL = 120s`, stored hashed in `oauth_codes`).
4. **Token Issuance, Rotation & Reuse Detection (`POST /oauth/token`):**
   - Verifies `PKCE S256` (`SHA-256(code_verifier) === code_challenge`), exact `client_id` + `redirect_uri`, and marks code consumed atomically.
   - Access Token: 1 hour TTL, opaque 256-bit token (`cc_at_...`), SHA-256 hashed in `oauth_tokens`.
   - Refresh Token: 30 day TTL, opaque 256-bit token (`cc_rt_...`), single-use rotating. Presenting an already-rotated/consumed refresh token triggers **reuse detection**, immediately revoking the entire `oauth_grant` and all associated tokens and logging `oauth.refresh_reuse_detected`.
5. **Revocation (`POST /oauth/revoke`, `RFC 7009`):** Immediately revokes access/refresh token or its parent grant. Authors can also revoke any grant from `/me/settings`.

---

## 5. Rate Limiting, Quotas & Abuse Controls

| Bucket | Scope | Ceiling (Default) | Behavior on Exceed |
| --- | --- | --- | --- |
| Auth / OAuth callbacks & token exchange | Per IP | 30 req / min | `429 Too Many Requests` + `Retry-After` |
| Guest MCP (`read_brew`, `finish_brew`) & `/api/brew/status` | Per IP | 60 req / min | `429` (blocks token probing and D1 exhaustion) |
| Author MCP & Browser `/api/*` writes | Per Author | 120 req / min | `429` |
| Resource Quotas | Per Author | `<= 500` Beans (`<= 8KB` each), `<= 200` Brews, `<= 20` PATs, `<= 50` active OAuth grants | `422 quota_exceeded` |

---

## 6. Privacy-Safe Audit Trail & Account Deletion

- `audit_events` records: `auth.login`, `auth.logout`, `auth.identity_linked`, `auth.identity_unlinked`, `oauth.grant_approved`, `oauth.grant_revoked`, `oauth.refresh_reuse_detected`, `pat.created`, `pat.revoked`, `bean.created`, `bean.updated`, `bean.archived`, `bean.deleted`, `brew.created`, `brew.updated`, `brew.deactivated`, `brew.reactivated`, `brew.deleted`, `account.exported`, `account.deleted`.
- `metadata_json` is restricted to non-sensitive enums/IDs (e.g., `{ "provider": "linkedin", "client_name": "Codex" }`).
- **Account Deletion (`DELETE /api/me`):** Requires recent authentication (`<= 10m`) and explicit confirmation token/phrase. Deletes the `authors` row (`ON DELETE CASCADE` removes all `auth_identities`, `sessions`, `oauth_grants`, `oauth_tokens`, `pat_tokens`, `beans`, `bean_revisions`, `brews`) and scrubs `audit_events` for that author.
