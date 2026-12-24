import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { toHMS } from '../lib/parse';
import { ignoreHeldEnter, isImeKey, thenGiveFocusBack } from '../lib/workbench';

export interface AuroraSong {
  id: string;
  name: string;
  artist: string;
  startSeconds: number;
  endSeconds: number | null;
}

function parseHMS(value: string): number | null {
  const m = value.trim().match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = m[1] ? parseInt(m[1], 10) : 0;
  return h * 3600 + parseInt(m[2]!, 10) * 60 + parseInt(m[3]!, 10);
}

/** How a missing end shows. */
const NO_END = '—';

// The markup of the table says its roles. On a phone `.table-stack` turns the table into blocks, and a browser then
// forgets that it is one. The linter knows nothing of that, and calls them redundant.

// A time of ten hours just fits its column, in a field too: on a phone, upright or on its side, the fields have larger text.
const TIME_WIDTH = '[--time-width:78px] large-fields:[--time-width:92px]';
/** The heads of the columns with their widths. 歌名 and 原唱 share what the others leave, 4 to 3. */
const COLUMNS = [
  ['#', 'w-[40px] px-2.5'],
  ['歌名', 'w-[calc((100cqi-40px-2*var(--time-width))*4/7)] px-2.5'],
  ['原唱', 'px-2.5'],
  ['開始', 'w-(--time-width) pr-0 pl-2.5'],
  ['結束', 'w-(--time-width) pr-0 pl-2.5'],
] as const;

function Cell({ className = '', children }: { className?: string; children: ReactNode }) {
  // react-doctor-disable-next-line react-doctor/no-interactive-element-to-noninteractive-role
  return <td role="cell" className={`p-0 ${className}`}>{children}</td>;
}

// What stands in a cell fills it, 44 px high, and draws its surface and its focus ring 4 px inside: a press never falls
// between two of them, and the box around the table cuts no ring off. A button and the field that takes its place have
// the same height, so that every row stays where it is when one is selected.
const CELL = 'min-h-11 w-full rounded-[14px] border-4 border-transparent bg-clip-padding text-left focus-visible:-outline-offset-2 focus-visible:[box-shadow:inset_var(--focus-ring)] forced-colors:border';
const FIELD = `input ${CELL} bg-glass-pop py-0 [box-shadow:inset_0_0_0_1px_var(--field-line)] placeholder:text-[13px]`;
// On a phone the times stand at the right edge.
const TIME = 'mono pr-0 pl-1.5 max-sm:pr-1.5 max-sm:pl-0 max-sm:text-right';
// On a phone a row has two lines, which stand close together though every button is 44 px high.
const UPPER_LINE = 'max-sm:pt-4 max-sm:pb-0';
const LOWER_LINE = 'max-sm:pt-0 max-sm:pb-4';

type TextField = 'name' | 'artist';

interface SongFieldProps {
  field: TextField;
  label: string;
  placeholder: string;
  value: string;
  className: string;
  /** The text that was just pressed, until the field that takes its place has taken the focus. */
  pressedRef: RefObject<TextField | null>;
  onWrite: (value: string) => void;
}

/** A field of the selected row. What is typed is in the song at once, so that what is saved is what is on the screen. */
function SongField({ field, label, placeholder, value, className, pressedRef, onWrite }: SongFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const heldRef = useRef(value);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input || pressedRef.current !== field) return;
    pressedRef.current = null;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }, [field, pressedRef]);

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isImeKey(event.nativeEvent)) return;
    if (event.key === 'Escape') onWrite(heldRef.current);
    // Not the Enter that pressed the text, and is still down.
    if (event.key === 'Enter' && !event.repeat) event.currentTarget.blur();
  };

  return (
    <input
      ref={inputRef}
      className={`${FIELD} px-1.5 ${className}`}
      aria-label={label}
      placeholder={placeholder}
      value={value}
      onFocus={() => { heldRef.current = value; }}
      onChange={(event) => onWrite(event.target.value)}
      onKeyDown={handleKeyDown}
    />
  );
}

interface TimeFieldProps {
  label: string;
  text: string;
  /** With what was typed, or null after Escape; and whether a key of the field ended it, not a focus that went on. */
  onEnd: (typed: string | null, byKey: boolean) => void;
}

function TimeField({ label, text, onEnd }: TimeFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isImeKey(event.nativeEvent)) return;
    if (event.key === 'Escape') onEnd(null, true);
    if (event.key === 'Enter') {
      // The button of the time gets the focus back at once, and the browser would press it with this very Enter.
      event.preventDefault();
      onEnd(event.currentTarget.value, true);
    }
  };

  return (
    <input
      ref={inputRef}
      className={`${FIELD} ${TIME}`}
      aria-label={label}
      defaultValue={text}
      onBlur={(event) => onEnd(event.target.value, false)}
      onKeyDown={handleKeyDown}
    />
  );
}

