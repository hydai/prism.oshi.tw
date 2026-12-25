import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { AGG_SQL, classify, readRegistry, type StreamerRegistryEntry } from './detect.ts';
import { EMPTY_ENTRY } from '../shared/sync-state.ts';
import { buildExportSql } from '../sync-data/sync.ts';

function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`✓ ${name}`);
  } catch (err) {
    console.error(`✗ ${name}`);
    throw err;
  }
}

/** Write a throwaway registry.json under a temp root and return that root. */
function tmpRegistry(streamers: StreamerRegistryEntry[]): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-detect-'));
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'data', 'registry.json'),
    JSON.stringify({ version: 1, streamers }),
    'utf-8',
  );
  return root;
}

test('readRegistry returns the enabled streamers for a valid registry', () => {
  const root = tmpRegistry([{ slug: 'mizuki', enabled: true }, { slug: 'aurora-2' }]);
  const result = readRegistry(root);
  assert.deepEqual(result.map((s) => s.slug), ['mizuki', 'aurora-2']);
});

test('song freshness includes global work-link updates', () => {
  assert.match(AGG_SQL, /LEFT JOIN song_work_links AS link ON link\.song_id = song\.id/);
  assert.match(AGG_SQL, /LEFT JOIN works AS work ON work\.id = link\.work_id/);
  assert.match(AGG_SQL, /work\.updated_at/);
});

test('fresh and upgraded Admin databases cover both sync snapshots without sorting', () => {
  const db = new DatabaseSync(':memory:');
  const adminSql = (file: string) => fs.readFileSync(new URL(`../../admin/${file}`, import.meta.url), 'utf8');
  const checkPlans = () => {
    for (const sql of [AGG_SQL, buildExportSql('mizuki')]) {
      const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map(row => row.detail).join('\n');
      assert.doesNotMatch(plan, /TEMP B-TREE/);
      for (const table of ['song', 'performances', 'streams']) {
        assert.match(plan, new RegExp(`SEARCH ${table} USING COVERING INDEX`));
      }
    }
  };
  const indexes = () => db.prepare(`
    SELECT i.name, k.name AS column_name, k.desc
    FROM sqlite_schema AS i JOIN pragma_index_xinfo(i.name) AS k
    WHERE i.type = 'index' AND i.tbl_name IN ('songs', 'performances', 'streams') AND k.key = 1
    ORDER BY i.name, k.seqno
  `).all();
  try {
    db.exec(adminSql('schema.sql'));
    checkPlans();
    const fresh = indexes();
    db.exec(`
      DROP INDEX idx_songs_status_streamer_updated_id;
      DROP INDEX idx_performances_status_streamer_updated;
      DROP INDEX idx_streams_status_streamer_date_id_updated;
      CREATE INDEX idx_songs_status ON songs(status);
      CREATE INDEX idx_performances_status ON performances(status);
      CREATE INDEX idx_streams_status ON streams(status);
    `);
    const migration = adminSql('migrations/0016_archive_indexes.sql');
    db.exec(migration);
    assert.deepEqual(indexes(), fresh);
    db.exec(migration);
    assert.deepEqual(indexes(), fresh);
    checkPlans();
  } finally {
    db.close();
  }
});

test('readRegistry throws (fail-closed) on an enabled malicious slug, naming it and the source', () => {
  const root = tmpRegistry([{ slug: "attacker' OR 1=1 -- ", enabled: true }]);
  assert.throws(
    () => readRegistry(root),
    (err: Error) =>
      err.message.includes("attacker' OR 1=1 -- ") && err.message.includes('registry.json'),
  );
});

test('readRegistry throws on a path-traversal slug', () => {
  const root = tmpRegistry([{ slug: '../../evil', enabled: true }]);
  assert.throws(() => readRegistry(root), /Invalid streamer slug/);
});

test('readRegistry ignores a disabled malicious slug (filtered before it can reach a sink)', () => {
  // A disabled streamer is never synced, so a junk slug there must not block the valid ones.
  const root = tmpRegistry([{ slug: "bad'slug", enabled: false }, { slug: 'mizuki', enabled: true }]);
  const result = readRegistry(root);
  assert.deepEqual(result.map((s) => s.slug), ['mizuki']);
});

test('readRegistry throws on a non-string slug in a tampered registry instead of coercing it', () => {
  // registry.json is untrusted JSON: a numeric slug like 123 must fail closed, not be
  // coerced to "123" by RegExp.test and accepted (Codex PR #31 finding).
  const root = tmpRegistry([{ slug: 123 as unknown as string, enabled: true }]);
  assert.throws(() => readRegistry(root), /Invalid streamer slug/);
});

console.log('detect.test: all passed');

test('revisions detect same-second edits and upgrade legacy sync stamps', () => {
  const state = { ...EMPTY_ENTRY, lastSyncedAt: '2026-01-01', songsCount: 1, exportRevision: 5 };
  assert.equal(classify(state, state), 'fresh');
  assert.equal(classify(state, { ...state, exportRevision: 6 }), 'stale', 'same counts/timestamps with a new revision are stale');
  const { exportRevision: _, ...legacy } = state;
  assert.equal(classify(legacy, state), 'stale', 'legacy exports must acquire a revision by syncing once');
});
