import { STUDIO_CSS } from '../../shared/web/studio-css';
import { STUDIO_TOKEN_NAMES } from '../../shared/web/studio-tokens';
import { DEFAULT_TOOL_ORIGINS, type ToolOrigins } from '../../shared/web/tool-nav';
import { avatarHtml } from './avatar-markup';
import { IMAGE_FALLBACK_JS } from './client/image-fallback';
import { renderStatusPage, VOD_FILTERS, VTUBER_FILTERS, type VodFilter, type VtuberFilter } from './status-page';
import type { AdminStreamSummary, SubmissionSummary, VodSubmissionKind, VodSubmissionSummary } from './types';

declare const process: { exitCode?: number; env: Record<string, string | undefined> };

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`);
}

const XSS = '<script>alert(document.domain)</script>';

const submissions: SubmissionSummary[] = [
  {
    id: 'sub-1',
    slug: 'mizuki',
    display_name: '浠Mizuki',
    avatar_url: 'https://yt3.ggpht.com/avatar=s96',
    status: 'approved',
    submitted_at: '2025-11-04T10:12:00.000Z',
    reviewed_at: '2025-11-04T18:40:00.000Z',
    reviewer_note: '',
  },
  {
    id: 'sub-2',
    slug: 'test-channel',
    display_name: XSS,
    avatar_url: '',
    status: 'rejected',
    submitted_at: '2026-08-10T03:12:00.000Z',
    reviewed_at: '2026-08-10T09:00:00.000Z',
    reviewer_note: '不是 VTuber 頻道',
  },
];

const vods: VodSubmissionSummary[] = [
  {
    id: 'vod-1',
    streamer_slug: 'mizuki',
    video_id: 'pRy1JZ2jSi8',
    stream_title: '【歌枠】' + XSS,
    stream_date: '2026-08-22',
    status: 'pending',
    submitted_at: '2026-08-22T23:10:00.000Z',
    reviewed_at: null,
    reviewer_note: '',
    kind: 'new',
    song_count: 19,
  },
  {
    id: 'vod-2',
    streamer_slug: 'mizuki',
    video_id: 'qgMiX4lw2TQ',
    stream_title: '【合唱歌枠】相遇的起點',
    stream_date: '2026-07-25',
    status: 'approved',
    submitted_at: '2026-07-26T10:05:00.000Z',
    reviewed_at: '2026-07-26T12:30:00.000Z',
    reviewer_note: '',
    kind: 'new',
    song_count: 20,
  },
];

const vodsWithImportedPending: VodSubmissionSummary[] = [
  ...vods,
  {
    id: 'vod-3',
    streamer_slug: 'mizuki',
    video_id: 'T4ORfh2Iv8c',
    stream_title: '【突】酒後要唱歌',
    stream_date: '2026-08-11',
    status: 'pending',
    submitted_at: '2026-08-12T01:22:00.000Z',
    reviewed_at: null,
    reviewer_note: '',
    kind: 'new',
    song_count: 12,
  },
];

const adminStreams: AdminStreamSummary[] = [
  {
    id: 'adm-3',
    streamer_id: 'mizuki',
    video_id: 'T4ORfh2Iv8c',
    title: '【突】酒後要唱歌',
    date: '2026-08-11',
    status: 'approved',
    created_at: '2026-08-12T09:00:00.000Z',
    song_count: 13,
  },
  {
    id: 'adm-1',
    streamer_id: 'mizuki',
    video_id: 'qgMiX4lw2TQ',
    title: '【合唱歌枠】相遇的起點',
    date: '2026-07-25',
    status: 'approved',
    created_at: '2026-07-26T12:30:00.000Z',
    song_count: 20,
  },
  {
    id: 'adm-2',
    streamer_id: 'gabu',
    video_id: '9eXXLAEhrNM',
    title: '🇯🇵【歌回】請告訴我大家喜歡的歌',
    date: '2025-12-20',
    status: 'approved',
    created_at: '2025-12-21T11:40:00.000Z',
    song_count: 16,
  },
];

const NONCE = 'test-nonce-value';

interface Filters {
  vtuber: VtuberFilter;
  vod: VodFilter;
}

const NO_FILTERS: Filters = { vtuber: 'all', vod: 'all' };

function renderPage(
  subs: SubmissionSummary[],
  vodSubmissions: VodSubmissionSummary[],
  streams: AdminStreamSummary[],
  filters: Filters = NO_FILTERS,
  origins: ToolOrigins = DEFAULT_TOOL_ORIGINS,
): string {
  return renderStatusPage(subs, vodSubmissions, streams, filters, NONCE, origins);
}

function render(filters: Filters = NO_FILTERS): string {
  return renderPage(submissions, vods, adminStreams, filters);
}

// --- Reading the page -------------------------------------------------------

type TableId = 'vod-table' | 'vtuber-table';

const tableOpening = (id: TableId): string => `<table class="table table-stack" id="${id}" role="table">`;

/** The markup of one table, from its opening tag to its end. */
function tableOf(html: string, id: TableId): string {
  const start = html.indexOf(tableOpening(id));
  assert(start !== -1, `the page has #${id}`);
  return html.slice(start, html.indexOf('</table>', start));
}

/** A table's submission and archive rows, in page order. An empty state's row has no data-kind. */
function rowsOf(html: string, id: TableId): string[] {
  return tableOf(html, id).match(/<tr\b[^>]*\sdata-kind="[^>]*>[\s\S]*?<\/tr>/g) ?? [];
}

const vodRows = (html: string): string[] => rowsOf(html, 'vod-table');
const vtuberRows = (html: string): string[] => rowsOf(html, 'vtuber-table');

/** The value of a row's `name` attribute, as written, or null when its tag has none. */
function attr(row: string, name: string): string | null {
  const tag = row.slice(0, row.indexOf('>'));
  return new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null;
}

/** The text of a row's `[data-field=name]`, as written, or null when it has no such field. */
function fieldOf(row: string, name: string): string | null {
  return new RegExp(`data-field="${name}">([^<]*)<`).exec(row)?.[1] ?? null;
}

/** A row's cells, each with its `<td>`. */
function cellsOf(row: string): string[] {
  return row.match(/<td\b[^>]*>[\s\S]*?<\/td>/g) ?? [];
}

/** The text of a cell, its tags removed. */
const textOf = (markup: string): string => markup.replace(/<[^>]*>/g, '').trim();

/** The class of each cell of a row, in order. */
const cellClasses = (row: string): string => cellsOf(row).map((cell) => /^<td [^>]*class="([^"]*)"/.exec(cell)?.[1] ?? '').join(' | ');

/** A row's pills in order, as "tone label": a correction's violet 修正 tag comes first. */
function pillsOf(row: string): string {
  return [...row.matchAll(/<span class="pill tone-([a-z]+)">([^<]*)<\/span>/g)].map((match) => `${match[1]} ${match[2]}`).join(', ');
}

function rowWithId(rows: string[], id: string): string {
  const row = rows.find((candidate) => attr(candidate, 'data-id') === id);
  if (row === undefined) throw new Error(`no row has the id ${id}`);
  return row;
}

function rowTitled(html: string, title: string): string {
  const row = vodRows(html).find((candidate) => fieldOf(candidate, 'title') === title);
  if (row === undefined) throw new Error(`no VOD row is titled ${title}`);
  return row;
}

/** The 歌曲 cell of a VOD row; the row's data-songs says the same. */
function songCountOf(row: string): number {
  const match = /<td role="cell" class="cell-songs mono">(\d+)<\/td>/.exec(row);
  if (match === null) throw new Error('the row has no song count');
  assertEqual(attr(row, 'data-songs'), match[1], 'data-songs says what the 歌曲 cell says');
  return Number(match[1]);
}

/** The count on a segment of the Segmented, `VOD 提交` or `VTuber 推薦`. */
function segmentCount(html: string, view: 'vod' | 'vtuber'): number {
  const label = view === 'vod' ? 'VOD 提交' : 'VTuber 推薦';
  const match = new RegExp(`data-kind-view="${view}"[^>]*>${label} <span class="count mono">(\\d+)</span>`).exec(html);
  if (match === null) throw new Error(`no segment count for ${view}`);
  return Number(match[1]);
}

/** The description's 場 figure: how many VODs the page covers. */
function headerVodCount(html: string): number {
  const match = /<p class="page-desc">提交狀態總覽 · \d+ 位 VTuber、(\d+) 場 VOD<\/p>/.exec(html);
  if (match === null) throw new Error('the page description has no VOD count');
  return Number(match[1]);
}

interface Chip {
  status: string;
  href: string;
  current: string | null;
  text: string;
}

/** The chips of one table's set, in order. */
function chipsOf(html: string, table: 'vod' | 'vtuber'): Chip[] {
  const start = html.indexOf(`<nav class="chips" data-chips-for="${table}"`);
  assert(start !== -1, `the page has the ${table} chips`);
  const set = html.slice(start, html.indexOf('</nav>', start));
  return [...set.matchAll(/<a ([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attributes, inner]) => ({
    status: /data-chip-status="([^"]*)"/.exec(attributes)?.[1] ?? '',
    href: /href="([^"]*)"/.exec(attributes)?.[1] ?? '',
    current: /aria-current="([^"]*)"/.exec(attributes)?.[1] ?? null,
    text: textOf(inner),
  }));
}

const chipTexts = (html: string, table: 'vod' | 'vtuber'): string => chipsOf(html, table).map((chip) => chip.text).join(' | ');

const chipFor = (chips: Chip[], status: string): Chip => {
  const chip = chips.find((candidate) => candidate.status === status);
  if (chip === undefined) throw new Error(`no chip for ${status}`);
  return chip;
};

/** The VOD chips' counts, keyed by their data-chip-status. */
function vodChipCounts(html: string): Record<'all' | 'pending' | 'approved' | 'admin_done' | 'rejected', number> {
  const counts = Object.fromEntries(chipsOf(html, 'vod').map((chip) => [chip.status, Number(/(\d+)$/.exec(chip.text)?.[1])]));
  return counts as Record<'all' | 'pending' | 'approved' | 'admin_done' | 'rejected', number>;
}

// --- The page's text and filters --------------------------------------------

function testEscapesUserContent(): void {
  const html = render();
  assert(!html.includes(XSS), 'raw script payload must never be emitted');
  assert(html.includes('&lt;script&gt;alert(document.domain)&lt;/script&gt;'), 'display name and stream title are escaped');
  console.log('status page escapes user content');
}

