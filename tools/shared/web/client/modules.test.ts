import { firstColumnProblems, nameProblems, topLevelNames, type ClientModule } from '../client-module-rules';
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
const MODULES: ClientModule[] = [
  ['STORAGE_JS', STORAGE_JS],
  ['THEME_JS', THEME_JS],
  ['NAV_JS', NAV_JS],
  ['FEEDBACK_JS', FEEDBACK_JS],
  ['DRAFTS_JS', DRAFTS_JS],
];

function testEveryModuleParsesAndNamesAreUnique(): void {
  for (const [name, source] of MODULES) {
    try {
      new Function(source); // parses as a classic script, or throws a SyntaxError
    } catch (error) {
      throw new Error(`${name} does not parse: ${(error as Error).message}`);
    }
  }

  const problems = nameProblems(MODULES);
  assert(problems.length === 0, problems.join('\n'));
  const declared = MODULES.flatMap(([, source]) => topLevelNames(source));
  console.log(`${MODULES.length} client modules parse and declare ${declared.length} distinct top-level names`);
}

function testModulesDeclareOnlyVarsAndFunctionsAtTheTopLevel(): void {
  // Modules are joined into one classic script, and the DOM tests find a module's names by its `var`
  // and `function` lines, so nothing else may start in the first column.
  const problems = firstColumnProblems(MODULES);
  assert(problems.length === 0, problems.join('\n'));
  console.log('every client module keeps to var and function declarations at the top level');
}

function testOnlyVarAndPlainFunctionsStartInTheFirstColumn(): void {
  // `init();` stands for any statement that declares nothing.
  const lines = ['async function load() {}', 'function* walk() {}', 'function *walk() {}', 'init();'];
  const slipped = lines.filter((line) => firstColumnProblems([['PROBE_JS', `var probe = 1;\n${line}\n`]]).length === 0);
  assert(slipped.length === 0, `these start a top-level line unnoticed: ${slipped.join(' | ')}`);
  console.log('async and generator functions and bare statements are rejected at the top level');
}

try {
  testEveryModuleParsesAndNamesAreUnique();
  testModulesDeclareOnlyVarsAndFunctionsAtTheTopLevel();
  testOnlyVarAndPlainFunctionsStartInTheFirstColumn();
  console.log('client/modules.test: all passed');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
