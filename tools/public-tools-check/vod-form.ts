/**
 * The scenarios of /vod's form: the check of a video, the load of an archived list, sending, the revision that a
 * loaded list carries, and how its rows read. They were ported from an earlier check of the form (the header of
 * ../public-tools-check.ts says which of its scenarios no longer apply). They run without the network: every
 * other origin is blocked, `window.turnstile` and its hidden token field are stand-ins, and every `/vod/api/*`
 * request is answered here. The page itself is the worker's.
 */
import type { Page, Route } from 'playwright';
import {
  eventually,
  fulfillJson,
  hasFocus,
  held,
  must,
  open,
  pickStreamer,
  same,
  sleep,
  until,
  withPage,
  type Env,
  type Scenario,
} from './shared';

/** The fixture's two VTubers: the mocks call a video archived for A, and not for B. */
const A = 'gate-one';
const B = 'gate-two';

const URL_A = 'https://www.youtube.com/watch?v=ARCHIVED001';
const OTHER_URL = 'https://www.youtube.com/watch?v=OTHERVIDEO1';
const NEW_URL = 'https://www.youtube.com/watch?v=NEWVIDEO001';
const LIST = '01. 0:00:30 ~ 0:05:30 Song A / Artist A\n02. 0:05:30 ~ 0:10:00 Song B / Artist B';
const LIST_2 = '01. 0:00:40 ~ 0:05:30 Song A / Artist A\n02. 0:05:30 ~ 0:10:00 Song B / Artist B';
const TYPED = '01. 0:01:00 Mine / Me';
const NO_TITLE_PASTE = '0:01:40 A / X\n0:04:10 / D / W\n0:05:00 B / Y\n0:08:20 C / Z';
const REV_1 = '1'.repeat(64);
const REV_2 = '2'.repeat(64);

const NONE = { count: 0, hasApproved: false, pendingCount: 0, rejectedCount: 0, latestStatus: null };
const NOT_SUBMITTED = { exists: false, archived: false, ...NONE };
const ARCHIVED = { exists: true, archived: true, ...NONE, count: 1, hasApproved: true, latestStatus: 'approved' };
const APPROVED_ONLY = { ...ARCHIVED, archived: false };

/** The state line under the URL, as `stateLine` reads it. */
const ARCHIVED_STATE = ['已收錄 · 可送出修正', 'info', '此 VOD 已收錄。若發現錯誤，可以送出修正'];
const NEW_STATE = ['可提交', 'ok', '此 VOD 尚未被提交'];
const APPROVED_STATE = ['已通過 · 尚未收錄', 'ok', '此 VOD 已通過審核，尚未收錄。若發現錯誤，可以重新提交'];

const REPLACE_QUESTION = '要用目前歌單取代欄位裡的內容嗎？';
const NO_LIST = { tone: 'neutral', text: '這支影片還沒有收錄的歌單', reload: false };
const LOAD_FAILED = { tone: 'neutral', text: '無法載入目前歌單，請稍後再試', reload: false };
const NO_CHANGES = { tone: 'info', text: '與目前歌單相同，沒有需要修正的地方', reload: false };
const LIST_CHANGED = { tone: 'warn', text: '目前歌單在你載入之後更新過了。請重新載入（會取代欄位裡的內容），再修正一次。', reload: true };
const NO_TITLE = '沒有歌名（會略過）';

interface Reply {
  status?: number;
  json?: unknown;
  abort?: boolean;
  hold?: Promise<void>;
}

interface SentSong {
  song_title: string;
  original_artist: string;
  start_timestamp: string;
  end_timestamp: string | null;
}

interface SentBody {
  streamer_slug: string;
  video_url: string;
  base_revision?: string;
  songs: SentSong[];
}

/** What each route of `/vod/api/*` answers, by the number of the request. */
interface Answers {
  check?: (url: URL, n: number) => Reply;
  current?: (url: URL, n: number) => Reply;
  submit?: (body: SentBody, n: number) => Reply;
}

/** The requests each route was sent. */
interface Calls {
  check: URL[];
  current: URL[];
  submit: SentBody[];
}

interface Form {
  page: Page;
  calls: Calls;
}

type OpenForm = (answers?: Answers) => Promise<Form>;

/** Turnstile's stand-in, and a list of the CSP violations that the page reports. */
const STAND_IN = `
window.__violations = [];
document.addEventListener('securitypolicyviolation', function (event) {
  window.__violations.push(event.violatedDirective + ' blocked ' + event.blockedURI);
});
window.__turnstile = { resets: 0, removed: 0 };
window.turnstile = {
  reset: function () { window.__turnstile.resets += 1; },
  remove: function () { window.__turnstile.removed += 1; }
};
document.addEventListener('DOMContentLoaded', function () {
  var widget = document.querySelector('.cf-turnstile');
  if (!widget) return;
  var field = document.createElement('input');
  field.type = 'hidden';
  field.name = 'cf-turnstile-response';
  field.value = 'gate-token';
  widget.appendChild(field);
});
`;

async function answerVodApi(route: Route, answers: Answers, calls: Calls): Promise<void> {
  const url = new URL(route.request().url());
  let reply: Reply = { status: 404 };
  if (url.pathname === '/vod/api/video-info') reply = { json: { title: 'Gate stream', date: '2026-01-02', thumbnail: '' } };
  if (url.pathname === '/vod/api/check') {
    reply = (answers.check ?? (() => ({ json: NOT_SUBMITTED })))(url, calls.check.push(url) - 1);
  }
  if (url.pathname === '/vod/api/current') {
    reply = (answers.current ?? (() => ({ json: { archived: true, text: LIST } })))(url, calls.current.push(url) - 1);
  }
  if (url.pathname === '/vod/api/submit') {
    const body = route.request().postDataJSON() as SentBody;
    reply = (answers.submit ?? (() => ({ status: 201, json: { id: 'vod-0a1b2c3d', kind: 'new' } })))(body, calls.submit.push(body) - 1);
  }
  await reply.hold;
  if (reply.abort) return route.abort();
  return fulfillJson(route, reply.status ?? 200, reply.json ?? {});
}

