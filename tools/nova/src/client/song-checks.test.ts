import { isDeepStrictEqual } from 'node:util';
import { parseTextToSongs } from '../../../../lib/parse';
import { SONG_CHECKS_JS } from './song-checks';

declare const process: { exitCode?: number };

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

/** Evaluates a client module the way the page does and hands back the named top-level functions. */
const load = <T>(src: string, names: string[]): T =>
  new Function(`${src}\nreturn {${names.join(',')}};`)() as T;

interface SongRow {
  name: string;
  artist: string;
  startSeconds: number;
  endSeconds: number | null;
}

interface Issue {
  code: string;
  tone: string;
  text: string;
}

interface Check {
  issues: Issue[];
}

const { checkSongRows, isSubmitBlocked, checkSummary, receiptWarnings, rowFromRefusal } = load<{
  checkSongRows(rows: SongRow[]): Check[];
  isSubmitBlocked(checks: Check[]): boolean;
  checkSummary(checks: Check[]): { parsed: number; warnings: number; errors: number };
  receiptWarnings(checks: Check[]): string[];
  rowFromRefusal(message: string, sentRows: number[]): number | null;
}>(SONG_CHECKS_JS, ['checkSongRows', 'isSubmitBlocked', 'checkSummary', 'receiptWarnings', 'rowFromRefusal']);

const song = (name: string, artist: string, startSeconds: number, endSeconds: number | null): SongRow => ({
  name,
  artist,
  startSeconds,
  endSeconds,
});

/** The rows of a pasted text, as the form reads it: its parser mirrors lib/parse. */
const pasted = (text: string): SongRow[] =>
  parseTextToSongs(text).map((row) => song(row.songName, row.artist, row.startSeconds, row.endSeconds));

const UNTITLED: Issue = { code: 'no-title', tone: 'warn', text: '沒有歌名（會略過）' };
const INVERTED: Issue = { code: 'end-not-after-start', tone: 'danger', text: '結束不晚於開始' };
const NO_ARTIST: Issue = { code: 'no-artist', tone: 'warn', text: '缺原唱' };
const sameAs = (n: number): Issue => ({ code: 'duplicate', tone: 'warn', text: `與第 ${n} 首重複` });

/** One of each: an untitled line, an end that is not after its start, a song with no artist, a repeat of row 2. */
const MIXED = [song('', '', 10, 20), song('A', 'x', 30, 30), song('B', '', 40, 50), song(' a ', 'X', 60, null)];

/** The issues of each row, as `checkSongRows` gives them. */
const issuesOf = (rows: SongRow[]): Issue[][] => checkSongRows(rows).map((check) => check.issues);

const expectIssues = (rows: SongRow[], expected: Issue[][], what: string): void => {
  const found = issuesOf(rows);
  assert(isDeepStrictEqual(found, expected), `${what}: ${JSON.stringify(found)}`);
};

function testEachIssue(): void {
  expectIssues(MIXED, [[UNTITLED], [INVERTED], [NO_ARTIST], [sameAs(2)]], 'one row for each issue');
  expectIssues(
    [song('A', 'x', 10, 9), song('C', 'y', 20, 21), song('D', 'z', 30, null)],
    [[INVERTED], [], []],
    'an end before the start is inverted too; one after it, or none, is not',
  );
  expectIssues([song('　 ', 'x', 10, 20)], [[UNTITLED]], 'a title of spaces, ideographic ones too, is no title');
  expectIssues([song('A', '　', 10, 20)], [[NO_ARTIST]], 'and an artist of spaces no artist');
  expectIssues([song('', '', 10, 10)], [[UNTITLED]], 'an untitled line has that one issue, whatever its times');
  console.log('checkSongRows names what is wrong with each row, in table order');
}

