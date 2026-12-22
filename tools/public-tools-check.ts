/**
 * Browser gate for the public tools (Nova, Crystal) on the Prism Studio shell: what a DOM test cannot show,
 * because it needs a real browser, real navigation, a real `beforeunload` and the real Turnstile widget.
 *
 * Like `csp-browser-check.ts` this is a manual gate (`npm run check:public-tools`), not a CI job: it needs two
 * `wrangler dev` servers already running, a browser, and network access to challenges.cloudflare.com (Turnstile
 * must complete). It covers only what the workers themselves emit: `wrangler dev` has no Cloudflare edge in front
 * of it, so the scripts Cloudflare injects there are outside its view.
 *
 * It prints one `PASS name` or `FAIL name: reason` line per scenario, then a count, and exits 1 on any failure.
 *
 * Start the servers, each from its own directory, with Cloudflare's test Turnstile site key (it always passes).
 * Its secret half goes in the worker's git-ignored `.dev.vars`:
 * `TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA`. Crystal (tools/crystal):
 *
 *   npx wrangler dev --port 18788 --var TURNSTILE_SITE_KEY:1x00000000000000000000AA --var PUBLIC_NOVA_ORIGIN:http://localhost:18787 --var PUBLIC_AURORA_ORIGIN:http://localhost:5173
 *
 * Nova (tools/nova): the same on port 18787, with `--var PUBLIC_CRYSTAL_ORIGIN:http://localhost:18788` in place of
 * `PUBLIC_NOVA_ORIGIN`. The local D1 setup is the README's. Then:
 *
 *   npm run check:public-tools -- --nova http://localhost:18787 --crystal http://localhost:18788
 *
 * `--channel <name>` launches an installed browser instead of Playwright's own Chromium, which has to be
 * downloaded with `npx playwright install chromium`: `--channel chrome` uses the installed Google Chrome. Chrome
 * requests `/favicon.ico` on a first visit to an origin, and neither tool serves one, so that one 404 is not counted
 * as a console error. `--aurora <origin>` is accepted for the Aurora scenarios that arrive with Aurora's move.
 *
 * Mocks use `page.route` on the page's own origin only; no real submission is written. Every scenario opens a
 * context of its own, so no storage carries over from one to the next. The scenarios read their pages with
 * `waitUntil: 'load'`, never 'networkidle': Turnstile keeps a `blob:` request open for the life of the page.
 *
 * Functions handed to `page.evaluate`, `page.waitForFunction` and `addInitScript` run in the browser, where the
 * `__name` helper that tsx adds to named functions does not exist. They stay anonymous, with no inner `function`
 * declaration and no `const f = () => …`.
 */
import { chromium, type Browser, type Dialog, type Page } from 'playwright';

interface Options {
  nova: string;
  crystal: string;
  aurora?: string;
  channel?: string;
}

interface Env {
  browser: Browser;
  nova: string;
  crystal: string;
}

/** What the browser-side callbacks leave on `window` for the scenarios to read back. */
type GateWindow = Window & {
  __cspViolations?: Array<{ directive: string; blocked: string; sample: string }>;
  __darkSeen?: { atBody?: boolean; atDomContentLoaded?: boolean };
  __sameDocument?: boolean;
};

const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };
const TURNSTILE_WAIT_MS = 15_000;
const DRAFT_KEY = 'crystal:draft:report';
const RESTORED_NOTE = /^已還原你上次沒送出的內容（\d{1,2}\/\d{1,2} \d\d:\d\d 存在這個瀏覽器，不會上傳）清除草稿$/;
const TURNSTILE_NEEDED = `Turnstile did not complete within ${TURNSTILE_WAIT_MS / 1000}s (it needs network access to challenges.cloudflare.com)`;

function usageError(): never {
  console.error('Usage: npm run check:public-tools -- --nova <origin> --crystal <origin> [--aurora <origin>] [--channel <name>]');
  console.error('  e.g. npm run check:public-tools -- --nova http://localhost:18787 --crystal http://localhost:18788 --channel chrome');
  process.exit(2);
}

