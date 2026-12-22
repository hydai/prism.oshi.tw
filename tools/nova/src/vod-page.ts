/**
 * Nova's `/vod` page, 提交歌回: a contributor names a VTuber and a YouTube stream and pastes the songs with
 * their times, or loads the list of an archived stream and corrects it. The server renders an empty form; the
 * page's script says what Nova and YouTube know of the video once its URL is in, checks every song as the list
 * is typed, keeps the unsent form as a draft, and shows the receipt in its place once it is sent.
 * `?resend=<id>` starts from what this browser sent as `<id>`.
 * All stored text is data (AGENTS.md): it goes into the markup escaped, and the script writes it as text.
 */
import { DRAFTS_JS } from '../../shared/web/client/drafts';
import { escapeHtml } from '../../shared/web/html';
import { studioShell } from '../../shared/web/studio-shell';
import { svgIcon } from '../../shared/web/theme';
import { PRISM_URL, type ToolOrigins } from '../../shared/web/tool-nav';
import { DOM_JS } from './client/dom';
import { IMAGE_FALLBACK_JS } from './client/image-fallback';
import { PICKER_JS } from './client/picker';
import { PRECHECK_JS } from './client/precheck';
import { RECEIPT_JS } from './client/receipt';
import { SONG_CHECKS_JS } from './client/song-checks';
import { SONG_PARSE_JS } from './client/song-parse';
import { STEPS_JS } from './client/steps';
import { TRACKING_JS } from './client/tracking';
import { VIDEO_URL_JS } from './client/video-url';
import { FORM_PARTS_CSS, precheckHtml, turnstileHtml } from './form-parts';
import { PICKER_CSS, renderPicker } from './picker-markup';
import type { PickerStreamer } from './types';
import { VOD_FIELD_LIMITS } from './validate';

/** What the form says at first. The script takes the words from here too, whenever they hold again. */
const COPY = {
  submit: '提交 VOD',
  noSongs: '貼上時間戳後，解析出的歌曲會顯示在這裡',
  vtuber: '選擇 VTuber',
  url: '貼上影片連結',
  songs: '貼上時間戳',
  warnings: '貼上後自動檢查',
} as const;

/** What an archived VOD reads as, beside its URL and beside the button that loads its list. */
const ARCHIVED = '此 VOD 已收錄。若發現錯誤，可以送出修正';

/**
 * What the shell's stylesheet (tools/shared/web/studio-css.ts) has no class for: the video card's grid and
 * strip, and the songs table's columns and rows. A row that needs a look is tinted by a tone class, as a Note
 * is. On a phone the shell stacks the table (`.table-stack`), and each row is a grid here: the number, the
 * title over the artist, the start over the end, and what the check says under them.
 */
const PAGE_CSS = `
.video-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; gap: 16px; }
/* The two stack where a column would be too narrow for the placeholder of 備註. */
.date-note { display: grid; grid-template-columns: repeat(auto-fit, minmax(172px, 1fr)); gap: 12px; }
#video-url { min-height: 52px; font-size: 12.5px; }
#url-state { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
#video-strip {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px;
  border: 1px solid var(--line-soft);
  border-radius: 14px;
  background: var(--field);
}
.strip-picture { width: 128px; height: 72px; flex-shrink: 0; border-radius: 10px; object-fit: cover; }
span.strip-picture { display: grid; place-items: center; background: var(--tone-neutral-bg); color: var(--tone-neutral-fg); }
.strip-text { min-width: 0; overflow-wrap: anywhere; }
.strip-label { color: var(--fg-subtle); font-size: 11px; font-weight: 700; letter-spacing: 0.1em; }
#strip-title { margin-top: 2px; font-weight: 700; }
#strip-date { margin-top: 2px; color: var(--fg-subtle); font-size: 12.5px; }

.songs-help { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 16px; }
.songs-help > .hint { flex: 1 1 320px; min-width: 0; }
.text-link { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; font-weight: 650; text-decoration: none; }
.text-link:hover { text-decoration: underline; }
#songs-textarea { font-size: 12.5px; line-height: 1.6; }
#refusal-text { overflow-wrap: anywhere; }
/* A question in a Note takes a line of its own, under the text and the button it hangs on; the draft's Note keeps that button in a box, which must not grow with it. */
.note > .confirm-pop { flex-basis: 100%; }
.note .confirm-pop { margin-top: 0; }
.note-actions { display: contents; }
.note-actions > .btn { margin-left: auto; }
#songs-summary { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }

#songs-box { overflow: hidden; border: 1px solid var(--line-soft); border-radius: 14px; background: var(--field); }
#songs-table { table-layout: fixed; font-size: 13px; }
#songs-table td { overflow-wrap: anywhere; }
.col-number { width: 46px; }
.col-time { width: 74px; }
.col-checks { width: 124px; }
.song-number { color: var(--fg-subtle); }
.song-name { font-weight: 600; }
.song-artist { color: var(--fg-muted); }
#songs-tbody > :where(.tone-warn, .tone-danger) { background: var(--tone-bg); }
#songs-tbody > :where(.tone-warn, .tone-danger) > .song-number { color: var(--tone-fg); font-weight: 600; }
/* The edge shows a pill on a row tinted in its own colour; the radius suits one that takes several lines. */
.song-checks > .pill { margin: 1px 4px 1px 0; border-radius: 12px; box-shadow: inset 0 0 0 1px var(--tone-line); white-space: normal; }
/* Only the script focuses this cell, to show which song holds the form back. The box around the table would cut off a ring outside it; a stacked row has the room. */
.song-checks:focus { outline: 2px solid var(--tone-danger-fg); outline-offset: -3px; box-shadow: none; }

/* Scrolled into view along with the widget over it and the button under it, which it is about. */
#send-note { scroll-margin-block: 90px 66px; }
#send-text { overflow-wrap: anywhere; }
.submit-hint { font-size: 12px; text-align: center; }
.aside .aurora-card { gap: 4px; padding-block: 18px 10px; }
.aurora-card > p { color: var(--fg-muted); font-size: 12.5px; }
#mobile-summary { font-size: 12.5px; font-weight: 700; }

@media (min-width: 640px) {
  #songs-table th, #songs-table td { padding: 10px 8px; }
  #songs-table th:first-child, #songs-table td:first-child { padding-left: 14px; }
}
@media (max-width: 639px) {
  .video-grid { grid-template-columns: minmax(0, 1fr); gap: 12px; }
  .strip-picture { width: 96px; height: 54px; }
  #songs-tbody > tr {
    display: grid;
    grid-template-columns: 22px minmax(0, 1fr) auto;
    grid-template-rows: auto 1fr;
    grid-template-areas: 'number name start' 'number name end' 'number artist end' '. checks checks';
    column-gap: 10px;
    padding: 10px 12px;
  }
  .song-number { grid-area: number; }
  .song-name { grid-area: name; }
  .song-artist { grid-area: artist; font-size: 12px; }
  .song-start { grid-area: start; }
  .song-end { grid-area: end; }
  .song-start, .song-end { font-size: 12px; text-align: right; }
  .song-checks { grid-area: checks; }
  .song-checks:not(:empty) { margin-top: 6px; }
  .song-checks:focus { outline-offset: 3px; }
}
/* Forced colors drop the tint, so there a refused row is outlined. */
@media (forced-colors: active) {
  #songs-tbody > tr.is-refused { outline: 2px solid; outline-offset: -2px; }
}
`;

