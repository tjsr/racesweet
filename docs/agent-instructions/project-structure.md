# Project structure

Place modules under `src/` according to their ownership.

- `src/` holds shared utilities, constants, or helpers used by at least two
  modules across layers. Keep helpers used by one layer in that layer's folder.
- `src/app/` contains Electron application code, including IPC definitions and
  app-only security objects.
- `src/controller/` updates application state and calls endpoints.
- `src/state/` contains state-management stores.
- `src/views/` contains UI code. Place context-specific controls in
  `src/views/<context>/` and top-level context panes in `src/views/context/`.
- `src/model/` contains data models and object definitions.
