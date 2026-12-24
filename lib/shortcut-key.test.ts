import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shortcutKey, type PressedKey } from './shortcut-key';

const press = (key: string, code: string, held: Partial<PressedKey> = {}) => (
  shortcutKey({ key, code, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...held })
);

test('a key that types another script is the letter in its place', () => {
  assert.equal(press('ㄩ', 'KeyM'), 'm', "macOS's Zhuyin");
  assert.equal(press('ㄇ', 'KeyA'), 'a', "macOS's Zhuyin");
  assert.equal(press('ㄇ', 'KeyM'), 'm', 'its Eten layout');
  assert.equal(press('ｅ', 'KeyE', { shiftKey: true }), 'E', 'its Eten layout, which types full-width letters with Shift');
  assert.equal(press('ь', 'KeyM'), 'm', 'Russian');
  assert.equal(press('ㅡ', 'KeyM'), 'm', 'Korean');
});

test('a layout with Latin letters keeps them, wherever they are', () => {
  assert.equal(press('m', 'KeyM'), 'm');
  assert.equal(press('E', 'KeyE', { shiftKey: true }), 'E');
  assert.equal(press('a', 'KeyQ'), 'a', 'AZERTY');
  assert.equal(press('q', 'KeyA'), 'q', 'AZERTY');
  assert.equal(press('e', 'KeyD'), 'e', 'Dvorak');
  assert.equal(press('é', 'KeyE'), 'é');
});

test('a key that is no letter stays what it is', () => {
  for (const [key, code] of [
    [' ', 'Space'], ['ArrowLeft', 'ArrowLeft'], ['?', 'Slash'], ['ㄝ', 'Comma'], ['Dead', 'KeyE'], ['Process', 'KeyM'],
  ] as const) {
    assert.equal(press(key, code), key);
  }
});

test('with Ctrl, Cmd or Alt a key stays what it is', () => {
  for (const held of ['ctrlKey', 'metaKey', 'altKey']) assert.equal(press('ㄏ', 'KeyC', { [held]: true }), 'ㄏ', held);
});
