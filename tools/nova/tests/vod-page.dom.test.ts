// Nova `/vod` (the VOD form), tested on the rendered page in happy-dom: what the page sends, what it shows
// for each answer of Nova's, and what it keeps for the next visit.
import { deepStrictEqual } from 'node:assert/strict';
import { DEFAULT_TOOL_ORIGINS } from '../../shared/web/tool-nav';
import type { PickerStreamer } from '../src/types';
import { parseYoutubeVideoUrl } from '../src/validate';
import { renderVodPage } from '../src/vod-page';
import {
  all,
  assert,
  buttonLabelled,
  byId,
  checkFieldText,
  clickOn,
  isBusy,
  must,
  pageRunner,
  pointer,
  press,
  pressSubmit,
  recordTextWrites,
  recordTimers,
  runTests,
  submitAgain,
  submitButtons,
  type Doc,
  type El,
} from './dom-helpers';
import {
  aMoment,
  answerQuestion,
  draftStorage,
  draftWith,
  FAILED,
  heldAnswer,
  isShown,
  json,
  labels,
  leave,
  line,
  MINE,
  mineOf,
  mineWith,
  OFFLINE,
  passTurnstile,
  plain,
  question,
  recordScrolls,
  REFILL,
  sendAndRead,
  submitButton,
  submitOnce,
  textOf,
  type,
  UNKNOWN,
  waitFor,
  type Answer,
  type Field,
  type StoredDraft,
} from './form-helpers';
import type { PageWindow } from './page-dom';

const STREAMERS: PickerStreamer[] = [
  { slug: 'mizuki', display_name: '浠Mizuki', avatar_url: '', group: '子午計畫' },
  { slug: 'gabu', display_name: 'Gabu ch. 加百利 珈咘', avatar_url: '', group: '個人勢' },
  { slug: 'shio', display_name: '汐Seki', avatar_url: '', group: '' },
];

const PAGE = renderVodPage('test-site-key', STREAMERS, 'N', DEFAULT_TOOL_ORIGINS);
const PAGE_URL = 'https://nova.oshi.tw/vod';

const withPage = pageRunner(PAGE, PAGE_URL);
/** The page under `/vod?resend=<id>`, as 重新提交 on the status page opens it. */
const resending = (id: string): ReturnType<typeof pageRunner> => pageRunner(PAGE, `${PAGE_URL}?resend=${id}`);

/** The control of the form that sends `name`, whatever kind of control it is. */
function named(doc: Doc, name: string): Field {
  const form = byId(doc, 'vod-form') as unknown as { elements: { namedItem(name: string): unknown } };
  return must(form.elements.namedItem(name) as Field | null, `the form's ${name}`);
}

/** Chooses a VTuber as a visitor does: a press on the button, then on the option. */
function choose(doc: Doc, slug: string): void {
  byId(doc, 'picker-button').click();
  byId(doc, `picker-opt-${slug}`).click();
}

/** Types a URL and leaves the field. */
function enterUrl(win: PageWindow, doc: Doc, url: string): void {
  type(win, named(doc, 'video_url'), url);
  leave(win, named(doc, 'video_url'));
}

// --- Nova, as the page sees it -----------------------------------------------------------------------

/** What `/vod/api/check` says of a video nobody has sent. */
const NOTHING_ON_FILE = { exists: false, archived: false };

/** One lookup, by its path and what it asks for. */
interface Lookup {
  path: string;
  slug: string | null;
  videoId: string | null;
}

/** How Nova answers; each may be replaced while the page is open. */
interface Answers {
  check(lookup: Lookup): Answer;
  current(lookup: Lookup): Answer;
  info(lookup: Lookup): Answer;
  submit(body: Record<string, unknown>): Answer;
}

interface Nova extends Answers {
  /** Every lookup, in order. */
  lookups: Lookup[];
  /** Every request to `/vod/api/submit`, in order. */
  submits: Array<{ init: RequestInit | undefined; body: Record<string, unknown> }>;
  fetch(url: string, init?: RequestInit): Promise<Response>;
}

/**
 * A Nova for the page's `fetch`. Unless `answers` says otherwise it has nothing on file and no list, knows
 * nothing of a video, and refuses every submission as `no_changes`, which leaves the form as it was.
 */
function novaWith(answers: Partial<Answers> = {}): Nova {
  const nova: Nova = {
    check: () => json(200, NOTHING_ON_FILE),
    current: () => json(200, { archived: false, text: '' }),
    info: () => json(200, { title: '', thumbnail: '', date: '' }),
    submit: () => json(422, { error: 'no_changes' }),
    ...answers,
    lookups: [],
    submits: [],
    async fetch(url, init) {
      const { pathname, searchParams } = new URL(url, PAGE_URL);
      if (pathname === '/vod/api/submit') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        nova.submits.push({ init, body });
        return nova.submit(body);
      }
      const asked = searchParams.get('url') ?? '';
      const lookup = { path: pathname, slug: searchParams.get('streamer_slug'), videoId: parseYoutubeVideoUrl(asked)?.videoId ?? null };
      nova.lookups.push(lookup);
      if (pathname === '/vod/api/check') return nova.check(lookup);
      if (pathname === '/vod/api/current') return nova.current(lookup);
      if (pathname === '/vod/api/video-info') return nova.info(lookup);
      throw new Error(`the page asked for ${url}`);
    },
  };
  return nova;
}

/** The lookups of one path so far. */
const lookupsOf = (nova: Nova, path: string): Lookup[] => nova.lookups.filter((lookup) => lookup.path === path);

const songsField = (doc: Doc): Field => byId(doc, 'songs-textarea') as Field;

/** The rows of the songs table, each as the texts of its cells. */
const rowsOf = (doc: Doc): string[][] =>
  all(doc, '#songs-tbody > tr').map((row) => (Array.from(row.children) as El[]).map((cell) => cell.textContent));
/** What the 檢查 cell of each row says, a list per row. */
const checksOf = (doc: Doc): string[][] =>
  all(doc, '#songs-tbody > tr').map((row) => (Array.from(row.querySelectorAll('.song-checks > .pill')) as El[]).map((pill) => pill.textContent));

// --- What the browser keeps --------------------------------------------------------------------------

const DRAFT = 'nova:draft:vod';
const { draftOf, goAway } = draftStorage(DRAFT);

const VIDEO = 'abc-DEF_123';
const OTHER = 'xyz-UVW_789';
const watch = (videoId: string): string => `https://www.youtube.com/watch?v=${videoId}`;
const thumb = (videoId: string): string => `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
const R1 = '1'.repeat(64);
const R2 = '2'.repeat(64);
const LIST = '01. 0:01:40 ~ 0:05:00 Song A / Artist A';

const ARCHIVED = { exists: true, archived: true, count: 1, hasApproved: true, pendingCount: 0, rejectedCount: 0 };

/** A Nova that has `VIDEO` and `OTHER` in the archive, each with a list of its own unless `answers` says otherwise. */
const archive = (answers: Partial<Answers> = {}): Nova =>
  novaWith({
    check: () => json(200, ARCHIVED),
    current: ({ videoId }) => json(200, videoId === VIDEO ? { archived: true, text: LIST, revision: R1 } : { archived: false, text: '' }),
    ...answers,
  });

/** Fills in all that a submission needs, and passes Turnstile. */
function fillIn(win: PageWindow, doc: Doc, songs = LIST): void {
  choose(doc, 'mizuki');
  enterUrl(win, doc, watch(VIDEO));
  type(win, songsField(doc), songs);
  passTurnstile(doc);
}

/** What the visitor has typed since: a draft that has nothing to do with `OWN`. */
const TYPED = { streamer_slug: 'mizuki', video_url: watch(VIDEO), stream_title: '新的歌回', stream_date: '', submitter_note: '', songs: LIST };

/** What was sent as `OWN`. */
const SENT = {
  streamer_slug: 'gabu',
  video_url: watch(OTHER),
  stream_title: '退回的歌回',
  stream_date: '2026-08-01',
  submitter_note: '前半段是雜談',
  songs: '0:01:00 ~ 0:04:00 Old Song / Old Artist',
};
const OWN_ID = 'vod-0123abcd';
const OWN = {
  id: OWN_ID,
  kind: 'vod',
  correction: false,
  addedAt: 1766400000000,
  source: 'own',
  vtuber: { slug: 'gabu', name: 'Gabu ch. 加百利 珈咘' },
  label: '退回的歌回',
  songCount: 1,
  videoId: OTHER,
  resend: SENT,
  resentAs: null,
};

const NEW_ID = 'vod-89abcdef';
const taken = (kind: 'new' | 'correction' = 'new', id = NEW_ID): Response => json(201, { id, kind });

/** The values of the fields that a visitor fills in, by name. */
const fieldsOf = (doc: Doc): Record<string, string> => Object.fromEntries(Object.keys(SENT).map((name) => [name, named(doc, name).value]));

// --- What the page sends -----------------------------------------------------------------------------

/**
 * The submit body is the contract with POST /vod/api/submit. This guards the rewrite of the page, so it fills
 * the form by the names of its controls and holds the keys and values the page has always sent: the texts
 * trimmed, every line the parser reads (one with no title too) in time order, `thumbnail_url` once YouTube has
 * given one, and `base_revision` for a loaded list, while the VTuber and the video are the ones it was loaded for.
 */
async function testRequestBodyUnchanged(): Promise<void> {
  const nova = novaWith();

  // Typed by hand, with nothing from YouTube.
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    type(win, named(doc, 'streamer_slug'), 'mizuki', 'change');
    type(win, named(doc, 'video_url'), `  https://youtu.be/${VIDEO}?si=x  `);
    leave(win, named(doc, 'video_url'));
    type(win, named(doc, 'stream_title'), '  歌回 #1  ');
    type(win, named(doc, 'stream_date'), '2026-09-01');
    type(win, named(doc, 'submitter_note'), '  前半段是雜談 ');
    type(win, songsField(doc), '02. 1:05:00 Song B / Artist B\n0:10:00 / D / W\n01. 0:01:40 ~ 0:05:00 Song A / Artist A\n1:10:00 Song C');
    passTurnstile(doc);

    await submitOnce(nova, doc);
    const { init, body } = nova.submits[0];
    assert(init?.method === 'POST', 'the form is sent by POST');
    deepStrictEqual(plain(init?.headers), { 'Content-Type': 'application/json' });
    deepStrictEqual(body, {
      streamer_slug: 'mizuki',
      video_url: `https://youtu.be/${VIDEO}?si=x`,
      stream_title: '歌回 #1',
      stream_date: '2026-09-01',
      submitter_note: '前半段是雜談',
      songs: [
        { song_title: 'Song A', original_artist: 'Artist A', start_timestamp: '0:01:40', end_timestamp: '0:05:00' },
        { song_title: '', original_artist: 'D / W', start_timestamp: '0:10:00', end_timestamp: '1:05:00' },
        { song_title: 'Song B', original_artist: 'Artist B', start_timestamp: '1:05:00', end_timestamp: '1:10:00' },
        { song_title: 'Song C', original_artist: '', start_timestamp: '1:10:00', end_timestamp: null },
      ],
      turnstile_token: 'tok',
    });
  });

  // A list loaded from the archive, with a video YouTube knows and the optional fields left alone.
  const loaded = novaWith({
    check: () => json(200, { exists: true, archived: true, count: 1, hasApproved: true, pendingCount: 0, rejectedCount: 0 }),
    current: () => json(200, { archived: true, text: LIST, revision: R1 }),
    info: ({ videoId }) => json(200, { title: `歌回 ${videoId}`, thumbnail: thumb(String(videoId)), date: '' }),
  });
  await withPage({ fetch: loaded.fetch }, async ({ win, doc }) => {
    /** Names a VTuber and a video, and waits for what YouTube says of the video. */
    const turnTo = async (slug: string, url: string): Promise<void> => {
      type(win, named(doc, 'streamer_slug'), slug, 'change');
      const field = named(doc, 'video_url');
      type(win, field, url);
      const before = lookupsOf(loaded, '/vod/api/video-info').length;
      leave(win, field);
      // The page asks about a video once, so for one it knows there may be no request to wait for.
      await waitFor(() => lookupsOf(loaded, '/vod/api/check').at(-1)?.slug === slug, 'the check');
      if (lookupsOf(loaded, '/vod/api/video-info').length > before) await new Promise((resolve) => setTimeout(resolve, 10));
    };

    await turnTo('mizuki', watch(VIDEO));
    await waitFor(() => named(doc, 'stream_title').value !== '', 'the title from YouTube');
    byId(doc, 'load-current-btn').click();
    await waitFor(() => songsField(doc).value === LIST, 'the loaded list');
    passTurnstile(doc, 'another-token');
    const expected = {
      streamer_slug: 'mizuki',
      video_url: watch(VIDEO),
      stream_title: `歌回 ${VIDEO}`,
      stream_date: '',
      submitter_note: '',
      songs: [{ song_title: 'Song A', original_artist: 'Artist A', start_timestamp: '0:01:40', end_timestamp: '0:05:00' }],
      turnstile_token: 'another-token',
      thumbnail_url: thumb(VIDEO),
    };
    deepStrictEqual(await submitOnce(loaded, doc), { ...expected, base_revision: R1 });

    await turnTo('mizuki', watch(OTHER));
    const ofOther = { ...expected, video_url: watch(OTHER), stream_title: `歌回 ${OTHER}`, thumbnail_url: thumb(OTHER) };
    deepStrictEqual(await submitOnce(loaded, doc), ofOther, 'another video sends its own title, and no revision');
    await turnTo('gabu', watch(VIDEO));
    const asGabu = await submitOnce(loaded, doc);
    assert(asGabu.streamer_slug === 'gabu' && !('base_revision' in asGabu), 'nor does another VTuber');
    await turnTo('mizuki', `https://www.youtube.com/live/${VIDEO}?feature=share`);
    assert((await submitOnce(loaded, doc)).base_revision === R1, 'the same video, written another way, sends it again');
  });
  console.log('the submit request carries the same keys and values as before');
}

// --- The VTuber and the video ------------------------------------------------------------------------

/**
 * What the form says of a video, for each answer /vod/api/check gives. The check answers alike whether the stream of
 * an approved VOD that is not archived is in the pipeline, rejected, excluded or deleted, so its sentence has to read
 * true for each (2026-11-18), and Nova takes a new submission in each.
 */
