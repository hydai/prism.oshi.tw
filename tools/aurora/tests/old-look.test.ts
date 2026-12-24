import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// The page takes its colours from the shell's tokens, and nothing of the look before them is left: no old variable, no
// colour of Tailwind's palette and no hex colour of its own. The two generated stylesheets are the tokens themselves.

const src = new URL('../src/', import.meta.url);
const GENERATED = ['studio-tokens.css', 'studio-ui.css'];
const files = readdirSync(src, { recursive: true, encoding: 'utf8' })
  .filter((name) => /\.(tsx?|css)$/.test(name) && !GENERATED.includes(name))
  .sort();
assert.ok(files.includes('globals.css') && files.includes('components/YouTubeEmbed.tsx'), 'the sources are read');

/** The one colour of its own: the black behind the player, as the drawing has it, which no token is. */
const EXCEPTION = { file: 'components/YouTubeEmbed.tsx', colour: 'bg-[#0B0912]' };

// The families of the palette are the installed Tailwind's, so that the list cannot fall behind.
const theme = readFileSync(createRequire(import.meta.url).resolve('tailwindcss/theme.css'), 'utf8');
const FAMILIES = [...new Set(Array.from(theme.matchAll(/--color-([a-z]+)-\d+:/g), (found) => found[1]!))];
assert.ok(['blue', 'purple', 'zinc'].every((family) => FAMILIES.includes(family)), 'the palette is read');

const BANNED: Array<[what: string, pattern: RegExp]> = [
  ['an old variable', /--(?:border-default|bg-surface(?:-frosted)?|accent-purple|text-(?:primary|secondary|tertiary))\b/g],
  ['a palette class', new RegExp(`(?<![a-z])(?:${FAMILIES.join('|')})-\\d+|-(?:white|black)\\/|\\bbg-(?:white|black)\\b`, 'g')],
  ['a hex colour', /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})\b/gi],
];

const offenders: string[] = [];
for (const file of files) {
  let text = readFileSync(new URL(file, src), 'utf8');
  if (file === EXCEPTION.file) {
    assert.ok(text.includes(EXCEPTION.colour), `the exception is in use: ${EXCEPTION.colour} in ${EXCEPTION.file}`);
    text = text.replaceAll(EXCEPTION.colour, '');
  }
  for (const [what, pattern] of BANNED) {
    for (const found of text.match(pattern) ?? []) offenders.push(`${file}: ${what}: ${found}`);
  }
}
assert.deepEqual(offenders, []);

console.log(`✓ nothing of the old look is left in ${files.length} files: no old variable, no palette class, no hex colour but the black behind the player`);
