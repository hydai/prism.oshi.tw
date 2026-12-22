import { STUDIO_CSS } from '../../shared/web/studio-css';
import { studioTokenCss } from '../../shared/web/studio-tokens';
import { SPARKLE_SVG } from '../../shared/web/theme';
import { DEFAULT_TOOL_ORIGINS, toolOriginsFrom } from '../../shared/web/tool-nav';
import { renderPage } from './page';
import { SUBMISSION_FIELD_LIMITS } from './validate';

declare const process: { exitCode?: number };

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

const NONCE = 'test-nonce-value';
const html = renderPage('test-site-key', NONCE, DEFAULT_TOOL_ORIGINS);

/** The one tag that carries `name="<name>"`, whole. */
function control(name: string): string {
  const tag = html.match(new RegExp(`<(?:input|textarea)[^>]*\\sname="${name}"[^>]*>`))?.[0];
  if (tag === undefined) throw new Error(`no control sends ${name}`);
  return tag;
}

function testKeepsEveryField(): void {
  const fields = [
    'youtube_channel_url', 'display_name', 'group', 'description', 'avatar_url', 'subscriber_count',
    'link_youtube', 'link_twitter', 'link_facebook', 'link_instagram', 'link_twitch',
  ];
  for (const name of fields) {
    const id = control(name).match(/\sid="([^"]+)"/)?.[1];
    assert(id !== undefined && html.includes(`<label for="${id}">`), `${name} keeps a label`);
  }
  assert(/\srequired[\s/>]/.test(control('youtube_channel_url')), 'channel URL stays required');
  assert(/\srequired[\s/>]/.test(control('display_name')), 'display name stays required');
  assert(!/\srequired[\s/>]/.test(control('group')), 'group stays optional');
  console.log('VTuber form keeps every field, its label and its required mark');
}

function testFieldLimitsReachTheForm(): void {
  for (const [name, limit] of Object.entries(SUBMISSION_FIELD_LIMITS)) {
    assert(control(name).includes(`maxlength="${limit}"`), `${name} input carries maxlength="${limit}"`);
  }
  console.log('VTuber form maxlength attributes match the server limits');
}

function testKeepsSubmissionPlumbing(): void {
  assert(html.includes('<form id="nova-form" class="layout" method="post" autocomplete="off" novalidate>'), 'the form is sent by the script alone');
  for (const id of ['channel-state', 'submit-btn', 'refusal-note', 'precheck']) {
    assert(html.includes(`id="${id}"`), `page has #${id}`);
  }
  assert(html.includes('class="cf-turnstile" data-sitekey="test-site-key"'), 'Turnstile widget keeps the site key');
  assert(html.includes("'/api/check?url='"), 'dedup check still calls /api/check');
  assert(html.includes("'/api/channel-info?url='"), 'auto-fill still calls /api/channel-info');
  assert(html.includes("'/api/submit'"), 'submit still posts to /api/submit');
  assert(html.includes('<title>Prism Nova — VTuber 提交</title>'), 'the title stays');
  console.log('VTuber form keeps its submission plumbing');
}

function testShellAndHeader(): void {
  assert(html.includes('<a href="/" aria-current="page">推薦 VTuber</a>'), 'the nav marks 推薦 VTuber');
  assert(html.includes('<p class="eyebrow">Nova · 投稿</p>') && html.includes('<h1>推薦 VTuber</h1>'), 'page head');
  assert(html.includes('提交你喜愛的 VTuber，讓我們為他／她建立 Prism 頁面'), 'description');
  assert(/<a href="\/status">查看我的提交狀態<svg/.test(html), 'the header links to the status page');
  assert(!html.includes('prism-hero') && !html.includes('prism-shell'), 'the old shell is gone');
  const elsewhere = renderPage('k', NONCE, toolOriginsFrom({ PUBLIC_CRYSTAL_ORIGIN: 'http://127.0.0.1:8788' }));
  assert(elsewhere.includes('href="http://127.0.0.1:8788/"'), 'the nav follows the origins it is given');
  console.log('VTuber form stands on the studio shell');
}

function testRendersLivePreview(): void {
  for (const id of ['preview-avatar', 'preview-avatar-fallback', 'preview-name', 'preview-group', 'preview-subs', 'preview-desc']) {
    assert(html.includes(`id="${id}"`), `preview card exposes #${id}`);
  }
  for (const [key, brand] of [['youtube', '#FF0000'], ['twitter', '#1DA1F2'], ['facebook', '#1877F2'], ['instagram', '#E4405F'], ['twitch', '#9146FF']]) {
    assert(new RegExp(`id="preview-social-${key}"[^>]*data-brand="${brand}"[^>]*hidden`).test(html), `${key} waits for its link`);
  }
  assert(/<img[^>]*id="preview-avatar"[^>]*data-fallback hidden \/><span[^>]*id="preview-avatar-fallback"/.test(html), 'the avatar gives way to the tile');
  assert(html.includes('審核通過後，Prism 首頁會以這個樣子呈現這位 VTuber。'), 'preview caption explains the card');
  const badge = html.indexOf(`<span class="pill tone-info">${SPARKLE_SVG}VTuber</span>`);
  assert(badge > html.indexOf('id="preview-avatar"') && badge < html.indexOf('id="preview-name"'), 'the badge stands over the name');
  console.log('VTuber form renders the live preview card');
}

function testCarriesTheNonce(): void {
  const inlineTags = html.match(/<(?:script|style)(?:\s[^>]*)?>/g) ?? [];
  assert(inlineTags.length >= 3, `page still ships its inline tags (found ${inlineTags.length})`);
  for (const tag of inlineTags) {
    assert(tag.includes(`nonce="${NONCE}"`), `inline tag carries the nonce — ${tag.slice(0, 60)}`);
  }
  assert(!/ on[a-z]+="/.test(html), 'no inline event-handler attribute survives (the CSP blocks them)');
  console.log('VTuber form stamps the nonce on every inline tag');
}

/** The page's own CSS, which follows the shell's in the one `<style>`: its colours are the tokens', save white on the accent gradient, as the shell's are. */
function testCssTakesItsColoursFromTheTokens(): void {
  const style = html.match(/<style[^>]*>([\s\S]*?)<\/style>/)?.[1] ?? '';
  assert(style.startsWith(studioTokenCss() + STUDIO_CSS), 'the style starts with the shell’s');
  const css = style.slice((studioTokenCss() + STUDIO_CSS).length);
  assert(css.includes('#precheck {') && css.includes('.preview-avatar'), 'the page’s CSS is in the style');
  const defined = new Set([...studioTokenCss().matchAll(/--([a-z0-9-]+):/g)].map((match) => match[1]));
  for (const [, name] of css.matchAll(/var\(--([a-z0-9-]+)\)/g)) {
    assert(name.startsWith('tone-') || defined.has(name), `var(--${name}) is a token`);
  }
  for (const [, body] of css.matchAll(/\{([^{}]*)\}/g)) {
    const own = body.match(/#[0-9a-f]{3,8}\b|rgb\([^)]*\)|hsl\([^)]*\)/gi) ?? [];
    assert(own.every((colour) => colour === '#fff' && body.includes('var(--accent-gradient)')), `no colour of its own: ${body.trim()}`);
  }
  console.log('VTuber form CSS takes its colours from the tokens');
}

try {
  testKeepsEveryField();
  testFieldLimitsReachTheForm();
  testKeepsSubmissionPlumbing();
  testShellAndHeader();
  testRendersLivePreview();
  testCarriesTheNonce();
  testCssTakesItsColoursFromTheTokens();
  console.log('page.test: all passed');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
