import { spawnSync } from 'node:child_process';

import { isMain, repoRoot } from './cli.ts';
import { wranglerPackage } from './d1.ts';

const DEFAULT_WRANGLER_VERSION = '4.171.0';
const COMMANDS = [
  'fetch:channel-info',
  'inbox:status',
  'sync:data',
  'sync:registry',
  'sync:stale',
  'sync:status',
  'tags:fill',
  'themes:fill',
] as const;

type Run = (file: string, args: string[], env: NodeJS.ProcessEnv, quiet?: boolean) => number;

const runProcess: Run = (file, args, env, quiet) => {
  const result = spawnSync(file, args, {
    cwd: repoRoot(),
    env,
    stdio: ['inherit', quiet ? 'ignore' : 'inherit', 'inherit'],
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
};

export function runDataOps(
  [command, ...args]: string[],
  env = process.env,
  run = runProcess,
): number {
  if (!COMMANDS.some((allowed) => allowed === command)) {
    console.error(`Usage: npm run data:ops -- <${COMMANDS.join(' | ')}> [args]`);
    return 2;
  }

  const version = env.WRANGLER_VERSION || DEFAULT_WRANGLER_VERSION;
  if (!/^\d+\.\d+\.\d+(?:-[\da-z.-]+)?$/i.test(version)) {
    console.error('WRANGLER_VERSION must be a concrete release for data:ops.');
    return 2;
  }

  const pinnedEnv: NodeJS.ProcessEnv = { ...env, WRANGLER_VERSION: version, npm_config_yes: 'true' };
  if (pinnedEnv.PRISM_D1_LOCAL !== '1') {
    const status = run('npx', ['--yes', wranglerPackage(version), 'whoami', '--json'], pinnedEnv, true);
    if (status !== 0) {
      console.error(`Wrangler auth check failed. Retry with npx ${wranglerPackage(version)} whoami.`);
      return status;
    }
  }

  return run('npm', ['run', command, '--', ...args], pinnedEnv);
}

if (isMain(import.meta.url)) {
  process.exitCode = runDataOps(process.argv.slice(2));
}
