import assert from 'node:assert/strict';
import { createElement, useCallback, useEffect, useState, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { useAuroraSongEditor, type LoadedListRevision } from '../src/hooks/useAuroraSongEditor';
import type { fetchItunesDuration } from '../src/lib/itunes';
import { parseTextToSongs } from '../src/lib/parse';

// A save waits 500 ms after an edit, and nothing that leaves the list may lose what waits: not another video, not the
// page. When the browser refuses a save the editor says so, the video can only be left without its list, by whoever
// says so, and leaving the page asks first. A refused list is tried again. A refused save without songs is not: the
// browser may hold a list that this editor never had. Leaving a video empties the editor, and that emptiness is never
// saved over the video's list.

const win = new Window({ url: 'http://localhost/' });
for (const [name, value] of Object.entries({ window: win, document: win.document, navigator: win.navigator, localStorage: win.localStorage, HTMLElement: win.HTMLElement, Element: win.Element, Node: win.Node, IS_REACT_ACT_ENVIRONMENT: true })) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
const realStorage = win.localStorage;
function installStorage(descriptor: PropertyDescriptor) {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, ...descriptor });
}
const storageWorks = () => installStorage({ value: realStorage, writable: true });
const refuse = () => { throw new DOMException('The storage is not available.', 'SecurityError'); };
const full = () => { throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); };
const refusingStorages: Array<[string, PropertyDescriptor]> = [
  ['a full one', { value: { getItem: (key: string) => realStorage.getItem(key), setItem: full, removeItem: (key: string) => realStorage.removeItem(key) }, writable: true }],
  ['one whose every call throws', { value: { getItem: refuse, setItem: refuse, removeItem: refuse }, writable: true }],
  ['one that throws when it is reached', { get: refuse }],
];
const storageIsFull = () => installStorage(refusingStorages[0]![1]);
// Gives nothing either: a stored list cannot be read.
const storageIsBlocked = () => installStorage(refusingStorages[1]![1]);
// An error thrown from a timer, a listener or this file itself, outside a scenario's own steps: printed, and the run
// fails. The runner also counts it against the scenario it came in.
const uncaught: string[] = [];
const failUncaught = (error: unknown) => {
  uncaught.push(String(error));
  console.error(error);
  process.exitCode = 1;
};
process.on('uncaughtException', failUncaught);
win.addEventListener('error', (event) => failUncaught((event as unknown as ErrorEvent).error));

// The beforeunload listeners the page has now: one that stays can keep a page out of the back/forward cache.
let leaveListeners = 0;
const { addEventListener, removeEventListener } = win;
win.addEventListener = ((type: string, ...rest: [never]) => {
  if (type === 'beforeunload') leaveListeners += 1;
  addEventListener.call(win, type as never, ...rest);
}) as typeof win.addEventListener;
win.removeEventListener = ((type: string, ...rest: [never]) => {
  if (type === 'beforeunload') leaveListeners -= 1;
  removeEventListener.call(win, type as never, ...rest);
}) as typeof win.removeEventListener;

const A = 'vidAAAAAAAA';
const B = 'vidBBBBBBBB';
const L1 = parseTextToSongs('0:01:00 Song A / Artist A\n0:05:00 Song B / Artist B');
const L2 = parseTextToSongs('0:01:05 Song A / Artist A\n0:05:00 Song B / Artist B');
const R1: LoadedListRevision = { streamerSlug: 'mizuki', videoId: A, revision: '1'.repeat(64) };

// A song's duration, given when the test says so.
let finishLookup!: () => void;
const lookup: typeof fetchItunesDuration = () => new Promise((resolve) => {
  finishLookup = () => resolve({ durationSec: 200 } as Awaited<ReturnType<typeof fetchItunesDuration>>);
});

