import assert from 'node:assert/strict';
import app from '../src/index';
import { distinctPairsStatement } from '../src/distinct-works';
import { REQUEST_AUTHENTICITY_HEADER, REQUEST_AUTHENTICITY_VALUE } from '../shared/csrf';
import type {
  DistinctWorkPair, HarmonizeDistinctResponse, HarmonizeDistinctUndoResponse, HarmonizeMergeResponse,
  HarmonizeSongsResponse, WorkMatchCandidatesResponse,
} from '../shared/types';
import { SQLiteD1 } from './sqlite-d1';

const CURATOR = 'curator@example.com';

/**
 * 〈Dear〉 on three works. alice has the song by Mrs. GREEN APPLE and the one by 19-iku-: two songs. bob has the
 * latter twice, once under another spelling of the artist: one song.
 */
const SEED = `
  INSERT INTO works (id,title,original_artist) VALUES
    ('w-mga','Dear','Mrs. GREEN APPLE'), ('w-19','Dear','19-iku-'), ('w-19-b','Dear','19 iku');
  INSERT INTO songs (id,streamer_id,title,original_artist,status) VALUES
    ('a-mga','alice','Dear','Mrs. GREEN APPLE','approved'), ('a-19','alice','Dear','19-iku-','approved'),
    ('b-19','bob','Dear','19-iku-','approved'), ('b-19-b','bob','Dear','19 iku','approved');
  INSERT INTO song_work_links (song_id,work_id,link_method,linked_by) VALUES
    ('a-mga','w-mga','manual','${CURATOR}'), ('a-19','w-19','manual','${CURATOR}'),
    ('b-19','w-19','manual','${CURATOR}'), ('b-19-b','w-19-b','manual','${CURATOR}');
  INSERT INTO streams (id,streamer_id,title,date,video_id,youtube_url,status) VALUES
    ('s-alice','alice','Stream','2026-09-01','video-a','https://example.com/a','approved'),
    ('s-bob','bob','Stream','2026-09-01','video-b','https://example.com/b','approved');
  INSERT INTO performances (id,streamer_id,song_id,stream_id,date,stream_title,video_id,timestamp,status) VALUES
    ('p-1','alice','a-mga','s-alice','2026-09-01','Stream','video-a',10,'approved'),
    ('p-2','alice','a-19','s-alice','2026-09-01','Stream','video-a',300,'approved'),
    ('p-3','bob','b-19','s-bob','2026-09-01','Stream','video-b',10,'approved'),
    ('p-4','bob','b-19-b','s-bob','2026-09-01','Stream','video-b',300,'approved');
`;

/** A song and the work it is on, both by ID. */
type SongOnWork = [songId: string, workId: string];

const STALE = { error: 'The catalog changed after this scan; scan again first', code: 'distinct_works_stale' };

function fixture() {
  const db = new SQLiteD1();
  db.sqlite.exec(SEED);
  const env = { DB: db.binding, NOVA_DB: db.binding, CRYSTAL_DB: db.binding, CURATOR_EMAILS: CURATOR };
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;

  /** One request as the curator. */
  async function send<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ status: number; body: T }> {
    const response = await app.request(path, {
      method,
      headers: {
        'CF-Access-Authenticated-User-Email': CURATOR,
        'Content-Type': 'application/json',
        [REQUEST_AUTHENTICITY_HEADER]: REQUEST_AUTHENTICITY_VALUE,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }, env, ctx);
    return { status: response.status, body: await response.json() as T };
  }

  return {
    db,
    send,
    scan: async (streamer: string, mode: 'exact' | 'fuzzy') => {
      const response = await send<HarmonizeSongsResponse>(
        'GET', `/api/harmonize/songs?streamer=${streamer}&mode=${mode}&threshold=0.85`,
      );
      assert.equal(response.status, 200);
      return response.body;
    },
    /** Marks alice's two works as different songs, unless told which ones. */
    mark: (revision: number, workIds = ['w-mga'], otherWorkIds = ['w-19'], streamer = 'alice') =>
      send<HarmonizeDistinctResponse>(
        'POST', `/api/harmonize/distinct-works?streamer=${streamer}`, { workIds, otherWorkIds, revision },
      ),
    undo: (revision: number, workIds = ['w-mga', 'w-19']) =>
      send<HarmonizeDistinctUndoResponse>(
        'POST', '/api/harmonize/distinct-works/undo?streamer=alice', { workIds, revision },
      ),
    /** Merges the other songs, and their works, into the first one. */
    merge: (streamer: string, revision: number, [canonical, canonicalWork]: SongOnWork, ...sources: SongOnWork[]) =>
      send<HarmonizeMergeResponse>('POST', `/api/harmonize/merge?streamer=${streamer}`, {
        canonicalSongId: canonical,
        sourceSongIds: sources.map(([songId]) => songId),
        revision,
        workMergeConfirmation: { canonicalWorkId: canonicalWork, sourceWorkIds: sources.map(([, workId]) => workId) },
      }),
    /** Every row a mark must leave as it is. */
    catalog: () => JSON.stringify(
      ['works', 'songs', 'song_work_links', 'performances', 'work_aliases', 'song_aliases']
        .map((table) => db.sqlite.prepare(`SELECT * FROM ${table} ORDER BY 1`).all()),
    ),
    marks: () => db.sqlite.prepare('SELECT COUNT(*) AS n FROM distinct_work_pairs').get()!.n,
  };
}

