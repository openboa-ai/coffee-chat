import type { ReactNode } from "react";
import { Button } from "@openboa/yogurt/button";
import { Toast } from "@openboa/yogurt/toast";
import { Yogurt } from "@openboa/yogurt/yogurt";
import { useApp } from "../lib/i18n";

interface AppShellProps {
  children: ReactNode;
  wide?: boolean;
  authenticated?: boolean;
  displayName?: string;
  onLogout?: () => void;
}

export function AppShell({ children, wide, authenticated, displayName, onLogout }: AppShellProps) {
  const { locale, setLocale, appearance, toggleAppearance, navigate, toast, dismissToast } = useApp();
  const ko = locale === "ko";

  return (
    <Yogurt appearance={appearance} material="neutral" className="cc-shell">
      <header className="cc-header">
        <div className={`cc-header-inner${wide ? " wide" : ""}`}>
          <a
            href="/"
            className="cc-brand"
            onClick={e => {
              e.preventDefault();
              navigate("/");
            }}
          >
            <img src="/coffee.svg" alt="" width={24} height={24} />
            <span>Coffee Chat</span>
          </a>

          <nav className="cc-nav" aria-label={ko ? "기본 탐색" : "Primary navigation"}>
            {authenticated ? (
              <>
                <Button emphasis="quiet" size="compact" shape="pill" onClick={() => navigate("/me")}>
                  {displayName && <span className="cc-hide-mobile">{displayName} · </span>}
                  {ko ? "내 페이지" : "My Page"}
                </Button>
                <Button emphasis="quiet" size="compact" shape="pill" onClick={() => navigate("/me/settings")}>
                  {ko ? "설정" : "Settings"}
                </Button>
                {onLogout && (
                  <Button emphasis="quiet" size="compact" shape="pill" onClick={onLogout}>
                    {ko ? "로그아웃" : "Sign out"}
                  </Button>
                )}
              </>
            ) : (
              <>
                <Button emphasis="quiet" size="compact" shape="pill" onClick={() => navigate("/me")}>
                  {ko ? "내 페이지" : "My Page"}
                </Button>
                <Button emphasis="soft" size="compact" shape="pill" onClick={() => navigate("/login")}>
                  {ko ? "로그인" : "Sign in"}
                </Button>
              </>
            )}

            <Button
              emphasis="quiet"
              size="compact"
              shape="pill"
              aria-label={ko ? "화면 테마 전환" : "Toggle color appearance"}
              onClick={toggleAppearance}
            >
              {appearance === "light" ? (ko ? "다크" : "Dark") : (ko ? "라이트" : "Light")}
            </Button>
            <Button
              emphasis="quiet"
              size="compact"
              shape="pill"
              onClick={() => setLocale(ko ? "en" : "ko")}
            >
              {ko ? "EN" : "한국어"}
            </Button>
          </nav>
        </div>
      </header>

      <main className="cc-main">{children}</main>

      <footer className="cc-footer">
        <span>OpenBoa · Coffee Chat — ground for good taste · </span>
        <a href="https://github.com/openboa-ai/coffee-chat" target="_blank" rel="noreferrer">GitHub</a>
        {" · "}
        <a href="/start.md" target="_blank" rel="noreferrer">START.md</a>
      </footer>

      {toast && (
        <div className="cc-toast-host" role="status" aria-live="polite">
          <Toast message={toast} onDismiss={dismissToast} />
        </div>
      )}
    </Yogurt>
  );
}
