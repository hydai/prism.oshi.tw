#!/usr/bin/env npx tsx
/**
 * theme-fill — give every streamer whose theme is unset a 12-colour theme drawn from their avatar (spec §5.4).
 *
 *   npm run data:ops -- themes:fill                         # plan: read Nova, sample each unset streamer's avatar, write a run directory
 *   npm run data:ops -- themes:fill --slug gabu             # plan one streamer
 *   npm run data:ops -- themes:fill --slug gabu --force     # ... even one whose theme is already stored, say after the avatar changed
 *   npm run data:ops -- themes:fill --out <dir>             # put the run in <dir>, owner-only and holding no run yet (default: a new temp directory)
 *   npm run data:ops -- themes:fill --apply <dir>           # run <dir>/apply.sql, then read the rows back and say how many took
 *   npm run data:ops -- themes:fill --rollback <dir>        # run <dir>/rollback.sql, then read the rows back the same way
 *
 * data:ops (tools/shared/data-ops.ts) is how it is run, as every data command is: it pins the Wrangler release and checks the login
 * before any remote work. The commands this file prints are in that form.
 *
 * A plan writes nothing to Nova. It writes apply.sql, rollback.sql and report.json (mode 0600) into a run directory: a new owner-only
 * temp directory, or the one --out names, which must be the user's own and closed to everyone else too. --apply and --rollback check
 * that again, for the directory and the files they read, and then run that SQL file as it stands, never a fresh plan, so what was
 * reviewed is what runs. Every UPDATE names its row by id, as Nova does not keep slugs unique, and matches only while the plan would
 * still select the row (approved and enabled) and the row holds the text the UPDATE names: the old theme_json in apply.sql, the new
 * one in rollback.sql. apply.sql also names the avatar URL the plan sampled. A row that changed in between (its theme edited, the
 * streamer disabled, the avatar refreshed) no longer matches, is left alone, and is named in the output.
 * A run directory is never overwritten, so a rollback file cannot be lost to a second run.
 *
 * Within one invocation, reads and writes go to the same database: production Nova, or the local one when PRISM_D1_LOCAL=1
 * (tools/shared/d1.ts decides). Across invocations the run directory carries the choice: report.json records which database the plan
 * read, and --apply and --rollback refuse to run it against the other one. A local copy of production holds the same themes, so
 * without that the guards of a local plan's SQL would match the same rows in production. The command a plan prints names its database.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import type { AvatarSample, SampleStatus } from '../../lib/palette.ts';
import type { StreamerTheme } from '../../lib/types.ts';
import { isMain } from '../shared/cli.ts';
import { d1ModeFlag, executeD1File, queryD1 } from '../shared/d1.ts';
import { parseTheme } from '../sync-registry/sync.ts';
import { sampleAvatarUrl } from './avatar.ts';
import { deriveTheme, seedFromSample, type SecondSource } from './derive.ts';

/** The rows this tool fills. The plan selects them, and every UPDATE and the read-back ask for them again. */
const SELECTABLE = "status = 'approved' AND enabled = 1";

export const ROWS_SQL = `SELECT id, slug, avatar_url, theme_json FROM submissions WHERE ${SELECTABLE} ORDER BY slug, id`;

/**
 * The columns the tool reads from an approved, enabled `submissions` row. `theme_json` is '' by default, and the column allows NULL.
 * `id` is the primary key, and it is what names a row in the SQL and the read-back: Nova does not keep slugs unique.
 */
export interface NovaThemeRow { id: string; slug: string; avatar_url: string; theme_json: string | null }

/** A streamer the plan leaves alone, and why. */
export interface SkippedRow { slug: string; reason: string }

/** One row of the plan: what its avatar gave, the theme derived from that, and the text the row held, which the rollback puts back. */
export interface PlannedRow {
  id: string;
  slug: string;
  avatarUrl: string;
  status: SampleStatus;
  mainHex: string;
  second: SecondSource;
  k: number;
  theme: StreamerTheme;
  oldThemeJson: string | null;
  newThemeJson: string;
}

/** The Nova a run reads and writes: the local development database (PRISM_D1_LOCAL=1), or production. */
export type NovaDatabase = 'local' | 'remote';

