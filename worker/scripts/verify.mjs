import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

const [worker, site, authorFile, otherFile] = process.argv.slice(2);
const author = JSON.parse(await readFile(authorFile));
const other = JSON.parse(await readFile(otherFile));
const mcp = new URL("/mcp", worker);

async function rpc(method, params, writer, fail = false) {
  const headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
  if (writer) headers.Authorization = "Bearer " + writer;
  const response = await fetch(mcp, {
    method: "POST", headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  assert.equal(response.status, 200);
  const body = await response.text();
  const payload = JSON.parse(response.headers.get("content-type").includes("text/event-stream")
    ? body.split("\n").find(line => line.startsWith("data: ")).slice(6) : body);
  if (fail) {
    assert.ok(payload.error || payload.result?.isError);
    return;
  }
  assert.ok(!payload.error && !payload.result?.isError, "MCP rejected " + method);
  return payload.result;
}

async function tool(name, args, writer, fail) {
  const value = await rpc("tools/call", { name, arguments: args }, writer, fail);
  return value && JSON.parse(value.content[0].text);
}

const id = randomUUID();
const otherId = randomUUID();
const primary = randomUUID();
const keep = randomUUID();
const empty = randomUUID();
const finished = randomUUID();
const text = "I delayed the customer rollout because nobody was scheduled to handle support that weekend.";
const changed = text + " We still shipped an internal preview.";
const marker = "Private to another author: we paused for the migration instead.";
const save = (bean, approved_text, expected_revision, auth) => tool("save_bean", {
  id: bean, approved_text, expected_revision,
}, auth);
const linkToken = response => new URL(response.url).hash.slice(1);
const read = (token, mode = "content") => tool("read_brew", { token, mode });
const manage = (id, action, key = author.writer) => tool("manage_brew", { id, action }, key);

assert.deepEqual((await rpc("tools/list", {})).tools.map(t => t.name).sort(), ["finish_brew", "read_brew"]);
assert.equal((await rpc("tools/list", {}, author.writer)).tools.length, 5);
assert.deepEqual(await tool("list_brews", { limit: 0 }, author.writer), { brews: [] });
await tool("save_bean", { id, approved_text: text, expected_revision: 0 }, undefined, true);

const emptyLink = linkToken(await tool("create_brew", { id: empty }, author.writer));
assert.deepEqual(await read(emptyLink), { state: "active", display_name: author.display_name, beans: [] });
assert.equal((await save(id, text, 0, author.writer)).revision, 1);
assert.equal((await save(id, text, 0, author.writer)).revision, 1);
assert.equal((await save(id, "unapproved alternative", 0, author.writer)).state, "conflict");
assert.equal((await save(otherId, marker, 0, other.writer)).revision, 1);

const invite = await tool("create_brew", { id: primary, label: "Private label" }, author.writer);
assert.equal(new URL(invite.url).origin, site);
const invitation = linkToken(invite);
const spare = linkToken(await tool("create_brew", { id: keep }, author.writer));
assert.equal((await tool("create_brew", { id: keep }, author.writer)).url_available, false);
assert.deepEqual(await tool("create_brew", { id: keep }, other.writer), { state: "conflict" });
assert.equal((await manage(primary, "deactivate", other.writer)).state, "unavailable");
assert.deepEqual(await read(invitation, "status"), { state: "active" });
assert.deepEqual(await read(invitation), {
  state: "active", display_name: author.display_name, beans: [{ id, approved_text: text }],
});
await save(id, changed, 1, author.writer);
assert.equal((await read(invitation)).beans.find(b => b.id === id).approved_text, changed);
assert.equal((await read(spare)).state, "active");

const me = new URL("/me", worker);
const preflight = await fetch(me, {
  method: "OPTIONS",
  headers: { Origin: site, "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "Authorization" },
});
assert.equal(preflight.status, 204);
assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), site);
assert.equal(preflight.headers.get("Access-Control-Allow-Headers"), "Authorization");
const getMe = (key, origin = site) => fetch(me, { headers: { Origin: origin, Authorization: "Bearer " + key } });
assert.equal((await getMe(invitation)).status, 401);
assert.equal((await getMe(author.writer)).status, 401);
assert.equal((await getMe(author.viewer, "https://example.com")).headers.get("Access-Control-Allow-Origin"), null);
const privateResponse = await getMe(author.viewer);
assert.equal(privateResponse.status, 200);
const page = await privateResponse.json();
assert.ok(page.beans.some(b => b.approved_text === changed));
assert.ok(page.brews.some(r => r.label === "Private label" && r.state === "active"));
assert.ok(!JSON.stringify(page).includes(invitation));

await manage(primary, "deactivate");
assert.deepEqual(await read(invitation), { state: "inactive" });
assert.equal((await read(spare)).state, "active");
await manage(primary, "reactivate");
assert.equal((await read(invitation)).state, "active");
assert.equal((await tool("finish_brew", { token: invitation })).state, "active");
const closeable = linkToken(await tool("create_brew", { id: finished, close_on_finish: true }, author.writer));
assert.equal((await tool("finish_brew", { token: closeable })).state, "inactive");
assert.deepEqual(await read(closeable), { state: "inactive" });
for (const link of [primary, keep, empty, finished]) await manage(link, "delete");
assert.deepEqual(await read(invitation), { state: "unavailable" });
console.log("Passed MCP owner/guest isolation, revision retry, live edit, link recovery/state, role separation, and My Page CORS.");
