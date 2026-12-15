import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';

import type { AvatarSample } from '../../lib/palette.ts';
import { __setRunnerForTests } from '../shared/d1.ts';
import { THEME_COLOR_KEYS } from '../sync-registry/sync.ts';
import { deriveTheme, seedFromSample } from './derive.ts';
import {
  buildSql,
  defaultIo,
  formatApplyCommand,
  formatApplyHint,
  formatPlanSummary,
  formatRowLine,
  parseArgs,
  planFill,
  ROWS_SQL,
  runApply,
  selectRows,
  writeRunDir,
  type FillIo,
  type FillReport,
  type NovaDatabase,
  type NovaThemeRow,
  type PlannedRow,
} from './fill.ts';

const BLACK = JSON.stringify(Object.fromEntries(THEME_COLOR_KEYS.map((key) => [key, '#000000'])));
// gabu's stored theme, as data/registry.json holds it
const GABU_JSON = JSON.stringify({
  accentPrimary: '#4A6999', accentPrimaryDark: '#3B598A', accentPrimaryLight: '#6B8AB8',
  accentSecondary: '#E5C558', accentSecondaryLight: '#F0D87C',
  bgPageStart: '#F5F6F8', bgPageMid: '#EEF1F7', bgPageEnd: '#E8ECF5',
  bgAccentPrimary: '#EDF1F7', bgAccentPrimaryMuted: '#DDE4F0',
  borderAccentPrimary: '#C5D0E3', borderAccentSecondary: '#F0D87C',
});
const avatarOf = (slug: string): string => `https://yt3.ggpht.com/${slug}=s240-c-k-c0x00ffffff-no-rj`;
const idOf = (slug: string): string => `id-${slug}`;
const row = (slug: string, theme_json: string | null): NovaThemeRow => ({ id: idOf(slug), slug, avatar_url: avatarOf(slug), theme_json });

// Earendel, from the preview: main #5D5299, base #7761D2, accent #FFBCC6, with a second colour of her own
const EARENDEL = deriveTheme({ mainHex: '#5D5299', baseHex: '#7761D2', accentHex: '#FFBCC6', hasOwnSecond: true });
const earendelRow: PlannedRow = {
  id: idOf('earendel'),
  slug: 'earendel',
  avatarUrl: avatarOf('earendel'),
  status: 'auto',
  mainHex: '#5D5299',
  second: EARENDEL.second,
  k: EARENDEL.k,
  theme: EARENDEL.theme,
  oldThemeJson: '',
  newThemeJson: JSON.stringify(EARENDEL.theme),
};
const planned = (slug: string, oldThemeJson: string | null, newThemeJson: string): PlannedRow =>
  ({ ...earendelRow, id: idOf(slug), slug, avatarUrl: avatarOf(slug), oldThemeJson, newThemeJson });

const SAMPLE: AvatarSample = { main: { L: 0.52, C: 0.13, h: 293 }, second: { L: 0.9, C: 0.06, h: 15 }, chromaShare: 0.7, status: 'weak' };

const NEW_A = '{"accentPrimary":"#8F7CEF"}';
const NEW_B = '{"accentPrimary":"#1EA4AB"}';
// Row a held '' and row b held NULL when the plan was made
const REPORT: FillReport = {
  createdAt: '2026-12-15T12:00:00.000Z',
  database: 'remote',
  rows: [planned('a', '', NEW_A), planned('b', null, NEW_B)],
  skipped: [{ slug: 'gabu', reason: 'stored theme (replace with --slug gabu --force)' }],
};

interface FakeIo extends FillIo { executed: string[]; logged: string[] }
/** A FillIo on fixtures: it records the files it was asked to execute and the lines it was asked to log. */
function fakeIo(over: Partial<FillIo> = {}): FakeIo {
  const io: FakeIo = {
    executed: [],
    logged: [],
    database: () => 'remote',
    readRows: () => [],
    readThemes: () => [],
    loadSample: async () => SAMPLE,
    executeFile: (file) => { io.executed.push(file); },
    log: (line) => { io.logged.push(line); },
    ...over,
  };
  return io;
}

