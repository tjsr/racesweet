# RFID decoder connector and polling micro app

**Status** — Proposed. This specification defines an additive feature. It does
not enable polling or change existing installations.

## Purpose

An operator can collect stored chip reads from an RFID timing decoder without
holding a TCP connection between polls. After a restart or temporary outage,
collection resumes from durable local history. An operator can also query the
decoder and watch replies without changing collection progress.

The first target is the RFID Timing Ultra controlled by RFIDServer. Here the TCP
peer is the decoder itself. The [RFIDServer guide][server] describes a Windows
client. Do not assume that its process exposes the decoder protocol. A server
that implements the same protocol can use the same adapter after conformance
testing. Other protocols require their own capability profiles.

## Deliverables and runtime boundaries

Implement the connector, micro app, clients, protocol fixtures and tests in
strict TypeScript, with TSX for React views. Use explicit types, ES modules and
the repository's layer boundaries. No Python runtime or CrossMgr checkout is
required to build, run or test the feature.

- A shared connector owns framing, commands, range planning, validation, retries
  and cache operations. Inject a clock, byte transport and durable store. Keep
  Node, Electron, DOM and UI dependencies out of this core.
- A separately runnable micro app on the decoder LAN can collect and cache reads
  without starting the RaceSweet UI or opening an event. Provide a documented
  launch command, persistent data directory and clean shutdown. RaceSweet can
  also host the same service in its application server.
- Node and the Electron server use outbound `node:net` TCP. Keep socket
  privileges out of the Electron renderer. Expose the same typed operations to
  the renderer through the existing application boundary.
- Web builds must provide a direct TCP adapter using [Direct Sockets][direct]
  where the installed app or worker actually exposes `TCPSocket` and grants
  access to that endpoint. Test capability and permission in that context. Use
  IndexedDB for durable local operation. Never bundle Node shims.
- Ordinary pages and service workers lack general raw TCP access. Provide a
  browser-safe client using authenticated HTTPS to the configured micro app or
  RaceSweet host. That host opens TCP, schedules polls and owns the cache.
  WebSocket framing cannot be sent to a raw decoder. Show the active path, and
  report unavailable access if neither path is configured and usable.
- A [service worker][worker] can initiate bounded operations during an event,
  extend its lifetime with `waitUntil` and resume from persisted state when
  woken. Delegate unattended intervals to a running host. Closing a tab or
  restarting a worker must neither stop hosted polling nor start a second job.

Configure one designated owner and connection manager per physical decoder. All
clients, processes, aliases, tabs and workers route operations through that
owner. Resolve aliases to a verified device identity. Reject a source whose
identity or exclusive ownership cannot be established. Do not allow independent
direct owners for the same decoder. Persist ownership and release state across
crashes and restarts. A transfer requires verified release and matching durable
state or an explicit new starting point.

At most one connection attempt or connection may exist for a decoder at any
time, including while closing. Share an in-progress attempt, reuse an active
handle and serialize protocol operations. Queue or coalesce concurrent work with
bounded capacity. Allow independent decoders to proceed concurrently. The
manager owns all polling, commands and recovery. Do not rely on a lock local to
one browser or process to establish cross-host exclusivity.

After a timeout, cable drop, process crash or other ambiguous failure, enter and
persist **Release uncertain**. Close and dispose the local handle, but do not
treat local closure alone as proof the decoder released its socket. Block all
new attempts until device-side release is verified. If automatic proof is
unavailable, require an operator to verify release on the decoder and record
that confirmation. Do not automatically reset the decoder, disconnect other
clients or clear its log. Expose the state and recovery instructions.

## Operator workflow

1. Add an opt-in `timing-rfid-poller` source. Save name, endpoint, protocol
   profile, owner, interval, mode and starting bound. Require a valid host, TCP
   port 1–65535, positive finite interval, and finite positive connection,
   response, overall and close deadlines. Default to stopped, five seconds
   between polls and the profile port. Validate on the host as well as in UI.
2. Choose either the first wanted sequence number or an inclusive local date and
   time with a named time zone. Offer the assigned session start in the event
   zone when available. Show the effective bound before starting. Never silently
   request the entire log or discard earlier history.
3. Offer **Poll once**, **Start**, **Stop**, cached history and a command panel
   using accessible MUI controls. Display connection and scheduling state
   separately, last success, next attempt, committed cursor, counts, pending
   deliveries and actionable errors. A healthy poller is normally disconnected
   between polls.
4. While stopped, allow the operator to change mode or select a range with a
   preview of cached coverage and missing ranges. Preserve prior records.
   Require confirmation before abandoning a gap or starting a new log.