/** Runs one scenario on /vod. It opens the form itself, once it has said what the routes answer. */
async function onVodForm(env: Env, run: (openForm: OpenForm) => Promise<void>): Promise<void> {
  await withPage(env, {}, async (page) => {
    // The page asks its questions in itself: a native dialog would be a mistake.
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.message());
      void dialog.dismiss();
    });
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(String(err)));
    await run(async (answers = {}) => {
      const calls: Calls = { check: [], current: [], submit: [] };
      await page.route((url) => url.origin !== env.nova, (route) => route.abort());
      await page.route(
        (url) => url.origin === env.nova && url.pathname.startsWith('/vod/api/'),
        (route) => answerVodApi(route, answers, calls),
      );
      await page.addInitScript({ content: STAND_IN });
      await open(page, `${env.nova}/vod`);
      return { page, calls };
    });
    const violations = await page.evaluate(() => (window as unknown as { __violations?: string[] }).__violations ?? []);
    same({ errors, violations, dialogs }, { errors: [], violations: [], dialogs: [] }, 'page errors, CSP violations and dialogs');
  });
}

function scenario(name: string, run: (openForm: OpenForm) => Promise<void>): Scenario {
  return { name, run: (env) => onVodForm(env, run) };
}

// --- Reading the form -----------------------------------------------------------------------------------

/** The state line under the URL, `[pill, tone, sentence]`, or null while it is hidden. */
function stateLine(page: Page): Promise<string[] | null> {
  return page.evaluate(() => {
    if (document.getElementById('url-state')?.hidden !== false) return null;
    const pill = document.getElementById('url-pill')!;
    return [pill.textContent ?? '', pill.className.replace('pill tone-', ''), document.getElementById('url-sentence')!.textContent ?? ''];
  });
}

/** The Note of the songs card for a refusal or a load, or null while it is hidden. */
function note(page: Page): Promise<{ tone: string; text: string; reload: boolean } | null> {
  return page.evaluate(() => {
    const box = document.getElementById('refusal-note')!;
    if (box.hidden) return null;
    return {
      tone: box.className.replace('note tone-', ''),
      text: document.getElementById('refusal-text')!.textContent ?? '',
      reload: !document.getElementById('reload-current-btn')!.hidden,
    };
  });
}

/** The Note between the widget and the button, for what is not about the list, or null while it is hidden. */
function sendNote(page: Page): Promise<{ tone: string; text: string } | null> {
  return page.evaluate(() => {
    const box = document.getElementById('send-note')!;
    return box.hidden ? null : { tone: box.className.replace('note tone-', ''), text: document.getElementById('send-text')!.textContent ?? '' };
  });
}

/** The rows of the songs table: name, artist, start, end, and the pills of the check. */
function rows(page: Page): Promise<string[][]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('#songs-tbody > tr')).map((row) => [
      ...['.song-name', '.song-artist', '.song-start', '.song-end'].map((cell) => row.querySelector(cell)?.textContent ?? ''),
      Array.from(row.querySelectorAll('.song-checks > .pill'), (pill) => pill.textContent).join(' '),
    ]),
  );
}

const summary = (page: Page): Promise<string[]> => page.locator('#songs-summary > .pill').allTextContents();
const songsText = (page: Page): Promise<string> => page.inputValue('#songs-textarea');
const loadShown = (page: Page): Promise<boolean> => page.locator('#load-current-btn').isVisible();
const busy = (page: Page, selector: string): Promise<string | null> => page.getAttribute(selector, 'aria-disabled');
const question = (page: Page): Promise<string[]> => page.locator('.confirm-pop p').allTextContents();
const turnstile = (page: Page): Promise<{ resets: number; removed: number }> =>
  page.evaluate(() => (window as unknown as { __turnstile: { resets: number; removed: number } }).__turnstile);

// --- What a contributor does ----------------------------------------------------------------------------

const load = (page: Page): Promise<void> => page.click('#load-current-btn');
const answerQuestion = (page: Page, label: '取代' | '取消'): Promise<void> => page.locator('.confirm-pop button', { hasText: label }).click();

/** Types a URL and leaves the field. */
async function enterUrl(page: Page, url: string): Promise<void> {
  await page.fill('#video-url', url);
  await page.locator('#video-url').blur();
}

/** Types a URL and leaves the field, and waits for what YouTube says: a check would have been asked by then. */
async function enterUrlAndWait(page: Page, url: string): Promise<void> {
  await Promise.all([page.waitForResponse((response) => response.url().includes('/vod/api/video-info')), enterUrl(page, url)]);
}

/** A's archived video, until the button that loads its list shows. */
async function showArchived(page: Page): Promise<void> {
  await pickStreamer(page, A);
  await enterUrl(page, URL_A);
  await page.locator('#load-current-btn').waitFor();
}

/** Submits, and waits until the request went out and its answer was taken in. */
async function send(page: Page, calls: Calls): Promise<SentBody> {
  const before = calls.submit.length;
  await page.click('#submit-btn');
  await until(() => calls.submit.length > before, 'submission');
  await until(() => page.evaluate(() => document.querySelector('#submit-btn[aria-disabled="true"]') === null), 'answer taken in');
  return calls.submit[before];
}

/** Releases a held answer of `path`, and waits until the page has read it. */
async function deliver(page: Page, answer: { release: () => void }, path: string): Promise<void> {
  const response = page.waitForResponse((r) => new URL(r.url()).pathname === path);
  answer.release();
  await (await response).finished();
  // The page reads the body and acts on it in tasks after this one.
  await sleep(100);
}

