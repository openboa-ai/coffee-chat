-- Production auth, multi-provider OAuth, MCP OAuth 2.1, PATs, versioned Beans,
-- expiring/configurable Brews, privacy-safe audit trail, and rate-limit buckets.
-- Non-destructively preserves any rows created under 0001_coffee_chat.sql.

CREATE TABLE _authors_mig AS SELECT * FROM authors;
CREATE TABLE _beans_mig AS SELECT * FROM beans;
CREATE TABLE _brews_mig AS SELECT * FROM brews;

DROP TABLE brews;
DROP TABLE beans;
DROP TABLE authors;

CREATE TABLE authors (
  id TEXT PRIMARY KEY NOT NULL,
  display_name TEXT NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 80),
  primary_email TEXT,
  linkedin_url TEXT,
  locale TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'ko')),
  onboarding_completed INTEGER NOT NULL DEFAULT 0 CHECK (onboarding_completed IN (0, 1)),
  writer_digest TEXT UNIQUE,
  viewer_digest TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (writer_digest IS NULL OR viewer_digest IS NULL OR writer_digest <> viewer_digest)
);

CREATE INDEX authors_primary_email ON authors (lower(primary_email)) WHERE primary_email IS NOT NULL;

CREATE TABLE auth_identities (
  id TEXT PRIMARY KEY NOT NULL,
  author_id TEXT NOT NULL REFERENCES authors(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('linkedin', 'github', 'google')),
  provider_subject TEXT NOT NULL,
  email TEXT,
  email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
  linked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (provider, provider_subject)
);

CREATE INDEX auth_identities_author ON auth_identities (author_id);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY NOT NULL,
  author_id TEXT NOT NULL REFERENCES authors(id) ON DELETE CASCADE,
  token_digest TEXT NOT NULL UNIQUE,
  user_agent_class TEXT NOT NULL DEFAULT 'browser',
  auth_time TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TEXT NOT NULL
);

CREATE INDEX sessions_author ON sessions (author_id);

