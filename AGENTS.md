# RaceSweet Agent instructions

## Specification-driven changes

Use the [specification workflow](docs/specification-workflow.md) for new feature
and change specifications and their implementation. Start with the intent skill
or resume the stage named in the task handoff. Run each stage in a fresh session
and carry the confirmed decisions and verification evidence forward. The workflow
requires an approved specification before test or application code changes and
verified coverage before opening an implementation PR for human review.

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

## Typescript style

When writing Typescript, always prefer arrow functions over regular functions.
Always strongly type variables, never allow implicity 'any' types.

Imports should always be of ESModule format, and avoid require unless absolutely
unavoidable.

Imports should be sorted alphabetically using our Prettier rules.

## Project structure

Place all files in the following locations:

- src: Shared utilities, constants, or helpers used by two or more other modules
  and not specific to any single layer. If a file is only used within one layer,
  place it in that layer's folder.
- src\app: Code relating to the electron app including IPC definitions and
  security objects only used in app mode.
- src\controller: Code for updating application state and calling endpoints.
- src\state: State management stores.
- src\views: All UI-related code.
- src\views\[context]: Controls that appear within any given context.
- src\views\context: Top-level view context panes.
- src\model: Data model and object definition.

## Data mutation and persistence

Use the following table to determine how to persist changes. Each data type
specifies the required service layer, whether an immutable ledger mutation is
required, whether the state must be rebuilt from the ledger, and whether an
upstream callback must fire:

<!-- markdownlint-disable MD013 -->

| Data Type                                | Service Layer                         | Persist Immediately  | Ledger Mutation | State Rebuild                  | Upstream Callback         | Notes                                                                                                                                                                                         |
| ---------------------------------------- | ------------------------------------- | -------------------- | --------------- | ------------------------------ | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Race admin (entrant/category properties) | `RaceAdminService`                    | Yes                  | No              | No                             | No                        | Do not perform direct in-memory mutations from UI/controller; go through service layer. Reapply on load.                                                                                      |
| Event & session metadata                 | `EventCatalogService`                 | Yes                  | Yes (immutable) | Yes (rebuild active-event)     | Yes (configured callback) | Append immutable ledger mutations, persist, rebuild state from ledger on load.                                                                                                                |
| Event/category/session UI displays       | `EventCatalogService`                 | Via parent operation | Derived         | Derived                        | Derived                   | Use scoped selectors and read-only summaries; do not expose raw IDs as editable fields when app can provide dropdown/multi-select.                                                            |
| Entrant category assignment              | `EventCatalogService`                 | Yes                  | Yes             | Yes                            | Yes                       | Primary category in `categoryId`, mirror in `categoryIds` for single-category edits. Team membership via `teamEntrantId`.                                                                     |
| System data source config                | `SystemConfigService`                 | Yes                  | No              | No                             | No                        | Includes source definitions, event assignments, per-session overrides; not transient UI-only state.                                                                                           |
| Session source assignment                | `EventCatalogService` + source import | Yes                  | Yes             | Yes (recalc crossings/results) | Yes                       | Supports default event-wide or per-session override. Push imported data into active race state.                                                                                               |
| Apical API event data                    | External API + `EventCatalogService`  | Yes                  | Yes             | Yes                            | Yes                       | Authenticate with configured headers, query event list, pull event data for configured IDs with timeout/poll.                                                                                 |
| Apical Excel import                      | File parser + `EventCatalogService`   | Yes                  | Yes             | Yes                            | Yes                       | Preserve Laps sheet `TimeOfDay` for crossing timestamps (combine with session/event date). Do not use `LapTimeSpan` or `CumulativeLapTimeSpan`.                                               |
| Timezone for local times                 | `EventCatalogService`                 | Yes                  | Yes             | Yes                            | Yes                       | Parse local times in event timezone. New events default to system timezone. Persist timezone in event catalog ledger.                                                                         |
| Category metadata (rules)                | `EventCatalogService`                 | Yes                  | Yes             | Yes                            | Yes                       | Store structured rules (distance mode, team-size/age/gender constraints, per-session start assignments), not free-form state.                                                                 |
| Category starts                          | `EventCatalogService`                 | Yes                  | Yes             | Yes                            | Yes                       | Session-linked; may have multiple per-session assignments.                                                                                                                                    |
| Entrant/category scaffolding             | `EventCatalogService`                 | Yes                  | Yes             | Yes                            | Yes                       | Derive from imported event data IDs (participant entrantId/categoryId), not synthetic broad assignment. Catalog mutations must support push-back via upstream callback.                       |
| Event scoped screens                     | `EventCatalogService`                 | See data type        | See data type   | See data type                  | See data type             | Events, Entrants, Categories, Sessions must derive context from active event, not separate competing sources. Session editing is in Sessions page, not Events page right pane (summary only). |

<!-- markdownlint-enable MD013 -->

**General principle**: All changes to event, category, session, entrant
structure or race data must write through the appropriate service layer in the
table above. Do not bypass ledger mutation, persistence, or configured callbacks
for any data type.

