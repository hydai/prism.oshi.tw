// schema.sql is a fresh-database bootstrap: DDL plus singleton state rows only.
// Demo streamer rows live in seed.sql and are applied to LOCAL databases by
// `npm run db:seed:local`; production received them through migrations 0003/0011
// and must never be re-seeded by a bootstrap file. Run with: npm run test:schema-hygiene
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import app from './index';
import type { Bindings } from './types';
import { SQLiteD1 } from '../../../admin/tests/sqlite-d1';

declare const process: { exitCode?: number };

const here = dirname(fileURLToPath(import.meta.url));
const schema = readFileSync(resolve(here, '../schema.sql'), 'utf8');
const seed = readFileSync(resolve(here, '../seed.sql'), 'utf8');

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

const DATA_TABLES = ['submissions', 'vod_submissions', 'vod_songs'];
for (const table of DATA_TABLES) {
  const re = new RegExp(`INSERT\\s+(OR\\s+\\w+\\s+)?INTO\\s+${table}\\b`, 'i');
  assert(!re.test(schema), `schema.sql must not insert into ${table} (demo rows belong in seed.sql)`);
}
assert(/INSERT OR IGNORE INTO vod_export_state/.test(schema), 'schema.sql keeps the vod_export_state bootstrap row');

const seedInserts = seed.match(/INSERT\s+OR\s+IGNORE\s+INTO\s+submissions\b/g) ?? [];
assert(seedInserts.length === 2, `seed.sql holds exactly two submission seeds (found ${seedInserts.length})`);
assert(/'seed-mizuki'/.test(seed) && /'seed-gabu'/.test(seed), 'seed.sql names seed-mizuki and seed-gabu');
assert(!/INSERT\s+OR\s+REPLACE/i.test(seed), 'seed.sql never replaces existing rows');
assert(!/CREATE\s+TABLE/i.test(seed), 'seed.sql contains no DDL');

// Migration 0012 replaced the UNIQUE (streamer_slug, video_id) index with a plain one so a
// VOD can be submitted more than once. A fresh database built from schema.sql must agree.
assert(
  !/CREATE\s+UNIQUE\s+INDEX[^;]*\bON\s+vod_submissions\s*\(\s*streamer_slug\s*,\s*video_id\s*\)/i.test(schema),
  'schema.sql must not declare a UNIQUE index on vod_submissions(streamer_slug, video_id) (migration 0012 made it a plain index)',
);

assert(/kind TEXT NOT NULL DEFAULT 'new' CHECK\(kind IN \('new','correction'\)\)/.test(schema), 'schema.sql declares vod_submissions.kind');
const migration0015 = readFileSync(resolve(here, '../migrations/0015_add_vod_submission_kind.sql'), 'utf8');
assert(/ALTER TABLE vod_submissions ADD COLUMN kind TEXT NOT NULL DEFAULT 'new' CHECK\(kind IN \('new','correction'\)\)/.test(migration0015), 'migration 0015 adds vod_submissions.kind');
// A submission's base: the public list it was compared against, NULL for a video with no admin stream.
assert(/^\s*base_songs TEXT,\s*$/m.test(schema), 'schema.sql declares vod_submissions.base_songs as a nullable TEXT');
assert(/^ALTER TABLE vod_submissions ADD COLUMN base_songs TEXT;$/m.test(migration0015), 'migration 0015 adds vod_submissions.base_songs');
// Whether a base_revision confirmed that base: 0 unless it did, and the DEFAULT gives every row stored before the column.
assert(/^\s*base_verified INTEGER NOT NULL DEFAULT 0\s*$/m.test(schema), 'schema.sql declares vod_submissions.base_verified as INTEGER NOT NULL DEFAULT 0');
assert(/^ALTER TABLE vod_submissions ADD COLUMN base_verified INTEGER NOT NULL DEFAULT 0;$/m.test(migration0015), 'migration 0015 adds vod_submissions.base_verified');

