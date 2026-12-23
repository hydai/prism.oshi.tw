/**
 * Client module: the 我的提交 card on `/status`, what this browser has sent or follows (spec §6.5). For
 * what a client module is, see tools/shared/web/client/storage.ts. It works on the markup of
 * renderStatusPage (../status-page.ts), keeps its entries in the store of TRACKING_JS, draws progress
 * with STEPS_JS, reads a video's ID with `videoIdOf`, builds nodes and reads the page's address with
 * the helpers of DOM_JS, and toasts, draws the × and takes a held Enter with the shell's `showToast`,
 * `closeIcon` and `ignoreHeldEnter`: a script that uses it carries DOM_JS, TRACKING_JS, STEPS_JS and
 * VIDEO_URL_JS, and runs on a shell page.
 *
 * Declares:
 * - `initMine(win, doc, store, now)`: fills the card and shows it; an unusable store leaves it hidden.
 *   `now()` returns ms.
 *   - `?track=<id>`, trimmed and lowercased, stores a trackable ID that is not stored yet, with
 *     `source: 'track'`, then scrolls to its entry and highlights it for 2 s. When it cannot be stored,
 *     `#track-msg` says why and is scrolled to instead, and the ID waits in the field of 追蹤其他提交.
 *   - The store's entries, newest first. One with a row (by `data-id`, shown or filtered out) reads the
 *     row's avatar, pills, state and reason, and keeps its title, VTuber, song count and video. One
 *     without has a tile for an avatar, and says that the server's filter hides it, with a link to
 *     `/status?track=<id>`, or else what `progressForEntry` says.
 *   - The newest five show. 顯示全部 shows the others too, for as long as the page is open, and hands
 *     focus to the first of them. An entry to highlight that is not among the five shows them as well,
 *     and leaves the focus where it is.
 *   - An entry's age is counted up to this call, since the rows are as old as the page. A page that
 *     comes back from the back/forward cache draws the card again from the store.
 *   - A rejected submission offers 重新提交 (not a correction), and says so when what was sent is kept.
 *     One that has been sent again (`resentAs`) offers nothing more.
 *   - A recommendation keeps its ID when it is sent again, so for a while the cached list can still show
 *     the rejection. For a recent entry (`isRecentEntry`) sent from here, such a row is set aside: the
 *     entry shows as one the list does not have yet, and nothing is copied from the row.
 *   - 移除 takes the entry out, with a toast, moving focus on, and takes `track` out of the address when
 *     it names that entry. For half a second after, a press of 移除 does nothing, and a held Enter
 *     presses once. An entry the store cannot drop stays, and the toast says so.
 *   - 追蹤其他提交 takes an ID or a video URL, adds every listed submission it names that is not stored,
 *     with `source: 'lookup'`, and says in `#track-msg` what happened. A stored ID, with a row or
 *     without, or a text whose submissions are all stored, highlights them instead. When the cap or the
 *     browser keeps some out, it adds the others, says why and keeps the field. When nothing listed is
 *     named, it says so: that the video is archived, where its row has no ID to follow; that the filter
 *     may hide it, with a link to `/status`, where the server filtered the table that would list it; or
 *     else that it is not in the list.
 *
 * Row, visitor and server text reaches the card only as `textContent` or an attribute. Helpers carry
 * the `mine` prefix.
 */
