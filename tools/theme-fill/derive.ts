/**
 * Pure derivation of a streamer's 12-colour theme from what one avatar gave (spec Appendix A). Sampling the avatar and writing
 * the theme belong to avatar.ts and fill.ts; nothing here reads or writes anything.
 *
 * The colour maths is lib/palette.ts's. The preview that judged the colours ran it in this exact order of floating-point
 * operations, so keep the arithmetic below as the spec writes it.
 */
import { hexOf, oklchOfHex, paletteFromSample, type AvatarSample } from '../../lib/palette.ts';
import type { StreamerTheme } from '../../lib/types.ts';
import { THEME_COLOR_KEYS } from '../sync-registry/sync.ts';

/** What the derivation reads from one avatar, as four plain values, so a test can pin it without sampling an image. */
export interface ThemeSeed {
  /** The avatar's main colour as the hex timeline stores it. Its hue is the primary family's. */
  mainHex: string;
  /** timeline's base colour. Its chroma, against pink's, scales every colour of the ladder. */
  baseHex: string;
  /** timeline's accent: the avatar's second colour, or main + 160° when there is none. */
  accentHex: string;
  /** The avatar has a second colour that counts: it found one and the sample is not lowChroma. */
  hasOwnSecond: boolean;
}

/** Where the secondary hue came from: the avatar's own second colour, or the hue a quarter turn from the main one. */
export type SecondSource = 'avatar' | 'neighbour';

export interface DerivedTheme {
  theme: StreamerTheme;
  /** The chroma scale the ladder used, from 0.5 to 1. */
  k: number;
  second: SecondSource;
}

/** The ladder follows the hue of the main colour (p), of the second colour (s), or of the point halfway between them (m). */
type Family = 'p' | 's' | 'm';

/**
 * Mizuki's colours as they were when the derivation was judged, by token, with the hue family each one follows (spec Appendix A,
 * its first 12 rows). They are a constant here, not read from mizuki's theme, so a later change to mizuki cannot move anyone
 * else's colours. The site derives the last four rows itself (lib/theme-utils.ts).
 */
const LADDER: Record<keyof StreamerTheme, readonly [today: string, family: Family]> = {
  accentPrimary: ['#EC4899', 'p'],
  accentPrimaryDark: ['#DB2777', 'p'],
  accentPrimaryLight: ['#F472B6', 'p'],
  accentSecondary: ['#3B82F6', 's'],
  accentSecondaryLight: ['#60A5FA', 's'],
  bgPageStart: ['#FFF0F5', 'p'],
  bgPageMid: ['#F0F8FF', 's'],
  bgPageEnd: ['#E6E6FA', 'm'],
  bgAccentPrimary: ['#FDF2F8', 'p'],
  bgAccentPrimaryMuted: ['#FCE7F3', 'p'],
  borderAccentPrimary: ['#FBCFE8', 'p'],
  borderAccentSecondary: ['#BFDBFE', 's'],
};

/** The pink whose chroma is the full one: a base colour as vivid as this keeps the ladder's chroma whole (k = 1). */
const PINK = '#EC4899';
/** The hue of violet: a second hue chosen from the neighbours of the main one leans this way. */
const VIOLET = 285;
/** The widest gap, in degrees, between the main hue and the avatar's second for the second to be used. */
const MAX_SECOND_GAP = 120;

const clamp = (value: number, lowest: number, highest: number): number => Math.min(Math.max(value, lowest), highest);
const hue = (hex: string): number => oklchOfHex(hex).h;
/** The signed way round from hue `a` to hue `b`, from −180 up to but not including 180. */
const shortDelta = (a: number, b: number): number => ((b - a + 540) % 360) - 180;

/** The four values the derivation needs from a sample (spec Appendix A, "Inputs from one avatar"). */
export function seedFromSample(sample: AvatarSample): ThemeSeed {
  const palette = paletteFromSample(sample);
  return {
    mainHex: sample.main ? hexOf(sample.main) : palette.base,
    baseHex: palette.base,
    accentHex: palette.accent,
    hasOwnSecond: sample.second !== null && sample.status !== 'lowChroma',
  };
}

/** The hue of the second colour (spec Appendix A, "Second hue (D2)"). */
function secondHue(seed: ThemeSeed, hMain: number): { hSecond: number; second: SecondSource } {
  const hAvatar = hue(seed.accentHex);
  if (seed.hasOwnSecond && Math.abs(shortDelta(hMain, hAvatar)) <= MAX_SECOND_GAP) {
    return { hSecond: hAvatar, second: 'avatar' };
  }
  // A quarter turn from the main hue, on the side toward violet. A tie takes hMain + 90.
  const plus = (hMain + 90) % 360;
  const minus = (hMain + 270) % 360;
  const towardViolet = Math.abs(shortDelta(plus, VIOLET)) <= Math.abs(shortDelta(minus, VIOLET)) ? plus : minus;
  return { hSecond: towardViolet, second: 'neighbour' };
}

/**
 * The theme of an avatar: each of the twelve colours of the ladder keeps its lightness, takes its chroma scaled by `k`, and is
 * turned to the hue of its family. The keys come in THEME_COLOR_KEYS order and the values are the upper case hex `hexOf` gives.
 */
export function deriveTheme(seed: ThemeSeed): DerivedTheme {
  const hMain = hue(seed.mainHex);
  const k = clamp(oklchOfHex(seed.baseHex).C / oklchOfHex(PINK).C, 0.5, 1);
  const { hSecond, second } = secondHue(seed, hMain);
  const hMid = (hMain + shortDelta(hMain, hSecond) / 2 + 360) % 360;
  const hues: Record<Family, number> = { p: hMain, s: hSecond, m: hMid };

  const theme: Partial<StreamerTheme> = {};
  for (const key of THEME_COLOR_KEYS) {
    const [today, family] = LADDER[key];
    const { L, C } = oklchOfHex(today);
    theme[key] = hexOf({ L, C: C * k, h: hues[family] });
  }
  return { theme: theme as StreamerTheme, k, second };
}
