/**
 * Nova's own scenarios: tracking from the receipt to /status, ?resend=, the drafts, the theme, the picker and the
 * forms' refusals. They use the real Turnstile widget, and answer only what a scenario is about and what would ask
 * YouTube.
 */
import type { Page } from 'playwright';
import {
  at,
  clickNav,
  clip,
  darkSeen,
  eventually,
  fulfillJson,
  hasFocus,
  must,
  open,
  PHONE,
  pickStreamer,
  refuseByKeyboard,
  RESTORED_NOTE,
  restoredNotes,
  same,
  seedMissing,
  turnstileCompleted,
  TURNSTILE_NEEDED,
  waitForDraft,
  watchProblems,
  watchTheme,
  withPage,
  type Env,
  type GateWindow,
  type Scenario,
} from './shared';

const DRAFT_KEY = 'nova:draft:vod';
const NEW_VIDEO = 'https://www.youtube.com/watch?v=GATENEWVID1';
const SONGS = '0:00:30 ~ 0:05:30 Gate Draft Song / Gate Artist\n0:05:30 ~ 0:10:00 Gate Second Song / Gate Artist';

/**
 * Nova asks YouTube for a video's title and a channel's page: answered here, so that no scenario waits on YouTube.
 * The title and date are unlike any that a scenario types or keeps: the page fills an empty field with them, which
 * would hide that it had lost one.
 */
async function answerForYoutube(page: Page, env: Env): Promise<void> {
  await page.route(at(env.nova, '/vod/api/video-info'), (route) =>
    fulfillJson(route, 200, { title: 'Gate stream', date: '2026-03-03', thumbnail: '' }),
  );
  await page.route(at(env.nova, '/api/channel-info'), (route) => fulfillJson(route, 200, {}));
}

/** A new submission for Gate One, filled in by hand. */
async function fillVod(page: Page): Promise<void> {
  await pickStreamer(page, 'gate-one');
  await page.fill('#video-url', NEW_VIDEO);
  await page.fill('#songs-textarea', SONGS);
}

/** What the fields of /vod hold, and the VTuber its picker shows. */
function vodFields(page: Page): Promise<Record<string, string | null>> {
  return page.evaluate(() => {
    const names = ['streamer-slug', 'video-url', 'stream-title', 'stream-date', 'submitter-note', 'songs-textarea'];
    const fields: Record<string, string | null> = Object.fromEntries(
      names.map((id) => [id, (document.getElementById(id) as HTMLInputElement).value]),
    );
    fields.picker = document.querySelector('#picker-current .picker-name')?.textContent ?? null;
    return fields;
  });
}

/** The picker's choice, and whether its list is open and its button has focus. */
function pickerChoice(page: Page): Promise<{ value: string; shown: string | null; open: boolean; focused: boolean }> {
  return page.evaluate(() => ({
    value: (document.getElementById('streamer-slug') as HTMLInputElement).value,
    shown: document.querySelector('#picker-current .picker-name')?.textContent ?? null,
    open: document.querySelector<HTMLElement>('.picker-pop')?.hidden === false,
    focused: document.activeElement === document.getElementById('picker-button'),
  }));
}

/** What 我的提交 shows of `id`: its pills and notes, both empty while it is not listed. */
async function entryTexts(page: Page, id: string): Promise<{ pill: string[]; note: string[] }> {
  const entry = page.locator(`#mine-list > li[data-entry="${id}"]`);
  return {
    pill: await entry.locator('.mine-side .pill').allTextContents(),
    note: await entry.locator('.mine-note').allTextContents(),
  };
}

// --- Tracking -------------------------------------------------------------------------------------------

async function receiptTracksOnStatus(env: Env): Promise<void> {
  const id = 'vod-1a2b3c4d';
  await withPage(env, {}, async (page) => {
    await answerForYoutube(page, env);
    await page.route(at(env.nova, '/vod/api/submit'), (route) => fulfillJson(route, 201, { id, kind: 'new' }));
    // A /status open before the submission, which the Backs at the end come to.
    await open(page, `${env.nova}/status`);
    await page.evaluate(() => {
      (window as GateWindow).__sameDocument = true;
    });
    await clickNav(page, '提交歌回', '/vod');
    await fillVod(page);
    // Only the real widget calls the page back by name, which ticks 送出前檢查.
    must(await turnstileCompleted(page), TURNSTILE_NEEDED);
    await eventually(
      () => page.locator('#precheck li[data-check="turnstile"] .check-text').allTextContents(),
      ['人機驗證完成'],
      "the checklist's line for Turnstile",
    );
    await page.click('#submit-btn');
    await eventually(() => page.locator('.receipt code').allTextContents(), [id], 'the ID on the receipt');

    await page.locator('.receipt a', { hasText: '追蹤這筆提交' }).click();
    await page.waitForURL((url) => url.pathname === '/status' && url.searchParams.get('track') === id);
    await eventually(() => entryTexts(page, id), { pill: ['剛送出'], note: ['列表約一分鐘內更新'] }, 'the entry on /status?track=');

    // Back to the /status that was open: the browser shows it as it was left, and it draws 我的提交 again.
    await page.goBack({ waitUntil: 'commit' });
    await page.goBack({ waitUntil: 'commit' });
    await page.waitForURL((url) => url.pathname === '/status' && url.search === '', { waitUntil: 'commit' });
    must(
      await page.evaluate(() => (window as GateWindow).__sameDocument === true),
      'Back loaded /status afresh, so this says nothing of how the page that was open redraws',
    );
    await eventually(async () => (await entryTexts(page, id)).pill, ['剛送出'], '我的提交 on the /status that Back shows');
  });
}

