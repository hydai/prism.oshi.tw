/**
 * The rules every client module keeps (what one is: ./client/storage), for the tests that hold
 * modules to them. They are string checks and this file imports nothing: each test finds its own
 * modules and parses them itself.
 */

/** A module: what a test calls it, and its source. */
export type ClientModule = [name: string, source: string];

/** The names a module declares at the top level: its `function name(` and `var name` lines. */
export function topLevelNames(source: string): string[] {
  const names: string[] = [];
  for (const pattern of [/^function (\w+)\(/gm, /^var (\w+)/gm]) {
    for (const found of source.matchAll(pattern)) {
      names.push(found[1]);
    }
  }
  return names;
}

/**
 * What is wrong with the modules' names, a message each: a module that declares none, and a name
 * declared again, by the same module or another.
 */
export function nameProblems(modules: readonly ClientModule[]): string[] {
  const problems: string[] = [];
  const owner = new Map<string, string>();
  for (const [name, source] of modules) {
    const declared = topLevelNames(source);
    if (declared.length === 0) {
      problems.push(`${name} declares nothing at the top level`);
    }
    for (const each of declared) {
      const earlier = owner.get(each);
      if (earlier !== undefined) {
        problems.push(
          `${each} is declared by both ${earlier} and ${name}; names are unique across the modules, and private helpers carry the module's prefix`,
        );
      }
      owner.set(each, name);
    }
  }
  return problems;
}

/**
 * The lines a module starts in its first column that it may not, a message each. `var name` and
 * `function name(` may start there, and so may a comment or a line that closes one of the two.
 * Anything else does not: `async function`, `function*`, `let`, `const`, `class`, `import`, `export`
 * or a bare statement.
 */
export function firstColumnProblems(modules: readonly ClientModule[]): string[] {
  const allowed = /^(?:var \w|function \w+\(|[}\])]|\/\/|\/\*)/;
  return modules.flatMap(([name, source]) =>
    source
      .split('\n')
      .filter((line) => /^\S/.test(line) && !allowed.test(line))
      .map((line) => `${name} has a top-level "${line}"; only var and function declarations are allowed there`),
  );
}
