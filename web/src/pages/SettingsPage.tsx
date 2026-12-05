import { useCallback, useEffect, useState } from "react";
import { Badge } from "@openboa/yogurt/badge";
import { Button } from "@openboa/yogurt/button";
import { Notice } from "@openboa/yogurt/notice";
import { TextField } from "@openboa/yogurt/text-field";
import { AppShell } from "../components/AppShell";
import { CopyPromptBox } from "../components/CopyPromptBox";
import { ApiError, api, type AuthorProfile, type SecurityOverview } from "../lib/api";
import { useApp } from "../lib/i18n";
import { buildAuthorConnectPrompt } from "../lib/prompts";

export function SettingsPage() {
  const { locale, setLocale, navigate, showToast } = useApp();
  const ko = locale === "ko";
  const params = new URLSearchParams(window.location.search);
  const statusError = params.get("error");
  const linkedNotice = params.get("linked");

  const [loading, setLoading] = useState(true);
  const [author, setAuthor] = useState<AuthorProfile | null>(null);
  const [overview, setOverview] = useState<SecurityOverview | null>(null);

  const [displayName, setDisplayName] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  const [patName, setPatName] = useState("");
  const [patExpiry, setPatExpiry] = useState("90");
  const [freshPat, setFreshPat] = useState<string | null>(null);
  const [creatingPat, setCreatingPat] = useState(false);

  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deletingAcct, setDeletingAcct] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [meRes, secRes] = await Promise.all([api.getMe(), api.getSecurityOverview()]);
      setAuthor(meRes.author);
      setDisplayName(meRes.author.display_name);
      setLinkedinUrl(meRes.author.linkedin_url ?? "");
      setOverview(secRes);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate("/login?return_to=/me/settings");
        return;
      }
      showToast(ko ? "설정을 불러오지 못했습니다." : "Could not load settings.");
    } finally {
      setLoading(false);
    }
  }, [ko, navigate, showToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleSaveProfile() {
    setSavingProfile(true);
    try {
      const res = await api.updateMe({
        display_name: displayName.trim(),
        linkedin_url: linkedinUrl.trim() || null,
        locale,
      });
      setAuthor(res.author);
      showToast(ko ? "프로필을 저장했어요." : "Profile updated.");
    } catch {
      showToast(ko ? "이름 또는 LinkedIn URL 형식을 확인해 주세요." : "Check your display name or LinkedIn URL.");
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleCreatePat() {
    if (!patName.trim()) return;
    setCreatingPat(true);
    try {
      const days = Number.parseInt(patExpiry, 10);
      const created = await api.createPat(patName.trim(), days > 0 ? days : null);
      setFreshPat(created.token);
      setPatName("");
      await loadAll();
      showToast(ko ? "보조 액세스 토큰(PAT)을 발급했어요." : "Personal Access Token created.");
    } catch {
      showToast(ko ? "토큰을 발급하지 못했습니다." : "Could not create token.");
    } finally {
      setCreatingPat(false);
    }
  }

  async function handleExport() {
    try {
      const data = await api.exportMe();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "coffee-chat-export.json";
      a.click();
      URL.revokeObjectURL(url);
      showToast(ko ? "전체 데이터를 JSON으로 내보냈어요." : "Exported your data as JSON.");
    } catch {
      showToast(ko ? "내보내기에 실패했습니다." : "Export failed.");
    }
  }

  async function handleDeleteAccount() {
    if (deleteConfirm !== "DELETE") return;
    setDeletingAcct(true);
    try {
      await api.deleteMe();
      showToast(ko ? "계정과 모든 데이터가 영구 삭제되었습니다." : "Account and all data permanently deleted.");
      navigate("/");
    } catch (err) {
      if (err instanceof ApiError && err.code === "reauth_required") {
        showToast(ko ? "최근 10분 이내 재인증이 필요합니다." : "Recent re-authentication (within 10 minutes) is required.");
      } else {
        showToast(ko ? "계정 삭제에 실패했습니다." : "Could not delete account.");
      }
    } finally {
      setDeletingAcct(false);
    }
  }

  const linkedProviders = new Set(overview?.identities.map(i => i.provider) ?? []);
  const primaryProvider = overview?.identities[0]?.provider ?? "linkedin";

  return (
    <AppShell
      authenticated={Boolean(author)}
      displayName={author?.display_name}
      onLogout={async () => { await api.logout().catch(() => {}); navigate("/"); }}
    >
      <div className="cc-container medium cc-stack-lg">
        <div className="cc-row-between">
          <h1 className="cc-h1">{ko ? "계정 및 보안 설정" : "Account & Security Settings"}</h1>
          <Button emphasis="soft" size="compact" shape="pill" onClick={() => navigate("/me")}>
            {ko ? "← My Page로" : "← Back to My Page"}
          </Button>
        </div>

        {linkedNotice && (
          <Notice tone="success" title={ko ? "계정 연결 완료" : "Provider linked"}>
            {ko ? `${linkedNotice} 계정을 안전하게 연결했어요.` : `Linked ${linkedNotice} to your account.`}
          </Notice>
        )}

        {statusError && (
          <Notice tone="warning" title={ko ? "보안 안내" : "Security notice"}>
            {statusError === "reauth_required"
              ? (ko ? "민감한 보안 작업 전 최근 10분 이내 재인증이 필요합니다." : "Please re-authenticate within the last 10 minutes before modifying linked accounts or deleting your account.")
              : statusError === "already_linked_other"
                ? (ko ? "해당 소셜 계정은 이미 다른 Coffee Chat 계정에 연결되어 있습니다." : "That social account is already linked to another Coffee Chat account.")
                : statusError}
          </Notice>
        )}

        {loading || !overview ? (
          <div className="cc-card"><p className="cc-muted">{ko ? "설정을 불러오는 중…" : "Loading settings…"}</p></div>
        ) : (
          <>
            {/* 1. Public Profile */}
            <section className="cc-card cc-stack-md">
              <h2 className="cc-h2">{ko ? "공개 프로필" : "Public profile"}</h2>
              <TextField
                label={ko ? "게스트에게 표시되는 이름" : "Guest-visible display name"}
                value={displayName}
                onChange={e => setDisplayName(e.target.value)}
                maxLength={80}
              />
              <TextField
                label={ko ? "LinkedIn 프로필 URL (선택 · 참조 전용)" : "LinkedIn profile URL (optional, reference only)"}
                placeholder="https://www.linkedin.com/in/your-handle"
                value={linkedinUrl}
                onChange={e => setLinkedinUrl(e.target.value)}
              />
              <div className="cc-row-between">
                <div className="cc-row">
                  <span className="cc-muted">{ko ? "기본 언어" : "Default language"}</span>
                  <Button emphasis={locale === "ko" ? "filled" : "quiet"} size="compact" shape="pill" onClick={() => setLocale("ko")}>한국어</Button>
                  <Button emphasis={locale === "en" ? "filled" : "quiet"} size="compact" shape="pill" onClick={() => setLocale("en")}>English</Button>
                </div>
                <Button tone="brand" emphasis="filled" shape="pill" pending={savingProfile} onClick={handleSaveProfile}>
                  {ko ? "프로필 저장" : "Save profile"}
                </Button>
              </div>
            </section>

            {/* 2. Connected Sign-In Identities */}
            <section className="cc-card cc-stack-md">
              <div className="cc-row-between">
                <h2 className="cc-h2">{ko ? "연결된 로그인 계정 (LinkedIn · GitHub · Google)" : "Connected sign-in accounts"}</h2>
                {!overview.has_recent_auth && (
                  <a
                    className="cc-oauth-btn"
                    style={{ width: "auto", minHeight: 32, padding: "0 12px", fontSize: 12 }}
                    href={`/oauth/${primaryProvider}/start?flow=reauth&return_to=${encodeURIComponent("/me/settings")}`}
                  >
                    {ko ? "보안 재인증 (10분)" : "Re-authenticate (10m)"}
                  </a>
                )}
              </div>

              <ul className="cc-bean-list">
                {overview.identities.map(id => {
                  const providerLabel =
                    id.provider === "linkedin" ? "LinkedIn" : id.provider === "github" ? "GitHub" : "Google";
                  return (
                    <li key={id.id} className="cc-surface cc-identity-row">
                      <div className="cc-identity-meta">
                        <strong>{providerLabel}</strong>
                        <span className="cc-muted cc-identity-email">{id.email ?? (ko ? "비공개 이메일" : "Private email")}</span>
                      </div>
                      <Button
                        emphasis="quiet"
                        tone="danger"
                        size="compact"
                        shape="pill"
                        disabled={overview.identities.length <= 1 || !overview.has_recent_auth}
                        onClick={async () => {
                          try {
                            await api.unlinkIdentity(id.id);
                            showToast(ko ? "계정 연결을 해제했어요." : "Provider disconnected.");
                            await loadAll();
                          } catch {
                            showToast(ko ? "마지막 로그인 수단은 해제할 수 없습니다." : "Cannot unlink your last remaining sign-in method.");
                          }
                        }}
                      >
                        {ko ? "연결 해제" : "Disconnect"}
                      </Button>
                    </li>
                  );
                })}
              </ul>

              <div className="cc-row">
                {(["linkedin", "github", "google"] as const)
                  .filter(p => !linkedProviders.has(p))
                  .map(provider => {
                    const providerLabel =
                      provider === "linkedin" ? "LinkedIn" : provider === "github" ? "GitHub" : "Google";
                    return (
                      <a
                        key={provider}
                        className="cc-oauth-btn"
                        style={{ width: "auto", minHeight: 36, padding: "0 14px", fontSize: 13 }}
                        href={`/oauth/${provider}/start?flow=link&return_to=${encodeURIComponent("/me/settings")}`}
                      >
                        {ko ? `+ ${providerLabel} 연결` : `+ Link ${providerLabel}`}
                      </a>
                    );
                  })}
              </div>
            </section>

            {/* 3. Connected AI Agents (OAuth 2.1 Grants) */}
            <section className="cc-card cc-stack-md">
              <h2 className="cc-h2">{ko ? "연결된 AI 에이전트 (MCP OAuth 2.1)" : "Connected AI agents (MCP OAuth 2.1)"}</h2>
              <CopyPromptBox
                prompt={buildAuthorConnectPrompt(locale)}
                buttonLabel={ko ? "에이전트 연결 1줄 프롬프트 복사" : "Copy 1-line author connect prompt"}
                copiedLabel={ko ? "복사했어요" : "Copied"}
                showManualFallback={false}
                tone="neutral"
                emphasis="soft"
              />
              {overview.grants.length === 0 ? (
                <p className="cc-muted">{ko ? "연결된 OAuth 에이전트가 없습니다." : "No connected OAuth agents yet."}</p>
              ) : (
                <ul className="cc-bean-list">
                  {overview.grants.map(g => (
                    <li key={g.id} className="cc-surface cc-row-between" style={{ padding: "12px 14px" }}>
                      <div className="cc-stack-sm" style={{ gap: 2 }}>
                        <strong>{g.client_name}</strong>
                        <span className="cc-mono cc-muted">{g.scopes.join(" · ")}</span>
                      </div>
                      <Button
                        emphasis="quiet"
                        tone="danger"
                        size="compact"
                        shape="pill"
                        onClick={async () => {
                          await api.revokeGrant(g.id);
                          showToast(ko ? "에이전트 권한을 즉시 회수했어요." : "Agent grant revoked.");
                          await loadAll();
                        }}
                      >
                        {ko ? "권한 회수" : "Revoke"}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* 4. Personal Access Tokens (Fallback) */}
            <section className="cc-card cc-stack-md">
              <h2 className="cc-h2">{ko ? "보조 액세스 토큰 (PAT · Headless CLI용)" : "Personal Access Tokens (headless fallback)"}</h2>
              <div className="cc-row" style={{ alignItems: "end" }}>
                <div style={{ flex: "1 1 200px" }}>
                  <TextField
                    label={ko ? "토큰 이름" : "Token label"}
                    placeholder={ko ? "예: MacBook CLI" : "e.g., Headless CLI"}
                    value={patName}
                    onChange={e => setPatName(e.target.value)}
                    maxLength={80}
                  />
                </div>
                <div style={{ flex: "0 0 130px" }}>
                  <label htmlFor="pat-exp" className="cc-muted" style={{ display: "block", marginBottom: 6 }}>{ko ? "만료" : "Expiry"}</label>
                  <select id="pat-exp" className="cc-select-native" value={patExpiry} onChange={e => setPatExpiry(e.target.value)}>
                    <option value="30">30d</option>
                    <option value="90">90d</option>
                    <option value="365">365d</option>
                    <option value="0">{ko ? "무기한" : "Never"}</option>
                  </select>
                </div>
                <Button tone="brand" emphasis="filled" shape="pill" pending={creatingPat} onClick={handleCreatePat}>
                  {ko ? "토큰 발급" : "Generate"}
                </Button>
              </div>

              {freshPat && (
                <div className="cc-decision-box">
                  <strong style={{ fontSize: 13 }}>{ko ? "지금 한 번만 표시됩니다 (환경변수 COFFEE_CHAT_AUTHOR_TOKEN에 저장)" : "Shown once only (store in COFFEE_CHAT_AUTHOR_TOKEN)"}</strong>
                  <pre className="cc-prompt-code">{freshPat}</pre>
                  <div className="cc-row">
                    <Button
                      tone="brand"
                      size="compact"
                      shape="pill"
                      onClick={() => {
                        navigator.clipboard.writeText(freshPat).catch(() => {});
                        showToast(ko ? "토큰을 복사했어요." : "PAT copied.");
                      }}
                    >
                      {ko ? "복사" : "Copy"}
                    </Button>
                    <Button emphasis="quiet" size="compact" shape="pill" onClick={() => setFreshPat(null)}>
                      {ko ? "닫기" : "Dismiss"}
                    </Button>
                  </div>
                </div>
              )}

              {overview.pats.length > 0 && (
                <ul className="cc-bean-list">
                  {overview.pats.map(p => (
                    <li key={p.id} className="cc-surface cc-row-between" style={{ padding: "10px 14px" }}>
                      <div>
                        <strong>{p.name}</strong>{" "}
                        <span className="cc-mono cc-muted">{p.token_prefix}…</span>
                      </div>
                      <Button
                        emphasis="quiet"
                        tone="danger"
                        size="compact"
                        shape="pill"
                        onClick={async () => {
                          await api.revokePat(p.id);
                          showToast(ko ? "토큰을 폐기했어요." : "Token revoked.");
                          await loadAll();
                        }}
                      >
                        {ko ? "폐기" : "Revoke"}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* 5. Sessions & Audit Log */}
            <section className="cc-card cc-stack-md">
              <div className="cc-row-between">
                <h2 className="cc-h2">{ko ? "활성 웹 세션 & 보안 활동 로그" : "Active sessions & security log"}</h2>
                <Button
                  emphasis="soft"
                  size="compact"
                  shape="pill"
                  onClick={async () => {
                    await api.logoutAll();
                    navigate("/");
                  }}
                >
                  {ko ? "모든 기기 로그아웃" : "Sign out all devices"}
                </Button>
              </div>
              <ul className="cc-bean-list">
                {overview.sessions.map(s => (
                  <li key={s.id} className="cc-surface cc-row-between" style={{ padding: "10px 14px" }}>
                    <div className="cc-row">
                      <span>{s.user_agent_class}</span>
                      {s.id === overview.current_session_id && <Badge tone="success">{ko ? "현재 세션" : "Current"}</Badge>}
                    </div>
                    {s.id !== overview.current_session_id && (
                      <Button
                        emphasis="quiet"
                        tone="danger"
                        size="compact"
                        shape="pill"
                        onClick={async () => { await api.revokeSession(s.id); await loadAll(); }}
                      >
                        {ko ? "종료" : "Revoke"}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>

              <details className="cc-disclosure">
                <summary>{ko ? `보안 감사 이력 보기 (${overview.audit_events.length}건 · 본문/토큰 미기록)` : `Security audit trail (${overview.audit_events.length} events · zero content/tokens)`}</summary>
                <ul className="cc-bean-list" style={{ marginTop: 10 }}>
                  {overview.audit_events.slice(0, 20).map(ev => (
                    <li key={ev.id} className="cc-row-between" style={{ fontSize: 12 }}>
                      <span className="cc-mono">{ev.event_type}</span>
                      <span className="cc-muted">{new Date(ev.created_at).toLocaleString()}</span>
                    </li>
                  ))}
                </ul>
              </details>
            </section>

            {/* 6. Data Portability & Danger Zone */}
            <section className="cc-danger-box">
              <h2 className="cc-h2">{ko ? "데이터 내보내기 및 계정 삭제" : "Data portability & danger zone"}</h2>
              <div className="cc-row-between">
                <span className="cc-muted">{ko ? "모든 Bean, 리비전 이력, Brew 메타데이터를 JSON으로 내려받을 수 있습니다." : "Download all Beans, revision history, and Brew metadata as JSON."}</span>
                <Button emphasis="soft" size="compact" shape="pill" onClick={handleExport}>
                  {ko ? "JSON 내보내기" : "Export JSON"}
                </Button>
              </div>

              <div className="cc-stack-sm" style={{ borderTop: "1px solid var(--yg-border-subtle)", paddingTop: 12 }}>
                <p className="cc-muted" style={{ margin: 0 }}>
                  {ko
                    ? "계정을 삭제하면 모든 Bean, 리비전, Brew 링크, OAuth 권한, PAT, 세션이 즉시 영구 삭제됩니다. 계속하려면 DELETE를 입력하세요."
                    : "Deleting your account permanently erases all Beans, revisions, Brew links, OAuth grants, PATs, and sessions. Type DELETE to confirm."}
                </p>
                <div className="cc-row">
                  <div style={{ width: 200 }}>
                    <TextField
                      label="DELETE"
                      hiddenLabel
                      placeholder="DELETE"
                      value={deleteConfirm}
                      onChange={e => setDeleteConfirm(e.target.value)}
                    />
                  </div>
                  <Button
                    tone="danger"
                    emphasis="filled"
                    shape="pill"
                    disabled={deleteConfirm !== "DELETE" || !overview.has_recent_auth}
                    pending={deletingAcct}
                    onClick={handleDeleteAccount}
                  >
                    {ko ? "계정 영구 삭제" : "Delete account permanently"}
                  </Button>
                </div>
              </div>
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
