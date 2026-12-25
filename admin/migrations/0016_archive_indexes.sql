-- Migration 0016: indexes for Nova's status page and the fan archive snapshots
--
-- Deploy Nova's listAdminStreams change first. The old GROUP BY s.id can
-- require an extra sort once SQLite starts reading streams in date order.
-- Then take a Time Travel bookmark and run from admin/:
--   npx wrangler@latest d1 execute oshi-prism-db --remote --command "$(grep -v '^--' migrations/0016_archive_indexes.sql)"
--
-- Across all channels the snapshots filter by status and group by streamer_id.
-- For a single channel both columns are fixed. Include the timestamps and the
-- song id used to look up each work link. Nova reads streams in date and id order.
CREATE INDEX IF NOT EXISTS idx_songs_status_streamer_updated_id
  ON songs(status, streamer_id, updated_at, id);
CREATE INDEX IF NOT EXISTS idx_performances_status_streamer_updated
  ON performances(status, streamer_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_streams_status_streamer_date_id_updated
  ON streams(status, streamer_id, date DESC, id, updated_at);

-- The new indexes also serve status-only lookups. Keep (streamer_id, status)
-- for the Admin dashboard's per-channel counts grouped by status.
DROP INDEX IF EXISTS idx_songs_status;
DROP INDEX IF EXISTS idx_performances_status;
DROP INDEX IF EXISTS idx_streams_status;

PRAGMA optimize;
