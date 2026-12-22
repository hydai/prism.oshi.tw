#!/bin/sh
set -eu

ADMIN_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
MIGRATION="$ADMIN_DIR/migrations/0012_fix_mizuki_song_credits.sql"
TMP_DIR=$(mktemp -d "${TMPDIR:-/tmp}/prism-song-credits.XXXXXX")
REVIEWED_DB="$TMP_DIR/reviewed.sqlite3"
DB_PATH="$TMP_DIR/test.sqlite3"
trap 'rm -rf "$TMP_DIR"' EXIT

# D1 enforces foreign keys and undoes a file that fails. The sqlite3 shell does
# neither by itself, so -bail stands in for the undo: it stops at the first
# error, and nothing may have been written before it.
run_file() {
  sqlite3 -bail -cmd 'PRAGMA foreign_keys = ON;' "$DB_PATH" < "$1"
}

assert_sql() {
  label=$1
  query=$2
  expected=$3
  actual=$(sqlite3 "$DB_PATH" "$query")
  if [ "$actual" != "$expected" ]; then
    printf 'FAIL: %s\n--- expected\n%s\n--- got\n%s\n' "$label" "$expected" "$actual" >&2
    exit 1
  fi
}

# --- The rows the review was made on, with the ids they have in production ---
sqlite3 "$REVIEWED_DB" < "$ADMIN_DIR/schema.sql"
sqlite3 -bail "$REVIEWED_DB" <<'SQL'
PRAGMA foreign_keys = ON;

INSERT INTO songs (id, streamer_id, title, original_artist, status) VALUES
  ('song-4', 'mizuki', 'Dear', 'Mrs. GREEN APPLE', 'approved'),
  ('song-1167', 'mizuki', 'Fairytale,', 'buzzG', 'approved'),
  ('song-1734', 'mizuki', 'ホール・ニュー・ワールド', 'Naomi Scott & Mena Massoud', 'approved'),
  ('song-1737', 'mizuki', 'リメンバー・ミー', '豐原江理佳', 'approved'),
  ('song-1756', 'mizuki', '黃昏市長', '糜先生', 'approved'),
  ('song-2054', 'mizuki', 'A Whole New World', 'Naomi Scott & Mena Massoud', 'approved'),
  ('song-2580', 'mizuki', 'Jingle Bells', 'Jingle Bells', 'approved'),
  ('song-other-a', 'other-a', 'Dear', '19''s Sound Factory', 'approved'),
  ('song-other-b', 'other-b', 'Dear', '19''s Sound Factory feat. 初音ミク', 'approved'),
  ('song-other-c', 'other-c', 'Dear', 'Mrs. GREEN APPLE', 'approved');

INSERT INTO works (id, title, original_artist, tags) VALUES
  ('work-song-4', 'Dear', 'Mrs. GREEN APPLE', '["language:ja"]'),
  ('work-song-fbff3b8e', 'Dear', '19''s Sound Factory feat. 初音ミク', '["language:ja","source:vocaloid"]'),
  ('work-song-1167', 'Fairytale,', 'buzzG', '["language:ja"]'),
  ('work-song-1734', 'ホール・ニュー・ワールド', 'Naomi Scott & Mena Massoud', '["language:ja"]'),
  ('work-song-1737', 'リメンバー・ミー', '豐原江理佳', '["language:ja"]'),
  ('work-song-1756', '黃昏市長', '糜先生', '[]'),
  ('work-song-2054', 'A Whole New World', 'Naomi Scott & Mena Massoud', '[]'),
  ('work-song-2580', 'Jingle Bells', 'Jingle Bells', '[]');

