import { useId, useRef } from 'react';
import { Send } from 'lucide-react';
import type { NovaSubmissionController } from '../hooks/useNovaSubmission';
import { ignoreHeldEnter } from '../lib/workbench';
import AuroraDialog from './AuroraDialog';

interface SubmitStatusBannerProps {
  status: NovaSubmissionController['status'];
  /** Whether the answer shows here; where it does not, the live region stays mounted, empty. */
  shown: boolean;
  className?: string;
}

// Nova's answer to a submission that did not go in, shown where the curator is looking: in the form while it is open,
// under the workspace head or the landing's card once no dialog is (behind a modal one it is neither seen nor heard). A
// screen reader may not announce a live region that mounts with its text already in it, so a notice (the list repeats
// the archived one, nothing to fix) fills a polite region that is there before it: the form's mounts with the form, the
// page's stays mounted, empty and taking no room. An error is an alert, announced as it is inserted, and inserted anew
// for a press that is told the same thing again.
export function SubmitStatusBanner({ status, shown, className = '' }: SubmitStatusBannerProps) {
  const answer = shown ? status : null;
  return (
    <>
      <div role="status" className="w-full empty:sr-only">
        {answer?.type === 'notice' && (
          <div className={`note tone-warn ${className}`}><span className="wrap-anywhere">{answer.message}</span></div>
        )}
      </div>
      {answer?.type === 'error' && (
        <div key={answer.asked ?? answer.nameless} role="alert" className={`note tone-danger w-full ${className}`}>
          <span className="wrap-anywhere">{answer.message}</span>
        </div>
      )}
    </>
  );
}

interface SubmitDialogProps {
  submission: NovaSubmissionController;
  vtuberName: string;
  videoId: string;
  /** The named songs, which are the ones that are sent. */
  songCount: number;
  namelessCount: number;
}

/** What is about to be submitted to Nova, what can be added to it, and Turnstile's check. */
export default function SubmitDialog({ submission, vtuberName, videoId, songCount, namelessCount }: SubmitDialogProps) {
  // The dialog opens on its heading: a field would bring up a phone's keyboard, and 確認提交 would take a second Enter.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const formId = useId();
  const dateId = useId();
  const noteId = useId();

  return (
    <AuroraDialog
      icon={Send}
      title="提交到 Nova"
      closeLabel="關閉提交到 Nova 對話框"
      dimLabel="關閉提交視窗背景"
      onClose={submission.close}
      headingRef={headingRef}
      initialFocusRef={headingRef}
      actions={(
        <>
          <SubmitStatusBanner status={submission.status} shown />
          {/* There before it says anything, so that it is heard. 提交中... is on the button for the eye. */}
          <span role="status" className="sr-only">{submission.submitting && '提交中...'}</span>
          <button type="button" className="btn btn-ghost" onClick={submission.close} onKeyDown={ignoreHeldEnter}>
            取消
          </button>
          {/* Never disabled, which would take the focus from it: a press while the submission is out does nothing. */}
          <button
            type="submit"
            form={formId}
            className="btn btn-primary min-w-[128px]"
            aria-disabled={submission.submitting || undefined}
            onKeyDown={ignoreHeldEnter}
          >
            {submission.submitting ? '提交中...' : '確認提交'}
          </button>
        </>
      )}
    >
      {/* A form, so that Enter in a field sends. The first repeat of a held one would send again after a refusal. */}
      <form
        id={formId}
        className="flex flex-col gap-3.5"
        onSubmit={(event) => {
          event.preventDefault();
          void submission.submit();
        }}
        onKeyDown={ignoreHeldEnter}
      >
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
          <dt className="text-fg-muted">VTuber</dt>
          <dd className="font-bold wrap-anywhere">{vtuberName}</dd>
          <dt className="text-fg-muted">影片</dt>
          <dd className="font-bold wrap-anywhere">{submission.videoTitle ?? videoId}</dd>
        </dl>
        <p>
          {songCount} 首歌曲的時間戳
          {namelessCount > 0 && `，另有 ${namelessCount} 首沒有歌名，送出時會略過`}
        </p>
        <div className="field">
          <label htmlFor={dateId}>直播日期</label>
          <input
            id={dateId}
            type="date"
            className="input"
            value={submission.streamDate}
            onChange={(event) => submission.setStreamDate(event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={noteId}>備註（選填）</label>
          <input
            id={noteId}
            type="text"
            className="input"
            value={submission.note}
            onChange={(event) => submission.setNote(event.target.value)}
            placeholder="任何補充說明（選填）"
          />
        </div>
        {/* Turnstile draws in this, 300 × 65 or, on a narrow window, 150 × 140: the size chosen as the form opened. The
            room is kept from the start. */}
        <div
          ref={submission.turnstileContainerRef}
          className={`mx-auto ${submission.compactWidget ? 'h-[140px] w-[150px]' : 'h-[65px] w-[300px]'}`}
          data-testid="turnstile-slot"
        />
      </form>
    </AuroraDialog>
  );
}
