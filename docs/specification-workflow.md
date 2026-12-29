# RaceSweet specification workflow

Start with `$racesweet-clarify-intent` and the feature or change request. When
resuming work, open the stage recorded in the handoff. Specification-only work
ends at spec approval. Begin implementation stages only when the user has also
requested implementation.

## Stages

| Stage | Skill | Evidence needed to advance |
| --- | --- | --- |
| Understand intent | [Clarify intent][intent] | The user confirms the intended outcome and boundaries. |
| Resolve requirements | [Confirm requirements][requirements] | The user confirms behavior, defaults, and remaining trade-offs. |
| Review the specification | [Approve spec][spec] | The user approves an identified version of the written specification. |
| Write the tests | [Write tests][tests] | Unit and integration tests map to the approved scenarios, with baseline results recorded. |
| Implement the change | [Implement spec][implement] | Production changes and test results are ready for independent verification. |
| Verify the implementation | [Verify change][verify] | The exact candidate passes the coverage and acceptance gates. |
| Submit for review | [Open review PR][pr] | Exact-head CI results are recorded and the PR is handed to a human reviewer. |

[intent]: ../.agents/skills/racesweet-clarify-intent/SKILL.md
[requirements]: ../.agents/skills/racesweet-confirm-requirements/SKILL.md
[spec]: ../.agents/skills/racesweet-approve-spec/SKILL.md
[tests]: ../.agents/skills/racesweet-write-tests/SKILL.md
[implement]: ../.agents/skills/racesweet-implement-spec/SKILL.md
[verify]: ../.agents/skills/racesweet-verify-change/SKILL.md
[pr]: ../.agents/skills/racesweet-open-review-pr/SKILL.md

## Session handoff

Keep a task record at `.spec-loop/<task>/handoff.md` in the task checkout or in
another user-approved shared location. Keep the spec under `specs/`. Keep the
handoff and raw evidence out of commits. Link evidence using paths or URLs the
receiving session can actually access.

At the start of every session, read `AGENTS.md`, the current skill, and the
handoff. Verify the indicated checkout, base, task changes, spec revision, and
prerequisites before acting. If they disagree, reconcile against the files and
the user's decisions before proceeding. Avoid overwriting concurrent work.

At every transition, update the record with the following information.

- Task, issue if any, repository, checkout path, base ref and SHA, and task
  branch or exact patch location. Include the candidate commit SHA when known.
- Current stage outcome (`ready`, `awaiting user`, or `blocked`), next skill,
  and the reason for sending the task there.
- Current spec path and revision (commit or content hash), confirmed decisions,
  scope, open questions, and the user's actual approval with a turn reference or
  a short decision summary. Approval applies to the recorded artifact revision.
- Requirement IDs, acceptance scenarios, production touchpoints, reusable code
  and test helpers, and tests or evidence tied to each requirement.
- Since the previous handoff, files changed, commands and results, environment
  details, coverage gaps, and the action needed for any blocker. Distinguish
  passed, failed, and unrun checks.

Loop within a stage while investigating, asking focused questions, or fixing
gaps owned by that stage. Silence, assumptions, and agent-generated summaries
cannot substitute for user approval. Reuse an explicit decision already on
record if it covers the exact current question or revision. Ask again only
when a material decision is unresolved or has changed.

Start each different stage in a fresh session, including a return to a previous
stage. Provide only the handoff location and the next skill; let the receiving
session load the evidence it needs. If session launch is unavailable or requires
user action, end the current session with a copyable prompt such as `Use
$racesweet-confirm-requirements with the handoff at <absolute path>.` Keep
unpublished changes in the same checkout or transfer an explicitly identified
local commit or patch through an authorized channel.

## Testing subagent

The session running a workflow stage coordinates testing through a dedicated
subagent. Use `racesweet_tests` in Codex or the `tests` profile in Copilot. If
the client can launch a subagent without selecting a custom role, assign that
subagent as the tester and give it the path `.github/agents/tests.agent.md` to
read in its own context. Only the tester loads that file. If the client cannot
delegate, record the blocker and continue work independent of test evidence.

