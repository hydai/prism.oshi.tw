import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { STUDIO_CSS } from '../shared/web/studio-css';
import { STUDIO_TOKEN_NAMES, STUDIO_TOKENS, studioTokenCss } from '../shared/web/studio-tokens';

/**
 * The public tools mirror admin's Prism Studio tokens (tools/shared/web/studio-tokens.ts). Admin's
 * stylesheet is the source and this test is the pin: every mirrored value must equal the one in
 * admin/ui/src/index.css, and the text colours must reach WCAG AA (4.5:1) on the surfaces the public
 * pages lay them on, in both themes, as admin's own admin/ui/tests/design-tokens.test.ts holds admin to.
 * Aurora takes its styles as files: the two that `npm run tokens:aurora` writes must be current.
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

/**
 * The stacks the shell's stylesheet (tools/shared/web/studio-css.ts) lays text on beyond those above.
 * Its glass (the top bar, cards, the 選單 sheet) falls back to a solid fill below 640 px, under
 * reduced transparency and where backdrop-filter is missing: a card to --glass-pop, so each card
 * stack has a glass-pop twin; the top bar and the sheet, which float over text, to --glass-pop
 * twice, as a toast and the phone's bottom bar always are. The top bar is --glass-card, like a
 * card, and scrolls over the cards.
 */
const SHELL_STACKS = [
  // The card stacks above, on a solid card or bar.
  'glass-pop+row-hover', // a hovered link or ghost button, a Segmented track
  'glass-pop+thead-bg',
  // The pressed option of a Segmented: --glass-pop on the --row-hover track.
  'glass-card+row-hover+glass-pop',
  'glass-pop+row-hover+glass-pop',
  // A popover (the sheet, a toast, the in-page confirm, the phone's bottom bar) or a .btn, over a
  // card; a doubled popover; a .btn in the confirm.
  'glass-card+glass-pop',
  'glass-pop+glass-pop',
  'glass-card+glass-pop+glass-pop',
  // In the sheet over a card, or a doubled sheet or bar: the current link, a hovered link, the
  // theme control, 前往 Prism.
  'glass-card+glass-pop+selected-bg',
  'glass-pop+glass-pop+selected-bg',
  'glass-card+glass-pop+row-hover',
  'glass-pop+glass-pop+row-hover',
  'glass-card+glass-pop+row-hover+glass-pop',
  'glass-pop+glass-pop+row-hover+glass-pop',
  'glass-card+glass-pop+field',
  'glass-pop+glass-pop+field',
  // The top bar over a card: its links, the current one, a hovered one, the theme control, 前往 Prism.
  'glass-card+glass-card',
  'glass-card+glass-card+selected-bg',
  'glass-card+glass-card+row-hover',
  'glass-card+glass-card+row-hover+glass-pop',
  'glass-card+glass-card+field',
] as const;

/**
 * The top bar while the 選單 sheet is open. The sheet's scrim is its own shadow, which dims what
 * lies around the sheet, the page under the bar included, while the bar sits above it. The sheet
 * opens only below 860 px, where the bar keeps the wordmark and the 選單 button alone, both --fg
 * (the button --selected-bg while open), so --fg is the one text checked on these.
 */
const TOPBAR_OVER_SCRIM_STACKS = [
  'scrim+glass-card',
  'scrim+glass-card+selected-bg',
  'glass-card+scrim+glass-card',
  'glass-card+scrim+glass-card+selected-bg',
  // Below 640 px the bar is --glass-pop twice.
  'scrim+glass-pop+glass-pop',
  'scrim+glass-pop+glass-pop+selected-bg',
  'glass-card+scrim+glass-pop+glass-pop',
  'glass-card+scrim+glass-pop+glass-pop+selected-bg',
] as const;

/**
 * The VTuber picker's popup on the VOD form (tools/nova/src/picker-markup.ts) is --glass-pop twice, over a
 * card (glass, or solid) or, past the card's end, over the canvas. Its text lies on the popup, on a row that
 * is hovered, chosen or active, and in the search field. The stacks of it that are not above.
 */
const PICKER_STACKS = [
  'glass-pop+glass-pop+glass-pop',
  'glass-card+glass-pop+glass-pop+field',
  'glass-pop+glass-pop+glass-pop+field',
  'glass-card+glass-pop+glass-pop+row-hover',
  'glass-pop+glass-pop+glass-pop+row-hover',
  'glass-card+glass-pop+glass-pop+selected-bg',
  'glass-pop+glass-pop+glass-pop+selected-bg',
  'glass-pop+glass-pop+tone-neutral-bg',
  'glass-card+glass-pop+glass-pop+tone-neutral-bg',
  'glass-pop+glass-pop+glass-pop+tone-neutral-bg',
] as const;

/**
 * The VOD form's songs table (tools/nova/src/vod-page.ts) is a --field box on a card, and a row that needs a look
 * is tinted. On the tint lie the row's number, in the tint's own text colour, its other text and its pills.
 */
const SONG_ROW_TINTS = ['warn', 'danger'] as const;
const SONG_ROW_TEXT = ['--fg', '--fg-muted'] as const;

