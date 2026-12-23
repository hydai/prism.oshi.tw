// Crystal `/` (the report form), tested on the rendered page in happy-dom: what the page sends, what
// it shows when the server answers, and what it keeps for the next visit.
import { deepStrictEqual } from 'node:assert/strict';
import { renderFormPage } from '../src/form-page';
import { DEFAULT_TOOL_ORIGINS } from '../../shared/web/tool-nav';
import {
  all,
  assert,
  buttonLabelled,
  byId,
  checkFieldText,
  isBusy,
  must,
  pageRunner,
  press,
  pressSubmit,
  runTests,
  submitAgain,
  submitButtons,
  type Doc,
  type El,
} from './dom-helpers';
import type { PageWindow } from './page-dom';

const SITE_KEY = 'test-site-key';
const PAGE = renderFormPage(SITE_KEY, 'N', DEFAULT_TOOL_ORIGINS);

const KEY = 'crystal:draft:report';

const PAGE_URL = 'https://crystal.oshi.tw/';
const REF_URL = 'https://crystal.oshi.tw/?ref=https://prism.oshi.tw/x';

/**
 * `pageRunner` for this page, with Turnstile's stub taught `remove`: the harness's stub counts resets only,
 * and the page takes its widget down with the form it replaces. `turnstile.removed` lists what it was given.
 */
function runner(html: string, url: string): ReturnType<typeof pageRunner> {
  const run = pageRunner(html, url);
  return (options, body) =>
    run(options, (page) => {
      const turnstile = page.win.turnstile;
      turnstile.removed = [];
      turnstile.remove = function (this: { removed: unknown[] }, widget: unknown): void {
        this.removed.push(widget);
      };
      return body(page);
    });
}

const withPage = runner(PAGE, PAGE_URL);
const withRefPage = runner(PAGE, REF_URL);

/** A form control as the tests use it. */
type Field = El & { value: string; checked: boolean };

const field = (doc: Doc, selector: string): Field => must(doc.querySelector(selector) as Field | null, selector);

/** Types `text` into `target`: sets the value, then fires the `input` event a browser would. */
function type(win: PageWindow, target: El, text: string): void {
  (target as Field).value = text;
  target.dispatchEvent(new win.Event('input', { bubbles: true }));
}

/** What Turnstile's widget does once the visitor has passed it: it adds the token to the form. */
function passTurnstile(doc: Doc, token = 'tok'): void {
  const input = doc.createElement('input');
  input.setAttribute('type', 'hidden');
  input.setAttribute('name', 'cf-turnstile-response');
  input.setAttribute('value', token);
  must(doc.querySelector('.cf-turnstile'), '.cf-turnstile').appendChild(input);
}

/** A value the page built, copied into the test's own realm (happy-dom runs scripts in another one). */
const plain = (value: unknown): unknown => structuredClone(value);

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

interface Sent {
  url: string;
  init: RequestInit | undefined;
}

/**
 * A server for the page's `fetch`: it answers each submit with `answer()` and records it in `sent`, and
 * answers the similar-reports lookup that typing a title starts with no matches, recording it in `lookups`.
 */
function answering(answer: () => Response | Promise<Response>): {
  sent: Sent[];
  lookups: string[];
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
} {
  const sent: Sent[] = [];
  const lookups: string[] = [];
  return {
    sent,
    lookups,
    fetch: (url, init) => {
      if (url === '/api/submit') {
        sent.push({ url, init });
        return Promise.resolve(answer());
      }
      lookups.push(url);
      return Promise.resolve(json(200, { data: [] }));
    },
  };
}

