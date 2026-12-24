import { useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { X, type LucideIcon } from 'lucide-react';
import { ignoreHeldEnter } from '../lib/workbench';

interface AuroraDialogProps {
  icon: LucideIcon;
  title: string;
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
 */
export default function AuroraDialog({
  icon: Icon,
  title,
  closeLabel,
  dimLabel,
  onClose,
  initialFocusRef,
  actions,
  children,
}: AuroraDialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useVisiblePart(dialogRef);

  // Before the paint, and closed while it is still in the page.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const before = document.activeElement as HTMLElement | null;
    // The page under a dialog does not scroll (globals.css), so a scrollbar that takes room goes with it. The page keeps
    // that room: laid out wider, it would move, and what is scrolled would jump.
    const page = document.documentElement;
    page.style.paddingRight = `${window.innerWidth - page.clientWidth}px`;
    dialog.showModal();
    // The body stays at its top: on a phone on its side the field is taller than the body, and what stands above it
    // would be scrolled away.
    initialFocusRef.current?.focus({ preventScroll: true });
    return () => {
      // The room is given up before close(), not after: as it gives the focus back, close() lays the page out, with the
      // scrollbar back, and with the room kept besides the page would move.
      page.style.paddingRight = '';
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
      onCancel={(event) => {
        event.preventDefault();
        onClose();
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
            <Icon />
            <h2 id={titleId} className="card-title">{title}</h2>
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
