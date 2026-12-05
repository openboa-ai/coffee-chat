import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import {
  authenticate, createBrew, finishBrew, listBeans, listBrews,
  manageBrew, readBrew, readMyPage, saveBean, tokenPattern,
} from "./store";

const id = z.uuid();
const token = z.string().regex(tokenPattern);
const approvedText = z.string().min(1).max(6000).refine(text => text.trim().length > 0);
const noStore = { "Cache-Control": "no-store" };

function result(value: object, isError = false) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value) }], isError };
}

async function run(operation: () => Promise<object>) {
  try {
    return result(await operation());
  } catch {
    return result({ error: "operation_failed" }, true);
  }
}

function makeServer(env: Env, owner?: string) {
  const server = new McpServer({ name: "coffee-chat", version: "0.1.0" });
  const db = env.DB;
  if (!owner) {
    server.registerTool("read_brew", {
      description: "Read the current invitation state or the active author's approved Beans.",
      inputSchema: { token, mode: z.enum(["status", "content"]) },
      annotations: { readOnlyHint: true },
    }, input => run(() => readBrew(db, input.token, input.mode)));
    server.registerTool("finish_brew", {
      description: "Finish this invitation after the guest explicitly ends the conversation.",
      inputSchema: { token },
    }, input => run(() => finishBrew(db, input.token)));
    return server;
  }

  server.registerTool("list_beans", {
    description: "List the authenticated author's approved Beans and revisions.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, () => run(() => listBeans(db, owner)));
  server.registerTool("save_bean", {
    description: "Save exact wording explicitly approved by the author for sharing. Use revision zero for a new Bean.",
    inputSchema: { id, approved_text: approvedText, expected_revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER - 1) },
  }, input => run(() => saveBean(db, owner, input.id, input.approved_text, input.expected_revision)));
  server.registerTool("create_brew", {
    description: "Create a shareable link. Supply a new UUID and keep that ID for recovery. The URL is returned once.",
    inputSchema: { id, label: z.string().trim().min(1).max(100).optional(), close_on_finish: z.boolean().optional() },
  }, input => run(() => createBrew(db, owner, env.WEB_ORIGIN, input.id, input.label ?? null, input.close_on_finish ?? false)));
  server.registerTool("list_brews", {
    description: "List this author's invitation IDs and states. Use limit=0 to verify owner access without loading records.",
    inputSchema: { limit: z.number().int().min(0).max(100).optional() },
    annotations: { readOnlyHint: true },
  }, input => run(() => listBrews(db, owner, input.limit)));
  server.registerTool("manage_brew", {
    description: "Deactivate, reactivate, or delete this author's invitation by its management ID.",
    inputSchema: { id, action: z.enum(["deactivate", "reactivate", "delete"]) },
  }, input => run(() => manageBrew(db, owner, input.id, input.action)));
  return server;
}

async function myPage(request: Request, env: Env) {
  const origin = request.headers.get("Origin");
  const headers = new Headers({ ...noStore, Vary: "Origin" });
  if (origin === env.WEB_ORIGIN) headers.set("Access-Control-Allow-Origin", origin);
  if (request.method === "OPTIONS") {
    if (origin !== env.WEB_ORIGIN) return new Response(null, { status: 403, headers });
    headers.set("Access-Control-Allow-Methods", "GET");
    headers.set("Access-Control-Allow-Headers", "Authorization");
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== "GET") {
    headers.set("Allow", "GET, OPTIONS");
    return new Response(null, { status: 405, headers });
  }
  try {
    const owner = await authenticate(env.DB, request, "viewer");
    if (!owner) return Response.json({ error: "invalid_viewer_key" }, { status: 401, headers });
    return Response.json(await readMyPage(env.DB, owner), { headers });
  } catch {
    return Response.json({ error: "operation_failed" }, { status: 503, headers });
  }
}

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    if (path === "/me") return myPage(request, env);
    if (path !== "/mcp") return new Response("Not found", { status: 404 });
    try {
      const owner = request.headers.has("Authorization") ? await authenticate(env.DB, request, "writer") : null;
      if (request.headers.has("Authorization") && !owner) {
        return Response.json({ error: "invalid_writer_key" }, { status: 401, headers: noStore });
      }
      const handle = createMcpHandler(() => makeServer(env, owner?.id), { corsOptions: false });
      const response = await handle(request, env, ctx);
      const headers = new Headers(response.headers);
      headers.set("Cache-Control", "no-store");
      return new Response(response.body, { status: response.status, headers });
    } catch {
      return Response.json({ error: "operation_failed" }, { status: 503, headers: noStore });
    }
  },
} satisfies ExportedHandler<Env>;
