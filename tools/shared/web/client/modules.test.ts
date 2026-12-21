import { DRAFTS_JS } from './drafts';
import { FEEDBACK_JS } from './feedback';
import { NAV_JS } from './nav';
import { STORAGE_JS } from './storage';
import { THEME_JS } from './theme';

declare const process: { exitCode?: number };

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

/**
 * Every shared client module, by export name: the modules a page script is joined from. A module
 * added under tools/shared/web/client belongs in this list, so that its names are checked against
 * every other module's.
 */
const MODULES: Array<[name: string, source: string]> = [
  ['STORAGE_JS', STORAGE_JS],
  ['THEME_JS', THEME_JS],
  ['NAV_JS', NAV_JS],
  ['FEEDBACK_JS', FEEDBACK_JS],
  ['DRAFTS_JS', DRAFTS_JS],
];

/** The names a module declares at the top level: its `function name(` and `var name` lines. */
function topLevelNames(source: string): string[] {
  const names: string[] = [];
  for (const pattern of [/^function (\w+)\(/gm, /^var (\w+)/gm]) {
    for (const found of source.matchAll(pattern)) {
      names.push(found[1]);
    }
  }
  return names;
}

function testEveryModuleParsesAndNamesAreUnique(): void {
  for (const [name, source] of MODULES) {
    try {
      new Function(source); // parses as a classic script, or throws a SyntaxError
    } catch (error) {
      throw new Error(`${name} does not parse: ${(error as Error).message}`);
    }
    assert(topLevelNames(source).length > 0, `${name} declares nothing at the top level`);
  }

  const owner = new Map<string, string>();
  for (const [name, source] of MODULES) {
    for (const declared of topLevelNames(source)) {
      const earlier = owner.get(declared);
      assert(
        earlier === undefined,
        `${declared} is declared by both ${earlier} and ${name}; names are unique across the modules, and private helpers carry the module's prefix`,
      );
      owner.set(declared, name);
    }
  }
  console.log(`${MODULES.length} client modules parse and declare ${owner.size} distinct top-level names`);
}

function testModulesDeclareOnlyVarsAndFunctionsAtTheTopLevel(): void {
  // Modules are joined into one classic script, and the DOM tests find a module's names by its `var`
  // and `function` lines, so nothing else may start in the first column.
  const forbidden = /^(?:let|const|class|import|export)\b/m;
  for (const [name, source] of MODULES) {
    const found = forbidden.exec(source);
    assert(found === null, `${name} has a top-level ${found?.[0]}; only var and function declarations are allowed there`);
  }
  console.log('every client module keeps to var and function declarations at the top level');
}

try {
  testEveryModuleParsesAndNamesAreUnique();
  testModulesDeclareOnlyVarsAndFunctionsAtTheTopLevel();
  console.log('client/modules.test: all passed');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
