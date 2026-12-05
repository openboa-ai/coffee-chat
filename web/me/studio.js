import { workerOrigin } from "../config.js";
import { beanJar, brewCup } from "./art.js";
import { makeKnowledgeBase } from "./knowledge.js";
import { mountControls } from "./vendor/sourdough-controls.js";

const messages = {
  en: {
    title: "Your knowledge base",
    viewerKey: "My Page access key", view: "Open my knowledge base", lock: "Lock My Page",
    keyPlaceholder: "Paste your access key",
    beans: "Beans", brews: "Brew", scope: "Every active invitation reaches this whole knowledge base.",
    reveal: "Explore my Beans", explore: "Choose a Bean to read it.", overview: "Overview", back: "All Beans",
    noBeans: "No approved Beans yet.", noBrews: "No invitations yet.", unnamed: "Unlabeled invitation",
    finish: "Closes when the guest ends the chat",
    connections: "Connections", noConnections: "No shared keywords with other Beans yet.",
    shared: "Shared keywords", loading: "Opening…", rejected: "The access key was rejected.",
    unavailable: "Could not open My Page. Try again.", sceneUnavailable: "Select a Bean by title to explore its connections.",
    summary: beans => `${beans} approved ${beans === 1 ? "Bean" : "Beans"}`,
    activeCount: count => `${count} active`, inactiveCount: count => `Inactive (${count})`,
    noActive: "No active invitations.",
  },
  ko: {
    title: "나의 지식베이스",
    viewerKey: "내 페이지 조회 키", view: "내 지식베이스 열기", lock: "내 페이지 잠그기",
    keyPlaceholder: "조회 키 붙여넣기",
    beans: "Beans", brews: "Brew", scope: "활성 초대는 모두 이 지식베이스 전체에 연결돼요.",
    reveal: "Bean 펼쳐보기", explore: "원두를 누르면 기록이 열려요.", overview: "처음으로", back: "전체 Bean",
    noBeans: "아직 승인한 Bean이 없습니다.", noBrews: "아직 발급한 초대가 없습니다.", unnamed: "라벨 없는 초대",
    finish: "게스트가 대화를 끝내면 닫힘",
    connections: "연결된 경험", noConnections: "아직 공통 키워드로 연결된 Bean이 없습니다.",
    shared: "공통 키워드", loading: "불러오는 중…", rejected: "조회 키가 올바르지 않습니다.",
    unavailable: "내 페이지를 열 수 없습니다. 다시 시도하세요.", sceneUnavailable: "Bean 제목을 선택해 연결을 살펴보세요.",
    summary: beans => `승인한 Bean ${beans}개`,
    activeCount: count => `활성 ${count}개`, inactiveCount: count => `비활성 (${count})`,
    noActive: "활성 초대가 없습니다.",
  },
};

const byId = id => document.getElementById(id);
const access = byId("access");
const jar = byId("bean-jar");
jar.src = beanJar;
const workspace = byId("workspace");
const landscape = byId("landscape");
const selector = new URLSearchParams(location.search).get("lang");
let locale = ["en", "ko"].includes(selector) ? selector : navigator.language.startsWith("ko") ? "ko" : "en";
const controls = mountControls();
controls.render(messages[locale], locale, messages[locale].overview);
const form = byId("view-form");
const languageButton = byId("language");
let session = null;
let scene;
let message;
let fallback = false;
let selectedId;
let browsing = false;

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
  button.addEventListener("click", event => select(bean.id, event));
  return button;
}

function showDetail(bean) {
  byId("detail").hidden = !bean;
  byId("bean-title").textContent = bean?.title || "";
  byId("bean-text").textContent = bean?.body || "";
  const connections = bean?.connections || [];
  const byBean = new Map(connections.map(connection => [connection.id, connection.keywords]));
  byId("detail").dataset.connected = String(Boolean(connections.length));
  byId("no-connections").hidden = Boolean(connections.length);
  for (const item of byId("bean-buttons").children) {
    const button = item.firstElementChild;
    const keywords = byBean.get(button.dataset.bean);
    item.lastElementChild.textContent = keywords?.join(" · ") || "";
    item.lastElementChild.hidden = !keywords;
    if (keywords) button.setAttribute("aria-description", `${t("shared")}: ${keywords.join(", ")}`);
    else button.removeAttribute("aria-description");
  }
  byId("connections").replaceChildren(...connections.map(connection => {
    const related = session.beans.find(item => item.id === connection.id);
    const item = document.createElement("li");
    const evidence = document.createElement("small");
    evidence.textContent = `${t("shared")} · ${connection.keywords.join(", ")}`;
    item.append(buttonFor(related), evidence);
    return item;
  }));
}

function select(id, event) {
  if (!session) return;
  selectedId = id;
  for (const button of byId("bean-buttons").querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(button.dataset.bean === id));
  }
  const bean = session.beans.find(item => item.id === id);
  controls.renderReset(t(bean ? "back" : "overview"));
  showDetail(bean);
  landscape.dataset.view = bean ? "detail" : browsing ? "browse" : "opening";
  scene?.focus(bean?.id, bean?.connections.map(link => link.id) || [], browsing);
  if (event && bean) byId("bean-title").focus({ preventScroll: event.detail !== 0 });
}

function setBrowsing(open) {
  if (!session?.beans.length) return;
  browsing = open;
  byId("collection-intro").hidden = open;
  byId("field-header").hidden = !open;
  byId("bean-buttons").hidden = !open;
  select();
  scene?.layout();
}