interface TimeCellProps {
  /** 第 n 首開始時間 or 第 n 首結束時間. */
  label: string;
  seconds: number | null;
  className: string;
  onSelect: () => void;
  onSeekTo: (seconds: number) => void;
  onType: (text: string) => void;
}

/** A time of a song. A press selects the song and jumps there; a double press or F2 edits it in place. */
function TimeCell({ label, seconds, className, onSelect, onSeekTo, onType }: TimeCellProps) {
  const [editedWith, setEditedWith] = useState<'pointer' | 'keyboard' | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // An edit that a key began and ended leaves the focus where it was; after the pointer the page has it.
  const returnsFocusRef = useRef(false);
  useLayoutEffect(() => {
    if (editedWith !== null || !returnsFocusRef.current) return;
    returnsFocusRef.current = false;
    buttonRef.current?.focus();
  }, [editedWith]);

  const text = seconds === null ? NO_END : toHMS(seconds);
  if (editedWith !== null) {
    return (
      <TimeField
        label={label}
        text={text}
        onEnd={(typed, byKey) => {
          if (typed !== null) onType(typed);
          returnsFocusRef.current = byKey && editedWith === 'keyboard';
          setEditedWith(null);
        }}
      />
    );
  }
  return (
    <button
      ref={buttonRef}
      type="button"
      className={`${CELL} ${TIME} underline-offset-3 hover:underline ${className}`}
      aria-label={seconds === null ? `${label}，還沒有設定` : `${label} ${text}`}
      title="點擊跳轉 / 雙擊編輯"
      onClick={thenGiveFocusBack(() => {
        onSelect();
        if (seconds !== null) onSeekTo(seconds);
      })}
      onDoubleClick={() => setEditedWith('pointer')}
      onKeyDown={(event) => {
        ignoreHeldEnter(event);
        if (event.key !== 'F2') return;
        event.preventDefault();
        onSelect();
        setEditedWith('keyboard');
      }}
    >
      {text}
    </button>
  );
}

interface SongRowProps {
  song: AuroraSong;
  /** Its place in the list, from 1. */
  number: number;
  isSelected: boolean;
  rowRef: RefObject<HTMLTableRowElement | null> | undefined;
  pressedRef: RefObject<TextField | null>;
  onSelect: () => void;
  onUpdate: (patch: Partial<AuroraSong>) => void;
  onSeekTo: (seconds: number) => void;
}

function SongRow({ song, number, isSelected, rowRef, pressedRef, onSelect, onUpdate, onSeekTo }: SongRowProps) {
  const textCell = (field: TextField, label: string, placeholder: string, className: string) => {
    const isEmpty = song[field].trim() === '';
    const text = isEmpty ? placeholder : song[field];
    const textLook = `${CELL} px-1.5 py-1 wrap-anywhere ${field === 'name' ? UPPER_LINE : LOWER_LINE} ${isEmpty ? 'text-fg-subtle' : className}`;
    if (isSelected) {
      return (
        <div className="grid grid-cols-1 items-center max-sm:items-start *:[grid-area:1/1]">
          {/* A long name takes several lines, and one in the field. Unseen, it keeps the row as high as it was: the second
              press of a double press would find another song under the pointer. */}
          <span className={`invisible ${textLook}`}>{text}</span>
          <SongField
            field={field}
            label={`第 ${number} 首${label}`}
            placeholder={placeholder}
            value={song[field]}
            className={className}
            pressedRef={pressedRef}
            onWrite={(value) => onUpdate({ [field]: value })}
          />
        </div>
      );
    }
    return (
      <button
        type="button"
        className={`${textLook} cursor-text sm:hover:bg-row-hover`}
        title="點擊編輯"
        onClick={thenGiveFocusBack(() => {
          pressedRef.current = field;
          onSelect();
        })}
      >
        {text}
      </button>
    );
  };

  // The colours of the times are too faint on the pink of the selected row: there they have the fields' white.
  return (
    // react-doctor-disable-next-line react-doctor/no-redundant-roles
    <tr
      ref={rowRef}
      role="row"
      className={`max-sm:grid max-sm:grid-cols-[40px_minmax(0,1fr)_var(--time-width)] max-sm:p-0 ${isSelected ? 'bg-selected' : ''}`}
      data-testid="song-row"
    >
      <Cell className={`max-sm:row-span-2 ${isSelected ? 'shadow-[inset_3px_0_0_var(--accent-fg)]' : ''}`}>
        <button
          type="button"
          className={`${CELL} mono pl-1.5 max-sm:h-full ${isSelected ? 'font-bold text-accent-fg' : 'text-fg-subtle sm:hover:bg-row-hover'}`}
          onClick={thenGiveFocusBack(onSelect)}
          aria-pressed={isSelected}
          aria-label={`選取第 ${number} 首：${song.name || '未命名歌曲'}`}
        >
          {String(number).padStart(2, '0')}
        </button>
      </Cell>
      <Cell>{textCell('name', '歌曲名稱', '歌名', 'font-semibold')}</Cell>
      <Cell className="max-sm:col-start-2 max-sm:row-start-2">{textCell('artist', '原唱', '原唱', 'text-fg-muted')}</Cell>
      <Cell className="max-sm:col-start-3 max-sm:row-start-1">
        <TimeCell
          label={`第 ${number} 首開始時間`}
          seconds={song.startSeconds}
          className={`text-tone-ok-fg ${isSelected ? 'bg-glass-pop' : UPPER_LINE}`}
          onSelect={onSelect}
          onSeekTo={onSeekTo}
          onType={(text) => {
            const seconds = parseHMS(text);
            if (seconds !== null) onUpdate({ startSeconds: seconds });
          }}
        />
      </Cell>
      <Cell className="max-sm:col-start-3 max-sm:row-start-2">
        <TimeCell
          label={`第 ${number} 首結束時間`}
          seconds={song.endSeconds}
          className={`text-tone-warn-fg ${isSelected ? 'bg-glass-pop' : LOWER_LINE}`}
          onSelect={onSelect}
          onSeekTo={onSeekTo}
          onType={(text) => {
            const isCleared = text.trim() === '' || text.trim() === NO_END;
            const seconds = parseHMS(text);
            if (isCleared || seconds !== null) onUpdate({ endSeconds: seconds });
          }}
        />
      </Cell>
    </tr>
  );
}

