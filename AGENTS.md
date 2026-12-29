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

Follow the [shared TJSR policy][tjsr-npm-policy]. These essentials apply even
when the shared document cannot be fetched and qualify any install/test recipes
below.

- Run safe local checks with existing access. If private dependencies need
  unavailable credentials, skip installation and dependent checks. After a
  401/403 authentication failure, stop retrying `npm ci` or `npm install` until
  access changes. Record an environment blocker, not a code failure.
- Do not ask for, copy, print, or provision tokens. An agent already running in
  authenticated Actions may use its configured job credentials. For now, assume
  local Codex on `tjsr-3700x` and GitHub-launched Codex agents lack
  private-package access unless explicitly configured otherwise; a GitHub launch
  alone does not establish Actions job authentication.
- Never stub private packages, invent dependency contents, use `--force` or
  `--legacy-peer-deps` to bypass resolution, disable checks, or fake success.
- Before pushing, inspect push/PR workflows and called actions for unintended
  package/image publishing, releases, or deployments. If unsafe, retain a local
  commit/patch and report the required gating change.
- When safe, commit and push authorized changes to a task/PR branch and open or
  update a draft PR. Verify through configured GitHub Actions using existing
  package grants; ordinary branches do not require Copilot delegation.
- Monitor the exact latest pushed SHA to a terminal result, inspect failed logs,
  and fix recoverable issues within scope. Report passed, failed, and unrun
  local and CI checks separately with head SHA and PR/run links. Missing
  workflows, package grants, job permissions, approvals, or Dependabot/fork
  secret access remain blockers; an older green run is insufficient.
- For new verification work, use Node 24 primarily, Node 22 where supported, and
  latest npm compatible with the declared engine floor. Check the actual
  supported matrix; this does not authorize CI/runtime/dependency changes.
- No direct-main push, approval/merge/auto-merge, release, deployment, settings
  change, or token provisioning is implied. Prior release authorization is not
  standing permission. If separately authorized to merge a repaired multi-commit
  Dependabot PR, prefer squash; a single-commit PR may use rebase.

[tjsr-npm-policy]:
  https://github.com/tjsr/tjsr/blob/251fd1d0606a6ce7e0c994190bbe8f318028fb9e/agent-policies/npm-ci-verification.md

## Verification

Resolve code failures before reporting completion. Require passing test
evidence from the testing subagent and run the relevant TypeScript and lint
checks. Follow the npm verification and private dependencies policy above.

All Markdown files must pass the repository's Markdown lint checks. When adding
or editing Markdown, run the relevant Markdown lint command before handoff and
fix any reported issues. If the Markdown lint command is not available or cannot
be run, document this as a known gap in the handoff notes. If lint errors cannot
be resolved automatically, enumerate them explicitly in the handoff so the next
agent or reviewer can address them.
