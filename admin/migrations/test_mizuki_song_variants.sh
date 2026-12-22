#!/bin/sh
set -eu

ADMIN_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
MIGRATION="$ADMIN_DIR/migrations/0013_merge_mizuki_song_variants.sql"
TMP_DIR=$(mktemp -d "${TMPDIR:-/tmp}/prism-song-variants.XXXXXX")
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
# song | its work | title | original artist | the song it belongs to
sqlite3 "$REVIEWED_DB" < "$ADMIN_DIR/schema.sql"
sqlite3 "$REVIEWED_DB" 'CREATE TABLE reviewed (song_id PRIMARY KEY, work_id, title, original_artist, belongs_to);'
sqlite3 "$REVIEWED_DB" '.import /dev/stdin reviewed' <<'ROWS'
song-3135|work-song-3135|Beauty and the Beast|Ariana Grande & John Legend|song-3135
song-6fc95587|work-dd0dee2e-7ed5-4532-91b8-cb82f765394f|Beauty and the Beast|John Legend & Ariana Grande|song-3135
song-1233|work-song-1233|Summertime|cinnamons × evening cinema|song-1233
song-1655|work-song-1655|Summertime|麦吉_Maggie|song-1233
song-2933|work-song-2933|思念是一種病|張震嶽 & 蔡健雅|song-2933
song-928|work-song-928|思念是一種病|張震嶽 A-Yue|song-2933
song-390|work-song-390|下一站,與你|KSP-3R2-茶米|song-390
song-d4d7354b-8e84-4d2f-9118-6c756b045358|work-360f6724-0801-4950-be6e-69d5c5d4d358|下一站，與你|小穹(KSP)|song-390
song-101|work-song-101|Theme of King J.J.|梅林太郎 ft. Linus Norda|song-101
song-514|work-song-514|Theme of King J.J.|梅林太郎&Sugar Me|song-101
song-2030|work-song-2030|瑠璃色の地球|松田聖子|song-2030
song-1177|work-song-1177|瑠璃色の地球|松本隆-平井夏美-松田聖子|song-2030
song-2142|work-song-2142|追光者|岑寧兒|song-2142
song-1180|work-song-1180|追光者|唐恬-馬敬-岑寧兒|song-2142
song-1533|work-song-1533|こちら、幸福安心委員会です。|うたたP|song-1533
song-1211|work-song-1211|こちら、幸福安心委員会です。|鳥居羊-うたたP|song-1533
song-1250|work-song-1250|離人|張學友|song-1250
song-2680|work-song-2680|離人|林志炫|song-1250
song-2869|work-song-2869|傲嬌|張惠妹|song-2869
song-1266|work-song-1266|傲嬌|aMEI張惠妹-艾怡良-徐佳瑩|song-2869
song-1980|work-song-1980|浪人琵琶|胡66|song-1980
song-143|work-song-143|浪人琵琶|單色凌，胡66|song-1980
song-1936|work-song-1936|透明な心臓が泣いていた|甲斐田晴|song-1936
song-1487|work-song-1487|透明な心臓が泣いていた|堀江晶太-甲斐田晴|song-1936
song-94|work-song-0b7e62b4|Shallow|Lady Gaga & Bradley Cooper|song-94
song-1500|work-song-1500|Shallow|浠、汐|song-94
song-863|work-song-863|神のまにまに|れるりり|song-863
song-1657|work-song-1657|神のまにまに|れるりりfeat.ミク&リン&GUMI|song-863
song-755|work-song-755|Love Is an Open Door|Kristen Bell & Santino Fontana|song-755
song-1729|work-song-1729|Love is an open door|Kristen Anderson-Lopez, Robert Lopez|song-755
song-180|work-song-180|Under the sea|Samuel E. Wright|song-180
song-448|work-song-448|Under the sea|The Little Mermaid|song-180
song-1822|work-song-1822|Femme Fatale|中王区|song-1822
song-257|work-song-257|Femme Fatale|ヒプノシスマイク|song-1822
song-1844|work-song-1844|你的行李|謝震廷|song-1844
song-569cc5ef|work-song-6271c269|你的行李|謝震廷 feat. 徐靖玟|song-1844
song-1851|work-song-1851|R-18|luz|song-1851
song-377|work-song-377|R-18|奏音69 feat.luz|song-1851
song-1866|work-song-0b948d3f|忘れじの言の葉|安次嶺希和子|song-1866
song-307|work-song-307|忘れじの言の葉|未来古代楽団 ft. 安次嶺希和子|song-1866
song-1972|work-song-1972|Best Part|Daniel Caesar|song-1972
song-5320be7e|work-song-5320be7e|Best Part|Daniel Caesar & H.E.R.|song-1972
song-1978|work-song-1978|簪花人間|星塵|song-1978
song-724|work-song-724|簪花人間|忘川風華錄|song-1978
song-622|work-song-622|野子|蘇運瑩|song-622
song-1981|work-song-1981|野子|田馥甄 & 蘇運瑩|song-622
song-233|work-song-233|Mr.シャーデンフロイデ|ひとしずくP・やま△|song-233
song-274|work-song-274|Mr.シャーデンフロイデ|初音ミク・鏡音リン・鏡音レン・巡音ルカ・KAITO・MEIKO・GUMI・神威がくぽ|song-233
song-237|work-song-237|All Alone With You|EGOIST|song-237
song-583|work-song-583|All Alone With You|ryo-EGOIST|song-237
song-397|work-song-397|お気に召すまま|Eve|song-397
song-275|work-song-275|お気に召すまま|初音ミク＆Eve|song-397
song-3050|work-song-3050|純白|雙笙|song-3050
song-2755|work-song-2755|純白|V.K克|song-3050
song-632|work-song-632|純白|代岳東-V.K克|song-3050
song-711|work-song-711|紅昭願|音闕詩聽|song-711
song-276|work-song-276|紅昭願|王梓鈺 & 音闕詩聽|song-711
song-3152|work-song-3152|SPiCa|とくP|song-3152
song-538|work-song-538|SPiCa|kentax-とくP|song-3152
song-470|work-song-33e2f24d|歌よ|Belle|song-470
song-434|work-song-434|歌よ|Belle/中村佳穂|song-470
song-484|work-song-484|Chicken Attack|石井健雄・格雷戈里兄弟|song-484
song-876|work-song-876|Chicken Attack|石井健雄|song-484
song-924|work-song-924|可愛くなりたい|HoneyWorks|song-924
song-c314bc74-7e49-461e-a908-2044806c169b|work-dcbadd9e-1853-47c6-b641-4e6097acc7cf|可愛くなりたい|HoneyWorks feat.成海聖奈（CV：雨宮天）|song-924
song-930|work-song-930|Closer|The Chainsmokers|song-930
song-fd80f42e|work-805b0428-3a31-40f4-92d7-952b7d0a1ebc|Closer|The Chainsmokers ft. Halsey|song-930
song-246|work-song-246|Can't Help Falling in Love|Elvis Presley|song-246
song-014eacd2|work-song-246|Can't Help Falling In Love|Elvis Presley|song-246
song-501|work-song-501|My Heart Will Go On|Celine Dion|song-501
song-0b8b24f6|work-song-501|My heart will go on|Celine Dion|song-501
song-1c77d6fd|work-3816dda7-96ba-42de-b7bf-16627a249818|Call Me by Your Name|浠Mizuki|song-1c77d6fd
song-162f2333-1e81-4f21-bd5d-843fda5037f5|work-3816dda7-96ba-42de-b7bf-16627a249818|Call me by Your Name|浠Mizuki|song-1c77d6fd
song-509|work-song-509|Love so sweet|嵐|song-509
song-e7a4220c|work-song-509|Love So Sweet|嵐|song-509
song-1611|work-song-1611|太陽|邱振哲|song-1611
song-1225|work-song-1225|太陽|邱振哲PikA|song-1611
song-383|work-song-383|連名帶姓|張惠妹|song-383
song-1314|work-song-1314|連名帶姓|aMEI張惠妹|song-383
song-2816|work-song-2816|身後|張惠妹|song-2816
song-671|work-song-671|身後|aMEI張惠妹|song-2816
song-1327|work-song-1327|ALGTR(有嗎炒麵)|劉柏辛|song-1327
song-1364|work-song-1364|ALGTR(有嗎炒麵)|Lexie Liu劉柏辛|song-1327
song-1545|work-song-1545|Ophelia|魏如萱|song-1545
song-1378|work-song-1378|Ophelia|魏如萱waa wei|song-1545
song-1407|work-song-1407|人生に拍手喝采を|40mP|song-1407
song-346|work-song-346|人生に拍手喝采を|40㍍P|song-1407
song-1432|work-song-1432|晚安歌|陳嘉樺|song-1432
song-570|work-song-570|晚安歌|陳嘉樺Ella|song-1432
song-1492|work-song-14242dbb|如果雨之後|周興哲|song-1492
song-563|work-song-563|如果雨之後|周興哲Eric|song-1492
song-2808|work-song-2808|禮拜天情人|先知瑪莉|song-2808
song-1510|work-song-1510|禮拜天情人|Mary See the Future|song-2808
song-1732|work-song-1732|輝く未来|畠中洋、小此木麻里|song-1732
song-2455|work-song-2455|輝く未来|Mari Okonogi & Hiroshi Hatanaka|song-1732
song-861|work-song-861|亞特蘭提斯|F.I.R.飛兒樂團|song-861
song-193|work-song-193|亞特蘭提斯|飛兒樂團|song-861
song-427|work-song-427|Lydia|F.I.R.飛兒樂團|song-427
song-547|work-song-241de845|Lydia|飛兒樂團|song-427
song-1941|work-song-1941|我把我的青春給你|好樂團|song-1941
song-549|work-song-d180613f|我把我的青春給你|好樂團GoodBand|song-1941
song-2010|work-song-2010|OAOA(現在就是永遠)|五月天|song-2010
song-558|work-song-558|OAOA(現在就是永遠)|五月天Mayday|song-2010
song-2561|work-song-2561|星空|五月天|song-2561
song-908|work-song-908|星空|五月天Mayday|song-2561
song-2276|work-song-2276|フラレガイガール|さユり|song-2276
song-2574|work-song-2574|フラレガイガール|酸欠少女さユり|song-2276
song-2361|work-song-2361|青花瓷|周杰倫|song-2361
song-523|work-song-523|青花瓷|Jay Chou周杰倫|song-2361
song-2927|work-song-2927|クリームソーダとシャンデリア|Henrii & mei feat.ねんね|song-2927
song-926|work-song-926|クリームソーダとシャンデリア|Henri-mei|song-2927
song-298|work-song-298|失落沙洲|徐佳瑩|song-298
song-940|work-song-f0222499|失落沙洲|徐佳瑩LaLa|song-298
song-422|work-song-422|光年之外|鄧紫棋|song-422
song-913|work-song-89bd956b|光年之外|G.E.M. 鄧紫棋|song-422
song-510|work-song-510|秒針を噛む|ずっと真夜中でいいのに。|song-510
song-a5db7953-e4b9-4acc-816a-f6cdf5ff5f28|work-97ec09c0-3892-4f99-b587-f8d928ac26e7|秒針を噛む|ZUTOMAYO|song-510
song-819|work-song-0c430370|遇見|孫燕姿|song-819
song-601|work-song-601|遇見|孫燕姿 Sun Yan-Zi|song-819
song-1398|work-song-1398|寄り酔い|和ぬか|song-1398
song-1499|work-song-1499|寄り醉い|浠、汐|song-1398
song-1501|work-song-1501|世界上的另一個我|浠、汐|song-1501
ROWS

