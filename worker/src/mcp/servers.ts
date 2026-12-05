import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { GUEST_TOKEN_PATTERN } from "../auth/crypto";
import {
  LIMITS,
  createBrew,
  deleteBean,
  finishBrew,
  fitsBeanByteLimit,
  getBean,
  listBeans,
  listBrews,
  manageBrew,
  readBrew,
  saveBean,
  whoami,
} from "../domain/store";
import type { AppEnv } from "../env";

const uuidSchema = z.uuid();
const guestTokenSchema = z.string().regex(GUEST_TOKEN_PATTERN);
const approvedTextSchema = z.string().min(1).max(LIMITS.MAX_BEAN_TEXT_CHARS).refine(v => v.trim().length > 0 && fitsBeanByteLimit(v));
const titleSchema = z.string().trim().min(1).max(LIMITS.MAX_TITLE_CHARS);
const summarySchema = z.string().trim().min(1).max(LIMITS.MAX_SUMMARY_CHARS);
const tagsSchema = z.array(z.string().trim().min(1).max(LIMITS.MAX_TAG_CHARS)).max(LIMITS.MAX_TAGS_PER_BEAN);
const contextKindSchema = z.enum(["decision", "experience", "principle", "thought"]);

function toolResult(value: object, isError = false) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value) }], isError };
}

async function runTool(operation: () => Promise<object>) {
  try {
    return toolResult(await operation());
  } catch {
    return toolResult({ error: "operation_failed" }, true);
  }
}

/**
 * Physically isolated Guest MCP server (/mcp/guest).
 * Exposes ONLY read_brew and finish_brew; never registers any author tools.
 */
export function makeGuestMcpServer(env: AppEnv) {
  const server = new McpServer({ name: "coffee-chat-guest", version: "1.0.0" });
  const db = env.DB;

  server.registerTool("read_brew", {
    description: "Read invitation state, a paginated Bean metadata index, or approved Bean contents for an active invitation.",
    inputSchema: {
      token: guestTokenSchema,
      mode: z.enum(["status", "index", "content"]),
      bean_ids: z.array(uuidSchema).min(1).max(LIMITS.CONTENT_BATCH_MAX_IDS).optional(),
      cursor: z.string().max(32).optional(),
      limit: z.number().int().min(1).max(LIMITS.INDEX_PAGE_MAX).optional(),
    },
    annotations: { readOnlyHint: true },
  }, input => runTool(() => readBrew(db, input.token, input.mode, {
    bean_ids: input.bean_ids,
    cursor: input.cursor,
    limit: input.limit,
  })));

  server.registerTool("finish_brew", {
    description: "Finish this invitation only when the guest explicitly ends the conversation.",
    inputSchema: { token: guestTokenSchema },
  }, input => runTool(() => finishBrew(db, input.token)));

  return server;
}

/**
 * Physically isolated Author MCP server (/mcp/author).
 * Always scoped strictly to the verified OAuth 2.1 / PAT / legacy writer owner ID.
 */
