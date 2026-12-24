import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createElement, useEffect, act, type ComponentProps } from 'react';
import { Window } from 'happy-dom';

// What the page asks in place of the browser's own dialogs: a question that takes the focus on the safe answer, can be
// answered from anywhere with Escape, and gives the focus back; and never more than one of them.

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
const { default: ConfirmPopover, OpenQuestion } = await import('../src/components/ConfirmPopover');
const { useConfirm } = await import('../src/hooks/useConfirm');
const doc = win.document as unknown as Document;

type PopoverProps = ComponentProps<typeof ConfirmPopover>;
const CLEAR = { message: '確定要清除所有歌曲嗎？此操作無法復原。', confirmLabel: '清除', cancelLabel: '取消' };
const LEAVE = { message: '這份歌單沒有存進瀏覽器，換影片後就不見了。要換嗎？', confirmLabel: '換影片', cancelLabel: '取消' };

const question = () => doc.querySelector<HTMLElement>('[role="alertdialog"]');
/** What the open question says, its accessible name, or null. */
const asked = () => question() && doc.getElementById(question()!.getAttribute('aria-labelledby')!)?.textContent;
const button = (label: string) => {
  const found = Array.from(question()!.querySelectorAll('button')).find((one) => one.textContent === label);
  assert.ok(found, `the question has a ${label} button`);
  return found;
};
/** As Chrome does it: the press puts the focus on the button, then comes the click, whose `detail` is 0 for a key. */
const press = (element: HTMLElement, device: 'pointer' | 'keyboard') => act(async () => {
  element.focus();
  element.dispatchEvent(new win.MouseEvent('click', { bubbles: true, detail: device === 'pointer' ? 1 : 0 }) as unknown as Event);
});
/** A key goes to whatever has the focus; whether its default action was taken away. */
async function type(key: string, init: Record<string, unknown> = {}): Promise<boolean> {
  const event = new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  await act(async () => { doc.activeElement!.dispatchEvent(event as unknown as Event); });
  return event.defaultPrevented;
}

/** Around the question: the button that asks, and a field elsewhere on the page. */
const asker = doc.body.appendChild(doc.createElement('button'));
const elsewhere = doc.body.appendChild(doc.createElement('input'));