/**
 * The page's own script, run after the shell's and the client modules. It sits in a function of its own, so
 * none of its names can shadow one of theirs. What a visitor or the server wrote reaches the page only through
 * `textContent` and `setAttribute`: nothing here builds markup.
 */
const VOD_SCRIPT = String.raw`
(function () {
  var store = createTrackingStore(shellStorage, Date.now);
  var copy = ${JSON.stringify(COPY)};
  var archivedSentence = ${JSON.stringify(ARCHIVED)};
  var unreadableUrl = '無效的 YouTube 影片網址';
  var sendingText = '提交中…';

  var form = document.getElementById('vod-form');
  var videoCard = document.getElementById('video-card');
  var pickerButton = document.getElementById('picker-button');
  var urlInput = document.getElementById('video-url');
  var titleInput = document.getElementById('stream-title');
  var dateInput = document.getElementById('stream-date');
  var noteInput = document.getElementById('submitter-note');
  var songsInput = document.getElementById('songs-textarea');
  var urlState = document.getElementById('url-state');
  var urlPill = document.getElementById('url-pill');
  var urlSentence = document.getElementById('url-sentence');
  var strip = document.getElementById('video-strip');
  var stripImage = document.getElementById('strip-image');
  var correctionTag = document.getElementById('correction-tag');
  var archivedNote = document.getElementById('archived-note');
  var loadBtn = document.getElementById('load-current-btn');
  var refusalNote = document.getElementById('refusal-note');
  var refusalText = document.getElementById('refusal-text');
  var reloadBtn = document.getElementById('reload-current-btn');
  var sendNote = document.getElementById('send-note');
  var sendText = document.getElementById('send-text');
  var songsSummary = document.getElementById('songs-summary');
  var songsBox = document.getElementById('songs-box');
  var songsBody = document.getElementById('songs-tbody');
  var mobileSummary = document.getElementById('mobile-summary');
  var submitButtons = form.querySelectorAll('button[type="submit"]');
  var submitLabels = form.querySelectorAll('.submit-label');

  // What /vod/api/check says of a VTuber's video: { slug, videoId, archived, pill, tone, sentence }, or null.
  var checked = null;
  // What YouTube says of a video: { videoId, title, date, thumbnail }, or null.
  var video = null;
  // The revision /vod/api/current gave with the list 載入目前歌單 put in the textarea, kept with the VTuber and
  // the video it was loaded for ({ slug, videoId, revision }), or null. The video is the id Nova reads from the
  // URL, not the URL's text: the same video written another way (without its &t=, as youtu.be/…, without its
  // ?si=) is still that list. A submission sends it back as base_revision while the VTuber and the video still
  // match, so Nova can refuse the correction (list_changed) if that list changed since.
  var loaded = null;
  // The stored submission that this form answers (?resend=): its id, or null.
  var resendOf = null;
  // The VTuber and the video that the Note speaks of, or null while it is hidden.
  var noteOf = null;
  // The songs of the textarea as the table shows them: what the parser reads, the checks and the table rows.
  var songs = [];
  var checks = [];
  var songRows = [];
  var summaryTimer = null;
  var loading = false;
  var sending = false;
  var draft = null;

  var pressOver = domPressGuard(document);
  var picker = initPicker(document.getElementById('streamer-picker'), function () {
    clearFieldError(pickerButton);
    showTarget();
    lookUp();
  });

  // --- The VTuber and the video that the fields name ---

  function target() {
    var url = urlInput.value.trim();
    return { slug: picker.value(), url: url, videoId: videoIdOf(url) };
  }

  // Whether the form is still there and names what it named when something was asked. An answer that comes
  // later than that is dropped, whatever it says.
  function isStill(asked) {
    var now = target();
    return form.isConnected && now.slug === asked.slug && now.url === asked.url;
  }

  // Whether something kept for a VTuber's video is about the one the fields name now.
  function isOf(kept, now) {
    return kept !== null && kept.slug === now.slug && kept.videoId === now.videoId;
  }

  // The one condition for a correction: the 修正 tag, 送出修正 on the buttons, and base_revision.
  function isCorrection() {
    return isOf(loaded, target());
  }

  // Shows what is known of the VTuber and the video in the fields, and nothing about any other.
  function showTarget() {
    var now = target();
    var known = isOf(checked, now) ? checked : null;
    if (known) {
      urlPill.className = 'pill tone-' + known.tone;
      urlPill.textContent = known.pill;
      urlSentence.textContent = known.sentence;
    }
    urlState.hidden = !known;
    if (known && known.archived) archivedNote.hidden = false;
    else putAway(archivedNote);
    strip.hidden = !video || video.videoId !== now.videoId || !(video.title || video.thumbnail);
    correctionTag.hidden = !isCorrection();
    showLabels();
    setCheck(document, 'vtuber', now.slug ? 'ok' : 'todo', now.slug ? '已選擇 ' + nameOf(now.slug) : copy.vtuber);
    if (known) {
      setCheck(document, 'url', known.tone === 'warn' || known.tone === 'danger' ? 'warn' : 'ok', '影片連結：' + known.pill);
    } else {
      setCheck(document, 'url', now.videoId ? 'ok' : 'todo', now.videoId ? '已貼上影片連結' : copy.url);
    }
    if (noteOf && !isOf(noteOf, now)) hideNote();
  }

  function nameOf(slug) {
    return document.getElementById('picker-opt-' + slug).getAttribute('data-name');
  }

  // --- What Nova and YouTube know of the video ---

  // A lookup is a courtesy: whatever goes wrong with one, the form does without its answer.
  async function ask(path) {
    try {
      var res = await fetch(path);
      return res.ok ? await res.json() : null;
    } catch (e) {
      return null;
    }
  }

  function queryOf(asked) {
    return '?streamer_slug=' + encodeURIComponent(asked.slug) + '&url=' + encodeURIComponent(asked.url);
  }

  function lookUp() {
    var asked = target();
    if (!asked.videoId) return;
    if (asked.slug) lookUpCheck(asked);
    if (!video || video.videoId !== asked.videoId) lookUpVideo(asked);
  }

  // The pill, its tone and the sentence for an answer of the check.
  function stateOf(data) {
    if (data.archived) return ['已收錄 · 可送出修正', 'info', archivedSentence];
    // The check answers alike whether the stream is in the pipeline, rejected, excluded or deleted, so this
    // reads true for each, and Nova takes a new submission in each.
    if (data.hasApproved) return ['已通過 · 尚未收錄', 'ok', '此 VOD 已通過審核，尚未收錄。若發現錯誤，可以重新提交'];
    if (data.pendingCount > 0) {
      return ['審核中 · ' + data.pendingCount + ' 筆', 'warn', '此 VOD 已有 ' + data.pendingCount + ' 筆提交（審核中），你仍可提交新版本'];
    }
    if (data.rejectedCount > 0) return ['先前未通過 · 可重新提交', 'danger', '此 VOD 先前的提交未通過，歡迎重新提交修正版本'];
    return ['可提交', 'ok', '此 VOD 尚未被提交'];
  }

  async function lookUpCheck(asked) {
    var data = await ask('/vod/api/check' + queryOf(asked));
    await pressOver();
    if (!data || !isStill(asked)) return;
    var state = stateOf(data);
    // Leaving the field again asks again, but the same answer is not read out twice.
    var isNews = !isOf(checked, asked) || checked.sentence !== state[2];
    checked = { slug: asked.slug, videoId: asked.videoId, archived: !!data.archived, pill: state[0], tone: state[1], sentence: state[2] };
    showTarget();
    if (isNews) announce(document, checked.sentence);
  }

  async function lookUpVideo(asked) {
    var info = await ask('/vod/api/video-info?url=' + encodeURIComponent(asked.url));
    await pressOver();
    if (!info || !isStill(asked)) return;
    video = { videoId: asked.videoId, title: info.title || '', date: info.date || '', thumbnail: info.thumbnail || '' };
    // No event tells the draft of these two, and none has to: they come from YouTube again when it is restored.
    if (!titleInput.value) titleInput.value = video.title;
    if (!dateInput.value) dateInput.value = video.date;
    // The thumbnail only from YouTube's image hosts; without one the tile beside it shows.
    var hasPicture = /^https:\/\/(i\.ytimg\.com|img\.youtube\.com)\//.test(video.thumbnail);
    if (hasPicture) stripImage.src = video.thumbnail;
    stripImage.hidden = !hasPicture;
    stripImage.nextElementSibling.hidden = hasPicture;
    document.getElementById('strip-title').textContent = video.title;
    document.getElementById('strip-date').textContent = video.date;
    showTarget();
  }

  urlInput.addEventListener('input', showTarget);

  urlInput.addEventListener('blur', async function () {
    var asked = target();
    if (asked.videoId || !asked.url) {
      lookUp();
      return;
    }
    // Nova would answer that nobody has submitted such a VOD yet, so it is not asked.
    await pressOver();
    if (!isStill(asked)) return;
    // Focus has moved on by now, so the error is said too, and politely: what has focus is named first. Leaving the
    // field again with the error still there is no news.
    var isNews = urlInput.getAttribute('aria-invalid') !== 'true';
    showFieldError(urlInput, unreadableUrl);
    if (isNews) announce(document, unreadableUrl);
  });

  // --- The two Notes: one over the list, one between the widget and the button. At most one of them shows ---

  // Over the list: a refusal about the VTuber, the video or the list, or what came of a load.
  function showNote(tone, message, kind, offersReload) {
    putAway(sendNote);
    reloadBtn.hidden = !offersReload;
    putUp(refusalNote, refusalText, tone, message, kind);
  }

  // By the button: whatever else kept the form from being sent. A long list is screens away from there on a phone.
  function showSendNote(message) {
    putAway(refusalNote);
    putUp(sendNote, sendText, 'danger', message, 'alert');
  }

  function putUp(note, text, tone, message, kind) {
    noteOf = target();
    note.className = 'note tone-' + tone;
    text.textContent = message;
    note.hidden = false;
    announce(document, message, kind);
    note.scrollIntoView({ block: 'nearest' });
  }

  function hideNote() {
    noteOf = null;
    putAway(refusalNote);
    putAway(sendNote);
  }

  // Hides a Note. A question still open in it counts as declined, or it would come back with the next Note. It
  // is declined once it is out of sight, where the button that asked it cannot take focus back.
  function putAway(note) {
    note.hidden = true;
    declineIn(note);
  }

  // Answers the question that is open in this part of the page, if there is one, with 取消.
  function declineIn(part) {
    var decline = part.querySelector('.confirm-pop > .btn-ghost');
    if (decline) decline.click();
  }

  // --- The songs ---

  function songCell(name, text) {
    var cell = domEl(document, 'td', name, text);
    cell.setAttribute('role', 'cell');
    return cell;
  }

  function songRow(song, check, index) {
    var tone = isSubmitBlocked([check]) ? 'tone-danger' : check.issues.length > 0 ? 'tone-warn' : '';
    var row = domEl(document, 'tr', tone);
    row.setAttribute('role', 'row');
    row.appendChild(songCell('song-number mono', String(index + 1)));
    row.appendChild(songCell('song-name', song.songName || '—'));
    row.appendChild(songCell('song-artist', song.artist || '—'));
    row.appendChild(songCell('song-start mono', song.startTimestamp));
    row.appendChild(songCell('song-end mono', song.endTimestamp || '—'));
    var cell = songCell('song-checks', '');
    check.issues.forEach(function (issue) {
      cell.appendChild(domEl(document, 'span', 'pill tone-' + issue.tone, issue.text));
    });
    row.appendChild(cell);
    return row;
  }

  // Reads the textarea and shows its songs, afresh each time: a refused row's mark goes with the row.
  function showSongs() {
    clearTimeout(summaryTimer);
    songs = parseTextToSongs(sortSongLines(songsInput.value));
    checks = checkSongRows(songs.map(function (song) {
      return { name: song.songName, artist: song.artist, startSeconds: song.startSeconds, endSeconds: song.endSeconds };
    }));
    songsBody.textContent = '';
    songRows = songs.map(function (song, index) {
      return songsBody.appendChild(songRow(song, checks[index], index));
    });
    songsBox.hidden = songs.length === 0;

    var count = checkSummary(checks);
    songsSummary.textContent = '';
    if (songs.length === 0) {
      songsSummary.appendChild(domEl(document, 'p', 'hint', copy.noSongs));
    } else {
      summaryPills(count).forEach(function (pill) {
        songsSummary.appendChild(domEl(document, 'span', 'pill' + pill[0], pill[1]));
      });
      songsSummary.appendChild(domEl(document, 'span', 'hint', '確認歌名、原唱與時間無誤後再提交'));
    }
    // The bar stands in for the summary on a phone, so it names what holds the form back.
    mobileSummary.textContent = count.parsed + ' 首 · ' + (count.errors > 0 ? count.errors + ' 個錯誤' : count.warnings + ' 個提醒');

    setCheck(document, 'songs', count.parsed > 0 ? 'ok' : 'todo', count.parsed > 0 ? '已解析 ' + count.parsed + ' 首' : copy.songs);
    if (count.errors > 0) setCheck(document, 'warnings', 'error', count.errors + ' 個錯誤需要修正');
    else if (count.warnings > 0) setCheck(document, 'warnings', 'warn', count.warnings + ' 個提醒');
    else setCheck(document, 'warnings', songs.length > 0 ? 'ok' : 'todo', songs.length > 0 ? '沒有提醒' : copy.warnings);
  }

  function summaryPills(count) {
    var pills = [
      [' tone-ok', '已解析 ' + count.parsed + ' 首'],
      [count.warnings > 0 ? ' tone-warn' : '', count.warnings + ' 個提醒']
    ];
    if (count.errors > 0) pills.push([' tone-danger', count.errors + ' 個錯誤']);
    return pills;
  }

  songsInput.addEventListener('input', function () {
    showSongs();
    if (songs.length === 0) return;
    // Read out once the typing pauses, not at every key.
    summaryTimer = setTimeout(function () {
      announce(document, summaryPills(checkSummary(checks)).map(function (pill) {
        return pill[1];
      }).join('，'));
    }, 1000);
  });

  // --- 載入目前歌單: the archived VOD's public list, put into the textarea to be corrected ---

  function confirmReplace(button) {
    return confirmInPage(button, { message: '要用目前歌單取代欄位裡的內容嗎？', confirmLabel: '取代', cancelLabel: '取消' });
  }

  function setLoading(next) {
    loading = next;
    setBusy([loadBtn, reloadBtn], next);
  }

  async function loadCurrent(button) {
    if (loading) return;
    if (songsInput.value.trim() && !(await confirmReplace(button))) return;
    // The fields are read after the question, so the answer always matches what they say now.
    var asked = target();
    var replaced = songsInput.value;
    setLoading(true);
    var data = await ask('/vod/api/current' + queryOf(asked));
    await pressOver();
    setLoading(false);
    if (!isStill(asked)) return;
    var hasList = !!data && data.archived && !!data.text;
    // What was typed while the list was on its way is not lost unasked either.
    if (hasList && songsInput.value !== replaced && songsInput.value.trim()) {
      if (!(await confirmReplace(button)) || !isStill(asked)) return;
    }

    var hadFocus = document.activeElement === button;
    if (hasList) {
      takeList(asked, data);
    } else if (data) {
      forgetList(data);
      showNote('neutral', '這支影片還沒有收錄的歌單', 'polite', false);
    } else {
      // The Note keeps the button that was pressed in it, for another try.
      showNote('neutral', '無法載入目前歌單，請稍後再試', 'polite', button === reloadBtn);
    }
    // Focus is not lost with a button that is hidden now.
    if (hadFocus && button.closest('[hidden]')) songsInput.focus();
  }

  // The list's revision is kept once the list is in the textarea, in place of the one kept before. A declined
  // question and a failed or stale load keep what was there.
  function takeList(asked, data) {
    songsInput.value = data.text;
    loaded = typeof data.revision === 'string' ? { slug: asked.slug, videoId: asked.videoId, revision: data.revision } : null;
    hideNote();
    // A value set by script fires no event: the table and the draft hear of it as they do of typing.
    songsInput.dispatchEvent(new Event('input', { bubbles: true }));
    showTarget();
  }

  // There is no list to correct: the revision of this VTuber and video is forgotten. One kept for another pair
  // stays, since it still describes the list in the textarea, and the fields may come back to the pair it was
  // loaded for (a mistyped URL, put right).
  function forgetList(data) {
    if (isCorrection()) loaded = null;
    // Nor is the VOD archived any more, whatever the check said before.
    if (!data.archived) checked = null;
    // No event tells the draft of the revision that is gone.
    if (draft.hasDraft()) draft.saveNow();
    showTarget();
  }

  [loadBtn, reloadBtn].forEach(function (button) {
    button.addEventListener('click', function () {
      loadCurrent(button);
    });
  });

  // --- Sending ---

  function showLabels() {
    var label = sending ? sendingText : isCorrection() ? '送出修正' : copy.submit;
    submitLabels.forEach(function (node) {
      node.textContent = label;
    });
  }

  function setSending(next) {
    sending = next;
    setBusy(submitButtons, next);
    showLabels();
    // Said as the request goes out, and taken back with the answer: the live region keeps what it was given last.
    announce(document, next ? sendingText : '');
  }

  function clearErrors() {
    form.querySelectorAll('[aria-invalid="true"]').forEach(clearFieldError);
  }

  form.addEventListener('input', function (event) {
    if (event.target.getAttribute('aria-invalid') === 'true') clearFieldError(event.target);
  });

  // Marks what is missing, each under its own field, and says whether anything is. The form is novalidate, so
  // the browser marks nothing by itself.
  function markMissing(now) {
    clearErrors();
    if (!now.slug) showFieldError(pickerButton, '請選擇 VTuber');
    if (!now.videoId) showFieldError(urlInput, now.url ? unreadableUrl : '請貼上 YouTube 直播網址');
    if (checkSummary(checks).parsed === 0) showFieldError(songsInput, '請至少提供一首歌曲的時間戳再提交');
    return focusFirstError(form) !== null;
  }

  // Shows the first song that Nova would refuse the list for, and says whether there is one.
  function stopAtBlocked() {
    var blocked = songRows.filter(function (row, index) {
      return isSubmitBlocked([checks[index]]);
    });
    if (blocked.length === 0) return false;
    announce(document, '有 ' + blocked.length + ' 首的結束時間不晚於開始時間', 'alert');
    var cell = blocked[0].querySelector('.song-checks');
    cell.setAttribute('tabindex', '-1');
    cell.focus();
    return true;
  }

  function requestBody(now, token) {
    var body = {
      streamer_slug: now.slug,
      video_url: now.url,
      stream_title: titleInput.value.trim(),
      stream_date: dateInput.value,
      submitter_note: noteInput.value.trim(),
      songs: songs.map(function (song) {
        // Format as H:MM:SS for backend parseTimestamp()
        return {
          song_title: song.songName,
          original_artist: song.artist,
          start_timestamp: secondsToHMS(song.startSeconds),
          end_timestamp: song.endSeconds !== null ? secondsToHMS(song.endSeconds) : null
        };
      }),
      turnstile_token: token
    };
    if (video && video.videoId === now.videoId && video.thumbnail) body.thumbnail_url = video.thumbnail;
    // For another VTuber or video than the list was loaded for, its revision is not sent, but it is kept: the
    // fields may come back to the ones it was loaded for.
    if (isCorrection()) body.base_revision = loaded.revision;
    return body;
  }

  ignoreHeldEnter(form);

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (sending) return;
    hideNote();
    showSongs();
    var now = target();
    if (markMissing(now) || stopAtBlocked()) return;
    var tokenField = form.querySelector('[name="cf-turnstile-response"]');
    var token = tokenField ? tokenField.value : '';
    if (!token) {
      showSendNote('請完成人機驗證');
      return;
    }

    // Everything that the answer is read with is taken now: the fields may change while the request is out.
    var body = requestBody(now, token);
    var sent = {
      target: now,
      body: body,
      text: songsInput.value,
      rows: songRows,
      name: nameOf(now.slug),
      label: body.stream_title || (video && video.videoId === now.videoId ? video.title : ''),
      songCount: checkSummary(checks).parsed,
      warnings: receiptWarnings(checks),
      resendOf: resendOf
    };

    setSending(true);
    var res = null;
    var data = null;
    try {
      res = await fetch('/vod/api/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      // The server verifies this Turnstile token before anything that can refuse the list, and a token works once:
      // without a fresh one, the corrected list the contributor submits next would be refused. Reset before the
      // body is read, so a refusal whose body does not parse gets one too.
      if (!res.ok) resetTurnstile(window, document);
      data = await res.json();
    } catch (e) {
      // With no answer that can be read, the server may have used the token all the same.
      if (!res || res.ok) resetTurnstile(window, document);
    }
    await pressOver();
    setSending(false);
    if (res && !res.ok) showRefusal(res, data || {}, sent);
    else if (data) showReceipt(data, sent);
    else showSendNote('網路錯誤，請檢查連線後再試');
  });

  function showRefusal(res, data, sent) {
    if (res.status === 409 && data.error === 'list_changed') {
      // The list changed after it was loaded. The revision stays: dropping it would let the same list through,
      // compared against the changed list, which is what this refusal prevents. The Note brings a button of its
      // own, even where a check that answered "not archived" hides the other one: a press that finds no list for
      // these fields then forgets the revision, and the next submit goes without it. The button loads the list of
      // what the fields name, so it is not offered once they name something else than was sent.
      var changed = '目前歌單在你載入之後更新過了。請重新載入（會取代欄位裡的內容），再修正一次。';
      showNote('warn', changed, 'alert', isOf(sent.target, target()));
      return;
    }
    if (res.status === 422 && data.error === 'no_changes') {
      showNote('info', '與目前歌單相同，沒有需要修正的地方', 'alert', false);
      return;
    }
    var message = data.error || '提交失敗，請稍後再試';
    // Turnstile's refusal, a limit, or trouble of Nova's own: nothing in the list would change it.
    if (res.status === 403 || res.status === 429 || res.status >= 500) {
      showSendNote(message);
      return;
    }
    showNote('danger', message, 'alert', false);
    // The rows are drawn again at every input, so one that was edited while the request was out is no longer
    // in the table, and its mark shows nowhere.
    var row = rowFromRefusal(message, sent.rows);
    if (!row) return;
    row.className = 'tone-danger is-refused';
    row.querySelector('.song-checks').appendChild(domEl(document, 'span', 'pill tone-danger', message));
  }

  function showReceipt(data, sent) {
    var id = String(data.id);
    var correction = data.kind === 'correction';
    var stored = store.add({
      id: id,
      kind: 'vod',
      correction: correction,
      addedAt: Date.now(),
      source: 'own',
      vtuber: { slug: sent.body.streamer_slug, name: sent.name },
      label: sent.label,
      songCount: sent.songCount,
      videoId: sent.target.videoId,
      resend: {
        streamer_slug: sent.body.streamer_slug,
        video_url: sent.body.video_url,
        stream_title: sent.body.stream_title,
        stream_date: sent.body.stream_date,
        submitter_note: sent.body.submitter_note,
        songs: sent.text
      },
      resentAs: null
    });
    if (sent.resendOf) store.markResent(sent.resendOf, id);
    var receipt = buildReceipt(document, {
      id: id,
      kind: 'vod',
      variant: correction ? 'correction' : sent.resendOf ? 'resubmitted' : 'new',
      lead: correction
        ? '謝謝你幫忙修正！審核通過後，Prism 上這場歌回的歌單會跟著更新。'
        : '謝謝你幫' + sent.name + ' 整理歌單！審核通過後，這場歌回會收錄到 ' + sent.name + ' 的 Prism 歌單。',
      summary: [
        ['VTuber', sent.name],
        ['直播', sent.label],
        ['直播日期', sent.body.stream_date],
        [correction ? '修正後歌曲' : '歌曲', sent.songCount + ' 首']
      ],
      warnings: sent.warnings,
      stored: stored,
      againLabel: '再提交一場',
      againHref: '/vod',
      prismHref: ${JSON.stringify(PRISM_URL)}
    });
    // The widget goes with the form; taken down first, it does not go on refreshing a token nobody will use.
    try {
      if (window.turnstile) window.turnstile.remove(form.querySelector('.cf-turnstile'));
    } catch (e) {
      // The VOD is sent: whatever Cloudflare's script does here, its id still has to reach the page.
    }
    // What was typed while the request was out is not summed up over the receipt.
    clearTimeout(summaryTimer);
    form.replaceWith(receipt);
    receipt.querySelector('h2').focus();
    // A reload must not fill the form with what was just sent again.
    domForgetAddressId(window, 'resend');
    // Only now that the receipt with the id is in place: until then the draft is all the visitor has to go by.
    draft.deleteDraft();
  }

  // --- The draft, and ?resend= ---

  // Brings the page in line with fields that were filled or emptied without an event.
  function resync() {
    clearErrors();
    hideNote();
    picker.setValue(picker.value());
    checked = null;
    video = null;
    showSongs();
    showTarget();
    lookUp();
  }

  // The extra comes out of storage, where anything may have been written, so each part is taken only when it has
  // the right shape.
  function takeExtra(extra) {
    var kept = extra || {};
    var list = kept.revision || {};
    var isList = typeof list.slug === 'string' && typeof list.videoId === 'string' && typeof list.revision === 'string';
    loaded = isList ? { slug: list.slug, videoId: list.videoId, revision: list.revision } : null;
    if (extra === null) {
      // 清除草稿 ends the answer to the address's entry as well, and the question whether to begin one: a reload must
      // not start either again.
      declineIn(videoCard);
      if (resendOf && resendOf === domAddressId(window, 'resend')) domForgetAddressId(window, 'resend');
    }
    resendOf = isTrackableId(kept.resendOf) && trackKindOf(kept.resendOf) === 'vod' ? kept.resendOf : null;
  }

  // What a stored submission can fill in, by field name: all that was typed, or the VTuber and the video of one
  // that was not sent from here. null for none.
  function refillOf(entry) {
    if (!entry || entry.kind !== 'vod') return null;
    if (entry.resend) return entry.resend;
    if (!entry.vtuber || !entry.videoId) return null;
    return { streamer_slug: entry.vtuber.slug, video_url: 'https://www.youtube.com/watch?v=' + entry.videoId };
  }

  // This answers the link that was followed, not a press: it heads the first card, where the page opens, so nothing
  // scrolls to it. It is about no field, so it stays, and nothing moves up under one that is being typed in.
  function sayNothingToFill() {
    var message = '這個瀏覽器沒有這筆提交的內容，請重新填寫。';
    var note = domEl(document, 'div', 'note tone-info');
    note.appendChild(domEl(document, 'span', '', message));
    videoCard.insertBefore(note, videoCard.firstChild);
    announce(document, message);
  }

  async function startResend() {
    var id = domAddressId(window, 'resend');
    // A restored draft that already answers this entry is the later version of the same content.
    if (!id || id === resendOf) return;
    var fields = refillOf(store.get(id));
    if (!fields) {
      sayNothingToFill();
      return;
    }
    if (draft.restored) {
      // Beside the draft Note's 清除草稿, so that focus has a place to return to.
      var replace = await confirmInPage(videoCard.querySelector('.note .btn'), {
        message: '要用上次送出的內容取代目前的草稿嗎？',
        confirmLabel: '取代',
        cancelLabel: '取消'
      });
      if (!replace) {
        // The draft stays, with whatever it answers, unless 清除草稿 took it. A reload does not ask again.
        domForgetAddressId(window, 'resend');
        return;
      }
      draft.clear();
    }
    // Filled without an event, so it is no draft until it is edited: the entry still holds what it came from,
    // and a draft nobody typed would bring the question up on the next visit. No list counts as loaded: one that
    // did went with the draft.
    fillDraftFields(form, fields);
    resendOf = id;
    resync();
  }

  initImageFallback(document);
  initTurnstileCheck(window, document);
  draft = initFormDraft({
    win: window,
    doc: document,
    form: form,
    key: 'nova:draft:vod',
    skip: [],
    noteHost: videoCard,
    getExtra: function () {
      return loaded || resendOf ? { revision: loaded, resendOf: resendOf } : null;
    },
    setExtra: takeExtra,
    onRestore: resync
  });
  startResend();
})();
`;

