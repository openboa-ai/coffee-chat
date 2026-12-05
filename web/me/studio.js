import { workerOrigin } from "../config.js";
import { makeKnowledgeBase } from "./knowledge.js";
import { mountControls } from "./vendor/sourdough-controls.js";

const messages = {
  en: {
    title: "Your knowledge base",
    intro: "Explore the experiences you’ve shared and see which invitations can use them.",
    viewerKey: "My Page access key", view: "Open my knowledge base", lock: "Lock My Page",
    beans: "Beans", brews: "Brew", scope: "Every active invitation reaches this whole knowledge base.",
    explore: "Select an experience to see its connections.", overview: "Back to pile",
    noBeans: "No approved Beans yet.", noBrews: "No invitations yet.", unnamed: "Unlabeled invitation",
    active: "Active", inactive: "Inactive", finish: "Closes when the guest ends the chat",
    connections: "Connections", noConnections: "No shared keywords with other Beans yet.",
    shared: "Shared keywords", loading: "Opening…", rejected: "The access key was rejected.",
    unavailable: "Could not open My Page. Try again.", sceneUnavailable: "Select a Bean by title to explore its connections.",
    summary: (beans, links) => `${beans} approved ${beans === 1 ? "Bean" : "Beans"} · ${links} active ${links === 1 ? "invitation" : "invitations"}`,
  },
  ko: {
    title: "나의 지식베이스",
    intro: "공유를 승인한 경험을 살펴보고 어떤 초대에서 사용할 수 있는지 확인하세요.",
    viewerKey: "내 페이지 조회 키", view: "내 지식베이스 열기", lock: "내 페이지 잠그기",
    beans: "Beans", brews: "Brew", scope: "활성 초대는 모두 이 지식베이스 전체에 연결돼요.",
    explore: "경험을 선택해 어떤 Bean과 이어지는지 살펴보세요.", overview: "전체 Bean 보기",
    noBeans: "아직 승인한 Bean이 없습니다.", noBrews: "아직 발급한 초대가 없습니다.", unnamed: "라벨 없는 초대",
    active: "활성", inactive: "비활성", finish: "게스트가 대화를 끝내면 닫힘",
    connections: "연결된 경험", noConnections: "아직 공통 키워드로 연결된 Bean이 없습니다.",
    shared: "공통 키워드", loading: "불러오는 중…", rejected: "조회 키가 올바르지 않습니다.",
    unavailable: "내 페이지를 열 수 없습니다. 다시 시도하세요.", sceneUnavailable: "Bean 제목을 선택해 연결을 살펴보세요.",
    summary: (beans, links) => `승인한 Bean ${beans}개 · 활성 초대 ${links}개`,
  },
};

const byId = id => document.getElementById(id);
const workspace = byId("workspace");
const landscape = byId("landscape");
const selector = new URLSearchParams(location.search).get("lang");
let locale = ["en", "ko"].includes(selector) ? selector : navigator.language.startsWith("ko") ? "ko" : "en";
const renderControls = mountControls();
renderControls(messages[locale], locale);
const form = byId("view-form");
const languageButton = byId("language");
let session = null;
let scene;
let message;
let fallback = false;
let selectedId;

const t = key => messages[locale][key];

function status(value) {
  message = value;
  byId("feedback").textContent = value ? t(value) : "";
}

function buttonFor(bean) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = bean.title;
  button.title = bean.title;
  button.dataset.bean = bean.id;
  button.addEventListener("click", () => select(bean.id));
  return button;
}

function showDetail(bean) {
  byId("detail").hidden = !bean;
  byId("reset").hidden = !bean;
  byId("bean-title").textContent = bean?.title || "";
  byId("bean-text").textContent = bean?.body || "";
  byId("no-connections").hidden = Boolean(bean?.connections.length);
  byId("connections").replaceChildren(...(bean?.connections || []).map(connection => {
    const related = session.beans.find(item => item.id === connection.id);
    const item = document.createElement("li");
    const evidence = document.createElement("small");
    evidence.textContent = `${t("shared")} · ${connection.keywords.join(", ")}`;
    item.append(buttonFor(related), evidence);
    return item;
  }));
}

function select(id) {
  if (!session) return;
  selectedId = id;
  for (const button of byId("bean-buttons").querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(button.dataset.bean === id));
  }
  const bean = session.beans.find(item => item.id === id);
  showDetail(bean);
  scene?.focus(bean?.id, bean?.connections.map(link => link.id) || []);
}

