import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@openboa/yogurt/badge";
import { Button } from "@openboa/yogurt/button";
import { SearchField } from "@openboa/yogurt/search-field";
import { AppShell } from "../components/AppShell";
import { BeanEditor } from "../components/BeanEditor";
import { BeanHistory } from "../components/BeanHistory";
import { BrewManager } from "../components/BrewManager";
import { MarkdownSafe } from "../components/MarkdownSafe";
import { ApiError, api, type AuthorProfile, type BeanItem, type BrewItem, type ContextKind } from "../lib/api";
import { useApp } from "../lib/i18n";
import { buildConnectedKnowledgeBase, type ConnectedBean } from "../lib/knowledge";

interface SceneHandle {
  available?: boolean;
  unlock: (beans: ConnectedBean[]) => boolean;
  focus: (id?: string, connectedIds?: string[], browsing?: boolean) => void;
  layout: () => void;
  dispose?: () => void;
}

export function MyPage() {
  const { locale, navigate, showToast } = useApp();
  const ko = locale === "ko";

  const [loading, setLoading] = useState(true);
  const [author, setAuthor] = useState<AuthorProfile | null>(null);
  const [beans, setBeans] = useState<BeanItem[]>([]);
  const [brews, setBrews] = useState<BrewItem[]>([]);

  const [viewMode, setViewMode] = useState<"constellation" | "list">("constellation");
  const [browsing3d, setBrowsing3d] = useState(false);
  const [visTab, setVisTab] = useState<"shared" | "archived">("shared");
  const [query, setQuery] = useState("");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [selectedKind, setSelectedKind] = useState<ContextKind | "all">("all");
  const [selectedBeanId, setSelectedBeanId] = useState<string | null>(null);

  const [editorMode, setEditorMode] = useState<"closed" | "create" | "edit">("closed");
  const [editingBean, setEditingBean] = useState<BeanItem | null>(null);
  const [editorSaving, setEditorSaving] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmPermanentId, setConfirmPermanentId] = useState<string | null>(null);

  const stageHostRef = useRef<HTMLDivElement | null>(null);
  const jarImgRef = useRef<HTMLImageElement | null>(null);
  const sceneTargetRef = useRef<HTMLDivElement | null>(null);
  const labelListRef = useRef<HTMLUListElement | null>(null);
  const sceneRef = useRef<SceneHandle | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const [jarSrc, setJarSrc] = useState("/bean-jar.svg");

  const loadWorkspace = useCallback(async () => {
    try {
      const [meRes, beansRes, brewsRes] = await Promise.all([
        api.getMe(),
        api.listAllBeans("all"),
        api.listAllBrews(),
      ]);
      if (!meRes.author.onboarding_completed) {
        navigate("/onboarding?return_to=/me");
        return;
      }
      setAuthor(meRes.author);
      setBeans(beansRes.beans);
      setBrews(brewsRes.brews);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate("/login?return_to=/me");
        return;
      }
      showToast(ko ? "내 페이지를 불러오지 못했습니다." : "Could not load My Page.");
    } finally {
      setLoading(false);
    }
  }, [ko, navigate, showToast]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const sharedBeans = useMemo(() => buildConnectedKnowledgeBase(beans.filter(b => b.visibility === "shared")), [beans]);
  const archivedBeans = useMemo(() => buildConnectedKnowledgeBase(beans.filter(b => b.visibility === "archived")), [beans]);
  const activePool = visTab === "shared" ? sharedBeans : archivedBeans;

  const allTags = useMemo(() => {
    const set = new Set<string>();
    activePool.forEach(b => b.tags.forEach(t => set.add(t)));
    return [...set].sort();
  }, [activePool]);

  const filteredBeans = useMemo(() => {
    const q = query.trim().toLowerCase();
    return activePool.filter(bean => {
      if (selectedTag && !bean.tags.includes(selectedTag)) return false;
      if (selectedKind !== "all" && bean.context_kind !== selectedKind) return false;
      if (!q) return true;
      return (
        bean.title.toLowerCase().includes(q)
        || bean.summary.toLowerCase().includes(q)
        || bean.approved_text.toLowerCase().includes(q)
        || bean.tags.some(t => t.toLowerCase().includes(q))
      );
    });
  }, [activePool, query, selectedTag, selectedKind]);

  const selectedBean = useMemo(
    () => activePool.find(b => b.id === selectedBeanId) ?? null,
    [activePool, selectedBeanId],
  );

  const sharedBeansKey = useMemo(
    () => sharedBeans.map(b => `${b.id}:${b.revision}`).join(","),
    [sharedBeans],
  );

  const constellationVisible =
    viewMode === "constellation"
    && visTab === "shared"
    && sharedBeans.length > 0
    && !query.trim()
    && !selectedTag
    && selectedKind === "all";

  // Lazy-mount the signature 3D Bean Jar -> Particle Constellation scene
  useEffect(() => {
    if (!constellationVisible) return;
    const host = stageHostRef.current;
    const jar = jarImgRef.current;
    const target = sceneTargetRef.current;
    const labelList = labelListRef.current;
    if (!host || !jar || !target || !labelList) return;

    let cancelled = false;
    Promise.all([import("../scene/scene.js"), import("../scene/art.js")])
      .then(([{ mountScene }, { beanJar }]) => {
        if (cancelled) return;
        setJarSrc(beanJar);
        jar.src = beanJar;
        const dummyRail = document.createElement("ul");
        const mounted = mountScene({
          host,
          jar,
          target,
          activeBrews: dummyRail,
          labelList,
          onSelect: (id?: string) => {
            setBrowsing3d(true);
            setSelectedBeanId(id ?? null);
          },
          onExplore: () => setBrowsing3d(true),
          onAvailability: (ok: boolean) => setSceneReady(ok),
          onEntered: () => setSceneReady(true),
        }) as SceneHandle;
        sceneRef.current = mounted;
        mounted.unlock(sharedBeans);
        setSceneReady(true);
      })
      .catch(() => {
        setSceneReady(false);
      });

    return () => {
      cancelled = true;
      sceneRef.current?.dispose?.();
      sceneRef.current = null;
      host.replaceChildren();
    };
  }, [constellationVisible, sharedBeansKey]);

  useEffect(() => {
    if (!sceneRef.current) return;
    sceneRef.current.focus(
      selectedBean?.id,
      selectedBean?.connections.map(c => c.id) ?? [],
      browsing3d,
    );
  }, [browsing3d, selectedBean]);

  async function handleLogout() {
    await api.logout().catch(() => {});
    navigate("/");
  }

  async function handleApproveSave(payload: {
    title: string;
    summary: string;
    approved_text: string;
    tags: string[];
    context_kind: ContextKind;
  }) {
    setEditorSaving(true);
    setEditorError(null);
    try {
      if (editorMode === "edit" && editingBean) {
        const res = await api.updateBean(editingBean.id, {
          ...payload,
          visibility: editingBean.visibility,
          expected_revision: editingBean.revision,
          approved_consent: true,
        });
        showToast(ko ? `Bean v${res.revision}을 승인·저장했어요.` : `Approved and saved Bean v${res.revision}.`);
        setSelectedBeanId(res.bean.id);
      } else {
        const res = await api.createBean({ ...payload, approved_consent: true });
        showToast(ko ? "새 Bean을 승인·저장했어요." : "New Bean approved and saved.");
        setVisTab("shared");
        setSelectedBeanId(res.bean.id);
      }
      setEditorMode("closed");
      setEditingBean(null);
      await loadWorkspace();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setEditorError(ko ? "다른 세션에서 이미 수정되었습니다(리비전 충돌). 페이지를 새로고침해 최신 내용을 확인해 주세요." : "This Bean was edited in another session (revision conflict). Refresh to inspect the latest wording.");
      } else {
        setEditorError(ko ? "저장에 실패했습니다. 입력 내용을 확인해 주세요." : "Could not save Bean.");
      }
    } finally {
      setEditorSaving(false);
    }
  }

  async function handleArchiveOrRestore(bean: ConnectedBean) {
    try {
      if (bean.visibility === "shared") {
        await api.deleteBean(bean.id, bean.revision, "archive");
        showToast(ko ? "Bean을 보관함으로 옮겼어요. 활성 Brew에서 제외됩니다." : "Bean archived and hidden from active Brews.");
      } else {
        await api.updateBean(bean.id, {
          title: bean.title,
          summary: bean.summary,
          approved_text: bean.approved_text,
          tags: bean.tags,
          context_kind: bean.context_kind,
          visibility: "shared",
          expected_revision: bean.revision,
          approved_consent: true,
        });
        showToast(ko ? "Bean을 다시 공유 상태로 되돌렸어요." : "Bean restored to shared knowledge base.");
      }
      setSelectedBeanId(null);
      await loadWorkspace();
    } catch {
      showToast(ko ? "상태를 변경하지 못했습니다." : "Could not change Bean visibility.");
    }
  }

  async function handlePermanentDelete(bean: ConnectedBean) {
    try {
      await api.deleteBean(bean.id, bean.revision, "permanent");
      setConfirmPermanentId(null);
      setSelectedBeanId(null);
      await loadWorkspace();
      showToast(ko ? "Bean과 리비전 이력을 영구 삭제했어요." : "Bean and its revision history permanently deleted.");
    } catch {
      showToast(ko ? "영구 삭제에 실패했습니다." : "Could not delete Bean.");
    }
  }

  return (
    <AppShell wide authenticated={Boolean(author)} displayName={author?.display_name} onLogout={handleLogout}>
      <div className="cc-container wide cc-stack-lg">
        {loading ? (
          <div className="cc-card"><p className="cc-muted">{ko ? "나의 지식베이스를 여는 중…" : "Opening your knowledge base…"}</p></div>
        ) : (
          <>
            {/* Workspace Header */}
            <div className="cc-row-between">
              <div className="cc-stack-sm">
                <div className="cc-row">
                  <h1 className="cc-h1">{ko ? "나의 지식베이스" : "Your knowledge base"}</h1>
                  <Badge tone="neutral">
                    {ko ? `공유 Bean ${sharedBeans.length}개` : `${sharedBeans.length} shared Beans`}
                  </Badge>
                </div>
                <p className="cc-muted" style={{ margin: 0 }}>
                  {author?.display_name} · {ko ? "승인된 Bean을 탐색·수정하고 Brew 초대를 관리하세요." : "Explore, curate approved Beans, and manage your Brew invitations."}
                </p>
              </div>

              <div className="cc-row">
                <Button
                  emphasis={viewMode === "constellation" ? "filled" : "soft"}
                  size="compact"
                  shape="pill"
                  onClick={() => setViewMode("constellation")}
                >
                  {ko ? "별자리 3D" : "3D Constellation"}
                </Button>
                <Button
                  emphasis={viewMode === "list" ? "filled" : "soft"}
                  size="compact"
                  shape="pill"
                  onClick={() => setViewMode("list")}
                >
                  {ko ? "목록 보기" : "List view"}
                </Button>
                <Button
                  tone="brand"
                  emphasis="filled"
                  size="compact"
                  shape="pill"
                  onClick={() => {
                    setHistoryOpen(false);
                    setEditorError(null);
                    setEditingBean(null);
                    setEditorMode("create");
                  }}
                >
                  {ko ? "+ 새 Bean 작성" : "+ New Bean"}
                </Button>
              </div>
            </div>

            {/* Main 2-Pane Workspace */}
            <div className="cc-workspace-grid">
              <div className="cc-stack-md">
                {editorMode !== "closed" && (
                  <BeanEditor
                    key={editorMode === "edit" ? `edit:${editingBean?.id ?? ""}:${editingBean?.revision ?? 0}` : "create"}
                    existing={editorMode === "edit" ? editingBean : null}
                    saving={editorSaving}
                    error={editorError}
                    onCancel={() => {
                      setEditorMode("closed");
                      setEditingBean(null);
                    }}
                    onApproveSave={handleApproveSave}
                  />
                )}

                {historyOpen && selectedBean && (
                  <BeanHistory
                    bean={selectedBean}
                    onClose={() => setHistoryOpen(false)}
                    onRestored={async () => {
                      setHistoryOpen(false);
                      await loadWorkspace();
                    }}
                  />
                )}

                {/* Tabs & Filters */}
                <div className="cc-card cc-stack-sm">
                  <div className="cc-row-between">
                    <div className="cc-row">
                      <Button
                        emphasis={visTab === "shared" ? "filled" : "quiet"}
                        size="compact"
                        shape="pill"
                        onClick={() => { setVisTab("shared"); setSelectedBeanId(null); }}
                      >
                        {ko ? `공유 중 (${sharedBeans.length})` : `Shared (${sharedBeans.length})`}
                      </Button>
                      <Button
                        emphasis={visTab === "archived" ? "filled" : "quiet"}
                        size="compact"
                        shape="pill"
                        onClick={() => { setVisTab("archived"); setSelectedBeanId(null); }}
                      >
                        {ko ? `보관함 (${archivedBeans.length})` : `Archived (${archivedBeans.length})`}
                      </Button>
                    </div>

                    <div className="cc-filter-controls">
                      <div className="cc-filter-search">
                        <SearchField
                          label={ko ? "Bean 검색" : "Search Beans"}
                          hiddenLabel
                          placeholder={ko ? "제목·내용·태그 검색…" : "Search titles, text, tags…"}
                          value={query}
                          onValueChange={setQuery}
                        />
                      </div>
                      <select
                        aria-label={ko ? "유형 필터" : "Filter by kind"}
                        className="cc-select-native cc-filter-select"
                        value={selectedKind}
                        onChange={e => setSelectedKind(e.target.value as ContextKind | "all")}
                      >
                        <option value="all">{ko ? "모든 유형" : "All kinds"}</option>
                        <option value="decision">{ko ? "결정" : "Decision"}</option>
                        <option value="experience">{ko ? "경험" : "Experience"}</option>
                        <option value="principle">{ko ? "원칙" : "Principle"}</option>
                        <option value="thought">{ko ? "생각" : "Thought"}</option>
                      </select>
                    </div>
                  </div>

                  {allTags.length > 0 && (
                    <div className="cc-tag-row">
                      <Button
                        emphasis={selectedTag === null ? "filled" : "quiet"}
                        size="compact"
                        shape="pill"
                        onClick={() => setSelectedTag(null)}
                      >
                        {ko ? "전체" : "All"}
                      </Button>
                      {allTags.map(tag => (
                        <Button
                          key={tag}
                          emphasis={selectedTag === tag ? "filled" : "quiet"}
                          size="compact"
                          shape="pill"
                          onClick={() => setSelectedTag(selectedTag === tag ? null : tag)}
                        >
                          #{tag}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>

                {/* 3D Constellation Stage (when in Constellation mode on Shared tab) */}
                {constellationVisible && (
                  <section className="cc-scene-shell" aria-label={ko ? "Bean 3D 별자리 탐색" : "3D Bean Constellation"}>
                    <div ref={stageHostRef} className="cc-scene-canvas-host" aria-hidden="true" />
                    <div className="cc-scene-overlay">
                      <div className="cc-row-between">
                        <span className="cc-muted">
                          {browsing3d
                            ? (ko ? "원두를 누르면 기록과 연결을 볼 수 있어요." : "Select a Bean to inspect its reasoning and connections.")
                            : (ko ? "승인된 원두가 유리병에 담겨 있어요." : "Your approved Beans live here.")}
                        </span>
                        {browsing3d && (
                          <Button
                            emphasis="soft"
                            size="compact"
                            shape="pill"
                            onClick={() => {
                              if (selectedBeanId) setSelectedBeanId(null);
                              else setBrowsing3d(false);
                            }}
                          >
                            {selectedBeanId ? (ko ? "전체 Bean" : "All Beans") : (ko ? "처음으로" : "Overview")}
                          </Button>
                        )}
                      </div>

                      <div style={{ position: "relative", minHeight: 260 }}>
                        <div ref={sceneTargetRef} style={{ position: "absolute", inset: 0 }} aria-hidden="true" />
                        <img
                          ref={jarImgRef}
                          src={jarSrc}
                          alt=""
                          className={`cc-jar-img${sceneReady ? " in-scene" : ""}`}
                        />
                        <ul ref={labelListRef} className="cc-node-list" hidden={!browsing3d}>
                          {sharedBeans.map(bean => (
                            <li key={bean.id}>
                              <button
                                type="button"
                                className="cc-node-btn"
                                data-bean={bean.id}
                                aria-pressed={bean.id === selectedBeanId}
                                onClick={() => setSelectedBeanId(bean.id)}
                              >
                                {bean.title}
                              </button>
                              <small className="cc-muted" hidden />
                            </li>
                          ))}
                        </ul>
                      </div>

                      {!browsing3d && (
                        <div style={{ textAlign: "center" }}>
                          <Button
                            emphasis="filled"
                            shape="pill"
                            size="touch"
                            onClick={() => setBrowsing3d(true)}
                          >
                            {ko ? "Bean 펼쳐보기" : "Explore my Beans"}
                          </Button>
                        </div>
                      )}
                    </div>
                  </section>
                )}

                {/* Bean Detail Inspector */}
                {selectedBean && (
                  <article className="cc-card cc-stack-md" aria-labelledby="selected-bean-title">
                    <div className="cc-row-between">
                      <div className="cc-row">
                        <h2 id="selected-bean-title" className="cc-h2">{selectedBean.title}</h2>
                        <Badge tone="neutral">v{selectedBean.revision}</Badge>
                      </div>
                      <div className="cc-row">
                        <Button
                          emphasis="soft"
                          size="compact"
                          shape="pill"
                          onClick={() => {
                            setHistoryOpen(false);
                            setEditorError(null);
                            setEditingBean(selectedBean);
                            setEditorMode("edit");
                          }}
                        >
                          {ko ? "수정" : "Edit"}
                        </Button>
                        <Button
                          emphasis="quiet"
                          size="compact"
                          shape="pill"
                          onClick={() => {
                            setEditorMode("closed");
                            setEditingBean(null);
                            setHistoryOpen(prev => !prev);
                          }}
                        >
                          {ko ? "버전 이력" : "History"}
                        </Button>
                        <Button
                          emphasis="quiet"
                          size="compact"
                          shape="pill"
                          onClick={() => handleArchiveOrRestore(selectedBean)}
                        >
                          {selectedBean.visibility === "shared"
                            ? (ko ? "보관" : "Archive")
                            : (ko ? "다시 공유" : "Restore to shared")}
                        </Button>
                        <Button
                          emphasis="quiet"
                          tone="danger"
                          size="compact"
                          shape="pill"
                          onClick={() => setConfirmPermanentId(selectedBean.id)}
                        >
                          {ko ? "영구 삭제" : "Delete"}
                        </Button>
                      </div>
                    </div>

                    {selectedBean.tags.length > 0 && (
                      <div className="cc-tag-row">
                        {selectedBean.tags.map(tag => <span key={tag} className="cc-tag">#{tag}</span>)}
                      </div>
                    )}

                    <MarkdownSafe text={selectedBean.body} />

                    {confirmPermanentId === selectedBean.id && (
                      <div className="cc-danger-box">
                        <strong style={{ fontSize: 13 }}>
                          {ko ? "이 Bean과 모든 리비전 이력을 영구 삭제할까요?" : "Permanently delete this Bean and all revision history?"}
                        </strong>
                        <p className="cc-muted" style={{ margin: 0 }}>
                          {ko ? "복구할 수 없습니다. 링크에서만 잠시 숨기려면 '보관'을 선택하세요." : "This cannot be undone. Use Archive to hide it reversibly from active Brews."}
                        </p>
                        <div className="cc-row">
                          <Button tone="danger" emphasis="filled" size="compact" shape="pill" onClick={() => handlePermanentDelete(selectedBean)}>
                            {ko ? "영구 삭제 확정" : "Confirm permanent delete"}
                          </Button>
                          <Button emphasis="quiet" size="compact" shape="pill" onClick={() => setConfirmPermanentId(null)}>
                            {ko ? "취소" : "Cancel"}
                          </Button>
                        </div>
                      </div>
                    )}

                    {selectedBean.connections.length > 0 && (
                      <div className="cc-surface cc-stack-sm">
                        <strong className="cc-h3">{ko ? "연결된 경험" : "Connected Beans"}</strong>
                        <div className="cc-row">
                          {selectedBean.connections.map(conn => {
                            const related = activePool.find(item => item.id === conn.id);
                            if (!related) return null;
                            return (
                              <Button
                                key={conn.id}
                                emphasis="soft"
                                size="compact"
                                shape="pill"
                                onClick={() => setSelectedBeanId(related.id)}
                              >
                                {related.title} ({conn.keywords.join(" · ")})
                              </Button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </article>
                )}

                {/* Accessible Bean List (always shown in List mode, filtered mode, Archived tab, or Empty state) */}
                {(viewMode === "list" || visTab === "archived" || Boolean(query) || Boolean(selectedTag) || selectedKind !== "all" || sharedBeans.length === 0) && (
                  <section className="cc-stack-sm" aria-label={ko ? "Bean 목록" : "Beans list"}>
                    {filteredBeans.length === 0 ? (
                      <div className="cc-card cc-stack-md" style={{ textAlign: "center", padding: "36px 20px" }}>
                        <img src="/bean-jar.svg" alt="" width={64} height={64} style={{ margin: "0 auto" }} />
                        <h2 className="cc-h2">
                          {visTab === "shared"
                            ? (ko ? "아직 승인된 Bean이 없어요" : "No approved Beans yet")
                            : (ko ? "보관된 Bean이 없어요" : "No archived Beans")}
                        </h2>
                        <p className="cc-muted" style={{ margin: "0 auto", maxWidth: "42ch" }}>
                          {ko
                            ? "Codex·Claude Code의 Roast 스킬로 대화하며 만들거나, 여기서 바로 첫 경험을 기록해 보세요."
                            : "Create your first Bean through Roast in your AI agent, or write and approve one directly here."}
                        </p>
                        {visTab === "shared" && (
                          <div>
                            <Button tone="brand" emphasis="filled" shape="pill" onClick={() => setEditorMode("create")}>
                              {ko ? "첫 Bean 작성하기" : "Write my first Bean"}
                            </Button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <ul className="cc-bean-list">
                        {filteredBeans.map(bean => (
                          <li key={bean.id}>
                            <button
                              type="button"
                              className="cc-bean-row"
                              aria-pressed={bean.id === selectedBeanId}
                              onClick={() => setSelectedBeanId(bean.id)}
                            >
                              <div className="cc-row-between">
                                <strong>{bean.title}</strong>
                                <Badge tone="neutral">v{bean.revision}</Badge>
                              </div>
                              <span className="cc-muted">{bean.summary}</span>
                              {bean.tags.length > 0 && (
                                <div className="cc-tag-row">
                                  {bean.tags.map(t => <span key={t} className="cc-tag">#{t}</span>)}
                                </div>
                              )}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                )}
              </div>

              {/* Right Rail: Full Brew Link Management */}
              <BrewManager brews={brews} onRefresh={loadWorkspace} />
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
