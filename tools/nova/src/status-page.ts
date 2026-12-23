/**
 * Nova's `/status` page: every public submission in two flat tables, VOD 提交 and VTuber 推薦, newest
 * first, each row carrying its data in attributes for the browser to search, filter and track by; the
 * 我的提交 card, hidden until a script fills it; and the status chips, plain links that filter on the
 * server and work without one. On a phone the tables stack row by row, so that a row's state shows
 * without scrolling. All stored text is data (AGENTS.md) and goes in escaped. The page's script shows
 * one table at a time, searches, filters and pages it (./client/status-list) and draws 我的提交
 * (./client/mine).
 */
import { escapeHtml as esc } from '../../shared/web/html';
import { studioShell } from '../../shared/web/studio-shell';
import { svgIcon } from '../../shared/web/theme';
import type { ToolOrigins } from '../../shared/web/tool-nav';
import { avatarHtml } from './avatar-markup';
import { DOM_JS } from './client/dom';
import { IMAGE_FALLBACK_JS } from './client/image-fallback';
import { MINE_JS } from './client/mine';
import { STATUS_LIST_JS } from './client/status-list';
import { STEPS_JS } from './client/steps';
import { TRACKING_JS } from './client/tracking';
import { VIDEO_URL_JS } from './client/video-url';
import type { AdminStreamSummary, SubmissionStatus, SubmissionSummary, VodSubmissionKind, VodSubmissionSummary } from './types';
import { publicVodKind } from './vod-db';

export const VTUBER_FILTERS = ['all', 'pending', 'approved', 'rejected'] as const;
export const VOD_FILTERS = ['all', 'pending', 'approved', 'rejected', 'admin_done'] as const;
export type VtuberFilter = typeof VTUBER_FILTERS[number];
export type VodFilter = typeof VOD_FILTERS[number];

/** What a row reads as. 已收錄 (admin_done) is a VOD's alone. */
type RowStatus = SubmissionStatus | 'admin_done';

const STATUS_LABELS: Record<RowStatus, string> = {
  pending: '審核中',
  approved: '已通過',
  admin_done: '已收錄',
  rejected: '未通過',
};

const STATUS_TONES: Record<RowStatus, string> = {
  pending: 'warn',
  approved: 'ok',
  admin_done: 'info',
  rejected: 'danger',
};

/** The chips of each table, in the order they are drawn. */
const VOD_CHIPS = ['all', 'pending', 'approved', 'admin_done', 'rejected'] as const;
const VTUBER_CHIPS = ['all', 'pending', 'approved', 'rejected'] as const;

/** A row of the VOD table: a submission, or an archived VOD that no submission stands for. */
interface VodRow {
  /** The submission's id. An archived VOD's own row has none: admin's ids stay private. */
  id: string | null;
  /** The kind the public may see (publicVodKind), never the stored one. */
  kind: VodSubmissionKind;
  status: RowStatus;
  slug: string;
  videoId: string;
  title: string;
  date: string;
  songs: number;
  submittedAt: string | null;
  reviewedAt: string | null;
  /** The reviewer's note on a rejected submission, '' for none. */
  reason: string;
}

/** A status the page has words for; anything else reads as still under review. */
function knownStatus(status: string): RowStatus {
  return Object.hasOwn(STATUS_LABELS, status) ? (status as RowStatus) : 'pending';
}

/** A stored time, in UTC. SQLite writes a space between date and time, `toISOString` a `T`. */
const STORED_TIME = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/;

/** Taiwan is eight hours ahead of UTC, all year round. */
const TAIWAN_OFFSET_MS = 8 * 60 * 60 * 1000;

/** `YYYY-MM-DD HH:MM` in Taiwan, or '' for none. What is no such time shows as it is stored. */
function taiwanTime(stored: string | null): string {
  if (!stored) return '';
  const [, date, clock] = STORED_TIME.exec(stored) ?? [];
  const utc = Date.parse(`${date}T${clock}Z`);
  if (Number.isNaN(utc)) return stored.slice(0, 16);
  return new Date(utc + TAIWAN_OFFSET_MS).toISOString().replace('T', ' ').slice(0, 16);
}

