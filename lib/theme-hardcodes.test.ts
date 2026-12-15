import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Spec D4: a page's colours come from its theme, never from Tailwind's palette.
// A palette class such as `text-pink-400` or `from-blue-500`, or the pink-400
// `rgba(244, 114, 182, …)` in an inline shadow, paints mizuki's colours on every
// streamer's page. Use a theme class (`text-accent-pink-light`) or a `color-mix(…)`
// of a theme var instead. Comments are scanned too; only `*.test.*` files are skipped.
const PALETTE_CLASS = /\b(?:text|bg|border|from|via|to|shadow|ring|outline|fill|stroke|decoration|caret|divide|placeholder)-(?:pink|blue|indigo|sky|rose|fuchsia|violet|purple)-\d{2,3}\b/g;
const PINK_400_RGBA = /rgba\(\s*244,\s*114,\s*182\b/g;

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else if (/\.tsx?$/.test(entry.name) && !/\.test\./.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

test('no Tailwind palette colour or pink-400 shadow is hard-coded under app/', () => {
  const files = walk(resolve(repoRoot, 'app')).sort();
  assert.ok(files.length > 50, `expected many files under app/, found ${files.length}`);

  const found: string[] = [];
  for (const file of files) {
    const src = readFileSync(file, 'utf8');
    const matches = [PALETTE_CLASS, PINK_400_RGBA].flatMap((pattern) => [...src.matchAll(pattern)]);
    for (const match of matches.sort((a, b) => a.index - b.index)) {
      const line = src.slice(0, match.index).split('\n').length;
      found.push(`  ${relative(repoRoot, file)}:${line} ${match[0]}`);
    }
  }

  assert.equal(
    found.length,
    0,
    `${found.length} hard-coded palette colour(s) under app/ (spec D4: use the theme's vars):\n${found.join('\n')}`,
  );
});
