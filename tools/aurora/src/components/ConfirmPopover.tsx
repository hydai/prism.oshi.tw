import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, type RefObject } from 'react';
import type { ConfirmController, Question } from '../hooks/useConfirm';
import { ignoreHeldEnter, isImeKey, thenGiveFocusBack } from '../lib/workbench';

interface ConfirmPopoverProps {
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** Gets the focus in place of the button that asked, when that one is gone by the time of the answer. */
  fallbackRef?: RefObject<HTMLElement | null>;
}

/** A question in the page, under the button that asked it. Escape cancels, wherever the focus is. */
export default function ConfirmPopover({ message, confirmLabel, cancelLabel, onConfirm, onCancel, fallbackRef }: ConfirmPopoverProps) {
  const messageId = useId();
  const popoverRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  // The answer that changes nothing takes the focus. As the question goes, the focus goes back to what had it: the
  // button that asked, or the page after a press with the pointer. One that went on by itself stays where it is.
  // The fallback is read as the question goes, since it has to be there then.
  // react-doctor-disable-next-line react-doctor/exhaustive-deps
  useLayoutEffect(() => {
    const popover = popoverRef.current;
    const before = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
    return () => {
      if (!popover?.contains(document.activeElement)) return;
      if (before?.isConnected) before.focus();
      else fallbackRef?.current?.focus();
    };
  }, [fallbackRef]);

  const cancelOnEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || isImeKey(event)) return;
    // A dialog lies above the question: its Escape closes the dialog.
    if (event.target instanceof Element && event.target.closest('dialog')) return;
    onCancel();
  });
  useEffect(() => {
    document.addEventListener('keydown', cancelOnEscape);
    return () => document.removeEventListener('keydown', cancelOnEscape);
  }, []);

  // The Enter that pressed the button which asks may still be down: its repeats answer nothing.
  return (
    // No <dialog>: the question stands in the page, which stays in use around it.
    // react-doctor-disable-next-line react-doctor/prefer-html-dialog
    <div ref={popoverRef} role="alertdialog" aria-labelledby={messageId} className="confirm-pop">
      <p id={messageId}>{message}</p>
      <div className="ml-auto flex gap-2">
        <button ref={cancelRef} type="button" className="btn btn-ghost" onClick={thenGiveFocusBack(onCancel)} onKeyDown={ignoreHeldEnter}>
          {cancelLabel}
        </button>
        <button type="button" className="btn btn-primary" onClick={thenGiveFocusBack(onConfirm)} onKeyDown={ignoreHeldEnter}>
          {confirmLabel}
        </button>
      </div>
    </div>
  );
}

interface OpenQuestionProps {
  confirm: ConfirmController;
  place: Question['place'];
  fallbackRef?: RefObject<HTMLElement | null>;
}

/** The question that is open, where it was asked. */
export function OpenQuestion({ confirm, place, fallbackRef }: OpenQuestionProps) {
  const { question, answer } = confirm;
  if (question?.place !== place) return null;
  return (
    // By its id, so that the same question asked again takes the focus again.
    <ConfirmPopover
      key={question.id}
      message={question.message}
      confirmLabel={question.confirmLabel}
      cancelLabel={question.cancelLabel}
      onConfirm={() => answer(true)}
      onCancel={() => answer(false)}
      fallbackRef={fallbackRef}
    />
  );
}
