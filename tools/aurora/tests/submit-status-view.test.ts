import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Window } from 'happy-dom';
import AuroraAppView from '../src/components/AuroraAppView';

const NO_CHANGES = '與目前歌單相同，沒有需要修正的地方';
const FAILED = '提交失敗，請稍後再試';
// The form's dialog is the last thing the view renders, and this heading names it.
const DIALOG_TITLE = '提交到 Nova</h2>';

const noop = () => {};
const song = { id: 'a', name: 'Song A', artist: 'Artist A', startSeconds: 60, endSeconds: 270 };
const nameless = { id: 'b', name: ' ', artist: '', startSeconds: 300, endSeconds: null };

// The view only reads its controllers while it renders, so plain stubs are enough to look at the markup.
function render(submission: Record<string, unknown>, currentListMessage: string | null = null, videoId: string | null = 'x', openDialog: 'import' | 'export' | null = null, songs = [song, nameless]): string {
  return renderToStaticMarkup(createElement(AuroraAppView, {
    streamer: { options: [{ slug: 'mizuki', display_name: 'Mizuki', avatar_url: '' }], selected: 'mizuki', onChange: noop },
    video: { url: 'https://youtu.be/x', id: videoId, error: '', archived: 'archived', onUrlChange: noop, onLoad: noop, onLeave: noop },
    player: { ref: { current: null }, isPlaying: false, currentTime: 0, duration: 0, onStateChange: noop, onTogglePlay: noop, onSeekBackward: noop, onSeekForward: noop },
    editor: {
      songs,
      selectedIndex: null,
      fillingIndex: null,
      bulkFillStatus: null,
      addSong: noop,
      updateSong: noop,
      deleteSong: noop,
      moveSong: noop,
      importSongs: noop,
      clearSongs: noop,
      seekTo: noop,
      setStart: noop,
      setEnd: noop,
      seekToStart: noop,
      seekToEnd: noop,
      fillDuration: noop,
      fillAllDurations: noop,
      selectSong: noop,
    },
    dialogs: { active: openDialog, open: noop, close: noop },
    submission: {
      status: null,
      receipt: null,
      submitting: false,
      isOpen: false,
      videoTitle: null,
      videoDate: null,
      streamDate: '',
      note: '',
      turnstileToken: '',
      turnstileContainerRef: noop,
      compactWidget: false,
      setStreamDate: noop,
      setNote: noop,
      open: noop,
      close: noop,
      dismissReceipt: noop,
      submit: noop,
      ...submission,
    },
    currentList: { load: noop, loading: false, waits: false, message: currentListMessage },
    confirm: { question: null, ask: noop, answer: noop },
  } as never));
}

// A polite live region that holds nothing yet. A screen reader may not announce one that mounts with its text in it.
// The answer's region takes no room while it is empty; the other is the one of the note on 載入目前歌單.
const EMPTY_ANSWER = '<div role="status" class="w-full empty:sr-only"></div>';
const EMPTY_NOTE = '<div role="status"></div>';

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

const parsed = (markup: string) => {
  const document = new Window().document;
  document.body.innerHTML = markup;
  return document.body as unknown as HTMLElement;
};
/** The head, the body that scrolls and the actions of the dialog. */
const dialogParts = (markup: string) => Array.from(parsed(markup).querySelector('.dialog-box')!.children);
const submitButton = (markup: string) => parsed(markup).querySelector('button[type="submit"]')!;