function countByStatus(rows: ReadonlyArray<{ status: RowStatus }>): Record<RowStatus, number> {
  const counts = { pending: 0, approved: 0, admin_done: 0, rejected: 0 };
  for (const row of rows) counts[row.status] += 1;
  return counts;
}

/** Whether a server filter lists a row of this status. */
function matchesFilter(status: RowStatus, filter: RowStatus | 'all'): boolean {
  return filter === 'all' || status === filter;
}

/** Orders dates and times newest first; equal ones keep their order. */
function newestFirst(a: string, b: string): number {
  return a < b ? 1 : a > b ? -1 : 0;
}

/** Submissions newest first, one with no time last; a `T` and a space between date and time read alike. */
function bySubmittedAt<T extends { submitted_at: string }>(submissions: readonly T[]): T[] {
  const time = (submission: T): string => (submission.submitted_at ?? '').replace('T', ' ');
  return [...submissions].sort((a, b) => newestFirst(time(a), time(b)));
}

const vodKey = (slug: string, videoId: string): string => `${slug}::${videoId}`;

/**
 * The VOD table's rows: the submissions, newest first, then the archived VODs that no submission
 * stands for, newest stream first. Where the database lets a column be NULL, whatever its type
 * says, the row reads it as empty: one odd row must not cost everyone the page.
 */
function vodRowsOf(submissions: VodSubmissionSummary[], adminStreams: AdminStreamSummary[]): VodRow[] {
  // Only an approved stream is public; listAdminStreams loads no other, and none other shows here.
  const archived = adminStreams.filter((stream) => stream.status === 'approved');
  const archivedByKey = new Map(archived.map((stream) => [vodKey(stream.streamer_id, stream.video_id), stream]));
  const archivedStreamOf = (v: VodSubmissionSummary): AdminStreamSummary | undefined =>
    archivedByKey.get(vodKey(v.streamer_slug, v.video_id));
  // A correction of a stream still in the pipeline reads as an ordinary submission, exactly like one
  // for a video admin has never seen, and takes the correction labels once that stream is approved.
  const publicKindOf = (v: VodSubmissionSummary): VodSubmissionKind =>
    publicVodKind(v.kind, archivedStreamOf(v)?.status ?? null);
  // A new submission that was itself approved, of a VOD now archived, stands for that VOD and reads
  // 已收錄. Nothing else is promoted: a correction's status is the review of its change, and the
  // archived VOD keeps its own 已收錄 row; a new submission still pending or rejected is a review
  // still open or turned down, which 已收錄 would misreport.
  const effectiveStatusOfVod = (v: VodSubmissionSummary): RowStatus =>
    publicKindOf(v) === 'new' && v.status === 'approved' && archivedStreamOf(v) ? 'admin_done' : knownStatus(v.status);

  const submitted = bySubmittedAt(submissions).map((v): VodRow => {
    const status = effectiveStatusOfVod(v);
    // A submission that stands for the archived VOD reads the stream's song count; any other row is
    // a proposed list, so it reads its own.
    const standsFor = status === 'admin_done' ? archivedStreamOf(v) : undefined;
    return {
      id: v.id,
      kind: publicKindOf(v),
      status,
      slug: v.streamer_slug,
      videoId: v.video_id,
      title: v.stream_title ?? '',
      date: v.stream_date ?? '',
      songs: standsFor ? standsFor.song_count : v.song_count,
      submittedAt: v.submitted_at,
      reviewedAt: v.reviewed_at,
      reason: v.status === 'rejected' ? v.reviewer_note ?? '' : '',
    };
  });

  const stoodFor = new Set(
    submitted.filter((row) => row.status === 'admin_done').map((row) => vodKey(row.slug, row.videoId)),
  );
  const own = archived
    .filter((stream) => !stoodFor.has(vodKey(stream.streamer_id, stream.video_id)))
    .sort((a, b) => newestFirst(a.date, b.date))
    .map((stream): VodRow => ({
      id: null,
      kind: 'new',
      status: 'admin_done',
      slug: stream.streamer_id,
      videoId: stream.video_id,
      title: stream.title,
      date: stream.date,
      songs: stream.song_count,
      submittedAt: null,
      reviewedAt: null,
      reason: '',
    }));
  return [...submitted, ...own];
}