// What App does with the editor: 載入 loads the video's session and 換一部影片 leaves it, each together with the video.
// The video goes only once the editor has left its session.
interface Page {
  editor: ReturnType<typeof useAuroraSongEditor>;
  openVideo: (videoId: string) => void;
  leaveVideo: (options?: { evenUnsaved: boolean }) => boolean;
  setVideoId: (videoId: string | null) => void;
}
let page!: Page;
function MiniApp() {
  const [videoId, setVideoId] = useState<string | null>(null);
  const editor = useAuroraSongEditor(videoId, { current: null }, lookup);
  const { loadVideoSession, leaveVideoSession } = editor;
  const openVideo = useCallback((nextVideoId: string) => {
    loadVideoSession(nextVideoId);
    setVideoId(nextVideoId);
  }, [loadVideoSession]);
  const leaveVideo = useCallback((options?: { evenUnsaved: boolean }) => {
    const left = leaveVideoSession(options);
    if (left) setVideoId(null);
    return left;
  }, [leaveVideoSession]);
  useEffect(() => { page = { editor, openVideo, leaveVideo, setVideoId }; });
  return null;
}
const roots: Root[] = [];
async function openPage(videoId: string) {
  const root = createRoot(win.document.createElement('div') as unknown as HTMLElement);
  roots.push(root);
  await act(async () => root.render(createElement(MiniApp)));
  await act(async () => page.openVideo(videoId));
}
async function closePages() {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
}
// Past the editor's 500 ms save.
async function settle() {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 600)); });
}
const starts = () => page.editor.songs.map((song) => song.startSeconds);
const storedStarts = (videoId = A) => {
  const raw = realStorage.getItem(`aurora:${videoId}`);
  return raw === null ? null : (JSON.parse(raw) as Array<{ startSeconds: number }>).map((song) => song.startSeconds);
};
const replaceWith = (list: typeof L1, revision?: LoadedListRevision) => act(async () => page.editor.importSongs(list, 'replace', revision));
// 換一部影片: whether the video was left. `evenUnsaved` is the yes to losing a list the browser does not have.
async function leaves(options?: { evenUnsaved: boolean }): Promise<boolean> {
  let left!: boolean;
  await act(async () => { left = page.leaveVideo(options); });
  return left;
}

let visibility = 'visible';
Object.defineProperty(win.document, 'visibilityState', { configurable: true, get: () => visibility });
async function pageGoes(how: 'pagehide' | 'hidden') {
  await act(async () => {
    if (how === 'pagehide') win.dispatchEvent(new win.Event('pagehide'));
    else {
      visibility = 'hidden';
      win.document.dispatchEvent(new win.Event('visibilitychange'));
    }
  });
}
async function pageComesBack() {
  visibility = 'visible';
  await act(async () => win.document.dispatchEvent(new win.Event('visibilitychange')));
}
// Every way that writes what waits as the page or its video goes.
const waysToGo: Array<[string, () => Promise<unknown>]> = [
  ['pagehide', () => pageGoes('pagehide')],
  ['a hidden page', () => pageGoes('hidden')],
  ['換一部影片', leaves],
  ['unmount', closePages],
];
// Leaving the page: whether the browser is told to ask first.
async function leavingAsks(): Promise<boolean> {
  const event = new win.Event('beforeunload', { cancelable: true }) as InstanceType<typeof win.Event> & { returnValue?: unknown };
  await act(async () => win.dispatchEvent(event));
  if (event.defaultPrevented) assert.equal(event.returnValue, '', 'older browsers ask for a set returnValue, not for preventDefault');
  return event.defaultPrevented;
}

async function leavingAVideoSavesItsListAndEmptiesTheEditor() {
  await openPage(A);
  await replaceWith(L1, R1);
  assert.equal(storedStarts(), null, 'the save still waits');
  assert.equal(await leaves(), true);
  assert.deepEqual(storedStarts(), [60, 300], 'and is written as the video is left');
  assert.deepEqual([page.editor.songs, page.editor.selectedIndex, page.editor.listRevision], [[], null, null]);
  await settle();
  await pageGoes('pagehide');
  assert.deepEqual(storedStarts(), [60, 300], 'the emptied editor is not saved over it');
  await act(async () => page.openVideo(A));
  assert.deepEqual(starts(), [60, 300]);
  assert.equal(page.editor.selectedIndex, 0);
  assert.deepEqual(page.editor.listRevision, R1, 'the list is back, with its revision');
  // Later no save waits any more, and the video is left all the same.
  await settle();
  assert.equal(await leaves(), true);
  assert.deepEqual(page.editor.songs, []);
  assert.deepEqual(storedStarts(), [60, 300]);
}

async function theEmptiedEditorIsNobodysListWhateverVideoThePageNames() {
  // The page may name the video a moment longer than the editor holds its list.
  await openPage(A);
  await replaceWith(L1, R1);
  await act(async () => page.editor.leaveVideoSession());
  await settle();
  await act(async () => page.setVideoId(null));
  await act(async () => page.setVideoId(A));
  await settle();
  await pageGoes('pagehide');
  assert.deepEqual(storedStarts(), [60, 300]);
  await act(async () => page.openVideo(A));
  assert.deepEqual(starts(), [60, 300]);
  // And from the next load on, edits are saved again.
  await replaceWith(L2);
  await settle();
  assert.deepEqual(storedStarts(), [65, 300]);
}

