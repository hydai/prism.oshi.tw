import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Registry, StreamerTheme } from './types';
import { deriveDarkTheme, deriveThemeExtras, themeToCSS } from './theme-utils';

// data/registry.json, read relative to this file
const registry = JSON.parse(
  readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../data/registry.json'), 'utf8'),
) as Registry;

const MIZUKI: StreamerTheme = { accentPrimary: '#EC4899', accentPrimaryDark: '#DB2777', accentPrimaryLight: '#F472B6', accentSecondary: '#3B82F6', accentSecondaryLight: '#60A5FA', bgPageStart: '#FFF0F5', bgPageMid: '#F0F8FF', bgPageEnd: '#E6E6FA', bgAccentPrimary: '#FDF2F8', bgAccentPrimaryMuted: '#FCE7F3', borderAccentPrimary: '#FBCFE8', borderAccentSecondary: '#BFDBFE' };
const GABU: StreamerTheme = { accentPrimary: '#4A6999', accentPrimaryDark: '#3B598A', accentPrimaryLight: '#6B8AB8', accentSecondary: '#E5C558', accentSecondaryLight: '#F0D87C', bgPageStart: '#F5F6F8', bgPageMid: '#EEF1F7', bgPageEnd: '#E8ECF5', bgAccentPrimary: '#EDF1F7', bgAccentPrimaryMuted: '#DDE4F0', borderAccentPrimary: '#C5D0E3', borderAccentSecondary: '#F0D87C' };
// cesium's theme from the preview: the largest derived-colour gap to the preview (spec §5.5, 0.021 on secondarySoft)
const CESIUM: StreamerTheme = { accentPrimary: '#907DEB', accentPrimaryDark: '#7E68D8', accentPrimaryLight: '#A597F4', accentSecondary: '#009AA0', accentSecondaryLight: '#35B7BD', bgPageStart: '#F4F3FD', bgPageMid: '#F0F9F9', bgPageEnd: '#DDEAF5', bgAccentPrimary: '#F5F5FD', bgAccentPrimaryMuted: '#EDECFC', borderAccentPrimary: '#DCDAFA', borderAccentSecondary: '#B8E1E3' };

test("mizuki's theme derives exactly today's globals", () =>
  assert.deepEqual(deriveThemeExtras(MIZUKI), { secondaryTint: '#EFF6FF', secondaryTintMuted: '#DBEAFE', primarySoft: '#F9A8D4', secondarySoft: '#93C5FD' }));
test("gabu's theme derives its own tints", () =>
  assert.deepEqual(deriveThemeExtras(GABU), { secondaryTint: '#F8F5EE', secondaryTintMuted: '#EEE8D8', primarySoft: '#B0C8E1', secondarySoft: '#D5BE8F' }));
test("cesium's theme derives the measured tints", () =>
  assert.deepEqual(deriveThemeExtras(CESIUM), { secondaryTint: '#EFF7F7', secondaryTintMuted: '#DCECEC', primarySoft: '#BBBFFA', secondarySoft: '#99CCC9' }));
test('every registry theme, lower-case hex and grey accents give four #RRGGBB', () => {
  const lower = Object.fromEntries(Object.entries(MIZUKI).map(([k, v]) => [k, v.toLowerCase()])) as StreamerTheme;
  assert.deepEqual(deriveThemeExtras(lower), deriveThemeExtras(MIZUKI));
  assert.deepEqual(deriveThemeExtras({ ...MIZUKI, accentPrimary: '#808080', accentSecondary: '#808080' }),
    { secondaryTint: '#F5F5F5', secondaryTintMuted: '#E8E8E8', primarySoft: '#C5C5C5', secondarySoft: '#C0C0C0' });
  for (const { theme } of registry.streamers) for (const hex of Object.values(deriveThemeExtras(theme))) assert.match(hex, /^#[0-9A-F]{6}$/);
});
test('light mode sets the four tints', () => {
  const light = themeToCSS(GABU);
  assert.equal(light['--bg-accent-blue'], '#F8F5EE');
  assert.equal(light['--bg-accent-blue-muted'], '#EEE8D8');
  assert.equal(light['--accent-pink-soft'], '#B0C8E1');
  assert.equal(light['--accent-blue-soft'], '#D5BE8F');
});
test('dark mode: secondary light at 10% and 15%, soft colours as in light', () => {
  const dark = deriveDarkTheme(MIZUKI);
  assert.equal(dark['--bg-accent-blue'], 'rgba(96, 165, 250, 0.1)');
  assert.equal(dark['--bg-accent-blue-muted'], 'rgba(96, 165, 250, 0.15)');
  assert.equal(dark['--accent-pink-soft'], '#F9A8D4');
  assert.equal(dark['--accent-blue-soft'], '#93C5FD');
});
test("dark mode: gabu's own secondary light and soft colours, not mizuki's", () => {
  const dark = deriveDarkTheme(GABU);
  assert.equal(dark['--bg-accent-blue'], 'rgba(240, 216, 124, 0.1)');
  assert.equal(dark['--bg-accent-blue-muted'], 'rgba(240, 216, 124, 0.15)');
  assert.equal(dark['--accent-pink-soft'], '#B0C8E1');
  assert.equal(dark['--accent-blue-soft'], '#D5BE8F');
});
test('light and dark set the same 16 vars', () => {
  for (const theme of [MIZUKI, GABU]) {
    const light = Object.keys(themeToCSS(theme)).sort();
    assert.equal(light.length, 16);
    assert.deepEqual(Object.keys(deriveDarkTheme(theme)).sort(), light);
  }
});