const idsOf = (pairs: DistinctWorkPair[]) => pairs.map((pair) => pair.works.map((work) => work.id));

async function testMarkAndUndo(): Promise<void> {
  const { db, scan, mark, undo, catalog, marks } = fixture();
  const first = await scan('alice', 'exact');
  assert.deepEqual([first.groups.length, first.distinctPairs], [1, []]);
  const before = catalog();

  const marked = await mark(first.revision);
  assert.deepEqual([marked.status, marked.body.ok, marked.body.revision], [200, true, first.revision + 1]);
  assert.deepEqual(marked.body.distinctPairs.map((pair) => pair.works), [[
    { id: 'w-19', title: 'Dear', originalArtist: '19-iku-' },
    { id: 'w-mga', title: 'Dear', originalArtist: 'Mrs. GREEN APPLE' },
  ]]);
  assert.deepEqual(
    Object.keys(marked.body.distinctPairs[0]!).sort(),
    ['markedAt', 'works'],
    'who marked it is not returned',
  );
  assert.equal(
    db.sqlite.prepare('SELECT marked_by FROM distinct_work_pairs').get()!.marked_by,
    CURATOR,
    'but it is stored',
  );

  assert.deepEqual(await mark(first.revision), { status: 409, body: STALE }, 'the scan is older than the mark');
  assert.deepEqual(
    (await mark(marked.body.revision)).body,
    marked.body,
    'marking twice changes nothing, the revision included',
  );
  for (const mode of ['exact', 'fuzzy'] as const) {
    const again = await scan('alice', mode);
    assert.deepEqual([again.groups, again.distinctPairs], [[], marked.body.distinctPairs], `${mode} lists the pair as marked only`);
  }
  assert.deepEqual(
    (await scan('bob', 'exact')).distinctPairs,
    marked.body.distinctPairs,
    'bob has a song on only one of the two works, and finds the mark all the same',
  );

  // A pair with a work that does not exist fails whole: not even the pair beside it is written.
  const logged = console.error;
  console.error = () => {};
  try {
    assert.equal((await mark(marked.body.revision, ['w-mga'], ['w-19-b', 'missing'])).status, 500);
  } finally {
    console.error = logged;
  }
  assert.deepEqual([marks(), (await scan('alice', 'exact')).revision], [1, marked.body.revision]);

  assert.deepEqual(await undo(first.revision), { status: 409, body: STALE });
  assert.equal(marks(), 1, 'a refused undo keeps the mark');
  const undone = { status: 200, body: { ok: true, revision: marked.body.revision + 1 } };
  assert.deepEqual(await undo(marked.body.revision), undone);
  assert.deepEqual(await undo(marked.body.revision + 1), undone, 'undoing twice changes nothing');
  const last = await scan('alice', 'exact');
  assert.deepEqual([last.groups, last.distinctPairs], [first.groups, []], 'the pair is suggested again');
  assert.equal(catalog(), before, 'no song, work, link, performance or alias changed');
  db.sqlite.close();
}

async function testMarksOnTheSongsOfTheChannelNewestFirst(): Promise<void> {
  const { db, scan } = fixture();
  db.sqlite.exec(`
    INSERT INTO works (id,title,original_artist) VALUES ('w-live','Dear (Live)','Mrs. GREEN APPLE');
    INSERT INTO songs (id,streamer_id,title,original_artist,status) VALUES
      ('a-live','alice','Dear (Live)','Mrs. GREEN APPLE','approved');
    INSERT INTO song_work_links (song_id,work_id,link_method,linked_by) VALUES ('a-live','w-live','manual','${CURATOR}');
    INSERT INTO distinct_work_pairs (low_work_id,high_work_id,marked_by,marked_at) VALUES
      ('w-19','w-live','${CURATOR}','2026-01-01 00:00:00'),
      ('w-19','w-mga','${CURATOR}','2026-01-02 00:00:00'),
      ('w-live','w-mga','${CURATOR}','2026-01-03 00:00:00');
  `);
  const alice = (await scan('alice', 'exact')).distinctPairs;
  assert.deepEqual(idsOf(alice), [['w-live', 'w-mga'], ['w-19', 'w-mga'], ['w-19', 'w-live']]);
  assert.deepEqual(
    alice.map((pair) => pair.markedAt),
    ['2026-01-03 00:00:00', '2026-01-02 00:00:00', '2026-01-01 00:00:00'],
  );
  assert.deepEqual(
    idsOf((await scan('bob', 'exact')).distinctPairs),
    [['w-19', 'w-mga'], ['w-19', 'w-live']],
    'bob has neither song of the newest mark',
  );
  db.sqlite.close();
}

