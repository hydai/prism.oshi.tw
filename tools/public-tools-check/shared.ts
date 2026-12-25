/**
 * What the scenarios of tools/public-tools-check.ts share: a page of its own for each stretch of a scenario,
 * the reading of a page's CSP, theme and Turnstile, routes that stand in for a server, and the small checks.
 */
import type { Browser, Dialog, Page, Route } from 'playwright';

export interface Env {
  browser: Browser;
  nova: string;
  crystal: string;
  /** Where Aurora is served, when it was given: its scenarios run only then. */
  aurora?: string;
}

export interface Scenario {
  name: string;
  run: (env: Env) => Promise<void>;
}

/** What the browser-side callbacks leave on `window` for the scenarios to read back. */
export type GateWindow = Window & {
  __cspViolations?: Array<{ directive: string; blocked: string; sample: string }>;
  __darkSeen?: { atBody?: boolean; atDomContentLoaded?: boolean };
  __sameDocument?: boolean;
};

export const DESKTOP = { width: 1280, height: 800 };
export const PHONE = { width: 390, height: 844 };
export const PHONE_ON_ITS_SIDE = { width: 844, height: 390 };
const TURNSTILE_WAIT_MS = 15_000;
export const RESTORED_NOTE = /^已還原你上次沒送出的內容（\d{1,2}\/\d{1,2} \d\d:\d\d 存在這個瀏覽器，不會上傳）清除草稿$/;
export const TURNSTILE_NEEDED = `Turnstile did not complete within ${TURNSTILE_WAIT_MS / 1000}s (it needs network access to challenges.cloudflare.com)`;

export function must(condition: boolean, reason: string): asserts condition {
  if (!condition) throw new Error(reason);
}

/** A check of a value, compared as JSON, whose failure says both. */
export function same<T>(actual: T, expected: T, what: string): void {
  const got = JSON.stringify(actual);
  const want = JSON.stringify(expected);
  must(got === want, `${what}: ${got}, expected ${want}`);
}

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits until `check` holds, and fails saying `what` did not come. */
export async function until(check: () => boolean | Promise<boolean>, what: string, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    must(Date.now() < deadline, `no ${what} within ${timeoutMs / 1000}s`);
    await sleep(25);
  }
}

/** Reads until the value is `expected`, compared as JSON, and fails with the value read last. */
export async function eventually<T>(read: () => Promise<T>, expected: T, what: string, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let actual = await read();
  while (JSON.stringify(actual) !== JSON.stringify(expected) && Date.now() < deadline) {
    await sleep(25);
    actual = await read();
  }
  same(actual, expected, what);
}

/** A console message can run to a paragraph; the front of it says what it is. */
export function clip(text: string, max = 240): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** An answer that a route holds back until the scenario releases it. */
export function held(): { released: Promise<void>; release: () => void } {
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { released, release };
}

/** Matches one path of one origin, whatever its query. */
export function at(origin: string, path: string): (url: URL) => boolean {
  return (url) => url.origin === origin && url.pathname === path;
}