## Decoder protocol

Use the [Ultra manual][ultra], firmware 1.54, sections D and G, as the first
wire reference. Pin each supported firmware profile to tested transcripts. The
following command names are the connector's API.

| Operation     | Ultra TCP payload or response                           |
| ------------- | ------------------------------------------------------- |
| Connect       | Port 23 by default. Parse the `Connected` greeting.     |
| Read status   | Send `?` and parse both bits in `S=xy`.                 |
| Read clock    | Send lowercase `r` and parse `HH:MM:SS DD-MM-YYYY`.     |
| Read log size | Query `U` and extract setting `0x1B` as a record count. |
| Read sequence | Send `600<first><CR><last>` using one-based log IDs.    |
| Read time     | Send `800<from><CR><to>` in seconds since 1980-01-01.   |

Angle brackets denote substitutions. `<CR>` is one byte `0x0D`. Keep commands
separate and case-sensitive. Do not log or expose the other settings in a `U`
response, which may contain credentials. Parse binary settings by field type and
length before consuming delimiters. For send-on-request firmware, handle the
documented send enable sequence only when its effects and ordering are verified.
Otherwise report an unsupported configuration before polling.

Frame incrementally across arbitrary TCP chunks. Bound frame size, response
bytes, queue depth and page size. The manual describes LF for text records. The
local CrossMgr `Ultra.py` uses CR. Test actual endings, including split CRLF,
without treating a read callback as a frame. Distinguish greetings, voltage,
errors, control replies, live chip reads and rewound reads. Only validated
rewind records count towards the requested range. Preserve chip codes as
strings, millisecond precision, reader, antenna, Ultra ID, signal strength, log
ID and the original device time. Keep simultaneous reads.

CrossMgr at `7949e59d2e9109c084d97f3532c7f4c8bbf4f770` provides examples in
`Ultra.py` for device time, `RaceResult.py` for counted retrieval and
`CrossMgrImpinj/Impinj.py` for LLRP replies, asynchronous reports, keepalive and
close. Keep those protocols distinct. An Impinj live report stream alone cannot
promise historical retrieval between connections. Advertise only verified
capabilities and reject unsupported modes before scheduling.

## Poll lifecycle

1. Start immediately, acquire ownership and load the committed cursor. Take a
   single clock sample for the entire time poll. Skip empty work. Coalesce
   overlapping triggers. A one-shot request leaves the schedule unchanged.
2. Reuse the active connection or shared attempt. Open a connection only when
   the manager confirms the previous one is released. Validate the handshake and
   device identity, snapshot the upper bound and issue bounded requests in
   order. Continue until every page is verified or a deadline or cancellation
   intervenes. Unsolicited traffic cannot extend the overall deadline.
3. Verify completeness before committing data and progress. Reject malformed,
   truncated or conflicting records. A timeout, silence, heartbeat, socket close
   or the greeting's last send time never proves completion.
4. On every exit, finish or cancel the outstanding operation, perform any
   supported session close, drain pending writes, end TCP and await closure.
   Destroy a stuck local socket after the close deadline. Release readers,
   timers and subscriptions, but retain ownership and prohibit reconnect until
   device-side release is verified. Preserve any durable commit if teardown
   fails. Never reset other clients, clear the log, stop chip acquisition or set
   the decoder clock as part of collection or cleanup.
5. Schedule the next interval after cleanup and verified release. Retry
   transient failures with bounded exponential backoff only when release is
   verified, resetting on success. Pause for unsafe clock, identity,
   configuration or log changes. Stop, disable, deletion, source replacement or
   process shutdown cancels queued work and waits for cleanup. Fence stale
   callbacks so they cannot commit or reconnect.

## Range and cache semantics

### Sequence mode

Snapshot the last available ID at connection time. Request from the first wanted
ID or the committed ID plus one through that snapshot, inclusive. On Ultra, a
fresh log starts at 1. Reorder by ID, ignore identical repeats and commit only
complete contiguous pages. If 42 is missing from 41–43, never advance past 41.
Resume at the first uncommitted ID. Newer records belong to the next poll. An
unchanged high ID needs no record request.

### Time mode

Compute `untilMs = floor(nowMs / 1000) * 1000 - 1000` by default on the
collection owner. Use a half-open interval `[from, until)`. At 14:03:10.875 the
cutoff is **14:03:09.000**. A read at 14:03:08.999 belongs to this poll. All
reads at 14:03:09.000 belong to the next. A poll at 14:03:15.200 then requests
`[14:03:09.000, 14:03:14.000)`.