// Nova finds a channel by youtube_channel_url_normalized. The form writes it, but SQL wrote these two rows, so their
// key has to be spelled as the worker spells it. If it is not, /api/check answers that the channel is not there, and
// the streamer can be recommended a second time.
const STREAMERS = [
  ['mizuki', 'https://www.youtube.com/c/%E6%B5%A0MizukiChannel'],
  ['gabu', 'https://www.youtube.com/channel/UCCHsCWNTcGJ8Jml_oZ6nG2Q'],
] as const;

/** The database that these files of tools/nova make, in this order. */
function databaseOf(...files: string[]): SQLiteD1 {
  return new SQLiteD1(...files.map((file) => pathToFileURL(resolve(here, '..', file))));
}

/** What Nova's form is told when a visitor gives each streamer's channel. */
async function checks(db: SQLiteD1): Promise<string> {
  const env = { DB: db.binding } as Bindings;
  const answers = await Promise.all(
    STREAMERS.map(async ([slug, url]) => {
      const response = await app.request(`/api/check?url=${encodeURIComponent(url)}`, {}, env);
      const answer = (await response.json()) as { exists: boolean; status?: string };
      return `${slug}: ${answer.exists ? answer.status : 'not there'}`;
    }),
  );
  return answers.join(', ');
}

async function testTheWorkerFindsTheSeededStreamers(): Promise<void> {
  const fresh = await checks(databaseOf('schema.sql', 'seed.sql'));
  assert(fresh === 'mizuki: approved, gabu: approved', `a fresh local database: ${fresh}`);

  // A database that got the two rows from migration 0011, with the key in another spelling.
  const existing = databaseOf('schema.sql', 'migrations/0011_reseed_streamers.sql');
  const before = await checks(existing);
  assert(before === 'mizuki: not there, gabu: not there', `with 0011's keys: ${before}`);
  const migration0016 = readFileSync(resolve(here, '../migrations/0016_fix_seeded_channel_keys.sql'), 'utf8');
  existing.sqlite.exec(migration0016);
  const after = await checks(existing);
  assert(after === 'mizuki: approved, gabu: approved', `after migration 0016: ${after}`);
  existing.sqlite.exec(migration0016); // A second run has nothing to change, and does not fail.
}

/** Migration 0017 dates five submissions in Taiwan. Whatever else is on their days, or has been corrected since, stays. */
function testFiveSubmissionsAreDatedInTaiwan(): void {
  const { sqlite } = databaseOf('schema.sql');
  sqlite.exec(`INSERT INTO vod_submissions (id, streamer_slug, video_id, video_url, stream_date) VALUES
    ('a', 'nagi', 'cSoSm46DxN0', '', '2026-04-06'), ('b', 'lanyue', 'RT7d7ypuomI', '', '2026-03-31'),
    ('c', 'sakuro', 'XlioyFAXBeo', '', '2025-08-02'), ('d', 'cesium', 'jIqb5uCl_bE', '', '2026-10-05'),
    ('e', 'cesium', 'wtj6w82Jx1I', '', '2026-08-07'),
    ('f', 'nagi', 'other-video', '', '2026-04-06'), ('g', 'nagi', 'cSoSm46DxN0', '', '2026-04-05')`);
  const migration0017 = readFileSync(resolve(here, '../migrations/0017_date_vods_in_taiwan.sql'), 'utf8');
  sqlite.exec(migration0017);
  sqlite.exec(migration0017); // A second run has nothing to change, and does not fail.
  const rows = sqlite.prepare('SELECT id, stream_date FROM vod_submissions ORDER BY id').all();
  const dates = rows.map((row) => `${row.id} ${row.stream_date}`).join(', ');
  assert(
    dates === 'a 2026-04-07, b 2026-04-01, c 2026-08-02, d 2026-05-10, e 2026-08-03, f 2026-04-06, g 2026-04-05',
    `after migration 0017: ${dates}`,
  );
}

testTheWorkerFindsTheSeededStreamers()
  .then(() => {
    testFiveSubmissionsAreDatedInTaiwan();
    console.log('✓ schema.sql is DDL + state only; seed.sql holds the two demo streamers');
    console.log('✓ the worker finds the seeded streamers by their channel URL, in a fresh database and after migration 0016');
    console.log('✓ migration 0017 dates five submitted VODs in Taiwan, and no other');
  })
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