async function testUrlStates(): Promise<void> {
  const onFile = { exists: true, archived: false, count: 1, hasApproved: false, pendingCount: 0, rejectedCount: 0 };
  const cases: Array<[answer: object, pill: string, tone: string, sentence: string, state: string]> = [
    [ARCHIVED, '已收錄 · 可送出修正', 'info', '此 VOD 已收錄。若發現錯誤，可以送出修正', 'ok'],
    [{ ...onFile, hasApproved: true }, '已通過 · 尚未收錄', 'ok', '此 VOD 已通過審核，尚未收錄。若發現錯誤，可以重新提交', 'ok'],
    [{ ...onFile, count: 3, pendingCount: 2, rejectedCount: 1 }, '審核中 · 2 筆', 'warn', '此 VOD 已有 2 筆提交（審核中），你仍可提交新版本', 'warn'],
    [{ ...onFile, rejectedCount: 1 }, '先前未通過 · 可重新提交', 'danger', '此 VOD 先前的提交未通過，歡迎重新提交修正版本', 'warn'],
    [NOTHING_ON_FILE, '可提交', 'ok', '此 VOD 尚未被提交', 'ok'],
  ];
  for (const [answer, pill, tone, sentence, state] of cases) {
    const nova = novaWith({ check: () => json(200, answer) });
    await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
      enterUrl(win, doc, watch(VIDEO));
      await aMoment();
      assert(lookupsOf(nova, '/vod/api/check').length === 0, 'without a VTuber there is nothing to check');
      assert(!isShown(byId(doc, 'url-state')) && !isShown(byId(doc, 'archived-note')), 'and no state');

      choose(doc, 'mizuki');
      await waitFor(() => isShown(byId(doc, 'url-state')), `the state ${pill}`);
      deepStrictEqual(lookupsOf(nova, '/vod/api/check'), [{ path: '/vod/api/check', slug: 'mizuki', videoId: VIDEO }], 'the choice asks, once');
      assert(textOf(doc, 'url-pill') === pill, `the pill reads ${pill} (saw ${textOf(doc, 'url-pill')})`);
      assert(byId(doc, 'url-pill').className === `pill tone-${tone}`, `in ${tone} (saw ${byId(doc, 'url-pill').className})`);
      assert(textOf(doc, 'url-sentence') === sentence, `with ${sentence} (saw ${textOf(doc, 'url-sentence')})`);
      assert(textOf(doc, 'live-polite') === sentence, 'which is announced politely');
      assert(isShown(byId(doc, 'archived-note')) === (answer === ARCHIVED), 'only an archived VOD offers its list');
      assert(line(doc, 'url') === `${state} 影片連結：${pill}`, `送出前檢查 follows (saw ${line(doc, 'url')})`);

      const said = recordTextWrites(byId(doc, 'live-polite'));
      leave(win, named(doc, 'video_url'));
      await waitFor(() => lookupsOf(nova, '/vod/api/check').length === 2, 'the check, asked again');
      await aMoment();
      assert(said.length === 0, 'the same answer is not read out twice');
    });
  }
  console.log('the five answers of the check read as their pill and sentence');
}

/**
 * An answer speaks of the VTuber and the video it was asked for. One that comes after either has changed is dropped,
 * and what is shown goes as soon as the fields name something else, and is back when they come back.
 */
async function testAnswersBelongToWhatWasAsked(): Promise<void> {
  const check = heldAnswer();
  const info = heldAnswer();
  const late = novaWith({ check: () => check.answer, info: () => info.answer });
  await withPage({ fetch: late.fetch }, async ({ win, doc }) => {
    choose(doc, 'mizuki');
    enterUrl(win, doc, watch(VIDEO));
    assert(late.lookups.length === 2, 'the check and the video are asked for');
    type(win, named(doc, 'video_url'), watch(OTHER));
    check.give(json(200, ARCHIVED));
    info.give(json(200, { title: '別的影片', thumbnail: thumb(VIDEO), date: '2026-01-01' }));
    await aMoment();
    assert(!isShown(byId(doc, 'url-state')) && !isShown(byId(doc, 'archived-note')), 'a late check shows nothing');
    assert(!isShown(byId(doc, 'video-strip')) && named(doc, 'stream_title').value === '' && named(doc, 'stream_date').value === '', 'nor does a late video');
  });

  const answers = [heldAnswer(), heldAnswer()];
  const byVtuber = novaWith({ check: ({ slug }) => answers[slug === 'mizuki' ? 0 : 1].answer });
  await withPage({ fetch: byVtuber.fetch }, async ({ win, doc }) => {
    choose(doc, 'mizuki');
    enterUrl(win, doc, watch(VIDEO));
    choose(doc, 'gabu');
    answers[1].give(json(200, NOTHING_ON_FILE));
    await waitFor(() => isShown(byId(doc, 'url-state')), 'the answer for the second VTuber');
    answers[0].give(json(200, ARCHIVED));
    await aMoment();
    assert(textOf(doc, 'url-pill') === '可提交', 'the answer for the first one comes too late');
  });

  const nova = archive({ info: ({ videoId }) => json(200, { title: `歌回 ${videoId}`, thumbnail: thumb(String(videoId)), date: '' }) });
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    choose(doc, 'mizuki');
    enterUrl(win, doc, watch(VIDEO));
    await waitFor(() => isShown(byId(doc, 'archived-note')) && isShown(byId(doc, 'video-strip')), 'the answers');
    const asked = nova.lookups.length;
    const ofTheVideo = ['url-state', 'archived-note', 'video-strip'].map((id) => byId(doc, id));
    type(win, named(doc, 'video_url'), watch(OTHER));
    assert(ofTheVideo.every((part) => !isShown(part)), 'another URL takes all of it away at once');
    assert(line(doc, 'url') === 'ok 已貼上影片連結', `the link is there, and nothing is known of it (saw ${line(doc, 'url')})`);
    type(win, named(doc, 'video_url'), `https://youtu.be/${VIDEO}?si=x`);
    assert(ofTheVideo.every((part) => isShown(part)), 'the same video, written another way, brings it back');
    choose(doc, 'gabu');
    assert(!isShown(ofTheVideo[0]) && !isShown(ofTheVideo[1]) && isShown(ofTheVideo[2]), 'another VTuber takes the check away, not the video');
    assert(nova.lookups.length === asked + 1, 'and is asked about');
    type(win, named(doc, 'video_url'), '');
    assert(ofTheVideo.every((part) => !isShown(part)) && line(doc, 'url') === 'todo 貼上影片連結', 'an empty URL has nothing to show');
  });

  const slow = heldAnswer();
  const outrun = novaWith({ check: () => slow.answer, submit: () => taken() });
  await withPage({ fetch: outrun.fetch }, async ({ win, doc }) => {
    fillIn(win, doc);
    submitButton(doc).click();
    await waitFor(() => doc.querySelector('.receipt') !== null, 'the receipt');
    slow.give(json(200, ARCHIVED));
    await aMoment();
    assert(textOf(doc, 'live-polite') === '', 'nor is one read out over the receipt');
  });
  console.log('an answer is dropped once the VTuber or the URL has changed, and shown only for its own');
}

async function testVideoStrip(): Promise<void> {
  const nova = novaWith({ info: () => json(200, { title: '【歌回】一月', thumbnail: thumb(VIDEO), date: '2026-01-12' }) });
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    const strip = byId(doc, 'video-strip');
    const image = must(strip.querySelector('img') as El | null, 'the thumbnail');
    const tile = must(image.nextElementSibling as El | null, 'the tile beside it');
    enterUrl(win, doc, watch(VIDEO));
    await waitFor(() => isShown(strip), 'the strip');
    assert(strip.textContent.includes('已從 YouTube 帶入') && strip.textContent.includes('【歌回】一月') && strip.textContent.includes('2026-01-12'), 'it names the video and its date');
    assert(image.getAttribute('src') === thumb(VIDEO) && isShown(image) && !isShown(tile), 'with its picture');
    assert(named(doc, 'stream_title').value === '【歌回】一月' && named(doc, 'stream_date').value === '2026-01-12', 'the empty fields take both');

    image.dispatchEvent(new win.Event('error'));
    assert(!isShown(image) && isShown(tile), 'a picture that does not load gives way to a tile');

    type(win, named(doc, 'stream_title'), '');
    leave(win, named(doc, 'video_url'));
    await aMoment();
    assert(lookupsOf(nova, '/vod/api/video-info').length === 1, 'a video is asked about once');
    assert(named(doc, 'stream_title').value === '', 'so a title the visitor took out stays out');
  });

  // What the visitor has typed stays, and only YouTube's own hosts give a picture.
  const elsewhere = novaWith({ info: () => json(200, { title: '標題', thumbnail: 'https://i.ytimg.com.example.com/x.jpg', date: '2026-01-12' }) });
  await withPage({ fetch: elsewhere.fetch }, async ({ win, doc }) => {
    type(win, named(doc, 'stream_title'), '我的標題');
    type(win, named(doc, 'stream_date'), '2026-02-02');
    enterUrl(win, doc, watch(VIDEO));
    await waitFor(() => isShown(byId(doc, 'video-strip')), 'the strip');
    const image = must(doc.querySelector('#video-strip img') as El | null, 'the thumbnail');
    assert(!image.hasAttribute('src') && !isShown(image) && isShown(image.nextElementSibling as El), 'a picture from elsewhere is not loaded');
    assert(named(doc, 'stream_title').value === '我的標題' && named(doc, 'stream_date').value === '2026-02-02', 'typed fields are left alone');
  });

  // YouTube says nothing of a private video, and Nova may fail: no strip, and a failure is asked again.
  let failing = true;
  const later = novaWith({ info: () => (failing ? json(502, { error: 'x' }) : json(200, { title: '標題', thumbnail: '', date: '' })) });
  await withPage({ fetch: later.fetch }, async ({ win, doc }) => {
    enterUrl(win, doc, watch(VIDEO));
    await aMoment();
    assert(!isShown(byId(doc, 'video-strip')), 'a failed lookup shows nothing');
    failing = false;
    leave(win, named(doc, 'video_url'));
    await waitFor(() => isShown(byId(doc, 'video-strip')), 'the strip at the next try');
  });
  // What is known of one video never goes along with another.
  const partly = novaWith({ info: ({ videoId }) => (videoId === VIDEO ? json(200, { title: '標題', thumbnail: thumb(VIDEO), date: '' }) : json(502, { error: 'x' })) });
  await withPage({ fetch: partly.fetch }, async ({ win, doc }) => {
    fillIn(win, doc);
    await waitFor(() => isShown(byId(doc, 'video-strip')), 'the strip');
    assert((await submitOnce(partly, doc)).thumbnail_url === thumb(VIDEO), 'the thumbnail goes along');
    enterUrl(win, doc, watch(OTHER));
    await aMoment();
    assert(!('thumbnail_url' in (await submitOnce(partly, doc))), 'but not with a video it does not show');
  });
  const blank = novaWith();
  await withPage({ fetch: blank.fetch }, async ({ win, doc }) => {
    enterUrl(win, doc, watch(VIDEO));
    await aMoment();
    assert(lookupsOf(blank, '/vod/api/video-info').length === 1 && !isShown(byId(doc, 'video-strip')), 'a video YouTube says nothing of has no strip');
  });
  console.log('the video strip shows what YouTube says, and fills only empty fields');
}

async function testUnreadableUrl(): Promise<void> {
  const nova = novaWith({ check: () => json(500, { error: 'x' }) });
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    const url = named(doc, 'video_url');
    choose(doc, 'mizuki');
    leave(win, url);
    await aMoment();
    assert(all(doc, '.field-error').length === 0, 'an empty field that is left says nothing yet');

    const said = recordTextWrites(byId(doc, 'live-polite'));
    const timesSaid = (): number => said.filter((text) => text === '無效的 YouTube 影片網址').length;
    enterUrl(win, doc, 'https://example.com/x');
    await waitFor(() => all(doc, '.field-error').length === 1, 'the error');
    const error = byId(doc, 'video-url-error');
    assert(error.textContent === '無效的 YouTube 影片網址' && error.parentElement === url.closest('.field'), 'the error is under the field');
    assert(url.getAttribute('aria-invalid') === 'true', 'which is marked');
    assert(nova.lookups.length === 0, 'Nova is asked nothing');
    assert(!isShown(byId(doc, 'url-state')) && line(doc, 'url') === 'todo 貼上影片連結', 'and there is no state');
    assert(timesSaid() === 1 && textOf(doc, 'live-alert') === '', 'focus has moved on, so it is said, politely');
    leave(win, url);
    await aMoment();
    assert(timesSaid() === 1, 'an error that is still there is no news');
    enterUrl(win, doc, 'https://example.com/y');
    await waitFor(() => timesSaid() === 2, 'the next one to be said');

    type(win, url, watch(VIDEO));
    assert(all(doc, '.field-error').length === 0, 'typing takes the error away');
    leave(win, url);
    await aMoment();
    assert(lookupsOf(nova, '/vod/api/check').length === 1, 'a readable URL is checked');
    assert(!isShown(byId(doc, 'url-state')) && line(doc, 'url') === 'ok 已貼上影片連結', 'a check that fails shows no state');
  });
  console.log('a URL Nova cannot read shows its error and asks nothing; a check that fails shows nothing');
}

/**
 * Pressing something takes focus out of the URL field first, and a click is aimed again when it comes: whatever has
 * moved in between takes it. So neither the URL's error nor an answer may move the page while a press is going on.
 */
async function testNothingMovesUnderAPress(): Promise<void> {
  const nova = archive({ info: () => json(200, { title: '標題', thumbnail: '', date: '' }) });
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    const button = submitButton(doc);
    const url = named(doc, 'video_url');
    choose(doc, 'mizuki');
    type(win, url, 'https://example.com/x');
    pointer(win, button, 'pointerdown');
    leave(win, url);
    await aMoment();
    assert(all(doc, '.field-error').length === 0, 'the error waits while the button is down');
    pointer(win, button, 'pointerup');
    await aMoment();
    assert(all(doc, '.field-error').length === 0, 'and until its click has come');
    let errorsAtTheClick = -1;
    byId(doc, 'picker-button').addEventListener('click', () => {
      errorsAtTheClick = all(doc, '.field-error').length;
    });
    clickOn(win, byId(doc, 'picker-button'));
    assert(errorsAtTheClick === 0, 'the click itself still finds the page as it was');
    await waitFor(() => all(doc, '.field-error').length === 1, 'the error after it');

    // The answers to a readable URL wait in the same way, and a scroll (the browser takes the pointer over) ends a press.
    type(win, url, watch(VIDEO));
    leave(win, url);
    pointer(win, button, 'pointerdown');
    await aMoment();
    assert(nova.lookups.length === 2, 'both lookups are out');
    assert(!isShown(byId(doc, 'url-state')) && !isShown(byId(doc, 'video-strip')), 'their answers wait for the press');
    button.dispatchEvent(new win.Event('pointercancel', { bubbles: true }));
    await waitFor(() => isShown(byId(doc, 'url-state')) && isShown(byId(doc, 'video-strip')), 'the answers after it');
  });

  // So does a list that was asked for, and the answer to a submission.
  const refusing = archive({ submit: () => json(400, { error: '無效的 VTuber' }) });
  await withPage({ fetch: refusing.fetch }, async ({ win, doc }) => {
    choose(doc, 'mizuki');
    enterUrl(win, doc, watch(VIDEO));
    await waitFor(() => isShown(byId(doc, 'archived-note')), 'the offer');
    byId(doc, 'load-current-btn').click();
    pointer(win, byId(doc, 'picker-button'), 'pointerdown');
    await aMoment();
    assert(rowsOf(doc).length === 0 && !isShown(byId(doc, 'correction-tag')), 'the list waits for the press');
    clickOn(win, byId(doc, 'picker-button'));
    await waitFor(() => rowsOf(doc).length === 1, 'the list after it');

    passTurnstile(doc);
    submitButton(doc).click();
    pointer(win, byId(doc, 'picker-button'), 'pointerdown');
    await aMoment();
    assert(refusing.submits.length === 1 && !isShown(byId(doc, 'refusal-note')), 'the refusal waits too');
    clickOn(win, byId(doc, 'picker-button'));
    await waitFor(() => isShown(byId(doc, 'refusal-note')), 'the refusal after it');
  });

  // A press that never ends in a click (a drag, a release the page does not hear of) holds nothing up for good.
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    choose(doc, 'mizuki');
    type(win, named(doc, 'video_url'), 'https://example.com/x');
    const timers = recordTimers(win);
    pointer(win, submitButton(doc), 'pointerdown');
    leave(win, named(doc, 'video_url'));
    await aMoment();
    assert(timers.length === 1 && timers[0].delay >= 1000, 'a press is given time');
    pointer(win, submitButton(doc), 'pointerup');
    assert(timers.length === 2 && timers[1].delay < 1000, 'and its click a little more');
    assert(all(doc, '.field-error').length === 0, 'nothing has moved yet');
    timers[1].run();
    await waitFor(() => all(doc, '.field-error').length === 1, 'the error once no click came');
  });
  console.log('nothing the page shows by itself moves it while a press is going on');
}

