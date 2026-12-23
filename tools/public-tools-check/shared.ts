/**
 * What the scenarios of tools/public-tools-check.ts share: a page of its own for each stretch of a scenario,
 * the reading of a page's CSP and of Turnstile, and the small checks.
 */
import type { Browser, Dialog, Page } from 'playwright';

export interface Env {
  browser: Browser;
  nova: string;
  crystal: string;
}

/** What the browser-side callbacks leave on `window` for the scenarios to read back. */
export type GateWindow = Window & {
  __cspViolations?: Array<{ directive: string; blocked: string; sample: string }>;
  __darkSeen?: { atBody?: boolean; atDomContentLoaded?: boolean };
  __sameDocument?: boolean;
};

export const DESKTOP = { width: 1280, height: 800 };
export const PHONE = { width: 390, height: 844 };
const TURNSTILE_WAIT_MS = 15_000;
export const RESTORED_NOTE = /^已還原你上次沒送出的內容（\d{1,2}\/\d{1,2} \d\d:\d\d 存在這個瀏覽器，不會上傳）清除草稿$/;
export const TURNSTILE_NEEDED = `Turnstile did not complete within ${TURNSTILE_WAIT_MS / 1000}s (it needs network access to challenges.cloudflare.com)`;

export function must(condition: boolean, reason: string): asserts condition {
  if (!condition) throw new Error(reason);
}

/** A console message can run to a paragraph; the front of it says what it is. */
export function clip(text: string, max = 240): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** A fresh context and page for one stretch of a scenario, closed afterwards. */
export async function withPage<T>(
  env: Env,
  options: { viewport?: { width: number; height: number }; colorScheme?: 'light' | 'dark' },
  run: (page: Page) => Promise<T>,
): Promise<T> {
  const context = await env.browser.newContext({
    viewport: options.viewport ?? DESKTOP,
    colorScheme: options.colorScheme ?? 'light',
  });
  context.setDefaultTimeout(10_000);
  try {
    return await run(await context.newPage());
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
 * One page, read the way csp-browser-check reads it: the response header's nonce matches every
 * `<script>`/`<style>` of the top document (read through the `.nonce` property, never `getAttribute`, which the
 * browser blanks once the tag is attached), and no `securitypolicyviolation` event or console error occurs
 * for the page's whole life up to the read at the end.
 *
 * `checkPage` in tools/csp-browser-check.ts holds the other copy of this CSP reading: keep the two in step.
 */
export async function cspProblems(page: Page, url: string): Promise<string[]> {
  const problems: string[] = [];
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

  const violations = await page.evaluate(() => (window as GateWindow).__cspViolations ?? []);
  for (const v of violations) problems.push(`CSP violation: "${v.directive}" blocked "${v.blocked}" (sample: ${v.sample || '(none)'})`);
  for (const e of consoleErrors) problems.push(`console error: ${e}`);
  return problems;
}
