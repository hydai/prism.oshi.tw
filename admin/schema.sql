-- Prism Admin Staging Database Schema
-- Cloudflare D1 (SQLite-based)
-- Multi-streamer: all tables include streamer_id for data isolation

-- Global song identities shared by every streamer. A work represents the
-- underlying composition; streamer-local display and review state stay on
-- songs so existing fan pages and moderation flows remain isolated.
CREATE TABLE IF NOT EXISTS works (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  original_artist TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(tags)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(title, original_artist)
);

-- Historical mapping for merged global works. Like song_aliases, source
-- values are retained without a foreign key to the deleted source row.
CREATE TABLE IF NOT EXISTS work_aliases (
  source_work_id TEXT PRIMARY KEY,
  canonical_work_id TEXT NOT NULL,
  source_title TEXT NOT NULL,
  source_original_artist TEXT NOT NULL,
  source_tags TEXT NOT NULL CHECK(json_valid(source_tags)),
  merged_by TEXT NOT NULL,
  merged_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK(source_work_id <> canonical_work_id)
);

-- Short-lived merge authorization tokens. D1 exposes atomic batches but no
-- interactive transaction callback, so a merge writes one row here only when
-- every reviewed expectation still holds, gates each business mutation on it,
-- and deletes it as the last mutating statement of the same batch. A committed merge
-- therefore leaves this table empty; guard state never touches domain tables.
CREATE TABLE IF NOT EXISTS merge_guards (
  guard_token TEXT PRIMARY KEY,
  canonical_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Songs staging table
-- NOTE (fresh-vs-migrated divergence, like migration 0001's updated_at note):
-- tags carries a CHECK(json_valid(tags)) here for fresh databases, matching
-- works.tags above. SQLite cannot ALTER TABLE ADD CHECK, and rebuilding the
-- production songs table to retrofit one is not worth the risk now that
-- parse.ts validates every write path (parseCreateSongBody/parseUpdateSongBody
-- reject non-array/non-string tags before they ever reach D1) — so a migrated
-- database relies on that write-time validation instead of a DB-level CHECK.
CREATE TABLE IF NOT EXISTS songs (
  id TEXT PRIMARY KEY,
  streamer_id TEXT NOT NULL DEFAULT 'mizuki',
  title TEXT NOT NULL,
  original_artist TEXT NOT NULL,
  tags TEXT DEFAULT '[]' CHECK(json_valid(tags)),  -- JSON array of strings
  status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'excluded', 'extracted')),
  submitted_by TEXT,
  reviewed_by TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Historical mapping for merged song entities. Source row fields are retained
-- so a curator can audit or reverse a merge from a database backup without
-- sacrificing any performance rows.
CREATE TABLE IF NOT EXISTS song_aliases (
  source_song_id TEXT PRIMARY KEY,
  canonical_song_id TEXT NOT NULL,
  streamer_id TEXT NOT NULL,
  source_title TEXT NOT NULL,
  source_original_artist TEXT NOT NULL,
  source_status TEXT NOT NULL CHECK(source_status IN ('pending', 'approved', 'rejected', 'excluded', 'extracted')),
  source_tags TEXT NOT NULL CHECK(json_valid(source_tags)),
  source_submitted_by TEXT,
  source_reviewed_by TEXT,
  source_created_at TEXT NOT NULL,
  merged_by TEXT NOT NULL,
  merged_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK(source_song_id <> canonical_song_id)
);

-- Non-destructive many-to-one bridge from streamer-local songs to a global
-- work. Keeping this as a separate table avoids rebuilding songs (and its
-- performance foreign keys) when rolling the global catalog out to D1.
CREATE TABLE IF NOT EXISTS song_work_links (
  song_id TEXT PRIMARY KEY REFERENCES songs(id) ON DELETE CASCADE,
  work_id TEXT NOT NULL REFERENCES works(id) ON DELETE RESTRICT,
  link_method TEXT NOT NULL CHECK(link_method IN ('migration_exact', 'import_exact', 'manual')),
  linked_by TEXT NOT NULL,
  linked_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Curator decisions for content-addressed global-work duplicate candidates.
-- Keeping the fingerprint in the primary key preserves prior decisions when a
-- later title/artist edit creates a new reviewable candidate state.
CREATE TABLE IF NOT EXISTS work_match_reviews (
  candidate_key TEXT NOT NULL CHECK (
    length(candidate_key) = 64
    AND candidate_key NOT GLOB '*[^0-9a-f]*'
  ),
  fingerprint TEXT NOT NULL CHECK (
    length(fingerprint) = 64
    AND fingerprint NOT GLOB '*[^0-9a-f]*'
  ),
  work_ids TEXT NOT NULL CHECK (json_valid(work_ids)),
  decision TEXT NOT NULL CHECK (
    decision IN ('not_duplicate', 'needs_research')
  ),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  review_version INTEGER NOT NULL DEFAULT 1 CHECK (
    typeof(review_version) = 'integer' AND review_version >= 1
  ),
  reviewed_by TEXT NOT NULL CHECK (length(reviewed_by) > 0),
  reviewed_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (candidate_key, fingerprint)
);

-- Audit evidence for each confirmed review-queue merge. Source work rows
-- are retired by the merge, so this table intentionally keeps IDs as values
-- instead of foreign keys and preserves the curator's displayed note/version.
CREATE TABLE IF NOT EXISTS work_match_merge_audits (
  id TEXT PRIMARY KEY CHECK (length(id) > 0),
  candidate_key TEXT NOT NULL CHECK (
    length(candidate_key) = 64
    AND candidate_key NOT GLOB '*[^0-9a-f]*'
  ),
  fingerprint TEXT NOT NULL CHECK (
    length(fingerprint) = 64
    AND fingerprint NOT GLOB '*[^0-9a-f]*'
  ),
  catalog_revision INTEGER NOT NULL CHECK (
    typeof(catalog_revision) = 'integer' AND catalog_revision >= 0
  ),
  review_version INTEGER CHECK (
    review_version IS NULL
    OR (typeof(review_version) = 'integer' AND review_version >= 1)
  ),
  canonical_work_id TEXT NOT NULL,
  source_work_ids TEXT NOT NULL CHECK (json_valid(source_work_ids)),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  merged_by TEXT NOT NULL CHECK (length(merged_by) > 0),
  merged_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_work_match_merge_audits_candidate
  ON work_match_merge_audits(candidate_key, fingerprint, merged_at);

-- Monotonic revision used to bind a review/merge to the exact global catalog
-- snapshot scanned by the Worker.
CREATE TABLE IF NOT EXISTS work_match_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL DEFAULT 0 CHECK (
    typeof(revision) = 'integer' AND revision >= 0
  )
);

INSERT OR IGNORE INTO work_match_state (id, revision) VALUES (1, 0);

-- Pairs of global works a curator marked as different songs in the Harmonizer.
-- One row per unordered pair, the lower ID first: the scan does not suggest the
-- pair, and both merges refuse it.
CREATE TABLE IF NOT EXISTS distinct_work_pairs (
  low_work_id TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  high_work_id TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  marked_by TEXT NOT NULL CHECK (length(marked_by) > 0),
  marked_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (low_work_id, high_work_id),
  CHECK (low_work_id < high_work_id)
);

CREATE INDEX IF NOT EXISTS idx_distinct_work_pairs_high
  ON distinct_work_pairs(high_work_id);

-- A merge records the retired work in work_aliases before it deletes it. Its
-- marks move to the work that stays; the old rows go with the deleted work.
CREATE TRIGGER IF NOT EXISTS distinct_work_pairs_follow_merge
AFTER INSERT ON work_aliases
FOR EACH ROW
BEGIN
  INSERT OR IGNORE INTO distinct_work_pairs (low_work_id, high_work_id, marked_by, marked_at)
  SELECT min(NEW.canonical_work_id, other_id), max(NEW.canonical_work_id, other_id), marked_by, marked_at
  FROM (
    SELECT high_work_id AS other_id, marked_by, marked_at
    FROM distinct_work_pairs WHERE low_work_id = NEW.source_work_id
    UNION ALL
    SELECT low_work_id, marked_by, marked_at
    FROM distinct_work_pairs WHERE high_work_id = NEW.source_work_id
  )
  WHERE other_id <> NEW.canonical_work_id;
END;

-- Performances (linked to songs)
CREATE TABLE IF NOT EXISTS performances (
  id TEXT PRIMARY KEY,
  streamer_id TEXT NOT NULL DEFAULT 'mizuki',
  song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  stream_id TEXT NOT NULL,
  date TEXT NOT NULL,
  stream_title TEXT NOT NULL,
  video_id TEXT NOT NULL,
  timestamp INTEGER NOT NULL,
  end_timestamp INTEGER,
  note TEXT DEFAULT '',
  status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'excluded', 'extracted')),
  submitted_by TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Streams staging table
CREATE TABLE IF NOT EXISTS streams (
  id TEXT PRIMARY KEY,
  streamer_id TEXT NOT NULL DEFAULT 'mizuki',
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  video_id TEXT NOT NULL,
  youtube_url TEXT NOT NULL,
  credit TEXT DEFAULT '{}',  -- JSON object {author, authorUrl, commentUrl}
  status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'excluded', 'extracted')),
  submitted_by TEXT,
  reviewed_by TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  UNIQUE(streamer_id, video_id)
);

