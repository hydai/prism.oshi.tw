/**
 * A VTuber's avatar as server markup: a tile with the first character of the name, in one of the
 * shell's five gradients, and the picture over it when there is one (client/image-fallback).
 */
import { escapeHtml } from '../../shared/web/html';

/** The shell styles `.avatar-1` to `.avatar-5`. */
const TONES = 5;

/** djb2 over the key's code points: the same key is the same gradient wherever it is drawn. */
function toneOf(key: string): number {
  let hash = 5381;
  for (const character of key) hash = (hash * 33 + character.codePointAt(0)!) >>> 0;
  return (hash % TONES) + 1;
}

/**
 * `span.avatar.avatar-<1–5>` holding the first character of `name`, its gradient picked from `key`
 * (the VTuber's slug, or else an ID). With a `url`, an `img.avatar[data-fallback]` comes first and
 * the tile after it is `hidden`.
 */
export function avatarHtml(name: string, url: string, key: string): string {
  const initial = escapeHtml(Array.from(name.trim())[0] ?? '');
  const tile = `<span class="avatar avatar-${toneOf(key)}" aria-hidden="true"${url ? ' hidden' : ''}>${initial}</span>`;
  return url ? `<img class="avatar" src="${escapeHtml(url)}" alt="" loading="lazy" data-fallback>${tile}` : tile;
}