/** Nova drops an untitled line and reads nothing else of it, so such a line must not hold a list back. */
function testAnUntitledLineBlocksNothing(): void {
  for (const text of ['0:04:10 / D / W\n0:04:10 Real / A', '0:05:00 ~ 0:04:00 / MC\n0:06:00 Real / A']) {
    const rows = pasted(text);
    const [line] = rows;
    assert(
      line.name === '' && line.endSeconds !== null && line.endSeconds <= line.startSeconds,
      `an untitled line that ends no later than it starts: ${JSON.stringify(line)}`,
    );
    expectIssues(rows, [[UNTITLED], []], `${JSON.stringify(text)} has a line to skip and nothing else`);
    const checks = checkSongRows(rows);
    assert(isSubmitBlocked(checks) === false, `and goes: ${JSON.stringify(text)}`);
    assert(isDeepStrictEqual(checkSummary(checks), { parsed: 1, warnings: 1, errors: 0 }), 'with no error to count');
  }
  const twins = pasted('0:04:10 A / x\n0:04:10 B / y');
  expectIssues(twins, [[INVERTED], []], 'of two songs with one start, the first ends where it starts');
  assert(isSubmitBlocked(checkSongRows(twins)) === true, 'which still blocks');
  console.log('an untitled line is only that, and blocks nothing');
}

/**
 * Nova's submit route reads the end of a titled row that meets an untitled line right below it as the next titled
 * row's start, or as none. The parsers end a line where the next one starts, so without that reading an untitled
 * line at the same start would look like an end that is not after its start.
 */
function testAnEndIsReadAsNovaReadsIt(): void {
  const verdict = (text: string, issues: Issue[][], blocked: boolean): void => {
    const rows = pasted(text);
    expectIssues(rows, issues, JSON.stringify(text));
    assert(isSubmitBlocked(checkSongRows(rows)) === blocked, `${JSON.stringify(text)} ${blocked ? 'is held back' : 'goes'}`);
  };
  verdict('0:04:10 Real / A\n0:04:10 / D / W', [[], [UNTITLED]], false);
  verdict('0:04:10 Real / A\n0:04:10 / D / W\n0:06:00 B / C', [[], [UNTITLED], []], false);
  verdict('0:04:10 Real / A\n0:04:10 / D / W\n0:04:10 / E / F\n0:06:00 B / C', [[], [UNTITLED], [UNTITLED], []], false);
  // The next titled row starts at that same second: the end read is still not after the start.
  verdict('0:04:10 Real / A\n0:04:10 / D / W\n0:04:10 B / C', [[INVERTED], [UNTITLED], []], true);
  // An untitled line that is not right below changes nothing for the row, nor does one that starts elsewhere.
  verdict('0:04:10 Real / A\n0:04:10 B / y\n0:04:10 / D / W', [[INVERTED], [], [UNTITLED]], true);
  verdict('0:05:00 ~ 0:04:00 Real / A\n0:06:00 / D / W', [[INVERTED], [UNTITLED]], true);
  console.log('an end that meets an untitled line right below is the next titled start, or none');
}

function testDuplicateIgnoresCaseAndSpacing(): void {
  expectIssues(
    [song('Lemon', '米津玄師', 0, 10), song(' lemon ', '米津 玄師', 20, 30)],
    [[], [sameAs(1)]],
    'case and spacing are ignored',
  );
  expectIssues(
    [song('Lemon', '米津玄師', 0, 10), song('LE MON', '米津　玄師', 20, 30), song('lemon', '米津玄師', 40, 50)],
    [[], [sameAs(1)], [sameAs(1)]],
    'every whitespace counts for nothing, and a later repeat names the first',
  );
  expectIssues(
    [song('Lemon', '米津玄師', 0, 10), song('Lemon', 'Cover', 20, 30), song('LemonAde', '米津玄師', 40, 50)],
    [[], [], []],
    'another artist or another title is another song',
  );
  expectIssues([song('ab', 'c', 0, 10), song('a', 'bc', 20, 30)], [[], []], 'title and artist are compared apart');
  expectIssues([song('A', '', 0, 10), song('a', ' ', 20, 30)], [[NO_ARTIST], [NO_ARTIST, sameAs(1)]], 'with no artist, the title alone decides');
  console.log('a repeat is the same title and artist, ignoring case and spacing');
}