sqlite3 -bail "$REVIEWED_DB" <<'SQL'
PRAGMA foreign_keys = ON;

INSERT INTO songs (id, streamer_id, title, original_artist, status, submitted_by, reviewed_by, created_at)
SELECT song_id, 'mizuki', title, original_artist, 'approved', 'submitter', 'reviewer', '2026-03-01 08:31:09'
FROM reviewed;

-- Where two of them share a work already, it has the credit of the song that
-- stays, and an alias for the other one.
INSERT OR IGNORE INTO works (id, title, original_artist)
SELECT work_id, title, original_artist FROM reviewed ORDER BY song_id <> belongs_to;

INSERT INTO work_aliases (source_work_id, canonical_work_id, source_title, source_original_artist, source_tags, merged_by)
SELECT 'work-of-' || reviewed.song_id, reviewed.work_id, reviewed.title, reviewed.original_artist, '[]', 'curator'
FROM reviewed JOIN works ON works.id = reviewed.work_id
WHERE (works.title, works.original_artist) <> (reviewed.title, reviewed.original_artist);

INSERT INTO song_work_links (song_id, work_id, link_method, linked_by)
SELECT song_id, work_id, 'migration_exact', 'seed' FROM reviewed;

INSERT INTO performances (id, streamer_id, song_id, stream_id, date, stream_title, video_id, timestamp, status)
SELECT 'p-' || song_id, 'mizuki', song_id, 'stream-1', '2026-01-01', '', 'video-1', rowid, 'approved'
FROM reviewed;

