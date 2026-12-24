import { useEffectEvent, useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { X, type LucideIcon } from 'lucide-react';
import { drop, isKeyClick, tooSoon, usePressGuard } from '../hooks/usePressGuard';
import { ignoreHeldEnter } from '../lib/workbench';

interface AuroraDialogProps {
  icon: LucideIcon;
  /** For a tile that is not the card heads' own. */
  iconClassName?: string;
  title: string;
  /** For a dialog that opens on its heading: the heading can then take the focus. */
  headingRef?: RefObject<HTMLHeadingElement | null>;
  /** The names of the two ways out for the pointer: the × button and the dim around the box. */
  closeLabel: string;
  dimLabel: string;
  onClose: () => void;
  /** What has the focus as the dialog opens. */
  initialFocusRef: RefObject<HTMLElement | null>;
  /** Under the body, and always in sight. */
  actions: ReactNode;
  children: ReactNode;
}

/** A short window: a phone on its side, above all. */
const SHORT = '[@media(max-height:499px)]:py-2';

/** How near to the press that closed a dialog another one has to be to be in its place. */
const PLACE_PX = 24;

/** What a browser sends for a press, the last one for the second press of two in a row. */
const PRESS_EVENTS = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick'] as const;

interface Press {
  timeStamp: number;
  clientX: number;
  clientY: number;
}

// The second press of a double click on what closed a dialog comes to what was under it: the page, or another dialog. For
// a time neither hears a press in that place. By time and place alone: a phone's second tap need not count as a second.
// Where and when it goes down decides for the whole press: the click of a slow one, which comes once the time is over,
// would press what is there.
function holdPlace(press: Press) {
  let isHeld = false;
  const hold = (event: MouseEvent) => {
    if (event.type === 'pointerdown') {
      const early = tooSoon(event, press.timeStamp);
      isHeld = early && Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) <= PLACE_PX;
      // The first that was made after that time ends the hold: none from before it is still waiting to be heard.
      if (!early) for (const type of PRESS_EVENTS) window.removeEventListener(type, hold, true);
    }
    // A key's click has no pointerdown, and no place.
    if (isHeld && !isKeyClick(event)) drop(event);
  };
  for (const type of PRESS_EVENTS) window.addEventListener(type, hold, true);
}

// With a phone's keyboard up less of the window can be seen than `dvh` says. The dialog keeps to the part that can, so
// that the head and the actions stay in sight; pinched to look closer, it stays as the page made it.
function useVisiblePart(dialogRef: RefObject<HTMLDialogElement | null>) {
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const viewport = window.visualViewport;
    if (!dialog || !viewport) return;
    const fit = () => {
      const pinched = viewport.scale > 1.01;
      dialog.style.top = pinched ? '' : `${viewport.offsetTop}px`;
      dialog.style.height = pinched ? '' : `${viewport.height}px`;
    };
    fit();
    viewport.addEventListener('resize', fit);
    viewport.addEventListener('scroll', fit);
    return () => {
      viewport.removeEventListener('resize', fit);
      viewport.removeEventListener('scroll', fit);
    };
  }, [dialogRef]);
}

/**
 * The frame of the page's dialogs: a modal <dialog> named by its heading, mounted only while it is open. Escape, the ×
 * and a press on the dim close it. As it goes, the focus goes back to what had it when it opened: the button that opened
 * it after a press with the keyboard, the page after one with the pointer, since that button has given the focus back by
 * then (thenGiveFocusBack). The box never grows past the window: its body scrolls between the head and the actions.
 * One can come over another, as a submission's receipt can over 匯入 or 匯出, and then closes back onto it.
 *
 * For its first half second a dialog takes no press and no wish to close it, while typing goes on. The second press of a
 * double click, or of somebody who was not sure that the first one took, would otherwise land on what has just come up
 * under the pointer: the dim, or a receipt's 關閉 or link. A press that closes a dialog holds its place for as long, so
 * that the second one does not reach what was under it.
 */