/** Polls (on the test's own clock) until `condition` holds; the page's promise chains need a few turns. */
async function waitFor(condition: () => boolean, what: string): Promise<void> {
  for (let turn = 0; turn < 250; turn += 1) {
    if (condition()) {
      return;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 2));
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** Lets what the page has started finish: its timers, and the promise chains behind a `fetch`. */
async function settle(win: PageWindow): Promise<void> {
  await win.happyDOM.waitUntilComplete();
  for (let turn = 0; turn < 5; turn += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
}

const tile = (doc: Doc, value: string): Field => field(doc, `input[name="type"][value="${value}"]`);
const replyButton = (doc: Doc, mode: 'public' | 'private'): El => field(doc, `button[data-reply="${mode}"]`);
const isPressed = (button: El): boolean => button.getAttribute('aria-pressed') === 'true';
const isShown = (element: El): boolean => !element.hasAttribute('hidden');

/** The draft in `localStorage`, as written (`null` when there is none). */
function storedDraft(win: PageWindow): { fields: Record<string, string> } | null {
  const raw: string | null = win.localStorage.getItem(KEY);
  return raw === null ? null : (JSON.parse(raw) as { fields: Record<string, string> });
}

/** Records, by id, each element the page scrolls into view from now on (happy-dom has no layout to scroll). */
function recordScrolls(win: PageWindow): string[] {
  const scrolled: string[] = [];
  win.Element.prototype.scrollIntoView = function (this: El): void {
    scrolled.push(this.id);
  };
  return scrolled;
}

/** The two fields every report needs, typed. */
function fillRequired(win: PageWindow, doc: Doc): void {
  type(win, field(doc, '#title'), '登入失敗');
  type(win, field(doc, '#body'), '按下登入沒有反應');
}

// --- What the page sends -----------------------------------------------------------------------------

/**
 * The submit body is the contract with POST /api/submit, built field by field from the controls: it
 * guards the rewrite of the page, so it holds today's keys and values exactly: the raw values
 * (nothing trimmed), the contact whether or not it is shown, `context_url` from `?ref=`, and the token.
 */
async function testPayloadIsUnchanged(): Promise<void> {
  const server = answering(() => json(201, { id: 'crys-1a2b3c4d' }));

  // Every field filled in, a private reply, and a `?ref=` to carry along.
  await withRefPage({ fetch: server.fetch }, async ({ win, doc }) => {
    tile(doc, 'feat').click();
    type(win, field(doc, '#title'), '  標題 with spaces  ');
    type(win, field(doc, '#body'), '第一行\n第二行');
    replyButton(doc, 'private').click();
    type(win, field(doc, '#contact'), 'me@example.com');
    type(win, field(doc, '#nickname'), '小明');
    passTurnstile(doc);
    field(doc, '#submit-btn').click();

    await waitFor(() => server.sent.length === 1, 'the submit request');
    assert(server.sent.length === 1, 'one request');
    const request = server.sent[0];
    assert(request.url === '/api/submit', `to /api/submit (saw ${request.url})`);
    assert(request.init?.method === 'POST', 'by POST');
    deepStrictEqual(plain(request.init?.headers), { 'Content-Type': 'application/json' });
    deepStrictEqual(JSON.parse(String(request.init?.body)), {
      type: 'feat',
      title: '  標題 with spaces  ',
      body: '第一行\n第二行',
      nickname: '小明',
      contact: 'me@example.com',
      is_public_reply_allowed: false,
      context_url: 'https://prism.oshi.tw/x',
      turnstile_token: 'tok',
    });
  });

  // The defaults, with only what is required: Bug, a public reply, no ref, empty optional fields.
  server.sent.length = 0;
  await withPage({ fetch: server.fetch }, async ({ win, doc }) => {
    type(win, field(doc, '#title'), 'T');
    type(win, field(doc, '#body'), 'B');
    passTurnstile(doc, 'other-token');
    field(doc, '#submit-btn').click();

    await waitFor(() => server.sent.length === 1, 'the submit request');
    deepStrictEqual(JSON.parse(String(server.sent[0].init?.body)), {
      type: 'bug',
      title: 'T',
      body: 'B',
      nickname: '',
      contact: '',
      is_public_reply_allowed: true,
      context_url: '',
      turnstile_token: 'other-token',
    });
  });

  // A contact typed for a private reply is still sent after the visitor goes back to a public one: the
  // field is only hidden (the server stores it, and the page never decided otherwise).
  server.sent.length = 0;
  await withPage({ fetch: server.fetch }, async ({ win, doc }) => {
    type(win, field(doc, '#title'), 'T');
    type(win, field(doc, '#body'), 'B');
    replyButton(doc, 'private').click();
    type(win, field(doc, '#contact'), 'me@example.com');
    replyButton(doc, 'public').click();
    passTurnstile(doc);
    field(doc, '#submit-btn').click();

    await waitFor(() => server.sent.length === 1, 'the submit request');
    deepStrictEqual(JSON.parse(String(server.sent[0].init?.body)), {
      type: 'bug',
      title: 'T',
      body: 'B',
      nickname: '',
      contact: 'me@example.com',
      is_public_reply_allowed: true,
      context_url: '',
      turnstile_token: 'tok',
    });
  });
  console.log('the submit request carries the same keys and values as before');
}

// --- What the page shows once the server has answered -------------------------------------------------

async function testSuccessShowsTheConfirmation(): Promise<void> {
  const id = 'crys-1a2b3c4d';
  const server = answering(() => json(201, { id }));

  // A public report: the draft goes, the form is replaced, and Q&A is where the reply will appear.
  await withPage({ fetch: server.fetch }, async ({ win, doc, clipboard }) => {
    fillRequired(win, doc);
    await win.happyDOM.waitUntilComplete();
    assert(storedDraft(win) !== null, 'the unsent report is kept as a draft');
    passTurnstile(doc);
    field(doc, '#submit-btn').click();

    await waitFor(() => doc.querySelector('.confirmation') !== null, 'the confirmation');
    const card = must(doc.querySelector('section.card.confirmation') as El | null, 'section.card.confirmation');
    assert(doc.getElementById('crystal-form') === null, 'the confirmation replaces the form');
    assert(win.turnstile.removed.length === 1, 'the widget is taken down with the form');
    assert(win.turnstile.removed[0].classList.contains('cf-turnstile'), 'by its container');
    assert(win.turnstile.resets === 0, 'and not reset');
    const heading = must(card.querySelector('h2'), 'the h2');
    assert(heading.textContent === '感謝你的回報', `the heading thanks the visitor (saw ${heading.textContent})`);
    assert(heading.getAttribute('tabindex') === '-1' && doc.activeElement === heading, 'focus moves to the heading');
    assert(must(card.querySelector('code'), 'the code').textContent === id, 'the id is shown in a code element');
    assert(must(card.querySelector('code'), 'the code').classList.contains('mono'), 'in the mono face');
    assert(card.textContent?.includes('編號') === true, 'labelled 編號');
    assert(card.textContent?.includes('回覆後會出現在 Q&A') === true, 'a public report says where the reply will be');
    assert(card.querySelector('a[href="/qa"]') !== null, 'with a link to /qa');
    assert(card.textContent?.includes('我們會用你留下的聯絡方式回覆') === false, 'and not the private sentence');
    await win.happyDOM.waitUntilComplete();
    assert(win.localStorage.getItem(KEY) === null, 'the draft is deleted after a send');

    buttonLabelled(card, '複製').click();
    await waitFor(() => doc.querySelector('.toast') !== null, 'the toast');
    assert(clipboard.writes.join() === id, '複製 copies the id');
    assert(doc.querySelector('.toast')?.textContent === '已複製編號', 'and says so in a toast');
  });

  // A private one: nothing links to Q&A, and the contact the visitor left is the way back.
  await withPage({ fetch: server.fetch }, async ({ win, doc }) => {
    fillRequired(win, doc);
    replyButton(doc, 'private').click();
    type(win, field(doc, '#contact'), 'me@example.com');
    passTurnstile(doc);
    field(doc, '#submit-btn').click();

    await waitFor(() => doc.querySelector('.confirmation') !== null, 'the confirmation');
    const card = must(doc.querySelector('.confirmation') as El | null, '.confirmation');
    assert(card.textContent?.includes('我們會用你留下的聯絡方式回覆') === true, 'a private report says it will be answered by contact');
    assert(card.querySelector('a[href="/qa"]') === null && card.textContent?.includes('Q&A') === false, 'with no mention of Q&A');
    assert(must(card.querySelector('code'), 'the code').textContent === id, 'the id is shown here too');
  });
  console.log('a created report is replaced by a confirmation with its id, a copy button and what happens next');
}

// Turnstile is Cloudflare's script. Whatever it does on the way out, a report the server has taken must show its id:
// without one the visitor sends it again.
async function testTurnstileThrowingKeepsTheConfirmation(): Promise<void> {
  const id = 'crys-1a2b3c4d';
  const server = answering(() => json(201, { id }));
  await withPage({ fetch: server.fetch }, async ({ win, doc }) => {
    fillRequired(win, doc);
    await win.happyDOM.waitUntilComplete();
    assert(storedDraft(win) !== null, 'the unsent report is kept as a draft');
    let draftAtRemove = null as string | null; // assigned inside the stub
    win.turnstile.remove = (): void => {
      draftAtRemove = win.localStorage.getItem(KEY);
      throw new Error('Turnstile could not remove its widget');
    };
    passTurnstile(doc);
    field(doc, '#submit-btn').click();

    await waitFor(() => doc.querySelector('.confirmation') !== null, 'the confirmation');
    assert(doc.getElementById('crystal-form') === null, 'the confirmation replaces the form');
    assert(doc.querySelector('.confirmation code')?.textContent === id, 'and shows the id');
    assert(draftAtRemove !== null, 'the draft is still stored while the card is not in place yet');
    await win.happyDOM.waitUntilComplete();
    assert(win.localStorage.getItem(KEY) === null, 'and is deleted once it is');
  });
  console.log('a Turnstile widget that throws on removal does not cost the visitor the confirmation');
}

async function testCopyFailureSelectsTheId(): Promise<void> {
  const id = 'crys-1a2b3c4d';
  const server = answering(() => json(201, { id }));
  await withPage({ fetch: server.fetch }, async ({ win, doc }) => {
    Object.defineProperty(win.navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new Error('NotAllowedError')) },
      configurable: true,
    });
    fillRequired(win, doc);
    passTurnstile(doc);
    field(doc, '#submit-btn').click();
    await waitFor(() => doc.querySelector('.confirmation') !== null, 'the confirmation');

    buttonLabelled(must(doc.querySelector('.confirmation') as El | null, '.confirmation'), '複製').click();
    await waitFor(() => win.getSelection().toString() === id, 'the id to be selected');
    assert(doc.querySelector('.toast') === null, 'a refused copy shows no 已複製編號 toast');
  });
  console.log('when the browser refuses the copy, the id is selected for copying by hand');
}