/** The VTuber table's rows, newest first, a NULL column read as empty as in the VOD table. */
function vtuberRowsOf(submissions: SubmissionSummary[]): SubmissionSummary[] {
  return bySubmittedAt(submissions).map((s) => ({
    ...s,
    id: s.id ?? '',
    avatar_url: s.avatar_url ?? '',
    reviewer_note: s.reviewer_note ?? '',
  }));
}

/** ` data-<name>="value"` for each pair; a null value leaves its attribute out. */
function dataAttributes(pairs: Array<[name: string, value: string | null]>): string {
  return pairs.map(([name, value]) => (value === null ? '' : ` data-${name}="${esc(value)}"`)).join('');
}

/**
 * The state's pill, after the 修正 tag on a correction. A rejected correction was not used (未採用):
 * the list it meant to change stays as it was.
 */
function pillsHtml(status: RowStatus, correction: boolean): string {
  const [tone, label] = correction && status === 'rejected'
    ? ['neutral', '未採用']
    : [STATUS_TONES[status], STATUS_LABELS[status]];
  const tag = correction ? '<span class="pill tone-violet">修正</span>' : '';
  return `${tag}<span class="pill tone-${tone}">${label}</span>`;
}

/** The avatar, the title and the facts under it; an untitled row shows — without calling it a title. */
function nameCell(avatar: string, title: string, facts: string[]): string {
  const heading = title ? `<p class="row-title" data-field="title">${esc(title)}</p>` : '<p class="row-title">—</p>';
  const meta = facts.filter(Boolean).join(' <span aria-hidden="true">·</span> ');
  return `<td role="cell" class="cell-name"><div class="row-head"><span class="row-avatar" data-field="avatar">${avatar}</span><div class="row-text">${heading}<p class="row-meta">${meta}</p></div></div></td>`;
}

/** The pills, then the notes under them. The pills alone are the status that tracking copies. */
function statusCell(pills: string, waiting: boolean, reason: string): string {
  const notes = [
    waiting ? '<p class="row-note">尚未收錄</p>' : '',
    reason ? `<p class="row-note">原因：<span data-field="reason">${esc(reason)}</span></p>` : '',
  ].join('');
  return `<td role="cell" class="cell-status"><span class="status-pills" data-field="status">${pills}</span>${notes}</td>`;
}

/** A time, or —. A phone leaves an empty one out of the row's quiet line. */
function timeCell(time: string, which: 'submitted' | 'reviewed'): string {
  return `<td role="cell" class="mono cell-time cell-${which}${time ? '' : ' cell-empty'}">${esc(time) || '—'}</td>`;
}

function vodRowHtml(row: VodRow, name: string, avatarUrl: string): string {
  const submitted = taiwanTime(row.submittedAt);
  const reviewed = taiwanTime(row.reviewedAt);
  const correction = row.kind === 'correction';
  const attributes = dataAttributes([
    ['id', row.id],
    ['kind', correction ? 'correction' : 'vod'],
    ['status', row.status],
    ['vtuber', row.slug],
    ['video', row.videoId],
    ['songs', String(row.songs)],
    ['submitted', submitted],
    ['reviewed', reviewed],
  ]);
  const facts = [
    `<span data-field="vtuber-name">${esc(name)}</span>`,
    esc(row.date),
    row.id === null ? '' : `<code class="mono">${esc(row.id)}</code>`,
  ];
  // Approved and not a correction: the VOD is not archived yet, or it would read 已收錄.
  const waiting = !correction && row.status === 'approved';
  return `<tr role="row"${attributes}>
        ${nameCell(avatarHtml(name, avatarUrl, row.slug || (row.id ?? '')), row.title, facts)}
        <td role="cell" class="cell-songs mono">${row.songs}</td>
        ${statusCell(pillsHtml(row.status, correction), waiting, row.reason)}
        ${timeCell(submitted, 'submitted')}
        ${timeCell(reviewed, 'reviewed')}
      </tr>`;
}

