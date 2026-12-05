export type ContextKind = "decision" | "experience" | "principle" | "thought";
export type BeanVisibility = "shared" | "archived";

export interface AuthorProfile {
  id: string;
  display_name: string;
  primary_email: string | null;
  linkedin_url: string | null;
  locale: "en" | "ko";
  onboarding_completed: boolean;
  created_at: string;
  updated_at: string;
}

export interface LinkedIdentity {
  id: string;
  provider: "linkedin" | "github" | "google";
  email: string | null;
  email_verified: boolean;
  linked_at: string;
}

export interface BeanItem {
  id: string;
  title: string;
  summary: string;
  approved_text: string;
  tags: string[];
  context_kind: ContextKind;
  visibility: BeanVisibility;
  revision: number;
  created_at: string;
  updated_at: string;
}

export interface BeanRevisionItem {
  bean_id: string;
  revision: number;
  title: string;
  summary: string;
  approved_text: string;
  tags: string[];
  context_kind: ContextKind;
  source: string;
  approved_at: string;
}

export interface BrewItem {
  id: string;
  label: string | null;
  note_for_guest: string | null;
  state: "active" | "inactive" | "expired";
  close_on_finish: boolean;
  expires_at: string | null;
  read_count: number;
  last_read_at: string | null;
  created_at: string;
  updated_at: string;
  url?: string;
}

export interface SecurityOverview {
  has_recent_auth: boolean;
  current_session_id: string;
  identities: LinkedIdentity[];
  grants: Array<{
    id: string;
    client_id: string;
    client_name: string;
    scopes: string[];
    created_at: string;
    last_used_at: string | null;
  }>;
  pats: Array<{
    id: string;
    name: string;
    token_prefix: string;
    scopes: string[];
    expires_at: string | null;
    last_used_at: string | null;
    created_at: string;
  }>;
  sessions: Array<{
    id: string;
    user_agent_class: string;
    auth_time: string;
    created_at: string;
    last_seen_at: string;
    expires_at: string;
  }>;
  audit_events: Array<{
    id: string;
    event_type: string;
    target_type: string | null;
    target_id: string | null;
    metadata: Record<string, unknown>;
    created_at: string;
  }>;
}

export class ApiError extends Error {
  status: number;
  code: string;
  data: Record<string, unknown>;

  constructor(status: number, code: string, data: Record<string, unknown> = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (method !== "GET" && method !== "HEAD") {
    headers.set("X-Coffee-Chat-CSRF", "1");
  }
  const resp = await fetch(path, {
    ...init,
    method,
    headers,
    credentials: "same-origin",
    cache: "no-store",
  });
  const text = await resp.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    json = {};
  }
  if (!resp.ok) {
    throw new ApiError(resp.status, String(json.error ?? `http_${resp.status}`), json);
  }
  return json as T;
}

