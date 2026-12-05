import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const [mode, displayName, directory] = process.argv.slice(2);
if (!["--local", "--remote"].includes(mode) || !displayName?.trim() || !directory) {
  console.error("Usage: node scripts/provision.mjs --local|--remote 'Approved display name' OUTPUT_DIRECTORY");
  process.exit(2);
}

const worker = fileURLToPath(new URL("../", import.meta.url));
const output = resolve(directory);
mkdirSync(output, { mode: 0o700 });

const authorId = randomUUID();
const writer = randomBytes(32).toString("base64url");
const viewer = randomBytes(32).toString("base64url");
const digest = token => createHash("sha256").update(token).digest("hex");
const quote = text => "'" + text.replaceAll("'", "''") + "'";

writeFileSync(resolve(output, "credentials.json"), JSON.stringify({
  author_id: authorId, display_name: displayName, writer, viewer,
}, null, 2) + "\n", { mode: 0o600, flag: "wx" });

const sql = resolve(output, "author.sql");
writeFileSync(sql,
  "INSERT INTO authors (id, display_name, writer_digest, viewer_digest) VALUES (" +
  [authorId, displayName, digest(writer), digest(viewer)].map(quote).join(", ") + ");\n",
  { mode: 0o600, flag: "wx" });

const provision = spawnSync(resolve(worker, "node_modules/.bin/wrangler"),
  ["d1", "execute", "coffee-chat-db", mode, "--file", sql], { cwd: worker, stdio: "inherit" });
if (provision.status !== 0) {
  console.error("Provisioning failed. The output directory holds the credentials and SQL needed to retry safely.");
  process.exit(1);
}
console.log("Author provisioned. Pass credentials privately from " + output);
