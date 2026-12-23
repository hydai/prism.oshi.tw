/**
 * `/status` in the browser (../src/client/status-list and ../src/client/mine), run in happy-dom on the
 * page renderStatusPage serves: the view, the search, the chips and paging of 所有提交, and the 我的提交
 * card with its `?track=` link, its 加入 field, its 移除 and its 顯示全部.
 */
import { DEFAULT_TOOL_ORIGINS } from '../../shared/web/tool-nav';
import { renderStatusPage, type VodFilter, type VtuberFilter } from '../src/status-page';
import type { AdminStreamSummary, SubmissionSummary, VodSubmissionSummary } from '../src/types';
import { all, assert, byId, checkFieldText, must, pageRunner, recordTimers, runTests, type Doc, type El } from './dom-helpers';
import type { LoadedPage, LoadPageOptions, PageWindow } from './page-dom';

const STATUS_URL = 'https://nova.oshi.tw/status';
const HOSTILE = '<img src=x onerror=alert(1)>';
const SEKI_AVATAR = 'https://yt3.ggpht.com/seki=s96';

// Videos, 11 characters each. CDEF has two submissions: the archived one and a correction of it.
const ABCD = 'abcdefghijk';
const BCDE = 'bcdefghijkl';
const CDEF = 'cdefghijklm';
const ARCHIVED_ONLY = 'defghijklmn';
const EFGH = 'efghijklmno';

const MISS = '列表裡找不到這筆提交。剛送出的提交，約一分鐘後才會出現在列表。';
const EMPTY_MINE = '你在這個瀏覽器送出的提交會列在這裡，也可以用下面的欄位加入追蹤。';
const FULL = '我的提交已滿 30 筆，先移除不需要的再加入。';
const REFUSED = '這個瀏覽器無法在本機記下這筆提交。';

const RECOMMENDATIONS: SubmissionSummary[] = [
  { id: 'sub-aaaa0001', slug: 'seki', display_name: '汐Seki', avatar_url: SEKI_AVATAR, status: 'approved', submitted_at: '2026-11-05T21:14:00.000Z', reviewed_at: '2026-11-09T20:02:00.000Z', reviewer_note: '' },
  { id: 'sub-bbbb0002', slug: 'abei', display_name: '阿北Abei', avatar_url: '', status: 'rejected', submitted_at: '2026-10-01T08:00:00.000Z', reviewed_at: '2026-10-02T09:00:00.000Z', reviewer_note: '不是 VTuber 頻道' },
];

function vod(
  id: string,
  slug: string,
  videoId: string,
  title: string,
  status: VodSubmissionSummary['status'],
  submitted: string,
  changes: Partial<VodSubmissionSummary> = {},
): VodSubmissionSummary {
  return {
    id,
    streamer_slug: slug,
    video_id: videoId,
    stream_title: title,
    stream_date: '2026-12-01',
    status,
    submitted_at: submitted,
    reviewed_at: status === 'pending' ? null : '2026-12-22T09:00:00.000Z',
    reviewer_note: '',
    kind: 'new',
    song_count: 11,
    ...changes,
  };
}

/** A VOD waiting, approved, archived (vod-0123abcd), rejected with a reason, and a correction. */
const VODS: VodSubmissionSummary[] = [
  vod('vod-11111111', 'seki', ABCD, '【歌回】一人分飾兩角', 'pending', '2026-12-21T17:05:00.000Z'),
  vod('vod-44444444', 'gabu', CDEF, '挑戰只唱三個字的歌', 'pending', '2026-12-20T23:56:00.000Z', { kind: 'correction', song_count: 12 }),
  vod('vod-22222222', 'seki', BCDE, '四個字歌回', 'approved', '2026-12-17T01:12:00.000Z', { song_count: 13 }),
  vod('vod-0123abcd', 'gabu', CDEF, '挑戰只唱三個字的歌', 'approved', '2026-12-09T00:31:00.000Z'),
  vod('vod-33333333', 'gabu', EFGH, '請告訴我大家喜歡的歌', 'rejected', '2026-11-28T20:33:00.000Z', { song_count: 16, reviewer_note: '時間戳與影片對不上' }),
];

/** The archived VODs: the one vod-0123abcd stands for, and one that no submission stands for. */
const STREAMS: AdminStreamSummary[] = [
  { id: 'adm-1', streamer_id: 'gabu', video_id: CDEF, title: '挑戰只唱三個字的歌', date: '2026-12-08', status: 'approved', created_at: '2026-12-09T00:00:00.000Z', song_count: 11 },
  { id: 'adm-2', streamer_id: 'seki', video_id: ARCHIVED_ONLY, title: '只有收錄的歌回', date: '2026-04-26', status: 'approved', created_at: '2026-04-27T00:00:00.000Z', song_count: 7 },
];

interface Fixture {
  vtuber?: VtuberFilter;
  vod?: VodFilter;
  recommendations?: SubmissionSummary[];
  vods?: VodSubmissionSummary[];
  streams?: AdminStreamSummary[];
}

function render({ vtuber = 'all', vod: vodFilter = 'all', recommendations = RECOMMENDATIONS, vods = VODS, streams = STREAMS }: Fixture = {}): string {
  return renderStatusPage(recommendations, vods, streams, { vtuber, vod: vodFilter }, 'N', DEFAULT_TOOL_ORIGINS);
}

const PAGE = render();

type Setup = Partial<Omit<LoadPageOptions, 'url'>> & { html?: string; query?: string };
type Timers = Array<{ run: () => void; delay: number }>;

/**
 * Loads the status page at `/status<query>` and runs `run` on it. The timers the page arms while it
 * loads are recorded, not run, and `run` gets them: a test that wants one to fire runs it. A form the
 * page does not take over goes nowhere.
 */
async function onPage(setup: Setup, run: (page: LoadedPage, loadTimers: Timers) => void | Promise<void>): Promise<void> {
  const { html = PAGE, query = '', beforeScripts, ...options } = setup;
  let loadTimers: Timers = [];
  const record = (win: PageWindow): void => {
    loadTimers = recordTimers(win);
    beforeScripts?.(win);
  };
  await pageRunner(html, `${STATUS_URL}${query}`)({ ...options, beforeScripts: record }, async (page) => {
    // happy-dom would follow a form that nothing cancels: a real request.
    page.doc.addEventListener('submit', (event) => event.preventDefault());
    await run(page, loadTimers);
  });
}

// --- What is on the page -----------------------------------------------------------------------------

const one = (scope: El | Doc, selector: string): El => must(scope.querySelector(selector) as El | null, selector);
const within = (scope: El, selector: string): El[] => Array.from(scope.querySelectorAll(selector)) as El[];
const text = (element: El): string => element.textContent ?? '';

/** The rows of a table that the filters show, each by its ID, or by its video when it has none. */
const shownRows = (doc: Doc, table: 'vod' | 'vtuber'): string[] =>
  all(doc, `#${table}-table tbody tr[data-kind]`)
    .filter((row) => !row.hidden)
    .map((row) => row.getAttribute('data-id') ?? row.getAttribute('data-video') ?? '');

const rowCount = (doc: Doc, table: 'vod' | 'vtuber'): number => shownRows(doc, table).length;

const isShown = (element: El): boolean => element.closest('[hidden]') === null;

const chips = (doc: Doc, table: 'vod' | 'vtuber'): El[] => all(doc, `[data-chips-for="${table}"] a[data-chip-status]`);
const chip = (doc: Doc, table: 'vod' | 'vtuber', status: string): El => one(doc, `[data-chips-for="${table}"] a[data-chip-status="${status}"]`);
const counts = (doc: Doc, table: 'vod' | 'vtuber'): Record<string, string> =>
  Object.fromEntries(chips(doc, table).map((link) => [link.getAttribute('data-chip-status'), text(one(link, '.count'))]));
const currents = (doc: Doc, table: 'vod' | 'vtuber'): string[] =>
  chips(doc, table)
    .filter((link) => link.hasAttribute('aria-current'))
    .map((link) => `${link.getAttribute('data-chip-status')}=${link.getAttribute('aria-current')}`);

/** The rows of 我的提交, and one of them by its ID. */
const items = (doc: Doc): El[] => all(doc, '#mine-list > li');
const item = (doc: Doc, id: string): El => must(items(doc).find((li) => li.getAttribute('data-entry') === id), `the entry of ${id}`);
const entryIds = (doc: Doc): string[] => items(doc).map((li) => li.getAttribute('data-entry') ?? '');
const shownEntries = (doc: Doc): string[] => entryIds(doc).filter((id) => isShown(item(doc, id)));
const heading = (doc: Doc, id: string): string => text(one(item(doc, id), '.mine-title'));
const meta = (doc: Doc, id: string): string => text(one(item(doc, id), '.mine-meta'));
const notes = (doc: Doc, id: string): string[] => within(item(doc, id), '.mine-note').map(text);
const pills = (doc: Doc, id: string): string[] => within(item(doc, id), '.pill').map(text);
const removeButton = (doc: Doc, id: string): El => one(item(doc, id), `button[aria-label="從我的提交移除 ${id}"]`);
const linkNamed = (scope: El, label: string): El | undefined => within(scope, 'a').find((link) => text(link) === label);
const steps = (doc: Doc, id: string): El => one(item(doc, id), 'ol.steps');
const trackMessage = (doc: Doc): string => text(byId(doc, 'track-msg'));
const toasts = (doc: Doc): string[] => all(doc, '.toast span').map(text);
/** 顯示全部, and what it says while it shows. */
const showAll = (doc: Doc): El => byId(doc, 'mine-all');
const showAllSays = (doc: Doc): string | null => (isShown(showAll(doc)) ? text(showAll(doc)) : null);

// --- What a visitor does ------------------------------------------------------------------------------

function type(win: PageWindow, doc: Doc, value: string): void {
  const search = byId(doc, 'status-search') as El & { value: string };
  search.value = value;
  search.dispatchEvent(new win.Event('input', { bubbles: true }));
}