function inTempDir<T>(fn: (tmp: string) => T): T {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'theme-fill-test-'));
  try {
    return fn(tmp);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** A run directory for `report`, under `tmp`. It does not exist beforehand, so writeRunDir creates it. */
function runDirOf(tmp: string, report: FillReport): string {
  const dir = path.join(tmp, 'run');
  writeRunDir(report, dir);
  return dir;
}

test('ROWS_SQL reads the approved, enabled rows with their id, in slug order', () =>
  assert.equal(ROWS_SQL,
    "SELECT id, slug, avatar_url, theme_json FROM submissions WHERE status = 'approved' AND enabled = 1 ORDER BY slug, id"));

test('parseArgs', () => {
  assert.deepEqual(parseArgs([]), { kind: 'plan', force: false });
  assert.deepEqual(parseArgs(['--slug', 'gabu', '--force', '--out', '/tmp/x']), { kind: 'plan', slug: 'gabu', force: true, out: '/tmp/x' });
  assert.deepEqual(parseArgs(['--apply', '/tmp/x']), { kind: 'apply', dir: '/tmp/x' });
  assert.deepEqual(parseArgs(['--rollback', '/tmp/x']), { kind: 'rollback', dir: '/tmp/x' });
  for (const bad of [['--force'], ['--apply', '/x', '--slug', 'a'], ['--apply', '/x', '--rollback', '/y'], ['--slug'], ['--apply'], ['--nope']])
    assert.throws(() => parseArgs(bad), /usage/, bad.join(' '));
});

test('parseArgs rejects a repeated flag, a flag where a value belongs, an empty value and a stray argument', () => {
  const bads = [
    ['--slug', 'a', '--slug', 'b'], ['--apply', '/x', '--apply', '/y'], ['--force', '--slug', 'a', '--force'], // repeated
    ['--out', '--force'], // a flag where the value belongs
    ['--slug', ''], // an empty value
    ['gabu'], // a stray argument
  ];
  for (const bad of bads) assert.throws(() => parseArgs(bad), /usage/, bad.join(' '));
});

test('the usage names the operator entry point, as the commands a run prints do', () => {
  assert.throws(() => parseArgs(['--nope']), {
    message: 'usage: npm run data:ops -- themes:fill [--slug <slug> [--force]] [--out <dir>]  |  ' +
      'npm run data:ops -- themes:fill --apply <dir>  |  npm run data:ops -- themes:fill --rollback <dir>  (unknown argument --nope)',
  });
});

test('selectRows takes unset themes only, unless --slug with --force', () => {
  const rows = [row('abei', ''), row('cesium', BLACK), row('gabu', GABU_JSON), row('broken', '{'), row('nulled', null)];
  const all = selectRows(rows, { force: false });
  assert.deepEqual(all.selected.map((r) => r.slug), ['abei', 'cesium', 'nulled']);
  assert.deepEqual(all.skipped.map((s) => s.slug), ['gabu', 'broken']);
  assert.match(all.skipped[0].reason, /stored theme.*--slug gabu --force/);
  assert.match(all.skipped[1].reason, /invalid theme_json/);
  assert.deepEqual(selectRows(rows, { slug: 'gabu', force: true }).selected.map((r) => r.slug), ['gabu']);
  assert.deepEqual(selectRows(rows, { slug: 'gabu', force: false }).selected, []);
  assert.deepEqual(selectRows(rows, { slug: 'nobody', force: false }).skipped, [{ slug: 'nobody', reason: 'no approved, enabled row' }]);
});

test('selectRows: --force alone takes nothing extra, and --slug --force also takes an invalid theme', () => {
  const rows = [row('abei', ''), row('gabu', GABU_JSON), row('broken', '{')];
  assert.deepEqual(selectRows(rows, { force: true }).selected.map((r) => r.slug), ['abei']);
  assert.deepEqual(selectRows(rows, { slug: 'broken', force: false }).selected, []);
  assert.deepEqual(selectRows(rows, { slug: 'broken', force: true }).selected.map((r) => r.slug), ['broken']);
});

test('selectRows: --slug alone takes that row when its theme is unset, and looks at no other row', () => {
  const rows = [row('abei', ''), row('cesium', BLACK), row('gabu', GABU_JSON), row('broken', '{')];
  assert.deepEqual(selectRows(rows, { slug: 'abei', force: false }), { selected: [rows[0]], skipped: [] });
});

// Every UPDATE names its row by id, and by slug for the reader, and asks for a row the plan would still select (approved and
// enabled). An apply also asks for the avatar the plan sampled, so a row whose avatar changed since is left alone; a rollback asks
// for the text this run generated, whatever the avatar is now.
test('buildSql names each row by id, guards on what the plan selected and read, an apply also on the avatar it sampled', () => {
  const N = '{"accentPrimary":"#8F7CEF"}';
  assert.equal(buildSql([planned('abei', '', N)], 'apply'),
    `UPDATE submissions SET theme_json = '${N}' WHERE id = 'id-abei' AND slug = 'abei' AND status = 'approved' AND enabled = 1`
    + ` AND avatar_url = '${avatarOf('abei')}' AND theme_json = '';\n`);
  assert.equal(buildSql([planned('abei', '', N)], 'rollback'),
    `UPDATE submissions SET theme_json = '' WHERE id = 'id-abei' AND slug = 'abei' AND status = 'approved' AND enabled = 1`
    + ` AND theme_json = '${N}';\n`);
  assert.equal(buildSql([planned('x', null, N)], 'apply'),
    `UPDATE submissions SET theme_json = '${N}' WHERE id = 'id-x' AND slug = 'x' AND status = 'approved' AND enabled = 1`
    + ` AND avatar_url = '${avatarOf('x')}' AND theme_json IS NULL;\n`);
  assert.equal(buildSql([planned('x', null, N)], 'rollback'),
    `UPDATE submissions SET theme_json = NULL WHERE id = 'id-x' AND slug = 'x' AND status = 'approved' AND enabled = 1`
    + ` AND theme_json = '${N}';\n`);
  assert.match(buildSql([planned('q', `{"note":"it's"}`, N)], 'apply'), /theme_json = '\{"note":"it''s"\}';/);
  assert.match(buildSql([{ ...planned('q', '', N), avatarUrl: "https://yt3.ggpht.com/it's" }], 'apply'),
    / AND avatar_url = 'https:\/\/yt3\.ggpht\.com\/it''s' AND /);
  assert.match(buildSql([{ ...planned('q', '', N), id: "o'1" }], 'rollback'), /WHERE id = 'o''1' AND slug = 'q' AND /);
  assert.equal(buildSql([planned('a', '', N), planned('b', '', N)], 'apply').split('\n').length, 3); // two statements and a final newline
});

// Nova does not keep slugs unique, and the admin export flags two approved, enabled rows that share one (DUPLICATE_STREAMER_SLUG).
// Each row is planned, written and read back under its own id, so neither statement can reach the other row.
test('two approved, enabled rows that share a slug are planned, written and read back each by its own id', async () => {
  const twin = { ...row('gabu', ''), id: 'id-gabu-2', avatar_url: avatarOf('gabu-2') };
  const report = await planFill({ force: false }, fakeIo({ readRows: () => [row('gabu', ''), twin] }));
  assert.deepEqual(report.rows.map((r) => [r.id, r.slug, r.avatarUrl]),
    [['id-gabu', 'gabu', avatarOf('gabu')], ['id-gabu-2', 'gabu', avatarOf('gabu-2')]]);
  const statements = buildSql(report.rows, 'apply').trimEnd().split('\n');
  assert.match(statements[0], /WHERE id = 'id-gabu' AND slug = 'gabu' AND /);
  assert.match(statements[1], /WHERE id = 'id-gabu-2' AND slug = 'gabu' AND /);

  inTempDir((tmp) => {
    const dir = runDirOf(tmp, report);
    // the first row took the theme; the second was edited by a curator in between
    const readBack = [{ id: 'id-gabu', theme_json: report.rows[0].newThemeJson }, { id: 'id-gabu-2', theme_json: 'edit' }];
    const io = fakeIo({ readThemes: () => readBack });
    assert.deepEqual(runApply(dir, 'apply', io), { matched: ['gabu'], unmatched: ['gabu'] });
    assert.match(io.logged.join('\n'), /wrote 1 of 2 row\(s\); left alone because they changed after the dry run: gabu$/m);
  });
});

test('a failing avatar is skipped and the rest are planned', async () => {
  const io = fakeIo({
    readRows: () => [row('abei', ''), row('cesium', BLACK), row('gabu', GABU_JSON)],
    loadSample: async (url) => {
      if (url === avatarOf('cesium')) throw new Error('HTTP 404');
      return SAMPLE;
    },
  });
  const report = await planFill({ force: false }, io);
  assert.deepEqual(report.rows.map((r) => r.slug), ['abei']);
  assert.equal(report.skipped.find((s) => s.slug === 'cesium')?.reason, 'avatar: HTTP 404');
  assert.ok(report.skipped.some((s) => s.slug === 'gabu'));
  assert.equal(report.rows[0].oldThemeJson, '');
  assert.deepEqual(Object.keys(JSON.parse(report.rows[0].newThemeJson)), [...THEME_COLOR_KEYS]);
});

test('a skip reason names the error cause when it is an Error', async () => {
  const io = fakeIo({
    readRows: () => [row('abei', ''), row('cesium', ''), row('dodo', ''), row('emma', '')],
    loadSample: async (url) => {
      if (url === avatarOf('abei')) throw new TypeError('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND yt3.ggpht.com') });
      if (url === avatarOf('cesium')) throw new Error('timeout', { cause: 'a plain string' });
      if (url === avatarOf('dodo')) throw 'not an Error at all';
      return SAMPLE;
    },
  });
  const report = await planFill({ force: false }, io);
  assert.deepEqual(report.rows.map((r) => r.slug), ['emma']);
  assert.deepEqual(report.skipped, [
    { slug: 'abei', reason: 'avatar: fetch failed (getaddrinfo ENOTFOUND yt3.ggpht.com)' },
    { slug: 'cesium', reason: 'avatar: timeout' },
    { slug: 'dodo', reason: 'avatar: not an Error at all' },
  ]);
});

