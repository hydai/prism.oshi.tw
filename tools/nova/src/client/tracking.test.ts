import { isDeepStrictEqual } from 'node:util';
import { TRACKING_JS } from './tracking';

declare const process: { exitCode?: number };

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

/** Evaluates a client module the way the page does and hands back the named top-level functions. */
const load = <T>(src: string, names: string[]): T =>
  new Function(`${src}\nreturn {${names.join(',')}};`)() as T;

/** The object `openStorage` returns. */
interface Storage {
  get(key: string): string | null;
  set(key: string, value: string): boolean;
  remove(key: string): void;
}

interface Entry {
  id: string;
  kind: string;
  correction: boolean;
  addedAt: number;
  source: string;
  vtuber: { slug: string; name: string } | null;
  label: string;
  songCount: number | null;
  videoId: string | null;
  resend: Record<string, unknown> | null;
  resentAs: string | null;
}

interface Store {
  usable: boolean;
  list(): Entry[];
  get(id: string): Entry | null;
  add(entry: object): boolean;
  fullOfOwn(): boolean;
  update(id: string, patch: object): void;
  remove(id: string): void;
  markResent(oldId: string, newId: string): void;
}

const { isTrackableId, trackKindOf, createTrackingStore } = load<{
  isTrackableId(text: unknown): boolean;
  trackKindOf(id: string): string;
  createTrackingStore(storage: Storage | null, now: () => number): Store;
}>(TRACKING_JS, ['isTrackableId', 'trackKindOf', 'createTrackingStore']);

const KEY = 'nova:mine';
const NOW = 1_766_000_000_000;
const now = (): number => NOW;

/** A Map-backed stand-in for the storage; `state.refuse` makes every write fail. */
function fakeStorage(stored: string | null = null) {
  const data = new Map<string, string>(stored === null ? [] : [[KEY, stored]]);
  const state = { refuse: false, writes: 0 };
  const storage: Storage = {
    get: (key) => data.get(key) ?? null,
    set: (key, value) => {
      if (state.refuse) {
        return false;
      }
      state.writes += 1;
      data.set(key, value);
      return true;
    },
    remove: (key) => {
      data.delete(key);
    },
  };
  return { storage, data, state };
}

/** A store over `stored` under the key (nothing, when it is `null`). */
function storeOver(stored: string | null = null) {
  const backing = fakeStorage(stored);
  return { ...backing, store: createTrackingStore(backing.storage, now) };
}

/** The n-th id of a kind. */
const idOf = (n: number, prefix: 'vod' | 'sub' = 'vod'): string => `${prefix}-${n.toString(16).padStart(8, '0')}`;

/** A complete entry for `id`, as a page adds one. */
function entry(id: string, over: Partial<Entry> = {}): Entry {
  return {
    id,
    kind: id.startsWith('vod-') ? 'vod' : 'vtuber',
    correction: false,
    addedAt: NOW,
    source: 'own',
    vtuber: { slug: 'mizuki', name: '浠Mizuki' },
    label: '歌回',
    songCount: 3,
    videoId: 'abcdefghijk',
    resend: null,
    resentAs: null,
    ...over,
  };
}

const ids = (entries: Entry[]): string => entries.map((listed) => listed.id).join(' ');

function testTrackIdFormat(): void {
  for (const id of ['vod-0123abcd', 'sub-0123abcd', 'vod-ffffffff']) {
    assert(isTrackableId(id) === true, `${id} is a trackable id`);
  }
  for (const other of [
    'VOD-0123ABCD',
    'vod-0123abc',
    'crys-0123abcd',
    ' vod-0123abcd',
    'vod-0123abcd ',
    'vod-0123abcd\n',
    'vod-0123abcde',
    'vod-0123abcg',
    '',
    undefined,
    null,
    ['vod-0123abcd'],
  ]) {
    assert(isTrackableId(other) === false, `${JSON.stringify(other)} is not a trackable id`);
  }
  assert(trackKindOf('vod-0123abcd') === 'vod', 'vod- ids are VODs');
  assert(trackKindOf('sub-0123abcd') === 'vtuber', 'sub- ids are VTuber recommendations');
  console.log('a trackable id is sub- or vod- and 8 lower-case hex digits, and says its kind');
}

