/**
 * The Prism Studio design tokens, mirrored for the public tools (Nova, Crystal, Aurora).
 *
 * The values are admin's, verbatim from admin/ui/src/index.css (`:root` for light, `html.dark` for
 * dark). Where admin departs from its spec §4.1 to reach WCAG AA (`--fg-muted`, `--fg-subtle`,
 * `--accent-fg`, and the info and neutral tone text), these follow admin, not the spec.
 * tools/public-tokens/tokens.test.ts pins each one to admin's file and holds the text colours to
 * 4.5:1 on the surfaces the public pages lay them on.
 *
 * This module imports nothing: the root scripts that use it, among them the one that writes Aurora's
 * copy (`npm run tokens:aurora`), run without hono installed.
 */

type Theme = 'light' | 'dark';

/** One row per token, in `STUDIO_TOKEN_NAMES` order: name, light value, dark value. */
const TOKEN_ROWS: ReadonlyArray<readonly [name: string, light: string, dark: string]> = [
  ['--canvas', 'linear-gradient(135deg, #FFF0F5 0%, #F0F8FF 50%, #E6E6FA 100%)', '#0D0A17'],
  ['--blob-1', 'rgba(249,168,212,.55)', 'rgba(236,72,153,.28)'],
  ['--blob-2', 'rgba(147,197,253,.5)', 'rgba(59,130,246,.24)'],
  ['--blob-3', 'rgba(196,181,253,.35)', 'rgba(139,92,246,.18)'],
  ['--glass-header', 'rgba(255,255,255,.42)', 'rgba(13,10,23,.45)'],
  ['--glass-card', 'rgba(255,255,255,.62)', 'rgba(28,23,48,.58)'],
  ['--glass-pop', 'rgba(255,255,255,.9)', 'rgba(36,30,60,.9)'],
  ['--thead-bg', 'rgba(255,255,255,.97)', 'rgba(36,30,60,.97)'],
  ['--glass-edge', 'rgba(255,255,255,.8)', 'rgba(255,255,255,.08)'],
  ['--field', 'rgba(255,255,255,.72)', 'rgba(255,255,255,.05)'],
  ['--field-line', 'rgba(203,213,225,.7)', 'rgba(255,255,255,.12)'],
  ['--line-soft', 'rgba(148,163,184,.16)', 'rgba(255,255,255,.055)'],
  ['--track', 'rgba(148,163,184,.16)', 'rgba(255,255,255,.08)'],
  ['--fg', '#1E293B', '#F1F5F9'],
  ['--fg-muted', '#475569', '#C2BFD3'],
  ['--fg-subtle', '#56657B', '#A7A4BA'],
  ['--accent-gradient', 'linear-gradient(135deg, #F472B6, #60A5FA)', 'linear-gradient(135deg, #F472B6, #60A5FA)'],
  ['--accent-fg', '#BD2066', '#F9A8D4'],
  ['--selected-bg', 'rgba(252,231,243,.85)', 'rgba(244,114,182,.12)'],
  ['--row-hover', 'rgba(148,163,184,.15)', 'rgba(255,255,255,.05)'],
  ['--shadow-card', '0 10px 36px -14px rgba(99,102,241,.25)', '0 14px 36px -16px rgba(0,0,0,.8)'],
  ['--shadow-pop', '0 20px 50px -18px rgba(30,27,46,.45)', '0 20px 50px -18px rgba(0,0,0,.6)'],
  [
    '--shadow-primary',
    '0 4px 14px rgba(244,114,182,.35)',
    '0 0 0 1px rgba(255,255,255,.08), 0 6px 22px rgba(236,72,153,.45)',
  ],
  ['--focus-ring', '0 0 0 3px rgba(236,72,153,.3)', '0 0 0 3px rgba(244,114,182,.4)'],
  ['--scrim', 'rgba(30,27,46,.28)', 'rgba(0,0,0,.5)'],
  ['--tone-ok-bg', '#D1FAE5', 'rgba(16,185,129,.14)'],
  ['--tone-ok-fg', '#047857', '#6EE7B7'],
  ['--tone-ok-line', '#A7F3D0', 'rgba(16,185,129,.3)'],
  ['--tone-warn-bg', '#FEF3C7', 'rgba(245,158,11,.14)'],
  ['--tone-warn-fg', '#B45309', '#FBBF24'],
  ['--tone-warn-line', '#FDE68A', 'rgba(245,158,11,.3)'],
  ['--tone-danger-bg', '#FEE2E2', 'rgba(239,68,68,.14)'],
  ['--tone-danger-fg', '#B91C1C', '#FCA5A5'],
  ['--tone-danger-line', '#FECACA', 'rgba(239,68,68,.3)'],
  ['--tone-info-bg', '#DBEAFE', 'rgba(96,165,250,.15)'],
  ['--tone-info-fg', '#195BEA', '#93C5FD'],
  ['--tone-info-line', '#BFDBFE', 'rgba(96,165,250,.3)'],
  ['--tone-neutral-bg', '#F1F5F9', 'rgba(255,255,255,.06)'],
  ['--tone-neutral-fg', '#606F85', '#A7A4BA'],
  ['--tone-neutral-line', '#E2E8F0', 'rgba(255,255,255,.1)'],
  ['--tone-violet-bg', '#F5F3FF', 'rgba(139,92,246,.14)'],
  ['--tone-violet-fg', '#6D28D9', '#C4B5FD'],
  ['--tone-violet-line', '#DDD6FE', 'rgba(139,92,246,.3)'],
  ['--tone-teal-bg', '#CCFBF1', 'rgba(20,184,166,.14)'],
  ['--tone-teal-fg', '#0F766E', '#5EEAD4'],
  ['--tone-teal-line', '#99F6E4', 'rgba(20,184,166,.3)'],
  ['--avatar-1', 'linear-gradient(135deg, #F9A8D4, #93C5FD)', 'linear-gradient(135deg, #F9A8D4, #93C5FD)'],
  ['--avatar-2', 'linear-gradient(135deg, #FDBA74, #F472B6)', 'linear-gradient(135deg, #FDBA74, #F472B6)'],
  ['--avatar-3', 'linear-gradient(135deg, #93C5FD, #A78BFA)', 'linear-gradient(135deg, #93C5FD, #A78BFA)'],
  ['--avatar-4', 'linear-gradient(135deg, #6EE7B7, #60A5FA)', 'linear-gradient(135deg, #6EE7B7, #60A5FA)'],
  ['--avatar-5', 'linear-gradient(135deg, #C4B5FD, #F9A8D4)', 'linear-gradient(135deg, #C4B5FD, #F9A8D4)'],
];

/** Every token name, in the order `studioTokenCss()` writes them. */
export const STUDIO_TOKEN_NAMES: readonly string[] = TOKEN_ROWS.map(([name]) => name);

/** Every token's value, in both themes. */
export const STUDIO_TOKENS: Readonly<Record<Theme, Readonly<Record<string, string>>>> = {
  light: Object.fromEntries(TOKEN_ROWS.map(([name, light]) => [name, light])),
  dark: Object.fromEntries(TOKEN_ROWS.map(([name, , dark]) => [name, dark])),
};

/** `:root{…}` with the light values, then `html.dark{color-scheme:dark;…}` with the dark ones. */
export function studioTokenCss(): string {
  const declarations = (theme: Theme): string =>
    STUDIO_TOKEN_NAMES.map((name) => `${name}:${STUDIO_TOKENS[theme][name]};`).join('');
  return `:root{${declarations('light')}}html.dark{color-scheme:dark;${declarations('dark')}}`;
}