test('a skip reason never ends in empty parentheses: the cause gives its message, else its code, else its name', async () => {
  // node's fetch reports a refused connection to a dual-stack host as an AggregateError that has a code and no message
  const aggregate = (extra: object = {}): Error => Object.assign(new AggregateError([], ''), extra);
  const io = fakeIo({
    readRows: () => ['abei', 'cesium', 'dodo', 'emma', 'fifi', 'gigi'].map((slug) => row(slug, '')),
    loadSample: async (url) => {
      const causes: Record<string, Error> = {
        [avatarOf('abei')]: aggregate({ code: 'ECONNREFUSED' }),
        [avatarOf('cesium')]: aggregate(), // no code: the name
        [avatarOf('dodo')]: aggregate({ code: 111 }), // a code that is not a string: the name
        [avatarOf('emma')]: aggregate({ code: '' }), // an empty code: the name
        [avatarOf('fifi')]: Object.assign(new Error(''), { name: '' }), // nothing to say: no parentheses at all
        [avatarOf('gigi')]: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:443'), { code: 'ECONNREFUSED' }), // the message comes first
      };
      throw new TypeError('fetch failed', { cause: causes[url] });
    },
  });
  const report = await planFill({ force: false }, io);
  assert.deepEqual(report.rows, []);
  assert.deepEqual(report.skipped, [
    { slug: 'abei', reason: 'avatar: fetch failed (ECONNREFUSED)' },
    { slug: 'cesium', reason: 'avatar: fetch failed (AggregateError)' },
    { slug: 'dodo', reason: 'avatar: fetch failed (AggregateError)' },
    { slug: 'emma', reason: 'avatar: fetch failed (AggregateError)' },
    { slug: 'fifi', reason: 'avatar: fetch failed' },
    { slug: 'gigi', reason: 'avatar: fetch failed (connect ECONNREFUSED 127.0.0.1:443)' },
  ]);
});

