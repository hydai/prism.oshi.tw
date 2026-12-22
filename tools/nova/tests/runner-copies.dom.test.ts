/**
 * Nova and Crystal each hold a page-dom.ts and a dom-helpers.ts, and each pair is equal but for the
 * line in which each names the other. Editing one copy alone fails nothing else, so this compares
 * them. It renders no page: the `.dom.test.ts` name is what `test:dom` picks up.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// Not the global: with the Workers types that one is another `URL`, which `readFileSync` refuses.
import { URL } from 'node:url';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

for (const file of ['page-dom.ts', 'dom-helpers.ts']) {
  const nova = read(`./${file}`);
  const crystal = read(`../../crystal/tests/${file}`).split('\n');
  const mine = nova.split('\n');
  // Turn the one naming line round (`replace` changes the first mention only): then nothing may differ.
  const expected = nova.replace(`tools/crystal/tests/${file}`, `tools/nova/tests/${file}`).split('\n');
  for (let index = 0; index < Math.max(expected.length, crystal.length); index += 1) {
    if (expected[index] !== crystal[index]) {
      assert.fail(
        `tools/nova/tests/${file} and tools/crystal/tests/${file} first differ at line ${index + 1}; keep the two in step\n` +
          `  nova:    ${mine[index] ?? '(past its end)'}\n  crystal: ${crystal[index] ?? '(past its end)'}`,
      );
    }
  }
}
console.log('runner-copies.dom.test: all passed');
