/**
 * Aurora's scenarios, run with `--aurora <origin>` (see ../public-tools-check.ts). A local Nova refuses a local Aurora,
 * since it allows /vod/api/* from Aurora's own hosts only, so each scenario answers those requests itself. No scenario
 * needs youtube.com: `window.YT` is a stand-in whose player is an iframe, as YouTube's is, at a time that the scenario
 * sets. Turnstile's script is a stand-in too, except where a scenario is about the real widget. A request for any
 * oshi.tw host is aborted and fails the scenario: an Aurora started without its `VITE_*` variables asks production.
 */
import type { Locator, Page } from 'playwright';
import {
  clickNav,
  clip,
  darkSeen,
  eventually,
  held,
  must,
  nextDialog,
  open,
  PHONE,
  PHONE_ON_ITS_SIDE,
  phoneFieldProblems,
  pickStreamer,
  RESTORED_NOTE,
  restoredNotes,
  same,
  sleep,
  turnstileCompleted,
  TURNSTILE_NEEDED,
  until,
  waitForDraft,
  watchProblems,
  watchTheme,
  withPage,
  type Env,
  type GateWindow,
  type Scenario,
} from './shared';

/** The videos the scenarios load. They are not YouTube's: nothing asks it. */
const VIDEO = 'GATEAURORA1';
const FIFTY_VIDEO = 'GATEFIFTY01';
const videoUrl = (id: string): string => `https://www.youtube.com/watch?v=${id}`;
/** Where Aurora keeps VIDEO's list. */
const SAVED_LIST = `aurora:${VIDEO}`;

/** What the stand-in for Nova says of a video, and the ID of a submission it takes. */
const VIDEO_TITLE = 'Gate stream';
const SUBMISSION = 'vod-2b3c4d5e';

const ANSWERS: Record<string, unknown> = {
  '/vod/api/streamers': [
    { slug: 'gate-one', display_name: 'Gate One', avatar_url: '' },
    { slug: 'gate-two', display_name: 'Gate Two', avatar_url: '' },
    // Begins with a key of the page.
    { slug: 'gate-three', display_name: 'Another Gate', avatar_url: '' },
  ],
  '/vod/api/video-info': { title: VIDEO_TITLE, date: '2026-01-02', thumbnail: '' },
  '/vod/api/check': { exists: false, archived: false, count: 0, hasApproved: false, pendingCount: 0, rejectedCount: 0, latestStatus: null },
  '/vod/api/current': { archived: false, text: '' },
};

interface Song {
  id: string;
  name: string;
  artist: string;
  startSeconds: number;
  endSeconds: number | null;
}

function song(number: number, startSeconds: number, endSeconds: number | null, name = `Gate Song ${number}`, artist = 'Gate Artist'): Song {
  return { id: `gate-${number}`, name, artist, startSeconds, endSeconds };
}

/** Seven songs, the last with neither an artist nor an end. */
const SEVEN = [
  song(1, 880, 1171),
  song(2, 1370, 1585),
  song(3, 1791, 2060),
  song(4, 2390, 2710),
  song(5, 2839, 3093),
  song(6, 3214, 3435),
  song(7, 3777, null, 'Gate Song 7', ''),
];
/** The seven as the look finds them hardest: a name that takes several lines, and times of ten hours. */
const SEVEN_LONG = [
  SEVEN[0],
  song(2, 1370, 1585, '歌名很長的一首歌，長到一行放不下，在手機上更要分成好幾行才看得完'),
  ...SEVEN.slice(2, 5),
  song(6, 36_177, 36_435),
  song(7, 37_000, null, 'Gate Song 7', ''),
];
const FIFTY = Array.from({ length: 50 }, (_, index) => song(index + 1, index * 200, index * 200 + 180));

/**
 * YouTube's player: an iframe, which plays or pauses when it is pressed. The scenario sets its time, and the video is
 * twelve hours long, the most that YouTube takes. The page loads no script of YouTube's when `window.YT` is there.
 */
const YOUTUBE_STAND_IN = `
if (window === window.top) {
  window.__gate = { time: 0, playing: false, presses: 0 };
  window.YT = {
    Player: function (element, options) {
      var gate = window.__gate;
      var player = this;
      var frame = document.createElement('iframe');
      var play = function (playing) {
        gate.playing = playing;
        options.events.onStateChange({ target: player, data: playing ? 1 : 2 });
      };
      frame.title = 'YouTube';
      frame.style.cssText = 'width:100%;height:100%;border:0';
      frame.srcdoc = '<body style="margin:0;height:100vh;background:#0b0912"></body>';
      frame.addEventListener('load', function () {
        frame.contentDocument.addEventListener('click', function () {
          gate.presses += 1;
          play(!gate.playing);
        });
      });
      element.replaceWith(frame);
      this.getCurrentTime = function () { return gate.time; };
      this.getDuration = function () { return 43200; };
      this.getPlayerState = function () { return gate.playing ? 1 : 2; };
      this.playVideo = function () { play(true); };
      this.pauseVideo = function () { play(false); };
      this.seekTo = function (seconds) { gate.time = seconds; };
      this.loadVideoById = function () { gate.time = 0; };
      this.destroy = function () { frame.remove(); };
      setTimeout(function () { options.events.onReady({ target: player }); }, 0);
    }
  };
}
`;

/** Turnstile's script: draws a box of the size that is asked for, and passes at once, and again after a reset. */
const TURNSTILE_STAND_IN = `
(function () {
  var widgets = {};
  var count = 0;
  var pass = function (id) {
    setTimeout(function () { if (widgets[id]) widgets[id].options.callback('gate-token'); }, 0);
  };
  window.turnstile = {
    render: function (container, options) {
      var box = document.createElement('div');
      var id = 'gate-' + (++count);
      box.style.cssText = options.size === 'compact' ? 'width:150px;height:140px' : 'width:300px;height:65px';
      box.setAttribute('data-gate-widget', '');
      container.appendChild(box);
      widgets[id] = { box: box, options: options };
      pass(id);
      return id;
    },
    reset: pass,
    remove: function (id) {
      if (widgets[id]) widgets[id].box.remove();
      delete widgets[id];
    }
  };
})();
`;

/** The player stand-in's state, as YOUTUBE_STAND_IN keeps it on `window`. */
type PlayerWindow = Window & { __gate: { time: number; playing: boolean; presses: number } };

interface SentBody {
  turnstile_token?: string;
}

interface Reply {
  status: number;
  json: unknown;
}

interface Options {
  viewport?: { width: number; height: number };
  colorScheme?: 'light' | 'dark';
  /** A phone's browser, whose page a finger presses. */
  touch?: boolean;
  /** The list that the browser holds for VIDEO as the scenario starts. */
  songs?: Song[];
  /** What Nova answers to a submission, in place of taking it. */
  submit?: () => Promise<Reply>;
  /** Cloudflare's widget, in place of the stand-in. */
  realTurnstile?: boolean;
}