async function testRefusalShowsANote(): Promise<void> {
  const refusals: Array<[answer: () => Response, shown: string]> = [
    [() => json(400, { error: '標題太長' }), '標題太長'],
    [() => json(400, { errors: ['標題為必填', '描述為必填'] }), '標題為必填、描述為必填'],
    [() => json(403, {}), '提交失敗'],
  ];
  for (const [answer, shown] of refusals) {
    const server = answering(answer);
    await withPage({ fetch: server.fetch }, async ({ win, doc }) => {
      fillRequired(win, doc);
      await win.happyDOM.waitUntilComplete();
      passTurnstile(doc);
      const note = byId(doc, 'form-alert');
      assert(!isShown(note), 'the Note starts hidden');
      const pressed = pressSubmit(doc);

      await waitFor(() => isShown(note), `the Note for ${shown}`);
      assert(note.textContent === shown, `the Note carries the server's words (saw ${note.textContent})`);
      assert(note.classList.contains('note') && note.classList.contains('tone-danger'), 'a danger Note');
      assert(byId(doc, 'live-alert').textContent === shown, 'announced through the alert region');
      assert(doc.getElementById('crystal-form') !== null && doc.querySelector('.confirmation') === null, 'the form is still there');
      assert(field(doc, '#title').value === '登入失敗', 'and keeps what was typed');
      assert(win.turnstile.resets === 1, 'Turnstile is reset, since its token is spent');
      assert(win.turnstile.removed.length === 0, 'and its widget stays, for the next try');
      assert(storedDraft(win) !== null, 'a refused report stays a draft');
      assert(!submitButtons(doc).some(isBusy) && doc.activeElement === pressed, 'the buttons work again, and focus is on the pressed one');
    });
  }
  console.log('a refusal shows the server’s words in a danger Note, resets Turnstile and keeps the form');
}