function choose(win: PageWindow, doc: Doc, slug: string): void {
  const select = byId(doc, 'vtuber-filter') as El & { value: string };
  select.value = slug;
  select.dispatchEvent(new win.Event('change', { bubbles: true }));
}

/** Clicks a link and says whether the page took the click over. Either way happy-dom is kept from following it. */
function tapLink(win: PageWindow, doc: Doc, link: El, init: Record<string, unknown> = {}): boolean {
  let taken = false;
  const guard = (event: any): void => {
    taken = event.defaultPrevented;
    event.preventDefault();
  };
  doc.addEventListener('click', guard);
  link.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
  doc.removeEventListener('click', guard);
  return taken;
}

const segment = (doc: Doc, view: 'vod' | 'vtuber'): El => one(doc, `#kind-seg button[data-kind-view="${view}"]`);

/** Types into 追蹤其他提交 and presses 加入. */
function lookUp(doc: Doc, value: string): void {
  (byId(doc, 'track-input') as El & { value: string }).value = value;
  one(byId(doc, 'track-form'), 'button[type="submit"]').click();
}

/** Runs the waits of half a second that the page has armed. */
const settle = (timers: Timers): void => timers.filter((timer) => timer.delay === 500).forEach((timer) => timer.run());

/** The page is shown: as it was loaded, or back from the back/forward cache (`persisted`). */
function pageShow(win: PageWindow, persisted: boolean): void {
  const event = new win.Event('pageshow');
  Object.defineProperty(event, 'persisted', { value: persisted });
  win.dispatchEvent(event);
}

/** A page clock that the test can move on. */
function movingClock() {
  let passed = 0;
  return {
    beforeScripts: (win: PageWindow): void => {
      const now = win.Date.now.bind(win.Date);
      win.Date.now = (): number => now() + passed;
    },
    pass: (ms: number): void => void (passed += ms),
  };
}

/** From now on the browser refuses to write the store, as when its storage is full. */
function refuseWrites(win: PageWindow): void {
  const storage = win.localStorage;
  const write = storage.setItem.bind(storage);
  // happy-dom ignores a plain assignment.
  Object.defineProperty(storage, 'setItem', {
    configurable: true,
    value: (key: string, value: string): void => {
      if (key === 'nova:mine') {
        throw new Error('QuotaExceededError');
      }
      write(key, value);
    },
  });
}

// --- What the browser keeps ---------------------------------------------------------------------------

/** An entry as the store holds it, stored ten minutes ago unless `changes` say otherwise. */
function entry(id: string, changes: Record<string, unknown> = {}) {
  return {
    id,
    kind: id.startsWith('vod-') ? 'vod' : 'vtuber',
    correction: false,
    addedAt: Date.now() - 600_000,
    source: 'own',
    vtuber: null,
    label: '',
    songCount: null,
    videoId: null,
    resend: null,
    resentAs: null,
    ...changes,
  };
}

const keeping = (...entries: unknown[]): Setup => ({ storage: { 'nova:mine': JSON.stringify(entries) } });
/** `count` entries sent from here, none of them in the page's list. */
const ownEntries = (count: number) => Array.from({ length: count }, (_, i) => entry(`vod-f00000${String(i).padStart(2, '0')}`));
const stored = (win: PageWindow): any[] => JSON.parse(win.localStorage.getItem('nova:mine') ?? '[]');

// --- The pure parts -----------------------------------------------------------------------------------

async function testQueryAndRowRules(): Promise<void> {
  await onPage({}, ({ win }) => {
    assert(win.normalizeStatusQuery('  HTTPS://nope ') === 'https://nope', 'trimmed and lowercased');
    assert(win.normalizeStatusQuery(`https://youtu.be/${ABCD}?si=x`) === ABCD, 'a YouTube URL becomes its video ID');
    assert(win.normalizeStatusQuery('https://www.youtube.com/watch?v=ABcd_-12345') === 'abcd_-12345', 'lowercased like the rows');
    const row = { kind: 'correction', status: 'pending', vtuber: 'seki', text: 'vod-1\nabc' };
    const match = (changes: Record<string, string>) => win.rowMatches(row, { view: 'vod', status: 'all', vtuber: '', q: '', ...changes });
    assert(match({}) === true, 'the VOD view holds corrections too');
    assert(match({ view: 'vtuber' }) === false, 'the VTuber view does not');
    assert(match({ status: 'approved' }) === false && match({ status: 'pending' }) === true, 'the status');
    assert(match({ vtuber: 'gabu' }) === false && match({ vtuber: 'seki' }) === true, 'the VTuber');
    assert(match({ q: 'bc' }) === true && match({ q: 'xyz' }) === false, 'the query, anywhere in the row’s text');
  });
}

// --- 所有提交 ------------------------------------------------------------------------------------------

async function testScriptShowsItsControls(): Promise<void> {
  await onPage({}, ({ doc }) => {
    assert(all(doc, '[data-js-only]').length > 0 && all(doc, '[data-js-only]').every((element) => !element.hidden), 'the controls that need a script show');
    assert(all(doc, '[data-no-js]').length > 0 && all(doc, '[data-no-js]').every((element) => element.hidden), 'what stands in for them goes');
    assert(isShown(byId(doc, 'vod-table')) && !isShown(byId(doc, 'vtuber-table')), 'one table at a time: the VOD one');
    assert(isShown(chip(doc, 'vod', 'all')) && !isShown(chip(doc, 'vtuber', 'all')), 'with its own chips');
    assert(currents(doc, 'vod').join() === 'all=true', '全部 is chosen, as a filter in place');
    assert(rowCount(doc, 'vod') === 6, 'every VOD row');
    assert(byId(doc, 'show-more').hidden, 'nothing more to show');
  });
}

async function testSearchByUrlAndId(): Promise<void> {
  await onPage({}, ({ win, doc }) => {
    type(win, doc, `https://www.youtube.com/watch?v=${ABCD}&t=5`);
    assert(shownRows(doc, 'vod').join() === 'vod-11111111', `only that video's rows (saw ${shownRows(doc, 'vod').join()})`);
    type(win, doc, `https://youtu.be/${CDEF}`);
    assert(shownRows(doc, 'vod').join() === 'vod-44444444,vod-0123abcd', 'both submissions of one video');
    type(win, doc, 'vod-0123abcd');
    assert(shownRows(doc, 'vod').join() === 'vod-0123abcd', 'an ID finds its row');
    type(win, doc, ' VOD-0123ABCD ');
    assert(shownRows(doc, 'vod').join() === 'vod-0123abcd', 'in any case, spaces aside');
    type(win, doc, '汐seki');
    assert(shownRows(doc, 'vod').join() === `vod-11111111,vod-22222222,${ARCHIVED_ONLY}`, 'a VTuber name finds that VTuber’s rows');
    type(win, doc, '');
    assert(rowCount(doc, 'vod') === 6, 'an emptied search shows all again');

    segment(doc, 'vtuber').click();
    type(win, doc, '阿北');
    assert(shownRows(doc, 'vtuber').join() === 'sub-bbbb0002', 'a recommendation is found by its name');
  });
}

async function testVtuberSelect(): Promise<void> {
  await onPage({}, ({ win, doc }) => {
    choose(win, doc, 'gabu');
    assert(shownRows(doc, 'vod').join() === 'vod-44444444,vod-0123abcd,vod-33333333', 'that VTuber’s rows');
    assert(counts(doc, 'vod').all === '3' && counts(doc, 'vod').approved === '0', 'and the chips count them');
    choose(win, doc, '');
    assert(rowCount(doc, 'vod') === 6, 'all VTubers again');
  });
}

async function testChipsAndCounts(): Promise<void> {
  await onPage({}, ({ win, doc }) => {
    assert(JSON.stringify(counts(doc, 'vod')) === JSON.stringify({ all: '6', pending: '2', approved: '1', admin_done: '2', rejected: '1' }), 'the counts of the whole table');
    assert(tapLink(win, doc, chip(doc, 'vod', 'rejected')), 'a plain click filters in place');
    assert(shownRows(doc, 'vod').join() === 'vod-33333333', 'only the rejected rows');
    assert(currents(doc, 'vod').join() === 'rejected=true', 'that chip alone is current');
    assert(win.location.href === STATUS_URL, 'and the address stays as it is');

    type(win, doc, 'seki');
    assert(rowCount(doc, 'vod') === 0, 'the search narrows the chosen status');
    assert(JSON.stringify(counts(doc, 'vod')) === JSON.stringify({ all: '3', pending: '1', approved: '1', admin_done: '1', rejected: '0' }), 'the counts follow the search');

    tapLink(win, doc, chip(doc, 'vod', 'all'));
    assert(rowCount(doc, 'vod') === 3 && currents(doc, 'vod').join() === 'all=true', '全部 lifts the status');
    const modified = [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }];
    for (const init of modified) {
      assert(!tapLink(win, doc, chip(doc, 'vod', 'pending'), init), `a click with ${JSON.stringify(init)} opens the link as usual`);
    }
    assert(currents(doc, 'vod').join() === 'all=true', 'and changes nothing here');
    assert(chip(doc, 'vod', 'pending').getAttribute('href') === '/status?vod=pending', 'the link is still the server’s');
  });
}

async function testServerFilteredChipsStayLinks(): Promise<void> {
  await onPage({ html: render({ vod: 'pending' }), query: '?vod=pending' }, ({ win, doc }) => {
    const before = JSON.stringify(counts(doc, 'vod'));
    assert(currents(doc, 'vod').join() === 'pending=page', 'the server marks its filter');
    assert(!tapLink(win, doc, chip(doc, 'vod', 'approved')), 'a chip stays a link');
    type(win, doc, 'seki');
    assert(shownRows(doc, 'vod').join() === 'vod-11111111', 'the search still works on the rows in the page');
    assert(JSON.stringify(counts(doc, 'vod')) === before, 'and the chips keep the server’s counts');
    assert(currents(doc, 'vod').join() === 'pending=page', 'as they were');
  });
}

