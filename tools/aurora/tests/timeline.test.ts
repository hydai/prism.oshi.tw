import assert from 'node:assert/strict';
import { createElement, act, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Window } from 'happy-dom';
import type { AuroraSong } from '../src/components/SongListEditor';

// The strip under the player: the songs' blocks on the length of the video, the playhead and the axis.

const win = new Window({ url: 'http://localhost/' });
for (const [name, value] of Object.entries({ window: win, document: win.document, navigator: win.navigator, HTMLElement: win.HTMLElement, Element: win.Element, Node: win.Node, IS_REACT_ACT_ENVIRONMENT: true })) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
// An error thrown in a listener reaches the window, not the test: printed, and the run fails.
const failUncaught = (error: unknown) => {
  console.error(error);
  process.exitCode = 1;
};
process.on('uncaughtException', failUncaught);
win.addEventListener('error', (event) => failUncaught((event as unknown as ErrorEvent).error));
// Loaded only now: react-dom decides once, when it is first evaluated, whether a DOM exists.
const { createRoot } = await import('react-dom/client');
const { default: AuroraTimeline } = await import('../src/components/AuroraTimeline');
const doc = win.document as unknown as Document;

type TimelineProps = ComponentProps<typeof AuroraTimeline>;
const row = (id: number, name: string, startSeconds: number, endSeconds: number | null): AuroraSong =>
  ({ id: `s${id}`, name, artist: '', startSeconds, endSeconds });
/** The drawing's list, its video and the player where the drawing has it. */
const DRAWN: TimelineProps = {
  songs: [
    row(1, '喜歡討厭你', 880, 1171), row(2, '잔소리 (嘮叨)', 1370, 1585), row(3, '你最珍貴', 1791, 2060), row(4, '屋頂', 2390, 2710),
    row(5, '珊瑚海', 2839, 3093), row(6, 'PK', 3214, 3435), row(7, '廣島之戀', 3777, null),
  ],
  selectedIndex: 6,
  currentTime: 4095,
  duration: 7800,
  onSelect: () => {},
  onSeekTo: () => {},
};

function render(props: Partial<TimelineProps> = {}): HTMLElement {
  const page = doc.createElement('div');
  page.innerHTML = renderToStaticMarkup(createElement(AuroraTimeline, { ...DRAWN, ...props }));
  return page;
}
const blocks = (page: ParentNode) => Array.from(page.querySelectorAll<HTMLButtonElement>('button'));
const names = (page: ParentNode) => blocks(page).map((block) => block.getAttribute('aria-label'));
const playhead = (page: ParentNode) => page.querySelector<HTMLElement>('[data-testid="timeline-playhead"]');
/** The first percentage that the element's style gives for a side, to the drawing's two decimals. */
const percent = (element: Element, side: 'left' | 'width') =>
  Number(Number(new RegExp(`${side}:[^;]*?([\\d.]+)%`).exec(element.getAttribute('style') ?? '')?.[1]).toFixed(2));

function testBlocksLieWhereTheyAreDrawn() {
  const page = render();
  assert.deepEqual(blocks(page).map((block) => [percent(block, 'left'), percent(block, 'width')]), [
    [11.28, 3.73], [17.56, 2.76], [22.96, 3.45], [30.64, 4.1], [36.4, 3.26], [41.21, 2.83], [48.42, 4.08],
  ]);
  assert.equal(percent(playhead(page)!, 'left'), 52.5);
  assert.deepEqual(blocks(page).map((block) => block.hasAttribute('data-open')), [false, false, false, false, false, false, true], 'only the song without an end is open');
}

function testNamesSayTheSongAndItsTimes() {
  const page = render();
  assert.equal(names(page)[2], '第 3 首 你最珍貴，0:29:51 到 0:34:20');
  assert.equal(names(page)[6], '第 7 首 廣島之戀，1:02:57 開始，還沒有結束');
  assert.deepEqual(blocks(page).map((block) => block.title), names(page), 'and the same text shows on hover');

  // A name is somebody else's text, and may be missing.
  const odd = render({ songs: [row(1, '', 10, 20), row(2, '  ', 36_177, null), row(3, '<img src=x onerror=alert(1)>', 30, 40)] });
  assert.deepEqual(names(odd), [
    '第 1 首 未命名歌曲，0:00:10 到 0:00:20',
    '第 2 首 未命名歌曲，10:02:57 開始，還沒有結束',
    '第 3 首 <img src=x onerror=alert(1)>，0:00:30 到 0:00:40',
  ]);
  assert.ok(!odd.querySelector('img'));
}

/** The blocks for which something holds, by their place in the list. */
const which = (page: ParentNode, holds: (block: HTMLButtonElement) => boolean) =>
  blocks(page).flatMap((block, index) => (holds(block) ? [index] : []));
