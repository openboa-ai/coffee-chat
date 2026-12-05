export type Locale = "ko" | "en";

export const REPO_URL = "https://github.com/openboa-ai/coffee-chat";
export const START_URL = "https://github.com/openboa-ai/coffee-chat/blob/main/START.md";
export const GUEST_TOKEN_REGEX = /^[A-Za-z0-9_-]{43}$/;

export function buildInstallPrompt(locale: Locale): string {
  return locale === "ko"
    ? `${REPO_URL} 보고 내 에이전트에 Coffee Chat 설정해줘.`
    : `Read ${REPO_URL} and set up Coffee Chat in my agent.`;
}

export function buildGuestInvitePrompt(locale: Locale, inviteUrl: string): string {
  return locale === "ko"
    ? `${START_URL} 따라 이 커피챗 열어줘.\n${inviteUrl}`
    : `Follow ${START_URL} to open this Coffee Chat:\n${inviteUrl}`;
}

export function buildAuthorConnectPrompt(locale: Locale): string {
  return locale === "ko"
    ? `${START_URL} 보고 Coffee Chat 작성자 모드 연결해줘.`
    : `Follow ${START_URL} to connect Coffee Chat as an author.`;
}

export function getManualCliSnippet(webOrigin: string): string {
  return [
    "# Codex (Desktop / CLI)",
    "codex plugin marketplace add openboa-ai/coffee-chat",
    "codex plugin add coffee-chat@openboa",
    "",
    "# Author write access (OAuth 2.1)",
    `codex mcp add coffee_chat_owner --url ${webOrigin}/mcp/author`,
    "codex mcp login coffee_chat_owner",
  ].join("\n");
}

export function getManualMcpJsonSnippet(webOrigin: string): string {
  return JSON.stringify({
    mcpServers: {
      coffee_chat_guest: { url: `${webOrigin}/mcp/guest` },
      coffee_chat_owner: { url: `${webOrigin}/mcp/author` },
    },
  }, null, 2);
}