async function testNoMatchAndClear(): Promise<void> {
  await onPage({}, ({ win, doc }) => {
    tapLink(win, doc, chip(doc, 'vod', 'approved'));
    choose(win, doc, 'gabu');
    assert(rowCount(doc, 'vod') === 0, 'gabu has nothing waiting to be archived');
    const noMatch = one(doc, '#vod-table tr.empty-row');
    assert(isShown(noMatch) && text(noMatch).includes('沒有符合的提交'), 'the table says so');
    assert(noMatch.getAttribute('role') === 'row' && one(noMatch, 'td').getAttribute('role') === 'cell', 'with its roles named, for the stacked phone layout');
    const clear = must(within(noMatch, 'button').find((button) => text(button) === '清除篩選'), 'the button 清除篩選');
    assert(clear.getAttribute('type') === 'button', 'which submits nothing');
    type(win, doc, 'x');
    clear.click();
    assert(rowCount(doc, 'vod') === 6, 'every row again');
    assert((byId(doc, 'status-search') as El & { value: string }).value === '', 'the search is emptied');
    assert((byId(doc, 'vtuber-filter') as El & { value: string }).value === '', 'so is the VTuber');
    assert(currents(doc, 'vod').join() === 'all=true', 'and the status is 全部');
    assert(!isShown(noMatch), 'the sentence goes');
    assert(doc.activeElement === one(doc, '#vod-table').closest('.table-wrap'), 'and focus moves to the table, not to nowhere');
  });
}

/** Where the server filtered a table, its other rows are not in the page: 清除篩選 is a link to them. */
async function testClearLeavesTheServerFilter(): Promise<void> {
  const cases = [
    [{ vod: 'pending' }, 'vod', '沒有這種東西', '/status'],
    [{ vtuber: 'rejected' }, 'vtuber', '沒有這種東西', '/status?view=vtuber'],
    [{ vtuber: 'approved', vod: 'pending' }, 'vod', '沒有這種東西', '/status?vtuber=approved&view=vod'],
    // No VTuber waits for review, so this table came with the server's own sentence and link, which the offer replaces.
    [{ vtuber: 'pending' }, 'vtuber', 'vod-0123abcd', '/status?view=vtuber'],
  ] as const;
  for (const [filters, view, query, href] of cases) {
    const at = `?${new URLSearchParams(filters).toString()}`;
    await onPage({ html: render(filters), query: at }, ({ win, doc }) => {
      type(win, doc, query);
      const shown = all(doc, `#${view}-table tr.empty-row`).filter((row) => !row.hidden);
      const clear = must(shown.flatMap((row) => within(row, 'a, button')).find((part) => text(part) === '清除篩選'), `清除篩選 at ${at}`);
      assert(clear.getAttribute('href') === href, `${at}: 清除篩選 leads out of the filter (saw ${clear.getAttribute('href')})`);
      assert(chip(doc, view, 'all').getAttribute('href') === href, `${at}: where 全部 leads`);
      assert(!tapLink(win, doc, clear), `${at}: and nothing stops the click`);
    });
  }
  await onPage({ html: render({ vod: 'pending' }), query: '?vod=pending' }, ({ win, doc }) => {
    segment(doc, 'vtuber').click();
    type(win, doc, '沒有這種東西');
    const clear = must(all(doc, '#vtuber-table tr.empty-row button').find((button) => text(button) === '清除篩選'), 'a button in the table that is whole');
    clear.click();
    assert(rowCount(doc, 'vtuber') === 2, 'which still clears in place');
  });
}

async function testEmptyTableKeepsItsSentence(): Promise<void> {
  await onPage({ html: render({ vtuber: 'pending' }), query: '?vtuber=pending' }, ({ win, doc }) => {
    type(win, doc, 'x');
    const table = byId(doc, 'vtuber-table');
    assert(text(table).includes('沒有符合「審核中」的 VTuber 提交'), 'the server’s own sentence stays');
    assert(!text(table).includes('沒有符合的提交') && all(doc, '#vtuber-table tr.empty-row').length === 1, 'and no second one');
    assert(byId(doc, 'show-more').hidden, 'with nothing to page');
  });
}

/** What a table with nothing to show says, in its one row for that: the sentences, then what it offers. */
function emptyRow(doc: Doc, table: 'vod' | 'vtuber'): string {
  const rows = all(doc, `#${table}-table tr.empty-row`).filter((row) => !row.hidden);
  assert(rows.length === 1, `one row says it (saw ${rows.length})`);
  return within(rows[0], 'p, button, a')
    .filter((part) => !part.hidden)
    .map(text)
    .join(' | ');
}

/** What a screen reader hears once the changes stop. */
const heard = (doc: Doc, timers: Timers): string => {
  settle(timers);
  return text(byId(doc, 'live-polite'));
};

async function testOtherTableIsOffered(): Promise<void> {
  const cases = [
    ['vod', 'vtuber', 'sub-aaaa0001', 'VOD 提交沒有符合的，VTuber 推薦有 1 筆符合', '改看 VTuber 推薦'],
    ['vtuber', 'vod', 'vod-0123abcd', 'VTuber 推薦沒有符合的，VOD 提交有 1 筆符合', '改看 VOD 提交'],
  ] as const;
  for (const [shown, other, id, sentence, label] of cases) {
    await onPage({ query: `?view=${shown}` }, ({ win, doc }, timers) => {
      type(win, doc, id);
      assert(emptyRow(doc, shown) === `${sentence} | ${label} | 清除篩選`, `${id} is in the other table (saw ${emptyRow(doc, shown)})`);
      assert(heard(doc, timers) === sentence, `and that is said (heard ${heard(doc, timers)})`);
      const offer = must(within(byId(doc, `${shown}-table`), 'button').find((button) => text(button) === label), label);
      assert(offer.getAttribute('type') === 'button', 'a button that submits nothing');
      offer.click();
      assert(openView(doc) === other && segment(doc, other).getAttribute('aria-pressed') === 'true', `${label} switches the table`);
      assert(shownRows(doc, other).join() === id, 'the search stays, and finds it there');
      assert(doc.activeElement === byId(doc, `${other}-table`).closest('.table-wrap'), 'focus moves to that table');
      assert(heard(doc, timers) === '1 筆符合', 'as many as were promised');
    });
  }
}

async function testOfferCountsWhatWillShow(): Promise<void> {
  const cases = [
    ['pending', '1', 'vod-44444444', 'pending=true', 'through the chip chosen there'],
    ['approved', '3', 'vod-44444444,vod-0123abcd,vod-33333333', 'all=true', 'or all, where that chip would hide every one'],
  ] as const;
  for (const [status, count, rows, current, what] of cases) {
    await onPage({}, ({ win, doc }) => {
      tapLink(win, doc, chip(doc, 'vod', status));
      segment(doc, 'vtuber').click();
      choose(win, doc, 'gabu');
      assert(emptyRow(doc, 'vtuber') === `VTuber 推薦沒有符合的，VOD 提交有 ${count} 筆符合 | 改看 VOD 提交 | 清除篩選`, `${what} (saw ${emptyRow(doc, 'vtuber')})`);
      must(within(byId(doc, 'vtuber-table'), 'button').find((button) => text(button) === '改看 VOD 提交'), 'the offer').click();
      assert(shownRows(doc, 'vod').join() === rows && currents(doc, 'vod').join() === current, `${what}: that many show (saw ${shownRows(doc, 'vod').join()})`);
    });
  }
}

async function testNoOfferWhereTheChipsShowTheWay(): Promise<void> {
  await onPage({}, ({ win, doc }, timers) => {
    tapLink(win, doc, chip(doc, 'vod', 'rejected'));
    type(win, doc, 'seki');
    assert(emptyRow(doc, 'vod') === '沒有符合的提交 | 清除篩選', `three are under another chip (saw ${emptyRow(doc, 'vod')})`);
    assert(heard(doc, timers) === '沒有符合的提交', 'which the announcement leaves at that');
  });
  await onPage({ html: render({ vods: VODS.filter((submission) => submission.status !== 'rejected') }) }, ({ win, doc }) => {
    tapLink(win, doc, chip(doc, 'vod', 'rejected'));
    assert(emptyRow(doc, 'vod') === '沒有符合的提交 | 清除篩選', 'a status that nothing has is no search for something else');
  });
}

async function testTableWithoutRowsOffersTheOther(): Promise<void> {
  await onPage({ html: render({ vods: [], streams: [] }) }, ({ win, doc }) => {
    assert(emptyRow(doc, 'vod') === '尚無 VOD 提交紀錄', 'the server’s own sentence');
    type(win, doc, 'sub-aaaa0001');
    assert(emptyRow(doc, 'vod') === 'VOD 提交沒有符合的，VTuber 推薦有 1 筆符合 | 改看 VTuber 推薦 | 清除篩選', `gives way to the offer (saw ${emptyRow(doc, 'vod')})`);
    type(win, doc, '');
    assert(emptyRow(doc, 'vod') === '尚無 VOD 提交紀錄', 'and comes back after it');
  });
}

async function testIdThatIsNowhereYet(): Promise<void> {
  const soon = '剛送出的提交，約一分鐘後才會出現在列表。';
  await onPage({}, ({ win, doc }, timers) => {
    for (const id of ['vod-ffffffff', ' SUB-FFFFFFFF ']) {
      type(win, doc, id);
      assert(emptyRow(doc, 'vod') === `沒有符合的提交 | ${soon} | 清除篩選`, `${id}: the list may only be late (saw ${emptyRow(doc, 'vod')})`);
      assert(heard(doc, timers) === `沒有符合的提交。${soon}`, `both are said (heard ${heard(doc, timers)})`);
    }
    type(win, doc, 'vod-fffffff');
    assert(emptyRow(doc, 'vod') === '沒有符合的提交 | 清除篩選' && heard(doc, timers) === '沒有符合的提交', 'part of an ID promises nothing');
    choose(win, doc, 'gabu');
    for (const id of ['vod-11111111', 'sub-aaaa0001']) {
      type(win, doc, id);
      assert(emptyRow(doc, 'vod') === '沒有符合的提交 | 清除篩選', `nor does ${id}, which is listed for another VTuber (saw ${emptyRow(doc, 'vod')})`);
    }
  });
}

