/**
 * Client module: how far a submission has got, and the strip that shows it (spec §6.5). For what a
 * client module is, see tools/shared/web/client/storage.ts. It builds nodes with `domEl`, so a script
 * that uses it starts with DOM_JS.
 *
 * It reads only a row's public data, so it can never say more than the public list does. A row is
 * `{ kind, status, submitted, reviewed, reason }`: `kind` is the public one (`'vod'`, `'correction'`
 * or `'vtuber'`), `status` the effective one (`'pending'`, `'approved'`, `'rejected'`, or
 * `'admin_done'` for an archived VOD), and the two times as the list prints them, `''` for none.
 *
 * Declares:
 * - `deriveProgress(row)`: `{ pill: { label, tone }, steps, note, reason, resend }`. `steps` is a list
 *   of `{ label, state, time }` in order: `state` is `'done'`, `'current'`, `'todo'` or `'stopped'`,
 *   and `time` is `''` except on the first step (`submitted`) and on the step that states the decision
 *   (`reviewed`). A rejected row's strip ends at its stopped step. `reason` is the row's when it is
 *   rejected, else `''`; `resend` is whether 重新提交 is offered (rejected, and not a correction). A
 *   status the kind does not have reads as pending.
 * - `isRecentEntry(entry, nowMs)`: whether the entry was stored less than 120 000 ms before `nowMs`.
 *   The list is cached for a minute, so it may not have caught up with such an entry.
 * - `progressForEntry(entry, row, nowMs)`: what a tracked entry shows. With a row, it is
 *   `deriveProgress(row)`. With none, a recent entry reads 剛送出 (`source: 'own'`) or 剛加入, in the
 *   info tone, on the strip of a pending row of its kind, or of a pending correction when the entry's
 *   `correction` is true; an older one is `{ missing: true, note }`, with no pill or steps.
 * - `buildSteps(doc, progress)`: an `ol.steps` with one `li` per step, classed `step-done`,
 *   `step-current` (with `aria-current="step"`) or `step-stopped` (also `tone-neutral` when the pill's
 *   tone is neutral); a step still to come has no class. A `li` holds its label as text, then a
 *   `span.sr-only` saying how far it is (a stopped step's label says that itself), then its time in a
 *   `span.mono` when it has one. The caller names the list.
 *
 * Helpers and variables carry the `steps` prefix.
 */
import { STEP_LABELS } from '../../../shared/web/tracking-copy';

export const STEPS_JS = `
var stepsLabels = ${JSON.stringify(STEP_LABELS)};
var stepsSpoken = { done: '，已完成', current: '，目前在這一步', todo: '，尚未到這一步' };
var stepsRecentMs = 120000;

function stepsStatusOf(kind, status) {
  if (status === 'approved' || status === 'rejected') return status;
  return status === 'admin_done' && kind === 'vod' ? status : 'pending';
}

function stepsPill(kind, status) {
  if (status === 'approved') return { label: '已通過', tone: 'ok' };
  if (status === 'admin_done') return { label: '已收錄', tone: 'info' };
  if (status !== 'rejected') return { label: '審核中', tone: 'warn' };
  return kind === 'correction' ? { label: '未採用', tone: 'neutral' } : { label: '未通過', tone: 'danger' };
}

function stepsStrip(kind, status, row) {
  var labels = stepsLabels[kind];
  if (status === 'rejected') {
    return [
      { label: labels[0], state: 'done', time: row.submitted || '' },
      { label: kind === 'correction' ? '修正未採用' : '未通過', state: 'stopped', time: row.reviewed || '' }
    ];
  }
  // The current step's index, past the end once all are done. A VOD that reads approved is not
  // archived yet, so its third step, the approval, is still the current one.
  var current = status === 'pending' ? 1 : kind === 'vod' && status === 'approved' ? 2 : labels.length;
  return labels.map(function (label, index) {
    var state = index < current ? 'done' : index === current ? 'current' : 'todo';
    // The first step is the sending and the third one the approval.
    var time = index === 0 ? row.submitted : index === 2 && status !== 'pending' ? row.reviewed : '';
    return { label: label, state: state, time: time || '' };
  });
}

function stepsNote(kind, status) {
  if (status !== 'approved') return '';
  if (kind === 'vod') return '已通過審核，尚未收錄';
  return kind === 'vtuber' ? '通過後，VTuber 頁面會在下次更新時上線' : '';
}

function deriveProgress(row) {
  var kind = row.kind === 'correction' || row.kind === 'vtuber' ? row.kind : 'vod';
  var status = stepsStatusOf(kind, row.status);
  var rejected = status === 'rejected';
  return {
    pill: stepsPill(kind, status),
    steps: stepsStrip(kind, status, row),
    note: stepsNote(kind, status),
    reason: rejected ? row.reason || '' : '',
    resend: rejected && kind !== 'correction'
  };
}

function isRecentEntry(entry, nowMs) {
  return nowMs - entry.addedAt < stepsRecentMs;
}

function progressForEntry(entry, row, nowMs) {
  if (row) return deriveProgress(row);
  if (isRecentEntry(entry, nowMs)) {
    var kind = entry.correction ? 'correction' : entry.kind;
    var progress = deriveProgress({ kind: kind, status: 'pending', submitted: '剛剛' });
    progress.pill = { label: entry.source === 'own' ? '剛送出' : '剛加入', tone: 'info' };
    progress.note = '列表約一分鐘內更新';
    return progress;
  }
  return { missing: true, note: '列表裡找不到這筆提交' };
}

function buildSteps(doc, progress) {
  var list = domEl(doc, 'ol', 'steps');
  var neutral = progress.pill.tone === 'neutral';
  progress.steps.forEach(function (step) {
    var className = '';
    if (step.state === 'done') className = 'step-done';
    if (step.state === 'current') className = 'step-current';
    if (step.state === 'stopped') className = neutral ? 'step-stopped tone-neutral' : 'step-stopped';
    var item = domEl(doc, 'li', className, step.label);
    if (step.state === 'current') item.setAttribute('aria-current', 'step');
    if (stepsSpoken[step.state]) item.appendChild(domEl(doc, 'span', 'sr-only', stepsSpoken[step.state]));
    if (step.time) item.appendChild(domEl(doc, 'span', 'mono', step.time));
    list.appendChild(item);
  });
  return list;
}
`;
