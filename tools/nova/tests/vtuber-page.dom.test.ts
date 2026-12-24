// Nova `/` (推薦 VTuber), tested on the rendered page in happy-dom: what the page sends, what it shows for each
// answer of Nova's, and what it keeps for the next visit.
import { deepStrictEqual } from 'node:assert/strict';
import { DEFAULT_TOOL_ORIGINS } from '../../shared/web/tool-nav';
import { renderPage } from '../src/page';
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

const PAGE = renderPage('test-site-key', 'N', DEFAULT_TOOL_ORIGINS);
const PAGE_URL = 'https://nova.oshi.tw/';

const withPage = pageRunner(PAGE, PAGE_URL);
/** The page under `/?resend=<id>`, as 重新提交 on the status page opens it. */
const resending = (id: string): ReturnType<typeof pageRunner> => pageRunner(PAGE, `${PAGE_URL}?resend=${id}`);

/** The control of the form that sends `name`. */
function named(doc: Doc, name: string): Field {
  const form = byId(doc, 'nova-form') as unknown as { elements: { namedItem(name: string): unknown } };
  return must(form.elements.namedItem(name) as Field | null, `the form's ${name}`);
}

const urlField = (doc: Doc): Field => named(doc, 'youtube_channel_url');

/** Types a channel URL and leaves the field. */
function enterUrl(win: PageWindow, doc: Doc, url: string): void {
  type(win, urlField(doc), url);
  leave(win, urlField(doc));
}

// --- Nova, as the page sees it -----------------------------------------------------------------------

/** How Nova answers; each may be replaced. */
interface Answers {
  check(url: string): Answer;
  info(url: string): Answer;
  submit(body: Record<string, unknown>): Answer;
}

interface Nova extends Answers {
  /** The URL of every request to `/api/check`, in order. */
  checks: string[];
  /** The URL of every request to `/api/channel-info`, in order. */
  infos: string[];
  /** Every request to `/api/submit`, in order. */
  submits: Array<{ init: RequestInit | undefined; body: Record<string, unknown> }>;
  fetch(url: string, init?: RequestInit): Promise<Response>;
}

/**
 * A Nova for the page's `fetch`. Unless `answers` says otherwise it has never heard of a channel, reads nothing
 * from a channel's page, and refuses every submission, which leaves the form as it was.
 */
function novaWith(answers: Partial<Answers> = {}): Nova {
  const nova: Nova = {
    check: () => json(200, { exists: false }),
    info: () => json(200, { displayName: '', avatarUrl: '' }),
    submit: () => json(400, { error: '伺服器拒絕' }),
    ...answers,
    checks: [],
    infos: [],
    submits: [],
    async fetch(url, init) {
      const { pathname, searchParams } = new URL(url, PAGE_URL);
      if (pathname === '/api/submit') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        nova.submits.push({ init, body });
        return nova.submit(body);
      }
      const asked = searchParams.get('url') ?? '';
      if (pathname === '/api/check') {
        nova.checks.push(asked);
        return nova.check(asked);
      }
      if (pathname === '/api/channel-info') {
        nova.infos.push(asked);
        return nova.info(asked);
      }
      throw new Error(`the page asked for ${url}`);
    },
  };
  return nova;
}

const CHANNEL = 'https://www.youtube.com/@MizukiPrism';
const OTHER = 'https://www.youtube.com/@GabuCh';
const AVATAR = 'https://yt3.googleusercontent.com/avatar-a';
// The worker gives the time in Taiwan. These are at the ends of a day, so that a page that moved them would show another.
const ANSWERED = { exists: true, status: 'pending', submittedAt: '2026-12-01 23:59', canResubmit: false };
const REJECTED = { exists: true, status: 'rejected', submittedAt: '2026-10-01 00:00', canResubmit: true };

const errorsOf = (doc: Doc): string[] => all(doc, '.field-error').map((error) => `${error.id} ${error.textContent}`);

// --- What the browser keeps --------------------------------------------------------------------------

const DRAFT = 'nova:draft:vtuber';
const { draftOf, goAway } = draftStorage(DRAFT);

/** Every field of the form, in its order. */
const FIELDS = [
  'youtube_channel_url',
  'display_name',
  'group',
  'description',
  'avatar_url',
  'subscriber_count',
  'link_youtube',
  'link_twitter',
  'link_facebook',
  'link_instagram',
  'link_twitch',
];

/** What was sent as `OWN`. */
const SENT: Record<string, string> = {
  youtube_channel_url: CHANNEL,
  display_name: '浠Mizuki',
  group: '子午計畫',
  description: '第一行\n第二行',
  avatar_url: AVATAR,
  subscriber_count: '21.8萬',
  link_youtube: CHANNEL,
  link_twitter: 'https://x.com/mizuki',
  link_facebook: 'https://www.facebook.com/mizuki',
  link_instagram: 'https://www.instagram.com/mizuki',
  link_twitch: 'https://www.twitch.tv/mizuki',
};
const OWN_ID = 'sub-0123abcd';
const OWN = {
  id: OWN_ID,
  kind: 'vtuber',
  correction: false,
  addedAt: 1766400000000,
  source: 'own',
  vtuber: { slug: '', name: '浠Mizuki' },
  label: '浠Mizuki',
  songCount: null,
  videoId: null,
  resend: SENT,
  resentAs: null,
};
const NEW_ID = 'sub-89abcdef';

/** What the visitor has typed since: a draft that has nothing to do with `OWN`. */
const TYPED = { youtube_channel_url: OTHER, display_name: '寫到一半' };

/** The values of the fields that a visitor fills in, by name. */
const fieldsOf = (doc: Doc): Record<string, string> => Object.fromEntries(FIELDS.map((name) => [name, named(doc, name).value]));
/** Every field empty but those of `filled`. */
const only = (filled: Record<string, string>): Record<string, string> => Object.fromEntries(FIELDS.map((name) => [name, filled[name] ?? '']));

/** Fills in what a submission needs, and passes Turnstile. */
function fillIn(win: PageWindow, doc: Doc): void {
  type(win, urlField(doc), CHANNEL);
  type(win, named(doc, 'display_name'), '浠Mizuki');
  passTurnstile(doc);
}

// --- What the page sends -----------------------------------------------------------------------------

/**
 * The submit body is the contract with POST /api/submit. This guards the rewrite of the page, so it fills the
 * form by the names of its controls and holds the keys and values the page has always sent: every field as it
 * was typed (Nova trims), an empty string for each one left alone, and the Turnstile token.
 */
async function testRequestBodyUnchanged(): Promise<void> {
  const nova = novaWith({ submit: () => json(201, { id: OWN_ID }) });
  const everyField = {
    youtube_channel_url: CHANNEL,
    display_name: '  浠Mizuki ',
    group: ' 子午計畫 ',
    description: '第一行\n第二行 ',
    avatar_url: AVATAR,
    subscriber_count: ' 21.8萬',
    link_youtube: CHANNEL,
    link_twitter: 'https://x.com/mizuki',
    link_facebook: 'https://www.facebook.com/mizuki',
    link_instagram: 'https://www.instagram.com/mizuki',
    link_twitch: 'https://www.twitch.tv/mizuki',
  };
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    for (const [name, value] of Object.entries(everyField)) type(win, named(doc, name), value);
    passTurnstile(doc);
    submitButton(doc).click();
    await waitFor(() => nova.submits.length === 1, 'the submission');
    const { init, body } = nova.submits[0];
    assert(init?.method === 'POST', 'the form is sent by POST');
    deepStrictEqual(plain(init?.headers), { 'Content-Type': 'application/json' });
    deepStrictEqual(body, { ...everyField, turnstile_token: 'tok' });
    deepStrictEqual(Object.keys(body), [...FIELDS, 'turnstile_token'], 'in the order of the form');
  });
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    type(win, urlField(doc), 'https://www.youtube.com/channel/UC123');
    type(win, named(doc, 'display_name'), 'A');
    passTurnstile(doc);
    submitButton(doc).click();
    await waitFor(() => nova.submits.length === 2, 'the submission');
    deepStrictEqual(nova.submits[1].body, { ...only({ youtube_channel_url: 'https://www.youtube.com/channel/UC123', display_name: 'A' }), turnstile_token: 'tok' });
  });
  console.log('the submit request carries the same keys and values as before');
}

// --- The channel -------------------------------------------------------------------------------------

/** What the form says of a channel, for each answer /api/check gives. */
async function testChannelStates(): Promise<void> {
  const cases: Array<[answer: object, pill: string, tone: string, sentence: string, precheck: string]> = [
    [{ exists: false }, '可推薦', 'ok', '此頻道尚未被提交', 'ok 頻道網址可推薦'],
    [ANSWERED, '審核中 · 2026-12-01', 'warn', '此頻道已於 2026-12-01 提交，正在審核中', 'warn 此頻道已提交過'],
    [{ ...ANSWERED, status: 'approved' }, '已通過 · 2026-12-01', 'ok', '此頻道已於 2026-12-01 提交並通過審核', 'warn 此頻道已提交過'],
    [REJECTED, '先前未通過 · 可重新推薦 · 2026-10-01', 'danger', '此頻道先前的提交未通過，你可以重新提交', 'ok 頻道網址可推薦'],
  ];
  for (const [answer, pill, tone, sentence, precheck] of cases) {
    const nova = novaWith({ check: () => json(200, answer) });
    await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
      assert(!isShown(byId(doc, 'channel-state')), 'no state before there is a channel');
      enterUrl(win, doc, CHANNEL);
      await waitFor(() => isShown(byId(doc, 'channel-state')), `the state ${pill}`);
      deepStrictEqual(nova.checks, [CHANNEL], 'leaving the field asks, once');
      assert(textOf(doc, 'channel-pill') === pill, `the pill reads ${pill} (saw ${textOf(doc, 'channel-pill')})`);
      assert(byId(doc, 'channel-pill').className === `pill tone-${tone}`, `in ${tone} (saw ${byId(doc, 'channel-pill').className})`);
      assert(textOf(doc, 'channel-sentence') === sentence, `with ${sentence} (saw ${textOf(doc, 'channel-sentence')})`);
      assert(textOf(doc, 'live-polite') === sentence, 'which is announced politely');
      assert(line(doc, 'channel') === precheck, `送出前檢查 follows (saw ${line(doc, 'channel')})`);
      assert(!submitButtons(doc).some((button) => isBusy(button) || button.hasAttribute('disabled')), 'and the form can be sent as ever');

      const said = recordTextWrites(byId(doc, 'live-polite'));
      leave(win, urlField(doc));
      await waitFor(() => nova.checks.length === 2, 'the check, asked again');
      await aMoment();
      assert(said.length === 0, 'the same answer is not read out twice');
    });
  }
  console.log('the four answers of the check read as their pill and sentence');
}

