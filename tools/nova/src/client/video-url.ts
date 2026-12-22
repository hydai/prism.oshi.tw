/**
 * Client module: the video id in a YouTube URL, read as Nova reads it. For what a client module is,
 * see tools/shared/web/client/storage.ts.
 *
 * Nova lists a video by the id its parseYoutubeVideoUrl (tools/nova/src/validate.ts) reads from a
 * URL, so the browser reads an id the same way, quirks included: the watch pattern is greedy, so it
 * takes the last v= of the query (watch?v=AAA&rev=1 reads as video 1), and the patterns are tried in
 * this order, watch, live, youtu.be.
 *
 * Declares:
 * - `parseYoutubeVideoUrl(raw)`: `{ videoId, canonical }`, or `null` for text it does not read.
 * - `videoIdOf(url)`: the id alone, or `null`.
 */
export const VIDEO_URL_JS = String.raw`
function parseYoutubeVideoUrl(raw) {
  var trimmed = raw.trim();
  var watchMatch = trimmed.match(/(?:https?:\/\/)?(?:www\.)?youtube\.com\/watch\?.*v=([a-zA-Z0-9_-]+)/);
  if (watchMatch) return { videoId: watchMatch[1], canonical: 'https://www.youtube.com/watch?v=' + watchMatch[1] };
  var liveMatch = trimmed.match(/(?:https?:\/\/)?(?:www\.)?youtube\.com\/live\/([a-zA-Z0-9_-]+)/);
  if (liveMatch) return { videoId: liveMatch[1], canonical: 'https://www.youtube.com/watch?v=' + liveMatch[1] };
  var shortMatch = trimmed.match(/(?:https?:\/\/)?youtu\.be\/([a-zA-Z0-9_-]+)/);
  if (shortMatch) return { videoId: shortMatch[1], canonical: 'https://www.youtube.com/watch?v=' + shortMatch[1] };
  return null;
}

function videoIdOf(url) {
  var parsed = parseYoutubeVideoUrl(url);
  return parsed ? parsed.videoId : null;
}
`;
