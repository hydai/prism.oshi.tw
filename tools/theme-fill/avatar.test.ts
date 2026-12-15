import assert from 'node:assert/strict';
import { test } from 'node:test';

import sharp from 'sharp';

import { hexOf, sampleAvatar, SAMPLE_SIZE } from '../../lib/palette.ts';
import { fetchAvatar, MAX_AVATAR_BYTES, rgbOfImage, sampleAvatarUrl } from './avatar.ts';

const YT = 'https://yt3.ggpht.com/test=s240-c-k-c0x00ffffff-no-rj';
const solid = () => sharp({ create: { width: 120, height: 90, channels: 3, background: '#EC4899' } }).png().toBuffer();
test('a solid image samples to its own colour', async () => {
  const rgb = await rgbOfImage(await solid());
  assert.equal(rgb.length, SAMPLE_SIZE * SAMPLE_SIZE * 3);
  const s = sampleAvatar(rgb);
  assert.equal(hexOf(s.main!), '#EC4899');
  assert.equal(s.status, 'auto');
});
test('RGBA, greyscale and CMYK images give 80 × 80 × 3 bytes', async () => {
  const rgba = await sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 236, g: 72, b: 153, alpha: 0.5 } } }).png().toBuffer();
  const grey = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#808080' } }).toColourspace('b-w').png().toBuffer();
  const cmyk = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#EC4899' } }).toColourspace('cmyk').jpeg().toBuffer();
  assert.equal((await sharp(rgba).metadata()).channels, 4);
  assert.equal((await sharp(grey).metadata()).channels, 1);
  assert.equal((await sharp(cmyk).metadata()).space, 'cmyk');
  for (const img of [rgba, grey, cmyk]) assert.equal((await rgbOfImage(img)).length, 19200);
  assert.equal(sampleAvatar(await rgbOfImage(grey)).status, 'lowChroma');
  assert.equal(sampleAvatar(await rgbOfImage(cmyk)).status, 'auto');
});
test('fetchAvatar refuses a host the image sanitizer does not allow, without fetching', async () => {
  let called = false;
  await assert.rejects(fetchAvatar('https://example.com/a.png', async () => { called = true; return new Response(); }), /not an allowed/);
  assert.equal(called, false);
});
test('fetchAvatar rejects a failed response and a page that is not an image', async () => {
  await assert.rejects(fetchAvatar(YT, async () => new Response('x', { status: 404 })), /HTTP 404/);
  await assert.rejects(fetchAvatar(YT, async () => new Response('<html>', { headers: { 'content-type': 'text/html' } })), /not an image/);
});
/** A fetch that answers each URL from `routes` and records each URL asked, with the redirect mode it was asked with. */
function routed(routes: Record<string, () => Response>): { fetchImpl: typeof fetch; asked: Array<[string, string | undefined]> } {
  const asked: Array<[string, string | undefined]> = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    asked.push([url, init?.redirect]);
    const route = routes[url];
    if (route === undefined) throw new Error(`fetched ${url}, which no route answers`);
    return route();
  }) as typeof fetch;
  return { fetchImpl, asked };
}
const redirectTo = (location: string, status = 302) => () => new Response(null, { status, headers: { location } });
const image = (body: BodyInit) => () => new Response(body, { headers: { 'content-type': 'image/png' } });

test('fetchAvatar follows a redirect itself, to an allowed image host, a relative one included', async () => {
  const png = await solid();
  const moved = 'https://yt3.googleusercontent.com/moved=s240';
  const { fetchImpl, asked } = routed({ [YT]: redirectTo(moved), [moved]: redirectTo('/again=s240', 308), 'https://yt3.googleusercontent.com/again=s240': image(png) });
  assert.deepEqual(await fetchAvatar(YT, fetchImpl), new Uint8Array(png));
  assert.deepEqual(asked, [[YT, 'manual'], [moved, 'manual'], ['https://yt3.googleusercontent.com/again=s240', 'manual']]);
});
test('fetchAvatar refuses a redirect to a URL the image sanitizer does not allow, without fetching it', async () => {
  for (const location of ['https://example.com/a.png', 'http://yt3.ggpht.com/a.png', 'http://169.254.169.254/latest/meta-data/', 'http://127.0.0.1:8787/']) {
    const { fetchImpl, asked } = routed({ [YT]: redirectTo(location) });
    await assert.rejects(fetchAvatar(YT, fetchImpl), /redirects to a URL that is not an allowed https image URL/, location);
    assert.equal(asked.length, 1, location);
  }
});
test('fetchAvatar gives up after three redirects, and on a redirect without a Location', async () => {
  const hop = (n: number): string => `https://yt3.ggpht.com/hop${n}`;
  const loop = routed({ [YT]: redirectTo(hop(1)), [hop(1)]: redirectTo(hop(2)), [hop(2)]: redirectTo(hop(3)), [hop(3)]: redirectTo(hop(4)) });
  await assert.rejects(fetchAvatar(YT, loop.fetchImpl), /more than 3 redirects/);
  assert.equal(loop.asked.length, 4);
  const bare = routed({ [YT]: () => new Response(null, { status: 302 }) });
  await assert.rejects(fetchAvatar(YT, bare.fetchImpl), /HTTP 302 without a Location/);
});
test('fetchAvatar refuses a body that says it is over the size limit, before reading it', async () => {
  const response = new Response(new Uint8Array(1),
    { headers: { 'content-type': 'image/png', 'content-length': String(MAX_AVATAR_BYTES + 1) } });
  await assert.rejects(fetchAvatar(YT, async () => response), /over the 10485760-byte limit/);
  assert.equal(response.bodyUsed, false);
});
test('fetchAvatar stops reading a body that grows past the size limit', async () => {
  const MiB = 1024 * 1024;
  let pulls = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulls += 1;
      controller.enqueue(new Uint8Array(MiB));
      if (pulls === 64) controller.close();
    },
  });
  await assert.rejects(fetchAvatar(YT, async () => new Response(body, { headers: { 'content-type': 'image/png' } })),
    /over the 10485760-byte limit/);
  assert.ok(pulls <= MAX_AVATAR_BYTES / MiB + 2, `read ${pulls} of 64 chunks`);
});
test('fetchAvatar returns a body at the size limit whole', async () => {
  const bytes = await fetchAvatar(YT, async () => new Response(new Uint8Array(MAX_AVATAR_BYTES).fill(7),
    { headers: { 'content-type': 'image/png' } }));
  assert.equal(bytes.length, MAX_AVATAR_BYTES);
  assert.equal(bytes[MAX_AVATAR_BYTES - 1], 7);
});
test('sampleAvatarUrl samples the fetched image', async () => {
  const png = await solid();
  const s = await sampleAvatarUrl(YT, async () => new Response(png, { headers: { 'content-type': 'image/png' } }));
  assert.equal(hexOf(s.main!), '#EC4899');
});
