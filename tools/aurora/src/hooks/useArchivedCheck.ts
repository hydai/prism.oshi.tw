import { useEffect, useState } from 'react';
import { loadNovaArchived } from '../lib/nova';

type ArchivedAnswer = 'archived' | 'not-archived' | 'failed';

/** `none`: no VTuber or no video to ask about. `asking`: no answer yet. `failed`: Nova could not tell. */
export type ArchivedCheck = 'none' | 'asking' | ArchivedAnswer;

interface UseArchivedCheckOptions {
  streamerSlug: string;
  videoId: string | null;
  videoUrl: string;
}

/**
 * Whether the video is in the archive for the VTuber. Every VTuber and video is asked about anew, and a new one cancels
 * the request that is out. The answer is kept with the question it was given to, so the render that names another
 * VTuber already shows none of the last one's.
 */
export function useArchivedCheck({ streamerSlug, videoId, videoUrl }: UseArchivedCheckOptions): ArchivedCheck {
  const question = streamerSlug && videoId && videoUrl ? JSON.stringify([streamerSlug, videoId, videoUrl]) : null;
  const [answered, setAnswered] = useState<{ question: string; answer: ArchivedAnswer } | null>(null);

  useEffect(() => {
    if (question === null) return;
    const controller = new AbortController();
    const keep = (answer: ArchivedAnswer) => {
      if (!controller.signal.aborted) setAnswered({ question, answer });
    };
    loadNovaArchived(streamerSlug, videoUrl, controller.signal)
      .then((archived) => keep(archived ? 'archived' : 'not-archived'))
      .catch(() => keep('failed'));
    return () => {
      controller.abort();
      setAnswered(null);
    };
  }, [question, streamerSlug, videoUrl]);

  if (question === null) return 'none';
  return answered?.question === question ? answered.answer : 'asking';
}
