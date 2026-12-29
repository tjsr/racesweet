# Rider GPS recorder and timed stages

**Status** — Proposed. This is a specification for an opt-in iOS and Android
companion app and the RaceSweet services it needs.

## What the rider and official see

A rider pairs their phone once for an event, taps **Start tracking**, locks
the screen and rides. The phone records the whole authorised ride, including
transfers. RaceSweet times only the sections the organiser marked as stages.
The rider can stop recording at any time. An official can end recording for
one finished rider or everyone in the event.

For example, rider 42 rides two stages in one session. All times below use
the event time zone. Each row shows the evidence selected for that stage.

| Stage | Start | Finish | Elapsed | Sources |
| --- | --- | --- | --- | --- |
| Ridge | 09:00:10 | 09:03:40 | 03:30 | GPS / GPS |
| Creek | 09:15:00 | 09:19:20 | 04:20 | Decoder / GPS |

The provisional total is **07:50**. The 11:20 transfer appears in the rider's
activity file and contributes zero to the result. A delayed official finish
read at 09:19:18 replaces Creek's GPS estimate for scoring. Creek becomes
04:18 and the total becomes **07:48**. The original estimate and the two-second
difference remain available to the official. No extra lap or stage is created.

## Pairing and rider controls

1. An authorised official enables GPS for an event and issues a short-lived,
   single-use QR code or link for a registered participant. Show the rider,
   race number, event, dates and eligible sessions for confirmation. Bind one
   recorder at a time to the event and participant. Device replacement closes
   the old recording before another starts.
2. Explain screen-off collection, battery use, who can see the route, uploads
   after stopping, retention and what happens without coverage. Pairing and
   permission grants alone never start collection. Request precise location
   on **Start tracking** while the app is visible. Require an online start
   check, an open event, an eligible rider and a current recording grant.
3. Show recording state, fix age and accuracy, last successful upload,
   unsent count and time left offline. Distinguish waiting for GPS, recording,
   recording offline, degraded coverage and stopped. Show a reason and a
   recovery action for denied or approximate permission, unavailable location,
   low storage, interrupted recording or an expired grant. Never show a stale
   fix as current.
4. Keep **Stop tracking** visible throughout acquisition and recording.
   One tap works offline, without a confirmation dialog or a server round trip.
   Stopping does not declare a finish or a withdrawal. Show the stop reason,
   pending upload status and last recorded time. A new start requires another
   explicit tap and server approval. No remote command can turn recording on.

Use accessible MUI controls for RaceSweet and any React web views. Keep the
native recording lifecycle independent of the view and its JavaScript timers.

## Locked-screen recording and the one-second requirement

Use an installed app with a native recorder. A shared UI is possible. The
[web Geolocation API][web] delivers updates to visible, fully active documents.
A service worker, background timer or installed web page cannot provide the
required screen-off stream. A browser preview must say foreground only.

- **iOS** — Start standard Core Location updates in the foreground with
  [When In Use authorisation][ios-auth], precise location and the Location
  updates background mode. Enable [background updates][ios-bg] only during
  the ride. Use fitness activity, high accuracy, no distance filter and
  disable automatic pausing for the active recording. Show the system
  location indicator and release the session on stop.
- **Android** — Request coarse and fine location together and check precise
  access. Start a [location foreground service][android] from the visible
  activity with the required service permissions and an ongoing notification
  with **Stop tracking**. Request high accuracy, a [1,000 ms interval][rate],
  no minimum displacement and no intentional batching. Release the location
  callback, service and notification on stop. No unattended background start.
- **Both** — Require at least one fresh measured fix per second while
  recording, including when stationary and locked. Keep every distinct fix
  at its measurement time, even if delivered in a batch. Request the fastest
  suitable continuous mode where the OS offers no interval control. Neither
  device scheduling nor satellite reception guarantees that cadence. Never
  fill a gap by repeating a cached position or generating track points.

Measure intervals between fixes, including initial and final uncovered time.
Flag intervals over 1,000 ms, report the longest gap and the fraction of
recording seconds with fresh fixes. Late fixes can resolve provisional gaps.
Surface loss of coverage to rider and official. A missing second fails the
cadence requirement for that interval. If continuous, guaranteed 1 Hz is
mandatory for classification, require a qualified independent timing source
when phone evidence falls short. Never promise recovery from a force quit,
reboot, OS termination or revoked permission. Mark the interruption on return.

## Who can stop recording