async function leavingAVideoStopsItsLookup() {
  await openPage(A);
  await replaceWith(L1);
  let filling!: Promise<void>;
  await act(async () => { filling = page.editor.fillAllDurations(); });
  assert.equal(page.editor.fillingIndex, 0);
  assert.ok(page.editor.bulkFillStatus);
  assert.equal(await leaves(), true);
  assert.equal(page.editor.fillingIndex, null);
  assert.equal(page.editor.bulkFillStatus, null);
  await act(async () => {
    finishLookup();
    await filling;
  });
  assert.deepEqual(page.editor.songs, []);
  assert.equal(page.editor.bulkFillStatus, null, 'nothing of it comes later');
  await act(async () => page.openVideo(A));
  assert.equal(page.editor.songs[0]!.endSeconds, 300, 'nor into the list when it is back');
}

async function aListTheBrowserRefusesKeepsItsVideo() {
  for (const [label, descriptor] of refusingStorages) {
    storageWorks();
    realStorage.clear();
    await openPage(A);
    await replaceWith(L1, R1);
    await act(async () => page.editor.selectNext());
    const stays = async (when: string) => {
      assert.equal(await leaves(), false, `${label}: ${when}`);
      assert.deepEqual([starts(), page.editor.selectedIndex, page.editor.listRevision], [[60, 300], 1, R1], `${label}: ${when}, and all of it is still there`);
      assert.equal(page.editor.saveFailed, true, `${label}: ${when}, and the editor says so`);
    };
    // Right after the edit no save was tried yet, so nobody knows of the refusal before the video is left.
    installStorage(descriptor);
    assert.equal(page.editor.saveFailed, false);
    await stays('refused as the video is left');
    await settle();
    await stays('refused before');

    // No other edit is needed: the list waits until the browser takes it.
    storageWorks();
    assert.equal(await leaves(), true, `${label}: the browser takes it again`);
    assert.deepEqual(storedStarts(), [60, 300], label);
    assert.deepEqual([page.editor.songs, page.editor.selectedIndex, page.editor.listRevision, page.editor.saveFailed], [[], null, null, false], label);
    await act(async () => page.openVideo(A));
    assert.deepEqual(starts(), [60, 300], label);
    assert.deepEqual(page.editor.listRevision, R1, label);
    await closePages();
  }
}

async function aRefusedListIsLeftByWhoeverSaysSo() {
  for (const [label, descriptor] of refusingStorages) {
    storageWorks();
    realStorage.clear();
    await openPage(A);
    await replaceWith(L1, R1);
    await settle();
    installStorage(descriptor);
    await replaceWith(L2);
    assert.equal(await leaves(), false, label);
    assert.equal(await leaves({ evenUnsaved: true }), true, `${label}: a yes leaves without the list`);
    assert.deepEqual([page.editor.songs, page.editor.selectedIndex, page.editor.listRevision, page.editor.saveFailed], [[], null, null, false], label);
    // It was given up: nothing writes it later over what the browser has by then.
    storageWorks();
    await settle();
    for (const how of ['pagehide', 'hidden'] as const) await pageGoes(how);
    await pageComesBack();
    await act(async () => page.openVideo(B));
    assert.deepEqual(storedStarts(), [60, 300], `${label}: what was saved before is still there`);
    await act(async () => page.openVideo(A));
    assert.deepEqual([starts(), page.editor.listRevision], [[60, 300], R1], label);

    // Between the question and its answer the browser may take the list after all.
    installStorage(descriptor);
    await replaceWith(L2);
    assert.equal(await leaves(), false, label);
    storageWorks();
    assert.equal(await leaves({ evenUnsaved: true }), true, label);
    assert.deepEqual(storedStarts(), [65, 300], `${label}: then nothing is lost`);
    await closePages();
  }
}

async function aLookupGoesOnWhileTheVideoStays() {
  await openPage(A);
  await replaceWith(L1);
  let filling!: Promise<void>;
  await act(async () => { filling = page.editor.fillDuration(0); });
  storageIsFull();
  assert.equal(await leaves(), false);
  assert.equal(page.editor.fillingIndex, 0);
  await act(async () => {
    finishLookup();
    await filling;
  });
  assert.equal(page.editor.songs[0]!.endSeconds, 260);
}