/**
 * An answer speaks of the URL it was asked for. One that comes after the field names something else is dropped, and
 * what is shown goes as soon as it does, and is back for the same channel however it is written.
 */
async function testAnswersBelongToWhatWasAsked(): Promise<void> {
  const check = heldAnswer();
  const info = heldAnswer();
  const held = novaWith({ check: () => check.answer, info: () => info.answer });
  await withPage({ fetch: held.fetch }, async ({ win, doc }) => {
    enterUrl(win, doc, CHANNEL);
    await aMoment();
    assert(!isShown(byId(doc, 'channel-state')) && line(doc, 'channel') === 'ok 已貼上頻道網址', 'readable, with no answer yet');
    type(win, urlField(doc), OTHER);
    check.give(json(200, ANSWERED));
    info.give(json(200, { displayName: '浠Mizuki', avatarUrl: AVATAR }));
    await aMoment();
    assert(!isShown(byId(doc, 'channel-state')) && textOf(doc, 'live-polite') === '', 'a late check is dropped, unsaid');
    deepStrictEqual(fieldsOf(doc), only({ youtube_channel_url: OTHER }), 'and so is a late autofill');
  });

  // Nor does a late answer take the place of the one for the channel that is now named.
  const late = heldAnswer();
  const overtaken = novaWith({ check: (url) => (url === CHANNEL ? late.answer : json(200, ANSWERED)) });
  await withPage({ fetch: overtaken.fetch }, async ({ win, doc }) => {
    enterUrl(win, doc, CHANNEL);
    enterUrl(win, doc, OTHER);
    await waitFor(() => isShown(byId(doc, 'channel-state')), 'the state of the second channel');
    late.give(json(200, { exists: false }));
    await aMoment();
    assert(isShown(byId(doc, 'channel-state')) && textOf(doc, 'channel-pill') === '審核中 · 2026-12-01', 'which stays');
    assert(line(doc, 'channel') === 'warn 此頻道已提交過', 'on the list too');
  });

  const nova = novaWith({ check: () => json(200, ANSWERED) });
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    enterUrl(win, doc, CHANNEL);
    await waitFor(() => isShown(byId(doc, 'channel-state')), 'the state');
    type(win, urlField(doc), OTHER);
    assert(!isShown(byId(doc, 'channel-state')) && line(doc, 'channel') === 'ok 已貼上頻道網址', 'another channel has no state yet');
    type(win, urlField(doc), 'https://youtube.com/@mizukiprism/');
    assert(isShown(byId(doc, 'channel-state')) && line(doc, 'channel') === 'warn 此頻道已提交過', 'the same one, written another way, has it');
  });
  console.log('an answer is shown only for the channel it was asked for');
}

async function testUnreadableUrl(): Promise<void> {
  const nova = novaWith();
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    const url = urlField(doc);
    leave(win, url);
    await aMoment();
    assert(errorsOf(doc).length === 0, 'an empty field that is left says nothing');

    const said = recordTextWrites(byId(doc, 'live-polite'));
    const timesSaid = (): number => said.filter((text) => text === '無效的 YouTube 頻道網址').length;
    enterUrl(win, doc, 'https://example.com/x');
    await waitFor(() => errorsOf(doc).length === 1, 'the error');
    const error = byId(doc, 'f-youtube_channel_url-error');
    assert(error.textContent === '無效的 YouTube 頻道網址' && error.parentElement === url.closest('.field'), 'the error is under the field');
    assert(url.getAttribute('aria-invalid') === 'true', 'which is marked');
    assert((url.getAttribute('aria-describedby') ?? '').split(' ').includes('url-hint'), 'beside its hint');
    assert(nova.checks.length === 0 && nova.infos.length === 0, 'Nova is asked nothing');
    assert(!isShown(byId(doc, 'channel-state')) && line(doc, 'channel') === 'todo 貼上頻道網址', 'and there is no state');
    assert(timesSaid() === 1 && textOf(doc, 'live-alert') === '', 'focus has moved on, so it is said, politely');
    leave(win, url);
    await aMoment();
    assert(timesSaid() === 1, 'an error that is still there is no news');
    enterUrl(win, doc, 'https://www.youtube.com/watch?v=abc');
    await waitFor(() => timesSaid() === 2, 'the next one to be said: a video is no channel');

    type(win, url, CHANNEL);
    assert(errorsOf(doc).length === 0, 'typing takes the error away');
    leave(win, url);
    await aMoment();
    deepStrictEqual([nova.checks, nova.infos], [[CHANNEL], [CHANNEL]], 'a readable URL is looked up');
  });

  // An ideographic space, which a paste in Chinese may bring, is no part of the URL. A browser leaves it in a url
  // input, where only ASCII whitespace is stripped; happy-dom strips it too, so the field is made to hold it.
  const spaced = novaWith();
  await withPage({ fetch: spaced.fetch }, async ({ win, doc }) => {
    Object.defineProperty(urlField(doc), 'value', { configurable: true, get: () => `\u3000${CHANNEL}` });
    urlField(doc).dispatchEvent(new win.Event('input', { bubbles: true }));
    leave(win, urlField(doc));
    await aMoment();
    assert(line(doc, 'channel') === 'ok 頻道網址可推薦', 'the URL is read without it');
    type(win, named(doc, 'display_name'), 'A');
    passTurnstile(doc);
    const body = await submitOnce(spaced, doc);
    deepStrictEqual([spaced.checks, body.youtube_channel_url, errorsOf(doc)], [[CHANNEL], CHANNEL, []], 'and asked about and sent without it');
  });

  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    type(win, urlField(doc), 'https://example.com/x');
    type(win, named(doc, 'display_name'), 'A');
    passTurnstile(doc);
    submitButton(doc).click();
    await aMoment();
    deepStrictEqual(errorsOf(doc), ['f-youtube_channel_url-error 無效的 YouTube 頻道網址'], 'a submit says the same');
    assert(nova.submits.length === 0, 'and sends nothing');
  });
  console.log('a URL Nova cannot read shows its error and asks nothing');
}

/** A bare @handle is a channel to Nova, but no link: the autofill writes the channel's address out. */
async function testBareHandle(): Promise<void> {
  const nova = novaWith({ info: () => json(200, { displayName: '浠Mizuki', avatarUrl: AVATAR }) });
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    enterUrl(win, doc, '@MizukiPrism');
    await waitFor(() => named(doc, 'link_youtube').value !== '', 'the autofill');
    deepStrictEqual([nova.checks, nova.infos], [['@MizukiPrism'], ['@MizukiPrism']], 'it is looked up as typed');
    assert(named(doc, 'link_youtube').value === CHANNEL, `the link is the address (saw ${named(doc, 'link_youtube').value})`);
    passTurnstile(doc);
    const body = await submitOnce(nova, doc);
    assert(body.youtube_channel_url === '@MizukiPrism' && body.link_youtube === CHANNEL && errorsOf(doc).length === 0, 'and both go out');
  });
  console.log('a bare handle is read, and the autofilled link is its address');
}

/** The channel-info autofill: it fills the name, the avatar and the YouTube link, writing over nothing typed. */
async function testAutofill(): Promise<void> {
  const names: Record<string, string> = { [CHANNEL]: '浠Mizuki Ch.', [OTHER]: 'Gabu ch.' };
  const nova = novaWith({ info: (url) => json(200, { displayName: names[url], avatarUrl: AVATAR }) });
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    enterUrl(win, doc, CHANNEL);
    await waitFor(() => named(doc, 'display_name').value !== '', 'the name');
    deepStrictEqual(fieldsOf(doc), only({ youtube_channel_url: CHANNEL, display_name: '浠Mizuki Ch.', avatar_url: AVATAR, link_youtube: CHANNEL }));
    assert(textOf(doc, 'preview-name') === '浠Mizuki Ch.' && byId(doc, 'preview-avatar').getAttribute('src') === AVATAR, 'the preview follows');
    assert(line(doc, 'name') === 'ok 已填顯示名稱', 'and the list');
    leave(win, urlField(doc));
    await aMoment();
    assert(nova.infos.length === 1, 'a URL is looked up once');
    type(win, urlField(doc), OTHER);
    type(win, named(doc, 'link_youtube'), '');
    leave(win, urlField(doc));
    await waitFor(() => named(doc, 'display_name').value === 'Gabu ch.', 'the name of the channel that is now named');
    assert(named(doc, 'link_youtube').value === OTHER, 'and its link, into a field that is empty');
  });

  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    const typed = { display_name: '我取的名字', avatar_url: 'https://yt3.googleusercontent.com/mine', link_youtube: 'https://youtu.be/x' };
    for (const [name, value] of Object.entries(typed)) type(win, named(doc, name), value);
    enterUrl(win, doc, CHANNEL);
    await aMoment();
    deepStrictEqual(fieldsOf(doc), only({ youtube_channel_url: CHANNEL, ...typed }), 'what was typed stays');
  });

  // Nova's answer without a name still writes the link, as before; no answer writes nothing.
  for (const [answer, link] of [[() => json(502, { error: 'Failed to fetch channel page' }), CHANNEL], [() => Promise.reject(new Error('offline')), '']] as const) {
    const failing = novaWith({ info: answer });
    await withPage({ fetch: failing.fetch }, async ({ win, doc }) => {
      enterUrl(win, doc, CHANNEL);
      await aMoment();
      deepStrictEqual(fieldsOf(doc), only({ youtube_channel_url: CHANNEL, link_youtube: link }));
    });
  }

  // A name that arrives clears the message that asked for one.
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    type(win, urlField(doc), CHANNEL);
    submitButton(doc).click();
    await aMoment();
    deepStrictEqual(errorsOf(doc), ['f-display_name-error 請填寫顯示名稱']);
    leave(win, urlField(doc));
    await waitFor(() => named(doc, 'display_name').value !== '', 'the name');
    assert(errorsOf(doc).length === 0, 'the message goes with the name');
  });
  console.log('the autofill fills only what is empty, or the name a lookup put there');
}

