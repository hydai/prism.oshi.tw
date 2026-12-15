import { hexOf, oklchOfHex, type Oklch } from './palette';
import { StreamerTheme } from './types';

/**
 * Parse a hex color (#RRGGBB or #RGB) into [r, g, b].
 */
function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const full = h.length === 3
    ? h.split('').map(c => c + c).join('')
    : h;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

/**
 * Convert a hex color to rgba() with given alpha.
 */
export function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Brighten a hex color by a factor (0–1). Clamps at 255.
 */
export function lightenHex(hex: string, amount = 0.15): string {
  const [r, g, b] = hexToRgb(hex);
  const lighten = (v: number) => Math.min(255, Math.round(v + (255 - v) * amount));
  const toHex = (v: number) => v.toString(16).padStart(2, '0');
  return `#${toHex(lighten(r))}${toHex(lighten(g))}${toHex(lighten(b))}`;
}

/** The four colours a theme derives from its own accents instead of storing. */
export interface ThemeExtras {
  /** `--bg-accent-blue`: the light background tint of the secondary accent. */
  secondaryTint: string;
  /** `--bg-accent-blue-muted`: the same tint, one step stronger. */
  secondaryTintMuted: string;
  /** `--accent-pink-soft`: the soft primary colour, for glows and hovers. */
  primarySoft: string;
  /** `--accent-blue-soft`: the soft secondary colour, for glows. */
  secondarySoft: string;
}

// The four colours that were global, which are mizuki's result, and the default accents every theme's accents are compared with:
// #EC4899 for the primary family and #3B82F6 for the secondary. Read once, here, not on every render.
const SECONDARY_TINT = oklchOfHex('#EFF6FF');
const SECONDARY_TINT_MUTED = oklchOfHex('#DBEAFE');
const PRIMARY_SOFT = oklchOfHex('#F9A8D4');
const SECONDARY_SOFT = oklchOfHex('#93C5FD');
const PRIMARY_ANCHOR = oklchOfHex('#EC4899');
const SECONDARY_ANCHOR = oklchOfHex('#3B82F6');

/**
 * `g` turned the way the theme's accent `r` is turned from the default accent `a`: by the hue difference between them, with the
 * chroma scaled by `r`'s share of `a`'s (never raised). `hexOf` takes any angle, so the hue is not wrapped.
 */
function turned(g: Oklch, a: Oklch, r: Oklch): string {
  return hexOf({ L: g.L, C: g.C * Math.min(1, r.C / a.C), h: g.h + r.h - a.h });
}

/**
 * Derive the four colours that used to be global from the theme's own accents: each global is turned the way the theme's
 * primary or secondary accent is turned from the default one. Mizuki's accents are the default accents, so her theme derives
 * exactly the old globals. Any #RRGGBB, in either case, gives four upper-case #RRGGBB; a grey accent has no chroma to turn, so
 * its colours come out grey.
 */
export function deriveThemeExtras(theme: StreamerTheme): ThemeExtras {
  const primary = oklchOfHex(theme.accentPrimary);
  const secondary = oklchOfHex(theme.accentSecondary);
  return {
    secondaryTint: turned(SECONDARY_TINT, SECONDARY_ANCHOR, secondary),
    secondaryTintMuted: turned(SECONDARY_TINT_MUTED, SECONDARY_ANCHOR, secondary),
    primarySoft: turned(PRIMARY_SOFT, PRIMARY_ANCHOR, primary),
    secondarySoft: turned(SECONDARY_SOFT, SECONDARY_ANCHOR, secondary),
  };
}

/**
 * Convert a light-mode StreamerTheme into the CSS variables it sets: its twelve colours as they are, plus the four derived ones.
 */
export function themeToCSS(theme: StreamerTheme): Record<string, string> {
  const extras = deriveThemeExtras(theme);
  return {
    '--accent-pink': theme.accentPrimary,
    '--accent-pink-dark': theme.accentPrimaryDark,
    '--accent-pink-light': theme.accentPrimaryLight,
    '--accent-blue': theme.accentSecondary,
    '--accent-blue-light': theme.accentSecondaryLight,
    '--bg-page-start': theme.bgPageStart,
    '--bg-page-mid': theme.bgPageMid,
    '--bg-page-end': theme.bgPageEnd,
    '--bg-accent-pink': theme.bgAccentPrimary,
    '--bg-accent-pink-muted': theme.bgAccentPrimaryMuted,
    '--border-accent-pink': theme.borderAccentPrimary,
    '--border-accent-blue': theme.borderAccentSecondary,
    '--bg-accent-blue': extras.secondaryTint,
    '--bg-accent-blue-muted': extras.secondaryTintMuted,
    '--accent-pink-soft': extras.primarySoft,
    '--accent-blue-soft': extras.secondarySoft,
  };
}

/**
 * Convert a light-mode StreamerTheme into CSS variable overrides for dark mode.
 *
 * Strategy:
 * - Accent colors: use the light variant as primary (brighter pops on dark)
 * - Page backgrounds: universal dark gradient
 * - Accent backgrounds: accent color with low alpha
 * - Accent borders: accent color with medium alpha
 * - Soft accents: the same derived colors as in light mode
 *
 * Sets the same 16 variables as themeToCSS(), so no default from globals.css shows through on a themed page.
 */
export function deriveDarkTheme(theme: StreamerTheme): Record<string, string> {
  const extras = deriveThemeExtras(theme);
  return {
    '--accent-pink': theme.accentPrimaryLight,
    '--accent-pink-dark': theme.accentPrimary,
    '--accent-pink-light': lightenHex(theme.accentPrimaryLight),
    '--accent-blue': theme.accentSecondaryLight,
    '--accent-blue-light': lightenHex(theme.accentSecondaryLight),
    '--accent-pink-soft': extras.primarySoft,
    '--accent-blue-soft': extras.secondarySoft,

    '--bg-page-start': '#0F0A1A',
    '--bg-page-mid': '#0D1117',
    '--bg-page-end': '#0A0E1A',

    '--bg-accent-pink': hexToRgba(theme.accentPrimaryLight, 0.10),
    '--bg-accent-pink-muted': hexToRgba(theme.accentPrimaryLight, 0.15),
    '--bg-accent-blue': hexToRgba(theme.accentSecondaryLight, 0.10),
    '--bg-accent-blue-muted': hexToRgba(theme.accentSecondaryLight, 0.15),

    '--border-accent-pink': hexToRgba(theme.accentPrimaryLight, 0.25),
    '--border-accent-blue': hexToRgba(theme.accentSecondaryLight, 0.25),
  };
}
