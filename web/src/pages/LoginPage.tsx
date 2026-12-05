import { useEffect, useState } from "react";
import { Notice } from "@openboa/yogurt/notice";
import { AppShell } from "../components/AppShell";
import { api } from "../lib/api";
import { useApp } from "../lib/i18n";

export function LoginPage() {
  const { locale, navigate } = useApp();
  const ko = locale === "ko";
  const params = new URLSearchParams(window.location.search);
  const returnTo = params.get("return_to") ?? "/me";
  const error = params.get("error");
  const hint = params.get("hint");
  const [providers, setProviders] = useState<Array<"linkedin" | "github" | "google">>(["linkedin", "github", "google"]);

  useEffect(() => {
    api.getMe().then(() => navigate(returnTo.startsWith("/") ? returnTo : "/me")).catch(() => {});
    api.getProviders()
      .then(res => { if (res.providers.length > 0) setProviders(res.providers); })
      .catch(() => {});
  }, []);

  const errorMessage = (() => {
    if (!error) return null;
    if (error === "account_exists") {
      return ko
        ? `이 이메일로 이미 가입된 계정이 있습니다${hint ? ` (${hint})` : ""}. 보안을 위해 다른 소셜 계정과 자동 병합하지 않습니다. 기존 로그인 수단으로 먼저 로그인한 뒤 설정 → 연결된 계정에서 추가해 주세요.`
        : `An account with this email already exists${hint ? ` (${hint})` : ""}. For security, accounts are never merged automatically across providers. Sign in with your original provider first, then link additional providers in Settings.`;
    }
    if (error === "invalid_oauth_state") {
      return ko ? "로그인 세션이 만료되었거나 상태 검증에 실패했습니다. 다시 시도해 주세요." : "Sign-in state expired or failed verification. Please try again.";
    }
    if (error === "provider_unavailable") {
      return ko ? "선택한 OAuth 제공자가 이 환경에 아직 설정되지 않았습니다." : "This OAuth provider is not configured in this environment yet.";
    }
    return ko ? "로그인을 완료하지 못했습니다. 다시 시도해 주세요." : "Could not complete sign-in. Please try again.";
  })();

  const buildStartHref = (provider: "linkedin" | "github" | "google") =>
    `/oauth/${provider}/start?flow=login&return_to=${encodeURIComponent(returnTo)}`;

  return (
    <AppShell>
      <div className="cc-container narrow cc-stack-lg">
        <div className="cc-card cc-stack-md">
          <div className="cc-stack-sm" style={{ textAlign: "center" }}>
            <img src="/coffee.svg" alt="" width={36} height={36} style={{ margin: "0 auto" }} />
            <h1 className="cc-h1">{ko ? "작성자 로그인" : "Sign in to Coffee Chat"}</h1>
            <p className="cc-muted">
              {ko
                ? "승인한 경험(Bean)과 Brew 초대, 연결된 AI 에이전트를 안전하게 관리하세요."
                : "Manage your approved Beans, Brew invitations, and connected AI agents."}
            </p>
          </div>

          {errorMessage && (
            <Notice tone="warning" title={ko ? "로그인 안내" : "Sign-in notice"}>
              {errorMessage}
            </Notice>
          )}

          <div className="cc-stack-sm">
            {providers.includes("linkedin") && (
              <a className="cc-oauth-btn" href={buildStartHref("linkedin")}>
                <span>{ko ? "LinkedIn으로 계속하기" : "Continue with LinkedIn"}</span>
              </a>
            )}
            {providers.includes("github") && (
              <a className="cc-oauth-btn" href={buildStartHref("github")}>
                <span>{ko ? "GitHub으로 계속하기" : "Continue with GitHub"}</span>
              </a>
            )}
            {providers.includes("google") && (
              <a className="cc-oauth-btn" href={buildStartHref("google")}>
                <span>{ko ? "Google로 계속하기" : "Continue with Google"}</span>
              </a>
            )}
          </div>

          <p className="cc-muted" style={{ fontSize: 12, textAlign: "center", margin: 0 }}>
            {ko
              ? "소셜 로그인은 인증에만 사용됩니다. LinkedIn 프로필이나 원시 데이터를 자동으로 Bean에 가져오지 않으며, 게스트 초대는 로그인 없이 열 수 있습니다."
              : "Social login is used strictly for authentication. Raw profiles are never auto-imported into Beans, and guests never need an account."}
          </p>
        </div>
      </div>
    </AppShell>
  );
}
