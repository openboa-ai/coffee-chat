import { useEffect, useState } from "react";
import { Badge } from "@openboa/yogurt/badge";
import { Button } from "@openboa/yogurt/button";
import { Notice } from "@openboa/yogurt/notice";
import { AppShell } from "../components/AppShell";
import { CopyPromptBox } from "../components/CopyPromptBox";
import { api } from "../lib/api";
import { useApp } from "../lib/i18n";
import { GUEST_TOKEN_REGEX, buildGuestInvitePrompt } from "../lib/prompts";

type ClientTab = "codex" | "claude" | "cursor" | "other";

export function BrewInvitePage() {
  const { locale, navigate } = useApp();
  const ko = locale === "ko";
  const [token, setToken] = useState(() => window.location.hash.slice(1));
  const [status, setStatus] = useState<{
    loading: boolean;
    state: "active" | "inactive" | "expired" | "unavailable" | "invalid" | "error";
    display_name?: string;
    note_for_guest?: string | null;
  }>({ loading: true, state: "invalid" });
  const [clientTab, setClientTab] = useState<ClientTab>("codex");

  useEffect(() => {
    const onHash = () => setToken(window.location.hash.slice(1));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (!GUEST_TOKEN_REGEX.test(token)) {
      setStatus({ loading: false, state: "invalid" });
      return;
    }
    let active = true;
    setStatus(prev => ({ ...prev, loading: true }));
    api.checkBrewStatus(token)
      .then(res => {
        if (active) {
          setStatus({
            loading: false,
            state: res.state,
            display_name: res.display_name,
            note_for_guest: res.note_for_guest,
          });
        }
      })
      .catch(() => {
        if (active) setStatus({ loading: false, state: "error" });
      });
    return () => { active = false; };
  }, [token]);

  const inviteUrl = `${window.location.origin}/brew/#${token}`;
  const prompt = buildGuestInvitePrompt(locale, inviteUrl);

  const clientHints: Record<ClientTab, string> = ko
    ? {
        codex: "Codex Desktop 또는 CLI 채팅창에 그대로 붙여넣으세요. 플러그인이 없으면 설치를 안내합니다.",
        claude: "Claude Code 대화창에 붙여넣으면 START.md 안내에 따라 coffee_chat_guest MCP를 연결합니다.",
        cursor: "Cursor Agent 채팅창에 붙여넣으면 START.md를 읽고 Brew 대화를 시작합니다.",
        other: "MCP를 지원하는 어떤 AI 에이전트에도 그대로 붙여넣을 수 있습니다.",
      }
    : {
        codex: "Paste directly into Codex Desktop or CLI. If Coffee Chat isn't installed yet, Codex will ask before installing.",
        claude: "Paste into Claude Code; it reads START.md and connects the public coffee_chat_guest MCP endpoint.",
        cursor: "Paste into Cursor Agent to connect coffee_chat_guest and start your Brew.",
        other: "Works with any AI agent that supports Streamable HTTP MCP servers.",
      };

  return (
    <AppShell>
      <div className="cc-container medium cc-stack-lg">
        <div className="cc-card cc-stack-md">
          <div className="cc-row-between">
            <div className="cc-row">
              <img src="/coffee.svg" alt="" width={28} height={28} />
              <span className="cc-kicker" style={{ margin: 0 }}>Coffee Chat · Brew</span>
            </div>
            {!status.loading && (
              <Badge tone={status.state === "active" ? "success" : status.state === "error" ? "warning" : "neutral"}>
                {status.state === "active"
                  ? (ko ? "초대 활성" : "Active")
                  : status.state === "expired"
                    ? (ko ? "만료됨" : "Expired")
                    : status.state === "inactive"
                      ? (ko ? "닫힌 초대" : "Closed")
                      : (ko ? "유효하지 않음" : "Unavailable")}
              </Badge>
            )}
          </div>

          {status.loading ? (
            <p className="cc-muted">{ko ? "초대 상태를 확인하고 있어요…" : "Checking invitation status…"}</p>
          ) : status.state === "active" ? (
            <>
              <div className="cc-stack-sm">
                <h1 className="cc-h1">
                  {ko
                    ? `${status.display_name} 님이 커피챗에 초대했어요`
                    : `${status.display_name} invited you to a Coffee Chat`}
                </h1>
                {status.note_for_guest && (
                  <blockquote className="cc-bean-quote" style={{ margin: "6px 0 0" }}>
                    {status.note_for_guest}
                  </blockquote>
                )}
                <p className="cc-muted">
                  {ko
                    ? "로그인이나 키가 필요 없어요. 아래 2줄 초대를 복사해 내 AI 에이전트에 붙여넣으면 바로 대화가 시작됩니다."
                    : "No account or key needed. Copy the 2-line prompt below and paste it into your own AI agent."}
                </p>
              </div>

              <CopyPromptBox
                prompt={prompt}
                buttonLabel={ko ? "에이전트에 보낼 2줄 초대 복사" : "Copy 2-line invitation for my agent"}
                copiedLabel={ko ? "복사했어요 · 에이전트에 붙여넣기" : "Copied · Paste into your agent"}
                hint={ko ? "이 웹페이지는 Bean 본문을 불러오지 않습니다" : "Beans are never fetched in this browser page"}
              />

              <div className="cc-stack-sm">
                <div className="cc-row">
                  {(["codex", "claude", "cursor", "other"] as const).map(tab => (
                    <Button
                      key={tab}
                      emphasis={clientTab === tab ? "filled" : "quiet"}
                      size="compact"
                      shape="pill"
                      onClick={() => setClientTab(tab)}
                    >
                      {tab === "codex" ? "Codex" : tab === "claude" ? "Claude Code" : tab === "cursor" ? "Cursor" : (ko ? "기타 에이전트" : "Other")}
                    </Button>
                  ))}
                </div>
                <p className="cc-muted" style={{ margin: 0 }}>{clientHints[clientTab]}</p>
              </div>
            </>
          ) : status.state === "error" ? (
            <Notice tone="warning" title={ko ? "초대 상태를 확인할 수 없어요" : "Could not check invitation status"}>
              {ko
                ? "일시적인 연결 오류입니다. 그래도 아래 2줄 프롬프트를 복사해 에이전트에서 시도할 수 있습니다."
                : "Temporary connection error. You can still copy the 2-line prompt below and try inside your agent."}
            </Notice>
          ) : (
            <div className="cc-stack-md">
              <h1 className="cc-h1">
                {status.state === "expired"
                  ? (ko ? "만료된 커피챗 초대예요" : "This invitation has expired")
                  : status.state === "inactive"
                    ? (ko ? "작성자가 닫은 초대예요" : "This invitation is closed")
                    : (ko ? "초대 링크가 완전하지 않아요" : "This invitation link is incomplete")}
              </h1>
              <p className="cc-muted">
                {ko
                  ? "보낸 분께 새 Coffee Chat 초대 링크를 요청해 주세요."
                  : "Ask the sender for an active Coffee Chat invitation link."}
              </p>
              <div>
                <Button emphasis="soft" shape="pill" onClick={() => navigate("/")}>
                  {ko ? "Coffee Chat 홈으로" : "Back to Coffee Chat"}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