/**
 * Pressing something takes focus out of the URL field first, and a click is aimed again when it comes: whatever has
 * moved in between takes it. So neither the URL's error nor an answer may move the page while a press is going on.
 */
async function testNothingMovesUnderAPress(): Promise<void> {
  const nova = novaWith({ info: () => json(200, { displayName: '名', avatarUrl: '' }) });
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    const button = submitButton(doc);
    type(win, urlField(doc), 'https://example.com/x');
    pointer(win, button, 'pointerdown');
    leave(win, urlField(doc));
    await aMoment();
    assert(errorsOf(doc).length === 0, 'the error waits while the button is down');
    pointer(win, button, 'pointerup');
    await aMoment();
    assert(errorsOf(doc).length === 0, 'and until its click has come');
    clickOn(win, byId(doc, 'preview-name'));
    await waitFor(() => errorsOf(doc).length === 1, 'the error after it');

    // The answers to a readable URL wait in the same way, and a scroll (the browser takes the pointer over) ends a press.
    type(win, urlField(doc), CHANNEL);
    leave(win, urlField(doc));
    pointer(win, button, 'pointerdown');
    await aMoment();
    assert(nova.checks.length === 1 && nova.infos.length === 1, 'both lookups are out');
    assert(!isShown(byId(doc, 'channel-state')) && named(doc, 'display_name').value === '', 'their answers wait for the press');
    button.dispatchEvent(new win.Event('pointercancel', { bubbles: true }));
    await waitFor(() => isShown(byId(doc, 'channel-state')) && named(doc, 'display_name').value === '名', 'the answers after it');
  });

  // So does the answer to a submission.
  const answer = heldAnswer();
  const held = novaWith({ submit: () => answer.answer });
  await withPage({ fetch: held.fetch }, async ({ win, doc }) => {
    fillIn(win, doc);
    submitButton(doc).click();
    pointer(win, byId(doc, 'preview-name'), 'pointerdown');
    answer.give(json(400, { error: '無效' }));
    await aMoment();
    assert(!isShown(byId(doc, 'refusal-note')), 'the refusal waits too');
    clickOn(win, byId(doc, 'preview-name'));
    await waitFor(() => isShown(byId(doc, 'refusal-note')), 'the refusal after it');
  });
  console.log('nothing the page shows by itself moves it while a press is going on');
}

// --- The preview and 送出前檢查 ------------------------------------------------------------------------

async function testPreview(): Promise<void> {
  await withPage({ fetch: novaWith().fetch }, async ({ win, doc }) => {
    const picture = byId(doc, 'preview-avatar');
    const tile = byId(doc, 'preview-avatar-fallback');
    const social = (key: string): El => byId(doc, `preview-social-${key}`);
    const shown = (): string[] => ['youtube', 'twitter', 'facebook', 'instagram', 'twitch'].filter((key) => isShown(social(key)));
    const text = (): string[] => ['preview-name', 'preview-group', 'preview-subs', 'preview-desc'].map((id) => textOf(doc, id));
    deepStrictEqual(text(), ['—', '—', '—', '']);
    deepStrictEqual(shown(), [], 'no platform without a link');
    assert(!isShown(picture) && isShown(tile), 'and the tile for a picture');

    const hostile = '<img src=x onerror=alert(1)>';
    type(win, named(doc, 'display_name'), `  ${hostile} `);
    type(win, named(doc, 'group'), '子午計畫');
    type(win, named(doc, 'subscriber_count'), '21.8萬');
    type(win, named(doc, 'description'), '第一行\n第二行');
    deepStrictEqual(text(), [hostile, '子午計畫', '21.8萬', '第一行\n第二行']);
    assert(byId(doc, 'preview-name').querySelector('img') === null, 'what is typed goes in as text');

    type(win, named(doc, 'avatar_url'), 'http://yt3.googleusercontent.com/a');
    assert(!picture.hasAttribute('src') && !isShown(picture) && isShown(tile), 'only an https picture is asked for');
    type(win, named(doc, 'avatar_url'), AVATAR);
    assert(picture.getAttribute('src') === AVATAR && isShown(picture) && !isShown(tile), 'and shown');
    picture.dispatchEvent(new win.Event('error'));
    assert(picture.hasAttribute('hidden') && isShown(tile), 'one that fails gives way to the tile');
    type(win, named(doc, 'display_name'), 'A');
    assert(!isShown(picture) && isShown(tile), 'and stays away while the address is the same');
    type(win, named(doc, 'avatar_url'), `${AVATAR}2`);
    assert(picture.getAttribute('src') === `${AVATAR}2` && isShown(picture) && !isShown(tile), 'another one gets its turn');
    type(win, named(doc, 'avatar_url'), '');
    assert(!picture.hasAttribute('src') && !isShown(picture) && isShown(tile), 'no address, no picture');

    type(win, named(doc, 'link_twitter'), 'https://x.com/a');
    type(win, named(doc, 'link_twitch'), '   ');
    deepStrictEqual(shown(), ['twitter'], 'the links that are there');
    assert(social('twitter').textContent === 'Twitter / X', 'named for a screen reader');
    for (const key of ['youtube', 'twitter', 'facebook', 'instagram', 'twitch']) {
      const brand = String(social(key).getAttribute('data-brand'));
      assert(brand !== '' && social(key).style.color.toLowerCase() === brand.toLowerCase(), `${key} in its brand colour`);
    }
    type(win, named(doc, 'link_twitter'), '');
    deepStrictEqual(shown(), []);
  });
  console.log('the preview shows what the fields hold, as text, and the links that are there');
}

async function testPrecheckFollowsTheFields(): Promise<void> {
  await withPage({ fetch: novaWith().fetch }, async ({ win, doc }) => {
    const lines = (): string[] => ['channel', 'name', 'turnstile'].map((name) => line(doc, name));
    deepStrictEqual(lines(), ['todo 貼上頻道網址', 'todo 填寫顯示名稱', 'todo 完成人機驗證']);
    type(win, named(doc, 'display_name'), 'A');
    type(win, urlField(doc), 'https://www.youtube.com/user/x');
    deepStrictEqual(lines().slice(0, 2), ['todo 貼上頻道網址', 'ok 已填顯示名稱'], 'a URL Nova cannot read is no channel');
    type(win, urlField(doc), CHANNEL);
    type(win, named(doc, 'display_name'), '   ');
    deepStrictEqual(lines().slice(0, 2), ['ok 已貼上頻道網址', 'todo 填寫顯示名稱']);
  });
  console.log('送出前檢查 follows the form');
}

async function testPrecheckFollowsTurnstile(): Promise<void> {
  const nova = novaWith();
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    const widget = must(doc.querySelector('.cf-turnstile') as El | null, '.cf-turnstile');
    const call = (attribute: string): void => {
      const name = must(widget.getAttribute(attribute), attribute);
      (win[name] as () => void)();
    };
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
    assert(textOf(doc, 'refusal-text') === '伺服器拒絕', 'a reset that throws hides nothing');
  });
  console.log('the line 人機驗證 follows the widget');
}

// --- Sending -----------------------------------------------------------------------------------------

async function testMissingFieldsAreMarked(): Promise<void> {
  const nova = novaWith();
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    submitButton(doc).click();
    await aMoment();
    deepStrictEqual(errorsOf(doc), ['f-youtube_channel_url-error 請填寫 YouTube 頻道網址', 'f-display_name-error 請填寫顯示名稱']);
    for (const id of ['f-youtube_channel_url', 'f-display_name']) {
      const field = byId(doc, id);
      assert(byId(doc, `${id}-error`).parentElement === field.closest('.field'), `the message is under #${id}`);
      assert((field.getAttribute('aria-describedby') ?? '').split(' ').includes(`${id}-error`), `and describes #${id}`);
    }
    assert(doc.activeElement === urlField(doc), 'focus goes to the first');
    assert(nova.submits.length === 0, 'nothing is sent');

    type(win, urlField(doc), CHANNEL);
    type(win, named(doc, 'display_name'), 'A');
    assert(errorsOf(doc).length === 0, 'each goes once its field is filled in');

    // The browser would have refused these, but the form is novalidate.
    type(win, named(doc, 'avatar_url'), 'not a link');
    type(win, named(doc, 'link_twitter'), 'x.com/a');
    submitButton(doc).click();
    await aMoment();
    deepStrictEqual(errorsOf(doc), ['f-avatar_url-error 無效的連結', 'f-link_twitter-error 無效的連結']);
    assert(doc.activeElement === named(doc, 'avatar_url') && nova.submits.length === 0, 'focus on the first, nothing sent');
    type(win, named(doc, 'avatar_url'), '');
    type(win, named(doc, 'link_twitter'), 'https://x.com/a');
    assert(errorsOf(doc).length === 0, 'and both are gone once they are links');

    submitButton(doc).click();
    await aMoment();
    const note = byId(doc, 'refusal-note');
    assert(isShown(note) && textOf(doc, 'refusal-text') === '請完成人機驗證' && note.className === 'note tone-danger', 'a complete form still needs Turnstile');
    assert(textOf(doc, 'live-alert') === '請完成人機驗證' && !note.hasAttribute('role'), 'announced once, through the alert region');
    assert(nova.submits.length === 0 && win.turnstile.resets === 0, 'and is not sent without it');
    passTurnstile(doc);
    await submitOnce(nova, doc);
  });
  console.log('what is missing or no link is marked under its field, and nothing is sent');
}

