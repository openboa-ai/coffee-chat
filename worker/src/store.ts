export type Bean = { id: string; approved_text: string; revision: number; updated_at: string };
type Brew = { id: string; label: string | null; active: number; close_on_finish: number };
type LinkedBean = { active: number; display_name: string; bean_id: string | null; approved_text: string | null };

const beanColumns = "id, approved_text, revision, updated_at";
const brewColumns = "id, label, active, close_on_finish";
const encoder = new TextEncoder();

export const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function authenticate(db: D1Database, request: Request, role: "writer" | "viewer") {
  const token = request.headers.get("Authorization")?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i)?.[1];
  if (!token) return Promise.resolve(null);
  const column = role === "writer" ? "writer_digest" : "viewer_digest";
  return digest(token).then(hash => db.prepare(`SELECT id, display_name FROM authors WHERE ${column} = ?`)
    .bind(hash).first<{ id: string; display_name: string }>());
}

function beanQuery(db: D1Database, owner: string) {
  return db.prepare(`SELECT ${beanColumns} FROM beans WHERE owner_id = ? ORDER BY id`).bind(owner);
}

function brewQuery(db: D1Database, owner: string) {
  return db.prepare(`SELECT ${brewColumns} FROM brews WHERE owner_id = ? ORDER BY id`).bind(owner);
}

function serializeBrew(row: Brew) {
  return {
    id: row.id, label: row.label, state: row.active ? "active" : "inactive",
    close_on_finish: Boolean(row.close_on_finish),
  };
}

export async function listBeans(db: D1Database, owner: string) {
  return { beans: (await beanQuery(db, owner).all<Bean>()).results };
}

export async function listBrews(db: D1Database, owner: string, limit?: number) {
  if (limit === 0) return { brews: [] };
  const statement = limit === undefined ? brewQuery(db, owner)
    : db.prepare(`SELECT ${brewColumns} FROM brews WHERE owner_id = ? ORDER BY id LIMIT ?`).bind(owner, limit);
  return { brews: (await statement.all<Brew>()).results.map(serializeBrew) };
}

export async function readMyPage(db: D1Database, owner: { id: string; display_name: string }) {
  const [beans, brews] = await db.batch<Bean | Brew>([beanQuery(db, owner.id), brewQuery(db, owner.id)]);
  return {
    display_name: owner.display_name,
    beans: beans.results as Bean[],
    brews: (brews.results as Brew[]).map(serializeBrew),
  };
}

export async function saveBean(db: D1Database, owner: string, id: string, text: string, expected: number) {
  const statement = expected === 0
    ? db.prepare(`INSERT INTO beans (owner_id, id, approved_text, revision) VALUES (?, ?, ?, 1)
      ON CONFLICT (owner_id, id) DO NOTHING RETURNING ${beanColumns}`).bind(owner, id, text)
    : db.prepare(`UPDATE beans SET approved_text = ?, revision = revision + 1, updated_at = CURRENT_TIMESTAMP
      WHERE owner_id = ? AND id = ? AND revision = ? RETURNING ${beanColumns}`).bind(text, owner, id, expected);
  const saved = await statement.first<Bean>();
  if (saved) return { state: "saved", id, revision: saved.revision };
  const current = await db.prepare(`SELECT ${beanColumns} FROM beans WHERE owner_id = ? AND id = ?`)
    .bind(owner, id).first<Bean>();
  if (current?.revision === expected + 1 && current.approved_text === text) {
    return { state: "saved", id, revision: current.revision };
  }
  return { state: "conflict", id };
}

export async function createBrew(
  db: D1Database, owner: string, webOrigin: string, id: string, label: string | null, closeOnFinish: boolean,
) {
  const token = newToken();
  const hash = await digest(token);
  const inserted = await db.prepare(`INSERT INTO brews (id, owner_id, token_digest, label, close_on_finish) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (id) DO NOTHING RETURNING id`).bind(id, owner, hash, label, Number(closeOnFinish)).first();
  if (inserted) return { id, state: "active", url: new URL(`/brew/#${token}`, webOrigin).href };

  const existing = await db.prepare(`SELECT ${brewColumns} FROM brews WHERE id = ? AND owner_id = ?`)
    .bind(id, owner).first<Brew>();
  if (existing?.label === label && Boolean(existing.close_on_finish) === closeOnFinish) {
    return { ...serializeBrew(existing), url_available: false };
  }
  return { state: "conflict" };
}

export async function manageBrew(db: D1Database, owner: string, id: string, action: "deactivate" | "reactivate" | "delete") {
  if (action === "delete") {
    const deleted = await db.prepare("DELETE FROM brews WHERE id = ? AND owner_id = ? RETURNING id").bind(id, owner).first();
    return { state: deleted ? "deleted" : "unavailable" };
  }
  const result = await db.prepare(`UPDATE brews SET active = ? WHERE id = ? AND owner_id = ? RETURNING ${brewColumns}`)
    .bind(action === "reactivate" ? 1 : 0, id, owner).first<Brew>();
  return result ? serializeBrew(result) : { state: "unavailable" };
}

export async function readBrew(db: D1Database, token: string, mode: "status" | "content") {
  const hash = await digest(token);
  if (mode === "status") {
    const link = await db.prepare("SELECT active FROM brews WHERE token_digest = ?").bind(hash).first<{ active: number }>();
    return { state: link ? (link.active ? "active" : "inactive") : "unavailable" };
  }

  const { results } = await db.prepare(`SELECT r.active, a.display_name, b.id AS bean_id, b.approved_text
    FROM brews AS r JOIN authors AS a ON a.id = r.owner_id
    LEFT JOIN beans AS b ON b.owner_id = r.owner_id AND r.active = 1
    WHERE r.token_digest = ? ORDER BY b.id`).bind(hash).all<LinkedBean>();
  if (!results.length) return { state: "unavailable" };
  if (!results[0].active) return { state: "inactive" };
  const result = {
    state: "active",
    display_name: results[0].display_name,
    beans: results.flatMap(row => row.bean_id === null ? [] : [{ id: row.bean_id, approved_text: row.approved_text }]),
  };
  if (encoder.encode(JSON.stringify(result)).length > 32_000) {
    return { state: "active", error: "library_too_large" };
  }
  return result;
}

export async function finishBrew(db: D1Database, token: string) {
  const hash = await digest(token);
  const row = await db.prepare(`UPDATE brews SET active = 0
    WHERE token_digest = ? AND active = 1 AND close_on_finish = 1 RETURNING active`).bind(hash).first();
  return row ? { state: "inactive" } : readBrew(db, token, "status");
}
