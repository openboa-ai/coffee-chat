import { useState } from "react";
import { Badge } from "@openboa/yogurt/badge";
import { Button } from "@openboa/yogurt/button";
import { AppShell } from "../components/AppShell";
import { CopyPromptBox } from "../components/CopyPromptBox";
import { useApp } from "../lib/i18n";
import { buildConnectedKnowledgeBase } from "../lib/knowledge";
import { buildInstallPrompt } from "../lib/prompts";

const DEMO_BEANS_KO = [
  {
    id: "demo-1",
    title: "의견이 갈릴 때 사용자 반응을 먼저 확인한 이유",
    summary: "가입 화면 시안 논쟁 대신 사용자 5명 관찰로 팀 기준을 맞춘 경험",
    approved_text: "# 의견이 갈릴 때 사용자 반응을 먼저 확인한 이유\n\n가입 화면을 두고 팀 의견이 갈렸다. 나는 회의를 길게 끌지 말고 사용자 다섯 명에게 두 시안을 바로 보여 주자고 제안했다. 실제로 어디서 막히는지 팀이 함께 보고 결정하고 싶었기 때문이다. 어떤 시안을 최종 선택했는지는 별도 기록이 없다.",
    tags: ["제품결정", "사용자검증"],
    context_kind: "decision" as const,
    visibility: "shared" as const,
    revision: 1,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-04T00:00:00Z",
  },
  {
    id: "demo-2",
    title: "롤백 계획이 있었지만 금요일 배포를 미룬 이유",
    summary: "주말 온콜 대응 인력이 없어 월요일 출시를 택하고 내부 프리뷰만 먼저 연 결정",
    approved_text: "# 롤백 계획이 있었지만 금요일 배포를 미룬 이유\n\n금요일 저녁에는 고객 문의에 대응할 온콜 담당자가 없었다. 롤백 계획은 검증돼 있었지만, 실제 문제가 생겼을 때 바로 대응할 수 있는 월요일로 고객 배포를 미뤘다. 대신 내부 프리뷰는 예정대로 금요일에 열었다.",
    tags: ["배포", "신뢰성"],
    context_kind: "decision" as const,
    visibility: "shared" as const,
    revision: 2,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-03T00:00:00Z",
  },
  {
    id: "demo-3",
    title: "기능을 줄여 출시일을 맞춘 경험",
    summary: "가입 화면 핵심 흐름을 먼저 검증하고 편의 기능 2개를 다음 버전으로 넘긴 판단",
    approved_text: "# 기능을 줄여 출시일을 맞춘 경험\n\n일정이 촉박해졌을 때 나는 가입 화면 핵심 흐름부터 출시하자고 제안했다. 사용자 검증에서 막힌 지점을 고치는 게 우선이었고, 편의 기능 두 가지는 다음 버전으로 미뤄도 기존 사용자 흐름이 깨지지 않았기 때문이다.",
    tags: ["제품결정", "출시범위"],
    context_kind: "experience" as const,
    visibility: "shared" as const,
    revision: 1,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-02T00:00:00Z",
  },
  {
    id: "demo-4",
    title: "지표가 올랐는데 실험을 다시 한 이유",
    summary: "가입 수 증가와 동시에 첫날 이탈이 늘어나 핵심 기능 활성 비율을 추가 검증",
    approved_text: "# 지표가 올랐는데 실험을 다시 한 이유\n\n가입 화면 개편 후 가입 수는 늘었지만 첫날 이탈도 함께 늘었다. 가입 수만 보고 성공으로 결론 내리기 어려워, 첫날에 핵심 기능을 실제로 사용한 비율을 기준으로 실험을 다시 돌렸다.",
    tags: ["사용자검증", "지표"],
    context_kind: "decision" as const,
    visibility: "shared" as const,
    revision: 1,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  },
];

