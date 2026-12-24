import { useId, type ReactNode } from 'react';
import { FastForward, Pause, Play, Rewind } from 'lucide-react';
import { toHMS } from '../lib/parse';
import { nextStampAction, thenGiveFocusBack } from '../lib/workbench';
import Kbd from './Kbd';
import type { AuroraSong } from './SongListEditor';

interface SlotProps {
  label: string;
  /** Whether the next step is taken here: said in words, not only by the colours. */
  isNext?: boolean;
  time: ReactNode;
  children: ReactNode;
  className?: string;
  testId?: string;
}

function Slot({ label, isNext = false, time, children, className = '', testId }: SlotProps) {
  const labelId = useId();
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      data-next={isNext || undefined}
      className={`rounded-[14px] border px-2.5 py-3 @min-[520px]:px-3.5 ${isNext ? 'border-accent-fg bg-selected' : 'border-line-soft bg-field'} ${className}`}
      data-testid={testId}
    >
      <div id={labelId} className={`eyebrow whitespace-nowrap ${isNext ? 'text-accent-fg' : 'text-fg-subtle'}`}>
        {isNext ? `${label} · 下一步` : label}
      </div>
      {/* One size in all three slots: 26 px, or less where a time like 10:02:57 would not fit the narrowest. */}
      <div className="mono text-[min(26px,8cqi)] leading-[1.3] font-semibold sm:text-[min(26px,5cqi)]">{time}</div>
      {children}
    </div>
  );
}

interface StampButtonProps {
  label: string;
  shortcut: string;
  isNext?: boolean;
  disabled?: boolean;
  onPress: () => void;
  className?: string;
  testId: string;
}

function StampButton({ label, shortcut, isNext = false, disabled = false, onPress, className = '', testId }: StampButtonProps) {
  return (
    <button
      type="button"
      onClick={thenGiveFocusBack(onPress)}
      disabled={disabled}
      className={`btn min-h-11 gap-1.5 rounded-xl px-2 text-[14px] whitespace-nowrap ${isNext ? 'btn-primary' : 'bg-transparent font-[650]'} ${className}`}
      data-testid={testId}
    >
      {label} <span className="max-sm:hidden"><Kbd>{shortcut}</Kbd></span>
    </button>
  );
}

interface PlayerButtonProps {
  label: string;
  onPress: () => void;
  className: string;
  children: ReactNode;
  testId: string;
}

function PlayerButton({ label, onPress, className, children, testId }: PlayerButtonProps) {
  return (
    <button type="button" aria-label={label} title={label} onClick={thenGiveFocusBack(onPress)} className={`icon-btn ${className}`} data-testid={testId}>
      {children}
    </button>
  );
}

interface AuroraStampConsoleProps {
  songs: AuroraSong[];
  /** May point past the end of the list, after its last song was deleted: that is no song. */
  selectedIndex: number | null;
  /** The player's time in whole seconds. */
  currentTime: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onSeekBackward: () => void;
  onSeekForward: () => void;
  onAddSong: () => void;
  onSetStart: () => void;
  onSeekToStart: () => void;
  onSetEnd: () => void;
  onSeekToEnd: () => void;
}

/** Where the player is, and the start and the end of the selected song. The step that comes next is marked. */
export default function AuroraStampConsole({
  songs,
  selectedIndex,
  currentTime,
  isPlaying,
  onTogglePlay,
  onSeekBackward,
  onSeekForward,
  onAddSong,
  onSetStart,
  onSeekToStart,
  onSetEnd,
  onSeekToEnd,
}: AuroraStampConsoleProps) {
  const selected = selectedIndex !== null && selectedIndex < songs.length ? selectedIndex : null;
  const song = selected === null ? null : songs[selected]!;
  const endSeconds = song?.endSeconds ?? null;
  const next = nextStampAction(song);

  return (
    // Two quick taps on a button are two steps, not a zoom.
    <div className="@container touch-manipulation" data-testid="aurora-stamp-controls">
      {/* The first column is never narrower than the three buttons of the player. */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_minmax(0,1fr)_minmax(0,1fr)] @min-[520px]:gap-3">
        <Slot
          label="現在"
          isNext={next === 'start'}
          time={<span data-testid="playback-timer">{toHMS(currentTime)}</span>}
          className="col-span-2 sm:col-span-1"
          testId="aurora-player-controls"
        >
          <div className="mt-2 flex flex-wrap gap-1.5">
            <div className="flex gap-1.5">
              <PlayerButton label="倒退 5 秒" onPress={onSeekBackward} className="border border-field-line text-fg" testId="seek-backward-button">
                <Rewind size={16} />
              </PlayerButton>
              <PlayerButton label={isPlaying ? '暫停' : '播放'} onPress={onTogglePlay} className="bg-fg text-glass-pop" testId="toggle-play-button">
                {isPlaying ? <Pause size={16} /> : <Play size={16} />}
              </PlayerButton>
              <PlayerButton label="快轉 5 秒" onPress={onSeekForward} className="border border-field-line text-fg" testId="seek-forward-button">
                <FastForward size={16} />
              </PlayerButton>
            </div>
            {/* It starts a song: 設定開始 would overwrite the start of the one just finished. */}
            <StampButton
              label={songs.length === 0 ? '新增歌曲' : '新增下一首'}
              shortcut="a"
              isNext={next === 'start'}
              onPress={onAddSong}
              className="grow sm:basis-full"
              testId="add-next-button"
            />
          </div>
        </Slot>

        {/* Without a selected song, the number that the next one will have. */}
        <Slot label={`開始 · 第 ${(selected ?? songs.length) + 1} 首`} time={song === null ? '—' : toHMS(song.startSeconds)}>
          <div className="mt-2 grid gap-1.5">
            <StampButton label="設定開始" shortcut="t" disabled={song === null} onPress={onSetStart} testId="set-start-button" />
            <StampButton label="跳到開始" shortcut="s" disabled={song === null} onPress={onSeekToStart} testId="seek-to-start-button" />
          </div>
        </Slot>

        <Slot label="結束" isNext={next === 'end'} time={endSeconds === null ? '—' : toHMS(endSeconds)}>
          <div className="mt-2 grid gap-1.5">
            <StampButton label="設定結束" shortcut="m" isNext={next === 'end'} disabled={song === null} onPress={onSetEnd} testId="set-end-button" />
            <StampButton label="跳到結束" shortcut="e" disabled={endSeconds === null} onPress={onSeekToEnd} testId="seek-to-end-button" />
          </div>
        </Slot>
      </div>
    </div>
  );
}
