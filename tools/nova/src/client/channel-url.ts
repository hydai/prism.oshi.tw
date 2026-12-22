/**
 * Client module: reading a YouTube channel URL the way Nova does. For what a client module is, see
 * tools/shared/web/client/storage.ts.
 *
 * Declares:
 * - `parseYoutubeChannelUrl(raw)`: `{ canonical, normalized }`, or `null` for text that names no channel.
 *   `canonical` is the channel's address with the case of what was typed; `normalized` is it in lower case, which
 *   is what Nova tells duplicates by. A mirror of normalizeYoutubeChannelUrl (../validate.ts), quirks included:
 *   `raw` is read as it is, a bare `@handle` is a channel, a URL with no scheme is none, and any host that
 *   contains `youtube.com` passes. channel-url.test.ts holds the two to the same answer.
 * - `readableChannelUrl(canonical)`: that address as a visitor reads it, its characters beyond ASCII decoded. A
 *   percent-encoded ASCII character stays, since undoing one could change what the address names, and so does a run
 *   of bytes that is no UTF-8.
 */
export const CHANNEL_URL_JS = String.raw`
function parseYoutubeChannelUrl(raw) {
  var url;
  try {
    url = new URL(raw.charAt(0) === '@' ? 'https://www.youtube.com/' + raw : raw);
  } catch (e) {
    return null;
  }
  if (url.hostname.indexOf('youtube.com') === -1) return null;
  var path = url.pathname.replace(/\/+$/, '');
  var match = path.toLowerCase().match(/^\/(channel\/[^/]+|c\/[^/]+|@[^/]+)$/);
  if (!match) return null;
  var original = path.match(/^\/(channel\/[^/]+|c\/[^/]+|@[^/]+)$/i);
  return {
    canonical: 'https://www.youtube.com/' + original[1],
    normalized: 'https://www.youtube.com/' + match[1]
  };
}

function readableChannelUrl(canonical) {
  return canonical.replace(/(%[89a-f][0-9a-f])+/gi, function (bytes) {
    try {
      return decodeURIComponent(bytes);
    } catch (e) {
      return bytes;
    }
  });
}
`;