// --- The songs ---------------------------------------------------------------------------------------

/** An untitled line, one that ends before it starts, one with no artist and one sent twice, out of order. */
const TROUBLED = [
  '0:05:00 ~ 0:06:00 song a / ARTIST A',
  '0:02:00 ~ 0:01:30 Song A / Artist A',
  '0:00:10 ~ 0:01:00 / 只有原唱',
  '0:03:00 ~ 0:04:00 Song B',
].join('\n');

async function testParsedTableChecks(): Promise<void> {
  const nova = novaWith();
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    fillIn(win, doc, TROUBLED);
    deepStrictEqual(rowsOf(doc).map((cells) => cells.slice(0, 5)), [
      ['1', '—', '只有原唱', '0:10', '1:00'],
      ['2', 'Song A', 'Artist A', '2:00', '1:30'],
      ['3', 'Song B', '—', '3:00', '4:00'],
      ['4', 'song a', 'ARTIST A', '5:00', '6:00'],
    ]);
    deepStrictEqual(checksOf(doc), [['沒有歌名（會略過）'], ['結束不晚於開始'], ['缺原唱'], ['與第 2 首重複']]);
    deepStrictEqual(
      all(doc, '#songs-tbody .pill').map((pill) => pill.className),
      ['pill tone-warn', 'pill tone-danger', 'pill tone-warn', 'pill tone-warn'],
    );
    deepStrictEqual(
      all(doc, '#songs-summary > .pill').map((pill) => `${pill.className} ${pill.textContent}`),
      ['pill tone-ok 已解析 3 首', 'pill tone-warn 3 個提醒', 'pill tone-danger 1 個錯誤'],
    );
    assert(textOf(doc, 'songs-summary').endsWith('確認歌名、原唱與時間無誤後再提交'), 'with what to do next');
    assert(textOf(doc, 'mobile-summary') === '3 首 · 1 個錯誤', 'the phone bar sums it up');
    assert(line(doc, 'songs') === 'ok 已解析 3 首' && line(doc, 'warnings') === 'error 1 個錯誤需要修正', '送出前檢查 follows');

    submitButton(doc).click();
    await aMoment();
    assert(nova.submits.length === 0, 'a list Nova would refuse is not sent');
    assert(textOf(doc, 'live-alert') === '有 1 首的結束時間不晚於開始時間', 'which is announced');
    assert(doc.activeElement === doc.querySelectorAll('#songs-tbody .song-checks')[1], 'focus goes to the first such row');

    // Put right, the warnings that are left do not hold it back.
    type(win, songsField(doc), TROUBLED.replace('0:01:30', '0:02:30'));
    assert(line(doc, 'warnings') === 'warn 3 個提醒', `only warnings are left (saw ${line(doc, 'warnings')})`);
    assert(all(doc, '#songs-summary > .pill').length === 2, 'and no error');
    const body = await submitOnce(nova, doc);
    assert((body.songs as unknown[]).length === 4, 'every line the parser read goes along, the untitled one too');
  });
  console.log('the table checks each row, and a row that ends before it starts holds the form back');
}

async function testTableRows(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    const box = byId(doc, 'songs-table');
    const empty = textOf(doc, 'songs-summary');
    assert(empty === '貼上時間戳後，解析出的歌曲會顯示在這裡' && !isShown(box), 'with nothing to show there is a sentence and no table');
    assert(textOf(doc, 'mobile-summary') === '0 首 · 0 個提醒', 'the phone bar starts at none');

    const hostile = '<img src=x onerror=alert(1)>';
    type(win, songsField(doc), `1:02:03 ${hostile} / <b>x</b>\n0:00:30 Song / Artist`);
    assert(isShown(box), 'a line that reads shows the table');
    deepStrictEqual(rowsOf(doc), [
      ['1', 'Song', 'Artist', '0:30', '1:02:03', ''],
      ['2', hostile, '<b>x</b>', '1:02:03', '—', ''],
    ]);
    assert(doc.querySelector('#songs-tbody img, #songs-tbody b') === null, 'what was typed is text, never markup');
    // A stacked table loses its meaning in a browser unless every part names its role.
    assert(box.classList.contains('table') && box.classList.contains('table-stack') && box.getAttribute('role') === 'table', 'the table stacks on a phone');
    assert(all(doc, '#songs-table > thead, #songs-table > tbody').every((group) => group.getAttribute('role') === 'rowgroup'), 'its groups');
    assert(all(doc, '#songs-table tr').every((row) => row.getAttribute('role') === 'row'), 'its rows');
    assert(all(doc, '#songs-tbody td').every((cell) => cell.getAttribute('role') === 'cell'), 'and its cells say what they are');
    assert(
      all(doc, '#songs-summary > .pill').map((pill) => `${pill.className} ${pill.textContent}`).join() === 'pill tone-ok 已解析 2 首,pill 0 個提醒',
      'nothing to warn about has no colour',
    );
    assert(line(doc, 'warnings') === 'ok 沒有提醒', '送出前檢查 says so');

    type(win, songsField(doc), '只是一行字');
    assert(!isShown(box) && textOf(doc, 'songs-summary') === empty, 'text with no time in it is back to the sentence');
    assert(line(doc, 'songs') === 'todo 貼上時間戳' && line(doc, 'warnings') === 'todo 貼上後自動檢查', 'and to a list to paste');
  });
  console.log('the table shows the lines in time order, as text, with its roles named');
}

/** Records the timers that the page clears from now on, by id: for one of `recordTimers`, its place in the list, from 1. */
function recordClears(win: PageWindow): unknown[] {
  const cleared: unknown[] = [];
  Object.defineProperty(win, 'clearTimeout', { value: (id: unknown) => cleared.push(id), configurable: true });
  return cleared;
}

async function testSummaryWaitsForThePause(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    const said = recordTextWrites(byId(doc, 'live-polite'));
    const timers = recordTimers(win);
    const cleared = recordClears(win);
    const summaries = (): number[] => timers.flatMap(({ delay }, at) => (delay === 1000 ? [at] : []));

    type(win, songsField(doc), '0:01:00 A / a');
    type(win, songsField(doc), '0:01:00 A / a\n0:02:00 B');
    assert(said.length === 0, 'typing says nothing');
    assert(summaries().length === 2 && cleared.includes(summaries()[0] + 1), 'each key starts the wait again');
    timers[summaries()[1]].run();
    assert(said.filter(Boolean).join() === '已解析 2 首，1 個提醒', `then the summary is said once (saw ${said.filter(Boolean).join()})`);

    type(win, songsField(doc), '');
    assert(summaries().length === 2, 'an empty field has no summary to say');
  });

  // What is typed while the request is out is not read out over the receipt.
  const answer = heldAnswer();
  await withPage({ fetch: novaWith({ submit: () => answer.answer }).fetch }, async ({ win, doc }) => {
    fillIn(win, doc);
    submitButton(doc).click();
    const timers = recordTimers(win);
    const cleared = recordClears(win);
    type(win, songsField(doc), `${LIST}\n0:06:00 Song B / Artist B`);
    assert(timers.some(({ delay }) => delay === 1000), 'a summary is due');
    answer.give(taken());
    await waitFor(() => doc.querySelector('.receipt') !== null, 'the receipt');
    const said = recordTextWrites(byId(doc, 'live-polite'));
    timers.forEach(({ run }, at) => {
      if (!cleared.includes(at + 1)) run();
    });
    assert(said.length === 0, `but not once the form has gone (saw ${said.join()})`);
  });
  console.log('the summary is announced a second after the last input, while the form is there');
}

// --- 載入目前歌單 -------------------------------------------------------------------------------------

const REPLACE = '要用目前歌單取代欄位裡的內容嗎？';

async function testLoadAsksInPage(): Promise<void> {
  const nova = archive();
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    let nativeQuestions = 0;
    win.confirm = (): boolean => {
      nativeQuestions += 1;
      return true;
    };
    choose(doc, 'mizuki');
    enterUrl(win, doc, watch(VIDEO));
    await waitFor(() => isShown(byId(doc, 'archived-note')), 'the offer');
    assert(textOf(doc, 'archived-note').includes('此 VOD 已收錄。若發現錯誤，可以送出修正'), 'which says why');
    const button = byId(doc, 'load-current-btn');
    assert(button.textContent === '載入目前歌單', 'and what the button does');

    type(win, songsField(doc), '我打到一半的歌單');
    button.click();
    await waitFor(() => question(doc) !== null, 'the question');
    const pop = must(question(doc), 'the question');
    assert(pop.querySelector('p')?.textContent === REPLACE, 'it asks before it replaces');
    assert(doc.activeElement === buttonLabelled(pop, '取消'), 'with focus on the safe answer');
    await answerQuestion(doc, REPLACE, '取消');
    await aMoment();
    assert(lookupsOf(nova, '/vod/api/current').length === 0, '取消 loads nothing');
    assert(songsField(doc).value === '我打到一半的歌單' && !isShown(byId(doc, 'correction-tag')), 'and changes nothing');
    assert(doc.activeElement === button, 'focus is back on the button');

    button.click();
    await answerQuestion(doc, REPLACE, '取代');
    await waitFor(() => songsField(doc).value === LIST, 'the list');
    deepStrictEqual(lookupsOf(nova, '/vod/api/current'), [{ path: '/vod/api/current', slug: 'mizuki', videoId: VIDEO }], 'asked for once');
    assert(rowsOf(doc).length === 1, 'the table shows it');
    assert(isShown(byId(doc, 'correction-tag')) && textOf(doc, 'correction-tag') === '修正', 'the form is a correction now');
    assert(textOf(doc, 'submit-label') === '送出修正' && labels(doc) === '送出修正,送出修正', 'and both buttons say so');
    assert(nativeQuestions === 0, 'the browser asked nothing');

    // The question is about this video: with another one in the field it is declined, not left for later.
    button.click();
    await waitFor(() => question(doc) !== null, 'the question');
    type(win, named(doc, 'video_url'), watch(OTHER));
    assert(question(doc) === null, 'the question goes with the video');
    type(win, named(doc, 'video_url'), watch(VIDEO));
    assert(isShown(byId(doc, 'archived-note')) && question(doc) === null, 'and does not come back with it');
    await aMoment();
    assert(lookupsOf(nova, '/vod/api/current').length === 1, 'nor was it taken for a yes');

    // Nothing to lose, nothing to ask.
    type(win, songsField(doc), '  \n ');
    await waitFor(() => draftOf(win)?.fields.songs === '  \n ', 'the draft of what was typed');
    button.click();
    await waitFor(() => songsField(doc).value === LIST, 'the list again');
    assert(question(doc) === null, 'a blank field is filled without a question');
    win.dispatchEvent(new win.Event('pagehide'));
    const draft = must(draftOf(win), 'the draft');
    assert(draft.fields.songs === LIST, 'a loaded list goes into the draft like a typed one');
    deepStrictEqual(draft.extra, { revision: { slug: 'mizuki', videoId: VIDEO, revision: R1 }, resendOf: null }, 'with its revision');
  });
  console.log('載入目前歌單 asks in the page before it replaces anything');
}

/** One load at a time, for what the fields say when it starts, and over nothing the visitor has not agreed to lose. */
async function testLoadKeepsWhatWasTyped(): Promise<void> {
  let list = heldAnswer();
  const nova = archive({ current: () => list.answer });
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    choose(doc, 'mizuki');
    enterUrl(win, doc, watch(VIDEO));
    await waitFor(() => isShown(byId(doc, 'archived-note')), 'the offer');
    const button = byId(doc, 'load-current-btn');
    button.focus();
    button.click();
    button.click();
    await aMoment();
    assert(lookupsOf(nova, '/vod/api/current').length === 1, 'a second press sends no second request');
    assert(isBusy(button) && doc.activeElement === button, 'the button waits, and keeps focus');
    type(win, songsField(doc), '0:09:00 Typed / Meanwhile');
    list.give(json(200, { archived: true, text: LIST, revision: R1 }));
    await answerQuestion(doc, REPLACE, '取消');
    await aMoment();
    assert(songsField(doc).value === '0:09:00 Typed / Meanwhile' && labels(doc) === '提交 VOD,提交 VOD', 'what was typed while the list was on its way stays');
    assert(!isBusy(button), 'and the button can be pressed again');

    // The VTuber or the video changed while the list was on its way: it is not theirs.
    list = heldAnswer();
    type(win, songsField(doc), '');
    button.click();
    await waitFor(() => lookupsOf(nova, '/vod/api/current').length === 2, 'the request');
    type(win, named(doc, 'video_url'), watch(OTHER));
    list.give(json(200, { archived: true, text: LIST, revision: R1 }));
    await aMoment();
    assert(songsField(doc).value === '' && question(doc) === null, 'a list for a video that has changed is dropped');
    assert(!isShown(byId(doc, 'refusal-note')), 'without a word');
  });
  console.log('a loaded list never lands on what was typed meanwhile, nor under another video');
}

/**
 * The revision goes with a submission for the video it was loaded for, however its URL reads by then: it is kept
 * under the id Nova reads. A load that finds no list for that video forgets it, one for another video leaves it, and
 * one that fails changes nothing.
 */