-- Indexes for common queries
CREATE INDEX IF NOT EXISTS idx_songs_status_streamer_updated_id
  ON songs(status, streamer_id, updated_at, id);
CREATE INDEX IF NOT EXISTS idx_songs_streamer ON songs(streamer_id);
CREATE INDEX IF NOT EXISTS idx_songs_streamer_status ON songs(streamer_id, status);
CREATE INDEX IF NOT EXISTS idx_songs_streamer_created_id
  ON songs(streamer_id, created_at DESC, id);
CREATE INDEX IF NOT EXISTS idx_songs_streamer_title_artist ON songs(streamer_id, title, original_artist);
CREATE INDEX IF NOT EXISTS idx_work_aliases_canonical ON work_aliases(canonical_work_id);
CREATE INDEX IF NOT EXISTS idx_work_aliases_source ON work_aliases(source_title, source_original_artist);
CREATE INDEX IF NOT EXISTS idx_song_aliases_canonical ON song_aliases(canonical_song_id);
CREATE INDEX IF NOT EXISTS idx_song_aliases_streamer ON song_aliases(streamer_id);
CREATE INDEX IF NOT EXISTS idx_song_work_links_work ON song_work_links(work_id);
CREATE INDEX IF NOT EXISTS idx_work_match_reviews_decision
  ON work_match_reviews(decision, reviewed_at);
