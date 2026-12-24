import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Aurora's utilities stand beside the shell's classes, which are in px and have media queries of their own. Both have to
// turn at the same width, whatever the default font and the zoom of the browser are: a table that is still a table
// breaks with a phone's rows in it.

const read = (name: string) => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');
const globals = read('globals.css');
const mediaBlocks = Array.from(read('studio-ui.css').matchAll(/^@media (.+) \{$([\s\S]*?)^\}/gm), ([, condition, rules]) => ({ condition: condition!, rules: rules! }));
/** Under which condition the shell has this rule. */
function conditionInShell(rule: string): string {
  const found = mediaBlocks.filter(({ rules }) => rules.includes(rule));
  assert.equal(found.length, 1, `the shell has "${rule}" in one media block`);
  return found[0]!.condition;
}
const conditionOf = (variant: string) => new RegExp(`^@custom-variant ${variant} \\(@media (.+)\\);$`, 'm').exec(globals)?.[1];

const [reset, ...breakpoints] = Array.from(globals.matchAll(/--breakpoint-([\w*]+): ([^;]+);/g), ([, name, width]) => [name, width]);
assert.deepEqual(reset, ['*', 'initial'], "none of Tailwind's own is left: they are in rem");
assert.deepEqual(breakpoints.filter(([, width]) => !/^\d+px$/.test(width!)), [], 'and those of Aurora are in px');
assert.match(globals, /--spacing: 4px;/, 'the room around a text of 13 px does not grow with the default font either');

const stacked = conditionInShell('.table-stack tr, ');
assert.equal(conditionOf('max-sm'), stacked, '`max-sm:` holds where `.table-stack` turns a table into blocks');
const lastWidth = Number(/^\(max-width: (\d+)px\)$/.exec(stacked)?.[1]);
assert.equal(breakpoints.find(([name]) => name === 'sm')?.[1], `${lastWidth + 1}px`, 'and `sm:` begins right after it');

assert.equal(conditionOf('large-fields'), conditionInShell('font-size: 16px !important'), '`large-fields:` holds where the shell gives every field 16 px');

console.log('✓ Aurora turns at the widths at which the shell turns, whatever the default font of the browser is');
