---
name: racesweet-confirm-requirements
description: Resolve and confirm RaceSweet behavior, defaults, and acceptance scenarios after intent is confirmed.
---

# Confirm requirements

Read the [specification workflow](../../../docs/specification-workflow.md) and
the handoff. Require confirmed intent before defining requirements.

1. Trace existing behavior through the relevant entry points, services,
   persistence and notifications, and tests. Inventory the affected screens,
   runtimes, APIs, and legacy data where applicable. Record reusable code,
   test fixtures, and established patterns at their actual paths.
2. Draft observable requirements with stable IDs. Define inputs, defaults,
   boundaries and errors, compatibility, and expected state changes.
   Apply relevant RaceSweet constraints from `AGENTS.md`. For remote or
   background work, specify the response deadline, cancellation and recovery,
   isolation, and measurable performance acceptance criteria.
3. Walk through a concrete example and the significant failure or boundary
   cases. Identify ownership of state and external side effects. Separate
   established facts from proposed choices, and ask the user to resolve
   decisions that materially affect behavior, scope, or acceptance.
4. Apply the [UI checks][ui] to each requirement. Confirm whether the UI must
   change and where it belongs. Resolve material decisions about a control's
   position, index, style exception, tooltip, or help before handing off.
5. Play back the resulting requirements and ask the user to confirm them.
   Iterate when new answers change requirements. Return to clarification in
   a fresh session if the original outcome or scope changes.

Record the confirmed requirements, rationale, touchpoint inventory, acceptance
scenarios, and remaining implementation discretion. Hand off to
`$racesweet-approve-spec` in a fresh session. Production and test code start
after specification approval.

[ui]: ../../../docs/specification-workflow.md#ui-scope-placement-and-help