async function testComposingDoesNotFilter(): Promise<void> {
  await onPage({}, ({ win, doc }) => {
    const search = byId(doc, 'status-search') as El & { value: string };
    const compose = (data: string): void => {
      search.value = data;
      search.dispatchEvent(new win.InputEvent('input', { bubbles: true, isComposing: true, data }));
    };
    compose('ㄇ');
    assert(rowCount(doc, 'vod') === 6, 'Zhuyin still being composed does not filter');
    search.dispatchEvent(new win.CompositionEvent('compositionend', { bubbles: true }));
    assert(rowCount(doc, 'vod') === 0, 'the finished text does');
    // An Android keyboard composes Latin words too, until a space or leaving the field.
    compose('gab');
    assert(shownRows(doc, 'vod').join() === 'vod-44444444,vod-0123abcd,vod-33333333', 'a Latin word filters as it is typed');
  });
}

async function testResultIsAnnounced(): Promise<void> {
  await onPage({}, ({ win, doc }) => {
    const timers = recordTimers(win);
    const cleared: number[] = [];
    Object.defineProperty(win, 'clearTimeout', { value: (id: number) => void cleared.push(id), configurable: true, writable: true });

    type(win, doc, 'vod-0123');
    type(win, doc, 'vod-0123abcd');
    assert(timers.length === 2 && timers.every((timer) => timer.delay === 500), 'each change waits 500 ms');
    assert(cleared.includes(1), 'and drops the wait before it');
    assert(text(byId(doc, 'live-polite')) === '', 'nothing is said meanwhile');
    timers[1].run();
    assert(text(byId(doc, 'live-polite')) === '1 筆符合', 'then the result, politely');

    type(win, doc, 'zzz');
    timers[2].run();
    assert(text(byId(doc, 'live-polite')) === '沒有符合的提交', 'or that there is none');
  });
}

async function testSegmentSwitches(): Promise<void> {
  await onPage({}, ({ doc }) => {
    segment(doc, 'vtuber').click();
    assert(isShown(byId(doc, 'vtuber-table')) && !isShown(byId(doc, 'vod-table')), 'the VTuber table alone');
    assert(isShown(chip(doc, 'vtuber', 'all')) && !isShown(chip(doc, 'vod', 'all')), 'with its chips');
    assert(segment(doc, 'vtuber').getAttribute('aria-pressed') === 'true' && segment(doc, 'vod').getAttribute('aria-pressed') === 'false', 'and its segment pressed');
    segment(doc, 'vod').click();
    assert(isShown(byId(doc, 'vod-table')) && !isShown(byId(doc, 'vtuber-table')), 'and back');
  });
  await onPage({ query: '?view=vtuber' }, ({ doc }) => {
    assert(isShown(byId(doc, 'vtuber-table')) && !isShown(byId(doc, 'vod-table')), '?view=vtuber opens on the VTuber view');
    assert(segment(doc, 'vtuber').getAttribute('aria-pressed') === 'true', 'with its segment pressed');
  });
}

/** The view a page opened on: the one table that shows. */
const openView = (doc: Doc): string => (['vod', 'vtuber'] as const).filter((view) => isShown(byId(doc, `${view}-table`))).join();

async function testVtuberOnlyLinkOpensItsView(): Promise<void> {
  await onPage({ html: render({ vtuber: 'rejected' }), query: '?vtuber=rejected' }, ({ doc }) => {
    assert(openView(doc) === 'vtuber', `a link that filters only the VTuber list opens on it (saw ${openView(doc)})`);
  });
  await onPage({ html: render({ vod: 'pending' }), query: '?vod=pending' }, ({ doc }) => {
    assert(openView(doc) === 'vod', 'a VOD link opens on the VODs');
  });
  await onPage({ html: render({ vtuber: 'pending' }), query: '?vtuber=pending&view=vod' }, ({ doc }) => {
    assert(openView(doc) === 'vod', 'view=vod counts: a VOD link that keeps a VTuber filter');
  });
  await onPage({ html: render({ vtuber: 'approved', vod: 'pending' }), query: '?vtuber=approved&vod=pending' }, ({ doc }) => {
    assert(openView(doc) === 'vod', 'with both filtered, the default view');
  });
  await onPage({ html: render({ vtuber: 'rejected' }), query: '?vtuber=rejected&view=nonsense' }, ({ doc }) => {
    assert(openView(doc) === 'vtuber', 'a view that names neither table is no view');
  });
}

async function testPagingByFifty(): Promise<void> {
  const many = Array.from({ length: 120 }, (_, i) =>
    vod(`vod-${String(i).padStart(8, '0')}`, 'seki', `video${String(i).padStart(6, '0')}`, `歌回 ${i}`, 'pending', new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()),
  );
  await onPage({ html: render({ vods: many, streams: [] }) }, ({ win, doc }) => {
    assert(rowCount(doc, 'vod') === 50, `the first 50 (saw ${rowCount(doc, 'vod')})`);
    const more = byId(doc, 'show-more');
    assert(text(more) === '顯示更多' && more.getAttribute('type') === 'button' && !more.hidden, 'and 顯示更多');
    more.focus();
    more.click();
    assert(rowCount(doc, 'vod') === 100 && !more.hidden, '50 more');
    more.click();
    assert(rowCount(doc, 'vod') === 120 && more.hidden, 'the rest, and no button');
    assert(doc.activeElement === one(doc, '#vod-table').closest('.table-wrap'), 'focus goes to the table’s region');

    type(win, doc, '歌回');
    assert(rowCount(doc, 'vod') === 50 && !more.hidden, 'a new search starts at 50 again');
    type(win, doc, '歌回 11');
    assert(more.hidden, 'and a short result needs no button');
  });
}

async function testNoStorage(): Promise<void> {
  await onPage({ storage: 'throws' }, ({ win, doc }) => {
    assert(byId(doc, 'mine').hidden, 'no 我的提交 without storage');
    type(win, doc, 'vod-0123abcd');
    assert(shownRows(doc, 'vod').join() === 'vod-0123abcd', 'the search still works');
  });
}

/** 我的提交 cannot show a tracked ID without storage, so the search does. */
async function testTrackedIdWithoutStorage(): Promise<void> {
  const searched = (doc: Doc): string => (byId(doc, 'status-search') as El & { value: string }).value;
  const cases = [
    ['?track=vod-0123abcd', 'vod'],
    ['?track=%20SUB-AAAA0001', 'vtuber'],
  ] as const;
  for (const [query, view] of cases) {
    await onPage({ storage: 'throws', query }, ({ doc }) => {
      const id = decodeURIComponent(query.slice('?track='.length)).trim().toLowerCase();
      assert(byId(doc, 'mine').hidden, 'still no 我的提交');
      assert(searched(doc) === id, `${query}: the ID is in the search (saw ${searched(doc)})`);
      assert(openView(doc) === view && shownRows(doc, view).join() === id, `${query}: and found, in the table of its kind`);
    });
  }
  await onPage({ storage: 'throws', html: render({ vtuber: 'rejected' }), query: '?vtuber=rejected&track=vod-0123abcd' }, ({ doc }) => {
    assert(openView(doc) === 'vod' && shownRows(doc, 'vod').join() === 'vod-0123abcd', 'which counts for more than a filter of the other table');
  });
  await onPage({ storage: 'throws', query: '?track=sub-aaaa0001&view=vod' }, ({ doc }) => {
    assert(openView(doc) === 'vod', 'a view in the address decides the table');
    assert(emptyRow(doc, 'vod').includes('改看 VTuber 推薦'), 'which offers the other one');
  });
  await onPage({ storage: 'throws', query: '?track=crys-0123abcd' }, ({ doc }) => {
    assert(searched(doc) === '' && rowCount(doc, 'vod') === 6, 'not an ID of Nova’s: nothing is searched for');
  });
  await onPage({ query: '?track=vod-0123abcd' }, ({ doc }) => {
    assert(searched(doc) === '' && rowCount(doc, 'vod') === 6, 'and with storage, 我的提交 shows it');
  });
}

// --- 我的提交 ------------------------------------------------------------------------------------------

async function testEmptyCard(): Promise<void> {
  await onPage({}, ({ doc }) => {
    assert(!byId(doc, 'mine').hidden, 'the card shows');
    assert(items(doc).length === 0, 'with no entries');
    assert(text(byId(doc, 'mine-empty')) === EMPTY_MINE, 'but the sentence');
    assert(text(byId(doc, 'mine-count')) === '', 'and no count');
  });
}

