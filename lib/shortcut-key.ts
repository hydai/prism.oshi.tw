/** What a keydown says about its key; a `KeyboardEvent` has all of it. */
export interface PressedKey {
  key: string;
  code: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/**
 * The key to look a shortcut up by. Where a letter key types another script, as M types ㄩ with macOS's Zhuyin on, that is
 * the letter which a US keyboard has in its place. A layout with Latin letters keeps its own: on Dvorak or AZERTY a
 * shortcut is where its letter is. With Ctrl, Cmd or Alt the key is the browser's, and stays what it is.
 */
export function shortcutKey({ key, code, shiftKey, ctrlKey, metaKey, altKey }: PressedKey): string {
  const letter = /^Key([A-Z])$/.exec(code)?.[1];
  // Before U+0250 are the Latin letters, the signs, and the names of the other keys.
  if (!letter || key < '\u0250' || ctrlKey || metaKey || altKey) return key;
  return shiftKey ? letter : letter.toLowerCase();
}