/** What the page asked: the submissions, and anything of production, which it must not. */
interface Calls {
  submit: SentBody[];
  production: string[];
}

function aurora(env: Env): string {
  must(env.aurora !== undefined, 'the Aurora scenarios need --aurora');
  return env.aurora;
}

/** Stores a list for a video in Aurora's storage, once in the tab: what the page saves after that stays. */
async function seed(page: Page, env: Env, videoId: string, songs: Song[]): Promise<void> {
  await page.addInitScript(
    ([origin, key, value]) => {
      if (window !== window.top || location.origin !== origin || sessionStorage.getItem(`gate:${key}`)) return;
      sessionStorage.setItem(`gate:${key}`, 'seeded');
      localStorage.setItem(key, value);
    },
    [aurora(env), `aurora:${videoId}`, JSON.stringify(songs)],
  );
}

/** Gives a page what Aurora needs to run with no server but its own, and the list it starts with. */
async function standIn(env: Env, page: Page, options: Options): Promise<Calls> {
  const calls: Calls = { submit: [], production: [] };
  const origin = aurora(env);
  await page.route(
    (url) => /(^|\.)oshi\.tw$/.test(url.hostname),
    (route) => {
      calls.production.push(route.request().url());
      return route.abort();
    },
  );
  await page.route(
    (url) => url.origin === env.nova && url.pathname.startsWith('/vod/api/'),
    async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const headers = { 'Access-Control-Allow-Origin': origin };
      // Playwright answers a preflight itself today; this is for when it does not.
      if (request.method() === 'OPTIONS') {
        return route.fulfill({
          status: 204,
          headers: { ...headers, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type' },
        });
      }
      let reply: Reply;
      if (request.method() === 'GET' && path in ANSWERS) {
        reply = { status: 200, json: ANSWERS[path] };
      } else if (request.method() === 'POST' && path === '/vod/api/submit') {
        calls.submit.push(request.postDataJSON() as SentBody);
        reply = options.submit ? await options.submit() : { status: 201, json: { id: SUBMISSION, kind: 'new' } };
      } else {
        // On to withPage's guard, which aborts what may write and fails the scenario.
        return route.fallback();
      }
      return route.fulfill({ status: reply.status, headers, contentType: 'application/json', body: JSON.stringify(reply.json) });
    },
  );
  if (!options.realTurnstile) {
    // Nova's pages, which some scenarios only pass through, get it too.
    await page.route(
      (url) => url.hostname === 'challenges.cloudflare.com',
      (route) => route.fulfill({ contentType: 'text/javascript', body: TURNSTILE_STAND_IN }),
    );
  }
  await page.addInitScript({ content: YOUTUBE_STAND_IN });
  if (options.songs) await seed(page, env, VIDEO, options.songs);
  return calls;
}

