import { readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { firstColumnProblems, nameProblems, topLevelNames, type ClientModule } from '../../../shared/web/client-module-rules';

declare const process: { exitCode?: number };

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

const here = dirname(fileURLToPath(import.meta.url));

/** Where the client modules live: the shared ones, which every shell page runs, then Nova's, beside this file. */
const DIRS = [resolve(here, '../../../shared/web/client'), here];

/**
 * Every `*_JS` export of the modules in `dir`, found by reading the directory, so that a module added
 * later is checked without an edit here. A directory that yields none fails, so that a moved folder
 * cannot turn this test into a no-op.
 */
async function modulesIn(dir: string): Promise<ClientModule[]> {
  const found: ClientModule[] = [];
  for (const file of readdirSync(dir).sort()) {
    if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
    const exported = (await import(pathToFileURL(resolve(dir, file)).href)) as Record<string, unknown>;
    for (const [name, value] of Object.entries(exported)) {
      if (!name.endsWith('_JS')) continue;
      assert(typeof value === 'string', `${file}: ${name} is not a string of browser JS`);
      found.push([`${file}:${name}`, value as string]);
    }
  }
  assert(found.length > 0, `${dir} holds no client module`);
  return found;
}

function testEveryModuleParsesAndNamesAreUnique(modules: ClientModule[]): void {
  for (const [name, source] of modules) {
    try {
      new Function(source); // parses as a classic script, or throws a SyntaxError
    } catch (error) {
      throw new Error(`${name} does not parse: ${(error as Error).message}`);
    }
  }

  const problems = nameProblems(modules);
  assert(problems.length === 0, problems.join('\n'));
  const declared = modules.flatMap(([, source]) => topLevelNames(source));
  console.log(`${modules.length} client modules parse and declare ${declared.length} distinct top-level names`);
}

function testModulesDeclareOnlyVarsAndFunctionsAtTheTopLevel(modules: ClientModule[]): void {
  // Modules are joined into one classic script, so nothing else may start in the first column.
  const problems = firstColumnProblems(modules);
  assert(problems.length === 0, problems.join('\n'));
  console.log('every client module keeps to var and function declarations at the top level');
}

async function main(): Promise<void> {
  const modules: ClientModule[] = [];
  for (const dir of DIRS) {
    modules.push(...(await modulesIn(dir)));
  }
  testEveryModuleParsesAndNamesAreUnique(modules);
  testModulesDeclareOnlyVarsAndFunctionsAtTheTopLevel(modules);
  console.log('client/modules.test: all passed');
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
