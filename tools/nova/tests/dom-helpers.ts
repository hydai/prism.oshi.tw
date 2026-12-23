/**
 * What every `*.dom.test.ts` shares, so that a new DOM test imports it instead of copying it: the
 * assertion, element lookups, event dispatch, a form's submit buttons, a new size for the window, timer
 * and text-write recorders, the page runner (`pageRunner`) and the test runner (`runTests`). The
 * happy-dom page loader itself is ./page-dom.
 *
 * tools/crystal/tests/dom-helpers.ts is a copy of this file: keep the two in step.
 */
import type { Document, HTMLElement } from 'happy-dom';
import { loadPage, type LoadedPage, type LoadPageOptions, type PageWindow } from './page-dom';

declare const process: { exitCode?: number };

/** An element of the page under test. */
export type El = HTMLElement;

/** The document of the page under test. */
export type Doc = Document;

export function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

/**
 * Makes the runner for one page: `withPage(options, run)` loads `html` at `url` with `options`, runs
 * `run` on it, closes the window after it, and fails if the page raised an error meanwhile.
 */
export function pageRunner(
  html: string,
  url: string,
): (options: Partial<LoadPageOptions>, run: (page: LoadedPage) => void | Promise<void>) => Promise<void> {
  return async function withPage(options, run) {
    const page = await loadPage(html, { url, ...options });
    try {
      await run(page);
      assert(page.errors.length === 0, `the page raised errors: ${page.errors.join('; ')}`);
    } finally {
      await page.win.happyDOM.close();
    }
  };
}

export function must<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) {
    throw new Error(`${what} is missing`);
  }
  return value;
}

export const byId = (doc: Doc, id: string): El => must(doc.getElementById(id) as El | null, `#${id}`);
export const all = (doc: Doc, selector: string): El[] => Array.from(doc.querySelectorAll(selector)) as El[];

/** The button inside `scope` whose text is exactly `text`. */
export function buttonLabelled(scope: El, text: string): El {
  return must(
    (Array.from(scope.querySelectorAll('button')) as El[]).find((button) => button.textContent === text),
    `the button ${text}`,
  );
}

/**
 * A key press on `target`: a bubbling, cancelable keydown, or with `repeat` one of those that follow while the
 * key is held down. Returns whether nothing cancelled it.
 */
export function press(win: PageWindow, target: El, key: string, repeat = false): boolean {
  return target.dispatchEvent(new win.KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true }));
}

/** One pointer event on `target`; returns whether nothing cancelled it. */
export function pointer(win: PageWindow, target: El, type: 'pointerdown' | 'pointerup'): boolean {
  return target.dispatchEvent(new win.PointerEvent(type, { bubbles: true, cancelable: true }));
}

/** A click on `target` that, unlike `.click()`, says whether anything cancelled it. */
export function clickOn(win: PageWindow, target: El): boolean {
  return target.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
}

export const submitButtons = (doc: Doc): El[] => all(doc, 'button[type="submit"]');

/** Whether a button waits for an answer, as `setBusy` marks it. */
export const isBusy = (button: El): boolean => button.getAttribute('aria-disabled') === 'true';

/** Presses a submit button, the page's own or (1) the phone bar's, as the keyboard does: with focus on it. */
export function pressSubmit(doc: Doc, at = 0): El {
  const button = submitButtons(doc)[at];
  button.focus();
  button.click();
  return button;
}

/** Tries to send `form` once more: a press on each of its submit buttons, then a submit, as Enter in a field brings. */
export function submitAgain(win: PageWindow, form: El): void {
  for (const button of Array.from(form.querySelectorAll('button[type="submit"]')) as El[]) button.click();
  const isLeftToTheBrowser = form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  assert(!isLeftToTheBrowser, 'the browser does not send the form itself');
}

/**
 * Gives the window a size. happy-dom keeps the styles it has computed until the document changes, and a change of
 * size is none to it: so the document is changed, and put back.
 */
export function resize(win: PageWindow, doc: Doc, width: number, height: number): void {
  win.happyDOM.setViewport({ width, height });
  const style = doc.createElement('style');
  doc.head.appendChild(style);
  style.remove();
}

/**
 * Fails unless the text of every field is 16 px or more on a phone, upright or on its side: an iPhone zooms in on
 * the page when a field with smaller text is tapped. A larger window keeps the smaller text of the design.
 */
export function checkFieldText(win: PageWindow, doc: Doc): void {
  const fields = all(doc, 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), select, textarea');
  const small = (width: number, height: number): string[] => {
    resize(win, doc, width, height);
    return fields
      .filter((field) => parseFloat(win.getComputedStyle(field).fontSize) < 16)
      .map((field) => field.id || field.getAttribute('name') || field.tagName);
  };
  for (const [width, height] of [[390, 844], [639, 844], [844, 390], [1280, 499]]) {
    const names = small(width, height);
    assert(names.length === 0, `text under 16 px at ${width}x${height}: ${names.join(', ')}`);
  }
  for (const [width, height] of [[640, 500], [1280, 800]]) {
    assert(fields.length > 0 && small(width, height).length === fields.length, `the design's own sizes at ${width}x${height}`);
  }
}

/** Records every value assigned to `element.textContent` from now on, without changing what it does. */
export function recordTextWrites(element: El): string[] {
  let proto: object | null = Object.getPrototypeOf(element);
  let accessor: PropertyDescriptor | undefined;
  while (proto !== null && accessor === undefined) {
    accessor = Object.getOwnPropertyDescriptor(proto, 'textContent');
    proto = Object.getPrototypeOf(proto);
  }
  const original = must(accessor, 'the textContent accessor');
  const writes: string[] = [];
  Object.defineProperty(element, 'textContent', {
    configurable: true,
    get(this: unknown) {
      return original.get?.call(this);
    },
    set(this: unknown, value: string) {
      writes.push(String(value));
      original.set?.call(this, value);
    },
  });
  return writes;
}

/** Replaces the page's `setTimeout` with one that only records, so a test can run a timer by hand. */
export function recordTimers(win: PageWindow): Array<{ run: () => void; delay: number }> {
  const timers: Array<{ run: () => void; delay: number }> = [];
  Object.defineProperty(win, 'setTimeout', {
    value: (run: () => void, delay: number): number => {
      timers.push({ run, delay });
      return timers.length;
    },
    configurable: true,
    writable: true,
  });
  return timers;
}

/** A test that never settles (a promise nobody resolves) must fail, not let the process exit quietly. */
function settleWithin(test: () => Promise<void>, ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${test.name} did not finish within ${ms} ms`)), ms);
    test().then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * Runs the tests one after another, each with 5 s to settle, and reports under `name`. A failure is
 * printed and sets the exit code; the rest still run.
 */
export async function runTests(name: string, tests: Array<() => Promise<void>>): Promise<void> {
  try {
    let failed = 0;
    for (const test of tests) {
      try {
        await settleWithin(test, 5000);
      } catch (error) {
        failed += 1;
        console.error(`✗ ${test.name}`);
        console.error(error);
      }
    }
    if (failed > 0) {
      console.error(`${name}: ${failed} of ${tests.length} failed`);
      process.exitCode = 1;
    } else {
      console.log(`${name}: all passed`);
    }
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