const DEMO_BEANS_EN = [
  {
    id: "demo-1",
    title: "Showing two onboarding drafts to five users instead of debating",
    summary: "Resolved a team deadlock by watching five users try both flows together",
    approved_text: "# Showing two onboarding drafts to five users instead of debating\n\nThe team split over two signup flows. I proposed pausing the debate and watching five users try both prototypes so we could decide from where people actually hesitated. Which option shipped later is not recorded here.",
    tags: ["product", "user-research"],
    context_kind: "decision" as const,
    visibility: "shared" as const,
    revision: 1,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-04T00:00:00Z",
  },
  {
    id: "demo-2",
    title: "Why I delayed the Friday rollout despite a rollback plan",
    summary: "Held external launch until Monday because support had no weekend on-call coverage",
    approved_text: "# Why I delayed the Friday rollout despite a rollback plan\n\nWe could ship Friday or wait until Monday. Even with a tested rollback plan, no one from support was on call over the weekend, so I asked to delay customer rollout to Monday while still shipping the internal preview Friday.",
    tags: ["rollout", "reliability"],
    context_kind: "decision" as const,
    visibility: "shared" as const,
    revision: 2,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-03T00:00:00Z",
  },
  {
    id: "demo-3",
    title: "Cutting two convenience features to protect launch date",
    summary: "Shipped the core signup fix first after user research showed where onboarding stalled",
    approved_text: "# Cutting two convenience features to protect launch date\n\nWhen the schedule tightened, I pushed to ship the signup bottleneck fix first and defer two convenience features. Removing them did not break existing workflows, whereas delaying the signup fix kept blocking new users.",
    tags: ["product", "scope"],
    context_kind: "experience" as const,
    visibility: "shared" as const,
    revision: 1,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-02T00:00:00Z",
  },
  {
    id: "demo-4",
    title: "Re-running an experiment even though signups went up",
    summary: "Day-one drop-off rose alongside signups, so we measured core feature activation",
    approved_text: "# Re-running an experiment even though signups went up\n\nSignups increased after the onboarding change, but day-one drop-off rose too. Rather than calling a win on top-of-funnel volume, I asked to rerun the check using day-one core-action completion.",
    tags: ["user-research", "metrics"],
    context_kind: "decision" as const,
    visibility: "shared" as const,
    revision: 1,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  },
];