CREATE INDEX IF NOT EXISTS idx_performances_song_id ON performances(song_id);
CREATE INDEX IF NOT EXISTS idx_performances_stream_id ON performances(stream_id);
CREATE INDEX IF NOT EXISTS idx_performances_status_streamer_updated
  ON performances(status, streamer_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_performances_streamer ON performances(streamer_id);
CREATE INDEX IF NOT EXISTS idx_performances_streamer_status ON performances(streamer_id, status);
CREATE INDEX IF NOT EXISTS idx_streams_status_streamer_date_id_updated
  ON streams(status, streamer_id, date DESC, id, updated_at);
CREATE INDEX IF NOT EXISTS idx_streams_video_id ON streams(video_id);
CREATE INDEX IF NOT EXISTS idx_streams_streamer ON streams(streamer_id);
CREATE INDEX IF NOT EXISTS idx_streams_streamer_status ON streams(streamer_id, status);
CREATE INDEX IF NOT EXISTS idx_streams_streamer_created_id
  ON streams(streamer_id, created_at DESC, id);

CREATE TRIGGER IF NOT EXISTS work_match_works_insert_revision
AFTER INSERT ON works
FOR EACH ROW
BEGIN
  UPDATE work_match_state SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS work_match_works_delete_revision
AFTER DELETE ON works
FOR EACH ROW
BEGIN
  UPDATE work_match_state SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS work_match_works_update_revision
AFTER UPDATE OF id, title, original_artist, tags ON works
FOR EACH ROW
BEGIN
  UPDATE work_match_state SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS work_match_links_insert_revision
AFTER INSERT ON song_work_links
FOR EACH ROW
BEGIN
  UPDATE work_match_state SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS work_match_links_delete_revision
AFTER DELETE ON song_work_links
FOR EACH ROW
BEGIN
  UPDATE work_match_state SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS work_match_links_update_revision
AFTER UPDATE OF song_id, work_id ON song_work_links
FOR EACH ROW
BEGIN
  UPDATE work_match_state SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS work_match_songs_insert_revision
AFTER INSERT ON songs
FOR EACH ROW
BEGIN
  UPDATE work_match_state SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS work_match_songs_delete_revision
AFTER DELETE ON songs
FOR EACH ROW
BEGIN
  UPDATE work_match_state SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS work_match_songs_update_revision
AFTER UPDATE OF id, streamer_id, status ON songs
FOR EACH ROW
BEGIN
  UPDATE work_match_state SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS work_match_performances_insert_revision
AFTER INSERT ON performances
FOR EACH ROW
BEGIN
  UPDATE work_match_state SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS work_match_performances_delete_revision
AFTER DELETE ON performances
FOR EACH ROW
BEGIN
  UPDATE work_match_state SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS work_match_performances_update_revision
AFTER UPDATE OF song_id ON performances
FOR EACH ROW
BEGIN
  UPDATE work_match_state SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS work_match_distinct_pairs_insert_revision
AFTER INSERT ON distinct_work_pairs
FOR EACH ROW
BEGIN
  UPDATE work_match_state SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS work_match_distinct_pairs_delete_revision
AFTER DELETE ON distinct_work_pairs
FOR EACH ROW
BEGIN
  UPDATE work_match_state SET revision = revision + 1 WHERE id = 1;
END;

-- VOD export source revision. Fresh bootstraps start at revision zero; all
-- later export-relevant writes increment the singleton in the same transaction.
CREATE TABLE IF NOT EXISTS vod_export_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL DEFAULT 0
    CHECK (typeof(revision) = 'integer' AND revision >= 0),
  trigger_schema_version INTEGER NOT NULL
    CHECK (typeof(trigger_schema_version) = 'integer' AND trigger_schema_version > 0)
);

