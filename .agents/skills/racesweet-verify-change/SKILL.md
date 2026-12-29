---
name: racesweet-verify-change
description: Independently verify a RaceSweet candidate against its approved specification, unit and integration tests, and full changed-code coverage.
---

# Verify the change

Read the [specification workflow](../../../docs/specification-workflow.md),
the approved spec, and the handoff. Review the actual candidate relative to
its recorded base. Check every requirement against behavior through the normal
entry points, including the service effects and regressions the spec identifies.

## Verification loop

1. Inventory all changed production code from the Git diff, including new
   files and moves with edits. Reconcile the touchpoint list with the actual
   candidate. Look for parallel production implementations and duplicated
   test infrastructure that should use the same path.
   For UI changes, verify each affected context and panel against the approved
   spec. Check control placement and index, shared styles or approved
   exceptions, and the tooltip and contextual help for the control and label.
2. Run the mapped unit and integration tests, relevant regression suites, and
   applicable type, lint, responsiveness, and resource checks. Use the
   repository's test tooling and follow the npm policy in `AGENTS.md`.
3. Use instrumented results and the diff to prove **100% coverage of changed
   executable lines, statements, functions, and branch outcomes**. Check every
   changed production file against the report. Include files or exports the
   default configuration omits when they contain changed executable behavior.
   Review assertions as well as execution. A whole-repository percentage can
   hide an uncovered change. For deleted behavior or non-executable changes,
   record why instrumentation is inapplicable and verify the observable effect
   by appropriate tests or checks.
4. Record uncovered paths and branches, missing assertions, failing tests, and
   unrun checks against requirement IDs and candidate revision. Hand off test
   gaps to `$racesweet-write-tests`, code gaps to `$racesweet-implement-spec`,
   and spec gaps to the appropriate specification stage. Re-enter verification
   in a fresh session after corrections. Repeat until every gate has evidence.
5. If evidence depends on tooling, credentials, devices, or a service you
   cannot access, record the exact blocker and the check needed to resume.
   Missing coverage, required test levels, or acceptance evidence blocks the
   PR stage. Run independent checks that remain available.

Advance only when every required acceptance check, both test levels, and full
changed-code coverage are verified. Record the base and candidate SHA, test and
coverage evidence, and check status for the PR handoff. For repository checks
that must run after a safe push, record them as pending CI. They remain a
requirement for review and merge readiness. Hand off to
`$racesweet-open-review-pr` in a fresh session.
