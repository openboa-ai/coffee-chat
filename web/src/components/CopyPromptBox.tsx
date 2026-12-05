import { useState } from "react";
import { Button } from "@openboa/yogurt/button";
import { useApp } from "../lib/i18n";
import { getManualCliSnippet, getManualMcpJsonSnippet } from "../lib/prompts";

interface CopyPromptBoxProps {
  prompt: string;
  buttonLabel: string;
  copiedLabel: string;
  hint?: string;
  showManualFallback?: boolean;
  tone?: "brand" | "neutral";
  emphasis?: "filled" | "soft";
}

export function CopyPromptBox({
  prompt,
  buttonLabel,
  copiedLabel,
  hint,
  showManualFallback = true,
  tone = "brand",
  emphasis = "filled",
}: CopyPromptBoxProps) {
  const { locale, showToast } = useApp();
  const ko = locale === "ko";
  const [copied, setCopied] = useState(false);
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const origin = typeof window !== "undefined" ? window.location.origin : "https://coffee-chat.openboa.workers.dev";

  async function handleCopy(text: string, feedback: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      showToast(feedback);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      setFallbackOpen(true);
      showToast(ko ? "아래 문구를 직접 복사해 주세요." : "Clipboard blocked. Copy the selected text below.");
    }
  }

  return (
    <div className="cc-prompt-box">
      <pre className="cc-prompt-code">{prompt}</pre>
      <div className="cc-row-between">
        <Button
          tone={tone}
          emphasis={emphasis}
          shape="pill"
          size="touch"
          onClick={() => handleCopy(prompt, copiedLabel)}
        >
          {copied ? copiedLabel : buttonLabel}
        </Button>
        {hint && <span className="cc-muted">{hint}</span>}
      </div>

      {fallbackOpen && (
        <textarea
          className="cc-input-native cc-mono"
          rows={3}
          readOnly
          value={prompt}
          onFocus={e => e.currentTarget.select()}
          aria-label={ko ? "복사용 프롬프트" : "Prompt to copy"}
        />
      )}

      {showManualFallback && (
        <details className="cc-disclosure">
          <summary>
            {ko ? "에이전트가 웹에 접속할 수 없나요? 수동 설치 명령 보기" : "Agent offline or restricted? Show manual setup"}
          </summary>
          <div className="cc-stack-sm" style={{ marginTop: 10 }}>
            <pre className="cc-prompt-code">{getManualCliSnippet(origin)}</pre>
            <div className="cc-row">
              <Button
                emphasis="soft"
                size="compact"
                shape="pill"
                onClick={() => handleCopy(getManualCliSnippet(origin), ko ? "CLI 명령을 복사했어요." : "CLI commands copied.")}
              >
                {ko ? "Codex CLI 명령 복사" : "Copy Codex CLI commands"}
              </Button>
              <Button
                emphasis="soft"
                size="compact"
                shape="pill"
                onClick={() => handleCopy(getManualMcpJsonSnippet(origin), ko ? "MCP JSON을 복사했어요." : "MCP JSON copied.")}
              >
                {ko ? "표준 MCP JSON 복사" : "Copy standard MCP JSON"}
              </Button>
            </div>
          </div>
        </details>
      )}
    </div>
  );
}
