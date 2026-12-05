import { useState } from "react";
import { Badge } from "@openboa/yogurt/badge";
import { Button } from "@openboa/yogurt/button";
import { Switch } from "@openboa/yogurt/switch";
import { TextField } from "@openboa/yogurt/text-field";
import { api, type BrewItem } from "../lib/api";
import { useApp } from "../lib/i18n";
import { buildGuestInvitePrompt } from "../lib/prompts";

interface BrewManagerProps {
  brews: BrewItem[];
  onRefresh: () => Promise<void>;
}

export function BrewManager({ brews, onRefresh }: BrewManagerProps) {
  const { locale, showToast } = useApp();
  const ko = locale === "ko";

  const [creating, setCreating] = useState(false);
  const [label, setLabel] = useState("");
  const [noteForGuest, setNoteForGuest] = useState("");
  const [closeOnFinish, setCloseOnFinish] = useState(false);
  const [expiresDays, setExpiresDays] = useState<string>("0");
  const [submitting, setSubmitting] = useState(false);
  const [freshLink, setFreshLink] = useState<{ url: string; label: string | null } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editNote, setEditNote] = useState("");

  const activeBrews = brews.filter(b => b.state === "active");
  const closedBrews = brews.filter(b => b.state !== "active");

  async function copyText(text: string, msg: string) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(msg);
    } catch {
      showToast(ko ? "클립보드 접근이 차단되었습니다." : "Clipboard access blocked.");
    }
  }

  async function handleCreate() {
    setSubmitting(true);
    try {
      const days = Number.parseInt(expiresDays, 10);
      const created = await api.createBrew({
        label: label.trim() || null,
        note_for_guest: noteForGuest.trim() || null,
        close_on_finish: closeOnFinish,
        expires_in_days: days > 0 ? days : null,
      });
      if (created.url) {
        setFreshLink({ url: created.url, label: created.label });
      }
      setLabel("");
      setNoteForGuest("");
      setCloseOnFinish(false);
      setExpiresDays("0");
      setCreating(false);
      await onRefresh();
      showToast(ko ? "새 Brew 초대 링크를 만들었어요." : "Brew invitation created.");
    } catch {
      showToast(ko ? "링크를 만들지 못했습니다." : "Could not create Brew link.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggle(brew: BrewItem) {
    try {
      await api.manageBrew(brew.id, { action: brew.state === "active" ? "deactivate" : "reactivate" });
      await onRefresh();
      showToast(brew.state === "active"
        ? (ko ? "링크를 비활성화했어요." : "Link paused.")
        : (ko ? "링크를 다시 활성화했어요." : "Link reactivated."));
    } catch {
      showToast(ko ? "상태를 변경하지 못했습니다." : "Could not update link state.");
    }
  }

  async function handleSaveEdit(brew: BrewItem) {
    try {
      await api.manageBrew(brew.id, {
        action: "update",
        label: editLabel.trim() || null,
        note_for_guest: editNote.trim() || null,
      });
      setEditingId(null);
      await onRefresh();
      showToast(ko ? "링크 정보를 수정했어요." : "Link updated.");
    } catch {
      showToast(ko ? "수정하지 못했습니다." : "Could not update link.");
    }
  }

  async function handleDelete(id: string) {
    try {
      await api.deleteBrew(id);
      setConfirmDeleteId(null);
      await onRefresh();
      showToast(ko ? "링크를 영구 삭제했어요. Bean은 그대로 유지됩니다." : "Link deleted. Your Beans remain intact.");
    } catch {
      showToast(ko ? "삭제하지 못했습니다." : "Could not delete link.");
    }
  }

  return (
    <aside className="cc-card cc-stack-md" aria-labelledby="brew-rail-heading">
      <div className="cc-row-between">
        <div className="cc-row">
          <h2 id="brew-rail-heading" className="cc-h2">Brew</h2>
          <Badge tone={activeBrews.length ? "success" : "neutral"}>
            {ko ? `활성 ${activeBrews.length}` : `${activeBrews.length} active`}
          </Badge>
        </div>
        <Button
          tone="brand"
          emphasis="soft"
          size="compact"
          shape="pill"
          onClick={() => setCreating(prev => !prev)}
        >
          {creating ? (ko ? "닫기" : "Close") : (ko ? "+ 초대 만들기" : "+ New link")}
        </Button>
      </div>

      <p className="cc-muted">
        {ko
          ? "활성 링크는 모두 현재 공유 중인 Bean 전체에 연결됩니다."
          : "Every active invitation reads your live shared Beans."}
      </p>

      {freshLink && (
        <div className="cc-decision-box">
          <strong style={{ fontSize: 13 }}>
            {ko ? "새 초대 링크가 발급되었어요 (지금만 표시)" : "New invitation ready (shown once)"}
          </strong>
          <p className="cc-mono" style={{ wordBreak: "break-all", margin: 0 }}>{freshLink.url}</p>
          <div className="cc-row">
            <Button
              tone="brand"
              emphasis="filled"
              size="compact"
              shape="pill"
              onClick={() => copyText(freshLink.url, ko ? "초대 URL을 복사했어요." : "Invitation URL copied.")}
            >
              {ko ? "링크 복사" : "Copy link"}
            </Button>
            <Button
              emphasis="soft"
              size="compact"
              shape="pill"
              onClick={() => copyText(
                buildGuestInvitePrompt(locale, freshLink.url),
                ko ? "2줄 에이전트 프롬프트를 복사했어요." : "2-line agent prompt copied.",
              )}
            >
              {ko ? "2줄 프롬프트 복사" : "Copy 2-line prompt"}
            </Button>
            <Button emphasis="quiet" size="compact" shape="pill" onClick={() => setFreshLink(null)}>
              {ko ? "확인" : "Done"}
            </Button>
          </div>
        </div>
      )}

      {creating && (
        <div className="cc-surface cc-stack-sm">
          <TextField
            label={ko ? "받는 사람 라벨 (비공개 · 선택)" : "Recipient label (private, optional)"}
            placeholder={ko ? "예: 프론트엔드 리드 커피챗" : "e.g., Staff eng intro"}
            value={label}
            onChange={e => setLabel(e.target.value)}
            maxLength={100}
          />
          <TextField
            label={ko ? "게스트 인사말 (공개 · 선택)" : "Greeting for guest (public, optional)"}
            placeholder={ko ? "편하게 궁금한 결정을 물어보세요." : "Feel free to ask about any trade-off."}
            value={noteForGuest}
            onChange={e => setNoteForGuest(e.target.value)}
            maxLength={240}
          />
          <div>
            <label htmlFor="brew-expiry" className="cc-muted" style={{ display: "block", marginBottom: 4 }}>
              {ko ? "만료 기한" : "Expiry"}
            </label>
            <select
              id="brew-expiry"
              className="cc-select-native"
              value={expiresDays}
              onChange={e => setExpiresDays(e.target.value)}
            >
              <option value="0">{ko ? "만료 없음" : "No expiry"}</option>
              <option value="7">{ko ? "7일 후 만료" : "7 days"}</option>
              <option value="30">{ko ? "30일 후 만료" : "30 days"}</option>
              <option value="90">{ko ? "90일 후 만료" : "90 days"}</option>
            </select>
          </div>
          <Switch
            label={ko ? "게스트가 대화를 끝내면 링크 자동 닫기" : "Close link when guest finishes chat"}
            checked={closeOnFinish}
            onCheckedChange={setCloseOnFinish}
          />
          <Button
            tone="brand"
            emphasis="filled"
            shape="pill"
            pending={submitting}
            onClick={handleCreate}
          >
            {ko ? "Brew 초대 발급" : "Create Brew link"}
          </Button>
        </div>
      )}

      {activeBrews.length === 0 ? (
        <p className="cc-muted">
          {closedBrews.length
            ? (ko ? "활성 초대가 없습니다." : "No active invitations.")
            : (ko ? "아직 만든 초대가 없습니다." : "No invitations yet.")}
        </p>
      ) : (
        <ul className="cc-bean-list" aria-label={ko ? "활성 초대 목록" : "Active invitations"}>
          {activeBrews.map(brew => (
            <li key={brew.id} className="cc-surface cc-stack-sm" style={{ padding: 12 }}>
              {editingId === brew.id ? (
                <div className="cc-stack-sm">
                  <TextField label={ko ? "라벨" : "Label"} value={editLabel} onChange={e => setEditLabel(e.target.value)} />
                  <TextField label={ko ? "게스트 인사말" : "Guest note"} value={editNote} onChange={e => setEditNote(e.target.value)} />
                  <div className="cc-row">
                    <Button tone="brand" size="compact" shape="pill" onClick={() => handleSaveEdit(brew)}>
                      {ko ? "저장" : "Save"}
                    </Button>
                    <Button emphasis="quiet" size="compact" shape="pill" onClick={() => setEditingId(null)}>
                      {ko ? "취소" : "Cancel"}
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="cc-row-between">
                    <div className="cc-row" style={{ gap: 8 }}>
                      <img src="/coffee.svg" alt="" width={18} height={18} />
                      <strong style={{ fontSize: 13 }}>{brew.label || (ko ? "라벨 없는 초대" : "Unlabeled link")}</strong>
                    </div>
                    <span className="cc-mono cc-muted">…{brew.id.slice(-6)}</span>
                  </div>
                  {brew.note_for_guest && <p className="cc-muted" style={{ margin: 0 }}>{brew.note_for_guest}</p>}
                  <div className="cc-muted" style={{ fontSize: 12 }}>
                    {brew.close_on_finish ? (ko ? "종료 시 닫힘 · " : "Close on finish · ") : ""}
                    {brew.expires_at ? `${ko ? "만료 " : "Exp "}${brew.expires_at.slice(0, 10)} · ` : ""}
                    {ko ? `열람 ${brew.read_count}회` : `${brew.read_count} reads`}
                  </div>
                  <div className="cc-row">
                    <Button emphasis="soft" size="compact" shape="pill" onClick={() => handleToggle(brew)}>
                      {ko ? "일시 중지" : "Pause"}
                    </Button>
                    <Button
                      emphasis="quiet"
                      size="compact"
                      shape="pill"
                      onClick={() => {
                        setEditingId(brew.id);
                        setEditLabel(brew.label ?? "");
                        setEditNote(brew.note_for_guest ?? "");
                      }}
                    >
                      {ko ? "수정" : "Edit"}
                    </Button>
                    <Button emphasis="quiet" tone="danger" size="compact" shape="pill" onClick={() => setConfirmDeleteId(brew.id)}>
                      {ko ? "삭제" : "Delete"}
                    </Button>
                  </div>
                  {confirmDeleteId === brew.id && (
                    <div className="cc-danger-box" style={{ padding: 10 }}>
                      <span className="cc-muted">{ko ? "이 초대 링크를 영구 삭제할까요?" : "Permanently delete this link?"}</span>
                      <div className="cc-row">
                        <Button tone="danger" emphasis="filled" size="compact" shape="pill" onClick={() => handleDelete(brew.id)}>
                          {ko ? "영구 삭제" : "Delete"}
                        </Button>
                        <Button emphasis="quiet" size="compact" shape="pill" onClick={() => setConfirmDeleteId(null)}>
                          {ko ? "취소" : "Cancel"}
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {closedBrews.length > 0 && (
        <details className="cc-disclosure">
          <summary>{ko ? `닫힌 · 만료된 초대 (${closedBrews.length})` : `Inactive / expired (${closedBrews.length})`}</summary>
          <ul className="cc-bean-list" style={{ marginTop: 10 }}>
            {closedBrews.map(brew => (
              <li key={brew.id} className="cc-surface cc-stack-sm" style={{ padding: 10 }}>
                <div className="cc-row-between">
                  <span style={{ fontSize: 13 }}>{brew.label || `…${brew.id.slice(-6)}`}</span>
                  <Badge tone="neutral">{brew.state}</Badge>
                </div>
                <div className="cc-row">
                  {brew.state === "inactive" && (
                    <Button emphasis="soft" size="compact" shape="pill" onClick={() => handleToggle(brew)}>
                      {ko ? "다시 열기" : "Reactivate"}
                    </Button>
                  )}
                  <Button emphasis="quiet" tone="danger" size="compact" shape="pill" onClick={() => handleDelete(brew.id)}>
                    {ko ? "삭제" : "Delete"}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
    </aside>
  );
}
