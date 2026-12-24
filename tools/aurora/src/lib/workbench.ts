import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent } from 'react';
import type { AuroraSong } from '../components/SongListEditor';

/**
 * What comes next: the end of the selected song while it has none, otherwise the start of a new song. A song is started
 * by adding it, so 'start' does not stand for 設定開始: that would overwrite the start of the song just finished.
 */
export function nextStampAction(song: AuroraSong | null): 'start' | 'end' {
  return song !== null && song.endSeconds === null ? 'end' : 'start';
}

/** How far into the video a time is, in percent, kept between its start and its end. */
export function timelinePercent(seconds: number, durationSeconds: number): number {
  return Math.min(100, Math.max(0, (seconds * 100) / durationSeconds));
}

export interface TimelineBlock {
  /** The song's place in the list. */
  index: number;
  leftPct: number;
  widthPct: number;
  /** The song has no end yet. */
  open: boolean;
}

/**
 * Where each song lies on the timeline, in the order of the list; nothing until the length is known. An open song
 * reaches to the player or to the next later start, whichever comes first, so it does not lie over the songs after it.
 * One that would end before its start has no width.
 */
export function timelineBlocks(songs: AuroraSong[], durationSeconds: number, nowSeconds: number): TimelineBlock[] {
  if (!(durationSeconds > 0)) return [];
  const starts = songs.map((song) => song.startSeconds);
  const onTrack = (seconds: number) => Math.min(durationSeconds, Math.max(0, seconds));
  return songs.map((song, index) => {
    const start = onTrack(song.startSeconds);
    const end = onTrack(song.endSeconds ?? Math.min(nowSeconds, ...starts.filter((other) => other > song.startSeconds)));
    return {
      index,
      leftPct: timelinePercent(start, durationSeconds),
      // From whole seconds: as the difference of two percentages, equally long songs would differ in the last digit.
      widthPct: timelinePercent(end - start, durationSeconds),
      open: song.endSeconds === null,
    };
  });
}

/**
 * The click of a button beside the player or the list. Chrome gives the focus to the button that is clicked, and Space
 * would then press it once more instead of playing, so after a press with the pointer the focus goes back to the page. A
 * press with the keyboard (its click has a `detail` of 0) keeps it: there the focus is the way through the page.
 */
export function thenGiveFocusBack(action: (event: MouseEvent<HTMLElement>) => void) {
  return (event: MouseEvent<HTMLElement>) => {
    action(event);
    if (event.detail > 0) event.currentTarget.blur();
  };
}

/** The click of a link to a new tab: this page stays as it is, and Space is to play once the reader is back. */
export const giveFocusBack = thenGiveFocusBack(() => {});

/**
 * The keydown of a button that has to be pressed anew for each time it acts. A held Enter presses the button that has the
 * focus again and again, and that may be another one by then.
 */
export function ignoreHeldEnter(event: ReactKeyboardEvent): void {
  if (event.key === 'Enter' && event.repeat) event.preventDefault();
}

/**
 * Whether something lies over the page: an open dialog, or what marks itself with `data-covers-page`, the 選單 sheet and
 * the submit dialog. What is under it takes no key then, wherever the focus is: no key of the page, and no Escape of a
 * question.
 */
export function isPageCovered(): boolean {
  return document.querySelector('dialog[open], [data-covers-page]:not([hidden])') !== null;
}

/**
 * Whether a key is for an IME, where Enter picks a word and Escape drops it. Safari sends the one that ends a composition
 * after it, with `isComposing` false and keyCode 229.
 */
export function isImeKey({ isComposing, keyCode }: KeyboardEvent): boolean {
  return isComposing || keyCode === 229;
}
