import assert from 'node:assert/strict';
import { test } from 'node:test';

import { hexOf, paletteFromSample, type AvatarSample } from '../../lib/palette.ts';
import { THEME_COLOR_KEYS } from '../sync-registry/sync.ts';
import { deriveTheme, seedFromSample } from './derive.ts';

// spec §5.5: preview-data.json entries as seed (main, tl[0], tl[1], secondTl === '頭像第二色') → the first 12 of `rec`
// The neighbour hue is a quarter turn from the main one toward violet: hibikuotodama, cesium, lullabye and seki turn by 270°, koyuki by 90°.
const PREVIEW = [
  { slug: 'earendel', seed: { mainHex: '#5D5299', baseHex: '#7761D2', accentHex: '#FFBCC6', hasOwnSecond: true }, k: 0.7899, second: 'avatar',
    rec: '#8F7CEF #7D67DC #A496F7 #CF5B74 #DF8494 #F4F3FE #FDF4F5 #F1E3EF #F5F5FD #EDECFC #DCDAFC #F4CDD2' },
  { slug: 'hibikuotodama', seed: { mainHex: '#BB9D5F', baseHex: '#EFC469', accentHex: '#B5D3FF', hasOwnSecond: true }, k: 0.5669, second: 'neighbour', // own second, gap > 120°
    rec: '#B38A29 #9F7600 #C3A159 #B96B8B #CC8EA6 #F8F4ED #FBF5F7 #F2E5E1 #F8F5F0 #F3EDE2 #E8DDC5 #EBD0D9' },
  { slug: 'cesium', seed: { mainHex: '#7267AE', baseHex: '#7862CE', accentHex: '#EDCE79', hasOwnSecond: false }, k: 0.7579, second: 'neighbour',
    rec: '#907DEB #7E68D8 #A597F4 #009AA0 #35B7BD #F4F3FD #F0F9F9 #DDEAF5 #F5F5FD #EDECFC #DCDAFA #B8E1E3' },
  { slug: 'lullabye', seed: { mainHex: '#AE99C8', baseHex: '#DABAFF', accentHex: '#DBD57E', hasOwnSecond: false }, k: 0.5, second: 'neighbour', // lowChroma
    rec: '#A080C5 #8D6CB2 #B398D3 #3395AA #6CAEBF #F6F3F9 #F2F8F9 #E3E9F1 #F7F4F9 #F0ECF6 #E2D9EE #C4DEE4' },
  { slug: 'seki', seed: { mainHex: '#B48772', baseHex: '#D9906F', accentHex: '#6CE6F3', hasOwnSecond: false }, k: 0.5, second: 'neighbour', // k clamped
    rec: '#C67C58 #B26743 #D59577 #9D75AD #B595C1 #FAF3F0 #F8F6FA #F1E5E7 #FAF4F2 #F6EBE6 #EFD8CE #E0D3E5' },
  { slug: 'koyuki', seed: { mainHex: '#B2F5CE', baseHex: '#81E2AE', accentHex: '#FFBDC2', hasOwnSecond: true }, k: 0.5607, second: 'neighbour', // own second, gap > 120°, turns by 90°
    rec: '#45A776 #289362 #6DB98F #518CC4 #7BA7D3 #EFF7F2 #F3F7FB #DDEBED #F1F7F4 #E6F1EA #CCE5D6 #C9DBED' },
] as const;
test('reproduces the preview for its six cases', () => {
  for (const p of PREVIEW) {
    const d = deriveTheme(p.seed);
    assert.equal(Object.values(d.theme).join(' '), p.rec, p.slug);
    assert.equal(d.second, p.second, p.slug);
    assert.ok(Math.abs(d.k - p.k) < 5e-5, p.slug);
  }
});
test('the default seed reproduces its own accents at k = 1', () => {
  const d = deriveTheme({ mainHex: '#EC4899', baseHex: '#EC4899', accentHex: '#3B82F6', hasOwnSecond: true });
  assert.equal(d.theme.accentPrimary, '#EC4899');
  assert.equal(d.theme.accentSecondary, '#3B82F6');
  assert.equal(d.k, 1);
  assert.equal(d.second, 'avatar');
});
test('keys come in THEME_COLOR_KEYS order', () =>
  assert.deepEqual(Object.keys(deriveTheme(PREVIEW[0].seed).theme), [...THEME_COLOR_KEYS]));
test('seedFromSample reads main, base, accent and whether the second colour counts', () => {
  const weak: AvatarSample = { main: { L: 0.6, C: 0.2, h: 354 }, second: { L: 0.7, C: 0.1, h: 250 }, chromaShare: 0.5, status: 'weak' };
  const seed = seedFromSample(weak);
  assert.equal(seed.mainHex, hexOf(weak.main!));
  assert.equal(seed.baseHex, paletteFromSample(weak).base);
  assert.equal(seed.accentHex, paletteFromSample(weak).accent);
  assert.equal(seed.hasOwnSecond, true);
  assert.equal(seedFromSample({ ...weak, second: null }).hasOwnSecond, false);
  assert.equal(seedFromSample({ ...weak, status: 'lowChroma' }).hasOwnSecond, false);
  const none: AvatarSample = { main: null, second: null, chromaShare: 0, status: 'lowChroma' };
  assert.equal(seedFromSample(none).mainHex, paletteFromSample(none).base);
});