test('planFill samples the selected rows one at a time, in order, and fills each field from the sample', async () => {
  let inFlight = 0;
  let peak = 0;
  const asked: string[] = [];
  const io = fakeIo({
    readRows: () => [row('abei', ''), row('cesium', BLACK), row('gabu', GABU_JSON), row('hiyori', null)],
    loadSample: async (url) => {
      asked.push(url);
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setImmediate(resolve));
      inFlight -= 1;
      return SAMPLE;
    },
  });
  const report = await planFill({ force: false }, io);
  assert.deepEqual(asked, ['abei', 'cesium', 'hiyori'].map(avatarOf));
  assert.equal(peak, 1);
  assert.deepEqual(io.executed, [], 'a plan writes nothing');

  const seed = seedFromSample(SAMPLE);
  const derived = deriveTheme(seed);
  assert.deepEqual(report.rows.map((r) => r.slug), ['abei', 'cesium', 'hiyori']);
  assert.deepEqual(report.rows[2], {
    id: idOf('hiyori'),
    slug: 'hiyori',
    avatarUrl: avatarOf('hiyori'),
    status: 'weak',
    mainHex: seed.mainHex,
    second: derived.second,
    k: derived.k,
    theme: derived.theme,
    oldThemeJson: null,
    newThemeJson: JSON.stringify(derived.theme),
  });
  assert.deepEqual(report.rows.map((r) => r.oldThemeJson), ['', BLACK, null]);
  assert.deepEqual(report.skipped.map((s) => s.slug), ['gabu']);
  assert.equal(new Date(report.createdAt).toISOString(), report.createdAt);
});

test('--slug with --force plans a stored theme and keeps its text for the rollback', async () => {
  const io = fakeIo({ readRows: () => [row('abei', ''), row('gabu', GABU_JSON)] });
  const report = await planFill({ slug: 'gabu', force: true }, io);
  assert.deepEqual(report.rows.map((r) => r.slug), ['gabu']);
  assert.equal(report.rows[0].oldThemeJson, GABU_JSON);
  assert.deepEqual(report.skipped, []);
});

