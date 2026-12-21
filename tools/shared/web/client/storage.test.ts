import { STORAGE_JS } from './storage';

declare const process: { exitCode?: number };

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

/** Evaluates a client module the way the page does and hands back the named top-level functions. */
const load = <T>(src: string, names: string[]): T =>
  new Function(`${src}\nreturn {${names.join(',')}};`)() as T;

interface PrismStorage {
  get(key: string): string | null;
  set(key: string, value: string): boolean;
  remove(key: string): void;
}

const { openStorage } = load<{ openStorage(win: unknown): PrismStorage | null }>(STORAGE_JS, ['openStorage']);

/** A Map-backed stand-in for window.localStorage. */
function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string): string | null => (data.has(key) ? (data.get(key) as string) : null),
    setItem: (key: string, value: string): void => {
      data.set(key, String(value));
    },
    removeItem: (key: string): void => {
      data.delete(key);
    },
  };
}

function mustOpen(win: unknown): PrismStorage {
  const storage = openStorage(win);
  if (storage === null) {
    throw new Error('openStorage returned null for a working localStorage');
  }
  return storage;
}

function testOpenStorageIsNullWhenAccessThrows(): void {
  const win = {};
  Object.defineProperty(win, 'localStorage', {
    get(): never {
      throw new Error('SecurityError');
    },
  });
  assert(openStorage(win) === null, 'a localStorage getter that throws gives null');
  assert(openStorage({}) === null, 'a window with no localStorage at all gives null');
  console.log('openStorage is null when reading localStorage throws');
}

function testOpenStorageIsNullWhenTheProbeThrows(): void {
  const win = {
    localStorage: {
      ...memoryStorage(),
      setItem(): void {
        throw new Error('QuotaExceededError');
      },
    },
  };
  assert(openStorage(win) === null, 'a storage that refuses even the probe write gives null');
  console.log('openStorage is null when the probe write throws');
}

function testSetReportsQuotaWithoutThrowing(): void {
  const backing = memoryStorage();
  let writes = 0;
  const win = {
    localStorage: {
      ...backing,
      setItem(key: string, value: string): void {
        writes += 1;
        if (writes > 1) {
          throw new Error('QuotaExceededError');
        }
        backing.setItem(key, value);
      },
    },
  };
  const storage = mustOpen(win);
  assert(storage.set('k', 'v') === false, 'set reports a write that fails after the probe as false, without throwing');
  assert(storage.get('k') === null, 'the refused value is not readable');
  console.log('set reports quota as false without throwing');
}

function testGetAndRemoveSwallowLaterFailures(): void {
  const backing = memoryStorage();
  let broken = false;
  const win = {
    localStorage: {
      ...backing,
      getItem(key: string): string | null {
        if (broken) {
          throw new Error('SecurityError');
        }
        return backing.getItem(key);
      },
      removeItem(key: string): void {
        if (broken) {
          throw new Error('SecurityError');
        }
        backing.removeItem(key);
      },
    },
  };
  const storage = mustOpen(win);
  assert(storage.set('k', 'v') === true, 'the write succeeds while storage works');
  broken = true;
  assert(storage.get('k') === null, 'get reads null, not an exception, once storage breaks');
  storage.remove('k');
  console.log('get and remove do not throw once storage breaks');
}

function testRoundTrip(): void {
  const backing = memoryStorage();
  const storage = mustOpen({ localStorage: backing });
  assert(storage.get('k') === null, 'a missing key reads as null');
  assert(storage.set('k', 'v') === true, 'set reports success');
  assert(storage.get('k') === 'v', 'get returns what set stored');
  assert(backing.data.get('k') === 'v', 'the value sits in localStorage under the key as given, unprefixed');
  storage.remove('k');
  assert(storage.get('k') === null, 'remove deletes the key');
  assert(backing.data.size === 0, 'the probe leaves nothing behind');
  console.log('openStorage round-trips set, get and remove');
}

try {
  testOpenStorageIsNullWhenAccessThrows();
  testOpenStorageIsNullWhenTheProbeThrows();
  testSetReportsQuotaWithoutThrowing();
  testGetAndRemoveSwallowLaterFailures();
  testRoundTrip();
  console.log('storage.test: all passed');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