export const MINE_JS = `
// How long after a removal 移除 ignores a press: the next entry has moved up under the pointer, where
// the second press of a double click or a double tap would take it too.
var mineSettleMs = 500;

// How many entries show before 顯示全部: a full card would push 所有提交 several screens down.
var mineFirst = 5;

function mineField(row, name) {
  var field = row.querySelector('[data-field="' + name + '"]');
  return field ? field.textContent : undefined;
}

function mineRows(doc) {
  var rows = {};
  Array.prototype.forEach.call(doc.querySelectorAll('tr[data-id]'), function (row) {
    rows[row.getAttribute('data-id')] = row;
  });
  return rows;
}

// Whether the server left rows out of the table that lists this kind of submission.
function mineFiltered(doc, kind) {
  var region = doc.getElementById(kind + '-table').closest('[data-server-filter]');
  return region.getAttribute('data-server-filter') !== 'all';
}

// A recommendation keeps its ID when it is sent again, and the list is cached: just after, it can still
// show the rejection that the new sending replaces.
function mineOutdated(entry, row, nowMs) {
  return entry.source === 'own' && entry.kind === 'vtuber' && row.getAttribute('data-status') === 'rejected' && isRecentEntry(entry, nowMs);
}

// What the row says that the entry does not hold yet.
function mineNews(entry, row) {
  var recommendation = row.getAttribute('data-kind') === 'vtuber';
  var title = mineField(row, 'title');
  var name = recommendation ? title : mineField(row, 'vtuber-name');
  var slug = row.getAttribute('data-vtuber') || '';
  var songs = row.getAttribute('data-songs');
  var video = row.getAttribute('data-video');
  var news = {};
  if (title !== undefined && title !== entry.label) news.label = title;
  if (name && (!entry.vtuber || entry.vtuber.slug !== slug || entry.vtuber.name !== name)) news.vtuber = { slug: slug, name: name };
  if (songs !== null && Number(songs) !== entry.songCount) news.songCount = Number(songs);
  if (video !== null && video !== entry.videoId) news.videoId = video;
  return news;
}

// hidden: the page has no row for the entry, and the server filtered that kind's table.
function mineProgress(entry, row, hidden, nowMs) {
  if (row) {
    return deriveProgress({
      kind: row.getAttribute('data-kind'),
      status: row.getAttribute('data-status'),
      submitted: row.getAttribute('data-submitted') || '',
      reviewed: row.getAttribute('data-reviewed') || '',
      reason: mineField(row, 'reason') || ''
    });
  }
  if (hidden) return { filtered: true };
  return progressForEntry(entry, null, nowMs);
}

function mineAvatar(doc, entry, row) {
  var drawn = row && row.querySelector('[data-field="avatar"]');
  if (drawn) return drawn.cloneNode(true);
  var name = entry.vtuber ? entry.vtuber.name : entry.kind === 'vtuber' ? entry.label : '';
  var tile = domEl(doc, 'span', 'avatar', Array.from(name.trim())[0] || '');
  tile.setAttribute('aria-hidden', 'true');
  return tile;
}

function mineTitle(doc, entry) {
  if (!entry.label) return domEl(doc, 'p', 'mine-title mono', entry.id);
  return domEl(doc, 'p', 'mine-title', entry.kind === 'vtuber' ? '推薦 VTuber：' + entry.label : entry.label);
}

// The facts under the title, a · between them as the list's rows write theirs. None at all when they
// would only say again the ID that is the title.
function mineMeta(doc, entry, row) {
  var line = domEl(doc, 'p', 'mine-meta');
  var sent = row ? row.getAttribute('data-submitted') : '';
  var facts = entry.kind === 'vtuber'
    ? ['VTuber 推薦']
    : [entry.vtuber && entry.vtuber.name, entry.songCount !== null && entry.songCount + ' 首'];
  var nodes = facts.filter(Boolean).map(function (fact) {
    return domEl(doc, 'span', '', fact);
  });
  nodes.push(domEl(doc, 'span', 'mono', entry.id));
  if (sent) {
    var when = domEl(doc, 'span', 'mine-when', '送出 ');
    when.appendChild(domEl(doc, 'span', 'mono', sent));
    nodes.push(when);
  }
  if (!entry.label && nodes.length === 1) return null;
  nodes.forEach(function (node, at) {
    if (at > 0) {
      var dot = domEl(doc, 'span', '', '·');
      dot.setAttribute('aria-hidden', 'true');
      line.appendChild(doc.createTextNode(' '));
      line.appendChild(dot);
      line.appendChild(doc.createTextNode(' '));
    }
    line.appendChild(node);
  });
  return line;
}

function mineAllLink(doc, href) {
  var link = domEl(doc, 'a', '', '查看全部');
  link.setAttribute('href', href);
  return link;
}

function mineHiddenNote(doc, id) {
  var note = domEl(doc, 'p', 'mine-note', '目前的篩選條件隱藏了這筆提交 ');
  note.appendChild(mineAllLink(doc, '/status?track=' + encodeURIComponent(id)));
  return note;
}

function mineText(doc, entry, row, progress) {
  var text = domEl(doc, 'div', 'mine-text');
  text.appendChild(mineTitle(doc, entry));
  var meta = mineMeta(doc, entry, row);
  if (meta) text.appendChild(meta);
  if (progress.filtered) text.appendChild(mineHiddenNote(doc, entry.id));
  if (progress.note) text.appendChild(domEl(doc, 'p', 'mine-note', progress.note));
  if (entry.resentAs) {
    var resent = domEl(doc, 'p', 'mine-note', '已重新提交 → ');
    resent.appendChild(domEl(doc, 'span', 'mono', entry.resentAs));
    text.appendChild(resent);
  }
  return text;
}

// The pills, a copy of the row's, and 移除.
function mineSide(ctx, entry, row, progress, item) {
  var doc = ctx.doc;
  var side = domEl(doc, 'div', 'mine-side');
  var drawn = row && row.querySelector('[data-field="status"]');
  if (drawn) {
    side.appendChild(drawn.cloneNode(true));
  } else if (progress.pill) {
    var pills = domEl(doc, 'span', 'status-pills');
    pills.appendChild(domEl(doc, 'span', 'pill tone-' + progress.pill.tone, progress.pill.label));
    side.appendChild(pills);
  }
  var remove = domEl(doc, 'button', 'icon-btn mine-remove');
  remove.setAttribute('type', 'button');
  remove.setAttribute('aria-label', '從我的提交移除 ' + entry.id);
  remove.setAttribute('title', '移除');
  remove.appendChild(closeIcon(doc));
  remove.addEventListener('click', function () {
    mineRemove(ctx, entry.id, item);
  });
  side.appendChild(remove);
  return side;
}

// Under a rejected submission: why, and, where it can be sent again and has not been, the way to.
function mineReason(doc, entry, progress) {
  var offer = progress.resend && !entry.resentAs;
  if (!progress.reason && !offer) return null;
  var block = domEl(doc, 'div', 'note mine-extra tone-' + progress.pill.tone);
  if (progress.reason) {
    var why = domEl(doc, 'span');
    why.appendChild(domEl(doc, 'strong', '', '原因：'));
    why.appendChild(domEl(doc, 'span', '', progress.reason));
    block.appendChild(why);
  }
  if (offer) {
    var actions = domEl(doc, 'span', 'note-actions');
    if (entry.resend) {
      actions.appendChild(domEl(doc, 'span', '', entry.kind === 'vod' ? '會帶入你上次送出的歌單' : '會帶入你上次填寫的內容'));
    }
    var again = domEl(doc, 'a', 'btn', '重新提交');
    again.setAttribute('href', (entry.kind === 'vod' ? '/vod' : '/') + '?resend=' + encodeURIComponent(entry.id));
    actions.appendChild(again);
    block.appendChild(actions);
  }
  return block;
}

function mineItem(ctx, stored, listed) {
  var doc = ctx.doc;
  // The row the entry reads: none while the listed one is still what a new sending replaced.
  var row = listed && !mineOutdated(stored, listed, ctx.loadedAt) ? listed : null;
  var entry = stored;
  if (row) {
    var news = mineNews(stored, row);
    if (Object.keys(news).length > 0) {
      ctx.store.update(stored.id, news);
      entry = Object.assign({}, stored, news);
    }
  }
  var progress = mineProgress(entry, row, !listed && mineFiltered(doc, entry.kind), ctx.loadedAt);
  var item = domEl(doc, 'li', 'mine-item');
  item.setAttribute('data-entry', entry.id);
  item.appendChild(mineAvatar(doc, entry, row));
  item.appendChild(mineText(doc, entry, row, progress));
  item.appendChild(mineSide(ctx, entry, row, progress, item));
  if (progress.steps) {
    var steps = buildSteps(doc, progress);
    steps.classList.add('mine-steps');
    steps.setAttribute('aria-label', entry.id + ' 的審核進度');
    item.appendChild(steps);
  }
  var reason = mineReason(doc, entry, progress);
  if (reason) item.appendChild(reason);
  return item;
}

// What follows from how many entries the list has: the count, the sentence of an empty card, which of
// them show and whether 顯示全部 is offered.
function mineArrange(ctx) {
  var count = ctx.list.children.length;
  ctx.doc.getElementById('mine-count').textContent = count > 0 ? count + ' 筆' : '';
  ctx.doc.getElementById('mine-empty').textContent = count > 0 ? '' : '你在這個瀏覽器送出的提交會列在這裡，也可以用下面的欄位加入追蹤。';
  Array.prototype.forEach.call(ctx.list.children, function (item, at) {
    item.hidden = !ctx.open && at >= mineFirst;
  });
  ctx.doc.getElementById('mine-all').textContent = '顯示全部 ' + count + ' 筆';
  ctx.doc.getElementById('mine-more').hidden = ctx.open || count <= mineFirst;
}

function mineShowAll(ctx) {
  ctx.open = true;
  mineArrange(ctx);
}

function mineRender(ctx) {
  var rows = mineRows(ctx.doc);
  ctx.list.textContent = '';
  ctx.store.list().forEach(function (entry) {
    ctx.list.appendChild(mineItem(ctx, entry, rows[entry.id]));
  });
  mineArrange(ctx);
}

function mineUnflash(ctx) {
  Array.prototype.forEach.call(ctx.list.querySelectorAll('.flash'), function (item) {
    item.classList.remove('flash');
  });
}

// Scrolls to the first of these entries and highlights them all for 2 s, with the list opened where one
// of them is not among the five. A timer takes the class off: under reduced motion the highlight is
// still, with no animation to end it.
function mineHighlight(ctx, ids) {
  var items = ids.map(function (id) {
    return ctx.list.querySelector('[data-entry="' + id + '"]');
  }).filter(Boolean);
  if (items.length === 0) return;
  if (items.some(function (item) { return item.hidden; })) mineShowAll(ctx);
  ctx.win.clearTimeout(ctx.flashTimer);
  mineUnflash(ctx);
  // Reading the layout restarts the animation on an entry that was still highlighted.
  void ctx.list.offsetWidth;
  items.forEach(function (item) {
    item.classList.add('flash');
  });
  if (typeof items[0].scrollIntoView === 'function') items[0].scrollIntoView({ block: 'nearest' });
  ctx.flashTimer = ctx.win.setTimeout(function () {
    mineUnflash(ctx);
  }, 2000);
}

// Takes track out of the address when it names this entry, so that a reload does not bring it back.
function mineForgetTrack(win, id) {
  if (domAddressId(win, 'track') === id) domForgetAddressId(win, 'track');
}

function mineRemove(ctx, id, item) {
  if (ctx.settling) return;
  ctx.store.remove(id);
  // Still stored: the browser refused the write, and a reload would bring the entry back.
  if (ctx.store.get(id)) {
    showToast(ctx.doc, '這個瀏覽器無法更新本機紀錄');
    return;
  }
  ctx.settling = true;
  ctx.win.setTimeout(function () {
    ctx.settling = false;
  }, mineSettleMs);
  var at = Array.prototype.indexOf.call(ctx.list.children, item);
  ctx.list.removeChild(item);
  mineArrange(ctx);
  showToast(ctx.doc, '已從我的提交移除');
  var next = ctx.list.children[at] || ctx.list.children[at - 1];
  (next ? next.querySelector('.mine-remove') : ctx.doc.getElementById('track-input')).focus();
  mineForgetTrack(ctx.win, id);
}

// The IDs of the listed submissions that the text names: an ID, else a video's URL.
function mineLookUp(doc, text) {
  var id = text.toLowerCase();
  var byId = isTrackableId(id);
  var video = byId ? null : videoIdOf(text);
  if (!byId && video === null) return [];
  return Array.prototype.map.call(doc.querySelectorAll('tr[data-id]'), function (row) {
    var listed = row.getAttribute('data-id');
    var named = byId ? listed === id : row.getAttribute('data-video') === video;
    return named && isTrackableId(listed) ? listed : null;
  }).filter(Boolean);
}

function mineSay(ctx, message, tone) {
  var line = ctx.doc.getElementById('track-msg');
  line.className = 'hint is-' + tone;
  // Emptied first, so that the same sentence twice is read out twice.
  line.textContent = '';
  line.textContent = message;
}

// Whether the list has the video as an archived VOD that no submission stands for: such a row has no ID.
function mineArchived(doc, video) {
  return Array.prototype.some.call(doc.querySelectorAll('tr[data-video]:not([data-id])'), function (row) {
    return row.getAttribute('data-video') === video;
  });
}

// Nothing listed is named by the text. Where the server filtered the table that would list it, the page
// has only some of its rows, so the filter may be why.
function mineMiss(ctx, text) {
  var id = text.toLowerCase();
  var video = isTrackableId(id) ? null : videoIdOf(text);
  if (video !== null && mineArchived(ctx.doc, video)) {
    mineSay(ctx, '這部影片已收錄，沒有可追蹤的提交。', 'bad');
    return;
  }
  var kind = isTrackableId(id) ? trackKindOf(id) : video !== null ? 'vod' : null;
  if (kind === null || !mineFiltered(ctx.doc, kind)) {
    mineSay(ctx, '列表裡找不到這筆提交。剛送出的提交，約一分鐘後才會出現在列表。', 'bad');
    return;
  }
  mineSay(ctx, '目前的篩選條件可能隱藏了這筆提交。', 'bad');
  ctx.doc.getElementById('track-msg').appendChild(mineAllLink(ctx.doc, '/status'));
}

// Why an entry is not stored. refused: the store turned one down, as it does when it is full of own
// entries or the browser refuses the write. One it took and then dropped for a later one met the cap.
function mineSayNotStored(ctx, refused) {
  var full = !refused || ctx.store.fullOfOwn();
  mineSay(ctx, full ? '我的提交已滿 30 筆，先移除不需要的再加入。' : '這個瀏覽器無法在本機記下這筆提交。', 'bad');
}

function mineAdd(ctx, input) {
  var text = input.value.trim();
  if (!text) {
    mineSay(ctx, '請輸入提交編號或影片網址', 'bad');
    return;
  }
  // A stored ID is known whether or not the page lists it.
  var typed = text.toLowerCase();
  var ids = ctx.store.get(typed) ? [typed] : mineLookUp(ctx.doc, text);
  if (ids.length === 0) {
    mineMiss(ctx, text);
    return;
  }
  var fresh = ids.filter(function (id) {
    return !ctx.store.get(id);
  });
  if (fresh.length === 0) {
    // Drawn again first: another tab may have stored them since the card was drawn.
    mineRender(ctx);
    mineSay(ctx, '這筆已經在我的提交裡', 'ok');
    mineHighlight(ctx, ids);
    return;
  }
  var refused = false;
  // Each goes first, so they are added from the last: the list's newest leads.
  fresh.slice().reverse().forEach(function (id) {
    if (!ctx.store.add({ id: id, kind: trackKindOf(id), source: 'lookup' })) refused = true;
  });
  mineRender(ctx);
  var stored = fresh.every(function (id) {
    return ctx.store.get(id);
  });
  // Otherwise the field keeps what was typed, so that the rest can be added once there is room.
  if (!stored) {
    mineSayNotStored(ctx, refused);
    return;
  }
  input.value = '';
  mineSay(ctx, '已加入我的提交', 'ok');
}

function initMine(win, doc, store, now) {
  if (!store.usable) return;
  // Ages are counted up to now, the load: the rows the entries are read from are that old.
  var ctx = { win: win, doc: doc, store: store, loadedAt: now(), list: doc.getElementById('mine-list'), open: false, flashTimer: 0, settling: false };
  var tracked = domAddressId(win, 'track');
  var unstored = false;
  if (isTrackableId(tracked) && !store.get(tracked)) unstored = !store.add({ id: tracked, kind: trackKindOf(tracked), source: 'track' });
  mineRender(ctx);
  doc.getElementById('mine-all').addEventListener('click', function () {
    var next = ctx.list.children[mineFirst];
    mineShowAll(ctx);
    // To the entry itself and not to its 移除, which a second press would set off.
    next.setAttribute('tabindex', '-1');
    next.focus({ preventScroll: true });
  });
  var input = doc.getElementById('track-input');
  doc.getElementById('track-form').addEventListener('submit', function (event) {
    event.preventDefault();
    mineAdd(ctx, input);
  });
  var card = doc.getElementById('mine');
  // A held key presses once. 移除 hands focus to the next entry's 移除, which the repeats of Enter would
  // press in turn; a space presses only when it is released.
  ignoreHeldEnter(card);
  // Back from the back/forward cache the page is as it was left, while the store may have moved on.
  win.addEventListener('pageshow', function (event) {
    if (event.persisted) mineRender(ctx);
  });
  card.hidden = false;
  if (unstored) {
    mineSayNotStored(ctx, true);
    input.value = tracked;
    var line = doc.getElementById('track-msg');
    if (typeof line.scrollIntoView === 'function') line.scrollIntoView({ block: 'nearest' });
  } else if (isTrackableId(tracked)) {
    mineHighlight(ctx, [tracked]);
  }
}
`;
