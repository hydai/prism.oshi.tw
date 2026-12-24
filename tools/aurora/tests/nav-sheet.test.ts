import assert from 'node:assert/strict';
import { createElement, StrictMode, act } from 'react';
import { Window } from 'happy-dom';

// A phone's window. Links are not followed: the test reads whether a press on one was cancelled.
const win = new Window({
  url: 'http://localhost/',
  width: 390,
  height: 844,
  settings: { navigation: { disableMainFrameNavigation: true, disableFallbackToSetURL: true } },
});
for (const [name, value] of Object.entries({ window: win, document: win.document, navigator: win.navigator, localStorage: win.localStorage, HTMLElement: win.HTMLElement, Element: win.Element, Node: win.Node, IS_REACT_ACT_ENVIRONMENT: true })) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
// happy-dom's own matchMedia listens to the window's resize for the theme control, which would be counted below.
Object.defineProperty(win, 'matchMedia', { configurable: true, value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
// Loaded only now: react-dom decides once, when it is first evaluated, whether a DOM exists.
const { createRoot } = await import('react-dom/client');
const { default: AuroraTopBar } = await import('../src/components/AuroraTopBar');
const doc = win.document as unknown as Document;

// The sheet listens on the document and the window while it is open: counted here, so that none can stay behind.
const listening = new Set<unknown>();
for (const [target, types] of [[doc, ['keydown', 'focusin']], [win, ['resize', 'blur']]] as const) {
  const add = target.addEventListener.bind(target) as (type: string, listener: unknown, options?: unknown) => void;
  const remove = target.removeEventListener.bind(target) as typeof add;
  Object.assign(target, {
    addEventListener: (type: string, listener: unknown, options?: unknown) => {
      if ((types as readonly string[]).includes(type)) listening.add(listener);
      add(type, listener, options);
    },
    removeEventListener: (type: string, listener: unknown, options?: unknown) => {
      if ((types as readonly string[]).includes(type)) listening.delete(listener);
      remove(type, listener, options);
    },
  });
}

/** The bar above a page with a field and a button, under StrictMode, which mounts every effect twice. */
async function openPage() {
  const container = doc.body.appendChild(doc.createElement('div'));
  const root = createRoot(container);
  await act(async () => root.render(createElement(StrictMode, null,
    createElement(AuroraTopBar),
    createElement('main', null, createElement('input', { id: 'field' })),
  )));
  const find = <T extends Element = HTMLElement>(selector: string): T => {
    const found = container.querySelector<T>(selector);
    assert.ok(found, `the page has ${selector}`);
    return found;
  };
  const menu = find<HTMLButtonElement>('button.menu-btn');
  // What each focus() on 選單 was asked for: the bar is sticky, so returning there must not scroll the page.
  const menuFocus: unknown[] = [];
  const focus = menu.focus.bind(menu);
  menu.focus = (options?: FocusOptions) => {
    menuFocus.push(options);
    focus(options);
  };
  const sheet = find('#nav-sheet');
  return {
    container,
    find,
    menu,
    sheet,
    menuFocus,
    field: find<HTMLInputElement>('#field'),
    layer: () => container.querySelector<HTMLElement>('[data-testid="nav-sheet-layer"]'),
    isOpen: () => !sheet.hidden,
    click: (element: HTMLElement) => act(async () => element.click()),
    focusOn: (element: HTMLElement) => act(async () => element.focus()),
    /** Whether the key's default action was taken away. */
    key: async (key: string) => {
      const event = new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }) as unknown as Event;
      await act(async () => { (doc.activeElement ?? doc.body).dispatchEvent(event); });
      return event.defaultPrevented;
    },
    close: async () => {
      await act(async () => root.unmount());
      container.remove();
      assert.equal(listening.size, 0, 'no listener is left once the bar is gone');
    },
  };
}

const RETURNED = [{ preventScroll: true }];

// Elements are compared by identity inside assert.ok: assert.equal would print both on a failure, and Node takes
// minutes to print an element of happy-dom, with the whole window behind it.
const focusIsOn = (element: Element | null, message: string) =>
  assert.ok(doc.activeElement === element, `${message} (the focus is on ${doc.activeElement?.outerHTML.slice(0, 80)})`);

async function testClosedUntilAsked() {
  const page = await openPage();
  assert.equal(page.isOpen(), false);
  assert.equal(page.menu.getAttribute('aria-expanded'), 'false');
  assert.equal(page.menu.getAttribute('aria-controls'), page.sheet.id);
  assert.ok(!page.layer(), 'nothing lies over the page');
  assert.equal(listening.size, 0, 'and nothing listens');
  await page.close();
}