test('planFill records which Nova it read', async () => {
  const readRows = () => [row('abei', '')];
  assert.equal((await planFill({ force: false }, fakeIo({ readRows }))).database, 'remote');
  assert.equal((await planFill({ force: false }, fakeIo({ readRows, database: () => 'local' }))).database, 'local');
});

test('formatRowLine', () =>
  assert.equal(formatRowLine(earendelRow), 'earendel\tauto\t#5D5299\tavatar\t#8F7CEF\tk=0.790'));

test('formatApplyCommand gives the data:ops command for either direction and database, with the directory quoted', () => {
  const dir = '/tmp/theme-fill-x1';
  assert.equal(formatApplyCommand(dir, 'remote', 'apply'), "npm run data:ops -- themes:fill --apply '/tmp/theme-fill-x1'");
  assert.equal(formatApplyCommand(dir, 'remote', 'rollback'), "npm run data:ops -- themes:fill --rollback '/tmp/theme-fill-x1'");
  assert.equal(formatApplyCommand(dir, 'local', 'apply'), "PRISM_D1_LOCAL=1 npm run data:ops -- themes:fill --apply '/tmp/theme-fill-x1'");
  assert.equal(formatApplyCommand(dir, 'local', 'rollback'), "PRISM_D1_LOCAL=1 npm run data:ops -- themes:fill --rollback '/tmp/theme-fill-x1'");
  // inside single quotes only a single quote needs help: it closes the quote, is escaped, and opens the quote again
  assert.equal(formatApplyCommand("/tmp/it's a $dir", 'remote', 'apply'), "npm run data:ops -- themes:fill --apply '/tmp/it'\\''s a $dir'");
  assert.equal(formatApplyCommand("/tmp/it's a $dir", 'local', 'rollback'),
    "PRISM_D1_LOCAL=1 npm run data:ops -- themes:fill --rollback '/tmp/it'\\''s a $dir'");
});

test('the plan says which Nova nothing was written to, and which Nova the apply command writes to', () => {
  // REPORT holds two rows and one skipped streamer
  assert.equal(formatPlanSummary(REPORT), 'theme-fill: 2 row(s) planned, 1 skipped; nothing was written to production Nova');
  assert.equal(formatPlanSummary({ ...REPORT, database: 'local' }),
    'theme-fill: 2 row(s) planned, 1 skipped; nothing was written to local Nova');
  assert.equal(formatApplyHint('/tmp/theme-fill-x1', 'remote'),
    "theme-fill: to write these rows to production Nova: npm run data:ops -- themes:fill --apply '/tmp/theme-fill-x1'");
  assert.equal(formatApplyHint('/tmp/theme-fill-x1', 'local'),
    "theme-fill: to write these rows to local Nova: PRISM_D1_LOCAL=1 npm run data:ops -- themes:fill --apply '/tmp/theme-fill-x1'");
});

// Only database() is called here: it reads the environment through the d1 helper and touches no database.
test('defaultIo.database follows PRISM_D1_LOCAL at the time it is called, as the d1 helper does', () => {
  const saved = process.env.PRISM_D1_LOCAL;
  const notices: unknown[][] = [];
  const consoleError = console.error;
  console.error = (...args: unknown[]) => { notices.push(args); }; // the d1 helper announces a local target on stderr
  try {
    delete process.env.PRISM_D1_LOCAL;
    assert.equal(defaultIo.database(), 'remote');
    process.env.PRISM_D1_LOCAL = '1';
    assert.equal(defaultIo.database(), 'local');
    process.env.PRISM_D1_LOCAL = '0'; // only 1 selects the local database
    assert.equal(defaultIo.database(), 'remote');
  } finally {
    console.error = consoleError;
    if (saved === undefined) delete process.env.PRISM_D1_LOCAL;
    else process.env.PRISM_D1_LOCAL = saved;
  }
  assert.equal(notices.length, 1, 'the d1 helper said once that it targets the local database');
});

