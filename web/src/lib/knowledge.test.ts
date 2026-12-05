import { describe, expect, it } from "vitest";
import { buildConnectedKnowledgeBase, extractKeywords } from "./knowledge";
import { buildAuthorConnectPrompt, buildGuestInvitePrompt, buildInstallPrompt } from "./prompts";

describe("Coffee Chat Web Knowledge & Prompt Utilities", () => {
  it("strips Korean particles and connects Beans by shared tags and normalized terms", () => {
    const kws = extractKeywords("배포를 미룬 이유는 온콜에서 대응할 인력이 없었기 때문이다");
    expect(kws.has("배포")).toBe(true);
    expect(kws.has("온콜")).toBe(true);

    const graph = buildConnectedKnowledgeBase([
      {
        id: "b1",
        title: "금요일 배포 연기",
        summary: "온콜 대응 부재로 월요일로 배포를 미룸",
        approved_text: "# 금요일 배포 연기\n주말 온콜 대응이 없어 배포를 미뤘다.",
        tags: ["reliability"],
        context_kind: "decision",
        visibility: "shared",
        revision: 1,
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
      {
        id: "b2",
        title: "온콜 런북 정비",
        summary: "장애 대응 속도를 높이기 위해 온콜 문서를 정리",
        approved_text: "# 온콜 런북 정비\n신뢰성 확보를 위해 온콜 절차를 단순화했다.",
        tags: ["reliability"],
        context_kind: "experience",
        visibility: "shared",
        revision: 1,
        created_at: "2026-12-02T00:00:00Z",
        updated_at: "2026-12-02T00:00:00Z",
      },
    ]);

    expect(graph[0].connections).toHaveLength(1);
    expect(graph[0].connections[0].id).toBe("b2");
    expect(graph[0].connections[0].keywords).toContain("reliability");
  });

  it("keeps copyable prompts ultra-short (1-2 lines) pointing to the official repo and START.md", () => {
    const installKo = buildInstallPrompt("ko");
    expect(installKo.split("\n")).toHaveLength(1);
    expect(installKo).toContain("https://github.com/openboa-ai/coffee-chat");

    const inviteEn = buildGuestInvitePrompt("en", "https://coffee-chat.openboa.workers.dev/brew/#" + "A".repeat(43));
    expect(inviteEn.split("\n")).toHaveLength(2);
    expect(inviteEn).toContain("START.md");
    expect(inviteEn).not.toContain("coffee-chat-v0.1.0");

    const authorKo = buildAuthorConnectPrompt("ko");
    expect(authorKo.split("\n")).toHaveLength(1);
    expect(authorKo).toContain("START.md");
  });
});
