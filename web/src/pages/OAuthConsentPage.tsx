import { useState } from "react";
import { Badge } from "@openboa/yogurt/badge";
import { Button } from "@openboa/yogurt/button";
import { Notice } from "@openboa/yogurt/notice";
import { AppShell } from "../components/AppShell";
import { api } from "../lib/api";
import { useApp } from "../lib/i18n";

export function OAuthConsentPage() {
  const { locale } = useApp();
  const ko = locale === "ko";
  const params = new URLSearchParams(window.location.search);
  const clientId = params.get("client_id") ?? "";
  const clientName = params.get("client_name") ?? "MCP Client";
  const redirectUri = params.get("redirect_uri") ?? "";
  const codeChallenge = params.get("code_challenge") ?? "";
  const state = params.get("state") ?? undefined;
  const scope = params.get("scope") ?? "beans:read beans:write brews:manage";
  const resource = params.get("resource") ?? undefined;
  const allowedScopes = new Set(["beans:read", "beans:write", "brews:manage"]);
  const rawScopes = scope.split(/\s+/).filter(Boolean);
  const invalidScopes = rawScopes.filter(s => !allowedScopes.has(s));
  const scopes = rawScopes;

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  let redirectHost = redirectUri;
  try {
    redirectHost = new URL(redirectUri).origin;
  } catch {
    redirectHost = redirectUri;
  }

  const scopeDesc: Record<string, string> = ko
    ? {
        "beans:read": "승인된 Bean 목록과 본문·리비전 조회",
        "beans:write": "명시적 승인 후 Bean 저장·수정·보관·삭제",
        "brews:manage": "Brew 초대 링크 발급·상태 확인·중지·삭제",
      }
    : {
        "beans:read": "Read your approved Beans and revision history",
        "beans:write": "Save, edit, archive, or delete Beans after your approval",
        "brews:manage": "Create, list, pause, reactivate, or delete your Brew links",
      };

  async function decide(approve: boolean) {
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.submitOAuthConsent({
        approve,
        client_id: clientId,
        redirect_uri: redirectUri,
        code_challenge: codeChallenge,
        state,
        scope,
        resource,
      });
      window.location.assign(res.redirect_url);
    } catch {
      setError(ko ? "권한 승인 처리 중 오류가 발생했습니다. 로그인 상태를 확인해 주세요." : "Could not process authorization. Check your sign-in state.");
      setSubmitting(false);
    }
  }

  return (
    <AppShell authenticated>
      <div className="cc-container narrow cc-stack-lg">
        <div className="cc-card cc-stack-md">
          <div className="cc-row-between">
            <Badge tone="brand">OAuth 2.1 · MCP</Badge>
            <span className="cc-mono cc-muted">{redirectHost}</span>
          </div>

          <h1 className="cc-h1">
            {ko ? `${clientName} 연결을 허용할까요?` : `Authorize ${clientName}?`}
          </h1>
          <p className="cc-muted">
            {ko
              ? "이 AI 에이전트가 내 Coffee Chat 작성자 MCP(/mcp/author)에 아래 권한으로 접근하려고 합니다. 설정에서 언제든 연결을 해제할 수 있습니다."
              : "This AI agent is requesting access to your Coffee Chat author MCP endpoint (/mcp/author). You can revoke it anytime in Settings."}
          </p>

          {invalidScopes.length > 0 && (
            <Notice tone="danger" title={ko ? "지원하지 않는 권한 요청" : "Unsupported scope requested"}>
              {ko
                ? `알 수 없는 권한(${invalidScopes.join(", ")})이 포함되어 있어 승인할 수 없습니다.`
                : `This request includes unsupported scope(s): ${invalidScopes.join(", ")}.`}
            </Notice>
          )}
          {error && <Notice tone="danger" title={ko ? "승인 오류" : "Authorization error"}>{error}</Notice>}

          <ul className="cc-bean-list">
            {scopes.map(s => (
              <li key={s} className="cc-surface" style={{ padding: "10px 14px" }}>
                <strong className="cc-mono">{s}</strong>
                <p className="cc-muted" style={{ margin: "4px 0 0" }}>{scopeDesc[s] ?? s}</p>
              </li>
            ))}
          </ul>

          <div className="cc-row-between">
            <Button emphasis="quiet" shape="pill" disabled={submitting} onClick={() => decide(false)}>
              {ko ? "거절" : "Deny"}
            </Button>
            <Button
              tone="brand"
              emphasis="filled"
              shape="pill"
              size="touch"
              disabled={invalidScopes.length > 0 || scopes.length === 0}
              pending={submitting}
              onClick={() => decide(true)}
            >
              {ko ? "연결 허용" : "Approve access"}
            </Button>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