## Asynchronous execution and performance

- Every operation must be nonblocking. Use asynchronous I/O and bounded
  deadlines. Return control while remote work is pending, and report its
  completion or failure asynchronously. Do not block the UI, event loop,
  application command queue, or shared state locks on remote responses.
- Move expensive computation to workers or bounded asynchronous batches. Avoid
  synchronous I/O, busy waits, uncontrolled polling, unbounded queues, and
  unbounded retries. Support cancellation and release resources on exit.
- Handle errors at operation boundaries so a failed operation does not crash the
  application or corrupt previously valid state.
- Every feature must include automated tests for responsiveness, failure
  isolation, CPU consumption, and wakeups against a matched baseline. Measure
  power and battery impact for polling and persistent background work.

## Tests

Unit tests should always be written for all code. Integration tests must invoke
every public function or exported module at least once, either directly or as
part of a higher-level flow, and are permitted to assert multiple conditions or
flows within a single test.

Where possible, unit tests should mock out expensive operations.

When adding new user-facing features, update or add the relevant unit and
integration tests in the same change. Tests must verify both the UI action and
the service/persistence side effect, including any configured upstream/API
callback when a feature writes event catalog data.

Feature work that creates or changes events, sessions, categories, entrants,
data sources, or race data must update state only through the appropriate
service layer. Do not add UI-only state changes that bypass ledger mutation,
persistence, or the configured API/upstream callback.

For imports that create catalog scaffolding and then apply dependent session
records, add an orchestration-level regression in addition to parser and service
unit tests. It must run the production order and prove that categories,
participants, and parent entrants are linked to the selected event and session
before dependent records are validated or applied. Include a second event in the
fixture to prove that no scaffold entity leaks to an unrelated or fixture event.
When an error message names an imported participant, test its user-facing
display label, including the unknown-transmitter placeholder label for blank
names. Unit tests of parser output or catalog persistence alone do not satisfy
this requirement.

A job is failed if any Vitest test fails. Existing test failures must be fixed
before handoff, not treated as acceptable background noise unless there is a
clearly documented external blocker. An external blocker is one where the root
cause is a dependency, environment, or upstream service outside this repository,
is documented in an issue or comment in the codebase, and cannot be resolved by
changes within this repository. If uncertain, treat the failure as fixable and
attempt to resolve it.

Agents must solve existing code failures so the project passes relevant Vitest
tests, TypeScript checks, and lint checks before reporting completion. Apply the
npm verification and private dependencies policy above before installing
dependencies or running tests or lint.

All Markdown files must pass the repository's Markdown lint checks. When adding
or editing Markdown, run the relevant Markdown lint command before handoff and
fix any reported issues. If the Markdown lint command is not available or cannot
be run, document this as a known gap in the handoff notes. If lint errors cannot
be resolved automatically, enumerate them explicitly in the handoff so the next
agent or reviewer can address them.

## Ledger data format

Remember that all data and modifications should occur in a ledger format, where
modifications are an action and all previous data is immutable. State becomes
modified by instructions in sequence over time, and once modified never changes.
If we change an entrants category or name for example, the original information
will not change but we log a change in the event data to indicate that it has to
be updated. That update is then reflected in the model.

These changes are sent either by the server as an update to all clients, or
stored in the event log when the data is persisted locally. Every update event
is sent to the controller, which will write that log entry to disk, and may also
push that event to the server responsible for handling the event.

## Additional TypeScript and UI code rules

## Restart-required version gate

When a code change requires a full Electron or web application-process restart,
update the ISO date-time in `src/app/restartVersion.ts`
(`RESTART_REQUIRED_AFTER`). Do not update it for a renderer reload or dynamic
recompilation that is safe without a process restart. The application server
captures this value when it starts; renderer code compares its current value
with that captured launch value and blocks use with a restart-required dialog
when the current value is later. This check must remain enabled for both
Electron and web clients.

All new interactive UI controls must use Material UI (MUI) components. Do not
add raw HTML inputs, buttons, selects, checkboxes, or textareas for new controls
unless an accessible MUI equivalent is impossible; document that exception in
the relevant ADR.

For every new or modified control, add or update its tooltip and contextual
help text for the control and its associated label. Prefer the existing shared
styles and MUI components. Follow the specification workflow to verify the
affected panels, placement, order, and any style exception.

When writing TypeScript, all variables must have explicit, strong types at every
definition, and every method or function parameter must be explicitly typed. Do
not use implicit `any` or `unknown` unless it is absolutely necessary and cannot
reasonably be resolved; document the reason when either is unavoidable.

Prefer promise composition with `.then()` and parallel execution with promise
arrays such as `Promise.all()` where practical. Avoid `await` when the code can
safely preserve asynchronous parallelism without it.

Sort imports correctly according to the repository's formatting rules, and use
`.js` file extensions in import paths whenever possible.

Break JSX and React elements into components at a reasonable level. JSX should
not contain elements that span dozens or hundreds of lines. Event handlers
longer than four lines must be defined externally rather than inline.