Send the tester the task checkout, base and candidate SHA or patch, approved
spec and handoff paths, and the work to do. Ask it to write or repair tests,
run focused checks, or verify a candidate. Give it test-file ownership for
edits and allow a stable candidate for the verification pass. Keep the result
in the stage handoff with the requirement-to-test mapping, commands, check
statuses, coverage evidence, and any blockers. The coordinating agent checks
that the evidence matches the candidate and routes production fixes, test
fixes, and spec changes to their respective stages.

## Requirement and test traceability

Give each confirmed requirement a stable ID. Record its observable scenario,
expected outcome, affected entry points and dependencies, unit cases,
integration flows, and any non-automated acceptance evidence. Link each case
to a test path and name once written. Keep tentative implementation notes and
deferred behavior clearly marked. Update the traceability record as the final
diff reveals additional touchpoints.

## UI scope, placement, and help

Verify the UI impact of every requirement against existing entry points and
their callers. Record whether it requires a UI change and identify the affected
application context, screen or tab, and panel, dialog, or toolbar. Include
relevant visibility conditions and any other surfaces that render the same
control. For work without UI changes, record what you checked to establish that.

For each new control, record its container, layout position, and index in the
ordering that applies to that surface. Name the neighboring controls and any
different position in a responsive layout. Check that visual order and
keyboard navigation follow the intended sequence where applicable. For moved
controls, record both the existing and intended placement.

Identify the shared CSS, layout primitives, theme styles, and MUI components
that already govern similar controls. Verify they work for the proposed design
and prefer using them as-is. If the design requires an exception, document the
specific constraint, the narrowest exception, and its effect on consistency.
Consider other consumers before proposing a change to a shared style.

Specify updated tooltip and contextual help copy for every new or modified
control and its associated label. Identify the visible or accessible label and
the code that resolves its help. Reuse the existing contextual help mechanism
where applicable, including its configuration and tooltip paths.
[Contextual help configuration][help-config] · [Help overlay][help-overlay]

[help-config]: ../src/config/helpContent.ts
[help-overlay]: ../src/views/help/ContextualHelpOverlay.tsx

## Revision and correction loops

- Changed intent returns to clarification. Changed behavior or constraints
  return to requirements. A changed specification returns to approval before
  affected tests or code proceed.
- Missing scenarios, assertions, or test setup return to the test stage.
  Implementation defects or duplication return to the implementation stage.
  Both routes return to verification in a fresh session. A stopped loop records
  the blocker and evidence required to resume.
- Verification applies to one candidate relative to its base. Review or CI
  changes that alter that candidate invalidate its verification. Re-run the
  affected stages, verify the new candidate, and obtain review of the new head.

## Workflow examples

- RFID connector work informed reuse of existing protocol paths, runtime
  feasibility checks, explicit failure and recovery behavior, and measured
  asynchronous and resource requirements. [RFID connector spec][rfid]
- Live results work informed the requirement to inventory existing entry points,
  trace authorization and client-local state, and recheck the spec when a user
  changes a default. [Live Results viewer draft PR][results]
- Rider GPS work informed checking platform capabilities, using a worked
  acceptance example, and calling out an offline trade-off for confirmation.
  [Rider GPS draft PR][gps]
- Source naming work informed keeping a touchpoint inventory and testing shared
  behavior across entry points and legacy cases. [Source naming spec][naming]
- Startup discovery informed testing shared calls and state updates, with an
  ordered integration flow that continues after an individual failure.
  [Startup discovery spec][discovery]

[rfid]: ../specs/10-rfid-decoder-connector.md
[results]: https://github.com/tjsr/racesweet/pull/65
[gps]: https://github.com/tjsr/racesweet/pull/66
[naming]: ../specs/10-data-source-naming.md
[discovery]: ../specs/13-startup-event-discovery.md
