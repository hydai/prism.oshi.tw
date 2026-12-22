-- Migration 0014: pairs of global works that are different songs
--
-- Apply against remote D1 (from admin/ directory):
--   npx wrangler@latest d1 execute oshi-prism-db --remote --file=migrations/0014_distinct_work_pairs.sql
--
-- The Harmonizer lists songs with the same or a similar title as merge
-- candidates. "Not the same song" writes one row here per pair of works: the scan
-- then no longer suggests the pair, in any channel, and both merges (Harmonizer
-- and Works review) refuse it until the mark is undone. This file marks nothing.
--
-- A mark changes no song, work or performance. Like every change a merge depends
-- on, it raises work_match_state.revision, so a merge from a scan made before the
-- mark is refused.
--
-- MUST be applied BEFORE the admin worker that reads this table is deployed:
-- without it every song scan and every merge of two works fails. Additive and
-- idempotent; no existing rows are changed.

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
