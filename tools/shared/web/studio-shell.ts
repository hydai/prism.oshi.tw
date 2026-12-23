/**
 * The Prism Studio page shell: the one HTML document every Nova and Crystal page is poured
 * into. It owns the head (the theme detector first, the fonts, the tokens and ./studio-css, the
 * optional Turnstile loader), the top bar with the tool nav and the three-state theme control, the
 * 選單 sheet, the page head, the footer, the live regions and the one page script. On a page with the
 * Turnstile widget it also tells a visitor without JavaScript that the form cannot be sent that way.
 *
 * Framework-free: a plain string, built from template strings and `escapeHtml`, importing nothing
 * but its siblings. Every inline `<script>` and `<style>` carries the request's CSP
 * nonce, right after the tag name.
 */
import { FEEDBACK_JS } from './client/feedback';
import { NAV_JS } from './client/nav';
import { STORAGE_JS } from './client/storage';
import { PUBLIC_THEME_DETECT_SCRIPT, THEME_JS } from './client/theme';
import { escapeHtml } from './html';
import { STUDIO_CSS } from './studio-css';
import { studioTokenCss } from './studio-tokens';
import { SPARKLE_SVG, svgIcon } from './theme';
import {
  FOOTER_TAGLINE,
  PRISM_URL,
  WORDMARK,
  navLinks,
  type NavLink,
  type ToolOrigins,
  type ToolPage,
} from './tool-nav';

export interface StudioShellParts {
  /** Text for `<title>`; escaped here. */
  title: string;
  /** The page being rendered: its nav link is marked current, and its tool's links are bare paths. */
  page: ToolPage;
  /** Where the other tools live (`toolOriginsFrom(env)`). */
  origins: ToolOrigins;
  /** The small line over the heading, such as `Nova · 投稿`; escaped here. */
  eyebrow: string;
  /** The page's `h1`; escaped here. */
  heading: string;
  /** The one-line description under the heading; escaped here. */
  description: string;
  /** Trusted markup on the right of the page head, such as a link to 查看我的提交狀態. */
  headerAction?: string;
  /** Trusted markup: everything in `main` after the page head. */
  body: string;
  /** CSS of this page alone, after the shell's stylesheet so it wins. */
  pageCss?: string;
  /** The page's own script, run after SHELL_JS in the same `<script>`. */
  script?: string;
  /** The page has a form with the Cloudflare Turnstile widget: loads its script, and says that the form needs JavaScript. */
  turnstile?: boolean;
  /** CSP nonce for every inline `<script>` and `<style>`. An empty string throws. */
  nonce: string;
}

/**
 * The shell's client script: the storage, theme, 選單 sheet and feedback modules, then the theme
 * control on every `button[data-theme-choice]` and the sheet's wiring. It runs at the end of `<body>`,
 * after both copies of the control and the sheet. Page scripts read and write through `shellStorage`
 * (`null` when the browser keeps nothing) and call the feedback helpers (`showToast` and the rest).
 */
export const SHELL_JS = `${STORAGE_JS}${THEME_JS}${NAV_JS}${FEEDBACK_JS}
var shellStorage = openStorage(window);
initThemeControl(window, document, shellStorage);
initNavSheet(document);
`;

const FONTS_URL =
  'https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400..800&family=JetBrains+Mono:wght@400;600&display=swap';

const TURNSTILE_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js';

const NEEDS_SCRIPT =
  '<noscript><div class="note tone-warn"><span>這個表單需要 JavaScript 才能送出，請開啟後重新整理。</span></div></noscript>';

/** The three theme choices, in the control's order. */
const THEME_CHOICES = [
  { choice: 'light', label: '淺色', icon: 'sun' },
  { choice: 'dark', label: '深色', icon: 'moon' },
  { choice: 'system', label: '系統', icon: 'monitor' },
] as const;