/** A link of the wrong site is Nova's to refuse: the field it names says so, and the Note names it by its label. */
async function testRefusedLinkIsMarked(): Promise<void> {
  const cases: Array<[field: string, label: string]> = [
    ['link_twitter', 'Twitter / X'],
    ['avatar_url', '頭像圖片網址'],
    ['link_youtube', 'YouTube'],
  ];
  for (const [field, label] of cases) {
    const nova = novaWith({ submit: () => json(400, { error: `無效的連結：${field}` }) });
    await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
      fillIn(win, doc);
      type(win, named(doc, field), 'https://example.com/x');
      submitButton(doc).click();
      await waitFor(() => isShown(byId(doc, 'refusal-note')), 'the refusal');
      assert(textOf(doc, 'refusal-text') === `無效的連結：${label}`, `the Note names the field (saw ${textOf(doc, 'refusal-text')})`);
      assert(textOf(doc, 'live-alert') === `無效的連結：${label}`, 'aloud');
      deepStrictEqual(errorsOf(doc), [`f-${field}-error 無效的連結`], 'and the field says it');
      assert(doc.activeElement === named(doc, field) && win.turnstile.resets === 1, 'with focus, and a fresh token');
    });
  }
  console.log('a link Nova refuses is marked, and named by its label');
}

async function testDuplicateNote(): Promise<void> {
  const cases: Array<[status: string, label: string, pill: string]> = [
    ['pending', '審核中', '審核中 · 2026-12-01'],
    ['approved', '已通過', '已通過 · 2026-12-01'],
  ];
  for (const [status, label, pill] of cases) {
    const nova = novaWith({ submit: () => json(409, { error: 'duplicate', status, submittedAt: '2026-12-01 23:59' }) });
    await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
      fillIn(win, doc);
      await waitFor(() => draftOf(win) !== null, 'the draft');
      const scrolled = recordScrolls(win);
      const note = byId(doc, 'refusal-note');
      assert(!isShown(note), 'the Note starts hidden');
      submitButton(doc).click();
      await waitFor(() => isShown(note), 'the Note');
      const said = `此頻道已於 2026-12-01 提交過（${label}）`;
      assert(textOf(doc, 'refusal-text') === said, `${said} (saw ${textOf(doc, 'refusal-text')})`);
      assert(note.className === 'note tone-warn' && textOf(doc, 'live-alert') === said && scrolled.includes('refusal-note'), 'a warning, announced and in view');
      const link = byId(doc, 'refusal-link');
      assert(isShown(link) && link.textContent === '在提交狀態查看' && link.getAttribute('href') === '/status?view=vtuber', 'with where to see it');
      assert(textOf(doc, 'channel-pill') === pill && line(doc, 'channel') === 'warn 此頻道已提交過', 'and the channel reads so too');
      assert(win.turnstile.resets === 1 && draftOf(win) !== null && mineOf(win).length === 0, 'it is not a submission');

      type(win, urlField(doc), 'https://youtube.com/@MizukiPrism');
      assert(isShown(note), 'the same channel, written another way, keeps the Note');
      type(win, urlField(doc), OTHER);
      assert(!isShown(note) && !isShown(byId(doc, 'channel-state')), 'which speaks of the channel that was sent');
    });
  }
  console.log('a channel sent before says when, and where to see it');
}

/**
 * A refusal may arrive when the URL field names another channel than the one that was sent, or none. What is shown of
 * that channel stays as it is, and the Note says which channel it means.
 */
async function testLateDuplicateLeavesTheOtherChannel(): Promise<void> {
  const duplicate = { error: 'duplicate', status: 'pending', submittedAt: '2026-12-01 23:59' };
  const late = '剛才送出的頻道已於 2026-12-01 提交過（審核中）';
  /** Sends `CHANNEL`, lets `meanwhile` happen, then gives the refusal. */
  const refused = async (win: PageWindow, doc: Doc, meanwhile: () => Promise<void> | void, nova: Nova, give: (response: Response) => void): Promise<void> => {
    fillIn(win, doc);
    leave(win, urlField(doc));
    await waitFor(() => textOf(doc, 'channel-pill') === '可推薦', 'the state of what is sent');
    submitButton(doc).click();
    await waitFor(() => nova.submits.length === 1, 'the submission');
    await meanwhile();
    give(json(409, duplicate));
    await waitFor(() => isShown(byId(doc, 'refusal-note')), 'the refusal');
  };
  const said = (doc: Doc, sentence: string): void => {
    assert(textOf(doc, 'refusal-text') === sentence, `${sentence} (saw ${textOf(doc, 'refusal-text')})`);
    assert(textOf(doc, 'live-alert') === sentence && isShown(byId(doc, 'refusal-link')), 'announced, with where to see it');
  };

  // Another channel, whose check has answered.
  const answered = heldAnswer();
  const first = novaWith({ submit: () => answered.answer });
  await withPage({ fetch: first.fetch }, async ({ win, doc }) => {
    await refused(win, doc, async () => {
      enterUrl(win, doc, OTHER);
      await waitFor(() => isShown(byId(doc, 'channel-state')), 'the state of the other channel');
    }, first, answered.give);
    said(doc, late);
    assert(isShown(byId(doc, 'channel-state')) && textOf(doc, 'channel-pill') === '可推薦', `the other channel keeps its state (saw ${textOf(doc, 'channel-pill')})`);
    assert(textOf(doc, 'channel-sentence') === '此頻道尚未被提交' && line(doc, 'channel') === 'ok 頻道網址可推薦', 'and its line');
  });

  // Another channel, typed and not yet asked about.
  const typed = heldAnswer();
  const second = novaWith({ submit: () => typed.answer });
  await withPage({ fetch: second.fetch }, async ({ win, doc }) => {
    await refused(win, doc, () => type(win, urlField(doc), OTHER), second, typed.give);
    said(doc, late);
    assert(!isShown(byId(doc, 'channel-state')) && line(doc, 'channel') === 'ok 已貼上頻道網址', 'nothing is said of the other channel');
    leave(win, urlField(doc));
    await waitFor(() => isShown(byId(doc, 'channel-state')), 'its check');
    assert(textOf(doc, 'channel-pill') === '可推薦' && textOf(doc, 'refusal-text') === late, 'which answers for it, under the same Note');
  });

  // No channel at all.
  const emptied = heldAnswer();
  const third = novaWith({ submit: () => emptied.answer });
  await withPage({ fetch: third.fetch }, async ({ win, doc }) => {
    await refused(win, doc, () => type(win, urlField(doc), ''), third, emptied.give);
    said(doc, late);
    assert(!isShown(byId(doc, 'channel-state')) && line(doc, 'channel') === 'todo 貼上頻道網址', 'and the line still asks for one');
    type(win, urlField(doc), OTHER);
    assert(!isShown(byId(doc, 'refusal-note')), 'the Note goes once a channel is named');
  });

  // The same channel, written another way since, is the one that was sent.
  const rewritten = heldAnswer();
  const fourth = novaWith({ submit: () => rewritten.answer });
  await withPage({ fetch: fourth.fetch }, async ({ win, doc }) => {
    await refused(win, doc, () => type(win, urlField(doc), 'https://youtube.com/@MizukiPrism/'), fourth, rewritten.give);
    said(doc, '此頻道已於 2026-12-01 提交過（審核中）');
    assert(textOf(doc, 'channel-pill') === '審核中 · 2026-12-01' && line(doc, 'channel') === 'warn 此頻道已提交過', 'and reads so too');
  });
  console.log('a refusal that comes late speaks of the channel that was sent, and leaves another alone');
}

/** A refused link is marked while its field still holds what was sent; the Note names it either way. */
async function testLateLinkRefusal(): Promise<void> {
  for (const [what, edited] of [['unchanged', false], ['changed', true]] as const) {
    const held = heldAnswer();
    const nova = novaWith({ submit: () => held.answer });
    await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
      fillIn(win, doc);
      type(win, named(doc, 'link_twitter'), 'https://example.com/x');
      submitButton(doc).click();
      await waitFor(() => nova.submits.length === 1, 'the submission');
      // The visitor goes on to another field, and in one case mends the link first.
      if (edited) type(win, named(doc, 'link_twitter'), 'https://x.com/mizuki');
      named(doc, 'display_name').focus();
      held.give(json(400, { error: '無效的連結：link_twitter' }));
      await waitFor(() => isShown(byId(doc, 'refusal-note')), 'the refusal');
      assert(textOf(doc, 'refusal-text') === '無效的連結：Twitter / X', `${what}: the Note names the field`);
      deepStrictEqual(errorsOf(doc), edited ? [] : ['f-link_twitter-error 無效的連結'], `${what}: the field says it only while it holds what was sent`);
      assert(doc.activeElement === named(doc, edited ? 'display_name' : 'link_twitter'), `${what}: and only then takes focus`);
    });
  }
  console.log('a link refused late is marked only while its field holds what was sent');
}

async function testRefusals(): Promise<void> {
  const text = (status: number, body: string): Response => new Response(body, { status, headers: { 'Content-Type': 'text/plain' } });
  const cases: Array<[what: string, answer: () => Answer, shown: string]> = [
    ['the server’s words', () => json(403, { error: '人機驗證失敗，請重試' }), '人機驗證失敗，請重試'],
    ['a 409 that is no duplicate', () => json(409, { error: '請稍候' }), '請稍候'],
    ['no words', () => json(500, {}), FAILED],
    ['no JSON', () => text(500, 'Internal Server Error'), FAILED],
    ['no answer', () => Promise.reject(new Error('offline')), OFFLINE],
    ['a lost answer', () => text(201, '{"id":'), OFFLINE],
  ];
  for (const [what, answer, shown] of cases) {
    const nova = novaWith({ submit: answer });
    await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
      fillIn(win, doc);
      await waitFor(() => draftOf(win) !== null, 'the draft');
      const before = fieldsOf(doc);
      const pressed = pressSubmit(doc);
      const note = byId(doc, 'refusal-note');
      await waitFor(() => isShown(note), `the Note for ${what}`);
      assert(textOf(doc, 'refusal-text') === shown && note.className === 'note tone-danger', `${what}: ${shown} (saw ${textOf(doc, 'refusal-text')})`);
      assert(textOf(doc, 'live-alert') === shown && !isShown(byId(doc, 'refusal-link')), `${what}: announced, with no link`);
      assert(win.turnstile.resets === 1, `${what}: one fresh token (saw ${win.turnstile.resets} resets)`);
      deepStrictEqual(fieldsOf(doc), before, `${what}: the form keeps what was typed`);
      assert(draftOf(win) !== null && mineOf(win).length === 0, `${what}: as a draft, not as a submission`);
      assert(!submitButtons(doc).some(isBusy) && labels(doc) === '送出推薦,送出推薦' && doc.activeElement === pressed, `${what}: and can be sent again`);
      pressed.click();
      assert(!isShown(note), `${what}: a new try starts clean`);
    });
  }
  console.log('each refusal reads as it should, brings a fresh token and keeps the form');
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
      const buttons = submitButtons(doc);
      const pressed = pressSubmit(doc, at);
      assert(buttons.length === 2 && buttons.every(isBusy), 'both buttons wait');
      assert(!buttons.some((button) => button.hasAttribute('disabled')) && doc.activeElement === pressed, 'and the pressed one keeps focus');
      assert(labels(doc) === '提交中…,提交中…', 'both say so');
      assert(textOf(doc, 'live-polite') === '提交中…', 'and it is announced');

      submitAgain(win, byId(doc, 'nova-form'));
      await aMoment();
      assert(nova.submits.length === 1, 'neither a second press nor a second submit sends anything');

      answer.give(json(400, { error: '無效' }));
      await waitFor(() => !buttons.some(isBusy), 'the buttons');
      assert(labels(doc) === '送出推薦,送出推薦' && textOf(doc, 'live-polite') === '', 'nothing says 提交中… any more');
      assert(doc.activeElement === pressed, 'and focus is still on the pressed one');
    });
  }
  console.log('one request at a time, with both buttons waiting for it and focus left where it is');
}

