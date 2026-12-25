-- Migration 0017: per-channel song pages and recent dashboard entries.
-- Take a Time Travel bookmark, then run from admin/:
--   npx wrangler@latest d1 execute oshi-prism-db --remote --command "$(grep -v '^--' migrations/0017_admin_list_indexes.sql)"
--
-- Multiple rows in an import can have the same creation time. The final id
-- matches the stable tie-breaker on both lists.
CREATE INDEX IF NOT EXISTS idx_songs_streamer_created_id
  ON songs(streamer_id, created_at DESC, id);
CREATE INDEX IF NOT EXISTS idx_streams_streamer_created_id
  ON streams(streamer_id, created_at DESC, id);

-- Migration 0005 also defines UNIQUE(title, original_artist). Its automatic
-- index has the same keys, collations and sort directions as this manual copy.
DROP INDEX IF EXISTS idx_works_title_artist;

PRAGMA optimize;