- Store the exact requested cutoff as the next inclusive lower bound after the
  whole interval succeeds, including a proven empty interval. Never use the last
  chip timestamp, response time or a later clock sample. When the cutoff is at
  or behind the cursor, do no work and never regress.
- Persist full instants and the decoder's time zone. Convert at the protocol
  boundary using the verified device epoch and wall-clock rules. Split at
  midnight where required. Reject ambiguous local times without an offset or
  other disambiguation. Pause on unsafe clock drift or rollback.
- Translate inclusive wire bounds at device precision and filter to the logical
  interval. Test both edges with multiple chips per second. A profile may
  require a longer safety delay for late writes. Provide explicit gap repair
  from cache or a targeted reread when data arrives after closure.

### Proof of completion

Require a verified end marker, authoritative count or equivalent evidence for
each range. The Ultra rewind command description alone gives no terminal marker.
For ordered logs, one option is to snapshot the log size and locate the first
IDs at or after each time boundary by bounded sequence probes, reusing cached
records. Use one past the snapshot for a missing boundary. Verify the rewind
against the resulting contiguous ID range. Equal boundary IDs prove an empty
window. This requires an unchanged log generation, ordered times and a decoder
clock past the cutoff. Validate these assumptions and wire endpoint inclusivity
with device fixtures before enabling the profile. If proof fails, report
incomplete history and retain the prior time cursor.

### Durable history and delivery

- Scope records by source, device identity and log generation. Use the device
  record ID within that scope for deduplication across modes. Separate cursor
  and completed range metadata by mode and clock interpretation. Never infer
  coverage from the largest timestamp or ID seen.
- Atomically persist unique records, proven coverage, cursor and pending
  delivery work in a transactional disk store or IndexedDB. On crash or storage
  failure recover the last complete transaction. Fail visibly on quota
  exhaustion. Never evict undelivered data or claim missing coverage.
- Serve covered queries, including empty ranges, entirely from cache even
  offline. When explicitly filling partial ranges, request only gaps and merge
  deterministically. Never advance a cursor across an unproven gap. Reuse
  successful pages on retry. Switching mode must not duplicate records. On
  reset, wrap, conflicting IDs or device replacement, pause and preserve old
  history under its original identity before choosing a new generation.
- Track delivery separately for each assigned event and session. Retry a failed
  import from cache. Check stable record IDs on replay, including a crash after
  catalog persistence but before delivery acknowledgment.

## Control and response interface

Expose the same typed client to the micro app, RaceSweet, pages and workers.
Under `/api/v1/system/rfid-pollers/{sourceId}`, provide the following routes and
document the versioned payloads in OpenAPI.

- `GET /status` and `GET /records` return state and paginated cache reads.
  Include coverage gaps. Reading cache never initiates decoder traffic.
- `POST /start`, `POST /stop` and `POST /poll` control collection. Repeated
  start and stop are idempotent. Return an operation ID immediately. Stop
  reports stopping until asynchronous cleanup and release verification finish.
- `POST /recover` fills a bounded sequence or time range while stopped. A
  separate explicit refresh flag permits rereading covered data for late
  arrivals. Preserve the scheduled cursor and deduplicate repaired records.
- `POST /commands` accepts a request ID and a validated command union. Support
  at least read status, clock and log size independently of polling. Return the
  operation ID. Reusing a request ID returns the same operation or a conflict
  for a different payload. Never accept arbitrary socket bytes.
- `GET /events` streams typed state, reply, notification and failure events via
  SSE. Include source, operation ID where applicable, event ID, instant and safe
  payload. Support unsubscribe and bounded replay by event ID.
  `GET /operations/{id}` retrieves the terminal result after reconnect or worker
  restart. Report expired results explicitly.

Serialize commands with polls through the connection manager. A command while
stopped reuses an active session or opens one only after verified release.
Correlate by wire ID or one outstanding expected reply type. Route unsolicited
frames separately. Deliver exactly one terminal result per accepted operation,
including timeout, disconnect and cancellation. Late frames cannot resolve a new
request. Commands never move a poll cursor.

All remote operations return control without blocking UI, the event loop, shared
locks or the application command queue. Deliver completion and errors
asynchronously. Bound queues, timers, retries and work per event-loop turn. An
operation failure leaves the application responsive and preserves state.

## Performance and power

