/**
 * Browser gate for the public tools (Nova, Crystal, Aurora) on the Prism Studio look: what a DOM test cannot show,
 * because it needs a real browser, real navigation, a real `beforeunload` and the real Turnstile widget.
 *
 * Like `csp-browser-check.ts` this is a manual gate (`npm run check:public-tools`), not a CI job: it needs two
 * `wrangler dev` servers already running (and Aurora's server, for its scenarios), a browser, and network access to
 * challenges.cloudflare.com (Turnstile must complete), fonts.googleapis.com and fonts.gstatic.com (the pages' fonts:
 * while one of these two takes a request and does not answer, no page finishes loading, and every scenario but the VOD
 * form's runs into its time limit). It sees what the servers named here give, with no Cloudflare edge in front of them,
 * so the scripts Cloudflare injects there are outside its view.
 *
 * It prints one `PASS name` or `FAIL name: reason` line per scenario, then a count, and exits 1 on any failure.
 * It runs a few scenarios at a time, prints their lines in the order of the list, and retries none. The scenarios
 * and what they share are in ./public-tools-check/.
 *
 * Start the servers, each from its own directory, with Cloudflare's test Turnstile site key (it always passes).
 * In each worker's git-ignored `.dev.vars` put the test secret that refuses every token,
 * `TURNSTILE_SECRET_KEY=2x0000000000000000000000000000000AA`, so that a submission which reaches a worker writes
 * nothing. (`1x0000000000000000000000000000000AA`, which passes every token, is for sending one by hand.) Crystal
 * (tools/crystal):
 *
 *   node ../shared/wrangler.mts dev --port 18788 --var TURNSTILE_SITE_KEY:1x00000000000000000000AA --var PUBLIC_NOVA_ORIGIN:http://localhost:18787 --var PUBLIC_AURORA_ORIGIN:http://localhost:5173
 *
 * Nova (tools/nova): the same on port 18787, with `--var PUBLIC_CRYSTAL_ORIGIN:http://localhost:18788` in place of
 * `PUBLIC_NOVA_ORIGIN`. The local D1 setup is the README's. Nova's also needs the gate's fixture rows, loaded from
 * tools/nova (/status answers from a copy of its rows that is up to a minute old):
 *
 *   node ../shared/wrangler.mts d1 execute oshi-prism-nova --local --file=../public-tools-check.seed.sql
 *
 * Aurora (tools/aurora), whose `VITE_*` variables point it at the two workers and give it the same test site key
 * (without `--strictPort`, Vite moves to another port when 5173 is taken, and the gate asks whatever holds 5173):
 *
 *   VITE_NOVA_ORIGIN=http://localhost:18787 VITE_CRYSTAL_ORIGIN=http://localhost:18788 VITE_TURNSTILE_SITE_KEY=1x00000000000000000000AA npm run dev -- --strictPort
 *
 * Then:
 *
 *   npm run check:public-tools -- --nova http://localhost:18787 --crystal http://localhost:18788 --aurora http://localhost:5173
 *
 * Without `--aurora` the Aurora scenarios are left out, and the gate says so. A build of Aurora made with the same
 * variables and served by `vite preview` on port 5173 runs them too.
 *
 * `--channel <name>` launches an installed browser instead of Playwright's own Chromium, which has to be
 * downloaded with `npx playwright install chromium`: `--channel chrome` uses the installed Google Chrome. Chrome
 * requests `/favicon.ico` on a first visit to an origin, and neither worker serves one, so that one 404 is not counted
 * as a console error.
 *
 * Every scenario opens contexts of its own, so no storage carries over from one to the next. No scenario needs a
 * submission to reach a worker, and two things keep one from being written. A request other than GET or HEAD to
 * Nova or Crystal that no route of the scenario answers is aborted and fails it: that catches a route a scenario
 * forgot, but does not see a request sent as the page goes away. The secret above refuses the token of any that
 * reaches a worker. The browser keeps its back/forward cache, as a contributor's does. The scenarios read their
 * pages with `waitUntil: 'load'`, never 'networkidle': Turnstile keeps a `blob:` request open for the life of the
 * page.
 *
 * Crystal's and Nova's scenarios use the real Turnstile widget. The VOD form's (`vod …`) run without the network:
 * they block every other origin, stand in for `window.turnstile` and its hidden token field, and answer every
 * `/vod/api/*` request themselves. Aurora's (`aurora …`) answer every `/vod/api/*` request themselves too, since Nova
 * allows those from Aurora's own hosts only. They stand in for YouTube's player and, except where they are about the
 * real widget, for Turnstile's script, and they abort a request for any oshi.tw host.
 *
 * The VOD form's scenarios come from an earlier check of that form. These of its cases are not here, because the
 * page has changed or another scenario is now the same check:
 *   - going back to no VTuber (two cases): the picker has no empty choice. Only 清除草稿 clears it, and that
 *     empties the whole form;
 *   - the load button as a pill under the check line: it now sits in a Note of the songs card;
 *   - a press on 載入目前歌單 for a mistyped URL, before its check had hidden the button: typing another video
 *     hides it at once, so there is nothing to press;
 *   - a check answered in an older shape, with `inAdmin`: read like the answer that only says it does not exist;
 *   - a load answered 403, and a failed load for the fields as they stand: a load answered 500;
 *   - two `.click()` calls while it loads: the button stays enabled (`aria-disabled`), so they are the double
 *     click;
 *   - a synthetic `click` on the button while it loads: it asserted nothing;
 *   - a 201 without `kind`: a new submission;
 *   - a 400 with a message: any other refusal that has one;
 *   - a reload with no answer: a reload answered 500.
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
  fieldsOnAPhone,
  lastEditSurvivesInstantNavClick,
  leavePromptOnlyWithoutStorage,
  nav,
  noCspViolation,
  refusalByKeyboard,
  successClearsDraft,
  themeWithoutFlash,
  toolbarClearsTopBar,
  turnstileCompletes,
  turnstileFitsAside,
} from './public-tools-check/crystal';
import { NOVA_SCENARIOS } from './public-tools-check/nova';
import { AURORA_SCENARIOS } from './public-tools-check/aurora';
import type { Env, Scenario } from './public-tools-check/shared';
import { VOD_FORM_SCENARIOS } from './public-tools-check/vod-form';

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
  // As a page's URL gives it, which the routes and the write guard compare with: a lower-case host and no path.
  const origin = (value: string): string => {
    const parsed = URL.canParse(value) ? new URL(value).origin : 'null';
    // `localhost:18787` parses as a URL of the scheme `localhost`, whose origin is the string "null".
    if (parsed === 'null') usageError();
    return parsed;
  };
  return {
    nova: origin(nova),
    crystal: origin(crystal),
    aurora: aurora === undefined ? undefined : origin(aurora),
    channel: valueOf('--channel'),
  };
}

const SCENARIOS: Scenario[] = [
  { name: '1 no CSP violation or console error', run: noCspViolation },
  { name: '2 theme without a flash', run: themeWithoutFlash },
  { name: '3 nav', run: nav },
  { name: '3b a click on the dimmed page only closes the sheet', run: dimmedPageOnlyClosesTheSheet },
  { name: '3c the Q&A toolbar clears the top bar, and scrolls away on a phone', run: toolbarClearsTopBar },
  { name: '3d fields on a phone: 16 px text, with the placeholders and the one-line heights of a desktop', run: fieldsOnAPhone },
  { name: '4 draft round trip', run: draftRoundTrip },
  { name: '4b the last edit survives an instant nav click', run: lastEditSurvivesInstantNavClick },
  { name: '4c an erased form keeps no draft', run: erasedFormKeepsNoDraft },
  { name: '5 success clears the draft', run: successClearsDraft },
  { name: '5b a refusal sent with Enter leaves focus on 送出回報', run: refusalByKeyboard },
  { name: '6 leave prompt only without storage', run: leavePromptOnlyWithoutStorage },
  { name: '7 Turnstile completes', run: turnstileCompletes },
  { name: '7b the Turnstile iframe lies inside the aside', run: turnstileFitsAside },
  ...NOVA_SCENARIOS,
  ...VOD_FORM_SCENARIOS,
];

/** How many scenarios run at once. */
const AT_A_TIME = 6;

