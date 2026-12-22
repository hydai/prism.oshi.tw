import { DEFAULT_TOOL_ORIGINS } from '../../../shared/web/tool-nav';
import { renderPage } from '../page';
import { normalizeYoutubeChannelUrl } from '../validate';
import { CHANNEL_URL_JS } from './channel-url';

declare const process: { exitCode?: number };

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

/** The browser's reader, evaluated as the page evaluates it. */
const { parseYoutubeChannelUrl, readableChannelUrl } = new Function(`${CHANNEL_URL_JS}\nreturn { parseYoutubeChannelUrl, readableChannelUrl };`)() as {
  parseYoutubeChannelUrl(raw: string): { canonical: string; normalized: string } | null;
  readableChannelUrl(canonical: string): string;
};

/**
 * Nova refuses what normalizeYoutubeChannelUrl cannot read and tells duplicates by what it makes of the URL, so the
 * form, which shows and fills in by the same reading, must agree with it on every URL, quirks included: any host
 * with youtube.com in it passes, a bare @handle is a channel, and a URL with no scheme is none. The readings are
 * pinned too, so that an edit to Nova's alone fails here as well.
 */
function testParsesUrlsAsNovaDoes(): void {
  const read = (url: string): string | null => {
    const nova = normalizeYoutubeChannelUrl(url);
    const got = JSON.stringify(parseYoutubeChannelUrl(url));
    assert(got === JSON.stringify(nova), `the form reads ${JSON.stringify(url)} as Nova does: ${got} vs ${JSON.stringify(nova)}`);
    return nova?.normalized ?? null;
  };
  const at = (path: string): string => `https://www.youtube.com/${path}`;
  const vectors: Array<[string, string | null]> = [
    ['https://www.youtube.com/@MizukiPrism', at('@mizukiprism')],
    ['@MizukiPrism', at('@mizukiprism')],
    ['http://youtube.com/@x/', at('@x')],
    ['https://www.youtube.com/@x///', at('@x')],
    ['https://m.youtube.com/channel/UCabc123', at('channel/ucabc123')],
    ['https://www.youtube.com/c/Custom', at('c/custom')],
    ['https://www.youtube.com/@x?si=abc#top', at('@x')],
    ['HTTPS://WWW.YOUTUBE.COM/CHANNEL/UCABC', at('channel/ucabc')],
    ['https://www.youtube.com/@浠', at('@%e6%b5%a0')],
    ['https://notyoutube.com/@x', at('@x')],
    ['https://youtube.com.example.org/@x', at('@x')],
    ['https://youtu.be/@x', null],
    ['https://www.youtube.com/@x/videos', null],
    ['https://www.youtube.com/user/x', null],
    ['https://www.youtube.com/watch?v=abc', null],
    ['https://www.youtube.com/', null],
    ['https://www.youtube.com/%40x', null],
    ['www.youtube.com/@x', null],
    ['youtube.com/@x', null],
    ['@x/videos', null],
    ['@', null],
    [' @x', null],
    ['https://example.com/@x', null],
    ['not a url', null],
    ['', null],
  ];
  for (const [url, normalized] of vectors) {
    assert(read(url) === normalized, `Nova reads ${JSON.stringify(url)} as ${normalized} (saw ${read(url)})`);
  }
  // The canonical URL keeps the case of what was typed.
  assert(parseYoutubeChannelUrl('@MizukiPrism')?.canonical === at('@MizukiPrism'), 'the handle keeps its case');
  // And every combination of a scheme, a host and a path, so that an edit to one copy alone fails here.
  const schemes = ['', 'http://', 'https://', 'https://www.', 'www.', 'https://m.', '//'];
  const hosts = ['youtube.com', 'YouTube.com', 'youtu.be', 'example.com', 'notyoutube.com', 'youtube.com:443'];
  const paths = ['', '/', '/@Abc', '/@Abc/', '/channel/UCaB', '/c/Xy', '/C/Xy', '/user/z', '/@Abc/videos', '/@Abc?x=1', '//@Abc', '/@A%2Fb'];
  let compared = 0;
  for (const scheme of schemes) {
    for (const host of hosts) {
      for (const path of paths) {
        read(`${scheme}${host}${path}`);
        read(path.replace(/^\/+/, ''));
        compared++;
      }
    }
  }
  assert(compared === 504, `every combination is compared (${compared})`);
  console.log('the form reads channel URLs as Nova does');
}

/** What a visitor reads of a canonical URL: the handle in its own script, and everything else as it is. */
function testReadsAsTyped(): void {
  const at = (path: string): string => `https://www.youtube.com/${path}`;
  const vectors: Array<[canonical: string, shown: string]> = [
    ['@MizukiPrism', '@MizukiPrism'],
    ['@%E6%B5%A0Mizuki', '@浠Mizuki'],
    ['channel/%e6%b5%a0', 'channel/浠'],
    ['@%C3%A9t%C3%A9', '@été'],
    // Undoing these could change what the address names.
    ['@a%20b%2Fc%3F%23%25', '@a%20b%2Fc%3F%23%25'],
    ['@100%', '@100%'],
    ['@100%%E6%B5%A0', '@100%浠'],
    // No UTF-8: left as it is, beside what is.
    ['@%E6%B5', '@%E6%B5'],
    ['@%FF/x%E6%B5%A0', '@%FF/x浠'],
  ];
  for (const [canonical, shown] of vectors) {
    assert(readableChannelUrl(at(canonical)) === at(shown), `${canonical} reads ${shown} (saw ${readableChannelUrl(at(canonical))})`);
  }
  // What is shown names the channel that was read.
  for (const url of ['@浠Mizuki', 'https://www.youtube.com/@%e6%b5%a0%20x', 'https://www.youtube.com/c/歌回']) {
    const read = parseYoutubeChannelUrl(url);
    assert(read !== null && parseYoutubeChannelUrl(readableChannelUrl(read.canonical))?.normalized === read.normalized, `${url} still names its channel`);
  }
  console.log('a channel URL reads as it was typed');
}

function testThePageCarriesTheModule(): void {
  assert(renderPage('k', 'n', DEFAULT_TOOL_ORIGINS).includes(CHANNEL_URL_JS), 'the page reads URLs with this module');
  console.log('the form carries the module it is tested by');
}

try {
  testParsesUrlsAsNovaDoes();
  testReadsAsTyped();
  testThePageCarriesTheModule();
  console.log('client/channel-url.test: all passed');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
