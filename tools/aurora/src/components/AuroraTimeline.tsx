import { toHMS } from '../lib/parse';
import { thenGiveFocusBack, timelineBlocks, timelinePercent, type TimelineBlock } from '../lib/workbench';
import type { AuroraSong } from './SongListEditor';

interface AuroraTimelineProps {
  songs: AuroraSong[];
  selectedIndex: number | null;
  /** The player's time and the length of the video, in whole seconds. The length is 0 until it is known. */
  currentTime: number;
  duration: number;
  onSelect: (index: number) => void;
  onSeekTo: (seconds: number) => void;
}

function blockLabel(song: AuroraSong, index: number): string {
  const start = toHMS(song.startSeconds);
  const times = song.endSeconds === null ? `${start} 開始，還沒有結束` : `${start} 到 ${toHMS(song.endSeconds)}`;
  return `第 ${index + 1} 首 ${song.name.trim() || '未命名歌曲'}，${times}`;
}

/** Where a block lies: it never leaves the track, and it can be seen however short the song. */
function place({ leftPct, widthPct }: TimelineBlock) {
  return { left: `min(${leftPct}%, 100% - 3px)`, width: `max(${widthPct}%, 3px)` };
}

/** The songs on the length of the video, and where the player is. A press on a song selects it and jumps to its start. */
export default function AuroraTimeline({ songs, selectedIndex, currentTime, duration, onSelect, onSeekTo }: AuroraTimelineProps) {
  // Without the length no time shows, but the times keep their room, so that nothing jumps when they do.
  const isLengthKnown = duration > 0;
  const times = isLengthKnown ? 'mono' : 'mono invisible';
  const blocks = timelineBlocks(songs, duration, currentTime);
  // From the lowest to the highest where songs overlap: the shorter above the longer, and of two equally long ones the
  // later above the earlier, so that no song hides another. Only one that shorter songs cover whole, as a medley listed
  // beside its parts, is not to be seen or pressed here; the list still has it.
  const stack = [...blocks].sort((a, b) => b.widthPct - a.widthPct || a.leftPct - b.leftPct);
  const selected = selectedIndex === null ? undefined : blocks[selectedIndex];
  return (
    <section className="card gap-2 sm:p-4" aria-label="時間軸" data-testid="aurora-timeline">
      <div className="flex flex-wrap justify-between gap-x-3 text-[12px] text-fg-subtle">
        <span>時間軸 · 點色塊跳到那首歌</span>
        <span className={times} aria-hidden="true" data-testid="timeline-readout">{toHMS(currentTime)} / {toHMS(duration)}</span>
      </div>

      <div className="relative isolate h-10 rounded-[10px] bg-track">
        {blocks.map((block) => {
          const { index, open } = block;
          const song = songs[index]!;
          const isSelected = index === selectedIndex;
          const label = blockLabel(song, index);
          // The edge of a finished song has the card's colour: faint on the track, clear on a longer song under it.
          const edge = open ? 'outline-2 outline-offset-1 outline-accent-fg outline-dashed' : 'outline-1 outline-glass-pop';
          return (
            // Not a stop for Tab: fifty songs would be fifty stops between the player and the console. For the keyboard
            // the start time in the song list is the same jump.
            <button
              key={song.id}
              type="button"
              tabIndex={-1}
              aria-label={label}
              title={label}
              aria-pressed={isSelected}
              data-open={open || undefined}
              className="absolute -inset-y-0.5"
              style={{ ...place(block), zIndex: stack.indexOf(block) }}
              onClick={thenGiveFocusBack(() => {
                onSelect(index);
                onSeekTo(song.startSeconds);
              })}
              data-testid="timeline-block"
            >
              <span
                className={`absolute inset-x-0 rounded-[5px] bg-(image:--accent-gradient) ${open ? 'opacity-55' : ''} ${isSelected ? 'inset-y-1.5' : `inset-y-2.5 ${edge}`}`}
              />
            </button>
          );
        })}
        {/* Above all of the blocks: a shorter neighbour lies above the selected song, and would cut its outline. */}
        {selected && (
          <span
            className={`pointer-events-none absolute inset-y-1 rounded-[5px] outline-2 outline-offset-1 outline-fg ${selected.open ? 'opacity-55 outline-dashed' : ''}`}
            style={{ ...place(selected), zIndex: blocks.length }}
            data-testid="timeline-selected"
          />
        )}
        {isLengthKnown && (
          <span
            className="pointer-events-none absolute -inset-y-1 w-0.5 rounded-full bg-fg"
            style={{ left: `min(${timelinePercent(currentTime, duration)}%, 100% - 2px)`, zIndex: blocks.length }}
            aria-hidden="true"
            data-testid="timeline-playhead"
          />
        )}
      </div>

      <div className={`${times} grid grid-cols-[1fr_2fr_2fr_2fr_1fr] text-center text-[11px] leading-4 text-fg-subtle`}>
        <span className="text-left">0:00</span>
        {[1, 2, 3].map((quarter) => <span key={quarter}>{toHMS(Math.floor((duration * quarter) / 4))}</span>)}
        <span className="text-right">{toHMS(duration)}</span>
      </div>
    </section>
  );
}