/** The question on its own, and what it was answered. */
async function open(props: Partial<PopoverProps> = {}) {
  const answers: string[] = [];
  const container = doc.body.appendChild(doc.createElement('div'));
  const root = createRoot(container);
  await act(async () => root.render(createElement(ConfirmPopover, {
    ...CLEAR,
    onConfirm: () => answers.push('yes'),
    onCancel: () => answers.push('no'),
    ...props,
  })));
  return {
    answers,
    close: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

async function testFocusesCancel() {
  doc.body.focus();
  const { answers, close } = await open();
  assert.equal(asked(), CLEAR.message, 'an alert dialog named by its message');
  assert.ok(question()!.classList.contains('confirm-pop'));
  assert.ok(doc.activeElement === button('取消'), 'the answer that changes nothing has the focus');
  await type('Escape');
  assert.deepEqual(answers, ['no'], 'Escape cancels, once');
  await close();
  await type('Escape');
  assert.deepEqual(answers, ['no'], 'and nothing listens once the question is gone');
}

async function testConfirm() {
  const { answers, close } = await open();
  await press(button('清除'), 'pointer');
  assert.deepEqual(answers, ['yes']);
  await press(button('取消'), 'pointer');
  assert.deepEqual(answers, ['yes', 'no']);
  await close();
}

async function testEscapeAnswersWhereverTheFocusIs() {
  const { answers, close } = await open();
  elsewhere.focus();
  // There Escape drops the word that an IME proposes, and Safari sends that key after the composition has ended.
  await type('Escape', { isComposing: true });
  await type('Escape', { keyCode: 229 });
  assert.deepEqual(answers, []);
  await type('Escape');
  assert.deepEqual(answers, ['no'], 'from a field elsewhere on the page');

  // Escape closes an open dialog, which lies above the question: one press closes one thing.
  const dialog = doc.body.appendChild(doc.createElement('dialog'));
  const inDialog = dialog.appendChild(doc.createElement('input'));
  dialog.setAttribute('open', '');
  inDialog.focus();
  await type('Escape');
  assert.deepEqual(answers, ['no'], 'not from within a dialog');
  // The focus can be on the page under an open dialog, as when what had it goes: Escape closes the dialog all the same.
  inDialog.blur();
  await type('Escape');
  assert.deepEqual(answers, ['no'], 'nor from the page while a dialog is open');
  dialog.remove();
  // What else lies over the page says so itself: the 選單 sheet, while it is open.
  const cover = doc.body.appendChild(doc.createElement('div'));
  cover.setAttribute('data-covers-page', '');
  await type('Escape');
  assert.deepEqual(answers, ['no'], 'nor while something else lies over the page');
  cover.hidden = true;
  await type('Escape', { repeat: true });
  assert.deepEqual(answers, ['no'], 'nor as a repeat of a held Escape, which closes one thing');
  await type('Escape');
  assert.deepEqual(answers, ['no', 'no'], 'and once nothing lies over it, it hears Escape again');
  // One that something else has taken is not the question's, as the one that closes the 選單 sheet: the sheet may be gone
  // by the time the question hears it, and nothing lies over the page then.
  const take = (event: Event) => event.preventDefault();
  doc.addEventListener('keydown', take, true);
  await type('Escape');
  doc.removeEventListener('keydown', take, true);
  assert.deepEqual(answers, ['no', 'no'], 'nor one that is taken already');
  cover.remove();
  await close();
}

async function testTheFocusGoesBack() {
  // Asked with a key, the button that asked still has the focus. Pressed with the pointer it has given it back.
  asker.focus();
  const first = await open();
  await press(button('取消'), 'keyboard');
  await first.close();
  assert.ok(doc.activeElement === asker, 'asked and answered with a key: back to the button that asked');

  asker.blur();
  const second = await open();
  await press(button('取消'), 'keyboard');
  await second.close();
  assert.ok(doc.activeElement === doc.body, 'asked with the pointer: back to the page, where the keys work');

  asker.focus();
  const third = await open();
  await press(button('清除'), 'pointer');
  await third.close();
  assert.ok(doc.activeElement === doc.body, 'answered with the pointer: the same');

  // Not even for a moment: a time that is being edited in the list would take that for the end of the edit.
  asker.focus();
  const fourth = await open();
  elsewhere.focus();
  let left = 0;
  const countLeft = () => { left += 1; };
  elsewhere.addEventListener('blur', countLeft);
  await fourth.close();
  elsewhere.removeEventListener('blur', countLeft);
  assert.ok(doc.activeElement === elsewhere && left === 0, 'and a focus that went on by itself stays where it is');
  elsewhere.blur();
}

// The Enter that pressed the button which asks may still be down as the question takes the focus.
async function testAHeldEnterAnswersNothing() {
  const { close } = await open();
  for (const label of ['取消', '清除']) {
    button(label).focus();
    assert.equal(await type('Enter', { repeat: true }), true, `${label}: a repeat of a held Enter presses nothing`);
    assert.equal(await type('Enter'), false, `${label}: a new one does`);
  }
  await close();
}

type Confirm = ReturnType<typeof useConfirm>;
let confirm!: Confirm;
function Page() {
  const value = useConfirm();
  useEffect(() => { confirm = value; });
  return createElement('div', null,
    createElement('div', { id: 'songs' }, createElement(OpenQuestion, { confirm: value, place: 'songs' })),
    createElement('div', { id: 'video' }, createElement(OpenQuestion, { confirm: value, place: 'video' })));
}
async function openPage() {
  const container = doc.body.appendChild(doc.createElement('div'));
  const root = createRoot(container);
  await act(async () => root.render(createElement(Page)));
  return async () => {
    await act(async () => root.unmount());
    container.remove();
  };
}
/** Asks, and gives what was answered; `undefined` while nothing was. */
async function ask(...args: Parameters<Confirm['ask']>) {
  const given: { answer?: boolean } = {};
  await act(async () => { void confirm.ask(...args).then((answer) => { given.answer = answer; }); });
  return given;
}

async function testAQuestionIsAnswered() {
  const closePage = await openPage();
  assert.equal(asked(), null);
  for (const [label, answer] of [['清除', true], ['取消', false]] as const) {
    const given = await ask({ place: 'songs', ...CLEAR });
    assert.equal(asked(), CLEAR.message);
    assert.ok(question()!.closest('#songs'), 'it stands where it was asked');
    assert.equal(given.answer, undefined, 'nothing is answered yet');
    await press(button(label), 'pointer');
    assert.equal(given.answer, answer, label);
    assert.equal(asked(), null, 'and the question is gone');
  }
  await ask({ place: 'video', ...LEAVE });
  assert.ok(question()!.closest('#video'));
  await closePage();
}

async function testOneQuestionAtATime() {
  const closePage = await openPage();
  const first = await ask({ place: 'songs', ...CLEAR });
  const second = await ask({ place: 'video', ...LEAVE });
  assert.equal(first.answer, false, 'asking again answers the open question with no');
  assert.equal(doc.querySelectorAll('[role="alertdialog"]').length, 1);
  assert.equal(asked(), LEAVE.message);

  // The same question once more, from its button: it takes the focus again.
  elsewhere.focus();
  const third = await ask({ place: 'video', ...LEAVE });
  assert.deepEqual([second.answer, third.answer], [false, undefined]);
  assert.ok(doc.activeElement === button('取消'));
  await press(button('換影片'), 'keyboard');
  assert.equal(third.answer, true);
  await act(async () => confirm.answer(true));
  assert.equal(asked(), null, 'without a question there is nothing to answer');
  elsewhere.blur();
  await closePage();
}

async function testAPageThatGoesAnswersNo() {
  const closePage = await openPage();
  const given = await ask({ place: 'songs', ...CLEAR });
  await closePage();
  assert.equal(given.answer, false);
}

// What asked may be called off while its question is open.
async function testACalledOffQuestionAnswersNo() {
  const closePage = await openPage();
  const controller = new AbortController();
  const given = await ask({ place: 'songs', ...CLEAR }, controller.signal);
  assert.ok(question());
  await act(async () => controller.abort());
  assert.equal(given.answer, false);
  assert.equal(asked(), null, 'the question closes by itself');
  assert.equal((await ask({ place: 'songs', ...CLEAR }, controller.signal)).answer, false, 'called off before it was asked');
  assert.equal(asked(), null);

  const over = new AbortController();
  const answered = await ask({ place: 'songs', ...CLEAR }, over.signal);
  await press(button('清除'), 'pointer');
  assert.equal(answered.answer, true);
  const next = await ask({ place: 'video', ...LEAVE });
  await act(async () => over.abort());
  assert.equal(next.answer, undefined, 'a question that is over takes no other one with it');
  assert.equal(asked(), LEAVE.message);
  await closePage();
}

function testNoNativeConfirm() {
  const src = new URL('../src/', import.meta.url);
  const files = readdirSync(src, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  assert.ok(files.length > 20, 'every file under src is read');
  for (const file of files) {
    const text = readFileSync(`${file.parentPath}/${file.name}`, 'utf8');
    for (const native of ['window.confirm(', 'alert(']) {
      assert.ok(!text.includes(native), `${file.name} asks with ${native}…)`);
    }
  }
}

await testFocusesCancel();
await testConfirm();
await testEscapeAnswersWhereverTheFocusIs();
await testTheFocusGoesBack();
await testAHeldEnterAnswersNothing();
await testAQuestionIsAnswered();
await testOneQuestionAtATime();
await testAPageThatGoesAnswersNo();
await testACalledOffQuestionAnswersNo();
testNoNativeConfirm();
await win.happyDOM.close();
console.log('✓ the page asks for itself: one question at a time, with the focus on the safe answer and back where it was after, and Escape, another question, a cancelled load or a closed page all say no');
