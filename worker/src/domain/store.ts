import {
  GUEST_TOKEN_PATTERN,
  randomToken,
  sha256Hex,
} from "../auth/crypto";

export type ContextKind = "decision" | "experience" | "principle" | "thought";
export type BeanVisibility = "shared" | "archived";
export type BeanSource = "roast_mcp" | "web_mypage" | "migration";

export interface AuthorRecord {
  id: string;
  display_name: string;
  primary_email: string | null;
  linkedin_url: string | null;
  locale: "en" | "ko";
  onboarding_completed: number;
  created_at: string;
  updated_at: string;
}

export interface BeanRecord {
  id: string;
  title: string;
  summary: string;
  approved_text: string;
  tags: string[];
  context_kind: ContextKind;
  visibility: BeanVisibility;
  revision: number;
  created_at: string;
  updated_at: string;
}

export interface BeanIndexEntry {
  id: string;
  title: string;
  summary: string;
  tags: string[];
  context_kind: ContextKind;
  visibility?: BeanVisibility;
  revision: number;
  updated_at: string;
}

export interface BeanRevisionRecord {
  bean_id: string;
  revision: number;
  title: string;
  summary: string;
  approved_text: string;
  tags: string[];
  context_kind: ContextKind;
  source: BeanSource;
  approved_at: string;
}

export interface BrewSerialized {
  id: string;
  label: string | null;
  note_for_guest: string | null;
  state: "active" | "inactive" | "expired";
  close_on_finish: boolean;
  expires_at: string | null;
  read_count: number;
  last_read_at: string | null;
  created_at: string;
  updated_at: string;
}

interface BeanRow {
  id: string;
  title: string;
  summary: string;
  approved_text: string;
  tags_json: string;
  context_kind: ContextKind;
  visibility: BeanVisibility;
  revision: number;
  created_at: string;
  updated_at: string;
}

interface BrewRow {
  id: string;
  label: string | null;
  note_for_guest: string | null;
  active: number;
  close_on_finish: number;
  expires_at: string | null;
  read_count: number;
  last_read_at: string | null;
  created_at: string;
  updated_at: string;
}

const encoder = new TextEncoder();

export const LIMITS = {
  MAX_BEANS_PER_AUTHOR: 500,
  MAX_BREWS_PER_AUTHOR: 200,
  MAX_PATS_PER_AUTHOR: 20,
  MAX_GRANTS_PER_AUTHOR: 50,
  MAX_BEAN_TEXT_CHARS: 8000,
  MAX_TITLE_CHARS: 120,
  MAX_SUMMARY_CHARS: 300,
  MAX_TAGS_PER_BEAN: 5,
  MAX_TAG_CHARS: 32,
  FAST_PATH_MAX_BEANS: 12,
  FAST_PATH_MAX_BYTES: 16_000,
  CONTENT_BATCH_MAX_IDS: 10,
  CONTENT_BATCH_MAX_BYTES: 24_000,
  INDEX_PAGE_MAX: 50,
} as const;