async function testRevisionFollowsTheVideo(): Promise<void> {
  const lists = new Map([[VIDEO, { text: LIST, revision: R1 }]]);
  let failing = false;
  const nova = archive({
    current: ({ videoId }) => {
      if (failing) return json(500, { error: 'x' });
      const list = lists.get(String(videoId));
      return json(200, list ? { archived: true, ...list } : { archived: false, text: '' });
    },
  });
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    const note = byId(doc, 'refusal-note');
    const load = async (url: string): Promise<void> => {
      enterUrl(win, doc, url);
      type(win, songsField(doc), '');
      const before = lookupsOf(nova, '/vod/api/current').length;
      byId(doc, 'load-current-btn').click();
      await waitFor(() => lookupsOf(nova, '/vod/api/current').length === before + 1, 'the request');
      await aMoment();
    };
    const submit = async (url: string): Promise<Record<string, unknown>> => {
      enterUrl(win, doc, url);
      if (songsField(doc).value === '') type(win, songsField(doc), LIST);
      return submitOnce(nova, doc);
    };
    choose(doc, 'mizuki');
    passTurnstile(doc);

    await load(`https://www.youtube.com/watch?v=${VIDEO}&t=120s`);
    assert(songsField(doc).value === LIST, 'the list is in the field');
    const respellings = [
      `https://youtu.be/${VIDEO}`,
      `https://youtu.be/${VIDEO}?si=x`,
      `https://www.youtube.com/watch?v=${VIDEO}`,
      `https://www.youtube.com/watch?si=x&v=${VIDEO}`,
      `https://www.youtube.com/live/${VIDEO}`,
    ];
    for (const url of respellings) assert((await submit(url)).base_revision === R1, `${url} is the video that was loaded`);
    assert(!('base_revision' in (await submit(watch(OTHER)))), 'another video sends no revision');

    await load(watch(OTHER));
    assert(isShown(note) && textOf(doc, 'refusal-text') === '這支影片還沒有收錄的歌單', 'the other video has no list');
    assert(note.classList.contains('tone-neutral') && textOf(doc, 'live-polite') === '這支影片還沒有收錄的歌單', 'which is said quietly');
    assert((await submit(watch(VIDEO))).base_revision === R1, 'and leaves the revision of the first');

    failing = true;
    await load(watch(VIDEO));
    assert(textOf(doc, 'refusal-text') === '無法載入目前歌單，請稍後再試' && note.classList.contains('tone-neutral'), 'a load that fails says so');
    assert(!isShown(byId(doc, 'reload-current-btn')), 'beside the button that was pressed, not with a second one');
    assert((await submit(watch(VIDEO))).base_revision === R1, 'and changes nothing');

    failing = false;
    lists.clear();
    await load(`https://www.youtube.com/watch?v=${VIDEO}&t=5`);
    assert(labels(doc) === '提交 VOD,提交 VOD', 'with no list any more there is nothing to correct');
    assert(!isShown(byId(doc, 'archived-note')), 'nor to load');
    assert(!('base_revision' in (await submit(watch(VIDEO)))), 'the revision is forgotten');

    lists.set(VIDEO, { text: LIST, revision: R2 });
    await load(watch(VIDEO));
    assert((await submit(watch(VIDEO))).base_revision === R2, 'a list loaded again brings its own revision');
  });

  const nameless = archive({ current: () => json(200, { archived: true, text: LIST }) });
  await withPage({ fetch: nameless.fetch }, async ({ win, doc }) => {
    choose(doc, 'mizuki');
    enterUrl(win, doc, watch(VIDEO));
    await waitFor(() => isShown(byId(doc, 'archived-note')), 'the offer');
    byId(doc, 'load-current-btn').click();
    await waitFor(() => songsField(doc).value === LIST, 'the list');
    passTurnstile(doc);
    assert(labels(doc) === '提交 VOD,提交 VOD' && !('base_revision' in (await submitOnce(nameless, doc))), 'a list that comes without a revision has none to send');
  });
  console.log('the loaded revision is sent for its own video, however the URL is written');
}

async function testCorrectionTagFollowsTheVideo(): Promise<void> {
  const nova = archive();
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    const isCorrection = (): string => `${isShown(byId(doc, 'correction-tag'))} ${labels(doc)}`;
    choose(doc, 'mizuki');
    enterUrl(win, doc, watch(VIDEO));
    await waitFor(() => isShown(byId(doc, 'archived-note')), 'the offer');
    assert(isCorrection() === 'false 提交 VOD,提交 VOD', 'an archived VOD is not a correction yet');
    byId(doc, 'load-current-btn').click();
    await waitFor(() => songsField(doc).value === LIST, 'the list');
    assert(isCorrection() === 'true 送出修正,送出修正', 'its list, once loaded, is');
    type(win, named(doc, 'video_url'), watch(OTHER));
    assert(isCorrection() === 'false 提交 VOD,提交 VOD', 'another video is not');
    type(win, named(doc, 'video_url'), `https://youtu.be/${VIDEO}`);
    assert(isCorrection() === 'true 送出修正,送出修正', 'back at the first it is again');
    choose(doc, 'gabu');
    assert(isCorrection() === 'false 提交 VOD,提交 VOD', 'another VTuber is not either');
    choose(doc, 'mizuki');
    assert(isCorrection() === 'true 送出修正,送出修正', 'until the first is back');
  });
  console.log('the 修正 tag and the buttons follow the video whose list was loaded');
}

// --- Sending -----------------------------------------------------------------------------------------

async function testMissingFieldsAreMarked(): Promise<void> {
  const nova = novaWith();
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    const errors = (): string[] => all(doc, '.field-error').map((error) => `${error.id} ${error.textContent}`);
    submitButton(doc).click();
    await aMoment();
    deepStrictEqual(errors(), ['picker-button-error 請選擇 VTuber', 'video-url-error 請貼上 YouTube 直播網址', 'songs-textarea-error 請至少提供一首歌曲的時間戳再提交']);
    for (const id of ['picker-button', 'video-url', 'songs-textarea']) {
      const field = byId(doc, id);
      assert(byId(doc, `${id}-error`).parentElement === field.closest('.field'), `the message is under #${id}`);
      assert((field.getAttribute('aria-describedby') ?? '').split(' ').includes(`${id}-error`), `and describes #${id}`);
    }
    assert(doc.activeElement === byId(doc, 'picker-button'), 'focus goes to the first');
    assert(nova.submits.length === 0, 'nothing is sent');

    choose(doc, 'mizuki');
    type(win, named(doc, 'video_url'), 'https://example.com/x');
    type(win, songsField(doc), '0:01:00 / 沒有歌名');
    assert(errors().length === 0, 'each goes once its field is filled in');
    submitButton(doc).click();
    await aMoment();
    deepStrictEqual(errors(), ['video-url-error 無效的 YouTube 影片網址', 'songs-textarea-error 請至少提供一首歌曲的時間戳再提交'], 'a line with no title is no song');

    enterUrl(win, doc, watch(VIDEO));
    type(win, songsField(doc), LIST);
    submitButton(doc).click();
    await aMoment();
    const note = byId(doc, 'send-note');
    assert(isShown(note) && textOf(doc, 'send-text') === '請完成人機驗證', 'a complete form still needs Turnstile');
    assert(textOf(doc, 'live-alert') === '請完成人機驗證' && !note.hasAttribute('role'), 'announced once, through the alert region');
    assert(nova.submits.length === 0 && errors().length === 0, 'and is not sent without it');
    passTurnstile(doc);
    await submitOnce(nova, doc);
  });

  // A field may be filled in without an event (by an extension, say): each try judges what is there now.
  await withPage({ fetch: nova.fetch }, async ({ doc }) => {
    submitButton(doc).click();
    assert(all(doc, '.field-error').length === 3, 'all three are missing');
    named(doc, 'streamer_slug').value = 'mizuki';
    named(doc, 'video_url').value = watch(VIDEO);
    songsField(doc).value = LIST;
    passTurnstile(doc);
    const body = await submitOnce(nova, doc);
    assert((body.songs as unknown[]).length === 1 && all(doc, '.field-error').length === 0, 'and now none is');
  });
  console.log('what is missing is marked under its field, and nothing is sent');
}

/**
 * A button that waits is not `disabled`: a browser would take focus from the one that was pressed. So presses, and Enter
 * in a field, still reach the page while a request is out, and it lets them pass.
 */
async function testOneRequestAtATime(): Promise<void> {
  for (const at of [0, 1]) {
    const answer = heldAnswer();
    const nova = novaWith({ submit: () => answer.answer });
    await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
      fillIn(win, doc);
      await waitFor(() => isShown(byId(doc, 'url-state')), 'the state');
      const buttons = submitButtons(doc);
      const pressed = pressSubmit(doc, at);
      assert(buttons.length === 2 && buttons.every(isBusy), 'both buttons wait');
      // happy-dom leaves focus on a disabled button, so the attribute has to tell.
      assert(!buttons.some((button) => button.hasAttribute('disabled')) && doc.activeElement === pressed, 'and the pressed one keeps focus');
      assert(labels(doc) === '提交中…,提交中…', 'both say so');
      assert(textOf(doc, 'live-polite') === '提交中…', 'and it is announced');
      type(win, named(doc, 'video_url'), watch(OTHER));
      assert(labels(doc) === '提交中…,提交中…', 'whatever is typed meanwhile');

      submitAgain(win, byId(doc, 'vod-form'));
      await aMoment();
      assert(nova.submits.length === 1, 'neither a second press nor a second submit sends anything');
      type(win, named(doc, 'video_url'), '');
      submitAgain(win, byId(doc, 'vod-form'));
      await aMoment();
      assert(all(doc, '.field-error').length === 0, 'or has the form checked again');

      answer.give(json(400, { error: '無效的 VTuber' }));
      await waitFor(() => !buttons.some(isBusy), 'the buttons');
      assert(labels(doc) === '提交 VOD,提交 VOD' && textOf(doc, 'live-polite') === '', 'nothing says 提交中… any more');
      assert(doc.activeElement === pressed, 'and focus is still on the pressed one');
    });
  }
  console.log('one request at a time, with both buttons waiting for it and focus left where it is');
}

async function testHeldEnterIsOnePress(): Promise<void> {
  const nova = archive();
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    const controls = all(doc, '#vod-form :is(a, button, input, textarea)');
    assert(submitButtons(doc).every((button) => controls.includes(button)), 'the form holds both submit buttons');
    const kept = controls.filter((control) => !press(win, control, 'Enter')).map((control) => control.id);
    deepStrictEqual(kept, ['picker-search'], 'a first press of Enter goes through, except in the picker’s search, which never submits');
    const list = songsField(doc);
    press(win, list, 'Enter');
    // Where the browser would still act on a repeat of the key.
    const repeating = controls.filter((control) => press(win, control, 'Enter', true)).map((control) => control.id);
    deepStrictEqual(repeating, ['songs-textarea'], 'held down in the list, it types line breaks there and does nothing elsewhere');

    /** Enter goes down on a button: the keydown, then the click that a browser makes of it. */
    const enterOn = (button: El): void => {
      if (press(win, button, 'Enter')) button.click();
    };
    choose(doc, 'mizuki');
    enterUrl(win, doc, watch(VIDEO));
    enterOn(submitButton(doc));
    const missing = (): string | null => doc.getElementById('songs-textarea-error')?.textContent ?? null;
    assert(missing() === '請至少提供一首歌曲的時間戳再提交' && doc.activeElement === list, 'with the songs missing, a press on the button moves focus to the list');
    // The line break a browser makes of a repeat there, which clears the message as typing does.
    if (press(win, list, 'Enter', true)) type(win, list, `${list.value}\n`);
    assert(missing() === '請至少提供一首歌曲的時間戳再提交' && list.value === '', 'where its repeat types nothing, so the message is still there');

    await waitFor(() => isShown(byId(doc, 'archived-note')), 'the offer');
    type(win, list, '我打到一半的歌單');
    enterOn(byId(doc, 'load-current-btn'));
    await waitFor(() => question(doc) !== null, 'the question');
    const answer = must(doc.activeElement as El | null, 'the answer that has focus');
    assert(answer.textContent === '取消' && !press(win, answer, 'Enter', true), 'nor does it answer the question that a press brings');
  });
  console.log('the repeats of a held Enter press, submit and answer nothing, and type line breaks only when the key went down in the list');
}

const CHANGED = '目前歌單在你載入之後更新過了。請重新載入（會取代欄位裡的內容），再修正一次。';

async function testRefusals(): Promise<void> {
  const text = (status: number, body: string): Response => new Response(body, { status, headers: { 'Content-Type': 'text/plain' } });
  const cases: Array<[what: string, answer: () => Answer, tone: string, shown: string]> = [
    ['list_changed', () => json(409, { error: 'list_changed' }), 'warn', CHANGED],
    ['no_changes', () => json(422, { error: 'no_changes' }), 'info', '與目前歌單相同，沒有需要修正的地方'],
    ['a row', () => json(400, { error: '第 2 首：歌名長度上限為 300 字' }), 'danger', '第 2 首：歌名長度上限為 300 字'],
    ['the server’s words', () => json(403, { error: '人機驗證失敗，請重試' }), 'danger', '人機驗證失敗，請重試'],
    ['no words', () => json(500, {}), 'danger', FAILED],
    ['no JSON', () => text(500, 'Internal Server Error'), 'danger', FAILED],
    ['no answer', () => Promise.reject(new Error('offline')), 'danger', OFFLINE],
    ['a lost answer', () => text(201, '{"id":'), 'danger', OFFLINE],
  ];
  const aboutTheList = ['list_changed', 'no_changes', 'a row'];
  for (const [what, answer, tone, shown] of cases) {
    const [noteId, textId] = aboutTheList.includes(what) ? ['refusal-note', 'refusal-text'] : ['send-note', 'send-text'];
    const nova = novaWith({ submit: answer });
    await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
      fillIn(win, doc, '0:10:00 ~ 0:12:00 B / b\n0:05:00 / 沒有歌名\n0:01:00 ~ 0:02:00 A / a');
      await waitFor(() => draftOf(win) !== null, 'the draft');
      const before = fieldsOf(doc);
      const scrolled = recordScrolls(win);
      const note = byId(doc, noteId);
      assert(!isShown(note), 'the Note starts hidden');
      const pressed = pressSubmit(doc);
      await waitFor(() => isShown(note), `the Note for ${what}`);
      assert(textOf(doc, textId) === shown, `${what}: ${shown} (saw ${textOf(doc, textId)})`);
      assert(note.className === `note tone-${tone}`, `${what}: in ${tone} (saw ${note.className})`);
      assert(textOf(doc, 'live-alert') === shown, `${what}: announced as an alert`);
      assert(scrolled.includes(noteId), `${what}: brought into view`);
      assert(isShown(byId(doc, 'reload-current-btn')) === (what === 'list_changed'), `${what}: only a changed list is loaded again`);
      assert(win.turnstile.resets === 1, `${what}: one fresh token (saw ${win.turnstile.resets} resets)`);
      deepStrictEqual(
        all(doc, '#songs-tbody > tr').map((row) => row.classList.contains('is-refused')),
        [false, what === 'a row', false],
        `${what}: the row the server names, the second that was sent`,
      );
      deepStrictEqual(checksOf(doc)[1], what === 'a row' ? ['沒有歌名（會略過）', shown] : ['沒有歌名（會略過）'], `${what}: with its message`);
      deepStrictEqual(fieldsOf(doc), before, `${what}: the form keeps what was typed`);
      assert(draftOf(win) !== null && mineOf(win).length === 0, `${what}: as a draft, not as a submission`);
      assert(!submitButtons(doc).some(isBusy) && labels(doc) === '提交 VOD,提交 VOD', `${what}: and can be sent again`);
      assert(doc.activeElement === pressed, `${what}: from the button that was pressed`);
    });
  }
  console.log('each refusal reads as it should, brings a fresh token and keeps the form');
}