async function testHeldEnterIsOnePress(): Promise<void> {
  await withPage({ fetch: novaWith().fetch }, async ({ win, doc }) => {
    const controls = all(doc, '#nova-form :is(a, button, input, textarea)');
    assert(submitButtons(doc).every((button) => controls.includes(button)), 'the form holds both submit buttons');
    assert(controls.every((control) => press(win, control, 'Enter')), 'a first press of Enter goes through');
    press(win, named(doc, 'description'), 'Enter');
    const repeating = controls.filter((control) => press(win, control, 'Enter', true)).map((control) => control.id);
    deepStrictEqual(repeating, ['f-description'], 'held down in the description, it types line breaks there and does nothing elsewhere');
  });
  console.log('the repeats of a held Enter press and submit nothing');
}

// --- The receipt -------------------------------------------------------------------------------------

/** The pairs of the receipt's summary, as `label value`. */
const summaryOf = (doc: Doc): string[] => all(doc, '.receipt dt').map((term) => `${term.textContent} ${term.nextElementSibling?.textContent}`);

async function testReceiptNewAndResubmitted(): Promise<void> {
  const answers = [json(201, { id: OWN_ID }), json(200, { id: OWN_ID, resubmitted: true })];
  const nova = novaWith({ submit: () => must(answers.shift(), 'an answer') });
  let kept: Record<string, string> = {};
  const before = Date.now();
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    for (const [name, value] of Object.entries({ ...SENT, display_name: ' <b>浠</b> ', group: ' 子午計畫 ' })) type(win, named(doc, name), value);
    const sentFields = fieldsOf(doc);
    const { title, mine } = await sendAndRead(win, doc);
    assert(title === '已送出，等待審核', `a new one (saw ${title})`);
    assert(doc.getElementById('nova-form') === null && doc.querySelector('.mobile-bar') === null, 'the receipt takes the form’s place');
    assert(doc.activeElement === doc.querySelector('.receipt h2'), 'with focus on its title');
    assert(doc.querySelector('.receipt-head p')?.textContent === '謝謝你的推薦！審核通過後，Prism 會為這位 VTuber 建立歌單頁面，頁面會在下次更新時上線。', 'and its lead');
    deepStrictEqual(summaryOf(doc), [`頻道 ${CHANNEL}`, '顯示名稱 <b>浠</b>', '所屬 子午計畫']);
    assert(doc.querySelector('.receipt b') === null, 'as text');
    const steps = all(doc, '.receipt .steps > li').map((step) => step.textContent);
    assert(steps.length === 3 && ['已送出', '審核中', '已通過'].every((label, i) => steps[i].includes(label)), `three steps (saw ${steps.join()})`);
    deepStrictEqual(
      all(doc, '.receipt-actions a').map((link) => `${link.textContent} ${link.getAttribute('href')}`),
      [`追蹤這筆提交 /status?track=${OWN_ID}`, '再推薦一位 /', '前往 Prism https://prism.oshi.tw'],
    );
    const { addedAt, ...entry } = must(mine[0], 'the entry');
    assert(typeof addedAt === 'number' && addedAt >= before && addedAt <= Date.now(), 'stored now');
    deepStrictEqual(entry, {
      id: OWN_ID,
      kind: 'vtuber',
      correction: false,
      source: 'own',
      vtuber: { slug: '', name: '<b>浠</b>' },
      label: '<b>浠</b>',
      songCount: null,
      videoId: null,
      resend: sentFields,
      resentAs: null,
    });
    assert(draftOf(win) === null, 'the draft is gone');
    kept = goAway(win);
    kept[MINE] = mineWith({ ...(JSON.parse(kept[MINE]) as object[])[0], addedAt: 1 });
  });

  await withPage({ fetch: nova.fetch, storage: kept }, async ({ win, doc }) => {
    fillIn(win, doc);
    const { title, mine } = await sendAndRead(win, doc);
    assert(title === '已重新送出，等待審核', `sent again (saw ${title})`);
    assert(mine.length === 1 && mine[0].id === OWN_ID && Number(mine[0].addedAt) >= before && mine[0].resentAs === null, 'one entry, new again');
    assert(!summaryOf(doc).some((row) => row.startsWith('所屬')), 'with no group, no line for it');
  });
  console.log('a success shows the receipt, tracks the submission and drops the draft');
}

/**
 * A handle in Chinese is percent-encoded by the URL reader. The form shows the address as it reads, in the link it
 * fills in and in the receipt; a `%` that encodes nothing is left as it was typed.
 */
async function testAHandleReadsAsTyped(): Promise<void> {
  const cases: Array<[typed: string, shown: string]> = [
    ['@浠Mizuki', 'https://www.youtube.com/@浠Mizuki'],
    ['https://www.youtube.com/@%E6%B5%A0Mizuki', 'https://www.youtube.com/@浠Mizuki'],
    ['https://www.youtube.com/@100%', 'https://www.youtube.com/@100%'],
    ['https://www.youtube.com/@100%浠', 'https://www.youtube.com/@100%浠'],
  ];
  for (const [typedUrl, shown] of cases) {
    const nova = novaWith({ submit: () => json(201, { id: NEW_ID }) });
    await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
      enterUrl(win, doc, typedUrl);
      await waitFor(() => named(doc, 'link_youtube').value !== '', 'the link');
      assert(named(doc, 'link_youtube').value === shown, `${typedUrl}: the link reads ${shown} (saw ${named(doc, 'link_youtube').value})`);
      assert(urlField(doc).value === typedUrl, `${typedUrl}: the URL field keeps what was typed`);
      type(win, named(doc, 'display_name'), 'M');
      passTurnstile(doc);
      await sendAndRead(win, doc);
      assert(summaryOf(doc)[0] === `頻道 ${shown}`, `${typedUrl}: the receipt reads ${shown} (saw ${summaryOf(doc)[0]})`);
      assert(nova.submits[0].body.youtube_channel_url === typedUrl && nova.submits[0].body.link_youtube === shown, `${typedUrl}: and Nova gets what the fields hold`);
    });
  }
  console.log('a channel URL reads as it was typed, in the link and in the receipt');
}

async function testReceiptSurvivesWhatGoesWrong(): Promise<void> {
  const nova = novaWith({ submit: () => json(201, { id: OWN_ID }) });
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    (win.turnstile as unknown as { remove(): never }).remove = () => {
      throw new Error('no widget to remove');
    };
    fillIn(win, doc);
    const { title } = await sendAndRead(win, doc);
    assert(title === '已送出，等待審核', 'a widget that cannot be removed holds nothing up');
  });
  await withPage({ fetch: nova.fetch, storage: 'throws' }, async ({ win, doc }) => {
    fillIn(win, doc);
    submitButton(doc).click();
    await waitFor(() => doc.querySelector('.receipt') !== null, 'the receipt');
    assert(String(doc.querySelector('.receipt .note')?.textContent).startsWith('這個瀏覽器無法在本機記下這筆提交'), 'and says the browser keeps nothing');
  });
  console.log('the receipt is shown whatever Turnstile and storage do');
}

// --- The draft, and ?resend= -------------------------------------------------------------------------

async function testDraftRestoreAndDelete(): Promise<void> {
  const nova = novaWith({ submit: () => json(201, { id: OWN_ID }) });
  let kept: Record<string, string> = {};
  await withPage({ fetch: nova.fetch }, ({ win, doc }) => {
    type(win, named(doc, 'display_name'), '浠Mizuki');
    kept = goAway(win);
    assert(DRAFT in kept, 'a draft');
    assert((JSON.parse(kept[DRAFT]) as StoredDraft).extra === null, 'of a form that answers nothing');
  });

  await withPage({ fetch: nova.fetch, storage: kept }, async ({ win, doc }) => {
    assert(named(doc, 'display_name').value === '浠Mizuki' && textOf(doc, 'preview-name') === '浠Mizuki', 'restored, preview and all');
    assert(line(doc, 'name') === 'ok 已填顯示名稱', 'and the list');
    const card = byId(doc, 'channel-card');
    assert(card.firstElementChild?.classList.contains('tone-info') === true, 'the draft’s Note heads the form');
    buttonLabelled(card, '清除草稿').click();
    deepStrictEqual(fieldsOf(doc), only({}), '清除草稿 empties the form');
    assert(textOf(doc, 'preview-name') === '—' && line(doc, 'name') === 'todo 填寫顯示名稱' && draftOf(win) === null, 'and the preview, the list and storage');
  });

  await withPage({ fetch: nova.fetch, storage: kept }, async ({ win, doc }) => {
    type(win, urlField(doc), CHANNEL);
    await sendAndRead(win, doc);
    assert(draftOf(win) === null, 'a success drops the draft');
  });
  console.log('a draft comes back, and goes with 清除草稿 or a success');
}

