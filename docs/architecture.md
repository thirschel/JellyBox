# Architecture and contributor reference

- `src/navigation.tsx`: App-owned navigation intent and workspace publication/cancellation hooks.
- `src/tools`: pure transformations, cryptographic wrappers, tool catalog, settings, and focused tests.
- `src/recipes`: explicit operation allowlist, sequential local worker, recipe workspace, and versioned browser-local tool definitions. Recipe execution calls the underlying transforms, not the standalone tools' presentation layer.
- `src/files`: file validation/inspection/checksum core, typed dedicated-worker messages, catalog, and bounded worker lifecycle.
- `src/archives`: bounded ZIP metadata/creation/selective extraction, strict paths/CRC/streaming, worker protocol, catalog, and workspaces.
- `src/csv`: strict UTF-8 CSV/TSV core, bounded transforms/exports, worker protocol/adapter, catalog, and table workspace.
- `src/text-lab`: bounded ECMAScript regex JSON and unified line patches, dedicated-worker protocol/adapter, catalog, and text inputs.
- `src/workers`: shared short-lived worker lifecycle with absolute deadlines, cancellation, and stale-response protection.
- `src/images`: predecode format / resource probes, bounded image pipeline, image protocol / worker, and catalog.
- `src/native-pdf`: consent-gated native PDF intake, page plans, same-origin client lifecycle, and workspaces.
- `src/saved-files`: opt-in IndexedDB original-file storage, bounded retention, consent epochs, and shared storage status.
- `src/components`: shared Home/category directories, tool controls, text and file workspaces, result handling, and local copy/download actions.
- `src/styles`: theme/type/motion tokens, shared primitives, shell, Home, workspace, and feature styles.
- `src/App.tsx`: Home, category, Settings, and hash-fragment tool routing, suite navigation, responsive shell, favorites, theme, and native cleanup notices.
- `shared`: DOM-free native PDF and MCP settings contracts shared by client and server.
- `mcp`: shared tool allowlist, schemas, and stdio and Streamable HTTP entries.
- `server`: same-origin static/API boundary, bounded PDF job lifecycle, qpdf adapter, and the in-memory MCP switch.
- `runtime`, `Dockerfile`, and the Compose files: native notices, startup/health checks, a pinned runtime, and separate localhost and LAN deployments. The LAN stack moves PDF processing to a network-disabled worker.
- `nginx.conf`: retained static-only parity reference, unused by the runtime.

Run `npm test` for transformations, edge cases, and workspace/privacy regressions. `npm run build` performs strict frontend/server TypeScript checking and produces `dist` plus `build`.

## Text execution

`src/useAutomaticRun.ts` schedules text runs after a 300 ms debounce and cancels pending timers/publications on edits, explicit execution, Clear, composition, or navigation. Both text workspaces use the navigation publication guard before starting automatic work. They invalidate existing work synchronously when inputs change; asynchronous transforms also check their original revision before publishing. Automatic validation errors stay inline without moving keyboard focus.

`Preferences.explicitRunButton` defaults to false and migrates older preference records without losing theme or favorites. Turning it on restores manual text execution. Ctrl / Cmd + Enter can run either mode immediately. Text inputs totaling more than 50,000 UTF-16 code units and generation batches estimated above that size remain manual. Regex and diff retain worker cancellation/deadlines; file, image, CSV, archive, native PDF, and recipe workspaces retain explicit execution.

## Worker lifecycle

Use `src/workers/useLocalWorker.ts` for short-lived dedicated workers with a **30-second absolute deadline**, cancellation, and stale-response protection. Processing stays in the worker.

Define a stable module-level `LocalWorkerAdapter<Operation, Result, Stage>` with `createWorker()`, throwing `validateRequest(operation)`, and an `isResponse(unknown)` type guard. Requests add an `id` to an operation with a `tool` identifier; replies carry that `id` and `tool` plus a stage, result, or visible error. The hook returns `{ state, run, cancel, reset }` and exports `LocalWorkerRequest`, `LocalWorkerResponse`, `LocalProcessingState`, and `LOCAL_TASK_TIMEOUT_MS`. Progress and rerenders do not restart the deadline.

`useFileWorker`, `FileProcessingState`, and `FILE_TASK_TIMEOUT_MS` remain compatibility APIs. `FileIntake` accepts optional picker-only `accept` and explanatory `typeHint` props; callers must validate file bytes and types.

## Workspace navigation lifecycle

App mounts one `WorkspaceNavigationProvider` and handles route/focus updates through its `onNavigate` callback. Workspaces and result owners call `useWorkspaceNavigation(onLeave?)`, which returns stable `isCurrent()` and `publishWhenCurrent(publish)` functions. The provider handles native document capture, hash/history transitions and page lifecycle events; consumers do not install document navigation listeners.

Capture closes `isCurrent()` before React can flush queued effects. The provider waits until click dispatch finishes before confirming the intent, because a later handler can still call `preventDefault()`. Modified/non-primary clicks, same-tool and skip links, downloads, external origins and non-self targets preserve the current workspace. Confirmed navigation invokes `onLeave` without awaiting it; callbacks must invalidate/abort synchronously, remain idempotent, and initiate any asynchronous cleanup separately. Unmount also invokes cleanup. Restoring a page from the back/forward cache permits new work after cancelling the old work.

Mark app navigation anchors with `data-workspace-navigation`, including the brand, Home rail, top-bar Home link, tool links, Home cards, and not-found recovery links. The provider also recognizes `.tool-link` and `.brand` anchors. Empty fragments and `#home` identify the same Home route. ZIP, image, native PDF, and other workspaces use the shared hook rather than matching shell classes or installing their own navigation listeners.

Category pages use stable `#category/<slug>` fragments from `CATEGORY_ROUTES` in the tool catalog. Category names navigate; adjacent disclosure buttons only expand or collapse tool lists. Home's category links and each workspace's suite badge also open the category page. `HomeScreen` shares cards, sorting, search, and favorites across Home and category pages; category directories and fixed featured selections are scoped to their category. Smart paste remains on Home.

Use `publishWhenCurrent(() => { /* check the original input/render revision, then publish */ })` for queued effects and async completions. It runs immediately for a current owner or waits for an undecided click. A cancelled click resumes the queued publication; confirmed leave/unmount discards it. It returns a cancellation function suitable as an effect cleanup. Keep per-input/render revision checks inside the callback: a cancelled navigation must not revive results for inputs that changed in the meantime. Standalone workspace/result tests should wrap `WorkspaceNavigationProvider`.

[Source development](development.md) · [Design system](design-system.md) · [Documentation](README.md)