function testAddPutsNewestFirstAndDeduplicates(): void {
  const { store } = storeOver();
  const first = idOf(1);
  const second = idOf(2, 'sub');
  assert(store.add(entry(first)) === true && store.add(entry(second)) === true, 'add reports success');
  assert(ids(store.list()) === `${second} ${first}`, `newest first (saw ${ids(store.list())})`);
  store.add(entry(first, { label: 'x' }));
  assert(ids(store.list()) === `${first} ${second}`, 'an id added again moves to the front, once');
  assert(store.get(first)?.label === 'x', 'and replaces what was there');
  assert(store.get(idOf(9)) === null, 'get is null for an id that is not stored');
  console.log('add puts the entry first and de-duplicates by id');
}

function testCapIsThirty(): void {
  const { store, data } = storeOver();
  for (let n = 1; n <= 31; n++) {
    store.add(entry(idOf(n)));
  }
  assert(store.list().length === 30, `30 entries at most (saw ${store.list().length})`);
  assert(store.get(idOf(1)) === null && store.get(idOf(2)) !== null, 'the first one added is gone');
  assert(store.list()[0].id === idOf(31), 'the last one added is first');
  assert(JSON.parse(data.get(KEY) as string).length === 30, 'the stored value is capped too');

  // A stored id added again takes no second place in the 30, so no other entry is pushed out.
  store.add(entry(idOf(16)));
  assert(store.list().length === 30 && store.get(idOf(2)) !== null, 'adding a stored id to a full store loses no entry');
  assert(JSON.parse(data.get(KEY) as string).length === 30 && store.list()[0].id === idOf(16), 'and only moves it first');
  console.log('the store keeps 30 entries');
}

/** A store holding one entry from each of `sources`, added in that order: `idOf(1)` is the oldest. */
function storeWith(sources: string[]) {
  const backing = storeOver();
  sources.forEach((source, index) => backing.store.add(entry(idOf(index + 1), { source })));
  return backing;
}

const ownEntries = (count: number): string[] => Array.from({ length: count }, () => 'own');

function testAFullStoreDropsItsFollowedEntriesFirst(): void {
  // idOf(1) sent from here, idOf(2) followed by a link, idOf(3) typed in, then 27 more sent from here.
  const { store } = storeWith(['own', 'track', 'lookup', ...ownEntries(27)]);
  assert(store.add(entry(idOf(31))) === true && store.get(idOf(2)) === null, 'the oldest followed entry goes');
  assert(store.get(idOf(1)) !== null, 'and the own entry older than it stays');
  assert(store.add(entry(idOf(32), { source: 'lookup' })) === true && store.get(idOf(3)) === null, 'for a followed entry too');
  // idOf(32) is the newest entry and the one followed entry left.
  assert(store.add(entry(idOf(33))) === true && store.get(idOf(32)) === null, 'a followed entry goes before any own one');
  assert(store.get(idOf(1)) !== null && store.list().length === 30, 'so every own entry is still here');
  console.log('a full store gives up its followed entries before its own ones');
}

function testFollowingNeverPushesOutAnOwnEntry(): void {
  const { store, data, state } = storeWith(ownEntries(30));
  const before = data.get(KEY);
  const writes = state.writes;
  for (const source of ['track', 'lookup']) {
    assert(store.add(entry(idOf(31), { source })) === false, `a store full of own entries takes no ${source} one`);
  }
  assert(data.get(KEY) === before && state.writes === writes, 'and writes nothing');
  assert(store.add(entry(idOf(31))) === true && store.get(idOf(1)) === null, 'an own entry pushes out the oldest own one');
  assert(store.list().length === 30 && store.list()[0].id === idOf(31), 'and comes first of 30');
  console.log('following something never pushes out what was sent from here');
}

function testFullOfOwn(): void {
  assert(storeOver().store.fullOfOwn() === false, 'an empty store is not full');
  assert(storeWith(ownEntries(29)).store.fullOfOwn() === false, 'nor one with room left');
  assert(storeWith([...ownEntries(29), 'track']).store.fullOfOwn() === false, 'nor a full one with a followed entry to give up');
  assert(storeWith(ownEntries(30)).store.fullOfOwn() === true, '30 own entries are');
  assert(createTrackingStore(null, now).fullOfOwn() === false, 'and there is no such store without storage');
  console.log('fullOfOwn says when no followed entry can be stored');
}