/** A restore asks only what Nova says of the channel: it writes nothing, and a restored name is the visitor's. */
async function testRestoreDoesNotAutofill(): Promise<void> {
  const nova = novaWith({ check: () => json(200, ANSWERED), info: () => json(200, { displayName: '頻道名', avatarUrl: AVATAR }) });
  const storage = { [DRAFT]: draftWith({ youtube_channel_url: CHANNEL, display_name: '我取的名字' }) };
  await withPage({ fetch: nova.fetch, storage }, async ({ win, doc }) => {
    await waitFor(() => isShown(byId(doc, 'channel-state')), 'the check');
    await aMoment();
    deepStrictEqual([nova.checks, nova.infos], [[CHANNEL], []], 'only the check');
    deepStrictEqual(fieldsOf(doc), only({ youtube_channel_url: CHANNEL, display_name: '我取的名字' }));
    leave(win, urlField(doc));
    await waitFor(() => named(doc, 'avatar_url').value === AVATAR, 'a later lookup');
    assert(named(doc, 'display_name').value === '我取的名字', 'keeps the name');
  });

  // Cleared, the form is nobody's again: the next lookup names it, for the same URL too.
  await withPage({ fetch: nova.fetch, storage }, async ({ win, doc }) => {
    leave(win, urlField(doc));
    await waitFor(() => nova.infos.length === 2, 'the lookup');
    buttonLabelled(byId(doc, 'channel-card'), '清除草稿').click();
    enterUrl(win, doc, CHANNEL);
    await waitFor(() => named(doc, 'display_name').value === '頻道名', 'the name');
  });
  console.log('a restore runs the check alone, and keeps the restored name');
}

/** What the autofill brought is in the draft, or a restore, which looks up nothing, would lose it. */
async function testDraftKeepsWhatWasFilledIn(): Promise<void> {
  const info = heldAnswer();
  const nova = novaWith({ info: () => info.answer });
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    enterUrl(win, doc, CHANNEL);
    await waitFor(() => draftOf(win) !== null, 'the draft of the typed URL');
    info.give(json(200, { displayName: '頻道名', avatarUrl: AVATAR }));
    await waitFor(() => named(doc, 'display_name').value === '頻道名', 'the autofill');
    const fields = must(draftOf(win), 'the draft').fields;
    assert(fields.display_name === '頻道名' && fields.avatar_url === AVATAR && fields.link_youtube === CHANNEL, 'all of it');
  });
  console.log('the draft keeps what the autofill filled in');
}

async function testResendRefills(): Promise<void> {
  const nova = novaWith({
    check: () => json(200, REJECTED),
    info: () => json(200, { displayName: '頻道名', avatarUrl: AVATAR }),
    submit: () => json(200, { id: OWN_ID, resubmitted: true }),
  });
  const open = resending(OWN_ID);

  await open({ fetch: nova.fetch, storage: { [MINE]: mineWith(OWN) } }, async ({ win, doc }) => {
    deepStrictEqual(fieldsOf(doc), SENT, 'what was sent is back in the form');
    assert(textOf(doc, 'preview-name') === '浠Mizuki' && question(doc) === null && !isShown(byId(doc, 'refusal-note')), 'nothing is asked');
    assert(headNote(doc) === null, 'and nothing is said to be missing');
    await waitFor(() => isShown(byId(doc, 'channel-state')), 'the check');
    assert(nova.infos.length === 0, 'and no autofill');
    const { title, mine } = await sendAndRead(win, doc);
    assert(title === '已重新送出，等待審核' && mine.length === 1 && mine[0].resentAs === null, 'the same ID, sent again');
    deepStrictEqual(nova.submits[0].body, { ...SENT, turnstile_token: 'tok' });
    assert(win.location.search === '', 'a reload does not fill the form again');
  });

  // Under another ID, the old entry names the new one.
  const moved = novaWith({ submit: () => json(201, { id: NEW_ID }) });
  await open({ fetch: moved.fetch, storage: { [MINE]: mineWith(OWN) } }, async ({ win, doc }) => {
    const { mine } = await sendAndRead(win, doc);
    assert(mine[0].id === NEW_ID && mine[1].id === OWN_ID && mine[1].resentAs === NEW_ID, 'the first entry names the second');
  });

  // A draft that is about something else is not thrown away unasked.
  const both = { [DRAFT]: draftWith(TYPED), [MINE]: mineWith(OWN) };
  await open({ fetch: nova.fetch, storage: both }, async ({ win, doc }) => {
    await waitFor(() => question(doc) !== null, 'the question');
    const clear = buttonLabelled(byId(doc, 'channel-card'), '清除草稿');
    assert(question(doc)?.previousElementSibling === clear, 'the question stands by the draft Note');
    await answerQuestion(doc, REFILL, '取消');
    deepStrictEqual(fieldsOf(doc), only(TYPED), 'the draft stays');
    assert(doc.activeElement === clear && draftOf(win) !== null && win.location.search === '', 'and a reload does not ask again');
  });
  await open({ fetch: nova.fetch, storage: both }, async ({ win, doc }) => {
    await answerQuestion(doc, REFILL, '取代');
    await waitFor(() => named(doc, 'link_twitch').value !== '', 'what was sent');
    deepStrictEqual(fieldsOf(doc), SENT, 'in every field');
    assert(draftOf(win) === null && byId(doc, 'channel-card').querySelector('.note') === null, 'the draft is gone, with its Note');
    const { title } = await sendAndRead(win, doc);
    assert(title === '已重新送出，等待審核', `and sends it as the same one (saw ${title})`);
  });

  // Only text can fill a field.
  const odd = { ...OWN, resend: { ...SENT, display_name: 5, description: null, link_twitter: ['x'] } };
  await open({ fetch: nova.fetch, storage: { [MINE]: mineWith(odd) } }, ({ doc }) => {
    deepStrictEqual(fieldsOf(doc), { ...SENT, display_name: '', description: '', link_twitter: '' });
  });
  console.log('?resend= fills the form with what was sent, and asks before it replaces a draft');
}

/** The Note at the head of the form's first card, or null. */
const headNote = (doc: Doc): El | null => {
  const first = byId(doc, 'channel-card').firstElementChild as El | null;
  return first !== null && first.classList.contains('note') ? first : null;
};

/**
 * With nothing to fill in, `?resend=` says so at the head of the form, where the page opens: it answers the link
 * that was followed, not a press, so it neither scrolls the page nor stands by the button.
 */
async function testResendWithoutEntryKeepsTheDraft(): Promise<void> {
  const nothingToFill: Array<[what: string, id: string, mine: unknown[]]> = [
    ['an ID that is not stored', 'sub-99999999', [OWN]],
    ['an entry that keeps nothing', OWN_ID, [{ ...OWN, resend: null }]],
    ['a VOD', 'vod-0123abcd', [{ ...OWN, id: 'vod-0123abcd', kind: 'vod' }]],
    ['no ID at all', 'x', [OWN]],
  ];
  for (const [what, id, mine] of nothingToFill) {
    // The check of the restored URL never answers, so that nothing else is announced after the Note.
    const nova = novaWith({ check: () => heldAnswer().answer });
    let scrolled: string[] = [];
    const beforeScripts = (win: PageWindow): void => {
      scrolled = recordScrolls(win);
    };
    await resending(id)({ fetch: nova.fetch, storage: { [DRAFT]: draftWith(TYPED), [MINE]: mineWith(...mine) }, beforeScripts }, async ({ win, doc }) => {
      await aMoment();
      const note = must(headNote(doc), `${what}: a Note at the head of the form`);
      assert(note.className === 'note tone-info' && note.textContent === UNKNOWN, `${what}: it says there is nothing`);
      assert(note.firstElementChild?.tagName === 'SPAN' && note.children.length === 1, `${what}: built as the draft’s is`);
      assert(note.nextElementSibling?.querySelector('button')?.textContent === '清除草稿', `${what}: over the draft’s Note`);
      assert(textOf(doc, 'live-polite') === UNKNOWN, `${what}: announced politely`);
      assert(scrolled.length === 0, `${what}: and the page is not scrolled`);
      assert(!isShown(byId(doc, 'refusal-note')) && question(doc) === null, `${what}: nothing is asked or offered`);
      deepStrictEqual(fieldsOf(doc), only(TYPED), `${what}: the draft is intact`);
      assert(draftOf(win) !== null, `${what}: and still stored`);

      enterUrl(win, doc, CHANNEL);
      type(win, named(doc, 'display_name'), 'B');
      submitButton(doc).click();
      await aMoment();
      assert(isShown(byId(doc, 'refusal-note')) && headNote(doc) === note, `${what}: it stays while the form is filled in and the button pressed`);
      buttonLabelled(byId(doc, 'channel-card'), '清除草稿').click();
      assert(headNote(doc) === note && !note.hasAttribute('hidden'), `${what}: and once the draft is gone`);
    });
  }
  await resending('sub-99999999')({ fetch: novaWith().fetch }, ({ doc }) => {
    assert(headNote(doc)?.textContent === UNKNOWN && headNote(doc)?.nextElementSibling?.classList.contains('card-head') === true, 'with no draft it heads the card');
  });
  await withPage({ fetch: novaWith().fetch, storage: { [MINE]: mineWith(OWN) } }, ({ doc }) => {
    assert(headNote(doc) === null && !isShown(byId(doc, 'refusal-note')), 'a plain / says nothing');
    deepStrictEqual(fieldsOf(doc), only({}));
  });
  console.log('?resend= with nothing to fill in says so at the head of the form, and leaves the draft alone');
}

async function testClearDraftEndsTheQuestion(): Promise<void> {
  await resending(OWN_ID)({ fetch: novaWith().fetch, storage: { [DRAFT]: draftWith(TYPED), [MINE]: mineWith(OWN) } }, async ({ win, doc }) => {
    await waitFor(() => question(doc) !== null, 'the question');
    buttonLabelled(byId(doc, 'channel-card'), '清除草稿').click();
    await aMoment();
    assert(question(doc) === null && draftOf(win) === null, 'the draft is gone, and the question with it');
    deepStrictEqual(fieldsOf(doc), only({}), 'nothing is filled in instead');
    assert(win.location.search === '', `a reload neither fills the form nor asks (saw ${win.location.search})`);
  });
  console.log('清除草稿 also ends the question that ?resend= has asked');
}