export const api = {
  getProviders: () => requestJson<{ providers: Array<"linkedin" | "github" | "google">; web_origin: string }>("/api/auth/providers"),
  checkBrewStatus: (token: string) =>
    requestJson<{ state: "active" | "inactive" | "expired" | "unavailable" | "invalid"; display_name?: string; note_for_guest?: string | null }>(
      "/api/brew/status",
      { method: "POST", body: JSON.stringify({ token }) },
    ),
  getMe: () =>
    requestJson<{
      author: AuthorProfile;
      identities: LinkedIdentity[];
      bean_count: number;
      active_brew_count: number;
      has_recent_auth: boolean;
    }>("/api/me"),
  updateMe: (patch: { display_name?: string; linkedin_url?: string | null; locale?: "en" | "ko"; onboarding_completed?: boolean }) =>
    requestJson<{ author: AuthorProfile }>("/api/me", { method: "PATCH", body: JSON.stringify(patch) }),
  exportMe: () => requestJson<Record<string, unknown>>("/api/me/export"),
  deleteMe: () => requestJson<{ deleted: boolean }>("/api/me", { method: "DELETE", body: JSON.stringify({ confirm: "DELETE" }) }),
  logout: () => requestJson<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  logoutAll: () => requestJson<{ ok: boolean }>("/api/auth/logout-all", { method: "POST" }),

  listBeans: (visibility: "all" | "shared" | "archived" = "all", cursor?: string | null) => {
    const params = new URLSearchParams({ visibility, limit: "100" });
    if (cursor) params.set("cursor", cursor);
    return requestJson<{ beans: BeanItem[]; next_cursor: string | null }>(`/api/beans?${params.toString()}`);
  },
  listAllBeans: async (visibility: "all" | "shared" | "archived" = "all") => {
    const all: BeanItem[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 10; page += 1) {
      const res = await api.listBeans(visibility, cursor);
      all.push(...res.beans);
      if (!res.next_cursor) break;
      cursor = res.next_cursor;
    }
    return { beans: all, next_cursor: null as string | null };
  },
  createBean: (payload: {
    id?: string;
    title: string;
    summary: string;
    approved_text: string;
    tags: string[];
    context_kind: ContextKind;
    approved_consent: true;
  }) => requestJson<{ state: string; id: string; revision: number; bean: BeanItem }>("/api/beans", {
    method: "POST",
    body: JSON.stringify(payload),
  }),
  updateBean: (
    id: string,
    payload: {
      title: string;
      summary: string;
      approved_text: string;
      tags: string[];
      context_kind: ContextKind;
      visibility: BeanVisibility;
      expected_revision: number;
      approved_consent: true;
    },
  ) => requestJson<{ state: string; id: string; revision: number; bean: BeanItem }>(`/api/beans/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  }),
  deleteBean: (id: string, expectedRevision: number, mode: "archive" | "permanent") =>
    requestJson<{ state: string; id: string; revision?: number }>(`/api/beans/${id}`, {
      method: "DELETE",
      body: JSON.stringify({ expected_revision: expectedRevision, mode }),
    }),
  getBeanRevisions: (id: string) =>
    requestJson<{ revisions: BeanRevisionItem[] }>(`/api/beans/${id}/revisions`),
  restoreBeanRevision: (id: string, targetRevision: number, expectedRevision: number) =>
    requestJson<{ state: string; revision: number; bean: BeanItem }>(`/api/beans/${id}/restore`, {
      method: "POST",
      body: JSON.stringify({ target_revision: targetRevision, expected_revision: expectedRevision, approved_consent: true }),
    }),

  listBrews: (cursor?: string | null) => {
    const params = new URLSearchParams({ limit: "100" });
    if (cursor) params.set("cursor", cursor);
    return requestJson<{ brews: BrewItem[]; next_cursor: string | null }>(`/api/brews?${params.toString()}`);
  },
  listAllBrews: async () => {
    const all: BrewItem[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 10; page += 1) {
      const res = await api.listBrews(cursor);
      all.push(...res.brews);
      if (!res.next_cursor) break;
      cursor = res.next_cursor;
    }
    return { brews: all, next_cursor: null as string | null };
  },
  createBrew: (payload: {
    id?: string;
    label?: string | null;
    note_for_guest?: string | null;
    close_on_finish?: boolean;
    expires_in_days?: number | null;
  }) => requestJson<BrewItem>("/api/brews", { method: "POST", body: JSON.stringify(payload) }),
  manageBrew: (
    id: string,
    payload: {
      action: "deactivate" | "reactivate" | "update";
      label?: string | null;
      note_for_guest?: string | null;
      close_on_finish?: boolean;
      expires_in_days?: number | null;
    },
  ) => requestJson<BrewItem>(`/api/brews/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteBrew: (id: string) => requestJson<{ state: string }>(`/api/brews/${id}`, { method: "DELETE" }),

  submitOAuthConsent: (payload: {
    approve: boolean;
    client_id: string;
    redirect_uri: string;
    code_challenge: string;
    state?: string;
    scope?: string;
    resource?: string;
  }) => requestJson<{ redirect_url: string }>("/api/oauth/consent", {
    method: "POST",
    body: JSON.stringify(payload),
  }),

  getSecurityOverview: () => requestJson<SecurityOverview>("/api/security/overview"),
  createPat: (name: string, expiresInDays: number | null) =>
    requestJson<{ ok: boolean; id: string; name: string; token_prefix: string; token: string; expires_at: string | null }>(
      "/api/security/pats",
      { method: "POST", body: JSON.stringify({ name, expires_in_days: expiresInDays }) },
    ),
  revokePat: (id: string) => requestJson<{ revoked: boolean }>(`/api/security/pats/${id}`, { method: "DELETE" }),
  revokeGrant: (id: string) => requestJson<{ revoked: boolean }>(`/api/security/grants/${id}`, { method: "DELETE" }),
  revokeSession: (id: string) => requestJson<{ revoked: boolean }>(`/api/security/sessions/${id}`, { method: "DELETE" }),
  unlinkIdentity: (id: string) => requestJson<{ ok: boolean }>(`/api/security/identities/${id}`, { method: "DELETE" }),
};
