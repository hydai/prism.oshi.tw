import { useState } from 'react';
import { songName } from '../../../../shared/song-groups';
import type { DistinctWorkPair } from '../../../../shared/types';
import { pairKey } from '../../lib/harmonizer-distinct-works';
import { Button } from '../ui/Button';
import { GlassCard } from '../ui/Display';
import { oncePerPress } from '../ui/once-per-press';
import { StoredTime } from '../ui/StoredTime';

/**
 * Ref for a row's Undo. It goes with its row once the undo lands; if it held the focus, the summary
 * above the rows takes it, rather than <body>. React runs a ref's cleanup while the button is still in
 * the document. Focus anywhere else is the curator's and stays.
 */
function handFocusToSummary(button: HTMLButtonElement | null): (() => void) | undefined {
  if (button === null) return undefined;
  return () => {
    if (document.activeElement === button) button.closest('details')?.querySelector('summary')?.focus();
  };
}

/**
 * The marks on the songs of the channel, below the songs queue and closed until they are needed: which
 * two songs each keeps apart, when it was made, and its Undo. Nothing while there are none. The other song
 * of a mark may be one that only another channel has.
 */
export default function KeptApart({
  pairs,
  isUndoing,
  writePending,
  scanPending,
  onUndo,
}: {
  pairs: readonly DistinctWorkPair[];
  /** This pair's own undo is in flight. */
  isUndoing: (pair: DistinctWorkPair) => boolean;
  /** Any write is in flight: every other one waits (see SimilarSongsTab). */
  writePending: boolean;
  /** A scan is running, and its marks are about to replace these. */
  scanPending: boolean;
  onUndo: (pair: DistinctWorkPair) => void;
}) {
  const [today] = useState(() => new Date());
  if (pairs.length === 0) return null;

  return (
    <GlassCard padding="none">
      <details className="px-[18px] py-3">
        <summary className="cursor-pointer select-none rounded-radius-xs text-token-sm font-semibold text-fg-muted">
          Kept apart · {pairs.length}
        </summary>
        <ul className="mt-1.5">
          {pairs.map((pair) => {
            const left = songName(pair.works[0]);
            const right = songName(pair.works[1]);
            return (
              <li
                key={pairKey(pair)}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line-soft py-2 last:border-b-0"
              >
                <span className="min-w-0 flex-1 basis-60 break-words text-token-sm text-fg">
                  {left} ≠ {right}
                </span>
                <StoredTime value={pair.markedAt} today={today} className="whitespace-nowrap text-[11.5px] text-fg-muted" />
                <Button
                  ref={handFocusToSummary}
                  size="sm"
                  aria-label={`Undo: ${left} and ${right}`}
                  busy={isUndoing(pair)}
                  disabled={writePending || scanPending}
                  {...oncePerPress(() => onUndo(pair))}
                >
                  Undo
                </Button>
              </li>
            );
          })}
        </ul>
      </details>
    </GlassCard>
  );
}
