# User interface

All new interactive UI controls must use Material UI (MUI) components. Do not
add raw HTML inputs, buttons, selects, checkboxes, or textareas for new controls
unless an accessible MUI equivalent is impossible; document that exception in
the relevant ADR.

For every new or modified control, add or update its tooltip and contextual
help text for the control and its associated label. Prefer the existing shared
styles and MUI components. Verify affected panels, placement, order, and any
style exception using the [specification workflow].

[specification workflow]: ../specification-workflow.md#ui-scope-placement-and-help

Break JSX and React elements into components at a reasonable level. JSX should
not contain elements that span dozens or hundreds of lines. Event handlers
longer than four lines must be defined externally rather than inline.