// The UPDATEs only touch an approved, enabled row, so the read-back must ask for those rows too: any other row
// cannot read back as written. The runner is stubbed, so no wrangler is spawned.
test('defaultIo.readThemes asks for the approved, enabled rows of the ids, as the UPDATE guard does', () => {
  const asked: string[][] = [];
  __setRunnerForTests((args) => {
    asked.push(args);
    return JSON.stringify([{ results: [{ id: 'a1', theme_json: NEW_A }], success: true, meta: { duration: 0 } }]);
  });
  try {
    assert.deepEqual(defaultIo.readThemes(['a1', "o'1"]), [{ id: 'a1', theme_json: NEW_A }]);
  } finally {
    __setRunnerForTests();
  }
  assert.equal(asked.length, 1);
  assert.equal(asked[0][asked[0].indexOf('--command') + 1],
    "SELECT id, theme_json FROM submissions WHERE id IN ('a1', 'o''1') AND status = 'approved' AND enabled = 1");
});

// mkdir's mode reaches only a directory it creates; --apply later runs the SQL a run directory holds
test('writeRunDir takes an existing directory only when it is owner-only, and creates new ones owner-only', () => inTempDir((tmp) => {
  const open = path.join(tmp, 'open');
  fs.mkdirSync(open);
  fs.chmodSync(open, 0o755);
  assert.throws(() => writeRunDir(REPORT, open), { message: `${open} is open to other users (mode 755); give a new directory of your own` });
  assert.deepEqual(fs.readdirSync(open), [], 'nothing was written into it');
  fs.chmodSync(open, 0o710);
  assert.throws(() => writeRunDir(REPORT, open), /open to other users \(mode 710\)/);

  const closed = path.join(tmp, 'closed');
  fs.mkdirSync(closed, { mode: 0o700 });
  writeRunDir(REPORT, closed);
  assert.deepEqual(fs.readdirSync(closed).sort(), ['apply.sql', 'report.json', 'rollback.sql']);

  const nested = path.join(tmp, 'new', 'run');
  writeRunDir(REPORT, nested);
  for (const dir of [path.dirname(nested), nested]) assert.equal(fs.statSync(dir).mode & 0o777, 0o700, dir);
}));

test('writeRunDir never overwrites a run', () => inTempDir((tmp) => {
  const dir = path.join(tmp, 'run'); // not there yet, so the mode below is the one writeRunDir gave it
  writeRunDir(REPORT, dir);
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  for (const name of ['apply.sql', 'rollback.sql', 'report.json'])
    assert.equal(fs.statSync(path.join(dir, name)).mode & 0o777, 0o600, name);
  assert.equal(fs.readFileSync(path.join(dir, 'apply.sql'), 'utf-8'), buildSql(REPORT.rows, 'apply'));
  assert.equal(fs.readFileSync(path.join(dir, 'rollback.sql'), 'utf-8'), buildSql(REPORT.rows, 'rollback'));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf-8')), REPORT);

  const rollback = fs.readFileSync(path.join(dir, 'rollback.sql'));
  assert.throws(() => writeRunDir({ ...REPORT, rows: [planned('c', '', NEW_A)] }, dir), /EEXIST/);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'rollback.sql')), rollback);
}));

test('runApply verifies by reading the rows back', () => inTempDir((tmp) => {
  const dir = runDirOf(tmp, REPORT);

  // apply: a took the new theme, b was edited by a curator after the dry run
  let asked: readonly string[] = [];
  const applied = fakeIo({
    readThemes: (ids) => {
      asked = ids;
      return [{ id: idOf('a'), theme_json: NEW_A }, { id: idOf('b'), theme_json: 'curator edit' }];
    },
  });
  assert.deepEqual(runApply(dir, 'apply', applied), { matched: ['a'], unmatched: ['b'] });
  assert.deepEqual(applied.executed, [path.join(dir, 'apply.sql')]);
  assert.deepEqual(asked, [idOf('a'), idOf('b')]);
  assert.match(applied.logged.join('\n'), /wrote 1 of 2 row\(s\); .*: b$/m);

  // rollback: both rows hold what they held before, '' for a and NULL for b
  const restored = fakeIo({ readThemes: () => [{ id: idOf('a'), theme_json: '' }, { id: idOf('b'), theme_json: null }] });
  assert.deepEqual(runApply(dir, 'rollback', restored), { matched: ['a', 'b'], unmatched: [] });
  assert.deepEqual(restored.executed, [path.join(dir, 'rollback.sql')]);
  assert.match(restored.logged.join('\n'), /restored 2 of 2 row\(s\)$/m);
}));