// While the dialog is open the answer is shown in it, where the contributor is looking, not behind it.
const refused = { type: 'notice', message: NO_CHANGES };
const open = render({ isOpen: true, status: refused });
const titleAt = open.indexOf(DIALOG_TITLE);
assert.notEqual(titleAt, -1, 'the dialog renders while it is open');
assert.equal(count(open, NO_CHANGES), 1, 'the answer shows once, not in the dialog and behind it');
assert.ok(open.indexOf(NO_CHANGES) > titleAt, 'and that one is inside the dialog');
// Nothing to fix is a notice: amber like Nova's warning for it, announced politely rather than as an alert.
assert.match(open, new RegExp(`role="status" class="w-full empty:sr-only"><div class="note tone-warn[^"]*"><span[^>]*>${NO_CHANGES}<`), 'no_changes is an amber notice in a polite region');
assert.ok(!open.includes('note tone-danger') && !open.includes('role="alert"'), 'not an error');
// With the actions it stays in sight, above the buttons; in the body it could be scrolled away.
const [, body, actions] = dialogParts(open);
assert.ok(actions!.textContent!.includes(NO_CHANGES) && !body!.textContent!.includes(NO_CHANGES), 'in the actions, not the body');
assert.ok(actions!.textContent!.indexOf(NO_CHANGES) < actions!.textContent!.indexOf('取消'), 'above the buttons');
// The head's region stays mounted behind the dialog, empty, so an answer that comes once it is closed fills a region
// that is already there.
assert.equal(count(open.slice(0, titleAt), EMPTY_ANSWER), 1, "behind the dialog, the head's region is mounted and empty");
assert.equal(count(open.slice(0, titleAt), EMPTY_NOTE), 1, "and the current-list note's");

// Before any answer, the dialog already holds the empty region the answer will fill.
const waiting = render({ isOpen: true, status: null });
assert.ok(waiting.indexOf(EMPTY_ANSWER, waiting.indexOf(DIALOG_TITLE)) !== -1, 'the dialog mounts its region empty');

// An error is red and an alert, outside the polite region, which stays empty.
const failed = render({ isOpen: true, status: { type: 'error', message: FAILED } });
assert.match(failed, new RegExp(`role="alert" class="note tone-danger[^"]*"><span[^>]*>${FAILED}<`), 'an error is a red alert');
assert.ok(failed.indexOf(EMPTY_ANSWER, failed.indexOf(DIALOG_TITLE)) !== -1, 'and the polite region holds nothing');

// Once it is closed, the answer is under the head, where the button is, inside the region that stayed mounted.
const closed = render({ isOpen: false, status: refused });
assert.equal(closed.indexOf(DIALOG_TITLE), -1, 'no dialog when closed');
assert.equal(count(closed, NO_CHANGES), 1);
const answerAt = closed.indexOf(NO_CHANGES);
assert.ok(closed.indexOf('data-testid="submit-to-nova-button"') < answerAt, 'below the button');
assert.ok(answerAt < closed.indexOf('data-testid="aurora-workspace"'), 'and above the workspace');
// Without a video it is under the landing's card, in a region that is there before it.
const left = render({ isOpen: false, status: refused }, null, null);
assert.equal(count(left, NO_CHANGES), 1);
assert.ok(left.indexOf('data-testid="load-video-button"') < left.indexOf(NO_CHANGES), "under the landing's card");
assert.equal(count(render({ isOpen: false }, null, null), EMPTY_ANSWER), 1, 'mounted and empty on the landing');

// Behind a modal dialog an answer is neither seen nor heard: it shows once none is open, 貼上匯入, 匯出文字 and the
// receipt included.
const error = { type: 'error', message: FAILED };
const receipt = { id: 'vod-0123abcd', correction: false, vtuberName: 'Mizuki', videoName: '第一場', songCount: 1 };
for (const [what, markup] of [
  ['貼上匯入', render({ status: refused }, null, 'x', 'import')],
  ['匯出文字', render({ status: refused }, null, 'x', 'export')],
  ['the receipt', render({ status: refused, receipt })],
  ['the receipt on the landing', render({ status: refused, receipt }, null, null)],
] as const) {
  assert.equal(count(markup, NO_CHANGES), 0, `behind ${what}`);
  assert.equal(count(markup, EMPTY_ANSWER), 1, `${what}: the page's region stays mounted, empty`);
}
assert.ok(!render({ status: error }, null, 'x', 'import').includes('role="alert"'), 'nor an alert');

