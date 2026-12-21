import { PUBLIC_THEME_DETECT_SCRIPT, THEME_JS } from './theme';

declare const process: { exitCode?: number };

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

/** Evaluates a client module the way the page does and hands back the named top-level functions. */
const load = <T>(src: string, names: string[]): T =>
  new Function(`${src}\nreturn {${names.join(',')}};`)() as T;

type ThemeChoice = 'light' | 'dark' | 'system';

interface ThemeStorage {
  get(key: string): string | null;
  set(key: string, value: string): boolean;
  remove(key: string): void;
}

const { readThemeChoice, isDarkFor, initThemeControl } = load<{
  readThemeChoice(storage: ThemeStorage | null): ThemeChoice;
  isDarkFor(choice: string, prefersDark: boolean): boolean;
  initThemeControl(win: unknown, doc: unknown, storage: ThemeStorage | null): void;
}>(THEME_JS, ['readThemeChoice', 'isDarkFor', 'initThemeControl']);

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** A storage whose only key is `theme`, holding `value`; `writes` records what is stored into it. */
function storageHolding(value: string | null) {
  const writes: Array<[string, string]> = [];
  const storage: ThemeStorage = {
    get: (key) => (key === 'theme' ? value : null),
    set: (key, next) => {
      writes.push([key, next]);
      return true;
    },
    remove: () => {},
  };
  return Object.assign(storage, { writes });
}

function testReadThemeChoice(): void {
  assert(readThemeChoice(null) === 'system', 'no storage means system');
  for (const choice of ['light', 'dark', 'system'] as const) {
    assert(readThemeChoice(storageHolding(choice)) === choice, `a stored ${choice} is kept`);
  }
  assert(readThemeChoice(storageHolding('sepia')) === 'system', 'an unknown stored value means system');
  assert(readThemeChoice(storageHolding(null)) === 'system', 'a missing value means system');
  console.log('readThemeChoice keeps light, dark and system and maps everything else to system');
}

function testIsDarkFor(): void {
  assert(isDarkFor('dark', false) === true, 'dark is dark on a light OS');
  assert(isDarkFor('dark', true) === true, 'dark is dark on a dark OS');
  assert(isDarkFor('light', true) === false, 'light is light on a dark OS');
  assert(isDarkFor('light', false) === false, 'light is light on a light OS');
  assert(isDarkFor('system', true) === true, 'system follows a dark OS');
  assert(isDarkFor('system', false) === false, 'system follows a light OS');
  assert(isDarkFor('sepia', true) === true, 'an unknown choice follows the OS, as the detector does');
  assert(isDarkFor('sepia', false) === false, 'an unknown choice on a light OS is light');
  console.log('isDarkFor pins light and dark and lets everything else follow the OS');
}

/** Runs the detector with stubs for the three globals it reads; returns the classes it added. */
function runDetectScript(localStorage: unknown, osDark: boolean): string[] {
  const added: string[] = [];
  const win = {
    matchMedia: (query: string) => ({ matches: query === '(prefers-color-scheme:dark)' && osDark }),
  };
  const doc = {
    documentElement: {
      classList: {
        add: (name: string): void => {
          added.push(name);
        },
      },
    },
  };
  new Function('localStorage', 'window', 'document', PUBLIC_THEME_DETECT_SCRIPT)(localStorage, win, doc);
  return added;
}

function testDetectScriptMatrix(): void {
  for (const stored of ['light', 'dark', 'system', null, 'sepia']) {
    for (const osDark of [true, false]) {
      const localStorage = { getItem: (key: string) => (key === 'theme' ? stored : null) };
      const added = runDetectScript(localStorage, osDark);
      const expectDark = stored === 'dark' || (stored !== 'light' && osDark);
      assert(
        added.join() === (expectDark ? 'dark' : ''),
        `stored ${String(stored)} on a ${osDark ? 'dark' : 'light'} OS: expected ${expectDark ? 'html.dark' : 'no class'}, got [${added.join()}]`,
      );
    }
  }
  for (const osDark of [true, false]) {
    const throwing = {
      getItem: (): never => {
        throw new Error('SecurityError');
      },
    };
    assert(runDetectScript(throwing, osDark).length === 0, 'a throwing localStorage adds no class and does not throw');
  }
  console.log('the detector adds html.dark exactly for dark, or for anything but light on a dark OS');
}

