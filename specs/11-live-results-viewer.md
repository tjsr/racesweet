# Live, read-only Results viewer

**Status** — Proposed.

## Viewer experience

A spectator opens the RaceSweet server's `/results` URL on a desktop or phone
and chooses an event, session and report. By default anyone can view results
without an account. For a restricted event the spectator must sign in with
the `results-viewer` role. Results is the only workspace in either case.
The page shows the selection, connection status and last successful update
time alongside the report. No installation or manual refresh is needed.

For example, a phone can show the final standings for Heat 1 while a laptop
shows the lap chart for Heat 2 and the operator times Heat 3. Correcting a
Heat 1 crossing updates the phone automatically. All three keep their own
selections, even if both browsers use the same account.

## Reports inside Results

Offer session standings and every race report in the control application's
report selector. Use a single entry for Lap Chart, which also appears in
Results. Share the report definitions and calculation rules with the control
application. Given the same data revision, scope and options, both clients must
agree on standings, ties, exclusions, labels, units and event-local times.

| View | What the viewer can do |
| --- | --- |
| Results | Read standings overall or by category. |
| Countdown Clock | Choose the start flag to follow. |
| Event Replay | Watch live or replay locally, pause, seek and change speed. |
| Start Lists & Grids | Filter by group. View lists, grids and marshal sheets. |
| Fastest Laps | Compare laps and optionally ignore the first lap. |
| Fastest Lap Timeline | Follow record changes with the first-lap option. |
| Lap Times | View one participant or compare lap times in a table. |
| Lap Chart | Switch between the table and line chart. |
| Yellow Flag periods | Inspect flag intervals and durations. |
| Track Map | Inspect positions and control local playback. |
| Handicap Data | View published figures and filter by event participants. |

Keep reports discoverable when data is missing. Explain whether to choose a
session, clear a filter or wait for results. A valid empty result replaces any
previous rows. Do not substitute sample data or another session. Adding a race
report to the control selector must include a read-only presentation and a
parity test. The display editor and administrative reports such as officials'
contact lists are outside Results.

## Results access per event

In the control application's Events editor, give authorized event editors a
MUI switch labelled **Allow anonymous results access**. Show the effect of
each choice before saving. The setting applies to the entire event, including
every session, completed results, report, replay and live update.

- **On (default).** Anyone with the server URL can view this event's results,
  signed in or signed out. New events and existing events without an explicit
  setting use this default.
- **Off.** Only a signed-in user with the `results-viewer` role can view this
  event through Results. A login alone or a different role, including
  `viewer`, is insufficient. Existing control application permissions stay
  unchanged.

Store `allowAnonymousResults` as boolean event metadata. Save changes through
`EventCatalogService` as immutable ledger mutations, persist immediately,
rebuild the catalog on replay and invoke the configured upstream callback.
Preserve explicit `false` through unrelated edits, imports, sync and restart.
If the policy cannot be loaded or validated, withhold that event until the
server can verify access. Only a successfully loaded event with the field
absent receives the legacy default.

Offer **Sign in** from Results even when there are no public events. List only
events the current visitor can view. A direct link to a restricted event
prompts a signed-out visitor to sign in without revealing event details.
After sign-in, refresh the list and resume the requested selection if allowed.
Otherwise explain that the role is required and offer a return to public
events. Keep all selections local to the tab.

## Access enforced by the server

- Let administrators assign a dedicated `results-viewer` role with only
  `results:read` through existing user management. Verify the role from the
  server session. Anonymous visitors receive no account or role. Neither
  access path grants `race:read`, which would admit the general bootstrap
  and domain event stream.
- Serve a Results-only entry point. Permit sign-in, sign-out, session and
  runtime checks, required assets and the Results reads below. Never load the
  control application or provide navigation, shortcuts or deep links into
  other contexts. Keep the runtime restart check enabled.
- Enforce the allowlist on every request and stream, regardless of URL,
  HTTP method, client runtime or submitted role. Deny general bootstrap,
  domain events, ledger and raw catalog access, system and user administration,
  timing, uploads, source operations, display management, shared replay
  commands and all data mutations. Never expose an Electron command bridge.
- Return only permitted event and session summaries, filter choices and
  report fields. Validate event membership of every session and dependent
  selection on the server. Apply the same scope to history, handicap data,
  caches and notifications. Omit private contact details, source credentials,
  local paths, raw ledger entries and unrelated records. Never send the full
  dataset for the browser to hide or filter for access control.
- Check the current event policy before returning a snapshot, serving cached
  data or sending a stream message. For restricted reads return 401 without
  a valid login and 403 without the required role. Include no event data in
  denials. Do not persist report responses in shared caches or offline storage.
- On an access change, re-evaluate open subscriptions immediately, even when
  the result is unchanged. On loss of access, stop delivery, send a generic
  access change signal and close the affected stream. Clear the report and
  replay buffers, discard in-flight responses and refresh the allowed list.
  Apply this on logout, session expiry and role removal too. Never show denied
  data as stale or restore it from browser history. Keep public events usable.
  Reconnect to the permitted catalog even when no event remains selected.
  When an event becomes public, advertise it through the catalog stream.

## Independent selection

1. Load the permitted events and their sessions, including completed sessions.
   Offer event-wide scope where supported. For session reports require a
   session belonging to that event. Show a clear empty state if none exist.
2. Hold the selection, report, filters, sort order and playback position in
   tab-local memory. Send identifiers and options only as read parameters.
   Tabs sharing a login must never share a current event or replay cursor.
3. Changing event clears incompatible sessions and filters. Cancel superseded
   work and clear old rows before showing a new scope. If a selection disappears,
   explain what changed and prompt for a valid choice. Never silently follow
   the operator's active event or session.