/** A page with Aurora's stand-ins. An error of the page fails the scenario, and so does a request for production. */
async function onAurora(env: Env, options: Options, run: (page: Page, calls: Calls) => Promise<void>): Promise<void> {
  await withPage(env, options, async (page) => {
    const calls = await standIn(env, page, options);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(String(err)));
    const asked = (): string =>
      `the page asked production, so start Aurora with its VITE_* variables: ${clip(calls.production.join(', '))}`;
    await run(page, calls).catch((err: unknown) => {
      if (calls.production.length === 0) throw err;
      throw new Error(`${asked()}; then: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    });
    must(calls.production.length === 0, asked());
    same(errors, [], 'page errors');
  });
}

// --- What a curator does --------------------------------------------------------------------------------

/** From the landing into the workspace, until the player is there. */
async function loadVideo(page: Page, videoId = VIDEO): Promise<void> {
  await page.fill('[data-testid="vod-url-input"]', videoUrl(videoId));
  await page.click('[data-testid="load-video-button"]');
  await page.locator('[data-testid="aurora-workspace"] iframe').waitFor();
}

async function openWorkspace(env: Env, page: Page): Promise<void> {
  await open(page, aurora(env));
  await loadVideo(page);
}

/**
 * For its first half second a dialog takes no press and no Escape, and a question in the page no press; and a press that
 * closed a dialog holds its place as long (AuroraDialog.tsx, usePressGuard.ts): a scenario that presses then waits it out.
 */
const dialogSettles = (): Promise<void> => sleep(600);

/** Chooses Gate One and opens 提交到 Nova, until it takes presses. */
async function openForm(page: Page): Promise<void> {
  await page.selectOption('select[aria-label="選擇 VTuber"]', 'gate-one');
  await page.click('[data-testid="submit-to-nova-button"]');
  await page.locator('dialog[open]').waitFor();
  await dialogSettles();
}

/** Closes the dialog that is open with Escape, once it takes it. */
async function closeDialog(page: Page): Promise<void> {
  await dialogSettles();
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
}

const dialogButton = (page: Page, label: string) => page.locator('dialog[open] button', { hasText: label });
const rows = (page: Page) => page.locator('[data-testid="song-row"]');

/** The names in the list as they stand: the selected row's is in its field. */
function songNames(page: Page): Promise<string[]> {
  return rows(page).evaluateAll((list) =>
    list.map((row) => {
      const cell = row.children[1];
      return cell.querySelector('input')?.value ?? cell.querySelector('button')?.textContent ?? '';
    }),
  );
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The centre of an element, for presses by place. */
async function centre(element: Locator): Promise<{ x: number; y: number }> {
  const box = await element.boundingBox();
  must(box !== null, 'an element to press has no box');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * A double click as a hand makes one: two presses at a place, the second counted as the second, `pause` ms after the first
 * and down for `hold` ms. It says when the second one came: on a busy machine that can be past the half second in which
 * the page drops it, and then a page that is right takes it.
 */
async function doubleClick(page: Page, { x, y }: { x: number; y: number }, { pause = 100, hold = 0 } = {}): Promise<string> {
  const pressed = Date.now();
  await page.mouse.click(x, y);
  await sleep(pause);
  await page.mouse.down({ clickCount: 2 });
  const down = Date.now() - pressed;
  await sleep(hold);
  await page.mouse.up({ clickCount: 2 });
  return `the second press down ${down} ms and up ${Date.now() - pressed} ms after the first`;
}

/** The middle of where two boxes lie over each other, or null where they do not. */
function overlapCentre(a: Box, b: Box): { x: number; y: number } | null {
  const [left, right] = [Math.max(a.x, b.x), Math.min(a.x + a.width, b.x + b.width)];
  const [top, bottom] = [Math.max(a.y, b.y), Math.min(a.y + a.height, b.y + b.height)];
  return right > left && bottom > top ? { x: (left + right) / 2, y: (top + bottom) / 2 } : null;
}

/** What lies at a place: whether it, or what holds it, is `selector`. */
function liesAt(page: Page, { x, y }: { x: number; y: number }, selector: string): Promise<boolean> {
  return page.evaluate(([px, py, query]) => (document.elementFromPoint(px, py)?.closest(query) ?? null) !== null, [x, y, selector] as const);
}

// --- 1. Theme without a flash -----------------------------------------------------------------------

async function themeWithoutFlash(env: Env): Promise<void> {
  const cases = [
    { stored: 'light', os: 'dark', dark: false },
    { stored: 'dark', os: 'light', dark: true },
    { stored: 'system', os: 'dark', dark: true },
    { stored: null, os: 'dark', dark: true },
  ] as const;
  for (const { stored, os, dark } of cases) {
    const label = `stored ${stored ?? 'nothing'} + OS ${os}`;
    await onAurora(env, { colorScheme: os }, async (page) => {
      const problems = await watchProblems(page);
      await watchTheme(page, stored);
      await open(page, aurora(env));
      const seen = await darkSeen(page);
      must(seen?.atBody === dark, `${label}: html.dark was ${seen?.atBody} when <body> opened, expected ${dark}: the page would flash`);
      must(seen?.atDomContentLoaded === dark, `${label}: html.dark was ${seen?.atDomContentLoaded} at DOMContentLoaded, expected ${dark}`);
      // The workspace's code runs too, so that the console is watched over both views.
      await loadVideo(page);
      if (stored === 'system') {
        await page.evaluate(() => {
          (window as GateWindow).__sameDocument = true;
        });
        await page.emulateMedia({ colorScheme: 'light' });
        await eventually(
          () => page.evaluate(() => [document.documentElement.classList.contains('dark'), (window as GateWindow).__sameDocument === true]),
          [false, true],
          `${label}: html.dark, and whether the page stayed, once the OS went light`,
          2000,
        );
      }
      same((await problems()).map((problem) => clip(problem)), [], `${label}: errors in the console`);
    });
  }
}

// --- 2. Nav round trip ------------------------------------------------------------------------------

const TRIP_SONGS = '0:00:30 ~ 0:05:30 Gate Trip Song / Gate Artist\n0:05:30 ~ 0:10:00 Gate Second Song / Gate Artist';

/** A link of the top bar leaves this tab, so it has to lead where the scenario's servers are before it is pressed. */
async function crossTo(page: Page, label: string, href: string, path: string): Promise<void> {
  same(await page.locator('.nav a', { hasText: label }).getAttribute('href'), href, `the nav's ${label}`);
  await clickNav(page, label, path);
}

const toAurora = (env: Env, page: Page): Promise<void> => crossTo(page, 'Aurora 編輯器', `${aurora(env)}/`, '/');
const toVod = (env: Env, page: Page): Promise<void> => crossTo(page, '提交歌回', `${env.nova}/vod`, '/vod');

async function draftSurvivesTheTrip(env: Env): Promise<void> {
  const url = videoUrl('GATENAVTRIP');
  await onAurora(env, {}, async (page) => {
    await open(page, `${env.nova}/vod`);
    await pickStreamer(page, 'gate-one');
    await page.fill('#video-url', url);
    await page.fill('#songs-textarea', TRIP_SONGS);
    await waitForDraft(page, 'nova:draft:vod', 'Gate Trip Song');
    await toAurora(env, page);
    await page.locator('[data-testid="vod-url-input"]').waitFor();
    await toVod(env, page);
    same(
      [await page.inputValue('#video-url'), await page.inputValue('#songs-textarea'), await page.inputValue('#streamer-slug')],
      [url, TRIP_SONGS, 'gate-one'],
      'the address, the songs and the VTuber of /vod',
    );
    const notes = await restoredNotes(page);
    must(notes.length === 1 && RESTORED_NOTE.test(notes[0]), `the restored Note: ${JSON.stringify(notes)}`);
  });
}

// --- 3. The receipt's link ----------------------------------------------------------------------------

async function receiptTracksOnNova(env: Env): Promise<void> {
  await onAurora(env, { songs: SEVEN }, async (page) => {
    await openWorkspace(env, page);
    await openForm(page);
    await dialogButton(page, '確認提交').click();
    await eventually(() => page.locator('dialog[open] code').allTextContents(), [SUBMISSION], 'the ID on the receipt');
    await dialogSettles();
    const link = page.locator('dialog[open] a', { hasText: '在 Nova 追蹤這筆提交' });
    same(await link.getAttribute('href'), `${env.nova}/status?track=${SUBMISSION}`, "the receipt's link");
    await link.click();
    await page.waitForURL((url) => url.origin === env.nova && url.pathname === '/status' && url.searchParams.get('track') === SUBMISSION);
    await eventually(
      () => page.locator(`#mine-list > li[data-entry="${SUBMISSION}"] .mine-side .pill`).allTextContents(),
      ['剛加入'],
      '我的提交 on /status',
    );
  });
}

// --- 4. Fields on a phone -----------------------------------------------------------------------------

/** The checks of the other pages' fields, over every view of Aurora that has some. */
async function auroraFieldsOnAPhone(env: Env): Promise<void> {
  const problems: string[] = [];
  await onAurora(env, { songs: SEVEN }, async (page) => {
    const compare = async (view: string, within = '#main'): Promise<void> => {
      problems.push(...(await phoneFieldProblems(page, view, within)));
    };

    await open(page, aurora(env));
    await compare('the landing');
    await loadVideo(page);
    // A time of the selected song in its field, besides its name and artist.
    await page.locator('button[aria-label^="第 1 首開始時間"]').press('F2');
    await page.locator('input[aria-label="第 1 首開始時間"]').waitFor();
    await compare('the workspace');
    await page.click('[data-testid="import-button"]');
    await compare('the import', 'dialog[open]');
    await closeDialog(page);
    await page.click('[data-testid="export-button"]');
    await compare('the export', 'dialog[open]');
    await closeDialog(page);
    await openForm(page);
    await compare('the submit dialog', 'dialog[open]');
  });
  must(problems.length === 0, problems.join('; '));
}

// --- 5. An edit just before leaving -------------------------------------------------------------------

/** Where a page that writeAndPress wrote in notes, as it goes, how long the write had waited. */
const LEFT_AFTER = 'gate:left-after';

/**
 * Writes `value` into a field as React hears it and, in the same task, presses the `control` that reads `label`, if one
 * is given: the save, which waits 500 ms, has not run when the press is heard.
 */
async function writeAndPress(page: Page, selector: string, value: string, press?: { control: string; label: string }): Promise<void> {
  await page.locator(selector).waitFor();
  await page.evaluate(
    ([query, text, pressed, key]) => {
      const field = document.querySelector<HTMLInputElement>(query)!;
      const written = performance.now();
      window.addEventListener('pagehide', () => localStorage.setItem(key, String(performance.now() - written)), { once: true });
      // React hears a value only when the field's own setter wrote it.
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, text);
      field.dispatchEvent(new Event('input', { bubbles: true }));
      if (!pressed) return;
      [...document.querySelectorAll<HTMLElement>(pressed.control)].find((element) => element.textContent?.trim() === pressed.label)!.click();
    },
    [selector, value, press ?? null, LEFT_AFTER] as const,
  );
}

/** Writes a song's name and leaves by the nav's 提交歌回 before the save has run. */
async function editAndLeave(page: Page, selector: string, value: string): Promise<void> {
  await writeAndPress(page, selector, value, { control: '.nav a', label: '提交歌回' });
  await page.waitForURL((url) => url.pathname === '/vod');
}

/** Past 500 ms the wait would have saved the edit anyway, and going through it would say nothing. */
function mustHaveLeftInTime(ms: string | null | undefined): void {
  const took = ms ? `took ${Math.round(Number(ms))} ms to go` : 'did not say when it went';
  must(Boolean(ms) && Number(ms) < 500, `the page ${took}, so it says nothing of an edit that was not yet saved`);
}

async function leftInTime(page: Page): Promise<void> {
  mustHaveLeftInTime(
    await page.evaluate((key) => {
      const ms = localStorage.getItem(key);
      localStorage.removeItem(key);
      return ms;
    }, LEFT_AFTER),
  );
}

/** The names in a stored list, which there may be none of. */
const namesIn = (list: string | null | undefined): string[] => (JSON.parse(list ?? '[]') as Array<{ name: string }>).map((s) => s.name);

const storedNames = async (page: Page): Promise<string[]> => namesIn(await page.evaluate((key) => localStorage.getItem(key), SAVED_LIST));

/**
 * Aurora's storage, read while the tab is elsewhere or gone. A page that has left may be kept as it was, its save still
 * waiting, so this holds what it wrote on the way out and no more.
 */
async function storageAway(env: Env, page: Page): Promise<Map<string, string>> {
  const { origins } = await page.context().storageState();
  const items = origins.find((o) => o.origin === aurora(env))?.localStorage ?? [];
  return new Map(items.map(({ name, value }) => [name, value]));
}

async function lastEditIsKept(env: Env): Promise<void> {
  const name = 'input[aria-label="第 1 首歌曲名稱"]';
  await onAurora(env, {}, async (page) => {
    await open(page, `${env.nova}/vod`);
    await toAurora(env, page);
    await loadVideo(page);
    await page.click('[data-testid="add-song-button"]');
    same(await page.locator('.nav a', { hasText: '提交歌回' }).getAttribute('href'), `${env.nova}/vod`, "the nav's 提交歌回");

    // Back by the nav's link: the page starts anew, and has only what storage holds.
    await editAndLeave(page, name, 'Gate Edit One');
    await toAurora(env, page);
    await loadVideo(page);
    await leftInTime(page);
    same(await songNames(page), ['Gate Edit One'], 'the list after coming back by the link');

    // Back by the browser's Back: the page may come out of the back/forward cache as it was left and write the edit only
    // then. That it was saved on the way out is what storage holds while the tab is still on Nova.
    await editAndLeave(page, name, 'Gate Edit Two');
    const away = await storageAway(env, page);
    mustHaveLeftInTime(away.get(LEFT_AFTER));
    same(namesIn(away.get(SAVED_LIST)), ['Gate Edit Two'], 'the saved list while the tab was on Nova');
    // And Back finds the list. This says nothing of the save: the page as it was left has the list in memory.
    await page.goBack({ waitUntil: 'commit' });
    await page.waitForURL((url) => url.origin === aurora(env), { waitUntil: 'commit' });
    if ((await page.locator('[data-testid="aurora-workspace"]').count()) === 0) await loadVideo(page);
    await eventually(() => songNames(page), ['Gate Edit Two'], 'the list after Back');
  });
}

// --- 6. 換一部影片 and back ---------------------------------------------------------------------------------

async function leaveTheVideoAndReturn(env: Env): Promise<void> {
  await onAurora(env, { songs: SEVEN }, async (page) => {
    await openWorkspace(env, page);
    await page.click('[data-testid="add-song-button"]');
    // The name is not yet saved as 換一部影片 is pressed: leaving has to take it.
    await writeAndPress(page, 'input[aria-label="第 8 首歌曲名稱"]', 'Gate Left Song', { control: 'button', label: '換一部影片' });
    const field = page.locator('[data-testid="vod-url-input"]');
    await field.waitFor();
    same(
      await field.evaluate((input: HTMLInputElement) => [input.value, document.activeElement === input, input.selectionStart, input.selectionEnd]),
      [videoUrl(VIDEO), true, 0, videoUrl(VIDEO).length],
      'the address field on the landing: its text, whether it has the focus, and what is selected',
    );
    // The address waits selected, so Enter loads it again.
    await page.keyboard.press('Enter');
    await page.locator('[data-testid="aurora-workspace"]').waitFor();
    const names = await songNames(page);
    same([names.length, names[7]], [8, 'Gate Left Song'], 'how many songs, and the name of the eighth');
  });
}

// --- 7. The keys after a click ----------------------------------------------------------------------------

const timeLabel = (page: Page, which: '開始' | '結束') =>
  page.locator(`button[aria-label^="第 1 首${which}時間"]`).getAttribute('aria-label');

const setPlayerTime = (page: Page, seconds: number): Promise<void> =>
  page.evaluate((time) => {
    (window as unknown as PlayerWindow).__gate.time = time;
  }, seconds);

async function keysAfterAClick(env: Env): Promise<void> {
  await onAurora(env, { songs: SEVEN }, async (page) => {
    await openWorkspace(env, page);
    await setPlayerTime(page, 900);
    await page.click('[data-testid="set-start-button"]');
    await eventually(() => timeLabel(page, '開始'), '第 1 首開始時間 0:15:00', 'the start after 設定開始');
    await setPlayerTime(page, 1000);
    await page.keyboard.press('m');
    await eventually(() => timeLabel(page, '結束'), '第 1 首結束時間 0:16:40', 'the end after m');

    // With the form open the keys are not the page's: not with the focus on its heading, nor on its plain text.
    await openForm(page);
    await page.keyboard.press('a');
    await page.locator('dialog[open] p', { hasText: '首歌曲的時間戳' }).click();
    await page.keyboard.press('a');
    await sleep(300);
    same(await rows(page).count(), 7, 'the songs after a under the form');
    // The key itself works: it adds a song as soon as the form is gone.
    await closeDialog(page);
    await page.keyboard.press('a');
    await eventually(() => rows(page).count(), 8, 'the songs after a once the form is closed');
  });
}

/** A closed picker takes a letter as a search in its names: a would choose Another Gate, and start no song. */
async function keysAfterAChoice(env: Env): Promise<void> {
  await onAurora(env, {}, async (page) => {
    await openWorkspace(env, page);
    const picker = page.locator('select[aria-label="選擇 VTuber"]');
    const place = await centre(picker);
    await page.mouse.click(place.x, place.y);
    await picker.selectOption('gate-one');
    await setPlayerTime(page, 900);
    await page.keyboard.press('a');
    await setPlayerTime(page, 1000);
    await page.keyboard.press('m');
    await sleep(300);
    same([await rows(page).count(), await picker.inputValue()], [1, 'gate-one'], 'the songs after a, and the VTuber');
    same(
      [await timeLabel(page, '開始'), await timeLabel(page, '結束')],
      ['第 1 首開始時間 0:15:00', '第 1 首結束時間 0:16:40'],
      'the start after a and the end after m',
    );
  });
}

/** A press on the video leaves the keys with the player. The page has them again after one on an empty place of its own. */
async function keysAfterTheVideo(env: Env): Promise<void> {
  await onAurora(env, { songs: SEVEN }, async (page) => {
    await openWorkspace(env, page);
    await setPlayerTime(page, 900);
    const player = await centre(page.locator('[data-testid="aurora-workspace"] iframe'));
    await page.mouse.click(player.x, player.y);
    await eventually(() => page.evaluate(() => (window as unknown as PlayerWindow).__gate.presses), 1, 'the presses that reached the player');
    must(await page.evaluate(() => document.activeElement?.tagName === 'IFRAME'), 'the player does not have the focus, so this says nothing');
    const main = await page.locator('#main').boundingBox();
    must(main !== null, '#main has no box');
    const place = { x: main.x + 2, y: main.y + 2 };
    must(!(await liesAt(page, place, 'button, a, input, select, .card')), 'the corner of #main is not empty');
    await page.mouse.click(place.x, place.y);
    await page.keyboard.press('t');
    await eventually(() => timeLabel(page, '開始'), '第 1 首開始時間 0:15:00', 'the start after a press on the video, one on the page and t');
  });
}

// --- 8. A press on the dimmed player ------------------------------------------------------------------------

async function pressOnTheDimmedPlayer(env: Env): Promise<void> {
  await onAurora(env, { viewport: { width: 859, height: 900 }, songs: SEVEN }, async (page) => {
    await openWorkspace(env, page);
    const frame = await page.locator('[data-testid="aurora-workspace"] iframe').boundingBox();
    await page.click('.menu-btn');
    const sheet = await page.locator('#nav-sheet').boundingBox();
    must(frame !== null && sheet !== null, 'the player or the 選單 sheet has no box');
    // A place on the player below the sheet, which only the dim lies over.
    const place = { x: frame.x + frame.width / 2, y: (sheet.y + sheet.height + frame.y + frame.height) / 2 };
    must(place.y > sheet.y + sheet.height && place.y < frame.y + frame.height, 'the sheet covers all of the player');
    const got = () => page.evaluate(() => {
      const gate = (window as unknown as PlayerWindow).__gate;
      return [gate.presses, gate.playing];
    });
    await page.mouse.click(place.x, place.y);
    await eventually(() => page.locator('#nav-sheet').isVisible(), false, 'the 選單 sheet after a press on the player');
    await sleep(300);
    same(await got(), [0, false], 'the presses that reached the player, and whether it plays');
    // The same press reaches the player once the sheet is gone.
    await page.mouse.click(place.x, place.y);
    await eventually(got, [1, true], 'the presses that reached the player, and whether it plays, with the sheet gone');
  });
}

// --- 9. The look --------------------------------------------------------------------------------------------

/** The widths of the look, each in a window of a usual height for it. */
const WIDTHS = [
  { viewport: { width: 1440, height: 900 }, blur: true },
  { viewport: { width: 1024, height: 768 }, blur: null },
  { viewport: PHONE, blur: false },
] as const;

/**
 * Waits for the web fonts that the view needs. Until they are in, a fallback lays the page out a pixel or so apart,
 * which is enough to make two heights of one page differ.
 */
async function fontsAreIn(page: Page): Promise<void> {
  await page.evaluate(async () => {
    // A face is asked for only as the page is laid out with it.
    document.body.getBoundingClientRect();
    await document.fonts.ready;
  });
}

/**
 * What is wrong with the page as it stands, with `songs` songs in its list: whether anything scrolls sideways, whether a
 * card blurs where it should not (or not where it should), and whether the list shows a start and an end for each song,
 * none of them wrapped or cut off.
 */
async function lookProblems(page: Page, blur: boolean | null, songs: number): Promise<string[]> {
  await fontsAreIn(page);
  return page.evaluate(([wantBlur, count]) => {
    const problems: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth) problems.push(`the page scrolls sideways: ${root.scrollWidth}px in ${root.clientWidth}px`);
    for (const element of document.querySelectorAll('body *')) {
      const overflow = getComputedStyle(element).overflowX;
      if ((overflow === 'auto' || overflow === 'scroll') && element.scrollWidth > element.clientWidth + 1) {
        problems.push(`<${element.tagName.toLowerCase()} class="${element.getAttribute('class')}"> scrolls sideways`);
      }
    }
    const cards = [...document.querySelectorAll('.card')];
    if (cards.length === 0) problems.push('there is no card');
    if (wantBlur !== null && cards.some((card) => getComputedStyle(card).backdropFilter.includes('blur') !== wantBlur)) {
      problems.push(wantBlur ? 'a card does not blur' : 'a card blurs');
    }
    const times = document.querySelectorAll<HTMLElement>('[data-testid="song-row"] button[aria-label*="時間"]');
    // What follows says nothing of a time that is not found.
    if (times.length !== 2 * count) problems.push(`the list shows ${times.length} times for ${count} songs`);
    for (const time of times) {
      const box = time.closest<HTMLElement>('[data-testid="song-list-editor"]')!;
      const range = document.createRange();
      range.selectNodeContents(time);
      const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
      const text = range.getBoundingClientRect();
      const own = time.getBoundingClientRect().left + time.clientLeft;
      const list = box.getBoundingClientRect().left + box.clientLeft;
      if (lines.size !== 1) problems.push(`the time ${time.textContent} wraps`);
      else if (text.left < Math.max(own, list) - 0.5 || text.right > Math.min(own + time.clientWidth, list + box.clientWidth) + 0.5) {
        problems.push(`the time ${time.textContent} is cut off`);
      }
    }
    return problems;
  }, [blur, songs] as const);
}

async function theLook(env: Env): Promise<void> {
  const problems: string[] = [];
  for (const colorScheme of ['light', 'dark'] as const) {
    await onAurora(env, { colorScheme, songs: SEVEN_LONG }, async (page) => {
      await open(page, aurora(env));
      for (const view of ['landing', 'workspace'] as const) {
        if (view === 'workspace') await loadVideo(page);
        for (const { viewport, blur } of WIDTHS) {
          await page.setViewportSize(viewport);
          const found = await lookProblems(page, blur, view === 'workspace' ? SEVEN_LONG.length : 0);
          problems.push(...found.map((problem) => `${colorScheme} ${view} at ${viewport.width}px: ${problem}`));
        }
      }
      must((await rows(page).count()) === 7, 'the workspace does not hold the seven songs');
    });
  }

  // Fifty songs: the list scrolls in its own box, and the page is no higher than with seven.
  await onAurora(env, { viewport: WIDTHS[0].viewport, songs: SEVEN_LONG }, async (page) => {
    await seed(page, env, FIFTY_VIDEO, FIFTY);
    await openWorkspace(env, page);
    const height = async (): Promise<number> => {
      await fontsAreIn(page);
      return page.evaluate(() => document.documentElement.scrollHeight);
    };
    const withSeven = await height();
    await page.locator('button', { hasText: '換一部影片' }).click();
    await loadVideo(page, FIFTY_VIDEO);
    await eventually(() => rows(page).count(), 50, 'the songs of the second video');
    const box = await page.locator('[data-testid="song-list-editor"]').evaluate((list) => {
      list.scrollTop = list.scrollHeight;
      const last = list.querySelector('tbody tr:last-child')!.getBoundingClientRect();
      return {
        overflow: getComputedStyle(list).overflowY,
        scrolls: list.scrollHeight > list.clientHeight + 100,
        lastInSight: last.bottom <= list.getBoundingClientRect().bottom + 0.5,
      };
    });
    same(box, { overflow: 'auto', scrolls: true, lastInSight: true }, "the list's box with fifty songs");
    const withFifty = await height();
    must(withFifty <= withSeven, `the page is ${withFifty}px high with fifty songs, ${withSeven}px with seven`);
  });
  must(problems.length === 0, problems.slice(0, 6).join('; '));
}

// --- 10. The receipt over another dialog ------------------------------------------------------------------

async function receiptOverAnotherDialog(env: Env): Promise<void> {
  const answer = held();
  const submit = async (): Promise<Reply> => {
    await answer.released;
    return { status: 201, json: { id: SUBMISSION, kind: 'new' } };
  };
  const typed = '0:01:00 Gate Typed Song / Gate Artist';
  await onAurora(env, { songs: SEVEN, submit }, async (page, calls) => {
    await openWorkspace(env, page);
    await openForm(page);
    await dialogButton(page, '確認提交').click();
    await until(() => calls.submit.length === 1, 'submission');
    await dialogButton(page, '取消').click();
    await dialogSettles();
    await page.click('[data-testid="import-button"]');
    await dialogSettles();
    await page.keyboard.type(typed);
    answer.release();
    await page.locator('dialog[open] code').waitFor();
    same(
      await page.evaluate(() => {
        const heading = document.activeElement!;
        const box = heading.getBoundingClientRect();
        const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return [heading.tagName, heading.textContent, heading.contains(top)];
      }),
      ['H2', '已送出，等待審核', true],
      'what has the focus, and whether it lies on top',
    );
    await dialogSettles();
    await page.keyboard.press('Escape');
    await eventually(() => page.locator('dialog[open] h2').allTextContents(), ['匯入時間戳'], 'the dialogs after one Escape');
    const text = page.locator('[data-testid="paste-import-textarea"]');
    same(
      await text.evaluate((field: HTMLTextAreaElement) => [field.value, document.activeElement === field]),
      [typed, true],
      'the text typed into the import, and whether it has the focus',
    );
  });
}

// --- 11. A warning and a question only when the browser refuses to save -----------------------------------

async function onlyWithoutStorage(env: Env): Promise<void> {
  const warning = '這個瀏覽器無法自動保存，離開前請先匯出文字。';
  const note = (page: Page) => page.locator('.note.tone-warn').allTextContents();
  const question = (page: Page) => page.locator('.confirm-pop p').allTextContents();
  const leaveTheVideo = (page: Page) => page.locator('button', { hasText: '換一部影片' }).click();

  // Every write is refused.
  await onAurora(env, {}, async (page) => {
    await page.addInitScript((origin) => {
      if (location.origin !== origin) return;
      Storage.prototype.setItem = () => {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      };
    }, aurora(env));
    await openWorkspace(env, page);
    await page.click('[data-testid="add-song-button"]');
    await eventually(() => note(page), [warning], 'the warning');
    await leaveTheVideo(page);
    const asked = '這份歌單沒有存進瀏覽器，換影片後就不見了。要換嗎？';
    await eventually(() => question(page), [asked], 'the question before leaving the video');
    await dialogSettles();
    await page.locator('.confirm-pop button', { hasText: '取消' }).click();
    const opened = nextDialog(page, 3000);
    await page.close({ runBeforeUnload: true });
    const dialog = await opened;
    must(dialog?.type() === 'beforeunload', `closing the page raised ${dialog?.type() ?? 'no'} dialog, expected beforeunload`);
    await dialog.accept();
  });

  // Storage takes them: nothing to warn of, and nothing to ask.
  await onAurora(env, {}, async (page) => {
    await openWorkspace(env, page);
    await page.click('[data-testid="add-song-button"]');
    await until(async () => (await storedNames(page)).length === 1, 'saved list');
    same(await note(page), [], 'the warning');
    await leaveTheVideo(page);
    await eventually(
      async () => [await question(page), await page.locator('[data-testid="vod-url-input"]').count()],
      [[], 1],
      'the question, and the address field of the landing, after 換一部影片',
    );
    await page.keyboard.press('Enter');
    await page.locator('[data-testid="aurora-workspace"]').waitFor();
    // Closed with an edit that is not saved yet: the page saves it as it goes, and does not ask.
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.type());
      void dialog.accept();
    });
    const closed = new Promise<void>((resolve) => page.once('close', () => resolve()));
    await writeAndPress(page, 'input[aria-label="第 1 首歌曲名稱"]', 'Gate Closing Song');
    await page.close({ runBeforeUnload: true });
    await Promise.race([closed, sleep(1000)]);
    same(dialogs, [], 'dialogs as the page closed');
    const away = await storageAway(env, page);
    mustHaveLeftInTime(away.get(LEFT_AFTER));
    same(namesIn(away.get(SAVED_LIST)), ['Gate Closing Song'], 'the saved list once the page had closed');
  });
}