async function testEntryReadsItsRow(): Promise<void> {
  const kept = entry('vod-11111111', { label: '舊標題', resend: { songs: 'x' } });
  await onPage(keeping(kept), ({ win, doc }) => {
    assert(text(byId(doc, 'mine-count')) === '1 筆' && text(byId(doc, 'mine-empty')) === '', 'one entry, counted');
    assert(heading(doc, 'vod-11111111') === '【歌回】一人分飾兩角', 'the row’s title');
    assert(meta(doc, 'vod-11111111') === '汐Seki · 11 首 · vod-11111111 · 送出 2026-12-22 01:05', `its facts (saw ${meta(doc, 'vod-11111111')})`);
    assert(one(item(doc, 'vod-11111111'), '[data-field="avatar"] img').getAttribute('src') === SEKI_AVATAR, 'a copy of the row’s avatar');
    assert(pills(doc, 'vod-11111111').join() === '審核中', 'a copy of the row’s pills');
    const strip = steps(doc, 'vod-11111111');
    assert(strip.getAttribute('aria-label') === 'vod-11111111 的審核進度', 'a strip named after the submission');
    assert(within(strip, 'li').length === 4 && within(strip, 'li')[1].getAttribute('aria-current') === 'step', 'under review');
    const [saved] = stored(win);
    assert(saved.label === '【歌回】一人分飾兩角' && saved.songCount === 11 && saved.videoId === ABCD, 'the row’s facts are kept');
    assert(saved.vtuber.slug === 'seki' && saved.vtuber.name === '汐Seki', 'with its VTuber');
    assert(saved.source === 'own' && saved.resend.songs === 'x' && saved.addedAt === kept.addedAt, 'the rest of the entry as it was');
  });
}

async function testApprovedAndCorrectionEntries(): Promise<void> {
  const rejectedCorrection = vod('vod-66666666', 'gabu', CDEF, '挑戰只唱三個字的歌', 'rejected', '2026-12-10T00:00:00.000Z', {
    kind: 'correction',
    reviewer_note: '原本的時間戳正確',
  });
  const html = render({ vods: [...VODS, rejectedCorrection] });
  await onPage({ html, ...keeping(entry('vod-22222222'), entry('vod-66666666', { resend: { songs: 'x' } })) }, ({ doc }) => {
    assert(pills(doc, 'vod-22222222').join() === '已通過', 'approved');
    assert(notes(doc, 'vod-22222222').join() === '已通過審核，尚未收錄', 'and not archived yet');
    assert(pills(doc, 'vod-66666666').join() === '修正,未採用', 'a correction that was not taken up');
    assert(text(item(doc, 'vod-66666666')).includes('原因：原本的時間戳正確'), 'with its reason');
    assert(linkNamed(item(doc, 'vod-66666666'), '重新提交') === undefined, 'and no 重新提交');
    assert(one(steps(doc, 'vod-66666666'), 'li:last-child').className === 'step-stopped tone-neutral', 'its strip stops in the neutral tone');
  });
}

async function testRecommendationEntry(): Promise<void> {
  await onPage(keeping(entry('sub-aaaa0001')), ({ win, doc }) => {
    assert(heading(doc, 'sub-aaaa0001') === '推薦 VTuber：汐Seki', 'a recommendation says so');
    assert(meta(doc, 'sub-aaaa0001') === 'VTuber 推薦 · sub-aaaa0001 · 送出 2026-11-06 05:14', `its facts (saw ${meta(doc, 'sub-aaaa0001')})`);
    assert(notes(doc, 'sub-aaaa0001').join() === '通過後，VTuber 頁面會在下次更新時上線', 'and what approval leads to');
    assert(within(steps(doc, 'sub-aaaa0001'), 'li').length === 3, 'in three steps');
    const [saved] = stored(win);
    assert(saved.label === '汐Seki' && saved.vtuber.slug === 'seki' && saved.vtuber.name === '汐Seki', 'the VTuber’s name is the label');
    assert(saved.songCount === null && saved.videoId === null, 'and there are no songs or video');
  });
}

async function testOwnRejectedEntry(): Promise<void> {
  await onPage(keeping(entry('vod-33333333', { resend: { songs: 'x' } })), ({ win, doc }) => {
    const row = item(doc, 'vod-33333333');
    assert(pills(doc, 'vod-33333333').join() === '未通過', 'rejected');
    assert(text(row).includes('原因：時間戳與影片對不上'), 'with its reason');
    const again = must(linkNamed(row, '重新提交'), 'the link 重新提交');
    assert(again.getAttribute('href') === '/vod?resend=vod-33333333', 'to the VOD form');
    assert(text(row).includes('會帶入你上次送出的歌單'), 'which the list is refilled in');

    removeButton(doc, 'vod-33333333').click();
    assert(toasts(doc).join() === '已從我的提交移除', 'the toast says so');
    assert(stored(win).length === 0 && items(doc).length === 0, 'gone from the list and from storage');
  });
  await onPage(keeping(entry('sub-bbbb0002', { resend: { display_name: '阿北Abei' } }), entry('vod-33333333')), ({ doc }) => {
    const again = must(linkNamed(item(doc, 'sub-bbbb0002'), '重新提交'), 'the link 重新提交');
    assert(again.getAttribute('href') === '/?resend=sub-bbbb0002', 'to the VTuber form');
    assert(text(item(doc, 'sub-bbbb0002')).includes('會帶入你上次填寫的內容'), 'which the fields are refilled in');
    assert(!text(item(doc, 'vod-33333333')).includes('會帶入'), 'an entry with nothing kept promises nothing');
  });
}

async function testResentEntry(): Promise<void> {
  await onPage(keeping(entry('vod-33333333', { resend: { songs: 'x' }, resentAs: 'vod-11111111' })), ({ doc }) => {
    const row = item(doc, 'vod-33333333');
    assert(notes(doc, 'vod-33333333').includes('已重新提交 → vod-11111111'), 'says where it went');
    assert(pills(doc, 'vod-33333333').join() === '未通過' && within(steps(doc, 'vod-33333333'), 'li').length === 2, 'keeps its pill and strip');
    assert(text(row).includes('原因：時間戳與影片對不上'), 'and its reason');
    assert(linkNamed(row, '重新提交') === undefined && !text(row).includes('會帶入'), 'but offers nothing more: the new submission carries on');
  });

  const unexplained = vod('vod-66666666', 'gabu', EFGH, '請告訴我大家喜歡的歌', 'rejected', '2026-11-28T20:33:00.000Z');
  const resent = keeping(entry('vod-66666666', { resentAs: 'vod-11111111' }));
  await onPage({ html: render({ vods: [unexplained] }), ...resent }, ({ doc }) => {
    assert(within(item(doc, 'vod-66666666'), '.note').length === 0, 'with no reason either, no empty block is drawn');
  });
}

/** A rejected recommendation keeps its ID when it is sent again, and the cached list can still show the rejection. */
async function testRecommendationSentAgain(): Promise<void> {
  const id = 'sub-bbbb0002';
  const sent = (age: number, changes: Record<string, unknown> = {}) => entry(id, { addedAt: Date.now() - age, label: '阿北 改名', ...changes });
  const asRejected = (doc: Doc, when: string): void => {
    assert(pills(doc, id).join() === '未通過' && text(item(doc, id)).includes('原因：不是 VTuber 頻道'), `${when}: the row counts (saw ${pills(doc, id).join()})`);
    assert(linkNamed(item(doc, id), '重新提交') !== undefined, `${when}: with 重新提交`);
  };

  const unfiltered: Setup = {};
  const listingTheOldRow: Setup = { html: render({ vtuber: 'rejected' }), query: '?vtuber=rejected' };
  for (const setup of [unfiltered, listingTheOldRow]) {
    await onPage({ ...setup, ...keeping(sent(110_000)) }, ({ win, doc }) => {
      const card = item(doc, id);
      assert(pills(doc, id).join() === '剛送出', `just sent, not 未通過 (saw ${pills(doc, id).join()})`);
      assert(notes(doc, id).join() === '列表約一分鐘內更新', `only that the list takes a minute (saw ${notes(doc, id).join()})`);
      assert(!text(card).includes('原因：') && linkNamed(card, '重新提交') === undefined, 'none of the old rejection');
      assert(within(steps(doc, id), 'li')[1].getAttribute('aria-current') === 'step', 'under review');
      assert(heading(doc, id) === '推薦 VTuber：阿北 改名', 'named as it was sent');
      assert(meta(doc, id) === `VTuber 推薦 · ${id}`, `with no time of the old sending (saw ${meta(doc, id)})`);
      assert(within(card, '[data-field="avatar"]').length === 0 && text(one(card, '.avatar')) === '阿', 'a tile, not the old row’s avatar');
      const [saved] = stored(win);
      assert(saved.label === '阿北 改名' && saved.vtuber === null, 'and nothing is copied from the old row');
    });
  }

  await onPage(keeping(sent(120_000)), ({ win, doc }) => {
    asRejected(doc, 'two minutes on');
    assert(stored(win)[0].label === '阿北Abei', 'and its facts are copied again');
  });
  await onPage(keeping(sent(1_000, { source: 'track' })), ({ doc }) => asRejected(doc, 'followed rather than sent from here'));

  const waiting = render({ recommendations: [{ ...RECOMMENDATIONS[1], status: 'pending', reviewed_at: null, reviewer_note: '' }] });
  await onPage({ html: waiting, ...keeping(sent(1_000)) }, ({ win, doc }) => {
    assert(pills(doc, id).join() === '審核中', 'once the list has caught up, the row counts');
    assert(stored(win)[0].label === '阿北Abei', 'and is copied');
  });

  await onPage(keeping(entry('vod-33333333', { addedAt: Date.now() - 1_000 })), ({ doc }) => {
    assert(pills(doc, 'vod-33333333').join() === '未通過', 'a VOD sent again gets a new ID, so its row is its own');
  });
}

async function testRecentEntries(): Promise<void> {
  const now = Date.now();
  await onPage(keeping(entry('vod-ffffffff', { addedAt: now, label: '剛送的歌回', songCount: 9, vtuber: { slug: 'seki', name: '汐Seki' } })), ({ doc }) => {
    assert(heading(doc, 'vod-ffffffff') === '剛送的歌回', 'what was stored');
    assert(meta(doc, 'vod-ffffffff') === '汐Seki · 9 首 · vod-ffffffff', `with no time of the list (saw ${meta(doc, 'vod-ffffffff')})`);
    assert(pills(doc, 'vod-ffffffff').join() === '剛送出', 'just sent');
    assert(notes(doc, 'vod-ffffffff').join() === '列表約一分鐘內更新', 'and why it is not listed');
    assert(within(steps(doc, 'vod-ffffffff'), 'li').length === 4, 'on the strip of a pending row');
    assert(text(one(item(doc, 'vod-ffffffff'), '.avatar')) === '汐', 'a plain tile with the VTuber’s initial');
  });
}

