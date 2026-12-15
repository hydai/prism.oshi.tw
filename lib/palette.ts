// Vendored from timeline.oshi.tw: web/lib/recap/palette.ts at commit 993cbea. Everything below this header is that file's first
// 266 lines, unchanged.
// Cut: the file ends at `paletteFromSample`, just before `paletteFromOverride`, so that function, `DEFAULT_PALETTE`, the checks
// section (`checkPalette`) and the reading-back section (`isPalette`) are not here. Only timeline's recap pages, build step and
// tests use them.
// Used by: the site (lib/theme-utils.ts) derives four tints from `oklchOfHex` and `hexOf`; tools/theme-fill samples avatars with
// `sampleAvatar` and `paletteFromSample` to derive a theme.
// Do not edit: the preview that judged the colours runs this maths in this exact floating-point order, and a different rounding
// moves a hex. To update, copy the upstream file again and cut it at the same place.

// The colour of a VTuber's recap (推し色): sampled from the avatar, then turned into a palette of eleven roles (redesign §5).
// Numbers and strings only, no imports, and erasable TypeScript only (no enum, namespace, parameter property or `import =`):
// the build step's Node script imports this file as it is, and Node strips its types.
//
// The sampling and the colour maths are the colour spike's, ported with its constants and the order of its floating-point
// operations: the 46 palettes that were judged by eye came out of them, and a different rounding would move a hex.

/** A colour in OKLCH: L is the lightness (0–1), C the chroma and h the hue in degrees (0–360). */
export interface Oklch { L: number; C: number; h: number }

/**
 * How far an avatar's colour can be taken (§5.1 step 7). `lowChroma`: the avatar has too little colour to be a character's colour.
 * `weak`: a pale or a small colour, used as it is and listed to look at before release. `auto`: the rest.
 */
export type SampleStatus = "auto" | "weak" | "lowChroma";

export interface AvatarSample {
  main: Oklch | null;
  second: Oklch | null;
  /** The part of the image's weight, the centre counting most, that has a colour: 0–1. */
  chromaShare: number;
  status: SampleStatus;
}

/** `vivid`: white text on the base. `bright`: dark text on a bright base. `pastel`: dark text on a pale base. */
export type PaletteRoute = "vivid" | "bright" | "pastel";
/** The eleven colours of a palette, besides its route. */
export const PALETTE_ROLES = ["base", "onBase", "light", "soft", "line", "strong", "ink", "deep", "accent", "bar", "sky"] as const;
export type PaletteRole = (typeof PALETTE_ROLES)[number];
/** A colour for each role as "#RRGGBB" in upper case, and the route that made them. */
export type Palette = { route: PaletteRoute } & Record<PaletteRole, string>;

/** The side, in pixels, of the square the avatar is cut to before it is sampled. */
export const SAMPLE_SIZE = 80;

type Triple = [number, number, number];

// ---- colour maths (OKLab / OKLCH) ----
const toLin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGam = (c: number): number => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const clamp = (value: number, lowest: number, highest: number): number => Math.min(Math.max(value, lowest), highest);

/** sRGB bytes to OKLab: [L, a, b]. */
function rgbToOklab(r8: number, g8: number, b8: number): Triple {
  const r = toLin(r8 / 255), g = toLin(g8 / 255), b = toLin(b8 / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

/** OKLab to linear sRGB, which may lie outside 0–1. */
function oklabToLinRgb(L: number, a: number, b: number): Triple {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}

const inGamut = (rgb: Triple): boolean => rgb.every((c) => c >= -1e-4 && c <= 1 + 1e-4);

/** The hue, in degrees from 0 up to but not including 360, of the OKLab colour with these a and b. */
const hueOf = (a: number, b: number): number => ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;

/** A colour as the hex that is shown and as the linear sRGB it was rounded from. */
interface Shown { hex: string; lin: Triple }

/**
 * The colour of this lightness and hue with the most chroma, up to `C`, that sRGB can show: a chroma it cannot show is lowered by
 * 24 halvings of the gap, and the result is clamped to 0–1 (§5.2). Gives its upper case hex and the linear sRGB the hex is rounded from.
 */
function lch(L: number, C: number, h: number): Shown {
  // gamut-map by lowering chroma
  let lo = 0, hi = C;
  const at = (c: number) => oklabToLinRgb(L, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180));
  if (!inGamut(at(hi))) {
    for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (inGamut(at(mid))) lo = mid; else hi = mid; }
    C = lo;
  }
  const [r, g, b] = at(C);
  const lin: Triple = [Math.min(1, Math.max(0, r)), Math.min(1, Math.max(0, g)), Math.min(1, Math.max(0, b))];
  return { hex: "#" + lin.map((c) => Math.round(toGam(c) * 255).toString(16).padStart(2, "0")).join("").toUpperCase(), lin };
}

const lum = (lin: Triple): number => 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
const contrast = (a: Triple, b: Triple): number => { const x = lum(a) + 0.05, y = lum(b) + 0.05; return Math.max(x, y) / Math.min(x, y); };
const WHITE: Triple = [1, 1, 1];
const WHITE_HEX = "#FFFFFF";
const hueDist = (a: number, b: number): number => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