const archivedForA = (url: URL): Reply => ({ json: url.searchParams.get('streamer_slug') === A ? ARCHIVED : NOT_SUBMITTED });
const withRevision = (revision: string, text = LIST): Reply => ({ json: { archived: true, text, revision } });
/** A refusal that leaves the form as it is, so that it can be sent again. */
const noChanges = (): Reply => ({ status: 422, json: { error: 'no_changes' } });

/** A's archived video with its list loaded, by default LIST at REV_1, every submission refused. */
async function loadedForm(openForm: OpenForm, answers: Answers = {}, text = LIST): Promise<Form> {
  const form = await openForm({
    check: () => ({ json: ARCHIVED }),
    current: () => withRevision(REV_1),
    submit: noChanges,
    ...answers,
  });
  await showArchived(form.page);
  await load(form.page);
  await eventually(() => songsText(form.page), text, 'the loaded list');
  return form;
}

// --- The check of a video -------------------------------------------------------------------------------

const CHECKS: Scenario[] = [
  scenario('vod check: an archived VOD offers its list', async (openForm) => {
    const { page, calls } = await openForm({ check: () => ({ json: ARCHIVED }) });
    await pickStreamer(page, A);
    await enterUrl(page, URL_A);
    await eventually(() => stateLine(page), ARCHIVED_STATE, 'the state of the video');
    same([await loadShown(page), await page.locator('#load-current-btn').textContent()], [true, '載入目前歌單'], 'the load button');
    same([calls.check[0].searchParams.get('streamer_slug'), calls.check[0].searchParams.get('url')], [A, URL_A], 'the check asked');
  }),
  ...(
    [
      ['a new video', NOT_SUBMITTED, NEW_STATE],
      // What the worker answers for a URL it cannot read.
      ['an answer that only says it does not exist', { exists: false }, NEW_STATE],
      ['an approved VOD not yet archived', APPROVED_ONLY, APPROVED_STATE],
      [
        'pending submissions',
        { ...NOT_SUBMITTED, exists: true, count: 2, pendingCount: 2 },
        ['審核中 · 2 筆', 'warn', '此 VOD 已有 2 筆提交（審核中），你仍可提交新版本'],
      ],
      [
        'a rejected submission',
        { ...NOT_SUBMITTED, exists: true, count: 1, rejectedCount: 1 },
        ['先前未通過 · 可重新提交', 'danger', '此 VOD 先前的提交未通過，歡迎重新提交修正版本'],
      ],
    ] as const
  ).map(([what, json, state]) =>
    scenario(`vod check: ${what} reads as such, with no button`, async (openForm) => {
      const { page } = await openForm({ check: () => ({ json }) });
      await pickStreamer(page, A);
      await enterUrl(page, OTHER_URL);
      await eventually<readonly string[] | null>(() => stateLine(page), state, 'the state of the video');
      same(await loadShown(page), false, 'the load button');
    }),
  ),
  scenario('vod check: another video hides the button before its own answer', async (openForm) => {
    const late = held();
    const { page } = await openForm({
      check: (_url, n) => (n === 0 ? { json: ARCHIVED } : { json: NOT_SUBMITTED, hold: late.released }),
    });
    await showArchived(page);
    // Typed over, the focus still in the field: nothing has been asked of this video yet.
    await page.fill('#video-url', OTHER_URL);
    same([await stateLine(page), await loadShown(page)], [null, false], 'the state and the button before its check');
    await page.locator('#video-url').blur();
    late.release();
    await eventually(() => stateLine(page), NEW_STATE, 'its state');
    same(await loadShown(page), false, 'the load button');
  }),
  scenario('vod check: a cleared URL takes the button and the state away', async (openForm) => {
    const { page } = await openForm({ check: () => ({ json: ARCHIVED }) });
    await showArchived(page);
    await enterUrl(page, '');
    same([await stateLine(page), await loadShown(page)], [null, false], 'the state and the button');
    same(await page.locator('#video-url-error').count(), 0, 'an error under the empty field');
  }),
  scenario('vod check: a failed check of another video shows nothing', async (openForm) => {
    const { page, calls } = await openForm({ check: (_url, n) => (n === 0 ? { json: ARCHIVED } : { abort: true }) });
    await showArchived(page);
    const failed = page.waitForEvent('requestfailed', (request) => request.url().includes('/vod/api/check'));
    await enterUrl(page, OTHER_URL);
    await failed;
    await sleep(100);
    same([calls.check.length, await stateLine(page), await loadShown(page)], [2, null, false], 'the checks, the state and the button');
  }),
  scenario('vod check: nothing is asked without a VTuber', async (openForm) => {
    const { page, calls } = await openForm({ check: () => ({ json: ARCHIVED }) });
    await enterUrlAndWait(page, URL_A);
    same([calls.check.length, await loadShown(page)], [0, false], 'the checks and the button');
  }),
  scenario('vod check: choosing the VTuber after the URL asks', async (openForm) => {
    const { page, calls } = await openForm({ check: archivedForA });
    await enterUrlAndWait(page, URL_A);
    same(calls.check.length, 0, 'checks without a VTuber');
    await pickStreamer(page, A);
    await eventually(() => stateLine(page), ARCHIVED_STATE, 'the state of the video');
    same([await loadShown(page), calls.check.at(-1)?.searchParams.get('streamer_slug')], [true, A], 'the button, and whose check');
  }),
  scenario('vod check: switching to the VTuber who has it brings the button', async (openForm) => {
    const { page } = await openForm({ check: archivedForA });
    await pickStreamer(page, B);
    await enterUrl(page, URL_A);
    await eventually(() => stateLine(page), NEW_STATE, "the other VTuber's state");
    same(await loadShown(page), false, 'the load button');
    await pickStreamer(page, A);
    await eventually(() => loadShown(page), true, 'the load button');
  }),
  scenario('vod check: switching to a VTuber who has not takes it away', async (openForm) => {
    const { page } = await openForm({ check: archivedForA });
    await showArchived(page);
    await pickStreamer(page, B);
    await eventually(() => stateLine(page), NEW_STATE, "the other VTuber's state");
    same(await loadShown(page), false, 'the load button');
  }),
  scenario('vod check: a late answer for the previous VTuber is dropped', async (openForm) => {
    const late = held();
    const { page, calls } = await openForm({
      check: (url) => ({ ...archivedForA(url), hold: url.searchParams.get('streamer_slug') === A ? late.released : undefined }),
    });
    await pickStreamer(page, A);
    await enterUrl(page, URL_A);
    await until(() => calls.check.length === 1, "check of A's");
    await pickStreamer(page, B);
    await eventually(() => stateLine(page), NEW_STATE, "B's state");
    await deliver(page, late, '/vod/api/check');
    same([await stateLine(page), await loadShown(page)], [NEW_STATE, false], 'the state and the button after the late answer');
  }),
];