function vtuberRowHtml(submission: SubmissionSummary): string {
  const status = knownStatus(submission.status);
  const submitted = taiwanTime(submission.submitted_at);
  const reviewed = taiwanTime(submission.reviewed_at);
  const attributes = dataAttributes([
    ['id', submission.id || null],
    ['kind', 'vtuber'],
    ['status', status],
    ['vtuber', submission.slug],
    ['submitted', submitted],
    ['reviewed', reviewed],
  ]);
  const facts = [
    submission.slug ? `<span class="mono">${esc(submission.slug)}</span>` : '',
    submission.id ? `<code class="mono">${esc(submission.id)}</code>` : '',
  ];
  const avatar = avatarHtml(submission.display_name, submission.avatar_url, submission.slug || submission.id);
  return `<tr role="row"${attributes}>
        ${nameCell(avatar, submission.display_name, facts)}
        ${statusCell(pillsHtml(status, false), false, status === 'rejected' ? submission.reviewer_note : '')}
        ${timeCell(submitted, 'submitted')}
        ${timeCell(reviewed, 'reviewed')}
      </tr>`;
}

/** `/status` with each filter that is not 'all', and `view`, the table a link is for where it has to say. */
function statusHref(vtuber: VtuberFilter, vod: VodFilter, view?: 'vtuber' | 'vod'): string {
  const params = new URLSearchParams();
  if (vtuber !== 'all') params.set('vtuber', vtuber);
  if (vod !== 'all') params.set('vod', vod);
  if (view !== undefined) params.set('view', view);
  const query = params.toString();
  return query === '' ? '/status' : `/status?${query}`;
}

/**
 * One table's chips: a link per status, each with how many rows have it, the server's current filter
 * marked. The table's name opens the set, for a page with no script, where both sets show.
 */
function chipsHtml(
  table: 'vod' | 'vtuber',
  name: string,
  chips: ReadonlyArray<{ filter: RowStatus | 'all'; href: string }>,
  current: RowStatus | 'all',
  rows: ReadonlyArray<{ status: RowStatus }>,
  extra = '',
): string {
  const counts = countByStatus(rows);
  const links = chips.map(({ filter, href }) => {
    const label = filter === 'all' ? '全部' : STATUS_LABELS[filter];
    const count = filter === 'all' ? rows.length : counts[filter];
    const mark = filter === current ? ' aria-current="page"' : '';
    return `<a class="chip" href="${esc(href)}" data-chip-status="${filter}"${mark}>${label} · <span class="count">${count}</span></a>`;
  });
  return `<nav class="chips" data-chips-for="${table}" aria-label="${table === 'vod' ? 'VOD' : 'VTuber'} 提交狀態篩選">
        <span class="chips-name" data-no-js>${name}</span>
        ${links.join('\n        ')}${extra}
      </nav>`;
}