async function anEmptiedEditorHasNothingToLose() {
  await openPage(A);
  await replaceWith(L1);
  await settle();
  storageIsFull();
  await act(async () => page.editor.clearSongs());
  await settle();
  assert.equal(page.editor.saveFailed, true);
  assert.equal(await leaves(), true, 'it leaves, though its save is refused');
  // The refused save is not tried again: it would empty the list the browser still has.
  storageWorks();
  await pageGoes('pagehide');
  assert.deepEqual(storedStarts(), [60, 300]);
  await act(async () => page.openVideo(A));
  assert.deepEqual(starts(), [60, 300]);

  // The same when the refusal comes only as the video is left.
  storageIsFull();
  await act(async () => page.editor.clearSongs());
  assert.equal(page.editor.saveFailed, false);
  assert.equal(await leaves(), true);
  storageWorks();
  await pageGoes('pagehide');
  assert.deepEqual(storedStarts(), [60, 300]);
}

async function aListThatCouldNotBeReadSurvivesARefusedSave() {
  await openPage(A);
  await replaceWith(L1, R1);
  await closePages();
  const records = () => [realStorage.getItem(`aurora:${A}`), realStorage.getItem(`aurora:revision:${A}`)];
  const stored = records();
  assert.ok(stored[0] && stored[1]);
  for (const [way, go] of waysToGo) {
    // The browser gives nothing as the video is loaded: the editor is empty, and its first save is refused as well.
    storageIsBlocked();
    await openPage(A);
    assert.deepEqual(starts(), []);
    await settle();
    assert.equal(page.editor.saveFailed, true);
    storageWorks();
    await go();
    assert.deepEqual(records(), stored, way);
    await closePages();
  }
}

async function aListFromAnotherTabSurvivesARefusedSave() {
  // Nothing is stored for the video yet, and the empty editor's first save is refused.
  storageIsFull();
  await openPage(A);
  await settle();
  assert.equal(page.editor.saveFailed, true);
  storageWorks();
  realStorage.setItem(`aurora:${A}`, JSON.stringify([{ id: '1', name: 'Song A', artist: '', startSeconds: 60, endSeconds: null }]));
  await pageGoes('pagehide');
  assert.deepEqual(storedStarts(), [60]);
}

async function whatWaitsIsSavedAsThePageGoes() {
  await openPage(A);
  await replaceWith(L1, R1);
  await pageGoes('pagehide');
  assert.deepEqual(storedStarts(), [60, 300], 'by pagehide');
  // The page may come back from the back/forward cache: the editor is as it was, and goes on saving.
  assert.deepEqual(starts(), [60, 300]);
  assert.deepEqual(page.editor.listRevision, R1);
  await replaceWith(L2);
  await pageComesBack();
  assert.deepEqual(storedStarts(), [60, 300], 'a page that comes to the front saves nothing early');
  await pageGoes('hidden');
  assert.deepEqual(storedStarts(), [65, 300], 'by going to the background');
  // With nothing waiting nothing is written: another tab may have saved a newer list since.
  await settle();
  realStorage.setItem(`aurora:${A}`, '[]');
  await pageGoes('pagehide');
  await pageGoes('hidden');
  assert.deepEqual(storedStarts(), []);
  // A save that was refused still waits, so it is tried again.
  for (const [how, list, listStarts] of [['pagehide', L1, [60, 300]], ['hidden', L2, [65, 300]]] as const) {
    storageIsFull();
    await replaceWith(list);
    await settle();
    assert.equal(page.editor.saveFailed, true, how);
    storageWorks();
    await pageGoes(how);
    assert.deepEqual(storedStarts(), listStarts, how);
    assert.equal(page.editor.saveFailed, false, how);
  }
}

async function theEditorSaysWhenTheBrowserRefusesASave() {
  for (const [label, descriptor] of refusingStorages) {
    storageWorks();
    realStorage.clear();
    await openPage(A);
    await replaceWith(L1);
    await settle();
    assert.equal(page.editor.saveFailed, false, `${label}: not while saving works`);
    installStorage(descriptor);
    await replaceWith(L2);
    assert.equal(page.editor.saveFailed, false, `${label}: not before the save is tried`);
    await settle();
    assert.equal(page.editor.saveFailed, true, label);
    assert.deepEqual(starts(), [65, 300], `${label}: the editor keeps the list`);
    storageWorks();
    await replaceWith(L1);
    await settle();
    assert.equal(page.editor.saveFailed, false, `${label}: a save that works takes it back`);
    // It speaks of the video in the editor: loading another one, or leaving an emptied one, takes it back, too.
    installStorage(descriptor);
    await replaceWith(L2);
    await pageGoes('hidden');
    assert.equal(page.editor.saveFailed, true, `${label}: also a save made as the page goes`);
    await pageComesBack();
    await act(async () => page.openVideo(B));
    assert.equal(page.editor.saveFailed, false, `${label}: another video starts anew`);
    await settle();
    assert.equal(page.editor.saveFailed, true, `${label}: and its first save is refused as well`);
    assert.equal(await leaves(), true, `${label}: without songs the video is left`);
    assert.equal(page.editor.saveFailed, false, `${label}: none after the video is left`);
    await settle();
    assert.equal(page.editor.saveFailed, false);
    await closePages();
  }
}

