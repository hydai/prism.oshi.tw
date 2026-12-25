# Prism

Prism is a static archive of VTuber karaoke performances. Fans can search songs,
play individual performances, and save likes, playlists, and listening history.
The streamer catalog is in [data/registry.json](data/registry.json).

## Development

Use Node.js 26 LTS. With nvm, run `nvm install` in the repository root to
install and select the version in `.nvmrc`. Use `nvm use` in later shells.

```sh
npm ci
npm ci --prefix tools/lint
npm run dev
npm run lint
npm test
npm run build
npx playwright test
```

The fan site and Admin UI share the ESLint dependencies in `tools/lint`.
Run `npm ci --prefix tools/lint` from the repository root before linting either
app, including `npm --prefix admin/ui run check`. Admin UI also needs its own
`npm ci --prefix admin/ui`.

All six projects build with TypeScript 7. The [experimental tsgo backend](https://typescript-eslint.io/packages/parser/#experimental-native-backends)
loads TypeScript 7 as `@typescript/native` alongside the TypeScript 6 API that
`typescript-eslint` still requires. Only `tools/lint` installs TypeScript 6.
The design previews are outside the site's TypeScript project and keep their
existing Next.js lint rules without the project service. When updating
TypeScript, keep the native alias aligned with the compiler.

The fan site lives in `app/`. Admin lives in `admin/` and `admin/ui/`.
Nova accepts submissions, Crystal handles feedback, and Aurora edits song
timelines. The package checks and browser tests are defined in the
[CI workflow](.github/workflows/ci.yml).

Worker, Pages, and D1 commands share the exact Wrangler version in
[`tools/nova/package.json`](tools/nova/package.json). To run a command
manually, use `node tools/shared/wrangler.mts --version` from the root or
`node ../tools/shared/wrangler.mts --version` from `admin/`. Set
`WRANGLER_VERSION` to a specific release to test a different version.

## Catalog operations

Approve new streamers in Nova Admin, then synchronize the registry and export
their catalog. The operator entry point authenticates once per command.
Set `PRISM_D1_LOCAL=1` for local D1.

```sh
npm run data:ops -- inbox:status
npm run data:ops -- sync:status
npm run data:ops -- sync:registry
npm run data:ops -- sync:data <slug>
npm run data:ops -- sync:stale
npm run data:ops -- fetch:channel-info
npm run data:ops -- tags:fill
npm run data:ops -- tags:fill --apply
npm run data:ops -- themes:fill
npm run data:ops -- themes:fill --apply <dir>
npm run data:ops -- themes:fill --rollback <dir>
```

`inbox:status` and `sync:status` return 1 for pending work or drift. The
channel refresh uses `YOUTUBE_API_KEY` from the environment or
`admin/.dev.vars`. Synchronization can queue announcements locally.
Review the generated changes per streamer before publishing. Run
`npm run announce:flush` after the corresponding changes are published.

Tag language refers to the composition's original language. Anime and game
sources are curator choices. Preview tag additions before applying them.
After correcting a song's work identity in Admin, review the new work's tags.

A newly approved streamer keeps the default colours until `themes:fill`
runs, a plan writes nothing, and the run directory it prints holds the
rollback, so keep it.

## Release operations

GitHub Pages deploys the fan site from `master`. The Cloudflare services have
explicit deployment commands.

```sh
npm run deploy:admin
npm run deploy:aurora
npm --prefix tools/nova run deploy
npm --prefix tools/crystal run deploy
```

Review D1 migration history and take a Time Travel bookmark before applying the
approved migration files. See the [VOD export runbook](docs/vod-export-rollout.md).
Run the browser check after changing Nova or Crystal and inspect the deployed
pages for CSP violations from edge-injected scripts.

For a local browser check, run `npm ci` in `tools/nova`, `tools/crystal` and
`tools/aurora`: each has a lockfile of its own. Bootstrap and seed Nova's local
D1, load `admin/schema.sql` into Nova's local bound Admin D1, and bootstrap
Crystal's local D1. Run the workers with the Cloudflare test Turnstile site key
on ports 18787 and 18788 before running the check. Both browser checks take
`--channel chrome` to launch the installed Google Chrome instead of Playwright's
own Chromium, which has to be downloaded first.

```sh
npm run check:csp-browser -- --nova http://localhost:18787 --crystal http://localhost:18788
```

`npm run check:public-tools` is the browser gate for the pages of the public
tools: the shared Prism Studio shell, Nova's tracking, drafts, picker and both
its forms, Crystal's, and the Aurora editor. It runs against the same two
servers. Start each with `PUBLIC_NOVA_ORIGIN`, `PUBLIC_CRYSTAL_ORIGIN` and
`PUBLIC_AURORA_ORIGIN` set to its neighbours' local origins (the header of
`tools/public-tools-check.ts` has the exact `wrangler dev` commands), and keep
network access to `challenges.cloudflare.com`, where Turnstile has to complete,
and to `fonts.googleapis.com` and `fonts.gstatic.com`, the pages' fonts. While
one of these two takes a request and does not answer, no page finishes loading,
and every scenario but the VOD form's runs into its time limit.

Aurora's scenarios also need Aurora on port 5173, with `VITE_NOVA_ORIGIN` and
`VITE_CRYSTAL_ORIGIN` set to the two workers' local origins and
`VITE_TURNSTILE_SITE_KEY` to the test site key. In a terminal of its own:

```sh
(cd tools/aurora && VITE_NOVA_ORIGIN=http://localhost:18787 VITE_CRYSTAL_ORIGIN=http://localhost:18788 VITE_TURNSTILE_SITE_KEY=1x00000000000000000000AA npm run dev -- --strictPort)
```

Load the gate's fixture rows into Nova's local D1, then run it; without
`--aurora` it leaves Aurora's scenarios out. It writes no submission. It prints
one `PASS` or `FAIL` line per scenario and exits 1 on any failure.

```sh
(cd tools/nova && node ../shared/wrangler.mts d1 execute oshi-prism-nova --local --file=../public-tools-check.seed.sql)
npm run check:public-tools -- --nova http://localhost:18787 --crystal http://localhost:18788 --aurora http://localhost:5173
```

## License

Prism is [MIT licensed](LICENSE). The bundled DM Sans font is distributed under
the [SIL Open Font License 1.1](public/licenses/dm-sans/OFL.txt). See the
[attribution](public/licenses/dm-sans/README.txt) and
[font provenance](app/fonts/dm-sans/provenance.json).
