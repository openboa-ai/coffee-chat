import { applyD1Migrations, createExecutionContext, env as workerEnv } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { base64UrlEncode, sha256Base64Url, sha256Hex } from "../src/auth/crypto";
import type { AppEnv } from "../src/env";
import { createWorkerHandler } from "../src/index";

interface TestBindings extends AppEnv {
  TEST_MIGRATIONS: Array<{ name: string; queries: string[] }>;
}

const typedEnv = workerEnv as unknown as TestBindings;
const ORIGIN = "https://coffee-chat.openboa.workers.dev";
const encoder = new TextEncoder();

async function createRsaTestKey() {
  const pair = (await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const pubJwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;
  return {
    privateKey: pair.privateKey,
    jwks: { keys: [{ ...pubJwk, kid: "test-kid-1", use: "sig", alg: "RS256" }] },
  };
}

async function signTestJwt(privateKey: CryptoKey, claims: Record<string, unknown>): Promise<string> {
  const header = base64UrlEncode(encoder.encode(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "test-kid-1" })));
  const payload = base64UrlEncode(encoder.encode(JSON.stringify(claims)));
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, encoder.encode(`${header}.${payload}`)));
  return `${header}.${payload}.${base64UrlEncode(sig)}`;
}

function extractCookies(response: Response): string {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const list = typeof headers.getSetCookie === "function"
    ? headers.getSetCookie()
    : [response.headers.get("Set-Cookie") ?? ""].filter(Boolean);
  return list.map(raw => raw.split(";")[0]).filter(Boolean).join("; ");
}

function mergeCookies(existing: string, incoming: string): string {
  const map = new Map<string, string>();
  for (const source of [existing, incoming]) {
    for (const part of source.split(";").map(s => s.trim()).filter(Boolean)) {
      const eq = part.indexOf("=");
      if (eq > 0) map.set(part.slice(0, eq), part.slice(eq + 1));
    }
  }
  return [...map.entries()].filter(([, v]) => v !== "").map(([k, v]) => `${k}=${v}`).join("; ");
}

async function callWorker(
  handler: ExportedHandler<AppEnv>,
  path: string,
  init: RequestInit = {},
  envOverride: Partial<AppEnv> = {},
): Promise<Response> {
  const url = path.startsWith("http") ? path : `${ORIGIN}${path}`;
  const headers = new Headers(init.headers);
  if (!headers.has("Host")) {
    headers.set("Host", new URL(url).host);
  }
  const ctx = createExecutionContext();
  return handler.fetch!(new Request(url, { ...init, headers }), { ...typedEnv, ...envOverride }, ctx);
}

async function mcpRpc(
  handler: ExportedHandler<AppEnv>,
  endpoint: string,
  method: string,
  params: Record<string, unknown>,
  bearer?: string,
  envOverride: Partial<AppEnv> = {},
) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  const resp = await callWorker(handler, endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }, envOverride);
  if (resp.status !== 200) return { status: resp.status, response: resp, payload: null };
  const text = await resp.text();
  const raw = resp.headers.get("content-type")?.includes("text/event-stream")
    ? text.split("\n").find(line => line.startsWith("data: "))?.slice(6) ?? "{}"
    : text;
  return { status: 200, response: resp, payload: JSON.parse(raw) };
}

async function mcpTool(
  handler: ExportedHandler<AppEnv>,
  endpoint: string,
  name: string,
  args: Record<string, unknown>,
  bearer?: string,
) {
  const res = await mcpRpc(handler, endpoint, "tools/call", { name, arguments: args }, bearer);
  expect(res.status).toBe(200);
  if (res.payload.error || res.payload.result?.isError) {
    return { isError: true, data: res.payload.error ?? JSON.parse(res.payload.result.content[0].text) };
  }
  return { isError: false, data: JSON.parse(res.payload.result.content[0].text) };
}