async function trackBeforeListed(env: Env): Promise<void> {
  const id = 'vod-ffffffff';
  const listed = { pill: ['剛加入'], note: ['列表約一分鐘內更新'] };
  await withPage(env, {}, async (page) => {
    await open(page, `${env.nova}/status?track=${id}`);
    await eventually(() => entryTexts(page, id), listed, 'the entry for ?track=');
    await page.reload({ waitUntil: 'load' });
    same(await entryTexts(page, id), listed, 'the entry after a reload');
    // Without ?track=, which would add it again: it is kept in this browser.
    await open(page, `${env.nova}/status`);
    same(await entryTexts(page, id), listed, 'the entry on /status without ?track=');
  });
}

async function resubmitRefills(env: Env): Promise<void> {
  const id = 'vod-0000aaaa';
  // What this browser kept when it sent the fixture's rejected submission.
  const sent = {
    streamer_slug: 'gate-one',
    video_url: 'https://www.youtube.com/watch?v=GATEREJECTD',
    stream_title: '閘門歌回（未通過）',
    stream_date: '2026-12-01',
    submitter_note: '閘門備註',
    songs: '0:00:30 Gate Song A / Gate Artist\n0:05:30 Gate Song B / Gate Artist',
  };
  const mine = [
    {
      id,
      kind: 'vod',
      correction: false,
      addedAt: Date.now() - 86_400_000,
      source: 'own',
      vtuber: { slug: 'gate-one', name: 'Gate One' },
      label: sent.stream_title,
      songCount: 2,
      videoId: 'GATEREJECTD',
      resend: sent,
      resentAs: null,
    },
  ];
  await withPage(env, {}, async (page) => {
    await answerForYoutube(page, env);
    await page.addInitScript(
      ([origin, value]) => {
        if (location.origin === origin && localStorage.getItem('nova:mine') === null) localStorage.setItem('nova:mine', value);
      },
      [env.nova, JSON.stringify(mine)],
    );
    await open(page, `${env.nova}/status`);
    must((await page.locator(`tr[data-id="${id}"]`).count()) === 1, seedMissing(`/status lists no ${id}`));
    const entry = page.locator(`#mine-list > li[data-entry="${id}"]`);
    same(await entry.locator('.mine-side .pill').allTextContents(), ['未通過'], 'the pill of the rejected entry');
    same(await entry.locator('.mine-extra > span').first().textContent(), '原因：時間戳缺少結束時間', 'its reason');
    await entry.locator('a', { hasText: '重新提交' }).click();
    await page.waitForURL((url) => url.pathname === '/vod' && url.searchParams.get('resend') === id);
    await eventually(
      () => vodFields(page),
      {
        'streamer-slug': sent.streamer_slug,
        'video-url': sent.video_url,
        'stream-title': sent.stream_title,
        'stream-date': sent.stream_date,
        'submitter-note': sent.submitter_note,
        'songs-textarea': sent.songs,
        picker: 'Gate One',
      },
      'the fields of /vod?resend=',
    );
  });
}

// --- Drafts ---------------------------------------------------------------------------------------------