function parseArgs(argv: string[]): Options {
  const valueOf = (flag: string): string | undefined => {
    const at = argv.indexOf(flag);
    if (at === -1) return undefined;
    const value = argv[at + 1];
    if (value === undefined || value.startsWith('--')) usageError();
    return value;
  };
  const nova = valueOf('--nova');
  const crystal = valueOf('--crystal');
  if (!nova || !crystal) usageError();
  const aurora = valueOf('--aurora');
  const origin = (value: string): string => value.replace(/\/+$/, '');
  return {
    nova: origin(nova),
    crystal: origin(crystal),
    aurora: aurora === undefined ? undefined : origin(aurora),
    channel: valueOf('--channel'),
  };
}

function must(condition: boolean, reason: string): asserts condition {
  if (!condition) throw new Error(reason);
}

/** A console message can run to a paragraph; the front of it says what it is. */
function clip(text: string, max = 240): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** A fresh context and page for one stretch of a scenario, closed afterwards. */
async function withPage<T>(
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

async function open(page: Page, url: string): Promise<void> {
  await page.goto(url, { waitUntil: 'load' });
}

/** Whether Turnstile's hidden response input became non-empty (a plain top-document element). */
async function turnstileCompleted(page: Page): Promise<boolean> {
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
function restoredNotes(page: Page): Promise<string[]> {
  return page.locator('.note.tone-info[role="status"]').allTextContents();
}

/** Wait for the 400 ms save: a draft is in localStorage, and holds `containing` when that is given. */
async function waitForDraft(page: Page, containing = ''): Promise<void> {
  await page
    .waitForFunction(
      ([key, text]) => {
        const raw = localStorage.getItem(key);
        return raw !== null && raw.includes(text);
      },
      [DRAFT_KEY, containing],
      { timeout: 5000 },
    )
    .catch(() => {
      throw new Error(`no draft${containing ? ` holding "${containing}"` : ''} reached localStorage within 5s`);
    });
}

/** Click a link of the top bar's nav, the way a visitor leaves the page, and wait for the next page. */
async function clickNav(page: Page, label: string, path: string): Promise<void> {
  await Promise.all([
    page.waitForURL((url) => url.pathname === path),
    page.locator('.nav a', { hasText: label }).click(),
  ]).catch(() => {
    throw new Error(`a click on the nav's ${label} did not reach ${path} in this tab (it is at ${page.url()})`);
  });
}

/** Crystal `/` → Q&A → 回報問題: a same-tab trip to another page and back. */
async function leaveAndReturn(page: Page): Promise<void> {
  await clickNav(page, 'Q&A', '/qa');
  await clickNav(page, '回報問題', '/');
}

function nextDialog(page: Page, ms: number): Promise<Dialog | null> {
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

// --- 1. No CSP violation ----------------------------------------------------------------------------

/**
 * One page, read the way csp-browser-check reads it: the response header's nonce matches every
 * `<script>`/`<style>` of the top document (read through the `.nonce` property, never `getAttribute`, which the
 * browser blanks once the tag is attached), and no `securitypolicyviolation` event or console error occurs
 * for the page's whole life up to the read at the end.
 *
 * `checkPage` in tools/csp-browser-check.ts holds the other copy of this CSP reading: keep the two in step.
 */
async function cspProblems(page: Page, url: string): Promise<string[]> {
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

async function noCspViolation(env: Env): Promise<void> {
  const pages = [
    { name: 'Crystal /', url: `${env.crystal}/` },
    { name: 'Crystal /qa', url: `${env.crystal}/qa` },
    { name: 'Nova /', url: `${env.nova}/` },
    { name: 'Nova /vod', url: `${env.nova}/vod` },
    { name: 'Nova /status', url: `${env.nova}/status` },
  ];
  const problems: string[] = [];
  for (const { name, url } of pages) {
    for (const problem of await withPage(env, {}, (page) => cspProblems(page, url))) problems.push(`${name}: ${clip(problem)}`);
  }
  must(problems.length === 0, problems.join('; '));
}

// --- 2. Theme without a flash -----------------------------------------------------------------------

async function themeWithoutFlash(env: Env): Promise<void> {
  const cases = [
    { stored: 'light', os: 'dark', dark: false },
    { stored: 'dark', os: 'light', dark: true },
    { stored: 'system', os: 'dark', dark: true },
    { stored: null, os: 'dark', dark: true },
  ] as const;
  for (const { stored, os, dark } of cases) {
    const label = `stored ${stored ?? 'nothing'} + OS ${os}`;
    await withPage(env, { colorScheme: os }, async (page) => {
      await page.addInitScript((choice) => {
        try {
          if (choice !== null) localStorage.setItem('theme', choice);
        } catch {
          // Storage is only the stage here: the page reads whatever it finds.
        }
        const seen: { atBody?: boolean; atDomContentLoaded?: boolean } = {};
        (window as GateWindow).__darkSeen = seen;
        // The class when the parser opens <body>, before any of the page's content exists to be painted: a
        // detector that ran later than that would flash the wrong theme, though html.dark is right by the end.
        new MutationObserver((records, observer) => {
          if (!document.body) return;
          seen.atBody = document.documentElement.classList.contains('dark');
          observer.disconnect();
        }).observe(document, { childList: true, subtree: true });
        document.addEventListener('DOMContentLoaded', () => {
          seen.atDomContentLoaded = document.documentElement.classList.contains('dark');
        });
      }, stored);
      await open(page, `${env.crystal}/qa`);
      const seen = await page.evaluate(() => (window as GateWindow).__darkSeen);
      must(seen?.atBody === dark, `${label}: html.dark was ${seen?.atBody} when <body> opened, expected ${dark}: the page would flash`);
      must(seen?.atDomContentLoaded === dark, `${label}: html.dark was ${seen?.atDomContentLoaded} at DOMContentLoaded, expected ${dark}`);

      if (stored === 'system') {
        await page.evaluate(() => {
          (window as GateWindow).__sameDocument = true;
        });
        await page.emulateMedia({ colorScheme: 'light' });
        const followed = await page
          .waitForFunction(() => !document.documentElement.classList.contains('dark'), null, { timeout: 2000 })
          .then(
            () => true,
            () => false,
          );
        must(followed, `${label}: html.dark stayed on after the OS went light`);
        must(
          await page.evaluate(() => (window as GateWindow).__sameDocument === true),
          `${label}: the page reloaded instead of following the OS`,
        );
      }
    });
  }
}

// --- 3. Nav -----------------------------------------------------------------------------------------

async function nav(env: Env): Promise<void> {
  await withPage(env, {}, async (page) => {
    await open(page, `${env.crystal}/`);
    const links = await page.evaluate(() =>
      Array.from(document.querySelectorAll('nav[aria-label="工具"] a')).map((a) => ({
        label: a.textContent?.trim() ?? '',
        href: a.getAttribute('href'),
        target: a.getAttribute('target'),
      })),
    );
    const withTarget = links.filter((link) => link.target !== null).map((link) => link.label);
    must(withTarget.length === 0, `nav links with a target: ${withTarget.join(', ')}`);
    const vod = links.filter((link) => link.label === '提交歌回');
    must(vod.length === 2, `expected 提交歌回 in the bar and in the 選單 sheet, found ${vod.length}`);
    for (const link of vod) must(link.href === `${env.nova}/vod`, `提交歌回 href is ${link.href}, expected ${env.nova}/vod`);

    const prism = await page.evaluate(() =>
      Array.from(document.querySelectorAll('a'))
        .filter((a) => a.textContent?.includes('前往 Prism'))
        .map((a) => ({ target: a.getAttribute('target'), rel: a.getAttribute('rel') ?? '' })),
    );
    must(prism.length === 3, `expected 前往 Prism in the bar, the 選單 sheet and the footer, found ${prism.length}`);
    for (const link of prism) {
      must(link.target === '_blank' && link.rel.split(/\s+/).includes('noopener'), `前往 Prism has target=${link.target} rel="${link.rel}"`);
    }

    must(await page.locator('.topbar .nav').isVisible(), 'the nav is not shown at 1280 px');
    await page.setViewportSize(PHONE);
    must(!(await page.locator('.topbar .nav').isVisible()), 'the nav is still shown at 390 px');
    await page.click('.menu-btn');
    must(await page.locator('#nav-sheet').isVisible(), '選單 did not open the sheet');
    must((await page.getAttribute('.menu-btn', 'aria-expanded')) === 'true', '選單 is not aria-expanded while the sheet is open');
    await page.keyboard.press('Escape');
    must(!(await page.locator('#nav-sheet').isVisible()), 'Escape did not close the sheet');
    must((await page.getAttribute('.menu-btn', 'aria-expanded')) === 'false', '選單 is still aria-expanded after Escape');
  });
}

// --- 3b. The dimmed page under the open sheet ---------------------------------------------------------

async function dimmedPageOnlyClosesTheSheet(env: Env): Promise<void> {
  await withPage(env, { viewport: PHONE }, async (page) => {
    await open(page, `${env.crystal}/`);
    // The footer's Q&A link is a same-tab link well below the sheet once the page is scrolled to its end.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const scrolled = await page.evaluate(() => window.scrollY);
    must(scrolled > 0, 'the page does not scroll, so no link of it sits under the dim');
    // A real tap, not `page.click`: Playwright would scroll the sticky button's unstuck place (the top of the
    // page) into view first, taking the footer back out of it.
    const menu = await page.locator('.menu-btn').boundingBox();
    must(menu !== null, '選單 has no box');
    await page.mouse.click(menu.x + menu.width / 2, menu.y + menu.height / 2);
    must(await page.locator('#nav-sheet').isVisible(), '選單 did not open the sheet');
    const before = page.url();
    const point = await page.evaluate(() => {
      const link = document.querySelector('footer a[href="/qa"]');
      if (!link) return null;
      const box = link.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const hit = document.elementFromPoint(x, y);
      return { x, y, exposed: hit !== null && link.contains(hit) };
    });
    must(point !== null, 'the footer has no link to /qa to click under the dim');
    must(point.exposed, `the footer's Q&A link at (${Math.round(point.x)}, ${Math.round(point.y)}) is covered, so it is no test of the dim`);
    await page.mouse.click(point.x, point.y);
    await page.waitForTimeout(500);
    must(!(await page.locator('#nav-sheet').isVisible()), 'a click on the dimmed page left the sheet open');
    must(page.url() === before, `a click on the dimmed page followed the link under it: ${before} → ${page.url()}`);
    // Handing focus back to the sticky 選單 must not scroll the page: it would slide the link out from under the
    // press (so a broken cancel above could go unseen) and throw a reader back up the page.
    const after = await page.evaluate(() => window.scrollY);
    must(Math.abs(after - scrolled) <= 1, `closing the sheet moved the page from ${scrolled}px to ${after}px`);
  });
}

// --- 3c. The Q&A toolbar clears the top bar -------------------------------------------------------------

async function toolbarClearsTopBar(env: Env): Promise<void> {
  for (const viewport of [DESKTOP, PHONE]) {
    await withPage(env, { viewport }, async (page) => {
      await open(page, `${env.crystal}/qa`);
      // The local Q&A may hold nothing to scroll: a spacer gives the sticky toolbar its distance.
      await page.evaluate(() => {
        const spacer = document.createElement('div');
        spacer.style.height = '3000px';
        document.getElementById('main')?.appendChild(spacer);
        window.scrollTo(0, 600);
      });
      const edges = await page.evaluate(() => ({
        barBottom: document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? NaN,
        toolbarTop: document.querySelector('.toolbar')?.getBoundingClientRect().top ?? NaN,
        scrolled: window.scrollY,
      }));
      const where = `${viewport.width}x${viewport.height}`;
      must(edges.scrolled > 0, `${where}: the page did not scroll`);
      must(
        edges.toolbarTop >= edges.barBottom,
        `${where}: the toolbar's top (${edges.toolbarTop}px) is above the top bar's bottom (${edges.barBottom}px)`,
      );
    });
  }
}

// --- 4. Draft round trip ----------------------------------------------------------------------------

async function draftRoundTrip(env: Env): Promise<void> {
  await withPage(env, {}, async (page) => {
    await open(page, `${env.crystal}/`);
    // The contact field shows only for a private reply.
    await page.click('button[data-reply="private"]');
    await page.fill('#title', 'Gate draft title');
    await page.fill('#body', 'Gate draft body');
    await page.fill('#contact', 'gate-contact');
    await waitForDraft(page, 'Gate draft body');
    await leaveAndReturn(page);

    const fields = await page.evaluate(() => ({
      title: (document.getElementById('title') as HTMLInputElement).value,
      body: (document.getElementById('body') as HTMLTextAreaElement).value,
      contact: (document.getElementById('contact') as HTMLInputElement).value,
    }));
    must(fields.title === 'Gate draft title', `the title came back as "${fields.title}"`);
    must(fields.body === 'Gate draft body', `the body came back as "${fields.body}"`);
    must(fields.contact === '', `the contact came back as "${fields.contact}", it is never kept`);
    const notes = await restoredNotes(page);
    must(notes.length === 1, `expected one restored Note, found ${notes.length}`);
    must(RESTORED_NOTE.test(notes[0]), `the restored Note reads "${notes[0]}"`);
  });
}

// --- 4b. A nav click right after the last keystroke -----------------------------------------------------

async function lastEditSurvivesInstantNavClick(env: Env): Promise<void> {
  await withPage(env, {}, async (page) => {
    await open(page, `${env.crystal}/`);
    await page.fill('#title', 'first part');
    await waitForDraft(page, 'first part');
    // The edit and the click share one task, so the 400 ms save of the edit is still waiting when the page goes.
    await page.evaluate(() => {
      const title = document.getElementById('title') as HTMLInputElement;
      title.value = 'first part and the last edit';
      title.dispatchEvent(new Event('input', { bubbles: true }));
      const link = Array.from(document.querySelectorAll<HTMLAnchorElement>('.nav a')).find((a) => a.textContent?.trim() === 'Q&A');
      link?.click();
    });
    await page.waitForURL((url) => url.pathname === '/qa').catch(() => {
      throw new Error(`the nav's Q&A did not reach /qa in this tab (it is at ${page.url()})`);
    });
    await clickNav(page, '回報問題', '/');
    const title = await page.inputValue('#title');
    must(title === 'first part and the last edit', `the title came back as "${title}", not the last edit`);
  });
}

// --- 4c. A form back at its start keeps no draft -----------------------------------------------------------

async function erasedFormKeepsNoDraft(env: Env): Promise<void> {
  await withPage(env, {}, async (page) => {
    await open(page, `${env.crystal}/`);
    await page.fill('#title', 'abc');
    await waitForDraft(page, 'abc');
    await page.fill('#title', '');
    // Past the 400 ms save: the form is back to its starting state, so the draft must be gone.
    await page.waitForTimeout(800);
    await leaveAndReturn(page);
    const notes = await restoredNotes(page);
    must(notes.length === 0, `an erased form came back with a restored Note: "${notes[0]}"`);
  });
}

// --- 5. Success clears the draft ----------------------------------------------------------------------

async function successClearsDraft(env: Env): Promise<void> {
  const id = 'crys-0a1b2c3d';
  await withPage(env, {}, async (page) => {
    await page.route(
      (url) => url.origin === env.crystal && url.pathname === '/api/submit',
      (route) => route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ id }) }),
    );
    await open(page, `${env.crystal}/`);
    await page.fill('#title', 'Gate success title');
    await page.fill('#body', 'Gate success body');
    must(await turnstileCompleted(page), TURNSTILE_NEEDED);
    await page.click('#submit-btn');
    const shown = await page.locator('.confirmation-id code').textContent({ timeout: 5000 });
    must(shown === id, `the confirmation shows "${shown}", expected ${id}`);

    await page.reload({ waitUntil: 'load' });
    const notes = await restoredNotes(page);
    must(notes.length === 0, `after a sent report the reload shows a restored Note: "${notes[0]}"`);
    const fields = await page.evaluate(() => ({
      title: (document.getElementById('title') as HTMLInputElement).value,
      body: (document.getElementById('body') as HTMLTextAreaElement).value,
    }));
    must(fields.title === '' && fields.body === '', `after a sent report the reload shows "${fields.title}" / "${fields.body}"`);
  });
}

