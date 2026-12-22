-- Migration 0013: merge mizuki songs that had a second row under another spelling
--
-- Apply against remote D1 (from admin/ directory), after taking a Time Travel
-- bookmark:
--   npx wrangler@latest d1 execute oshi-prism-db --remote --file=migrations/0013_merge_mizuki_song_variants.sql
--
-- In nearly every pair below only the artist differs. The second row has the
-- name in another script, adds the lyricist and the composer or a guest, or
-- names a voice synthesizer, someone who covered the song, or the people who
-- sang on that day. The row that stays names the original or main artist. For
-- two songs neither row did, and one more song has a wrong artist but no second
-- row; the last statements correct those three.
--
-- Left alone on purpose, as other versions: Beauty and the Beast by Celine Dion
-- & Peabo Bryson, and パート・オブ・ユア・ワールド by Jodi Benson.
--
-- The songs and their works are merged as in Admin: performances move, every
-- channel's songs follow their work, and the merged rows stay as aliases.
--
-- Applies once, and only to the rows that were reviewed: the first statement
-- fails, and nothing is written, if one of them has changed since or if this
-- file has already run. Performances may have been added since; they move too.

INSERT INTO song_aliases (
  source_song_id, canonical_song_id, streamer_id,
  source_title, source_original_artist, source_status, source_tags,
  source_submitted_by, source_reviewed_by, source_created_at, merged_by
)
WITH reviewed (
  -- The song that stays, then the one that is merged into it.
  kept_id, kept_work_id, kept_title, kept_artist,
  source_id, source_work_id, source_title, source_artist
) AS (VALUES
  ('song-3135', 'work-song-3135', 'Beauty and the Beast', 'Ariana Grande & John Legend',
   'song-6fc95587', 'work-dd0dee2e-7ed5-4532-91b8-cb82f765394f', 'Beauty and the Beast', 'John Legend & Ariana Grande'),
  ('song-1233', 'work-song-1233', 'Summertime', 'cinnamons × evening cinema',
   'song-1655', 'work-song-1655', 'Summertime', '麦吉_Maggie'),
  ('song-2933', 'work-song-2933', '思念是一種病', '張震嶽 & 蔡健雅',
   'song-928', 'work-song-928', '思念是一種病', '張震嶽 A-Yue'),
  ('song-390', 'work-song-390', '下一站,與你', 'KSP-3R2-茶米',
   'song-d4d7354b-8e84-4d2f-9118-6c756b045358', 'work-360f6724-0801-4950-be6e-69d5c5d4d358', '下一站，與你', '小穹(KSP)'),
  ('song-101', 'work-song-101', 'Theme of King J.J.', '梅林太郎 ft. Linus Norda',
   'song-514', 'work-song-514', 'Theme of King J.J.', '梅林太郎&Sugar Me'),
  ('song-2030', 'work-song-2030', '瑠璃色の地球', '松田聖子',
   'song-1177', 'work-song-1177', '瑠璃色の地球', '松本隆-平井夏美-松田聖子'),
  ('song-2142', 'work-song-2142', '追光者', '岑寧兒',
   'song-1180', 'work-song-1180', '追光者', '唐恬-馬敬-岑寧兒'),
  ('song-1533', 'work-song-1533', 'こちら、幸福安心委員会です。', 'うたたP',
   'song-1211', 'work-song-1211', 'こちら、幸福安心委員会です。', '鳥居羊-うたたP'),
  ('song-1250', 'work-song-1250', '離人', '張學友',
   'song-2680', 'work-song-2680', '離人', '林志炫'),
  ('song-2869', 'work-song-2869', '傲嬌', '張惠妹',
   'song-1266', 'work-song-1266', '傲嬌', 'aMEI張惠妹-艾怡良-徐佳瑩'),
  ('song-1980', 'work-song-1980', '浪人琵琶', '胡66',
   'song-143', 'work-song-143', '浪人琵琶', '單色凌，胡66'),
  ('song-1936', 'work-song-1936', '透明な心臓が泣いていた', '甲斐田晴',
   'song-1487', 'work-song-1487', '透明な心臓が泣いていた', '堀江晶太-甲斐田晴'),
  ('song-94', 'work-song-0b7e62b4', 'Shallow', 'Lady Gaga & Bradley Cooper',
   'song-1500', 'work-song-1500', 'Shallow', '浠、汐'),
  ('song-863', 'work-song-863', '神のまにまに', 'れるりり',
   'song-1657', 'work-song-1657', '神のまにまに', 'れるりりfeat.ミク&リン&GUMI'),
  ('song-755', 'work-song-755', 'Love Is an Open Door', 'Kristen Bell & Santino Fontana',
   'song-1729', 'work-song-1729', 'Love is an open door', 'Kristen Anderson-Lopez, Robert Lopez'),
  ('song-180', 'work-song-180', 'Under the sea', 'Samuel E. Wright',
   'song-448', 'work-song-448', 'Under the sea', 'The Little Mermaid'),
  ('song-1822', 'work-song-1822', 'Femme Fatale', '中王区',
   'song-257', 'work-song-257', 'Femme Fatale', 'ヒプノシスマイク'),
  ('song-1844', 'work-song-1844', '你的行李', '謝震廷',
   'song-569cc5ef', 'work-song-6271c269', '你的行李', '謝震廷 feat. 徐靖玟'),
  ('song-1851', 'work-song-1851', 'R-18', 'luz',
   'song-377', 'work-song-377', 'R-18', '奏音69 feat.luz'),
  ('song-1866', 'work-song-0b948d3f', '忘れじの言の葉', '安次嶺希和子',
   'song-307', 'work-song-307', '忘れじの言の葉', '未来古代楽団 ft. 安次嶺希和子'),
  ('song-1972', 'work-song-1972', 'Best Part', 'Daniel Caesar',
   'song-5320be7e', 'work-song-5320be7e', 'Best Part', 'Daniel Caesar & H.E.R.'),
  ('song-1978', 'work-song-1978', '簪花人間', '星塵',
   'song-724', 'work-song-724', '簪花人間', '忘川風華錄'),
  ('song-622', 'work-song-622', '野子', '蘇運瑩',
   'song-1981', 'work-song-1981', '野子', '田馥甄 & 蘇運瑩'),
  ('song-233', 'work-song-233', 'Mr.シャーデンフロイデ', 'ひとしずくP・やま△',
   'song-274', 'work-song-274', 'Mr.シャーデンフロイデ', '初音ミク・鏡音リン・鏡音レン・巡音ルカ・KAITO・MEIKO・GUMI・神威がくぽ'),
  ('song-237', 'work-song-237', 'All Alone With You', 'EGOIST',
   'song-583', 'work-song-583', 'All Alone With You', 'ryo-EGOIST'),
  ('song-397', 'work-song-397', 'お気に召すまま', 'Eve',
   'song-275', 'work-song-275', 'お気に召すまま', '初音ミク＆Eve'),
  ('song-3050', 'work-song-3050', '純白', '雙笙',
   'song-2755', 'work-song-2755', '純白', 'V.K克'),
  ('song-3050', 'work-song-3050', '純白', '雙笙',
   'song-632', 'work-song-632', '純白', '代岳東-V.K克'),
  ('song-711', 'work-song-711', '紅昭願', '音闕詩聽',
   'song-276', 'work-song-276', '紅昭願', '王梓鈺 & 音闕詩聽'),
  ('song-3152', 'work-song-3152', 'SPiCa', 'とくP',
   'song-538', 'work-song-538', 'SPiCa', 'kentax-とくP'),
  ('song-470', 'work-song-33e2f24d', '歌よ', 'Belle',
   'song-434', 'work-song-434', '歌よ', 'Belle/中村佳穂'),
  ('song-484', 'work-song-484', 'Chicken Attack', '石井健雄・格雷戈里兄弟',
   'song-876', 'work-song-876', 'Chicken Attack', '石井健雄'),
  ('song-924', 'work-song-924', '可愛くなりたい', 'HoneyWorks',
   'song-c314bc74-7e49-461e-a908-2044806c169b', 'work-dcbadd9e-1853-47c6-b641-4e6097acc7cf', '可愛くなりたい', 'HoneyWorks feat.成海聖奈（CV：雨宮天）'),
  ('song-930', 'work-song-930', 'Closer', 'The Chainsmokers',
   'song-fd80f42e', 'work-805b0428-3a31-40f4-92d7-952b7d0a1ebc', 'Closer', 'The Chainsmokers ft. Halsey'),
  ('song-246', 'work-song-246', 'Can''t Help Falling in Love', 'Elvis Presley',
   'song-014eacd2', 'work-song-246', 'Can''t Help Falling In Love', 'Elvis Presley'),
  ('song-501', 'work-song-501', 'My Heart Will Go On', 'Celine Dion',
   'song-0b8b24f6', 'work-song-501', 'My heart will go on', 'Celine Dion'),
  ('song-1c77d6fd', 'work-3816dda7-96ba-42de-b7bf-16627a249818', 'Call Me by Your Name', '浠Mizuki',
   'song-162f2333-1e81-4f21-bd5d-843fda5037f5', 'work-3816dda7-96ba-42de-b7bf-16627a249818', 'Call me by Your Name', '浠Mizuki'),
  ('song-509', 'work-song-509', 'Love so sweet', '嵐',
   'song-e7a4220c', 'work-song-509', 'Love So Sweet', '嵐'),
  ('song-1611', 'work-song-1611', '太陽', '邱振哲',
   'song-1225', 'work-song-1225', '太陽', '邱振哲PikA'),
  ('song-383', 'work-song-383', '連名帶姓', '張惠妹',
   'song-1314', 'work-song-1314', '連名帶姓', 'aMEI張惠妹'),
  ('song-2816', 'work-song-2816', '身後', '張惠妹',
   'song-671', 'work-song-671', '身後', 'aMEI張惠妹'),
  ('song-1327', 'work-song-1327', 'ALGTR(有嗎炒麵)', '劉柏辛',
   'song-1364', 'work-song-1364', 'ALGTR(有嗎炒麵)', 'Lexie Liu劉柏辛'),
  ('song-1545', 'work-song-1545', 'Ophelia', '魏如萱',
   'song-1378', 'work-song-1378', 'Ophelia', '魏如萱waa wei'),
  ('song-1407', 'work-song-1407', '人生に拍手喝采を', '40mP',
   'song-346', 'work-song-346', '人生に拍手喝采を', '40㍍P'),
  ('song-1432', 'work-song-1432', '晚安歌', '陳嘉樺',
   'song-570', 'work-song-570', '晚安歌', '陳嘉樺Ella'),
  ('song-1492', 'work-song-14242dbb', '如果雨之後', '周興哲',
   'song-563', 'work-song-563', '如果雨之後', '周興哲Eric'),
  ('song-2808', 'work-song-2808', '禮拜天情人', '先知瑪莉',
   'song-1510', 'work-song-1510', '禮拜天情人', 'Mary See the Future'),
  ('song-1732', 'work-song-1732', '輝く未来', '畠中洋、小此木麻里',
   'song-2455', 'work-song-2455', '輝く未来', 'Mari Okonogi & Hiroshi Hatanaka'),
  ('song-861', 'work-song-861', '亞特蘭提斯', 'F.I.R.飛兒樂團',
   'song-193', 'work-song-193', '亞特蘭提斯', '飛兒樂團'),
  ('song-427', 'work-song-427', 'Lydia', 'F.I.R.飛兒樂團',
   'song-547', 'work-song-241de845', 'Lydia', '飛兒樂團'),
  ('song-1941', 'work-song-1941', '我把我的青春給你', '好樂團',
   'song-549', 'work-song-d180613f', '我把我的青春給你', '好樂團GoodBand'),
  ('song-2010', 'work-song-2010', 'OAOA(現在就是永遠)', '五月天',
   'song-558', 'work-song-558', 'OAOA(現在就是永遠)', '五月天Mayday'),
  ('song-2561', 'work-song-2561', '星空', '五月天',
   'song-908', 'work-song-908', '星空', '五月天Mayday'),
  ('song-2276', 'work-song-2276', 'フラレガイガール', 'さユり',
   'song-2574', 'work-song-2574', 'フラレガイガール', '酸欠少女さユり'),
  ('song-2361', 'work-song-2361', '青花瓷', '周杰倫',
   'song-523', 'work-song-523', '青花瓷', 'Jay Chou周杰倫'),
  ('song-2927', 'work-song-2927', 'クリームソーダとシャンデリア', 'Henrii & mei feat.ねんね',
   'song-926', 'work-song-926', 'クリームソーダとシャンデリア', 'Henri-mei'),
  ('song-298', 'work-song-298', '失落沙洲', '徐佳瑩',
   'song-940', 'work-song-f0222499', '失落沙洲', '徐佳瑩LaLa'),
  ('song-422', 'work-song-422', '光年之外', '鄧紫棋',
   'song-913', 'work-song-89bd956b', '光年之外', 'G.E.M. 鄧紫棋'),
  ('song-510', 'work-song-510', '秒針を噛む', 'ずっと真夜中でいいのに。',
   'song-a5db7953-e4b9-4acc-816a-f6cdf5ff5f28', 'work-97ec09c0-3892-4f99-b587-f8d928ac26e7', '秒針を噛む', 'ZUTOMAYO'),
  ('song-819', 'work-song-0c430370', '遇見', '孫燕姿',
   'song-601', 'work-song-601', '遇見', '孫燕姿 Sun Yan-Zi'),
  ('song-1398', 'work-song-1398', '寄り酔い', '和ぬか',
   'song-1499', 'work-song-1499', '寄り醉い', '浠、汐')
),
approved AS (
  SELECT songs.*, link.work_id
  FROM songs JOIN song_work_links AS link ON link.song_id = songs.id
  WHERE songs.status = 'approved'
)
SELECT
  -- Without a match these are NULL, which song_aliases does not accept.
  source.id, kept.id, source.streamer_id,
  source.title, source.original_artist, source.status, source.tags,
  source.submitted_by, source.reviewed_by, source.created_at,
  CASE WHEN
    EXISTS (SELECT 1 FROM approved
            WHERE (id, work_id, title, original_artist) = ('song-1501', 'work-song-1501', '世界上的另一個我', '浠、汐'))
    AND NOT EXISTS (SELECT 1 FROM works
                    WHERE (title, original_artist) IN (VALUES
                      ('思念是一種病', '張震嶽'), ('下一站,與你', 'KSP & 薛南'), ('世界上的另一個我', '阿肆 & 郭采潔')))
  THEN 'migration:0013-song-variants' END
