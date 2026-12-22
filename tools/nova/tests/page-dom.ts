/**
 * The page runner of the DOM tests: it renders a page document in happy-dom the way a browser runs
 * it, with the browser features the pages lean on swapped for stubs a test can drive: `matchMedia`
 * (the OS colour scheme), `localStorage`, `fetch`, `turnstile` and the clipboard.
 *
 * tools/crystal/tests/page-dom.ts is a copy of this file: keep the two in step. Each worker has
 * its own because nothing under tools/shared/web imports an npm package, and happy-dom is a
 * devDependency of the worker's package. The tests reach the shared modules by relative path.
 */
import { Window, type Document } from 'happy-dom';
import { topLevelNames } from '../../shared/web/client-module-rules';

/**
 * A happy-dom window. The top-level `function`s and `var`s of the page's script are on it too, so a
 * test calls `win.showToast(...)`; those are typed `any` here, since the page owns their signatures.
 */
export type PageWindow = Window & Record<string, any>;

export interface LoadPageOptions {
  /** Where the page is served from, such as `https://crystal.oshi.tw/`. */
  url: string;
  /**
   * What `localStorage` holds when the page starts, or `'throws'` for a browser that refuses access
   * to it. happy-dom's script context turns a throwing getter into `undefined`, so in the page
   * `window.localStorage` reads as nothing and every use of it throws: as unusable as the browser's
   * own SecurityError.
   */
  storage?: Record<string, string> | 'throws';
  /** Whether the OS prefers dark when the page starts. Default `false`. */
  prefersDark?: boolean;
  /** Answers the page's `fetch` calls. Without it a call throws `unexpected fetch <url>`. */
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  /**
   * Runs on the window once the stubs are in place and before the page is written, so before any of
   * its scripts: for a test that has to be there first, such as one that records the timers a page
   * arms while it loads.
   */
  beforeScripts?: (win: PageWindow) => void;
}

export interface LoadedPage {
  win: PageWindow;
  doc: Document;
  /** The OS colour scheme: `setDark` updates what `matchMedia` answers, then fires `change`. */
  media: { setDark(dark: boolean): void };
  /** Records every text the page passes to `navigator.clipboard.writeText`. */
  clipboard: { writes: string[] };
  /** The messages of the errors the page has raised (`error` events on the window), from the load on. */
  errors: string[];
}

interface MediaChange {
  type: 'change';
  media: string;
  matches: boolean;
}

type MediaListener = (event: MediaChange) => void;

/**
 * One OS colour scheme behind every `prefers-color-scheme` query. The head detector writes its query
 * without a space (`(prefers-color-scheme:dark)`) and the theme control with one, so both spellings
 * answer from the same state. Any other query reads as not matching.
 */
function createMedia(startDark: boolean) {
  let dark = startDark;
  const listening: Array<{ media: string; read: () => boolean; listener: MediaListener }> = [];

  function matchMedia(query: string) {
    const key = query.replace(/\s+/g, '');
    const isDark = key === '(prefers-color-scheme:dark)';
    const isScheme = isDark || key === '(prefers-color-scheme:light)';
    const read = (): boolean => (isScheme ? dark === isDark : false);
    const add = (listener: MediaListener): void => {
      if (isScheme && !listening.some((entry) => entry.listener === listener && entry.media === query)) {
        listening.push({ media: query, read, listener });
      }
    };
    const remove = (listener: MediaListener): void => {
      const at = listening.findIndex((entry) => entry.listener === listener && entry.media === query);
      if (at !== -1) {
        listening.splice(at, 1);
      }
    };
    return {
      media: query,
      get matches(): boolean {
        return read();
      },
      onchange: null,
      addEventListener: (type: string, listener: MediaListener): void => {
        if (type === 'change') {
          add(listener);
        }
      },
      removeEventListener: (type: string, listener: MediaListener): void => {
        if (type === 'change') {
          remove(listener);
        }
      },
      addListener: add,
      removeListener: remove,
      dispatchEvent: (): boolean => false,
    };
  }

  return {
    matchMedia,
    /** The OS changes: queries answer the new value first, because the theme control asks again on `change`. */
    setDark(next: boolean): void {
      dark = next;
      for (const { media, read, listener } of [...listening]) {
        listener({ type: 'change', media, matches: read() });
      }
    },
  };
}