/** The star of a field that says `required` itself. A button cannot, so the picker's label has its star read out. */
const REQUIRED = '<span aria-hidden="true">*</span>';

const SONGS_PLACEHOLDER = '01. 0:00:30 ~ 0:05:30 歌名 / 原唱&#10;02. 0:05:30 ~ 0:10:00 另一首歌 / 歌手';

/** The columns of the songs table; the script's rows (`songRow`) follow their order. */
const SONG_COLUMNS = [
  ['col-number', '#'],
  ['col-name', '歌名'],
  ['col-artist', '原唱'],
  ['col-time', '開始'],
  ['col-time', '結束'],
  ['col-checks', '檢查'],
] as const;

function videoCard(streamers: PickerStreamer[]): string {
  return `<section class="card" id="video-card" aria-labelledby="video-heading">
          <div class="card-head">${svgIcon('film')}<h2 class="card-title" id="video-heading">影片</h2></div>
          <div class="video-grid">
            <div class="field">
              <label id="streamer-label" for="picker-button">VTuber *</label>
              ${renderPicker(streamers)}
            </div>
            <div class="field">
              <label for="video-url">YouTube VOD 網址 ${REQUIRED}</label>
              <input type="url" id="video-url" name="video_url" class="input mono" placeholder="https://www.youtube.com/watch?v=..." maxlength="${VOD_FIELD_LIMITS.video_url}" required />
              <div id="url-state" hidden><span class="pill" id="url-pill"></span><span class="hint" id="url-sentence"></span></div>
            </div>
            <div id="video-strip" hidden>
              <img class="strip-picture" id="strip-image" alt="" data-fallback hidden /><span class="strip-picture">${svgIcon('youtube', 26)}</span>
              <div class="strip-text">
                <p class="strip-label">已從 YouTube 帶入</p>
                <p id="strip-title"></p>
                <p id="strip-date" class="mono"></p>
              </div>
            </div>
            <div class="field">
              <label for="stream-title">直播標題</label>
              <input type="text" id="stream-title" name="stream_title" class="input" placeholder="會自動填入（可修改）" maxlength="${VOD_FIELD_LIMITS.stream_title}" />
            </div>
            <div class="date-note">
              <div class="field">
                <label for="stream-date">直播日期</label>
                <input type="date" id="stream-date" name="stream_date" class="input" />
              </div>
              <div class="field">
                <label for="submitter-note">備註</label>
                <input type="text" id="submitter-note" name="submitter_note" class="input" placeholder="任何補充說明（選填）" maxlength="${VOD_FIELD_LIMITS.submitter_note}" />
              </div>
            </div>
          </div>
        </section>`;
}