const looks = (name: string) => (block: HTMLButtonElement) => block.classList.contains(name) || block.firstElementChild!.classList.contains(name);

function testSelected() {
  const pressed = (selectedIndex: number | null) => which(render({ selectedIndex }), (block) => block.getAttribute('aria-pressed') === 'true');
  assert.deepEqual(pressed(2), [2]);
  assert.deepEqual(pressed(null), []);
  assert.deepEqual(pressed(7), [], 'an index past the end of the list selects nothing');
}

const level = (element: Element) =>
  Number(/z-index:(\d+)/.exec(element.getAttribute('style') ?? '')?.[1] ?? /\bz-(\d+)\b/.exec(element.className)?.[1] ?? 0);
/** Whether a part of the track lies above others: by its z-index, and of equals the later one does. */
const liesAbove = (page: ParentNode, part: Element, others: Element[]) => {
  const parts = Array.from(page.querySelectorAll('*'));
  return others.every((other) => level(part) > level(other) || (level(part) === level(other) && parts.indexOf(part) > parts.indexOf(other)));
};

// By more than colour: the selected song has an outline, a song without an end is dashed. A finished one has an edge, so
// that it shows on a longer one, too.
function testTheSelectedAndTheOpenSongStandOut() {
  const outline = (page: ParentNode) => page.querySelector('[data-testid="timeline-selected"]');
  const page = render({ selectedIndex: 2 });
  const third = blocks(page)[2]!;
  assert.deepEqual([percent(outline(page)!, 'left'), percent(outline(page)!, 'width')], [percent(third, 'left'), percent(third, 'width')]);
  assert.ok(liesAbove(page, outline(page)!, blocks(page)), 'a neighbour does not cut the outline');
  assert.ok(outline(page)!.classList.contains('pointer-events-none'), 'and loses no press to it');
  assert.deepEqual(which(page, looks('outline-dashed')), [6]);
  assert.deepEqual(which(page, looks('outline-glass-pop')), [0, 1, 3, 4, 5]);

  assert.deepEqual([outline(page), outline(render())].map((of) => of!.classList.contains('outline-dashed')), [false, true], 'a song can be both');
  for (const selectedIndex of [null, 7]) assert.ok(outline(render({ selectedIndex })) === null, `no outline with ${selectedIndex} selected`);
}

/** The block that a press just inside the start of each song reaches: the one that lies above the others there. */
const reached = (page: ParentNode) => blocks(page).map((block, _, all) => {
  const at = percent(block, 'left') + 0.05;
  const there = all.filter((other) => percent(other, 'left') < at && at < percent(other, 'left') + percent(other, 'width'));
  return all.findIndex((other) => there.includes(other) && liesAbove(page, other, there.filter((one) => one !== other)));
});

// Whichever is selected and whatever their order in the list, no song takes the press that is meant for another.
function testAPressReachesTheSongThatStartsThere() {
  const LISTS = {
    'starts only': [row(1, 'A', 880, null), row(2, 'B', 1370, null), row(3, 'C', 1791, null), row(4, 'D', 2390, null)],
    'an open song before others': [row(1, 'A', 880, 1171), row(2, 'B', 1370, null), row(3, 'C', 1791, 2060), row(4, 'D', 2390, 2710)],
    'a song that ends hours too late': [row(1, 'A', 1370, 7200), row(2, 'B', 1791, 2060), row(3, 'C', 2390, 2710), row(4, 'D', 2839, 3093)],
    'one in another': [row(1, 'A', 1000, 7000), row(2, 'B', 2000, 5000), row(3, 'C', 3000, 4000), row(4, 'D', 3400, 3600)],
    'equally long': [row(1, 'A', 300, 480), row(2, 'B', 320, 500), row(3, 'C', 3000, 3600), row(4, 'D', 3300, 3900)],
  };
  for (const [name, songs] of Object.entries(LISTS)) {
    for (const list of [songs, songs.toReversed()]) {
      for (const selectedIndex of [null, 0, 1, 2, 3]) {
        assert.deepEqual(reached(render({ songs: list, selectedIndex, currentTime: 5400 })), [0, 1, 2, 3], `${name}, ${selectedIndex} selected`);
      }
    }
  }
}

function testThePlayheadLiesAboveEverySong() {
  const songs = Array.from({ length: 50 }, (_, index) => row(index, 'A', 100 + index * 10, 7700 - index * 10));
  const page = render({ songs, selectedIndex: 49 });
  assert.ok(liesAbove(page, playhead(page)!, Array.from(page.querySelectorAll('[data-testid="timeline-block"], [data-testid="timeline-selected"]'))));
}

