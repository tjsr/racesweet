---
name: racesweet-open-review-pr
description: Submit a verified RaceSweet change as a draft PR, track exact-head CI, and hand it to a human for approval before merge.
---

# Open a PR for human review

Read the [specification workflow](../../../docs/specification-workflow.md) and
the handoff. Confirm the candidate matches the verified revision, the spec
approval is current, and the change is authorized for submission. A missing
verification result or a changed candidate sends the task back to verification.
Use the task branch and scope the diff to the verified change.

1. Follow the [npm verification instructions][npm] to inspect push and PR
   workflows and their called actions. If the push would trigger unauthorized
   side effects, retain the local change and report the blocker.
2. Push the verified candidate and open or update a draft PR. Include the
   approved spec, requirement evidence, unit and integration results,
   changed-code coverage, known gaps, and candidate SHA. Link artifacts the
   reviewer can access and keep private handoff material local.
3. Track required GitHub Actions checks for the exact latest pushed SHA to
   terminal results. Inspect failures and send test failures to the
   [testing subagent][testing] for diagnosis. Route recoverable issues to the
   appropriate stage and verify the replacement candidate before pushing it.
   Treat missing or skipped required checks as blockers to readiness.
4. Provide the PR link, current head SHA, CI links, and separate local and CI
   results. Request human review of the verified head. Required checks must
   pass and a human must approve the current head before merge. A changed head
   requires fresh verification and approval. This skill ends at the review
   handoff. Any merge is a separate, explicitly authorized action subject to
   repository rules.

[testing]: ../../../docs/specification-workflow.md#testing-subagent
[npm]: ../../../.github/instructions/npm-verification.instructions.md