// ---- hex colours ----
const HEX_COLOUR = /^#[0-9A-F]{6}$/i;

function bytesOfHex(colour: string): Triple {
  if (!HEX_COLOUR.test(colour)) throw new RangeError(`expected a colour written #RRGGBB, got ${JSON.stringify(colour)}`);
  const value = Number.parseInt(colour.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** A hex colour as the OKLCH that `rgbToOklab` gives for it. */
export function oklchOfHex(hex: string): Oklch {
  const [L, a, b] = rgbToOklab(...bytesOfHex(hex));
  return { L, C: Math.hypot(a, b), h: hueOf(a, b) };
}

/** An OKLCH colour as an upper case hex, with its chroma lowered until sRGB can show it. */
export function hexOf(colour: Oklch): string {
  return lch(colour.L, colour.C, colour.h).hex;
}

/** The linear sRGB of a hex colour, from its 8-bit values. */
function linOfHex(colour: string): Triple {
  const [r, g, b] = bytesOfHex(colour);
  return [toLin(r / 255), toLin(g / 255), toLin(b / 255)];
}

/** The WCAG 2 contrast ratio, from 1 to 21, of two colours written #RRGGBB. It reads their 8-bit values, which is what a reader sees. */
export function contrastRatio(a: string, b: string): number {
  return contrast(linOfHex(a), linOfHex(b));
}

// ---- sampling (§5.1) ----
const BINS = 24;

/** A pixel that has a colour: its OKLab, its chroma and hue, and its weight in the histogram. */
interface Coloured { L: number; a: number; b: number; C: number; h: number; w: number }

/**
 * The main colour and the second colour of an avatar, from its pixels: `SAMPLE_SIZE` × `SAMPLE_SIZE` raw RGB, three bytes a
 * pixel, row by row. Each pixel counts by how near the centre it is and by its chroma; grey, black, white and skin do not count.
 */
export function sampleAvatar(rgb: Uint8Array): AvatarSample {
  const size = SAMPLE_SIZE;
  if (rgb.length !== size * size * 3) {
    throw new RangeError(`expected ${size} × ${size} pixels of 3 bytes (${size * size * 3} bytes), got ${rgb.length} bytes`);
  }
  const px: Coloured[] = [];
  let chromaticWeight = 0, totalWeight = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 3;
    const [L, a, b] = rgbToOklab(rgb[i]!, rgb[i + 1]!, rgb[i + 2]!);
    const C = Math.hypot(a, b);
    const h = hueOf(a, b);
    const dx = (x + 0.5) / size - 0.5, dy = (y + 0.5) / size - 0.5;
    const r = Math.hypot(dx, dy) / 0.7071;           // 0 centre .. 1 corner
    const centre = 0.35 + 0.65 * Math.exp(-((r / 0.55) ** 2));
    totalWeight += centre;
    const skin = h >= 25 && h <= 85 && C < 0.1 && L > 0.72;
    if (C < 0.045 || L < 0.22 || L > 0.96 || skin) continue;
    const w = centre * C ** 1.3;
    chromaticWeight += centre;
    px.push({ L, a, b, C, h, w });
  }
  const chromaShare = chromaticWeight / totalWeight;
  const hist: number[] = new Array(BINS).fill(0);
  for (const p of px) hist[Math.floor(p.h / (360 / BINS)) % BINS]! += p.w;
  const smooth = hist.map((v, i) => v + 0.5 * hist[(i + BINS - 1) % BINS]! + 0.5 * hist[(i + 1) % BINS]!);
  const peaks = smooth.map((v, i) => ({ v, i })).sort((p, q) => q.v - p.v);
  const pick = (binIndex: number) => {
    const centreHue = (binIndex + 0.5) * (360 / BINS);
    let sw = 0, sL = 0, sa = 0, sb = 0;
    for (const p of px) if (hueDist(p.h, centreHue) <= 22.5) { sw += p.w; sL += p.L * p.w; sa += p.a * p.w; sb += p.b * p.w; }
    if (!sw) return null;
    const L = sL / sw, a = sa / sw, b = sb / sw;
    return { L, C: Math.hypot(a, b), h: hueOf(a, b), weight: sw };
  };
  const top = peaks[0];
  const first = top && top.v > 0 ? pick(top.i) : null;
  let second: ReturnType<typeof pick> = null;
  if (first) for (const p of peaks.slice(1)) {
    const cand = pick(p.i);
    if (cand && hueDist(cand.h, first.h) >= 60 && cand.weight >= 0.2 * first.weight) { second = cand; break; }
  }
  const main = first && { L: first.L, C: first.C, h: first.h };
  return {
    main, second: second && { L: second.L, C: second.C, h: second.h }, chromaShare, status: statusOf(main, chromaShare),
  };
}

/** §5.1 step 7. Exported for the tests, which try each rule at its edge: the sampling's pixel filter keeps a chroma under 0.045 from getting here. */
export function statusOf(main: Oklch | null, chromaShare: number): SampleStatus {
  if (!main || chromaShare < 0.02 || main.C < 0.045) return "lowChroma";
  return main.C < 0.07 || chromaShare < 0.06 ? "weak" : "auto";
}

// ---- the palette (§5.2) ----
/** The most chromatic colour of a hue, and the lightness it is at: where the hue is at its brightest. */
function cuspL(h: number): { L: number; C: number } {
  let best = { L: 0.6, C: 0 };
  for (let L = 0.3; L <= 0.99; L += 0.01) {
    let lo = 0, hi = 0.4;
    for (let i = 0; i < 18; i++) { const mid = (lo + hi) / 2; inGamut(oklabToLinRgb(L, mid * Math.cos(h * Math.PI / 180), mid * Math.sin(h * Math.PI / 180))) ? (lo = mid) : (hi = mid); }
    if (lo > best.C) best = { L, C: lo };
  }
  return best;
}

/**
 * The hex of the colour with lightness `from` and chroma `C`, or of the first one below it, in steps of 0.01, that `holds`, or of
 * the one at `floor`. L is rounded to hundredths at each step, so that it lands on `floor` itself.
 */
function lowerUntil(from: number, floor: number, C: number, h: number, holds: (hex: string) => boolean): string {
  let L = from;
  let hex = lch(L, C, h).hex;
  while (L > floor && !holds(hex)) {
    L = Math.round((L - 0.01) * 100) / 100;
    hex = lch(L, C, h).hex;
  }
  return hex;
}

/**
 * The palette of a main colour, and of a second colour that gives the accent its hue (without one, the accent is 160° round the
 * wheel). `options.pastel` takes the pastel route whatever the colour is, for an avatar with too little colour (§5.3).
 */
export function paletteOf(main: Oklch, second: Oklch | null, options: { pastel?: boolean } = {}): Palette {
  const h = main.h;
  const c = main.C;
  const cusp = cuspL(h);
  const pastel = options.pastel === true || (main.L >= 0.7 && c < 0.1);   // soft, pale characters keep a soft card
  const lightRoute = !pastel && cusp.L >= 0.69; // yellow, orange, green, cyan, sky: dark text on a bright colour
  let base: Shown, onBase: Shown;
  if (pastel) {
    base = lch(0.84, clamp(c * 1.4, 0.06, 0.12), h);
    onBase = lch(0.27, clamp(c, 0.05, 0.08), h);
  } else if (lightRoute) {
    base = lch(clamp(cusp.L - 0.04, 0.72, 0.88), Math.min(Math.max(c * 1.2, 0.1), cusp.C * 0.85, 0.2), h);
    onBase = lch(0.25, Math.min(c, 0.07), h);
  } else {
    // the lightest base that still keeps white text at 4.6:1
    const C0 = clamp(c * 1.5, 0.13, 0.21);
    let L = 0.62;
    while (L > 0.35 && contrast(WHITE, lch(L, C0, h).lin) < 4.6) L -= 0.01;
    base = lch(L, C0, h);
    onBase = { hex: WHITE_HEX, lin: WHITE };
  }
  const deep = lch(0.24, Math.min(c, 0.085), h);
  const light = lch(0.962, Math.min(c * 0.3, 0.028), h);
  const ink = lch(0.29, clamp(c, 0.06, 0.11), h);
  const soft = lch(0.84, clamp(c, 0.06, 0.1), h);
  const accentHue = second ? second.h : (h + 160) % 360;
  const accent = lch(0.86, 0.11, accentHue);
  const line = lch(0.81, clamp(c, 0.05, 0.1), h);
  const strong = lowerUntil(0.44, 0.2, clamp(c, 0.1, 0.16), h, (hex) => contrastRatio(hex, light.hex) >= 7 && contrastRatio(hex, soft.hex) >= 4.5);
  const bar = lowerUntil(0.66, 0.3, clamp(c, 0.06, 0.15), h, (hex) => contrastRatio(hex, WHITE_HEX) >= 3);
  // 3B (§5.6): the night sky of a warm main colour (h under 120° or from 330°) is blue-violet, at hue 280°; the others use their deep
  const sky = h < 120 || h >= 330 ? lch(0.24, clamp(c, 0.06, 0.085), 280) : deep;
  return {
    route: pastel ? "pastel" : lightRoute ? "bright" : "vivid",
    base: base.hex, onBase: onBase.hex, light: light.hex, soft: soft.hex, line: line.hex, strong, ink: ink.hex, deep: deep.hex,
    accent: accent.hex, bar, sky: sky.hex,
  };
}

/** The main colour of an avatar with no colour at all, pale violet (§5.3). */
const PALE_VIOLET: Oklch = { L: 0.84, C: 0.06, h: 285 };

/**
 * The palette of a sample. An avatar with too little colour (2A) keeps its own faint colour, or the pale violet if it has none,
 * on the pastel route and with no second colour; the spike gave it the default pink. The others use their main and second.
 */
export function paletteFromSample(sample: AvatarSample): Palette {
  const { main, second, status } = sample;
  if (main === null || status === "lowChroma") return paletteOf(main ?? PALE_VIOLET, null, { pastel: true });
  return paletteOf(main, second);
}