export default function AuroraDialog({
  icon: Icon,
  iconClassName,
  title,
  headingRef,
  closeLabel,
  dimLabel,
  onClose,
  initialFocusRef,
  actions,
  children,
}: AuroraDialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openedAtRef = useRef(0);
  const dropEarly = usePressGuard(openedAtRef);
  // The press in it that is being handled, where it has a place: a key's click has none.
  const pressRef = useRef<Press | null>(null);
  const closeFromEffect = useEffectEvent(() => onClose());

  useVisiblePart(dialogRef);

  // Before the paint, and closed while it is still in the page.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const before = document.activeElement as HTMLElement | null;
    // The page under a dialog does not scroll (globals.css), so a scrollbar that takes room goes with it. The page keeps
    // that room: laid out wider, it would move, and what is scrolled would jump. Under a dialog that is open already
    // the page has no scrollbar and keeps that room as it is, for as long as any dialog is open.
    const page = document.documentElement;
    const another = () => Array.from(document.querySelectorAll('dialog[open]')).some((one) => one !== dialog);
    if (!another()) page.style.paddingRight = `${window.innerWidth - page.clientWidth}px`;
    // The body stays at its top: on a phone on its side the field is taller than the body, and what stands above it
    // would be scrolled away.
    const show = () => {
      dialog.showModal();
      initialFocusRef.current?.focus({ preventScroll: true });
    };
    show();
    openedAtRef.current = performance.now();
    // Chrome closes a <dialog> by itself on a second wish to close it with no press in between, whatever `cancel` said.
    // An Escape whose keydown is refused does not get that far.
    const holdEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && tooSoon(event, openedAtRef.current)) event.preventDefault();
    };
    // A phone's back gesture has no keydown. A dialog that the browser closed in its first half second comes back; one
    // that it closes later is closed here too, so that what the page holds open and what it shows stay the same.
    const followTheBrowser = (event: Event) => {
      if (dialog.open) return;
      if (tooSoon(event, openedAtRef.current)) show();
      else closeFromEffect();
    };
    window.addEventListener('keydown', holdEscape, true);
    dialog.addEventListener('close', followTheBrowser);
    return () => {
      window.removeEventListener('keydown', holdEscape, true);
      dialog.removeEventListener('close', followTheBrowser);
      // It goes because of a press in it: one that Escape or an answer closes holds no place.
      if (pressRef.current) holdPlace(pressRef.current);
      // The room is given up before close(), not after: as it gives the focus back, close() lays the page out, with the
      // scrollbar back, and with the room kept besides the page would move.
      if (!another()) page.style.paddingRight = '';
      dialog.close();
      before?.focus({ preventScroll: true });
    };
  }, [initialFocusRef]);

  return (
    // The whole window and see-through: the dim and the box are drawn inside it, in place of the browser's own backdrop.
    // A press on a blank part of the box gives it the focus, and a ring would be drawn around the whole page.
    <dialog
      ref={dialogRef}
      className="fixed inset-0 z-50 m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-transparent p-0 outline-none backdrop:bg-transparent"
      aria-labelledby={titleId}
      // Before anything in the dialog hears of it: no button is pressed, no link followed, no form sent, no focus moved.
      onMouseDownCapture={dropEarly}
      onClickCapture={(event) => {
        if (dropEarly(event) || isKeyClick(event)) return;
        pressRef.current = { timeStamp: event.timeStamp, clientX: event.clientX, clientY: event.clientY };
        // A close that this press brings comes before the next task, and one that anything else brings after it.
        setTimeout(() => { pressRef.current = null; });
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (!tooSoon(event, openedAtRef.current)) onClose();
      }}
    >
      <div className="flex h-full items-center justify-center p-4">
        {/* The dim is a button under the box, so that a press that began in the box and ended out here, as one that
            selects text may, is no press on it. It is no stop for the keyboard, which has Escape and ×. */}
        <button
          type="button"
          tabIndex={-1}
          className="absolute inset-0 cursor-default touch-pinch-zoom border-0 bg-(--scrim) p-0"
          aria-label={dimLabel}
          onMouseDown={(event) => event.preventDefault()}
          onClick={onClose}
          onKeyDown={ignoreHeldEnter}
        />
        <div className="dialog-box relative flex max-h-full w-full max-w-[672px] flex-col">
          <div className={`card-head shrink-0 border-b border-line-soft px-6 py-3 max-sm:px-3.5 ${SHORT}`}>
            <Icon className={iconClassName} />
            <h2
              ref={headingRef}
              id={titleId}
              tabIndex={headingRef && -1}
              className={`card-title min-w-0 flex-1${headingRef ? ' outline-none focus-visible:shadow-none' : ''}`}
            >
              {title}
            </h2>
            <button type="button" className="icon-btn ml-auto" aria-label={closeLabel} onClick={onClose} onKeyDown={ignoreHeldEnter}>
              <X size={18} />
            </button>
          </div>
          <div className="min-h-0 overflow-y-auto overscroll-contain px-6 py-4 max-sm:px-3.5">{children}</div>
          <div className={`flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line-soft px-6 py-3 max-sm:px-3.5 max-sm:[&>button]:flex-1 ${SHORT}`}>
            {actions}
          </div>
        </div>
      </div>
    </dialog>
  );
}