function brewRow(brew) {
  const item = document.createElement("li");
  item.dataset.state = brew.state;
  const name = document.createElement("span");
  name.className = "brew-name";
  name.textContent = brew.label || t("unnamed");
  item.title = [name.textContent, brew.id, brew.close_on_finish && t("finish")].filter(Boolean).join("\n");
  if (brew.state === "active") {
    const image = document.createElement("img");
    image.className = "brew-cup";
    image.src = brewCup;
    image.alt = "";
    image.width = image.height = 28;
    item.append(image);
  }
  item.append(name);
  if (!brew.label) {
    const id = document.createElement("code");
    id.textContent = brew.id;
    item.append(id);
  }
  if (brew.close_on_finish && brew.state === "active") {
    const policy = document.createElement("span");
    policy.className = "sr-only";
    policy.textContent = t("finish");
    item.append(policy);
  }
  return item;
}

function showBrews() {
  if (!session) return;
  const active = session.brews.filter(brew => brew.state === "active");
  const inactive = session.brews.filter(brew => brew.state === "inactive");
  byId("summary").textContent = t("summary")(session.beans.length);
  byId("active-count").textContent = t("activeCount")(active.length);
  byId("inactive-count").textContent = t("inactiveCount")(inactive.length);
  byId("brews").hidden = !active.length;
  byId("brews").replaceChildren(...active.map(brewRow));
  byId("inactive-brews").hidden = !inactive.length;
  byId("inactive-list").replaceChildren(...inactive.map(brewRow));
  byId("empty-brews").hidden = Boolean(active.length);
  byId("empty-brews").textContent = t(inactive.length ? "noActive" : "noBrews");
  scene?.layout();
}

function renderLanguage() {
  document.documentElement.lang = locale;
  controls.render(messages[locale], locale, t(selectedId ? "back" : "overview"));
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
  browsing = false;
  selectedId = undefined;
  workspace.hidden = byId("lock-control").hidden = byId("detail").hidden = true;
  byId("author").textContent = "";
  byId("summary").textContent = "";
  byId("inactive-brews").open = false;
  for (const id of ["bean-buttons", "brews", "active-count", "inactive-count", "inactive-list", "connections", "bean-title", "bean-text"]) {
    byId(id).replaceChildren();
  }
  delete access.dataset.leaving;
  delete workspace.dataset.entering;
  access.inert = access.hidden = false;
  scene?.lock();
  status();
}

function finishRelease() {
  access.hidden = true;
  delete access.dataset.leaving;
  delete workspace.dataset.entering;
  if (session) (byId("explore-control").hidden ? byId("lock") : byId("explore")).focus({ preventScroll: true });
}

async function open(records) {
  const view = { beans: makeKnowledgeBase(records.beans), brews: records.brews };
  await sceneReady;
  session = view;
  browsing = false;
  byId("author").textContent = records.display_name;
  workspace.hidden = byId("lock-control").hidden = false;
  byId("empty-beans").hidden = view.beans.length > 0;
  byId("explore-control").hidden = !view.beans.length;
  byId("collection-intro").hidden = false;
  byId("field-header").hidden = byId("bean-buttons").hidden = true;
  byId("scene-instruction").hidden = view.beans.length === 0;
  byId("bean-buttons").replaceChildren(...view.beans.map(bean => {
    const item = document.createElement("li");
    const keywords = document.createElement("small");
    keywords.className = "node-keywords";
    keywords.hidden = true;
    keywords.setAttribute("aria-hidden", "true");
    item.append(buttonFor(bean), keywords);
    return item;
  }));
  landscape.dataset.labeled = String(view.beans.length <= 9);
  select();
  showBrews();
  setFallback(!(view.beans.length && scene?.available));
  access.inert = true;
  if (scene?.unlock(view.beans)) {
    access.dataset.leaving = "";
    workspace.dataset.entering = "";
  } else {
    finishRelease();
  }
}

byId("explore").addEventListener("click", event => {
  setBrowsing(true);
  if (event.detail === 0) byId("bean-buttons").querySelector("button")?.focus({ preventScroll: true });
});
byId("reset").addEventListener("click", () => {
  if (selectedId) {
    const previous = selectedId;
    select();
    Array.from(byId("bean-buttons").querySelectorAll("button")).find(button => button.dataset.bean === previous)?.focus({ preventScroll: true });
  } else {
    setBrowsing(false);
    byId("explore").focus({ preventScroll: true });
  }
});
workspace.addEventListener("keydown", event => {
  if (event.key === "Escape" && browsing) byId("reset").click();
});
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

byId("viewer-key").addEventListener("input", event => {
  event.target.removeAttribute("aria-invalid");
  if (message === "rejected") status();
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  const input = byId("viewer-key");
  const submit = form.querySelector("button");
  if (submit.disabled) return;
  const key = input.value.trim();
  input.value = "";
  submit.disabled = true;
  form.setAttribute("aria-busy", "true");
  scene?.setPending(true);
  status("loading");
  try {
    const response = await fetch(`${workerOrigin}/me`, {
      headers: { Authorization: `Bearer ${key}` },
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
    });
    if (response.status === 401) {
      input.setAttribute("aria-invalid", "true");
      input.focus({ preventScroll: true });
      return status("rejected");
    }
    if (!response.ok) return status("unavailable");
    await open(await response.json());
    status();
  } catch {
    status("unavailable");
  } finally {
    submit.disabled = false;
    form.removeAttribute("aria-busy");
    scene?.setPending(false);
  }
});

const sceneReady = import("./scene.js").then(({ mountScene }) => {
  scene = mountScene({
    host: byId("stage"), jar, target: byId("scene-target"), activeBrews: byId("brews"),
    labelList: byId("bean-buttons"), onSelect: select, onExplore: () => setBrowsing(true),
    onAvailability: available => { if (session) setFallback(!available); },
    onEntered: finishRelease,
  });
  scene.setPending(form.hasAttribute("aria-busy"));
}).catch(error => {
  console.warn("Could not start the My Page scene.", error);
});
renderLanguage();
