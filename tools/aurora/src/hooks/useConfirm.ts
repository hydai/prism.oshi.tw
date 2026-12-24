import { useCallback, useEffect, useRef, useState } from 'react';

export interface Question {
  /** Where on the page it is asked, and shows: at the songs, or at the line about the video. */
  place: 'songs' | 'video';
  message: string;
  confirmLabel: string;
  cancelLabel: string;
}

/**
 * Asks in the page, which goes on meanwhile: the browser's own dialog would halt it until the answer. There is one
 * question at a time: asking again answers the open one with no, and so do a `signal` that calls it off and the page as
 * it goes.
 */
export function useConfirm() {
  // The id tells a question from the same one asked again.
  const [question, setQuestion] = useState<(Question & { id: number }) | null>(null);
  const lastIdRef = useRef(0);
  const waitingRef = useRef<((yes: boolean) => void) | null>(null);

  const answer = useCallback((yes: boolean) => {
    const waiting = waitingRef.current;
    waitingRef.current = null;
    setQuestion(null);
    waiting?.(yes);
  }, []);

  const ask = useCallback((next: Question, signal?: AbortSignal): Promise<boolean> => {
    answer(false);
    if (signal?.aborted) return Promise.resolve(false);
    lastIdRef.current += 1;
    setQuestion({ ...next, id: lastIdRef.current });
    return new Promise((resolve) => {
      waitingRef.current = resolve;
      signal?.addEventListener('abort', () => {
        if (waitingRef.current === resolve) answer(false);
      });
    });
  }, [answer]);

  useEffect(() => () => answer(false), [answer]);

  return { question, ask, answer };
}

export type ConfirmController = ReturnType<typeof useConfirm>;