export function fulfillJson(route: Route, status: number, body: unknown): Promise<void> {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

/** The reason for a failure that a missing fixture row would explain: how to load them. */
export function seedMissing(what: string): string {
  const load = 'cd tools/nova && node ../shared/wrangler.mts d1 execute oshi-prism-nova --local --file=../public-tools-check.seed.sql';
  return `${what}: load the fixture rows with \`${load}\` (/status answers from a copy up to a minute old)`;
}

/** Chooses a VTuber in /vod's picker, as a visitor does. The fixture rows carry the gate's two VTubers. */
export async function pickStreamer(page: Page, slug: string): Promise<void> {
  must((await page.locator(`#picker-opt-${slug}`).count()) === 1, seedMissing(`the picker has no VTuber ${slug}`));
  await page.click('#picker-button');
  await page.click(`#picker-opt-${slug}`);
}

/**
 * A fresh context and page for one stretch of a scenario, closed afterwards. A request other than GET or HEAD to
 * either tool that no route of the scenario answers is aborted here, and the scenario fails and names it: that
 * catches a route that a scenario forgot. It does not see a request sent as the page goes away (from `pagehide`,
 * or just before the context closes), which can reach the worker: what keeps such a one from writing is the
 * Turnstile secret that the header of ../public-tools-check.ts gives the workers, which refuses every token.
 */
export async function withPage<T>(
  env: Env,
  options: { viewport?: { width: number; height: number }; colorScheme?: 'light' | 'dark'; touch?: boolean },
  run: (page: Page) => Promise<T>,
): Promise<T> {
  const context = await env.browser.newContext({
    viewport: options.viewport ?? DESKTOP,
    colorScheme: options.colorScheme ?? 'light',
    hasTouch: options.touch ?? false,
    isMobile: options.touch ?? false,
  });
  context.setDefaultTimeout(10_000);
  const unanswered: string[] = [];
  const notAnswered = (): string => `sent with no route to answer it, and aborted: ${unanswered.join(', ')}`;
  try {
    await context.route(
      (url) => url.origin === env.nova || url.origin === env.crystal,
      (route) => {
        const request = route.request();
        if (request.method() === 'GET' || request.method() === 'HEAD') return route.fallback();
        unanswered.push(`${request.method()} ${new URL(request.url()).pathname}`);
        return route.abort();
      },
    );
    const result = await run(await context.newPage()).catch((err: unknown) => {
      if (unanswered.length === 0) throw err;
      throw new Error(`${notAnswered()}; then: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    });
    must(unanswered.length === 0, notAnswered());
    return result;
  } finally {
    await context.close();
  }
}

export async function open(page: Page, url: string): Promise<void> {
  await page.goto(url, { waitUntil: 'load' });
}

/** Whether Turnstile's hidden response input became non-empty (a plain top-document element). */
export async function turnstileCompleted(page: Page): Promise<boolean> {
  return page
    .waitForFunction(
      () => {
        const input = document.querySelector('input[name="cf-turnstile-response"]');
        return input instanceof HTMLInputElement && input.value !== '';
      },
      null,
      { timeout: TURNSTILE_WAIT_MS },
    )
    .then(
      () => true,
      () => false,
    );
}

/** The browser's own favicon request, which logs a console error when it 404s: not the page's doing. */
function isFaviconRequest(url: string): boolean {
  try {
    return new URL(url).pathname === '/favicon.ico';
  } catch {
    return false;
  }
}

/** The text of every Note a draft restore leaves (`.note.tone-info` in the status role). */
export function restoredNotes(page: Page): Promise<string[]> {
  return page.locator('.note.tone-info[role="status"]').allTextContents();
}

/** Wait for the 400 ms save: the draft under `key` is in localStorage, and holds `containing` when that is given. */
export async function waitForDraft(page: Page, key: string, containing = ''): Promise<void> {
  await page
    .waitForFunction(
      ([name, text]) => {
        const raw = localStorage.getItem(name);
        return raw !== null && raw.includes(text);
      },
      [key, containing],
      { timeout: 5000 },
    )
    .catch(() => {
      throw new Error(`no draft${containing ? ` holding "${containing}"` : ''} reached localStorage within 5s`);
    });
}

/** Click a link of the top bar's nav, the way a visitor leaves the page, and wait for the next page. */
export async function clickNav(page: Page, label: string, path: string): Promise<void> {
  await Promise.all([
    page.waitForURL((url) => url.pathname === path),
    page.locator('.nav a', { hasText: label }).click(),
  ]).catch(() => {
    throw new Error(`a click on the nav's ${label} did not reach ${path} in this tab (it is at ${page.url()})`);
  });
}

export function nextDialog(page: Page, ms: number): Promise<Dialog | null> {
  return new Promise((resolve) => {
    let timer: NodeJS.Timeout | undefined;
    const onDialog = (dialog: Dialog): void => {
      clearTimeout(timer);
      resolve(dialog);
    };
    timer = setTimeout(() => {
      page.off('dialog', onDialog);
      resolve(null);
    }, ms);
    page.once('dialog', onDialog);
  });
}

/**
 * Every field with text in what `within` names: the size of the text and of its placeholder, and how tall a field of one
 * line is (0 for a textarea).
 */
const readFields = (page: Page, within: string) =>
  page.locator(within).evaluate((root) =>
    [...root.querySelectorAll<HTMLInputElement>('input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea')].map(
      (field) => ({
        name: field.getAttribute('aria-label') || field.labels?.[0]?.textContent?.trim() || field.id || field.getAttribute('name') || field.tagName,
        text: parseFloat(getComputedStyle(field).fontSize),
        placeholder: field.hasAttribute('placeholder') ? getComputedStyle(field, '::placeholder').fontSize : null,
        height: field.tagName === 'TEXTAREA' ? 0 : field.offsetHeight,
      }),
    ),
  );

/** Sets the viewport, and waits for a frame at that size: a page that renders by width has done so then. */
async function resize(page: Page, viewport: { width: number; height: number }): Promise<void> {
  await page.setViewportSize(viewport);
  await rendered(page);
}

/**
 * What a phone, upright or on its side, does wrong to the fields in what `within` names, next to a desktop: an iPhone
 * zooms in on a field with text under 16 px; only that text grows, not a placeholder, nor a field of one line; and the
 * fields are the same ones. `view` names what is looked at. The page is left at the desktop's size.
 */
export async function phoneFieldProblems(page: Page, view: string, within = 'body'): Promise<string[]> {
  const problems: string[] = [];
  await resize(page, DESKTOP);
  const wide = await readFields(page, within);
  if (wide.length === 0) problems.push(`${view} has no field`);
  for (const viewport of [PHONE, PHONE_ON_ITS_SIDE]) {
    await resize(page, viewport);
    const narrow = await readFields(page, within);
    const where = `${view} at ${viewport.width}x${viewport.height}`;
    const paired = narrow.length === wide.length;
    if (!paired) problems.push(`${where} has ${narrow.length} fields, ${wide.length} on a desktop`);
    for (const [index, field] of narrow.entries()) {
      const what = `${where}: ${field.name}`;
      if (field.text < 16) problems.push(`${what} has ${field.text}px text`);
      // When the counts differ, a place may hold another field than on the desktop.
      if (!paired) continue;
      if (field.placeholder !== wide[index].placeholder) {
        problems.push(`${what} has a ${field.placeholder} placeholder, ${wide[index].placeholder} on a desktop`);
      }
      // The parts that Chrome draws in a date field take a pixel more.
      if (Math.abs(field.height - wide[index].height) > 1) {
        problems.push(`${what} is ${field.height}px tall, ${wide[index].height}px on a desktop`);
      }
    }
  }
  await resize(page, DESKTOP);
  return problems;
}

/** Whether the element that `selector` names has focus. */
export function hasFocus(page: Page, selector: string): Promise<boolean> {
  return page.evaluate((query) => document.activeElement !== null && document.activeElement === document.querySelector(query), selector);
}

/**
 * Waits out two frames, by which the page has been rendered as it stands: Chrome moves focus off a button that was just
 * disabled only then.
 */
async function rendered(page: Page): Promise<void> {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

/**
 * Sends a filled form with Enter on its submit button, to a refusal that is held back until the button has been
 * read while the request is out. The button keeps focus then, and when the Note says the refusal.
 */
export async function refuseByKeyboard(page: Page, submitUrl: string, note: string): Promise<void> {
  const answer = held();
  const message = 'Gate refusal';
  const submit = new URL(submitUrl);
  await page.route(at(submit.origin, submit.pathname), async (route) => {
    await answer.released;
    await fulfillJson(route, 400, { error: message });
  });
  const button = '#submit-btn';
  await page.focus(button);
  await Promise.all([page.waitForRequest(submitUrl), page.keyboard.press('Enter')]);
  await rendered(page);
  must(await hasFocus(page, button), 'the submit button lost focus while the request was out');
  answer.release();
  await eventually(() => page.locator(note).allTextContents(), [message], 'the Note after the refusal');
  await rendered(page);
  must(await hasFocus(page, button), 'the submit button lost focus by the time the Note was there');
}

/**
 * Records, from the next document on, every `securitypolicyviolation`, console error and page error of `page`;
 * the function it returns reads them.
 */
export async function watchProblems(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    (window as GateWindow).__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as GateWindow).__cspViolations?.push({
        directive: e.violatedDirective,
        blocked: e.blockedURI,
        sample: e.sample,
      });
    });
  });
  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !isFaviconRequest(msg.location().url)) consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(String(err)));
  return async () => {
    const violations = await page.evaluate(() => (window as GateWindow).__cspViolations ?? []);
    return [
      ...violations.map((v) => `CSP violation: "${v.directive}" blocked "${v.blocked}" (sample: ${v.sample || '(none)'})`),
      ...consoleErrors.map((e) => `console error: ${e}`),
    ];
  };
}

