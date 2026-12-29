---
name: racesweet-write-tests
description: Delegate RaceSweet unit and integration test authoring or repairs from an approved spec or a verification handoff.
---

# Write unit and integration tests

Read the handoff and check the approved spec revision and implementation scope.
Follow the [testing handoff][testing] to dispatch test authoring to the testing
subagent. Give it the approved acceptance scenarios, current candidate, and
any test gaps to repair. Use the results it returns to update the stage record.

Record test paths and names by requirement, expected baseline failures,
unexpected failures, and unrun checks. Leave production changes to the
implementation stage. Hand off to `$racesweet-implement-spec` on the initial
pass or when code fixes are needed. If this is a test-only correction to the
candidate, return to `$racesweet-verify-change`. Use a fresh session either way.

[testing]: ../../../docs/specification-workflow.md#testing-subagent
