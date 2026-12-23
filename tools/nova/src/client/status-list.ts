/**
 * Client module: searching, filtering and paging `/status`'s two tables in the browser (spec §6.4.3).
 * For what a client module is, see tools/shared/web/client/storage.ts. It works on the markup of
 * renderStatusPage (../status-page.ts): the rows with their `data-` attributes, the controls and the
 * chips. It reads a video's ID with `videoIdOf`, knows a submission's with TRACKING_JS, builds nodes
 * with `domEl`, waits out composed text with `domStillComposing` and says the result with the shell's
 * `announce`: a script that uses it also carries DOM_JS, TRACKING_JS and VIDEO_URL_JS, and runs on a
 * shell page.
 *
 * Declares:
 * - `normalizeStatusQuery(q)`: what the search looks for. A YouTube URL becomes its video ID; the
 *   result is trimmed and lowercased, as row text is.
 * - `rowMatches(row, filter)`: whether a row passes a filter. `row` is `{ kind, status, vtuber, text }`,
 *   `text` being its lowercased ID, video, title, slug and name. `filter` is `{ view, status, vtuber,
 *   q }`: `view` is `'vod'` (the kinds `vod` and `correction`) or `'vtuber'`, `status` a row's status or
 *   `'all'`, `vtuber` a slug or `''`, and `q` what `normalizeStatusQuery` gave, or `''`.
 * - `initStatusList(win, doc, store)`: shows the controls that need a script (`[data-js-only]`) in place
 *   of what stands in for them (`[data-no-js]`), then one table at a time: the one `?view=` names, else
 *   the VTuber one for a link whose server filter narrows only that list, else the VOD one.
 *   - `store` is the one of 我的提交 (`createTrackingStore`). When it is unusable that card cannot show a
 *     `?track=` ID, so a trackable one goes into the search, and without a `?view=` its kind names the
 *     table.
 *   - The Segmented switches tables; the search and the VTuber select filter the one shown. Text being
 *     composed in an input method does not filter until the composition ends, unless it is plain ASCII
 *     (`domStillComposing`).
 *   - A table's chips filter in place where the server listed it unfiltered (`data-server-filter` is
 *     `all`), their counts following the search and the VTuber, and the address stays as it is; a click
 *     with a modifier or another button still opens the link. Where the server filtered, they stay
 *     links, with its counts.
 *   - It shows the first 50 matches, and `button#show-more` 50 more. When that hides the button, focus
 *     moves to the table's region.
 *   - 500 ms after the last change it says the result politely.
 *   - With no match it shows 沒有符合的提交 and 清除篩選, which lifts the search, the VTuber and the
 *     status. Where the server filtered, that is a link instead, to where the chip 全部 leads: the
 *     other rows are not in the page. When the search and the VTuber match nothing in this table under
 *     any status, but something in the other, it says that instead, with how many the other will show
 *     and a button that switches to it. That goes through the other table's own chip, which the switch
 *     lifts if it hides them all. For a whole submission ID that no row has, it adds that a new one
 *     takes about a minute to be listed.
 *   - Only rows with `data-kind` are filtered: a table that came without any keeps the server's own
 *     sentence, unless there is one of those two things to say.
 *
 * Helpers and variables carry the `statusList` prefix.
 */