async function testNetworkErrorShowsANote(): Promise<void> {
  await withPage({ fetch: () => Promise.reject(new Error('offline')) }, async ({ win, doc }) => {
    fillRequired(win, doc);
    passTurnstile(doc);
    const pressed = pressSubmit(doc);
    await waitFor(() => isShown(byId(doc, 'form-alert')), 'the Note');
    assert(byId(doc, 'form-alert').textContent === '網路錯誤，請稍後再試', 'a failed request says so');
    assert(doc.getElementById('crystal-form') !== null, 'and the form stays');
    assert(!submitButtons(doc).some(isBusy) && doc.activeElement === pressed, 'the buttons work again, and focus is on the pressed one');
    assert(win.turnstile.resets === 1, 'Turnstile starts over: the server may have used the token before the line went');
  });
  console.log('a request that fails outright shows 網路錯誤, resets Turnstile and leaves the form usable');
}

/** A crashed Worker or the edge answers in plain text, not JSON: the page cannot read it, so it reports the same. */
async function testServerErrorWithoutJsonShowsANote(): Promise<void> {
  const server = answering(() => new Response('Internal Server Error', { status: 500, headers: { 'Content-Type': 'text/plain' } }));
  await withPage({ fetch: server.fetch }, async ({ win, doc }) => {
    fillRequired(win, doc);
    await win.happyDOM.waitUntilComplete();
    passTurnstile(doc);
    const pressed = pressSubmit(doc);

    await waitFor(() => isShown(byId(doc, 'form-alert')), 'the Note');
    assert(server.sent.length === 1, 'the report was sent once');
    assert(byId(doc, 'form-alert').textContent === '網路錯誤，請稍後再試', `the words of a lost connection (saw ${byId(doc, 'form-alert').textContent})`);
    assert(byId(doc, 'form-alert').classList.contains('tone-danger'), 'in the danger Note');
    assert(doc.getElementById('crystal-form') !== null && doc.querySelector('.confirmation') === null, 'the form stays');
    assert(field(doc, '#title').value === '登入失敗', 'with what was typed in it');
    assert(win.turnstile.resets === 1, 'Turnstile is reset: the server may already have spent the token');
    assert(win.turnstile.removed.length === 0, 'and its widget stays, for the next try');
    assert(storedDraft(win) !== null, 'the report stays a draft');
    assert(!submitButtons(doc).some(isBusy) && doc.activeElement === pressed, 'the buttons work again, and focus is on the pressed one');
  });
  console.log('a 500 with a plain-text body shows 網路錯誤 like a lost connection, resets Turnstile and keeps the form');
}

/**
 * A button that waits is not `disabled`: a browser would take focus from the one that was pressed. So presses, and Enter
 * in a field, still reach the page while a request is out, and it lets them pass.
 */