export function makeAuthorMcpServer(env: AppEnv, ownerId: string, scopes: string[]) {
  const server = new McpServer({ name: "coffee-chat-author", version: "1.0.0" });
  const db = env.DB;
  const hasScope = (scope: string) => scopes.includes(scope);

  server.registerTool("whoami", {
    description: "Verify author authentication and return your approved display name, Bean/Brew summary, and My Page URL.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, () => runTool(() => whoami(db, ownerId, env.WEB_ORIGIN)));

  server.registerTool("list_beans", {
    description: "List your Beans sorted newest-first with titles, summaries, tags, visibility, and revisions.",
    inputSchema: {
      limit: z.number().int().min(1).max(100).optional(),
      cursor: z.string().max(32).optional(),
      tag: z.string().trim().min(1).max(LIMITS.MAX_TAG_CHARS).optional(),
      visibility: z.enum(["shared", "archived", "all"]).optional(),
      include_text: z.boolean().optional(),
    },
    annotations: { readOnlyHint: true },
  }, input => runTool(async () => {
    if (!hasScope("beans:read")) return { error: "insufficient_scope" };
    return listBeans(db, ownerId, {
      limit: input.limit,
      offset: input.cursor ? Math.max(Number.parseInt(input.cursor, 10) || 0, 0) : 0,
      tag: input.tag,
      visibility: input.visibility ?? "all",
      includeText: input.include_text ?? false,
    });
  }));

  server.registerTool("get_bean", {
    description: "Read the full approved wording of one of your Beans, or inspect a historical revision.",
    inputSchema: {
      id: uuidSchema,
      revision: z.number().int().min(1).optional(),
    },
    annotations: { readOnlyHint: true },
  }, input => runTool(async () => {
    if (!hasScope("beans:read")) return { error: "insufficient_scope" };
    return getBean(db, ownerId, input.id, input.revision);
  }));

  server.registerTool("save_bean", {
    description: "Save exact wording explicitly approved by the author. Use expected_revision=0 for a new Bean.",
    inputSchema: {
      id: uuidSchema,
      approved_text: approvedTextSchema,
      expected_revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER - 1),
      title: titleSchema.optional(),
      summary: summarySchema.optional(),
      tags: tagsSchema.optional(),
      context_kind: contextKindSchema.optional(),
      visibility: z.enum(["shared", "archived"]).optional(),
    },
  }, input => runTool(async () => {
    if (!hasScope("beans:write")) return { error: "insufficient_scope" };
    return saveBean(db, ownerId, {
      id: input.id,
      approved_text: input.approved_text,
      expected_revision: input.expected_revision,
      title: input.title,
      summary: input.summary,
      tags: input.tags,
      context_kind: input.context_kind,
      visibility: input.visibility,
      source: "roast_mcp",
    });
  }));

  server.registerTool("delete_bean", {
    description: "Archive a Bean out of active Brews or permanently delete it. Requires current expected_revision.",
    inputSchema: {
      id: uuidSchema,
      expected_revision: z.number().int().min(1),
      mode: z.enum(["archive", "permanent"]),
    },
  }, input => runTool(async () => {
    if (!hasScope("beans:write")) return { error: "insufficient_scope" };
    return deleteBean(db, ownerId, input.id, input.expected_revision, input.mode);
  }));

  server.registerTool("create_brew", {
    description: "Create a shareable Brew invitation link. Supply a pre-generated UUID and keep it for retries. The URL is returned once.",
    inputSchema: {
      id: uuidSchema,
      label: z.string().trim().min(1).max(100).optional(),
      note_for_guest: z.string().trim().min(1).max(240).optional(),
      close_on_finish: z.boolean().optional(),
      expires_in_days: z.number().int().min(1).max(365).optional(),
    },
  }, input => runTool(async () => {
    if (!hasScope("brews:manage")) return { error: "insufficient_scope" };
    return createBrew(db, ownerId, env.WEB_ORIGIN, {
      id: input.id,
      label: input.label ?? null,
      note_for_guest: input.note_for_guest ?? null,
      close_on_finish: input.close_on_finish ?? false,
      expires_in_days: input.expires_in_days ?? null,
    });
  }));

  server.registerTool("list_brews", {
    description: "List your Brew invitations sorted newest-first. Use limit=0 for a lightweight auth probe.",
    inputSchema: {
      limit: z.number().int().min(0).max(100).optional(),
      cursor: z.string().max(32).optional(),
      state: z.enum(["all", "active", "inactive", "expired"]).optional(),
    },
    annotations: { readOnlyHint: true },
  }, input => runTool(async () => {
    if (!hasScope("brews:manage") && input.limit !== 0) return { error: "insufficient_scope" };
    return listBrews(db, ownerId, {
      limit: input.limit,
      offset: input.cursor ? Math.max(Number.parseInt(input.cursor, 10) || 0, 0) : 0,
      state: input.state ?? "all",
    });
  }));

  server.registerTool("manage_brew", {
    description: "Deactivate, reactivate, update metadata/expiry, or permanently delete one of your Brew invitations by ID.",
    inputSchema: {
      id: uuidSchema,
      action: z.enum(["deactivate", "reactivate", "update", "delete"]),
      label: z.string().trim().max(100).nullable().optional(),
      note_for_guest: z.string().trim().max(240).nullable().optional(),
      close_on_finish: z.boolean().optional(),
      expires_in_days: z.number().int().min(0).max(365).nullable().optional(),
    },
  }, input => runTool(async () => {
    if (!hasScope("brews:manage")) return { error: "insufficient_scope" };
    return manageBrew(db, ownerId, input.id, input.action, {
      label: input.label,
      note_for_guest: input.note_for_guest,
      close_on_finish: input.close_on_finish,
      expires_in_days: input.expires_in_days,
    });
  }));

  return server;
}