// --- 載入目前歌單 ----------------------------------------------------------------------------------------

const LOADS: Scenario[] = [
  scenario('vod load: an empty textarea is filled without a question', async (openForm) => {
    const { page, calls } = await openForm({ check: () => ({ json: ARCHIVED }) });
    await showArchived(page);
    await load(page);
    await eventually(() => songsText(page), LIST, 'the textarea');
    same(await question(page), [], 'a question');
    same(
      await rows(page),
      [['Song A', 'Artist A', '0:30', '5:30', ''], ['Song B', 'Artist B', '5:30', '10:00', '']],
      'the rows',
    );
    same(await summary(page), ['已解析 2 首', '0 個提醒'], 'the summary');
    same([calls.current[0].searchParams.get('streamer_slug'), calls.current[0].searchParams.get('url')], [A, URL_A], 'the list asked for');
    same(await busy(page, '#load-current-btn'), null, 'the button, ready again');
  }),
  scenario('vod load: a blank textarea is not asked about', async (openForm) => {
    const { page } = await openForm({ check: () => ({ json: ARCHIVED }) });
    await showArchived(page);
    await page.fill('#songs-textarea', '  \n  ');
    await load(page);
    await eventually(() => songsText(page), LIST, 'the textarea');
  }),
  scenario('vod load: a filled textarea is asked about first', async (openForm) => {
    const { page, calls } = await openForm({ check: () => ({ json: ARCHIVED }) });
    await showArchived(page);
    await page.fill('#songs-textarea', TYPED);
    await load(page);
    await eventually(() => question(page), [REPLACE_QUESTION], 'the question');
    same(await page.evaluate(() => document.activeElement?.textContent ?? null), '取消', 'focus, on the safe answer');
    await answerQuestion(page, '取消');
    await sleep(100);
    same([await question(page), await songsText(page), (await rows(page)).length, calls.current.length], [[], TYPED, 1, 0], 'after 取消');
    await load(page);
    await eventually(() => question(page), [REPLACE_QUESTION], 'the question again');
    await page.keyboard.press('Escape');
    await sleep(100);
    same([await question(page), await songsText(page), calls.current.length], [[], TYPED, 0], 'after Escape');
    await load(page);
    await answerQuestion(page, '取代');
    await eventually(() => songsText(page), LIST, 'the textarea after 取代');
    same((await rows(page)).length, 2, 'the rows');
  }),
  scenario('vod load: a VOD no longer archived keeps the text and loses the button', async (openForm) => {
    const { page } = await openForm({ check: () => ({ json: ARCHIVED }), current: () => ({ json: { archived: false, text: '' } }) });
    await showArchived(page);
    await page.fill('#songs-textarea', 'keep me');
    await load(page);
    await answerQuestion(page, '取代');
    await eventually(() => note(page), NO_LIST, 'the Note');
    same(
      [await songsText(page), await loadShown(page), await hasFocus(page, '#songs-textarea')],
      ['keep me', false, true],
      'the text, the button, and focus on the textarea',
    );
  }),
  scenario('vod load: an archived VOD with an empty list keeps its button', async (openForm) => {
    const { page } = await openForm({ check: () => ({ json: ARCHIVED }), current: () => ({ json: { archived: true, text: '' } }) });
    await showArchived(page);
    await load(page);
    await eventually(() => note(page), NO_LIST, 'the Note');
    same([await songsText(page), await loadShown(page)], ['', true], 'the text and the button');
  }),
  ...(
    [
      ['answered 500', { status: 500, json: { error: 'boom' } }],
      ['with no answer', { abort: true }],
    ] as const
  ).map(([what, reply]) =>
    scenario(`vod load: a load ${what} keeps the text and says so`, async (openForm) => {
      const { page } = await openForm({ check: () => ({ json: ARCHIVED }), current: () => reply });
      await showArchived(page);
      await page.fill('#songs-textarea', 'keep me');
      await load(page);
      await answerQuestion(page, '取代');
      await eventually(() => note(page), LOAD_FAILED, 'the Note');
      same(
        [await songsText(page), await loadShown(page), await busy(page, '#load-current-btn')],
        ['keep me', true, null],
        'the text and the button',
      );
    }),
  ),
  scenario('vod load: an answer for a URL no longer in the field is dropped', async (openForm) => {
    const late = held();
    const { page } = await openForm({
      check: () => ({ json: ARCHIVED }),
      current: () => ({ json: { archived: true, text: LIST }, hold: late.released }),
    });
    await showArchived(page);
    await load(page);
    await eventually(() => busy(page, '#load-current-btn'), 'true', 'the button while it loads');
    await page.fill('#video-url', OTHER_URL);
    late.release();
    await eventually(() => busy(page, '#load-current-btn'), null, 'the button after the answer');
    same([await songsText(page), await question(page), await note(page)], ['', [], null], 'the text, a question and a Note');
  }),
  scenario('vod load: a double click loads once', async (openForm) => {
    const late = held();
    const { page, calls } = await openForm({
      check: () => ({ json: ARCHIVED }),
      current: () => ({ json: { archived: true, text: LIST }, hold: late.released }),
    });
    await showArchived(page);
    await page.dblclick('#load-current-btn');
    await until(() => calls.current.length > 0, 'load');
    late.release();
    await eventually(() => songsText(page), LIST, 'the textarea');
    await sleep(200);
    same([calls.current.length, await question(page)], [1, []], 'loads and questions');
  }),
  scenario('vod load: a press while the URL field has focus still loads', async (openForm) => {
    const late = held();
    const { page, calls } = await openForm({
      check: (_url, n) => ({ json: ARCHIVED, hold: n === 0 ? undefined : late.released }),
    });
    await showArchived(page);
    await page.locator('#video-url').focus();
    // The press leaves the field, which asks the check again, and then lands.
    await load(page);
    await eventually(() => songsText(page), LIST, 'the textarea');
    await until(() => calls.check.length === 2, 'check that leaving the field asks');
    await deliver(page, late, '/vod/api/check');
    same(await loadShown(page), true, 'the load button after that check');
  }),
  scenario('vod load: a failed load for the previous VTuber says nothing', async (openForm) => {
    const late = held();
    const { page } = await openForm({
      check: archivedForA,
      current: () => ({ status: 500, json: { error: 'boom' }, hold: late.released }),
    });
    await showArchived(page);
    await load(page);
    await eventually(() => busy(page, '#load-current-btn'), 'true', 'the button while it loads');
    await pickStreamer(page, B);
    await eventually(() => stateLine(page), NEW_STATE, "B's state");
    late.release();
    await eventually(() => busy(page, '#load-current-btn'), null, 'the button after the answer');
    same([await note(page), await stateLine(page)], [null, NEW_STATE], 'the Note and the state');
  }),
];