function testUnusableStorage(): void {
  const none = createTrackingStore(null, now);
  assert(none.usable === false, 'usable is false with no storage');
  assert(none.add(entry(idOf(1))) === false, 'add says it stored nothing');
  assert(none.list().length === 0 && none.get(idOf(1)) === null, 'nothing is listed');
  none.update(idOf(1), { label: 'x' });
  none.remove(idOf(1));
  none.markResent(idOf(1), idOf(2));
  assert(storeOver().store.usable === true, 'usable is true with storage');
  console.log('with no storage the store is inert and never throws');
}

function testRefusedWrites(): void {
  const { store, data, state } = storeOver();
  store.add(entry(idOf(1)));
  const before = data.get(KEY);
  state.refuse = true;
  assert(store.add(entry(idOf(2))) === false, 'add reports a write that storage refuses');
  store.update(idOf(1), { label: 'y' });
  store.remove(idOf(1));
  store.markResent(idOf(1), idOf(2));
  assert(data.get(KEY) === before, 'nothing changed, and nothing threw');

  // A value JSON cannot hold is a refusal too, not an exception.
  const loop: Record<string, unknown> = {};
  loop.self = loop;
  state.refuse = false;
  assert(store.add(entry(idOf(3), { resend: loop })) === false, 'an entry that cannot be serialised is refused');
  assert(data.get(KEY) === before, 'and stores nothing');
  console.log('a refused or unserialisable write is false from add and never throws');
}

function testResendRoundTrip(): void {
  const resend = {
    streamer_slug: 'mizuki',
    video_url: 'https://youtu.be/abcdefghijk',
    stream_title: '歌回',
    stream_date: '2026-12-20',
    submitter_note: '',
    songs: '0:01 ~ 0:05 A / B',
  };
  const { store, storage } = storeOver();
  store.add(entry(idOf(1), { resend }));
  // A second store reads it back from storage, not from the first one's memory.
  const again = createTrackingStore(storage, now);
  assert(isDeepStrictEqual(again.get(idOf(1))?.resend, resend), 'resend survives add then get');
  assert(isDeepStrictEqual(again.get(idOf(1)), entry(idOf(1), { resend })), 'and so does every other field');
  console.log('an entry, its resend content included, round-trips through storage');
}

function testMarkResentAndUpdate(): void {
  const { store, storage, state } = storeOver();
  const old = idOf(1);
  const next = idOf(2);
  store.add(entry(old));
  store.add(entry(next));

  store.markResent(old, old);
  assert(store.get(old)?.resentAs === null, 'resent as itself marks nothing');
  store.markResent(old, next);
  assert(store.get(old)?.resentAs === next && store.get(next)?.resentAs === null, 'markResent sets resentAs on the old entry');
  store.markResent(old, old);
  assert(store.get(old)?.resentAs === next, 'and resent as itself afterwards leaves that in place');

  store.update(old, { label: 'y' });
  assert(createTrackingStore(storage, now).get(old)?.label === 'y', 'update persists');
  assert(store.get(old)?.resentAs === next, 'and keeps the other fields');
  assert(ids(store.list()) === `${next} ${old}`, 'and the order');

  store.update(old, { id: idOf(3), kind: 'vtuber', addedAt: NaN, label: 'z' });
  const kept = store.get(old);
  assert(kept?.kind === 'vod' && kept.label === 'z', 'update cannot change the id or the kind');
  assert(kept?.addedAt === NOW, 'and ignores an addedAt that is not a number, keeping the entry valid');
  assert(store.get(idOf(3)) === null && store.list().length === 2, 'no entry appeared or vanished');

  const writes = state.writes;
  store.update(idOf(9), { label: 'q' });
  store.remove(idOf(9));
  store.markResent(idOf(9), old);
  assert(state.writes === writes && store.list().length === 2, 'an unknown id changes nothing and writes nothing');

  store.remove(old);
  assert(ids(store.list()) === next, 'remove takes the entry out');
  console.log('markResent, update and remove change only an entry that exists');
}