function testDetectScriptIsExactlyThePlannedText(): void {
  assert(
    PUBLIC_THEME_DETECT_SCRIPT ===
      "(function(){try{var t=localStorage.getItem('theme');var d=window.matchMedia('(prefers-color-scheme:dark)').matches;if(t==='dark'||(t!=='light'&&d))document.documentElement.classList.add('dark')}catch(e){}})()",
    'the detector text is the planned one, byte for byte',
  );
  assert(!PUBLIC_THEME_DETECT_SCRIPT.includes('<script'), 'the detector is script body only; the shell wraps it');
  console.log('PUBLIC_THEME_DETECT_SCRIPT is the planned text');
}

// initThemeControl against hand-rolled stand-ins for the few DOM members it touches. They reach what
// a real DOM would not: a window with no matchMedia, and the legacy MediaQueryList API.

interface FakeButton {
  pressed(): string | null;
  click(): void;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  addEventListener(type: string, listener: () => void): void;
}

function fakeButton(choice: string): FakeButton {
  const attributes = new Map<string, string>([['data-theme-choice', choice]]);
  const clicks: Array<() => void> = [];
  return {
    pressed: () => attributes.get('aria-pressed') ?? null,
    click: () => {
      for (const listener of clicks) {
        listener();
      }
    },
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute: (name, value) => {
      attributes.set(name, value);
    },
    addEventListener: (type, listener) => {
      if (type === 'click') {
        clicks.push(listener);
      }
    },
  };
}

function fakeDocument(buttons: FakeButton[], startDark = false) {
  const classes = new Set<string>(startDark ? ['dark'] : []);
  return {
    isDark: () => classes.has('dark'),
    doc: {
      documentElement: {
        classList: {
          add: (name: string): void => {
            classes.add(name);
          },
          remove: (name: string): void => {
            classes.delete(name);
          },
        },
      },
      querySelectorAll: (selector: string) => (selector === 'button[data-theme-choice]' ? buttons : []),
    },
  };
}

type MediaListener = (event: { matches: boolean }) => void;

function fakeMatchMedia(api: 'addEventListener' | 'addListener' | 'both', startDark = false) {
  const listeners: MediaListener[] = [];
  const queries: string[] = [];
  const list: Record<string, unknown> = { matches: startDark };
  if (api !== 'addListener') {
    list.addEventListener = (type: string, listener: MediaListener): void => {
      if (type === 'change') {
        listeners.push(listener);
      }
    };
  }
  if (api !== 'addEventListener') {
    list.addListener = (listener: MediaListener): void => {
      listeners.push(listener);
    };
  }
  return {
    win: {
      matchMedia: (query: string) => {
        queries.push(query);
        return list;
      },
    },
    queries,
    listenerCount: () => listeners.length,
    /** The OS changes: the query answers the new value, then the listeners hear it. */
    setDark(dark: boolean): void {
      list.matches = dark;
      for (const listener of listeners) {
        listener({ matches: dark });
      }
    },
  };
}

function testInitThemeControlWorksWithoutMatchMediaOrStorage(): void {
  const [light, dark, system, unknown] = ['light', 'dark', 'system', 'sepia'].map(fakeButton);
  const page = fakeDocument([light, dark, system, unknown]);
  initThemeControl({}, page.doc, null);
  assert(
    system.pressed() === 'true' && light.pressed() === 'false' && dark.pressed() === 'false',
    'with no storage and no matchMedia the choice is system',
  );
  assert(unknown.pressed() === 'false', 'a button with an unknown choice is never pressed');
  assert(!page.isDark(), 'with no matchMedia the OS reads as light, so the page starts light');

  dark.click();
  assert(page.isDark(), 'a click still switches the page to dark');
  assert(dark.pressed() === 'true' && system.pressed() === 'false' && light.pressed() === 'false', 'and moves aria-pressed');
  unknown.click();
  assert(page.isDark() && dark.pressed() === 'true', 'a click on a button with an unknown choice changes nothing');
  light.click();
  assert(!page.isDark(), 'a click on light switches it back');
  dark.click();
  system.click();
  assert(!page.isDark(), 'system with no matchMedia reads as a light OS');
  console.log('initThemeControl works with no matchMedia and no storage');
}

function testClicksStoreTheChoice(): void {
  const storage = storageHolding('dark');
  const [light, dark, system, unknown] = ['light', 'dark', 'system', 'sepia'].map(fakeButton);
  const page = fakeDocument([light, dark, system, unknown], true);
  initThemeControl({}, page.doc, storage);
  assert(
    dark.pressed() === 'true' && light.pressed() === 'false' && system.pressed() === 'false',
    'the stored choice is the one shown pressed',
  );
  assert(storage.writes.length === 0, 'starting up writes nothing');
  light.click();
  system.click();
  unknown.click();
  assert(
    JSON.stringify(storage.writes) === JSON.stringify([['theme', 'light'], ['theme', 'system']]),
    'each click stores its choice under theme, and a button with an unknown choice stores nothing',
  );
  console.log('initThemeControl stores the clicked choice under theme');
}

