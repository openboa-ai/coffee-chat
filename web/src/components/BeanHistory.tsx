import { useEffect, useState } from "react";
import { Badge } from "@openboa/yogurt/badge";
import { Button } from "@openboa/yogurt/button";
import { api, type BeanItem, type BeanRevisionItem } from "../lib/api";
import { useApp } from "../lib/i18n";
import { MarkdownSafe } from "./MarkdownSafe";

interface BeanHistoryProps {
  bean: BeanItem;
  onClose: () => void;
  onRestored: (updated: BeanItem) => void;
}

export function BeanHistory({ bean, onClose, onRestored }: BeanHistoryProps) {
  const { locale, showToast } = useApp();
  const ko = locale === "ko";
  const [revisions, setRevisions] = useState<BeanRevisionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmRev, setConfirmRev] = useState<number | null>(null);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api.getBeanRevisions(bean.id)
      .then(res => { if (active) setRevisions(res.revisions); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [bean.id, bean.revision]);

  async function handleRestore(targetRevision: number) {
    setRestoring(true);
    try {
      const res = await api.restoreBeanRevision(bean.id, targetRevision, bean.revision);
      if (res.bean) {
        showToast(ko ? `v${targetRevision} 내용을 새 버전(v${res.revision})으로 복원했어요.` : `Restored v${targetRevision} as v${res.revision}.`);
        onRestored(res.bean);
      }
    } catch {
      showToast(ko ? "복원 중 충돌이 발생했습니다. 새로고침 후 다시 시도해 주세요." : "Conflict while restoring. Refresh and retry.");
    } finally {
      setRestoring(false);
      setConfirmRev(null);
    }
  }

  return (
    <section className="cc-card cc-stack-md" aria-label={ko ? "Bean 리비전 이력" : "Bean revision history"}>
      <div className="cc-row-between">
        <h3 className="cc-h2">{ko ? `버전 이력 · ${bean.title}` : `Revision history · ${bean.title}`}</h3>
        <Button emphasis="quiet" size="compact" shape="pill" onClick={onClose}>
          {ko ? "닫기" : "Close"}
        </Button>
      </div>

      {loading ? (
        <p className="cc-muted">{ko ? "이력을 불러오는 중…" : "Loading revisions…"}</p>
      ) : (
        <div className="cc-stack-sm">
          {revisions.map(rev => (
            <div key={rev.revision} className="cc-surface cc-stack-sm">
              <div className="cc-row-between">
                <div className="cc-row">
                  <Badge tone={rev.revision === bean.revision ? "brand" : "neutral"}>v{rev.revision}</Badge>
                  <span className="cc-muted">{new Date(rev.approved_at).toLocaleString()}</span>
                  <span className="cc-tag">{rev.source}</span>
                </div>
                {rev.revision !== bean.revision && (
                  <Button
                    emphasis="soft"
                    size="compact"
                    shape="pill"
                    onClick={() => setConfirmRev(rev.revision)}
                  >
                    {ko ? "이 버전으로 복원" : "Restore"}
                  </Button>
                )}
              </div>
              <MarkdownSafe text={rev.approved_text} />

              {confirmRev === rev.revision && (
                <div className="cc-decision-box">
                  <p className="cc-muted">
                    {ko
                      ? `v${rev.revision} 문구를 새 리비전(v${bean.revision + 1})으로 승인하여 모든 활성 Brew 링크에 반영할까요?`
                      : `Approve v${rev.revision} as new revision v${bean.revision + 1} across all active Brew links?`}
                  </p>
                  <div className="cc-row">
                    <Button
                      tone="brand"
                      emphasis="filled"
                      size="compact"
                      shape="pill"
                      pending={restoring}
                      onClick={() => handleRestore(rev.revision)}
                    >
                      {ko ? "승인하고 복원" : "Approve & Restore"}
                    </Button>
                    <Button emphasis="quiet" size="compact" shape="pill" onClick={() => setConfirmRev(null)}>
                      {ko ? "취소" : "Cancel"}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