UPDATE works SET tags = '["language:ja"]' WHERE id IN ('work-song-863', 'work-song-257');
UPDATE works SET tags = '["source:vocaloid"]' WHERE id = 'work-song-1657';
UPDATE works SET tags = '["language:zh","language:ja"]' WHERE id = 'work-song-1250';
UPDATE works SET tags = '["language:zh"]' WHERE id = 'work-song-2680';

-- What was merged into these rows before, and what other channels hang on them.
INSERT INTO song_aliases (
  source_song_id, canonical_song_id, streamer_id, source_title, source_original_artist,
  source_status, source_tags, source_created_at, merged_by
) VALUES
  ('song-6fbac332', 'song-2680', 'mizuki', '離人', '林志炫', 'approved', '[]', '2026-03-01 08:31:09', 'curator');

INSERT INTO work_aliases (source_work_id, canonical_work_id, source_title, source_original_artist, source_tags, merged_by) VALUES
  ('work-song-4af9c15f', 'work-song-1314', '連名帶姓', 'aMEI (張惠妹)', '[]', 'curator'),
  ('work-song-56acd3d4', 'work-song-390', '下一站．與你', 'KSP & 薛南', '[]', 'curator');

INSERT INTO works (id, title, original_artist) VALUES
  ('work-song-2695', 'Beauty and the Beast', 'Celine Dion & Peabo Bryson');