async function testTrackParamStoresBeforeTheRowExists(): Promise<void> {
  await onPage({ query: '?track=vod-ffffffff' }, ({ win, doc }) => {
    const [saved] = stored(win);
    assert(saved.id === 'vod-ffffffff' && saved.source === 'track' && saved.kind === 'vod', 'stored before the row exists');
    assert(pills(doc, 'vod-ffffffff').join() === '剛加入', 'just added');
    assert(notes(doc, 'vod-ffffffff').join() === '列表約一分鐘內更新', 'and listed within a minute');
    assert(heading(doc, 'vod-ffffffff') === 'vod-ffffffff', 'named by its ID');
    assert(within(item(doc, 'vod-ffffffff'), '.mine-meta').length === 0, 'with no line of facts that would only say the ID again');
    const avatar = one(item(doc, 'vod-ffffffff'), '.avatar');
    assert(text(avatar) === '' && avatar.getAttribute('aria-hidden') === 'true', 'with a plain tile');
  });
  await onPage({ query: '?track=%20VOD-FFFFFFFF%20' }, ({ win }) => {
    assert(stored(win).map((saved) => saved.id).join() === 'vod-ffffffff', 'trimmed and lowercased first');
  });
  await onPage({ query: '?track=crys-0123abcd' }, ({ win, doc }) => {
    assert(stored(win).length === 0 && items(doc).length === 0, 'not an ID of Nova’s: nothing is stored');
  });
}

async function testTrackParamLeavesAStoredEntry(): Promise<void> {
  const older = entry('vod-11111111', { resend: { songs: 'x' } });
  await onPage({ query: '?track=vod-11111111', ...keeping(entry('vod-22222222'), older) }, ({ win, doc }) => {
    assert(entryIds(doc).join() === 'vod-22222222,vod-11111111', 'not moved');
    const saved = stored(win)[1];
    assert(saved.source === 'own' && saved.resend.songs === 'x' && saved.addedAt === older.addedAt, 'not changed');
    assert(item(doc, 'vod-11111111').classList.contains('flash'), 'only highlighted');
    assert(!item(doc, 'vod-22222222').classList.contains('flash'), 'and no other');
  });
}

async function testFlashEnds(): Promise<void> {
  const scrolled: string[] = [];
  const setup: Setup = {
    query: '?track=vod-11111111',
    beforeScripts: (win) => {
      win.HTMLElement.prototype.scrollIntoView = function (this: any): void {
        scrolled.push(this.getAttribute('data-entry'));
      };
    },
  };
  await onPage(setup, ({ doc }, timers) => {
    assert(scrolled.join() === 'vod-11111111', `the entry is scrolled to (saw ${scrolled.join()})`);
    assert(item(doc, 'vod-11111111').classList.contains('flash'), 'and highlighted');
    const flash = must(timers.find((timer) => timer.delay === 2000), 'the 2 s timer');
    flash.run();
    assert(!item(doc, 'vod-11111111').classList.contains('flash'), 'until it ends');
  });
}

async function testServerFilterHidesTrackedRow(): Promise<void> {
  await onPage({ html: render({ vod: 'pending' }), query: '?vod=pending&track=vod-22222222' }, ({ doc }) => {
    const row = item(doc, 'vod-22222222');
    assert(text(row).includes('目前的篩選條件隱藏了這筆提交'), 'the filter is named as the cause');
    assert(must(linkNamed(row, '查看全部'), '查看全部').getAttribute('href') === '/status?track=vod-22222222', 'with a way to it');
    assert(!text(row).includes('列表裡找不到這筆提交'), 'not as missing');
    assert(removeButton(doc, 'vod-22222222') !== null, 'and 移除');
  });
}

async function testOldMissingEntry(): Promise<void> {
  await onPage(keeping(entry('vod-ffffffff', { label: '舊的' })), ({ doc }) => {
    assert(notes(doc, 'vod-ffffffff').join() === '列表裡找不到這筆提交', 'says it is not listed');
    assert(heading(doc, 'vod-ffffffff') === '舊的', 'under its stored label');
    assert(item(doc, 'vod-ffffffff').querySelector('.steps') === null, 'with no progress');
    assert(pills(doc, 'vod-ffffffff').length === 0, 'and no pill');
    assert(removeButton(doc, 'vod-ffffffff') !== null, 'and 移除');
  });
}

async function testUntitledRowKeepsTheLabel(): Promise<void> {
  const untitled = [...VODS, vod('vod-55555555', 'seki', 'fghijklmnop', '', 'pending', '2026-12-01T00:00:00.000Z')];
  const html = render({ vods: untitled });
  await onPage({ html, ...keeping(entry('vod-55555555', { label: 'x' })) }, ({ win, doc }) => {
    assert(heading(doc, 'vod-55555555') === 'x', 'the label stays');
    assert(stored(win)[0].label === 'x', 'in storage too');
  });
  await onPage({ html, query: '?track=vod-55555555' }, ({ doc }) => {
    assert(heading(doc, 'vod-55555555') === 'vod-55555555', 'an entry with no label is named by its ID');
    assert(one(item(doc, 'vod-55555555'), '[data-field="avatar"] img, [data-field="avatar"] .avatar') !== null, 'with its row’s avatar');
  });
}

async function testRowTextIsInsertedAsText(): Promise<void> {
  const html = render({ vods: [vod('vod-77777777', 'seki', ABCD, HOSTILE, 'rejected', '2026-12-21T00:00:00.000Z', { reviewer_note: HOSTILE })] });
  await onPage({ html, ...keeping(entry('vod-77777777')) }, ({ doc }) => {
    assert(heading(doc, 'vod-77777777') === HOSTILE, 'the title is text');
    assert(text(item(doc, 'vod-77777777')).includes(`原因：${HOSTILE}`), 'so is the reason');
    assert(doc.querySelector('#mine img[src="x"]') === null, 'and nothing becomes markup');
  });
}

async function testLookupByIdAndUrl(): Promise<void> {
  await onPage({}, ({ win, doc }) => {
    lookUp(doc, 'vod-0123abcd');
    assert(trackMessage(doc) === '已加入我的提交', 'added');
    assert((byId(doc, 'track-input') as El & { value: string }).value === '', 'the field is emptied');
    assert(entryIds(doc).join() === 'vod-0123abcd' && stored(win)[0].source === 'lookup', 'stored as looked up');
    assert(heading(doc, 'vod-0123abcd') === '挑戰只唱三個字的歌', 'and read from its row');

    lookUp(doc, '  VOD-22222222 ');
    assert(trackMessage(doc) === '已加入我的提交' && entryIds(doc).join() === 'vod-22222222,vod-0123abcd', 'an ID in capitals is found');

    lookUp(doc, 'vod-99999999');
    assert(trackMessage(doc) === MISS, 'an unknown ID gets the miss sentence');
    lookUp(doc, 'https://youtu.be/zzzzzzzzzzz');
    assert(trackMessage(doc) === MISS, 'so does a video that is not listed');
    lookUp(doc, 'crys-0123abcd');
    assert(trackMessage(doc) === MISS, 'and something else altogether');
    assert(stored(win).length === 2, 'and nothing more is stored');
    lookUp(doc, '   ');
    assert(trackMessage(doc) === '請輸入提交編號或影片網址', 'an empty field asks for one');
    assert(text(byId(doc, 'mine-count')) === '2 筆', 'two entries');
  });
  await onPage({}, ({ win, doc }) => {
    lookUp(doc, `https://www.youtube.com/watch?v=${CDEF}&t=10`);
    assert(trackMessage(doc) === '已加入我的提交', 'by URL');
    assert(entryIds(doc).join() === 'vod-44444444,vod-0123abcd', 'both submissions of the video, newest first');
    assert(stored(win).length === 2, 'both stored');
  });
}

async function testLookupKeepsAnOwnEntry(): Promise<void> {
  const own = entry('vod-11111111', { resend: { songs: 'x' } });
  await onPage(keeping(own), ({ win, doc }) => {
    lookUp(doc, 'vod-11111111');
    assert(trackMessage(doc) === '這筆已經在我的提交裡', 'already there');
    const saved = stored(win);
    assert(saved.length === 1 && saved[0].source === 'own' && saved[0].resend.songs === 'x' && saved[0].addedAt === own.addedAt, 'kept as it was');
    assert(item(doc, 'vod-11111111').classList.contains('flash'), 'and highlighted');
  });
}

async function testLookupThatCannotBeStored(): Promise<void> {
  await onPage({}, ({ win, doc }) => {
    // The store opened while writes worked.
    refuseWrites(win);
    lookUp(doc, 'vod-0123abcd');
    assert(trackMessage(doc) === '這個瀏覽器無法在本機記下這筆提交。', `says what happened (saw ${trackMessage(doc)})`);
    assert(items(doc).length === 0, 'and shows no entry it would lose');
  });
}

