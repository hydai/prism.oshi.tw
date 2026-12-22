/**
 * Client module: the receipt a Nova form shows after a successful send (spec §6.5). For what a client
 * module is, see tools/shared/web/client/storage.ts. It builds nodes with `domEl` and the strip with
 * `deriveProgress` and `buildSteps`, and it copies and toasts with the shell's `copyText` and
 * `showToast`: a script that uses it also carries DOM_JS and STEPS_JS, and runs on a shell page.
 *
 * Declares:
 * - `buildReceipt(doc, data)`: a new `section.card.receipt`, not yet in the page. The page puts it in
 *   and focuses its `h2`; the heading and 審核進度 have fixed ids (`receipt-title`, `receipt-progress`),
 *   so a page shows one receipt at a time. `data` is:
 *   - `id`: the submission's id. `kind`: `'vod'` or `'vtuber'`.
 *   - `variant`: `'new'`, `'resubmitted'` or `'correction'`. It picks the heading (RECEIPT_TITLES), and
 *     a correction shows the steps of a correction.
 *   - `lead`: a sentence under the heading, `''` for none.
 *   - `summary`: `[label, value]` pairs of plain text. A pair with an empty value is left out, and a
 *     value written `YYYY-MM-DD` is set in the mono face.
 *   - `warnings`: what was sent along despite a warning, a sentence each. When there are any, a last
 *     row, 一併送出, lists them under 提醒.
 *   - `stored`: whether this browser kept the submission. It picks the note at the end.
 *   - `againLabel`, `againHref`: the link for sending another. `prismHref`: where 前往 Prism goes, in a
 *     new tab.
 *
 *   The card holds, in order: an ok mark beside the heading and the lead; the id with 複製, which
 *   copies it and toasts 已複製編號, or, in a browser that refuses, selects it and toasts
 *   無法複製，請手動選取編號; the summary; the steps of a submission sent just now (剛剛), headed
 *   審核進度; the links 追蹤這筆提交 (`/status?track=<id>`), the one for sending another and 前往 Prism;
 *   and the note. All of the text in `data` goes in as text.
 *
 * Helpers and variables carry the `receipt` prefix.
 */
import { RECEIPT_TITLES } from '../../../shared/web/tracking-copy';

export const RECEIPT_JS = `
var receiptTitles = ${JSON.stringify(RECEIPT_TITLES)};
var receiptStoredNote = '這筆紀錄只存在這個瀏覽器（本機），不會上傳。換裝置或清除瀏覽資料後，請用編號在「提交狀態」查詢。';
var receiptUnstoredNote = '這個瀏覽器無法在本機記下這筆提交。請記下上面的編號，之後可以在「提交狀態」用編號查詢。';

function receiptHead(doc, data) {
  var head = domEl(doc, 'div', 'receipt-head');
  var mark = domEl(doc, 'span', 'receipt-mark');
  mark.setAttribute('aria-hidden', 'true');
  var text = domEl(doc, 'div');
  var heading = domEl(doc, 'h2', '', receiptTitles[data.variant]);
  heading.setAttribute('id', 'receipt-title');
  heading.setAttribute('tabindex', '-1');
  text.appendChild(heading);
  if (data.lead) text.appendChild(domEl(doc, 'p', '', data.lead));
  head.appendChild(mark);
  head.appendChild(text);
  return head;
}

function receiptCopy(doc, code, id) {
  var win = doc.defaultView;
  copyText(win, id).then(function (copied) {
    if (copied) {
      showToast(doc, '已複製編號');
      return;
    }
    // A browser that refuses the copy still gets the id selected, ready for a hand copy.
    var selection = win.getSelection();
    if (selection) selection.selectAllChildren(code);
    showToast(doc, '無法複製，請手動選取編號');
  });
}

function receiptIdBox(doc, id) {
  var box = domEl(doc, 'div', 'receipt-id');
  var text = domEl(doc, 'div');
  var code = domEl(doc, 'code', 'mono', id);
  text.appendChild(domEl(doc, 'p', '', '提交編號'));
  text.appendChild(code);
  var button = domEl(doc, 'button', 'btn', '複製');
  button.setAttribute('type', 'button');
  button.setAttribute('aria-label', '複製提交編號 ' + id);
  button.addEventListener('click', function () {
    receiptCopy(doc, code, id);
  });
  box.appendChild(text);
  box.appendChild(button);
  return box;
}

function receiptSummary(doc, rows, warnings) {
  var list = domEl(doc, 'dl');
  rows.forEach(function (row) {
    var value = row[1];
    if (!value) return;
    list.appendChild(domEl(doc, 'dt', '', row[0]));
    list.appendChild(domEl(doc, 'dd', /^\\d{4}-\\d{2}-\\d{2}$/.test(value) ? 'mono' : '', value));
  });
  if (warnings.length > 0) {
    var cell = domEl(doc, 'dd');
    var items = domEl(doc, 'ul', 'receipt-warnings');
    warnings.forEach(function (warning) {
      items.appendChild(domEl(doc, 'li', '', warning));
    });
    cell.appendChild(domEl(doc, 'span', 'pill tone-warn', '提醒'));
    cell.appendChild(items);
    list.appendChild(domEl(doc, 'dt', '', '一併送出'));
    list.appendChild(cell);
  }
  return list;
}

function receiptProgress(doc, data) {
  var block = domEl(doc, 'div');
  var title = domEl(doc, 'h3', '', '審核進度');
  title.setAttribute('id', 'receipt-progress');
  var steps = buildSteps(doc, deriveProgress({
    kind: data.variant === 'correction' ? 'correction' : data.kind,
    status: 'pending',
    submitted: '剛剛',
    reviewed: '',
    reason: ''
  }));
  steps.setAttribute('aria-labelledby', 'receipt-progress');
  block.appendChild(title);
  block.appendChild(steps);
  return block;
}

function receiptLink(doc, className, label, href) {
  var link = domEl(doc, 'a', className, label);
  link.setAttribute('href', href);
  return link;
}

function receiptActions(doc, data) {
  var actions = domEl(doc, 'div', 'receipt-actions');
  var track = '/status?track=' + encodeURIComponent(data.id);
  var prism = receiptLink(doc, 'btn btn-ghost', '前往 Prism', data.prismHref);
  prism.setAttribute('target', '_blank');
  prism.setAttribute('rel', 'noopener');
  actions.appendChild(receiptLink(doc, 'btn btn-primary', '追蹤這筆提交', track));
  actions.appendChild(receiptLink(doc, 'btn', data.againLabel, data.againHref));
  actions.appendChild(prism);
  return actions;
}

function receiptNote(doc, stored) {
  var note = domEl(doc, 'div', stored ? 'note tone-info' : 'note tone-warn');
  note.appendChild(domEl(doc, 'span', '', stored ? receiptStoredNote : receiptUnstoredNote));
  return note;
}

function buildReceipt(doc, data) {
  var card = domEl(doc, 'section', 'card receipt');
  card.setAttribute('aria-labelledby', 'receipt-title');
  card.appendChild(receiptHead(doc, data));
  card.appendChild(receiptIdBox(doc, data.id));
  card.appendChild(receiptSummary(doc, data.summary, data.warnings));
  card.appendChild(receiptProgress(doc, data));
  card.appendChild(receiptActions(doc, data));
  card.appendChild(receiptNote(doc, data.stored));
  return card;
}
`;