export function deriveTitleAndSummary(approvedText: string, explicitTitle?: string, explicitSummary?: string) {
  const trimmed = approvedText.trim();
  const lines = trimmed.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const firstLine = lines[0] ?? "Untitled Bean";
  const headingMatch = firstLine.match(/^#{1,6}\s+(.+)$/);
  const derivedTitle = (headingMatch ? headingMatch[1] : firstLine).replace(/[*_`]/g, "").trim().slice(0, LIMITS.MAX_TITLE_CHARS) || "Untitled Bean";

  const title = explicitTitle?.trim()
    ? explicitTitle.trim().slice(0, LIMITS.MAX_TITLE_CHARS)
    : derivedTitle;

  const bodyLines = headingMatch ? lines.slice(1) : lines;
  const bodyFlat = (bodyLines.length ? bodyLines.join(" ") : trimmed).replace(/\s+/g, " ").trim();
  const derivedSummary = bodyFlat.slice(0, 220) || title;
  const summary = explicitSummary?.trim()
    ? explicitSummary.trim().slice(0, LIMITS.MAX_SUMMARY_CHARS)
    : derivedSummary;

  return { title, summary };
}

export function normalizeTags(tags?: string[]): string[] {
  if (!tags || !Array.isArray(tags)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const clean = raw.normalize("NFKC").trim().replace(/\s+/g, " ").slice(0, LIMITS.MAX_TAG_CHARS);
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= LIMITS.MAX_TAGS_PER_BEAN) break;
  }
  return out;
}

function parseTagsJson(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function serializeBean(row: BeanRow): BeanRecord {
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    approved_text: row.approved_text,
    tags: parseTagsJson(row.tags_json),
    context_kind: row.context_kind,
    visibility: row.visibility,
    revision: row.revision,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function serializeIndexEntry(row: BeanRow, includeVisibility = false): BeanIndexEntry {
  const entry: BeanIndexEntry = {
    id: row.id,
    title: row.title,
    summary: row.summary,
    tags: parseTagsJson(row.tags_json),
    context_kind: row.context_kind,
    revision: row.revision,
    updated_at: row.updated_at,
  };
  if (includeVisibility) entry.visibility = row.visibility;
  return entry;
}

export function computeBrewState(row: { active: number; expires_at: string | null }, nowMs = Date.now()): "active" | "inactive" | "expired" {
  if (!row.active) return "inactive";
  if (row.expires_at) {
    const expMs = Date.parse(row.expires_at);
    if (!Number.isNaN(expMs) && expMs <= nowMs) return "expired";
  }
  return "active";
}

export function serializeBrew(row: BrewRow, nowMs = Date.now()): BrewSerialized {
  return {
    id: row.id,
    label: row.label,
    note_for_guest: row.note_for_guest,
    state: computeBrewState(row, nowMs),
    close_on_finish: Boolean(row.close_on_finish),
    expires_at: row.expires_at,
    read_count: row.read_count,
    last_read_at: row.last_read_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export async function recordAuditEvent(
  db: D1Database,
  authorId: string | null,
  eventType: string,
  targetType?: string,
  targetId?: string,
  metadata: Record<string, string | number | boolean | null> = {},
): Promise<void> {
  await db.prepare(
    `INSERT INTO audit_events (id, author_id, event_type, target_type, target_id, metadata_json)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      crypto.randomUUID(),
      authorId,
      eventType,
      targetType ?? null,
      targetId ?? null,
      JSON.stringify(metadata),
    )
    .run();
}

export async function getAuthorById(db: D1Database, authorId: string): Promise<AuthorRecord | null> {
  return db.prepare(
    `SELECT id, display_name, primary_email, linkedin_url, locale, onboarding_completed, created_at, updated_at
     FROM authors WHERE id = ?`,
  )
    .bind(authorId)
    .first<AuthorRecord>();
}

export async function whoami(db: D1Database, authorId: string, webOrigin: string) {
  const author = await getAuthorById(db, authorId);
  if (!author) return { error: "author_not_found" };
  const nowIso = new Date().toISOString();
  const [counts, brewCount] = await db.batch<{ cnt: number }>([
    db.prepare(`SELECT COUNT(*) AS cnt FROM beans WHERE owner_id = ?`).bind(authorId),
    db.prepare(
      `SELECT COUNT(*) AS cnt FROM brews
       WHERE owner_id = ? AND active = 1 AND (expires_at IS NULL OR julianday(expires_at) > julianday(?))`,
    ).bind(authorId, nowIso),
  ]);
  const sharedCount = await db.prepare(
    `SELECT COUNT(*) AS cnt FROM beans WHERE owner_id = ? AND visibility = 'shared'`,
  ).bind(authorId).first<{ cnt: number }>();

  return {
    author_id: author.id,
    display_name: author.display_name,
    locale: author.locale,
    onboarding_completed: Boolean(author.onboarding_completed),
    bean_count: counts.results[0]?.cnt ?? 0,
    shared_bean_count: sharedCount?.cnt ?? 0,
    active_brew_count: brewCount.results[0]?.cnt ?? 0,
    web_url: `${webOrigin}/me`,
  };
}

export async function listBeans(
  db: D1Database,
  ownerId: string,
  options: {
    limit?: number;
    offset?: number;
    visibility?: BeanVisibility | "all";
    tag?: string;
    includeText?: boolean;
  } = {},
) {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const offset = Math.max(options.offset ?? 0, 0);
  const vis = options.visibility ?? "all";
  const where = ["owner_id = ?"];
  const binds: unknown[] = [ownerId];

  if (vis !== "all") {
    where.push("visibility = ?");
    binds.push(vis);
  }
  if (options.tag?.trim()) {
    where.push("lower(tags_json) LIKE ?");
    binds.push(`%"${options.tag.trim().toLowerCase().replace(/[%_"]/g, "")}"%`);
  }

  const sql = `SELECT id, title, summary, approved_text, tags_json, context_kind, visibility, revision, created_at, updated_at
    FROM beans WHERE ${where.join(" AND ")}
    ORDER BY updated_at DESC, id ASC
    LIMIT ? OFFSET ?`;

  const rows = (await db.prepare(sql).bind(...binds, limit + 1, offset).all<BeanRow>()).results;
  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? String(offset + limit) : null;

  return {
    beans: options.includeText
      ? slice.map(serializeBean)
      : slice.map(row => serializeIndexEntry(row, true)),
    next_cursor: nextCursor,
  };
}

export async function getBean(db: D1Database, ownerId: string, id: string, revision?: number) {
  const current = await db.prepare(
    `SELECT id, title, summary, approved_text, tags_json, context_kind, visibility, revision, created_at, updated_at
     FROM beans WHERE owner_id = ? AND id = ?`,
  ).bind(ownerId, id).first<BeanRow>();
  if (!current) return { state: "unavailable" as const };

  const countRow = await db.prepare(
    `SELECT COUNT(*) AS cnt FROM bean_revisions WHERE owner_id = ? AND bean_id = ?`,
  ).bind(ownerId, id).first<{ cnt: number }>();

  if (revision !== undefined && revision !== current.revision) {
    const historical = await db.prepare(
      `SELECT bean_id, revision, title, summary, approved_text, tags_json, context_kind, source, approved_at
       FROM bean_revisions WHERE owner_id = ? AND bean_id = ? AND revision = ?`,
    ).bind(ownerId, id, revision).first<{
      bean_id: string; revision: number; title: string; summary: string;
      approved_text: string; tags_json: string; context_kind: ContextKind; source: BeanSource; approved_at: string;
    }>();
    if (!historical) return { state: "unavailable" as const };
    return {
      state: "ok" as const,
      current_revision: current.revision,
      revisions_count: countRow?.cnt ?? 1,
      bean: {
        id: historical.bean_id,
        title: historical.title,
        summary: historical.summary,
        approved_text: historical.approved_text,
        tags: parseTagsJson(historical.tags_json),
        context_kind: historical.context_kind,
        visibility: current.visibility,
        revision: historical.revision,
        created_at: current.created_at,
        updated_at: historical.approved_at,
      },
    };
  }

  return {
    state: "ok" as const,
    current_revision: current.revision,
    revisions_count: countRow?.cnt ?? 1,
    bean: serializeBean(current),
  };
}

export async function listBeanRevisions(db: D1Database, ownerId: string, beanId: string): Promise<BeanRevisionRecord[]> {
  const { results } = await db.prepare(
    `SELECT bean_id, revision, title, summary, approved_text, tags_json, context_kind, source, approved_at
     FROM bean_revisions WHERE owner_id = ? AND bean_id = ? ORDER BY revision DESC LIMIT 50`,
  ).bind(ownerId, beanId).all<{
    bean_id: string; revision: number; title: string; summary: string;
    approved_text: string; tags_json: string; context_kind: ContextKind; source: BeanSource; approved_at: string;
  }>();
  return results.map(row => ({
    bean_id: row.bean_id,
    revision: row.revision,
    title: row.title,
    summary: row.summary,
    approved_text: row.approved_text,
    tags: parseTagsJson(row.tags_json),
    context_kind: row.context_kind,
    source: row.source,
    approved_at: row.approved_at,
  }));
}

export async function saveBean(
  db: D1Database,
  ownerId: string,
  input: {
    id: string;
    approved_text: string;
    expected_revision: number;
    title?: string;
    summary?: string;
    tags?: string[];
    context_kind?: ContextKind;
    visibility?: BeanVisibility;
    source?: BeanSource;
  },
) {
  const { title, summary } = deriveTitleAndSummary(input.approved_text, input.title, input.summary);
  const tags = normalizeTags(input.tags);
  const tagsJson = JSON.stringify(tags);
  const contextKind: ContextKind = input.context_kind ?? "decision";
  const visibility: BeanVisibility = input.visibility ?? "shared";
  const source: BeanSource = input.source ?? "roast_mcp";

  if (input.expected_revision === 0) {
    const quota = await db.prepare(`SELECT COUNT(*) AS cnt FROM beans WHERE owner_id = ?`)
      .bind(ownerId).first<{ cnt: number }>();
    const existing = await db.prepare(
      `SELECT id, title, summary, approved_text, tags_json, context_kind, visibility, revision, created_at, updated_at
       FROM beans WHERE owner_id = ? AND id = ?`,
    ).bind(ownerId, input.id).first<BeanRow>();

    if (!existing && (quota?.cnt ?? 0) >= LIMITS.MAX_BEANS_PER_AUTHOR) {
      return { state: "quota_exceeded" as const, id: input.id, limit: LIMITS.MAX_BEANS_PER_AUTHOR };
    }

    const [insertRes] = await db.batch<BeanRow>([
      db.prepare(
        `INSERT INTO beans (owner_id, id, title, summary, approved_text, tags_json, context_kind, visibility, revision)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT (owner_id, id) DO NOTHING
         RETURNING id, title, summary, approved_text, tags_json, context_kind, visibility, revision, created_at, updated_at`,
      ).bind(ownerId, input.id, title, summary, input.approved_text, tagsJson, contextKind, visibility),
      db.prepare(
        `INSERT OR IGNORE INTO bean_revisions (owner_id, bean_id, revision, title, summary, approved_text, tags_json, context_kind, source)
         SELECT owner_id, id, revision, title, summary, approved_text, tags_json, context_kind, ?
         FROM beans
         WHERE owner_id = ? AND id = ? AND revision = 1`,
      ).bind(source, ownerId, input.id),
    ]);
    const inserted = insertRes.results[0] ?? null;

    if (inserted) {
      await recordAuditEvent(db, ownerId, "bean.created", "bean", input.id, { revision: 1, source });
      return { state: "saved" as const, id: input.id, revision: 1, bean: serializeBean(inserted) };
    }

    const current = existing ?? await db.prepare(
      `SELECT id, title, summary, approved_text, tags_json, context_kind, visibility, revision, created_at, updated_at
       FROM beans WHERE owner_id = ? AND id = ?`,
    ).bind(ownerId, input.id).first<BeanRow>();

    if (
      current?.revision === 1
      && current.title === title
      && current.summary === summary
      && current.approved_text === input.approved_text
      && current.tags_json === tagsJson
      && current.context_kind === contextKind
      && current.visibility === visibility
    ) {
      return { state: "saved" as const, id: input.id, revision: 1, bean: serializeBean(current) };
    }
    return { state: "conflict" as const, id: input.id, current_revision: current?.revision };
  }

  const nextRevision = input.expected_revision + 1;
  const [updateRes] = await db.batch<BeanRow>([
    db.prepare(
      `UPDATE beans
       SET title = ?, summary = ?, approved_text = ?, tags_json = ?, context_kind = ?, visibility = ?,
           revision = revision + 1, updated_at = CURRENT_TIMESTAMP
       WHERE owner_id = ? AND id = ? AND revision = ?
       RETURNING id, title, summary, approved_text, tags_json, context_kind, visibility, revision, created_at, updated_at`,
    ).bind(
      title, summary, input.approved_text, tagsJson, contextKind, visibility,
      ownerId, input.id, input.expected_revision,
    ),
    db.prepare(
      `INSERT OR IGNORE INTO bean_revisions (owner_id, bean_id, revision, title, summary, approved_text, tags_json, context_kind, source)
       SELECT owner_id, id, revision, title, summary, approved_text, tags_json, context_kind, ?
       FROM beans
       WHERE owner_id = ? AND id = ? AND revision = ?`,
    ).bind(source, ownerId, input.id, nextRevision),
  ]);
  const updated = updateRes.results[0] ?? null;

  if (updated) {
    await recordAuditEvent(db, ownerId, "bean.updated", "bean", input.id, { revision: updated.revision, source });
    return { state: "saved" as const, id: input.id, revision: updated.revision, bean: serializeBean(updated) };
  }

  const current = await db.prepare(
    `SELECT id, title, summary, approved_text, tags_json, context_kind, visibility, revision, created_at, updated_at
     FROM beans WHERE owner_id = ? AND id = ?`,
  ).bind(ownerId, input.id).first<BeanRow>();

  if (
    current?.revision === input.expected_revision + 1
    && current.title === title
    && current.summary === summary
    && current.approved_text === input.approved_text
    && current.tags_json === tagsJson
    && current.context_kind === contextKind
    && current.visibility === visibility
  ) {
    return { state: "saved" as const, id: input.id, revision: current.revision, bean: serializeBean(current) };
  }
  return { state: "conflict" as const, id: input.id, current_revision: current?.revision };
}

export async function deleteBean(
  db: D1Database,
  ownerId: string,
  id: string,
  expectedRevision: number,
  mode: "archive" | "permanent",
) {
  if (mode === "archive") {
    const archived = await db.prepare(
      `UPDATE beans
       SET visibility = 'archived', revision = revision + 1, updated_at = CURRENT_TIMESTAMP
       WHERE owner_id = ? AND id = ? AND revision = ?
       RETURNING id, revision, visibility`,
    ).bind(ownerId, id, expectedRevision).first<{ id: string; revision: number; visibility: string }>();

    if (archived) {
      await recordAuditEvent(db, ownerId, "bean.archived", "bean", id, { revision: archived.revision });
      return { state: "archived" as const, id, revision: archived.revision };
    }

    const current = await db.prepare(`SELECT revision, visibility FROM beans WHERE owner_id = ? AND id = ?`)
      .bind(ownerId, id).first<{ revision: number; visibility: string }>();
    if (!current) return { state: "unavailable" as const, id };
    if (current.visibility === "archived" && current.revision === expectedRevision + 1) {
      return { state: "archived" as const, id, revision: current.revision };
    }
    return { state: "conflict" as const, id, current_revision: current.revision };
  }

  const deleted = await db.prepare(
    `DELETE FROM beans WHERE owner_id = ? AND id = ? AND revision = ? RETURNING id`,
  ).bind(ownerId, id, expectedRevision).first<{ id: string }>();

  if (deleted) {
    await recordAuditEvent(db, ownerId, "bean.deleted", "bean", id, { mode: "permanent" });
    return { state: "deleted" as const, id };
  }

  const current = await db.prepare(`SELECT revision FROM beans WHERE owner_id = ? AND id = ?`)
    .bind(ownerId, id).first<{ revision: number }>();
  if (!current) return { state: "unavailable" as const, id };
  return { state: "conflict" as const, id, current_revision: current.revision };
}

export async function createBrew(
  db: D1Database,
  ownerId: string,
  webOrigin: string,
  input: {
    id: string;
    label?: string | null;
    note_for_guest?: string | null;
    close_on_finish?: boolean;
    expires_in_days?: number | null;
  },
) {
  const label = input.label?.trim() ? input.label.trim().slice(0, 100) : null;
  const noteForGuest = input.note_for_guest?.trim() ? input.note_for_guest.trim().slice(0, 240) : null;
  const closeOnFinish = Boolean(input.close_on_finish);
  const expiresAt = input.expires_in_days && input.expires_in_days > 0
    ? new Date(Date.now() + Math.min(input.expires_in_days, 365) * 86_400_000).toISOString()
    : null;

  const existingBefore = await db.prepare(
    `SELECT id, label, note_for_guest, active, close_on_finish, expires_at, read_count, last_read_at, created_at, updated_at
     FROM brews WHERE id = ?`,
  ).bind(input.id).first<BrewRow & { owner_id?: string }>();

  if (!existingBefore) {
    const quota = await db.prepare(`SELECT COUNT(*) AS cnt FROM brews WHERE owner_id = ?`)
      .bind(ownerId).first<{ cnt: number }>();
    if ((quota?.cnt ?? 0) >= LIMITS.MAX_BREWS_PER_AUTHOR) {
      return { state: "quota_exceeded" as const, limit: LIMITS.MAX_BREWS_PER_AUTHOR };
    }
  }

  const token = randomToken(32);
  const hash = await sha256Hex(token);
  const inserted = await db.prepare(
    `INSERT INTO brews (id, owner_id, token_digest, label, note_for_guest, close_on_finish, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO NOTHING
     RETURNING id, label, note_for_guest, active, close_on_finish, expires_at, read_count, last_read_at, created_at, updated_at`,
  ).bind(input.id, ownerId, hash, label, noteForGuest, Number(closeOnFinish), expiresAt).first<BrewRow>();

  if (inserted) {
    await recordAuditEvent(db, ownerId, "brew.created", "brew", input.id, {
      close_on_finish: closeOnFinish,
      has_expiry: Boolean(expiresAt),
    });
    return {
      ...serializeBrew(inserted),
      url: new URL(`/brew/#${token}`, webOrigin).href,
    };
  }

  const existing = await db.prepare(
    `SELECT id, label, note_for_guest, active, close_on_finish, expires_at, read_count, last_read_at, created_at, updated_at
     FROM brews WHERE id = ? AND owner_id = ?`,
  ).bind(input.id, ownerId).first<BrewRow>();

  if (
    existing
    && existing.label === label
    && existing.note_for_guest === noteForGuest
    && Boolean(existing.close_on_finish) === closeOnFinish
  ) {
    return { ...serializeBrew(existing), url_available: false };
  }
  return { state: "conflict" as const };
}

export async function listBrews(
  db: D1Database,
  ownerId: string,
  options: { limit?: number; offset?: number; state?: "all" | "active" | "inactive" | "expired" } = {},
) {
  if (options.limit === 0) return { brews: [], next_cursor: null };
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const offset = Math.max(options.offset ?? 0, 0);
  const { results } = await db.prepare(
    `SELECT id, label, note_for_guest, active, close_on_finish, expires_at, read_count, last_read_at, created_at, updated_at
     FROM brews WHERE owner_id = ? ORDER BY created_at DESC, id ASC LIMIT ? OFFSET ?`,
  ).bind(ownerId, limit + 1, offset).all<BrewRow>();

  const hasMore = results.length > limit;
  const slice = hasMore ? results.slice(0, limit) : results;
  let brews = slice.map(row => serializeBrew(row));
  if (options.state && options.state !== "all") {
    brews = brews.filter(b => b.state === options.state);
  }
  return { brews, next_cursor: hasMore ? String(offset + limit) : null };
}

export async function manageBrew(
  db: D1Database,
  ownerId: string,
  id: string,
  action: "deactivate" | "reactivate" | "update" | "delete",
  updates: {
    label?: string | null;
    note_for_guest?: string | null;
    close_on_finish?: boolean;
    expires_in_days?: number | null;
  } = {},
) {
  if (action === "delete") {
    const deleted = await db.prepare(`DELETE FROM brews WHERE id = ? AND owner_id = ? RETURNING id`)
      .bind(id, ownerId).first();
    if (deleted) {
      await recordAuditEvent(db, ownerId, "brew.deleted", "brew", id);
    }
    return { state: deleted ? "deleted" as const : "unavailable" as const };
  }

  if (action === "update") {
    const current = await db.prepare(
      `SELECT id, label, note_for_guest, active, close_on_finish, expires_at, read_count, last_read_at, created_at, updated_at
       FROM brews WHERE id = ? AND owner_id = ?`,
    ).bind(id, ownerId).first<BrewRow>();
    if (!current) return { state: "unavailable" as const };

    const nextLabel = updates.label !== undefined
      ? (updates.label?.trim() ? updates.label.trim().slice(0, 100) : null)
      : current.label;
    const nextNote = updates.note_for_guest !== undefined
      ? (updates.note_for_guest?.trim() ? updates.note_for_guest.trim().slice(0, 240) : null)
      : current.note_for_guest;
    const nextClose = updates.close_on_finish !== undefined
      ? Number(updates.close_on_finish)
      : current.close_on_finish;
    const nextExpiry = updates.expires_in_days !== undefined
      ? (updates.expires_in_days && updates.expires_in_days > 0
        ? new Date(Date.now() + Math.min(updates.expires_in_days, 365) * 86_400_000).toISOString()
        : null)
      : current.expires_at;

    const updated = await db.prepare(
      `UPDATE brews
       SET label = ?, note_for_guest = ?, close_on_finish = ?, expires_at = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND owner_id = ?
       RETURNING id, label, note_for_guest, active, close_on_finish, expires_at, read_count, last_read_at, created_at, updated_at`,
    ).bind(nextLabel, nextNote, nextClose, nextExpiry, id, ownerId).first<BrewRow>();
    if (!updated) return { state: "unavailable" as const };
    await recordAuditEvent(db, ownerId, "brew.updated", "brew", id);
    return serializeBrew(updated);
  }

  const nextActive = action === "reactivate" ? 1 : 0;
  const result = await db.prepare(
    `UPDATE brews SET active = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND owner_id = ?
     RETURNING id, label, note_for_guest, active, close_on_finish, expires_at, read_count, last_read_at, created_at, updated_at`,
  ).bind(nextActive, id, ownerId).first<BrewRow>();
  if (!result) return { state: "unavailable" as const };
  await recordAuditEvent(db, ownerId, action === "reactivate" ? "brew.reactivated" : "brew.deactivated", "brew", id);
  return serializeBrew(result);
}

interface BrewAuthorLookup {
  brew_id: string;
  owner_id: string;
  active: number;
  expires_at: string | null;
  note_for_guest: string | null;
  display_name: string;
}

async function resolveBrewByToken(db: D1Database, token: string): Promise<BrewAuthorLookup | null> {
  if (!GUEST_TOKEN_PATTERN.test(token)) return null;
  const hash = await sha256Hex(token);
  return db.prepare(
    `SELECT r.id AS brew_id, r.owner_id, r.active, r.expires_at, r.note_for_guest, a.display_name
     FROM brews AS r
     JOIN authors AS a ON a.id = r.owner_id
     WHERE r.token_digest = ?`,
  ).bind(hash).first<BrewAuthorLookup>();
}

/**
 * Unauthenticated status check for /brew/#<token> page (POST body only).
 * Never returns Beans, owner_id, or private recipient labels.
 */
export async function readBrewPublicStatus(db: D1Database, token: string) {
  const link = await resolveBrewByToken(db, token);
  if (!link) return { state: "unavailable" as const };
  const state = computeBrewState(link);
  if (state !== "active") return { state };
  return {
    state: "active" as const,
    display_name: link.display_name,
    note_for_guest: link.note_for_guest,
  };
}

/**
 * 2-stage guest retrieval protocol:
 * - mode="status": liveness only
 * - mode="index": paginated lightweight metadata (up to 50 per page)
 * - mode="content" with bean_ids: targeted full fetch (up to 10 IDs, <= 24KB)
 * - mode="content" without bean_ids: 1-call fast-path when <= 12 shared Beans and <= 16KB;
 *   otherwise smoothly returns retrieval_mode="index_required" + top 50 index entries.
 */
export async function readBrew(
  db: D1Database,
  token: string,
  mode: "status" | "index" | "content",
  options: { bean_ids?: string[]; cursor?: string; limit?: number } = {},
) {
  const link = await resolveBrewByToken(db, token);
  if (!link) return { state: "unavailable" as const };
  const state = computeBrewState(link);
  if (mode === "status") return { state };
  if (state !== "active") return { state };

  await db.prepare(
    `UPDATE brews SET read_count = read_count + 1, last_read_at = CURRENT_TIMESTAMP WHERE id = ?`,
  ).bind(link.brew_id).run();

  const totalRow = await db.prepare(
    `SELECT COUNT(*) AS cnt FROM beans WHERE owner_id = ? AND visibility = 'shared'`,
  ).bind(link.owner_id).first<{ cnt: number }>();
  const totalBeans = totalRow?.cnt ?? 0;

  const baseMeta = {
    state: "active" as const,
    display_name: link.display_name,
    ...(link.note_for_guest ? { note_for_guest: link.note_for_guest } : {}),
    total_beans: totalBeans,
  };

  const packIndexPage = <T extends Record<string, unknown>>(
    rows: BeanRow[],
    offset: number,
    hasMoreBeyondRows: boolean,
    extraEnvelope: T,
  ) => {
    const entries: BeanIndexEntry[] = [];
    for (const row of rows) {
      const candidate = serializeIndexEntry(row, false);
      const nextCount = entries.length + 1;
      const nextCursor = (nextCount < rows.length || hasMoreBeyondRows) ? String(offset + nextCount) : null;
      const probe = {
        ...baseMeta,
        ...extraEnvelope,
        next_cursor: nextCursor,
        beans: [...entries, candidate],
      };
      if (encoder.encode(JSON.stringify(probe)).length > LIMITS.CONTENT_BATCH_MAX_BYTES && entries.length > 0) {
        break;
      }
      entries.push(candidate);
    }
    const moreRemaining = entries.length < rows.length || hasMoreBeyondRows;
    return {
      ...baseMeta,
      ...extraEnvelope,
      next_cursor: moreRemaining ? String(offset + entries.length) : null,
      beans: entries,
    };
  };

  if (mode === "index") {
    const limit = Math.min(Math.max(options.limit ?? LIMITS.INDEX_PAGE_MAX, 1), LIMITS.INDEX_PAGE_MAX);
    const offset = Math.max(Number.parseInt(options.cursor ?? "0", 10) || 0, 0);
    const rows = (await db.prepare(
      `SELECT id, title, summary, approved_text, tags_json, context_kind, visibility, revision, created_at, updated_at
       FROM beans WHERE owner_id = ? AND visibility = 'shared'
       ORDER BY updated_at DESC, id ASC LIMIT ? OFFSET ?`,
    ).bind(link.owner_id, limit + 1, offset).all<BeanRow>()).results;
    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    return packIndexPage(slice, offset, hasMore, {});
  }

  // mode === "content" with targeted bean_ids
  if (options.bean_ids && options.bean_ids.length > 0) {
    const uniqueIds = [...new Set(options.bean_ids)].slice(0, LIMITS.CONTENT_BATCH_MAX_IDS);
    const placeholders = uniqueIds.map(() => "?").join(", ");
    const rows = (await db.prepare(
      `SELECT id, title, summary, approved_text, tags_json, context_kind, visibility, revision, created_at, updated_at
       FROM beans WHERE owner_id = ? AND visibility = 'shared' AND id IN (${placeholders})
       ORDER BY updated_at DESC, id ASC`,
    ).bind(link.owner_id, ...uniqueIds).all<BeanRow>()).results;

    const selected: Array<{
      id: string;
      title: string;
      summary: string;
      tags: string[];
      context_kind: ContextKind;
      approved_text: string;
      revision: number;
      updated_at: string;
    }> = [];
    let truncated = false;
    const truncationMeta = {
      truncated: true as const,
      next_action: "Request remaining bean_ids in a smaller batch.",
    };
    const fitWithinBudget = (candidate: typeof selected[number]): typeof selected[number] => {
      const fullPayload = { ...baseMeta, beans: [candidate], ...truncationMeta };
      if (encoder.encode(JSON.stringify(fullPayload)).length <= LIMITS.CONTENT_BATCH_MAX_BYTES) {
        return candidate;
      }
      const codePoints = Array.from(candidate.approved_text);
      let lo = 0;
      let hi = codePoints.length;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        const trimmed = `${codePoints.slice(0, mid).join("")}…`;
        const probe = { ...baseMeta, beans: [{ ...candidate, approved_text: trimmed }], ...truncationMeta };
        if (encoder.encode(JSON.stringify(probe)).length <= LIMITS.CONTENT_BATCH_MAX_BYTES) {
          lo = mid;
        } else {
          hi = mid - 1;
        }
      }
      return {
        ...candidate,
        approved_text: lo > 0 ? `${codePoints.slice(0, lo).join("")}…` : "…",
      };
    };

    for (const row of rows) {
      const candidate = {
        id: row.id,
        title: row.title,
        summary: row.summary,
        tags: parseTagsJson(row.tags_json),
        context_kind: row.context_kind,
        approved_text: row.approved_text,
        revision: row.revision,
        updated_at: row.updated_at,
      };
      const nextPayload = { ...baseMeta, beans: [...selected, candidate], ...truncationMeta };
      if (encoder.encode(JSON.stringify(nextPayload)).length > LIMITS.CONTENT_BATCH_MAX_BYTES) {
        truncated = true;
        if (selected.length === 0) {
          selected.push(fitWithinBudget(candidate));
        }
        break;
      }
      selected.push(candidate);
    }
    return {
      ...baseMeta,
      beans: selected,
      ...(truncated ? truncationMeta : {}),
    };
  }

  // mode === "content" without bean_ids: fast-path when small, auto-index when large
  if (totalBeans <= LIMITS.FAST_PATH_MAX_BEANS) {
    const rows = (await db.prepare(
      `SELECT id, title, summary, approved_text, tags_json, context_kind, visibility, revision, created_at, updated_at
       FROM beans WHERE owner_id = ? AND visibility = 'shared'
       ORDER BY updated_at DESC, id ASC`,
    ).bind(link.owner_id).all<BeanRow>()).results;

    const fullBeans = rows.map(row => ({
      id: row.id,
      title: row.title,
      summary: row.summary,
      tags: parseTagsJson(row.tags_json),
      context_kind: row.context_kind,
      approved_text: row.approved_text,
      revision: row.revision,
      updated_at: row.updated_at,
    }));
    const payload = { ...baseMeta, beans: fullBeans };
    if (encoder.encode(JSON.stringify(payload)).length <= LIMITS.FAST_PATH_MAX_BYTES) {
      return payload;
    }
  }

  // Smooth 2-stage fallback (never fails with library_too_large)
  const indexRows = (await db.prepare(
    `SELECT id, title, summary, approved_text, tags_json, context_kind, visibility, revision, created_at, updated_at
     FROM beans WHERE owner_id = ? AND visibility = 'shared'
     ORDER BY updated_at DESC, id ASC LIMIT ?`,
  ).bind(link.owner_id, LIMITS.INDEX_PAGE_MAX + 1).all<BeanRow>()).results;
  const hasMore = indexRows.length > LIMITS.INDEX_PAGE_MAX;
  const slice = hasMore ? indexRows.slice(0, LIMITS.INDEX_PAGE_MAX) : indexRows;

  return packIndexPage(slice, 0, hasMore, {
    retrieval_mode: "index_required" as const,
    next_action: "Select relevant bean IDs from this index and call read_brew with mode='content' and bean_ids=[...].",
  });
}

export async function finishBrew(db: D1Database, token: string) {
  if (!GUEST_TOKEN_PATTERN.test(token)) return { state: "unavailable" as const };
  const hash = await sha256Hex(token);
  const nowIso = new Date().toISOString();
  const row = await db.prepare(
    `UPDATE brews SET active = 0, updated_at = CURRENT_TIMESTAMP
     WHERE token_digest = ? AND active = 1 AND close_on_finish = 1
       AND (expires_at IS NULL OR julianday(expires_at) > julianday(?))
     RETURNING active`,
  ).bind(hash, nowIso).first();
  if (row) return { state: "inactive" as const };
  return readBrew(db, token, "status");
}

export async function exportAuthorData(db: D1Database, authorId: string) {
  const author = await getAuthorById(db, authorId);
  if (!author) return null;

  const [beansRes, revisionsRes, brewsRes] = await db.batch<unknown>([
    db.prepare(
      `SELECT id, title, summary, approved_text, tags_json, context_kind, visibility, revision, created_at, updated_at
       FROM beans WHERE owner_id = ? ORDER BY updated_at DESC, id ASC`,
    ).bind(authorId),
    db.prepare(
      `SELECT bean_id, revision, title, summary, approved_text, tags_json, context_kind, source, approved_at
       FROM bean_revisions WHERE owner_id = ? ORDER BY bean_id, revision ASC`,
    ).bind(authorId),
    db.prepare(
      `SELECT id, label, note_for_guest, active, close_on_finish, expires_at, read_count, last_read_at, created_at, updated_at
       FROM brews WHERE owner_id = ? ORDER BY created_at DESC, id ASC`,
    ).bind(authorId),
  ]);

  await recordAuditEvent(db, authorId, "account.exported", "author", authorId);

  return {
    exported_at: new Date().toISOString(),
    author: {
      id: author.id,
      display_name: author.display_name,
      primary_email: author.primary_email,
      linkedin_url: author.linkedin_url,
      locale: author.locale,
      created_at: author.created_at,
    },
    beans: (beansRes.results as BeanRow[]).map(serializeBean),
    bean_revisions: (revisionsRes.results as Array<{
      bean_id: string; revision: number; title: string; summary: string;
      approved_text: string; tags_json: string; context_kind: ContextKind; source: BeanSource; approved_at: string;
    }>).map(row => ({
      ...row,
      tags: parseTagsJson(row.tags_json),
    })),
    brews: (brewsRes.results as BrewRow[]).map(row => serializeBrew(row)),
  };
}

export async function deleteAuthorAccount(db: D1Database, authorId: string): Promise<boolean> {
  // Explicitly clear child rows as well as relying on ON DELETE CASCADE (safe regardless of FK pragma).
  const results = await db.batch([
    db.prepare(`DELETE FROM audit_events WHERE author_id = ?`).bind(authorId),
    db.prepare(`DELETE FROM oauth_tokens WHERE author_id = ?`).bind(authorId),
    db.prepare(`DELETE FROM oauth_codes WHERE author_id = ?`).bind(authorId),
    db.prepare(`DELETE FROM oauth_grants WHERE author_id = ?`).bind(authorId),
    db.prepare(`DELETE FROM pat_tokens WHERE author_id = ?`).bind(authorId),
    db.prepare(`DELETE FROM sessions WHERE author_id = ?`).bind(authorId),
    db.prepare(`DELETE FROM auth_identities WHERE author_id = ?`).bind(authorId),
    db.prepare(`DELETE FROM bean_revisions WHERE owner_id = ?`).bind(authorId),
    db.prepare(`DELETE FROM beans WHERE owner_id = ?`).bind(authorId),
    db.prepare(`DELETE FROM brews WHERE owner_id = ?`).bind(authorId),
    db.prepare(`DELETE FROM authors WHERE id = ? RETURNING id`).bind(authorId),
  ]);
  const deletedAuthor = results[results.length - 1];
  return (deletedAuthor.results?.length ?? 0) > 0;
}