test('runApply refuses a run planned against the other database, before it executes or reads anything', () => inTempDir((tmp) => {
  const cases: Array<{ plannedOn: NovaDatabase; runOn: NovaDatabase; direction: 'apply' | 'rollback'; message: string }> = [
    {
      plannedOn: 'local', runOn: 'remote', direction: 'apply',
      message: 'this run was planned against the local Nova database; refusing to apply it to the remote one',
    },
    {
      plannedOn: 'remote', runOn: 'local', direction: 'apply',
      message: 'this run was planned against the remote Nova database; refusing to apply it to the local one',
    },
    {
      plannedOn: 'local', runOn: 'remote', direction: 'rollback',
      message: 'this run was planned against the local Nova database; refusing to roll it back on the remote one',
    },
    {
      plannedOn: 'remote', runOn: 'local', direction: 'rollback',
      message: 'this run was planned against the remote Nova database; refusing to roll it back on the local one',
    },
  ];
  for (const { plannedOn, runOn, direction, message } of cases) {
    const dir = path.join(tmp, `${plannedOn}-${direction}`);
    writeRunDir({ ...REPORT, database: plannedOn }, dir);
    const io = fakeIo({ database: () => runOn, readThemes: () => { throw new Error('nothing may be read back'); } });
    assert.throws(() => runApply(dir, direction, io), { message });
    assert.deepEqual(io.executed, [], message);
  }
  // the check comes first: even a run with nothing to apply is refused
  const empty = path.join(tmp, 'empty');
  writeRunDir({ ...REPORT, database: 'local', rows: [] }, empty);
  assert.throws(() => runApply(empty, 'apply', fakeIo()), /planned against the local Nova database/);
}));

test('runApply refuses a run that does not say which database it was planned against', () => inTempDir((tmp) => {
  const withoutDatabase: Partial<FillReport> = { ...REPORT };
  delete withoutDatabase.database;
  const reports: Array<[string, FillReport]> = [
    ['no-database-field', withoutDatabase as FillReport],
    ['an-unknown-database', { ...REPORT, database: 'staging' as unknown as NovaDatabase }],
  ];
  for (const [name, report] of reports) {
    const dir = path.join(tmp, name);
    writeRunDir(report, dir);
    const io = fakeIo();
    assert.throws(() => runApply(dir, 'apply', io), {
      message: 'report.json does not say which Nova database this run was planned against; refusing to apply it to the remote one',
    });
    assert.deepEqual(io.executed, [], name);
  }
}));

// A report.json from before rows carried their id has slug-only SQL beside it; Nova does not keep slugs unique, so it is planned again
test('runApply refuses a run whose rows carry no id, before it executes or reads anything', () => inTempDir((tmp) => {
  // as an older themes:fill wrote it: owner-only, without ids, beside SQL that picks rows by slug (never reached here)
  const withoutId: Partial<PlannedRow> = { ...REPORT.rows[1] };
  delete withoutId.id;
  const dir = path.join(tmp, 'run');
  fs.mkdirSync(dir, { mode: 0o700 });
  const rows = [REPORT.rows[0], withoutId, { ...REPORT.rows[1], slug: 'c', id: '' }];
  fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify({ ...REPORT, rows }), { mode: 0o600 });
  for (const name of ['apply.sql', 'rollback.sql']) fs.writeFileSync(path.join(dir, name), '', { mode: 0o600 });
  for (const direction of ['apply', 'rollback'] as const) {
    const io = fakeIo({ readThemes: () => { throw new Error('nothing may be read back'); } });
    assert.throws(() => runApply(dir, direction, io), { message: 'report.json has no id for b, c; plan the run again' });
    assert.deepEqual(io.executed, [], direction);
  }
}));

// --apply runs the SQL a run directory holds. If others could have written to the directory or to a file it reads since the plan,
// that SQL may not be the reviewed one, so nothing is read or run.
test('runApply refuses a run that others could have changed, before it reads or executes anything', () => inTempDir((tmp) => {
  const dir = runDirOf(tmp, REPORT);
  const refuses = (target: string, direction: 'apply' | 'rollback', mode: string): void => {
    const io = fakeIo({ readThemes: () => { throw new Error('nothing may be read back'); } });
    assert.throws(() => runApply(dir, direction, io), {
      message: `${target} is open to other users (mode ${mode}); others could have changed this run, so plan it again in a new directory`,
    });
    assert.deepEqual(io.executed, [], `${direction}: ${target}`);
  };
  fs.chmodSync(dir, 0o755);
  refuses(dir, 'rollback', '755');
  fs.chmodSync(dir, 0o700);
  for (const [name, direction] of [['report.json', 'apply'], ['apply.sql', 'apply'], ['rollback.sql', 'rollback']] as const) {
    const file = path.join(dir, name);
    fs.chmodSync(file, 0o644);
    refuses(file, direction, '644');
    fs.chmodSync(file, 0o600);
  }
}));