/** What a form answers travels with its draft, and a resend that is restored asks nothing again. */
async function testAnAnswerSurvivesTheTrip(): Promise<void> {
  const nova = novaWith({ submit: () => json(201, { id: NEW_ID }) });
  let kept: Record<string, string> = {};
  await resending(OWN_ID)({ fetch: nova.fetch, storage: { [MINE]: mineWith(OWN) } }, ({ win, doc }) => {
    win.dispatchEvent(new win.Event('pagehide'));
    assert(draftOf(win) === null, 'what the entry holds needs no draft');
    type(win, named(doc, 'subscriber_count'), '22萬');
    kept = goAway(win);
    deepStrictEqual((JSON.parse(kept[DRAFT]) as StoredDraft).extra, { resendOf: OWN_ID });
  });
  await resending(OWN_ID)({ fetch: nova.fetch, storage: kept }, async ({ win, doc }) => {
    await aMoment();
    assert(question(doc) === null && !isShown(byId(doc, 'refusal-note')), 'the same link asks nothing');
    deepStrictEqual(fieldsOf(doc), { ...SENT, subscriber_count: '22萬' }, 'and the edit is intact');
    const { mine } = await sendAndRead(win, doc);
    assert(mine[1].id === OWN_ID && mine[1].resentAs === NEW_ID, 'and still answers the entry');
  });
  console.log('what a form answers travels with its draft');
}

// --- What a lookup filled in -------------------------------------------------------------------------

/** What the page of each channel gives, by the fields that a lookup fills in. */
const OF_CHANNEL = { display_name: '浠Mizuki Ch.', avatar_url: AVATAR, link_youtube: CHANNEL };
const OF_OTHER = { display_name: 'Gabu ch.', avatar_url: 'https://yt3.googleusercontent.com/avatar-b', link_youtube: OTHER };
const pageOf = (url: string): Response => {
  const given = url === OTHER ? OF_OTHER : OF_CHANNEL;
  return json(200, { displayName: given.display_name, avatarUrl: given.avatar_url });
};
/** A Nova that reads both pages, unless `answers` says otherwise. */
const knowing = (answers: Partial<Answers> = {}): Nova => novaWith({ info: pageOf, ...answers });
/** One that reads the page of `CHANNEL` alone: there is no answer about any other. */
const knowingOne = (): Nova => knowing({ info: (url) => (url === CHANNEL ? pageOf(url) : Promise.reject(new Error('offline'))) });

/** What a draft and a stored submission keep of it: the names of the fields and their channel, and none of the values. */
const FROM_CHANNEL = { from: CHANNEL.toLowerCase(), fields: ['display_name', 'avatar_url', 'link_youtube'] };

const nameIs = (doc: Doc, name: string): Promise<void> => waitFor(() => named(doc, 'display_name').value === name, `the name ${name}`);

/**
 * A name, an avatar and a link that a lookup filled in are about its channel. They go as soon as the URL names another
 * one, while its field still has focus, and the next answer fills them in again.
 */
async function testFilledFieldsGoWithTheChannel(): Promise<void> {
  const nova = knowing();
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    const url = urlField(doc);
    enterUrl(win, doc, CHANNEL);
    await nameIs(doc, OF_CHANNEL.display_name);
    const alike: Array<[text: string, what: string]> = [
      ['', 'an empty URL'],
      ['https://www.youtube.com/', 'half a URL'],
      ['https://youtube.com/@mizukiprism/', 'the same channel, written another way,'],
    ];
    for (const [text, what] of alike) {
      type(win, url, text);
      deepStrictEqual(fieldsOf(doc), only({ youtube_channel_url: text, ...OF_CHANNEL }), `${what} changes no other field`);
    }
    type(win, url, OTHER);
    deepStrictEqual(fieldsOf(doc), only({ youtube_channel_url: OTHER }), 'another channel empties the three at once');
    assert(textOf(doc, 'preview-name') === '—' && !isShown(byId(doc, 'preview-avatar')) && !isShown(byId(doc, 'preview-social-youtube')), 'the preview follows');
    assert(line(doc, 'name') === 'todo 填寫顯示名稱', 'and so does the list');

    enterUrl(win, doc, CHANNEL);
    await nameIs(doc, OF_CHANNEL.display_name);
    deepStrictEqual(nova.infos, [CHANNEL, CHANNEL], 'back at the first one, its page is read again');
    deepStrictEqual(fieldsOf(doc), only({ youtube_channel_url: CHANNEL, ...OF_CHANNEL }), 'and fills them');
    enterUrl(win, doc, OTHER);
    await nameIs(doc, OF_OTHER.display_name);
    deepStrictEqual(fieldsOf(doc), only({ youtube_channel_url: OTHER, ...OF_OTHER }), 'as the page of the second does');
    type(win, named(doc, 'group'), '個人勢');
    leave(win, url);
    await aMoment();
    assert(nova.infos.length === 3, 'an edit of another field has no page read again');
  });

  // An answer that came while the URL named the other channel was dropped, so the first page is read again too. And a
  // field may hold a value in another form than it was given: that is still the lookup's.
  const held = heldAnswer();
  const answers = [held.answer, json(200, { displayName: OF_CHANNEL.display_name, avatarUrl: ` ${AVATAR} ` })];
  const dropped = knowing({ info: () => must(answers.shift(), 'an answer') });
  await withPage({ fetch: dropped.fetch }, async ({ win, doc }) => {
    enterUrl(win, doc, CHANNEL);
    type(win, urlField(doc), OTHER);
    held.give(pageOf(CHANNEL));
    await aMoment();
    enterUrl(win, doc, CHANNEL);
    await nameIs(doc, OF_CHANNEL.display_name);
    assert(named(doc, 'avatar_url').value === AVATAR, 'the field strips the spaces');
    type(win, urlField(doc), OTHER);
    deepStrictEqual(fieldsOf(doc), only({ youtube_channel_url: OTHER }), 'and the avatar goes with the rest');
  });

  const partly = knowingOne();
  await withPage({ fetch: partly.fetch }, async ({ win, doc }) => {
    enterUrl(win, doc, CHANNEL);
    await nameIs(doc, OF_CHANNEL.display_name);
    enterUrl(win, doc, OTHER);
    await waitFor(() => partly.infos.length === 2, 'the lookup that fails');
    await aMoment();
    deepStrictEqual(fieldsOf(doc), only({ youtube_channel_url: OTHER }), 'after a lookup that fails they are empty');
    passTurnstile(doc);
    submitButton(doc).click();
    await aMoment();
    deepStrictEqual(errorsOf(doc), ['f-display_name-error 請填寫顯示名稱'], 'the name is asked for as ever');
    assert(partly.submits.length === 0, 'and nothing is sent');
  });

  // Enter in the URL field sends the form before the field is left.
  const quick = knowing();
  await withPage({ fetch: quick.fetch }, async ({ win, doc }) => {
    type(win, named(doc, 'display_name'), '我取的名字');
    enterUrl(win, doc, CHANNEL);
    await waitFor(() => named(doc, 'link_youtube').value !== '', 'the link');
    type(win, urlField(doc), OTHER);
    passTurnstile(doc);
    const sent = { ...only({ youtube_channel_url: OTHER, display_name: '我取的名字' }), turnstile_token: 'tok' };
    deepStrictEqual(await submitOnce(quick, doc), sent, 'nothing of the first channel is sent then either');
  });

  // What Nova said of a value goes with it.
  const refused = knowing({ submit: () => json(400, { error: '無效的連結：avatar_url' }) });
  await withPage({ fetch: refused.fetch }, async ({ win, doc }) => {
    enterUrl(win, doc, CHANNEL);
    await nameIs(doc, OF_CHANNEL.display_name);
    passTurnstile(doc);
    await submitOnce(refused, doc);
    deepStrictEqual(errorsOf(doc), ['f-avatar_url-error 無效的連結'], 'the avatar is refused');
    type(win, urlField(doc), OTHER);
    deepStrictEqual(errorsOf(doc), [], 'and gone, with its error');
  });
  console.log('what a lookup filled in goes as soon as the URL names another channel');
}

/** What the visitor typed or edited is theirs: no URL and no answer changes it, in this visit or in a later one. */
async function testTypedFieldsStay(): Promise<void> {
  const cases: Array<[what: string, before: string[], after: string[], name: string]> = [
    ['typed before the answer', ['我取的名字'], [], '我取的名字'],
    ['edited after it', [], ['改過的名字'], '改過的名字'],
    ['edited, and put back by hand', [], ['改過的名字', OF_CHANNEL.display_name], OF_CHANNEL.display_name],
  ];
  for (const [what, before, after, name] of cases) {
    const nova = knowing({ submit: () => json(201, { id: OWN_ID }) });
    let kept: Record<string, string> = {};
    /** Names a channel, and waits for what its page gives: the avatar and the link, with the name as it was. */
    const turnTo = async (win: PageWindow, doc: Doc, url: string): Promise<void> => {
      const { avatar_url, link_youtube } = url === OTHER ? OF_OTHER : OF_CHANNEL;
      enterUrl(win, doc, url);
      await waitFor(() => named(doc, 'avatar_url').value === avatar_url, `${what}: the avatar of ${url}`);
      deepStrictEqual(fieldsOf(doc), only({ youtube_channel_url: url, display_name: name, avatar_url, link_youtube }), `${what}: the name stays`);
    };
    await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
      for (const text of before) type(win, named(doc, 'display_name'), text);
      enterUrl(win, doc, CHANNEL);
      await waitFor(() => named(doc, 'avatar_url').value !== '', 'the first page');
      for (const text of after) type(win, named(doc, 'display_name'), text);
      await turnTo(win, doc, OTHER);
      kept = goAway(win);
    });
    await withPage({ fetch: nova.fetch, storage: kept }, async ({ win, doc }) => {
      await turnTo(win, doc, CHANNEL);
      await sendAndRead(win, doc);
      kept = goAway(win);
    });
    await resending(OWN_ID)({ fetch: nova.fetch, storage: kept }, async ({ win, doc }) => {
      await turnTo(win, doc, OTHER);
    });
  }

  // An empty field is nobody's, whoever emptied it.
  await withPage({ fetch: knowing().fetch }, async ({ win, doc }) => {
    type(win, named(doc, 'display_name'), '我取的名字');
    type(win, named(doc, 'display_name'), '');
    enterUrl(win, doc, CHANNEL);
    await nameIs(doc, OF_CHANNEL.display_name);
  });
  console.log('what the visitor typed or edited outlives a change of the URL, a restore and a refill');
}