/** The mark of a refusal goes with the next input, or the next try; the Note goes with the try, or the video. */
async function testRefusalGoes(): Promise<void> {
  const refusal = '第 1 首：歌名長度上限為 300 字';
  let answer = heldAnswer();
  const nova = novaWith({ submit: () => answer.answer });
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    const refused = (): number => all(doc, 'tr.is-refused').length;
    const refuse = async (): Promise<void> => {
      answer.give(json(400, { error: refusal }));
      await waitFor(() => isShown(byId(doc, 'refusal-note')), 'the refusal');
    };
    fillIn(win, doc);
    submitButton(doc).click();
    await refuse();
    assert(refused() === 1, 'the row is marked');
    answer = heldAnswer();
    submitButton(doc).click();
    assert(!isShown(byId(doc, 'refusal-note')) && refused() === 0, 'a new try starts clean');
    await refuse();
    deepStrictEqual(checksOf(doc), [[refusal]], 'and marks the row once');

    type(win, songsField(doc), LIST.replace('Song A', 'Song'));
    assert(refused() === 0 && checksOf(doc)[0].length === 0, 'the next input takes the mark away');
    assert(isShown(byId(doc, 'refusal-note')), 'and leaves the Note to be read');
    type(win, named(doc, 'video_url'), watch(OTHER));
    assert(!isShown(byId(doc, 'refusal-note')), 'which speaks of the video that was sent');

    // The list was edited while the request was out: the row that is there now is not the one that was sent.
    answer = heldAnswer();
    submitButton(doc).click();
    await waitFor(() => nova.submits.length === 3, 'the request');
    type(win, songsField(doc), '0:07:00 Another / Row');
    await refuse();
    assert(refused() === 0, 'a row that was not sent is not marked');
  });
  console.log('a refusal’s mark and its Note go when they no longer hold');
}

/** The Notes of a send or a load that show, each as the heading of the card it sits in and what it says. */
const notesShown = (doc: Doc): string[] =>
  all(doc, '#refusal-note, #send-note')
    .filter(isShown)
    .map((note) => `${textOf(doc, must(note.closest('.card')?.getAttribute('aria-labelledby'), 'the heading of its card'))}: ${note.querySelector('span')?.textContent}`);

/**
 * What is about the VTuber, the video or the list is said over the list. Whatever else keeps the form from being sent
 * is said between the widget and the button: with a long list the two cards are screens apart on a phone.
 */
async function testWhereEachAnswerIsSaid(): Promise<void> {
  const text = (status: number, body: string): Response => new Response(body, { status, headers: { 'Content-Type': 'text/html' } });
  const cases: Array<[card: string, what: string, answer: () => Answer, shown: string]> = [
    ['歌曲時間戳', 'list_changed', () => json(409, { error: 'list_changed' }), CHANGED],
    ['歌曲時間戳', 'another 409', () => json(409, { error: 'already there' }), 'already there'],
    ['歌曲時間戳', 'no_changes', () => json(422, { error: 'no_changes' }), '與目前歌單相同，沒有需要修正的地方'],
    ['歌曲時間戳', 'a row', () => json(400, { error: '第 1 首：歌名長度上限為 300 字' }), '第 1 首：歌名長度上限為 300 字'],
    ['歌曲時間戳', 'the VTuber', () => json(400, { error: '無效的 VTuber' }), '無效的 VTuber'],
    ['歌曲時間戳', 'any other 4xx', () => text(413, 'Payload Too Large'), FAILED],
    ['送出前檢查', 'a token that Turnstile refuses', () => json(403, { error: '人機驗證失敗，請重試' }), '人機驗證失敗，請重試'],
    ['送出前檢查', 'any other 403', () => text(403, '<h1>Forbidden</h1>'), FAILED],
    ['送出前檢查', 'a limit', () => json(429, { error: '請求過於頻繁' }), '請求過於頻繁'],
    ['送出前檢查', 'a 500', () => json(500, {}), FAILED],
    ['送出前檢查', 'a 503', () => text(503, '<h1>Service Unavailable</h1>'), FAILED],
    ['送出前檢查', 'no answer', () => Promise.reject(new Error('offline')), OFFLINE],
    ['送出前檢查', 'a lost answer', () => text(201, '{"id":'), OFFLINE],
  ];
  for (const [card, what, answer, shown] of cases) {
    const nova = novaWith({ submit: answer });
    await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
      choose(doc, 'mizuki');
      enterUrl(win, doc, watch(VIDEO));
      type(win, songsField(doc), LIST);
      submitButton(doc).click();
      deepStrictEqual(notesShown(doc), ['送出前檢查: 請完成人機驗證'], 'a missing token is said by the widget');
      passTurnstile(doc);
      await submitOnce(nova, doc);
      deepStrictEqual(notesShown(doc), [`${card}: ${shown}`], what);
    });
  }

  for (const [answer, shown] of [[json(200, { archived: true, text: '' }), '這支影片還沒有收錄的歌單'], [json(500, {}), '無法載入目前歌單，請稍後再試']] as const) {
    await withPage({ fetch: archive({ current: () => answer }).fetch }, async ({ win, doc }) => {
      choose(doc, 'mizuki');
      enterUrl(win, doc, watch(VIDEO));
      await waitFor(() => isShown(byId(doc, 'archived-note')), 'the offer');
      byId(doc, 'load-current-btn').click();
      await waitFor(() => notesShown(doc).length > 0, 'the outcome of the load');
      deepStrictEqual(notesShown(doc), [`歌曲時間戳: ${shown}`], 'a load speaks of the list');
    });
  }
  console.log('what is about the list is said over it, and the rest between the widget and the button');
}

/** The Note by the button does as the one over the list: said once, brought into view, gone with the next try or the video. */
async function testOneNoteAtATime(): Promise<void> {
  let answer = heldAnswer();
  const nova = archive({ current: () => json(500, {}), submit: () => answer.answer });
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    const note = byId(doc, 'send-note');
    assert(note.previousElementSibling?.classList.contains('cf-turnstile') === true && note.nextElementSibling === submitButton(doc), 'it sits between the widget and the button');
    assert(note.hasAttribute('hidden') && !note.hasAttribute('role'), 'hidden at first, and with no role of its own');
    choose(doc, 'mizuki');
    enterUrl(win, doc, watch(VIDEO));
    type(win, songsField(doc), LIST);
    await waitFor(() => isShown(byId(doc, 'archived-note')), 'the offer');
    const failToLoad = async (): Promise<void> => {
      byId(doc, 'load-current-btn').click();
      await answerQuestion(doc, REPLACE, '取代');
      await waitFor(() => isShown(byId(doc, 'refusal-note')), 'the failed load');
      deepStrictEqual(notesShown(doc), ['歌曲時間戳: 無法載入目前歌單，請稍後再試'], 'the Note over the list takes the place of the other');
    };

    const alerts = recordTextWrites(byId(doc, 'live-alert'));
    const scrolls: unknown[] = [];
    win.Element.prototype.scrollIntoView = function (this: El, options: unknown): void {
      scrolls.push([this.id, plain(options)]);
    };
    const pressed = pressSubmit(doc);
    assert(isShown(note) && note.className === 'note tone-danger', 'a missing token shows it');
    deepStrictEqual(alerts.filter(Boolean), ['請完成人機驗證'], 'which is said once, as an alert');
    deepStrictEqual(scrolls, [['send-note', { block: 'nearest' }]], 'and brought into view by the least scrolling');
    assert(doc.activeElement === pressed, 'with focus left on the button');

    passTurnstile(doc);
    submitButton(doc).click();
    deepStrictEqual(notesShown(doc), [], 'the next try takes it away');
    await failToLoad();
    answer.give(json(403, { error: '人機驗證失敗，請重試' }));
    await waitFor(() => isShown(note), 'the refusal');
    deepStrictEqual(notesShown(doc), ['送出前檢查: 人機驗證失敗，請重試'], 'and it takes the place of the Note over the list');
    await failToLoad();

    answer = heldAnswer();
    answer.give(json(403, { error: '人機驗證失敗，請重試' }));
    await submitOnce(nova, doc);
    assert(isShown(note), 'refused again');
    type(win, named(doc, 'video_url'), watch(OTHER));
    deepStrictEqual(notesShown(doc), [], 'it speaks of what was sent, and goes with it');
  });
  console.log('at most one of the two Notes shows, and the one by the button behaves as the other');
}

/** Whichever of the two Notes shows, it speaks of a form that 清除草稿 empties and 取代 fills anew. */
async function testClearAndRefillHideBothNotes(): Promise<void> {
  const storage = { [DRAFT]: draftWith(TYPED), [MINE]: mineWith(OWN) };
  const notes: Array<[isPassed: boolean, shown: string]> = [
    [false, '送出前檢查: 請完成人機驗證'],
    [true, '歌曲時間戳: 無效的 VTuber'],
  ];
  for (const [isPassed, shown] of notes) {
    for (const label of ['清除草稿', '取代'] as const) {
      const nova = novaWith({ submit: () => json(400, { error: '無效的 VTuber' }) });
      await resending(OWN_ID)({ fetch: nova.fetch, storage }, async ({ doc }) => {
        await waitFor(() => question(doc) !== null, 'the question');
        if (isPassed) passTurnstile(doc);
        submitButton(doc).click();
        await waitFor(() => notesShown(doc).length > 0, 'a Note');
        deepStrictEqual(notesShown(doc), [shown]);
        if (label === '取代') await answerQuestion(doc, REFILL, label);
        else buttonLabelled(byId(doc, 'video-card'), label).click();
        await waitFor(() => songsField(doc).value !== LIST, `the form after ${label}`);
        deepStrictEqual(notesShown(doc), [], `${label} takes it away`);
      });
    }
  }
  console.log('清除草稿 and a refill take away whichever Note shows');
}

/** On a phone the bar stands in for the summary, which is off screen: it names the errors that hold the form back. */
async function testPhoneBarNamesTheErrors(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    type(win, songsField(doc), TROUBLED);
    assert(textOf(doc, 'mobile-summary') === '3 首 · 1 個錯誤', `the error, not the three warnings beside it (saw ${textOf(doc, 'mobile-summary')})`);
    type(win, songsField(doc), TROUBLED.replace('0:01:30', '0:02:30'));
    assert(textOf(doc, 'mobile-summary') === '3 首 · 3 個提醒', `the warnings once nothing is wrong (saw ${textOf(doc, 'mobile-summary')})`);
  });
  console.log('the phone bar counts the errors while there are any, and the warnings otherwise');
}

/** list_changed keeps the revision, or the same list would go through: only a new load may replace or forget it. */
async function testReloadAfterListChanged(): Promise<void> {
  let list: object | null = { archived: true, text: LIST, revision: R1 };
  const nova = archive({ current: () => (list ? json(200, list) : json(500, { error: 'x' })), submit: () => json(409, { error: 'list_changed' }) });
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    const reload = byId(doc, 'reload-current-btn');
    choose(doc, 'mizuki');
    enterUrl(win, doc, watch(VIDEO));
    await waitFor(() => isShown(byId(doc, 'archived-note')), 'the offer');
    byId(doc, 'load-current-btn').click();
    await waitFor(() => songsField(doc).value === LIST, 'the list');
    passTurnstile(doc);
    assert((await submitOnce(nova, doc)).base_revision === R1, 'the correction names the list it corrects');
    assert(isShown(reload) && reload.textContent === '重新載入目前歌單', 'which has changed since');
    assert((await submitOnce(nova, doc)).base_revision === R1, 'sending it again does not get past that');

    list = null;
    reload.focus();
    reload.click();
    await answerQuestion(doc, REPLACE, '取代');
    await waitFor(() => textOf(doc, 'refusal-text') === '無法載入目前歌單，請稍後再試', 'a load that fails');
    assert(isShown(reload) && doc.activeElement === reload, 'its button is still there to press again');

    list = { archived: true, text: '0:00:10 ~ 0:00:20 New / List', revision: R2 };
    reload.click();
    await answerQuestion(doc, REPLACE, '取代');
    await waitFor(() => songsField(doc).value === '0:00:10 ~ 0:00:20 New / List', 'the new list');
    assert(!isShown(byId(doc, 'refusal-note')), 'the Note has done its work');
    assert(doc.activeElement === songsField(doc), 'and focus goes to the list it brought, not to a button that is gone');
    assert((await submitOnce(nova, doc)).base_revision === R2, 'the next correction names the new list');
    const revisionOf = (draft: StoredDraft | null): unknown => (draft?.extra as { revision?: { revision?: unknown } } | null | undefined)?.revision?.revision;
    await waitFor(() => revisionOf(draftOf(win)) === R2, 'the draft with its revision');

    list = { archived: false, text: '' };
    reload.click();
    await answerQuestion(doc, REPLACE, '取代');
    await waitFor(() => textOf(doc, 'refusal-text') === '這支影片還沒有收錄的歌單', 'the outcome');
    assert(songsField(doc).value === '0:00:10 ~ 0:00:20 New / List', 'a load that finds no list replaces nothing');
    const draft = must(draftOf(win), 'the draft');
    assert(draft.extra === null && draft.fields.songs === '0:00:10 ~ 0:00:20 New / List', 'the draft forgets the revision, and nothing else');
    assert(!('base_revision' in (await submitOnce(nova, doc))), 'and the list can go as a new one');
  });
  console.log('after list_changed only a new load lets the list go');
}

/** 重新載入目前歌單 loads the list of what the fields name, so it is offered while they name what was sent. */
async function testReloadIsForWhatWasSent(): Promise<void> {
  const turns: Array<[what: string, isOffered: boolean, turn: (win: PageWindow, doc: Doc) => void]> = [
    ['the same video, written another way', true, (win, doc) => type(win, named(doc, 'video_url'), `https://youtu.be/${VIDEO}`)],
    ['another video', false, (win, doc) => type(win, named(doc, 'video_url'), watch(OTHER))],
    ['another VTuber', false, (_win, doc) => choose(doc, 'gabu')],
  ];
  for (const [what, isOffered, turn] of turns) {
    const answer = heldAnswer();
    const nova = archive({ submit: () => answer.answer });
    await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
      fillIn(win, doc);
      submitButton(doc).click();
      turn(win, doc);
      answer.give(json(409, { error: 'list_changed' }));
      const note = byId(doc, 'refusal-note');
      await waitFor(() => isShown(note), `the refusal at ${what}`);
      assert(textOf(doc, 'refusal-text') === CHANGED, `${what}: the refusal reads the same`);
      assert(isShown(byId(doc, 'reload-current-btn')) === isOffered, `${what}: the button is ${isOffered ? '' : 'not '}offered`);
      leave(win, named(doc, 'video_url'));
      await aMoment();
      assert(isShown(note), `${what}: an answer of the check does not take the Note away`);
    });
  }
  console.log('重新載入目前歌單 is offered only while the fields name what was sent');
}

async function testPrecheckFollowsTurnstile(): Promise<void> {
  const nova = novaWith();
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    const widget = must(doc.querySelector('.cf-turnstile') as El | null, '.cf-turnstile');
    const call = (attribute: string): void => {
      const name = must(widget.getAttribute(attribute), attribute);
      (win[name] as () => void)();
    };
    assert(line(doc, 'turnstile') === 'todo 完成人機驗證', 'the check is still to do');
    call('data-callback');
    assert(line(doc, 'turnstile') === 'ok 人機驗證完成', 'the widget says when it is done');
    call('data-expired-callback');
    assert(line(doc, 'turnstile') === 'todo 完成人機驗證', 'and when its token has run out');
    call('data-callback');
    call('data-error-callback');
    assert(line(doc, 'turnstile') === 'todo 完成人機驗證', 'or it has failed');

    fillIn(win, doc);
    call('data-callback');
    await submitOnce(nova, doc);
    assert(line(doc, 'turnstile') === 'todo 完成人機驗證', 'a refusal has used the token up');

    // Whatever Cloudflare's script does, the answer is what the visitor needs to read.
    win.turnstile.reset = (): never => {
      throw new Error('no widget to reset');
    };
    await submitOnce(nova, doc);
    assert(textOf(doc, 'refusal-text') === '與目前歌單相同，沒有需要修正的地方', 'a reset that throws hides nothing');
  });
  console.log('the line 人機驗證 follows the widget');
}