4. Use a dedicated selection handler. In `App.tsx`, the control application's
   `selectAnalyticsEventSession` calls `selectTimingEventSession`. A viewer
   must never invoke that path, activate an event, load a timing source, change
   a shared clock, write preferences to the server, append a ledger entry,
   persist race data or trigger an upstream callback.

## Live updates and recovery

Use read-only endpoints under `/api/v1/results/`. The server derives reports
from committed event and timing state for the requested scope, even while the
operator has another session open. Share projection code with the control
application and keep computation off the UI and application command queue.

1. **Discover.** `GET catalog` returns the allowed choices and a catalog version.
   Allow anonymous discovery and catalog subscriptions before event selection.
   Changes confined to inaccessible events must not trigger notifications.
   `GET snapshot` returns the selected report, scope, generation time and
   version in one consistent response. A version consists of a server instance
   ID and an increasing revision for that scope. Include the options in the
   request identity so late responses cannot overwrite newer choices.
2. **Subscribe.** `GET updates` opens a Server-Sent Events stream for the
   allowed catalog and selected scope. Register the listener before comparing
   current versions with the client's snapshot versions. Immediately signal
   any difference, including a change between the initial read and subscribe.
   Send only change type, affected scope and version.
3. **Publish.** After recalculation makes a new snapshot readable, notify every
   affected subscriber. Cover new, corrected and removed crossings, penalties,
   flags, starts, category rules, entrant changes, imports, upstream updates
   and report-specific inputs. Recheck all dependent sessions and event-wide
   reports on event edits. Include changes that affect a report without
   changing podium order. Notify catalog changes independently.
4. **Refresh.** Automatically fetch the latest affected snapshot. Coalesce
   bursts into one in-flight read and one pending target per selection. Ignore
   duplicates and older responses. If another change arrives during a read,
   catch up to the newest revision. Replace the view atomically, retaining
   valid filters, focus and scroll position. Announce the update unobtrusively.
   Never leave an old result labelled live while a refresh is failing.
5. **Recover.** Detect silent disconnects with bounded heartbeats. Mark the
   last valid view stale with its timestamp. Reconnect with capped backoff and
   jitter, bounded attempts and a visible retry action. On reconnect, network
   return, tab resume, a gap or a server restart, revalidate access and fetch
   current versions and snapshots before showing **Live**. A new instance
   supersedes old revision numbers. Discard responses from earlier connections.
   If an authorized refresh fails while the stream stays open, retry with
   the same bounded policy even if no further change arrives.

Keep historical playback clearly labelled. Refresh its underlying data while
preserving the chosen time where possible. Show that newer results are
available and offer **Go live** to jump to the latest state. Playback must
never call the shared replay control endpoint. Derive clock ticks locally from
server time and start data. Do not poll for results or send a request per tick.

Bound request durations, queues and stream buffers. A slow client must resync
without delaying timing or other viewers. Dispose of subscriptions, timers,
workers and pending reads on scope change, logout and disconnect as applicable.

## Desktop, tablet and phone

Use shared responsive React views and accessible MUI controls throughout,
including sign-in, selection, playback, errors and reconnect states. Follow
[the responsive control conventions](06-mobile-admin-controls.md) for
breakpoints, keyboard operation, zoom and 48 px touch targets.

On desktop keep selectors together and use the available width for comparisons.
On phones stack or collapse filters while keeping the selected scope and status
visible. Show position, competitor and key time first, with labelled details
for remaining fields. Confine necessary horizontal scrolling to dense tables
with visible row identifiers. Fit charts, grids and maps to the viewport and
provide touch and keyboard access to values otherwise shown on hover. No
page-wide horizontal scrolling, clipped actions or forced landscape mode.

## Acceptance tests

- Create a default event, load a legacy event and restrict a third through
  the Events editor. Verify the ledger, persistence, upstream callback and
  restored settings after restart. A viewer cannot change the switch via
  the UI or API.
- Verify anonymous and signed-in access to public events. Test the restricted
  event signed out, signed in without the role and signed in as a
  `results-viewer`. Check discovery, direct links, snapshots, replay and live
  streams, including an account that signs in when the public list is empty.
- Disable anonymous access during a live report and a pending refresh. Verify
  the anonymous tab clears the report, a `results-viewer` stays connected
  and other public events remain available. Re-enable access and verify
  anonymous discovery and fresh results without a page reload.
- Compare the control and viewer report inventories automatically. Exercise
  every report with identical fixtures, including empty data and a correction
  that changes an intermediate lap but leaves the winner unchanged.
- Run the three-session example end to end with two tabs sharing a login.
  Verify independent selections, replay and live delivery. Assert no viewer
  action writes race data or configuration, changes the operator's session,
  appends to the ledger or invokes an upstream callback.
- Exercise direct URLs, forged requests, mismatched event and session IDs,
  unauthorized streams, expired access and revocation during a refresh.
  Verify denials, unchanged state and absence of private fields on the wire.
- Inject changes during subscribe and refresh, a late response after switching,
  a burst, a dropped stream, a failed read, a sleeping phone, deletion and a
  restart with lower revisions. Verify recovery to the latest correct result.
  In a healthy local network test, require a visible update within two seconds
  of publication for a single change or the last change in a burst.
- Exercise every view at 360, 768 and 1280 px, including rotation, keyboard,
  touch, zoom and screen-reader announcements. Verify focus survives updates.
- Compare matched runs with no viewers, idle viewers and active viewers.
  Measure timing responsiveness, update latency, CPU, wakeups and mobile power
  use. Include a stalled subscriber and repeated disconnects. Verify bounded
  memory, failure isolation and cleanup back to baseline.