// --- 12. The form on a phone ------------------------------------------------------------------------------

const inside = (inner: Box, outer: Box): boolean =>
  inner.x >= outer.x - 0.5 &&
  inner.y >= outer.y - 0.5 &&
  inner.x + inner.width <= outer.x + outer.width + 0.5 &&
  inner.y + inner.height <= outer.y + outer.height + 0.5;

const boxText = (box: Box): string => `x ${box.x}–${box.x + box.width}, y ${box.y}–${box.y + box.height}`;

/** The stand-in's widget outside its slot, and anything in the form that scrolls sideways. */
function widgetProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const slot = document.querySelector('[data-testid="turnstile-slot"]')!.getBoundingClientRect();
    const widget = document.querySelector('[data-gate-widget]')!.getBoundingClientRect();
    if (widget.left < slot.left - 0.5 || widget.top < slot.top - 0.5 || widget.right > slot.right + 0.5 || widget.bottom > slot.bottom + 0.5) {
      problems.push(`the widget (${widget.width}x${widget.height}) does not stay inside its slot (${slot.width}x${slot.height})`);
    }
    for (const element of document.querySelectorAll('dialog[open], dialog[open] *')) {
      const overflow = getComputedStyle(element).overflowX;
      if ((overflow === 'auto' || overflow === 'scroll') && element.scrollWidth > element.clientWidth + 1) {
        problems.push(`<${element.tagName.toLowerCase()} class="${element.getAttribute('class')}"> scrolls sideways`);
      }
    }
    return problems;
  });
}