FROM reviewed
LEFT JOIN approved AS kept
  ON (kept.id, kept.work_id, kept.title, kept.original_artist) = (kept_id, kept_work_id, kept_title, kept_artist)
LEFT JOIN approved AS source
  ON (source.id, source.work_id, source.title, source.original_artist) = (source_id, source_work_id, source_title, source_artist);

-- From here on, the aliases just written say what is merged into what.
UPDATE song_aliases
SET canonical_song_id = (
  SELECT merged.canonical_song_id FROM song_aliases AS merged
  WHERE merged.source_song_id = song_aliases.canonical_song_id
)
WHERE canonical_song_id IN (
  SELECT source_song_id FROM song_aliases WHERE merged_by = 'migration:0013-song-variants'
);

UPDATE performances
SET
  song_id = (
    SELECT merged.canonical_song_id FROM song_aliases AS merged
    WHERE merged.source_song_id = performances.song_id
  ),
  updated_at = datetime('now')
WHERE song_id IN (
  SELECT source_song_id FROM song_aliases WHERE merged_by = 'migration:0013-song-variants'
);

-- The works are merged the same way. Four pairs share one already.
INSERT INTO work_aliases (
  source_work_id, canonical_work_id, source_title,
  source_original_artist, source_tags, merged_by
)
SELECT work.id, kept.work_id, work.title, work.original_artist, work.tags, merged.merged_by
FROM song_aliases AS merged
JOIN song_work_links AS kept ON kept.song_id = merged.canonical_song_id
JOIN song_work_links AS source ON source.song_id = merged.source_song_id
JOIN works AS work ON work.id = source.work_id
WHERE merged.merged_by = 'migration:0013-song-variants'
  AND source.work_id <> kept.work_id;

