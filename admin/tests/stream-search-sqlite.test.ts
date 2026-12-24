import assert from 'node:assert/strict';
import { listStreams } from '../src/db';
import { D1_LIKE_PATTERN_LIMIT, SQLiteD1 } from './sqlite-d1';

// A real title of the archive. The search used to bind '%' + the text + '%' to LIKE, and D1 takes 50 bytes there: the
// stream list answered 500 when a title was pasted whole, as most are longer.
const LONG_TITLE = '【歌回】動畫歌回，會不會有你熟悉的歌曲呢？｜澪Rei';
// Four streams of alice, and bob's with the same long title: a search never crosses streamers.
const SEED = `
  INSERT INTO streams (id,streamer_id,title,date,video_id,youtube_url,status) VALUES
    ('alice-long','alice','${LONG_TITLE}','2026-01-04','LongTitle01','https://www.youtube.com/watch?v=LongTitle01','approved'),
    ('alice-plain','alice','Karaoke Night','2026-01-03','aB_cD-eF012','https://www.youtube.com/watch?v=aB_cD-eF012','approved'),
    ('alice-other','alice','Karaoke Day','2026-01-02','aBxcD-eF012','https://www.youtube.com/watch?v=aBxcD-eF012','pending'),
    ('alice-percent','alice','100% Anime','2026-01-01','Percent0001','https://www.youtube.com/watch?v=Percent0001','pending'),
    ('bob-long','bob','${LONG_TITLE}','2026-01-05','LongTitle02','https://www.youtube.com/watch?v=LongTitle02','approved');
`;

/** The ids of alice's streams that the list answers to `text`, newest first. */
async function search(text: string, status?: string): Promise<string[]> {
  const db = new SQLiteD1();
  db.enforceD1LikeLimit();
  db.sqlite.exec(SEED);
  const streams = await listStreams(db.binding, 'alice', status, text);
  db.sqlite.close();
  return streams.map((stream) => stream.id);
}

async function testAWholeTitleFindsItsStream() {
  assert.ok(Buffer.byteLength(LONG_TITLE) > D1_LIKE_PATTERN_LIMIT, 'the title alone is longer than a pattern D1 takes');
  assert.deepEqual(await search(LONG_TITLE), ['alice-long'], "alice's stream, not bob's of the same title");
  assert.deepEqual(await search(LONG_TITLE, 'approved'), ['alice-long'], 'also among those of its status');
  assert.deepEqual(await search(LONG_TITLE, 'pending'), [], 'but not of another');
}

async function testItReadsTitleVideoIdAndIdWithoutCase() {
  assert.deepEqual(await search('karaoke'), ['alice-plain', 'alice-other'], 'part of a title, newest first');
  assert.deepEqual(await search('AB_CD-EF012'), ['alice-plain'], 'a video ID');
  assert.deepEqual(await search('ALICE-PER'), ['alice-percent'], 'an ID');
  assert.deepEqual(await search('nothing is called this'), []);
}

async function testPercentAndUnderscoreMatchThemselves() {
  assert.deepEqual(await search('%'), ['alice-percent'], 'a percent sign is a character, not anything');
  assert.deepEqual(await search('aB_cD'), ['alice-plain'], 'the underscore of a video ID is not any character');
}

const tests = [testAWholeTitleFindsItsStream, testItReadsTitleVideoIdAndIdWithoutCase, testPercentAndUnderscoreMatchThemselves];

async function main() {
  for (const test of tests) {
    try {
      await test();
    } catch (error) {
      console.error(`✗ ${test.name}`);
      throw error;
    }
  }
  console.log(`✓ real SQLite with D1's LIKE pattern limit: the stream list finds a whole title, reads title, video ID and ID without ASCII case, and % and _ as themselves (${tests.length} tests)`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
