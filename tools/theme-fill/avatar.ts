/**
 * The avatar step of `npm run themes:fill`: fetch one streamer's avatar, reduce it to the pixels the sampler reads, and sample it.
 * Choosing the rows and writing the theme belong to fill.ts; nothing here reads or writes Nova.
 *
 * The reduction is timeline.oshi.tw's, step for step (web/scripts/lib/recap-palettes.mjs, `decodeAvatar`), so that an avatar gives the
 * same 80 × 80 pixels there and here. The sampling is lib/palette.ts's.
 */
import sharp from 'sharp';

import { sanitizeNovaUrl } from '../../admin/shared/nova-url-safety.ts';
import { sampleAvatar, SAMPLE_SIZE, type AvatarSample } from '../../lib/palette.ts';

/** How long one avatar may take to arrive, its redirects and its body included. */
const FETCH_TIMEOUT_MS = 15_000;

/** How many redirects one avatar may take. Each one is followed here, and only to a URL that passes the same check as the first. */
const MAX_REDIRECTS = 3;
const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

/**
 * The most bytes read for one avatar. An avatar URL comes from a public submission, and the timeout bounds time, not size. YouTube
 * serves avatars of a few hundred kilobytes, so this only stops a runaway body before it fills memory or reaches sharp.
 */
export const MAX_AVATAR_BYTES = 10 * 1024 * 1024;

/**
 * An avatar's pixels for `sampleAvatar`: cut square from the middle to 80 × 80, without alpha, as sRGB. That is 80 × 80 × 3 bytes
 * whatever the file was: a greyscale picture has one channel in its file and a CMYK one four, and the sampler refuses any other
 * length, so a picture of either kind gives a sample, never an error. A file that is not an image throws.
 */
export async function rgbOfImage(bytes: Uint8Array): Promise<Uint8Array> {
  const rgb = await sharp(bytes)
    .resize(SAMPLE_SIZE, SAMPLE_SIZE, { fit: 'cover' })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer();
  const expected = SAMPLE_SIZE * SAMPLE_SIZE * 3;
  if (rgb.length !== expected) throw new Error(`expected ${expected} bytes of ${SAMPLE_SIZE} × ${SAMPLE_SIZE} RGB, got ${rgb.length}`);
  return rgb;
}

/**
 * The bytes of the image at `url`. The URL must be one Nova itself would store as an avatar: https, on an image host the sanitizer
 * allows. It is checked before anything is fetched, and so is every redirect target: fetch would follow a redirect to any host, an
 * internal one included, so redirects are followed here, at most MAX_REDIRECTS of them. A body over MAX_AVATAR_BYTES is refused: up
 * front when its Content-Length says so, else once the bytes read pass the limit, and the rest is not read. `fetchImpl` is for tests;
 * nothing else passes it.
 */
export async function fetchAvatar(url: string, fetchImpl: typeof fetch = fetch): Promise<Uint8Array> {
  const first = sanitizeNovaUrl(url, 'image');
  if (first === null) throw new Error('avatar URL is not an allowed https image URL');
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  let target = first;
  for (let redirects = 0; ; redirects += 1) {
    const response = await fetchImpl(target, { signal, redirect: 'manual' });
    if (!REDIRECT_STATUSES.has(response.status)) return readImage(response);
    await response.body?.cancel();
    const location = response.headers.get('location');
    if (location === null) throw new Error(`HTTP ${response.status} without a Location`);
    if (redirects === MAX_REDIRECTS) throw new Error(`more than ${MAX_REDIRECTS} redirects`);
    const next = sanitizeNovaUrl(new URL(location, target).href, 'image');
    if (next === null) throw new Error('avatar redirects to a URL that is not an allowed https image URL');
    target = next;
  }
}

/** The bytes of the response that ended the redirects, when it is an image within the size limit. */
async function readImage(response: Response): Promise<Uint8Array> {
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const contentType = response.headers.get('content-type');
  if (!contentType?.startsWith('image/')) throw new Error(`not an image (${contentType ?? 'no content-type'})`);
  // A missing or malformed Content-Length is NaN, which is not over the limit: the capped read below still holds
  if (Number(response.headers.get('content-length') ?? NaN) > MAX_AVATAR_BYTES) throw overLimit();
  return readCapped(response);
}

const overLimit = (): Error => new Error(`avatar is over the ${MAX_AVATAR_BYTES}-byte limit`);

/** The response body, read chunk by chunk and refused as soon as it passes MAX_AVATAR_BYTES. */
async function readCapped(response: Response): Promise<Uint8Array> {
  if (response.body === null) return new Uint8Array(0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_AVATAR_BYTES) {
      await reader.cancel();
      throw overLimit();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** Fetches the avatar at `url` and samples it. Throws, with the reason, for an avatar that cannot be fetched or decoded. */
export async function sampleAvatarUrl(url: string, fetchImpl: typeof fetch = fetch): Promise<AvatarSample> {
  return sampleAvatar(await rgbOfImage(await fetchAvatar(url, fetchImpl)));
}
