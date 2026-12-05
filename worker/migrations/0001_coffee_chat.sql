CREATE TABLE authors (
  id TEXT PRIMARY KEY NOT NULL,
  display_name TEXT NOT NULL,
  writer_digest TEXT NOT NULL UNIQUE,
  viewer_digest TEXT NOT NULL UNIQUE,
  CHECK (writer_digest <> viewer_digest)
);

CREATE TABLE beans (
  owner_id TEXT NOT NULL REFERENCES authors(id),
  id TEXT NOT NULL,
  approved_text TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (owner_id, id)
);

CREATE TABLE brews (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES authors(id),
  token_digest TEXT NOT NULL UNIQUE,
  label TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  close_on_finish INTEGER NOT NULL DEFAULT 0 CHECK (close_on_finish IN (0, 1))
);

CREATE INDEX brews_owner ON brews (owner_id);