async function testBothSubmitButtonsWaitForTheAnswer(): Promise<void> {
  for (const at of [0, 1]) {
    let release: (answer: Response) => void = () => undefined;
    const server = answering(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    );
    await withPage({ fetch: server.fetch }, async ({ win, doc }) => {
      fillRequired(win, doc);
      passTurnstile(doc);
      const buttons = submitButtons(doc);
      assert(buttons.length === 2 && buttons[1].getAttribute('form') === 'crystal-form', 'the page and the phone bar each have one');
      const pressed = pressSubmit(doc, at);
      assert(buttons.every(isBusy), 'both wait while the request is out');
      // happy-dom leaves focus on a disabled button, so the attribute has to tell.
      assert(!buttons.some((button) => button.hasAttribute('disabled')) && doc.activeElement === pressed, 'and the pressed one keeps focus');

      submitAgain(win, byId(doc, 'crystal-form'));
      await settle(win);
      assert(server.sent.length === 1, 'neither a second press nor a second submit sends anything');
      type(win, field(doc, '#title'), '');
      submitAgain(win, byId(doc, 'crystal-form'));
      await settle(win);
      assert(all(doc, '.field-error').length === 0, 'or has the form checked again');

      type(win, field(doc, '#title'), '登入失敗');
      release(json(400, { error: 'no' }));
      await waitFor(() => !buttons.some(isBusy), 'the buttons to work again');
      assert(doc.activeElement === pressed, 'focus is still on the pressed one');
      pressed.click();
      assert(server.sent.length === 2, 'which sends the report again');
    });
  }
  console.log('both submit buttons wait while a request is out, without losing focus, and work again after');
}

async function testHeldEnterIsOnePress(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    const controls = all(doc, '#crystal-form :is(a, button, input, textarea)');
    assert(submitButtons(doc).every((button) => controls.includes(button)), 'the form holds both submit buttons');
    assert(controls.every((control) => press(win, control, 'Enter')), 'a first press of Enter goes through');
    // Where the browser would still act on a repeat of the key.
    const repeating = (): string[] => controls.filter((control) => press(win, control, 'Enter', true)).map((control) => control.id);
    press(win, byId(doc, 'body'), 'Enter');
    deepStrictEqual(repeating(), ['body'], 'held down in 描述, it types line breaks there and does nothing elsewhere');
    press(win, byId(doc, 'submit-btn'), 'Enter');
    deepStrictEqual(repeating(), [], 'held down on a button, it does nothing more anywhere');
  });
  console.log('the repeats of a held Enter do nothing but type line breaks in 描述, when the key went down there');
}

// --- What the page checks before it sends --------------------------------------------------------------

async function testRequiredFieldsAreReportedInPage(): Promise<void> {
  const server = answering(() => json(201, { id: 'crys-1a2b3c4d' }));
  await withPage({ fetch: server.fetch }, async ({ win, doc }) => {
    const form = byId(doc, 'crystal-form');
    assert(form.hasAttribute('novalidate'), 'the browser’s own bubbles are off, so the page reports in place');
    passTurnstile(doc);
    const scrolled = recordScrolls(win);

    field(doc, '#submit-btn').click();
    await settle(win);
    assert(server.sent.length === 0, 'nothing is sent while fields are missing');
    assert(scrolled.join() === 'title-error', `the message under the first field is brought into view too (scrolled to: ${scrolled.join() || 'nothing'})`);
    assert(byId(doc, 'title-error').textContent === '標題為必填', 'the title says it is missing, under it');
    assert(byId(doc, 'body-error').textContent === '描述為必填', 'and so does the body');
    assert(field(doc, '#title').getAttribute('aria-invalid') === 'true', 'the title is marked invalid');
    assert((field(doc, '#title').getAttribute('aria-describedby') ?? '').split(' ').includes('title-error'), 'and described by its error');
    assert(doc.activeElement === field(doc, '#title'), 'focus goes to the first one');
    assert(field(doc, '#contact').getAttribute('aria-invalid') === null, 'a public reply asks nothing of 聯絡方式');

    type(win, field(doc, '#title'), '登入失敗');
    assert(doc.getElementById('title-error') === null && field(doc, '#title').getAttribute('aria-invalid') === null, 'typing clears that field’s error');
    assert(doc.getElementById('body-error') !== null, 'and only that one');

    // Blanks are not an answer: the server trims too.
    type(win, field(doc, '#body'), '   \n  ');
    field(doc, '#submit-btn').click();
    await settle(win);
    assert(server.sent.length === 0 && byId(doc, 'body-error').textContent === '描述為必填', 'a body of blanks is still missing');
    assert(doc.activeElement === field(doc, '#body'), 'and now holds focus');
    assert(scrolled[scrolled.length - 1] === 'body-error', 'with its message in view');

    type(win, field(doc, '#body'), '按下登入沒有反應');
    field(doc, '#submit-btn').click();
    await waitFor(() => server.sent.length === 1, 'the request');
    assert(all(doc, '.field-error').length === 0, 'with nothing left to fix, the request goes');
  });
  console.log('missing fields are reported under the field, focus goes to the first, and nothing is sent');
}

