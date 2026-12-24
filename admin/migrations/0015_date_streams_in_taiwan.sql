-- Migration 0015: date streams by the day they started in Taiwan
--
-- Apply against remote D1 (from admin/ directory), once the workers that date
-- new streams so are live, and after taking a Time Travel bookmark:
--   npx wrangler@latest d1 execute oshi-prism-db --remote --command "$(grep -v '^--' migrations/0015_date_streams_in_taiwan.sql)"
-- With --file, D1 answers no queries while it imports.
--
-- Admin's import and Nova took a stream's date from YouTube's start time, which
-- is in UTC, so one that started between midnight and eight in the morning in
-- Taiwan got the day before. On 2026-12-24 every stream was compared with the
-- time that YouTube gives for its video, which is when the stream started, or
-- when an upload was published. The first 29 rows are all that have the day in
-- UTC. The last six were typed wrong, or imported before the stream started.
--
-- A stream changes only while it has the video and the date that were compared,
-- so one corrected by hand since is left alone, and a second run does nothing.
-- The ids that hold a date stay as they are: links and performances use them.

WITH compared (stream_id, video_id, old_date, taiwan_date) AS (VALUES
  ('stream-5c56871c', '49Ptgqw726E', '2022-12-24', '2022-12-25'),
  ('stream-2024-07-18', '1y0b01KVasQ', '2024-07-18', '2024-07-19'),
  ('stream-e96dc0d6', 'SzR78DsR90U', '2025-06-30', '2025-07-01'),
  ('stream-b013fbc7', 'xsZYGTYGu1o', '2024-12-25', '2024-12-26'),
  ('stream-2023-02-23', 'R4EPlvTPa8Y', '2023-02-23', '2023-02-24'),
  ('stream-2021-12-12', 'dT8yqjDSSbM', '2021-12-12', '2021-12-13'),
  ('stream-1e0a4154', '9o-sKDb-tRc', '2022-06-18', '2022-06-19'),
  ('stream-2022-09-18', 'AsmtYqyOzQA', '2022-09-18', '2022-09-19'),
  ('stream-2022-09-29', 'NKbocLp4yO0', '2022-09-29', '2022-09-30'),
  ('stream-87cad796', 'h4EkKxRaRkk', '2023-01-08', '2023-01-09'),
  ('stream-2023-03-16', '9fSQxE9lyOU', '2023-03-16', '2023-03-17'),
  ('stream-2023-04-02', 'QSdJUMG2n9s', '2023-04-02', '2023-04-03'),
  ('stream-2023-05-16', 'uBFnXEjF9PM', '2023-05-16', '2023-05-17'),
  ('stream-2023-11-07', 'T-1Xbg52TAM', '2023-11-07', '2023-11-08'),
  ('stream-2024-01-01', 'bDNmtXuVpAE', '2024-01-01', '2024-01-02'),
  ('stream-a4270db4', '60Hp9C6S-M8', '2024-02-11', '2024-02-12'),
  ('stream-2024-03-20', 'c32aWcD2hGU', '2024-03-20', '2024-03-21'),
  ('stream-2024-04-26', 'QVj5uexBgLg', '2024-04-26', '2024-04-27'),
  ('stream-cd1f9b69', '_r9qdX42gOo', '2024-08-24', '2024-08-25'),
  ('stream-2024-10-01', 'ZWPyE-qZFx0', '2024-10-01', '2024-10-02'),
  ('stream-f0a46d63', 'cSoSm46DxN0', '2026-04-06', '2026-04-07'),
  ('stream-e8101870', 'XnttWJEhnLM', '2025-04-03', '2025-04-04'),
  ('stream-2022-02-17', 'N11CBvvLm9o', '2022-02-17', '2022-02-18'),
  ('stream-2022-02-24', 'RGtEQaTiKUQ', '2022-02-24', '2022-02-25'),
  ('stream-2022-05-11', 'gMyRH5J7-yw', '2022-05-11', '2022-05-12'),
  ('stream-2022-07-25', 'QbxSLmR4ffc', '2022-07-25', '2022-07-26'),
  ('stream-2023-08-14', 'vqLfFuldzzk', '2023-08-14', '2023-08-15'),
  ('stream-2023-12-25', 'MOUISe4X0qs', '2023-12-25', '2023-12-26'),
  ('stream-2025-09-21', 'Me09vyc9eFs', '2025-09-21', '2025-09-22'),
  ('stream-2026-08-07', 'wtj6w82Jx1I', '2026-08-07', '2026-08-03'),
  ('stream-2026-10-05', 'jIqb5uCl_bE', '2026-10-05', '2026-05-10'),
  ('stream-2024-09-07', 'fhU3NEq3UMU', '2024-09-07', '2024-09-06'),
  ('stream-2025-09-12', 'iBnuPWRIj44', '2025-09-12', '2025-09-10'),
  ('stream-2026-10-01', 'B-WEm0W3gZk', '2026-10-01', '2026-10-03'),
  ('stream-2025-08-02', 'XlioyFAXBeo', '2025-08-02', '2026-08-02')
)
UPDATE streams
SET date = compared.taiwan_date, updated_at = datetime('now')
FROM compared
WHERE streams.id = compared.stream_id
  AND streams.video_id = compared.video_id
  AND streams.date = compared.old_date;

-- A performance has a copy of its stream's date.
UPDATE performances
SET date = streams.date, updated_at = datetime('now')
FROM streams
WHERE streams.id = performances.stream_id
  AND streams.date <> performances.date;