Persist two explicit official actions in RaceSweet. **Finish participant**
applies to that participant across every session and device in the event.
**Conclude event** applies to every participant in that event. Record the
actor, scope, reason, server UTC effective time and increasing revision.
Finishing a stage, completing a session, switching the operator's active
event or losing a GPS signal does not by itself mean the ride is over.

1. On commit, close the affected recording grants and refuse further starts
   or renewals. Notify connected devices immediately. Return the same state
   on every control check and upload response. Check at least every 15 seconds
   while running with connectivity, even with no fixes. Also check on wake,
   reconnect and before sending a backlog. Target a connected stop within
   20 seconds of commit, allowing five seconds for a control request.
2. An unreachable phone cannot learn of a remote stop immediately. Issue a
   renewable **120-second recording grant** with a fixed UTC expiry, capped
   by the configured event recording deadline. Renew on successful active
   checks. Translate expiry conservatively to a monotonic clock that includes
   sleep. Never extend it on a timeout, stale reply or wall-clock change.
   Show a countdown offline. At expiry stop locally, even mid-stage.
   This proposed limit bounds offline collection at the cost of missing
   sections on courses with longer outages. Plan decoder coverage accordingly.
3. On rider stop, remote stop, expiry, permission loss or storage exhaustion,
   close the local write gate first, persist the cutoff and reason, cancel
   acquisition, timers and renewals, then report the stop asynchronously.
   Check expiry and closed state before every write and on wake, even when
   the OS delayed a timer. Discard callbacks for a closed recording. Old
   replies, relaunch, re-pairing or an official correction cannot restart it.
4. Use the earliest applicable cutoff. Keep only fixes from start inclusive
   to cutoff exclusive. On reconnect purge excluded points before upload.
   The server independently filters every batch, including in-flight and
   mixed batches, against committed cutoffs. Accept valid earlier history
   after closure through a limited upload-only path. Exclude uncertain
   boundary points. Invalidate any affected projections and exports. Never
   retain post-cutoff coordinates in logs or rejected payloads.

## Recording and upload contract

Proposed authenticated HTTPS operations under `/api/v1/rider-tracking/` use a
recording ID bound to the server-verified event, participant and device.
Keep credentials in platform secure storage. Grant access only to the rider's
own recording operations and authorised activity downloads. Derive scope on
the server. A race number, URL parameter or device clock proves no identity.

- `POST pair` redeems the invitation. `POST recordings` validates consent
  and eligibility and returns a new ID, start time, deadline and first grant.
  Use an idempotency key so a lost response cannot open another recording.
- `POST recordings/{id}/heartbeat` checks status and renews only an active
  grant. Return server time, revision, expiry and any terminal reason and
  cutoff. Never issue a grant for a stopped ID. Disable response caching.
  Use request and response times to estimate clock offset and uncertainty.
  Maintain monotonic elapsed time alongside UTC. Flag clock jumps and
  inconsistent ordering for review. Never time a rider by upload arrival.
- `POST recordings/{id}/batches` sends a schema version, batch ID, clock
  reference and ordered fixes. Each fix has a stable sequence, UTC measurement
  time in milliseconds, elapsed time, WGS84 latitude and longitude in degrees
  and horizontal accuracy in metres. Preserve optional altitude, speed,
  bearing and provider quality flags with units. Validate ranges, timestamps,
  scope, payload limits and grant coverage before accepting points.
- `POST recordings/{id}/stop` idempotently reports local stop time, reason
  and final sequence. Send pending stop information before backlog on recovery.
  Return the authoritative cutoff and outstanding ranges. Upload authority
  expires at the disclosed recovery deadline and cannot renew tracking.

Persist fixes asynchronously in an encrypted, bounded local queue before
sending. Attempt a batch every 15 seconds while online, on reconnect and on
stop. Combine renewal with uploads where possible. Limit a batch to 60 fixes
and 64 KiB, with one in flight per recording. Keep control checks independent
of a stalled upload. Use finite deadlines and capped exponential backoff with
jitter, then wait for connectivity or explicit retry. Keep a visible retry
option after stop. Warn before capacity runs out and never overwrite unsent
data. Stop background work when there is nothing left to send.

Acknowledge only durably committed sequence ranges. Return missing ranges,
permanent rejections with reasons and current control state. Retry missing
data with its original identity. Deduplicate by recording and sequence across
batches. Identical repeats succeed once and conflicting repeats require
review. Accept out-of-order delivery and recalculate affected stages when
holes close. Delete acknowledged fixes locally. Protect unsent fixes until
acknowledgement, explicit discard or the disclosed recovery deadline.

## Defining timed sections