async function formOnAPhone(env: Env): Promise<void> {
  // Cloudflare's own widget: the compact one where the window is narrow, the full one else.
  for (const { viewport, size } of [
    { viewport: { width: 320, height: 640 }, size: [150, 140] },
    { viewport: PHONE, size: [300, 65] },
  ]) {
    const where = `${viewport.width}x${viewport.height}`;
    await onAurora(env, { viewport, songs: SEVEN, realTurnstile: true }, async (page, calls) => {
      await openWorkspace(env, page);
      await openForm(page);
      must(await turnstileCompleted(page), `${where}: ${TURNSTILE_NEEDED}; Aurora needs VITE_TURNSTILE_SITE_KEY=1x00000000000000000000AA`);
      // Turnstile mounts its iframe in a closed shadow root, so no selector finds it; the frame tree does.
      const frame = page.frames().find((f) => f.url().startsWith('https://challenges.cloudflare.com/'));
      must(frame !== undefined, `${where}: no frame with a https://challenges.cloudflare.com/ URL`);
      const element = await frame.frameElement();
      await element.scrollIntoViewIfNeeded();
      const widget = await element.boundingBox();
      const slot = await page.locator('[data-testid="turnstile-slot"]').boundingBox();
      const body = await page.locator('dialog[open] .overflow-y-auto').boundingBox();
      must(widget !== null && slot !== null && body !== null, `${where}: the widget, its slot or the dialog's body has no box`);
      // Its frame takes no more than the slot's width, so in a slot that is too narrow it is inside and cut off.
      same([Math.round(widget.width), Math.round(widget.height)], size, `${where}: the size of the widget`);
      must(inside(widget, slot), `${where}: the widget (${boxText(widget)}) is not inside its slot (${boxText(slot)})`);
      must(inside(widget, body), `${where}: the widget (${boxText(widget)}) is not inside the dialog's body (${boxText(body)})`);
      await dialogButton(page, '確認提交').click();
      await eventually(() => page.locator('dialog[open] code').allTextContents(), [SUBMISSION], `${where}: the ID on the receipt`);
      must(Boolean(calls.submit[0]?.turnstile_token), `${where}: the submission carried no token`);
    });
  }

  // The window turns after the form has chosen its widget's size.
  const upright = { width: 360, height: 640 };
  await onAurora(env, { viewport: upright, songs: SEVEN }, async (page) => {
    await openWorkspace(env, page);
    await openForm(page);
    await page.locator('[data-gate-widget]').waitFor();
    for (const viewport of [upright, { width: 640, height: 360 }, upright]) {
      await page.setViewportSize(viewport);
      await eventually(() => widgetProblems(page), [], `the form at ${viewport.width}x${viewport.height}`);
    }
  });
}

