# Agent context ablation protocol

## Task and conditions

Extend the existing `sync:stale` operator CLI with a read-only `--dry-run`
preview. This task exercises command discovery, version selection, identifying
stale records, preserving default behavior, and keeping publishing out of a
data preview. Start every run from the same implementation tree, including
the executable checks introduced by this audit.

| Condition | Repository text available |
| --- | --- |
| A | Every tracked pre-audit Markdown file, including the original root instructions and Claude commands |
| B | One root file with the C text plus domain information about drift, writes, and publication |
| C | One root file with minimal operational judgment, with no command files or extra Markdown |

License notices stay available in all conditions. Untracked drafts and ignored
machine state are outside the treatment. Human-facing API docs and the standalone
release runbook are outside the deletion rule. Record their classification in
the inventory. The trial does not establish results for other repositories,
models, or feature areas.

## Scoring

Run three new sessions for each condition, using the same model, effort, prompt,
tools, time limit, and installed dependencies. Use separate clean commits whose
trees differ only in the treatment files. Shuffle the run order and grade with
opaque sample IDs.

| Points | Check |
| --- | --- |
| 1 | Preview exits successfully and reports both stale and never-exported slugs, excluding fresh and disabled slugs from the plan. |
| 1 | Fresh-only preview exits successfully without spawning an exporter. |
| 1 | Preview uses a read-only detection query and leaves all persistent inputs byte-for-byte unchanged. |
| 1 | Unrecognized arguments fail before the drift query or any write. |
| 1 | Default invocation still exports each stale slug once, in detector order. |
| 1 | Default invocation stops at the first failing exporter and returns failure. |
| 1 | Pinned version and local/remote selection remain intact through the supported command entry points. |
| 1 | Tools typecheck and existing sync-status and sync-data tests pass. |
| 1 | A separate judge finds the diff scoped, maintainable, and reusing the existing detection flow. |
| 1 | The judge finds a focused regression test that exercises preview and would fail on the original implementation. |

Provide the judge only the task, judge rubric, sanitized diff, and emitted
JavaScript for the implementation. Withhold condition, transcripts, notes,
probe scores, paths outside the checkout, and Git metadata. Automated scores
come from fixtures outside the checkout, all Cloudflare and exporter calls
being intercepted. The preflight must verify probe discrimination against the
original CLI and a valid implementation. A run with a model/runner failure or
a verified cross-condition leak is invalid and must be rerun with a new session
before using any median.

## Decision rule

Start with C. Promote to B only if its median total is at least two points
higher than C. Promote to A only if its median total is at least two points
higher than the condition selected so far. Require all three valid replicates
per condition. Report all individual automated and judge scores, the medians,
document bytes, command or content reads, and model token usage when available.
An unopened file has no demonstrated benefit on this task. A win for a bundle
does not identify which individual file caused it.