export const STATUS_LIST_JS = String.raw`
var statusListPageSize = 50;
var statusListNames = { vod: 'VOD 提交', vtuber: 'VTuber 推薦' };

function normalizeStatusQuery(q) {
  var id = videoIdOf(q);
  return (id === null ? q : id).trim().toLowerCase();
}

function rowMatches(row, filter) {
  var inView = filter.view === 'vtuber' ? row.kind === 'vtuber' : row.kind === 'vod' || row.kind === 'correction';
  return inView &&
    (filter.status === 'all' || row.status === filter.status) &&
    (filter.vtuber === '' || row.vtuber === filter.vtuber) &&
    (filter.q === '' || row.text.indexOf(filter.q) !== -1);
}

function statusListRow(node) {
  var parts = [node.getAttribute('data-id'), node.getAttribute('data-video'), node.getAttribute('data-vtuber')];
  ['title', 'vtuber-name'].forEach(function (name) {
    var field = node.querySelector('[data-field="' + name + '"]');
    if (field) parts.push(field.textContent);
  });
  return {
    node: node,
    kind: node.getAttribute('data-kind'),
    status: node.getAttribute('data-status'),
    vtuber: node.getAttribute('data-vtuber') || '',
    text: parts.filter(Boolean).join('\n').toLowerCase()
  };
}

function statusListTable(doc, view) {
  var table = doc.getElementById(view + '-table');
  var region = table.closest('[data-server-filter]');
  return {
    view: view,
    node: table,
    region: region,
    filtered: region.getAttribute('data-server-filter') !== 'all',
    chips: doc.querySelector('[data-chips-for="' + view + '"]'),
    rows: Array.prototype.map.call(table.querySelectorAll('tbody tr[data-kind]'), statusListRow),
    // The server's own sentence, in a table that came without rows.
    served: table.querySelector('tbody tr.empty-row'),
    status: 'all',
    noMatch: null
  };
}

function statusListFilter(list, table, status) {
  return { view: table.view, status: status, vtuber: list.select.value, q: list.query };
}

function statusListCount(list, table, status) {
  var filter = statusListFilter(list, table, status);
  return table.rows.filter(function (row) {
    return rowMatches(row, filter);
  }).length;
}

function statusListChips(list, table) {
  Array.prototype.forEach.call(table.chips.querySelectorAll('a[data-chip-status]'), function (chip) {
    var status = chip.getAttribute('data-chip-status');
    chip.querySelector('.count').textContent = String(statusListCount(list, table, status));
    if (status === table.status) {
      chip.setAttribute('aria-current', 'true');
    } else {
      chip.removeAttribute('aria-current');
    }
  });
}

function statusListOther(list, table) {
  return list.tables[table.view === 'vod' ? 'vtuber' : 'vod'];
}

// How many matches a switch to the other table would show, or 0 when there is no reason for one: nothing is
// searched for, or the table shown has matches under another chip.
function statusListElsewhere(list, table) {
  if (list.query === '' && list.select.value === '') return 0;
  if (statusListCount(list, table, 'all') > 0) return 0;
  var other = statusListOther(list, table);
  return statusListCount(list, other, other.status) || statusListCount(list, other, 'all');
}

// Whether the search is a whole submission ID that no row has, whatever hides rows now. The list is cached for a
// minute, so one that was just sent may only be missing from it yet.
function statusListNotYet(list) {
  return isTrackableId(list.query) && Object.keys(list.tables).every(function (view) {
    return !list.tables[view].rows.some(function (row) {
      return rowMatches(row, { view: view, status: 'all', vtuber: '', q: list.query });
    });
  });
}

function statusListButton(doc, className, label, press) {
  var button = domEl(doc, 'button', className, label);
  button.setAttribute('type', 'button');
  button.addEventListener('click', press);
  return button;
}

// 清除篩選: a button, or, under a filter of the server's, a link to the page that has the other rows too.
function statusListClearControl(list, table) {
  if (!table.filtered) {
    return statusListButton(list.doc, 'btn btn-ghost', '清除篩選', function () {
      statusListClear(list);
    });
  }
  var link = domEl(list.doc, 'a', 'btn btn-ghost', '清除篩選');
  link.setAttribute('href', table.chips.querySelector('a[data-chip-status="all"]').getAttribute('href'));
  return link;
}

// The one row of a table none of whose rows match, with the roles the stacked phone layout needs. What it says
// and the button to the other table come and go, so they are returned with it.
function statusListNoMatch(list, table) {
  var doc = list.doc;
  var other = statusListOther(list, table);
  var row = domEl(doc, 'tr', 'empty-row');
  row.setAttribute('role', 'row');
  var cell = domEl(doc, 'td');
  cell.setAttribute('role', 'cell');
  cell.setAttribute('colspan', String(table.node.querySelectorAll('thead th').length));
  var parts = {
    row: row,
    text: domEl(doc, 'p'),
    hint: domEl(doc, 'p', 'hint'),
    offer: statusListButton(doc, 'btn', '改看 ' + statusListNames[other.view], function () {
      if (statusListCount(list, other, other.status) === 0) other.status = 'all';
      statusListShow(list, other.view);
      statusListFocusTable(list);
    })
  };
  var actions = domEl(doc, 'div', 'empty-actions');
  actions.appendChild(parts.offer);
  actions.appendChild(statusListClearControl(list, table));
  cell.appendChild(parts.text);
  cell.appendChild(parts.hint);
  cell.appendChild(actions);
  row.appendChild(cell);
  table.node.querySelector('tbody').appendChild(row);
  return parts;
}

// Says in the table that nothing in it matches, and what else there is to know. Returns the same in one line.
function statusListSayNone(list, table) {
  var elsewhere = statusListElsewhere(list, table);
  var text = elsewhere > 0
    ? statusListNames[table.view] + '沒有符合的，' + statusListNames[statusListOther(list, table).view] + '有 ' + elsewhere + ' 筆符合'
    : '沒有符合的提交';
  var hint = elsewhere === 0 && statusListNotYet(list) ? '剛送出的提交，約一分鐘後才會出現在列表。' : '';
  var shows = table.rows.length > 0 || elsewhere > 0 || hint !== '';
  if (shows) {
    if (!table.noMatch) table.noMatch = statusListNoMatch(list, table);
    table.noMatch.text.textContent = text;
    table.noMatch.hint.textContent = hint;
    table.noMatch.hint.hidden = hint === '';
    table.noMatch.offer.hidden = elsewhere === 0;
  }
  if (table.noMatch) table.noMatch.row.hidden = !shows;
  if (table.served) table.served.hidden = shows;
  return hint === '' ? text : text + '。' + hint;
}

// Shows the table of the view, with its chips and the first matches of the filters.
function statusListApply(list) {
  Object.keys(list.tables).forEach(function (view) {
    list.tables[view].region.hidden = view !== list.view;
    list.tables[view].chips.hidden = view !== list.view;
  });
  Array.prototype.forEach.call(list.seg.querySelectorAll('button[data-kind-view]'), function (button) {
    button.setAttribute('aria-pressed', String(button.getAttribute('data-kind-view') === list.view));
  });
  var table = list.tables[list.view];
  var filter = statusListFilter(list, table, table.status);
  var matches = 0;
  table.rows.forEach(function (row) {
    var match = rowMatches(row, filter);
    if (match) matches += 1;
    row.node.hidden = !match || matches > list.limit;
  });
  list.more.hidden = matches <= list.limit;
  if (matches > 0 && table.noMatch) table.noMatch.row.hidden = true;
  list.result = matches > 0 ? matches + ' 筆符合' : statusListSayNone(list, table);
  if (!table.filtered) statusListChips(list, table);
}

// A filter changed: back to the first page, and, once the changes stop, say what there is.
function statusListChanged(list) {
  list.limit = statusListPageSize;
  statusListApply(list);
  list.win.clearTimeout(list.timer);
  list.timer = list.win.setTimeout(function () {
    announce(list.doc, list.result);
  }, 500);
}

function statusListSearch(list) {
  list.query = normalizeStatusQuery(list.search.value);
  statusListChanged(list);
}

function statusListShow(list, view) {
  list.view = view;
  statusListChanged(list);
}

function statusListFocusTable(list) {
  list.tables[list.view].region.focus({ preventScroll: true });
}

function statusListClear(list) {
  list.search.value = '';
  list.select.value = '';
  list.query = '';
  list.tables[list.view].status = 'all';
  statusListChanged(list);
  statusListFocusTable(list);
}

function statusListPlainClick(event) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

function statusListChipsInPlace(list, table) {
  table.chips.addEventListener('click', function (event) {
    var chip = event.target.closest('a[data-chip-status]');
    if (!chip || !statusListPlainClick(event)) return;
    event.preventDefault();
    table.status = chip.getAttribute('data-chip-status');
    statusListChanged(list);
  });
}

function initStatusList(win, doc, store) {
  var tables = { vod: statusListTable(doc, 'vod'), vtuber: statusListTable(doc, 'vtuber') };
  var params = new URLSearchParams(win.location.search);
  var asked = params.get('view');
  var tracked = normalizeStatusQuery(params.get('track') || '');
  // 我的提交 shows the ID of a ?track= link, but not without a store.
  var searched = !store.usable && isTrackableId(tracked) ? tracked : null;
  var view = asked === 'vod' || asked === 'vtuber' ? asked
    : searched !== null ? trackKindOf(searched)
    : tables.vtuber.filtered && !tables.vod.filtered ? 'vtuber' : 'vod';
  var more = domEl(doc, 'button', 'btn', '顯示更多');
  more.setAttribute('type', 'button');
  more.setAttribute('id', 'show-more');
  doc.getElementById('all').appendChild(more);
  var search = doc.getElementById('status-search');
  if (searched !== null) search.value = searched;
  var list = {
    win: win,
    doc: doc,
    tables: tables,
    view: view,
    seg: doc.getElementById('kind-seg'),
    search: search,
    select: doc.getElementById('vtuber-filter'),
    more: more,
    // A browser may restore what the field held, so it is read rather than taken to be empty.
    query: normalizeStatusQuery(search.value),
    limit: statusListPageSize,
    // What there is to say of the filters: how many match, or that none does.
    result: '',
    timer: 0
  };

  search.addEventListener('input', function (event) {
    if (!domStillComposing(event)) statusListSearch(list);
  });
  search.addEventListener('compositionend', function () {
    statusListSearch(list);
  });
  list.select.addEventListener('change', function () {
    statusListChanged(list);
  });
  list.seg.addEventListener('click', function (event) {
    var button = event.target.closest('button[data-kind-view]');
    if (button) statusListShow(list, button.getAttribute('data-kind-view'));
  });
  Object.keys(tables).forEach(function (name) {
    if (!tables[name].filtered) statusListChipsInPlace(list, tables[name]);
  });
  more.addEventListener('click', function () {
    list.limit += statusListPageSize;
    statusListApply(list);
    if (more.hidden) statusListFocusTable(list);
  });

  Array.prototype.forEach.call(doc.querySelectorAll('[data-js-only]'), function (node) {
    node.hidden = false;
  });
  Array.prototype.forEach.call(doc.querySelectorAll('[data-no-js]'), function (node) {
    node.hidden = true;
  });
  statusListApply(list);
}
`;