// A submission that Nova has taken shows its receipt where the form stood, naming what was sent.
const taken = render({ isOpen: false, receipt, videoTitle: '另一場' });
assert.ok(taken.includes('已送出，等待審核</h2>') && !taken.includes(DIALOG_TITLE), 'the receipt takes the form’s place');
assert.deepEqual(Array.from(parsed(taken).querySelectorAll('dialog dd'), (value) => value.textContent), ['Mizuki', '第一場', '1 首']);
assert.ok(render({ receipt }, null, null).includes('已送出，等待審核</h2>'), 'on the landing too');

// The form says what will be sent: the VTuber, the video's title, or its ID while there is none, and how many songs: the
// named ones, and beside them those that are left out.
const summary = dialogParts(render({ isOpen: true, videoTitle: '第一場' }))[1]!;
assert.deepEqual(Array.from(summary.querySelectorAll('dt'), (term) => [term.textContent, term.nextElementSibling!.textContent]), [['VTuber', 'Mizuki'], ['影片', '第一場']]);
const counted = (songs: Array<typeof song | typeof nameless>) => dialogParts(render({ isOpen: true }, null, 'x', null, songs as never))[1]!.querySelector('p')!.textContent;
assert.equal(counted([song]), '1 首歌曲的時間戳');
assert.equal(counted([song, nameless, song, nameless, nameless]), '2 首歌曲的時間戳，另有 3 首沒有歌名，送出時會略過');
assert.equal(counted([nameless]), '0 首歌曲的時間戳，另有 1 首沒有歌名，送出時會略過');
assert.equal(dialogParts(render({ isOpen: true }))[1]!.querySelectorAll('dd')[1]!.textContent, 'x');

// Turnstile's room is kept in the size that was chosen as the form opened.
const slot = (markup: string) => parsed(markup).querySelector('[data-testid="turnstile-slot"]')!.getAttribute('class');
assert.equal(slot(render({ isOpen: true })), 'mx-auto h-[65px] w-[300px]');
assert.equal(slot(render({ isOpen: true, compactWidget: true })), 'mx-auto h-[140px] w-[150px]');

// While a submission is out the button waits without being disabled, so that it keeps the focus, and says so politely in
// a region that is there before.
const spoken = (markup: string) => parsed(markup).querySelector('dialog span[role="status"]')!.textContent;
const sending = render({ isOpen: true, submitting: true });
const button = submitButton(sending);
assert.deepEqual([button.textContent, button.getAttribute('aria-disabled'), button.hasAttribute('disabled')], ['提交中...', 'true', false]);
assert.equal(spoken(sending), '提交中...');
const idle = render({ isOpen: true, turnstileToken: '' });
const ready = submitButton(idle);
assert.deepEqual([ready.textContent, ready.getAttribute('aria-disabled'), ready.hasAttribute('disabled')], ['確認提交', null, false], 'never disabled, not even without a token');
assert.equal(spoken(idle), '');
assert.ok(ready.classList.contains('btn-primary'));

// No answer, nothing to show in either place.
assert.equal(count(render({ isOpen: true, status: null }), NO_CHANGES), 0);
assert.equal(count(render({ isOpen: false, status: null }), NO_CHANGES), 0);

// The note on 載入目前歌單 fills a region that is mounted before it arrives, too.
const NOTE = '這支影片還沒有收錄的歌單';
const quiet = render({ isOpen: false, status: null });
assert.deepEqual([count(quiet, EMPTY_ANSWER), count(quiet, EMPTY_NOTE)], [1, 1], 'with nothing to say, both regions are mounted and empty');
assert.match(
  render({ isOpen: false, status: null }, NOTE),
  new RegExp(`role="status"><div class="[^"]*" data-testid="load-current-message">${NOTE}<`),
  'the note fills its region',
);

console.log('✓ the answer shows in the dialog while it is open and under the head or the landing card once no dialog is, each in a live region mounted before it; a taken submission shows its receipt; the form says what it sends, keeps the room of its widget and waits without being disabled');
