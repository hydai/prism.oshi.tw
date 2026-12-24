import { useEffect, useId, useRef, useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { RECEIPT_TITLES, STEP_LABELS } from '../../../shared/web/tracking-copy';
import { PRISM_URL } from '../../../shared/web/tool-nav';
import { NOVA_ORIGIN } from '../lib/nova';
import { ignoreHeldEnter } from '../lib/workbench';
import AuroraDialog from './AuroraDialog';

interface AuroraReceiptProps {
  /** Nova's ID of the submission. */
  id: string;
  correction: boolean;
  vtuberName: string;
  /** The video's title, or its ID. */
  videoTitle: string;
  songCount: number;
  onClose: () => void;
}

// How far a submission that was just sent has got, in the markup of Nova's own receipt (nova/src/client/steps.ts): the
// first step is done, the second is the one it is at, the rest are to come.
const SENT_STATES = [
  { className: 'step-done', spoken: '，已完成' },
  { className: 'step-current', spoken: '，目前在這一步' },
];
const TO_COME = { className: undefined, spoken: '，尚未到這一步' };

/** The submission's ID, with a button that copies it. */
function ReceiptId({ id }: { id: string }) {
  const [copy, setCopy] = useState<'copied' | 'refused' | null>(null);
  const codeRef = useRef<HTMLElement>(null);
  // The latest press. An answer to an earlier one, or one that comes after the receipt has gone, says nothing.
  const attemptRef = useRef(0);
  useEffect(() => () => {
    attemptRef.current += 1;
  }, []);

  const copyId = async () => {
    const attempt = ++attemptRef.current;
    // Empty until the answer, so that the same one as before is said again.
    setCopy(null);
    try {
      await navigator.clipboard.writeText(id);
    } catch {
      if (attempt !== attemptRef.current) return;
      // Selected, for the reader to copy with the keys or the menu of the browser.
      if (codeRef.current) window.getSelection()?.selectAllChildren(codeRef.current);
      setCopy('refused');
      return;
    }
    if (attempt === attemptRef.current) setCopy('copied');
  };

  return (
    <div className="receipt-id">
      <div>
        <p>提交編號</p>
        <code ref={codeRef} className="mono">{id}</code>
      </div>
      <button type="button" className="btn" aria-label={`複製提交編號 ${id}`} onClick={() => { void copyId(); }} onKeyDown={ignoreHeldEnter}>
        <Copy size={15} />
        複製
      </button>
      {/* There before it says anything, so that it is heard; while it says nothing it takes no room. */}
      <span role="status" className={`basis-full text-[12.5px] font-semibold empty:sr-only ${copy === 'refused' ? 'text-tone-warn-fg' : 'text-tone-ok-fg'}`}>
        {copy === 'copied' && '已複製編號'}
        {copy === 'refused' && '無法複製，請手動選取編號'}
      </span>
    </div>
  );
}

/**
 * What the form turns into once Nova has taken a submission: the ID, what was sent, how far it has got, and the way to
 * Nova's 我的提交, which the link fills in by its `?track=`. Aurora keeps none of this. It may be taller than the window.
 */
export default function AuroraReceipt({ id, correction, vtuberName, videoTitle, songCount, onClose }: AuroraReceiptProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const progressId = useId();
  const labels = correction ? STEP_LABELS.correction : STEP_LABELS.vod;

  return (
    <AuroraDialog
      icon={Check}
      iconClassName="rounded-full bg-tone-ok-bg text-tone-ok-fg"
      title={correction ? RECEIPT_TITLES.correction : RECEIPT_TITLES.new}
      closeLabel="關閉提交到 Nova 對話框"
      dimLabel="關閉提交視窗背景"
      onClose={onClose}
      headingRef={headingRef}
      initialFocusRef={headingRef}
      actions={(
        <>
          <a className="btn btn-primary mr-auto max-sm:mr-0 max-sm:basis-full" href={`${NOVA_ORIGIN}/status?track=${encodeURIComponent(id)}`}>
            在 Nova 追蹤這筆提交
          </a>
          <a className="btn btn-ghost whitespace-nowrap max-sm:flex-1" href={PRISM_URL} target="_blank" rel="noopener noreferrer">
            前往 Prism
            <ExternalLink size={13} />
          </a>
          <button type="button" className="btn btn-ghost" onClick={onClose} onKeyDown={ignoreHeldEnter}>
            關閉
          </button>
        </>
      )}
    >
      <div className="receipt flex flex-col p-0">
        <ReceiptId id={id} />
        <dl>
          <dt>VTuber</dt>
          <dd>{vtuberName}</dd>
          <dt>影片</dt>
          <dd>{videoTitle}</dd>
          <dt>歌曲</dt>
          <dd>{songCount} 首</dd>
        </dl>
        <div>
          <h3 id={progressId}>審核進度</h3>
          <ol className="steps" aria-labelledby={progressId}>
            {labels.map((label, index) => {
              const state = SENT_STATES[index] ?? TO_COME;
              return (
                <li key={label} className={state.className} aria-current={index === 1 ? 'step' : undefined}>
                  {label}
                  <span className="sr-only">{state.spoken}</span>
                  {index === 0 && <span className="mono">剛剛</span>}
                </li>
              );
            })}
          </ol>
        </div>
        <div className="note tone-info">
          <span>Aurora 不會記下這筆提交。按「在 Nova 追蹤這筆提交」後，Nova 會把它記在這個瀏覽器（本機，不會上傳）；也可以之後在「提交狀態」用編號查詢。</span>
        </div>
      </div>
    </AuroraDialog>
  );
}