test('runApply goes ahead when the run and the io are both local', () => inTempDir((tmp) => {
  const dir = runDirOf(tmp, { ...REPORT, database: 'local' });
  const io = fakeIo({ database: () => 'local', readThemes: () => [{ id: idOf('a'), theme_json: NEW_A }, { id: idOf('b'), theme_json: NEW_B }] });
  assert.deepEqual(runApply(dir, 'apply', io), { matched: ['a', 'b'], unmatched: [] });
  assert.deepEqual(io.executed, [path.join(dir, 'apply.sql')]);
}));

test("after an apply, runApply names the rollback record and gives the rollback command, for the run's own database", () => inTempDir((tmp) => {
  const readThemes = () => [{ id: idOf('a'), theme_json: NEW_A }, { id: idOf('b'), theme_json: NEW_B }];
  const remoteDir = path.join(tmp, 'remote-run');
  writeRunDir(REPORT, remoteDir);
  const remote = fakeIo({ readThemes });
  runApply(remoteDir, 'apply', remote);
  assert.equal(remote.logged.at(-1),
    `theme-fill: ${remoteDir} is the rollback record, keep it; to undo this apply: ` +
    `npm run data:ops -- themes:fill --rollback '${remoteDir}'`);

  const localDir = path.join(tmp, 'local-run');
  writeRunDir({ ...REPORT, database: 'local' }, localDir);
  const local = fakeIo({ database: () => 'local', readThemes });
  runApply(localDir, 'apply', local);
  assert.equal(local.logged.at(-1),
    `theme-fill: ${localDir} is the rollback record, keep it; to undo this apply: ` +
    `PRISM_D1_LOCAL=1 npm run data:ops -- themes:fill --rollback '${localDir}'`);
}));

test('a rollback, and an apply with no rows in it, do not point to a rollback', () => inTempDir((tmp) => {
  const restored = fakeIo({ readThemes: () => [{ id: idOf('a'), theme_json: '' }, { id: idOf('b'), theme_json: null }] });
  runApply(runDirOf(tmp, REPORT), 'rollback', restored);
  assert.doesNotMatch(restored.logged.join('\n'), /rollback record/);

  const empty = path.join(tmp, 'empty');
  writeRunDir({ ...REPORT, rows: [] }, empty);
  const none = fakeIo();
  runApply(empty, 'apply', none);
  assert.doesNotMatch(none.logged.join('\n'), /rollback record/);
}));

test('runApply counts NULL as a value, and a row that is gone as a miss', () => inTempDir((tmp) => {
  const dir = runDirOf(tmp, REPORT);
  // b held NULL: an empty string is not its old text, and no row at all is not NULL
  const emptied = fakeIo({ readThemes: () => [{ id: idOf('a'), theme_json: '' }, { id: idOf('b'), theme_json: '' }] });
  assert.deepEqual(runApply(dir, 'rollback', emptied), { matched: ['a'], unmatched: ['b'] });
  const gone = fakeIo({ readThemes: () => [{ id: idOf('a'), theme_json: '' }] });
  assert.deepEqual(runApply(dir, 'rollback', gone), { matched: ['a'], unmatched: ['b'] });
}));

test('runApply on a report with no rows executes nothing', () => inTempDir((tmp) => {
  const dir = runDirOf(tmp, { ...REPORT, rows: [] });
  const io = fakeIo({ readThemes: () => { throw new Error('nothing to read back'); } });
  assert.deepEqual(runApply(dir, 'apply', io), { matched: [], unmatched: [] });
  assert.deepEqual(io.executed, []);
  assert.match(io.logged.join('\n'), /nothing to apply/);
}));

test('runApply reads report.json before it executes anything', () => inTempDir((tmp) => {
  const io = fakeIo();
  assert.throws(() => runApply(tmp, 'apply', io), /ENOENT/);
  assert.deepEqual(io.executed, []);
}));

test('the rollback command names the run directory in full, so that it works from any directory', () => inTempDir((tmp) => {
  const dir = runDirOf(tmp, REPORT);
  const io = fakeIo();
  runApply(path.relative(process.cwd(), dir), 'apply', io);
  assert.ok(io.logged.at(-1)?.endsWith(` --rollback '${dir}'`), io.logged.at(-1));
}));

test('runApply gives the executor an absolute path, because wrangler runs from another directory', () => inTempDir((tmp) => {
  const dir = runDirOf(tmp, REPORT);
  const io = fakeIo();
  runApply(path.relative(process.cwd(), dir), 'apply', io);
  assert.deepEqual(io.executed, [path.join(dir, 'apply.sql')]);
}));
