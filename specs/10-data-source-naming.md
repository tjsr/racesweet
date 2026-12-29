# Data source naming

## Purpose and acceptance criteria

New data sources start with an empty editable name. An unnamed Apical source
with a selected event is identified everywhere by its source type and the
Apical event name, without an appended event ID. A user-entered name takes
precedence and remains unchanged when Apical data is selected or loaded.

## Requirements

- Create every type of data source with an empty name. Treat a name containing
  only whitespace as unset when resolving its display label.
- For an unnamed Apical Recent Laps source with a selected event, display
  `[Apical/Laps] Apical event name`. For an unnamed Apical Excel source, display
  `[Apical/Excel] Apical event name`. Replace `Apical event name` with the
  selected event's name and do not append its ID. Apply the Excel label to the
  legacy `api-apical-data-file` type as well.
- Resolve the event name from the selected Apical event's metadata. Update the
  label when the selection or that metadata changes, including after a reload.
  Do not substitute an unrelated RaceSweet event or an event ID for the name.
- If the selected event or its name is unavailable, show `[Apical/Laps]` or
  `[Apical/Excel]` as appropriate. Use a meaningful type label for an unnamed
  non-Apical source.
- Keep generated labels separate from the editable, persisted source name.
  Selecting, cloning, refreshing or loading an Apical event must not write a
  generated label into the name field or overwrite an explicit name. Existing
  nonempty names, including previously generated names, remain explicit.
- Persist source configuration through `SystemConfigService`. Source labels
  must remain usable by consumers that require a nonempty race-record source
  name, without bypassing the existing service and persistence boundaries.

## Implementation touch-points

Audit and update all source-name consumers, including:

- Source creation defaults, Apical event cloning, configuration persistence
  and reload, event-list refresh, and fetch-time renaming.
- Apical event selection and persisted event metadata, including legacy source
  types and sources whose selected event is no longer in the available list.
- Source lists and details, event and session assignment controls, status and
  error messages, and source names associated with race records and displays.
- Shared label resolution and all downstream consumers requiring nonempty
  source names. The name editor continues to expose the editable name, not the
  generated label.

## Test plan

- Unit-test empty creation defaults for all source types and label resolution
  for both Apical variants and the legacy Excel type. Cover custom names,
  whitespace-only names, missing selections or metadata, event changes, and
  non-Apical fallbacks.
- Test configuration persistence and reload, cloning, event-list refresh, and
  data fetches. Verify explicit names survive and generated labels reflect the
  current selected event without being persisted as editable names.
- Add UI and integration tests for creation, name editing, event selection,
  event and session assignments, and representative race-record displays.
  Verify consistent labels, no appended event IDs, and the corresponding
  service and persistence effects of UI actions.
- Verify consumers that require a nonempty race-record source name still work
  with unnamed sources, and test relevant loading and error paths.
