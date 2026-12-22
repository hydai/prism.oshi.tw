import type { KeyboardEvent, MouseEvent } from 'react';

/**
 * Handlers for a button whose place another one like it takes as soon as its work is done: the next
 * group's "Not the same song", the next mark's Undo. The second click of a double click, and the clicks
 * of an Enter held down, were meant for the button that was there before, so they do nothing.
 */
export function oncePerPress(act: () => void) {
  return {
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      if (event.detail <= 1) act();
    },
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      // Only Enter turns into clicks while it is held: Space clicks when it is let go, and Tab, J and K have to repeat.
      if (event.repeat && event.key === 'Enter') event.preventDefault();
    },
  };
}
