---
name: racesweet-approve-spec
description: Write and review the RaceSweet specification against confirmed requirements and record explicit approval of its exact revision.
---

# Approve the specification

Read the [specification workflow](../../../docs/specification-workflow.md) and
the handoff. Require confirmed requirements before requesting spec approval.

1. Create or revise the task specification in `specs/`. Keep the agreed
   purpose, scope, existing behavior, dependencies, requirement IDs,
   defaults, failure cases, and observable acceptance criteria together.
2. Include the touchpoint inventory, reuse candidates, unit cases, integration
   flows, and any measurements or manual evidence the acceptance criteria
   require. Follow the production order in scenarios with dependent writes
   or asynchronous steps. Use examples when they clarify timing or state.
3. Cross-check the draft against the confirmed requirements and repository
   constraints. Validate links, examples, and Markdown. Mark deferrals and
   record any known verification gaps. Route material requirement changes back
   to `$racesweet-confirm-requirements` in a fresh session.
4. Present the spec path and revision with a short summary of the decisions.
   Ask for explicit approval. Resolve feedback, recheck the text, and obtain
   approval of the resulting revision before writing test or production code.

Record the approved revision and the approval evidence. If implementation was
requested, hand off to `$racesweet-write-tests` in a fresh session. For a
specification-only request, deliver the approved spec and finish.
