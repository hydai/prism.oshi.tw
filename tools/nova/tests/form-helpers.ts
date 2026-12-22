/**
 * What the DOM tests of Nova's two forms, `/` and `/vod`, both do to their page and read from it and from what the
 * browser keeps. Nothing here knows which of the two it is: what differs, such as the key of a form's draft, is
 * passed in. dom-helpers.ts, which this stands on, is a copy of Crystal's file and holds what that one does too.
 */
import { assert, buttonLabelled, byId, isBusy, must, submitButtons, type Doc, type El } from './dom-helpers';
import type { PageWindow } from './page-dom';

/** A form control as the tests use it. */
export type Field = El & { value: string };

/** Sets a control's value, then fires the bubbling event a browser would. */
export function type(win: PageWindow, target: Field, text: string, event = 'input'): void {
  target.value = text;
  target.dispatchEvent(new win.Event(event, { bubbles: true }));
}

export const leave = (win: PageWindow, target: El): boolean => target.dispatchEvent(new win.Event('blur'));

/** What Turnstile's widget does once the visitor has passed it: it adds the token to the form. */
export function passTurnstile(doc: Doc, token = 'tok'): void {
  const input = doc.createElement('input');
  input.setAttribute('type', 'hidden');
  input.setAttribute('name', 'cf-turnstile-response');
  input.setAttribute('value', token);
  must(doc.querySelector('.cf-turnstile'), '.cf-turnstile').appendChild(input);
}

/** A value the page built, copied into the test's own realm (happy-dom runs scripts in another one). */
export const plain = (value: unknown): unknown => structuredClone(value);

export const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Polls (on the test's own clock) until `condition` holds; the page's promise chains need a few turns. */
export async function waitFor(condition: () => boolean, what: string): Promise<void> {
  for (let turn = 0; turn < 250; turn += 1) {
    if (condition()) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 2));
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** Time for whatever the page has started to finish, for a test of what does not happen. */
export const aMoment = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 25));

/** An answer that comes when the test gives it. */
export function heldAnswer(): { answer: Promise<Response>; give(response: Response): void } {
  let give: (response: Response) => void = () => undefined;
  const answer = new Promise<Response>((resolve) => {
    give = resolve;
  });
  return { answer, give: (response) => give(response) };
}

/** What a page's `fetch` is answered with, at once or later. */
export type Answer = Response | Promise<Response>;

export const submitButton = (doc: Doc): El => byId(doc, 'submit-btn');

/** Presses the submit button, waits for the request and for the button to come back, and gives the body. */
export async function submitOnce(nova: { submits: Array<{ body: Record<string, unknown> }> }, doc: Doc): Promise<Record<string, unknown>> {
  const before = nova.submits.length;
  submitButton(doc).click();
  await waitFor(() => nova.submits.length === before + 1, 'the submission');
  await waitFor(() => !isBusy(submitButton(doc)), 'the answer');
  return nova.submits[before].body;
}

export const isShown = (element: El): boolean => element.closest('[hidden]') === null;
export const textOf = (doc: Doc, id: string): string => byId(doc, id).textContent ?? '';
export const labels = (doc: Doc): string => submitButtons(doc).map((button) => button.textContent).join();

/** A line of 送出前檢查, as its state and its text. */
export const line = (doc: Doc, name: string): string => {
  const item = must(doc.querySelector(`#precheck > li[data-check="${name}"]`), `the line ${name}`);
  return `${item.getAttribute('data-state')} ${item.textContent}`;
};

/** Records, by id, each element the page scrolls into view from now on (happy-dom has no layout to scroll). */
export function recordScrolls(win: PageWindow): string[] {
  const scrolled: string[] = [];
  win.Element.prototype.scrollIntoView = function (this: El): void {
    scrolled.push(this.id);
  };
  return scrolled;
}

/** The open question, or null. */
export const question = (doc: Doc): El | null => doc.querySelector('.confirm-pop') as El | null;
/** Waits for the question `text`, then answers it. */
export async function answerQuestion(doc: Doc, text: string, answer: '取代' | '取消'): Promise<void> {
  await waitFor(() => question(doc) !== null, `the question ${text}`);
  const pop = must(question(doc), 'the question');
  assert(pop.querySelector('p')?.textContent === text, `it asks ${text} (saw ${pop.querySelector('p')?.textContent})`);
  buttonLabelled(pop, answer).click();
  await waitFor(() => question(doc) === null, 'the question to close');
}

// --- What both forms say -----------------------------------------------------------------------------

export const FAILED = '提交失敗，請稍後再試';
export const OFFLINE = '網路錯誤，請檢查連線後再試';
export const REFILL = '要用上次送出的內容取代目前的草稿嗎？';
export const UNKNOWN = '這個瀏覽器沒有這筆提交的內容，請重新填寫。';

// --- What the browser keeps --------------------------------------------------------------------------

/** The key of the list of submissions, which both forms add to. */
export const MINE = 'nova:mine';

export interface StoredDraft {
  fields: Record<string, string>;
  extra: unknown;
}

const stored = <T>(win: PageWindow, key: string): T | null => {
  const raw: string | null = win.localStorage.getItem(key);
  return raw === null ? null : (JSON.parse(raw) as T);
};
export const mineOf = (win: PageWindow): Array<Record<string, unknown>> => stored<Array<Record<string, unknown>>>(win, MINE) ?? [];

/** A draft of a form, as an earlier visit stored it. */
export const draftWith = (fields: Record<string, string>, extra: unknown = null): string => JSON.stringify({ v: 1, savedAt: 1766400000000, fields, extra });
export const mineWith = (...entries: unknown[]): string => JSON.stringify(entries);

/** What reads the draft of the form that stores it under `key`. */
export function draftStorage(key: string) {
  const draftOf = (win: PageWindow): StoredDraft | null => stored<StoredDraft>(win, key);

  /** Goes away from the page, and gives what `localStorage` holds then, to open the next page with. */
  function goAway(win: PageWindow): Record<string, string> {
    win.dispatchEvent(new win.Event('pagehide'));
    const kept: Record<string, string> = {};
    for (const name of [key, MINE]) {
      const value: string | null = win.localStorage.getItem(name);
      if (value !== null) kept[name] = value;
    }
    return kept;
  }

  return { draftOf, goAway };
}

/** Sends the form, with Turnstile passed, waits for the receipt, and gives its title and what was stored. */
export async function sendAndRead(win: PageWindow, doc: Doc): Promise<{ title: string; mine: Array<Record<string, unknown>> }> {
  if (doc.querySelector('[name="cf-turnstile-response"]') === null) passTurnstile(doc);
  submitButton(doc).click();
  await waitFor(() => doc.querySelector('.receipt') !== null, 'the receipt');
  return { title: String(doc.querySelector('.receipt h2')?.textContent), mine: mineOf(win) };
}