function testEveryCallReadsStorageAgain(): void {
  const { storage } = fakeStorage();
  const here = createTrackingStore(storage, now);
  const otherTab = createTrackingStore(storage, now);
  here.add(entry(idOf(1)));
  otherTab.add(entry(idOf(2)));
  assert(ids(here.list()) === `${idOf(2)} ${idOf(1)}`, 'list sees what another tab wrote');
  here.add(entry(idOf(3)));
  assert(otherTab.list().length === 3, 'and a later write keeps it');
  console.log('every call reads storage again');
}

function testAddStampsAndRejects(): void {
  const { store, data } = storeOver();
  const { addedAt: _unstamped, ...noTime } = entry(idOf(1));
  assert(store.add(noTime) === true && store.get(idOf(1))?.addedAt === NOW, 'an entry without addedAt is stamped with now()');
  assert(store.add(entry(idOf(2), { addedAt: Infinity })) === true, 'an addedAt that is not finite is accepted');
  assert(store.get(idOf(2))?.addedAt === NOW, 'and replaced by now()');
  store.add(entry(idOf(3), { addedAt: 5 }));
  assert(store.get(idOf(3))?.addedAt === 5, 'a finite addedAt is kept');

  const before = data.get(KEY);
  assert(store.add(entry('vod-XYZ')) === false, 'an entry with a bad id is not stored');
  assert(store.add(entry(idOf(4, 'sub'), { kind: 'vod' })) === false, 'nor one whose kind does not match its id');
  assert(data.get(KEY) === before, 'and the store is left alone');
  console.log('add stamps now() on an unstamped entry and refuses a bad id or kind');
}

function testWrongTypesReadAsEmpty(): void {
  const odd = {
    id: idOf(1),
    kind: 'vod',
    addedAt: 1,
    source: 'bogus',
    vtuber: { slug: 'mizuki' },
    label: 5,
    songCount: '3',
    videoId: 7,
    resend: ['x'],
    resentAs: {},
    correction: 'true',
  };
  const empty = {
    id: idOf(1),
    kind: 'vod',
    correction: false,
    addedAt: 1,
    source: 'track',
    vtuber: null,
    label: '',
    songCount: null,
    videoId: null,
    resend: null,
    resentAs: null,
  };
  assert(isDeepStrictEqual(storeOver(JSON.stringify([odd])).store.list(), [empty]), 'every mistyped field reads as empty');
  const bare = { id: idOf(1), kind: 'vod', addedAt: 1 };
  assert(isDeepStrictEqual(storeOver(JSON.stringify([bare])).store.list(), [empty]), 'and so does a missing one');

  for (const vtuber of [{ slug: 'm', name: 3 }, ['m', 'M'], 'mizuki', null]) {
    const [listed] = storeOver(JSON.stringify([{ ...bare, vtuber }])).store.list();
    assert(listed.vtuber === null, `vtuber ${JSON.stringify(vtuber)} reads as null`);
  }
  const [extras] = storeOver(JSON.stringify([{ ...bare, vtuber: { slug: 'm', name: 'M', avatar: 'x' } }])).store.list();
  assert(isDeepStrictEqual(extras.vtuber, { slug: 'm', name: 'M' }), 'vtuber keeps only slug and name');
  for (const resend of ['x', 3, null]) {
    const [listed] = storeOver(JSON.stringify([{ ...bare, resend }])).store.list();
    assert(listed.resend === null, `resend ${JSON.stringify(resend)} reads as null`);
  }
  for (const source of ['own', 'track', 'lookup']) {
    const [listed] = storeOver(JSON.stringify([{ ...bare, source }])).store.list();
    assert(listed.source === source, `source ${source} is kept`);
  }
  console.log('a field of the wrong type reads as its empty value, and an unknown source as track');
}

function testCorrectionIsTrueOnlyWhenStoredAsTrue(): void {
  const bare = { id: idOf(1), kind: 'vod', addedAt: 1 };
  for (const correction of ['true', 'correction', 1, {}, [], false, null, undefined]) {
    const [listed] = storeOver(JSON.stringify([{ ...bare, correction }])).store.list();
    assert(listed.correction === false, `correction ${JSON.stringify(correction)} reads as false`);
  }
  assert(storeOver(JSON.stringify([{ ...bare, correction: true }])).store.list()[0].correction === true, 'true reads as true');

  const { store, storage } = storeOver();
  store.add(entry(idOf(1), { correction: true }));
  assert(createTrackingStore(storage, now).get(idOf(1))?.correction === true, 'and is kept by add');
  console.log('correction is true only when it was stored as exactly true');
}

