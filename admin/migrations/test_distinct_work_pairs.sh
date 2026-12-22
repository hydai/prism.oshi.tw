#!/bin/sh
set -eu

fresh_db="$(mktemp /tmp/prism-distinct-work-pairs-fresh.XXXXXX.sqlite3)"
legacy_db="$(mktemp /tmp/prism-distinct-work-pairs-legacy.XXXXXX.sqlite3)"
trap 'rm -f "$fresh_db" "$legacy_db"' EXIT

assert_sql() {
  database="$1"
  sql="$2"
  expected="$3"
  label="$4"
  actual="$(sqlite3 "$database" "$sql")"
  if [ "$actual" != "$expected" ]; then
    echo "FAIL: $label (expected $expected, got $actual)" >&2
    exit 1
  fi
}

refuse_sql() {
  if sqlite3 "$1" "$2" 2>/dev/null; then
    echo "FAIL: $3" >&2
    exit 1
  fi
}

names="SELECT group_concat(name, ' ') FROM (
         SELECT name FROM sqlite_master WHERE name LIKE '%distinct%' AND name NOT LIKE 'sqlite_%' ORDER BY name
       );"
definitions="SELECT group_concat(sql, char(10)) FROM (
               SELECT sql FROM sqlite_master WHERE name LIKE '%distinct%' AND sql IS NOT NULL ORDER BY name
             );"
revision='SELECT revision FROM work_match_state WHERE id = 1;'

# --- Fresh DB: schema.sql alone must create the table, its index and its triggers ---
sqlite3 "$fresh_db" < schema.sql
sqlite3 "$fresh_db" < schema.sql

assert_sql "$fresh_db" "$names" \
  'distinct_work_pairs distinct_work_pairs_follow_merge idx_distinct_work_pairs_high work_match_distinct_pairs_delete_revision work_match_distinct_pairs_insert_revision' \
  'fresh schema creates the marks, their index and their triggers'

# --- Legacy simulation: a production DB that predates this migration ---
sqlite3 "$legacy_db" < schema.sql
sqlite3 "$legacy_db" <<'SQL'
DROP TRIGGER distinct_work_pairs_follow_merge;
DROP TABLE distinct_work_pairs;
SQL
assert_sql "$legacy_db" "$names" '' 'the legacy database has no marks yet'

sqlite3 "$legacy_db" < migrations/0014_distinct_work_pairs.sql
sqlite3 "$legacy_db" < migrations/0014_distinct_work_pairs.sql

assert_sql "$legacy_db" "$definitions" "$(sqlite3 "$fresh_db" "$definitions")" \
  'the migration creates exactly what schema.sql creates'

# --- One row per unordered pair of two different works, and someone who marked it ---
sqlite3 "$legacy_db" "INSERT INTO works (id, title, original_artist) VALUES
  ('w-a', 'A', 'Artist'), ('w-b', 'B', 'Artist'), ('w-c', 'C', 'Artist'), ('w-d', 'D', 'Artist'),
  ('w-e', 'E', 'Artist');"
insert_pair='INSERT INTO distinct_work_pairs (low_work_id, high_work_id, marked_by) VALUES'
refuse_sql "$legacy_db" "$insert_pair ('w-b', 'w-a', 'curator@example.com');" 'the lower ID comes first'
refuse_sql "$legacy_db" "$insert_pair ('w-a', 'w-a', 'curator@example.com');" 'a work is not marked against itself'
refuse_sql "$legacy_db" "$insert_pair ('w-a', 'w-b', '');" 'a mark names who made it'

# --- Every mark raises the catalog revision, so a merge from an older scan is refused ---
before="$(sqlite3 "$legacy_db" "$revision")"
sqlite3 "$legacy_db" "INSERT INTO distinct_work_pairs (low_work_id, high_work_id, marked_by, marked_at) VALUES
  ('w-a', 'w-b', 'curator@example.com', '2026-01-01 00:00:00'),
  ('w-b', 'w-c', 'curator@example.com', '2026-01-02 00:00:00'),
  ('w-b', 'w-d', 'curator@example.com', '2026-01-03 00:00:00'),
  ('w-b', 'w-e', 'curator@example.com', '2026-01-04 00:00:00');"
assert_sql "$legacy_db" "$revision" "$((before + 4))" 'each mark raises the revision'

# --- A merge records the retired work in work_aliases, then deletes it: its marks move, never to a pair of itself ---
sqlite3 "$legacy_db" "PRAGMA foreign_keys = ON;
  INSERT INTO work_aliases (source_work_id, canonical_work_id, source_title, source_original_artist, source_tags, merged_by)
  VALUES ('w-b', 'w-d', 'B', 'Artist', '[]', 'curator@example.com');
  DELETE FROM works WHERE id = 'w-b';"
assert_sql "$legacy_db" \
  "SELECT group_concat(low_work_id || ' ' || high_work_id || ' ' || marked_at, ', ') FROM (
     SELECT low_work_id, high_work_id, marked_at FROM distinct_work_pairs ORDER BY marked_at
   );" \
  'w-a w-d 2026-01-01 00:00:00, w-c w-d 2026-01-02 00:00:00, w-d w-e 2026-01-04 00:00:00' \
  'the marks of a retired work move to the work that stays, with their date'

before="$(sqlite3 "$legacy_db" "$revision")"
sqlite3 "$legacy_db" "DELETE FROM distinct_work_pairs WHERE low_work_id = 'w-a';"
assert_sql "$legacy_db" "$revision" "$((before + 1))" 'an undo raises the revision'

plan="$(sqlite3 "$legacy_db" "EXPLAIN QUERY PLAN SELECT low_work_id FROM distinct_work_pairs WHERE high_work_id = 'w-a';")"
if ! printf '%s\n' "$plan" | grep -q 'idx_distinct_work_pairs_high'; then
  echo "FAIL: a lookup by the higher ID reads the index (plan: $plan)" >&2
  exit 1
fi

assert_sql "$legacy_db" \
  'PRAGMA integrity_check;' \
  'ok' \
  'SQLite integrity after migration'

echo '✓ marks of different songs: schema.sql and migration 0014 agree, one row per pair, and a merge carries them along'