// --- 6. Leave prompt only without storage ----------------------------------------------------------------

async function leavePromptOnlyWithoutStorage(env: Env): Promise<void> {
  // Storage refuses every write: nothing can be kept, so the page asks before it goes.
  await withPage(env, {}, async (page) => {
    await page.addInitScript((origin) => {
      if (location.origin !== origin) return;
      Storage.prototype.setItem = () => {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      };
    }, env.crystal);
    await open(page, `${env.crystal}/`);
    // Chrome raises a beforeunload dialog only for a page the visitor has acted on, so this is typed, not filled.
    await page.click('#title');
    await page.keyboard.type('unsent');
    const opened = nextDialog(page, 3000);
    await page.close({ runBeforeUnload: true });
    const dialog = await opened;
    must(dialog !== null, 'storage refuses writes, yet closing the page raised no beforeunload dialog');
    must(dialog.type() === 'beforeunload', `closing the page raised a ${dialog.type()} dialog, expected beforeunload`);
    await dialog.accept();
  });

  // Storage works: the draft is kept, so there is nothing to ask about.
  await withPage(env, {}, async (page) => {
    await open(page, `${env.crystal}/`);
    await page.click('#title');
    await page.keyboard.type('unsent');
    await waitForDraft(page, 'unsent');
    const dialogs: Dialog[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog);
      void dialog.accept();
    });
    const closed = new Promise<void>((resolve) => page.once('close', () => resolve()));
    await page.close({ runBeforeUnload: true });
    await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, 1000))]);
    must(dialogs.length === 0, `storage works, yet closing the page raised a ${dialogs[0]?.type()} dialog`);
  });
}