async function testPrecheckFollowsTheFields(): Promise<void> {
  await withPage({ fetch: novaWith().fetch }, async ({ win, doc }) => {
    const lines = (): string[] => ['vtuber', 'url', 'songs', 'warnings'].map((name) => line(doc, name));
    deepStrictEqual(lines(), ['todo 選擇 VTuber', 'todo 貼上影片連結', 'todo 貼上時間戳', 'todo 貼上後自動檢查']);
    choose(doc, 'gabu');
    enterUrl(win, doc, watch(VIDEO));
    type(win, songsField(doc), LIST);
    await waitFor(() => isShown(byId(doc, 'url-state')), 'the state');
    deepStrictEqual(lines(), ['ok 已選擇 Gabu ch. 加百利 珈咘', 'ok 影片連結：可提交', 'ok 已解析 1 首', 'ok 沒有提醒']);
  });
  console.log('送出前檢查 follows the form');
}

// --- The receipt -------------------------------------------------------------------------------------

/** The pairs of the receipt's summary, as `label value`. */
const summaryOf = (receipt: El): string[] => all(receipt.ownerDocument as unknown as Doc, '.receipt dt').map((term) => `${term.textContent} ${term.nextElementSibling?.textContent}`);

async function testSuccessShowsReceiptAndTracks(): Promise<void> {
  const nova = novaWith({ submit: () => taken(), info: () => json(200, { title: '【歌回】一月', thumbnail: '', date: '' }) });
  await resending('vod-99999999')({ fetch: nova.fetch }, async ({ win, doc }) => {
    const songs = '0:01:00 ~ 0:02:00 A / a\n0:03:00 / 沒有歌名\n0:05:00 B';
    fillIn(win, doc, songs);
    await waitFor(() => named(doc, 'stream_title').value !== '', 'the title from YouTube');
    type(win, named(doc, 'stream_title'), '');
    type(win, named(doc, 'stream_date'), '2026-01-12');
    type(win, named(doc, 'submitter_note'), ' 備註 ');
    await waitFor(() => draftOf(win)?.fields.submitter_note === ' 備註 ', 'the draft');
    const removed: El[] = [];
    let draftAtRemoval: StoredDraft | null = null;
    win.turnstile.remove = (widget: El): void => {
      removed.push(widget);
      draftAtRemoval = draftOf(win);
    };
    const before = Date.now();
    submitButton(doc).click();
    await waitFor(() => doc.querySelector('.receipt') !== null, 'the receipt');

    const receipt = must(doc.querySelector('.receipt') as El | null, '.receipt');
    const heading = must(receipt.querySelector('h2') as El | null, 'its heading');
    assert(heading.textContent === '已送出，等待審核' && doc.activeElement === heading, 'the receipt takes over, and focus');
    assert(doc.getElementById('vod-form') === null && doc.querySelector('.mobile-bar') === null, 'from the whole form');
    assert(receipt.querySelector('code')?.textContent === NEW_ID, 'with the ID');
    assert(
      receipt.textContent.includes('謝謝你幫浠Mizuki 整理歌單！審核通過後，這場歌回會收錄到 浠Mizuki 的 Prism 歌單。'),
      'and what happens next',
    );
    deepStrictEqual(summaryOf(receipt).slice(0, 4), ['VTuber 浠Mizuki', '直播 【歌回】一月', '直播日期 2026-01-12', '歌曲 2 首']);
    deepStrictEqual(
      all(doc, '.receipt-warnings > li').map((item) => item.textContent),
      ['第 2 行沒有歌名，已略過', '第 3 首沒有填原唱'],
    );
    const again = must(Array.from(receipt.querySelectorAll('a')).find((link) => link.textContent === '再提交一場'), '再提交一場');
    assert(again.getAttribute('href') === '/vod', 'and a way to send another');
    assert(receipt.querySelector('.note')?.classList.contains('tone-info') === true, 'it was kept here');

    const [entry] = mineOf(win);
    assert(typeof entry.addedAt === 'number' && entry.addedAt >= before && entry.addedAt <= Date.now(), 'the entry is stamped now');
    deepStrictEqual(
      { ...entry, addedAt: 0 },
      {
        id: NEW_ID,
        kind: 'vod',
        correction: false,
        addedAt: 0,
        source: 'own',
        vtuber: { slug: 'mizuki', name: '浠Mizuki' },
        label: '【歌回】一月',
        songCount: 2,
        videoId: VIDEO,
        resend: { streamer_slug: 'mizuki', video_url: watch(VIDEO), stream_title: '', stream_date: '2026-01-12', submitter_note: '備註', songs },
        resentAs: null,
      },
      'and holds what was typed, for another time',
    );
    assert(removed.length === 1 && removed[0].classList.contains('cf-turnstile'), 'the widget goes with the form');
    assert(draftAtRemoval !== null, 'the draft is there until the receipt is');
    assert(draftOf(win) === null, 'and gone after');
    assert(win.location.search === '', `nothing is left to fill in again (saw ${win.location.search})`);
    await aMoment();
    win.dispatchEvent(new win.Event('pagehide'));
    assert(draftOf(win) === null, 'not even when the page goes');
  });

  // A correction, of a list that was loaded: its own words, and its own steps on the status page.
  const corrected = archive({ submit: () => taken('correction') });
  await withPage({ fetch: corrected.fetch }, async ({ win, doc }) => {
    choose(doc, 'mizuki');
    enterUrl(win, doc, watch(VIDEO));
    type(win, named(doc, 'stream_title'), '一月的歌回');
    await waitFor(() => isShown(byId(doc, 'archived-note')), 'the offer');
    byId(doc, 'load-current-btn').click();
    await waitFor(() => songsField(doc).value === LIST, 'the list');
    passTurnstile(doc);
    submitButton(doc).click();
    await waitFor(() => doc.querySelector('.receipt') !== null, 'the receipt');
    const receipt = must(doc.querySelector('.receipt') as El | null, '.receipt');
    assert(receipt.querySelector('h2')?.textContent === '修正已送出，等待審核', 'a correction says so');
    assert(receipt.textContent.includes('謝謝你幫忙修正！審核通過後，Prism 上這場歌回的歌單會跟著更新。'), 'and what comes of it');
    deepStrictEqual(summaryOf(receipt), ['VTuber 浠Mizuki', '直播 一月的歌回', '修正後歌曲 1 首'], 'no date, no line for it');
    assert(mineOf(win)[0].correction === true && mineOf(win)[0].label === '一月的歌回', 'the status page will know it as one');
  });
  console.log('a success shows the receipt, keeps the entry and drops the draft');
}

async function testReceiptSurvivesTurnstile(): Promise<void> {
  await withPage({ fetch: novaWith({ submit: () => taken() }).fetch }, async ({ win, doc }) => {
    win.turnstile.remove = (): never => {
      throw new Error('no such widget');
    };
    fillIn(win, doc);
    submitButton(doc).click();
    await waitFor(() => doc.querySelector('.receipt') !== null, 'the receipt');
    assert(doc.querySelector('.receipt code')?.textContent === NEW_ID, 'the ID reaches the visitor');
    assert(draftOf(win) === null && mineOf(win).length === 1, 'and the rest is done');
    // A widget that is still there may go on calling back.
    win.novaTurnstileDone();
    win.novaTurnstileLost();
  });

  // A browser that stores nothing still shows the ID, and says that it will not be remembered.
  await withPage({ fetch: novaWith({ submit: () => taken() }).fetch, storage: 'throws' }, async ({ win, doc }) => {
    fillIn(win, doc);
    submitButton(doc).click();
    await waitFor(() => doc.querySelector('.receipt') !== null, 'the receipt');
    const note = must(doc.querySelector('.receipt > .note') as El | null, 'the note');
    assert(note.classList.contains('tone-warn') && note.textContent.includes('無法在本機記下這筆提交'), 'the receipt says it was not kept');
  });
  console.log('neither Turnstile nor storage can keep the ID off the page');
}

// --- The draft ---------------------------------------------------------------------------------------

async function testDraftKeepsRevisionOnlyForSameVideo(): Promise<void> {
  const nova = archive();
  let kept: Record<string, string> = {};
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    choose(doc, 'mizuki');
    enterUrl(win, doc, watch(VIDEO));
    await waitFor(() => isShown(byId(doc, 'archived-note')), 'the offer');
    byId(doc, 'load-current-btn').click();
    await waitFor(() => songsField(doc).value === LIST, 'the list');
    type(win, songsField(doc), `${LIST}\n0:06:00 Song B / Artist B`);
    kept = goAway(win);
  });
  deepStrictEqual((JSON.parse(kept[DRAFT]) as StoredDraft).extra, { revision: { slug: 'mizuki', videoId: VIDEO, revision: R1 }, resendOf: null });

  await withPage({ fetch: nova.fetch, storage: kept }, async ({ win, doc }) => {
    const note = must(byId(doc, 'video-card').firstElementChild as El | null, 'the draft Note');
    assert(note.classList.contains('note') && note.textContent.includes('已還原你上次沒送出的內容'), 'the draft is back, and says so');
    assert(textOf(doc, 'picker-current').includes('浠Mizuki') && named(doc, 'streamer_slug').value === 'mizuki', 'with its VTuber');
    assert(named(doc, 'video_url').value === watch(VIDEO) && rowsOf(doc).length === 2, 'its video and its songs');
    assert(isShown(byId(doc, 'correction-tag')) && labels(doc) === '送出修正,送出修正', 'still as a correction');
    await waitFor(() => isShown(byId(doc, 'url-state')), 'the state, asked again');

    passTurnstile(doc);
    enterUrl(win, doc, watch(OTHER));
    assert(!('base_revision' in (await submitOnce(nova, doc))), 'another video sends no revision');
    enterUrl(win, doc, watch(VIDEO));
    assert((await submitOnce(nova, doc)).base_revision === R1, 'back at the first, the restored one goes along');
  });

  // The extra comes out of storage, where anything may have been written.
  const shapes: unknown[] = [
    { revision: 'r1', resendOf: 7 },
    { revision: { slug: 'mizuki', videoId: VIDEO }, resendOf: 'sub-0123abcd' },
    { revision: { slug: 'mizuki', videoId: VIDEO, revision: 5 }, resendOf: `${OWN_ID} ` },
    [],
    'r1',
  ];
  for (const extra of shapes) {
    const storage = { [DRAFT]: draftWith(TYPED, extra), [MINE]: mineWith({ ...OWN, id: 'sub-0123abcd', kind: 'vtuber' }) };
    await withPage({ fetch: novaWith({ submit: () => taken() }).fetch, storage }, async ({ doc, win }) => {
      const shape = JSON.stringify(extra);
      assert(songsField(doc).value === LIST && labels(doc) === '提交 VOD,提交 VOD', `${shape} is no revision`);
      passTurnstile(doc);
      submitButton(doc).click();
      await waitFor(() => doc.querySelector('.receipt') !== null, 'the receipt');
      assert(doc.querySelector('.receipt h2')?.textContent === '已送出，等待審核', `${shape} answers nothing`);
      assert(mineOf(win).length === 2 && mineOf(win)[1].resentAs === null, 'and marks nothing');
    });
  }
  console.log('the draft brings the revision back, for the same VTuber and video');
}

async function testClearDraftResetsEverything(): Promise<void> {
  const nova = archive({ info: () => json(200, { title: '標題', thumbnail: thumb(VIDEO), date: '' }) });
  const extra = { revision: { slug: 'mizuki', videoId: VIDEO, revision: R1 }, resendOf: null };
  await withPage({ fetch: nova.fetch, storage: { [DRAFT]: draftWith(TYPED, extra) } }, async ({ win, doc }) => {
    await waitFor(() => isShown(byId(doc, 'archived-note')) && isShown(byId(doc, 'video-strip')), 'the restored form');
    type(win, named(doc, 'stream_date'), '');
    submitButton(doc).click();
    await waitFor(() => isShown(byId(doc, 'send-note')), 'a Note about it');
    const asked = nova.lookups.length;
    buttonLabelled(byId(doc, 'video-card'), '清除草稿').click();
    await aMoment();
    deepStrictEqual(Object.values(fieldsOf(doc)), ['', '', '', '', '', ''], 'every field is empty');
    assert(textOf(doc, 'picker-current') === '選擇 VTuber', 'the picker too');
    assert(rowsOf(doc).length === 0 && !isShown(byId(doc, 'songs-table')), 'no rows');
    for (const id of ['url-state', 'archived-note', 'video-strip', 'correction-tag', 'refusal-note', 'send-note']) assert(!isShown(byId(doc, id)), `no #${id}`);
    assert(labels(doc) === '提交 VOD,提交 VOD', 'and nothing to correct');
    deepStrictEqual(['vtuber', 'url', 'songs', 'warnings'].map((name) => line(doc, name).split(' ')[0]), ['todo', 'todo', 'todo', 'todo']);
    assert(doc.activeElement === named(doc, 'video_url'), 'focus is on the first field to type in');
    assert(draftOf(win) === null && nova.lookups.length === asked, 'nothing is stored or asked');
    assert(byId(doc, 'video-card').querySelector('.note') === null, 'and the draft Note is gone');

    choose(doc, 'gabu');
    enterUrl(win, doc, watch(VIDEO));
    await waitFor(() => named(doc, 'stream_title').value === '標題', 'the title of the same video, filled in again');
  });

  // What the page has said of the form goes too, where no field changes with it. What it says of the link that was
  // followed is not about the form, and stays.
  const songsOnly = { [DRAFT]: draftWith({ ...TYPED, streamer_slug: '', video_url: '', stream_title: '' }) };
  await resending('vod-99999999')({ fetch: novaWith().fetch, storage: songsOnly }, async ({ win, doc }) => {
    enterUrl(win, doc, 'https://example.com/x');
    await waitFor(() => all(doc, '.field-error').length === 1, 'an error');
    buttonLabelled(byId(doc, 'video-card'), '清除草稿').click();
    assert(all(doc, '.field-error, [aria-invalid]').length === 0, 'it is gone');
    assert(headNote(doc)?.textContent === UNKNOWN, 'the Note of the link is left');
  });

  // Pressing the button takes focus out of the URL field first: what is wrong with that URL no longer matters.
  await withPage({ fetch: novaWith().fetch, storage: songsOnly }, async ({ win, doc }) => {
    const clear = buttonLabelled(byId(doc, 'video-card'), '清除草稿');
    type(win, named(doc, 'video_url'), 'https://example.com/x');
    pointer(win, clear, 'pointerdown');
    leave(win, named(doc, 'video_url'));
    clickOn(win, clear);
    await aMoment();
    assert(named(doc, 'video_url').value === '' && all(doc, '.field-error').length === 0, 'an emptied field has no error');
  });
  console.log('清除草稿 leaves an empty form');
}

// --- ?resend= ----------------------------------------------------------------------------------------

