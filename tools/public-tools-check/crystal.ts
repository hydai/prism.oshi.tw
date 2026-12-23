/** The scenarios of the Crystal pages, and of what the shell does on every page. */
import type { Dialog, Page } from 'playwright';
import {
  clickNav,
  clip,
  cspProblems,
  darkSeen,
  DESKTOP,
  must,
  nextDialog,
  open,
  PHONE,
  PHONE_ON_ITS_SIDE,
  refuseByKeyboard,
  RESTORED_NOTE,
  restoredNotes,
  same,
  turnstileCompleted,
  TURNSTILE_NEEDED,
  waitForDraft,
  watchTheme,
  withPage,
  type Env,
  type GateWindow,
} from './shared';

const DRAFT_KEY = 'crystal:draft:report';

/** Crystal `/` → Q&A → 回報問題: a same-tab trip to another page and back. */
async function leaveAndReturn(page: Page): Promise<void> {
  await clickNav(page, 'Q&A', '/qa');
  await clickNav(page, '回報問題', '/');
}

// --- 1. No CSP violation ----------------------------------------------------------------------------

export async function noCspViolation(env: Env): Promise<void> {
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

export async function themeWithoutFlash(env: Env): Promise<void> {
  const cases = [
    { stored: 'light', os: 'dark', dark: false },
    { stored: 'dark', os: 'light', dark: true },
    { stored: 'system', os: 'dark', dark: true },
    { stored: null, os: 'dark', dark: true },
  ] as const;
  for (const { stored, os, dark } of cases) {
    const label = `stored ${stored ?? 'nothing'} + OS ${os}`;
    await withPage(env, { colorScheme: os }, async (page) => {
      await watchTheme(page, stored);
      await open(page, `${env.crystal}/qa`);
      const seen = await darkSeen(page);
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

export async function nav(env: Env): Promise<void> {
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

export async function dimmedPageOnlyClosesTheSheet(env: Env): Promise<void> {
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

// --- 3c. The Q&A toolbar clears the top bar, and scrolls away on a phone --------------------------------

export async function toolbarClearsTopBar(env: Env): Promise<void> {
  for (const viewport of [DESKTOP, PHONE, PHONE_ON_ITS_SIDE]) {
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
        toolbarBottom: document.querySelector('.toolbar')?.getBoundingClientRect().bottom ?? NaN,
        scrolled: window.scrollY,
      }));
      const where = `${viewport.width}x${viewport.height}`;
      must(edges.scrolled > 0, `${where}: the page did not scroll`);
      if (viewport !== DESKTOP) {
        must(edges.toolbarBottom <= 0, `${where}: the toolbar is still in view (its bottom is at ${edges.toolbarBottom}px)`);
        return;
      }
      must(
        edges.toolbarTop >= edges.barBottom,
        `${where}: the toolbar's top (${edges.toolbarTop}px) is above the top bar's bottom (${edges.barBottom}px)`,
      );
    });
  }
}

// --- 3d. Fields on a phone ----------------------------------------------------------------------------

/** Every field with text: the size of the text and of its placeholder, and how tall a field of one line is (0 for a textarea). */
const readFields = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea')].map(
      (field) => ({
        name: field.id || field.getAttribute('name') || field.tagName,
        text: parseFloat(getComputedStyle(field).fontSize),
        placeholder: field.hasAttribute('placeholder') ? getComputedStyle(field, '::placeholder').fontSize : null,
        height: field.tagName === 'TEXTAREA' ? 0 : field.offsetHeight,
      }),
    ),
  );

/** An iPhone zooms in on a field with text under 16 px. Only that text grows, not a placeholder, nor a field of one line. */
export async function fieldsOnAPhone(env: Env): Promise<void> {
  for (const url of [`${env.nova}/`, `${env.nova}/vod`, `${env.nova}/status`, `${env.crystal}/`, `${env.crystal}/qa`]) {
    await withPage(env, {}, async (page) => {
      await open(page, url);
      const wide = await readFields(page);
      must(wide.length > 0, `${url} has no field`);
      for (const viewport of [PHONE, PHONE_ON_ITS_SIDE]) {
        await page.setViewportSize(viewport);
        for (const [index, field] of (await readFields(page)).entries()) {
          const what = `${url} at ${viewport.width}x${viewport.height}: ${field.name}`;
          must(field.text >= 16, `${what} has ${field.text}px text`);
          same(field.placeholder, wide[index].placeholder, `${what}, its placeholder`);
          // The parts that Chrome draws in a date field take a pixel more.
          must(Math.abs(field.height - wide[index].height) <= 1, `${what} is ${field.height}px tall, ${wide[index].height}px on a desktop`);
        }
      }
    });
  }
}

// --- 4. Draft round trip ----------------------------------------------------------------------------

export async function draftRoundTrip(env: Env): Promise<void> {
  await withPage(env, {}, async (page) => {
    await open(page, `${env.crystal}/`);
    // The contact field shows only for a private reply.
    await page.click('button[data-reply="private"]');
    await page.fill('#title', 'Gate draft title');
    await page.fill('#body', 'Gate draft body');
    await page.fill('#contact', 'gate-contact');
    await waitForDraft(page, DRAFT_KEY, 'Gate draft body');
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

export async function lastEditSurvivesInstantNavClick(env: Env): Promise<void> {
  await withPage(env, {}, async (page) => {
    await open(page, `${env.crystal}/`);
    await page.fill('#title', 'first part');
    await waitForDraft(page, DRAFT_KEY, 'first part');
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

export async function erasedFormKeepsNoDraft(env: Env): Promise<void> {
  await withPage(env, {}, async (page) => {
    await open(page, `${env.crystal}/`);
    await page.fill('#title', 'abc');
    await waitForDraft(page, DRAFT_KEY, 'abc');
    await page.fill('#title', '');
    // Past the 400 ms save: the form is back to its starting state, so the draft must be gone.
    await page.waitForTimeout(800);
    await leaveAndReturn(page);
    const notes = await restoredNotes(page);
    must(notes.length === 0, `an erased form came back with a restored Note: "${notes[0]}"`);
  });
}

// --- 5. Success clears the draft ----------------------------------------------------------------------

export async function successClearsDraft(env: Env): Promise<void> {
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

// --- 5b. A refusal sent with the keyboard --------------------------------------------------------------

export async function refusalByKeyboard(env: Env): Promise<void> {
  await withPage(env, {}, async (page) => {
    await open(page, `${env.crystal}/`);
    await page.fill('#title', 'Gate refused title');
    await page.fill('#body', 'Gate refused body');
    must(await turnstileCompleted(page), TURNSTILE_NEEDED);
    await refuseByKeyboard(page, `${env.crystal}/api/submit`, '#form-alert:not([hidden]) #form-alert-text');
  });
}

// --- 6. Leave prompt only without storage ----------------------------------------------------------------

export async function leavePromptOnlyWithoutStorage(env: Env): Promise<void> {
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
    await waitForDraft(page, DRAFT_KEY, 'unsent');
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

export async function turnstileCompletes(env: Env): Promise<void> {
  await withPage(env, {}, async (page) => {
    await open(page, `${env.crystal}/`);
    must(await turnstileCompleted(page), `input[name="cf-turnstile-response"] never became non-empty: ${TURNSTILE_NEEDED}`);
  });
}

// --- 7b. The widget fits the aside ----------------------------------------------------------------------

export async function turnstileFitsAside(env: Env): Promise<void> {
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