INSERT INTO song_work_links (song_id, work_id, link_method, linked_by) VALUES
  ('song-4', 'work-song-4', 'migration_exact', 'seed'),
  ('song-1167', 'work-song-1167', 'migration_exact', 'seed'),
  ('song-1734', 'work-song-1734', 'migration_exact', 'seed'),
  ('song-1737', 'work-song-1737', 'migration_exact', 'seed'),
  ('song-1756', 'work-song-1756', 'migration_exact', 'seed'),
  ('song-2054', 'work-song-2054', 'migration_exact', 'seed'),
  ('song-2580', 'work-song-2580', 'migration_exact', 'seed'),
  ('song-other-a', 'work-song-4', 'manual', 'seed'),
  ('song-other-b', 'work-song-fbff3b8e', 'migration_exact', 'seed'),
  ('song-other-c', 'work-song-4', 'import_exact', 'seed');

INSERT INTO song_aliases (
  source_song_id, canonical_song_id, streamer_id, source_title, source_original_artist,
  source_status, source_tags, source_submitted_by, source_reviewed_by, source_created_at, merged_by
) VALUES
  ('song-799', 'song-4', 'mizuki', 'Dear', '19-iku-', 'approved', '[]', 'submitter', 'reviewer', '2026-03-01 08:31:09', 'curator'),
  ('song-1552', 'song-4', 'mizuki', 'Dear', '19''s Sound Factory', 'approved', '[]', 'submitter', 'reviewer', '2026-03-01 08:32:13', 'curator'),
  ('song-1855', 'song-1167', 'mizuki', 'Fairytale,', 'buzzG', 'approved', '[]', 'submitter', 'reviewer', '2026-03-01 08:32:37', 'migration:0004-exact-identity'),
  ('song-2428', 'song-1167', 'mizuki', 'Fairytale,', 'buzzG', 'approved', '[]', 'submitter', 'reviewer', '2026-03-01 08:33:26', 'migration:0004-exact-identity'),
  ('song-2769', 'song-1167', 'mizuki', 'Fairytale,', 'buzzG', 'approved', '[]', 'submitter', 'reviewer', '2026-03-01 08:33:58', 'migration:0004-exact-identity'),
  ('song-2966', 'song-2054', 'mizuki', 'a whole new world', 'Naomi Scott & Mena Massoud', 'approved', '[]', 'submitter', 'reviewer', '2026-03-01 08:34:14', 'curator');

INSERT INTO work_aliases (
  source_work_id, canonical_work_id, source_title, source_original_artist, source_tags, merged_by
) VALUES
  ('work-song-799', 'work-song-4', 'Dear', '19-iku-', '[]', 'curator'),
  ('work-song-1552', 'work-song-4', 'Dear', '19''s Sound Factory', '[]', 'curator'),
  ('work-song-2966', 'work-song-2054', 'a whole new world', 'Naomi Scott & Mena Massoud', '[]', 'curator');

INSERT INTO performances (id, streamer_id, song_id, stream_id, date, stream_title, video_id, timestamp, status) VALUES
  ('p4-1', 'mizuki', 'song-4', 'stream-2025-03-26', '2025-03-26', '', 'video-a', 1720, 'approved'),
  ('p4-4', 'mizuki', 'song-4', 'stream-2025-11-08', '2025-11-08', '', 'video-b', 8019, 'approved'),
  ('p799-1', 'mizuki', 'song-4', 'stream-2022-07-16', '2022-07-16', '', 'video-c', 1939, 'approved'),
  ('p1552-1', 'mizuki', 'song-4', 'stream-2023-03-18', '2023-03-18', '', 'video-d', 2613, 'approved'),
  ('p1552-2', 'mizuki', 'song-4', 'stream-2025-11-08', '2025-11-08', '', 'video-b', 1208, 'approved'),
  ('p1167-1', 'mizuki', 'song-1167', 'stream-2022-03-25', '2022-03-25', '', 'video-e', 4857, 'approved'),
  ('p1855-1', 'mizuki', 'song-1167', 'stream-2023-09-09', '2023-09-09', '', 'video-f', 3701, 'approved'),
  ('p2428-1', 'mizuki', 'song-1167', 'stream-2024-09-28', '2024-09-28', '', 'video-g', 8173, 'approved'),
  ('p2769-1', 'mizuki', 'song-1167', 'stream-2025-03-21', '2025-03-21', '', 'video-h', 2816, 'approved'),
  ('p1734-1', 'mizuki', 'song-1734', 'stream-2023-06-16', '2023-06-16', '', 'video-i', 5980, 'approved'),
  ('p1737-1', 'mizuki', 'song-1737', 'stream-2023-06-16', '2023-06-16', '', 'video-i', 7680, 'approved'),
  ('p1756-1', 'mizuki', 'song-1756', 'stream-2023-06-24', '2023-06-24', '', 'video-j', 7078, 'approved'),
  ('p2054-1', 'mizuki', 'song-2054', 'stream-2024-02-29', '2024-02-29', '', 'video-k', 5768, 'approved'),
  ('p2580-1', 'mizuki', 'song-2580', 'stream-2024-12-24', '2024-12-24', '', 'video-l', 7577, 'approved'),
  ('p-other-a', 'other-a', 'song-other-a', 'stream-other-a', '2026-03-31', '', 'video-m', 7436, 'approved');
