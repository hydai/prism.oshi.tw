-- Give five submitted VODs the day they started in Taiwan. /status shows it.
-- Where a contributor gave no date, the worker took it from YouTube's start time. That is in UTC, so a stream that
-- started between midnight and eight in the morning in Taiwan got the day before. On 2026-12-24 every submission was
-- compared with the start time that YouTube gives for its video. The first two have the day in UTC. The other three
-- were typed wrong; admin/migrations/0015 corrects the same streams there.
-- A row changes only while it has the date that was compared, so a second run does nothing.
UPDATE vod_submissions SET stream_date = '2026-04-07' WHERE video_id = 'cSoSm46DxN0' AND stream_date = '2026-04-06';
UPDATE vod_submissions SET stream_date = '2026-04-01' WHERE video_id = 'RT7d7ypuomI' AND stream_date = '2026-03-31';
UPDATE vod_submissions SET stream_date = '2026-08-02' WHERE video_id = 'XlioyFAXBeo' AND stream_date = '2025-08-02';
UPDATE vod_submissions SET stream_date = '2026-05-10' WHERE video_id = 'jIqb5uCl_bE' AND stream_date = '2026-10-05';
UPDATE vod_submissions SET stream_date = '2026-08-03' WHERE video_id = 'wtj6w82Jx1I' AND stream_date = '2026-08-07';