function testEveryStoredValueIsEscaped(): void {
  // One value that would break out of an attribute or of text, in every column the page reads.
  const hostile = '"><img src=x onerror=alert(1)>';
  const html = renderPage(
    [{ ...submissions[1], id: hostile, slug: hostile, display_name: hostile, avatar_url: hostile, reviewer_note: hostile, submitted_at: hostile, reviewed_at: hostile }],
    [{ ...vods[0], id: hostile, streamer_slug: hostile, video_id: hostile, stream_title: hostile, stream_date: hostile, status: 'rejected', reviewer_note: hostile, submitted_at: hostile, reviewed_at: hostile }],
    [{ ...adminStreams[2], streamer_id: hostile, video_id: hostile, title: hostile, date: hostile }],
  );
  assert(!html.includes('<img src=x'), 'no stored value becomes markup');
  console.log('status page escapes every stored value, attributes included');
}

function testFilterChips(): void {
  const html = render({ vtuber: 'pending', vod: 'all' });
  const vtuber = chipsOf(html, 'vtuber');
  assertEqual(chipFor(vtuber, 'pending').current, 'page', 'the active VTuber filter is marked aria-current');
  assertEqual(chipFor(vtuber, 'pending').href, '/status?vtuber=pending&amp;view=vtuber', 'and keeps its href');
  assertEqual(chipFor(vtuber, 'all').current, null, 'the others are not current');
  assertEqual(chipFor(vtuber, 'all').href, '/status?view=vtuber', 'an inactive VTuber filter keeps its href');
  const vod = chipsOf(html, 'vod');
  assertEqual(chipFor(vod, 'pending').href, '/status?vtuber=pending&amp;vod=pending&amp;view=vod', 'VOD chips preserve the other axis');
  assertEqual(chipFor(vod, 'all').current, 'page', 'the VOD list is unfiltered');
  assertEqual(vod.filter((chip) => chip.current !== null).length, 1, 'one VOD chip is current');
  console.log('status page renders filter chips with preserved hrefs');
}

function testChipLinks(): void {
  // The VTuber set's links open the VTuber table. A VOD link that keeps a VTuber filter has to say it
  // is a VOD link, or the page it opens would show the VTuber table; any other says nothing of the view.
  for (const vtuber of VTUBER_FILTERS) {
    for (const vod of VOD_FILTERS) {
      const html = render({ vtuber, vod });
      for (const chip of chipsOf(html, 'vtuber')) {
        assert(/[?&](?:amp;)?view=vtuber$/.test(chip.href), `?vtuber=${vtuber}&vod=${vod}: ${chip.href} opens the VTuber table`);
      }
      for (const chip of chipsOf(html, 'vod')) {
        const kept = vtuber === 'all' ? !chip.href.includes('view=') : /[?&](?:amp;)?view=vod$/.test(chip.href);
        assert(kept, `?vtuber=${vtuber}&vod=${vod}: ${chip.href} ${vtuber === 'all' ? 'has no view' : 'opens the VOD table'}`);
      }
    }
  }
  console.log('status page sends each chip to its own table');
}

function testChipsAreLabelledAndCounted(): void {
  const html = render();
  assertEqual(chipTexts(html, 'vod'), '全部 · 4 | 審核中 · 1 | 已通過 · 0 | 已收錄 · 3 | 未通過 · 0', 'the VOD chips, counted over all rows');
  assertEqual(chipTexts(html, 'vtuber'), '全部 · 2 | 審核中 · 0 | 已通過 · 1 | 未通過 · 1', 'the VTuber chips have no 已收錄');
  assertEqual(chipsOf(html, 'vod').map((chip) => chip.status).join(), 'all,pending,approved,admin_done,rejected', 'the VOD chips’ statuses');
  assertEqual(chipsOf(html, 'vtuber').map((chip) => chip.status).join(), 'all,pending,approved,rejected', 'the VTuber chips’ statuses');
  assert(html.includes('審核中 · <span class="count">1</span>'), 'a count is its own span, for the browser to rewrite');

  // A server filter narrows the rows, not the counts.
  const filtered = render({ vtuber: 'rejected', vod: 'pending' });
  assertEqual(chipTexts(filtered, 'vod'), chipTexts(html, 'vod'), 'VOD counts stay the totals');
  assertEqual(chipTexts(filtered, 'vtuber'), chipTexts(html, 'vtuber'), 'VTuber counts stay the totals');
  console.log('status page labels its chips and counts every row');
}

function testFiltersAreForScripts(): void {
  const html = render();
  const start = html.indexOf('<div class="card filters">');
  assert(start !== -1, 'the filters are a card');
  const card = html.slice(start, html.indexOf('<div class="card table-wrap"', start));

  assert(card.includes('<div class="seg" id="kind-seg" role="group" aria-label="提交類型" data-js-only hidden>'), 'the Segmented is for scripts');
  assert(/<button type="button" data-kind-view="vod" aria-pressed="true">VOD 提交 <span class="count mono">4<\/span><\/button>/.test(card), 'VOD 提交 is pressed, with its count');
  assert(/<button type="button" data-kind-view="vtuber" aria-pressed="false">VTuber 推薦 <span class="count mono">2<\/span><\/button>/.test(card), 'VTuber 推薦 with its count');

  const search = /<div class="search" data-js-only hidden>([\s\S]*?)<\/div>/.exec(card)?.[1] ?? '';
  assert(search.includes('<label class="sr-only" for="status-search">搜尋提交</label>'), 'the search has a label');
  assert(/<input id="status-search"[^>]*placeholder="搜尋提交編號、影片網址、標題或 VTuber"/.test(search), 'and its placeholder');

  const select = /<div class="filter-vtuber" data-js-only hidden>([\s\S]*?)<\/div>/.exec(card)?.[1] ?? '';
  assert(select.includes('<label class="sr-only" for="vtuber-filter">VTuber</label>'), 'the VTuber select has a label');
  assert(select.includes('<select id="vtuber-filter" class="select" autocomplete="off"><option value="">全部 VTuber</option>'), 'and starts at 全部 VTuber, not put back by a browser over unfiltered rows');

  assertEqual((card.match(/data-js-only/g) ?? []).length, 3, 'those three are the controls that need a script');
  assert(/<nav class="chips" data-chips-for="vod" aria-label="VOD 提交狀態篩選">\s*<span class="chips-name" data-no-js>VOD 提交<\/span>/.test(card), 'the VOD set names its table');
  assert(/<nav class="chips" data-chips-for="vtuber" aria-label="VTuber 提交狀態篩選">\s*<span class="chips-name" data-no-js>VTuber 推薦<\/span>/.test(card), 'the VTuber set names its table');
  const vodSet = card.slice(card.indexOf('data-chips-for="vod"'), card.indexOf('data-chips-for="vtuber"'));
  assert(vodSet.includes('修正投稿會標上「修正」'), 'the hint stands beside the VOD chips');
  assertEqual((card.match(/修正投稿會標上「修正」/g) ?? []).length, 1, 'and only there');
  console.log('status page hides its scripted controls until a script shows them');
}

function testVtuberFilterOptions(): void {
  // Strokes order these names, not code points: 王 (4 strokes) before 李 (7).
  const named = (slug: string, name: string): SubmissionSummary => ({ ...submissions[0], id: `sub-${slug}`, slug, display_name: name });
  const vod = (slug: string): VodSubmissionSummary => ({ ...vods[0], id: `vod-${slug}`, streamer_slug: slug });
  const optionsUnder = (filters: Filters): string => {
    const html = renderPage(
      [named('li', '李白'), named('wang', '王維'), named('quiet', '沒有投稿')],
      [vod('li'), vod('wang'), vod('li')],
      [adminStreams[2]],
      filters,
    );
    return [...(/<select id="vtuber-filter"[^>]*>([\s\S]*?)<\/select>/.exec(html)?.[1] ?? '').matchAll(/<option value="([^"]*)">([^<]*)<\/option>/g)]
      .map((match) => `${match[1]}=${match[2]}`)
      .join(' ');
  };
  assertEqual(optionsUnder(NO_FILTERS), '=全部 VTuber wang=王維 li=李白 gabu=gabu', 'each slug of the VOD rows once, by name');
  // A server filter lists fewer rows, and only their VTubers are offered: no option leads to an empty list.
  assertEqual(optionsUnder({ vtuber: 'all', vod: 'admin_done' }), '=全部 VTuber gabu=gabu', 'the VTubers of the rows listed');
  console.log('status page offers the VTubers of its VOD rows, by name');
}

// --- Rows -------------------------------------------------------------------

function testVodTable(): void {
  const html = render();
  assert(!html.includes('<details'), 'no group cards');
  const rows = vodRows(html);
  assertEqual(rows.length, 4, 'two submissions and the two archived VODs none stands for');
  assertEqual(pillsOf(rowWithId(rows, 'vod-1')), 'warn 審核中', 'a pending VOD reads 審核中');
  assertEqual(pillsOf(rowWithId(rows, 'vod-2')), 'info 已收錄', 'an approved submission of an archived VOD reads 已收錄');
  assertEqual(songCountOf(rowWithId(rows, 'vod-1')), 19, 'with its song count');
  assert(rowWithId(rows, 'vod-1').includes('src="https://yt3.ggpht.com/avatar=s96"'), "a row shows its VTuber's avatar");
  assert(rowWithId(rows, 'vod-1').includes('<span data-field="vtuber-name">浠Mizuki</span>'), 'and name');
  assert(textOf(/<p class="row-meta">([\s\S]*?)<\/p>/.exec(rowWithId(rows, 'vod-1'))?.[1] ?? '').includes('2026-08-22'), 'and the stream date');
  assert(rowWithId(rows, 'vod-1').includes('<code class="mono">vod-1</code>'), 'and the ID');
  console.log('status page lists every VOD in one table');
}

function testPendingCountUsesEffectiveStatus(): void {
  // vod-3 is a new submission still pending whose VOD admin archived on its own (adm-3). Its own
  // review is still open, so it reads 審核中 with its own list's count, it is counted as 審核中,
  // and the archived VOD keeps its own 已收錄 row beside it.
  const html = renderPage(submissions, vodsWithImportedPending, adminStreams);
  assertEqual(vodChipCounts(html).pending, 2, 'both pending submissions are counted');
  const mizuki = vodRows(html).filter((row) => attr(row, 'data-vtuber') === 'mizuki');
  assertEqual(mizuki.length, 4, 'three submissions and the archived VOD row');
  assertEqual(mizuki.filter((row) => pillsOf(row) === 'info 已收錄').length, 2, 'vod-2 and the archived VOD read 已收錄');
  const pending = rowWithId(vodRows(html), 'vod-3');
  assertEqual(pillsOf(pending), 'warn 審核中', 'vod-3 reads 審核中');
  assertEqual(songCountOf(pending), 12, 'with its own song count');
  console.log('status page counts pending VODs by their effective status');
}