SQL

# --- Applied to the reviewed rows ---
cp "$REVIEWED_DB" "$DB_PATH"
run_file "$MIGRATION"

assert_sql 'every song has the credit that was reviewed' \
  "SELECT id, title, original_artist FROM songs ORDER BY id;" \
  "song-1167|Fairytale,|buzzG
song-1737|リメンバー・ミー|石橋陽彩
song-1756|黃昏市長|麋先生
song-1855|Fairytale, [reunion]|buzzG
song-2054|A Whole New World|Naomi Scott & Mena Massoud
song-2580|Jingle Bells|James Lord Pierpont
song-4|Dear|Mrs. GREEN APPLE
song-799|Dear|19-iku-
song-other-a|Dear|19's Sound Factory
song-other-b|Dear|19's Sound Factory feat. 初音ミク
song-other-c|Dear|Mrs. GREEN APPLE"

assert_sql 'only the reviewed performances moved, and none was lost' \
  "SELECT id, song_id FROM performances ORDER BY id;" \
  "p-other-a|song-other-a
p1167-1|song-1167
p1552-1|song-799
p1552-2|song-799
p1734-1|song-2054
p1737-1|song-1737
p1756-1|song-1756
p1855-1|song-1855
p2054-1|song-2054
p2428-1|song-1855
p2580-1|song-2580
p2769-1|song-1855
p4-1|song-4
p4-4|song-4
p799-1|song-799"

assert_sql 'a restored song keeps what its alias had recorded' \
  "SELECT id, streamer_id, status, tags, submitted_by, reviewed_by, created_at
   FROM songs WHERE id IN ('song-799', 'song-1855') ORDER BY id;" \
  "song-1855|mizuki|approved|[]|submitter|reviewer|2026-03-01 08:32:37
song-799|mizuki|approved|[]|submitter|reviewer|2026-03-01 08:31:09"