const resentAsOf = (mine: Array<Record<string, unknown>>, id: string): unknown => must(mine.find((entry) => entry.id === id), id).resentAs;

async function testResendRefills(): Promise<void> {
  const nova = novaWith({ submit: () => taken() });
  const open = resending(OWN_ID);

  await open({ fetch: nova.fetch, storage: { [MINE]: mineWith(OWN) } }, async ({ win, doc }) => {
    deepStrictEqual(fieldsOf(doc), SENT, 'what was sent is back in the form');
    assert(textOf(doc, 'picker-current').includes('Gabu ch. 加百利 珈咘') && rowsOf(doc).length === 1, 'the picker and the table with it');
    assert(question(doc) === null && !isShown(byId(doc, 'refusal-note')), 'nothing is asked: there was nothing to lose');
    assert(headNote(doc) === null, 'and nothing is said to be missing');
    await waitFor(() => isShown(byId(doc, 'url-state')), 'the check');
    const { title, mine } = await sendAndRead(win, doc);
    assert(title === '已重新送出，等待審核', `it goes as a new version (saw ${title})`);
    assert(mine[0].id === NEW_ID && resentAsOf(mine, OWN_ID) === NEW_ID, 'and the first entry names it');
    assert(win.location.search === '', 'a reload does not fill the form again');
  });

  // A draft that is about something else is not thrown away unasked.
  const both = { [DRAFT]: draftWith(TYPED, { revision: { slug: 'mizuki', videoId: VIDEO, revision: R1 }, resendOf: null }), [MINE]: mineWith(OWN) };
  await open({ fetch: nova.fetch, storage: both }, async ({ win, doc }) => {
    await waitFor(() => question(doc) !== null, 'the question');
    const clear = buttonLabelled(byId(doc, 'video-card'), '清除草稿');
    assert(question(doc)?.previousElementSibling === clear, 'the question stands by the draft Note');
    await answerQuestion(doc, REFILL, '取消');
    deepStrictEqual(fieldsOf(doc), TYPED, 'the draft stays');
    assert(doc.activeElement === clear && draftOf(win) !== null, 'with its Note');
    assert(labels(doc) === '送出修正,送出修正', 'and the list it had loaded');
    assert(win.location.search === '', 'and a reload does not ask again');
  });
  await open({ fetch: nova.fetch, storage: both }, async ({ win, doc }) => {
    await answerQuestion(doc, REFILL, '取代');
    await waitFor(() => songsField(doc).value === SENT.songs, 'what was sent');
    deepStrictEqual(fieldsOf(doc), SENT, 'in every field');
    assert(draftOf(win) === null && byId(doc, 'video-card').querySelector('.note') === null, 'the draft is gone, with its Note');
    assert(labels(doc) === '提交 VOD,提交 VOD', 'and so is its loaded list');
    const { title, mine } = await sendAndRead(win, doc);
    assert(title === '已重新送出，等待審核' && resentAsOf(mine, OWN_ID) === NEW_ID, 'it goes as a new version');
  });

  // Only text can fill a field, and an entry that was only followed knows its VTuber and its video.
  const odd = { ...OWN, resend: { ...SENT, stream_title: 5, submitter_note: null, songs: ['x'] } };
  await open({ fetch: nova.fetch, storage: { [MINE]: mineWith(odd) } }, ({ doc }) => {
    deepStrictEqual(fieldsOf(doc), { ...SENT, stream_title: '', submitter_note: '', songs: '' });
  });
  await open({ fetch: nova.fetch, storage: { [MINE]: mineWith({ ...OWN, resend: null }) } }, ({ doc }) => {
    deepStrictEqual(fieldsOf(doc), { streamer_slug: 'gabu', video_url: watch(OTHER), stream_title: '', stream_date: '', submitter_note: '', songs: '' });
    assert(textOf(doc, 'picker-current').includes('Gabu'), 'the picker shows the VTuber');
  });
  console.log('?resend= fills the form with what was sent, and asks before it replaces a draft');
}

/** 清除草稿 stands beside the question about the draft, and may be pressed in place of an answer to it. */
async function testClearDraftEndsTheQuestion(): Promise<void> {
  const nova = novaWith();
  await resending(OWN_ID)({ fetch: nova.fetch, storage: { [DRAFT]: draftWith(TYPED), [MINE]: mineWith(OWN) } }, async ({ win, doc }) => {
    await waitFor(() => question(doc) !== null, 'the question');
    buttonLabelled(byId(doc, 'video-card'), '清除草稿').click();
    await aMoment();
    assert(question(doc) === null && draftOf(win) === null, 'the draft is gone, and the question with it');
    deepStrictEqual(Object.values(fieldsOf(doc)), ['', '', '', '', '', ''], 'nothing is filled in instead');
    assert(doc.activeElement === named(doc, 'video_url'), 'focus is on the first field to type in');
    assert(win.location.search === '', `a reload neither fills the form nor asks (saw ${win.location.search})`);
  });
  console.log('清除草稿 also ends the question that ?resend= has asked');
}

/** The Note at the head of the form's first card, or null. */
const headNote = (doc: Doc): El | null => {
  const first = byId(doc, 'video-card').firstElementChild as El | null;
  return first !== null && first.classList.contains('note') ? first : null;
};

/**
 * With nothing to fill in, `?resend=` says so at the head of the form, where the page opens: it answers the link
 * that was followed, not a press, so it neither scrolls the page nor stands by the button.
 */
async function testResendWithoutEntryKeepsTheDraft(): Promise<void> {
  const nothingToFill: Array<[what: string, id: string, mine: unknown[]]> = [
    ['an ID that is not stored', 'vod-99999999', [OWN]],
    ['a recommendation', 'sub-0123abcd', [{ ...OWN, id: 'sub-0123abcd', kind: 'vtuber' }]],
    ['an entry that knows no video', OWN_ID, [{ ...OWN, resend: null, videoId: null }]],
    ['no ID at all', 'x', [OWN]],
  ];
  for (const [what, id, mine] of nothingToFill) {
    // The check of the restored video never answers, so that nothing else is announced after the Note.
    const nova = novaWith({ check: () => heldAnswer().answer });
    let scrolled: string[] = [];
    const beforeScripts = (win: PageWindow): void => {
      scrolled = recordScrolls(win);
    };
    await resending(id)({ fetch: nova.fetch, storage: { [DRAFT]: draftWith(TYPED), [MINE]: mineWith(...mine) }, beforeScripts }, async ({ win, doc }) => {
      await aMoment();
      const note = must(headNote(doc), `${what}: a Note at the head of the form`);
      assert(note.className === 'note tone-info' && note.textContent === UNKNOWN, `${what}: it says there is nothing`);
      assert(note.firstElementChild?.tagName === 'SPAN' && note.children.length === 1, `${what}: built as the draft’s is, with nothing to press`);
      assert(note.nextElementSibling?.querySelector('button')?.textContent === '清除草稿', `${what}: over the draft’s Note`);
      assert(textOf(doc, 'live-polite') === UNKNOWN, `${what}: announced politely`);
      assert(scrolled.length === 0, `${what}: and the page is not scrolled`);
      assert(!isShown(byId(doc, 'refusal-note')) && question(doc) === null, `${what}: nothing is asked or offered`);
      deepStrictEqual(fieldsOf(doc), TYPED, `${what}: the draft is intact`);
      assert(draftOf(win) !== null, `${what}: and still stored`);

      type(win, named(doc, 'stream_title'), '改過');
      submitButton(doc).click();
      await aMoment();
      assert(isShown(byId(doc, 'send-note')) && headNote(doc) === note, `${what}: it stays while the form is edited and the button pressed`);
      buttonLabelled(byId(doc, 'video-card'), '清除草稿').click();
      assert(headNote(doc) === note && !note.hasAttribute('hidden'), `${what}: and once the draft is gone`);
    });
  }
  await resending('vod-99999999')({ fetch: novaWith().fetch }, ({ doc }) => {
    assert(headNote(doc)?.textContent === UNKNOWN && headNote(doc)?.nextElementSibling?.classList.contains('card-head') === true, 'with no draft it heads the card');
  });
  await withPage({ fetch: novaWith().fetch, storage: { [MINE]: mineWith(OWN) } }, ({ doc }) => {
    assert(headNote(doc) === null && !isShown(byId(doc, 'refusal-note')) && named(doc, 'video_url').value === '', 'a plain /vod starts empty and says nothing');
  });
  console.log('?resend= with nothing to fill in says so at the head of the form, and leaves the draft alone');
}

async function testResendIsNotADraftUntilEdited(): Promise<void> {
  const nova = novaWith({ info: () => json(200, { title: '標題', thumbnail: '', date: '2026-01-01' }) });
  const untitled = { ...OWN, resend: { ...SENT, stream_title: '' } };
  await resending(OWN_ID)({ fetch: nova.fetch, storage: { [MINE]: mineWith(untitled) } }, async ({ win, doc }) => {
    await waitFor(() => named(doc, 'stream_title').value === '標題', 'the title from YouTube');
    win.dispatchEvent(new win.Event('pagehide'));
    assert(draftOf(win) === null, 'what the entry holds needs no draft');
    type(win, named(doc, 'submitter_note'), '改了一下');
    win.dispatchEvent(new win.Event('pagehide'));
    const draft = must(draftOf(win), 'the draft of an edited form');
    assert(draft.fields.submitter_note === '改了一下' && draft.fields.songs === SENT.songs, 'which holds all of it');
    deepStrictEqual(draft.extra, { revision: null, resendOf: OWN_ID, autofill: { from: OTHER, fields: ['stream_title'] } }, 'what it answers, and what YouTube gave');
  });

  // A load that finds no list takes the revision out of the draft, but makes no draft of its own.
  const emptied = novaWith({ check: () => json(200, ARCHIVED) });
  await resending(OWN_ID)({ fetch: emptied.fetch, storage: { [MINE]: mineWith(OWN) } }, async ({ win, doc }) => {
    await waitFor(() => isShown(byId(doc, 'archived-note')), 'the offer');
    byId(doc, 'load-current-btn').click();
    await answerQuestion(doc, REPLACE, '取代');
    await waitFor(() => isShown(byId(doc, 'refusal-note')), 'the outcome');
    assert(draftOf(win) === null && fieldsOf(doc).songs === SENT.songs, 'nothing was edited');
  });

  // Nor is a form a draft that was typed into and emptied again.
  await withPage({ fetch: nova.fetch }, ({ win, doc }) => {
    type(win, named(doc, 'submitter_note'), '備註');
    win.dispatchEvent(new win.Event('pagehide'));
    assert(must(draftOf(win), 'the draft').extra === null, 'a draft of typed text alone has nothing extra');
    type(win, named(doc, 'submitter_note'), '');
    win.dispatchEvent(new win.Event('pagehide'));
    assert(draftOf(win) === null, 'an empty form leaves none');
  });
  console.log('a refilled form becomes a draft once it is edited');
}

async function testKeptDraftIsNotAResend(): Promise<void> {
  const nova = novaWith({ submit: () => taken() });
  const storage = { [DRAFT]: draftWith(TYPED), [MINE]: mineWith(OWN) };
  await resending(OWN_ID)({ fetch: nova.fetch, storage }, async ({ win, doc }) => {
    await answerQuestion(doc, REFILL, '取消');
    await aMoment();
    const { title, mine } = await sendAndRead(win, doc);
    assert(title === '已送出，等待審核', `the draft is another submission (saw ${title})`);
    assert(resentAsOf(mine, OWN_ID) === null, 'and answers nothing');
  });
  console.log('a draft that is kept does not answer the entry');
}

async function testAnAnswerSurvivesTheTrip(): Promise<void> {
  const nova = novaWith({ submit: () => taken() });
  let kept: Record<string, string> = {};
  await resending(OWN_ID)({ fetch: nova.fetch, storage: { [MINE]: mineWith(OWN) } }, ({ win, doc }) => {
    type(win, named(doc, 'submitter_note'), '改了一下');
    kept = goAway(win);
  });

  const edited = { ...SENT, submitter_note: '改了一下' };
  await withPage({ fetch: nova.fetch, storage: kept }, async ({ win, doc }) => {
    deepStrictEqual(fieldsOf(doc), edited, 'the edited form is back');
    const { title, mine } = await sendAndRead(win, doc);
    assert(title === '已重新送出，等待審核' && resentAsOf(mine, OWN_ID) === NEW_ID, 'and still answers the entry');
  });
  await resending(OWN_ID)({ fetch: nova.fetch, storage: kept }, async ({ win, doc }) => {
    await aMoment();
    assert(question(doc) === null && !isShown(byId(doc, 'refusal-note')), 'the same link asks nothing');
    deepStrictEqual(fieldsOf(doc), edited, 'and the edit is intact');

    // 清除草稿 ends the answer: the form that is sent next is another submission, and a reload does not fill it again.
    buttonLabelled(byId(doc, 'video-card'), '清除草稿').click();
    assert(named(doc, 'songs').value === '' && win.location.search === '', 'nothing of it is left');
    fillIn(win, doc);
    const { title, mine } = await sendAndRead(win, doc);
    assert(title === '已送出，等待審核' && resentAsOf(mine, OWN_ID) === null, 'nor in what is sent next');
  });
  console.log('what a form answers travels with its draft, until the draft is cleared');
}

// --- What a lookup filled in -------------------------------------------------------------------------

/** What YouTube says of a video here. Nova gives no date today, but one that it gave would follow the same rules. */
const infoOf = (videoId: string | null): { title: string; thumbnail: string; date: string } => ({
  title: `歌回 ${videoId}`,
  thumbnail: '',
  date: videoId === VIDEO ? '2026-01-12' : '2026-02-02',
});
/** A Nova that has every video's title and date, unless `answers` says otherwise. */
const knowing = (answers: Partial<Answers> = {}): Nova => novaWith({ info: ({ videoId }) => json(200, infoOf(videoId)), ...answers });
/** One that knows `VIDEO` alone: the lookup of any other video fails. */
const knowingOne = (): Nova => knowing({ info: ({ videoId }) => (videoId === VIDEO ? json(200, infoOf(videoId)) : json(502, { error: 'x' })) });

/** The two fields that a lookup fills in, as they are now, and what they hold for each video. */
const filledIn = (doc: Doc): string[] => [named(doc, 'stream_title').value, named(doc, 'stream_date').value];
const OF_VIDEO = [infoOf(VIDEO).title, infoOf(VIDEO).date];
const OF_OTHER = [infoOf(OTHER).title, infoOf(OTHER).date];
const EMPTIED = ['', ''];

/** What a draft and a stored submission keep of it: the names of the fields and their video, and none of the values. */
const FROM_VIDEO = { from: VIDEO, fields: ['stream_title', 'stream_date'] };

const known = (doc: Doc): Promise<void> => waitFor(() => isShown(byId(doc, 'video-strip')), 'what YouTube says of the video');

/** Sends the form, which Nova refuses, and gives the video, the title and the date that went out. */
async function sentOf(nova: Nova, doc: Doc): Promise<unknown[]> {
  const body = await submitOnce(nova, doc);
  return [body.video_url, body.stream_title, body.stream_date];
}

/**
 * A title and a date that a lookup filled in are about its video. They go as soon as the URL names another one, while
 * its field still has focus, and the next answer fills them in again.
 */