function testVodIdentitySurvivesVtuberFilter(): void {
  const html = render({ vtuber: 'rejected', vod: 'all' });
  assertEqual(vtuberRows(html).map((row) => attr(row, 'data-id')).join(), 'sub-2', 'the VTuber table lists the rejected submission alone');
  const row = vodRows(html)[0];
  assert(row.includes('src="https://yt3.ggpht.com/avatar=s96"'), 'a VOD row keeps the avatar the VTuber filter hides');
  assertEqual(fieldOf(row, 'vtuber-name'), '浠Mizuki', 'and the name');
  assertEqual(segmentCount(html, 'vtuber'), 2, 'the VTuber count stays the total, not the filtered count');
  console.log('status page keeps VOD identity metadata under a VTuber filter');
}

function testRowAttributes(): void {
  const noSlug: SubmissionSummary = { id: 'sub-00000001', slug: '', display_name: '新人', avatar_url: '', status: 'pending', submitted_at: '2026-12-20 09:00:00', reviewed_at: null, reviewer_note: '' };
  const pendingVod: VodSubmissionSummary = {
    id: 'vod-0123abcd', streamer_slug: 'mizuki', video_id: 'abcdefghijk', stream_title: '歌回', stream_date: '2026-12-19', status: 'pending',
    submitted_at: '2026-12-20T10:00:00.000Z', reviewed_at: null, reviewer_note: '', kind: 'new', song_count: 12,
  };
  const html = renderPage([noSlug], [pendingVod], [archivedStream]);

  const row = rowWithId(vodRows(html), 'vod-0123abcd');
  assertEqual(
    row.slice(0, row.indexOf('>') + 1),
    '<tr role="row" data-id="vod-0123abcd" data-kind="vod" data-status="pending" data-vtuber="mizuki" data-video="abcdefghijk" data-songs="12" data-submitted="2026-12-20 18:00" data-reviewed="">',
    'a pending new VOD',
  );
  assertEqual(cellsOf(row).length, 5, 'five cells');
  assertEqual(textOf(cellsOf(row)[3]), '2026-12-20 18:00', '提交 shows the time the attribute has');
  assertEqual(textOf(cellsOf(row)[4]), '—', '審核 before a review');

  const archived = vodRows(html).find((candidate) => attr(candidate, 'data-id') === null);
  assert(archived !== undefined, 'the archived-only row has no data-id');
  assertEqual(attr(archived!, 'data-kind'), 'vod', 'an archived VOD is a VOD');
  assertEqual(attr(archived!, 'data-status'), 'admin_done', 'and 已收錄');
  assertEqual(attr(archived!, 'data-submitted'), '', 'with no submission time');
  assertEqual(attr(archived!, 'data-reviewed'), '', 'nor a review time');
  assertEqual(attr(archived!, 'data-video'), ARCHIVED_VIDEO, 'its video');
  assertEqual(attr(archived!, 'data-songs'), '7', 'and the stream’s song count');
  assertEqual(textOf(cellsOf(archived!)[3]), '—', '提交 on an archived-only row');
  assertEqual(textOf(cellsOf(archived!)[4]), '—', '審核 on an archived-only row');
  assert(!archived!.includes('<code'), 'and no ID in it');

  const vtuber = rowWithId(vtuberRows(html), 'sub-00000001');
  assertEqual(
    vtuber.slice(0, vtuber.indexOf('>') + 1),
    '<tr role="row" data-id="sub-00000001" data-kind="vtuber" data-status="pending" data-vtuber="" data-submitted="2026-12-20 17:00" data-reviewed="">',
    'a VTuber recommendation with no slug yet: no video and no songs',
  );
  assertEqual(cellsOf(vtuber).length, 4, 'four cells');

  const reviewed = rowWithId(vodRows(render()), 'vod-2');
  assertEqual(attr(reviewed, 'data-reviewed'), '2026-07-26 20:30', 'a reviewed row has its time');
  assertEqual(textOf(cellsOf(reviewed)[4]), '2026-07-26 20:30', 'and 審核 shows it');

  const onArchived = renderVodSection([submissionOnArchivedVod('correction')], [archivedStream]);
  assertEqual(attr(rowWithId(vodRows(onArchived), 'vod-on-archived'), 'data-kind'), 'correction', 'a correction of an archived VOD');
  const notArchived = renderVodSection([submissionOnArchivedVod('correction')], []);
  assertEqual(attr(rowWithId(vodRows(notArchived), 'vod-on-archived'), 'data-kind'), 'vod', 'a correction of a stream not archived reads as a VOD');
  console.log('status page puts the row data on every row');
}

function testTitlesNamesAndReasonsAreFields(): void {
  const html = render();
  const vod = rowWithId(vodRows(html), 'vod-2');
  assertEqual(fieldOf(vod, 'title'), '【合唱歌枠】相遇的起點', 'the stream title');
  assertEqual(fieldOf(vod, 'vtuber-name'), '浠Mizuki', 'the VTuber name');
  assertEqual(fieldOf(vod, 'reason'), null, 'no reason on an approved row');
  const vtuber = rowWithId(vtuberRows(html), 'sub-1');
  assertEqual(fieldOf(vtuber, 'title'), '浠Mizuki', 'a recommendation is titled by its name');
  assertEqual(fieldOf(vtuber, 'vtuber-name'), null, 'which is not said twice');
  assert(vtuber.includes('<span class="mono">mizuki</span>') && vtuber.includes('<code class="mono">sub-1</code>'), 'slug and ID');
  for (const row of [vod, vtuber]) {
    const avatar = /<span class="row-avatar" data-field="avatar">([\s\S]*?)<\/span><div class="row-text">/.exec(row)?.[1] ?? '';
    assert(avatar.startsWith('<img class="avatar"') && avatar.includes('<span class="avatar avatar-'), 'the avatar field holds the image and its tile');
  }
  console.log('status page marks the fields that tracking reads');
}

function testRejectionReason(): void {
  const row = rowWithId(vtuberRows(render()), 'sub-2');
  assert(row.includes('原因：<span data-field="reason">不是 VTuber 頻道</span>'), 'rejected rows show the reviewer note');
  const noted = renderPage([{ ...submissions[0], reviewer_note: '備註' }], [], []);
  assert(!noted.includes('備註'), 'a note on a row that is not rejected stays private');
  const silent = renderPage([{ ...submissions[1], reviewer_note: '' }], [], []);
  // The row, not the page: the page's script writes the same word into 我的提交.
  assert(!rowWithId(vtuberRows(silent), 'sub-2').includes('原因：'), 'a rejection without a note has no reason line');
  console.log('status page shows rejection reasons');
}

function testRejectedReadsAsNotPassed(): void {
  const rejected: VodSubmissionSummary = { ...vods[0], status: 'rejected', reviewer_note: '時間軸錯誤', reviewed_at: '2026-08-23T01:00:00.000Z' };
  for (const filters of [NO_FILTERS, { vtuber: 'rejected', vod: 'rejected' } as const]) {
    const html = renderPage(submissions, [rejected], [], filters);
    assert(!html.includes('已拒絕'), 'the public wording is 未通過');
    assertEqual(pillsOf(rowWithId(vodRows(html), 'vod-1')), 'danger 未通過', 'a rejected VOD');
    assertEqual(pillsOf(rowWithId(vtuberRows(html), 'sub-2')), 'danger 未通過', 'a rejected recommendation');
    assert(rowWithId(vodRows(html), 'vod-1').includes('<span class="pill tone-danger">未通過</span>'), 'in the danger tone');
    assertEqual(chipFor(chipsOf(html, 'vod'), 'rejected').text, '未通過 · 1', 'and its chip');
  }
  console.log('status page reads a rejection as 未通過');
}

function testCorrectionTag(): void {
  const cases = [
    { status: 'pending', pill: '<span class="pill tone-warn">審核中</span>' },
    { status: 'approved', pill: '<span class="pill tone-ok">已通過</span>' },
    { status: 'rejected', pill: '<span class="pill tone-neutral">未採用</span>' },
  ] as const;
  for (const { status, pill } of cases) {
    const html = renderVodSection([submissionOnArchivedVod('correction', { status })], [archivedStream]);
    const row = rowWithId(vodRows(html), 'vod-on-archived');
    assert(
      row.includes(`<span class="status-pills" data-field="status"><span class="pill tone-violet">修正</span>${pill}</span>`),
      `a ${status} correction: the violet tag right before the pill, and the field holds just the two`,
    );
  }
  const plain = rowWithId(vodRows(render()), 'vod-1');
  assert(plain.includes('<span class="status-pills" data-field="status"><span class="pill tone-warn">審核中</span></span>'), 'a new submission has no tag');
  console.log('status page tags corrections before their state');
}

function testUntitledRow(): void {
  const html = renderPage([], [{ ...vods[0], stream_title: '' }], [{ ...archivedStream, title: '' }]);
  const rows = vodRows(html);
  assertEqual(rows.length, 2, 'the submission and the archived VOD');
  for (const row of rows) {
    assert(cellsOf(row)[0].includes('<p class="row-title">—</p>'), 'an untitled VOD shows —');
    assertEqual(fieldOf(row, 'title'), null, 'which is no title');
  }
  console.log('status page shows — for an untitled VOD without calling it a title');
}

