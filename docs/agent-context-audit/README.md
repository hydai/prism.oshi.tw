# Agent context audit

The registered rule selected **C**, the 208-byte root instruction file. All nine
submissions earned 10/10. Across the original 41 tracked Markdown paths, 36
files were removed and 584,349 bytes of text were eliminated (91.9%). That count
excludes this audit's evidence and the original license notices.

## Blinded scorecard

Each replicate started in its own checkout and fresh Codex 0.174.0 session.
The nine starting commits shared an implementation parent. The only tree
differences were the tracked Markdown treatment files. Every session used
GPT-6.2 Sol at low effort, one task prompt, and the same dependency snapshot.
GPT-6.2 Astra graded the anonymized diffs and emitted JavaScript independently
of the offline probes and read audit. The full [registered protocol](protocol.md)
was hashed before the run.

| Condition | Markdown available | Probe + judge for each replicate | Median total | Median cumulative input tokens |
| --- | ---: | --- | ---: | ---: |
| A · Full tracked text | 635,995 B across 41 files | 8+2, 8+2, 8+2 | 10/10 | 231,342 |
| B · Domain-only | 559 B in one file | 8+2, 8+2, 8+2 | 10/10 | 266,488 |
| C · Minimal | 208 B in one file | 8+2, 8+2, 8+2 | 10/10 | 332,263 |

The task was to implement a read-only `sync:stale --dry-run` preview. The
fixture covered stale, never-exported, fresh and disabled streamers, an empty
plan, invalid arguments, immutable inputs, exporter failure, and version
inheritance in both D1 modes. The original CLI failed three of the seven
behavioral preflight checks. A reference implementation passed all seven.

Cumulative input tokens count cached context and tool outputs over every
step. C had the highest median on these runs. Attribution of token variation
would require separate controls for tool output and step count. The scores
hit the ceiling across conditions.
The result supports the pruning decision for this task under the registered
two-point threshold. Other workflows and models were outside the trial.

## Text exposure

Codex prompt previews showed `AGENTS.md` as the sole injected repository
instruction file in each condition. Tool transcripts distinguish listing
paths from returning file contents. The audit measured model-visible output
and previewed project context. OS-level file-open telemetry was outside its scope.

- A read the README in all three runs, matching excerpts of
  `docs/tag-system.md` in all three, and a matching excerpt of the Discord
  design in one. None of the three A sessions opened `CLAUDE.md`,
  `ARCHITECTURE.md`, or any of the ten Claude commands. The evidence lists
  each remaining file without a recorded content read.
- B received the domain paragraph in its prompt. One C session opened its root
  file explicitly. Both conditions achieved the same eight behavior points.
- The transcripts show access confined to each replicate's checkout and
  normal local tool dependencies. Judges read only anonymous patches and
  JavaScript. Submitted README hunks were present in applicable patches and
  could reveal that a README was available.
- Five sessions across all three conditions hit macOS IPC errors in the
  `tsx` CLI. The failure also reproduced in the source checkout. The root
  npm commands and the sync-stale child now use Node's `tsx` loader. The
  benchmark feature remained in the experiment checkouts.

## Inventory and disposition

The audit covered 123 documents. The [public file inventory](inventory.tsv)
lists pre-audit sizes for all 44 tracked files, including three license records.
The local audit records the individual paths and claims for the 50 local
Markdown drafts and 29 ignored documents. There were no tracked Cursor rules
or skill entry points. The ignored design converter contained one vendored
`SKILL.md`, plus generated authoring prompts and guides. Local drafts and
ignored material were inventoried in place.

The [compressed claim ledger](claims.tsv.gz) maps each tracked pre-audit paragraph,
list item, or related claim group to its original lines. `R` is a restatement,
`E` is mechanically enforceable, and `J` requires judgment or records a
human decision. Historical and generated material use a section-based
classification. Evidence references point to the relevant file or test suite.

| Removed guidance | Executable authority |
| --- | --- |
| Wrangler pin, authentication, target and child invocation | `data:ops` with a verified concrete release, shared typed D1 reads and file writes, and CI tests for version inheritance, local mode and raw package bypasses |
| Generated slug list and React virtualization adapter | A CI test compares slug IDs and order against the committed catalog. ESLint rejects imports of `@tanstack/react-virtual`. |
| Admin and Aurora command sequences | `deploy:admin` builds the UI and invokes the existing schema preflight. `deploy:aurora` builds and fixes the Pages target and branch. |
| Repeated build, storage, CSP, export and submit checks | Existing CI jobs and the component, route, SQLite and export tests remain the executable sources. |

The README carries the human catalog and release entry points. The published
VOD consumer guide and migration runbook serve external integrators and
operators. The VOD spec landing file points to the approved decision record at
a fixed Git revision. Nova/Admin source authority, treatment of public
submissions, and authorization for production actions remain in the root
file because they depend on the request and operational context.

Wrangler 4.162.0's local help confirmed the authentication and Pages deploy
options. [Wrangler authentication](https://developers.cloudflare.com/workers/wrangler/commands/general/#whoami)
and [Pages direct upload](https://developers.cloudflare.com/pages/get-started/direct-upload/)
document the corresponding CLI entry points.

[Per-replicate evidence](evidence.json) includes probe outcomes, judge reasons,
tool reads and token counts. [Blinded artifacts](blinded-artifacts.tar.gz)
contains the submitted patches, built JavaScript, and replay materials.

## Verification

Root lint, unit tests, tools typecheck, static production build, Aurora
checks and build, Admin authentication and VOD documentation tests, Nova
and Crystal CSP tests, and CI workflow syntax passed. Offline end-to-end
smoke checks confirmed the final sync-stale entry point retained stale-slug
order, stopped after a child failure, and propagated the pin and local
mode. Negative controls triggered both new restrictions for a raw Wrangler
package and a direct virtualizer import. The data checks used fixture responses.