async function testLookupUnderAServerFilter(): Promise<void> {
  // The server lists only the waiting VODs, so the approved vod-22222222 is not in the page.
  const filtered: Setup = { html: render({ vod: 'pending' }), query: '?vod=pending' };
  const hiddenMaybe = '目前的篩選條件可能隱藏了這筆提交。';
  await onPage(filtered, ({ win, doc }) => {
    lookUp(doc, 'vod-22222222');
    assert(trackMessage(doc) === `${hiddenMaybe}查看全部`, `the filter may be why (saw ${trackMessage(doc)})`);
    assert(linkNamed(byId(doc, 'track-msg'), '查看全部')?.getAttribute('href') === '/status', 'with a way to the whole list');
    lookUp(doc, `https://youtu.be/${BCDE}`);
    assert(trackMessage(doc) === `${hiddenMaybe}查看全部`, 'a URL is a VOD’s');
    for (const other of ['sub-99999999', 'crys-0123abcd']) {
      lookUp(doc, other);
      assert(trackMessage(doc) === MISS, `${other}: the VTuber list is whole, and this is no ID of Nova’s (saw ${trackMessage(doc)})`);
    }
    assert(stored(win).length === 0, 'and nothing is stored');
  });
  await onPage({ ...filtered, ...keeping(entry('vod-22222222')) }, ({ win, doc }) => {
    lookUp(doc, ' VOD-22222222 ');
    assert(trackMessage(doc) === '這筆已經在我的提交裡', 'a stored ID is known without its row');
    assert(item(doc, 'vod-22222222').classList.contains('flash'), 'and highlighted');
    assert(stored(win).length === 1, 'as it was');
  });
  await onPage(keeping(entry('vod-ffffffff')), ({ doc }) => {
    lookUp(doc, 'vod-ffffffff');
    assert(trackMessage(doc) === '這筆已經在我的提交裡', 'in a whole list too');
  });
}

async function testLookupOfAnArchivedVod(): Promise<void> {
  const url = `https://youtu.be/${ARCHIVED_ONLY}`;
  await onPage({}, ({ win, doc }) => {
    lookUp(doc, url);
    assert(trackMessage(doc) === '這部影片已收錄，沒有可追蹤的提交。', `it is listed, with no ID to follow (saw ${trackMessage(doc)})`);
    assert(stored(win).length === 0 && items(doc).length === 0, 'and nothing is stored');
  });
  await onPage({ html: render({ vod: 'pending' }), query: '?vod=pending' }, ({ doc }) => {
    lookUp(doc, url);
    assert(trackMessage(doc) === '目前的篩選條件可能隱藏了這筆提交。查看全部', `a row that the server left out is not known (saw ${trackMessage(doc)})`);
  });
  const correction = vod('vod-88888888', 'seki', ARCHIVED_ONLY, '只有收錄的歌回', 'pending', '2026-12-21T00:00:00.000Z', { kind: 'correction' });
  const oddId = vod('vod-1', 'seki', 'zyxwvutsrqp', '編號不合的歌回', 'pending', '2026-12-20T00:00:00.000Z');
  await onPage({ html: render({ vods: [...VODS, correction, oddId] }) }, ({ doc }) => {
    lookUp(doc, url);
    assert(entryIds(doc).join() === 'vod-88888888', 'a correction of it can be followed');
    lookUp(doc, 'https://youtu.be/zyxwvutsrqp');
    assert(trackMessage(doc) === MISS, `a submission whose ID cannot be followed is no archived VOD (saw ${trackMessage(doc)})`);
  });
}

async function testLookupShowsWhatAnotherTabStored(): Promise<void> {
  await onPage({}, ({ win, doc }) => {
    win.localStorage.setItem('nova:mine', JSON.stringify([entry('vod-11111111')]));
    lookUp(doc, 'vod-11111111');
    assert(trackMessage(doc) === '這筆已經在我的提交裡' && item(doc, 'vod-11111111').classList.contains('flash'), 'drawn, and highlighted');
  });
}

async function testFullStoreTakesNothingFollowed(): Promise<void> {
  const own = ownEntries(30);
  const ids = own.map((kept) => kept.id).join();
  const scrolled: string[] = [];
  const watch = (win: PageWindow): void => {
    win.HTMLElement.prototype.scrollIntoView = function (this: any): void {
      scrolled.push(this.id);
    };
  };
  await onPage({ query: '?track=vod-22222222', beforeScripts: watch, ...keeping(...own) }, ({ win, doc }) => {
    assert(stored(win).map((saved) => saved.id).join() === ids, 'a link pushes none of them out');
    assert(items(doc).length === 30 && trackMessage(doc) === FULL, `and the card says why (saw ${trackMessage(doc)})`);
    assert(scrolled.join() === 'track-msg', `where the sentence is (saw ${scrolled.join()})`);
  });
  await onPage(keeping(...own), ({ win, doc }) => {
    lookUp(doc, 'vod-22222222');
    assert(trackMessage(doc) === FULL, `so does 加入 (saw ${trackMessage(doc)})`);
    assert(stored(win).map((saved) => saved.id).join() === ids, 'which stores nothing');
    assert((byId(doc, 'track-input') as El & { value: string }).value === 'vod-22222222', 'and leaves the field');
  });
}

async function testLookupAddsWhatFits(): Promise<void> {
  const own = ownEntries(29);
  const url = `https://youtu.be/${CDEF}`;
  await onPage(keeping(...own), ({ win, doc }) => {
    lookUp(doc, url);
    assert(trackMessage(doc) === FULL, `the card is full (saw ${trackMessage(doc)})`);
    const ids = stored(win).map((saved) => saved.id);
    assert(ids.length === 30 && ids[0] === 'vod-44444444' && !ids.includes('vod-0123abcd'), 'after the one that fits');
    assert(own.every((kept) => ids.includes(kept.id)), 'and no own entry goes');
    assert(entryIds(doc).length === 30 && entryIds(doc)[0] === 'vod-44444444', 'the card shows it');
    assert((byId(doc, 'track-input') as El & { value: string }).value === url, 'the field keeps the URL, for the rest');
  });
}

async function testTrackThatCannotBeStored(): Promise<void> {
  await onPage({ query: '?track=vod-22222222', beforeScripts: refuseWrites }, ({ doc }) => {
    assert(!byId(doc, 'mine').hidden && items(doc).length === 0, 'no entry it would lose');
    assert(trackMessage(doc) === REFUSED, `and the card says why (saw ${trackMessage(doc)})`);
  });
}

async function testTrackedIdWaitsInTheField(): Promise<void> {
  const field = (doc: Doc): string => (byId(doc, 'track-input') as El & { value: string }).value;
  const query = '?track=vod-22222222';
  await onPage({ query, ...keeping(...ownEntries(30)) }, ({ doc }) => {
    assert(field(doc) === 'vod-22222222', `an ID that found no room is in the field (saw ${field(doc)})`);
    removeButton(doc, 'vod-f0000000').click();
    one(byId(doc, 'track-form'), 'button[type="submit"]').click();
    assert(entryIds(doc)[0] === 'vod-22222222' && field(doc) === '', 'so 加入 adds it once there is some');
  });
  await onPage({ query, beforeScripts: refuseWrites }, ({ doc }) => {
    assert(field(doc) === 'vod-22222222', 'as is one that the browser refused to store');
  });
  await onPage({ query }, ({ doc }) => {
    assert(field(doc) === '' && entryIds(doc).join() === 'vod-22222222', 'a stored one is not');
  });
}

async function testBackShowsWhatIsStored(): Promise<void> {
  await onPage(keeping(entry('vod-33333333', { resend: { songs: 'x' } })), ({ win, doc }) => {
    // Sent again from the form page, which stores the new one first and marks the old one.
    const now = [entry('vod-abababab', { addedAt: Date.now() }), entry('vod-33333333', { resentAs: 'vod-abababab' })];
    win.localStorage.setItem('nova:mine', JSON.stringify(now));
    pageShow(win, false);
    assert(entryIds(doc).join() === 'vod-33333333', 'a page shown as it was loaded is not drawn again');
    pageShow(win, true);
    assert(entryIds(doc).join() === 'vod-abababab,vod-33333333', `one that comes back is (saw ${entryIds(doc).join()})`);
    assert(pills(doc, 'vod-abababab').join() === '剛送出', 'with the new sending');
    assert(linkNamed(item(doc, 'vod-33333333'), '重新提交') === undefined, 'and nothing more offered for the old one');
    assert(text(byId(doc, 'mine-count')) === '2 筆', 'counted');
  });
}

async function testAgeIsMeasuredFromTheLoad(): Promise<void> {
  const clock = movingClock();
  const sent = (id: string) => entry(id, { addedAt: Date.now() - 1_000 });
  await onPage({ beforeScripts: clock.beforeScripts, ...keeping(sent('vod-ffffffff'), sent('sub-bbbb0002')) }, ({ win, doc }) => {
    const bothNew = (when: string): void => {
      for (const id of ['vod-ffffffff', 'sub-bbbb0002']) {
        assert(pills(doc, id).join() === '剛送出', `${when}: ${id} is as new as when the page loaded (saw ${pills(doc, id).join()})`);
      }
    };
    bothNew('at first');
    clock.pass(600_000);
    pageShow(win, true);
    bothNew('back ten minutes on');
    lookUp(doc, 'vod-0123abcd');
    bothNew('after 加入');
  });
}

async function testSecondPressRemovesNothing(): Promise<void> {
  await onPage(keeping(entry('vod-11111111'), entry('vod-22222222'), entry('vod-33333333')), ({ win, doc }, timers) => {
    removeButton(doc, 'vod-11111111').click();
    // The second press of a double click lands on the entry that moved up under the pointer.
    removeButton(doc, 'vod-22222222').click();
    assert(entryIds(doc).join() === 'vod-22222222,vod-33333333' && stored(win).length === 2, 'a press right after a removal does nothing');
    assert(toasts(doc).length === 1, 'and says nothing');
    settle(timers);
    removeButton(doc, 'vod-22222222').click();
    assert(entryIds(doc).join() === 'vod-33333333' && stored(win).length === 1, 'half a second on, a press removes');
  });
}

async function testHeldKeyPressesOnce(): Promise<void> {
  await onPage(keeping(entry('vod-11111111'), entry('vod-22222222')), ({ win, doc }) => {
    const keydown = (target: El, key: string, repeat = false): boolean =>
      target.dispatchEvent(new win.KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true }));
    assert(keydown(removeButton(doc, 'vod-11111111'), 'Enter'), 'a press goes through');
    assert(!keydown(removeButton(doc, 'vod-22222222'), 'Enter', true), 'its repeats do not press');
    assert(!keydown(byId(doc, 'track-input'), 'Enter', true), 'nor submit the field that the last removal leads to');
    assert(keydown(byId(doc, 'track-input'), ' ', true), 'while a held space still types');
  });
}

