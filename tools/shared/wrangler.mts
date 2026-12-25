import { spawnSync } from 'node:child_process';
import nova from '../nova/package.json' with { type: 'json' };

// Nova also imports Wrangler in its workerd tests. Use that exact release
// even in checkouts where only the current package has been installed.
export function resolveWrangler(env = process.env) {
  const version = env.WRANGLER_VERSION || nova.devDependencies.wrangler;
  if (!/^\d+\.\d+\.\d+(?:-[\da-z-]+(?:\.[\da-z-]+)*)?$/i.test(version)) {
    throw new RangeError('WRANGLER_VERSION must be a concrete release.');
  }
  return { version, packageSpec: `wrangler@${version}` };
}

if (import.meta.main) {
  const { packageSpec } = resolveWrangler();
  const result = spawnSync('npx', ['--yes', packageSpec, ...process.argv.slice(2)], {
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