// --- 7. Turnstile completes ------------------------------------------------------------------------------

async function turnstileCompletes(env: Env): Promise<void> {
  await withPage(env, {}, async (page) => {
    await open(page, `${env.crystal}/`);
    must(await turnstileCompleted(page), `input[name="cf-turnstile-response"] never became non-empty: ${TURNSTILE_NEEDED}`);
  });
}

// --- 7b. The widget fits the aside ----------------------------------------------------------------------

async function turnstileFitsAside(env: Env): Promise<void> {
  await withPage(env, { viewport: { width: 1000, height: 800 } }, async (page) => {
    await open(page, `${env.crystal}/`);
    must(await turnstileCompleted(page), TURNSTILE_NEEDED);
    // Turnstile mounts its iframe in a closed shadow root, so no selector finds it; the frame tree does.
    const frame = page.frames().find((f) => f.url().startsWith('https://challenges.cloudflare.com/'));
    must(frame !== undefined, 'no frame with a https://challenges.cloudflare.com/ URL in page.frames()');
    const iframe = await (await frame.frameElement()).boundingBox();
    const aside = await page.locator('aside.aside').boundingBox();
    must(iframe !== null && aside !== null, 'the Turnstile iframe or the aside has no box');
    const slack = 0.5;
    const inside =
      iframe.x >= aside.x - slack &&
      iframe.y >= aside.y - slack &&
      iframe.x + iframe.width <= aside.x + aside.width + slack &&
      iframe.y + iframe.height <= aside.y + aside.height + slack;
    const box = (b: { x: number; y: number; width: number; height: number }): string =>
      `x ${b.x}–${b.x + b.width}, y ${b.y}–${b.y + b.height}`;
    must(inside, `at 1000 px the Turnstile iframe (${box(iframe)}) is not wholly inside the aside (${box(aside)})`);
  });
}

