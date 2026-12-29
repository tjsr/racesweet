---
name: racesweet-write-tests
description: Add or repair RaceSweet unit and integration tests from an approved specification or from coverage gaps found during verification.
---

# Write unit and integration tests

Read the [specification workflow](../../../docs/specification-workflow.md) and
the handoff. Check the exact approved spec revision and implementation scope
before changing tests.

1. Map each acceptance scenario to unit cases and integration evidence.
   Exercise each changed public function or exported module in integration,
   directly or through its normal entry point. For applicable application flows,
   verify the user action and downstream writes, persistence, state rebuilds,
   notifications, or configured callbacks as required by `AGENTS.md`.
   For UI changes, verify the control in its specified context and panel,
   placement and order where applicable, and the updated tooltip and help text
   for the control and label through the real help mechanism.
2. Reuse or extend existing fixtures, harnesses, builders, mocks, and assertions
   when they model the same behavior. Share new test support where multiple
   callers need it. Keep unit tests focused on behavior and integration tests
   focused on the real interactions between production components. Isolate
   expensive or external boundaries using existing test patterns.
3. Cover valid inputs, edge cases, failures, cleanup, and preservation of
   existing behavior as the spec requires. Add the responsiveness and resource
   checks required by `AGENTS.md`. Keep test cases deterministic, including for
   time, retries, and persistence.
4. Run focused unit and integration tests against the current candidate with
   the available environment. On the initial pass, check that tests for new
   behavior fail at the intended assertion or missing entry point. Existing
   behavior tests may pass. Correct setup failures before interpreting results.

Record test paths and names by requirement, expected baseline failures,
unexpected failures, and unrun checks. Leave production changes to the
implementation stage. Hand off to `$racesweet-implement-spec` on the initial
pass or when code fixes are needed. If this is a test-only correction to the
candidate, return to `$racesweet-verify-change`. Use a fresh session either way.
