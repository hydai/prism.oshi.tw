-- Migration 0012: correct six mizuki songs that were merged or credited wrongly
--
-- Apply against remote D1 (from admin/ directory), after taking a Time Travel
-- bookmark:
--   npx wrangler@latest d1 execute oshi-prism-db --remote --file=migrations/0012_fix_mizuki_song_credits.sql
--
-- What was sung was checked against the setlists in each stream's comments and
-- against the credits this repository had before the merges:
--   * Dear: three of the seven performances (2022-07-16, 2023-03-18, and
--     2025-11-08 at 0:20:08) are the song by 19-iku-. They were merged into
--     Mrs. GREEN APPLE's Dear, and the work aliases that merge left file every
--     channel's Dear by 19 there too.
--   * Fairytale, [reunion]: three of the five performances under "Fairytale,"
--     (2023-09-09, 2024-09-28, 2025-03-21) are this version. The rows had lost
--     the suffix before 0004 merged them.
--   * ホール・ニュー・ワールド: its one performance (2023-06-16) was sung in
--     English, so it belongs to A Whole New World.
--   * リメンバー・ミー, Jingle Bells and 黃昏市長 had a wrong original artist.
--
-- Applies once, and only to the rows that were reviewed: the first statement
-- fails if one of them has changed since, or if this file has already run.
-- `d1 execute --remote --file` then puts the database back as it was.

INSERT INTO merge_guards (guard_token, canonical_id, actor)
SELECT
  'migration:0012-song-credits',
  -- Without a match this is NULL, which canonical_id does not accept.
  CASE WHEN
    (SELECT COUNT(*) FROM performances
     WHERE (song_id = 'song-4' AND id IN ('p799-1', 'p1552-1', 'p1552-2'))
        OR (song_id = 'song-1167' AND id IN ('p1855-1', 'p2428-1', 'p2769-1'))) = 6
    AND (SELECT COUNT(*) FROM songs
         WHERE (id = 'song-4' AND title = 'Dear' AND original_artist = 'Mrs. GREEN APPLE')
            OR (id = 'song-1167' AND title = 'Fairytale,' AND original_artist = 'buzzG')
            OR (id = 'song-1734' AND title = 'ホール・ニュー・ワールド' AND original_artist = 'Naomi Scott & Mena Massoud')
            OR (id = 'song-2054' AND title = 'A Whole New World' AND original_artist = 'Naomi Scott & Mena Massoud')
            OR (id = 'song-1737' AND title = 'リメンバー・ミー' AND original_artist = '豐原江理佳')
            OR (id = 'song-2580' AND title = 'Jingle Bells' AND original_artist = 'Jingle Bells')
            OR (id = 'song-1756' AND title = '黃昏市長' AND original_artist = '糜先生')) = 7
    AND (SELECT COUNT(*) FROM song_aliases
         WHERE (canonical_song_id = 'song-4' AND source_song_id IN ('song-799', 'song-1552'))
            OR (canonical_song_id = 'song-1167' AND source_song_id IN ('song-1855', 'song-2428', 'song-2769'))) = 5
    AND (SELECT COUNT(*) FROM song_work_links
         WHERE work_id = 'work-' || song_id
           AND song_id IN ('song-1167', 'song-2054', 'song-1737', 'song-2580', 'song-1756')) = 5
    AND EXISTS (SELECT 1 FROM works
                WHERE id = 'work-song-fbff3b8e' AND title = 'Dear'
                  AND original_artist = '19''s Sound Factory feat. 初音ミク')
    -- These two rows are deleted below, so nothing else may hang on them.
    AND (SELECT group_concat(id) FROM performances WHERE song_id = 'song-1734') = 'p1734-1'
    AND (SELECT group_concat(song_id) FROM song_work_links WHERE work_id = 'work-song-1734') = 'song-1734'
  THEN 'reviewed' END,
  'migration:0012-song-credits';

-- Bring back the two songs that were merged away.
INSERT INTO songs (
  id, streamer_id, title, original_artist, tags, status,
  submitted_by, reviewed_by, created_at, updated_at
)
SELECT
  source_song_id,
  streamer_id,
  CASE source_song_id WHEN 'song-1855' THEN 'Fairytale, [reunion]' ELSE source_title END,
  source_original_artist,
  source_tags,
  source_status,
  source_submitted_by,
  source_reviewed_by,
  source_created_at,
  datetime('now')