/** The Notes of the VOD form that can hold a question, a popover of its own on the Note's tint. */
const ASKING_NOTE_TONES = ['info', 'warn', 'neutral'] as const;

/**
 * Aurora's stamp console (tools/aurora/src/components/AuroraStampConsole.tsx) has three slots on a card: --field, and
 * --selected-bg for the one that comes next. Their labels, times and buttons lie on stacks that are above. On top of a
 * slot come a key cap (--field) and a hovered button of the player (--row-hover), both with --fg.
 */
const CONSOLE_SLOTS = ['field', 'selected-bg'] as const;
const ON_CONSOLE_SLOT = ['field', 'row-hover'] as const;

/**
 * Aurora's song card (tools/aurora/src/components/SongCard.tsx and SongListEditor.tsx). Its list is a --field box on the
 * card, with the times in the colours of their tones, a hovered number or name on --row-hover, and the selected row on
 * --selected-bg. --tone-warn-fg is too faint on both of these: a hovered time is underlined, not tinted, and the times
 * of the selected row lie on --glass-pop, as its fields do. A hovered 刪除 stays red.
 */
const SONG_LIST_STACKS = [
  ['field', ['--tone-ok-fg', '--tone-warn-fg']],
  ['field+row-hover', ['--fg', '--fg-muted', '--fg-subtle']],
  ['field+selected-bg', ['--fg', '--fg-muted', '--accent-fg']],
  ['field+selected-bg+glass-pop', ['--fg', '--fg-muted', '--fg-subtle', '--tone-ok-fg', '--tone-warn-fg']],
  ['row-hover', ['--tone-danger-fg']],
] as const;

/**
 * Aurora's dialogs (tools/aurora/src/components/AuroraDialog.tsx): a box of --glass-pop twice on the --scrim, over a card
 * (glass, or solid below 640 px) or over the canvas. On the box lie its text and the icon's tile (--selected-bg, or the
 * ok tone for a receipt), its fields, the preview's table and the box of a receipt's ID (--field) with its 複製 (a .btn,
 * --glass-pop), the Segmented track (--row-hover) with its pressed option (--glass-pop), a hovered × or ghost button
 * (--row-hover) and notes: of a refused copy or an unchanged list (warn), of a refused submission (danger) and of what a
 * receipt keeps (info).
 */
const DIALOG_STACKS = [
  [[], ['--fg', '--fg-muted', '--fg-subtle', '--accent-fg']],
  [['field'], ['--fg', '--fg-muted', '--fg-subtle', '--tone-ok-fg', '--tone-warn-fg']],
  [['selected-bg'], ['--accent-fg']],
  [['row-hover'], ['--fg', '--fg-muted']],
  [['row-hover', 'glass-pop'], ['--fg']],
  [['field', 'glass-pop'], ['--fg']],
  [['tone-warn-bg'], ['--tone-warn-fg']],
  [['tone-danger-bg'], ['--tone-danger-fg']],
  [['tone-info-bg'], ['--tone-info-fg']],
  [['tone-ok-bg'], ['--tone-ok-fg']],
] as const;

/*
 * Not checked: white text on --accent-gradient (the primary button's label, studio-css.ts's
 * .btn-primary), exempt by design decision, as admin's design-tokens test leaves it out. WCAG 2
 * rates it 2.54–2.83:1 and is known to underrate light text on saturated mid-tones like these; on
 * screen white reads better there than dark ink, and APCA agrees (|Lc| 54.7–59.6 across the gradient).
 */

/**
 * Tone text laid on a glass surface without its own background: a field error, a stopped step, what
 * 加入 answers on the status page.
 */
const BARE_TONE_TEXT = [
  ['--tone-danger-fg', 'glass-card'],
  ['--tone-danger-fg', 'glass-pop'],
  ['--tone-ok-fg', 'glass-card'],
  ['--tone-ok-fg', 'glass-pop'],
] as const;

/** A ghost button on the bare canvas, hovered: --fg on --row-hover. */
const BARE_HOVER_STACK = 'row-hover';

/** Pills and Notes: each tone's text on its own background, in a card, in a popover and on the canvas. */
const TONES = ['ok', 'warn', 'danger', 'info', 'neutral', 'violet', 'teal'] as const;

/** What `npm run tokens:aurora` writes into tools/aurora/src, spelled out. */
const AURORA_STYLESHEETS: ReadonlyArray<readonly [file: string, css: string]> = [
  [
    'studio-tokens.css',
    `/* Generated by npm run tokens:aurora from tools/shared/web/studio-tokens.ts. Do not edit. */\n${studioTokenCss()}\n`,
  ],
  [
    'studio-ui.css',
    `/* Generated by npm run tokens:aurora from tools/shared/web/studio-css.ts. Do not edit. */\n${STUDIO_CSS.trimEnd()}\n`,
  ],
];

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