/** Which fields are a lookup's is kept with the draft: a restored form goes on as if the visitor had never left. */
async function testRestoredFieldsGoWithTheChannel(): Promise<void> {
  let kept: Record<string, string> = {};
  await withPage({ fetch: knowing().fetch }, async ({ win, doc }) => {
    enterUrl(win, doc, CHANNEL);
    await nameIs(doc, OF_CHANNEL.display_name);
    kept = goAway(win);
  });
  deepStrictEqual((JSON.parse(kept[DRAFT]) as StoredDraft).extra, { resendOf: null, autofill: FROM_CHANNEL }, 'the draft says which, and of which channel');

  const nova = knowing();
  await withPage({ fetch: nova.fetch, storage: kept }, async ({ win, doc }) => {
    deepStrictEqual(fieldsOf(doc), only({ youtube_channel_url: CHANNEL, ...OF_CHANNEL }), 'the three are back');
    await waitFor(() => isShown(byId(doc, 'channel-state')), 'the check');
    assert(nova.infos.length === 0, 'and no page is read for it');
    enterUrl(win, doc, OTHER);
    assert(named(doc, 'display_name').value === '' && textOf(doc, 'preview-name') === '—', 'the second channel empties them');
    await nameIs(doc, OF_OTHER.display_name);
    passTurnstile(doc);
    const sent = { ...only({ youtube_channel_url: OTHER, ...OF_OTHER }), turnstile_token: 'tok' };
    deepStrictEqual(await submitOnce(nova, doc), sent, 'what is sent is the second’s');
  });

  const partly = knowingOne();
  await withPage({ fetch: partly.fetch, storage: kept }, async ({ win, doc }) => {
    enterUrl(win, doc, OTHER);
    await waitFor(() => partly.infos.length === 1, 'the lookup that fails');
    await aMoment();
    deepStrictEqual(fieldsOf(doc), only({ youtube_channel_url: OTHER }), 'with no answer they stay empty');
  });

  // The channel may have another name by now: the next answer about it says so.
  const renamed = knowing({ info: () => json(200, { displayName: '改名後的頻道', avatarUrl: '' }) });
  await withPage({ fetch: renamed.fetch, storage: kept }, async ({ win, doc }) => {
    leave(win, urlField(doc));
    await nameIs(doc, '改名後的頻道');
    assert(named(doc, 'avatar_url').value === AVATAR, 'an answer without an avatar takes none away');
    type(win, urlField(doc), OTHER);
    deepStrictEqual(fieldsOf(doc), only({ youtube_channel_url: OTHER }), 'all three are still the lookup’s');
  });

  // A draft that was stored before the answer came: the fields are filled in after the restore, and kept from then on.
  await withPage({ fetch: knowing({ info: () => heldAnswer().answer }).fetch }, ({ win, doc }) => {
    enterUrl(win, doc, CHANNEL);
    kept = goAway(win);
  });
  await withPage({ fetch: knowing().fetch, storage: kept }, async ({ win, doc }) => {
    leave(win, urlField(doc));
    await nameIs(doc, OF_CHANNEL.display_name);
    kept = goAway(win);
  });
  await withPage({ fetch: knowing().fetch, storage: kept }, ({ win, doc }) => {
    type(win, urlField(doc), OTHER);
    deepStrictEqual(fieldsOf(doc), only({ youtube_channel_url: OTHER }), 'they go as well');
  });
  console.log('a restored draft tells what a lookup filled in from what was typed');
}

/** 重新提交 with the URL put right: what the first submission took from the wrong channel does not go out again. */
async function testRefilledFieldsGoWithTheChannel(): Promise<void> {
  const answer = heldAnswer();
  const nova = knowing({ submit: () => answer.answer });
  let kept: Record<string, string> = {};
  await withPage({ fetch: nova.fetch }, async ({ win, doc }) => {
    enterUrl(win, doc, CHANNEL);
    await nameIs(doc, OF_CHANNEL.display_name);
    passTurnstile(doc);
    submitButton(doc).click();
    await waitFor(() => nova.submits.length === 1, 'the submission');
    deepStrictEqual(nova.submits[0].body, { ...only({ youtube_channel_url: CHANNEL, ...OF_CHANNEL }), turnstile_token: 'tok' }, 'Nova is sent the fields alone');
    // What is kept is what was sent: an edit made while the request is out is no part of it.
    type(win, named(doc, 'display_name'), '晚了一步');
    answer.give(json(201, { id: OWN_ID }));
    await waitFor(() => doc.querySelector('.receipt') !== null, 'the receipt');
    deepStrictEqual(mineOf(win)[0].resend, { ...only({ youtube_channel_url: CHANNEL, ...OF_CHANNEL }), autofill: FROM_CHANNEL }, 'the entry says which fields, and of which channel');
    kept = goAway(win);
  });

  const again = knowing();
  await resending(OWN_ID)({ fetch: again.fetch, storage: kept }, async ({ win, doc }) => {
    deepStrictEqual(fieldsOf(doc), only({ youtube_channel_url: CHANNEL, ...OF_CHANNEL }), 'what was sent is back');
    enterUrl(win, doc, OTHER);
    await nameIs(doc, OF_OTHER.display_name);
    passTurnstile(doc);
    const sent = { ...only({ youtube_channel_url: OTHER, ...OF_OTHER }), turnstile_token: 'tok' };
    deepStrictEqual(await submitOnce(again, doc), sent, 'and goes with its channel');
  });
  console.log('重新提交 with another URL sends nothing of the first channel');
}

/** The record comes out of storage, where anything may have been written. */
async function testOddRecordsOfAutofill(): Promise<void> {
  const from = FROM_CHANNEL.from;
  const name = 'display_name';
  const odd: unknown[] = [
    null,
    'x',
    7,
    [name],
    {},
    { fields: [name] },
    { from: '', fields: [name] },
    { from: 5, fields: [name] },
    { from },
    { from, fields: name },
    { from, fields: { 0: name, length: 1 } },
    { from, fields: [[name], null, 'youtube_channel_url', 'group', 'description', 'link_twitter', 'toString', '__proto__'] },
  ];
  /** Opens the form with `autofill` in a draft, then in a stored submission. */
  const eachWay = async (autofill: unknown, run: (win: PageWindow, doc: Doc, where: string) => void): Promise<void> => {
    const shape = JSON.stringify(autofill);
    const draft = { [DRAFT]: draftWith(SENT, { resendOf: null, autofill }) };
    await withPage({ fetch: novaWith().fetch, storage: draft }, ({ win, doc }) => run(win, doc, `${shape} in a draft`));
    const entry = { [MINE]: mineWith({ ...OWN, resend: { ...SENT, autofill } }) };
    await resending(OWN_ID)({ fetch: novaWith().fetch, storage: entry }, ({ win, doc }) => run(win, doc, `${shape} in a submission`));
  };
  for (const autofill of odd) {
    await eachWay(autofill, (win, doc, where) => {
      type(win, urlField(doc), OTHER);
      deepStrictEqual(fieldsOf(doc), { ...SENT, youtube_channel_url: OTHER }, `${where} makes no field a lookup’s`);
    });
  }
  // One of another channel than the URL beside it: those values are not about what the form names.
  await eachWay({ from: OTHER.toLowerCase(), fields: [name] }, (_, doc, where) => {
    deepStrictEqual(fieldsOf(doc), { ...SENT, display_name: '' }, `${where}: the name goes, and nothing else`);
    assert(textOf(doc, 'preview-name') === '—' && line(doc, 'name') === 'todo 填寫顯示名稱', `${where}: from the preview and the list too`);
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
    enterUrl(win, doc, CHANNEL);
    await nameIs(doc, OF_CHANNEL.display_name);
    type(win, named(doc, 'avatar_url'), '');
    type(win, named(doc, 'link_youtube'), '');
    deepStrictEqual(must(draftNow(), 'the draft').extra, { resendOf: null, autofill: { ...FROM_CHANNEL, fields: ['display_name'] } }, 'the name alone');
    type(win, named(doc, 'display_name'), '');
    assert(must(draftNow(), 'the draft').extra === null, 'with the three taken out there is nothing to keep');
    type(win, urlField(doc), '');
    assert(draftNow() === null, 'and an empty form is no draft');
  });
  console.log('empty fields keep nothing, and make no draft');
}

async function testFieldTextOnAPhone(): Promise<void> {
  await withPage({}, ({ win, doc }) => checkFieldText(win, doc));
}

void runTests('vtuber-page.dom.test', [
  testRequestBodyUnchanged,
  testChannelStates,
  testAnswersBelongToWhatWasAsked,
  testUnreadableUrl,
  testBareHandle,
  testAutofill,
  testNothingMovesUnderAPress,
  testPreview,
  testPrecheckFollowsTheFields,
  testPrecheckFollowsTurnstile,
  testMissingFieldsAreMarked,
  testRefusedLinkIsMarked,
  testDuplicateNote,
  testLateDuplicateLeavesTheOtherChannel,
  testLateLinkRefusal,
  testRefusals,
  testOneRequestAtATime,
  testHeldEnterIsOnePress,
  testReceiptNewAndResubmitted,
  testAHandleReadsAsTyped,
  testReceiptSurvivesWhatGoesWrong,
  testDraftRestoreAndDelete,
  testRestoreDoesNotAutofill,
  testDraftKeepsWhatWasFilledIn,
  testResendRefills,
  testResendWithoutEntryKeepsTheDraft,
  testClearDraftEndsTheQuestion,
  testAnAnswerSurvivesTheTrip,
  testFilledFieldsGoWithTheChannel,
  testTypedFieldsStay,
  testRestoredFieldsGoWithTheChannel,
  testRefilledFieldsGoWithTheChannel,
  testOddRecordsOfAutofill,
  testNothingFilledInIsNotKept,
  testFieldTextOnAPhone,
]);