INSERT INTO songs (id, streamer_id, title, original_artist, status) VALUES
  ('song-other-a', 'other-a', '連名帶姓', 'aMEI (張惠妹)', 'approved'),
  ('song-other-b', 'other-b', '下一站．與你', 'KSP & 薛南', 'approved'),
  ('song-2695', 'mizuki', 'Beauty and the Beast', 'Celine Dion & Peabo Bryson', 'approved');

INSERT INTO song_work_links (song_id, work_id, link_method, linked_by) VALUES
  ('song-other-a', 'work-song-1314', 'import_exact', 'seed'),
  ('song-other-b', 'work-song-390', 'import_exact', 'seed'),
  ('song-2695', 'work-song-2695', 'migration_exact', 'seed');
SQL

# --- Applied to the reviewed rows ---
cp "$REVIEWED_DB" "$DB_PATH"
# A stream that was imported after the review does not get in the way.
sqlite3 "$DB_PATH" "INSERT INTO performances (id, streamer_id, song_id, stream_id, date, stream_title, video_id, timestamp, status)
  VALUES ('p-new', 'mizuki', 'song-2680', 'stream-2', '2027-01-01', '', 'video-2', 60, 'approved');"
run_file "$MIGRATION"

assert_sql 'every performance is under the song it belongs to' \
  "SELECT performance.id, performance.song_id
   FROM performances AS performance JOIN reviewed ON performance.id = 'p-' || reviewed.song_id
   WHERE performance.song_id <> reviewed.belongs_to;" ''
assert_sql 'a performance added since the review went with its song' \
  "SELECT song_id FROM performances WHERE id = 'p-new';" \
  "$(sqlite3 "$REVIEWED_DB" "SELECT belongs_to FROM reviewed WHERE song_id = 'song-2680';")"
assert_sql 'no performance was lost' "SELECT COUNT(*) FROM performances;" '123'

assert_sql 'the merged songs are gone, and no other' \
  "SELECT COUNT(*), COUNT(*) FILTER (WHERE id IN (SELECT belongs_to FROM reviewed)),
          COUNT(*) FILTER (WHERE id NOT IN (SELECT song_id FROM reviewed)) FROM songs;" \
  '64|61|3'

assert_sql 'three of the songs that stay have a new credit' \
  "SELECT song.id, song.title, song.original_artist FROM songs AS song JOIN reviewed ON reviewed.song_id = song.id
   WHERE (song.title, song.original_artist) <> (reviewed.title, reviewed.original_artist) ORDER BY song.id;" \
  "song-1501|世界上的另一個我|阿肆 & 郭采潔
song-2933|思念是一種病|張震嶽
song-390|下一站,與你|KSP & 薛南"

assert_sql 'each merged song leaves an alias with all it had' \
  "SELECT COUNT(*) FROM song_aliases AS alias JOIN reviewed
     ON alias.source_song_id = reviewed.song_id AND alias.canonical_song_id = reviewed.belongs_to
    AND alias.source_title = reviewed.title AND alias.source_original_artist = reviewed.original_artist
   WHERE alias.streamer_id = 'mizuki' AND alias.source_status = 'approved' AND alias.source_tags = '[]'
     AND alias.source_submitted_by = 'submitter' AND alias.source_reviewed_by = 'reviewer'
     AND alias.source_created_at = '2026-03-01 08:31:09';" '61'
assert_sql 'an older alias follows the song it led to' \
  "SELECT alias.canonical_song_id = reviewed.belongs_to FROM song_aliases AS alias JOIN reviewed ON reviewed.song_id = 'song-2680'
   WHERE alias.source_song_id = 'song-6fbac332';" '1'

