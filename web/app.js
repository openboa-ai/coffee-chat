import { workerOrigin } from "./config.js";

const en = {
  myPage: "My Page", headline: "What tipped your decision?",
  summary: "Ask a peer’s AI about a choice they made at work. The answer comes from experiences they chose to share.",
  install: "Copy Codex install prompt", paste: "Paste the prompt into your own Codex.",
  question: "“What made you wait to ship?”",
  answer: "“We had a rollback plan, but no one from support was on call that weekend.”",
  invitation: "Your coffee chat invitation",
  guestIntro: "Copy this invitation and paste it into your own Codex to start.",
  handoff: "Copy invitation for Codex", invalidLink: "This link is incomplete. Ask the sender for the full invitation.",
  ownerIntro: "View the Beans you approved and the links you created. Manage links in Codex.",
  viewerKey: "My Page access key", view: "View my records", beans: "Approved Beans", brews: "Brew links",
  noBeans: "No approved Beans yet.", noBrews: "No links yet.", unnamed: "Unlabeled link",
  active: "Active", inactive: "Inactive", finish: "Closes when the guest ends the chat",
  copied: "Copied. Paste it into Codex.", clipboard: "Clipboard unavailable. Copy the selected text below.",
  loading: "Loading…", loaded: "Records loaded.", rejected: "The access key was rejected.", unavailable: "Could not load records. Try again.",
};
const ko = {
  myPage: "내 페이지", headline: "그때 왜 그렇게 결정했어요?",
  summary: "동료가 일하면서 내린 선택을 그 사람의 AI에게 물어보세요. 동료가 공유를 승인한 경험으로 답합니다.",
  install: "Codex 설치 프롬프트 복사", paste: "복사한 프롬프트를 내 Codex에 붙여넣으세요.",
  question: "“왜 배포를 미뤘어요?”",
  answer: "“롤백 계획은 있었지만, 그 주말에는 고객 문제에 대응할 사람이 없었어요.”",
  invitation: "커피챗 초대가 도착했어요",
  guestIntro: "초대를 복사해 내 Codex에 붙여넣으면 커피챗을 시작할 수 있어요.",
  handoff: "Codex에 보낼 초대 복사", invalidLink: "링크가 완전하지 않습니다. 보낸 사람에게 전체 초대 링크를 요청하세요.",
  ownerIntro: "승인한 Bean과 발급한 링크를 확인하세요. 링크는 Codex에서 관리할 수 있습니다.",
  viewerKey: "내 페이지 조회 키", view: "내 기록 보기", beans: "승인한 Bean", brews: "Brew 링크",
  noBeans: "아직 승인한 Bean이 없습니다.", noBrews: "아직 발급한 링크가 없습니다.", unnamed: "라벨 없는 링크",
  active: "활성", inactive: "비활성", finish: "게스트가 대화를 끝내면 닫힘",
  copied: "복사했습니다. Codex에 붙여넣으세요.", clipboard: "클립보드를 쓸 수 없습니다. 아래에서 선택된 문구를 복사하세요.",
  loading: "불러오는 중…", loaded: "기록을 불러왔습니다.", rejected: "조회 키가 올바르지 않습니다.", unavailable: "기록을 불러올 수 없습니다. 다시 시도하세요.",
};
const languageButton = document.querySelector("#language");
const feedback = document.querySelector("#feedback");
const invitationPage = document.body.dataset.page === "brew";
const installCommands = "codex plugin marketplace add openboa-ai/coffee-chat --ref coffee-chat-v0.1.0\ncodex plugin add coffee-chat@openboa";
let language = new URLSearchParams(location.search).get("lang") || (navigator.language.startsWith("ko") ? "ko" : "en");
let ownerRecords;
let feedbackId;
const copyFallback = document.createElement("textarea");
copyFallback.hidden = true;
copyFallback.readOnly = true;
feedback.after(copyFallback);

function t(id) {
  return (language === "ko" ? ko : en)[id];
}

function announce(id) {
  feedbackId = id;
  feedback.textContent = t(id);
}

function render() {
  document.documentElement.lang = language === "ko" ? "ko" : "en";
  if (languageButton) languageButton.textContent = language === "ko" ? "English" : "한국어";
  document.querySelectorAll("[data-i18n]").forEach(element => {
    element.textContent = t(element.dataset.i18n);
  });
  if (feedbackId) feedback.textContent = t(feedbackId);
  if (ownerRecords) renderRecords();
}

languageButton?.addEventListener("click", () => {
  language = language === "ko" ? "en" : "ko";
  const url = new URL(location.href);
  url.searchParams.set("lang", language);
  history.replaceState(null, "", url);
  render();
});