function showBrews() {
  if (!session) return;
  const activeCount = session.brews.filter(link => link.state === "active").length;
  byId("summary").textContent = t("summary")(session.beans.length, activeCount);

  const items = session.brews.map(brew => {
    const item = document.createElement("li");
    item.dataset.state = brew.state;
    const dot = document.createElement("span");
    dot.className = `brew-dot ${brew.state}`;
    dot.setAttribute("aria-hidden", "true");
    const title = document.createElement("strong");
    title.textContent = brew.label || t("unnamed");
    const state = document.createElement("small");
    state.textContent = brew.close_on_finish ? `${t(brew.state)} · ${t("finish")}` : t(brew.state);
    const id = document.createElement("code");
    id.textContent = brew.id;
    id.hidden = Boolean(brew.label);
    if (brew.label) item.title = brew.id;
    item.append(dot, title, state, id);
    return item;
  });
  if (!items.length) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = t("noBrews");
    items.push(empty);
  }
  byId("brews").replaceChildren(...items);
  scene?.layout();
}

function renderLanguage() {
  document.documentElement.lang = locale;
  renderControls(messages[locale], locale);
  for (const element of document.querySelectorAll("[data-label]")) {
    element.textContent = t(element.dataset.label);
  }
  byId("scene-instruction").textContent = t(fallback ? "sceneUnavailable" : "explore");
  status(message);
  if (session) {
    showBrews();
    showDetail(session.beans.find(bean => bean.id === selectedId));
  }
}

function setFallback(unavailable) {
  fallback = unavailable;
  landscape.dataset.scene = unavailable ? "unavailable" : "ready";
  byId("scene-instruction").textContent = t(unavailable ? "sceneUnavailable" : "explore");
  if (!unavailable) scene?.layout();
}

function lock() {
  session = null;
  selectedId = undefined;
  scene?.dispose();
  scene = undefined;
  workspace.hidden = byId("author").hidden = byId("detail").hidden = true;
  byId("author").textContent = "";
  byId("summary").textContent = "";
  for (const id of ["bean-buttons", "brews", "connections", "bean-title", "bean-text", "bean-label"]) byId(id).replaceChildren();
  byId("bean-label").hidden = true;
  byId("access").hidden = false;
  status();
}

function open(records) {
  const view = { beans: makeKnowledgeBase(records.beans), brews: records.brews };
  session = view;
  byId("author").textContent = records.display_name;
  workspace.hidden = byId("author").hidden = false;
  byId("access").hidden = true;
  byId("empty-beans").hidden = view.beans.length > 0;
  byId("scene-instruction").hidden = view.beans.length === 0;
  byId("reset").hidden = true;
  byId("bean-buttons").replaceChildren(...view.beans.map(bean => {
    const item = document.createElement("li");
    item.append(buttonFor(bean));
    return item;
  }));
  select();
  showBrews();
  setFallback(!view.beans.length);
  if (!view.beans.length) return;
  import("./scene.js").then(({ mountScene }) => {
    if (session !== view) return;
    scene = mountScene({
      host: byId("stage"), target: byId("scene-target"), panel: byId("brew-panel"), linkList: byId("brews"), beans: view.beans,
      onSelect: select, onAvailability: available => setFallback(!available),
      tooltip: byId("bean-label"),
    });
    select(selectedId);
  }).catch(error => {
    console.warn("Could not start the My Page WebGL scene.", error);
    if (session === view) setFallback(true);
  });
}

byId("reset").addEventListener("click", () => select());
byId("lock").addEventListener("click", () => {
  lock();
  byId("viewer-key").focus();
});
languageButton.addEventListener("click", () => {
  locale = locale === "ko" ? "en" : "ko";
  const url = new URL(location.href);
  url.searchParams.set("lang", locale);
  history.replaceState(null, "", url);
  renderLanguage();
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  const input = byId("viewer-key");
  const submit = form.querySelector("button");
  const key = input.value.trim();
  input.value = "";
  submit.disabled = true;
  status("loading");
  try {
    const response = await fetch(`${workerOrigin}/me`, {
      headers: { Authorization: `Bearer ${key}` },
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
    });
    if (response.status === 401) return status("rejected");
    if (!response.ok) return status("unavailable");
    open(await response.json());
    status();
    byId("lock").focus();
  } catch {
    status("unavailable");
  } finally {
    submit.disabled = false;
  }
});
renderLanguage();
