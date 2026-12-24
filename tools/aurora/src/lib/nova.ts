import { AURORA_TOOL_ORIGINS } from './origins';

export const NOVA_ORIGIN = AURORA_TOOL_ORIGINS.nova;

export interface StreamerOption {
  slug: string;
  display_name: string;
  avatar_url: string;
}

/** What Nova knows of a video: each is null when it gave none. */
export interface VideoInfo {
  title: string | null;
  date: string | null;
}

interface CurrentList {
  archived: boolean;
  text: string;
  revision?: string;
}

async function requestNovaJson<T>(
  path: string,
  signal: AbortSignal,
  fetchImpl: typeof fetch,
): Promise<T> {
  const response = await fetchImpl(`${NOVA_ORIGIN}${path}`, { signal });
  if (!response.ok) {
    throw new Error(`Nova API request failed with status ${response.status}`);
  }
  return response.json() as Promise<T>;
}

/** The VTuber's name, or the slug where the list does not have it. */
export function streamerName(options: StreamerOption[], slug: string): string {
  return options.find((option) => option.slug === slug)?.display_name ?? slug;
}

function isStreamerOption(value: unknown): value is StreamerOption {
  if (!value || typeof value !== 'object') return false;
  const streamer = value as Record<string, unknown>;
  return typeof streamer.slug === 'string'
    && typeof streamer.display_name === 'string'
    && typeof streamer.avatar_url === 'string';
}

export async function loadNovaStreamers(
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<StreamerOption[]> {
  const data = await requestNovaJson<unknown>('/vod/api/streamers', signal, fetchImpl);
  if (!Array.isArray(data) || !data.every(isStreamerOption)) {
    throw new Error('Nova streamer response has an invalid shape');
  }
  return data;
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/** The video's title and stream date. Nova sends '' for one it does not know: today that is every date on this route. */
export async function loadNovaVideoInfo(
  videoUrl: string,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<VideoInfo> {
  const info = await requestNovaJson<{ title?: unknown; date?: unknown } | null>(
    `/vod/api/video-info?url=${encodeURIComponent(videoUrl)}`,
    signal,
    fetchImpl,
  );
  return { title: textOrNull(info?.title), date: textOrNull(info?.date) };
}

/**
 * Whether the video is in the archive for the VTuber. An answer without a boolean `archived` is a failure to load:
 * a malformed body, or the bare `{ exists: false }` that an address Nova cannot read gets.
 */
export async function loadNovaArchived(
  streamerSlug: string,
  videoUrl: string,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const check = await requestNovaJson<{ archived?: unknown } | null>(
    `/vod/api/check?streamer_slug=${encodeURIComponent(streamerSlug)}&url=${encodeURIComponent(videoUrl)}`,
    signal,
    fetchImpl,
  );
  if (typeof check?.archived !== 'boolean') {
    throw new Error('Nova check response has an invalid shape');
  }
  return check.archived;
}

function isCurrentList(value: unknown): value is CurrentList {
  if (!value || typeof value !== 'object') return false;
  const list = value as Record<string, unknown>;
  return typeof list.archived === 'boolean'
    && typeof list.text === 'string'
    && (list.revision === undefined || typeof list.revision === 'string');
}

/**
 * The public song list of an archived VOD as paste text, which `parseTextToSongs` reads back, and its
 * revision: a submission sends the revision back as `base_revision`, and Nova refuses it (409
 * `list_changed`) if the list changed since it was loaded. `revision` is null when Nova gave none: for
 * anything not archived, and from a Nova that predates revisions.
 * Anything that is not archived is a 200 `{ archived: false, text: '' }`, so a non-2xx answer
 * (403 for an untrusted request, 400 for a bad URL) or a malformed body is a failure to load.
 */
export async function loadNovaCurrentList(
  streamerSlug: string,
  videoUrl: string,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<{ archived: boolean; text: string; revision: string | null }> {
  const data = await requestNovaJson<unknown>(
    `/vod/api/current?streamer_slug=${encodeURIComponent(streamerSlug)}&url=${encodeURIComponent(videoUrl)}`,
    signal,
    fetchImpl,
  );
  if (!isCurrentList(data)) {
    throw new Error('Nova current list response has an invalid shape');
  }
  return { archived: data.archived, text: data.text, revision: data.revision ?? null };
}

/** What Nova did with a submission, as the page goes on from it. */
export type SubmitOutcome =
  | { type: 'receipt'; id: string; correction: boolean }
  | { type: 'notice'; message: string }
  | { type: 'error'; message: string };

/**
 * What Aurora does with Nova's answer to a submission (201, 422 `no_changes`, 409 `list_changed`, or any error).
 * A 201 is taken: Nova has the submission, and its receipt shows the ID it gave, whatever that looks like, and links to
 * it, with its own steps for a correction. Only one with no ID counts as a failure: a receipt has nothing to show of it.
 * `no_changes` is a notice, not an error: the list repeats the archived one, so there is nothing to fix. `list_changed`
 * is an error: the archived list changed after it was loaded, so the correction has to be made again against a reload.
 */
export function submitOutcome(status: number, data: unknown): SubmitOutcome {
  const answer: { id?: unknown; kind?: unknown; error?: unknown } =
    data !== null && typeof data === 'object' ? data : {};
  const failed = { type: 'error', message: '提交失敗，請稍後再試' } as const;

  if (status === 201) {
    return typeof answer.id === 'string' && answer.id !== ''
      ? { type: 'receipt', id: answer.id, correction: answer.kind === 'correction' }
      : failed;
  }
  if (status === 422 && answer.error === 'no_changes') {
    return { type: 'notice', message: '與目前歌單相同，沒有需要修正的地方' };
  }
  if (status === 409 && answer.error === 'list_changed') {
    return {
      type: 'error',
      message: '目前歌單在你載入之後更新過了。請按「載入目前歌單」重新載入（會取代編輯器裡的內容），再修正一次。',
    };
  }
  return typeof answer.error === 'string' && answer.error !== '' ? { type: 'error', message: answer.error } : failed;
}