/** Every scan, mark and merge reads the marks. Each is looked up by its two works, not by going through all songs of the channel. */
function testAMarkIsLookedUpByItsWorks(): void {
  const { db } = fixture();
  const { sql } = distinctPairsStatement(db.binding, 'alice') as unknown as ReturnType<typeof db.prepare>;
  const plan = db.sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all('alice').map((step) => String(step.detail));
  assert.ok(
    plan.some((detail) => detail.startsWith('SEARCH link USING INDEX idx_song_work_links_work (work_id=?)')),
    `the links of the two works come first (plan: ${plan.join(' | ')})`,
  );
  assert.ok(!plan.some((detail) => detail.includes('idx_songs_streamer')), 'and no list of the channel');
  db.sqlite.close();
}

/** Undo names the works of the list on screen, so a merge has to answer with the marks as they now stand. */
async function testAMergeAnswersWithTheMarksItMoved(): Promise<void> {
  const { db, scan, mark, undo, merge } = fixture();
  await mark((await scan('alice', 'exact')).revision);

  const bobs = await merge('bob', (await scan('bob', 'exact')).revision, ['b-19-b', 'w-19-b'], ['b-19', 'w-19']);
  assert.deepEqual([bobs.status, idsOf(bobs.body.distinctPairs)], [200, [['w-19-b', 'w-mga']]]);
  const moved = await scan('alice', 'exact');
  assert.deepEqual([moved.groups.length, idsOf(moved.distinctPairs)], [0, [['w-19-b', 'w-mga']]]);

  db.sqlite.exec(`
    INSERT INTO works (id,title,original_artist) VALUES ('w-19-c','Dear','19iku');
    INSERT INTO songs (id,streamer_id,title,original_artist,status) VALUES ('a-19-c','alice','Dear','19iku','approved');
    INSERT INTO song_work_links (song_id,work_id,link_method,linked_by) VALUES ('a-19-c','w-19-c','manual','${CURATOR}');
  `);
  const alices = await merge(
    'alice', (await scan('alice', 'exact')).revision, ['a-19-c', 'w-19-c'], ['a-19', 'w-19-b'],
  );
  assert.deepEqual([alices.status, idsOf(alices.body.distinctPairs)], [200, [['w-19-c', 'w-mga']]]);
  assert.equal((await undo(alices.body.revision, ['w-19-c', 'w-mga'])).status, 200);
  assert.deepEqual((await scan('alice', 'exact')).distinctPairs, [], 'an undo of what the merge answered removes the mark');
  db.sqlite.close();
}

/** One song of three is ticked: two marks at once. The rest is merged in the same scan, by the revision the mark returned. */
async function testAMergeRightAfterAMark(): Promise<void> {
  const { db, scan, mark, merge } = fixture();
  db.sqlite.exec(`
    INSERT INTO songs (id,streamer_id,title,original_artist,status) VALUES ('a-19-b','alice','Dear','19 iku','approved');
    INSERT INTO song_work_links (song_id,work_id,link_method,linked_by) VALUES ('a-19-b','w-19-b','manual','${CURATOR}');
  `);
  const marked = await mark((await scan('alice', 'exact')).revision, ['w-mga'], ['w-19', 'w-19-b']);
  assert.deepEqual(idsOf(marked.body.distinctPairs), [['w-19', 'w-mga'], ['w-19-b', 'w-mga']]);
  const merged = await merge('alice', marked.body.revision, ['a-19', 'w-19'], ['a-19-b', 'w-19-b']);
  assert.deepEqual([merged.status, idsOf(merged.body.distinctPairs)], [200, [['w-19', 'w-mga']]]);
  db.sqlite.close();
}

/** A merge reaches every channel, so one that has landed must not be reported as failed: nothing is read after its batch. */
async function testAMergeThatLandedAnswersSo(): Promise<void> {
  const { db, scan, merge } = fixture();
  const { revision } = await scan('bob', 'exact');
  db.afterBatch = async () => {
    db.prepare = () => { throw new Error('D1 cannot be reached any more'); };
  };
  assert.equal((await merge('bob', revision, ['b-19-b', 'w-19-b'], ['b-19', 'w-19'])).status, 200);
  db.sqlite.close();
}