In the event's course view, let an official select an existing course map,
place or choose timing lines and preview each stage in riding direction.
Reuse [event track-map timing lines][catalog] and their line numbers for
matching to manual timing and decoders. A progress fraction along a course
alone cannot distinguish nearby trails. Store the finite gate endpoints and
forward direction in the stage definition. Keep the event's course GPX
separate from each participant's activity.

- Give each stage a stable ID, name, order, event, session, applicable
  categories, start and finish gates, optional ordered checkpoints and
  valid time window. Resolve local windows in the event time zone. Support
  several stages per session and separate sessions within one ride.
- Validate membership, gate geometry, map revision, direction and ordering.
  Require distinct occurrences or disjoint windows for reused gates. Block
  ambiguous configurations. Publish a versioned course with its GPS quality
  limits, source priority and scoring policy before the start. Corrections
  create new revisions with a reason and a preview of affected results.
- Show one row per eligible participant and stage, including riders without
  phones or fixes. Show start, finish, elapsed time, selected sources, gaps,
  discrepancies and review state. Provide category and overall standings,
  and a restricted map overlay of fixes, gates and official crossings.

## From positions to results

1. Resolve the participant's event membership, eligible session, entry and
   entrant. Use the [participant and identifier history][participant] valid
   at crossing time for decoder reads. Never join by name, nearest phone,
   race number alone or a teammate's chip. Quarantine ambiguous matches.
2. Process each uninterrupted trace in measurement order. In local metric
   coordinates, require two consecutive reliable fixes crossing the finite
   gate from the approach side to the exit side. For signed distances
   `d0 < 0` and `d1 >= 0`, compute `f = -d0 / (d1 - d0)`. The intersection
   must fall on the gate segment. Estimate UTC as `t0 + f * (t1 - t0)`.
   For example, 3 m before and 7 m beyond, one second apart, gives a crossing
   300 ms after the first fix. Retain both fix IDs and uncertainty. This
   interpolation estimates a crossing only and adds no activity samples.
3. Reject reverse passes, nearby non-intersecting trails, implausible speeds
   and fixes outside the stage window. Require an approach outside the
   configured noise band before arming a gate. Consume it once per occurrence.
   Do not interpolate across stops, missing sequences, clock jumps or gaps
   over one second. Initial proposed limits are 10 m horizontal accuracy
   and a 5 m arming distance. Verify them on the course. Flag insufficient
   evidence, ambiguous passes or conflicting times for review.
4. Match all candidates by event, session, participant, stage occurrence and
   line. Select each boundary independently. A reasoned official ruling
   takes precedence, then a valid designated official timing source or
   decoder, then eligible GPS if enabled. RaceSweet can score a stage from
   GPS alone. Keep original times, source IDs, selected evidence, deltas
   and reasons. Never average sources. Flag differences
   above the published tolerance (proposed 3 s), conflicting equal-priority
   reads or uncertain clock alignment. An official read can supply a missing
   GPS boundary. A late read supersedes an estimate without double counting.
5. Require a valid start, required checkpoints in order and a later finish.
   Score the first valid attempt per scheduled occurrence. A transfer adds
   no time. Sum unrounded finish-minus-start durations across the rider's
   required stages, then apply existing penalties once. Rank ascending,
   using published precision and tie rules. Keep missing or disputed stages
   incomplete and exclude those totals from final ranking. Never substitute
   zero or infer a withdrawal. Allow later stages to score independently.
6. Label computed times provisional until confirmed by an authorised
   official. A late correction after publication opens a review with the
   proposed change. Republish explicitly and retain both revisions.
   Stopping collection does not freeze reconciliation of earlier evidence.

## RaceSweet persistence and activity files

- Route stage definitions, pairing assignments, finish and conclusion actions,
  accepted track references, crossing decisions and corrections through
  [EventCatalogService][service]. Append immutable mutations, persist,
  rebuild the scoped state and invoke the configured `onPersistedLedger`
  callback for local changes. Follow the [replication rules][architecture]
  on replay. Use `SystemConfigService` for source configuration and the
  catalog import path for session assignments. Never replace an existing
  official timing feed with the GPS feed.
- Store encrypted track chunks separately with immutable IDs, sequence
  ranges and integrity checks. Commit references only after durable storage.
  Restrict raw access to the rider and authorised officials. Keep coordinates
  out of the shared ledger, public results, diagnostics and analytics. Persist
  derived boundary times, rule revisions and provenance so standings remain
  reproducible after raw tracks expire. Use the [passing record][passing]
  identity and line conventions without creating lap completions.