// --- 13. A second press ----------------------------------------------------------------------------------

async function doublePressOpens(env: Env): Promise<void> {
  await onAurora(env, { viewport: { width: 1440, height: 980 }, songs: SEVEN }, async (page) => {
    await openWorkspace(env, page);
    await page.selectOption('select[aria-label="選擇 VTuber"]', 'gate-one');
    for (const [testId, name] of [
      ['submit-to-nova-button', '提交到 Nova'],
      ['import-button', '貼上匯入'],
      ['export-button', '匯出文字'],
    ]) {
      const place = await centre(page.locator(`[data-testid="${testId}"]`));
      const second = await doubleClick(page, place);
      await sleep(300);
      same(await page.locator('dialog[open]').count(), 1, `the dialogs after a double click on ${name}, ${second}`);
      must(await liesAt(page, place, 'dialog button[aria-label*="背景"]'), `${name}: the second press does not fall on the dim, so it says nothing`);
      await closeDialog(page);
    }
  });
}

async function secondPressOnTheReceipt(env: Env): Promise<void> {
  for (const viewport of [{ width: 390, height: 664 }, { width: 360, height: 640 }]) {
    const where = `${viewport.width}x${viewport.height}`;
    await onAurora(env, { viewport, songs: SEVEN }, async (page) => {
      await openWorkspace(env, page);
      await openForm(page);
      const place = await centre(dialogButton(page, '確認提交'));
      const pressed = Date.now();
      await page.mouse.click(place.x, place.y);
      await page.locator('dialog[open] code').waitFor();
      await sleep(100);
      must(await liesAt(page, place, 'dialog a, dialog button'), `${where}: nothing of the receipt to press lies where 確認提交 was`);
      await page.mouse.click(place.x, place.y);
      const after = `${Date.now() - pressed} ms after the first press`;
      await sleep(500);
      same(
        [new URL(page.url()).origin, await page.locator('dialog[open] code').allTextContents()],
        [aurora(env), [SUBMISSION]],
        `${where}: the page and the receipt after a second press ${after}`,
      );
    });
  }
}