// --- Sending ---------------------------------------------------------------------------------------------

/** A, a video that is new and LIST typed, then sent. */
async function sendTyped(openForm: OpenForm, submit?: Answers['submit']): Promise<Form & { sent: SentBody }> {
  const form = await openForm({ submit });
  await pickStreamer(form.page, A);
  await enterUrl(form.page, NEW_URL);
  await form.page.fill('#songs-textarea', LIST);
  return { ...form, sent: await send(form.page, form.calls) };
}

const SUBMITS: Scenario[] = [
  scenario('vod submit: a correction gets its receipt', async (openForm) => {
    const { page, calls } = await openForm({
      check: () => ({ json: ARCHIVED }),
      submit: () => ({ status: 201, json: { id: 'vod-0c0c0c0c', kind: 'correction' } }),
    });
    await showArchived(page);
    await page.fill('#songs-textarea', LIST);
    const sent = await send(page, calls);
    await eventually(
      () => page.locator('.receipt h2, .receipt code').allTextContents(),
      ['修正已送出，等待審核', 'vod-0c0c0c0c'],
      'the receipt',
    );
    same(await page.locator('.receipt dt:text-is("修正後歌曲") + dd').allTextContents(), ['2 首'], 'the songs on the receipt');
    same([sent.video_url, await page.locator('#vod-form').count(), await turnstile(page)], [URL_A, 0, { resets: 0, removed: 1 }], 'sent, form and widget');
  }),
  scenario('vod submit: a new submission gets its receipt', async (openForm) => {
    const { page } = await sendTyped(openForm);
    await eventually(
      () => page.locator('.receipt h2, .receipt code').allTextContents(),
      ['已送出，等待審核', 'vod-0a1b2c3d'],
      'the receipt',
    );
    same(
      await page.locator('.receipt-head p').textContent(),
      '謝謝你幫Gate One 整理歌單！審核通過後，這場歌回會收錄到 Gate One 的 Prism 歌單。',
      'the thanks',
    );
  }),
  scenario('vod submit: no_changes is said in a Note, and the list stays', async (openForm) => {
    const { page } = await sendTyped(openForm, noChanges);
    same(await note(page), NO_CHANGES, 'the Note');
    same(
      [await songsText(page), await page.inputValue('#video-url'), await turnstile(page)],
      [LIST, NEW_URL, { resets: 1, removed: 0 }],
      'the list, the URL and a fresh token',
    );
    same(
      [await busy(page, '#submit-btn'), await page.locator('#submit-label').textContent()],
      [null, '提交 VOD'],
      'the button, ready again',
    );
  }),
  ...(
    [
      ['another refusal shows its message', { status: 422, json: { error: 'something else' } }, 'something else', 'songs card'],
      ['a 409 that is not about the list shows its message', { status: 409, json: { error: 'already there' } }, 'already there', 'songs card'],
      ['a refusal without a message says it failed', { status: 500, json: {} }, '提交失敗，請稍後再試', 'button'],
      ['no answer says the network failed', { abort: true }, '網路錯誤，請檢查連線後再試', 'button'],
    ] as const
  ).map(([what, reply, message, place]) =>
    scenario(`vod submit: ${what}`, async (openForm) => {
      const { page } = await sendTyped(openForm, () => reply);
      const said = { tone: 'danger', text: message };
      const notes = place === 'button' ? [null, said] : [{ ...said, reload: false }, null];
      same([await note(page), await sendNote(page)], notes, 'the Note of the songs card, and the one by the button');
      same([await songsText(page), await turnstile(page)], [LIST, { resets: 1, removed: 0 }], 'the list and a fresh token');
    }),
  ),
  scenario('vod submit: a list with no timestamps is refused under the field', async (openForm) => {
    const { page, calls } = await openForm();
    await pickStreamer(page, A);
    await enterUrl(page, NEW_URL);
    await page.fill('#songs-textarea', 'no timestamps here');
    await page.click('#submit-btn');
    await eventually(
      () => page.locator('#songs-textarea-error').allTextContents(),
      ['請至少提供一首歌曲的時間戳再提交'],
      'the error under the textarea',
    );
    same(
      [await hasFocus(page, '#songs-textarea'), await page.getAttribute('#songs-textarea', 'aria-invalid'), calls.submit.length],
      [true, 'true', 0],
      'focus, the mark and the requests',
    );
  }),
];

