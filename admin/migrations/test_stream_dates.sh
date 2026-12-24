#!/bin/sh
set -eu

ADMIN_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
MIGRATION="$ADMIN_DIR/migrations/0015_date_streams_in_taiwan.sql"
TMP_DIR=$(mktemp -d "${TMPDIR:-/tmp}/prism-stream-dates.XXXXXX")
DB_PATH="$TMP_DIR/test.sqlite3"
trap 'rm -rf "$TMP_DIR"' EXIT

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

# The migration's own rows: stream, its video, the date it has and the date it gets.
listed=$(grep "^  ('stream-" "$MIGRATION")

sqlite3 "$DB_PATH" < "$ADMIN_DIR/schema.sql"
sqlite3 -bail "$DB_PATH" <<SQL
CREATE TABLE listed (id PRIMARY KEY, video_id UNIQUE, old_date, taiwan_date);
INSERT INTO listed VALUES
$listed;

-- As they are in production, but for two that were changed after the review.
INSERT INTO streams (id, streamer_id, title, date, video_id, youtube_url, updated_at)
SELECT id, 'singer', 'A stream', old_date, video_id, 'https://www.youtube.com/watch?v=' || video_id, '2026-01-01 00:00:00' FROM listed;
UPDATE streams SET date = '2020-01-01' WHERE id = 'stream-2023-02-23';
UPDATE streams SET video_id = 'another-vid' WHERE id = 'stream-2022-09-29';
-- Not listed, on the same day as one that is.
INSERT INTO streams (id, streamer_id, title, date, video_id, youtube_url, updated_at)
VALUES ('stream-evening', 'singer', 'A stream', '2024-01-01', 'evening-vid', 'https://www.youtube.com/watch?v=evening-vid', '2026-01-01 00:00:00');

INSERT INTO songs (id, streamer_id, title, original_artist) VALUES ('song', 'singer', 'A song', 'An artist');
INSERT INTO performances (id, streamer_id, song_id, stream_id, date, stream_title, video_id, timestamp, updated_at)
SELECT 'p-' || id, 'singer', 'song', id, date, title, video_id, 60, '2026-01-01 00:00:00' FROM streams;
CREATE TABLE before AS SELECT id, date FROM streams;
SQL

sqlite3 -bail "$DB_PATH" < "$MIGRATION"

assert_sql 'a date in UTC is a day early, and these six were wrong in another way' \
  "SELECT id, taiwan_date FROM listed WHERE taiwan_date IS NOT date(old_date, '+1 day') ORDER BY id;" \
  'stream-2024-09-07|2024-09-06
stream-2025-08-02|2026-08-02
stream-2025-09-12|2025-09-10
stream-2026-08-07|2026-08-03
stream-2026-10-01|2026-10-03
stream-2026-10-05|2026-05-10'
assert_sql 'only a stream that was changed since, or is not listed, keeps its date' \
  "SELECT id, streams.date FROM streams JOIN before USING (id) LEFT JOIN listed USING (id)
   WHERE streams.date IS NOT taiwan_date OR streams.date = before.date ORDER BY id;" \
  'stream-2022-09-29|2022-09-29
stream-2023-02-23|2020-01-01
stream-evening|2024-01-01'
assert_sql 'a performance has the date of its stream' \
  "SELECT count(*) FROM performances JOIN streams ON streams.id = stream_id WHERE performances.date <> streams.date;" 0
assert_sql 'what changed says so, for the sync to the site, and nothing else does' \
  "SELECT count(*) FROM streams JOIN performances ON stream_id = streams.id JOIN before ON before.id = streams.id
   WHERE (streams.updated_at > '2026-01-01 00:00:00') <> (streams.date <> before.date)
      OR (performances.updated_at > '2026-01-01 00:00:00') <> (streams.date <> before.date);" 0

revision=$(sqlite3 "$DB_PATH" 'SELECT revision FROM vod_export_state;')
sqlite3 -bail "$DB_PATH" < "$MIGRATION"
assert_sql 'a second run changes nothing' 'SELECT revision FROM vod_export_state;' "$revision"

echo "✓ stream dates: the compared rows get Taiwan's day, with their performances, and any other row is left alone"
