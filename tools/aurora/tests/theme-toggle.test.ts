import assert from 'node:assert/strict';
import { createElement, StrictMode, act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';

const win = new Window({ url: 'http://localhost/' });
for (const [name, value] of Object.entries({ window: win, document: win.document, navigator: win.navigator, HTMLElement: win.HTMLElement, Element: win.Element, Node: win.Node, IS_REACT_ACT_ENVIRONMENT: true })) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
// The bare `localStorage` of a browser, whatever a scenario has put on `window`.
Object.defineProperty(globalThis, 'localStorage', { get: () => win.localStorage, configurable: true });
const doc = win.document as unknown as Document;
const realStorage = win.localStorage;

// The OS's colour scheme as a test sets it, and whoever listens for it to change.
let osDark = false;
let listenersAdded = 0;
const listeners = new Set<() => void>();
function fakeMatchMedia(query: string) {
  assert.equal(query, '(prefers-color-scheme: dark)');
  return {
    get matches() { return osDark; },
    addEventListener: (type: string, listener: () => void) => {
      assert.equal(type, 'change');
      listenersAdded += 1;
      listeners.add(listener);
    },
    removeEventListener: (type: string, listener: () => void) => {
      assert.equal(type, 'change');
      listeners.delete(listener);
    },
  };
}
async function setOsDark(dark: boolean) {
  osDark = dark;
  await act(async () => listeners.forEach((listener) => listener()));
}

/** A localStorage that is `denied`, and throws on both calls, or `full`, and throws only when it is written. */
function brokenStorage(how: 'denied' | 'full') {
  return {
    getItem: (key: string) => {
      if (how === 'denied') throw new Error('SecurityError');
      return realStorage.getItem(key);
    },
    setItem: () => { throw new Error('QuotaExceededError'); },
  };
}

interface PageOptions {
  /** What localStorage holds under `theme`, or null for nothing. */
  stored?: string | null;
  os?: 'light' | 'dark';
  /** The class on `<html>` before the control mounts, as the detector in index.html leaves it. */
  startDark?: boolean;
  storage?: unknown;
  /** `null` for a window that has none. */
  matchMedia?: unknown;
}

let pages = 0;

/**
 * A page of its own: a fresh copy of the module, so that it reads the choice anew, with the control twice, as the top
 * bar and the 選單 sheet show it, under StrictMode, which mounts everything twice.
 */
async function openPage({ stored = null, os = 'light', startDark = false, storage = realStorage, matchMedia = fakeMatchMedia }: PageOptions = {}) {
  doc.documentElement.classList.toggle('dark', startDark);
  realStorage.clear();
  if (stored !== null) realStorage.setItem('theme', stored);
  osDark = os === 'dark';
  listenersAdded = 0;
  Object.defineProperty(win, 'localStorage', { configurable: true, writable: true, value: storage });
  Object.defineProperty(win, 'matchMedia', { configurable: true, writable: true, value: matchMedia });
  pages += 1;
  const { default: ThemeToggle } = (await import(`../src/components/ThemeToggle?page=${pages}`)) as typeof import('../src/components/ThemeToggle');

  const container = doc.body.appendChild(doc.createElement('div'));
  const root = createRoot(container);
  const show = async (copies: number) => act(async () => root.render(
    createElement(StrictMode, null, ...Array.from({ length: copies }, (_, copy) => createElement(ThemeToggle, { key: copy }))),
  ));
  await show(2);

  const groups = () => Array.from(container.querySelectorAll('[role="group"]'));
  return {
    groups,
    /** Shows the control this many times. */
    show,
    /** The labels of the pressed buttons, copy by copy. */
    pressed: () => groups().map((group) => Array.from(group.querySelectorAll('button[aria-pressed="true"]'), (button) => button.getAttribute('aria-label'))),
    press: async (label: string, copy = 0) => {
      const button = groups()[copy]?.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
      assert.ok(button, `copy ${copy} has a button ${label}`);
      await act(async () => button.click());
    },
    isDark: () => doc.documentElement.classList.contains('dark'),
    stored: () => realStorage.getItem('theme'),
    close: async () => {
      await act(async () => root.unmount());
      container.remove();
      assert.equal(listeners.size, 0, 'no listener is left once the last copy is gone');
    },
  };
}

const both = (label: string) => [[label], [label]];

async function testDrawsTheShellsControl() {
  const page = await openPage();
  assert.equal(page.groups().length, 2, 'each copy is a group of buttons');
  const [group] = page.groups();
  assert.equal(group.className, 'seg theme-seg');
  assert.equal(group.getAttribute('aria-label'), '主題');
  const buttons = Array.from(group.querySelectorAll('button'));
  assert.deepEqual(buttons.map((button) => button.getAttribute('aria-label')), ['淺色', '深色', '系統']);
  assert.deepEqual(buttons.map((button) => button.getAttribute('data-theme-choice')), ['light', 'dark', 'system']);
  assert.deepEqual(buttons.map((button) => button.getAttribute('type')), ['button', 'button', 'button']);
  assert.ok(buttons.every((button) => button.querySelector('svg[aria-hidden="true"]')), 'each button shows an icon that is hidden from a screen reader');
  await page.close();
}

async function testThreeStates() {
  const page = await openPage();
  assert.deepEqual(page.pressed(), both('系統'), 'with nothing stored the choice is system');
  assert.equal(page.isDark(), false);

  await page.press('深色');
  assert.equal(page.isDark(), true);
  assert.equal(page.stored(), 'dark');
  assert.deepEqual(page.pressed(), both('深色'), 'every copy shows the choice');

  await page.press('淺色', 1);
  assert.equal(page.isDark(), false);
  assert.equal(page.stored(), 'light');
  assert.deepEqual(page.pressed(), both('淺色'));

  await setOsDark(true);
  assert.equal(page.isDark(), false, 'light stays light on a dark OS');
  await page.press('系統');
  assert.equal(page.isDark(), true, 'system takes the OS as it is now');
  assert.equal(page.stored(), 'system');
  assert.deepEqual(page.pressed(), both('系統'));
  await page.close();
}

async function testSystemFollowsTheOs() {
  const page = await openPage({ stored: 'system', os: 'dark', startDark: true });
  assert.equal(page.isDark(), true);
  await setOsDark(false);
  assert.equal(page.isDark(), false, 'the OS turns light');
  await setOsDark(true);
  assert.equal(page.isDark(), true, 'and dark again');

  await page.press('淺色');
  await setOsDark(false);
  await setOsDark(true);
  assert.equal(page.isDark(), false, 'a choice of light does not follow the OS');
  await page.press('深色');
  await setOsDark(false);
  assert.equal(page.isDark(), true, 'nor does dark');
  await page.close();
}

async function testAppliesTheStoredChoiceAtTheStart() {
  const cases = [
    { stored: null, os: 'light', startDark: false, dark: false, label: '系統' },
    { stored: null, os: 'dark', startDark: false, dark: true, label: '系統' },
    { stored: 'system', os: 'dark', startDark: false, dark: true, label: '系統' },
    { stored: 'sepia', os: 'dark', startDark: false, dark: true, label: '系統' },
    { stored: 'light', os: 'dark', startDark: true, dark: false, label: '淺色' },
    { stored: 'dark', os: 'light', startDark: false, dark: true, label: '深色' },
  ] as const;
  for (const { stored, os, startDark, dark, label } of cases) {
    const what = `stored ${stored ?? 'nothing'} on a ${os} OS`;
    const page = await openPage({ stored, os, startDark });
    assert.equal(page.isDark(), dark, `${what}: html.dark`);
    assert.deepEqual(page.pressed(), both(label), what);
    assert.equal(page.stored(), stored, `${what}: starting writes nothing`);
    await page.close();
  }
}

async function testKeepsWorkingWithoutStorage() {
  // The detector in index.html gave up as well, so the class is not there yet on a dark OS.
  const denied = await openPage({ os: 'dark', storage: brokenStorage('denied') });
  assert.equal(denied.isDark(), true, 'system takes the OS');
  await denied.press('淺色');
  assert.equal(denied.isDark(), false, 'a press works with no storage');
  assert.deepEqual(denied.pressed(), both('淺色'));
  await denied.press('系統');
  assert.equal(denied.isDark(), true, 'the page takes the OS again');
  await setOsDark(false);
  assert.equal(denied.isDark(), false, 'system still follows the OS');
  await denied.close();

  // A full storage still answers with the old value; the page keeps what was picked.
  const full = await openPage({ stored: 'light', storage: brokenStorage('full') });
  await full.press('深色');
  assert.equal(full.isDark(), true, 'the pick wins over the value that storage still holds');
  assert.deepEqual(full.pressed(), both('深色'));
  await full.show(1);
  await full.show(2);
  assert.deepEqual(full.pressed(), both('深色'), 'a copy that mounts later shows the page\'s choice, not the stored one');
  await full.close();
}

async function testKeepsOneListener() {
  const page = await openPage({ os: 'dark' });
  assert.ok(listenersAdded >= 2, 'StrictMode mounted, unmounted and mounted again');
  assert.equal(listeners.size, 1, 'one listener for both copies');
  await page.show(1);
  assert.equal(listeners.size, 1, 'and still one while a copy is left');
  await setOsDark(false);
  assert.equal(page.isDark(), false);
  await page.close();
}

async function testWorksWithoutMatchMedia() {
  const page = await openPage({ os: 'dark', matchMedia: null });
  assert.equal(page.isDark(), false, 'with no matchMedia the OS reads as light');
  await page.press('深色');
  assert.equal(page.isDark(), true);
  await page.press('系統');
  assert.equal(page.isDark(), false, 'system reads as light too');
  await page.close();
}

async function main(): Promise<void> {
  await testDrawsTheShellsControl();
  await testThreeStates();
  await testSystemFollowsTheOs();
  await testAppliesTheStoredChoiceAtTheStart();
  await testKeepsWorkingWithoutStorage();
  await testKeepsOneListener();
  await testWorksWithoutMatchMedia();
  console.log('✓ the theme control keeps light, dark and system, follows the OS in system, and works without storage');
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
