---
name: racesweet-clarify-intent
description: Start a RaceSweet specification by investigating the request and confirming the user's intended outcome, actors, and scope before defining requirements.
---

# Clarify intent

Read the [specification workflow](../../../docs/specification-workflow.md) and
start a task handoff. Check the current checkout and any related specs, user
flows, or behavior. Use relevant documentation or reliable evidence when a
platform or integration may constrain the request.

1. Restate the problem and intended outcome in terms the user can verify.
   Identify the actors, entry points, affected contexts, and scope boundaries.
2. Distinguish user statements, observed behavior, and assumptions. Bring
   forward prior decisions that still apply. Identify conflicts or missing
   information that would change the outcome.
3. Ask a focused batch of questions about those decisions. Offer concrete
   choices and consequences when helpful. Summarize the resulting scope and
   ask the user to confirm it. Repeat when an answer changes the intent.
4. Record the confirmed outcome and any questions that belong to requirements
   in the handoff. Keep the stage awaiting the user if intent is unresolved.

On confirmed intent, hand off to `$racesweet-confirm-requirements` in a fresh
session. Keep this session focused on discovery and intent.
