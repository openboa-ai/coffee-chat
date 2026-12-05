import { useState } from "react";
import { Button } from "@openboa/yogurt/button";
import { Notice } from "@openboa/yogurt/notice";
import { TextField } from "@openboa/yogurt/text-field";
import { Textarea } from "@openboa/yogurt/textarea";
import type { BeanItem, ContextKind } from "../lib/api";
import { useApp } from "../lib/i18n";
import { stripLeadingHeading } from "../lib/knowledge";
import { MarkdownSafe } from "./MarkdownSafe";

interface BeanEditorProps {
  existing?: BeanItem | null;
  saving: boolean;
  error: string | null;
  onCancel: () => void;
  onApproveSave: (payload: {
    title: string;
    summary: string;
    approved_text: string;
    tags: string[];
    context_kind: ContextKind;
  }) => Promise<void>;
}

const KINDS: ContextKind[] = ["decision", "experience", "principle", "thought"];

export function BeanEditor({ existing, saving, error, onCancel, onApproveSave }: BeanEditorProps) {
  const { locale } = useApp();
  const ko = locale === "ko";

  const [title, setTitle] = useState(existing?.title ?? "");
  const [summary, setSummary] = useState(existing?.summary ?? "");
  const [body, setBody] = useState(existing ? stripLeadingHeading(existing.approved_text) : "");
  const [tagsText, setTagsText] = useState(existing?.tags.join(", ") ?? "");
  const [kind, setKind] = useState<ContextKind>(existing?.context_kind ?? "decision");
  const [reviewStep, setReviewStep] = useState(false);

  const parsedTags = tagsText
    .split(",")
    .map(t => t.trim())
    .filter(Boolean)
    .slice(0, 5);

  const finalApprovedText = title.trim() ? `# ${title.trim()}\n\n${body.trim()}` : body.trim();
  const canReview = title.trim().length > 0 && body.trim().length > 0;

  const kindLabels: Record<ContextKind, string> = ko
    ? { decision: "결정", experience: "경험", principle: "원칙", thought: "생각" }
    : { decision: "Decision", experience: "Experience", principle: "Principle", thought: "Thought" };

  return (
    <section className="cc-card cc-stack-md" aria-label={existing ? (ko ? "Bean 수정" : "Edit Bean") : (ko ? "새 Bean 작성" : "New Bean")}>
      <div className="cc-row-between">
        <h2 className="cc-h2">
          {existing
            ? (ko ? `Bean 수정 (v${existing.revision})` : `Edit Bean (v${existing.revision})`)
            : (ko ? "새 Bean 작성" : "Write a new Bean")}
        </h2>
        <Button emphasis="quiet" size="compact" shape="pill" onClick={onCancel}>
          {ko ? "취소" : "Cancel"}
        </Button>
      </div>

      {error && (
        <Notice tone="danger" title={ko ? "저장하지 못했습니다" : "Could not save"}>
          {error}
        </Notice>
      )}

      {!reviewStep ? (
        <div className="cc-stack-md">
          <TextField
            label={ko ? "제목" : "Title"}
            placeholder={ko ? "예: 롤백 계획이 있었지만 금요일 배포를 미룬 이유" : "e.g., Why I delayed the Friday rollout despite a rollback plan"}
            value={title}
            onChange={e => setTitle(e.target.value)}
            maxLength={120}
            required
          />

          <TextField
            label={ko ? "한두 줄 요약 (대규모 지식베이스 탐색 인덱스용)" : "Short summary (used for 2-stage index retrieval)"}
            placeholder={ko ? "상황과 결정을 가른 핵심 조건을 한 문장으로 적어 주세요." : "One sentence capturing the trade-off and tipping condition."}
            value={summary}
            onChange={e => setSummary(e.target.value)}
            maxLength={300}
          />

          <div className="cc-row" style={{ alignItems: "end" }}>
            <div style={{ flex: "1 1 220px" }}>
              <TextField
                label={ko ? "태그 (쉼표 구분, 최대 5개)" : "Tags (comma-separated, max 5)"}
                placeholder={ko ? "배포, 신뢰성, 온콜" : "rollout, reliability, on-call"}
                value={tagsText}
                onChange={e => setTagsText(e.target.value)}
              />
            </div>
            <div style={{ flex: "0 0 160px" }}>
              <label className="cc-muted" htmlFor="bean-kind-select" style={{ display: "block", marginBottom: 6 }}>
                {ko ? "유형" : "Kind"}
              </label>
              <select
                id="bean-kind-select"
                className="cc-select-native"
                value={kind}
                onChange={e => setKind(e.target.value as ContextKind)}
              >
                {KINDS.map(k => (
                  <option key={k} value={k}>{kindLabels[k]}</option>
                ))}
              </select>
            </div>
          </div>

          <Textarea
            label={ko ? "본문 (상황 · 내 선택 · 결정 조건 · 확인된 결과)" : "Approved account (situation, your action, tipping condition, confirmed outcome)"}
            placeholder={ko
              ? "어떤 두 가지가 충돌했는지, 본인이 무엇을 제안·결정했는지, 어떤 조건이었다면 반대로 선택했을지 적어 주세요."
              : "Describe what competed, what you personally decided, what tipped the choice, and what would have flipped it."}
            value={body}
            onChange={e => setBody(e.target.value)}
            rows={8}
            maxLength={7800}
            required
          />

          <div className="cc-row-between">
            <span className="cc-muted">{finalApprovedText.length} / 8,000</span>
            <Button
              tone="brand"
              emphasis="filled"
              shape="pill"
              disabled={!canReview}
              onClick={() => setReviewStep(true)}
            >
              {ko ? "문구 확인 및 승인 단계로" : "Review wording & consent"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="cc-decision-box">
          <div className="cc-stack-sm">
            <h3 className="cc-h3">
              {ko ? "공유 전 최종 문구 확인 (명시적 승인)" : "Confirm exact wording before sharing"}
            </h3>
            <p className="cc-muted">
              {ko
                ? "기존 링크와 앞으로 만들 활성 Brew 링크 보유자(전달받은 사람 포함)는 승인된 모든 공유 Bean 전문을 읽고 보관할 수 있습니다. 링크를 닫아도 이미 전달된 내용은 회수할 수 없습니다."
                : "Anyone holding any current or future active Brew link—including forwarded links—can read and keep the full text of every approved shared Bean. Closing a link cannot recall text already received."}
            </p>
          </div>

          <div className="cc-card cc-stack-sm">
            <div className="cc-row-between">
              <strong>{title.trim()}</strong>
              <span className="cc-tag">{kindLabels[kind]}</span>
            </div>
            {parsedTags.length > 0 && (
              <div className="cc-tag-row">
                {parsedTags.map(tag => <span key={tag} className="cc-tag">#{tag}</span>)}
              </div>
            )}
            <MarkdownSafe text={body.trim()} />
          </div>

          <div className="cc-row-between">
            <Button emphasis="quiet" shape="pill" onClick={() => setReviewStep(false)} disabled={saving}>
              {ko ? "돌아가서 수정" : "Back to edit"}
            </Button>
            <Button
              tone="brand"
              emphasis="filled"
              shape="pill"
              pending={saving}
              pendingLabel={ko ? "저장 중…" : "Saving…"}
              onClick={() => onApproveSave({
                title: title.trim(),
                summary: summary.trim() || body.trim().slice(0, 220),
                approved_text: finalApprovedText,
                tags: parsedTags,
                context_kind: kind,
              })}
            >
              {ko ? "이 문구 승인 및 저장" : "Approve & Save Bean"}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