async function testOpening() {
  const page = await openPage();
  await page.click(page.menu);
  assert.equal(page.isOpen(), true);
  assert.equal(page.menu.getAttribute('aria-expanded'), 'true');
  focusIsOn(page.sheet.querySelector('nav a'), 'the focus is on the first link');
  const layer = page.layer();
  assert.ok(layer, 'a layer lies between the page and the sheet');
  assert.equal(layer.getAttribute('aria-hidden'), 'true');
  assert.equal(layer.hasAttribute('tabindex'), false, 'and it is not in the tab order');
  assert.ok(listening.size > 0);
  await page.close();
}

async function testMenuButtonCloses() {
  const page = await openPage();
  await page.click(page.menu);
  await page.click(page.menu);
  assert.equal(page.isOpen(), false);
  assert.equal(page.menu.getAttribute('aria-expanded'), 'false');
  assert.ok(!page.layer());
  focusIsOn(page.menu, '選單 has the focus back');
  assert.deepEqual(page.menuFocus, RETURNED);
  assert.equal(listening.size, 0);
  await page.close();
}

async function testEscapeClosesFromAnywhere() {
  const page = await openPage();
  const places: Array<[string, () => Promise<unknown>]> = [
    ['a link', async () => {}],
    ['the theme control', () => page.focusOn(page.sheet.querySelector<HTMLElement>('button[aria-label="深色"]')!)],
    ['選單', () => page.focusOn(page.menu)],
    ['nothing', () => act(async () => (doc.activeElement as HTMLElement).blur())],
  ];
  for (const [where, moveThere] of places) {
    await page.click(page.menu);
    await moveThere();
    page.menuFocus.length = 0;
    assert.equal(await page.key('a'), false);
    assert.equal(page.isOpen(), true, `another key from ${where} leaves it open`);
    // Taken, so that a question on the page, which hears it too, leaves it alone.
    assert.equal(await page.key('Escape'), true, `Escape from ${where} is the sheet's`);
    assert.equal(page.isOpen(), false, `Escape from ${where}`);
    focusIsOn(page.menu, `Escape from ${where}`);
    assert.deepEqual(page.menuFocus, RETURNED);
    assert.equal(listening.size, 0);
  }
  await page.focusOn(page.field);
  assert.equal(await page.key('Escape'), false, 'closed, the sheet takes no Escape');
  focusIsOn(page.field, 'Escape with the sheet closed moves nothing');
  await page.close();
}

async function testPressOnTheDimmedPage() {
  const page = await openPage();
  await page.click(page.menu);
  await page.click(page.layer()!);
  assert.equal(page.isOpen(), false);
  focusIsOn(page.menu, 'a press on the page returns the focus');
  assert.deepEqual(page.menuFocus, RETURNED);
  await page.close();
}

// The bar lies above the layer, so a press on it has to be caught there: it only closes the sheet.
async function testPressOnTheBar() {
  const page = await openPage();
  const press = async (element: HTMLElement) => {
    const pointerdown = new win.PointerEvent('pointerdown', { bubbles: true, cancelable: true }) as unknown as Event;
    const click = new win.MouseEvent('click', { bubbles: true, cancelable: true }) as unknown as Event;
    await act(async () => {
      element.dispatchEvent(pointerdown);
      element.dispatchEvent(click);
    });
    return { pointerdown: pointerdown.defaultPrevented, click: click.defaultPrevented };
  };
  for (const selector of ['a.wordmark', 'header.topbar']) {
    await page.click(page.menu);
    page.menuFocus.length = 0;
    assert.deepEqual(await press(page.find(selector)), { pointerdown: true, click: true }, `${selector}: the focus does not move and no link is followed`);
    assert.equal(page.isOpen(), false, selector);
    focusIsOn(page.menu, selector);
    assert.deepEqual(page.menuFocus, RETURNED);
  }
  assert.deepEqual(await press(page.find('a.wordmark')), { pointerdown: false, click: false }, 'closed, the bar is left alone');

  // 選單 toggles as ever: its own press is not held back.
  await page.click(page.menu);
  assert.equal((await press(page.menu)).pointerdown, false);
  assert.equal(page.isOpen(), false);
  await page.close();
}

