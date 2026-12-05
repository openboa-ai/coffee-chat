import { useEffect, useState } from "react";
import { Button } from "@openboa/yogurt/button";
import { Checkbox } from "@openboa/yogurt/checkbox";
import { Notice } from "@openboa/yogurt/notice";
import { TextField } from "@openboa/yogurt/text-field";
import { AppShell } from "../components/AppShell";
import { CopyPromptBox } from "../components/CopyPromptBox";
import { api } from "../lib/api";
import { useApp } from "../lib/i18n";
import { buildAuthorConnectPrompt } from "../lib/prompts";

export function OnboardingPage() {
  const { locale, navigate, showToast } = useApp();
  const ko = locale === "ko";
  const returnTo = new URLSearchParams(window.location.search).get("return_to") ?? "/me";

  const [step, setStep] = useState<1 | 2>(1);
  const [displayName, setDisplayName] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getMe()
      .then(res => {
        setDisplayName(res.author.display_name);
        setLinkedinUrl(res.author.linkedin_url ?? "");
      })
      .catch(() => navigate("/login"));
  }, []);

  async function handleCompleteProfile() {
    setError(null);
    setSaving(true);
    try {
      await api.updateMe({
        display_name: displayName.trim(),
        linkedin_url: linkedinUrl.trim() || null,
        locale,
        onboarding_completed: true,
      });
      showToast(ko ? "프로필 설정을 완료했어요." : "Author profile saved.");
      setStep(2);
    } catch {
      setError(ko ? "이름이나 LinkedIn URL 형식을 확인해 주세요 (https://www.linkedin.com/in/...)." : "Check your display name or LinkedIn URL (https://www.linkedin.com/in/...).");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell authenticated displayName={displayName}>
      <div className="cc-container medium cc-stack-lg">
        <div className="cc-card cc-stack-md">
          <span className="cc-mono cc-muted">
            {ko ? `온보딩 ${step} / 2` : `Onboarding ${step} of 2`}
          </span>

          {step === 1 ? (
            <>
              <h1 className="cc-h1">{ko ? "게스트에게 보일 이름을 확인해 주세요" : "Confirm your public display name"}</h1>
              <p className="cc-muted">
                {ko
                  ? "초대받은 게스트가 Brew를 열 때 이 이름으로 소개됩니다. 언제든 설정에서 바꿀 수 있어요."
                  : "Guests see this name when they open your Brew invitation. You can change it anytime in Settings."}
              </p>

              {error && <Notice tone="danger" title={ko ? "입력 확인" : "Check inputs"}>{error}</Notice>}

              <TextField
                label={ko ? "공개 이름 (Display name)" : "Public display name"}
                value={displayName}
                onChange={e => setDisplayName(e.target.value)}
                maxLength={80}
                required
              />

              <TextField
                label={ko ? "LinkedIn 프로필 URL (선택 · 참조 전용)" : "LinkedIn profile URL (optional, reference only)"}
                placeholder="https://www.linkedin.com/in/your-handle"
                value={linkedinUrl}
                onChange={e => setLinkedinUrl(e.target.value)}
              />

              <div className="cc-surface cc-stack-sm">
                <strong className="cc-h3">{ko ? "공유 원칙 확인" : "Plain-language sharing contract"}</strong>
                <ul className="cc-muted" style={{ margin: 0, paddingLeft: 18 }}>
                  <li>{ko ? "내가 직접 확인하고 승인한 Bean만 저장되고 공유됩니다." : "Only Beans whose exact wording you explicitly approve are stored and shared."}</li>
                  <li>{ko ? "활성 Brew 링크를 가진 사람(전달 포함)은 공유 중인 모든 Bean 전문을 읽고 보관할 수 있습니다." : "Anyone holding an active Brew link (including forwarded links) can read and keep all shared Beans."}</li>
                  <li>{ko ? "링크를 닫거나 삭제하면 향후 열람이 즉시 차단되지만 이미 전달된 텍스트는 회수할 수 없습니다." : "Closing or deleting a link immediately blocks future reads, though text already received cannot be recalled."}</li>
                </ul>
                <Checkbox
                  label={ko ? "위 공유 원칙을 이해하고 동의합니다." : "I understand and agree to these sharing rules."}
                  checked={agreed}
                  onCheckedChange={v => setAgreed(v === true)}
                />
              </div>

              <div className="cc-row-between">
                <span />
                <Button
                  tone="brand"
                  emphasis="filled"
                  shape="pill"
                  size="touch"
                  pending={saving}
                  disabled={!displayName.trim() || !agreed}
                  onClick={handleCompleteProfile}
                >
                  {ko ? "다음: 내 에이전트 연결" : "Next: Connect my agent"}
                </Button>
              </div>
            </>
          ) : (
            <>
              <h1 className="cc-h1">{ko ? "이제 AI 에이전트를 연결해 보세요" : "Connect your AI agent (OAuth 2.1)"}</h1>
              <p className="cc-muted">
                {ko
                  ? "아래 1줄을 Codex, Claude Code, Cursor에 붙여넣으면 브라우저 OAuth 로그인으로 작성자 권한이 안전하게 연결됩니다. 웹 My Page에서 바로 시작할 수도 있어요."
                  : "Paste this 1-line prompt into Codex, Claude Code, or Cursor to authorize via OAuth 2.1—or jump straight into My Page."}
              </p>

              <CopyPromptBox
                prompt={buildAuthorConnectPrompt(locale)}
                buttonLabel={ko ? "작성자 연결 1줄 프롬프트 복사" : "Copy 1-line author connect prompt"}
                copiedLabel={ko ? "복사했어요 · 에이전트에 붙여넣기" : "Copied · Paste into your agent"}
              />

              <div className="cc-row-between">
                <span />
                <Button
                  tone="brand"
                  emphasis="filled"
                  shape="pill"
                  size="touch"
                  onClick={() => navigate(returnTo.startsWith("/") ? returnTo : "/me")}
                >
                  {ko ? "My Page로 이동" : "Go to My Page"}
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </AppShell>
  );
}
