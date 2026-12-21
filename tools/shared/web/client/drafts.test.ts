import { DRAFTS_JS } from './drafts';

declare const process: { exitCode?: number };

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

/** Evaluates a client module the way the page does and hands back the named top-level functions. */
const load = <T>(src: string, names: string[]): T =>
  new Function(`${src}\nreturn {${names.join(',')}};`)() as T;

interface DraftStorage {
  get(key: string): string | null;
  set(key: string, value: string): boolean;
  remove(key: string): void;
}

interface Draft {
  savedAt: number;
  fields: Record<string, string>;
  extra: unknown;
}

interface DraftStore {
  load(): Draft | null;
  save(fields: Record<string, string>, extra: unknown): boolean;
  remove(): void;
}

const { createDraftStore, formatSavedAt } = load<{
  createDraftStore(storage: DraftStorage | null, key: string, now: () => number): DraftStore;
  formatSavedAt(savedAt: number): string;
}>(DRAFTS_JS, ['createDraftStore', 'formatSavedAt']);

const KEY = 't:draft';
const NOW = 1_766_000_000_000;

/** A Map-backed stand-in for the object `openStorage` returns; `refuse` makes every write fail. */
function fakeStorage(initial: Record<string, string> = {}, refuse = false) {
  const data = new Map(Object.entries(initial));
  const storage: DraftStorage = {
    get: (key) => data.get(key) ?? null,
    set: (key, value) => {
      if (refuse) {
        return false;
      }
      data.set(key, value);
      return true;
    },
    remove: (key) => {
      data.delete(key);
    },
  };
  return { storage, data };
}