/** 全部 VTuber, then each VTuber that a listed VOD row carries, by name. */
function vtuberOptions(rows: VodRow[], nameOf: (slug: string) => string): string {
  const options = [...new Set(rows.map((row) => row.slug))]
    .filter((slug) => slug !== '')
    .map((slug) => ({ slug, name: nameOf(slug) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'))
    .map(({ slug, name }) => `<option value="${esc(slug)}">${esc(name)}</option>`);
  return `<option value="">全部 VTuber</option>${options.join('')}`;
}

/**
 * The one row of a table with nothing to list: under a filter that hides every row, which filter, and
 * a way out of it; with no row at all, that there is none.
 */
function emptyRowHtml(
  columns: number,
  noun: 'VOD' | 'VTuber',
  total: number,
  filter: RowStatus | 'all',
  clearHref: string,
): string {
  const content = total === 0 || filter === 'all'
    ? `<p>尚無 ${noun} 提交紀錄</p>`
    : `<p>沒有符合「${STATUS_LABELS[filter]}」的 ${noun} 提交</p><a href="${esc(clearHref)}">清除篩選</a>`;
  return `<tr role="row" class="empty-row"><td role="cell" colspan="${columns}">${content}</td></tr>`;
}

/**
 * A table in a card that scrolls sideways where it does not fit, by keyboard too, and stacks on a
 * phone, its roles named (the shell's .table-stack). `filter` is the server's, which a script cannot
 * filter past: the other rows are not in the page.
 */
function tableHtml(
  table: 'vod' | 'vtuber',
  caption: string,
  columns: string[],
  filter: RowStatus | 'all',
  rows: string,
): string {
  const captionId = `${table}-caption`;
  return `<div class="card table-wrap" role="region" tabindex="0" aria-labelledby="${captionId}" data-server-filter="${filter}">
      <table class="table table-stack" id="${table}-table" role="table">
        <caption class="sr-only" id="${captionId}">${caption}</caption>
        <thead role="rowgroup"><tr role="row">${columns.map((column) => `<th scope="col" role="columnheader">${column}</th>`).join('')}</tr></thead>
        <tbody role="rowgroup">
      ${rows}
        </tbody>
      </table>
    </div>`;
}

const PAGE_CSS = `
/* 所有提交. Its heading sits on the canvas, where text is --fg. */
.all { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.all > h2 { margin-bottom: -6px; font-size: 16px; font-weight: 750; }
.mine:not([hidden]) + .all { margin-top: 8px; }

/* 我的提交: the head, the list and the form run edge to edge, parted by lines. */
.card.mine { gap: 0; padding: 0; }
.mine > .card-head { gap: 6px 10px; padding: 14px 16px 12px; }
#mine-count:empty, #mine-empty:empty { display: none; }
#mine-list { margin: 0; padding: 0; list-style: none; }
#mine-more { display: flex; justify-content: center; padding: 10px 16px; border-top: 1px solid var(--line-soft); }
#mine-empty { padding: 18px 16px; border-top: 1px solid var(--line-soft); color: var(--fg-muted); }
#track-form { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 4px 12px; padding: 14px 16px 12px; border-top: 1px solid var(--line-soft); }
#track-form > label { display: flex; align-items: center; min-height: 44px; font-weight: 650; }
.track-field { flex: 1 1 380px; min-width: 0; }
#track-msg { min-height: 18px; margin-top: 4px; }
#track-msg.is-ok { color: var(--tone-ok-fg); }
#track-msg.is-bad { color: var(--tone-danger-fg); }

/* One entry: the avatar, what it is, how far it has got, its pills and 移除; why it was rejected
   runs below. The strip and the last column have the same widths in every entry. */
.mine-item {
  display: grid;
  grid-template-columns: 36px minmax(240px, 1fr) minmax(0, 400px) 150px;
  grid-template-areas: 'avatar text steps side' '. extra extra extra';
  align-items: center;
  column-gap: 16px;
  padding: 14px 16px;
  border-top: 1px solid var(--line-soft);
}
.mine-item > .row-avatar, .mine-item > .avatar { grid-area: avatar; }
.mine-text { grid-area: text; min-width: 0; overflow-wrap: anywhere; }
.mine-title { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1; overflow: hidden; font-weight: 650; }
.mine-meta { color: var(--fg-subtle); font-size: 12px; }
.mine-meta .mono, .mine-when { white-space: nowrap; }
.mine-note { margin-top: 2px; color: var(--fg-muted); font-size: 12.5px; }
.mine-note a, #track-msg a { display: inline-flex; align-items: center; min-height: 44px; margin-left: 4px; font-weight: 650; }
.mine-steps { grid-area: steps; }
.mine-side { grid-area: side; display: flex; align-items: center; justify-content: flex-end; gap: 4px; }
.mine-side .status-pills { flex-direction: column; align-items: center; }
.mine-extra { grid-area: extra; margin-top: 10px; overflow-wrap: anywhere; }
.mine-extra .note-actions { align-items: center; }

/* The filters: the Segmented, the search and the VTuber select on a line, the chips under them. */
.card.filters { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 12px 10px; padding: 14px 16px; }
.filters > .seg { align-self: center; }
.seg .count { color: var(--fg-subtle); font-weight: 600; }
.search { position: relative; flex: 1 1 320px; min-width: 0; }
.search > svg { position: absolute; top: 50%; left: 14px; transform: translateY(-50%); color: var(--fg-subtle); pointer-events: none; }
.search > .input { padding-left: 40px; }
/* A select is as wide as its longest option unless told otherwise, so this one has a width. */
.filter-vtuber { position: relative; flex: 0 1 220px; min-width: 0; }
.filter-vtuber > select {
  appearance: none;
  width: 100%;
  text-overflow: ellipsis;
  min-height: 44px;
  padding: 0 38px 0 14px;
  border: 1px solid var(--field-line);
  border-radius: 14px;
  background: var(--field);
  font-weight: 600;
}
.filter-vtuber > svg { position: absolute; top: 50%; right: 14px; transform: translateY(-50%); color: var(--fg-subtle); pointer-events: none; }
.chips { display: flex; flex: 1 1 100%; flex-wrap: wrap; align-items: center; gap: 6px; }
.chips-name { margin-right: 4px; color: var(--fg-muted); font-size: 12.5px; font-weight: 650; }
.chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 44px;
  padding: 0 14px;
  border: 1px solid var(--field-line);
  border-radius: 999px;
  color: var(--fg-muted);
  font-weight: 600;
  text-decoration: none;
  white-space: nowrap;
}
.chip:hover { color: var(--fg); }
.chip[aria-current]:not([aria-current="false"]) { border-color: var(--accent-fg); background: var(--selected-bg); color: var(--fg); font-weight: 700; }
.chips > .hint { margin-left: auto; }

/* The tables: the card pads nothing, so the rows reach its edges. */
.card.table-wrap { gap: 0; padding: 0; }
#vod-table th:nth-child(1) { width: 50%; }
#vod-table th:nth-child(2) { width: 8%; }
#vod-table th:nth-child(3) { width: 18%; }
#vod-table th:nth-child(n+4), #vtuber-table th:nth-child(n+3) { width: 12%; }
#vtuber-table th:nth-child(1) { width: 58%; }
#vtuber-table th:nth-child(2) { width: 18%; }
.row-head { display: flex; align-items: center; gap: 12px; min-width: 0; }
.row-avatar { display: inline-flex; flex-shrink: 0; }
.row-text { min-width: 0; overflow-wrap: anywhere; }
.row-title { font-weight: 650; }
.row-meta, .row-note { color: var(--fg-subtle); font-size: 12px; }
.row-meta code { white-space: nowrap; }
.row-note { margin-top: 3px; overflow-wrap: anywhere; }
.status-pills { display: inline-flex; flex-wrap: wrap; gap: 4px; }
.table td.cell-time { color: var(--fg-muted); font-size: 12.5px; white-space: nowrap; }
.empty-row td { padding: 32px 16px; color: var(--fg-muted); text-align: center; }
.empty-row a { display: inline-flex; align-items: center; min-height: 44px; font-weight: 650; }
.empty-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 8px; margin-top: 8px; }
#show-more { align-self: center; background: var(--field); }

@media (max-width: 959px) {
  /* The strip takes a line of its own, under the name and the pills. */
  .mine-item { grid-template-columns: 36px minmax(0, 1fr) auto; grid-template-areas: 'avatar text side' 'steps steps steps' 'extra extra extra'; align-items: start; column-gap: 10px; }
  .mine-title { -webkit-line-clamp: 2; }
  .mine-steps { margin-top: 10px; }
}

@media (max-width: 639px) {
  .mine-item { padding: 12px 6px 12px 14px; }
  .mine-side .icon-btn { margin: -11px 0 0 -6px; }
  .mine-steps, .mine-extra { margin-right: 8px; }
  .filters > .seg { width: 100%; }
  .filters > .seg button { flex: 1 1 auto; padding: 0 8px; }
  .filter-vtuber { flex: 1 1 100%; }
  /* The label takes its own line, so that the field and 加入 share the next one. */
  #track-form { gap: 6px 8px; padding: 12px 14px 14px; }
  #track-form > label { flex: 1 1 100%; min-height: 0; }
  .track-field { flex: 1 1 0; }
  /* The shell stacks each row into blocks. Here the name takes the row, the state goes under the
     title (the avatar and its gap in: 36 px and 12 px), and one quiet line wraps below. */
  .table-stack tr[data-kind] { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 12px; padding-left: 62px; }
  .table-stack .cell-name { order: -2; flex: 0 0 calc(100% + 48px); margin-left: -48px; }
  .table-stack .cell-status { order: -1; flex: 0 0 100%; }
  .table-stack .row-head { align-items: flex-start; }
  .table-stack td.cell-songs, .table-stack td.cell-time { color: var(--fg-subtle); font-size: 12px; }
  .table-stack .cell-songs::after { content: ' 首'; content: ' 首' / ''; }
  .table-stack .cell-submitted::before { content: '提交 '; content: '提交 ' / ''; }
  .table-stack .cell-reviewed::before { content: '審核 '; content: '審核 ' / ''; }
  .table-stack .cell-empty { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); }
}
@media (max-width: 374px) {
  /* Too narrow for the pills beside the name: they go under it, and 移除 keeps the corner. */
  .mine-item { grid-template-columns: 36px minmax(0, 1fr) auto; grid-template-areas: 'avatar text remove' '. pills remove' 'steps steps steps' 'extra extra extra'; }
  .mine-side { display: contents; }
  .mine-side .status-pills { grid-area: pills; flex-direction: row; justify-self: start; margin-top: 4px; }
  .mine-side .icon-btn { grid-area: remove; }
  /* A step's time breaks between the date and the clock, not inside the date. */
  .mine-steps .mono { width: 10ch; }
}
@media (forced-colors: active) {
  .chip[aria-current]:not([aria-current="false"]) { border: 2px solid; padding: 0 13px; }
}
`;

export function renderStatusPage(
  submissions: SubmissionSummary[],
  vodSubmissions: VodSubmissionSummary[],
  adminStreams: AdminStreamSummary[],
  filters: { vtuber: VtuberFilter; vod: VodFilter },
  nonce: string,
  origins: ToolOrigins,
): string {
  // Names and avatars come from every recommendation, whatever the filters hide.
  const nameBySlug = new Map<string, string>();
  const avatarBySlug = new Map<string, string>();
  for (const s of submissions) {
    if (s.slug && s.display_name) nameBySlug.set(s.slug, s.display_name);
    if (s.slug && s.avatar_url) avatarBySlug.set(s.slug, s.avatar_url);
  }
  const nameOf = (slug: string): string => nameBySlug.get(slug) ?? slug;

  // The chips and the Segmented count every row; a server filter narrows only the rows listed.
  const vodRows = vodRowsOf(vodSubmissions, adminStreams);
  const vtuberRows = vtuberRowsOf(submissions);
  const listedVods = vodRows.filter((row) => matchesFilter(row.status, filters.vod));
  const listedVtubers = vtuberRows.filter((s) => matchesFilter(knownStatus(s.status), filters.vtuber));
  // The description counts VODs, not rows: a correction is another submission of one already counted.
  const vodCount = new Set(vodRows.map((row) => vodKey(row.slug, row.videoId))).size;
  // A VOD link that keeps a VTuber filter says it is one, or the page it opens shows the VTuber table.
  const vodView = filters.vtuber === 'all' ? undefined : 'vod';

  const vodChips = chipsHtml(
    'vod',
    'VOD 提交',
    VOD_CHIPS.map((filter) => ({ filter, href: statusHref(filters.vtuber, filter, vodView) })),
    filters.vod,
    vodRows,
    '\n        <span class="hint">修正投稿會標上「修正」</span>',
  );
  const vtuberChips = chipsHtml(
    'vtuber',
    'VTuber 推薦',
    VTUBER_CHIPS.map((filter) => ({ filter, href: statusHref(filter, filters.vod, 'vtuber') })),
    filters.vtuber,
    vtuberRows.map((s) => ({ status: knownStatus(s.status) })),
  );

  const vodTable = tableHtml(
    'vod',
    'VOD 提交列表',
    ['影片', '歌曲', '狀態', '提交', '審核'],
    filters.vod,
    listedVods.map((row) => vodRowHtml(row, nameOf(row.slug), avatarBySlug.get(row.slug) ?? '')).join('\n      ')
      || emptyRowHtml(5, 'VOD', vodRows.length, filters.vod, statusHref(filters.vtuber, 'all', vodView)),
  );
  const vtuberTable = tableHtml(
    'vtuber',
    'VTuber 推薦列表',
    ['VTuber', '狀態', '提交', '審核'],
    filters.vtuber,
    listedVtubers.map(vtuberRowHtml).join('\n      ')
      || emptyRowHtml(4, 'VTuber', vtuberRows.length, filters.vtuber, statusHref('all', filters.vod, 'vtuber')),
  );

  // The controls marked data-js-only need a script, which unhides them.
  const body = `    <section id="mine" class="card mine" aria-labelledby="mine-heading" hidden>
      <div class="card-head">
        <h2 class="card-title" id="mine-heading">我的提交</h2>
        <span class="pill tone-neutral" id="mine-count"></span>
        <p class="card-sub">本機紀錄：只存在這個瀏覽器，不會上傳</p>
      </div>
      <ol id="mine-list"></ol>
      <div id="mine-more" hidden><button type="button" class="btn" id="mine-all">顯示全部</button></div>
      <p id="mine-empty"></p>
      <form id="track-form">
        <label for="track-input">追蹤其他提交</label>
        <div class="track-field">
          <input id="track-input" class="input" type="text" placeholder="提交編號或影片網址，例如 vod-9c04a7f2" autocomplete="off" aria-describedby="track-msg">
          <p id="track-msg" class="hint" aria-live="polite"></p>
        </div>
        <button type="submit" class="btn">加入</button>
      </form>
    </section>
    <section id="all" class="all" aria-labelledby="all-heading">
      <h2 id="all-heading">所有提交</h2>
      <div class="card filters">
      <div class="seg" id="kind-seg" role="group" aria-label="提交類型" data-js-only hidden>
        <button type="button" data-kind-view="vod" aria-pressed="true">VOD 提交 <span class="count mono">${vodRows.length}</span></button>
        <button type="button" data-kind-view="vtuber" aria-pressed="false">VTuber 推薦 <span class="count mono">${vtuberRows.length}</span></button>
      </div>
      <div class="search" data-js-only hidden>
        ${svgIcon('search', 16)}
        <label class="sr-only" for="status-search">搜尋提交</label>
        <input id="status-search" class="input" type="search" placeholder="搜尋提交編號、影片網址、標題或 VTuber" autocomplete="off">
      </div>
      <div class="filter-vtuber" data-js-only hidden>
        <label class="sr-only" for="vtuber-filter">VTuber</label>
        <select id="vtuber-filter" class="select" autocomplete="off">${vtuberOptions(listedVods, nameOf)}</select>
        ${svgIcon('chevronDown', 16)}
      </div>
      ${vodChips}
      ${vtuberChips}
      </div>
      ${vodTable}
      ${vtuberTable}
    </section>`;

  return studioShell({
    title: 'Prism Nova — 提交狀態',
    page: 'nova-status',
    origins,
    eyebrow: 'Nova · 投稿',
    heading: '提交狀態',
    description: `提交狀態總覽 · ${submissions.length} 位 VTuber、${vodCount} 場 VOD`,
    body,
    pageCss: PAGE_CSS,
    script: `${DOM_JS}${IMAGE_FALLBACK_JS}${TRACKING_JS}${STEPS_JS}${VIDEO_URL_JS}${STATUS_LIST_JS}${MINE_JS}
initImageFallback(document);
var store = createTrackingStore(shellStorage, Date.now);
initStatusList(window, document, store);
initMine(window, document, store, Date.now);
`,
    nonce,
  });
}