async function testLengthLimitsAreChecked(): Promise<void> {
  const server = answering(() => json(201, { id: 'crys-1a2b3c4d' }));
  await withPage({ fetch: server.fetch }, async ({ win, doc }) => {
    // The attribute stops typing, not a restored or pasted value; the server measures the trimmed text.
    fillRequired(win, doc);
    passTurnstile(doc);
    replyButton(doc, 'private').click();
    type(win, field(doc, '#contact'), 'c'.repeat(201));
    type(win, field(doc, '#title'), 't'.repeat(201));
    type(win, field(doc, '#body'), 'b'.repeat(5001));
    type(win, field(doc, '#nickname'), 'n'.repeat(51));
    field(doc, '#submit-btn').click();
    await settle(win);
    assert(server.sent.length === 0, 'nothing is sent');
    assert(byId(doc, 'title-error').textContent === '標題長度上限為 200 字', 'the title is over its limit');
    assert(byId(doc, 'body-error').textContent === '描述長度上限為 5000 字', 'so is the body');
    assert(byId(doc, 'contact-error').textContent === '聯絡方式長度上限為 200 字', 'and the contact');
    assert(byId(doc, 'nickname-error').textContent === '暱稱長度上限為 50 字', 'and the nickname');

    type(win, field(doc, '#title'), ' ' + 't'.repeat(200) + ' ');
    type(win, field(doc, '#body'), 'b'.repeat(5000));
    type(win, field(doc, '#contact'), 'c'.repeat(200));
    type(win, field(doc, '#nickname'), 'n'.repeat(50));
    field(doc, '#submit-btn').click();
    await waitFor(() => server.sent.length === 1, 'the request');
    assert(all(doc, '.field-error').length === 0, 'text that is at the limit once trimmed is accepted');
  });
  console.log('the length limits are checked on the trimmed text, as the server measures them');
}

async function testTurnstileIsRequired(): Promise<void> {
  const server = answering(() => json(201, { id: 'crys-1a2b3c4d' }));
  await withPage({ fetch: server.fetch }, async ({ win, doc }) => {
    fillRequired(win, doc);
    field(doc, '#submit-btn').click();
    await settle(win);
    assert(server.sent.length === 0, 'nothing is sent without the token');
    assert(byId(doc, 'form-alert').textContent === '請完成人機驗證', 'a Note asks for the verification');
    assert(isShown(byId(doc, 'form-alert')) && byId(doc, 'live-alert').textContent === '請完成人機驗證', 'and announces it');
    assert(all(doc, '.field-error').length === 0, 'the fields are fine');

    passTurnstile(doc);
    field(doc, '#submit-btn').click();
    assert(!isShown(byId(doc, 'form-alert')), 'the Note is cleared as soon as the next attempt starts');
    await waitFor(() => server.sent.length === 1, 'the request');
  });
  console.log('without the Turnstile token the page asks for it and sends nothing');
}

async function testPrivateNeedsContact(): Promise<void> {
  const server = answering(() => json(201, { id: 'crys-1a2b3c4d' }));
  await withPage({ fetch: server.fetch }, async ({ win, doc }) => {
    fillRequired(win, doc);
    replyButton(doc, 'private').click();
    passTurnstile(doc);
    const scrolled = recordScrolls(win);
    field(doc, '#submit-btn').click();
    await settle(win);

    const contact = field(doc, '#contact');
    assert(server.sent.length === 0, 'nothing is sent');
    assert(scrolled.join() === 'contact-error', `and its message is brought into view (scrolled to: ${scrolled.join() || 'nothing'})`);
    assert(contact.getAttribute('aria-invalid') === 'true', '聯絡方式 is marked invalid');
    assert(doc.activeElement === contact, 'and holds focus');
    assert(byId(doc, 'contact-error').textContent === '不公開回覆時，聯絡方式為必填（讓我們能回覆你）', 'with the words the server uses');
    assert((contact.getAttribute('aria-describedby') ?? '').split(' ').includes('contact-error'), 'linked to the field');

    type(win, contact, 'me@example.com');
    assert(doc.getElementById('contact-error') === null, 'typing a contact clears the error');
    field(doc, '#submit-btn').click();
    await waitFor(() => server.sent.length === 1, 'the request');
  });
  console.log('a private reply needs a contact: nothing is sent, the field is marked and focused');
}

async function testReplySwitchRevealsContact(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    const toggle = field(doc, '#public-toggle');
    const wrapper = byId(doc, 'contact-wrapper');
    const contact = field(doc, '#contact');
    assert(isPressed(replyButton(doc, 'public')) && !isPressed(replyButton(doc, 'private')), '公開在 Q&A starts pressed');
    assert(toggle.checked && !isShown(wrapper) && !contact.hasAttribute('required'), 'with 聯絡方式 hidden and not required');

    replyButton(doc, 'private').click();
    assert(isPressed(replyButton(doc, 'private')) && !isPressed(replyButton(doc, 'public')), '私下回覆 takes the press');
    assert(!toggle.checked, 'the hidden checkbox follows');
    assert(isShown(wrapper) && contact.hasAttribute('required'), '聯絡方式 appears, required');

    win.showFieldError(contact, '必填');
    replyButton(doc, 'public').click();
    assert(toggle.checked && !isShown(wrapper) && !contact.hasAttribute('required'), 'going back hides it and drops the requirement');
    assert(doc.getElementById('contact-error') === null && contact.getAttribute('aria-invalid') === null, 'and its error with it');

    replyButton(doc, 'public').click();
    assert(toggle.checked && isPressed(replyButton(doc, 'public')), 'pressing the pressed option changes nothing');
  });
  console.log('the reply switch shows and requires 聯絡方式 only for a private reply');
}

