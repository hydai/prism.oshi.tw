/**
 * The broken-image fallback (../src/client/image-fallback), run in happy-dom: on a shell page that
 * carries the module without starting it, so that each image's state can be set first, and on the
 * status page, which starts it.
 */
import { studioShell } from '../../shared/web/studio-shell';
import { DEFAULT_TOOL_ORIGINS } from '../../shared/web/tool-nav';
import { avatarHtml } from '../src/avatar-markup';
import { IMAGE_FALLBACK_JS } from '../src/client/image-fallback';
import { renderStatusPage } from '../src/status-page';
import type { SubmissionSummary } from '../src/types';
import { all, assert, byId, must, pageRunner, runTests, type Doc, type El } from './dom-helpers';
import type { PageWindow } from './page-dom';

const AVATAR = 'https://yt3.ggpht.com/avatar=s96';

const PAGE = studioShell({
  title: 'Prism Nova — 提交狀態',
  page: 'nova-status',
  origins: DEFAULT_TOOL_ORIGINS,
  eyebrow: 'Nova · 投稿',
  heading: '提交狀態',
  description: '提交狀態總覽',
  body: `<div id="failed">${avatarHtml('汐Seki', AVATAR, 'seki')}</div>
    <div id="loaded">${avatarHtml('浠Mizuki', AVATAR, 'mizuki')}</div>
    <div id="loading">${avatarHtml('阿北', AVATAR, 'abei')}</div>
    <div id="other"><img src="${AVATAR}" alt=""><span hidden>untouched</span></div>`,
  script: IMAGE_FALLBACK_JS,
  nonce: 'N',
});

const withPage = pageRunner(PAGE, 'https://nova.oshi.tw/status');

const image = (doc: Doc, id: string): El => must(byId(doc, id).querySelector('img') as El | null, `the image of #${id}`);
const tile = (doc: Doc, id: string): El => must(byId(doc, id).querySelector('span') as El | null, `the tile of #${id}`);

/** What a browser would report of the image: whether it has finished, and how wide it came out. */
function loaded(doc: Doc, id: string, complete: boolean, naturalWidth: number): void {
  const img = image(doc, id);
  Object.defineProperty(img, 'complete', { value: complete, configurable: true });
  Object.defineProperty(img, 'naturalWidth', { value: naturalWidth, configurable: true });
}

/** `error` does not bubble, so only a capture listener on the document hears it. */
function fail(win: PageWindow, doc: Doc, id: string): void {
  image(doc, id).dispatchEvent(new win.Event('error'));
}

const swapped = (doc: Doc, id: string): boolean => image(doc, id).hidden && !tile(doc, id).hidden;
const untouched = (doc: Doc, id: string): boolean => !image(doc, id).hidden && tile(doc, id).hidden;

/** The three states an image can be in when the script runs, and one that opted out. */
function start(win: PageWindow, doc: Doc): void {
  loaded(doc, 'failed', true, 0);
  loaded(doc, 'loaded', true, 96);
  loaded(doc, 'loading', false, 0);
  loaded(doc, 'other', true, 0);
  win.initImageFallback(doc);
}

async function testAnImageThatFailedBeforeTheScriptRanGivesWayToItsTile(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    start(win, doc);
    assert(swapped(doc, 'failed'), 'the failed image hides and its tile shows');
    assert(untouched(doc, 'loaded'), 'an image that loaded stays');
    assert(untouched(doc, 'loading'), 'one still loading stays until it fails');
  });
}

async function testAnImageThatFailsLaterGivesWayToo(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    start(win, doc);
    fail(win, doc, 'loading');
    assert(swapped(doc, 'loading'), 'the error event swaps it');
    assert(untouched(doc, 'loaded'), 'and no other');
  });
}

async function testAnImageWithoutDataFallbackIsLeftAlone(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    start(win, doc);
    fail(win, doc, 'other');
    assert(untouched(doc, 'other'), 'neither the sweep nor an error touches it');
  });
}

async function testTheSwapIsTheHiddenAttribute(): Promise<void> {
  // A row copied elsewhere keeps the swap only if it is in the markup.
  await withPage({}, ({ win, doc }) => {
    start(win, doc);
    assert(image(doc, 'failed').hasAttribute('hidden') && !tile(doc, 'failed').hasAttribute('hidden'), 'attributes say which shows');
    assert(image(doc, 'failed').getAttribute('style') === null && tile(doc, 'failed').getAttribute('style') === null, 'no inline display');
  });
}

async function testTheStatusPageStartsIt(): Promise<void> {
  const submission: SubmissionSummary = {
    id: 'sub-0123abcd', slug: 'seki', display_name: '汐Seki', avatar_url: AVATAR, status: 'pending',
    submitted_at: '2026-12-20 10:00:00', reviewed_at: null, reviewer_note: '',
  };
  const page = renderStatusPage([submission], [], [], { vtuber: 'all', vod: 'all' }, 'N', DEFAULT_TOOL_ORIGINS);
  // happy-dom loads no image file: every image is complete with no width, as one that failed is.
  await pageRunner(page, 'https://nova.oshi.tw/status')({}, ({ doc }) => {
    const images = all(doc, 'img[data-fallback]');
    assert(images.length === 1, 'the row has its image');
    for (const img of images) {
      assert(img.hidden && !must(img.nextElementSibling as El | null, 'its tile').hidden, 'the page swaps it for the tile');
    }
  });
}

runTests('image-fallback.dom.test', [
  testAnImageThatFailedBeforeTheScriptRanGivesWayToItsTile,
  testAnImageThatFailsLaterGivesWayToo,
  testAnImageWithoutDataFallbackIsLeftAlone,
  testTheSwapIsTheHiddenAttribute,
  testTheStatusPageStartsIt,
]);