// --- The revision of a loaded list ------------------------------------------------------------------------

const REVISIONS: Scenario[] = [
  scenario('vod revision: a loaded list sends it, as a correction', async (openForm) => {
    const { page, calls } = await loadedForm(openForm);
    same(
      [await page.locator('#correction-tag').isVisible(), await page.locator('#submit-label').textContent()],
      [true, '送出修正'],
      'the tag and the button',
    );
    const sent = await send(page, calls);
    same([sent.base_revision, sent.streamer_slug, sent.video_url], [REV_1, A, URL_A], 'what was sent');
  }),
  scenario('vod revision: a list that came without one sends none', async (openForm) => {
    const { page, calls } = await loadedForm(openForm, { current: () => ({ json: { archived: true, text: LIST } }) });
    same(
      [await page.locator('#correction-tag').isVisible(), await page.locator('#submit-label').textContent()],
      [false, '提交 VOD'],
      'the tag and the button',
    );
    same('base_revision' in (await send(page, calls)), false, 'a revision sent');
  }),
  scenario('vod revision: a list typed by hand sends none', async (openForm) => {
    const { page, calls } = await openForm({ check: () => ({ json: ARCHIVED }), submit: noChanges });
    await showArchived(page);
    await page.fill('#songs-textarea', LIST);
    same('base_revision' in (await send(page, calls)), false, 'a revision sent');
  }),
  scenario('vod revision: a declined replace keeps it', async (openForm) => {
    const late = held();
    const { page, calls } = await loadedForm(openForm, {
      current: (_url, n) => (n === 0 ? withRevision(REV_1) : { ...withRevision(REV_2, LIST_2), hold: late.released }),
    });
    // Declined at the first question: nothing is asked for.
    await load(page);
    await answerQuestion(page, '取消');
    // Declined at the second, asked as the list arrives because the textarea changed meanwhile.
    await load(page);
    await answerQuestion(page, '取代');
    await until(() => calls.current.length === 2, 'second load');
    await page.fill('#songs-textarea', TYPED);
    late.release();
    await eventually(() => question(page), [REPLACE_QUESTION], 'a second question');
    await answerQuestion(page, '取消');
    same([await songsText(page), calls.current.length], [TYPED, 2], 'the typed list and the loads');
    same((await send(page, calls)).base_revision, REV_1, 'the revision sent');
  }),
  scenario('vod revision: an accepted replace takes the new one', async (openForm) => {
    const { page, calls } = await loadedForm(openForm, {
      current: (_url, n) => (n === 0 ? withRevision(REV_1) : withRevision(REV_2, LIST_2)),
    });
    await load(page);
    await answerQuestion(page, '取代');
    await eventually(() => songsText(page), LIST_2, 'the new list');
    same([await question(page), calls.current.length], [[], 2], 'questions and loads');
    same((await send(page, calls)).base_revision, REV_2, 'the revision sent');
  }),
  scenario('vod revision: not sent under another VTuber, and sent again with the VTuber back', async (openForm) => {
    const { page, calls } = await loadedForm(openForm, { check: archivedForA });
    await pickStreamer(page, B);
    const other = await send(page, calls);
    same([other.streamer_slug, 'base_revision' in other], [B, false], 'sent under the other VTuber');
    await pickStreamer(page, A);
    same((await send(page, calls)).base_revision, REV_1, 'sent under the first again');
  }),
  scenario('vod revision: not sent for another URL, and sent again with the URL back', async (openForm) => {
    const { page, calls } = await loadedForm(openForm);
    await enterUrl(page, OTHER_URL);
    const other = await send(page, calls);
    same([other.video_url, 'base_revision' in other], [OTHER_URL, false], 'sent for the other video');
    await enterUrl(page, URL_A);
    same((await send(page, calls)).base_revision, REV_1, 'sent for the first again');
  }),
  scenario('vod revision: list_changed offers a reload and keeps the list and it', async (openForm) => {
    const { page, calls } = await loadedForm(openForm, {
      submit: (_body, n) => (n === 0 ? { status: 409, json: { error: 'list_changed' } } : noChanges()),
    });
    same((await send(page, calls)).base_revision, REV_1, 'the revision sent');
    same(await note(page), LIST_CHANGED, 'the Note');
    same(
      [await songsText(page), await page.inputValue('#video-url'), await turnstile(page)],
      [LIST, URL_A, { resets: 1, removed: 0 }],
      'the list, the URL and a fresh token',
    );
    same((await send(page, calls)).base_revision, REV_1, 'the revision sent again');
  }),
  ...(
    [
      ['the VOD no longer archived', { json: { archived: false, text: '' } }],
      ['an empty list', { json: { archived: true, text: '', revision: REV_2 } }],
    ] as const
  ).map(([what, reply]) =>
    scenario(`vod revision: a reload that finds ${what} forgets it`, async (openForm) => {
      const { page, calls } = await loadedForm(openForm, { current: (_url, n) => (n === 0 ? withRevision(REV_1) : reply) });
      await load(page);
      await answerQuestion(page, '取代');
      await eventually(() => note(page), NO_LIST, 'the Note');
      same(await songsText(page), LIST, 'the list');
      same('base_revision' in (await send(page, calls)), false, 'a revision sent');
    }),
  ),
  scenario('vod revision: a failed reload keeps it', async (openForm) => {
    const { page, calls } = await loadedForm(openForm, {
      current: (_url, n) => (n === 0 ? withRevision(REV_1) : { status: 500, json: { error: 'boom' } }),
    });
    await load(page);
    await answerQuestion(page, '取代');
    await eventually(() => note(page), LOAD_FAILED, 'the Note');
    same((await send(page, calls)).base_revision, REV_1, 'the revision sent');
  }),
  scenario('vod revision: a stale reload stores nothing', async (openForm) => {
    const late = held();
    const { page, calls } = await loadedForm(openForm, {
      current: (_url, n) => (n === 0 ? withRevision(REV_1) : { ...withRevision(REV_2, LIST_2), hold: late.released }),
    });
    await load(page);
    await answerQuestion(page, '取代');
    await until(() => calls.current.length === 2, 'second load');
    await page.fill('#video-url', OTHER_URL);
    late.release();
    await eventually(() => busy(page, '#load-current-btn'), null, 'the button after the answer');
    same([await question(page), await songsText(page)], [[], LIST], 'a question and the text');
    await page.fill('#video-url', URL_A);
    same((await send(page, calls)).base_revision, REV_1, 'the revision sent');
  }),
  scenario('vod revision: a success forgets it', async (openForm) => {
    const { page, calls } = await loadedForm(openForm, {
      submit: (_body, n) => (n === 0 ? { status: 201, json: { id: 'vod-0c0c0c0c', kind: 'correction' } } : noChanges()),
    });
    same((await send(page, calls)).base_revision, REV_1, 'the correction');
    await page.locator('.receipt a', { hasText: '再提交一場' }).click();
    await page.locator('#songs-textarea').waitFor();
    await showArchived(page);
    same(await songsText(page), '', 'no draft of what was sent');
    await page.fill('#songs-textarea', LIST);
    same('base_revision' in (await send(page, calls)), false, 'a revision sent with the same fields typed again');
  }),
  scenario('vod revision: a load of another video that finds nothing keeps it', async (openForm) => {
    const emptyUrl = 'https://www.youtube.com/watch?v=EMPTYLIST01';
    const { page, calls } = await loadedForm(openForm, {
      current: (url) => (url.searchParams.get('url') === URL_A ? withRevision(REV_1) : { json: { archived: true, text: '', revision: REV_2 } }),
    });
    await enterUrl(page, emptyUrl);
    await eventually(() => stateLine(page), ARCHIVED_STATE, "the other video's check");
    await load(page);
    await answerQuestion(page, '取代');
    await eventually(() => note(page), NO_LIST, 'the Note');
    same([calls.current[1].searchParams.get('url'), await songsText(page)], [emptyUrl, LIST], 'the load asked and the text');
    await enterUrl(page, URL_A);
    const sent = await send(page, calls);
    same([sent.video_url, sent.base_revision], [URL_A, REV_1], 'sent for the first video');
  }),
  scenario('vod revision: after list_changed the reload is offered though a check hid the load', async (openForm) => {
    const { page, calls } = await loadedForm(openForm, {
      check: (_url, n) => ({ json: n === 0 ? ARCHIVED : APPROVED_ONLY }),
      current: (_url, n) => (n === 0 ? withRevision(REV_1) : { json: { archived: false, text: '' } }),
      submit: (body) =>
        'base_revision' in body
          ? { status: 409, json: { error: 'list_changed' } }
          : { status: 201, json: { id: 'vod-0d0d0d0d', kind: 'new' } },
    });
    // A curator takes the stream off the site; leaving the URL field asks the check again, which hides the button.
    await page.locator('#video-url').focus();
    await page.locator('#video-url').blur();
    await eventually(() => stateLine(page), APPROVED_STATE, 'the check again');
    same(await loadShown(page), false, 'the load button');
    same((await send(page, calls)).base_revision, REV_1, 'the revision sent');
    same([await note(page), await page.locator('#reload-current-btn').isVisible()], [LIST_CHANGED, true], 'the Note and its button');
    await page.click('#reload-current-btn');
    await answerQuestion(page, '取代');
    await eventually(() => note(page), NO_LIST, 'the Note after the reload');
    same(await songsText(page), LIST, 'the list');
    same('base_revision' in (await send(page, calls)), false, 'a revision sent');
    await eventually(() => page.locator('.receipt h2').allTextContents(), ['已送出，等待審核'], 'the receipt');
  }),
  scenario('vod revision: the same video written another way keeps it', async (openForm) => {
    const loadedAs = 'https://www.youtube.com/watch?v=ARCHIVED001&t=120s';
    const respelled = 'https://youtu.be/ARCHIVED001';
    const { page, calls } = await openForm({
      check: () => ({ json: ARCHIVED }),
      current: () => withRevision(REV_1),
      submit: noChanges,
    });
    await pickStreamer(page, A);
    await enterUrl(page, loadedAs);
    await load(page);
    await eventually(() => songsText(page), LIST, 'the loaded list');
    same(calls.current[0].searchParams.get('url'), loadedAs, 'the load asked');
    await enterUrl(page, respelled);
    const again = await send(page, calls);
    same([again.video_url, again.base_revision], [respelled, REV_1], 'sent for the same video');
    await enterUrl(page, OTHER_URL);
    const other = await send(page, calls);
    same([other.video_url, 'base_revision' in other, calls.current.length], [OTHER_URL, false, 1], 'sent for another video');
  }),
];