async function testRemovalThatCannotBeStored(): Promise<void> {
  await onPage({ query: '?track=vod-11111111', ...keeping(entry('vod-11111111'), entry('vod-22222222')) }, ({ win, doc }) => {
    refuseWrites(win);
    removeButton(doc, 'vod-11111111').click();
    assert(entryIds(doc).join() === 'vod-11111111,vod-22222222' && text(byId(doc, 'mine-count')) === '2 筆', 'the entry stays');
    assert(toasts(doc).join() === '這個瀏覽器無法更新本機紀錄', `and the toast says why (saw ${toasts(doc).join()})`);
    assert(win.location.href === `${STATUS_URL}?track=vod-11111111`, 'the address keeps its track');
  });
}

async function testRemoveMovesFocus(): Promise<void> {
  await onPage(keeping(entry('vod-11111111'), entry('vod-22222222'), entry('vod-33333333')), ({ doc }, timers) => {
    removeButton(doc, 'vod-22222222').click();
    assert(doc.activeElement === removeButton(doc, 'vod-33333333'), 'to the next entry’s 移除');
    assert(text(byId(doc, 'mine-count')) === '2 筆', 'two left');
    settle(timers);
    removeButton(doc, 'vod-33333333').click();
    assert(doc.activeElement === removeButton(doc, 'vod-11111111'), 'or the one before, after the last');
    settle(timers);
    removeButton(doc, 'vod-11111111').click();
    assert(doc.activeElement === byId(doc, 'track-input'), 'or the track field, when none is left');
    assert(text(byId(doc, 'mine-empty')) === EMPTY_MINE && text(byId(doc, 'mine-count')) === '', 'and the card is empty again');
  });
}

async function testRemovedTrackStaysRemoved(): Promise<void> {
  const html = render({ vod: 'pending' });
  let kept = '';
  await onPage({ html, query: '?track=vod-ffffffff&vod=pending' }, ({ win, doc }) => {
    removeButton(doc, 'vod-ffffffff').click();
    assert(win.location.href === `${STATUS_URL}?vod=pending`, `the address drops the ID (saw ${win.location.href})`);
    kept = win.localStorage.getItem('nova:mine') ?? '';
  });
  await onPage({ html, query: '?vod=pending', storage: { 'nova:mine': kept } }, ({ doc }) => {
    assert(items(doc).length === 0, 'and a reload does not bring it back');
  });
  await onPage({ query: '?track=vod-11111111', ...keeping(entry('vod-22222222')) }, ({ win, doc }) => {
    removeButton(doc, 'vod-22222222').click();
    assert(win.location.href === `${STATUS_URL}?track=vod-11111111`, 'removing another entry leaves the address');
  });
}

async function testLongListShowsTheNewestFive(): Promise<void> {
  const own = ownEntries(7);
  const ids = own.map((kept) => kept.id);
  await onPage(keeping(...own), ({ win, doc }) => {
    assert(shownEntries(doc).join() === ids.slice(0, 5).join(), `the newest five (saw ${shownEntries(doc).join()})`);
    assert(win.getComputedStyle(item(doc, ids[5])).display === 'none', 'the sixth takes no room');
    assert(text(byId(doc, 'mine-count')) === '7 筆', 'the count is of them all');
    assert(showAllSays(doc) === '顯示全部 7 筆', `and a button says that there are more (saw ${showAllSays(doc)})`);
    showAll(doc).click();
    assert(shownEntries(doc).join() === ids.join() && showAllSays(doc) === null, 'a press shows the rest and takes the button away');
    // Not on its 移除, which a second press would take for a yes.
    assert(doc.activeElement === item(doc, ids[5]), 'focus goes to the first of the rest');
  });
  await onPage(keeping(...own.slice(0, 5)), ({ doc }) => {
    assert(shownEntries(doc).length === 5 && showAllSays(doc) === null, 'five need no button');
  });
  await onPage({}, ({ doc }) => {
    assert(showAllSays(doc) === null, 'nor does none');
  });
}

async function testShortListFillsUpAfterARemoval(): Promise<void> {
  const own = ownEntries(7);
  const ids = own.map((kept) => kept.id);
  await onPage(keeping(...own), ({ doc }, timers) => {
    const shownAtFocus: boolean[] = [];
    doc.addEventListener('focusin', (event: any) => void shownAtFocus.push(isShown(event.target)));
    removeButton(doc, ids[4]).click();
    assert(shownEntries(doc).join() === [ids[0], ids[1], ids[2], ids[3], ids[5]].join(), `the sixth moves up (saw ${shownEntries(doc).join()})`);
    assert(doc.activeElement === removeButton(doc, ids[5]) && shownAtFocus.join() === 'true', 'and shows by the time it takes the focus');
    assert(showAllSays(doc) === '顯示全部 6 筆', `one more is left behind the button (saw ${showAllSays(doc)})`);
    settle(timers);
    removeButton(doc, ids[0]).click();
    assert(shownEntries(doc).length === 5 && showAllSays(doc) === null, 'none is once five are left');
  });
}

async function testHighlightOpensTheList(): Promise<void> {
  const own = ownEntries(7);
  const [, , third, , , , seventh] = own.map((kept) => kept.id);
  const shownAtScroll: boolean[] = [];
  const beforeScripts = (win: PageWindow): void => {
    win.HTMLElement.prototype.scrollIntoView = function (this: any): void {
      shownAtScroll.push(isShown(this));
    };
  };
  const highlighted = (doc: Doc, id: string): boolean => item(doc, id).classList.contains('flash');
  await onPage({ query: `?track=${seventh}`, beforeScripts, ...keeping(...own) }, ({ doc }) => {
    assert(highlighted(doc, seventh) && shownEntries(doc).length === 7 && showAllSays(doc) === null, 'a link to an older entry shows them all');
  });
  await onPage({ beforeScripts, ...keeping(...own) }, ({ doc }) => {
    lookUp(doc, seventh);
    assert(highlighted(doc, seventh) && shownEntries(doc).length === 7, 'so does its ID in the field');
  });
  assert(shownAtScroll.join() === 'true,true', `it shows by the time it is scrolled to (saw ${shownAtScroll.join()})`);
  await onPage({ query: `?track=${third}`, ...keeping(...own) }, ({ doc }) => {
    assert(highlighted(doc, third) && shownEntries(doc).length === 5, 'one of the five leaves the rest where they are');
  });
}

async function testListStaysAsItWasLeft(): Promise<void> {
  await onPage(keeping(...ownEntries(7)), ({ win, doc }) => {
    lookUp(doc, 'vod-0123abcd');
    assert(shownEntries(doc).length === 5 && shownEntries(doc)[0] === 'vod-0123abcd', 'an added entry leads the five');
    assert(showAllSays(doc) === '顯示全部 8 筆', `and is counted (saw ${showAllSays(doc)})`);
    showAll(doc).click();
    pageShow(win, true);
    assert(shownEntries(doc).length === 8 && showAllSays(doc) === null, 'opened, the list is still open on a page that comes back');
    lookUp(doc, 'sub-aaaa0001');
    assert(shownEntries(doc).length === 9 && showAllSays(doc) === null, 'and once another is added');
  });
}

async function testFieldTextOnAPhone(): Promise<void> {
  await onPage({}, ({ win, doc }) => checkFieldText(win, doc));
}

runTests('status-page.dom.test', [
  testQueryAndRowRules,
  testScriptShowsItsControls,
  testSearchByUrlAndId,
  testVtuberSelect,
  testChipsAndCounts,
  testServerFilteredChipsStayLinks,
  testNoMatchAndClear,
  testClearLeavesTheServerFilter,
  testEmptyTableKeepsItsSentence,
  testOtherTableIsOffered,
  testOfferCountsWhatWillShow,
  testNoOfferWhereTheChipsShowTheWay,
  testTableWithoutRowsOffersTheOther,
  testIdThatIsNowhereYet,
  testComposingDoesNotFilter,
  testResultIsAnnounced,
  testSegmentSwitches,
  testVtuberOnlyLinkOpensItsView,
  testPagingByFifty,
  testNoStorage,
  testTrackedIdWithoutStorage,
  testEmptyCard,
  testEntryReadsItsRow,
  testApprovedAndCorrectionEntries,
  testRecommendationEntry,
  testOwnRejectedEntry,
  testResentEntry,
  testRecommendationSentAgain,
  testRecentEntries,
  testTrackParamStoresBeforeTheRowExists,
  testTrackParamLeavesAStoredEntry,
  testFlashEnds,
  testServerFilterHidesTrackedRow,
  testOldMissingEntry,
  testUntitledRowKeepsTheLabel,
  testRowTextIsInsertedAsText,
  testLookupByIdAndUrl,
  testLookupKeepsAnOwnEntry,
  testLookupThatCannotBeStored,
  testLookupUnderAServerFilter,
  testLookupOfAnArchivedVod,
  testLookupShowsWhatAnotherTabStored,
  testFullStoreTakesNothingFollowed,
  testLookupAddsWhatFits,
  testTrackThatCannotBeStored,
  testTrackedIdWaitsInTheField,
  testBackShowsWhatIsStored,
  testAgeIsMeasuredFromTheLoad,
  testSecondPressRemovesNothing,
  testHeldKeyPressesOnce,
  testRemovalThatCannotBeStored,
  testRemoveMovesFocus,
  testRemovedTrackStaysRemoved,
  testLongListShowsTheNewestFive,
  testShortListFillsUpAfterARemoval,
  testHighlightOpensTheList,
  testListStaysAsItWasLeft,
  testFieldTextOnAPhone,
]);