INSERT OR IGNORE INTO vod_export_state (id, revision, trigger_schema_version)
VALUES (1, 0, 1);

CREATE TRIGGER IF NOT EXISTS vod_export_streams_insert_revision
AFTER INSERT ON streams
FOR EACH ROW
BEGIN
  UPDATE vod_export_state SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS vod_export_streams_delete_revision
AFTER DELETE ON streams
FOR EACH ROW
BEGIN
  UPDATE vod_export_state SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS vod_export_streams_update_revision
AFTER UPDATE OF id, streamer_id, title, date, video_id, status ON streams
FOR EACH ROW
BEGIN
  UPDATE vod_export_state SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS vod_export_songs_insert_revision
AFTER INSERT ON songs
FOR EACH ROW
BEGIN
  UPDATE vod_export_state SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS vod_export_songs_delete_revision
AFTER DELETE ON songs
FOR EACH ROW
BEGIN
  UPDATE vod_export_state SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS vod_export_songs_update_revision
AFTER UPDATE OF id, streamer_id, title, original_artist, status ON songs
FOR EACH ROW
BEGIN
  UPDATE vod_export_state SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS vod_export_performances_insert_revision
AFTER INSERT ON performances
FOR EACH ROW
BEGIN
  UPDATE vod_export_state SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS vod_export_performances_delete_revision
AFTER DELETE ON performances
FOR EACH ROW
BEGIN
  UPDATE vod_export_state SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS vod_export_performances_update_revision
AFTER UPDATE OF
  id,
  streamer_id,
  song_id,
  stream_id,
  timestamp,
  end_timestamp,
  status
ON performances
FOR EACH ROW
BEGIN
  UPDATE vod_export_state SET revision = revision + 1 WHERE id = 1;
END;

