import type { AppEnv } from "../env";
import {
  isTruthyEmailVerified,
  sha256Base64Url,
  verifyOidcIdToken,
  type JwksDocument,
} from "./crypto";

export type OAuthProviderName = "linkedin" | "github" | "google";

export interface VerifiedProviderIdentity {
  provider: OAuthProviderName;
  provider_subject: string;
  email: string | null;
  email_verified: boolean;
  suggested_name: string | null;
}

export interface ProviderRuntimeDeps {
  fetchFn?: typeof fetch;
  jwksCache?: Map<string, { expiresAt: number; doc: JwksDocument }>;
}

const defaultJwksCache = new Map<string, { expiresAt: number; doc: JwksDocument }>();

interface ProviderEndpoints {
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string[];
  jwksUrl?: string;
  issuer?: string | string[];
  supportsPkce: boolean;
}

const PROVIDER_ENDPOINTS: Record<OAuthProviderName, ProviderEndpoints> = {
  linkedin: {
    authorizeUrl: "https://www.linkedin.com/oauth/v2/authorization",
    tokenUrl: "https://www.linkedin.com/oauth/v2/accessToken",
    scopes: ["openid", "profile", "email"],
    jwksUrl: "https://www.linkedin.com/oauth/openid/jwks",
    issuer: "https://www.linkedin.com/oauth",
    supportsPkce: false,
  },
  github: {
    authorizeUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    scopes: ["read:user", "user:email"],
    supportsPkce: true,
  },
  google: {
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    scopes: ["openid", "profile", "email"],
    jwksUrl: "https://www.googleapis.com/oauth2/v3/certs",
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    supportsPkce: true,
  },
};

export function isValidProvider(value: string): value is OAuthProviderName {
  return value === "linkedin" || value === "github" || value === "google";
}

export function getProviderCredentials(env: AppEnv, provider: OAuthProviderName) {
  if (provider === "linkedin") {
    return { clientId: env.LINKEDIN_CLIENT_ID ?? "", clientSecret: env.LINKEDIN_CLIENT_SECRET ?? "" };
  }
  if (provider === "github") {
    return { clientId: env.GITHUB_CLIENT_ID ?? "", clientSecret: env.GITHUB_CLIENT_SECRET ?? "" };
  }
  return { clientId: env.GOOGLE_CLIENT_ID ?? "", clientSecret: env.GOOGLE_CLIENT_SECRET ?? "" };
}

export function listConfiguredProviders(env: AppEnv): OAuthProviderName[] {
  return (["linkedin", "github", "google"] as const).filter(provider => {
    const creds = getProviderCredentials(env, provider);
    return Boolean(creds.clientId && creds.clientSecret);
  });
}

export async function buildProviderAuthorizeUrl(
  env: AppEnv,
  provider: OAuthProviderName,
  params: { state: string; nonce: string; codeVerifier: string },
): Promise<string> {
  const { clientId } = getProviderCredentials(env, provider);
  if (!clientId) throw new Error("provider_not_configured");
  const config = PROVIDER_ENDPOINTS[provider];
  const redirectUri = `${env.WEB_ORIGIN}/oauth/${provider}/callback`;

  const url = new URL(config.authorizeUrl);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", config.scopes.join(" "));
  url.searchParams.set("state", params.state);

  if (provider !== "github") {
    url.searchParams.set("nonce", params.nonce);
  }
  if (config.supportsPkce) {
    url.searchParams.set("code_challenge", await sha256Base64Url(params.codeVerifier));
    url.searchParams.set("code_challenge_method", "S256");
  }
  if (provider === "google") {
    url.searchParams.set("prompt", "select_account");
  }
  return url.href;
}

async function fetchJwks(url: string, deps: ProviderRuntimeDeps): Promise<JwksDocument> {
  const cache = deps.jwksCache ?? defaultJwksCache;
  const cached = cache.get(url);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.doc;
  }
  const fetchFn = deps.fetchFn ?? fetch;
  const response = await fetchFn(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("jwks_fetch_failed");
  const doc = (await response.json()) as JwksDocument;
  if (!Array.isArray(doc?.keys)) throw new Error("invalid_jwks_document");
  cache.set(url, { expiresAt: Date.now() + 10 * 60_000, doc });
  return doc;
}

export async function exchangeProviderCallback(
  env: AppEnv,
  provider: OAuthProviderName,
  params: { code: string; codeVerifier: string; nonce: string },
  deps: ProviderRuntimeDeps = {},
): Promise<VerifiedProviderIdentity> {
  const { clientId, clientSecret } = getProviderCredentials(env, provider);
  if (!clientId || !clientSecret) throw new Error("provider_not_configured");
  const config = PROVIDER_ENDPOINTS[provider];
  const fetchFn = deps.fetchFn ?? fetch;
  const redirectUri = `${env.WEB_ORIGIN}/oauth/${provider}/callback`;

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: redirectUri,
    client_id: clientId,
    client_secret: clientSecret,
  });
  if (config.supportsPkce) {
    body.set("code_verifier", params.codeVerifier);
  }

  const tokenResp = await fetchFn(config.tokenUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: body.toString(),
  });
  if (!tokenResp.ok) throw new Error("token_exchange_failed");
  const tokenJson = (await tokenResp.json()) as {
    access_token?: string;
    id_token?: string;
    error?: string;
  };
  if (tokenJson.error || !tokenJson.access_token) throw new Error("token_exchange_rejected");

  if (provider === "github") {
    return fetchGitHubIdentity(tokenJson.access_token, fetchFn);
  }

  if (!tokenJson.id_token || !config.jwksUrl || !config.issuer) {
    throw new Error("missing_oidc_id_token");
  }
  const jwks = await fetchJwks(config.jwksUrl, deps);
  const claims = await verifyOidcIdToken(tokenJson.id_token, jwks, {
    issuer: config.issuer,
    audience: clientId,
    nonce: params.nonce,
  });
  const emailVerified = isTruthyEmailVerified(claims.email_verified);
  const fullName = claims.name?.trim()
    || [claims.given_name, claims.family_name].filter(Boolean).join(" ").trim()
    || null;

  return {
    provider,
    provider_subject: claims.sub,
    email: claims.email?.trim().toLowerCase() ?? null,
    email_verified: emailVerified,
    suggested_name: fullName,
  };
}

async function fetchGitHubIdentity(
  accessToken: string,
  fetchFn: typeof fetch,
): Promise<VerifiedProviderIdentity> {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "openboa-coffee-chat/1.0",
  };
  const [userResp, emailsResp] = await Promise.all([
    fetchFn("https://api.github.com/user", { headers }),
    fetchFn("https://api.github.com/user/emails", { headers }),
  ]);
  if (!userResp.ok) throw new Error("github_user_fetch_failed");
  const user = (await userResp.json()) as { id?: number | string; name?: string | null; login?: string };
  if (user.id === undefined || user.id === null) throw new Error("github_missing_id");

  let verifiedPrimaryEmail: string | null = null;
  if (emailsResp.ok) {
    const emails = (await emailsResp.json()) as Array<{ email: string; primary: boolean; verified: boolean }>;
    const primary = emails.find(item => item.primary && item.verified);
    const anyVerified = emails.find(item => item.verified);
    verifiedPrimaryEmail = (primary ?? anyVerified)?.email?.trim().toLowerCase() ?? null;
  }

  return {
    provider: "github",
    provider_subject: String(user.id),
    email: verifiedPrimaryEmail,
    email_verified: Boolean(verifiedPrimaryEmail),
    suggested_name: (user.name?.trim() || user.login?.trim() || null),
  };
}