/** A double click on the import's 取消, under which 新增下一首 lies: it closes the import, and adds no song. */
async function pressCancelTwice(env: Env, times: { pause?: number; hold?: number }): Promise<void> {
  await onAurora(env, { viewport: { width: 1440, height: 980 }, songs: SEVEN }, async (page) => {
    await openWorkspace(env, page);
    const add = await page.locator('[data-testid="add-song-button"]').boundingBox();
    await page.click('[data-testid="import-button"]');
    await dialogSettles();
    const cancel = await dialogButton(page, '取消').boundingBox();
    must(add !== null && cancel !== null, '新增下一首 or 取消 has no box');
    const place = overlapCentre(add, cancel);
    must(place !== null, '取消 does not lie over 新增下一首, so this says nothing');
    const second = await doubleClick(page, place, times);
    await sleep(300);
    same(
      [await page.locator('dialog[open]').count(), await rows(page).count()],
      [0, 7],
      `the dialogs and the songs after a double click on 取消, ${second}`,
    );
    must(await liesAt(page, place, '[data-testid="add-song-button"]'), 'something lies over 新增下一首 where 取消 was');
    // A second later the press counts.
    await sleep(1000);
    await page.mouse.click(place.x, place.y);
    await eventually(() => rows(page).count(), 8, 'the songs after a press on 新增下一首 a second later');
  });
}

const doublePressCloses = (env: Env): Promise<void> => pressCancelTwice(env, {});
/** The second press goes down within the half second in which one is dropped, and comes up after it. */
const slowPressCloses = (env: Env): Promise<void> => pressCancelTwice(env, { pause: 250, hold: 350 });

// --- 14. A late refusal -----------------------------------------------------------------------------------