CREATE TABLE oauth_clients (
  client_id TEXT PRIMARY KEY NOT NULL,
  client_name TEXT NOT NULL,
  redirect_uris_json TEXT NOT NULL,
  grant_types_json TEXT NOT NULL DEFAULT '["authorization_code","refresh_token"]',
  token_endpoint_auth_method TEXT NOT NULL DEFAULT 'none',
  client_type TEXT NOT NULL DEFAULT 'dcr' CHECK (client_type IN ('dcr', 'cimd', 'static')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE oauth_grants (
  id TEXT PRIMARY KEY NOT NULL,
  author_id TEXT NOT NULL REFERENCES authors(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
  client_name TEXT NOT NULL,
  scopes_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_used_at TEXT,
  revoked_at TEXT
);

CREATE INDEX oauth_grants_author ON oauth_grants (author_id);

CREATE TABLE oauth_codes (
  code_digest TEXT PRIMARY KEY NOT NULL,
  grant_id TEXT NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES authors(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
  redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  resource TEXT NOT NULL,
  scopes_json TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT
);

CREATE TABLE oauth_tokens (
  id TEXT PRIMARY KEY NOT NULL,
  grant_id TEXT NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES authors(id) ON DELETE CASCADE,
  token_kind TEXT NOT NULL CHECK (token_kind IN ('access', 'refresh')),
  token_digest TEXT NOT NULL UNIQUE,
  scopes_json TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX oauth_tokens_grant ON oauth_tokens (grant_id);

CREATE TABLE pat_tokens (
  id TEXT PRIMARY KEY NOT NULL,
  author_id TEXT NOT NULL REFERENCES authors(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  token_prefix TEXT NOT NULL,
  token_digest TEXT NOT NULL UNIQUE,
  scopes_json TEXT NOT NULL DEFAULT '["beans:read","beans:write","brews:manage"]',
  expires_at TEXT,
  last_used_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX pat_tokens_author ON pat_tokens (author_id);

CREATE TABLE beans (
  owner_id TEXT NOT NULL REFERENCES authors(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 120),
  summary TEXT NOT NULL CHECK (length(trim(summary)) BETWEEN 1 AND 300),
  approved_text TEXT NOT NULL CHECK (length(trim(approved_text)) BETWEEN 1 AND 8000),
  tags_json TEXT NOT NULL DEFAULT '[]',
  context_kind TEXT NOT NULL DEFAULT 'decision' CHECK (context_kind IN ('decision', 'experience', 'principle', 'thought')),
  visibility TEXT NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'archived')),
  revision INTEGER NOT NULL CHECK (revision > 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (owner_id, id)
);

CREATE INDEX beans_owner_updated ON beans (owner_id, visibility, updated_at DESC, id ASC);

CREATE TABLE bean_revisions (
  owner_id TEXT NOT NULL,
  bean_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  approved_text TEXT NOT NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  context_kind TEXT NOT NULL DEFAULT 'decision',
  source TEXT NOT NULL DEFAULT 'roast_mcp' CHECK (source IN ('roast_mcp', 'web_mypage', 'migration')),
  approved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (owner_id, bean_id, revision),
  FOREIGN KEY (owner_id, bean_id) REFERENCES beans(owner_id, id) ON DELETE CASCADE
);

CREATE TABLE brews (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES authors(id) ON DELETE CASCADE,
  token_digest TEXT NOT NULL UNIQUE,
  label TEXT,
  note_for_guest TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  close_on_finish INTEGER NOT NULL DEFAULT 0 CHECK (close_on_finish IN (0, 1)),
  expires_at TEXT,
  read_count INTEGER NOT NULL DEFAULT 0 CHECK (read_count >= 0),
  last_read_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX brews_owner_created ON brews (owner_id, created_at DESC, id ASC);

CREATE TABLE audit_events (
  id TEXT PRIMARY KEY NOT NULL,
  author_id TEXT REFERENCES authors(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX audit_events_author_created ON audit_events (author_id, created_at DESC);

CREATE TABLE rate_limits (
  bucket TEXT PRIMARY KEY NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL CHECK (count >= 0)
);

-- Restore preserved legacy authors, beans, and brews.
INSERT INTO authors (id, display_name, onboarding_completed, writer_digest, viewer_digest)
SELECT id, display_name, 1, writer_digest, viewer_digest FROM _authors_mig;

WITH normalized AS (
  SELECT
    owner_id,
    id,
    approved_text,
    revision,
    updated_at,
    trim(approved_text, ' ' || char(9) || char(10) || char(13)) AS cleaned_text
  FROM _beans_mig
)
INSERT INTO beans (owner_id, id, title, summary, approved_text, revision, created_at, updated_at)
SELECT
  owner_id,
  id,
  COALESCE(
    NULLIF(
      trim(
        CASE
          WHEN substr(cleaned_text, 1, 2) = '# ' THEN
            substr(cleaned_text, 3,
              CASE WHEN instr(cleaned_text, char(10)) > 0
                   THEN min(max(instr(cleaned_text, char(10)) - 3, 0), 120)
                   ELSE 120 END)
          ELSE
            substr(cleaned_text, 1,
              CASE WHEN instr(cleaned_text, char(10)) > 0
                   THEN min(max(instr(cleaned_text, char(10)) - 1, 0), 120)
                   ELSE 120 END)
        END,
        ' ' || char(9) || char(10) || char(13)
      ),
      ''
    ),
    'Untitled Bean'
  ),
  COALESCE(
    NULLIF(
      trim(
        substr(replace(replace(cleaned_text, char(13), ' '), char(10), ' '), 1, 280),
        ' ' || char(9) || char(10) || char(13)
      ),
      ''
    ),
    'Untitled Bean'
  ),
  approved_text,
  revision,
  updated_at,
  updated_at
FROM normalized;

INSERT INTO bean_revisions (owner_id, bean_id, revision, title, summary, approved_text, tags_json, context_kind, source, approved_at)
SELECT owner_id, id, revision, title, summary, approved_text, tags_json, context_kind, 'migration', updated_at
FROM beans;

INSERT INTO brews (id, owner_id, token_digest, label, active, close_on_finish)
SELECT id, owner_id, token_digest, label, active, close_on_finish FROM _brews_mig;

DROP TABLE _brews_mig;
DROP TABLE _beans_mig;
DROP TABLE _authors_mig;