/** A whole plan, as report.json holds it. `database` is the Nova the plan read: --apply and --rollback run it against that one only. */
export interface FillReport { createdAt: string; database: NovaDatabase; rows: PlannedRow[]; skipped: SkippedRow[] }

export type Command =
  | { kind: 'plan'; slug?: string; force: boolean; out?: string }
  | { kind: 'apply' | 'rollback'; dir: string };

/** Everything the command does outside this process, so that a test can run all of it on fixtures. */
export interface FillIo {
  /** The Nova that the other members read and write. */
  database(): NovaDatabase;
  readRows(): NovaThemeRow[];
  readThemes(ids: readonly string[]): Array<{ id: string; theme_json: string | null }>;
  loadSample(avatarUrl: string): Promise<AvatarSample>;
  executeFile(file: string): void;
  log(line: string): void;
}

const sqlString = (value: string): string => `'${value.replace(/'/g, "''")}'`;

const VALUE_FLAGS: readonly string[] = ['--slug', '--out', '--apply', '--rollback'];

function usageError(problem: string): Error {
  return new Error(
    'usage: npm run data:ops -- themes:fill [--slug <slug> [--force]] [--out <dir>]  |  ' +
    'npm run data:ops -- themes:fill --apply <dir>  |  npm run data:ops -- themes:fill --rollback <dir>  ' +
    `(${problem})`,
  );
}

/** A flag that is absent is an absent key. A bad combination, a repeated flag or a flag without its value throws a usage error. */
export function parseArgs(argv: readonly string[]): Command {
  const given = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const takesValue = VALUE_FLAGS.includes(flag);
    if (!takesValue && flag !== '--force') throw usageError(`unknown argument ${flag}`);
    if (given.has(flag)) throw usageError(`${flag} given twice`);
    if (!takesValue) {
      given.set(flag, '');
      continue;
    }
    const value = argv[i + 1];
    if (!value || value.startsWith('--')) throw usageError(`${flag} needs a value`);
    given.set(flag, value);
    i += 1;
  }

  const dir = given.get('--apply') ?? given.get('--rollback');
  if (dir !== undefined) {
    if (given.size > 1) throw usageError('--apply and --rollback exclude each other and every other flag');
    return { kind: given.has('--apply') ? 'apply' : 'rollback', dir };
  }
  const slug = given.get('--slug');
  const out = given.get('--out');
  const force = given.has('--force');
  if (force && slug === undefined) throw usageError('--force needs --slug');
  return { kind: 'plan', force, ...(slug === undefined ? {} : { slug }), ...(out === undefined ? {} : { out }) };
}