interface SongListEditorProps {
  songs: AuroraSong[];
  selectedIndex: number | null;
  onSelect: (index: number) => void;
  onUpdate: (index: number, patch: Partial<AuroraSong>) => void;
  onSeekTo: (seconds: number) => void;
}

/** The songs as a table, with the selected one to be written in. */
export default function SongListEditor({ songs, selectedIndex, onSelect, onUpdate, onSeekTo }: SongListEditorProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const selectedRowRef = useRef<HTMLTableRowElement>(null);
  const pressedRef = useRef<TextField | null>(null);
  const selectedId = selectedIndex === null ? undefined : songs[selectedIndex]?.id;

  // The selected row comes into view in the box that scrolls, and nothing else moves: a song is added from the player,
  // too, and the page must stay there. Where the box has the height of its rows there is nothing to scroll.
  useLayoutEffect(() => {
    const box = boxRef.current;
    const row = selectedRowRef.current;
    if (!box || !row) return;
    const viewTop = box.getBoundingClientRect().top + box.clientTop;
    const viewBottom = viewTop + box.clientHeight;
    const { bottom } = row.getBoundingClientRect();
    // With the first song comes the head of the table.
    const { top } = (selectedIndex === 0 ? row.closest('table')! : row).getBoundingClientRect();
    if (top < viewTop) box.scrollTop -= viewTop - top;
    else if (bottom > viewBottom) box.scrollTop += bottom - viewBottom;
  }, [selectedIndex, selectedId]);

  if (songs.length === 0) {
    return (
      <div className="rounded-[14px] border border-line-soft bg-field px-4 py-10 text-center" data-testid="song-list-editor">
        <p className="font-semibold">尚未新增歌曲</p>
        <p className="mt-1 text-[12.5px] text-fg-muted">按「新增歌曲」記下現在的時間，或用「貼上匯入」</p>
      </div>
    );
  }
  return (
    <div
      ref={boxRef}
      className="@container touch-manipulation overflow-hidden rounded-[14px] border border-line-soft bg-field text-[13px] lg:overflow-y-auto"
      data-testid="song-list-editor"
    >
      {/* react-doctor-disable-next-line react-doctor/no-redundant-roles */}
      <table role="table" className={`table table-stack table-fixed ${TIME_WIDTH}`}>
        {/* react-doctor-disable-next-line react-doctor/no-redundant-roles */}
        <thead role="rowgroup">
          {/* react-doctor-disable-next-line react-doctor/no-redundant-roles */}
          <tr role="row">
            {COLUMNS.map(([name, className]) => (
              // react-doctor-disable-next-line react-doctor/no-redundant-roles
              <th key={name} role="columnheader" scope="col" className={className}>{name}</th>
            ))}
          </tr>
        </thead>
        {/* react-doctor-disable-next-line react-doctor/no-redundant-roles */}
        <tbody role="rowgroup">
          {songs.map((song, index) => (
            <SongRow
              key={song.id}
              song={song}
              number={index + 1}
              isSelected={index === selectedIndex}
              rowRef={index === selectedIndex ? selectedRowRef : undefined}
              pressedRef={pressedRef}
              onSelect={() => onSelect(index)}
              onUpdate={(patch) => onUpdate(index, patch)}
              onSeekTo={onSeekTo}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}