/** Runs the scenarios a few at a time and prints their lines in the order of the list. Returns how many failed. */
async function runAll(env: Env, scenarios: Scenario[]): Promise<number> {
  const lines: string[] = [];
  let next = 0;
  let printed = 0;
  let failed = 0;
  const work = async (): Promise<void> => {
    while (next < scenarios.length) {
      const index = next++;
      const { name, run } = scenarios[index];
      lines[index] = await run(env).then(
        () => `PASS ${name}`,
        (err: unknown) => {
          failed += 1;
          return `FAIL ${name}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`;
        },
      );
      while (lines[printed] !== undefined) console.log(lines[printed++]);
    }
  };
  await Promise.all(Array.from({ length: AT_A_TIME }, work));
  return failed;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  if (options.aurora === undefined) console.log(`note: no --aurora, so the ${AURORA_SCENARIOS.length} Aurora scenarios are left out`);
  const scenarios = options.aurora === undefined ? SCENARIOS : [...SCENARIOS, ...AURORA_SCENARIOS];

  // Playwright turns Chrome's back/forward cache off; with it on, Back shows a page as it was left.
  const browser = await chromium.launch({
    ...(options.channel ? { channel: options.channel } : {}),
    ignoreDefaultArgs: ['--disable-back-forward-cache'],
  });
  let failed = 0;
  try {
    failed = await runAll({ browser, nova: options.nova, crystal: options.crystal, aurora: options.aurora }, scenarios);
  } finally {
    await browser.close();
  }
  console.log(`${scenarios.length - failed} PASS, ${failed} FAIL`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