DELETE FROM songs
WHERE id IN (
  SELECT source_song_id FROM song_aliases WHERE merged_by = 'migration:0013-song-variants'
);

UPDATE work_aliases
SET canonical_work_id = (
  SELECT merged.canonical_work_id FROM work_aliases AS merged
  WHERE merged.source_work_id = work_aliases.canonical_work_id
)
WHERE canonical_work_id IN (
  SELECT source_work_id FROM work_aliases WHERE merged_by = 'migration:0013-song-variants'
);

UPDATE song_work_links
SET
  work_id = (
    SELECT merged.canonical_work_id FROM work_aliases AS merged
    WHERE merged.source_work_id = song_work_links.work_id
  ),
  link_method = 'manual',
  linked_by = 'migration:0013-song-variants',
  updated_at = datetime('now')
WHERE work_id IN (
  SELECT source_work_id FROM work_aliases WHERE merged_by = 'migration:0013-song-variants'
);

DELETE FROM works
WHERE id IN (
  SELECT source_work_id FROM work_aliases WHERE merged_by = 'migration:0013-song-variants'
);

-- A work also gets the tags that only the one merged into it had.
UPDATE works
SET
  tags = (
    SELECT json_group_array(tag)
    FROM (
      SELECT value AS tag FROM json_each(works.tags)
      UNION
      SELECT tag.value
      FROM work_aliases AS merged, json_each(merged.source_tags) AS tag
      WHERE merged.canonical_work_id = works.id
        AND merged.merged_by = 'migration:0013-song-variants'
      ORDER BY tag
    )
  ),
  updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now')