function testUntitledRowsAreNotDuplicates(): void {
  expectIssues([song('', '', 0, 10), song('', '', 20, 30)], [[UNTITLED], [UNTITLED]], 'two untitled lines');
  console.log('untitled lines are no repeats of one another');
}

function testLinesAreNotFlaggedForOrder(): void {
  expectIssues([song('B', 'y', 60, 70), song('A', 'x', 10, 20)], [[], []], 'a later row may start earlier');
  console.log('lines are not flagged for order');
}

function testBlockedOnlyByDanger(): void {
  assert(isSubmitBlocked(checkSongRows([song('', '', 0, 10), song('A', '', 20, 30), song('A', '', 40, 50)])) === false, 'warnings alone let it go');
  assert(isSubmitBlocked(checkSongRows([song('A', 'x', 20, 20)])) === true, 'an end that is not after its start does not');
  assert(isSubmitBlocked(checkSongRows(MIXED)) === true, 'nor does one among other rows');
  assert(isSubmitBlocked([]) === false, 'and no rows block nothing');
  console.log('only a danger issue blocks a submission');
}

function testSummaryAndReceiptWarnings(): void {
  const checks = checkSongRows(MIXED);
  const summary = checkSummary(checks);
  assert(isDeepStrictEqual(summary, { parsed: 3, warnings: 3, errors: 1 }), `the summary: ${JSON.stringify(summary)}`);
  assert(isDeepStrictEqual(checkSummary([]), { parsed: 0, warnings: 0, errors: 0 }), 'nothing to count in an empty list');
  const warnings = receiptWarnings(checks);
  assert(
    isDeepStrictEqual(warnings, ['第 1 行沒有歌名，已略過', '第 3 首沒有填原唱', '第 4 首與第 2 首重複']),
    `the warnings sent along: ${JSON.stringify(warnings)}`,
  );
  const both = receiptWarnings(checkSongRows([song('A', '', 0, 10), song('a', '', 20, 30)]));
  assert(
    isDeepStrictEqual(both, ['第 1 首沒有填原唱', '第 2 首沒有填原唱', '第 2 首與第 1 首重複']),
    `a row with two: ${JSON.stringify(both)}`,
  );
  console.log('checkSummary counts the titled rows, the warnings and the errors; receiptWarnings says what went along');
}

function testRowFromRefusal(): void {
  assert(rowFromRefusal('第 2 首：original_artist 長度上限為 200 字', [0, 2, 3]) === 2, 'the second song sent is the table’s third row');
  assert(rowFromRefusal('第 1 首：song_title 長度上限為 200 字', [0]) === 0, 'the first row of the table is row 0, not nothing');
  assert(rowFromRefusal('網路錯誤', [0]) === null, 'a message that names no song');
  assert(rowFromRefusal('歌曲第 1 首：…', [0]) === null, 'one that names it only further on');
  assert(rowFromRefusal('第 4 首：…', [0, 2, 3]) === null, 'a song that was not sent');
  assert(rowFromRefusal('第 0 首：…', [0, 2, 3]) === null, 'or the song before the first');
  console.log('rowFromRefusal finds the table row of the song Nova refused');
}

try {
  testEachIssue();
  testAnUntitledLineBlocksNothing();
  testAnEndIsReadAsNovaReadsIt();
  testDuplicateIgnoresCaseAndSpacing();
  testUntitledRowsAreNotDuplicates();
  testLinesAreNotFlaggedForOrder();
  testBlockedOnlyByDanger();
  testSummaryAndReceiptWarnings();
  testRowFromRefusal();
  console.log('client/song-checks.test: all passed');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