// --- The similar-reports lookup --------------------------------------------------------------------------

async function testSimilarTickets(): Promise<void> {
  const tickets = [
    { id: 'crys-aaaaaaaa', type: 'bug', title: '登入失敗', status: 'replied' },
    { id: 'crys-bbbbbbbb', type: 'ui', title: '版面 跑掉&', status: 'closed' },
  ];
  const asked: string[] = [];
  const fetchSimilar = (url: string): Promise<Response> => {
    asked.push(url);
    return Promise.resolve(json(200, { data: tickets }));
  };
  await withPage({ fetch: fetchSimilar }, async ({ win, doc }) => {
    const panel = byId(doc, 'similar-panel');
    assert(!isShown(panel), 'the panel starts hidden');
    assert(panel.classList.contains('note') && panel.classList.contains('tone-info'), 'an info Note');

    type(win, field(doc, '#title'), 'ab');
    type(win, field(doc, '#title'), '登');
    await settle(win);
    assert(asked.length === 0, 'two Latin letters or one CJK character are too short to look up');

    type(win, field(doc, '#title'), '登入');
    assert(asked.length === 0, 'the lookup waits for the typing to pause');
    await win.happyDOM.waitUntilComplete();
    await waitFor(() => isShown(panel), 'the panel');
    assert(asked.join() === `/api/similar?q=${encodeURIComponent('登入')}&limit=5`, `one request, as before (saw ${asked.join()})`);
    assert(panel.textContent?.includes('類似的既有回報') === true, 'headed 類似的既有回報');
    assert(byId(doc, 'similar-count').textContent === '(2)', 'with the count');
    const links = all(doc, '#similar-list a');
    assert(links.length === 2, `two links (saw ${links.length})`);
    assert(links[0].textContent === '登入失敗' && links[1].textContent === '版面 跑掉&', 'each named by its title');
    assert(links[1].getAttribute('href') === `/qa?q=${encodeURIComponent('版面 跑掉&')}`, 'to the Q&A search for that title');
    assert(links.every((link) => link.getAttribute('target') === '_blank' && link.getAttribute('rel') === 'noopener'), 'which open beside the form, as before');
    assert(
      all(doc, '#similar-list .pill').map((pill) => pill.textContent).join() === '已回覆,已關閉',
      'and shows each one’s state',
    );

    buttonLabelled(panel, '隱藏').click();
    assert(!isShown(panel), '隱藏 hides the panel');
    assert(doc.activeElement === field(doc, '#title'), 'and returns to the title');

    type(win, field(doc, '#title'), '登入失敗了');
    await win.happyDOM.waitUntilComplete();
    await waitFor(() => isShown(panel), 'the panel again');
    assert(asked.length === 2, 'typing again asks again, and brings the panel back');

    type(win, field(doc, '#title'), '');
    assert(!isShown(panel), 'clearing the title hides it');
  });
  console.log('a pause in the title asks /api/similar and lists the answers in a Note that 隱藏 closes');
}

async function testSimilarRowsAreText(): Promise<void> {
  const hostile = '<img src=x onerror=alert(1)>';
  const tickets = [
    { id: 'crys-aaaaaaaa', type: 'bug', title: hostile, status: 'replied' },
    { id: 'crys-bbbbbbbb', type: 'ui', title: '<b>還在處理</b>', status: 'pending' },
    { id: 'crys-cccccccc', type: 'other', title: 'odd one', status: 'nonsense' },
    { id: 'crys-dddddddd', type: 'other', title: 'odd two', status: 'constructor' },
  ];
  await withPage({ fetch: () => Promise.resolve(json(200, { data: tickets })) }, async ({ win, doc }) => {
    type(win, field(doc, '#title'), 'anything');
    await win.happyDOM.waitUntilComplete();
    await waitFor(() => isShown(byId(doc, 'similar-panel')), 'the panel');

    const rows = all(doc, '#similar-list li');
    assert(rows.length === 4, 'four rows');
    assert(doc.querySelector('#similar-panel img, #similar-panel b') === null, 'no element comes out of a title');
    const link = must(rows[0].querySelector('a'), 'the first row’s link');
    assert(link.textContent === hostile, 'a title is shown as the text it is');
    assert(link.getAttribute('href') === `/qa?q=${encodeURIComponent(hostile)}`, 'and is encoded into the link');
    assert(rows[1].querySelector('a') === null && rows[1].textContent?.includes('<b>還在處理</b>') === true, 'a pending report is shown without a link');
    assert(rows[2].querySelector('a') === null && rows[2].querySelector('.pill')?.textContent === '處理中', 'an unknown state reads as pending');
    assert(rows[3].querySelector('a') === null && rows[3].querySelector('.pill')?.textContent === '處理中', 'so does a state named like an object method');
  });
  console.log('similar titles reach the page as text, and only answered reports link to Q&A');
}

