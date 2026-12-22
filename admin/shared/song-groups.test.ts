import { groupSimilarSongs, songName } from './song-groups';
import type { DistinctWorkPair, HarmonizeSongEntry, SimilarityGroup } from './types';

declare const process: { exitCode?: number };

function same(actual: unknown, expected: unknown, message: string): void {
  const got = JSON.stringify(actual);
  const wanted = JSON.stringify(expected);
  if (got !== wanted) throw new Error(`${message}: expected ${wanted}, got ${got}`);
}

/** Songs as the scan reads them, in its order: `[id, work ID, title]`. */
function rows(...songs: Array<[id: string, workId: string | null, title: string]>): HarmonizeSongEntry[] {
  return songs.map(([id, workId, title]) => ({
    id,
    workId,
    title,
    originalArtist: 'Artist',
    status: 'approved',
    createdAt: '2026-01-01 00:00:00',
    performanceCount: 1,
  }));
}

/** Two works a curator marked as different songs. Only their IDs matter to the grouping. */
function mark(left: string, right: string): DistinctWorkPair {
  const work = (id: string) => ({ id, title: 'Title', originalArtist: 'Artist' });
  return { works: [work(left), work(right)], markedAt: '2026-01-01 00:00:00' };
}

/** Each group on one line: `id matchType label: song IDs`. */
function shape(groups: SimilarityGroup<HarmonizeSongEntry>[]): string[] {
  return groups.map(
    (group) => `${group.id} ${group.matchType} ${group.normalizedKey}: ${group.items.map((item) => item.id).join(' ')}`,
  );
}

const EXACT = { mode: 'exact', threshold: undefined } as const;
const FUZZY = { mode: 'fuzzy', threshold: 0.85 } as const;

function testWithoutMarks(): void {
  const catalog = rows(
    ['s1', 'w1', 'Dear'],
    ['s2', 'w2', 'dear'],
    ['s3', 'w3', 'Fly Me to the Moon'],
    ['s4', 'w3', '帶我去月球'],
    ['s5', 'w4', '帶我去月球'],
    ['s6', 'w5', 'Blue Birds'],
    ['s7', 'w6', 'Blue Bird'],
    ['s8', 'w7', 'Solo'],
    ['s9', 'w8', 'Encore'],
    ['s10', 'w8', 'アンコール'],
  );
  // A shared work links two titles (s3, s4), and a shared title links two works (s4, s5): one group.
  const exact = ['s3 exact fly me to the moon: s3 s4 s5', 's1 exact dear: s1 s2', 's9 work_id work:w8: s9 s10'];
  same(shape(groupSimilarSongs(catalog, [], EXACT)), exact, 'without marks, Exact joins equal titles and shared works');
  same(
    shape(groupSimilarSongs(catalog, [], FUZZY)),
    [...exact, 's6 fuzzy blue birds: s6 s7'],
    'and Fuzzy adds similar titles among the songs left over',
  );
  same(
    shape(groupSimilarSongs(rows(['n1', null, 'Echo'], ['n2', null, 'echo']), [mark('w1', 'w2')], EXACT)),
    ['n1 exact echo: n1 n2'],
    'songs without a work are joined by title: a mark is about works',
  );
}

function testMarkedPairs(): void {
  const dear = rows(['d1', 'w1', 'Dear'], ['d2', 'w2', 'Dear']);
  same(shape(groupSimilarSongs(dear, [mark('w1', 'w2')], EXACT)), [], 'a marked pair is not listed in Exact');
  same(shape(groupSimilarSongs(dear, [mark('w2', 'w1')], FUZZY)), [], 'nor in Fuzzy, whichever work the mark names first');
  const fairytale = rows(['f1', 'w1', 'Fairytale,'], ['f2', 'w2', 'Fairytales']);
  same(shape(groupSimilarSongs(fairytale, [], FUZZY)), ['f1 fuzzy fairytale: f1 f2'], 'two similar titles are a fuzzy group');
  same(shape(groupSimilarSongs(fairytale, [mark('w1', 'w2')], FUZZY)), [], 'until they are marked');
}

function testSplitGroups(): void {
  const uo = rows(['u1', 'a', '魚'], ['u2', 'b', '魚'], ['u3', 'c', '魚'], ['u4', 'd', '魚']);
  same(
    shape(groupSimilarSongs(uo, [mark('a', 'b'), mark('a', 'c'), mark('a', 'd')], EXACT)),
    ['u2 exact 魚: u2 u3 u4'],
    'one song leaves, the rest stays',
  );
  same(
    shape(groupSimilarSongs(uo, [mark('a', 'c'), mark('a', 'd'), mark('b', 'c'), mark('b', 'd')], EXACT)),
    ['u1 exact 魚: u1 u2', 'u3 exact 魚: u3 u4'],
    'a group split two and two gives one label and two IDs',
  );
  same(
    shape(groupSimilarSongs(uo.slice(0, 3), [mark('a', 'b')], EXACT)),
    ['u1 exact 魚: u1 u2 u3'],
    'a third song of that title still links a marked pair',
  );
  const fly = rows(['f1', 'w', 'Fly'], ['f2', 'x', 'fly'], ['f3', 'w', 'Fly']);
  same(
    shape(groupSimilarSongs(fly, [mark('w', 'x')], EXACT)),
    ['f1 work_id work:w: f1 f3'],
    'songs on one work stay together when the song beside them leaves',
  );
}

function testSongName(): void {
  same(songName({ title: 'Dear', originalArtist: '19-iku-' }), 'Dear / 19-iku-', 'a song is named by title and artist');
  same(songName({ title: 'Dear', originalArtist: '' }), 'Dear / unknown artist', 'and says so when the artist is missing');
}

function main(): void {
  testWithoutMarks();
  testMarkedPairs();
  testSplitGroups();
  testSongName();
  console.log('✓ song groups: equal and similar titles, shared works, marked pairs kept apart, split groups with IDs of their own');
}

try {
  main();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