async function testFilledFieldsGoWithTheVideo(): Promise<void> {
  const nova = knowing();
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    const url = named(doc, 'video_url');
    enterUrl(win, doc, watch(VIDEO));
    await known(doc);
    const alike: Array<[text: string, what: string]> = [
      ['', 'an empty URL'],
      ['https://www.youtube.com/wat', 'half a URL'],
      [`https://youtu.be/${VIDEO}?t=5`, 'the same video, written another way,'],
    ];
    for (const [text, what] of alike) {
      type(win, url, text);
      deepStrictEqual(filledIn(doc), OF_VIDEO, `${what} changes no other field`);
    }
    // An event that brings no change, as an input method may fire, makes no field the visitor's.
    type(win, named(doc, 'stream_title'), OF_VIDEO[0]);
    type(win, url, watch(OTHER));
    deepStrictEqual(filledIn(doc), EMPTIED, 'another video empties both at once');
    type(win, url, watch(VIDEO));
    deepStrictEqual(filledIn(doc), OF_VIDEO, 'back at the first one, what is known of it fills them');
    leave(win, url);
    await aMoment();
    assert(lookupsOf(nova, '/vod/api/video-info').length === 1, 'and nobody is asked again');
    enterUrl(win, doc, watch(OTHER));
    await waitFor(() => filledIn(doc)[0] !== '', 'the next answer');
    deepStrictEqual(filledIn(doc), OF_OTHER, 'which fills them with what it says');
    type(win, named(doc, 'stream_title'), '');
    type(win, url, `https://youtu.be/${OTHER}`);
    deepStrictEqual(filledIn(doc), ['', OF_OTHER[1]], 'a title that the visitor takes out stays out while the video is the same');
  });

  const partly = knowingOne();
  await withPage({ fetch: partly.fetch }, async ({ win, doc }) => {
    fillIn(win, doc);
    await known(doc);
    enterUrl(win, doc, watch(OTHER));
    await waitFor(() => lookupsOf(partly, '/vod/api/video-info').length === 2, 'the lookup that fails');
    await aMoment();
    deepStrictEqual(await sentOf(partly, doc), [watch(OTHER), '', ''], 'after a lookup that fails they are empty, for Nova to fill in');
  });

  const quick = knowing();
  await withPage({ fetch: quick.fetch }, async ({ win, doc }) => {
    fillIn(win, doc);
    await known(doc);
    type(win, named(doc, 'video_url'), watch(OTHER));
    deepStrictEqual(await sentOf(quick, doc), [watch(OTHER), '', ''], 'Enter in the URL field sends nothing of the first video either');
  });
  console.log('what a lookup filled in goes as soon as the URL names another video');
}

/** What the visitor typed or edited is theirs: no URL and no answer changes it, in this visit or in a later one. */
async function testTypedFieldsStay(): Promise<void> {
  const cases: Array<[what: string, before: string[], after: string[], title: string]> = [
    ['typed before the answer', ['我的標題'], [], '我的標題'],
    ['edited after it', [], ['改過的標題'], '改過的標題'],
    ['edited, and put back by hand', [], ['改過的標題', OF_VIDEO[0]], OF_VIDEO[0]],
  ];
  for (const [what, before, after, title] of cases) {
    const nova = knowing({ submit: () => taken() });
    let kept: Record<string, string> = {};
    /** Names a video, and waits for what is known of it: its date, which is the lookup's, and the title as it was. */
    const turnTo = async (win: PageWindow, doc: Doc, videoId: string): Promise<void> => {
      enterUrl(win, doc, watch(videoId));
      await waitFor(() => filledIn(doc)[1] === infoOf(videoId).date, `${what}: the date of ${videoId}`);
      assert(filledIn(doc)[0] === title, `${what}: the title stays (saw ${filledIn(doc)[0]})`);
    };
    await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
      for (const text of before) type(win, named(doc, 'stream_title'), text);
      enterUrl(win, doc, watch(VIDEO));
      await known(doc);
      for (const text of after) type(win, named(doc, 'stream_title'), text);
      await turnTo(win, doc, OTHER);
      type(win, songsField(doc), LIST);
      choose(doc, 'mizuki');
      kept = goAway(win);
    });
    await withPage({ fetch: nova.fetch, storage: kept }, async ({ win, doc }) => {
      await turnTo(win, doc, VIDEO);
      await sendAndRead(win, doc);
      kept = goAway(win);
    });
    await resending(NEW_ID)({ fetch: nova.fetch, storage: kept }, async ({ win, doc }) => {
      await turnTo(win, doc, OTHER);
    });
  }
  console.log('what the visitor typed or edited outlives a change of the URL, a restore and a refill');
}

/** Which fields are a lookup's is kept with the draft: a restored form goes on as if the visitor had never left. */
async function testRestoredFieldsGoWithTheVideo(): Promise<void> {
  let kept: Record<string, string> = {};
  await withPage({ fetch: knowing().fetch }, async ({ win, doc }) => {
    fillIn(win, doc);
    await known(doc);
    type(win, named(doc, 'submitter_note'), '備註');
    kept = goAway(win);
  });
  deepStrictEqual((JSON.parse(kept[DRAFT]) as StoredDraft).extra, { revision: null, resendOf: null, autofill: FROM_VIDEO }, 'the draft says which, and of which video');

  const cases: Array<[what: string, nova: Nova, expected: string[]]> = [
    ['with an answer about the second video', knowing(), OF_OTHER],
    ['with none', knowingOne(), EMPTIED],
  ];
  for (const [what, nova, expected] of cases) {
    await withPage({ fetch: nova.fetch, storage: kept }, async ({ win, doc }) => {
      deepStrictEqual(filledIn(doc), OF_VIDEO, `${what}: both are back`);
      await known(doc);
      enterUrl(win, doc, watch(OTHER));
      deepStrictEqual(filledIn(doc), EMPTIED, `${what}: the second video empties them`);
      await waitFor(() => lookupsOf(nova, '/vod/api/video-info').length === 2, `${what}: the second lookup`);
      await aMoment();
      passTurnstile(doc);
      deepStrictEqual(await sentOf(nova, doc), [watch(OTHER), ...expected], `${what}: what is sent`);
    });
  }

  // The second video is pasted while the lookup of the first, which the restore has asked for, is still out.
  const first = heldAnswer();
  const slow = knowing({ info: ({ videoId }) => (videoId === VIDEO ? first.answer : json(200, infoOf(videoId))) });
  await withPage({ fetch: slow.fetch, storage: kept }, async ({ win, doc }) => {
    await aMoment();
    assert(lookupsOf(slow, '/vod/api/video-info').length === 1 && !isShown(byId(doc, 'video-strip')), 'the first video is asked about, and not yet known');
    enterUrl(win, doc, watch(OTHER));
    deepStrictEqual(filledIn(doc), EMPTIED, 'the second one empties them all the same');
    await known(doc);
    first.give(json(200, infoOf(VIDEO)));
    await aMoment();
    passTurnstile(doc);
    deepStrictEqual(await sentOf(slow, doc), [watch(OTHER), ...OF_OTHER], 'and the late answer changes nothing of what is sent');
  });

  // The answer about the same video, asked for again, brings a field up to date, and takes nothing that it lacks.
  const renamed = knowing({ info: () => json(200, { title: '改名後的歌回', thumbnail: '', date: '' }) });
  await withPage({ fetch: renamed.fetch, storage: kept }, async ({ win, doc }) => {
    await waitFor(() => filledIn(doc)[0] === '改名後的歌回', 'the title of today');
    assert(filledIn(doc)[1] === OF_VIDEO[1], 'the date stays');
    type(win, named(doc, 'video_url'), watch(OTHER));
    deepStrictEqual(filledIn(doc), EMPTIED, 'and is still the lookup’s, as the title is');
  });

  // A draft that was stored before the answer came: the title is filled in after the restore, and kept from then on.
  await withPage({ fetch: knowing({ info: () => heldAnswer().answer }).fetch }, ({ win, doc }) => {
    enterUrl(win, doc, watch(VIDEO));
    kept = goAway(win);
  });
  await withPage({ fetch: knowing().fetch, storage: kept }, async ({ win, doc }) => {
    await known(doc);
    type(win, named(doc, 'submitter_note'), '備註');
    kept = goAway(win);
  });
  await withPage({ fetch: knowing().fetch, storage: kept }, ({ win, doc }) => {
    deepStrictEqual(filledIn(doc), OF_VIDEO, 'restored once more');
    type(win, named(doc, 'video_url'), watch(OTHER));
    deepStrictEqual(filledIn(doc), EMPTIED, 'they go as well');
  });
  console.log('a restored draft tells what a lookup filled in from what was typed');
}

/** 重新提交 with the URL put right: what the first submission took from the wrong video does not go out again. */
async function testRefilledFieldsGoWithTheVideo(): Promise<void> {
  const answer = heldAnswer();
  const nova = knowing({ submit: () => answer.answer });
  let kept: Record<string, string> = {};
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    fillIn(win, doc);
    await known(doc);
    submitButton(doc).click();
    await waitFor(() => nova.submits.length === 1, 'the submission');
    // What is kept is what was sent: an edit made while the request is out is no part of it.
    type(win, named(doc, 'stream_title'), '晚了一步');
    answer.give(taken());
    await waitFor(() => doc.querySelector('.receipt') !== null, 'the receipt');
    const resend = mineOf(win)[0].resend as Record<string, unknown>;
    deepStrictEqual([resend.stream_title, resend.stream_date, resend.autofill], [...OF_VIDEO, FROM_VIDEO], 'the entry says which fields, and of which video');
    kept = goAway(win);
  });

  const again = knowing();
  await resending(NEW_ID)({ fetch: again.fetch, storage: kept }, async ({ win, doc }) => {
    deepStrictEqual(filledIn(doc), OF_VIDEO, 'what was sent is back');
    enterUrl(win, doc, watch(OTHER));
    deepStrictEqual(filledIn(doc), EMPTIED, 'and goes with its video');
    await waitFor(() => filledIn(doc)[0] !== '', 'the title of the second');
    passTurnstile(doc);
    deepStrictEqual(await sentOf(again, doc), [watch(OTHER), ...OF_OTHER], 'which is what is sent');
  });
  console.log('重新提交 with another URL sends nothing of the first video');
}

/** The record comes out of storage, where anything may have been written. */
async function testOddRecordsOfAutofill(): Promise<void> {
  const title = 'stream_title';
  const odd: unknown[] = [
    null,
    'x',
    7,
    [title],
    {},
    { fields: [title] },
    { from: '', fields: [title] },
    { from: 5, fields: [title] },
    { from: VIDEO },
    { from: VIDEO, fields: title },
    { from: VIDEO, fields: { 0: title, length: 1 } },
    { from: VIDEO, fields: [[title], null, 'video_url', 'submitter_note', 'songs', 'streamer_slug', 'toString', '__proto__'] },
  ];
  const fields = { ...TYPED, stream_date: '2026-03-03', submitter_note: '備註' };
  /** Opens the form with `autofill` in a draft, then in a stored submission. */
  const eachWay = async (autofill: unknown, run: (win: PageWindow, doc: Doc, where: string) => void): Promise<void> => {
    const shape = JSON.stringify(autofill);
    const draft = { [DRAFT]: draftWith(fields, { revision: null, resendOf: null, autofill }) };
    await withPage({ fetch: novaWith().fetch, storage: draft }, ({ win, doc }) => run(win, doc, `${shape} in a draft`));
    const entry = { [MINE]: mineWith({ ...OWN, resend: { ...fields, autofill } }) };
    await resending(OWN_ID)({ fetch: novaWith().fetch, storage: entry }, ({ win, doc }) => run(win, doc, `${shape} in a submission`));
  };
  for (const autofill of odd) {
    await eachWay(autofill, (win, doc, where) => {
      type(win, named(doc, 'video_url'), watch(OTHER));
      deepStrictEqual(fieldsOf(doc), { ...fields, video_url: watch(OTHER) }, `${where} makes no field a lookup’s`);
    });
  }
  // One of another video than the URL beside it: those values are not about what the form names.
  await eachWay({ from: OTHER, fields: [title] }, (_, doc, where) => {
    deepStrictEqual(fieldsOf(doc), { ...fields, stream_title: '' }, `${where}: the title goes, and nothing else`);
  });
  console.log('a record of the wrong shape makes no field a lookup’s');
}

/** A draft keeps nothing of fields that a lookup left empty, and a form back at its starting state is still none. */
async function testNothingFilledInIsNotKept(): Promise<void> {
  await withPage({ fetch: knowing().fetch }, async ({ win, doc }) => {
    const draftNow = (): StoredDraft | null => {
      win.dispatchEvent(new win.Event('pagehide'));
      return draftOf(win);
    };
    enterUrl(win, doc, watch(VIDEO));
    await known(doc);
    type(win, named(doc, 'stream_date'), '');
    deepStrictEqual(must(draftNow(), 'the draft').extra, { revision: null, resendOf: null, autofill: { from: VIDEO, fields: ['stream_title'] } }, 'the title alone');
    type(win, named(doc, 'stream_title'), '');
    assert(must(draftNow(), 'the draft').extra === null, 'with both taken out there is nothing to keep');
    type(win, named(doc, 'video_url'), '');
    assert(draftNow() === null, 'and an empty form is no draft');
  });
  console.log('empty fields keep nothing, and make no draft');
}

async function testFieldTextOnAPhone(): Promise<void> {
  await withPage({}, ({ win, doc }) => checkFieldText(win, doc));
}

void runTests('vod-page.dom.test', [
  testRequestBodyUnchanged,
  testUrlStates,
  testAnswersBelongToWhatWasAsked,
  testVideoStrip,
  testUnreadableUrl,
  testNothingMovesUnderAPress,
  testParsedTableChecks,
  testTableRows,
  testSummaryWaitsForThePause,
  testLoadAsksInPage,
  testLoadKeepsWhatWasTyped,
  testRevisionFollowsTheVideo,
  testCorrectionTagFollowsTheVideo,
  testMissingFieldsAreMarked,
  testOneRequestAtATime,
  testHeldEnterIsOnePress,
  testRefusals,
  testRefusalGoes,
  testWhereEachAnswerIsSaid,
  testOneNoteAtATime,
  testClearAndRefillHideBothNotes,
  testPhoneBarNamesTheErrors,
  testReloadAfterListChanged,
  testReloadIsForWhatWasSent,
  testPrecheckFollowsTurnstile,
  testPrecheckFollowsTheFields,
  testSuccessShowsReceiptAndTracks,
  testReceiptSurvivesTurnstile,
  testDraftKeepsRevisionOnlyForSameVideo,
  testClearDraftResetsEverything,
  testResendRefills,
  testClearDraftEndsTheQuestion,
  testResendWithoutEntryKeepsTheDraft,
  testResendIsNotADraftUntilEdited,
  testKeptDraftIsNotAResend,
  testAnAnswerSurvivesTheTrip,
  testFilledFieldsGoWithTheVideo,
  testTypedFieldsStay,
  testRestoredFieldsGoWithTheVideo,
  testRefilledFieldsGoWithTheVideo,
  testOddRecordsOfAutofill,
  testNothingFilledInIsNotKept,
  testFieldTextOnAPhone,
]);
