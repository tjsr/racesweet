# Application runtime

## Asynchronous execution and performance

- Every operation must be nonblocking. Use asynchronous I/O and bounded
  deadlines. Return control while remote work is pending, and report its
  completion or failure asynchronously. Do not block the UI, event loop,
  application command queue, or shared state locks on remote responses.
- Move expensive computation to workers or bounded asynchronous batches. Avoid
  synchronous I/O, busy waits, uncontrolled polling, unbounded queues, and
  unbounded retries. Support cancellation and release resources on exit.
- Handle errors at operation boundaries so a failed operation does not crash the
  application or corrupt previously valid state.

## Restart-required version gate

When a code change requires a full Electron or web application-process restart,
update the ISO date-time in `src/app/restartVersion.ts`
(`RESTART_REQUIRED_AFTER`). Do not update it for a renderer reload or dynamic
recompilation that is safe without a process restart. The application server
captures this value when it starts; renderer code compares its current value
with that captured launch value and blocks use with a restart-required dialog
when the current value is later. This check must remain enabled for both
Electron and web clients.