/** A column that may be NULL reads as empty: one odd row does not cost everyone the page. */
function testNullColumnsReadAsEmpty(): void {
  // The row types say string, but schema.sql (and admin's streams) lets these columns be NULL. Each
  // row with no time goes first in its list, so that only the page can put it last.
  const nullVod = {
    ...vods[0], id: null, video_id: 'oddVideo001', stream_title: null, stream_date: null,
    status: null, submitted_at: null, reviewed_at: null, reviewer_note: null,
  } as unknown as VodSubmissionSummary;
  const unexplainedVod = {
    ...vods[1], id: 'vod-4', video_id: 'oddVideo002', status: 'rejected',
    submitted_at: '2026-01-01T00:00:00.000Z', reviewer_note: null,
  } as unknown as VodSubmissionSummary;
  // With an empty slug (it cannot be NULL), the avatar's gradient falls back to the ID, here NULL.
  const nullVtuber = {
    id: null, slug: '', display_name: '怪', avatar_url: null,
    status: null, submitted_at: null, reviewed_at: null, reviewer_note: null,
  } as unknown as SubmissionSummary;
  const unexplainedVtuber = {
    ...submissions[1], id: 'sub-3', submitted_at: '2025-01-01T00:00:00.000Z', reviewer_note: null,
  } as unknown as SubmissionSummary;
  const nullStream = { ...adminStreams[2], id: null, created_at: null } as unknown as AdminStreamSummary;

  const html = renderPage([nullVtuber, ...submissions, unexplainedVtuber], [nullVod, unexplainedVod, ...vods], [nullStream]);
  const meta = (row: string): string => /<p class="row-meta">([\s\S]*?)<\/p>/.exec(row)?.[1] ?? '';

  const [first, second, third, odd, archive] = vodRows(html);
  assertEqual([first, second, third].map((row) => attr(row, 'data-id')).join(' '), 'vod-1 vod-2 vod-4', 'the VOD rows with a time, newest first');
  assertEqual(attr(odd, 'data-video'), 'oddVideo001', 'then the one with none');
  assertEqual(attr(archive, 'data-status'), 'admin_done', 'and the archived VODs after the submissions, as ever');
  assertEqual(attr(odd, 'data-id'), null, 'no ID, no attribute');
  assertEqual(attr(odd, 'data-status'), 'pending', 'no status reads as under review');
  assertEqual(attr(odd, 'data-submitted'), '', 'no submission time');
  assertEqual(attr(odd, 'data-reviewed'), '', 'no review time');
  assert(cellsOf(odd)[0].includes('<p class="row-title">—</p>'), 'no title shows —');
  assertEqual(meta(odd), '<span data-field="vtuber-name">浠Mizuki</span>', 'no date and no ID leave the name alone');
  assertEqual(cellsOf(odd).slice(3).map(textOf).join(' '), '— —', 'no times show —');
  assertEqual(cellClasses(odd).split(' | ').slice(3).join(', '), 'mono cell-time cell-submitted cell-empty, mono cell-time cell-reviewed cell-empty', 'and stay off a phone’s line');
  assertEqual(fieldOf(third, 'reason'), null, 'a rejection with no note gives no reason');

  const [newest, older, oldest, oddVtuber] = vtuberRows(html);
  assertEqual([newest, older, oldest].map((row) => attr(row, 'data-id')).join(' '), 'sub-2 sub-1 sub-3', 'the VTuber rows with a time, newest first');
  assertEqual(fieldOf(oddVtuber, 'title'), '怪', 'then the one with none');
  assertEqual(attr(oddVtuber, 'data-id'), null, 'no ID, no attribute');
  assertEqual(attr(oddVtuber, 'data-status'), 'pending', 'no status reads as under review');
  assertEqual(attr(oddVtuber, 'data-submitted'), '', 'no submission time');
  assertEqual(meta(oddVtuber), '', 'and nothing to put under the name');
  assert(!oddVtuber.includes('<img'), 'no avatar URL, no picture');
  assertEqual(cellsOf(oddVtuber).slice(2).map(textOf).join(' '), '— —', 'no times show —');
  assertEqual(fieldOf(oldest, 'reason'), null, 'a rejection with no note gives no reason');

  assert(![...vodRows(html), ...vtuberRows(html)].some((row) => />null<|="null"/.test(row)), 'and no NULL is written out');
  console.log('status page reads a NULL column as empty, in both tables');
}

function testTaiwanTime(): void {
  const shown = (stored: string): string => {
    const html = renderPage([], [{ ...vods[0], submitted_at: stored }], []);
    return textOf(cellsOf(vodRows(html)[0])[3]);
  };
  const zone = process.env.TZ;
  // The worker runs in UTC, a developer's machine may not.
  for (const TZ of ['UTC', 'Asia/Taipei']) {
    process.env.TZ = TZ;
    assertEqual(shown('2026-12-20 10:00:00'), '2026-12-20 18:00', `${TZ}: the database writes a time with a space`);
    assertEqual(shown('2026-12-20T10:00:59.999Z'), '2026-12-20 18:00', `${TZ}: admin with a T`);
    assertEqual(shown('2026-12-31 16:00:00'), '2027-01-01 00:00', `${TZ}: eight hours on is another year`);
    assertEqual(shown('2026-12-20'), '2026-12-20', `${TZ}: a date alone has no time to move`);
    assertEqual(shown('2026-13-45 99:99:00'), '2026-13-45 99:99', `${TZ}: what is no time shows as it is, and costs nobody the page`);
  }
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;

  const times = { submitted_at: '2026-12-20 10:00:00', reviewed_at: '2026-12-20T20:30:00.000Z' };
  const html = renderPage([{ ...submissions[0], ...times }], [{ ...vods[0], ...times }], []);
  for (const row of [vodRows(html)[0], vtuberRows(html)[0]]) {
    const moved = '2026-12-20 18:00, 2026-12-21 04:30';
    assertEqual(cellsOf(row).slice(-2).map(textOf).join(', '), moved, `${attr(row, 'data-kind')}: 提交 and 審核`);
    assertEqual(['data-submitted', 'data-reviewed'].map((name) => attr(row, name)).join(', '), moved, 'and what 我的提交 reads');
  }
  console.log('status page gives its times in Taiwan’s');
}

function testNotArchivedYet(): void {
  const approved = (vodSubmission: VodSubmissionSummary, streams: AdminStreamSummary[]): string =>
    cellsOf(rowWithId(vodRows(renderVodSection([vodSubmission], streams)), vodSubmission.id))[2];

  const unarchived = approved(submissionOnArchivedVod('new', { status: 'approved' }), []);
  assert(unarchived.includes('已通過') && unarchived.includes('<p class="row-note">尚未收錄</p>'), 'approved, not archived yet');
  assert(!/data-field="status">(?:(?!<\/td>)[\s\S])*尚未收錄[\s\S]*?<\/span><p/.test(unarchived), 'the note stands after the status field');
  assert(unarchived.includes('<span class="status-pills" data-field="status"><span class="pill tone-ok">已通過</span></span>'), 'the field holds the pill alone');

  // A stored correction of a stream not yet public reads like any submission.
  assert(approved(submissionOnArchivedVod('correction', { status: 'approved' }), []).includes('尚未收錄'), 'a correction read as new has it too');

  assert(!approved(submissionOnArchivedVod('correction', { status: 'approved' }), [archivedStream]).includes('尚未收錄'), 'an approved correction is not waiting to be archived');
  assert(!approved(submissionOnArchivedVod('new', { status: 'approved' }), [archivedStream]).includes('尚未收錄'), '已收錄 is archived');
  assert(!vodRows(renderVodSection([submissionOnArchivedVod('new')], [])).join('').includes('尚未收錄'), 'a pending row says nothing of it');
  console.log('status page says 尚未收錄 under an approved VOD that is not archived');
}

function testOrder(): void {
  // Times are written with a space or a 'T' between date and time, and both mean the same.
  const at = (id: string, submittedAt: string): VodSubmissionSummary => ({ ...vods[0], id, video_id: id, submitted_at: submittedAt, stream_title: id });
  const stream = (id: string, date: string): AdminStreamSummary => ({ ...archivedStream, id, video_id: id, date, title: date });
  const html = renderPage(
    [],
    [at('vod-10', '2026-12-20T10:00:00.000Z'), at('vod-12', '2026-12-20 12:00:00'), at('vod-11', '2026-12-20T11:00:00.000Z')],
    [stream('a', '2026-12-01'), stream('b', '2026-12-10')],
  );
  assertEqual(
    vodRows(html).map((row) => fieldOf(row, 'title')).join(' '),
    'vod-12 vod-11 vod-10 2026-12-10 2026-12-01',
    'submissions newest first, then archived-only rows by stream date, newest first',
  );

  const tied = renderPage([], [at('vod-first', '2026-12-20 10:00:00'), at('vod-second', '2026-12-20 10:00:00')], []);
  assertEqual(vodRows(tied).map((row) => attr(row, 'data-id')).join(), 'vod-first,vod-second', 'equal times keep the query’s order');

  const sub = (id: string, status: SubmissionSummary['status'], submittedAt: string): SubmissionSummary => ({ ...submissions[0], id, status, submitted_at: submittedAt });
  const recommended = renderPage(
    [sub('sub-old', 'pending', '2026-01-01 00:00:00'), sub('sub-new', 'rejected', '2026-03-01 00:00:00'), sub('sub-mid', 'approved', '2026-02-01 00:00:00')],
    [],
    [],
  );
  assertEqual(vtuberRows(recommended).map((row) => attr(row, 'data-id')).join(), 'sub-new,sub-mid,sub-old', 'recommendations too, whatever their status');
  console.log('status page orders rows newest first');
}

// --- The page around the tables ---------------------------------------------

function testHeader(): void {
  const html = render();
  assert(html.includes('<title>Prism Nova — 提交狀態</title>'), 'the title stays');
  assert(html.includes('<p class="eyebrow">Nova · 投稿</p>') && html.includes('<h1>提交狀態</h1>'), 'eyebrow and heading');
  assert(html.includes('<p class="page-desc">提交狀態總覽 · 2 位 VTuber、4 場 VOD</p>'), 'the description counts VTubers and VODs');
  assert(html.includes('<a href="/status" aria-current="page">提交狀態</a>'), 'the nav marks this page');
  const local = renderPage(submissions, vods, adminStreams, NO_FILTERS, { ...DEFAULT_TOOL_ORIGINS, crystal: 'http://localhost:8788' });
  assert(local.includes('href="http://localhost:8788/qa"'), 'the links to the other tools follow the origins given');
  console.log('status page renders on the shell');
}

function testMineSkeleton(): void {
  const html = render();
  const start = html.indexOf('<section id="mine"');
  const mine = html.slice(start, html.indexOf('</section>', start));
  assert(/^<section id="mine" class="card mine" aria-labelledby="mine-heading" hidden>/.test(mine), '#mine is hidden');
  for (const part of [
    '<h2 class="card-title" id="mine-heading">我的提交</h2>',
    '<span class="pill tone-neutral" id="mine-count"></span>',
    '<p class="card-sub">本機紀錄：只存在這個瀏覽器，不會上傳</p>',
    '<ol id="mine-list"></ol>',
    '<div id="mine-more" hidden><button type="button" class="btn" id="mine-all">顯示全部</button></div>',
    '<p id="mine-empty"></p>',
    '<form id="track-form">',
    '<label for="track-input">追蹤其他提交</label>',
    'placeholder="提交編號或影片網址，例如 vod-9c04a7f2"',
    '<button type="submit" class="btn">加入</button>',
    '<p id="track-msg" class="hint" aria-live="polite"></p>',
  ]) {
    assert(mine.includes(part), `#mine has ${part}`);
  }
  assert(/<input id="track-input"[^>]*>/.test(mine), 'and the field #track-input');
  assert(start < html.indexOf('<section id="all"'), 'it comes before 所有提交');
  assert(/<section id="all"[^>]*>\s*<h2[^>]*>所有提交<\/h2>/.test(html), 'which its own heading names');
  console.log('status page carries the 我的提交 card, hidden');
}