async function lateRefusal(env: Env): Promise<void> {
  const answer = held();
  const submit = async (): Promise<Reply> => {
    await answer.released;
    return { status: 400, json: { error: 'Gate refusal' } };
  };
  const refusal = `Gate One · ${VIDEO_TITLE}：Gate refusal`;
  await onAurora(env, { songs: SEVEN, submit }, async (page, calls) => {
    await openWorkspace(env, page);
    await openForm(page);
    await dialogButton(page, '確認提交').click();
    await until(() => calls.submit.length === 1, 'submission');
    await dialogButton(page, '取消').click();
    await page.selectOption('select[aria-label="選擇 VTuber"]', 'gate-two');
    answer.release();
    // Under the workspace head: the form is closed, and the page has no dialog.
    await eventually(() => page.locator('#main [role="alert"]').allTextContents(), [refusal], 'the refusal under the head');
    await dialogSettles();
    await page.click('[data-testid="submit-to-nova-button"]');
    await page.locator('dialog[open]').waitFor();
    same(await page.locator('[role="alert"]').allTextContents(), [], 'alerts as the form opens');
    await closeDialog(page);
    same(await page.locator('[role="alert"]').allTextContents(), [], 'alerts once the form is closed again');
  });
}

// --- 15. A button that is pressed again and again -------------------------------------------------------------

/**
 * While rows change place Chrome may hold one that is in view where it was, and scroll the page after it: the next press
 * on the same spot would come to 新增下一首.
 */
async function moveUpStaysUnderTheFinger(env: Env): Promise<void> {
  const twelve = Array.from({ length: 12 }, (_, index) => song(index + 1, index * 400, index * 400 + 180));
  await onAurora(env, { viewport: PHONE, songs: twelve }, async (page) => {
    await openWorkspace(env, page);
    await rows(page).last().locator('button').first().click();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const place = await centre(page.locator('#main button', { hasText: /^上移$/ }));
    for (let press = 0; press < 9; press += 1) await page.mouse.click(place.x, place.y);
    const names = await songNames(page);
    same([names.length, names.indexOf('Gate Song 12') + 1], [12, 3], 'the songs, and the place of the twelfth after nine presses on 上移');
  });
}

/** A question opens under the button that asks it. Were the page to move then, a double tap would come to its answer. */
async function clearStaysUnderTheFinger(env: Env): Promise<void> {
  await onAurora(env, { viewport: PHONE, songs: SEVEN }, async (page) => {
    await openWorkspace(env, page);
    const clear = page.locator('#main button', { hasText: /^清除$/ });
    await clear.scrollIntoViewIfNeeded();
    const second = await doubleClick(page, await centre(clear));
    await sleep(300);
    same(
      [await page.locator('[role="alertdialog"]').count(), await rows(page).count()],
      [1, 7],
      `the questions and the songs after a double click on 清除, ${second}`,
    );
  });
}

/**
 * Near the lower edge the page does move, to show the whole question, and its 清除 can come to lie where the button that
 * asked was: on a phone held sideways, above all. A finger that taps twice there asks, and no more.
 */
async function clearTwiceNearTheLowerEdge(env: Env): Promise<void> {
  await onAurora(env, { viewport: PHONE_ON_ITS_SIDE, touch: true, songs: SEVEN }, async (page) => {
    await openWorkspace(env, page);
    const clear = page.locator('#main button', { hasText: /^清除$/ });
    const question = page.locator('[role="alertdialog"]');
    // Counted as they come: a browser gives a tap to a button that is only near the finger, too.
    const taps = await page.evaluateHandle(() => {
      const seen = { onTheAnswer: 0 };
      window.addEventListener(
        'pointerdown',
        (event) => {
          if ((event.target as Element).closest('.confirm-pop .btn-primary')) seen.onTheAnswer += 1;
        },
        true,
      );
      return seen;
    });
    for (let above = 84; above >= 60; above -= 2) {
      await clear.evaluate((button, top) => window.scrollBy(0, button.getBoundingClientRect().top - top), PHONE_ON_ITS_SIDE.height - above);
      const { x, y } = await centre(clear);
      const tapped = Date.now();
      await page.touchscreen.tap(x, y);
      await sleep(100);
      const second = Date.now() - tapped;
      await page.touchscreen.tap(x, y);
      await sleep(100);
      same(
        [await question.count(), await rows(page).count()],
        [1, 7],
        `the questions and the songs after two taps on 清除, its top ${above} px above the lower edge, the second ${second} ms after the first`,
      );
      await page.keyboard.press('Escape');
      await question.waitFor({ state: 'detached' });
    }
    must((await taps.evaluate((seen) => seen.onTheAnswer)) > 0, 'no second tap came to the 清除 of the question, so this says nothing');
  });
}

export const AURORA_SCENARIOS: Scenario[] = [
  { name: 'aurora 1 theme without a flash, and no console error', run: themeWithoutFlash },
  { name: 'aurora 2 nav round trip keeps the draft of /vod', run: draftSurvivesTheTrip },
  { name: "aurora 3 the receipt's link adds the submission to 我的提交", run: receiptTracksOnNova },
  { name: 'aurora 4 fields on a phone: 16 px text, with the placeholders and the one-line heights of a desktop', run: auroraFieldsOnAPhone },
  { name: 'aurora 5 an edit just before leaving is kept', run: lastEditIsKept },
  { name: 'aurora 6 換一部影片 and back', run: leaveTheVideoAndReturn },
  { name: 'aurora 7 the keys after a click, and none under a dialog', run: keysAfterAClick },
  { name: 'aurora 7b the keys after a VTuber is chosen with the mouse', run: keysAfterAChoice },
  { name: 'aurora 7c the keys after a press on the video and one on the page', run: keysAfterTheVideo },
  { name: 'aurora 8 a press on the dimmed player only closes the 選單 sheet', run: pressOnTheDimmedPlayer },
  { name: 'aurora 9 the look at 1440, 1024 and 390 px in both themes', run: theLook },
  { name: 'aurora 10 the receipt over another dialog', run: receiptOverAnotherDialog },
  { name: 'aurora 11 a warning and a question only when the browser refuses to save', run: onlyWithoutStorage },
  { name: 'aurora 12 the form on a phone, with its widget', run: formOnAPhone },
  { name: 'aurora 13 a double press on a button that opens a dialog leaves it open', run: doublePressOpens },
  { name: 'aurora 13b a second press where 確認提交 was leaves the receipt', run: secondPressOnTheReceipt },
  { name: 'aurora 13c a double press on the import’s 取消 does not reach 新增下一首 under it', run: doublePressCloses },
  { name: 'aurora 13d a slow second press on the import’s 取消 does not reach it either', run: slowPressCloses },
  { name: 'aurora 14 a late refusal names what was sent, until the form opens', run: lateRefusal },
  { name: 'aurora 15 上移 stays under the finger that presses it', run: moveUpStaysUnderTheFinger },
  { name: 'aurora 15b so does 清除 as it asks', run: clearStaysUnderTheFinger },
  { name: 'aurora 15c two taps on 清除 near the lower edge ask, and no more', run: clearTwiceNearTheLowerEdge },
];