WHERE id IN (
  SELECT merged.canonical_work_id
  FROM work_aliases AS merged, json_each(merged.source_tags) AS tag
  WHERE merged.merged_by = 'migration:0013-song-variants'
    AND tag.value NOT IN (SELECT value FROM json_each(works.tags))
);

-- Correct the three artists. The works change in place, so other channels'
-- songs stay on them. An import finds a work by its title and artist, so the
-- former credit becomes an alias, or the next stream that is imported with it
-- would start a new work.
INSERT INTO work_aliases (
  source_work_id, canonical_work_id, source_title,
  source_original_artist, source_tags, merged_by
)
SELECT id || '-former-credit', id, title, original_artist, tags, 'migration:0013-song-variants'
FROM works
WHERE id IN ('work-song-2933', 'work-song-390', 'work-song-1501');

UPDATE works
SET
  original_artist = CASE id
    WHEN 'work-song-2933' THEN '張震嶽'
    WHEN 'work-song-390' THEN 'KSP & 薛南'
    WHEN 'work-song-1501' THEN '阿肆 & 郭采潔'
  END,
  updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now')
WHERE id IN ('work-song-2933', 'work-song-390', 'work-song-1501');

UPDATE songs
SET
  original_artist = CASE id
    WHEN 'song-2933' THEN '張震嶽'
    WHEN 'song-390' THEN 'KSP & 薛南'
    WHEN 'song-1501' THEN '阿肆 & 郭采潔'
  END,
  updated_at = datetime('now')
WHERE id IN ('song-2933', 'song-390', 'song-1501');