// --- What the page keeps ---------------------------------------------------------------------------------

async function testDraftSkipsContact(): Promise<void> {
  let saved = null as string | null; // assigned inside the first page's run
  await withPage({}, async ({ win, doc }) => {
    type(win, field(doc, '#title'), '草稿標題');
    replyButton(doc, 'private').click();
    assert(storedDraft(win)?.fields['public-toggle'] === '', 'choosing 私下回覆 saves at once: it fires no event of its own');
    type(win, field(doc, '#contact'), 'me@example.com');
    await win.happyDOM.waitUntilComplete();
    const draft = must(storedDraft(win), 'the draft');
    deepStrictEqual(draft.fields, { type: 'bug', title: '草稿標題', body: '', nickname: '', 'public-toggle': '' });
    assert(win.localStorage.getItem(KEY)?.includes('me@example.com') === false, 'the contact is nowhere in it');
    saved = win.localStorage.getItem(KEY);
  });

  await withPage({ storage: { [KEY]: must(saved, 'the saved draft') } }, ({ doc }) => {
    assert(field(doc, '#title').value === '草稿標題', 'the title is back');
    assert(isPressed(replyButton(doc, 'private')) && !isPressed(replyButton(doc, 'public')), '私下回覆 is pressed again');
    assert(isShown(byId(doc, 'contact-wrapper')), '聯絡方式 is shown');
    assert(field(doc, '#contact').value === '', 'and empty, since it was never saved');
    assert(field(doc, '#contact').hasAttribute('required'), 'and required');
  });
  console.log('the draft holds every field but 聯絡方式, and brings back the reply choice with it');
}

async function testRestoredDraftIsSyncedAndCleared(): Promise<void> {
  const draft = {
    v: 1,
    savedAt: 1766400000000,
    fields: { type: 'ui', title: '版面跑掉', body: '手機上看不到按鈕', nickname: '小明', 'public-toggle': '' },
    extra: null,
  };
  await withPage({ storage: { [KEY]: JSON.stringify(draft) } }, ({ win, doc }) => {
    assert(tile(doc, 'ui').checked && !tile(doc, 'bug').checked, 'the type tile is the saved one');
    assert(field(doc, '#body').value === '手機上看不到按鈕' && field(doc, '#nickname').value === '小明', 'the text fields are back');
    assert(isPressed(replyButton(doc, 'private')) && isShown(byId(doc, 'contact-wrapper')), 'the reply switch follows the checkbox');

    const card = must(doc.querySelector('form#crystal-form > .main > section.card') as El | null, 'the main card');
    const note = must(card.firstElementChild as El | null, 'the first child of the main card');
    assert(note.classList.contains('note') && note.classList.contains('tone-info'), 'the main card opens with the restore Note');
    assert(note.textContent?.includes('已還原你上次沒送出的內容') === true, 'which says what came back');

    buttonLabelled(note, '清除草稿').click();
    assert(tile(doc, 'bug').checked && field(doc, '#title').value === '' && field(doc, '#body').value === '', 'the form is back to empty, on Bug');
    assert(isPressed(replyButton(doc, 'public')) && !isShown(byId(doc, 'contact-wrapper')), 'the reply switch is back on 公開在 Q&A');
    assert(!field(doc, '#contact').hasAttribute('required'), 'with 聯絡方式 no longer required');
    assert(!note.isConnected, 'the restore Note is gone');
    assert(win.localStorage.getItem(KEY) === null, 'and nothing is stored');
  });
  console.log('a restored draft refills the tiles and the reply switch; 清除草稿 puts all of it back');
}

async function testFieldTextOnAPhone(): Promise<void> {
  await withPage({}, ({ win, doc }) => checkFieldText(win, doc));
}

const TESTS: Array<() => Promise<void>> = [
  testPayloadIsUnchanged,
  testSuccessShowsTheConfirmation,
  testTurnstileThrowingKeepsTheConfirmation,
  testCopyFailureSelectsTheId,
  testRefusalShowsANote,
  testNetworkErrorShowsANote,
  testServerErrorWithoutJsonShowsANote,
  testBothSubmitButtonsWaitForTheAnswer,
  testHeldEnterIsOnePress,
  testRequiredFieldsAreReportedInPage,
  testLengthLimitsAreChecked,
  testTurnstileIsRequired,
  testPrivateNeedsContact,
  testReplySwitchRevealsContact,
  testSimilarTickets,
  testSimilarRowsAreText,
  testDraftSkipsContact,
  testRestoredDraftIsSyncedAndCleared,
  testFieldTextOnAPhone,
];

runTests('form-page.dom.test', TESTS);
