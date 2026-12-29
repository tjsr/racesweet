# Electron main entry and debugging

## Purpose and scope

The VS Code **Electron Main** launch starts RaceSweet and supports debugging
the main process. Electron packaging continues to use the same valid main
entry. This change concerns startup and build configuration; it adds no
application controls, screens, help text, API, or data migration.

## Existing behavior

`package.json` specifies `.webpack/main` as the CommonJS application entry.
The installed Electron Forge webpack plugin emits
`.webpack/main/index.cjs` and rejects the directory entry. `npm run serve`
starts Forge through `src/app/startElectronForge.ts`; Electron Main invokes
that script and attaches to child processes. The Electron All compound uses
that launch configuration. The main webpack configuration emits source maps,
but Electron Main's output glob currently includes `.js` and not `.cjs`.
Whether this glob prevents breakpoint binding has not been verified.

The main process entry is `src/app/index.ts`. It starts the application server
and window. Forge owns webpack output. The `compile:electron` script builds web
assets and packages through Forge; the native Windows build invokes Forge in a
staged workspace. These paths share the package entry and Forge configuration.

## Assumptions and boundaries

- Acceptance starts with the existing dependencies installed, a supported
  host, and the configured development port available. Missing dependencies,
  an occupied port, and unrelated build failures are failure scenarios, not
  conditions to hide or treat as success.
- The installed Forge plugin's explicit `.cjs` bundle path is the observed
  entry contract for the current dependency version. Retain CommonJS behavior
  and point the shared package entry at the bundle Forge actually generates.
- The application server, window, renderer and preload retain their existing
  startup and error behavior. There are no new data, persistence, UI or help
  requirements. Packaging and runtime retain their existing artifact, data and
  cache side effects.
- Existing user changes to `.npmrc`, `package.json`, and `package-lock.json`
  are preserved. This specification does not authorize dependency upgrades.
- No new timeout, cancellation, or performance target is introduced for the
  existing local Forge operations. The implementation must not suppress their
  existing failures or introduce new blocking remote work.

## Requirements

### EM-1: Development startup

With the stated prerequisites satisfied, both `npm run serve` and the VS Code
Electron Main launch start Forge, resolve the emitted main bundle and reach the
application window without the main-entry validation error. The entry applies
to the shared package configuration rather than only the debug launch.

### EM-2: Main-process debugging

Electron Main attaches to the main process. An enabled breakpoint in executed
`src/app/index.ts` code binds and pauses at the corresponding TypeScript source.
Preserve main-process source maps and the Electron All compound's shared launch
path. The precise debug configuration is implementation discretion.

### EM-3: Packaging compatibility

`npm run compile:electron` continues to package through Forge. On the supported
host, the resulting packaged application resolves its main bundle and opens
its window. The native Windows make path remains compatible with the same entry
and Forge configuration. Verify that integration using targeted evidence
appropriate to the available platform, recording any unexercised platform path.

### EM-4: Preserve behavior and expose failures

Keep the existing configured port, startup error reporting, renderer and preload
behavior, and data handling. Missing dependencies, occupied ports, and
unrelated packaging failures remain visible failures rather than successful
outcomes. Preserve existing user dependency edits.

## Acceptance and evidence

1. With installed dependencies and a free port, run `npm run serve`: Forge
   starts the app, the window opens, and no main-entry validation error occurs.
2. Start Electron Main with a breakpoint on executed main-process TypeScript.
   Verify the breakpoint binds and execution pauses on the source. Continue
   execution and verify the application window opens. Verify Electron All
   retains the same main launch path.
3. Run `npm run compile:electron`, inspect the packaged main entry, and launch
   the packaged application on a supported host. Verify its window opens.
   Collect targeted evidence that the Windows native make path uses the valid
   entry and configuration; record any platform-dependent checks not run.
4. Exercise missing Forge CLI and port-conflict failures and verify their errors
   remain observable. Verify packaging errors are propagated. Check that the
   renderer and preload continue to load and existing data handling is intact.

No live startup, debugging, packaging, or automated acceptance evidence has
been collected for this draft. Check results and environment limitations belong
in the implementation handoff; configuration assertions alone do not prove
the live debugger or packaged application works.

## Touchpoints and test planning

| Requirement | Entry points and reusable paths | Planned evidence |
| --- | --- | --- |
| EM-1 | `package.json`, `src/app/startElectronForge.ts`, `src/app/electronForgeStartup.ts`, `forge.config.ts`, `webpack.main.config.ts` | Update package-entry coverage in `src/app/packageScripts.test.ts`; exercise the normal serve path. |
| EM-2 | `.vscode/launch.json`, `webpack.main.config.ts`, `src/app/index.ts` | Cover source-map and launch configuration as appropriate, building on `src/app/sourceMapConfig.test.ts`; perform the live breakpoint check. |
| EM-3 | `package.json`, `forge.config.ts`, `webpack.main.config.ts`, `scripts/buildNativeWindows.mts` | Check shared entry and packaging configuration; package and launch the app and collect native make evidence. |
| EM-4 | `src/app/electronForgeStartup.ts`, `.vscode/tasks.json`, renderer and preload entry points | Reuse cases in `src/app/electronForgeStartup.test.ts`; cover failure propagation and exercise renderer, preload and preserved data behavior. |

Test names and fixtures are to be selected during test authoring. Each
requirement has no UI control change: the affected paths are build scripts,
Forge and debugger configuration, and main-process startup. Existing window
creation and renderer-loading paths were checked to establish the scope.