/** Why `row`'s theme must stay as it is, or null when the theme is unset (the sync's own rule, parseTheme). */
function keepReason(row: NovaThemeRow): string | null {
  try {
    return parseTheme(row) === null ? null : `stored theme (replace with --slug ${row.slug} --force)`;
  } catch (error) {
    return `invalid theme_json: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/**
 * The rows to plan, and the ones left alone with their reason. With `slug`, only that row is looked at. A stored theme, or an invalid
 * one, is replaced only by `--slug <slug> --force`: `force` without `slug` takes nothing extra, so no run over everyone can overwrite
 * what a curator chose.
 */
export function selectRows(
  rows: readonly NovaThemeRow[],
  opts: { slug?: string; force: boolean },
): { selected: NovaThemeRow[]; skipped: SkippedRow[] } {
  const takeStored = opts.force && opts.slug !== undefined;
  const considered = opts.slug === undefined ? rows : rows.filter((row) => row.slug === opts.slug);
  const selected: NovaThemeRow[] = [];
  const skipped: SkippedRow[] = [];
  if (opts.slug !== undefined && considered.length === 0) skipped.push({ slug: opts.slug, reason: 'no approved, enabled row' });
  for (const row of considered) {
    const reason = keepReason(row);
    if (reason === null || takeStored) selected.push(row);
    else skipped.push({ slug: row.slug, reason });
  }
  return { selected, skipped };
}

/** What a cause says: its message, else its `code` when that is a string, else its name. Empty only when all three are. */
function causeText(cause: Error): string {
  const code: unknown = (cause as { code?: unknown }).code;
  return cause.message || (typeof code === 'string' ? code : '') || cause.name;
}

/**
 * The message of `error`, and what its cause says when that is an Error too. fetch reports a network failure as just "fetch failed" and
 * keeps the reason (DNS, TLS, a refused connection) in `cause`. A dual-stack host's refused connection is an AggregateError with a code
 * and no message, so the code stands in. A cause with nothing to say adds nothing: never empty parentheses.
 */
function reasonOf(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = error.cause instanceof Error ? causeText(error.cause) : '';
  return cause === '' ? error.message : `${error.message} (${cause})`;
}

/**
 * Reads Nova, selects, then samples the selected avatars one at a time, in the order of the rows. An avatar that fails skips only its
 * own streamer, with the reason.
 */
export async function planFill(opts: { slug?: string; force: boolean }, io: FillIo): Promise<FillReport> {
  const database = io.database();
  const { selected, skipped } = selectRows(io.readRows(), opts);
  const rows: PlannedRow[] = [];
  for (const row of selected) {
    try {
      const sample = await io.loadSample(row.avatar_url);
      const seed = seedFromSample(sample);
      const { theme, k, second } = deriveTheme(seed);
      rows.push({
        id: row.id,
        slug: row.slug,
        avatarUrl: row.avatar_url,
        status: sample.status,
        mainHex: seed.mainHex,
        second,
        k,
        theme,
        oldThemeJson: row.theme_json,
        newThemeJson: JSON.stringify(theme),
      });
    } catch (error) {
      skipped.push({ slug: row.slug, reason: `avatar: ${reasonOf(error)}` });
    }
  }
  return { createdAt: new Date().toISOString(), database, rows, skipped };
}

/**
 * The UPDATE for one planned row. It names the row by its id, and by its slug for whoever reviews the file, and it matches only while
 * the plan would still select the row and the row holds the text this direction starts from. NULL equals nothing: it takes IS NULL.
 */
function updateSql(row: PlannedRow, direction: 'apply' | 'rollback'): string {
  const [to, from] = direction === 'apply' ? [row.newThemeJson, row.oldThemeJson] : [row.oldThemeJson, row.newThemeJson];
  const value = to === null ? 'NULL' : sqlString(to);
  const avatar = direction === 'apply' ? ` AND avatar_url = ${sqlString(row.avatarUrl)}` : '';
  const theme = from === null ? 'theme_json IS NULL' : `theme_json = ${sqlString(from)}`;
  const where = `id = ${sqlString(row.id)} AND slug = ${sqlString(row.slug)} AND ${SELECTABLE}${avatar} AND ${theme}`;
  return `UPDATE submissions SET theme_json = ${value} WHERE ${where};`;
}

/**
 * One UPDATE per row, each ending in a newline. Apply guards on the text that was read and on the avatar that was sampled, so a theme
 * drawn from an avatar that has since been refreshed is not written. Rollback guards on the text this run generated, so a row that was
 * edited after the apply is not rolled back over the edit. That text is how the rollback knows the tool's write: a row holding it
 * byte for byte gets its old text back, whatever the avatar is now and whichever run of the same row wrote it.
 */
export function buildSql(rows: readonly PlannedRow[], direction: 'apply' | 'rollback'): string {
  return rows.map((row) => `${updateSql(row, direction)}\n`).join('');
}

/** The tab-separated line of the plan's table: slug, status, main colour, where the second colour came from, accentPrimary, k. */
export function formatRowLine(row: PlannedRow): string {
  return [row.slug, row.status, row.mainHex, row.second, row.theme.accentPrimary, `k=${row.k.toFixed(3)}`].join('\t');
}

/**
 * Writes the run to `dir`, owner-only. mkdir's mode reaches only a directory it creates, so one that was already there must be the
 * user's own and closed to everyone else: --apply runs the SQL it holds, and checks it again first. Every file is created with `wx`,
 * so a file that is already there is an error, not replaced. report.json comes last: --apply starts from it, so a run that stopped
 * half way cannot be applied.
 */
export function writeRunDir(report: FillReport, dir: string): void {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  assertOwnerOnly(dir, 'give a new directory of your own');
  const write = (name: string, content: string): void => {
    fs.writeFileSync(path.join(dir, name), content, { encoding: 'utf-8', mode: 0o600, flag: 'wx' });
  };
  write('apply.sql', buildSql(report.rows, 'apply'));
  write('rollback.sql', buildSql(report.rows, 'rollback'));
  write('report.json', `${JSON.stringify(report, null, 2)}\n`);
}

/**
 * The command that runs `direction` on the run in `dir`, through the operator entry point (data:ops pins and authenticates Wrangler),
 * ready for a POSIX shell. The command is a new process, and it goes to production unless PRISM_D1_LOCAL=1 is set, so a local run
 * carries that. The directory is single-quoted: spaces and `$` stay literal, and a `'` in it closes the quote, is escaped, and opens
 * the quote again.
 */
export function formatApplyCommand(dir: string, database: NovaDatabase, direction: 'apply' | 'rollback'): string {
  const quoted = `'${dir.replace(/'/g, "'\\''")}'`;
  return `${database === 'local' ? 'PRISM_D1_LOCAL=1 ' : ''}npm run data:ops -- themes:fill --${direction} ${quoted}`;
}

/** How the plan's lines name the Nova a run targets: "Nova" alone could be either one. */
const novaName = (database: NovaDatabase): string => (database === 'local' ? 'local Nova' : 'production Nova');

/** The line after the plan's table: the counts, and that nothing was written. */
export function formatPlanSummary(report: FillReport): string {
  const counts = `${report.rows.length} row(s) planned, ${report.skipped.length} skipped`;
  return `theme-fill: ${counts}; nothing was written to ${novaName(report.database)}`;
}

/** The last line of a plan that has rows: the command that writes them to the Nova the plan read. */
export function formatApplyHint(dir: string, database: NovaDatabase): string {
  return `theme-fill: to write these rows to ${novaName(database)}: ${formatApplyCommand(dir, database, 'apply')}`;
}

/**
 * Throws, with `remedy` at the end of the message, unless `target` belongs to this user and no one else may read or write it, or
 * enter it when it is a directory.
 */
function assertOwnerOnly(target: string, remedy: string): void {
  const { uid, mode } = fs.statSync(target);
  if (process.getuid !== undefined && uid !== process.getuid()) throw new Error(`${target} belongs to another user; ${remedy}`);
  if ((mode & 0o077) !== 0) throw new Error(`${target} is open to other users (mode ${(mode & 0o777).toString(8)}); ${remedy}`);
}

const isNovaDatabase = (value: unknown): value is NovaDatabase => value === 'local' || value === 'remote';

/**
 * A run is only ever run against the database it was planned against. Its guards match on the values a row holds, and a local copy
 * of production holds the same values, so the SQL of a local plan would write to production if it were run there.
 */
function assertPlannedFor(report: FillReport, direction: 'apply' | 'rollback', runningOn: NovaDatabase): void {
  const plannedOn: unknown = report.database;
  const doing = direction === 'apply' ? 'apply it to' : 'roll it back on';
  if (!isNovaDatabase(plannedOn)) {
    throw new Error(`report.json does not say which Nova database this run was planned against; refusing to ${doing} the ${runningOn} one`);
  }
  if (plannedOn !== runningOn) {
    throw new Error(`this run was planned against the ${plannedOn} Nova database; refusing to ${doing} the ${runningOn} one`);
  }
}

/**
 * A run names its rows by id. A report.json written before rows carried their id has none, and its SQL picks rows by slug, which Nova
 * does not keep unique, so it is refused: plan it again.
 */
function assertRowsHaveIds(report: FillReport): void {
  const missing = report.rows.filter((row) => {
    const id: unknown = row.id;
    return typeof id !== 'string' || id === '';
  });
  if (missing.length > 0) {
    throw new Error(`report.json has no id for ${missing.map((row) => row.slug).join(', ')}; plan the run again`);
  }
}

/**
 * Runs the reviewed SQL file of a run directory, then reads the rows back by id: a row matches when it now holds the new text (apply)
 * or the old one (rollback), NULL included. wrangler's `--file` output carries no reliable count of changed rows, so the read-back is
 * the check, as in tools/tag-fill. A row that does not match is left alone and named. It does not fail the run: the exit code stays 0.
 * Before anything is read, the run directory, report.json and the SQL file to run must still be the user's alone: SQL that others
 * could have changed since the plan is not run. A run planned against the other database, or one whose rows carry no id, is refused
 * too, before anything is executed. After an apply it names the run directory as the rollback record and prints the command that
 * rolls the run back.
 */
export function runApply(dir: string, direction: 'apply' | 'rollback', io: FillIo): { matched: string[]; unmatched: string[] } {
  for (const target of [dir, path.join(dir, 'report.json'), path.join(dir, `${direction}.sql`)]) {
    assertOwnerOnly(target, 'others could have changed this run, so plan it again in a new directory');
  }
  const report = JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf-8')) as FillReport;
  assertPlannedFor(report, direction, io.database());
  assertRowsHaveIds(report);
  if (report.rows.length === 0) {
    io.log('theme-fill: nothing to apply');
    return { matched: [], unmatched: [] };
  }
  // wrangler runs from tools/nova, so a path that is relative to this shell would point somewhere else there
  io.executeFile(path.resolve(dir, `${direction}.sql`));

  const readBack = io.readThemes(report.rows.map((row) => row.id));
  const stored = new Map(readBack.map((row): [string, string | null] => [row.id, row.theme_json]));
  const matched: string[] = [];
  const unmatched: string[] = [];
  for (const row of report.rows) {
    const expected = direction === 'apply' ? row.newThemeJson : row.oldThemeJson;
    // Strict equality: a row that is gone reads back as undefined, which is not the NULL a row can hold
    if (stored.get(row.id) === expected) matched.push(row.slug);
    else unmatched.push(row.slug);
  }
  const summary = `theme-fill: ${direction === 'apply' ? 'wrote' : 'restored'} ${matched.length} of ${report.rows.length} row(s)`;
  io.log(unmatched.length === 0
    ? summary
    : `${summary}; left alone because they changed after the dry run: ${unmatched.join(', ')}`);
  if (direction === 'apply') {
    const record = path.resolve(dir);
    const undo = formatApplyCommand(record, report.database, 'rollback');
    io.log(`theme-fill: ${record} is the rollback record, keep it; to undo this apply: ${undo}`);
  }
  return { matched, unmatched };
}

// No `remote` option anywhere: tools/shared/d1.ts sends reads and writes both to production, or both to local under PRISM_D1_LOCAL=1.
// database() asks the same d1ModeFlag, when it is called and never at import, so it names the database the other members really use.
export const defaultIo: FillIo = {
  database: () => (d1ModeFlag() === '--local' ? 'local' : 'remote'),
  readRows: () => queryD1<NovaThemeRow>('nova', ROWS_SQL),
  // The rows the UPDATE guard (updateSql) asks for, by id and approved and enabled: any other row was never written,
  // so it must not read back as written.
  readThemes: (ids) => queryD1<{ id: string; theme_json: string | null }>(
    'nova',
    `SELECT id, theme_json FROM submissions WHERE id IN (${ids.map(sqlString).join(', ')}) AND ${SELECTABLE}`,
  ),
  loadSample: (avatarUrl) => sampleAvatarUrl(avatarUrl),
  executeFile: (file) => { executeD1File('nova', file); },
  log: (line) => console.log(line),
};

async function main(argv: readonly string[]): Promise<void> {
  const command = parseArgs(argv);
  if (command.kind !== 'plan') {
    runApply(command.dir, command.kind, defaultIo);
    return;
  }

  const report = await planFill({ slug: command.slug, force: command.force }, defaultIo);
  for (const row of report.rows) defaultIo.log(formatRowLine(row));
  for (const { slug, reason } of report.skipped) defaultIo.log(`skipped ${slug}: ${reason}`);
  defaultIo.log(formatPlanSummary(report));

  const dir = path.resolve(command.out ?? fs.mkdtempSync(path.join(os.tmpdir(), 'theme-fill-')));
  writeRunDir(report, dir);
  defaultIo.log(`theme-fill: run directory ${dir} (apply.sql, rollback.sql, report.json)`);
  if (report.rows.length > 0) defaultIo.log(formatApplyHint(dir, report.database));
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
