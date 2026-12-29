# RaceSweet Copilot instructions

## npm verification and private dependencies

Read the [npm verification instructions] before installing dependencies,
diagnosing package access, running npm-dependent checks, or handling branch
or PR verification.

Use existing credentials only. Skip installation and dependent checks when
private access is unavailable, and stop retrying after a 401/403 until access
changes. Keep tokens private and preserve dependency and verification checks.
Before pushing, inspect workflows and called actions for unintended side effects.
Push only authorized task branches, use draft PRs, and verify CI on the exact
pushed commit. Approval, merge, release, and deployment require separate
authorization.

[npm verification instructions]: instructions/npm-verification.instructions.md

## Context-specific instructions

Use the [root instructions](../AGENTS.md#context-specific-instructions) to
choose topic files for the current task.

## Test delegation

Follow the repository's [test delegation rules](../AGENTS.md#test-delegation)
when coordinating work that involves tests.

<!-- mermaid-ai-skills:start -->
## Mermaid Diagrams

When the user asks to create, edit, or visualize a diagram, follow the
instructions in `.github/instructions/mermaid.instructions.md`.
<!-- mermaid-ai-skills:end -->