async function testFocusThatLeaves() {
  const page = await openPage();
  await page.click(page.menu);
  for (const inside of [
    page.sheet.querySelectorAll<HTMLElement>('nav a')[1],
    page.sheet.querySelector<HTMLElement>('button[aria-label="淺色"]')!,
    page.sheet.querySelector<HTMLElement>('a.btn')!,
    page.menu,
  ]) {
    await page.focusOn(inside);
    assert.equal(page.isOpen(), true, `focus on ${inside.outerHTML.slice(0, 60)} keeps it open`);
  }
  page.menuFocus.length = 0;
  await page.focusOn(page.field);
  assert.equal(page.isOpen(), false);
  focusIsOn(page.field, 'and the focus stays where it went');
  assert.deepEqual(page.menuFocus, []);
  await page.close();
}

// Tab into an iframe, such as YouTube's player, sends the page no focusin: only the window's blur, with the frame
// as the active element, in some browsers only once that event is over. Another app or tab blurs the window too, and
// leaves the active element where it was.
async function testFocusIntoAFrame() {
  const page = await openPage();
  const frame = doc.body.appendChild(doc.createElement('iframe'));
  const focusTheFrame = () => { Object.defineProperty(doc, 'activeElement', { configurable: true, get: () => frame }); };
  const leaveTheFrame = () => { delete (doc as { activeElement?: unknown }).activeElement; };
  const blurTheWindow = () => { win.dispatchEvent(new win.Event('blur')); };
  const oneTaskLater = () => new Promise<void>((resolve) => { setTimeout(resolve); });

  await page.click(page.menu);
  await act(async () => {
    blurTheWindow();
    await oneTaskLater();
  });
  assert.equal(page.isOpen(), true, 'another app taking the focus leaves it open');

  page.menuFocus.length = 0;
  await act(async () => {
    blurTheWindow();
    focusTheFrame();
    await oneTaskLater();
  });
  leaveTheFrame();
  assert.equal(page.isOpen(), false, 'the focus went into a frame');
  assert.deepEqual(page.menuFocus, [], 'and stays there');

  // The sheet closes before that, and another one opens, all in one task: act() without a wait does its work at once.
  await page.click(page.menu);
  act(() => {
    blurTheWindow();
    page.menu.click();
  });
  assert.equal(page.isOpen(), false);
  act(() => page.menu.click());
  focusTheFrame();
  await act(oneTaskLater);
  leaveTheFrame();
  assert.equal(page.isOpen(), true, 'a sheet that has gone looks at the focus no more');
  frame.remove();
  await page.close();
}

async function testWideningCloses() {
  const page = await openPage();
  await page.click(page.menu);
  page.menuFocus.length = 0;
  await act(async () => win.happyDOM.setViewport({ width: 859 }));
  assert.equal(page.isOpen(), true, '859 px is still below the breakpoint');
  await act(async () => win.happyDOM.setViewport({ width: 860 }));
  assert.equal(page.isOpen(), false);
  assert.ok(!page.layer());
  assert.deepEqual(page.menuFocus, [], 'no focus is moved');
  assert.equal(listening.size, 0);
  await act(async () => win.happyDOM.setViewport({ width: 390 }));
  await page.close();
}

async function testPressInsideIsNormal() {
  const page = await openPage();
  await page.click(page.menu);
  await page.click(page.sheet.querySelector<HTMLElement>('button[aria-label="深色"]')!);
  assert.equal(doc.documentElement.classList.contains('dark'), true, 'the theme control works in the sheet');
  assert.equal(page.isOpen(), true);
  const pointerdown = new win.PointerEvent('pointerdown', { bubbles: true, cancelable: true }) as unknown as Event;
  await act(async () => { page.sheet.querySelector('nav a')!.dispatchEvent(pointerdown); });
  assert.equal(pointerdown.defaultPrevented, false, 'a press on a link in the sheet is not held back');
  assert.equal(page.isOpen(), true);
  await page.close();
}

async function testUnmountWhileOpen() {
  const page = await openPage();
  await page.click(page.menu);
  assert.ok(listening.size > 0);
  await page.close();
}

async function main(): Promise<void> {
  await testClosedUntilAsked();
  await testOpening();
  await testMenuButtonCloses();
  await testEscapeClosesFromAnywhere();
  await testPressOnTheDimmedPage();
  await testPressOnTheBar();
  await testFocusThatLeaves();
  await testFocusIntoAFrame();
  await testWideningCloses();
  await testPressInsideIsNormal();
  await testUnmountWhileOpen();
  console.log('✓ the 選單 sheet opens and closes as on the other tools, and listens only while it is open');
}

main()
  .then(() => win.happyDOM.close())
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
