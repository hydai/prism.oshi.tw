import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import ts from 'typescript';

import { repoRoot } from './cli.ts';
import { runDataOps } from './data-ops.ts';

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
    env: { ...env, WRANGLER_VERSION: '4.162.0', npm_config_yes: 'true' },
  }]);
  assert.equal(env.WRANGLER_VERSION, '');
});

test('auth failure, unpinned overrides and unknown commands never run an operation', (t) => {
  t.mock.method(console, 'error', () => {});
  const { calls, run } = capture([23]);
  assert.equal(runDataOps(['sync:registry'], {}, run), 23);
  assert.equal(runDataOps(['sync:registry'], { WRANGLER_VERSION: 'latest' }, run), 2);
  assert.equal(runDataOps(['announce:flush'], {}, run), 2);
  assert.deepEqual(calls.map(({ file, args }) => [file, args]), [
    ['npx', ['--yes', 'wrangler@4.162.0', 'whoami', '--json']],
  ]);
});

test('data CLIs get their Wrangler package from the shared API', () => {
  const files = globSync([
    'tools/sync-*/*.ts',
    'tools/fetch-channel-info/*.ts',
    'tools/inbox-status/*.ts',
    'tools/tag-fill/*.ts',
    'tools/shared/**/*.ts',
  ], { cwd: repoRoot(), exclude: ['**/*.test.ts', 'tools/shared/d1.ts'] });

  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    function visit(node: ts.Node): void {
      if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node)) {
        assert.doesNotMatch(node.text, /^wrangler(?:@|$)/i, `${file}: use tools/shared/d1.ts`);
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
});