function testHeadersAreScoped(): void {
  const html = render();
  const headers = html.match(/<th(?=[\s>])[^>]*>[^<]*<\/th>/g) ?? [];
  assertEqual(headers.length, (html.match(/<th(?=[\s>])/g) ?? []).length, 'every header cell is read');
  assert(headers.every((header) => header.startsWith('<th scope="col" role="columnheader">')), 'every <th> is scoped to its column');
  assertEqual(headers.map(textOf).join(' '), '影片 歌曲 狀態 提交 審核 VTuber 狀態 提交 審核', 'the VOD columns, then the VTuber ones');
  console.log('status page scopes every table header');
}

function testTableRegions(): void {
  const html = render({ vtuber: 'approved', vod: 'pending' });
  for (const [table, filter, caption] of [['vod-table', 'pending', 'VOD 提交列表'], ['vtuber-table', 'approved', 'VTuber 推薦列表']] as const) {
    const at = html.indexOf(tableOpening(table));
    const wrap = html.slice(html.lastIndexOf('<div', at), at).trim();
    assert(wrap.startsWith('<div class="card table-wrap"'), `#${table} sits in a .table-wrap`);
    assert(wrap.includes('role="region"') && wrap.includes('tabindex="0"'), `the #${table} region takes the keyboard's focus`);
    assert(wrap.includes(`data-server-filter="${filter}"`), `and says the server filter`);
    const captionId = /aria-labelledby="([^"]+)"/.exec(wrap)?.[1] ?? '';
    assert(tableOf(html, table).includes(`<caption class="sr-only" id="${captionId}">${caption}</caption>`), `its caption names it: ${caption}`);
  }
  assert(render().includes('data-server-filter="all"'), 'unfiltered tables say all');
  console.log('status page lets the keyboard scroll each table');
}

function testTableRoles(): void {
  // Named in the markup, because a browser drops them when the stylesheet turns a table into blocks.
  for (const html of [render(), renderPage([], [], [])]) {
    for (const id of ['vod-table', 'vtuber-table'] as const) {
      const table = tableOf(html, id);
      for (const [tag, role] of [['thead', 'rowgroup'], ['tbody', 'rowgroup'], ['tr', 'row'], ['th', 'columnheader'], ['td', 'cell']]) {
        const openings = table.match(new RegExp(`<${tag}(?=[\\s>])[^>]*>`, 'g')) ?? [];
        assert(openings.length > 0 && openings.every((opening) => opening.includes(` role="${role}"`)), `#${id}: every <${tag}> is a ${role}`);
      }
    }
  }
  console.log('status page names the roles of both tables');
}

function testCellsSayWhatTheyAre(): void {
  const html = render();
  assertEqual(
    cellClasses(rowWithId(vodRows(html), 'vod-1')),
    'cell-name | cell-songs mono | cell-status | mono cell-time cell-submitted | mono cell-time cell-reviewed cell-empty',
    'a VOD row not reviewed yet: only its empty time is marked',
  );
  assertEqual(
    cellClasses(vodRows(html).find((row) => attr(row, 'data-id') === null) ?? ''),
    'cell-name | cell-songs mono | cell-status | mono cell-time cell-submitted cell-empty | mono cell-time cell-reviewed cell-empty',
    'an archived-only row has neither time',
  );
  assertEqual(
    cellClasses(rowWithId(vtuberRows(html), 'sub-1')),
    'cell-name | cell-status | mono cell-time cell-submitted | mono cell-time cell-reviewed',
    'a reviewed recommendation',
  );
  console.log('status page classes its cells for the phone layout');
}

function testRowsStackOnPhones(): void {
  const css = pageCss();
  const phone = mediaBlock(css, '(max-width: 639px)');
  const rule = (selector: string): string[] => declarationsOf(phone, selector);
  const has = (selector: string, ...declarations: string[]): void => {
    for (const declaration of declarations) {
      assert(rule(selector).includes(declaration), `${selector} has ${declaration}`);
    }
  };
  // The name across the row, then the state under the title, then one quiet line that wraps.
  has('.table-stack tr[data-kind]', 'display: flex', 'flex-wrap: wrap', 'padding-left: 62px');
  has('.table-stack .cell-name', 'order: -2', 'flex: 0 0 calc(100% + 48px)', 'margin-left: -48px');
  has('.table-stack .cell-status', 'order: -1', 'flex: 0 0 100%');
  // The words of that line are the stylesheet's: the column heads already say them to a screen reader,
  // so their alternative text is empty, after a plain fallback for a browser without that syntax.
  for (const [selector, word] of [
    ['.table-stack .cell-songs::after', "' 首'"],
    ['.table-stack .cell-submitted::before', "'提交 '"],
    ['.table-stack .cell-reviewed::before', "'審核 '"],
  ]) {
    assertEqual(rule(selector).join('; '), `content: ${word}; content: ${word} / ''`, `the words of ${selector}`);
  }
  // A missing time is left out of that line, out of sight only, so that the row keeps all its cells.
  has('.table-stack .cell-empty', 'position: absolute', 'clip: rect(0, 0, 0, 0)', 'overflow: hidden');
  assert(!phone.includes('display: none'), 'nothing leaves the page');
  // The `content` property itself, not justify-content or align-content.
  assert(!/(?<![-\w])content\s*:/.test(css.replace(phone, '')), 'wider screens have the column heads, and no words');
  console.log('status page stacks its rows on a phone');
}

function testEmptyState(): void {
  // Rows there are, none of them under the filter.
  const html = renderPage(submissions, vods, [], { vtuber: 'pending', vod: 'admin_done' });
  const vtuber = tableOf(html, 'vtuber-table');
  const vod = tableOf(html, 'vod-table');
  assert(vtuber.includes('沒有符合「審核中」的 VTuber 提交'), 'filtered empty state keeps its text');
  assert(vtuber.includes('<a href="/status?vod=admin_done&amp;view=vtuber">清除篩選</a>'), 'and links back to the unfiltered VTuber list');
  assert(vod.includes('沒有符合「已收錄」的 VOD 提交'), 'the VOD filter');
  assert(vod.includes('<a href="/status?vtuber=pending&amp;view=vod">清除篩選</a>'), 'keeps the VTuber filter, and the VOD view');
  const unfiltered = renderPage(submissions, vods, [], { vtuber: 'all', vod: 'admin_done' });
  assert(tableOf(unfiltered, 'vod-table').includes('<a href="/status">清除篩選</a>'), 'with no VTuber filter there is no view to keep');
  assert(vtuber.includes('<thead role="rowgroup">') && vod.includes('<thead role="rowgroup">'), 'both tables keep their heads');
  assert(vtuber.includes('<td role="cell" colspan="4">') && vod.includes('<td role="cell" colspan="5">'), 'one row across every column');
  assertEqual(vtuberRows(html).length + vodRows(html).length, 0, 'the empty row is no row of data');

  const rejected = renderPage([submissions[0]], [], [], { vtuber: 'rejected', vod: 'all' });
  assert(tableOf(rejected, 'vtuber-table').includes('沒有符合「未通過」的 VTuber 提交'), '未通過, for 已拒絕');

  // No rows at all: nothing to clear, whatever the filter.
  for (const filters of [NO_FILTERS, { vtuber: 'rejected', vod: 'pending' } as const]) {
    const clear = renderPage([], [], [], filters);
    assert(tableOf(clear, 'vtuber-table').includes('尚無 VTuber 提交紀錄'), 'no recommendation at all');
    assert(tableOf(clear, 'vod-table').includes('尚無 VOD 提交紀錄'), 'no VOD at all');
    assert(!['vod-table', 'vtuber-table'].some((id) => tableOf(clear, id as TableId).includes('清除篩選')), 'and no link to clear');
  }
  console.log('status page keeps its empty states');
}

function testCarriesTheNonce(): void {
  const html = render();
  const inlineTags = html.match(/<(?:script|style)(?:\s[^>]*)?>/g) ?? [];
  assert(inlineTags.length >= 3, `page still ships its inline tags (found ${inlineTags.length})`);
  for (const tag of inlineTags) {
    assert(tag.includes(`nonce="${NONCE}"`), `inline tag carries the nonce — ${tag.slice(0, 60)}`);
  }
  console.log('status page stamps the nonce on every inline tag');
}

