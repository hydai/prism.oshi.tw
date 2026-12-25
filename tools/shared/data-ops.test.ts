import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import * as ts from 'typescript/ast';
import { API } from 'typescript/sync';

import { repoRoot } from './cli.ts';
import { runDataOps } from './data-ops.ts';
import { resolveWrangler } from './wrangler.mts';

const lock = JSON.parse(readFileSync(new URL('../nova/package-lock.json', import.meta.url), 'utf8'));
const lockedVersion: string = lock.packages['node_modules/wrangler'].version;

test('Wrangler defaults to the Nova lockfile release and rejects floating versions', () => {
  assert.deepEqual(resolveWrangler({}), { version: lockedVersion, packageSpec: `wrangler@${lockedVersion}` });
  for (const version of ['latest', '^4.0.0', '4', '4.1.2-..', '4.1.2 --remote']) {
    assert.throws(() => resolveWrangler({ WRANGLER_VERSION: version }), /concrete release/);
  }
});

function capture(statuses: number[] = []) {
  const calls: { file: string; args: string[]; env: NodeJS.ProcessEnv }[] = [];
  return {
    calls,
    run(file: string, args: string[], env: NodeJS.ProcessEnv) {
      calls.push({ file, args, env });
      return statuses.shift() ?? 0;
    },
  };
}

test('auth and every child use the same explicit pin and preserve the operation exit code', () => {
  const { calls, run } = capture([0, 1]);
  const env = { WRANGLER_VERSION: '4.162.0', OTHER_SETTING: 'keep' };
  const childEnv = { ...env, npm_config_yes: 'true' };
  assert.equal(runDataOps(['sync:stale', '--dry-run'], env, run), 1);
  assert.deepEqual(calls, [
    { file: 'npx', args: ['--yes', 'wrangler@4.162.0', 'whoami', '--json'], env: childEnv },
    { file: 'npm', args: ['run', 'sync:stale', '--', '--dry-run'], env: childEnv },
  ]);
});

test('local mode stays local, skips auth, and still pins an empty version', () => {
  const { calls, run } = capture();
  const env = { PRISM_D1_LOCAL: '1', WRANGLER_VERSION: '' };
  assert.equal(runDataOps(['tags:fill', '--details'], env, run), 0);
  assert.deepEqual(calls, [{
    file: 'npm',
    args: ['run', 'tags:fill', '--', '--details'],
    env: { ...env, WRANGLER_VERSION: lockedVersion, npm_config_yes: 'true' },
  }]);
  assert.equal(env.WRANGLER_VERSION, '');
});

test('themes:fill runs through the entry point like the other data commands, arguments untouched', () => {
  const dir = "/tmp/theme-fill it's $x"; // an argument vector reaches npm as it is, so the quoting a shell needs is not part of it
  const env = { WRANGLER_VERSION: '4.162.0' };
  const childEnv = { ...env, npm_config_yes: 'true' };
  const remote = capture();
  assert.equal(runDataOps(['themes:fill', '--apply', dir], env, remote.run), 0);
  assert.deepEqual(remote.calls, [
    { file: 'npx', args: ['--yes', 'wrangler@4.162.0', 'whoami', '--json'], env: childEnv },
    { file: 'npm', args: ['run', 'themes:fill', '--', '--apply', dir], env: childEnv },
  ]);

  const localEnv = { ...env, PRISM_D1_LOCAL: '1' };
  const local = capture();
  assert.equal(runDataOps(['themes:fill', '--rollback', dir], localEnv, local.run), 0);
  assert.deepEqual(local.calls, [
    { file: 'npm', args: ['run', 'themes:fill', '--', '--rollback', dir], env: { ...localEnv, npm_config_yes: 'true' } },
  ]);
});

test('auth failure, unpinned overrides and unknown commands never run an operation', (t) => {
  t.mock.method(console, 'error', () => {});
  const { calls, run } = capture([23]);
  assert.equal(runDataOps(['sync:registry'], {}, run), 23);
  assert.equal(runDataOps(['sync:registry'], { WRANGLER_VERSION: 'latest' }, run), 2);
  assert.equal(runDataOps(['announce:flush'], {}, run), 2);
  assert.deepEqual(calls.map(({ file, args }) => [file, args]), [
    ['npx', ['--yes', `wrangler@${lockedVersion}`, 'whoami', '--json']],
  ]);
});

test('data CLIs get their Wrangler package from the shared API', () => {
  const files = globSync([
    'tools/sync-*/*.ts',
    'tools/fetch-channel-info/*.ts',
    'tools/inbox-status/*.ts',
    'tools/tag-fill/*.ts',
    'tools/theme-fill/*.ts',
    'tools/shared/**/*.{ts,mts}',
  ], { cwd: repoRoot(), exclude: ['**/*.test.ts', 'tools/shared/wrangler.mts'] });

  using api = new API();
  for (const file of files) {
    using source = api.createSourceFile(file, readFileSync(file, 'utf8'));
    function visit(node: ts.Node): void {
      if (ts.isStringLiteralLikeNode(node) || ts.isTemplateHead(node)) {
        assert.doesNotMatch(node.text, /^wrangler(?:@|$)/i, `${file}: use tools/shared/wrangler.mts`);
      }
      node.forEachChild(visit);
    }
    visit(source.sourceFile);
  }
});