-- Private append-only publication audit. Identity-bearing values are cleared
-- only after the retention conditions in vod-export-spec.md are satisfied.
CREATE TABLE IF NOT EXISTS vod_export_publication_audits (
  intent_id TEXT PRIMARY KEY CHECK (length(intent_id) > 0),
  candidate_id TEXT CHECK (candidate_id IS NULL OR length(candidate_id) > 0),
  curator_identity TEXT CHECK (
    curator_identity IS NULL OR length(curator_identity) > 0
  ),
  schema_version TEXT NOT NULL CHECK (length(schema_version) > 0),
  candidate_sha256 TEXT NOT NULL CHECK (
    length(candidate_sha256) = 64
    AND candidate_sha256 NOT GLOB '*[^0-9a-f]*'
  ),
  previous_sha256 TEXT CHECK (
    previous_sha256 IS NULL
    OR (
      length(previous_sha256) = 64
      AND previous_sha256 NOT GLOB '*[^0-9a-f]*'
    )
  ),
  snapshot_url TEXT NOT NULL CHECK (length(snapshot_url) > 0),
  previous_snapshot_url TEXT CHECK (
    previous_snapshot_url IS NULL OR length(previous_snapshot_url) > 0
  ),
  streamer_count INTEGER NOT NULL CHECK (
    typeof(streamer_count) = 'integer' AND streamer_count >= 0
  ),
  vod_count INTEGER NOT NULL CHECK (
    typeof(vod_count) = 'integer' AND vod_count >= 0
  ),
  performance_count INTEGER NOT NULL CHECK (
    typeof(performance_count) = 'integer' AND performance_count >= 0
  ),
  warning_count INTEGER NOT NULL CHECK (
    typeof(warning_count) = 'integer' AND warning_count >= 0
  ),
  source_db_id TEXT NOT NULL CHECK (length(source_db_id) > 0),
  source_db_revision TEXT NOT NULL CHECK (
    length(source_db_revision) > 0
    AND source_db_revision NOT GLOB '*[^0-9]*'
  ),
  source_nova_db_id TEXT NOT NULL CHECK (length(source_nova_db_id) > 0),
  source_nova_revision TEXT NOT NULL CHECK (
    length(source_nova_revision) > 0
    AND source_nova_revision NOT GLOB '*[^0-9]*'
  ),
  exporter_build_id TEXT NOT NULL CHECK (length(exporter_build_id) > 0),
  published_at TEXT NOT NULL CHECK (length(published_at) > 0),
  identity_retained_until TEXT NOT NULL CHECK (length(identity_retained_until) > 0),
  identity_removed_at TEXT CHECK (
    identity_removed_at IS NULL OR length(identity_removed_at) > 0
  ),
  snapshot_unreferenced_at TEXT CHECK (
    snapshot_unreferenced_at IS NULL OR length(snapshot_unreferenced_at) > 0
  ),
  CHECK (
    (
      candidate_id IS NOT NULL
      AND curator_identity IS NOT NULL
      AND identity_removed_at IS NULL
    )
    OR (
      candidate_id IS NULL
      AND curator_identity IS NULL
      AND identity_removed_at IS NOT NULL
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_vod_export_audits_published_at
  ON vod_export_publication_audits(published_at);
CREATE INDEX IF NOT EXISTS idx_vod_export_audits_candidate_sha256
  ON vod_export_publication_audits(candidate_sha256);
CREATE INDEX IF NOT EXISTS idx_vod_export_audits_identity_retention
  ON vod_export_publication_audits(identity_retained_until)
  WHERE curator_identity IS NOT NULL OR candidate_id IS NOT NULL;

-- Failed and stable no-op publication intents remain private and auditable for
-- at least 30 days after final resolution. A pending row is retained
-- indefinitely until cross-store finalization can be confirmed.
CREATE TABLE IF NOT EXISTS vod_export_publication_resolutions (
  intent_id TEXT PRIMARY KEY CHECK (length(intent_id) > 0),
  candidate_id TEXT NOT NULL CHECK (length(candidate_id) > 0),
  curator_identity TEXT NOT NULL CHECK (length(curator_identity) > 0),
  outcome TEXT NOT NULL CHECK (
    outcome IN ('no_op', 'pre_commit_failed', 'conflict', 'manual_release')
  ),
  resolution_code TEXT NOT NULL CHECK (length(resolution_code) > 0),
  checkpoint_json TEXT CHECK (checkpoint_json IS NULL OR json_valid(checkpoint_json)),
  recorded_at TEXT NOT NULL CHECK (length(recorded_at) > 0),
  finalized_at TEXT,
  delete_after TEXT,
  CHECK (
    (finalized_at IS NULL AND delete_after IS NULL)
    OR (finalized_at IS NOT NULL AND delete_after IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_vod_export_resolutions_delete_after
  ON vod_export_publication_resolutions(delete_after)
  WHERE delete_after IS NOT NULL;

-- Fan-site export revisions: detect same-second edits and deletions without
-- relying on MAX(updated_at) or counts. Apply before running the new sync tools:
-- cd admin && npx wrangler@latest d1 execute oshi-prism-db --remote --file=migrations/0009_fan_export_revisions.sql
-- Additive/idempotent; no archive rows are changed.
CREATE TABLE IF NOT EXISTS fan_export_revisions (
  streamer_id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL CHECK (typeof(revision) = 'integer' AND revision >= 0)
);
INSERT OR IGNORE INTO fan_export_revisions (streamer_id, revision)
SELECT streamer_id, 1 FROM songs
UNION SELECT streamer_id, 1 FROM performances
UNION SELECT streamer_id, 1 FROM streams;

CREATE TRIGGER IF NOT EXISTS fan_export_songs_insert
AFTER INSERT ON songs
FOR EACH ROW WHEN NEW.status = 'approved'
BEGIN
  INSERT INTO fan_export_revisions (streamer_id, revision)
  SELECT NEW.streamer_id, 1 WHERE NEW.status = 'approved'
  ON CONFLICT(streamer_id) DO UPDATE SET revision = revision + 1;
END;

CREATE TRIGGER IF NOT EXISTS fan_export_songs_update
AFTER UPDATE ON songs
FOR EACH ROW WHEN OLD.status = 'approved' OR NEW.status = 'approved'
BEGIN
  INSERT INTO fan_export_revisions (streamer_id, revision)
  SELECT OLD.streamer_id, 1 WHERE OLD.status = 'approved'
  ON CONFLICT(streamer_id) DO UPDATE SET revision = revision + 1;
  INSERT INTO fan_export_revisions (streamer_id, revision)
  SELECT NEW.streamer_id, 1 WHERE NEW.status = 'approved' AND (OLD.status IS NOT 'approved' OR OLD.streamer_id <> NEW.streamer_id)
  ON CONFLICT(streamer_id) DO UPDATE SET revision = revision + 1;
END;

CREATE TRIGGER IF NOT EXISTS fan_export_songs_delete
AFTER DELETE ON songs
FOR EACH ROW WHEN OLD.status = 'approved'
BEGIN
  INSERT INTO fan_export_revisions (streamer_id, revision)
  SELECT OLD.streamer_id, 1 WHERE OLD.status = 'approved'
  ON CONFLICT(streamer_id) DO UPDATE SET revision = revision + 1;
END;

CREATE TRIGGER IF NOT EXISTS fan_export_performances_insert
AFTER INSERT ON performances
FOR EACH ROW WHEN NEW.status = 'approved'
BEGIN
  INSERT INTO fan_export_revisions (streamer_id, revision)
  SELECT NEW.streamer_id, 1 WHERE NEW.status = 'approved'
  ON CONFLICT(streamer_id) DO UPDATE SET revision = revision + 1;
END;

CREATE TRIGGER IF NOT EXISTS fan_export_performances_update
AFTER UPDATE ON performances
FOR EACH ROW WHEN OLD.status = 'approved' OR NEW.status = 'approved'
BEGIN
  INSERT INTO fan_export_revisions (streamer_id, revision)
  SELECT OLD.streamer_id, 1 WHERE OLD.status = 'approved'
  ON CONFLICT(streamer_id) DO UPDATE SET revision = revision + 1;
  INSERT INTO fan_export_revisions (streamer_id, revision)
  SELECT NEW.streamer_id, 1 WHERE NEW.status = 'approved' AND (OLD.status IS NOT 'approved' OR OLD.streamer_id <> NEW.streamer_id)
  ON CONFLICT(streamer_id) DO UPDATE SET revision = revision + 1;
END;

CREATE TRIGGER IF NOT EXISTS fan_export_performances_delete
AFTER DELETE ON performances
FOR EACH ROW WHEN OLD.status = 'approved'
BEGIN
  INSERT INTO fan_export_revisions (streamer_id, revision)
  SELECT OLD.streamer_id, 1 WHERE OLD.status = 'approved'
  ON CONFLICT(streamer_id) DO UPDATE SET revision = revision + 1;
END;

CREATE TRIGGER IF NOT EXISTS fan_export_streams_insert
AFTER INSERT ON streams
FOR EACH ROW WHEN NEW.status = 'approved'
BEGIN
  INSERT INTO fan_export_revisions (streamer_id, revision)
  SELECT NEW.streamer_id, 1 WHERE NEW.status = 'approved'
  ON CONFLICT(streamer_id) DO UPDATE SET revision = revision + 1;
END;

CREATE TRIGGER IF NOT EXISTS fan_export_streams_update
AFTER UPDATE ON streams
FOR EACH ROW WHEN OLD.status = 'approved' OR NEW.status = 'approved'
BEGIN
  INSERT INTO fan_export_revisions (streamer_id, revision)
  SELECT OLD.streamer_id, 1 WHERE OLD.status = 'approved'
  ON CONFLICT(streamer_id) DO UPDATE SET revision = revision + 1;
  INSERT INTO fan_export_revisions (streamer_id, revision)
  SELECT NEW.streamer_id, 1 WHERE NEW.status = 'approved' AND (OLD.status IS NOT 'approved' OR OLD.streamer_id <> NEW.streamer_id)
  ON CONFLICT(streamer_id) DO UPDATE SET revision = revision + 1;
END;

CREATE TRIGGER IF NOT EXISTS fan_export_streams_delete
AFTER DELETE ON streams
FOR EACH ROW WHEN OLD.status = 'approved'
BEGIN
  INSERT INTO fan_export_revisions (streamer_id, revision)
  SELECT OLD.streamer_id, 1 WHERE OLD.status = 'approved'
  ON CONFLICT(streamer_id) DO UPDATE SET revision = revision + 1;
END;

CREATE TRIGGER IF NOT EXISTS fan_export_links_insert
AFTER INSERT ON song_work_links
FOR EACH ROW
BEGIN
  INSERT INTO fan_export_revisions (streamer_id, revision)
  SELECT DISTINCT streamer_id, 1 FROM songs WHERE id IN (NEW.song_id) AND status = 'approved'
  ON CONFLICT(streamer_id) DO UPDATE SET revision = revision + 1;
END;

CREATE TRIGGER IF NOT EXISTS fan_export_links_update
AFTER UPDATE ON song_work_links
FOR EACH ROW
BEGIN
  INSERT INTO fan_export_revisions (streamer_id, revision)
  SELECT DISTINCT streamer_id, 1 FROM songs WHERE id IN (OLD.song_id, NEW.song_id) AND status = 'approved'
  ON CONFLICT(streamer_id) DO UPDATE SET revision = revision + 1;
END;

CREATE TRIGGER IF NOT EXISTS fan_export_links_delete
AFTER DELETE ON song_work_links
FOR EACH ROW
BEGIN
  INSERT INTO fan_export_revisions (streamer_id, revision)
  SELECT DISTINCT streamer_id, 1 FROM songs WHERE id IN (OLD.song_id) AND status = 'approved'
  ON CONFLICT(streamer_id) DO UPDATE SET revision = revision + 1;
END;

-- Shared work tag edits must invalidate every linked approved streamer's
-- fan-site export, including several edits within one second. Requires 0009.
-- Apply against remote D1 (from admin/):
--   npx wrangler@latest d1 execute oshi-prism-db --remote --file=migrations/0010_fan_export_works_update.sql
-- Additive/idempotent; no rows are changed.
CREATE TRIGGER IF NOT EXISTS fan_export_works_update
AFTER UPDATE OF tags ON works
FOR EACH ROW WHEN OLD.tags IS NOT NEW.tags
BEGIN
  INSERT INTO fan_export_revisions (streamer_id, revision)
  SELECT DISTINCT song.streamer_id, 1
  FROM songs AS song JOIN song_work_links AS link ON link.song_id = song.id
  WHERE link.work_id = NEW.id AND song.status = 'approved'
  ON CONFLICT(streamer_id) DO UPDATE SET revision = revision + 1;
END;

-- One row per committed VOD correction apply, written in the apply's own catalog
-- batch: a row exists exactly when its batch committed, so an apply whose D1 call
-- rejected reads its row back by token, and the approval that recovers a 502
-- appliedToCatalog reads the note and summary that apply never wrote to Nova or announced.
-- Every feedback embed for the submission first closes its open rows (announced_at),
-- so a row never announces after a later outcome; it is posted anyway if that claim
-- fails. An apply refused because another review landed while it ran closes its own
-- row only, posting nothing.
-- Append-only. Apply before deploying the worker that writes it (from admin/):
--   npx wrangler@latest d1 execute oshi-prism-db --remote --file=migrations/0011_vod_correction_applies.sql
-- Additive/idempotent; no rows are changed.
CREATE TABLE IF NOT EXISTS vod_correction_applies (
  token TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL,
  reviewer_note TEXT NOT NULL,
  summary TEXT NOT NULL,
  actor TEXT NOT NULL,
  applied_at TEXT NOT NULL DEFAULT (datetime('now')),
  announced_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_vod_correction_applies_submission
  ON vod_correction_applies(submission_id);
