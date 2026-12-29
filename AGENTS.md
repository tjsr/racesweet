# RaceSweet Agent instructions

## Specification-driven changes

Use the [specification workflow](docs/specification-workflow.md) for new feature
and change specifications and their implementation. Start with the intent skill
or resume the stage named in the task handoff. Run each stage in a fresh session
and carry the confirmed decisions and verification evidence forward. The workflow
requires an approved specification before test or application code changes and
verified coverage before opening an implementation PR for human review.

## Test delegation

When coordinating work, delegate test authoring, maintenance, execution, and
coverage analysis to the testing subagent. Supply the task context and use
the returned evidence to enforce the test and coverage gates. Follow the
[testing handoff](docs/specification-workflow.md#testing-subagent) to dispatch
this work. Only the testing subagent loads the detailed test rules.

## Context-specific instructions

Read the topic files whose conditions match the task. Read the applicable
section when a file covers several cases. Recheck the list if the scope changes,
and follow any additional `AGENTS.md` for the directories being changed.

- [TypeScript](docs/agent-instructions/typescript.md) when editing TypeScript.
- [Project structure](docs/agent-instructions/project-structure.md) when
  adding, moving, or splitting modules under `src/`.
- [Data and persistence](docs/agent-instructions/data-persistence.md) when
  reading or changing scoped race data, catalog records, data sources, imports,
  persistence, or ledger behavior.
- [UI](docs/agent-instructions/ui.md) when specifying or changing UI controls,
  panels, layout, styles, or help.
- [Runtime](docs/agent-instructions/runtime.md) when changing I/O, concurrency,
  expensive computation, background work, timeouts, failure handling, or
  process startup and restart behavior.

## npm verification and private dependencies

Read the [npm verification instructions] before installing dependencies,
diagnosing package access, running npm-dependent checks, or handling branch
or PR verification.

Use existing credentials only. Skip installation and dependent checks when
private access is unavailable, and stop retrying after a 401/403 until access
changes. Keep tokens private and preserve dependency and verification checks.
Before pushing, inspect workflows and called actions for unintended side effects.
Push only authorized task branches, use draft PRs, and verify CI on the exact
pushed commit. Approval, merge, release, and deployment require separate
authorization.

[npm verification instructions]: .github/instructions/npm-verification.instructions.md

## Verification

Resolve code failures before reporting completion. Require passing test
evidence from the testing subagent and run the relevant TypeScript and lint
checks. Apply the npm verification instructions when those checks need them.

All Markdown files must pass the repository's Markdown lint checks. When adding
or editing Markdown, run the relevant Markdown lint command before handoff and
fix any reported issues. If the Markdown lint command is not available or cannot
be run, document this as a known gap in the handoff notes. If lint errors cannot
be resolved automatically, enumerate them explicitly in the handoff so the next
agent or reviewer can address them.