/** The six tool links. Each navigates in the same tab, across hosts too. */
function navAnchors(links: readonly NavLink[]): string {
  return links
    .map(
      (link) =>
        `<a href="${escapeHtml(link.href)}"${link.current ? ' aria-current="page"' : ''}>${escapeHtml(link.label)}</a>`,
    )
    .join('');
}

/** The Segmented group of the three-state theme control; THEME_JS presses the current choice. */
function themeControl(): string {
  const buttons = THEME_CHOICES.map(
    ({ choice, label, icon }) =>
      `<button type="button" data-theme-choice="${choice}" aria-label="${label}" aria-pressed="false">${svgIcon(icon, 17)}</button>`,
  ).join('');
  return `<div class="seg theme-seg" role="group" aria-label="主題">${buttons}</div>`;
}

/** 前往 Prism: the one link of the shell that opens a new tab. */
function prismLink(content: string, className?: string): string {
  const classAttr = className === undefined ? '' : ` class="${className}"`;
  return `<a${classAttr} href="${PRISM_URL}" target="_blank" rel="noopener">${content}</a>`;
}

/** Render one complete page document. */
export function studioShell(parts: StudioShellParts): string {
  if (parts.nonce === '') {
    throw new Error('studioShell: nonce must be non-empty');
  }
  const nonceAttr = ` nonce="${escapeHtml(parts.nonce)}"`;
  const links = navLinks(parts.page, parts.origins);
  const hrefOf = (page: ToolPage): string => escapeHtml(links.find((link) => link.page === page)?.href ?? '/');
  const anchors = navAnchors(links);
  const theme = themeControl();
  const prismButton = prismLink(`前往 Prism${svgIcon('external', 13)}`, 'btn btn-ghost');
  const turnstile = parts.turnstile
    ? `\n  <script${nonceAttr} src="${TURNSTILE_URL}" async defer></script>`
    : '';
  const needsScript = parts.turnstile ? `\n    ${NEEDS_SCRIPT}` : '';

  // The detector sets html.dark before first paint, so it runs ahead of every stylesheet.
  return `<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(parts.title)}</title>
  <script${nonceAttr}>${PUBLIC_THEME_DETECT_SCRIPT}</script>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="${escapeHtml(FONTS_URL)}" rel="stylesheet" />
  <style${nonceAttr}>${studioTokenCss()}${STUDIO_CSS}${parts.pageCss ?? ''}</style>${turnstile}
</head>
<body class="studio-page">
  <header class="topbar">
    <div class="topbar-inner">
      <a class="wordmark" href="${escapeHtml(links[0].href)}"><span>${SPARKLE_SVG}</span>${WORDMARK}</a>
      <nav class="nav" aria-label="工具">${anchors}</nav>
      <div>${theme}${prismButton}</div>
      <button type="button" class="menu-btn" aria-expanded="false" aria-controls="nav-sheet">${svgIcon('menu', 18)}選單</button>
    </div>
  </header>
  <div class="sheet" id="nav-sheet" hidden>
    <nav aria-label="工具">${anchors}</nav>
    ${theme}
    ${prismButton}
  </div>
  <main id="main" class="studio-main">${needsScript}
    <header class="page-head">
      <div>
        <p class="eyebrow">${escapeHtml(parts.eyebrow)}</p>
        <h1>${escapeHtml(parts.heading)}</h1>
        <p class="page-desc">${escapeHtml(parts.description)}</p>
      </div>${parts.headerAction ?? ''}
    </header>
${parts.body}
  </main>
  <footer class="footer">
    <p>${FOOTER_TAGLINE}</p>
    <div>${prismLink('前往 Prism')}<a href="${hrefOf('crystal-report')}">回報問題</a><a href="${hrefOf('crystal-qa')}">Q&amp;A</a></div>
  </footer>
  <div class="toast-region"></div>
  <div id="live-polite" class="sr-only" aria-live="polite"></div>
  <div id="live-alert" class="sr-only" role="alert"></div>
  <script${nonceAttr}>${SHELL_JS}\n${parts.script ?? ''}</script>
</body>
</html>`;
}
