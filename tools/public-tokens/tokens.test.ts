import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STUDIO_TOKEN_NAMES, STUDIO_TOKENS, studioTokenCss } from '../shared/web/studio-tokens';

/**
 * The public tools mirror admin's Prism Studio tokens (tools/shared/web/studio-tokens.ts). Admin's
 * stylesheet is the source and this test is the pin: every mirrored value must equal the one in
 * admin/ui/src/index.css, and the text colours must reach WCAG AA (4.5:1) on the surfaces the public
 * pages lay them on, in both themes, as admin's own admin/ui/tests/design-tokens.test.ts holds admin to.
 */

type Theme = 'light' | 'dark';
const THEMES: readonly Theme[] = ['light', 'dark'];

const adminCss = readFileSync(new URL('../../admin/ui/src/index.css', import.meta.url), 'utf8');

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * The declarations of admin's `:root {…}` (light) or `html.dark {…}` (dark) rules, name → value. The
 * `^` takes the rules at the top level of the file: the `@supports not (backdrop-filter)` fallback
 * nests copies of both (indented) with the glass raised to near-opaque, and `html.dark body {…}` is a
 * rule of its own.
 */
function adminBlock(theme: Theme): Map<string, string> {
  const selector = theme === 'light' ? ':root' : 'html\\.dark';
  const css = adminCss.replace(/\/\*[\s\S]*?\*\//g, '');
  const declarations = new Map<string, string>();
  for (const block of css.matchAll(new RegExp(`^${selector}\\s*\\{([^}]*)\\}`, 'gm'))) {
    for (const [, name, value] of block[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      declarations.set(name, value);
    }
  }
  return declarations;
}

// --- Colour maths, copied from admin/ui/tests/design-tokens.test.ts ---

type Rgb = { r: number; g: number; b: number };
type Rgba = Rgb & { a: number };

/** A colour some text sits on, and where, as a failing check names it. */
type Surface = { colour: Rgb; label: string };

/** A `#RRGGBB` or `rgba(r,g,b,a)` token value. */
function parseColour(value: string): Rgba {
  const hex = /^#([0-9a-f]{6})$/i.exec(value)?.[1];
  if (hex !== undefined) {
    const n = Number.parseInt(hex, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  const rgba = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(value.replace(/\s+/g, ''));
  assert.ok(rgba !== null, `a colour token holds a #RRGGBB or rgba() value (found ${value})`);
  return { r: Number(rgba[1]), g: Number(rgba[2]), b: Number(rgba[3]), a: Number(rgba[4]) };
}

/** `top` painted over the opaque `bottom`: the per-channel sRGB blend the browser composites. */
function over(top: Rgba, bottom: Rgb): Rgb {
  const blend = (upper: number, lower: number) => top.a * upper + (1 - top.a) * lower;
  return { r: blend(top.r, bottom.r), g: blend(top.g, bottom.g), b: blend(top.b, bottom.b) };
}

/** WCAG 2 relative luminance. */
function luminance({ r, g, b }: Rgb): number {
  const linear = (channel: number) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG 2 contrast ratio between two opaque colours, 1 to 21. */
function contrastRatio(a: Rgb, b: Rgb): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

/** The colours of a `--canvas` value: a solid colour, or a gradient's stops and every 5% between them. */
function canvasColours(value: string): Rgb[] {
  const stops = (value.match(/#[0-9a-f]{6}/gi) ?? []).map(parseColour);
  assert.ok(stops.length > 0, `--canvas holds at least one #RRGGBB colour (found ${value})`);
  return stops.flatMap((stop, index) => {
    const next = stops[index + 1];
    if (next === undefined) return [stop];
    return [stop, ...Array.from({ length: 19 }, (_, step) => over({ ...next, a: (step + 1) / 20 }, stop))];
  });
}

// --- What text is laid on ---

/** WCAG AA for normal-size text. */
const MIN_RATIO = 4.5;

const TEXT = ['--fg', '--fg-muted', '--fg-subtle', '--accent-fg'] as const;

/** Only these two sit on the bare canvas: `--fg-subtle` and `--accent-fg` are for glass and fields. */
const BARE_CANVAS_TEXT = ['--fg', '--fg-muted'] as const;

/**
 * The stacks of surface tokens the text above is laid on, each over the canvas (see `backdrops`).
 * Layers are bottom first, joined with `+`: `glass-card+field` is a field on a card.
 */
const TEXT_STACKS = [
  'field',
  'glass-header',
  'glass-card',
  'glass-pop',
  'glass-header+field',
  'glass-card+field',
  'glass-pop+field',
  'glass-header+selected-bg',
  'glass-card+selected-bg',
  'glass-pop+selected-bg',
  'glass-card+row-hover',
  'glass-card+thead-bg',
  'glass-pop+tone-neutral-bg', // the picker's active option
  'scrim+glass-pop', // the sheet and dialogs
  'glass-card+scrim+glass-pop+field', // a field in a dialog over a card
] as const;

/** Pills and Notes: each tone's text on its own background, in a card and in a popover. */
const TONES = ['ok', 'warn', 'danger', 'info', 'neutral', 'violet', 'teal'] as const;

// --- Tests ---

function testEveryTokenMatchesAdmin(): void {
  for (const theme of THEMES) {
    const mirrored = STUDIO_TOKENS[theme];
    const admin = adminBlock(theme);
    assert.deepEqual(Object.keys(mirrored), [...STUDIO_TOKEN_NAMES], `${theme} holds every name, once, in order`);
    for (const name of STUDIO_TOKEN_NAMES) {
      const original = admin.get(name);
      assert.ok(original !== undefined, `admin's ${theme} block declares ${name}`);
      assert.equal(collapse(mirrored[name]), collapse(original), `${theme} ${name}`);
    }
  }
  console.log(`✓ all ${STUDIO_TOKEN_NAMES.length} tokens equal admin's, in both themes`);
}

function testCssCarriesBothThemes(): void {
  const css = studioTokenCss();
  assert.ok(css.startsWith(':root{'));
  assert.ok(css.includes('html.dark{color-scheme:dark;'));
  for (const name of ['--fg', '--tone-ok-fg']) {
    assert.ok(css.includes(`${name}:${STUDIO_TOKENS.dark[name]};`));
  }

  // Each block holds every token once, in STUDIO_TOKEN_NAMES order, with its theme's value.
  const darkAt = css.indexOf('html.dark{');
  const blocks: Record<Theme, string> = { light: css.slice(0, darkAt), dark: css.slice(darkAt) };
  for (const theme of THEMES) {
    const emitted = Array.from(blocks[theme].matchAll(/(--[\w-]+):([^;]+);/g), ([, name, value]) => [name, value]);
    assert.deepEqual(
      emitted,
      STUDIO_TOKEN_NAMES.map((name) => [name, STUDIO_TOKENS[theme][name]]),
      `the ${theme} block of studioTokenCss() is every token, in order`,
    );
  }
  console.log('✓ studioTokenCss() is :root{…} then html.dark{color-scheme:dark;…}, every token in order');
}

function testTextContrast(): void {
  const failures: string[] = [];
  let pairs = 0;

  for (const theme of THEMES) {
    const tokens = STUDIO_TOKENS[theme];
    const colour = (name: string): Rgba => {
      assert.ok(tokens[name] !== undefined, `${theme} defines ${name}`);
      return parseColour(tokens[name]);
    };

    // Every canvas colour alone and under each blob at full strength, wherever the blob sits.
    const canvas = canvasColours(tokens['--canvas']);
    const backdrops: Surface[] = [
      ...canvas.map((base) => ({ colour: base, label: 'the bare canvas' })),
      ...canvas.flatMap((base) =>
        ['--blob-1', '--blob-2', '--blob-3'].map((blob) => ({
          colour: over(colour(blob), base),
          label: `the canvas under ${blob}`,
        })),
      ),
    ];
    // The stack's layers painted, bottom first, over each backdrop.
    const lay = (stack: string): Surface[] =>
      backdrops.map(({ colour: base, label }) => ({
        colour: stack.split('+').reduce((below, layer) => over(colour(`--${layer}`), below), base),
        label,
      }));

    const check = (textName: string, stack: string, among: Surface[]): void => {
      const text = colour(textName);
      assert.equal(text.a, 1, `${theme} ${textName} is an opaque colour`);
      const worst = among.reduce(
        (lowest, surface) => {
          const ratio = contrastRatio(text, surface.colour);
          return ratio < lowest.ratio ? { ratio, label: surface.label } : lowest;
        },
        { ratio: Infinity, label: 'no surface' },
      );
      pairs += 1;
      if (worst.ratio < MIN_RATIO) {
        failures.push(
          `${theme} ${textName} ${tokens[textName]} on ${stack} (over ${worst.label}): ${worst.ratio.toFixed(2)}:1`,
        );
      }
    };

    for (const textName of BARE_CANVAS_TEXT) check(textName, 'the bare canvas', backdrops);
    for (const stack of TEXT_STACKS) {
      const among = lay(stack);
      for (const textName of TEXT) check(textName, stack, among);
    }
    for (const tone of TONES) {
      for (const surface of ['glass-card', 'glass-pop']) {
        const stack = `${surface}+tone-${tone}-bg`;
        check(`--tone-${tone}-fg`, stack, lay(stack));
      }
    }
  }

  assert.equal(failures.length, 0, `${failures.length} text colours miss ${MIN_RATIO}:1:\n${failures.join('\n')}`);
  console.log(`✓ ${pairs} text-on-surface pairs reach ${MIN_RATIO}:1, in both themes`);
}

testEveryTokenMatchesAdmin();
testCssCarriesBothThemes();
testTextContrast();
console.log('tokens.test: all passed');
