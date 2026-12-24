import { useLayoutEffect, useRef, type MouseEvent as ReactMouseEvent, type RefObject } from 'react';

/**
 * For how long from its opening a dialog or a question takes no press, and for how long a press that closed a dialog holds
 * its place.
 */
const SETTLE_MS = 500;

/** Whether a press, or a wish to close, was made in that time from `since`: a busy page can come to it much later. */
export const tooSoon = (event: { timeStamp: number }, since: number) => event.timeStamp - since < SETTLE_MS;

/** Whether a click was made by a key, or by a script. */
export const isKeyClick = (event: { type: string; detail: number }) => event.type === 'click' && event.detail === 0;

/** What the event was to do does not happen, and nothing further on hears of it. */
export const drop = (event: { preventDefault: () => void; stopPropagation: () => void }) => {
  event.preventDefault();
  event.stopPropagation();
};

/**
 * Keeps a dialog, or a question in the page, from the presses of its first half second: the second press of a double
 * click, or of somebody who was not sure that the first one took, would land on what has just come up under the pointer.
 * It returns the handler that captures the mousedown and the click on the outermost element.
 */
export function usePressGuard(openedAtRef: RefObject<number>) {
  // The last pointerdown since it opened. A press that went down before has none.
  const downRef = useRef<{ timeStamp: number } | null>(null);

  // On the window, to hear one beside a question too: when a finger goes down on the button that asked and slides onto an
  // answer, the browser gives the answer the click.
  useLayoutEffect(() => {
    const noteDown = (event: PointerEvent) => { downRef.current = { timeStamp: event.timeStamp }; };
    window.addEventListener('pointerdown', noteDown, true);
    return () => window.removeEventListener('pointerdown', noteDown, true);
  }, []);

  /**
   * Whether a press comes too soon, in which case nothing hears of it: not its mousedown, which would move the focus. When
   * it went down counts, wherever that was and however long it is then down; a key's click counts by itself.
   */
  return (event: ReactMouseEvent) => {
    const early = tooSoon(isKeyClick(event) ? event : downRef.current ?? event, openedAtRef.current);
    if (early) drop(event);
    return early;
  };
}