/** The songs card. Its Notes carry no role: what they say is announced through the shell's live regions. */
function songsCard(auroraHref: string): string {
  const columns = SONG_COLUMNS.map(([className, label]) => `<th scope="col" role="columnheader" class="${className}">${label}</th>`).join('');
  return `<section class="card" aria-labelledby="songs-heading">
          <div class="card-head">${svgIcon('list')}<h2 class="card-title" id="songs-heading">歌曲時間戳</h2><span class="pill tone-violet" id="correction-tag" hidden>修正</span></div>
          <div class="songs-help">
            <p class="hint" id="songs-hint">貼上 Aurora 匯出的時間戳格式，或手動輸入；每行一首：<code class="mono">序號. 開始 ~ 結束 歌名 / 原唱</code></p>
            <a class="text-link" href="${auroraHref}">用 Aurora 邊看邊標記</a>
          </div>
          <div class="note tone-info" id="archived-note" hidden>
            <span>${ARCHIVED}</span>
            <button type="button" class="btn" id="load-current-btn">載入目前歌單</button>
          </div>
          <div class="note" id="refusal-note" hidden>
            <span id="refusal-text"></span>
            <button type="button" class="btn" id="reload-current-btn" hidden>重新載入目前歌單</button>
          </div>
          <div class="field">
            <label for="songs-textarea">貼上時間戳 ${REQUIRED}</label>
            <textarea id="songs-textarea" name="songs" class="textarea mono" rows="12" placeholder="${SONGS_PLACEHOLDER}" aria-describedby="songs-hint" required></textarea>
          </div>
          <div id="songs-summary"><p class="hint">${COPY.noSongs}</p></div>
          <div id="songs-box" hidden>
            <table class="table table-stack" id="songs-table" role="table" aria-labelledby="songs-heading">
              <thead role="rowgroup"><tr role="row">${columns}</tr></thead>
              <tbody id="songs-tbody" role="rowgroup"></tbody>
            </table>
          </div>
        </section>`;
}