function testInitAppliesTheOsWhenStorageCouldNotBeRead(): void {
  // What the page looks like when the detector gave up on a throwing localStorage: no storage, no
  // class yet, and an OS that prefers dark.
  const media = fakeMatchMedia('addEventListener', true);
  const [light, dark, system] = ['light', 'dark', 'system'].map(fakeButton);
  const page = fakeDocument([light, dark, system]);
  assert(!page.isDark(), 'the page starts with no dark class');
  initThemeControl(media.win, page.doc, null);
  assert(page.isDark(), 'system on a dark OS puts the class on at start, with no click');
  assert(
    system.pressed() === 'true' && light.pressed() === 'false' && dark.pressed() === 'false',
    'and 系統 is the button shown pressed',
  );
  console.log('initThemeControl puts the class on at start when there is no storage and the OS is dark');
}

function testInitKeepsAStoredLightOnADarkOs(): void {
  for (const startDark of [false, true]) {
    const media = fakeMatchMedia('addEventListener', true);
    const [light, dark, system] = ['light', 'dark', 'system'].map(fakeButton);
    const page = fakeDocument([light, dark, system], startDark);
    initThemeControl(media.win, page.doc, storageHolding('light'));
    assert(
      !page.isDark(),
      `a stored light on a dark OS leaves no dark class, ${startDark ? 'removing one that was there' : 'adding none'}`,
    );
    assert(
      light.pressed() === 'true' && dark.pressed() === 'false' && system.pressed() === 'false',
      'and 淺色 is the button shown pressed',
    );
  }
  console.log('initThemeControl keeps a stored light on a dark OS');
}

function testInitThemeControlFollowsTheOsThroughEitherListenerApi(): void {
  for (const api of ['addEventListener', 'addListener', 'both'] as const) {
    const media = fakeMatchMedia(api);
    const page = fakeDocument([]);
    initThemeControl(media.win, page.doc, null);
    assert(!page.isDark(), `${api}: a light OS leaves the page light at start`);
    assert(media.listenerCount() === 1, `${api}: exactly one change listener is registered`);
    assert(media.queries.every((query) => query === DARK_QUERY), `${api}: only the dark scheme query is asked for`);
    media.setDark(true);
    assert(page.isDark(), `${api}: the system choice follows the OS to dark`);
    media.setDark(false);
    assert(!page.isDark(), `${api}: and back to light`);
  }
  console.log('initThemeControl follows the OS through addEventListener, falling back to addListener');
}

function testAPinnedChoiceIgnoresTheOs(): void {
  for (const pinned of ['light', 'dark'] as const) {
    const media = fakeMatchMedia('addEventListener');
    const page = fakeDocument([], pinned === 'dark');
    initThemeControl(media.win, page.doc, storageHolding(pinned));
    media.setDark(pinned === 'light');
    assert(page.isDark() === (pinned === 'dark'), `a stored ${pinned} stays ${pinned} when the OS flips`);
  }

  // A click pins the choice for the life of the page even where nothing can remember it.
  const media = fakeMatchMedia('addEventListener');
  const [light, dark, system] = ['light', 'dark', 'system'].map(fakeButton);
  const page = fakeDocument([light, dark, system]);
  initThemeControl(media.win, page.doc, null);
  dark.click();
  media.setDark(false);
  assert(page.isDark(), 'a click on dark holds against a light OS, with no storage to remember it');
  light.click();
  media.setDark(true);
  assert(!page.isDark(), 'a click on light holds against a dark OS');
  system.click();
  assert(page.isDark(), 'a click on system takes the OS as it is now');
  media.setDark(false);
  assert(!page.isDark(), 'and follows it from then on');
  console.log('initThemeControl follows the OS only while the choice is system');
}

try {
  testReadThemeChoice();
  testIsDarkFor();
  testDetectScriptMatrix();
  testDetectScriptIsExactlyThePlannedText();
  testInitThemeControlWorksWithoutMatchMediaOrStorage();
  testClicksStoreTheChoice();
  testInitAppliesTheOsWhenStorageCouldNotBeRead();
  testInitKeepsAStoredLightOnADarkOs();
  testInitThemeControlFollowsTheOsThroughEitherListenerApi();
  testAPinnedChoiceIgnoresTheOs();
  console.log('client/theme.test: all passed');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