// --- The rows -------------------------------------------------------------------------------------------

/** What was sent of each song: title, artist, start and end. */
const sentRows = (sent: SentBody): Array<Array<string | null>> =>
  sent.songs.map((song) => [song.song_title, song.original_artist, song.start_timestamp, song.end_timestamp]);

const ROWS: Scenario[] = [
  scenario('vod rows: a row without an artist loads and goes as it was', async (openForm) => {
    const artistless = '01. 0:08:00 ~ 0:09:00 Song B / ';
    const { page, calls } = await loadedForm(openForm, { current: () => withRevision(REV_1, artistless) }, artistless);
    same(await rows(page), [['Song B', '—', '8:00', '9:00', '缺原唱']], 'the rows');
    const sent = await send(page, calls);
    same([sentRows(sent), sent.base_revision], [[['Song B', '', '0:08:00', '0:09:00']], REV_1], 'what was sent');
  }),
  scenario('vod rows: a song typed out of its place is put in time order', async (openForm) => {
    const lines = [
      '01. 0:01:40 ~ 0:03:20 Song A / Artist A',
      '02. 0:05:00 ~ 0:06:40 Song B / Artist B',
      '03. 0:08:20 ~ 0:10:00 Song C / Artist C',
    ];
    const missed = '0:04:00 Missed / m';
    const { page, calls } = await loadedForm(openForm, { current: () => withRevision(REV_1, lines.join('\n')) }, lines.join('\n'));
    // The missed song is typed on the line below B, though it starts before it.
    await page.evaluate(() => {
      const area = document.getElementById('songs-textarea') as HTMLTextAreaElement;
      const end = area.value.split('\n').slice(0, 2).join('\n').length;
      area.focus();
      area.setSelectionRange(end, end);
    });
    await page.keyboard.press('Enter');
    await page.keyboard.type(missed);
    same(await songsText(page), [lines[0], lines[1], missed, lines[2]].join('\n'), 'the textarea');
    same(
      await rows(page),
      [
        ['Song A', 'Artist A', '1:40', '3:20', ''],
        ['Missed', 'm', '4:00', '5:00', ''],
        ['Song B', 'Artist B', '5:00', '6:40', ''],
        ['Song C', 'Artist C', '8:20', '10:00', ''],
      ],
      'the rows',
    );
    same(
      sentRows(await send(page, calls)),
      [
        ['Song A', 'Artist A', '0:01:40', '0:03:20'],
        ['Missed', 'm', '0:04:00', '0:05:00'],
        ['Song B', 'Artist B', '0:05:00', '0:06:40'],
        ['Song C', 'Artist C', '0:08:20', '0:10:00'],
      ],
      'what was sent',
    );
  }),
  scenario('vod rows: a start-only song appended at the bottom is put in order', async (openForm) => {
    const { page, calls } = await openForm({ submit: noChanges });
    await pickStreamer(page, A);
    await enterUrl(page, NEW_URL);
    const typed = ['0:10:00 Alpha', '0:20:00 Beta', '0:30:00 Gamma', '0:15:00 Delta'];
    await page.locator('#songs-textarea').focus();
    for (const [line, text] of typed.entries()) {
      if (line > 0) await page.keyboard.press('Enter');
      await page.keyboard.type(text);
    }
    same(await songsText(page), typed.join('\n'), 'the textarea');
    same(
      await rows(page),
      [
        ['Alpha', '—', '10:00', '15:00', '缺原唱'],
        ['Delta', '—', '15:00', '20:00', '缺原唱'],
        ['Beta', '—', '20:00', '30:00', '缺原唱'],
        ['Gamma', '—', '30:00', '—', '缺原唱'],
      ],
      'the rows',
    );
    same(
      sentRows(await send(page, calls)),
      [
        ['Alpha', '', '0:10:00', '0:15:00'],
        ['Delta', '', '0:15:00', '0:20:00'],
        ['Beta', '', '0:20:00', '0:30:00'],
        ['Gamma', '', '0:30:00', null],
      ],
      'what was sent',
    );
  }),
  scenario('vod rows: a line with no title is marked, and not counted', async (openForm) => {
    const { page } = await openForm();
    await page.fill('#songs-textarea', NO_TITLE_PASTE);
    same(
      await rows(page),
      [
        ['A', 'X', '1:40', '4:10', ''],
        ['—', 'D / W', '4:10', '5:00', NO_TITLE],
        ['B', 'Y', '5:00', '8:20', ''],
        ['C', 'Z', '8:20', '—', ''],
      ],
      'the rows',
    );
    same(await summary(page), ['已解析 3 首', '1 個提醒'], 'the summary');
    same(await page.locator('#songs-tbody > tr.tone-warn > .song-number').allTextContents(), ['2'], 'the rows tinted');
  }),
  scenario('vod rows: the mark shows in the light and the dark theme', async (openForm) => {
    const { page } = await openForm();
    await page.fill('#songs-textarea', NO_TITLE_PASTE);
    const colours: string[] = [];
    for (const theme of ['light', 'dark']) {
      await page.click(`.topbar [data-theme-choice="${theme}"]`);
      const mark = await page.evaluate(() => {
        const pill = document.querySelector('#songs-tbody .song-checks > .pill')!;
        const style = getComputedStyle(pill);
        const box = pill.getBoundingClientRect();
        return {
          dark: document.documentElement.classList.contains('dark'),
          text: pill.textContent,
          colour: style.color,
          shown: style.visibility === 'visible' && Number(style.opacity) > 0 && box.width > 0 && box.height > 0,
        };
      });
      same([mark.dark, mark.text, mark.shown], [theme === 'dark', NO_TITLE, true], `the mark in the ${theme} theme`);
      must(!/^rgba\(.*,\s*0\)$|^transparent$/.test(mark.colour), `the mark's colour in the ${theme} theme is ${mark.colour}`);
      colours.push(mark.colour);
    }
    must(colours[0] !== colours[1], `the mark has one colour in both themes: ${colours[0]}`);
  }),
];

export const VOD_FORM_SCENARIOS: Scenario[] = [...CHECKS, ...LOADS, ...SUBMITS, ...REVISIONS, ...ROWS];