/** The body of the page: the form, laid out as `.layout` (the two cards and the aside) with the phone's bar. */
function formBody(siteKey: string, streamers: PickerStreamer[], origins: ToolOrigins): string {
  const auroraHref = escapeHtml(`${origins.aurora}/`);
  const precheck = precheckHtml([
    ['vtuber', COPY.vtuber],
    ['url', COPY.url],
    ['songs', COPY.songs],
    ['warnings', COPY.warnings],
  ]);
  return `    <form id="vod-form" class="layout" method="post" autocomplete="off" novalidate>
      <div class="main">
        ${videoCard(streamers)}
        ${songsCard(auroraHref)}
      </div>
      <aside class="aside" aria-label="送出">
        <section class="card" aria-labelledby="precheck-heading">
          <h2 class="card-title" id="precheck-heading">送出前檢查</h2>
          ${precheck}
          ${turnstileHtml(siteKey)}
          <div class="note" id="send-note" hidden><span id="send-text"></span></div>
          <button type="submit" id="submit-btn" class="btn btn-primary"><span id="submit-label" class="submit-label">${COPY.submit}</span></button>
          <p class="hint submit-hint">送出後可在『提交狀態』追蹤審核進度</p>
        </section>
        <section class="card aurora-card" aria-labelledby="aurora-heading">
          <h2 class="card-title" id="aurora-heading">還沒有時間戳？</h2>
          <p>用 Aurora 一邊看直播一邊標記開始與結束，完成後直接提交到這裡。</p>
          <a class="text-link" href="${auroraHref}">開啟 Aurora 編輯器${svgIcon('arrowRight', 15)}</a>
        </section>
      </aside>
      <div class="mobile-bar">
        <p id="mobile-summary">0 首 · 0 個提醒</p>
        <button type="submit" class="btn btn-primary" form="vod-form"><span class="submit-label">${COPY.submit}</span></button>
      </div>
    </form>`;
}

export function renderVodPage(siteKey: string, streamers: PickerStreamer[], nonce: string, origins: ToolOrigins): string {
  return studioShell({
    title: 'Prism Nova — VOD 提交',
    page: 'nova-vod',
    origins,
    eyebrow: 'Nova · 投稿',
    heading: '提交歌回',
    description: '提交歌回 VOD，幫助我們建立歌曲時間戳',
    headerAction: `<a href="/status">查看我的提交狀態${svgIcon('arrowRight', 15)}</a>`,
    body: formBody(siteKey, streamers, origins),
    pageCss: `${PAGE_CSS}${PICKER_CSS}${FORM_PARTS_CSS}`,
    script: `${DRAFTS_JS}${DOM_JS}${IMAGE_FALLBACK_JS}${TRACKING_JS}${STEPS_JS}${RECEIPT_JS}${VIDEO_URL_JS}${SONG_PARSE_JS}${SONG_CHECKS_JS}${PICKER_JS}${PRECHECK_JS}${VOD_SCRIPT}`,
    turnstile: true,
    nonce,
  });
}