describe("Coffee Chat Production Backend & Security Suite", () => {
  beforeAll(async () => {
    // Verify 0001 -> legacy row preservation -> 0002 migration end-to-end!
    const mig0001 = typedEnv.TEST_MIGRATIONS.find(m => m.name.startsWith("0001"));
    const mig0002 = typedEnv.TEST_MIGRATIONS.find(m => m.name.startsWith("0002"));
    expect(mig0001).toBeTruthy();
    expect(mig0002).toBeTruthy();

    await applyD1Migrations(typedEnv.DB, [mig0001!]);

    const legacyWriter = "A".repeat(43);
    const legacyViewer = "B".repeat(43);
    const legacyToken = "C".repeat(43);
    await typedEnv.DB.batch([
      typedEnv.DB.prepare(
        `INSERT INTO authors (id, display_name, writer_digest, viewer_digest) VALUES (?, ?, ?, ?)`,
      ).bind("00000000-0000-4000-8000-000000000001", "Legacy Author", await sha256Hex(legacyWriter), await sha256Hex(legacyViewer)),
      typedEnv.DB.prepare(
        `INSERT INTO beans (owner_id, id, approved_text, revision) VALUES (?, ?, ?, 1)`,
      ).bind("00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000010", "# Rollout delay\nWaited until Monday because support had no weekend on-call."),
      typedEnv.DB.prepare(
        `INSERT INTO beans (owner_id, id, approved_text, revision) VALUES (?, ?, ?, 1)`,
      ).bind("00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000011", "\n\n# Leading Newline\nRecovered cleanly across 0002 migration."),
      typedEnv.DB.prepare(
        `INSERT INTO brews (id, owner_id, token_digest, label, active, close_on_finish) VALUES (?, ?, ?, ?, 1, 0)`,
      ).bind("00000000-0000-4000-8000-000000000020", "00000000-0000-4000-8000-000000000001", await sha256Hex(legacyToken), "Legacy Invite"),
    ]);

    await applyD1Migrations(typedEnv.DB, [mig0002!]);
  });

  it("preserves legacy 0001 records across 0002 migration and keeps legacy /mcp & /me working", async () => {
    const handler = createWorkerHandler();
    const legacyToken = "C".repeat(43);
    const legacyViewer = "B".repeat(43);

    const read = await mcpTool(handler, "/mcp/guest", "read_brew", { token: legacyToken, mode: "content" });
    expect(read.isError).toBe(false);
    expect(read.data.state).toBe("active");
    expect(read.data.display_name).toBe("Legacy Author");
    expect(read.data.beans).toHaveLength(2);
    const titles = read.data.beans.map((b: { title: string }) => b.title).sort();
    expect(titles).toEqual(["Leading Newline", "Rollout delay"]);

    const meResp = await callWorker(handler, "/me", {
      headers: { Origin: ORIGIN, Authorization: `Bearer ${legacyViewer}` },
    });
    expect(meResp.status).toBe(200);
    const meJson = (await meResp.json()) as { display_name: string; beans: unknown[] };
    expect(meJson.display_name).toBe("Legacy Author");
    expect(meJson.beans).toHaveLength(2);
  });

  it("supports LinkedIn OIDC signup, blocks Pre-Account Takeover across Google email collision, and supports explicit GitHub linking with lockout guard", async () => {
    const rsa = await createRsaTestKey();
    let capturedNonce = "";
    let nextIdpMode: "linkedin" | "google_same_email" | "github_link" = "linkedin";

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("/jwks") || url.includes("/certs")) {
        return new Response(JSON.stringify(rsa.jwks), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (url.includes("linkedin.com/oauth/v2/accessToken")) {
        const idToken = await signTestJwt(rsa.privateKey, {
          iss: "https://www.linkedin.com/oauth",
          aud: "li-client-id",
          sub: "li-sub-alice-001",
          email: "alice@example.com",
          email_verified: true,
          name: "Alice Park",
          nonce: capturedNonce,
          exp: Math.floor(Date.now() / 1000) + 3600,
        });
        return new Response(JSON.stringify({ access_token: "li-at", id_token: idToken }), { status: 200 });
      }
      if (url.includes("oauth2.googleapis.com/token")) {
        const idToken = await signTestJwt(rsa.privateKey, {
          iss: "https://accounts.google.com",
          aud: "gg-client-id",
          sub: "gg-sub-other-999",
          email: "alice@example.com",
          email_verified: true,
          name: "Alice Impostor",
          nonce: capturedNonce,
          exp: Math.floor(Date.now() / 1000) + 3600,
        });
        return new Response(JSON.stringify({ access_token: "gg-at", id_token: idToken }), { status: 200 });
      }
      if (url.includes("github.com/login/oauth/access_token")) {
        return new Response(JSON.stringify({ access_token: "gh-at-alice" }), { status: 200 });
      }
      if (url === "https://api.github.com/user") {
        return new Response(JSON.stringify({ id: 777001, login: "alice-dev", name: "Alice Park" }), { status: 200 });
      }
      if (url === "https://api.github.com/user/emails") {
        return new Response(JSON.stringify([{ email: "alice@example.com", primary: true, verified: true }]), { status: 200 });
      }
      return new Response("unexpected mock url: " + url, { status: 500 });
    };

    const handler = createWorkerHandler({ fetchFn: mockFetch, jwksCache: new Map() });

    // 1. Start LinkedIn OIDC sign-in (also verify open-redirect sanitization: //evil.com -> /me)
    const startLi = await callWorker(handler, "/oauth/linkedin/start?return_to=//evil.com");
    expect(startLi.status).toBe(302);
    const liAuthUrl = new URL(startLi.headers.get("Location")!);
    expect(liAuthUrl.hostname).toBe("www.linkedin.com");
    expect(liAuthUrl.searchParams.get("scope")).toBe("openid profile email");
    capturedNonce = liAuthUrl.searchParams.get("nonce")!;
    const liState = liAuthUrl.searchParams.get("state")!;
    const txCookies = extractCookies(startLi);

    // 2. Reject tampered OAuth state (CSRF defense)
    const badState = await callWorker(handler, `/oauth/linkedin/callback?code=c1&state=wrong-state`, {
      headers: { Cookie: txCookies },
    });
    expect(badState.headers.get("Location")).toContain("/login?error=invalid_oauth_state");

    // 3. Complete valid LinkedIn callback -> creates author & sets __Host-cc_session -> redirects to /onboarding
    const cbLi = await callWorker(handler, `/oauth/linkedin/callback?code=c1&state=${liState}`, {
      headers: { Cookie: txCookies },
    });
    expect(cbLi.status).toBe(302);
    expect(cbLi.headers.get("Location")).toBe("/onboarding?return_to=%2Fme");
    const aliceCookie = extractCookies(cbLi);
    expect(aliceCookie).toContain("__Host-cc_session=");

    // 4. Pre-Account Takeover check: Google login with SAME email MUST NOT auto-merge!
    nextIdpMode = "google_same_email";
    const startGg = await callWorker(handler, "/oauth/google/start");
    const ggAuthUrl = new URL(startGg.headers.get("Location")!);
    capturedNonce = ggAuthUrl.searchParams.get("nonce")!;
    const cbGg = await callWorker(
      handler,
      `/oauth/google/callback?code=c2&state=${ggAuthUrl.searchParams.get("state")}`,
      { headers: { Cookie: extractCookies(startGg) } },
    );
    expect(cbGg.status).toBe(302);
    expect(cbGg.headers.get("Location")).toBe("/login?error=account_exists&hint=linkedin");
    expect(extractCookies(cbGg)).not.toContain("__Host-cc_session=");

    // 5. Explicit account linking: Alice links GitHub while authenticated with recent auth
    nextIdpMode = "github_link";
    const startLink = await callWorker(handler, "/oauth/github/start?flow=link", {
      headers: { Cookie: aliceCookie },
    });
    expect(startLink.status).toBe(302);
    const ghAuthUrl = new URL(startLink.headers.get("Location")!);
    const linkCookies = mergeCookies(aliceCookie, extractCookies(startLink));
    const cbLink = await callWorker(
      handler,
      `/oauth/github/callback?code=c3&state=${ghAuthUrl.searchParams.get("state")}`,
      { headers: { Cookie: linkCookies } },
    );
    expect(cbLink.status).toBe(302);
    expect(cbLink.headers.get("Location")).toBe("/me/settings?linked=github");

    // 6. Verify 2 identities linked; unlink GitHub succeeds; unlinking last (LinkedIn) returns 409 last_identity!
    const meResp = await callWorker(handler, "/api/me", { headers: { Cookie: aliceCookie } });
    const meData = (await meResp.json()) as { identities: Array<{ id: string; provider: string }> };
    expect(meData.identities.map(i => i.provider)).toEqual(["linkedin", "github"]);

    const ghIdentity = meData.identities.find(i => i.provider === "github")!;
    const liIdentity = meData.identities.find(i => i.provider === "linkedin")!;

    const unlinkGh = await callWorker(handler, `/api/security/identities/${ghIdentity.id}`, {
      method: "DELETE",
      headers: { Cookie: aliceCookie, Origin: ORIGIN, "X-Coffee-Chat-CSRF": "1" },
    });
    expect(unlinkGh.status).toBe(200);

    const unlinkLast = await callWorker(handler, `/api/security/identities/${liIdentity.id}`, {
      method: "DELETE",
      headers: { Cookie: aliceCookie, Origin: ORIGIN, "X-Coffee-Chat-CSRF": "1" },
    });
    expect(unlinkLast.status).toBe(409);
    expect(nextIdpMode).toBe("github_link");
  });

  it("enforces MCP OAuth 2.1 (discovery, DCR, PKCE, explicit consent, refresh rotation + reuse detection) and physical /mcp/guest vs /mcp/author isolation", async () => {
    const rsa = await createRsaTestKey();
    let capturedNonce = "";
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("/certs")) {
        return new Response(JSON.stringify(rsa.jwks), { status: 200 });
      }
      if (url.includes("oauth2.googleapis.com/token")) {
        const idToken = await signTestJwt(rsa.privateKey, {
          iss: "https://accounts.google.com",
          aud: "gg-client-id",
          sub: "gg-sub-bob-001",
          email: "bob@example.com",
          email_verified: true,
          name: "Bob Kim",
          nonce: capturedNonce,
          exp: Math.floor(Date.now() / 1000) + 3600,
        });
        return new Response(JSON.stringify({ access_token: "gg-at", id_token: idToken }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    };

    const handler = createWorkerHandler({ fetchFn: mockFetch, jwksCache: new Map() });

    // Sign in Bob via Google OIDC
    const start = await callWorker(handler, "/oauth/google/start");
    const authUrl = new URL(start.headers.get("Location")!);
    capturedNonce = authUrl.searchParams.get("nonce")!;
    const cb = await callWorker(handler, `/oauth/google/callback?code=bob-code&state=${authUrl.searchParams.get("state")}`, {
      headers: { Cookie: extractCookies(start) },
    });
    const bobCookie = extractCookies(cb);

    // 1. OAuth 2.1 Discovery metadata
    const prm = await (await callWorker(handler, "/.well-known/oauth-protected-resource")).json() as { resource: string };
    expect(prm.resource).toBe(`${ORIGIN}/mcp/author`);
    const asm = await (await callWorker(handler, "/.well-known/oauth-authorization-server")).json() as { code_challenge_methods_supported: string[] };
    expect(asm.code_challenge_methods_supported).toEqual(["S256"]);

    // 2. Unauthenticated /mcp/author returns 401 + WWW-Authenticate
    const unauthAuthor = await mcpRpc(handler, "/mcp/author", "tools/list", {});
    expect(unauthAuthor.status).toBe(401);
    expect(unauthAuthor.response.headers.get("WWW-Authenticate")).toContain("oauth-protected-resource");

    // 3. DCR rejects unsafe redirect URI, accepts loopback URI
    const badDcr = await callWorker(handler, "/oauth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_name: "Evil", redirect_uris: ["javascript:alert(1)"] }),
    });
    expect(badDcr.status).toBe(400);

    const dcrResp = await callWorker(handler, "/oauth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_name: "Codex Test", redirect_uris: ["http://127.0.0.1:43123/callback"] }),
    });
    expect(dcrResp.status).toBe(201);
    const client = (await dcrResp.json()) as { client_id: string };

    // 4. PKCE Authorize -> redirects to /oauth/consent -> Bob explicitly approves via CSRF-checked POST
    const codeVerifier = "v".repeat(64);
    const codeChallenge = await sha256Base64Url(codeVerifier);
    const authz = await callWorker(
      handler,
      `/oauth/authorize?response_type=code&client_id=${client.client_id}&redirect_uri=${encodeURIComponent("http://127.0.0.1:43123/callback")}&code_challenge=${codeChallenge}&code_challenge_method=S256&state=xyz&scope=beans:read%20beans:write%20brews:manage`,
      { headers: { Cookie: bobCookie } },
    );
    expect(authz.status).toBe(302);
    expect(authz.headers.get("Location")).toContain("/oauth/consent?");

    const consent = await callWorker(handler, "/api/oauth/consent", {
      method: "POST",
      headers: {
        Cookie: bobCookie,
        Origin: ORIGIN,
        "X-Coffee-Chat-CSRF": "1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        approve: true,
        client_id: client.client_id,
        redirect_uri: "http://127.0.0.1:43123/callback",
        code_challenge: codeChallenge,
        state: "xyz",
        scope: "beans:read beans:write brews:manage",
      }),
    });
    expect(consent.status).toBe(200);
    const { redirect_url } = (await consent.json()) as { redirect_url: string };
    const code = new URL(redirect_url).searchParams.get("code")!;
    expect(code).toBeTruthy();

    // 5. Exchange code + PKCE verifier -> access + refresh tokens
    const tokenResp = await callWorker(handler, "/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: client.client_id,
        redirect_uri: "http://127.0.0.1:43123/callback",
        code_verifier: codeVerifier,
      }).toString(),
    });
    expect(tokenResp.status).toBe(200);
    const tokens1 = (await tokenResp.json()) as { access_token: string; refresh_token: string };
    expect(tokens1.access_token.startsWith("cc_at_")).toBe(true);
    expect(tokens1.refresh_token.startsWith("cc_rt_")).toBe(true);

    // 6. Physical Role Isolation: /mcp/guest ignores author token & exposes ONLY guest tools!
    const guestTools = await mcpRpc(handler, "/mcp/guest", "tools/list", {}, tokens1.access_token);
    expect(guestTools.payload.result.tools.map((t: { name: string }) => t.name).sort()).toEqual(["finish_brew", "read_brew"]);

    // 7. /mcp/author exposes all 8 author tools, works with OAuth token, and rejects guest Brew token
    const authorTools = await mcpRpc(handler, "/mcp/author", "tools/list", {}, tokens1.access_token);
    expect(authorTools.payload.result.tools).toHaveLength(8);

    const who = await mcpTool(handler, "/mcp/author", "whoami", {}, tokens1.access_token);
    expect(who.data.display_name).toBe("Bob Kim");

    const brewId = crypto.randomUUID();
    const createdBrew = await mcpTool(handler, "/mcp/author", "create_brew", {
      id: brewId,
      label: "Private HR Note",
      note_for_guest: "Happy to chat about architecture trade-offs!",
      close_on_finish: true,
    }, tokens1.access_token);
    expect(createdBrew.data.url).toContain(`${ORIGIN}/brew/#`);
    const guestToken = new URL(createdBrew.data.url).hash.slice(1);

    // Guest token MUST be rejected on /mcp/author
    const guestOnAuthor = await mcpRpc(handler, "/mcp/author", "tools/list", {}, guestToken);
    expect(guestOnAuthor.status).toBe(401);

    // /api/brew/status returns active + display_name + note_for_guest, NEVER beans or private label
    const statusResp = await callWorker(handler, "/api/brew/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: guestToken }),
    });
    expect(statusResp.status).toBe(200);
    const statusJson = (await statusResp.json()) as Record<string, unknown>;
    expect(statusJson).toEqual({
      state: "active",
      display_name: "Bob Kim",
      note_for_guest: "Happy to chat about architecture trade-offs!",
    });
    expect(JSON.stringify(statusJson)).not.toContain("Private HR Note");

    // 8. Refresh rotation + Reuse detection revokes the entire grant family!
    const rotResp = await callWorker(handler, "/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokens1.refresh_token }).toString(),
    });
    expect(rotResp.status).toBe(200);
    const tokens2 = (await rotResp.json()) as { access_token: string; refresh_token: string };

    // Replaying already-used tokens1.refresh_token MUST fail AND revoke tokens2.access_token!
    const replayResp = await callWorker(handler, "/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokens1.refresh_token }).toString(),
    });
    expect(replayResp.status).toBe(400);

    const revokedCheck = await mcpRpc(handler, "/mcp/author", "tools/list", {}, tokens2.access_token);
    expect(revokedCheck.status).toBe(401);
  });

  it("handles 2-stage retrieval smoothly past 32KB (never crashes with library_too_large), supports Bean revisions/archive/delete, PATs, CSRF, rate limits, and cascade account deletion", async () => {
    const handler = createWorkerHandler();
    const authorId = crypto.randomUUID();
    await typedEnv.DB.prepare(
      `INSERT INTO authors (id, display_name, primary_email, onboarding_completed) VALUES (?, ?, ?, 1)`,
    ).bind(authorId, "Scale Tester", "scale@example.com").run();

    // Create a real browser session for Scale Tester
    const sessResp = await (async () => {
      const { createBrowserSession } = await import("../src/auth/sessions");
      return createBrowserSession(typedEnv.DB, authorId, new Request(ORIGIN), new URL(ORIGIN));
    })();
    const cookie = sessResp.setCookie.split(";")[0];

    // 1. CSRF check: POST /api/beans without CSRF header -> 403
    const noCsrf = await callWorker(handler, "/api/beans", {
      method: "POST",
      headers: { Cookie: cookie, Origin: ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({ approved_text: "test", approved_consent: true }),
    });
    expect(noCsrf.status).toBe(403);

    // 2. Explicit consent required: approved_consent=false -> 400
    const noConsent = await callWorker(handler, "/api/beans", {
      method: "POST",
      headers: { Cookie: cookie, Origin: ORIGIN, "X-Coffee-Chat-CSRF": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ approved_text: "test", approved_consent: false }),
    });
    expect(noConsent.status).toBe(400);

    // 3. Create PAT via browser API and use it on /mcp/author
    const patResp = await callWorker(handler, "/api/security/pats", {
      method: "POST",
      headers: { Cookie: cookie, Origin: ORIGIN, "X-Coffee-Chat-CSRF": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ name: "CI Headless", expires_in_days: 30 }),
    });
    expect(patResp.status).toBe(201);
    const { token: pat } = (await patResp.json()) as { token: string };
    expect(pat.startsWith("cc_pat_")).toBe(true);

    // 4. Save 18 large Beans (~27KB total, exceeding 16KB fast-path AND >12 Beans) + 1 archived Bean
    const beanIds: string[] = [];
    for (let i = 0; i < 18; i += 1) {
      const id = crypto.randomUUID();
      beanIds.push(id);
      const saved = await mcpTool(handler, "/mcp/author", "save_bean", {
        id,
        title: `Decision #${i + 1}`,
        summary: `Trade-off summary for engineering call #${i + 1}.`,
        tags: ["architecture", i % 2 === 0 ? "reliability" : "speed"],
        context_kind: "decision",
        approved_text: `# Decision #${i + 1}\n\n` + "Concrete decision rationale explaining constraints and rollback thresholds. ".repeat(22),
        expected_revision: 0,
      }, pat);
      expect(saved.data.state).toBe("saved");
    }

    // Update Bean #1 -> rev 2, check revision history, restore rev 1 -> rev 3, archive Bean #18
    const edit1 = await mcpTool(handler, "/mcp/author", "save_bean", {
      id: beanIds[0],
      title: "Decision #1 Revised",
      approved_text: "# Decision #1 Revised\n\nUpdated wording with exact condition.",
      expected_revision: 1,
    }, pat);
    expect(edit1.data.revision).toBe(2);

    const revsResp = await callWorker(handler, `/api/beans/${beanIds[0]}/revisions`, {
      headers: { Cookie: cookie },
    });
    const revsJson = (await revsResp.json()) as { revisions: Array<{ revision: number }> };
    expect(revsJson.revisions.map(r => r.revision)).toEqual([2, 1]);

    const restoreResp = await callWorker(handler, `/api/beans/${beanIds[0]}/restore`, {
      method: "POST",
      headers: { Cookie: cookie, Origin: ORIGIN, "X-Coffee-Chat-CSRF": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ target_revision: 1, expected_revision: 2, approved_consent: true }),
    });
    expect(restoreResp.status).toBe(200);
    expect(((await restoreResp.json()) as { revision: number }).revision).toBe(3);

    const archiveLast = await mcpTool(handler, "/mcp/author", "delete_bean", {
      id: beanIds[17],
      expected_revision: 1,
      mode: "archive",
    }, pat);
    expect(archiveLast.data.state).toBe("archived");

    // 5. Create Brew -> read_brew(mode="content") smoothly enters 2-stage index_required (17 shared Beans, excluding archived #18!)
    const brew = await mcpTool(handler, "/mcp/author", "create_brew", { id: crypto.randomUUID() }, pat);
    const guestToken = new URL(brew.data.url).hash.slice(1);

    const stage1 = await mcpTool(handler, "/mcp/guest", "read_brew", { token: guestToken, mode: "content" });
    expect(stage1.isError).toBe(false);
    expect(stage1.data.state).toBe("active");
    expect(stage1.data.retrieval_mode).toBe("index_required");
    expect(stage1.data.total_beans).toBe(17);
    expect(stage1.data.beans).toHaveLength(17);
    expect(stage1.data.beans[0].approved_text).toBeUndefined();

    // Stage 2: fetch exact 2 Beans (including archived ID #18 which MUST be filtered out!)
    const stage2 = await mcpTool(handler, "/mcp/guest", "read_brew", {
      token: guestToken,
      mode: "content",
      bean_ids: [beanIds[0], beanIds[5], beanIds[17]],
    });
    expect(stage2.data.beans).toHaveLength(2);
    expect(stage2.data.beans.map((b: { id: string }) => b.id).sort()).toEqual([beanIds[0], beanIds[5]].sort());

    // 6. Rate limiting check when enabled
    let rateLimited = false;
    for (let i = 0; i < 65; i += 1) {
      const r = await callWorker(handler, "/api/brew/status", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.55" },
        body: JSON.stringify({ token: guestToken }),
      }, { RATE_LIMIT_DISABLED: "false" });
      if (r.status === 429) {
        rateLimited = true;
        expect(r.headers.get("Retry-After")).toBeTruthy();
        break;
      }
    }
    expect(rateLimited).toBe(true);

    // 7. Data export + full cascade account deletion
    const exported = await (await callWorker(handler, "/api/me/export", { headers: { Cookie: cookie } })).json() as {
      beans: unknown[];
      bean_revisions: unknown[];
    };
    expect(exported.beans.length).toBe(18);
    expect(exported.bean_revisions.length).toBeGreaterThanOrEqual(20);

    const delAcct = await callWorker(handler, "/api/me", {
      method: "DELETE",
      headers: { Cookie: cookie, Origin: ORIGIN, "X-Coffee-Chat-CSRF": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ confirm: "DELETE" }),
    });
    expect(delAcct.status).toBe(200);

    // After deletion: guest link is unavailable and PAT is immediately invalid
    const afterDelGuest = await mcpTool(handler, "/mcp/guest", "read_brew", { token: guestToken, mode: "status" });
    expect(afterDelGuest.data.state).toBe("unavailable");
    const afterDelPat = await mcpRpc(handler, "/mcp/author", "tools/list", {}, pat);
    expect(afterDelPat.status).toBe(401);
  });

  it("enforces legacy /mcp compatibility, cross-author isolation, brew expiry, and close_on_finish semantics", async () => {
    const handler = createWorkerHandler();
    const legacyWriter = "A".repeat(43);
    const legacyToken = "C".repeat(43);

    // Legacy /mcp unauthenticated -> guest read
    const legacyRead = await mcpTool(handler, "/mcp", "read_brew", { token: legacyToken, mode: "status" });
    expect(legacyRead.data.state).toBe("active");

    // Legacy /mcp with writer key -> author whoami
    const legacyWho = await mcpTool(handler, "/mcp", "whoami", {}, legacyWriter);
    expect(legacyWho.data.display_name).toBe("Legacy Author");

    // Provision second author and verify strict cross-author isolation
    const otherId = crypto.randomUUID();
    const otherWriter = "D".repeat(43);
    await typedEnv.DB.prepare(
      `INSERT INTO authors (id, display_name, writer_digest, onboarding_completed) VALUES (?, ?, ?, 1)`,
    ).bind(otherId, "Other Author", await sha256Hex(otherWriter)).run();

    const stealBean = await mcpTool(handler, "/mcp/author", "get_bean", { id: "00000000-0000-4000-8000-000000000010" }, otherWriter);
    expect(stealBean.data.state).toBe("unavailable");

    const stealBrew = await mcpTool(handler, "/mcp/author", "manage_brew", {
      id: "00000000-0000-4000-8000-000000000020",
      action: "deactivate",
    }, otherWriter);
    expect(stealBrew.data.state).toBe("unavailable");

    // Create close_on_finish=true Brew and verify finish_brew closes it; default link stays open
    const stayOpen = await mcpTool(handler, "/mcp/guest", "finish_brew", { token: legacyToken });
    expect(stayOpen.data.state).toBe("active");

    const closeable = await mcpTool(handler, "/mcp/author", "create_brew", {
      id: crypto.randomUUID(),
      close_on_finish: true,
    }, otherWriter);
    const closeToken = new URL(closeable.data.url).hash.slice(1);
    const finished = await mcpTool(handler, "/mcp/guest", "finish_brew", { token: closeToken });
    expect(finished.data.state).toBe("inactive");
    const afterClose = await mcpTool(handler, "/mcp/guest", "read_brew", { token: closeToken, mode: "content" });
    expect(afterClose.data).toEqual({ state: "inactive" });

    // Expired Brew returns state="expired" with zero Beans
    const expBrewId = crypto.randomUUID();
    const expBrew = await mcpTool(handler, "/mcp/author", "create_brew", { id: expBrewId, expires_in_days: 7 }, otherWriter);
    const expToken = new URL(expBrew.data.url).hash.slice(1);
    await typedEnv.DB.prepare(`UPDATE brews SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?`).bind(expBrewId).run();
    const expiredRead = await mcpTool(handler, "/mcp/guest", "read_brew", { token: expToken, mode: "content" });
    expect(expiredRead.data).toEqual({ state: "expired" });
  });

  it("enforces OAuth return_to preservation, strict scope validation, atomic unlink, metadata retry conflict, singleton byte budget, and brew pagination", async () => {
    const rsa = await createRsaTestKey();
    let capturedNonce = "";
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("/jwks") || url.includes("/certs")) {
        return new Response(JSON.stringify(rsa.jwks), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (url.includes("linkedin.com/oauth/v2/accessToken")) {
        const idToken = await signTestJwt(rsa.privateKey, {
          iss: "https://www.linkedin.com/oauth",
          aud: "li-client-id",
          sub: "li-review-sub",
          email: "review@example.com",
          email_verified: true,
          name: "Review Author",
          nonce: capturedNonce,
          exp: Math.floor(Date.now() / 1000) + 3600,
        });
        return new Response(JSON.stringify({ access_token: "li-at", id_token: idToken }), { status: 200 });
      }
      if (url.includes("github.com/login/oauth/access_token")) {
        return new Response(JSON.stringify({ access_token: "gh-at-review" }), { status: 200 });
      }
      if (url === "https://api.github.com/user") {
        return new Response(JSON.stringify({ id: 888001, login: "review-dev", name: "Review Author" }), { status: 200 });
      }
      if (url === "https://api.github.com/user/emails") {
        return new Response(JSON.stringify([{ email: "review@example.com", primary: true, verified: true }]), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };
    const handler = createWorkerHandler({ fetchFn: mockFetch });

    // 1. Register DCR client
    const dcr = await callWorker(handler, "/oauth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_name: "Review MCP Client",
        redirect_uris: ["http://127.0.0.1:45678/callback"],
      }),
    });
    expect(dcr.status).toBe(201);
    const { client_id: clientId } = (await dcr.json()) as { client_id: string };
    const codeChallenge = await sha256Base64Url("review-verifier-012345678901234567890123456789");

    // 2. Unsupported scope rejected on /oauth/authorize
    const badAuthz = await callWorker(
      handler,
      `/oauth/authorize?response_type=code&client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent("http://127.0.0.1:45678/callback")}&code_challenge=${codeChallenge}&code_challenge_method=S256&scope=profile`,
    );
    expect(badAuthz.status).toBe(400);
    expect(((await badAuthz.json()) as { error: string }).error).toBe("invalid_scope");

    // 3. Unauthenticated /oauth/authorize preserves multi-scope consent URL (+ encoded spaces) through sign-in
    const unauthAuthz = await callWorker(
      handler,
      `/oauth/authorize?response_type=code&client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent("http://127.0.0.1:45678/callback")}&code_challenge=${codeChallenge}&code_challenge_method=S256&scope=${encodeURIComponent("beans:read beans:write brews:manage")}&state=st1`,
    );
    expect(unauthAuthz.status).toBe(302);
    const loginLoc = new URL(unauthAuthz.headers.get("Location")!, ORIGIN);
    expect(loginLoc.pathname).toBe("/login");
    const consentReturnTo = loginLoc.searchParams.get("return_to")!;
    expect(consentReturnTo).toContain("/oauth/consent?");
    expect(consentReturnTo).toContain("+");

    // Complete LinkedIn sign-in with that return_to
    const liStart = await callWorker(
      handler,
      `/oauth/linkedin/start?return_to=${encodeURIComponent(consentReturnTo)}`,
    );
    expect(liStart.status).toBe(302);
    const liRedirect = new URL(liStart.headers.get("Location")!);
    const liState = liRedirect.searchParams.get("state")!;
    capturedNonce = liRedirect.searchParams.get("nonce")!;
    const liTxCookie = extractCookies(liStart);
    const liCb = await callWorker(
      handler,
      `/oauth/linkedin/callback?code=ok&state=${encodeURIComponent(liState)}`,
      { headers: { Cookie: liTxCookie } },
    );
    expect(liCb.status).toBe(302);
    const afterLoginLoc = new URL(liCb.headers.get("Location")!, ORIGIN);
    expect(afterLoginLoc.pathname).toBe("/onboarding");
    expect(afterLoginLoc.searchParams.get("return_to")).toBe(consentReturnTo);
    const sessionCookie = mergeCookies("", extractCookies(liCb));

    // 4. Unsupported scope rejected on POST /api/oauth/consent too
    const badConsent = await callWorker(handler, "/api/oauth/consent", {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        "Sec-Fetch-Site": "same-origin",
        "X-Coffee-Chat-CSRF": "1",
        Cookie: sessionCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        approve: true,
        client_id: clientId,
        redirect_uri: "http://127.0.0.1:45678/callback",
        code_challenge: codeChallenge,
        scope: "profile",
      }),
    });
    expect(badConsent.status).toBe(400);
    expect(((await badConsent.json()) as { error: string }).error).toBe("invalid_scope");

    // 5. Link GitHub, then test concurrent unlink guard cannot remove both identities
    const ghStart = await callWorker(handler, "/oauth/github/start?flow=link&return_to=/me/settings", {
      headers: { Cookie: sessionCookie },
    });
    const ghTx = extractCookies(ghStart);
    const ghState = new URL(ghStart.headers.get("Location")!).searchParams.get("state")!;
    const ghCb = await callWorker(
      handler,
      `/oauth/github/callback?code=ok&state=${encodeURIComponent(ghState)}`,
      { headers: { Cookie: mergeCookies(sessionCookie, ghTx) } },
    );
    expect(ghCb.status).toBe(302);

    const meBefore = await (await callWorker(handler, "/api/me", {
      headers: { Cookie: sessionCookie },
    })).json() as { identities: Array<{ id: string }> };
    expect(meBefore.identities).toHaveLength(2);

    const [u1, u2] = await Promise.all(
      meBefore.identities.map(ident => callWorker(handler, `/api/security/identities/${ident.id}`, {
        method: "DELETE",
        headers: {
          Origin: ORIGIN,
          "Sec-Fetch-Site": "same-origin",
          "X-Coffee-Chat-CSRF": "1",
          Cookie: sessionCookie,
        },
      })),
    );
    const statuses = [u1.status, u2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    // 6. Metadata-only concurrent retry conflict (archive vs shared edit with same approved_text)
    const beanId = crypto.randomUUID();
    const createBeanResp = await callWorker(handler, "/api/beans", {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        "Sec-Fetch-Site": "same-origin",
        "X-Coffee-Chat-CSRF": "1",
        Cookie: sessionCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        id: beanId,
        title: "Meta Conflict",
        summary: "Initial summary",
        approved_text: "Same body text",
        tags: ["systems"],
        context_kind: "decision",
        approved_consent: true,
      }),
    });
    expect(createBeanResp.status).toBe(201);

    const archiveResp = await callWorker(handler, `/api/beans/${beanId}`, {
      method: "DELETE",
      headers: {
        Origin: ORIGIN,
        "Sec-Fetch-Site": "same-origin",
        "X-Coffee-Chat-CSRF": "1",
        Cookie: sessionCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ expected_revision: 1, mode: "archive" }),
    });
    expect(archiveResp.status).toBe(200);

    const staleSharedRetry = await callWorker(handler, `/api/beans/${beanId}`, {
      method: "PATCH",
      headers: {
        Origin: ORIGIN,
        "Sec-Fetch-Site": "same-origin",
        "X-Coffee-Chat-CSRF": "1",
        Cookie: sessionCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: "Meta Conflict",
        summary: "Initial summary",
        approved_text: "Same body text",
        tags: ["systems"],
        context_kind: "decision",
        visibility: "shared",
        expected_revision: 1,
        approved_consent: true,
      }),
    });
    expect(staleSharedRetry.status).toBe(409);

    // 7. Serialized byte cap (<= 20,000 bytes) enforced at save time so every accepted Bean is fully retrievable,
    // while defense-in-depth truncation still bounds any oversized legacy row to <= 24,000 bytes.
    const hugeBeanId = crypto.randomUUID();
    const hugeKorean = "가".repeat(8000); // 24,000 UTF-8 bytes > 20,000 save cap
    const hugeSave = await callWorker(handler, "/api/beans", {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        "Sec-Fetch-Site": "same-origin",
        "X-Coffee-Chat-CSRF": "1",
        Cookie: sessionCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        id: hugeBeanId,
        title: "대용량 한국어 기록",
        summary: "바이트 예산 경계 테스트",
        approved_text: hugeKorean,
        tags: ["budget"],
        context_kind: "experience",
        approved_consent: true,
      }),
    });
    expect(hugeSave.status).toBe(400);

    const maxValidBeanId = crypto.randomUUID();
    const maxValidKorean = "가".repeat(6500); // 19,500 UTF-8 bytes <= 20,000 save cap
    const maxValidSave = await callWorker(handler, "/api/beans", {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        "Sec-Fetch-Site": "same-origin",
        "X-Coffee-Chat-CSRF": "1",
        Cookie: sessionCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        id: maxValidBeanId,
        title: "최대 허용 한국어 기록",
        summary: "단건 전체 조회 보장 테스트",
        approved_text: maxValidKorean,
        tags: ["budget"],
        context_kind: "experience",
        approved_consent: true,
      }),
    });
    expect(maxValidSave.status).toBe(201);

    // Insert legacy oversized row directly to verify defense-in-depth byte budget
    const reviewAuthorId = ((await (await callWorker(handler, "/api/me", {
      headers: { Cookie: sessionCookie },
    })).json()) as { author: { id: string } }).author.id;
    await typedEnv.DB.prepare(
      `INSERT INTO beans (owner_id, id, title, summary, approved_text, tags_json, context_kind, visibility, revision)
       VALUES (?, ?, ?, ?, ?, '["budget"]', 'experience', 'shared', 1)`,
    ).bind(reviewAuthorId, hugeBeanId, "대용량 한국어 기록", "바이트 예산 경계 테스트", hugeKorean).run();

    // Create 2 Brews and verify /api/brews pagination + huge singleton read_brew truncation
    const b1 = await (await callWorker(handler, "/api/brews", {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        "Sec-Fetch-Site": "same-origin",
        "X-Coffee-Chat-CSRF": "1",
        Cookie: sessionCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ label: "Brew Page 1" }),
    })).json() as { url: string };
    await callWorker(handler, "/api/brews", {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        "Sec-Fetch-Site": "same-origin",
        "X-Coffee-Chat-CSRF": "1",
        Cookie: sessionCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ label: "Brew Page 2" }),
    });

    const page1 = await (await callWorker(handler, "/api/brews?limit=1", {
      headers: { Cookie: sessionCookie },
    })).json() as { brews: Array<{ id: string }>; next_cursor: string | null };
    expect(page1.brews).toHaveLength(1);
    expect(page1.next_cursor).toBe("1");

    const page2 = await (await callWorker(handler, "/api/brews?limit=1&cursor=1", {
      headers: { Cookie: sessionCookie },
    })).json() as { brews: Array<{ id: string }>; next_cursor: string | null };
    expect(page2.brews).toHaveLength(1);
    expect(page2.brews[0].id).not.toBe(page1.brews[0].id);

    const brewToken = new URL(b1.url).hash.slice(1);
    const fullValidRead = await mcpTool(handler, "/mcp/guest", "read_brew", {
      token: brewToken,
      mode: "content",
      bean_ids: [maxValidBeanId],
    });
    expect(fullValidRead.isError).toBe(false);
    expect(fullValidRead.data.truncated).toBeUndefined();
    expect(fullValidRead.data.beans[0].approved_text).toBe(maxValidKorean);

    const hugeRead = await mcpTool(handler, "/mcp/guest", "read_brew", {
      token: brewToken,
      mode: "content",
      bean_ids: [hugeBeanId],
    });
    expect(hugeRead.isError).toBe(false);
    expect(hugeRead.data.truncated).toBe(true);
    expect(hugeRead.data.beans).toHaveLength(1);
    expect(new TextEncoder().encode(JSON.stringify(hugeRead.data)).length).toBeLessThanOrEqual(24_000);

    // 8. Same-day UTC expired close_on_finish Brew returns state="expired" (not "inactive") and is excluded from active_brew_count
    const sameDayBrewResp = await callWorker(handler, "/api/brews", {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        "Sec-Fetch-Site": "same-origin",
        "X-Coffee-Chat-CSRF": "1",
        Cookie: sessionCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ label: "Same-day expired", close_on_finish: true, expires_in_days: 1 }),
    });
    const sameDayBrew = (await sameDayBrewResp.json()) as { id: string; url: string };
    const earlierTodayIso = new Date(Date.now() - 60_000).toISOString();
    await typedEnv.DB.prepare(`UPDATE brews SET expires_at = ? WHERE id = ?`).bind(earlierTodayIso, sameDayBrew.id).run();

    const sameDayFinish = await mcpTool(handler, "/mcp/guest", "finish_brew", {
      token: new URL(sameDayBrew.url).hash.slice(1),
    });
    expect(sameDayFinish.data).toEqual({ state: "expired" });

    const meAfterSameDay = (await (await callWorker(handler, "/api/me", {
      headers: { Cookie: sessionCookie },
    })).json()) as { active_brew_count: number };
    expect(meAfterSameDay.active_brew_count).toBe(2);

    // 9. Byte-budgeted index pages (both mode="index" and auto index_required) stay <= 24,000 UTF-8 bytes with valid next_cursor
    const longTitle = "한".repeat(115);
    const longSummary = "요".repeat(280);
    const longTags = ["가".repeat(20), "나".repeat(20), "다".repeat(20), "라".repeat(20), "마".repeat(20)];
    for (let i = 0; i < 20; i += 1) {
      await callWorker(handler, "/api/beans", {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          "Sec-Fetch-Site": "same-origin",
          "X-Coffee-Chat-CSRF": "1",
          Cookie: sessionCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: `${longTitle}-${i}`,
          summary: `${longSummary}-${i}`,
          approved_text: `본문 ${i}`,
          tags: longTags,
          context_kind: "decision",
          approved_consent: true,
        }),
      });
    }
    const autoIdx = await mcpTool(handler, "/mcp/guest", "read_brew", { token: brewToken, mode: "content" });
    expect(autoIdx.data.retrieval_mode).toBe("index_required");
    expect(new TextEncoder().encode(JSON.stringify(autoIdx.data)).length).toBeLessThanOrEqual(24_000);
    expect(autoIdx.data.next_cursor).toBeTruthy();

    const pageTwoIdx = await mcpTool(handler, "/mcp/guest", "read_brew", {
      token: brewToken,
      mode: "index",
      cursor: autoIdx.data.next_cursor,
    });
    expect(pageTwoIdx.isError).toBe(false);
    expect(new TextEncoder().encode(JSON.stringify(pageTwoIdx.data)).length).toBeLessThanOrEqual(24_000);
    expect(pageTwoIdx.data.beans.length).toBeGreaterThan(0);
    expect(pageTwoIdx.data.beans[0].id).not.toBe(autoIdx.data.beans[0].id);

    // 10. Authenticated legacy /mcp shares the author rate-limit bucket and enforces 429
    const patResp = await callWorker(handler, "/api/security/pats", {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        "Sec-Fetch-Site": "same-origin",
        "X-Coffee-Chat-CSRF": "1",
        Cookie: sessionCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: "Rate Limit Test PAT" }),
    });
    expect(patResp.status).toBe(201);
    const { token: patToken } = (await patResp.json()) as { token: string };
    const meForRl = (await (await callWorker(handler, "/api/me", {
      headers: { Cookie: sessionCookie },
    })).json()) as { author: { id: string } };
    const windowStart = Math.floor(Date.now() / 60_000) * 60;
    await typedEnv.DB.prepare(
      `INSERT INTO rate_limits (bucket, window_start, count) VALUES (?, ?, 120)
       ON CONFLICT (bucket) DO UPDATE SET window_start = excluded.window_start, count = 120`,
    ).bind(`mcp_author:${meForRl.author.id}`, windowStart).run();

    const limitedCompat = await mcpRpc(
      handler,
      "/mcp",
      "tools/call",
      { name: "whoami", arguments: {} },
      patToken,
      { RATE_LIMIT_DISABLED: "false" },
    );
    expect(limitedCompat.status).toBe(429);
  });
});