function testImageFallbacksAreScripted(): void {
  const html = render();
  assert(!/ on[a-z]+="/.test(html), 'no inline event-handler attribute survives (the CSP blocks them)');
  assert(/<img class="avatar"[^>]*data-fallback/.test(html), 'avatars are marked data-fallback');
  assert(!html.includes('ytimg.com'), 'the list shows avatars, not video thumbnails');
  assert(html.includes(`${IMAGE_FALLBACK_JS}`) && html.includes('initImageFallback(document);'), 'the page runs the fallback module');
  assert(html.includes("addEventListener('error'"), 'one delegated listener replaces the per-row handlers');
  assert(html.includes('dataset.fallback'), 'the listener only touches images that opted in');
  console.log('status page falls back to tiles from one delegated listener');
}

// --- Avatars ----------------------------------------------------------------

const toneOf = (markup: string): string => /avatar avatar-([1-5])"/.exec(markup)?.[1] ?? '';

function testAvatarTile(): void {
  assert(/^<span class="avatar avatar-[1-5]" aria-hidden="true">汐<\/span>$/.test(avatarHtml('  汐Seki ', '', 'seki')), 'the first character of the trimmed name');
  assert(avatarHtml('𠮷野家', '', 'k').includes('>𠮷</span>'), 'a whole code point, not half of one');
  assert(/><\/span>$/.test(avatarHtml('', '', 'k')), 'an empty name leaves the tile empty');
  assert(avatarHtml('<b>', '', 'k').includes('>&lt;</span>'), 'the character is escaped');

  assertEqual(toneOf(avatarHtml('汐Seki', '', 'seki')), toneOf(avatarHtml('別名', 'https://yt3.ggpht.com/a', 'seki')), 'one colour per key');
  const tones = new Set(Array.from({ length: 40 }, (_, index) => toneOf(avatarHtml('A', '', `vtuber-${index}`))));
  assertEqual([...tones].sort().join(), '1,2,3,4,5', 'the keys spread over the five tiles');

  const withUrl = avatarHtml('汐', 'https://yt3.ggpht.com/a?x=1&y="', 'seki');
  assertEqual(
    withUrl,
    `<img class="avatar" src="https://yt3.ggpht.com/a?x=1&amp;y=&quot;" alt="" loading="lazy" data-fallback><span class="avatar avatar-${toneOf(withUrl)}" aria-hidden="true" hidden>汐</span>`,
    'the image comes first, and the tile after it stays hidden',
  );

  const html = render();
  const mizukiTones = new Set(
    [...vodRows(html).filter((row) => attr(row, 'data-vtuber') === 'mizuki'), rowWithId(vtuberRows(html), 'sub-1')].map(toneOf),
  );
  assertEqual(mizukiTones.size, 1, 'a VTuber keeps one colour in both tables');
  assert(toneOf(rowWithId(vtuberRows(renderPage([{ ...submissions[0], id: 'sub-x', slug: '' }], [], [])), 'sub-x')) !== '', 'a row with no slug has a colour too');
  console.log('status page draws one tile per VTuber');
}

// --- The page's styles -------------------------------------------------------

/** The page's own rules: what follows the shell's stylesheet in the one <style>. */
function pageCss(): string {
  const style = /<style(?:\s[^>]*)?>([\s\S]*?)<\/style>/.exec(render())?.[1] ?? '';
  const at = style.indexOf(STUDIO_CSS);
  assert(at !== -1, 'the shell’s stylesheet is in the page');
  return style.slice(at + STUDIO_CSS.length).replace(/\/\*[\s\S]*?\*\//g, '');
}

/** The declarations of the rule for exactly `selector`, each "property: value", in the block `css` is. */
function declarationsOf(css: string, selector: string): string[] {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const body = new RegExp(`(?:^|})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
  return body.split(';').map((declaration) => declaration.trim()).filter((declaration) => declaration !== '');
}

/** The rules inside `@media <query>`. */
function mediaBlock(css: string, query: string): string {
  const at = css.indexOf(`@media ${query}`);
  assert(at !== -1, `the page has an @media ${query} block`);
  return css.slice(css.indexOf('{', at) + 1, css.indexOf('\n}\n', at));
}

const CURRENT_CHIP = '.chip[aria-current]:not([aria-current="false"])';

function testChipsAreTargetsAndMarkTheCurrentOne(): void {
  const css = pageCss();
  const chip = declarationsOf(css, '.chip');
  assert(chip.includes('min-height: 44px'), 'a chip is a 44 px target');
  assert(chip.includes('padding: 0 14px') && chip.includes('border: 1px solid var(--field-line)'), 'a chip’s box');
  const current = declarationsOf(css, CURRENT_CHIP);
  assert(current.includes('background: var(--selected-bg)'), 'the current chip is tinted');

  // Forced colors drop the tint, so there the current one takes a thicker border, in the room it already had.
  const block = mediaBlock(css, '(forced-colors: active)');
  assertEqual(declarationsOf(block, CURRENT_CHIP).join('; '), 'border: 2px solid; padding: 0 13px', 'a 2 px border, 1 px less padding');
  console.log('status page chips are 44 px tall and marked in forced colors');
}

function testPageCssUsesTokens(): void {
  const css = pageCss();
  assert(css.trim() !== '', 'the page has rules of its own');
  assert(!/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/i.test(css), 'no hex, rgb(), hsl() or the like');
  assert(!/(?:color|background|border[\w-]*)\s*:\s*(?:white|black|red|blue|green|gray|grey|pink|purple)\b/i.test(css), 'no named colour');
  const used = [...css.matchAll(/var\(\s*(--[\w-]+)/g)].map((match) => match[1]);
  assert(used.length > 0, 'it reads tokens');
  const unknown = used.filter((name) => !STUDIO_TOKEN_NAMES.includes(name));
  assertEqual(unknown.join(), '', 'every var() names a token');
  console.log('status page takes its colours from the tokens');
}

function testCardWrapsAndItsLinksAreTargets(): void {
  const css = pageCss();
  assert(declarationsOf(css, '.mine-extra').includes('overflow-wrap: anywhere'), 'a URL in a rejection’s reason wraps');
  assert(declarationsOf(css, '.mine-note a, #track-msg a').includes('min-height: 44px'), 'a link in a sentence of the card is a 44 px target');
  console.log('status page wraps a card entry’s reason and sizes the links in its sentences');
}

function testEmptyStateLinkIsATarget(): void {
  assert(declarationsOf(pageCss(), '.empty-row a').includes('min-height: 44px'), 'the 清除篩選 link is a 44 px target');
  console.log('status page’s clear-filter link is a 44 px target');
}

// --- Privacy ------------------------------------------------------------------

function testAdminIdsStayPrivate(): void {
  const streams = adminStreams.map((stream, index) => ({ ...stream, id: `stream-private-${index}` }));
  for (const vtuber of VTUBER_FILTERS) {
    for (const vod of VOD_FILTERS) {
      const html = renderPage(submissions, vodsWithImportedPending, streams, { vtuber, vod });
      assert(!html.includes('stream-private-'), `?vtuber=${vtuber}&vod=${vod} names no admin stream`);
    }
  }
  console.log('status page never prints an admin stream’s id');
}

function testOnlyArchivedStreamsMakeRows(): void {
  // listAdminStreams loads approved streams alone; the page holds to that for any it is given.
  const html = renderPage([], [], [{ ...archivedStream, status: 'pending' }]);
  assertEqual(vodRows(html).length, 0, 'a stream that is not approved has no row');
  assert(!html.includes(ARCHIVED_TITLE), 'and shows nothing of itself');
  console.log('status page shows no pipeline stream');
}

// --- Corrections -----------------------------------------------------------
// A correction resubmits the song list of a VOD the admin already archived. These
// cases use a streamer and a video of their own, and give the admin stream and the
// submission different titles, so a row is told apart by what it is rather than by
// where it sits.

const ARCHIVED_VIDEO = 'Archived_V1';
const ARCHIVED_TITLE = '已收錄的歌枠';
const SUBMITTED_TITLE = '歌枠（投稿版）';

const archivedStream: AdminStreamSummary = {
  id: 'adm-archived',
  streamer_id: 'demo-streamer',
  video_id: ARCHIVED_VIDEO,
  title: ARCHIVED_TITLE,
  date: '2026-06-01',
  status: 'approved',
  created_at: '2026-06-02T09:00:00.000Z',
  song_count: 7,
};

function submissionOnArchivedVod(
  kind: VodSubmissionKind,
  overrides: Partial<VodSubmissionSummary> = {},
): VodSubmissionSummary {
  return {
    id: 'vod-on-archived',
    streamer_slug: 'demo-streamer',
    video_id: ARCHIVED_VIDEO,
    stream_title: SUBMITTED_TITLE,
    stream_date: '2026-06-01',
    status: 'pending',
    submitted_at: '2026-11-10T08:00:00.000Z',
    reviewed_at: null,
    reviewer_note: '',
    kind,
    song_count: 6,
    ...overrides,
  };
}

function renderVodSection(
  vodSubmissions: VodSubmissionSummary[],
  streams: AdminStreamSummary[],
  vod: VodFilter = 'all',
): string {
  return renderPage([], vodSubmissions, streams, { vtuber: 'all', vod });
}

function testNewSubmissionStillTakesTheArchivedRow(): void {
  // Unchanged behaviour, pinned from both sides: a kind 'new' submission matched
  // by an approved stream is promoted to 已收錄, reads the stream's song count and
  // is the only row — the admin-only row is not listed a second time. The counts
  // differ (3 vs 7) so a count taken from the wrong side would show.
  const html = renderVodSection([submissionOnArchivedVod('new', { status: 'approved', song_count: 3 })], [archivedStream]);
  const rows = vodRows(html);
  assertEqual(rows.length, 1, 'the submission takes over the archived VOD row');
  assertEqual(pillsOf(rows[0]), 'info 已收錄', 'the new submission is promoted to 已收錄');
  assertEqual(attr(rows[0], 'data-status'), 'admin_done', 'by its effective status');
  assertEqual(songCountOf(rows[0]), 7, "the new submission reads the admin stream's song count");
  assertEqual(fieldOf(rows[0], 'title'), SUBMITTED_TITLE, 'the surviving row is the submission, not the admin-only row');
  console.log('status page keeps a new submission as the single 已收錄 row');
}

function testCorrectionKeepsTheArchivedRow(): void {
  const html = renderVodSection([submissionOnArchivedVod('correction', { song_count: 6 })], [archivedStream]);
  assertEqual(vodRows(html).length, 2, 'the archived VOD keeps its row beside the correction');

  const archived = rowTitled(html, ARCHIVED_TITLE);
  assertEqual(pillsOf(archived), 'info 已收錄', 'the archived row stays 已收錄');
  assertEqual(songCountOf(archived), 7, "the archived row reads the stream's song count");

  const correction = rowTitled(html, SUBMITTED_TITLE);
  assertEqual(pillsOf(correction), 'violet 修正, warn 審核中', 'a pending correction reads 審核中, never 已收錄');
  assertEqual(attr(correction, 'data-status'), 'pending', 'by its own status');
  assertEqual(songCountOf(correction), 6, "the correction reads its own song count, not the stream's");
  console.log('status page keeps the archived row beside a pending correction');
}

function testCorrectionLabels(): void {
  // Label and tone per status after the violet tag, the reviewer note only on a
  // rejected row (an approved correction's note is the auto summary), and the
  // base-status filter that lists the row. admin_done must list the archived row.
  const cases = [
    { status: 'pending', pills: 'violet 修正, warn 審核中', note: '', reviewedAt: null, showsNote: false },
    { status: 'approved', pills: 'violet 修正, ok 已通過', note: '套用 6 項（時間 6）', reviewedAt: '2026-11-11T08:00:00.000Z', showsNote: false },
    { status: 'rejected', pills: 'violet 修正, neutral 未採用', note: '歌單與影片不符', reviewedAt: '2026-11-11T08:00:00.000Z', showsNote: true },
  ] as const;

  for (const { status, pills, note, reviewedAt, showsNote } of cases) {
    const correction = submissionOnArchivedVod('correction', { status, reviewer_note: note, reviewed_at: reviewedAt });
    const html = renderVodSection([correction], [archivedStream]);
    const row = rowTitled(html, SUBMITTED_TITLE);
    assertEqual(pillsOf(row), pills, `a ${status} correction`);
    assertEqual(songCountOf(row), 6, `a ${status} correction reads its own song count`);
    assertEqual(note !== '' && row.includes(note), showsNote, `a ${status} correction ${showsNote ? 'shows' : 'does not publish'} its reviewer note`);
    if (showsNote) assertEqual(fieldOf(row, 'reason'), note, 'a rejected correction gives its reason');

    const underOwnFilter = vodRows(renderVodSection([correction], [archivedStream], status));
    assertEqual(underOwnFilter.length, 1, `?vod=${status} lists only the ${status} correction`);
    assertEqual(pillsOf(underOwnFilter[0]), pills, `?vod=${status} lists the correction`);

    const underArchived = vodRows(renderVodSection([correction], [archivedStream], 'admin_done'));
    assertEqual(underArchived.length, 1, `?vod=admin_done lists one row beside a ${status} correction`);
    assertEqual(pillsOf(underArchived[0]), 'info 已收錄', `?vod=admin_done lists the archived row beside a ${status} correction`);
  }
  console.log('status page labels corrections by status and files them under the base filters');
}

function testVodFiltersPlaceCorrectionsByBaseStatus(): void {
  const vodSubmissions = [submissionOnArchivedVod('correction')];

  // Today the promoted correction shows up here as 已收錄 and the admin-only row is
  // hidden, so a bare "an 已收錄 row exists" would pass; the title tells them apart.
  const archivedRows = vodRows(renderVodSection(vodSubmissions, [archivedStream], 'admin_done'));
  assertEqual(archivedRows.length, 1, '?vod=admin_done lists one row');
  assertEqual(fieldOf(archivedRows[0], 'title'), ARCHIVED_TITLE, '?vod=admin_done lists the archived VOD itself');
  assertEqual(songCountOf(archivedRows[0]), 7, '?vod=admin_done reads the stream song count');

  const pendingRows = vodRows(renderVodSection(vodSubmissions, [archivedStream], 'pending'));
  assertEqual(pendingRows.length, 1, '?vod=pending lists one row');
  assertEqual(fieldOf(pendingRows[0], 'title'), SUBMITTED_TITLE, '?vod=pending lists the correction');
  assertEqual(pillsOf(pendingRows[0]), 'violet 修正, warn 審核中', '?vod=pending shows the correction tag');

  const approvedHtml = renderVodSection(vodSubmissions, [archivedStream], 'approved');
  assertEqual(vodRows(approvedHtml).length, 0, '?vod=approved lists neither the pending correction nor the archived row');
  assert(approvedHtml.includes('沒有符合「已通過」的 VOD 提交'), '?vod=approved falls back to its empty state');
  console.log('status page files corrections under the pending, approved and rejected filters');
}

function testCorrectionDoesNotDropTheArchivedVodFromTheCounts(): void {
  // The first correction on an archived VOD with no earlier submission must not
  // take it out of the 已收錄 count: both rows are counted.
  const pending = renderVodSection([submissionOnArchivedVod('correction')], [archivedStream]);
  assertEqual(segmentCount(pending, 'vod'), 2, 'the VOD segment counts the correction and the archived VOD');
  assertEqual(headerVodCount(pending), 1, 'the description counts one VOD: a correction is not another VOD');
  assertEqual(
    chipTexts(pending, 'vod'),
    '全部 · 2 | 審核中 · 1 | 已通過 · 0 | 已收錄 · 1 | 未通過 · 0',
    'the chips count a pending correction as 審核中 and still count the archived VOD as 已收錄',
  );

  const applied = renderVodSection([submissionOnArchivedVod('correction', { status: 'approved' })], [archivedStream]);
  assertEqual(
    chipTexts(applied, 'vod'),
    '全部 · 2 | 審核中 · 0 | 已通過 · 1 | 已收錄 · 1 | 未通過 · 0',
    'an applied correction is counted as 已通過 and the archived VOD still as 已收錄',
  );
  console.log('status page counts the archived VOD and its correction together');
}

function testCorrectionSitsBesideAnEarlierNewSubmission(): void {
  // Only a kind 'new' submission takes over the admin-only row. Here one already
  // did, so the correction adds a row and the archived VOD is still listed once.
  const earlier = submissionOnArchivedVod('new', {
    id: 'vod-earlier',
    stream_title: '歌枠（首次投稿）',
    status: 'approved',
    submitted_at: '2026-06-01T08:00:00.000Z',
    reviewed_at: '2026-06-01T12:00:00.000Z',
    song_count: 3,
  });
  const html = renderVodSection([earlier, submissionOnArchivedVod('correction')], [archivedStream]);
  assertEqual(vodRows(html).length, 2, 'the earlier submission and the correction are the two rows');
  assertEqual(segmentCount(html, 'vod'), 2, 'the VOD segment counts both rows');
  assertEqual(headerVodCount(html), 1, 'the description still counts one VOD');
  assert(!html.includes(ARCHIVED_TITLE), 'the admin-only row stays hidden while a new submission matches');

  const earlierRow = rowTitled(html, '歌枠（首次投稿）');
  assertEqual(pillsOf(earlierRow), 'info 已收錄', 'the earlier submission is the 已收錄 row');
  assertEqual(songCountOf(earlierRow), 7, "the earlier submission reads the stream's song count");
  const correctionRow = rowTitled(html, SUBMITTED_TITLE);
  assertEqual(pillsOf(correctionRow), 'violet 修正, warn 審核中', 'the correction is not promoted');
  assertEqual(songCountOf(correctionRow), 6, 'the correction reads its own song count');

  const archivedRows = vodRows(renderVodSection([earlier, submissionOnArchivedVod('correction')], [archivedStream], 'admin_done'));
  assertEqual(archivedRows.length, 1, '?vod=admin_done lists the earlier submission only');
  assertEqual(fieldOf(archivedRows[0], 'title'), '歌枠（首次投稿）', '?vod=admin_done lists the row that stands for the archived VOD');
  const pendingRows = vodRows(renderVodSection([earlier, submissionOnArchivedVod('correction')], [archivedStream], 'pending'));
  assertEqual(pendingRows.length, 1, '?vod=pending lists the correction only');
  assertEqual(fieldOf(pendingRows[0], 'title'), SUBMITTED_TITLE, '?vod=pending lists the correction');
  console.log('status page lists a correction beside the earlier submission of an archived VOD');
}

// --- Finding #8: a correction sent while its stream was in the pipeline ---------
// Nova stores a submission as a correction whenever admin has a stream for its
// video, whatever that stream's status. Only an approved stream is public, and the
// page only ever loads approved ones (listAdminStreams), so until the stream is
// approved such a correction must read exactly like a submission for a video admin
// has never seen: its own status, the plain labels, its own song count.

const PIPELINE_VIDEO = 'Pipeline_V1';
const FIRST_TITLE = '歌枠（首次投稿）';
const SECOND_TITLE = '歌枠（第二份）';

/** S1: the submission whose approval imported the stream, with 3 songs. */
const createdTheStream: VodSubmissionSummary = {
  id: 'vod-s1',
  streamer_slug: 'demo-streamer',
  video_id: PIPELINE_VIDEO,
  stream_title: FIRST_TITLE,
  stream_date: '2026-06-01',
  status: 'approved',
  submitted_at: '2026-11-01T08:00:00.000Z',
  reviewed_at: '2026-11-01T12:00:00.000Z',
  reviewer_note: '',
  kind: 'new',
  song_count: 3,
};

/** S2: sent while that stream was still pending, so Nova stored it as a correction, with 2 songs. */
function sentDuringThePipeline(overrides: Partial<VodSubmissionSummary> = {}): VodSubmissionSummary {
  return {
    id: 'vod-s2',
    streamer_slug: 'demo-streamer',
    video_id: PIPELINE_VIDEO,
    stream_title: SECOND_TITLE,
    stream_date: '2026-06-01',
    status: 'pending',
    submitted_at: '2026-11-02T08:00:00.000Z',
    reviewed_at: null,
    reviewer_note: '',
    kind: 'correction',
    song_count: 2,
    ...overrides,
  };
}

/** The stream once the curator approves it, holding S1's 3 songs. */
const pipelineStreamApproved: AdminStreamSummary = {
  id: 'adm-pipeline',
  streamer_id: 'demo-streamer',
  video_id: PIPELINE_VIDEO,
  title: '歌枠（後台）',
  date: '2026-06-01',
  status: 'approved',
  created_at: '2026-11-01T12:00:00.000Z',
  song_count: 3,
};

const REVIEWED_AT = '2026-11-03T08:00:00.000Z';

/**
 * The counts agree with the rows: each chip figure is the number of rows its filter lists, 全部 and
 * the segment's count the number of rows the page lists, and 審核中 the number of rows that say so.
 */
function assertCountsMatchRows(vodSubmissions: VodSubmissionSummary[], streams: AdminStreamSummary[], label: string): void {
  const all = renderVodSection(vodSubmissions, streams);
  const figures = vodChipCounts(all);
  for (const filter of ['pending', 'approved', 'rejected', 'admin_done'] as const) {
    const listed = vodRows(renderVodSection(vodSubmissions, streams, filter)).length;
    assertEqual(figures[filter], listed, `${label}: the ${filter} figure counts the rows ?vod=${filter} lists`);
  }
  assertEqual(figures.all, vodRows(all).length, `${label}: 全部 counts the rows the page lists`);
  assertEqual(segmentCount(all, 'vod'), vodRows(all).length, `${label}: so does the segment`);
  const pendingRows = vodRows(all).filter((row) => attr(row, 'data-status') === 'pending').length;
  assertEqual(figures.pending, pendingRows, `${label}: 審核中 counts the pending rows`);
}

/** Two renders are the same page; on a difference, say where. */
function assertSamePage(actual: string, expected: string, message: string): void {
  if (actual === expected) return;
  let at = 0;
  while (at < actual.length && actual[at] === expected[at]) at++;
  const around = (page: string) => page.slice(Math.max(0, at - 80), at + 80);
  throw new Error(`${message}: the pages differ at ${at}: expected …${around(expected)}…, got …${around(actual)}…`);
}

function testPipelineCorrectionReadsAsAnOrdinarySubmission(): void {
  // Before the curator approves the stream, the page loads no stream for the video.
  const vodSubmissions = [createdTheStream, sentDuringThePipeline()];
  const html = renderVodSection(vodSubmissions, []);
  assertEqual(vodRows(html).length, 2, 'the two submissions are the rows');
  const first = rowTitled(html, FIRST_TITLE);
  assertEqual(pillsOf(first), 'ok 已通過', 'the approved submission reads 已通過');
  assertEqual(songCountOf(first), 3, 'with its own song count');
  const second = rowTitled(html, SECOND_TITLE);
  assertEqual(pillsOf(second), 'warn 審核中', 'the stored correction reads 審核中, like any submission');
  assertEqual(attr(second, 'data-kind'), 'vod', 'and is a VOD row');
  assertEqual(songCountOf(second), 2, 'with its own song count');
  const pendingRows = vodRows(renderVodSection(vodSubmissions, [], 'pending'));
  assertEqual(pendingRows.length, 1, '?vod=pending lists one row');
  assertEqual(pillsOf(pendingRows[0]), 'warn 審核中', '?vod=pending lists the stored correction');
  assertCountsMatchRows(vodSubmissions, [], 'pending, before the stream is approved');

  // Rejected while the stream is still in the pipeline: 未通過, with its reason.
  const rejected = sentDuringThePipeline({ status: 'rejected', reviewer_note: '時間軸錯誤', reviewed_at: REVIEWED_AT });
  const rejectedRow = rowTitled(renderVodSection([createdTheStream, rejected], []), SECOND_TITLE);
  assertEqual(pillsOf(rejectedRow), 'danger 未通過', 'a rejection reads 未通過');
  assertEqual(fieldOf(rejectedRow, 'reason'), '時間軸錯誤', 'a rejection shows its reason');
  assertCountsMatchRows([createdTheStream, rejected], [], 'rejected, before the stream is approved');
  console.log('status page reads a correction of a stream in the pipeline as an ordinary submission');
}

function testPipelineCorrectionIsLabelledOnceTheStreamIsApproved(): void {
  // The curator approves the stream: S1 stands for the archived VOD, and S2 is a correction of it.
  const vodSubmissions = [createdTheStream, sentDuringThePipeline()];
  const html = renderVodSection(vodSubmissions, [pipelineStreamApproved]);
  assertEqual(vodRows(html).length, 2, 'S1 takes over the archived VOD row, and S2 sits beside it');
  const first = rowTitled(html, FIRST_TITLE);
  assertEqual(pillsOf(first), 'info 已收錄', 'the submission that created the stream reads 已收錄');
  assertEqual(songCountOf(first), 3, "with the stream's song count");
  const second = rowTitled(html, SECOND_TITLE);
  assertEqual(pillsOf(second), 'violet 修正, warn 審核中', 'the pending correction reads 修正 審核中, never 已收錄');
  assertEqual(songCountOf(second), 2, "with its own song count, never the stream's");
  const pendingRows = vodRows(renderVodSection(vodSubmissions, [pipelineStreamApproved], 'pending'));
  assertEqual(pendingRows.length, 1, '?vod=pending lists one row');
  assertEqual(pillsOf(pendingRows[0]), 'violet 修正, warn 審核中', '?vod=pending lists the correction');
  assertCountsMatchRows(vodSubmissions, [pipelineStreamApproved], 'pending, after the stream is approved');

  // The curator rejects S2.
  const rejected = sentDuringThePipeline({ status: 'rejected', reviewer_note: '時間軸錯誤', reviewed_at: REVIEWED_AT });
  const rejectedHtml = renderVodSection([createdTheStream, rejected], [pipelineStreamApproved]);
  const rejectedRow = rowTitled(rejectedHtml, SECOND_TITLE);
  assertEqual(pillsOf(rejectedRow), 'violet 修正, neutral 未採用', 'the rejected correction reads 修正 未採用, never 已收錄');
  assertEqual(fieldOf(rejectedRow, 'reason'), '時間軸錯誤', 'the rejected correction shows its reason');
  assertEqual(songCountOf(rejectedRow), 2, 'with its own song count');
  const rejectedRows = vodRows(renderVodSection([createdTheStream, rejected], [pipelineStreamApproved], 'rejected'));
  assertEqual(rejectedRows.length, 1, '?vod=rejected lists one row');
  assertEqual(pillsOf(rejectedRows[0]), 'violet 修正, neutral 未採用', '?vod=rejected lists the correction');
  assertCountsMatchRows([createdTheStream, rejected], [pipelineStreamApproved], 'rejected, after the stream is approved');

  // Or applies it.
  const applied = sentDuringThePipeline({ status: 'approved', reviewer_note: '套用 1 項（時間 1）', reviewed_at: REVIEWED_AT });
  const appliedRow = rowTitled(renderVodSection([createdTheStream, applied], [pipelineStreamApproved]), SECOND_TITLE);
  assertEqual(pillsOf(appliedRow), 'violet 修正, ok 已通過', 'the applied correction reads 修正 已通過');
  assertCountsMatchRows([createdTheStream, applied], [pipelineStreamApproved], 'applied, after the stream is approved');
  console.log('status page labels a correction sent during the pipeline once its stream is approved');
}

function testNewDuplicateIsPromotedOnlyWhenApproved(): void {
  // A new submission of a VOD archived without it (an older duplicate, or a VOD admin found on its
  // own): its own review is open or turned it down, so it reads its own status and song count, and
  // the archived VOD keeps its own 已收錄 row beside it.
  const cases = [
    { status: 'pending', pills: 'warn 審核中', note: '' },
    { status: 'rejected', pills: 'danger 未通過', note: '重複投稿' },
  ] as const;
  for (const { status, pills, note } of cases) {
    const duplicate = submissionOnArchivedVod('new', { status, reviewer_note: note, song_count: 3 });
    const html = renderVodSection([duplicate], [archivedStream]);
    assertEqual(vodRows(html).length, 2, `a ${status} duplicate sits beside the archived VOD row`);
    const row = rowTitled(html, SUBMITTED_TITLE);
    assertEqual(pillsOf(row), pills, `a ${status} duplicate is never 已收錄`);
    assertEqual(songCountOf(row), 3, `a ${status} duplicate reads its own song count`);
    assertEqual(pillsOf(rowTitled(html, ARCHIVED_TITLE)), 'info 已收錄', `beside a ${status} duplicate the archived VOD stays 已收錄`);
    const archivedRows = vodRows(renderVodSection([duplicate], [archivedStream], 'admin_done'));
    assertEqual(archivedRows.length, 1, `?vod=admin_done lists one row beside a ${status} duplicate`);
    assertEqual(fieldOf(archivedRows[0], 'title'), ARCHIVED_TITLE, `?vod=admin_done lists the archived VOD beside a ${status} duplicate`);
    assertCountsMatchRows([duplicate], [archivedStream], `a ${status} duplicate`);
  }

  // Beside the approved submission that stands for the VOD, a pending duplicate is counted as 審核中.
  const earlier = submissionOnArchivedVod('new', {
    id: 'vod-earlier',
    stream_title: FIRST_TITLE,
    status: 'approved',
    submitted_at: '2026-06-01T08:00:00.000Z',
    reviewed_at: '2026-06-01T12:00:00.000Z',
  });
  const both = [earlier, submissionOnArchivedVod('new', { song_count: 3 })];
  const html = renderVodSection(both, [archivedStream]);
  assertEqual(vodRows(html).length, 2, 'the approved submission takes over the archived VOD row');
  assertEqual(pillsOf(rowTitled(html, FIRST_TITLE)), 'info 已收錄', 'the approved submission reads 已收錄');
  assertEqual(pillsOf(rowTitled(html, SUBMITTED_TITLE)), 'warn 審核中', 'the pending duplicate reads 審核中');
  assertCountsMatchRows(both, [archivedStream], 'an approved submission and a pending duplicate');
  console.log('status page promotes a new submission to 已收錄 only once it is approved');
}

function testPipelineCorrectionRendersLikeANewSubmission(): void {
  // The leak check on the page itself. Two pages whose only difference is one submission's stored
  // kind, with no approved stream for its video, are the same page under every filter and in every
  // review state. Archived VODs of the same streamer and of another are on the page too.
  for (const status of ['pending', 'approved', 'rejected'] as const) {
    const review = status === 'pending'
      ? {}
      : { reviewed_at: REVIEWED_AT, reviewer_note: status === 'rejected' ? '時間軸錯誤' : '套用 1 項（時間 1）' };
    for (const vod of VOD_FILTERS) {
      const asNew = renderVodSection([sentDuringThePipeline({ status, kind: 'new', ...review })], [archivedStream, adminStreams[2]], vod);
      const asCorrection = renderVodSection([sentDuringThePipeline({ status, ...review })], [archivedStream, adminStreams[2]], vod);
      assertSamePage(asCorrection, asNew, `a ${status} correction of a stream in the pipeline, ?vod=${vod}`);
    }
  }
  console.log('status page renders a correction of a stream in the pipeline exactly as a new submission');
}

try {
  testEscapesUserContent();
  testEveryStoredValueIsEscaped();
  testFilterChips();
  testChipLinks();
  testChipsAreLabelledAndCounted();
  testFiltersAreForScripts();
  testVtuberFilterOptions();
  testVodTable();
  testPendingCountUsesEffectiveStatus();
  testVodIdentitySurvivesVtuberFilter();
  testRowAttributes();
  testTitlesNamesAndReasonsAreFields();
  testRejectionReason();
  testRejectedReadsAsNotPassed();
  testCorrectionTag();
  testUntitledRow();
  testNullColumnsReadAsEmpty();
  testTaiwanTime();
  testNotArchivedYet();
  testOrder();
  testHeader();
  testMineSkeleton();
  testHeadersAreScoped();
  testTableRoles();
  testCellsSayWhatTheyAre();
  testRowsStackOnPhones();
  testTableRegions();
  testEmptyState();
  testCarriesTheNonce();
  testImageFallbacksAreScripted();
  testAvatarTile();
  testChipsAreTargetsAndMarkTheCurrentOne();
  testPageCssUsesTokens();
  testCardWrapsAndItsLinksAreTargets();
  testEmptyStateLinkIsATarget();
  testAdminIdsStayPrivate();
  testOnlyArchivedStreamsMakeRows();
  testNewSubmissionStillTakesTheArchivedRow();
  testCorrectionKeepsTheArchivedRow();
  testCorrectionLabels();
  testVodFiltersPlaceCorrectionsByBaseStatus();
  testCorrectionDoesNotDropTheArchivedVodFromTheCounts();
  testCorrectionSitsBesideAnEarlierNewSubmission();
  testPipelineCorrectionReadsAsAnOrdinarySubmission();
  testPipelineCorrectionIsLabelledOnceTheStreamIsApproved();
  testNewDuplicateIsPromotedOnlyWhenApproved();
  testPipelineCorrectionRendersLikeANewSubmission();
  console.log('status-page.test: all passed');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
