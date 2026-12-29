---
name: racesweet-implement-spec
description: Implement an approved RaceSweet specification against its unit and integration tests, reusing production paths and shared test support.
---

# Implement the specification

Read the [specification workflow](../../../docs/specification-workflow.md) and
the handoff. Require the approved specification revision and the test-stage
evidence. If the approved behavior is unclear, return to the corresponding
specification stage before changing that behavior.

1. Trace callers and search for existing services, helpers, data models,
   components, and test support. Extend the authoritative behavior when it
   matches. Where multiple consumers need the same new behavior, put it in one
   reusable implementation at the appropriate layer. Keep adapters focused on
   their boundary and preserve behavior relied on by existing callers.
2. Implement the smallest complete change through the normal entry points.
   Use `AGENTS.md` to select the relevant topic rules, including the service
   boundaries for data changes. Preserve persistence, compatibility,
   cancellation and error behavior where relevant.
   For UI changes, apply the approved placement and shared styles or approved
   exception. Update the tooltip and contextual help associated with every new
   or modified control and its label through the existing help mechanism.
3. Request focused test results from the [testing subagent][testing] as slices
   land. Fix code defects at the responsible layer. Send missing tests and
   assertion gaps to the test stage. Changes to test expectations require
   evidence from the approved spec. Return to requirements for any proposed
   change in behavior.
4. Review the full diff for scope, reuse, and overlooked callers. Record what
   was reused or shared, paths changed, outstanding evidence, and the candidate
   commit or patch. Keep the candidate local until verification passes.

Hand off to `$racesweet-verify-change` in a fresh session.

[testing]: ../../../docs/specification-workflow.md#testing-subagent