FROM song_aliases
WHERE source_song_id IN ('song-799', 'song-1855');

INSERT INTO works (id, title, original_artist, tags)
SELECT 'work-song-1855', 'Fairytale, [reunion]', original_artist, tags
FROM works
WHERE id = 'work-song-1167';

INSERT INTO song_work_links (song_id, work_id, link_method, linked_by) VALUES
  ('song-799', 'work-song-fbff3b8e', 'manual', 'migration:0012-song-credits'),
  ('song-1855', 'work-song-1855', 'manual', 'migration:0012-song-credits');

UPDATE performances
SET song_id = 'song-799', updated_at = datetime('now')
WHERE id IN ('p799-1', 'p1552-1', 'p1552-2');

UPDATE performances
SET song_id = 'song-1855', updated_at = datetime('now')
WHERE id IN ('p1855-1', 'p2428-1', 'p2769-1');

DELETE FROM song_aliases WHERE source_song_id IN ('song-799', 'song-1855');
UPDATE song_aliases SET canonical_song_id = 'song-799' WHERE source_song_id = 'song-1552';
UPDATE song_aliases SET canonical_song_id = 'song-1855' WHERE source_song_id IN ('song-2428', 'song-2769');

-- Dear under either name of 19 is one work, in every channel.
UPDATE work_aliases
SET canonical_work_id = 'work-song-fbff3b8e'
WHERE canonical_work_id = 'work-song-4'
  AND source_work_id IN ('work-song-799', 'work-song-1552');

UPDATE song_work_links
SET
  work_id = 'work-song-fbff3b8e',
  link_method = 'manual',
  linked_by = 'migration:0012-song-credits',
  updated_at = datetime('now')
WHERE work_id = 'work-song-4'
  AND song_id IN (
    SELECT id FROM songs
    WHERE title = 'Dear' AND original_artist IN ('19-iku-', '19''s Sound Factory')
  );

-- Merge the English performance into A Whole New World. Unlike a merge in
-- Admin, this leaves the language:ja tag of the merged work in its alias.
INSERT INTO song_aliases (
  source_song_id, canonical_song_id, streamer_id,
  source_title, source_original_artist, source_status, source_tags,
  source_submitted_by, source_reviewed_by, source_created_at, merged_by
)
SELECT
  id, 'song-2054', streamer_id,
  title, original_artist, status, tags,
  submitted_by, reviewed_by, created_at, 'migration:0012-song-credits'
FROM songs
WHERE id = 'song-1734';

UPDATE performances
SET song_id = 'song-2054', updated_at = datetime('now')
WHERE song_id = 'song-1734';

DELETE FROM songs WHERE id = 'song-1734';

INSERT INTO work_aliases (
  source_work_id, canonical_work_id, source_title,
  source_original_artist, source_tags, merged_by
)
SELECT id, 'work-song-2054', title, original_artist, tags, 'migration:0012-song-credits'
FROM works
WHERE id = 'work-song-1734';

DELETE FROM works WHERE id = 'work-song-1734';

-- Correct the artists. The works change in place, so the wrong credits do not
-- stay behind as works without a song.
UPDATE songs
SET
  original_artist = CASE id
    WHEN 'song-1737' THEN '石橋陽彩'
    WHEN 'song-2580' THEN 'James Lord Pierpont'
    WHEN 'song-1756' THEN '麋先生'
  END,
  updated_at = datetime('now')
WHERE id IN ('song-1737', 'song-2580', 'song-1756');

UPDATE works
SET
  original_artist = CASE id
    WHEN 'work-song-1737' THEN '石橋陽彩'
    WHEN 'work-song-2580' THEN 'James Lord Pierpont'
    WHEN 'work-song-1756' THEN '麋先生'
  END,
  updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now')
WHERE id IN ('work-song-1737', 'work-song-2580', 'work-song-1756');

DELETE FROM merge_guards WHERE guard_token = 'migration:0012-song-credits';