- Run validation, gate detection, reconciliation and exports in workers or
  bounded asynchronous batches. Keep the UI, command queue and state locks
  free while waiting for remote work. Cancel obsolete jobs and publish only
  complete projections for the current revision. Preserve prior valid results
  on failure. Rebuild on restart, source reload and official correction.
- Offer an as-of download during the event and a final per-rider activity
  after upload reconciliation. Show last included UTC time, gaps, completeness
  and revision. Export [GPX 1.1][gpx] track segments, TCX v2 cycling activity
  tracks and [FIT Activity][fit] records from the same authorised fixes.
  Preserve transfers, UTC times, coordinates and available sensor fields
  within format precision. Split interrupted tracks or mark discontinuities
  using format-native events. Never invent samples or move a fix to match
  a decoder time. Provide an accompanying stage report with official times,
  source differences and stable activity references.
- Accept participant-supplied GPX, TCX and FIT activities as optional evidence
  through a separate authorised import. Preview the rider and event, validate
  format, file size and time bounds, deduplicate repeats and preserve origin.
  Keep only in-scope points within authorised intervals. Untimed routes and
  missing accuracy cannot silently qualify for timing. Require review before
  an import contributes to results. Never use imports to bypass a stop.
- Require a raw data expiry date and an earlier upload recovery deadline
  before enabling tracking. Disclose both. Audit access and exports, expire
  raw chunks, cached files and download links on schedule and record deletion
  without rewriting timing history. Do not publish live rider locations.

## Acceptance tests

1. **Physical devices** — On supported iPhones and Android devices, ride a
   measured course for an hour with the screen locked, including stationary
   periods and app switching. Compare measurement times to a reference
   recorder and gate times to decoders. Report every missed second, accuracy
   distribution, crossing errors and delivery delay by device and OS.
   A perfect average rate cannot hide a gap. Exercise low-power modes,
   precise access loss, app termination, reboot and storage exhaustion.
2. **Stop races** — With two events and two riders in one event, tap Stop
   offline during a pending write. Verify no subsequent fix persists.
   Finish one rider while locked, then conclude the event. Verify scope,
   connected delay, grant expiry, stale replies, late callbacks and no
   restart. Conclude offline 10 seconds after renewal. Prove collection
   closes by second 120 and only points before second 10 survive sync.
3. **Recovery** — Drop connectivity for 60 seconds, lose an acknowledgement,
   reorder batches, retry after restart and cross a cutoff within a batch.
   Prove each eligible fix appears once and late data repairs the right stage.
   Reject reused invitations, cross-rider reads, invalid coordinates, clock
   rollback, oversized files and conflicting duplicates without data leakage.
4. **Scoring** — Replay the worked example in both source arrival orders.
   Test parallel trails, wrong direction, hovering, reused gates, omitted
   checkpoints, missing seconds, team and chip changes, mixed sources, ties
   and midnight in the event zone. Verify totals, ranking, provenance and
   identical results after replay. A transfer must never score as a lap.
5. **Integration** — Drive official UI actions through persistence, upstream
   callbacks, reload and recalculation. Verify isolation from another event
   and the operator's current session. Parse all three exports independently,
   compare times and coordinates within format precision and reimport without
   duplicate results. Verify access revocation and retention cleanup.
6. **Resources** — Automate matched runs on the same device, route, network
   and battery settings with tracking off, recording alone and recording
   with uploads. Compare CPU, wakeups, energy per hour, battery drain,
   queue size, upload bytes and UI latency. Confirm stop remains responsive
   during server faults and background work returns to baseline after sync.
   Set and publish device and event-duration limits from field measurements.

[android]: https://developer.android.com/develop/background-work/services/fgs/service-types#location
[architecture]: ../ARCHITECTURE.md
[catalog]: ../src/catalog/eventCatalog.ts
[fit]: https://developer.garmin.com/fit/file-types/activity/
[gpx]: https://www.topografix.com/gpx/1/1/
[ios-auth]: https://developer.apple.com/documentation/corelocation/requesting-authorization-to-use-location-services
[ios-bg]: https://developer.apple.com/documentation/corelocation/cllocationmanager/allowsbackgroundlocationupdates
[participant]: ../src/model/eventparticipant.ts
[passing]: ../src/model/timerecord.ts
[rate]: https://developers.google.com/android/reference/com/google/android/gms/location/LocationRequest.Builder
[service]: ../src/service/eventCatalogService.ts
[web]: https://www.w3.org/TR/geolocation/