/** A store over `stored` under KEY (nothing, when it is `null`). */
function storeHolding(stored: string | null) {
  const backing = fakeStorage(stored === null ? {} : { [KEY]: stored });
  return { ...backing, store: createDraftStore(backing.storage, KEY, () => NOW) };
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

function testLoadRejectsForeignData(): void {
  for (const foreign of [
    '{',
    '[]',
    'null',
    '"x"',
    '{"v":2,"savedAt":1,"fields":{}}',
    '{"v":"1","savedAt":1,"fields":{}}',
    '{"savedAt":1,"fields":{}}',
    '{"v":1,"savedAt":1,"fields":"x"}',
    '{"v":1,"savedAt":1,"fields":[]}',
    '{"v":1,"savedAt":1,"fields":null}',
    '{"v":1,"savedAt":1}',
    '{"v":1,"fields":{"a":"x"}}',
    '{"v":1,"savedAt":"1","fields":{"a":"x"}}',
  ]) {
    assert(storeHolding(foreign).store.load() === null, `${foreign} is not a draft`);
  }
  assert(storeHolding(null).store.load() === null, 'a missing value is not a draft');

  const kept = storeHolding('{"v":1,"savedAt":1,"fields":{"a":"x","b":3,"c":null,"d":["y"],"e":{"f":"g"},"h":"","i":true}}').store.load();
  assert(kept !== null && same(kept.fields, { a: 'x', h: '' }), `only the string fields are kept (saw ${JSON.stringify(kept)})`);
  console.log('load is null for a missing, unparsable or foreign value and keeps only the string fields');
}

function testSaveRoundTrip(): void {
  const { store, data } = storeHolding(null);
  assert(store.save({ a: 'x' }, { revision: 'r1' }) === true, 'save reports success');
  const loaded = store.load();
  assert(
    same(loaded, { savedAt: NOW, fields: { a: 'x' }, extra: { revision: 'r1' } }),
    `load returns what was saved, stamped with now() (saw ${JSON.stringify(loaded)})`,
  );
  assert(
    same(JSON.parse(data.get(KEY) as string), { v: 1, savedAt: NOW, fields: { a: 'x' }, extra: { revision: 'r1' } }),
    `the stored value has the shape {v, savedAt, fields, extra} (saw ${data.get(KEY)})`,
  );

  store.save({ a: 'y', b: '' }, undefined);
  assert(
    same(store.load(), { savedAt: NOW, fields: { a: 'y', b: '' }, extra: null }),
    'a draft saved without extra loads with extra null',
  );
  assert(store.load()?.fields.b === '', 'an empty field is kept while another has text');

  // The key is the store's own: another draft's key is left alone.
  const other = createDraftStore(fakeStorage().storage, 'other:draft', () => NOW);
  other.save({ z: '1' }, null);
  assert(store.load()?.fields.z === undefined, 'a store reads only its own key');
  console.log('save then load round-trips fields and extra under the v:1 shape');
}

function testEmptyDraftRemovesTheKey(): void {
  const { store, data } = storeHolding(null);
  store.save({ a: 'x' }, null);
  assert(data.has(KEY), 'a draft with text is stored');

  assert(store.save({ a: '' }, null) === true, 'saving an empty draft reports success');
  assert(!data.has(KEY), 'and removes the key');

  store.save({ a: 'x' }, null);
  assert(store.save({ a: '', b: '' }, undefined) === true && !data.has(KEY), 'extra undefined counts as none');
  assert(store.save({}, null) === true && !data.has(KEY), 'no fields at all is empty too');

  assert(store.save({ a: '' }, { revision: 'r1' }) === true && data.has(KEY), 'empty fields with an extra are still a draft');
  assert(store.load()?.extra !== null, 'and the extra is kept');
  store.save({ a: '' }, null);
  assert(!data.has(KEY), 'dropping the extra empties it again');
  console.log('an all-empty draft with no extra removes the key instead of storing it');
}

function testSaveReportsRefusal(): void {
  const refusing = fakeStorage({}, true);
  const store = createDraftStore(refusing.storage, KEY, () => NOW);
  assert(store.save({ a: 'x' }, null) === false, 'a storage that refuses the write makes save return false');
  assert(store.load() === null, 'and nothing was stored');

  // A value JSON cannot hold is refused too, not thrown.
  const loop: Record<string, unknown> = {};
  loop.self = loop;
  assert(storeHolding(null).store.save({ a: 'x' }, loop) === false, 'an extra that cannot be serialised is refused');
  console.log('save returns false when storage refuses the write or the value cannot be stored');
}

function testRemoveAndNoStorage(): void {
  const { store, data } = storeHolding('{"v":1,"savedAt":1,"fields":{"a":"x"}}');
  assert(store.load() !== null, 'the stored draft loads');
  store.remove();
  assert(!data.has(KEY) && store.load() === null, 'remove deletes the key');

  const none = createDraftStore(null, KEY, () => NOW);
  assert(none.load() === null, 'with no storage nothing loads');
  assert(none.save({ a: 'x' }, null) === false, 'nothing can be saved, which save says');
  none.remove();
  console.log('remove deletes the key; a store over no storage is inert and never throws');
}

function testFormatSavedAt(): void {
  assert(formatSavedAt(new Date(2026, 11, 22, 14, 5).getTime()) === '12/22 14:05', 'month/day are unpadded, time is HH:MM');
  assert(formatSavedAt(new Date(2026, 0, 5, 9, 3).getTime()) === '1/5 09:03', 'a single-digit month, day and hour: 1/5 09:03');
  assert(formatSavedAt(new Date(2026, 9, 10, 0, 0).getTime()) === '10/10 00:00', 'midnight is 00:00');
  assert(formatSavedAt(new Date(2026, 11, 31, 23, 59).getTime()) === '12/31 23:59', 'the last minute of the year');
  console.log('formatSavedAt writes local M/D HH:MM');
}

try {
  testLoadRejectsForeignData();
  testSaveRoundTrip();
  testEmptyDraftRemovesTheKey();
  testSaveReportsRefusal();
  testRemoveAndNoStorage();
  testFormatSavedAt();
  console.log('drafts.test: all passed');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
