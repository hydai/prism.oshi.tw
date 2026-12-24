import assert from 'node:assert/strict';
import type { AuroraSong } from '../src/components/SongListEditor';
import { formatSongList, toHMS } from '../src/lib/parse';
import { nextStampAction, timelineBlocks, timelinePercent } from '../src/lib/workbench';

// What the workbench works out of the list and the player: the next step, and where each song lies on the timeline.

const song = (startSeconds: number, endSeconds: number | null): AuroraSong =>
  ({ id: `${startSeconds}-${endSeconds}`, name: 'Song', artist: 'Artist', startSeconds, endSeconds });

function testNextStampAction() {
  assert.equal(nextStampAction(null), 'start');
  assert.equal(nextStampAction(song(100, null)), 'end');
  assert.equal(nextStampAction(song(100, 200)), 'start');
  assert.equal(nextStampAction(song(0, 0)), 'start', 'an end at 0:00:00 is an end');
}

function testTimelineBlocks() {
  assert.deepEqual(timelineBlocks([song(100, 200), song(300, null)], 1000, 350), [
    { index: 0, leftPct: 10, widthPct: 10, open: false },
    { index: 1, leftPct: 30, widthPct: 5, open: true },
  ]);
  assert.deepEqual(timelineBlocks([], 1000, 350), []);
  for (const unknown of [0, -1, NaN]) assert.deepEqual(timelineBlocks([song(100, 200)], unknown, 0), [], `a length of ${unknown}`);
  const [one, other] = timelineBlocks([song(300, 480), song(320, 500)], 7800, 0);
  assert.equal(one!.widthPct, other!.widthPct, 'equally long songs are equally wide, to the last digit');
}

// Otherwise a song that waits for its end would lie over all the songs after it.
function testAnOpenSongEndsWhereTheNextOneStarts() {
  const spans = (songs: AuroraSong[], now: number) => timelineBlocks(songs, 1000, now).map(({ leftPct, widthPct }) => [leftPct, widthPct]);
  const startsOnly = [song(100, null), song(300, null), song(600, null)];
  assert.deepEqual(spans(startsOnly, 800), [[10, 20], [30, 30], [60, 20]], 'the player is past the last start');
  assert.deepEqual(spans(startsOnly, 450), [[10, 20], [30, 15], [60, 0]], 'the player is between two');
  assert.deepEqual(spans(startsOnly, 50), [[10, 0], [30, 0], [60, 0]], 'the player is before the first');

  // The next one by time, wherever it is in the list, and whether it has an end or not.
  assert.deepEqual(spans([song(600, null), song(300, 400), song(100, null)], 800), [[60, 20], [30, 10], [10, 20]]);
  assert.deepEqual(spans([song(300, null), song(300, null), song(500, 600)], 800), [[30, 20], [30, 20], [50, 10]], 'of two with the same start neither is the next');
}

function testBlocksOfAnUntidyList() {
  const block = (given: AuroraSong, now = 500) => {
    const [{ leftPct, widthPct }] = timelineBlocks([given], 1000, now);
    return [leftPct, widthPct];
  };
  assert.deepEqual(block(song(900, 1200)), [90, 10], 'an end past the end of the video');
  assert.deepEqual(block(song(1100, 1200)), [100, 0], 'all of it past the end');
  assert.deepEqual(block(song(1100, null)), [100, 0]);
  assert.deepEqual(block(song(600, 400)), [60, 0], 'an end before the start');
  assert.deepEqual(block(song(600, null)), [60, 0], 'an open song that starts after the player');
  assert.deepEqual(block(song(600, null), 1500), [60, 40], 'an open song never goes past the end');

  // Overlapping and out of order: each keeps its number in the list.
  const untidy = [song(700, 900), song(100, 800), song(1500, 20), song(300, null), song(100, 800)];
  const blocks = timelineBlocks(untidy, 1000, 450);
  assert.deepEqual(blocks.map(({ index, leftPct, widthPct, open }) => [index, leftPct, widthPct, open]), [
    [0, 70, 20, false], [1, 10, 70, false], [2, 100, 0, false], [3, 30, 15, true], [4, 10, 70, false],
  ]);
}

function testTimelinePercent() {
  assert.deepEqual([0, 4095, 7800, 9000, -5].map((seconds) => timelinePercent(seconds, 7800)), [0, 52.5, 100, 100, 0]);
}

// One format for the console, the timeline and the list, the one that the exported text has.
function testToHMS() {
  assert.deepEqual([0, 83, 1791, 3600, 36177].map(toHMS), ['0:00:00', '0:01:23', '0:29:51', '1:00:00', '10:02:57']);
  for (const seconds of [0, 59, 60, 3599, 3600, 7800, 36177]) {
    const line = formatSongList([{ title: 'Song', originalArtist: '', timestamp: seconds, endTimestamp: null }]);
    assert.equal(line, `01. ${toHMS(seconds)} ~ --:--:-- Song`);
  }
}

testNextStampAction();
testTimelineBlocks();
testAnOpenSongEndsWhereTheNextOneStarts();
testBlocksOfAnUntidyList();
testTimelinePercent();
testToHMS();
console.log('✓ the next step follows from the selected song, and every song has its place on the timeline, however untidy the list');