# other-a was filed under Mrs. GREEN APPLE through the alias the merge had left.
assert_sql 'every song is linked to the work it really is' \
  "SELECT link.song_id, work.title, work.original_artist, work.tags
   FROM song_work_links AS link JOIN works AS work ON work.id = link.work_id ORDER BY link.song_id;" \
  "song-1167|Fairytale,|buzzG|[\"language:ja\"]
song-1737|リメンバー・ミー|石橋陽彩|[\"language:ja\"]
song-1756|黃昏市長|麋先生|[]
song-1855|Fairytale, [reunion]|buzzG|[\"language:ja\"]
song-2054|A Whole New World|Naomi Scott & Mena Massoud|[]
song-2580|Jingle Bells|James Lord Pierpont|[]
song-4|Dear|Mrs. GREEN APPLE|[\"language:ja\"]
song-799|Dear|19's Sound Factory feat. 初音ミク|[\"language:ja\",\"source:vocaloid\"]
song-other-a|Dear|19's Sound Factory feat. 初音ミク|[\"language:ja\",\"source:vocaloid\"]
song-other-b|Dear|19's Sound Factory feat. 初音ミク|[\"language:ja\",\"source:vocaloid\"]
song-other-c|Dear|Mrs. GREEN APPLE|[\"language:ja\"]"

assert_sql 'no work is left without a song' \
  "SELECT id FROM works WHERE id NOT IN (SELECT work_id FROM song_work_links);" ''

assert_sql 'song aliases name the song each source belongs to now' \
  "SELECT source_song_id, canonical_song_id FROM song_aliases ORDER BY source_song_id;" \
  "song-1552|song-799
song-1734|song-2054
song-2428|song-1855
song-2769|song-1855
song-2966|song-2054"

assert_sql 'a later import of each spelling finds the right work' \
  "SELECT source_title, source_original_artist, canonical_work_id FROM work_aliases ORDER BY source_work_id;" \
  "Dear|19's Sound Factory|work-song-fbff3b8e
ホール・ニュー・ワールド|Naomi Scott & Mena Massoud|work-song-2054
a whole new world|Naomi Scott & Mena Massoud|work-song-2054
Dear|19-iku-|work-song-fbff3b8e"

assert_sql 'the guard row is gone' "SELECT COUNT(*) FROM merge_guards;" '0'
assert_sql 'SQLite integrity' "PRAGMA integrity_check;" 'ok'
assert_sql 'foreign keys' "SELECT COUNT(*) FROM pragma_foreign_key_check;" '0'

# --- Refused, without writing anything, when the rows are not the reviewed ones ---
assert_refused() {
  label=$1
  sqlite3 "$DB_PATH" .dump > "$TMP_DIR/before.sql"
  if run_file "$MIGRATION" 2> "$TMP_DIR/error.txt"; then
    echo "FAIL: $label: the migration was applied" >&2
    exit 1
  fi
  if ! grep -q 'NOT NULL constraint failed: merge_guards.canonical_id' "$TMP_DIR/error.txt"; then
    echo "FAIL: $label: stopped by something other than the guard: $(cat "$TMP_DIR/error.txt")" >&2
    exit 1
  fi
  sqlite3 "$DB_PATH" .dump > "$TMP_DIR/after.sql"
  if ! cmp -s "$TMP_DIR/before.sql" "$TMP_DIR/after.sql"; then
    echo "FAIL: $label: the refused migration changed the database" >&2
    exit 1
  fi
}

assert_refused_after() {
  cp "$REVIEWED_DB" "$DB_PATH"
  sqlite3 -bail -cmd 'PRAGMA foreign_keys = ON;' "$DB_PATH" "$2"
  assert_refused "$1"
}

assert_refused 'run a second time'

# Deleting song-1734 would take a performance added after the review with it.
assert_refused_after 'a new performance of the song that is merged away' \
  "INSERT INTO performances (id, streamer_id, song_id, stream_id, date, stream_title, video_id, timestamp, status)
   VALUES ('p-new', 'mizuki', 'song-1734', 'stream-new', '2027-01-01', '', 'video-new', 60, 'approved');"
assert_refused_after 'a reviewed performance has moved' \
  "UPDATE performances SET song_id = 'song-2054' WHERE id = 'p1552-2';"
assert_refused_after 'a credit was corrected by hand' \
  "UPDATE songs SET original_artist = '石橋陽彩' WHERE id = 'song-1737';"
assert_refused_after 'a title was changed by hand' \
  "UPDATE songs SET title = 'A Whole New World (English)' WHERE id = 'song-2054';"
assert_refused_after 'a merge record is missing' \
  "DELETE FROM song_aliases WHERE source_song_id = 'song-2769';"
assert_refused_after 'another channel now uses the work that is merged away' \
  "UPDATE song_work_links SET work_id = 'work-song-1734' WHERE song_id = 'song-other-b';"
assert_refused_after 'a song moved to another work' \
  "UPDATE song_work_links SET work_id = 'work-song-4' WHERE song_id = 'song-1756';"
assert_refused_after 'the work of 19-iku- was merged away' \
  "UPDATE song_work_links SET work_id = 'work-song-4' WHERE song_id = 'song-other-b';
   DELETE FROM works WHERE id = 'work-song-fbff3b8e';"

echo "✓ mizuki song credits: reviewed rows are corrected, any other state is left alone"