async function draftRoundTripOnVod(env: Env): Promise<void> {
  const id = 'vod-2b3c4d5e';
  await withPage(env, {}, async (page) => {
    await answerForYoutube(page, env);
    await page.route(at(env.nova, '/vod/api/submit'), (route) => fulfillJson(route, 201, { id, kind: 'new' }));
    await open(page, `${env.nova}/vod`);
    await fillVod(page);
    // After YouTube's answer is in the two empty fields: it must not land while one of them is being typed.
    await eventually(() => page.inputValue('#stream-title'), 'Gate stream', 'the title that YouTube gives');
    const typed = { title: 'Gate draft title', date: '2026-11-11', note: 'Gate draft note' };
    await page.fill('#stream-title', typed.title);
    await page.fill('#stream-date', typed.date);
    await page.fill('#submitter-note', typed.note);
    await waitForDraft(page, DRAFT_KEY, typed.note);
    await clickNav(page, 'Q&A', '/qa');
    await clickNav(page, '提交歌回', '/vod');

    same(
      await vodFields(page),
      {
        'streamer-slug': 'gate-one',
        'video-url': NEW_VIDEO,
        'stream-title': typed.title,
        'stream-date': typed.date,
        'submitter-note': typed.note,
        'songs-textarea': SONGS,
        picker: 'Gate One',
      },
      'the fields that came back',
    );
    const notes = await restoredNotes(page);
    must(notes.length === 1 && RESTORED_NOTE.test(notes[0]), `the restored Note: ${JSON.stringify(notes)}`);

    must(await turnstileCompleted(page), TURNSTILE_NEEDED);
    await page.click('#submit-btn');
    await eventually(() => page.locator('.receipt code').allTextContents(), [id], 'the ID on the receipt');
    await eventually(() => page.evaluate((key) => localStorage.getItem(key), DRAFT_KEY), null, 'the draft after the 201');
    await page.reload({ waitUntil: 'load' });
    same(await restoredNotes(page), [], 'restored Notes after a reload');
    same(await page.inputValue('#songs-textarea'), '', 'the songs after a reload');
  });
}

// --- The theme and the CSP ------------------------------------------------------------------------------

async function themesWithoutFlash(env: Env): Promise<void> {
  const cases = [
    { stored: 'light', os: 'dark', dark: false },
    { stored: 'dark', os: 'light', dark: true },
    { stored: 'system', os: 'dark', dark: true },
  ] as const;
  const problems: string[] = [];
  for (const path of ['/', '/vod', '/status']) {
    for (const { stored, os, dark } of cases) {
      await withPage(env, { colorScheme: os }, async (page) => {
        const where = `${path} with ${stored} stored and the OS ${os}`;
        const watched = await watchProblems(page);
        await watchTheme(page, stored);
        await open(page, `${env.nova}${path}`);
        const seen = await darkSeen(page);
        if (seen?.atBody !== dark) problems.push(`${where}: html.dark was ${seen?.atBody} when <body> opened`);
        if (seen?.atDomContentLoaded !== dark) problems.push(`${where}: html.dark was ${seen?.atDomContentLoaded} at DOMContentLoaded`);
        for (const problem of await watched()) problems.push(`${where}: ${clip(problem)}`);
      });
    }
  }
  must(problems.length === 0, problems.join('; '));
}

// --- The picker -----------------------------------------------------------------------------------------

async function pickerByKeyboard(env: Env): Promise<void> {
  await withPage(env, {}, async (page) => {
    await open(page, `${env.nova}/vod`);
    must((await page.locator('#picker-opt-gate-two').count()) === 1, seedMissing('the picker has no VTuber gate-two'));
    for (let presses = 0; presses < 30 && !(await hasFocus(page, '#picker-button')); presses += 1) await page.keyboard.press('Tab');
    must(await hasFocus(page, '#picker-button'), 'Tab did not reach the picker in 30 presses');
    await page.keyboard.press('Enter');
    must(await page.locator('.picker-pop').isVisible(), 'Enter did not open the picker');
    // Both of the fixture's VTubers match, Gate One first.
    await page.keyboard.type('gate');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    same(await pickerChoice(page), { value: 'gate-two', shown: 'Gate Two', open: false, focused: true }, 'the picker');
  });
}

async function pickerByMouse(env: Env): Promise<void> {
  await withPage(env, {}, async (page) => {
    await open(page, `${env.nova}/vod`);
    must((await page.locator('#picker-opt-gate-two').count()) === 1, seedMissing('the picker has no VTuber gate-two'));
    await page.click('#picker-button');
    // The last option the list shows without scrolling.
    const slug = await page.evaluate(() => {
      const list = document.getElementById('picker-list')!.getBoundingClientRect();
      const shown = Array.from(document.querySelectorAll<HTMLElement>('#picker-list [role="option"]')).filter((option) => {
        const box = option.getBoundingClientRect();
        return box.top >= list.top - 1 && box.bottom <= list.bottom + 1;
      });
      return shown.at(-1)?.getAttribute('data-slug') ?? null;
    });
    must(slug !== null, 'the open picker shows no option');
    const option = page.locator(`#picker-opt-${slug}`);
    const name = await option.getAttribute('data-name');
    const box = await option.boundingBox();
    const card = await page.locator('#video-card').boundingBox();
    must(box !== null && card !== null, 'the option or the video card has no box');
    // Over the next card, which paints over the popup unless its own card stands above it.
    must(
      box.y + box.height / 2 > card.y + card.height,
      seedMissing('no option lies beyond the video card, so no click tells whether the popup is covered'),
    );
    await option.click({ timeout: 3000 }).catch(() => {
      throw new Error(`a click on ${slug}, the last option in view, did not land: something covers the popup`);
    });
    same(await pickerChoice(page), { value: slug, shown: name, open: false, focused: true }, 'the picker');
  });
}