export function LandingPage() {
  const { locale, navigate } = useApp();
  const ko = locale === "ko";
  const [activeBeat, setActiveBeat] = useState(0);
  const [replayTab, setReplayTab] = useState<"brew" | "roast">("brew");
  const demoBeans = buildConnectedKnowledgeBase(ko ? DEMO_BEANS_KO : DEMO_BEANS_EN);
  const [selectedDemoId, setSelectedDemoId] = useState<string>(demoBeans[0].id);
  const selectedDemo = demoBeans.find(b => b.id === selectedDemoId) ?? demoBeans[0];

  const beats = ko
    ? [
        { tag: "01 · 프로필의 빈칸", title: "결과만으로는 일하는 방식을 알기 어려워요", desc: "이력서와 프로필은 무엇을 해냈는지 보여 주지만, 갈림길에서 무엇을 우선했는지는 말하지 않습니다." },
        { tag: "02 · Bean", title: "실제로 겪은 결정부터 담아요", desc: "작성자가 직접 확인하고 승인한 경험과 판단 조건만 지식베이스(Bean)에 남깁니다." },
        { tag: "03 · Roast", title: "무엇이 결정을 기울였는지 정리해요", desc: "AI 에이전트나 My Page에서 상황·본인 역할·트레이드오프를 다듬고, 최종 문구를 승인한 뒤에만 저장합니다." },
        { tag: "04 · Brew", title: "초대 링크로 동료의 AI에게 물어요", desc: "작성자가 오프라인이어도 게스트는 자기 AI 에이전트에서 자유롭게 질문하고 후속 질문을 이어갑니다." },
        { tag: "05 · Grounded", title: "없는 사실은 지어내지 않아요", desc: "승인된 Bean을 근거로만 답하고, 기록되지 않은 결과나 동기는 솔직하게 비워 둡니다." },
        { tag: "06 · Taste & Fit", title: "직접 만나 묻고 싶은 질문이 생겨요", desc: "성격 라벨이나 점수 대신, 같이 일할 때 맞춰 볼 기준을 게스트 스스로 판단합니다." },
      ]
    : [
        { tag: "01 · Beyond profiles", title: "Outcomes hide how someone actually works", desc: "Resumes list shipped milestones, rarely what tipped a difficult call when two priorities collided." },
        { tag: "02 · Bean", title: "Start from real, approved decisions", desc: "Only experiences whose exact wording the author reviewed and approved enter their knowledge base." },
        { tag: "03 · Roast", title: "Distill what tipped the balance", desc: "Clarify context, personal role, and counterfactuals in your agent or My Page—saved strictly after explicit consent." },
        { tag: "04 · Brew", title: "Ask a peer's AI in your own agent", desc: "Send one live invitation. Guests ask and follow up in Codex, Claude Code, or Cursor with zero guest login." },
        { tag: "05 · Grounded", title: "No invented motives or scores", desc: "Answers trace directly to live approved Beans and clearly acknowledge anything the author never shared." },
        { tag: "06 · Taste & Fit", title: "Leave knowing what to discuss directly", desc: "No personality labels or fit scores—just clear priorities so each person forms their own view of fit." },
      ];

  return (
    <AppShell>
      <div className="cc-container cc-stack-xl">
        {/* Hero Section */}
        <section className="cc-hero">
          <div className="cc-stack-md">
            <p className="cc-kicker">ground for good taste</p>
            <h1 className="cc-display">
              {ko ? "그때 왜 그렇게 결정했어요?" : "What tipped your decision?"}
            </h1>
            <p className="cc-lead">
              {ko
                ? "프로필만으로는 알기 어려운 동료의 일하는 기준을, 동료가 직접 승인한 경험(Bean)을 바탕으로 내 AI 에이전트에서 물어보세요."
                : "Ask your AI agent how a peer prioritized a real work trade-off—grounded strictly in experiences they explicitly approved."}
            </p>
            <div className="cc-row">
              <Button tone="brand" emphasis="filled" shape="pill" size="touch" onClick={() => navigate("/login")}>
                {ko ? "작성자로 시작하기 (LinkedIn · GitHub · Google)" : "Start as an author (LinkedIn · GitHub · Google)"}
              </Button>
              <Button emphasis="soft" shape="pill" size="touch" onClick={() => {
                document.getElementById("install-section")?.scrollIntoView({ behavior: "smooth" });
              }}>
                {ko ? "에이전트 1줄 설치" : "1-line agent setup"}
              </Button>
            </div>
          </div>

          <div id="install-section" className="cc-stack-sm">
            <CopyPromptBox
              prompt={buildInstallPrompt(locale)}
              buttonLabel={ko ? "1줄 설치 프롬프트 복사" : "Copy 1-line setup prompt"}
              copiedLabel={ko ? "복사했어요 · 에이전트에 붙여넣기" : "Copied · Paste into your agent"}
              hint={ko ? "Codex · Claude Code · Cursor 호환" : "Works with Codex, Claude Code & Cursor"}
              emphasis="soft"
            />
          </div>
        </section>

        {/* 6-Beat Interactive Story */}
        <section className="cc-stack-md" aria-labelledby="how-heading">
          <div className="cc-row-between">
            <h2 id="how-heading" className="cc-h1">
              {ko ? "어떻게 작동하나요" : "How Coffee Chat works"}
            </h2>
            <span className="cc-muted">
              {ko ? "카드를 눌러 흐름을 살펴보세요" : "Select any step"}
            </span>
          </div>
          <div className="cc-story-beats">
            {beats.map((beat, idx) => (
              <button
                key={beat.tag}
                type="button"
                className="cc-beat-card"
                data-active={String(activeBeat === idx)}
                onClick={() => setActiveBeat(idx)}
              >
                <span className="cc-mono cc-muted">{beat.tag}</span>
                <strong className="cc-h3">{beat.title}</strong>
                <span className="cc-muted">{beat.desc}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Interactive Agent Replay */}
        <section className="cc-stack-md" aria-labelledby="replay-heading">
          <div className="cc-row-between">
            <div className="cc-stack-sm">
              <h2 id="replay-heading" className="cc-h1">
                {ko ? "에이전트 안에서의 실제 흐름" : "Inside your AI agent"}
              </h2>
              <p className="cc-muted">
                {ko
                  ? "복잡한 프롬프트 없이, Brew로 물어보고 Roast로 승인합니다."
                  : "Short prompts enter through START.md—Brew answers with evidence, Roast saves only after approval."}
              </p>
            </div>
            <div className="cc-row">
              <Button
                emphasis={replayTab === "brew" ? "filled" : "soft"}
                size="compact"
                shape="pill"
                onClick={() => setReplayTab("brew")}
              >
                Brew ({ko ? "게스트 대화" : "Guest Q&A"})
              </Button>
              <Button
                emphasis={replayTab === "roast" ? "filled" : "soft"}
                size="compact"
                shape="pill"
                onClick={() => setReplayTab("roast")}
              >
                Roast → Bean ({ko ? "승인 저장" : "Author consent"})
              </Button>
            </div>
          </div>

          <div className="cc-replay-window">
            <div className="cc-replay-bar">
              <strong>Codex · Claude Code · Cursor</strong>
              <Badge tone="neutral">{replayTab === "brew" ? "coffee_chat_guest" : "coffee_chat_owner (OAuth 2.1)"}</Badge>
            </div>
            {replayTab === "brew" ? (
              <ol className="cc-transcript">
                <li className="cc-turn">
                  <span className="cc-turn-speaker">{ko ? "게스트" : "Guest"}</span>
                  <div className="cc-turn-body">
                    <p>{ko ? "팀에서 의견이 갈리면 보통 어떻게 결정해요?" : "When your team disagrees on a UI direction, what tips your call?"}</p>
                    <span className="cc-tool-pill">START.md · /brew/#…</span>
                  </div>
                </li>
                <li className="cc-turn">
                  <span className="cc-turn-speaker">Agent</span>
                  <div className="cc-turn-body">
                    <span className="cc-tool-pill">read_brew(mode=&quot;content&quot;) · active</span>
                    <p>
                      {ko
                        ? "지민 님의 Brew 초대를 열었어요. 가입 화면 시안을 두고 의견이 갈렸을 때, 지민 님은 회의를 늘리기보다 사용자 5명에게 두 시안을 바로 보여 주자고 제안했어요. 실제로 어디서 막히는지 팀이 함께 보고 결정하고 싶었기 때문이에요."
                        : "Opened Jimin's Brew. When the team split over two signup flows, Jimin proposed watching five users try both prototypes so the team could decide from real friction rather than opinion."}
                    </p>
                    <p className="cc-muted">
                      {ko
                        ? "최종적으로 어느 시안을 출시했는지는 공유된 Bean에 기록되어 있지 않아요. 직접 만나신다면 '검증 후 팀 기준을 어떻게 합의했는지' 여쭤보시면 좋을 것 같아요."
                        : "Which option eventually shipped isn't recorded in Jimin's Beans. In person, you might ask how they run lightweight research when deadlines are tight."}
                    </p>
                  </div>
                </li>
              </ol>
            ) : (
              <ol className="cc-transcript">
                <li className="cc-turn">
                  <span className="cc-turn-speaker">{ko ? "작성자" : "Author"}</span>
                  <div className="cc-turn-body">
                    <p>{ko ? "Roast로 금요일 배포를 미뤘던 경험을 Bean으로 남기고 싶어." : "Use Roast to capture why I delayed the Friday rollout."}</p>
                  </div>
                </li>
                <li className="cc-turn">
                  <span className="cc-turn-speaker">Agent</span>
                  <div className="cc-turn-body">
                    <span className="cc-tool-pill">whoami() · OAuth 2.1 verified</span>
                    <blockquote className="cc-bean-quote">
                      <strong>{ko ? "롤백 계획이 있었지만 금요일 배포를 미룬 이유" : "Why I delayed the Friday rollout despite a rollback plan"}</strong>
                      <p style={{ marginTop: 6 }}>
                        {ko
                          ? "롤백 계획은 검증돼 있었지만 주말 고객 대응 온콜이 없어 고객 배포를 월요일로 미뤘다. 대신 내부 프리뷰는 금요일에 예정대로 열었다."
                          : "Even with a tested rollback plan, no one from support was on call over the weekend, so I delayed customer rollout to Monday while shipping the internal preview Friday."}
                      </p>
                    </blockquote>
                    <p className="cc-muted">
                      {ko
                        ? "현재·향후 활성 링크를 가진 사람은 전달받은 경우를 포함해 모든 승인 Bean 전문을 읽고 보관할 수 있습니다. 이 문구 그대로 저장할까요?"
                        : "Anyone holding any current or future active link (including forwarded links) can read and keep every approved Bean in full. Save this exact wording?"}
                    </p>
                  </div>
                </li>
                <li className="cc-turn">
                  <span className="cc-turn-speaker">{ko ? "작성자" : "Author"}</span>
                  <div className="cc-turn-body">
                    <p>{ko ? "응, 이 문장 그대로 승인하고 저장해줘." : "Yes, approved—save that exact wording."}</p>
                    <span className="cc-tool-pill">save_bean(expected_revision=0) · saved (v1)</span>
                  </div>
                </li>
              </ol>
            )}
          </div>
        </section>

        {/* Live Interactive Knowledge Base Preview */}
        <section className="cc-stack-md" aria-labelledby="kb-demo-heading">
          <div className="cc-row-between">
            <div className="cc-stack-sm">
              <h2 id="kb-demo-heading" className="cc-h1">
                {ko ? "나의 지식베이스 (My Page 미리보기)" : "Your live knowledge base (My Page preview)"}
              </h2>
              <p className="cc-muted">
                {ko
                  ? "승인한 Bean을 작성·수정·버전 복원하고, 만료일과 옵션을 정해 Brew 초대를 바로 발급할 수 있습니다."
                  : "Curate approved Beans, inspect revision history, explore topic connections, and issue scoped Brew links."}
              </p>
            </div>
            <Button tone="brand" emphasis="filled" shape="pill" onClick={() => navigate("/login")}>
              {ko ? "내 지식베이스 만들기" : "Create my knowledge base"}
            </Button>
          </div>

          <div className="cc-workspace-grid">
            <div className="cc-card cc-stack-md">
              <div className="cc-row-between">
                <div className="cc-row">
                  <img src="/bean-jar.svg" alt="" width={28} height={28} />
                  <strong>{ko ? `예시 Bean ${demoBeans.length}개` : `${demoBeans.length} sample Beans`}</strong>
                </div>
                <span className="cc-muted">{ko ? "항목을 눌러 연결을 확인하세요" : "Select a Bean to inspect connections"}</span>
              </div>

              <div className="cc-bean-list">
                {demoBeans.map(bean => (
                  <button
                    key={bean.id}
                    type="button"
                    className="cc-bean-row"
                    aria-pressed={bean.id === selectedDemo.id}
                    onClick={() => setSelectedDemoId(bean.id)}
                  >
                    <div className="cc-row-between">
                      <strong>{bean.title}</strong>
                      <Badge tone="neutral">v{bean.revision}</Badge>
                    </div>
                    <span className="cc-muted">{bean.summary}</span>
                    <div className="cc-tag-row">
                      {bean.tags.map(tag => <span key={tag} className="cc-tag">#{tag}</span>)}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="cc-card cc-stack-md">
              <h3 className="cc-h2">{selectedDemo.title}</h3>
              <p className="cc-muted" style={{ color: "var(--yg-text)", lineHeight: 1.65 }}>
                {selectedDemo.body}
              </p>
              <div className="cc-stack-sm">
                <strong className="cc-h3">{ko ? "연결된 Bean" : "Connected Beans"}</strong>
                {selectedDemo.connections.length === 0 ? (
                  <p className="cc-muted">{ko ? "공통 키워드 연결 없음" : "No connections yet"}</p>
                ) : (
                  <ul className="cc-bean-list">
                    {selectedDemo.connections.map(conn => {
                      const target = demoBeans.find(b => b.id === conn.id);
                      if (!target) return null;
                      return (
                        <li key={conn.id}>
                          <button
                            type="button"
                            className="cc-bean-row"
                            style={{ padding: "10px 12px" }}
                            onClick={() => setSelectedDemoId(target.id)}
                          >
                            <span style={{ fontSize: 13, fontWeight: 500 }}>{target.title}</span>
                            <span className="cc-muted" style={{ fontSize: 12 }}>
                              {conn.keywords.join(" · ")}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