// The track has room for a block of no width at the very end, and a song of a second can still be seen.
function testNoBlockIsTooNarrowOrLeavesTheTrack() {
  const untidy = render({ songs: [row(1, 'A', 60, 61), row(2, 'B', 7799, 9000), row(3, 'C', 9000, null), row(4, 'D', 500, 400)] });
  assert.deepEqual(blocks(untidy).map((block) => /width:max\([\d.]+%, 3px\)/.test(block.getAttribute('style')!)), [true, true, true, true]);
  assert.deepEqual(blocks(untidy).map((block) => /left:min\([\d.]+%, 100% - 3px\)/.test(block.getAttribute('style')!)), [true, true, true, true]);
  assert.match(playhead(render({ currentTime: 7800 }))!.getAttribute('style')!, /left:min\(100%, 100% - 2px\)/, 'nor does the playhead');
}

function testOutOfTheTabOrder() {
  assert.ok(blocks(render()).every((block) => block.tabIndex === -1 && block.type === 'button'));
}

function testTheAxisAndTheReadout() {
  const page = render();
  const [head, , axis] = Array.from(page.querySelectorAll('section > *'));
  assert.deepEqual(Array.from(head!.children, (part) => part.textContent), ['時間軸 · 點色塊跳到那首歌', '1:08:15 / 2:10:00']);
  assert.deepEqual(Array.from(axis!.children, (label) => label.textContent), ['0:00', '0:32:30', '1:05:00', '1:37:30', '2:10:00']);
  assert.deepEqual(Array.from(render({ duration: 101 }).querySelectorAll('section > :last-child > *'), (label) => label.textContent), ['0:00', '0:00:25', '0:00:50', '0:01:15', '0:01:41'], 'whole seconds');

  // For the eye: what moves is neither read nor announced.
  assert.equal(head!.lastElementChild!.getAttribute('aria-hidden'), 'true');
  assert.equal(playhead(page)!.getAttribute('aria-hidden'), 'true');
  assert.ok(!page.querySelector('[aria-live], [role="status"], [role="alert"], [role="timer"]'));
}

// The times are there but invisible, so they keep their room, and nothing jumps when they show.
function testNothingShowsUntilTheLengthIsKnown() {
  const invisible = (page: ParentNode) => Array.from(page.querySelectorAll('.mono'), (times) => times.classList.contains('invisible'));
  const waiting = render({ duration: 0, currentTime: 0 });
  assert.equal(waiting.querySelector('section > :nth-child(2)')!.children.length, 0, 'the track is empty');
  assert.deepEqual(invisible(waiting), [true, true], 'neither the readout nor the axis shows');
  assert.equal(waiting.querySelectorAll('section > :last-child > *').length, 5);
  assert.deepEqual(invisible(render()), [false, false]);

  const empty = render({ songs: [] });
  assert.equal(blocks(empty).length, 0);
  assert.ok(playhead(empty), 'a video without songs still has its playhead');
}

async function testAPress() {
  const did: string[] = [];
  const container = doc.body.appendChild(doc.createElement('div'));
  const root = createRoot(container);
  await act(async () => root.render(createElement(AuroraTimeline, {
    ...DRAWN,
    onSelect: (index) => did.push(`select ${index}`),
    onSeekTo: (seconds) => did.push(`seek ${seconds}`),
  })));
  const block = blocks(container)[2]!;
  // As Chrome does: the press puts the focus on the button, then comes the click.
  const press = (detail: number) => act(async () => {
    block.focus();
    block.dispatchEvent(new win.MouseEvent('click', { bubbles: true, detail }) as unknown as Event);
  });
  await press(1);
  assert.deepEqual(did.splice(0).sort(), ['seek 1791', 'select 2']);
  assert.ok(doc.activeElement === doc.body, 'after a click the focus is on the page again, where the keys work');
  await press(0);
  assert.deepEqual(did.sort(), ['seek 1791', 'select 2']);
  assert.ok(doc.activeElement === block, 'a press that no pointer made keeps it');
  await act(async () => root.unmount());
}

testBlocksLieWhereTheyAreDrawn();
testNamesSayTheSongAndItsTimes();
testSelected();
testTheSelectedAndTheOpenSongStandOut();
testAPressReachesTheSongThatStartsThere();
testThePlayheadLiesAboveEverySong();
testNoBlockIsTooNarrowOrLeavesTheTrack();
testOutOfTheTabOrder();
testTheAxisAndTheReadout();
testNothingShowsUntilTheLengthIsKnown();
await testAPress();
await win.happyDOM.close();
console.log('✓ the timeline draws every song where it lies, names it with its times, waits for the length of the video, and a press selects and seeks');