const SCENARIOS: Array<{ name: string; run: (env: Env) => Promise<void> }> = [
  { name: '1 no CSP violation or console error', run: noCspViolation },
  { name: '2 theme without a flash', run: themeWithoutFlash },
  { name: '3 nav', run: nav },
  { name: '3b a click on the dimmed page only closes the sheet', run: dimmedPageOnlyClosesTheSheet },
  { name: '3c the Q&A toolbar clears the top bar', run: toolbarClearsTopBar },
  { name: '4 draft round trip', run: draftRoundTrip },
  { name: '4b the last edit survives an instant nav click', run: lastEditSurvivesInstantNavClick },
  { name: '4c an erased form keeps no draft', run: erasedFormKeepsNoDraft },
  { name: '5 success clears the draft', run: successClearsDraft },
  { name: '6 leave prompt only without storage', run: leavePromptOnlyWithoutStorage },
  { name: '7 Turnstile completes', run: turnstileCompletes },
  { name: '7b the Turnstile iframe lies inside the aside', run: turnstileFitsAside },
];

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  if (options.aurora !== undefined) console.log('note: --aurora is accepted, but no scenario uses it yet');

  const browser = await chromium.launch(options.channel ? { channel: options.channel } : {});
  const env: Env = { browser, nova: options.nova, crystal: options.crystal };
  let passed = 0;
  let failed = 0;
  try {
    for (const scenario of SCENARIOS) {
      try {
        await scenario.run(env);
        passed += 1;
        console.log(`PASS ${scenario.name}`);
      } catch (err) {
        failed += 1;
        const reason = err instanceof Error ? err.message.split('\n')[0] : String(err);
        console.log(`FAIL ${scenario.name}: ${reason}`);
      }
    }
  } finally {
    await browser.close();
  }
  console.log(`${passed} PASS, ${failed} FAIL`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