async function leavingThePageAsksOnlyWhileTheListCannotBeSaved() {
  await openPage(A);
  await replaceWith(L1);
  assert.equal(await leavingAsks(), false, 'what waits is saved there and then');
  assert.deepEqual(storedStarts(), [60, 300]);
  assert.equal(leaveListeners, 0, 'and with the list saved nothing listens');
  await openPage(A);
  assert.deepEqual(starts(), [60, 300]);
  assert.equal(leaveListeners, 0, 'nor after a list came back from the storage');

  // The storage fills up with the last edit. beforeunload is the last event that can ask, and comes before pagehide.
  storageIsFull();
  await replaceWith(L2);
  assert.equal(await leavingAsks(), true, 'refused for the first time as the page is left');
  assert.equal(page.editor.saveFailed, true);
  await settle();
  assert.equal(await leavingAsks(), true, 'and so each time after');

  // Nothing to lose, nothing to ask: an emptied editor, though its save is refused.
  await act(async () => page.editor.clearSongs());
  assert.equal(await leavingAsks(), false);
  await settle();
  assert.equal(page.editor.saveFailed, true);
  assert.equal(await leavingAsks(), false);
  assert.equal(leaveListeners, 0);

  await replaceWith(L1);
  await settle();
  assert.equal(await leavingAsks(), true);
  // The storage takes it again: with another edit, or as the page is left.
  storageWorks();
  await replaceWith(L2);
  await settle();
  assert.equal(await leavingAsks(), false);
  assert.equal(leaveListeners, 0);
  storageIsFull();
  await replaceWith(L1);
  await settle();
  storageWorks();
  assert.equal(await leavingAsks(), false);
  assert.deepEqual(storedStarts(), [60, 300]);
  assert.equal(leaveListeners, 0);

  // While the video cannot be left the page still asks; once it is left there is nothing to ask about.
  storageIsFull();
  await replaceWith(L2);
  assert.equal(await leaves(), false);
  assert.equal(await leavingAsks(), true);
  assert.equal(leaveListeners, 1);
  storageWorks();
  assert.equal(await leaves(), true);
  assert.equal(await leavingAsks(), false);
  assert.equal(leaveListeners, 0);
}

const scenarios = [
  leavingAVideoSavesItsListAndEmptiesTheEditor,
  theEmptiedEditorIsNobodysListWhateverVideoThePageNames,
  leavingAVideoStopsItsLookup,
  aListTheBrowserRefusesKeepsItsVideo,
  aRefusedListIsLeftByWhoeverSaysSo,
  aLookupGoesOnWhileTheVideoStays,
  anEmptiedEditorHasNothingToLose,
  aListThatCouldNotBeReadSurvivesARefusedSave,
  aListFromAnotherTabSurvivesARefusedSave,
  whatWaitsIsSavedAsThePageGoes,
  theEditorSaysWhenTheBrowserRefusesASave,
  leavingThePageAsksOnlyWhileTheListCannotBeSaved,
];
let failed = 0;
for (const scenario of scenarios) {
  storageWorks();
  realStorage.clear();
  visibility = 'visible';
  uncaught.length = 0;
  try {
    await scenario();
    // Closed first, so that an error thrown as a page closes counts against its scenario.
    await closePages();
    assert.equal(leaveListeners, 0, 'a closed page listens no more');
    assert.deepEqual(uncaught, [], 'nothing threw outside the scenario');
  } catch (error) {
    failed += 1;
    console.error(`✗ ${scenario.name}`);
    console.error(error);
  }
  storageWorks();
  await closePages();
  leaveListeners = 0;
}
await win.happyDOM.close();
if (failed > 0) {
  console.error(`${failed} of ${scenarios.length} scenarios of saving and leaving failed`);
  process.exitCode = 1;
} else {
  console.log(`✓ a list is saved before its video or the page is left, a refused one is told, asked about and keeps its video until someone says to leave without it, and neither a left editor nor a refused empty save empties a stored list (${scenarios.length} scenarios)`);
}