function readInviteToken() {
  const token = location.hash.slice(1);
  return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : "";
}

function promptFor(kind) {
  if (kind === "install") {
    return language === "ko"
      ? `내 Codex에 OpenBoa의 공식 Coffee Chat 플러그인을 설치해줘. 이미 설치했다면 그대로 사용해줘. CLI를 사용할 수 있다면 다음 명령을 사용해줘. 새 대화가 필요하면 알려줘.\n\n${installCommands}`
      : `Install OpenBoa’s official Coffee Chat plugin in my Codex. Reuse it if installed. If the Codex CLI is available, run the commands below. Tell me if I should open a new chat.\n\n${installCommands}`;
  }
  const token = readInviteToken();
  if (!token) return "";
  const link = `${location.origin}/brew/#${token}`;
  return language === "ko"
    ? `이 Coffee Chat 초대를 열어줘. OpenBoa의 Coffee Chat 플러그인(coffee-chat@openboa)이 설치되어 있고 Brew를 사용할 수 있으면 게스트로 초대를 읽고 상대를 소개해줘. 플러그인이 없다면 설치가 필요한 이유를 짧게 말하고 설치할지 먼저 물어봐. 내가 동의하면 아래 명령으로 설치하고 이 초대로 이어가줘. 새 채팅이 필요하다면 같은 문구를 다시 붙여넣으라고 알려줘. 초대 링크는 Brew에서만 사용해줘.\n\n${link}\n\n${installCommands}`
    : `Open this Coffee Chat invitation. If OpenBoa’s Coffee Chat plugin (coffee-chat@openboa) is installed and Brew is available, use it as a guest and introduce the author. If the plugin is missing, briefly explain why it is needed and ask if I want to install it. After I agree, install it with the commands below and continue with this invitation. If a fresh chat is needed, ask me to paste this same prompt there. Use the invitation link only with Brew.\n\n${link}\n\n${installCommands}`;
}

async function copyPrompt(event) {
  const value = promptFor(event.currentTarget.dataset.copy);
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
    copyFallback.value = "";
    copyFallback.hidden = true;
    announce("copied");
  } catch {
    copyFallback.value = value;
    copyFallback.hidden = false;
    copyFallback.select();
    announce("clipboard");
  }
}

document.querySelectorAll("[data-copy]").forEach(button => button.addEventListener("click", copyPrompt));
if (invitationPage) {
  const invalidLink = document.querySelector("#invalid-link");
  const inviteButton = document.querySelector('[data-copy="invite"]');
  function renderInvitation() {
    const hasToken = Boolean(readInviteToken());
    invalidLink.hidden = hasToken;
    inviteButton.disabled = !hasToken;
  }

  window.addEventListener("hashchange", () => {
    renderInvitation();
    copyFallback.value = "";
    copyFallback.hidden = true;
    feedbackId = undefined;
    feedback.textContent = "";
  });
  renderInvitation();
}

function putItems(selector, items) {
  const list = document.querySelector(selector);
  list.replaceChildren(...items.map(text => {
    const item = document.createElement("li");
    item.textContent = text;
    return item;
  }));
}

function renderRecords() {
  document.querySelector("#author").textContent = ownerRecords.display_name;
  putItems("#beans", ownerRecords.beans.length ? ownerRecords.beans.map(bean => bean.approved_text) : [t("noBeans")]);
  const links = ownerRecords.brews.map(link => {
    const finish = link.close_on_finish ? ` · ${t("finish")}` : "";
    return `${link.label || t("unnamed")} · ${t(link.state)}${finish}\n${link.id}`;
  });
  putItems("#brews", links.length ? links : [t("noBrews")]);
  document.querySelector("#records").hidden = false;
}

const viewForm = document.querySelector("#view-form");
viewForm?.addEventListener("submit", async event => {
  event.preventDefault();
  const input = document.querySelector("#viewer-key");
  const submit = viewForm.querySelector("button");
  const key = input.value.trim();
  input.value = "";
  ownerRecords = undefined;
  document.querySelector("#records").hidden = true;
  document.querySelector("#author").textContent = "";
  document.querySelector("#beans").replaceChildren();
  document.querySelector("#brews").replaceChildren();
  submit.disabled = true;
  announce("loading");
  try {
    const response = await fetch(`${workerOrigin}/me`, {
      headers: { Authorization: `Bearer ${key}` },
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
    });
    if (response.status === 401) return announce("rejected");
    if (!response.ok) return announce("unavailable");
    ownerRecords = await response.json();
    renderRecords();
    announce("loaded");
  } catch {
    announce("unavailable");
  } finally {
    submit.disabled = false;
  }
});

render();