/**
 * Stores `stored` as the theme choice (nothing for null), and notes `html.dark` when the parser opens `<body>`,
 * before any of the page's content exists to be painted, and at DOMContentLoaded. A detector that ran later
 * than the first of these would flash the wrong theme, though `html.dark` is right by the end.
 */
export async function watchTheme(page: Page, stored: string | null): Promise<void> {
  await page.addInitScript((choice) => {
    // The page's theme only. A listener added in Turnstile's sandboxed frame is refused with a console error.
    if (window !== window.top) return;
    try {
      if (choice !== null) localStorage.setItem('theme', choice);
    } catch {
      // Storage is only the stage here: the page reads whatever it finds.
    }
    const seen: { atBody?: boolean; atDomContentLoaded?: boolean } = {};
    (window as GateWindow).__darkSeen = seen;
    new MutationObserver((records, observer) => {
      if (!document.body) return;
      seen.atBody = document.documentElement.classList.contains('dark');
      observer.disconnect();
    }).observe(document, { childList: true, subtree: true });
    document.addEventListener('DOMContentLoaded', () => {
      seen.atDomContentLoaded = document.documentElement.classList.contains('dark');
    });
  }, stored);
}

/** What `watchTheme` noted on the page as it stands. */
export function darkSeen(page: Page): Promise<GateWindow['__darkSeen']> {
  return page.evaluate(() => (window as GateWindow).__darkSeen);
}

