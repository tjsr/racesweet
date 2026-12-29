# TypeScript

Prefer arrow functions. Give every variable and function parameter an explicit,
strong type. Use `any` or `unknown` only when unavoidable and document why.

Use ES module imports. Use `require` only when unavoidable. Sort imports
according to the repository's Prettier rules and use `.js` extensions in import
paths where possible.

Prefer promise composition with `.then()` and parallel execution with promise
arrays such as `Promise.all()` where practical. Avoid `await` when the code can
safely preserve asynchronous parallelism without it.