assert_sql 'the reviewed songs that stay keep their work' \
  "SELECT link.song_id, link.work_id FROM song_work_links AS link JOIN reviewed ON reviewed.song_id = link.song_id
   WHERE link.work_id <> reviewed.work_id;" ''
assert_sql 'the other songs keep their credit, and follow their work' \
  "SELECT song.id, song.title, song.original_artist, link.work_id, link.link_method, link.linked_by
   FROM songs AS song JOIN song_work_links AS link ON link.song_id = song.id
   WHERE song.id NOT IN (SELECT song_id FROM reviewed) ORDER BY song.id;" \
  "song-2695|Beauty and the Beast|Celine Dion & Peabo Bryson|work-song-2695|migration_exact|seed
song-other-a|連名帶姓|aMEI (張惠妹)|work-song-383|manual|migration:0013-song-variants
song-other-b|下一站．與你|KSP & 薛南|work-song-390|import_exact|seed"
assert_sql 'no work is left without a song' \
  "SELECT id FROM works WHERE id NOT IN (SELECT work_id FROM song_work_links);" ''
assert_sql 'the works have the new credits too' \
  "SELECT id, title, original_artist FROM works WHERE id IN ('work-song-1501', 'work-song-2933', 'work-song-390') ORDER BY id;" \
  "work-song-1501|世界上的另一個我|阿肆 & 郭采潔
work-song-2933|思念是一種病|張震嶽
work-song-390|下一站,與你|KSP & 薛南"

# An import looks for the title and artist in the aliases first, then in the works.
assert_sql 'every spelling still leads an import to the right work' \
  "WITH spelling AS (
     SELECT title, original_artist, belongs_to AS song_id FROM reviewed
     UNION SELECT title, original_artist, id FROM songs
   )
   SELECT spelling.title, spelling.original_artist
   FROM spelling JOIN song_work_links AS link ON link.song_id = spelling.song_id
   WHERE link.work_id IS NOT COALESCE(
     (SELECT canonical_work_id FROM work_aliases
      WHERE source_title = spelling.title AND source_original_artist = spelling.original_artist),
     (SELECT id FROM works WHERE title = spelling.title AND original_artist = spelling.original_artist));" ''

assert_sql 'a work gets the tags that it lacks, and is left alone if it lacks none' \
  "SELECT id, tags FROM works WHERE tags <> '[]' ORDER BY id;" \
  'work-song-1250|["language:zh","language:ja"]
work-song-1822|["language:ja"]
work-song-863|["language:ja","source:vocaloid"]'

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
  if ! grep -q 'NOT NULL constraint failed: song_aliases' "$TMP_DIR/error.txt"; then
    echo "FAIL: $label: stopped by something other than the review: $(cat "$TMP_DIR/error.txt")" >&2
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

assert_refused_after 'the artist of a song that stays was changed by hand' \
  "UPDATE songs SET original_artist = 'KSP & 薛南' WHERE id = 'song-390';"
assert_refused_after 'the title of a song that stays was changed by hand' \
  "UPDATE songs SET title = '下一站·與你' WHERE id = 'song-390';"
assert_refused_after 'the artist of a merged song was changed by hand' \
  "UPDATE songs SET original_artist = '張學友' WHERE id = 'song-2680';"
assert_refused_after 'the title of a merged song was changed by hand' \
  "UPDATE songs SET title = '離人 (Live)' WHERE id = 'song-2680';"
assert_refused_after 'a song that stays is not approved' \
  "UPDATE songs SET status = 'pending' WHERE id = 'song-390';"
assert_refused_after 'a merged song is not approved' \
  "UPDATE songs SET status = 'excluded' WHERE id = 'song-2680';"
assert_refused_after 'one of the songs is gone' \
  "DELETE FROM songs WHERE id = 'song-2680';"
assert_refused_after 'a song that stays has moved to another work' \
  "UPDATE song_work_links SET work_id = 'work-song-2695' WHERE song_id = 'song-390';"
assert_refused_after 'a merged song has moved to another work' \
  "UPDATE song_work_links SET work_id = 'work-song-2695' WHERE song_id = 'song-2680';"
assert_refused_after 'the third credit was corrected by hand' \
  "UPDATE songs SET original_artist = '阿肆' WHERE id = 'song-1501';"
assert_refused_after 'the song with the third credit has moved to another work' \
  "UPDATE song_work_links SET work_id = 'work-song-2695' WHERE song_id = 'song-1501';"
assert_refused_after 'there is a work with a corrected credit already' \
  "INSERT INTO works (id, title, original_artist) VALUES ('work-new', '思念是一種病', '張震嶽');"

echo "✓ mizuki song variants: reviewed rows are merged, any other state is left alone"
