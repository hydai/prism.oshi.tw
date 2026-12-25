-- Fixture rows for the browser gate (`npm run check:public-tools`), for Nova's LOCAL development database only.
-- Never run against production. Load them from tools/nova, after its schema:
--   node ../shared/wrangler.mts d1 execute oshi-prism-nova --local --file=../public-tools-check.seed.sql
-- INSERT OR REPLACE with fixed IDs, so that loading it again changes nothing. /status answers from a copy up to
-- a minute old, so a page asked for just after loading may not list these rows yet.

-- Two approved VTubers, for the picker of /vod: the scenarios choose between them.
INSERT OR REPLACE INTO submissions (
  id, youtube_channel_url, youtube_channel_url_normalized, slug, display_name, "group", display_order,
  status, submitted_at, reviewed_at
) VALUES
  ('sub-0000dddd', 'https://www.youtube.com/@gate-one', 'https://www.youtube.com/@gate-one', 'gate-one', 'Gate One', '閘門測試', 901,
   'approved', '2026-12-01 10:00:00', '2026-12-02 10:00:00'),
  ('sub-0000eeee', 'https://www.youtube.com/@gate-two', 'https://www.youtube.com/@gate-two', 'gate-two', 'Gate Two', '閘門測試', 902,
   'approved', '2026-12-01 10:05:00', '2026-12-02 10:05:00');

-- A rejected recommendation, with its reason.
INSERT OR REPLACE INTO submissions (
  id, youtube_channel_url, youtube_channel_url_normalized, slug, display_name, display_order,
  status, submitted_at, reviewed_at, reviewer_note
) VALUES
  ('sub-0000cccc', 'https://www.youtube.com/@gate-rejected', 'https://www.youtube.com/@gate-rejected', 'gate-rejected',
   'Gate Rejected', 903, 'rejected', '2026-12-03 10:00:00', '2026-12-04 10:00:00', '頻道還沒有公開的歌回');

-- Two VOD submissions of Gate One: a rejected one with its reason, and a pending one.
INSERT OR REPLACE INTO vod_submissions (
  id, streamer_slug, video_id, video_url, stream_title, stream_date, status, submitted_at, reviewed_at, reviewer_note
) VALUES
  ('vod-0000aaaa', 'gate-one', 'GATEREJECTD', 'https://www.youtube.com/watch?v=GATEREJECTD', '閘門歌回（未通過）',
   '2026-12-01', 'rejected', '2026-12-05 10:00:00', '2026-12-06 10:00:00', '時間戳缺少結束時間'),
  ('vod-0000bbbb', 'gate-one', 'GATEPENDING', 'https://www.youtube.com/watch?v=GATEPENDING', '閘門歌回（審核中）',
   '2026-12-03', 'pending', '2026-12-07 10:00:00', NULL, '');

INSERT OR REPLACE INTO vod_songs (
  id, vod_submission_id, song_title, original_artist, start_timestamp, end_timestamp, sort_order
) VALUES
  ('vsong-0000aaaa', 'vod-0000aaaa', 'Gate Song A', 'Gate Artist', 30, NULL, 0),
  ('vsong-0000bbbb', 'vod-0000bbbb', 'Gate Song B', 'Gate Artist', 30, 330, 0);
