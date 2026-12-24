import assert from 'node:assert/strict';
import { createElement, act } from 'react';
import { Window } from 'happy-dom';

// The landing as a contributor uses it, in the whole app: a refused address, Enter, and a video that loads.
const win = new Window({ url: 'http://localhost/' });
for (const [name, value] of Object.entries({ window: win, document: win.document, navigator: win.navigator, localStorage: win.localStorage, HTMLElement: win.HTMLElement, Element: win.Element, Node: win.Node, IS_REACT_ACT_ENVIRONMENT: true })) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
// Nova's answers: the VTuber list, and nothing else that matters here.
globalThis.fetch = async (input) => new Response(
  JSON.stringify(String(input).endsWith('/vod/api/streamers') ? [{ slug: 'mizuki', display_name: 'Mizuki', avatar_url: '' }] : {}),
  { status: 200 },
);
// YouTube's player, standing in.
Object.assign(win, { YT: { Player: class { destroy() {} loadVideoById() {} } } });
// Loaded only now: react-dom decides once, when it is first evaluated, whether a DOM exists.
const { createRoot } = await import('react-dom/client');
const { App } = await import('../src/App');
const doc = win.document as unknown as Document;

const container = doc.body.appendChild(doc.createElement('div'));
const root = createRoot(container);
await act(async () => root.render(createElement(App)));

const get = <T extends Element = HTMLElement>(selector: string) => container.querySelector<T>(selector);
const field = () => get<HTMLInputElement>('[data-testid="vod-url-input"]')!;
const button = () => get<HTMLButtonElement>('[data-testid="load-video-button"]')!;
const message = () => get('[data-testid="url-error"]');
const workspace = () => get('[data-testid="aurora-workspace"]');

/** Types in the field as a browser does: React reads the value from its `input` event. */
async function type(text: string) {
  const setValue = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setValue.call(field(), text);
    field().dispatchEvent(new win.Event('input', { bubbles: true }) as unknown as Event);
  });
}

async function press(init: Record<string, unknown> = {}) {
  await act(async () => {
    field().focus();
    field().dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init }) as unknown as Event);
  });
}

// Elements are compared by identity inside assert.ok: assert.equal would print both on a failure, and Node takes
// minutes to print an element of happy-dom, with the whole window behind it.
const fieldHasFocus = (when: string) => assert.ok(doc.activeElement === field(), `the field has the focus ${when}`);

const BAD = 'not a video';
const REFUSAL = '請輸入有效的 YouTube 網址';

async function testRefusedAddressTakesTheFocus() {
  await type(BAD);
  await act(async () => button().focus());
  await act(async () => button().click());
  assert.equal(message()?.textContent, REFUSAL);
  assert.equal(message()?.getAttribute('role'), 'alert');
  assert.equal(field().getAttribute('aria-invalid'), 'true');
  assert.equal(field().getAttribute('aria-describedby'), message()?.id);
  fieldHasFocus('after a refusal');

  // The same address again: the same words, which are read out only as an alert of their own, and the field gets the
  // focus again.
  const first = message();
  await act(async () => button().focus());
  await act(async () => button().click());
  assert.equal(message()?.textContent, REFUSAL);
  assert.ok(message() !== first, 'a second refusal is a new alert');
  fieldHasFocus('after the same address is refused again');
  assert.ok(!workspace());
}

async function testTypingTakesTheMessageAway() {
  await type('https://youtu.be/');
  assert.ok(!message(), 'typing takes the message away');
  assert.equal(field().getAttribute('aria-invalid'), null);
  assert.equal(field().getAttribute('aria-describedby'), null);
}

async function testEnterLoadsUnlessItEndsAComposition() {
  await type(BAD);
  for (const [what, init] of [
    ['the Enter that ends a composition', { isComposing: true }],
    ["Safari's Enter after the composition", { keyCode: 229 }],
    ['a held Enter', { repeat: true }],
  ] as const) {
    await press(init);
    assert.ok(!message(), what);
  }
  await press();
  assert.equal(message()?.textContent, REFUSAL, 'Enter loads, and is refused as the button is');
  fieldHasFocus('after Enter');
}

async function testAValidAddressLoads() {
  await type('youtu.be/lq82_VSEUGo');
  await press();
  assert.ok(workspace(), 'the workspace is there');
  assert.ok(!message());
  assert.equal(container.querySelectorAll('h1').length, 1, 'one heading in the workspace');
  assert.ok(get('select[aria-label="選擇 VTuber"]'), 'and the picker is in its head');
}

await testRefusedAddressTakesTheFocus();
await testTypingTakesTheMessageAway();
await testEnterLoadsUnlessItEndsAComposition();
await testAValidAddressLoads();
await act(async () => root.unmount());
await win.happyDOM.close();
console.log('✓ a refused address says why and takes the focus, Enter loads outside an IME composition, and a good address opens the workspace');