function testUpdateSkipsUndefinedValues(): void {
  const { store } = storeOver();
  const full = entry(idOf(1), { correction: true, resend: { songs: 'x' }, resentAs: idOf(2) });
  store.add(full);
  store.update(idOf(1), {
    source: undefined,
    vtuber: undefined,
    label: undefined,
    songCount: undefined,
    videoId: undefined,
    resend: undefined,
    resentAs: undefined,
    correction: undefined,
  });
  assert(isDeepStrictEqual(store.get(idOf(1)), full), `an undefined value leaves its field (saw ${JSON.stringify(store.get(idOf(1)))})`);

  store.update(idOf(1), { label: undefined, songCount: 4 });
  assert(store.get(idOf(1))?.label === full.label && store.get(idOf(1))?.songCount === 4, 'while the other keys still apply');
  store.update(idOf(1), { videoId: null });
  assert(store.get(idOf(1))?.videoId === null, 'and null is a value: it clears the field');

  const update = store.update as (id: string, patch?: object | null) => void;
  update(idOf(1));
  update(idOf(1), null);
  assert(store.get(idOf(1))?.songCount === 4, 'an update with no patch changes nothing and does not throw');
  console.log('update passes over undefined values');
}

function testMalformedStoreIsIgnoredAndRepaired(): void {
  for (const text of ['not json', '{"a":1}', 'null', '5', '"x"', '']) {
    assert(storeOver(text).store.list().length === 0, `${JSON.stringify(text)} reads as an empty list`);
  }
  const broken = storeOver('not json');
  assert(broken.store.add(entry(idOf(1))) === true && ids(broken.store.list()) === idOf(1), 'add replaces an unreadable store');

  const valid = Array.from({ length: 31 }, (_, index) => entry(idOf(index + 1)));
  const junk = [
    { id: 'vod-XYZ' },
    { id: idOf(100, 'sub'), kind: 'vod', addedAt: 1 },
    { id: idOf(101), kind: 'vod', addedAt: '1' },
    { id: idOf(102), kind: 'vod' },
    null,
    'x',
    7,
    [],
  ];
  const { store, data } = storeOver(JSON.stringify([...junk, ...valid]));
  const listed = store.list();
  assert(listed.length === 30 && ids(listed) === ids(valid.slice(0, 30)), 'only the valid entries are listed, at most 30, in order');

  assert(store.add(entry(idOf(200))) === true, 'add works over a store with junk in it');
  const stored = JSON.parse(data.get(KEY) as string) as Entry[];
  assert(stored.length === 30 && stored[0].id === idOf(200), 'and writes 30 entries with the new one first');
  assert(
    stored.every((kept) => isTrackableId(kept.id) && kept.kind === trackKindOf(kept.id) && typeof kept.addedAt === 'number'),
    'and nothing but valid ones',
  );

  const twice = storeOver(JSON.stringify([entry(idOf(1), { label: 'first' }), entry(idOf(1), { label: 'second' })]));
  assert(twice.store.list().length === 1 && twice.store.list()[0].label === 'first', 'a second entry with a seen id is dropped');
  console.log('a malformed store is ignored and the next write repairs it');
}

try {
  testTrackIdFormat();
  testAddPutsNewestFirstAndDeduplicates();
  testCapIsThirty();
  testAFullStoreDropsItsFollowedEntriesFirst();
  testFollowingNeverPushesOutAnOwnEntry();
  testFullOfOwn();
  testUnusableStorage();
  testRefusedWrites();
  testResendRoundTrip();
  testMarkResentAndUpdate();
  testEveryCallReadsStorageAgain();
  testAddStampsAndRejects();
  testWrongTypesReadAsEmpty();
  testCorrectionIsTrueOnlyWhenStoredAsTrue();
  testUpdateSkipsUndefinedValues();
  testMalformedStoreIsIgnoredAndRepaired();
  console.log('client/tracking.test: all passed');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