async function testTheHarmonizerRefusesMarkedSongs(): Promise<void> {
  const { db, scan, mark, undo, merge, catalog } = fixture();
  const marked = await mark((await scan('alice', 'exact')).revision);
  const refused = {
    status: 409,
    body: {
      error: '"Dear / 19-iku-" and "Dear / Mrs. GREEN APPLE" are marked as different songs. To merge them, undo that mark under Kept apart in the Harmonizer.',
      code: 'works_marked_different',
    },
  };
  let before = catalog();
  assert.deepEqual(await merge('alice', marked.body.revision, ['a-mga', 'w-mga'], ['a-19', 'w-19']), refused);
  assert.equal(catalog(), before, 'a refused merge changes nothing');

  // Nor do they become one song through a third: here both marked ones are merged into it.
  db.sqlite.exec(`
    INSERT INTO songs (id,streamer_id,title,original_artist,status) VALUES ('a-19-b','alice','Dear','19 iku','approved');
    INSERT INTO song_work_links (song_id,work_id,link_method,linked_by) VALUES ('a-19-b','w-19-b','manual','${CURATOR}');
  `);
  before = catalog();
  const { revision } = await scan('alice', 'exact');
  assert.deepEqual(
    await merge('alice', revision, ['a-19-b', 'w-19-b'], ['a-mga', 'w-mga'], ['a-19', 'w-19']),
    refused,
  );
  assert.equal(catalog(), before);

  const undone = await undo(revision);
  assert.equal((await merge('alice', undone.body.revision, ['a-mga', 'w-mga'], ['a-19', 'w-19'])).status, 200, 'after the undo the same merge goes through');
  db.sqlite.close();
}

/** Works review finds pairs by itself, and its merge reaches every channel too. */
async function testWorksReviewRefusesMarkedSongs(): Promise<void> {
  const { db, send, scan, mark, undo, catalog } = fixture();
  /** Merges w-19 into w-19-b, as Works review asks for it with the candidate it has just read. */
  const mergeCandidate = async () => {
    const { data } = (await send<WorkMatchCandidatesResponse>('GET', '/api/work-matches')).body;
    const candidate = data[0]!;
    assert.deepEqual([data.length, candidate.works.map((work) => work.id).sort()], [1, ['w-19', 'w-19-b']]);
    return send<{ code?: string; error?: string }>('POST', '/api/work-matches/merge', {
      candidateKey: candidate.candidateKey,
      fingerprint: candidate.fingerprint,
      catalogRevision: candidate.catalogRevision,
      expectedReviewVersion: candidate.reviewVersion,
      canonicalWorkId: 'w-19-b',
      sourceWorkIds: ['w-19'],
    });
  };

  await mark((await scan('bob', 'exact')).revision, ['w-19'], ['w-19-b'], 'bob');
  const before = catalog();
  assert.deepEqual(await mergeCandidate(), {
    status: 409,
    body: {
      error: '"Dear / 19-iku-" and "Dear / 19 iku" are marked as different songs. To merge them, undo that mark under Kept apart in the Harmonizer.',
      code: 'works_marked_different',
    },
  });
  assert.equal(catalog(), before, 'a refused merge changes nothing');

  // An edit takes bob's song off w-19. alice has the one song now and bob the other, and both still find the mark.
  db.sqlite.exec(`
    INSERT INTO works (id,title,original_artist) VALUES ('w-other','Dear','Someone Else');
    UPDATE song_work_links SET work_id = 'w-other' WHERE song_id = 'b-19';
  `);
  assert.equal((await mergeCandidate()).status, 409);
  for (const channel of ['alice', 'bob']) {
    assert.deepEqual(idsOf((await scan(channel, 'exact')).distinctPairs), [['w-19', 'w-19-b']], `${channel} finds the mark`);
  }
  const undone = await undo((await scan('bob', 'exact')).revision, ['w-19', 'w-19-b']);
  assert.equal(undone.status, 200);

  await mark(undone.body.revision);
  assert.equal((await mergeCandidate()).status, 200, 'after the undo the same merge goes through');
  assert.deepEqual(
    idsOf((await scan('alice', 'exact')).distinctPairs),
    [['w-19-b', 'w-mga']],
    'and moves the other mark of the retired work to the one that stays',
  );
  db.sqlite.close();
}

async function main(): Promise<void> {
  await testMarkAndUndo();
  await testMarksOnTheSongsOfTheChannelNewestFirst();
  testAMarkIsLookedUpByItsWorks();
  await testAMergeAnswersWithTheMarksItMoved();
  await testAMergeRightAfterAMark();
  await testAMergeThatLandedAnswersSo();
  await testTheHarmonizerRefusesMarkedSongs();
  await testWorksReviewRefusesMarkedSongs();
  console.log('✓ marks of different songs: marked, listed in every channel with either song, moved by both merges, undone, and refused by both until then');
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