function testAuroraStylesheetIsFresh(): void {
  for (const [file, expected] of AURORA_STYLESHEETS) {
    const path = new URL(`../aurora/src/${file}`, import.meta.url);
    const written = existsSync(path) ? readFileSync(path, 'utf8') : '';
    assert.ok(written === expected, `tools/aurora/src/${file} is missing or stale: run npm run tokens:aurora`);
  }
  console.log("✓ Aurora's two stylesheets are the shell's tokens and component stylesheet, as written by tokens:aurora");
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
    for (const card of [[], ['glass-card'], ['glass-pop']]) {
      for (const [surface, texts] of DIALOG_STACKS) {
        const stack = [...card, 'scrim', 'glass-pop', 'glass-pop', ...surface].join('+');
        for (const textName of texts) check(textName, stack, lay(stack));
      }
    }
    for (const stack of [...TEXT_STACKS, ...SHELL_STACKS, ...PICKER_STACKS]) {
      const among = lay(stack);
      for (const textName of TEXT) check(textName, stack, among);
    }
    for (const stack of TOPBAR_OVER_SCRIM_STACKS) check('--fg', stack, lay(stack));
    check('--fg', BARE_HOVER_STACK, lay(BARE_HOVER_STACK));
    for (const [textName, stack] of BARE_TONE_TEXT) check(textName, stack, lay(stack));
    for (const tone of TONES) {
      // A Pill or a Note on a card, a popover or the canvas, and a .btn (its --glass-pop fill) in a Note.
      for (const base of ['glass-card+', 'glass-pop+', '']) {
        const stack = `${base}tone-${tone}-bg`;
        check(`--tone-${tone}-fg`, stack, lay(stack));
        check('--fg', `${stack}+glass-pop`, lay(`${stack}+glass-pop`));
      }
    }
    for (const card of ['glass-card', 'glass-pop']) {
      for (const tint of SONG_ROW_TINTS) {
        const row = `${card}+field+tone-${tint}-bg`;
        for (const textName of [...SONG_ROW_TEXT, `--tone-${tint}-fg`]) check(textName, row, lay(row));
        for (const pill of SONG_ROW_TINTS) check(`--tone-${pill}-fg`, `${row}+tone-${pill}-bg`, lay(`${row}+tone-${pill}-bg`));
      }
      for (const tone of ASKING_NOTE_TONES) {
        const question = `${card}+tone-${tone}-bg+glass-pop`;
        for (const textName of TEXT) check(textName, question, lay(question));
      }
      for (const slot of CONSOLE_SLOTS) {
        for (const top of ON_CONSOLE_SLOT) check('--fg', `${card}+${slot}+${top}`, lay(`${card}+${slot}+${top}`));
      }
      for (const [surface, texts] of SONG_LIST_STACKS) {
        for (const textName of texts) check(textName, `${card}+${surface}`, lay(`${card}+${surface}`));
      }
    }

    // The console's play button is --fg itself. Its icon is --glass-pop, which lets a little of the button through.
    const playButton = colour('--fg');
    const iconRatio = contrastRatio(over(colour('--glass-pop'), playButton), playButton);
    pairs += 1;
    if (iconRatio < MIN_RATIO) failures.push(`${theme} --glass-pop on --fg, the play button: ${iconRatio.toFixed(2)}:1`);

    // An avatar's initial keeps dark ink on the pastel avatar gradients in both themes: --fg in
    // light, and in dark the night canvas, a plain colour there (studio-css.ts's .avatar).
    const ink = theme === 'light' ? '--fg' : '--canvas';
    for (let n = 1; n <= 5; n += 1) {
      const gradient = canvasColours(tokens[`--avatar-${n}`]).map((stop) => ({ colour: stop, label: 'the gradient' }));
      check(ink, `avatar-${n}`, gradient);
    }
  }

  assert.equal(failures.length, 0, `${failures.length} text colours miss ${MIN_RATIO}:1:\n${failures.join('\n')}`);
  console.log(`✓ ${pairs} text-on-surface pairs reach ${MIN_RATIO}:1, in both themes`);
}

/** The shell's stylesheet reads only tokens, or custom properties it declares itself (the tone slots). */
function testEveryVarIsDefined(): void {
  const css = STUDIO_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
  const declared = new Set(Array.from(css.matchAll(/(?:^|[{;\s])(--[\w-]+)\s*:/g), ([, name]) => name));
  const known = new Set([...STUDIO_TOKEN_NAMES, ...declared]);
  const used = new Set(Array.from(css.matchAll(/var\(\s*(--[\w-]+)/g), ([, name]) => name));
  assert.ok(used.size > 0, 'STUDIO_CSS reads custom properties');
  const undefinedNames = [...used].filter((name) => !known.has(name));
  assert.deepEqual(undefinedNames, [], 'every var() in STUDIO_CSS names a token or a property STUDIO_CSS declares');
  console.log(`✓ the ${used.size} custom properties STUDIO_CSS reads are all defined`);
}

testEveryTokenMatchesAdmin();
testCssCarriesBothThemes();
testAuroraStylesheetIsFresh();
testTextContrast();
testEveryVarIsDefined();
console.log('tokens.test: all passed');
