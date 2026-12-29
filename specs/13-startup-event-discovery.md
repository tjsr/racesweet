# Startup event discovery and import

## Purpose and acceptance criteria

At startup, RaceSweet polls each distinct event list once and updates every
consumer of the sources that use it. The operator reviews one list of events
missing from RaceSweet and chooses which to import. RaceSweet creates and
loads one event at a time, continues after failures and reports the outcome
of every selection in one final dialog.

## Startup polling and updates

- After the system configuration and event catalog have loaded, run one
  discovery pass per application startup. Include every enabled source that
  provides an event list, even if it has no selected event. This applies
  to Apical Excel, legacy Apical data files, Apical Recent Laps and other
  providers with event lists. Skip sources without this capability.
- Group sources by the effective event-list URL before starting requests.
  Keep parameters that determine the list, such as Apical's `companyId`.
  Ignore generated cache busters such as Apical's `_` timestamp. Source names,
  selected events and load methods do not distinguish lists. Keep different
  access scopes isolated if the same URL serves different accounts.
- Issue one list request per group using the configured authentication and
  timeout. Share the pending request and its result across the group, including
  consumers that subscribe during startup. Opening a panel or rendering it
  again must not start another discovery pass.
- Persist the returned list through `SystemConfigService` for all and only the
  sources in that group. A successful empty response clears the group's list.
  Preserve source settings and assignments. In particular, refreshing one
  Apical company must not replace another company's list, even after restart.
- After applying the result, invoke the update callback for each affected
  source and deliver an update message to all its subscribers. Include the
  source ID, refresh status and current list so selectors, displays and other
  consumers can refresh without another request. Notify even when the list
  is unchanged.
- If a list fails, retain its last good data, notify affected consumers of
  the failure and show the operator the source and cause. Continue with other
  lists. Exclude stale results from this pass's import candidates.

## Review missing events

Once all list requests have succeeded or failed, compare the combined results
with the entire persisted RaceSweet catalog, including inactive events. Use
the provider's stable external event identity and existing catalog mappings.
For Apical, recognize the same Apical event ID across Excel and Recent Laps.
Different providers can reuse an ID. Names can change or coincide.

Show one MUI dialog only if there are missing events. Show each missing event
once, with its name, external ID, source and date or organiser when available.
If several sources can load an event, preselect the first compatible source
in configuration order and let the operator choose another. Never queue the
event twice.

Check every event by default. Allow individual deselection and disable
**Import selected** when nothing is checked. **Cancel** or dismissal leaves
the catalog unchanged. Only confirmation starts event creation and data
loading. Unchecked events remain eligible on a future startup.

## Import selected events

Process the confirmed selection in display order. Prevent repeat submission.
Finish each event's work, including persistence or failure handling, before
starting the next. Never prefetch another event's data while an import is
running.

1. Recheck the external identity before creation. If the event now exists,
   report it as skipped and leave its data intact.
2. Create the RaceSweet event with its source identity and metadata. Bind the
   chosen source to this event without retargeting an existing assignment.
   Persist source configuration through `SystemConfigService`.
3. Load this external event's data into the newly created event and its own
   sessions using the provider's import path. Link categories, participants
   and parent entrants before validating dependent records. Never use the
   currently displayed event as an implicit destination.
4. Use `EventCatalogService` for event and race data changes. Persist immutable
   ledger entries, rebuild the affected state and invoke configured upstream
   callbacks. Record success and row counts only after the load completes.
5. On any failure, record the event, failed step and underlying error, then
   continue to the next selection. If creation succeeded but loading failed,
   identify the incomplete event so a retry can target it without creating a
   duplicate. Never report a failed load as a successful empty import.

## Completion dialog

After the last selection finishes, show one MUI confirmation dialog, even if
every import failed. Show totals for selected, imported, failed and skipped
events. Identify each event by name and external ID.

- For each success, show row counts by data type and totals across successful
  events. Reuse the reload summary categories where applicable, including
  sessions, categories, participants, teams, crossings and flags. Distinguish
  created and updated rows. Show zero for a valid empty load.
- For each failure, show the source, failed step, error message and available
  cause details, such as an HTTP status or invalid row. Indicate any data
  already saved. Exclude credentials and cookies from error details.
- Explain each skip. Keep discovery errors separate from event import totals.

## Test plan

- With two Apical sources sharing a company, a different company and a
  non-Apical provider, verify one request per distinct list, correct persisted
  lists after restart and one update per affected source for every subscriber.
  Cover varying timestamps, separate access scopes, disabled sources,
  unchanged and empty responses, and one timeout alongside a successful list.
- Verify that a renamed existing event is omitted, two distinct events with
  the same name remain selectable, and duplicate listings yield one checked
  row. Cover no candidates, dismissal, deselecting all, partial selection and
  repeat confirmation. Assert the resulting service calls and persisted data.
- Select A, B and C. Hold A's load open and verify B has not started. Fail B
  after creation and verify C loads successfully. Assert at most one active
  load, one final dialog after C, two successes, accurate per-event and
  combined counts, and B's actual error. Also cover all failures and a retry.
- Exercise the production import sequence with an unrelated event active.
  Verify all scaffold links before dependent records are applied, then reload
  from the ledger and check event and session ownership, source assignments
  and upstream callbacks. The unrelated event must remain unchanged.