/**
 * Makes the page script's top-level names reachable from the test.
 *
 * happy-dom 21.0.4 compiles each classic script in a scope of its own, so unlike in a browser a
 * top-level `function foo` or `var x` does not become a property of `window`, and a test written as
 * `win.showToast(...)` would find nothing. So before the page is written, a snippet is appended to its
 * last inline script (the shell's: the client modules followed by the page's own code) that defines a
 * `window` getter for every top-level name that script declares. A getter and not a copy, so
 * `win.draft` always reads the current value of `var draft`.
 *
 * Only the test sees this; the markup the workers serve is untouched. A top-level name is one that
 * `topLevelNames` finds: a line that starts with `function name(` or `var name`, which is how the
 * client modules write theirs. The snippet starts on a line of its own, behind a `;`, so a page
 * script that ends in a `//` comment, or in a statement with no semicolon, cannot swallow or join it.
 */
function exposeScriptNames(html: string): string {
  const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(
    (script) => !/\bsrc\s*=/i.test(script[1]),
  );
  const last = inline.at(-1);
  if (last === undefined) {
    return html;
  }
  const names = new Set(topLevelNames(last[2]));
  if (names.size === 0) {
    return html;
  }
  const getters = [...names]
    .map(
      (name) =>
        `Object.defineProperty(window,${JSON.stringify(name)},{get:function(){return ${name}},configurable:true});`,
    )
    .join('');
  const closeTagAt = (last.index ?? 0) + last[0].length - '</script>'.length;
  return `${html.slice(0, closeTagAt)}\n;(function(){${getters}})();${html.slice(closeTagAt)}`;
}

/** What a `fetch` call was asked for, as a string. */
function requestUrl(input: unknown): string {
  if (typeof input === 'string') {
    return input;
  }
  const request = input as { url?: string; href?: string };
  return request.url ?? request.href ?? String(input);
}

function errorMessage(event: { error?: unknown; message?: string }): string {
  const error = event.error as { message?: string } | null | undefined;
  return error?.message ?? event.message ?? 'unknown error';
}

/**
 * Renders `html` as a page at `options.url` and waits until it has settled. The stubs are installed
 * before the page is written, so the head detector and the shell script see them. A page that raises
 * an error while loading is rejected, with the window closed; errors raised later collect in
 * `errors`.
 */
export async function loadPage(html: string, options: LoadPageOptions): Promise<LoadedPage> {
  const win = new Window({
    url: options.url,
    settings: {
      enableJavaScriptEvaluation: true,
      suppressInsecureJavaScriptEnvironmentWarning: true,
      disableJavaScriptFileLoading: true,
      handleDisabledFileLoadingAsSuccess: true,
    },
  }) as PageWindow;

  const errors: string[] = [];
  win.addEventListener('error', (event) => {
    errors.push(errorMessage(event as unknown as { error?: unknown; message?: string }));
  });

  const media = createMedia(options.prefersDark ?? false);
  Object.defineProperty(win, 'matchMedia', { value: media.matchMedia, configurable: true, writable: true });

  if (options.storage === 'throws') {
    Object.defineProperty(win, 'localStorage', {
      configurable: true,
      get(): never {
        throw new Error('SecurityError: access to localStorage is blocked');
      },
    });
  } else {
    for (const [key, value] of Object.entries(options.storage ?? {})) {
      win.localStorage.setItem(key, value);
    }
  }

  const answer =
    options.fetch ??
    ((url: string): Promise<Response> => {
      throw new Error(`unexpected fetch ${url}`);
    });
  Object.defineProperty(win, 'fetch', {
    value: (input: unknown, init?: RequestInit) => answer(requestUrl(input), init),
    configurable: true,
    writable: true,
  });

  win.turnstile = {
    resets: 0,
    reset(): void {
      this.resets += 1;
    },
  };

  const clipboard = {
    writes: [] as string[],
    writeText(text: string): Promise<void> {
      this.writes.push(text);
      return Promise.resolve();
    },
  };
  Object.defineProperty(win.navigator, 'clipboard', { value: clipboard, configurable: true });

  options.beforeScripts?.(win);
  win.document.write(exposeScriptNames(html));
  await win.happyDOM.waitUntilComplete();

  if (errors.length > 0) {
    await win.happyDOM.close();
    throw new Error(`the page raised an error while loading: ${errors.join('; ')}`);
  }
  return { win, doc: win.document, media: { setDark: media.setDark }, clipboard, errors };
}