Compare matched enabled and disabled workloads on the same representative
hardware. Measure aggregate usage across the application and micro app. Initial
idle polling budgets are at most one additional percentage point of one CPU
core, 5 ms additional p95 event-loop delay and 5% additional average power.
Calibrate against repeated baseline runs on representative hardware. Use
event-driven scheduling, at most one pending poll timer per decoder, bounded
buffers and backpressure. Disabled polling creates no background work. Report
measurement conditions and battery or power results.

Require authenticated `race:read` for permitted observations and `race:write`
for operations. Restrict destinations to approved configured decoders. Enforce
scope on subscriptions and replay. Bind standalone control locally by default
and require explicit trusted origins for remote access. Redact sensitive
settings and reject untrusted endpoints before opening TCP.

## RaceSweet integration and compatibility

Persist RaceSweet source definitions and assignments through
`SystemConfigService`. For a separate micro app, the RaceSweet server pulls
cached batches from its authenticated records endpoint. Page by a durable
insertion cursor so a later repair with an older timestamp is still visible. For
a direct web owner, submit the same batches through an authenticated RaceSweet
import operation requiring `race:write`. Validate source ownership, generation
and record schema on the server. Resume after the last acknowledged batch. Cache
acquisition and delivery must work independently during outages.

With no assignment, collection only populates the cache. Resolve event defaults
and session overrides before delivery. Recheck the binding before writing. Never
redirect pending reads when the active event changes.

Use the server command queue and `EventCatalogService` to merge unique crossings
with existing session records, persist immutable ledger mutations, invoke
configured upstream callbacks and rebuild crossings and results. Publish
accepted changes through the existing catalog and replay paths. Keep decoder IDs
distinct from RaceSweet record ordering. Never mutate race state from a view or
create unrelated catalog entities.

Leave `timing-rfid-decoder`, `RfidDecoderListenerService`, its capture files,
port 11113, RFID CSV imports and all other source defaults and routes intact. No
new background work, migration or listener is allowed for old configs. Apply the
restart version gate when implementing changes that require an application
process restart.

## Acceptance tests

Require **100% statements, branches, functions and lines** for every new
connector and micro app file, including transports, storage, UI, workers and
error handling. Cover all added branches in existing files. Fail verification on
any gap, including unimported modules. Use Vitest coverage reports with no
ignore directives or weakened existing checks. Exercise every public export
through integration tests.

1. Use fake clocks and a TypeScript loopback TCP decoder. Assert exact wire
   bytes, split and combined frames, binary settings, interleaved live data,
   bounded pages, backpressure, close on every exit and zero leaked resources.
   Verify repeated polling releases the decoder slot between cycles.
2. Test the time examples, empty windows, fractional boundaries, midnight, DST,
   clock changes, gaps, reset, duplicate and out-of-order IDs, identical
   timestamps and concurrent triggers. Count record requests to prove cache
   hits, partial reads, restarts and import retries avoid redundant retrieval.
3. Interrupt each persistence and delivery stage. Verify atomic recovery, stable
   IDs, no skipped reads, no duplicate ledger writes and safe handling of a lost
   response, failed close, full store and stale callbacks.
4. Run the same client contract against Node, Electron, direct web transport, a
   browser via the host and a restarted service worker. Test permission denial,
   unsupported capabilities, command correlation, cancellation, reconnect,
   authorization, redaction and independent decoder failures.
5. Drive the MUI workflow through real services. Verify persisted config, an
   assigned session and an unrelated second event, callback, ledger reload,
   recalculation and replay. Compare legacy listener, capture, CSV and unrelated
   source behavior with polling absent and enabled.
6. Require the full Vitest suite, TypeScript, lint, web and Electron builds and
   a standalone launch test. Record hardware conformance for the target
   firmware, including empty rewind, send mode and clean disconnect, before
   claiming decoder support. Simulated coverage alone cannot establish this.
7. Exercise hundreds of concurrent requests, aliases, clients and owners. Assert
   one attempt or active socket per physical decoder and handle reuse. Simulate
   half-open connections, cable drops, crashes, failed closes and restarts.
   Prove no replacement opens before verified device-side release.
8. Test responsiveness during stalled remote operations and isolation across
   decoders. Compare disabled, idle, active, overloaded and disconnected
   workloads against the performance budgets. Include CPU, event-loop delay,
   wakeups and measured power or battery use. Soak-test stable memory, socket,
   timer and worker counts with no leaks.

[direct]: https://developer.chrome.com/docs/iwa/direct-sockets
[server]:
  https://www.rfidtiming.com/Software/RFIDServer%20Quick%20Start%20Guide.pdf
[ultra]: https://www.rfidtiming.com/Software/UltraManual.pdf
[worker]:
  https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerGlobalScope
