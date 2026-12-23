/**
 * Browser gate for the public tools (Nova, Crystal) on the Prism Studio shell: what a DOM test cannot show,
 * because it needs a real browser, real navigation, a real `beforeunload` and the real Turnstile widget.
 *
 * Like `csp-browser-check.ts` this is a manual gate (`npm run check:public-tools`), not a CI job: it needs two
 * `wrangler dev` servers already running, a browser, and network access to challenges.cloudflare.com (Turnstile
 * must complete). It covers only what the workers themselves emit: `wrangler dev` has no Cloudflare edge in front
 * of it, so the scripts Cloudflare injects there are outside its view.
 *
 * It prints one `PASS name` or `FAIL name: reason` line per scenario, then a count, and exits 1 on any failure.
 * The scenarios and what they share are in ./public-tools-check/.
 *
 * Start the servers, each from its own directory, with Cloudflare's test Turnstile site key (it always passes).
 * Its secret half goes in the worker's git-ignored `.dev.vars`:
 * `TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA`. Crystal (tools/crystal):
 *
 *   npx wrangler dev --port 18788 --var TURNSTILE_SITE_KEY:1x00000000000000000000AA --var PUBLIC_NOVA_ORIGIN:http://localhost:18787 --var PUBLIC_AURORA_ORIGIN:http://localhost:5173
 *
 * Nova (tools/nova): the same on port 18787, with `--var PUBLIC_CRYSTAL_ORIGIN:http://localhost:18788` in place of
 * `PUBLIC_NOVA_ORIGIN`. The local D1 setup is the README's. Then:
 *
 *   npm run check:public-tools -- --nova http://localhost:18787 --crystal http://localhost:18788
 *
 * `--channel <name>` launches an installed browser instead of Playwright's own Chromium, which has to be
 * downloaded with `npx playwright install chromium`: `--channel chrome` uses the installed Google Chrome. Chrome
 * requests `/favicon.ico` on a first visit to an origin, and neither tool serves one, so that one 404 is not counted
 * as a console error. `--aurora <origin>` is accepted for the Aurora scenarios that arrive with Aurora's move.
 *
 * Mocks use `page.route` on the page's own origin only; no real submission is written. Every scenario opens a
 * context of its own, so no storage carries over from one to the next. The scenarios read their pages with
 * `waitUntil: 'load'`, never 'networkidle': Turnstile keeps a `blob:` request open for the life of the page.
 *
 * Functions handed to `page.evaluate`, `page.waitForFunction` and `addInitScript` run in the browser, where the
 * `__name` helper that tsx adds to named functions does not exist. They stay anonymous, with no inner `function`
 * declaration and no `const f = () => …`.
 */
import { chromium } from 'playwright';
import {
  dimmedPageOnlyClosesTheSheet,
  draftRoundTrip,
  erasedFormKeepsNoDraft,
  lastEditSurvivesInstantNavClick,
  leavePromptOnlyWithoutStorage,
  nav,
  noCspViolation,
  successClearsDraft,
  themeWithoutFlash,
  toolbarClearsTopBar,
  turnstileCompletes,
  turnstileFitsAside,
} from './public-tools-check/crystal';
import type { Env } from './public-tools-check/shared';

interface Options {
  nova: string;
  crystal: string;
  aurora?: string;
  channel?: string;
}

function usageError(): never {
  console.error('Usage: npm run check:public-tools -- --nova <origin> --crystal <origin> [--aurora <origin>] [--channel <name>]');
  console.error('  e.g. npm run check:public-tools -- --nova http://localhost:18787 --crystal http://localhost:18788 --channel chrome');
  process.exit(2);
}

function parseArgs(argv: string[]): Options {
  const valueOf = (flag: string): string | undefined => {
    const at = argv.indexOf(flag);
    if (at === -1) return undefined;
    const value = argv[at + 1];
    if (value === undefined || value.startsWith('--')) usageError();
    return value;
  };
  const nova = valueOf('--nova');
  const crystal = valueOf('--crystal');
  if (!nova || !crystal) usageError();
  const aurora = valueOf('--aurora');
  const origin = (value: string): string => value.replace(/\/+$/, '');
  return {
    nova: origin(nova),
    crystal: origin(crystal),
    aurora: aurora === undefined ? undefined : origin(aurora),
    channel: valueOf('--channel'),
  };
}

const SCENARIOS: Array<{ name: string; run: (env: Env) => Promise<void> }> = [
  { name: '1 no CSP violation or console error', run: noCspViolation },
  { name: '2 theme without a flash', run: themeWithoutFlash },
  { name: '3 nav', run: nav },
  { name: '3b a click on the dimmed page only closes the sheet', run: dimmedPageOnlyClosesTheSheet },
  { name: '3c the Q&A toolbar clears the top bar', run: toolbarClearsTopBar },
  { name: '4 draft round trip', run: draftRoundTrip },
  { name: '4b the last edit survives an instant nav click', run: lastEditSurvivesInstantNavClick },
  { name: '4c an erased form keeps no draft', run: erasedFormKeepsNoDraft },
  { name: '5 success clears the draft', run: successClearsDraft },
  { name: '6 leave prompt only without storage', run: leavePromptOnlyWithoutStorage },
  { name: '7 Turnstile completes', run: turnstileCompletes },
  { name: '7b the Turnstile iframe lies inside the aside', run: turnstileFitsAside },
];

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  if (options.aurora !== undefined) console.log('note: --aurora is accepted, but no scenario uses it yet');

  const browser = await chromium.launch(options.channel ? { channel: options.channel } : {});
  const env: Env = { browser, nova: options.nova, crystal: options.crystal };
  let passed = 0;
  let failed = 0;
  try {
    for (const scenario of SCENARIOS) {
      try {
        await scenario.run(env);
        passed += 1;
        console.log(`PASS ${scenario.name}`);
      } catch (err) {
        failed += 1;
        const reason = err instanceof Error ? err.message.split('\n')[0] : String(err);
        console.log(`FAIL ${scenario.name}: ${reason}`);
      }
    }
  } finally {
    await browser.close();
  }
  console.log(`${passed} PASS, ${failed} FAIL`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