/**
 * One page, read the way csp-browser-check reads it: the response header's nonce matches every
 * `<script>`/`<style>` of the top document (read through the `.nonce` property, never `getAttribute`, which the
 * browser blanks once the tag is attached), and no `securitypolicyviolation` event or console error occurs
 * for the page's whole life up to the read at the end.
 *
 * `checkPage` in tools/csp-browser-check.ts holds the other copy of this CSP reading: keep the two in step.
 */
export async function cspProblems(page: Page, url: string): Promise<string[]> {
  const problems: string[] = [];
  const watched = await watchProblems(page);

  const response = await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(2000);

  const cspHeader = response?.headers()['content-security-policy'] ?? '';
  const headerNonce = /'nonce-([^']+)'/.exec(cspHeader)?.[1];
  if (!headerNonce) {
    problems.push(`response carries no CSP nonce: ${cspHeader || '(missing content-security-policy header)'}`);
  } else {
    const tags = await page.evaluate(() =>
      Array.from(document.querySelectorAll('script,style')).map((el) => ({
        tag: el.tagName,
        nonce: (el as HTMLScriptElement | HTMLStyleElement).nonce,
        snippet: el.outerHTML.slice(0, 100),
      })),
    );
    for (const t of tags) {
      if (t.nonce !== headerNonce) problems.push(`${t.tag} nonce "${t.nonce}" !== header nonce "${headerNonce}": ${t.snippet}`);
    }
  }

  // A widget that has not run yet cannot have been blocked, so a page with one is read only once it completed.
  if ((await page.locator('.cf-turnstile').count()) > 0 && !(await turnstileCompleted(page))) {
    problems.push(TURNSTILE_NEEDED);
  }

  problems.push(...(await watched()));
  return problems;
}
