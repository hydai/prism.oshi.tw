/**
 * The public tools as one family: their pages, their origins, the top bar's links and the copy the
 * Nova and Crystal shell (./studio-shell) and Aurora's header share.
 *
 * Pure data, importing nothing: Aurora imports this module with the DOM lib, and the workers compile
 * it with workers-types.
 */

export type ToolPage = 'nova-vtuber' | 'nova-vod' | 'nova-status' | 'crystal-report' | 'crystal-qa' | 'aurora';

/** Each tool's origin: scheme, host and port, with no trailing slash. */
export interface ToolOrigins {
  nova: string;
  crystal: string;
  aurora: string;
}

export const DEFAULT_TOOL_ORIGINS: Readonly<ToolOrigins> = {
  nova: 'https://nova.oshi.tw',
  crystal: 'https://crystal.oshi.tw',
  aurora: 'https://aurora.oshi.tw',
};

export const PRISM_URL = 'https://prism.oshi.tw';
export const WORDMARK = 'Prism 投稿';
export const FOOTER_TAGLINE = 'Prism — 為你喜愛的 VTuber 打造歌單頁面';

/** The optional worker vars that point the cross-tool links at local servers. */
export interface ToolOriginEnv {
  PUBLIC_NOVA_ORIGIN?: string;
  PUBLIC_CRYSTAL_ORIGIN?: string;
  PUBLIC_AURORA_ORIGIN?: string;
}

/** The origin of an http(s) URL, or `fallback` for anything else: missing, unparsable or another scheme. */
function originOr(value: string | undefined, fallback: string): string {
  if (value === undefined) return fallback;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return fallback;
  }
  return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : fallback;
}

/** The production origins, each overridable by its `PUBLIC_*_ORIGIN` var for a local run. */
export function toolOriginsFrom(env: ToolOriginEnv): ToolOrigins {
  return {
    nova: originOr(env.PUBLIC_NOVA_ORIGIN, DEFAULT_TOOL_ORIGINS.nova),
    crystal: originOr(env.PUBLIC_CRYSTAL_ORIGIN, DEFAULT_TOOL_ORIGINS.crystal),
    aurora: originOr(env.PUBLIC_AURORA_ORIGIN, DEFAULT_TOOL_ORIGINS.aurora),
  };
}

export interface NavLink {
  page: ToolPage;
  label: string;
  href: string;
  current: boolean;
}

/** The nav, in order: each page with its tool and its path on that tool's host. */
const TOOL_PAGES: ReadonlyArray<{ page: ToolPage; tool: keyof ToolOrigins; label: string; path: string }> = [
  { page: 'nova-vtuber', tool: 'nova', label: '推薦 VTuber', path: '/' },
  { page: 'nova-vod', tool: 'nova', label: '提交歌回', path: '/vod' },
  { page: 'nova-status', tool: 'nova', label: '提交狀態', path: '/status' },
  { page: 'crystal-report', tool: 'crystal', label: '回報問題', path: '/' },
  { page: 'crystal-qa', tool: 'crystal', label: 'Q&A', path: '/qa' },
  { page: 'aurora', tool: 'aurora', label: 'Aurora 編輯器', path: '/' },
];

/**
 * The six links, as seen from `current`. A page of the current page's own tool is linked by its bare
 * path, so it stays on whatever host serves the page; any other tool's page by `origin + path`.
 */
export function navLinks(current: ToolPage, origins: ToolOrigins): NavLink[] {
  const currentTool = TOOL_PAGES.find((entry) => entry.page === current)?.tool;
  return TOOL_PAGES.map(({ page, tool, label, path }) => ({
    page,
    label,
    href: tool === currentTool ? path : `${origins[tool]}${path}`,
    current: page === current,
  }));
}