// --- Refusals sent with the keyboard --------------------------------------------------------------------

async function recommendationRefusedByKeyboard(env: Env): Promise<void> {
  await withPage(env, {}, async (page) => {
    await answerForYoutube(page, env);
    await open(page, `${env.nova}/`);
    await page.fill('#f-youtube_channel_url', 'https://www.youtube.com/@gate-keyboard');
    await page.fill('#f-display_name', 'Gate Keyboard');
    must(await turnstileCompleted(page), TURNSTILE_NEEDED);
    await refuseByKeyboard(page, `${env.nova}/api/submit`, '#refusal-note:not([hidden]) #refusal-text');
  });
}

async function vodRefusedByKeyboard(env: Env): Promise<void> {
  await withPage(env, {}, async (page) => {
    await answerForYoutube(page, env);
    await open(page, `${env.nova}/vod`);
    await fillVod(page);
    must(await turnstileCompleted(page), TURNSTILE_NEEDED);
    await refuseByKeyboard(page, `${env.nova}/vod/api/submit`, '#refusal-note:not([hidden]) #refusal-text');
  });
}

// --- ?resend= of an ID this browser does not know ---------------------------------------------------------

async function unknownResendOnPhone(env: Env): Promise<void> {
  const forms = [
    { path: '/vod', id: 'vod-ffffffff', card: '#video-card', key: DRAFT_KEY, fields: { video_url: NEW_VIDEO, songs: SONGS } },
    {
      path: '/',
      id: 'sub-ffffffff',
      card: '#channel-card',
      key: 'nova:draft:vtuber',
      fields: { youtube_channel_url: 'https://www.youtube.com/@gate-draft', display_name: 'Gate Draft' },
    },
  ];
  for (const form of forms) {
    for (const drafted of [false, true]) {
      await withPage(env, { viewport: PHONE }, async (page) => {
        const where = `${form.path}?resend=, ${drafted ? 'with' : 'without'} a draft`;
        await answerForYoutube(page, env);
        if (drafted) {
          await page.addInitScript(
            ([origin, key, value]) => {
              if (location.origin === origin && localStorage.getItem(key) === null) localStorage.setItem(key, value);
            },
            [env.nova, form.key, JSON.stringify({ v: 1, savedAt: Date.now(), fields: form.fields, extra: null })],
          );
        }
        await open(page, `${env.nova}${form.path}?resend=${form.id}`);
        // What comes after the load, the lookups and the widget, must not scroll the page either.
        await page.waitForTimeout(1000);
        const seen = await page.evaluate((card) => {
          const children = Array.from(document.querySelector(card)?.children ?? []);
          return { first: children[0]?.textContent ?? null, second: children[1]?.textContent ?? null, scrollY: window.scrollY };
        }, form.card);
        same(seen.first, '這個瀏覽器沒有這筆提交的內容，請重新填寫。', `${where}: the first thing in the form's first card`);
        if (drafted) must(RESTORED_NOTE.test(seen.second ?? ''), `${where}: no draft's Note under it, but ${JSON.stringify(seen.second)}`);
        same(seen.scrollY, 0, `${where}: scrollY`);
      });
    }
  }
}

export const NOVA_SCENARIOS: Scenario[] = [
  { name: '8 a receipt is tracked on /status, and Back lists it there', run: receiptTracksOnStatus },
  { name: '9 ?track= before the row exists keeps the entry', run: trackBeforeListed },
  { name: '10 重新提交 fills /vod with what was sent', run: resubmitRefills },
  { name: '11 a /vod draft comes back from Q&A, and goes with a 201', run: draftRoundTripOnVod },
  { name: "12 no theme flash or CSP violation on Nova's pages", run: themesWithoutFlash },
  { name: '13 the picker by keyboard', run: pickerByKeyboard },
  { name: '14 the picker by mouse', run: pickerByMouse },
  { name: '15 a refusal sent with Enter leaves focus on 送出推薦', run: recommendationRefusedByKeyboard },
  { name: '15b a refusal sent with Enter leaves focus on 提交 VOD', run: vodRefusedByKeyboard },
  { name: '16 ?resend= of an unknown ID on a phone', run: unknownResendOnPhone },
];
