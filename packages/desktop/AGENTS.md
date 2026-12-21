# Desktop package contract

`packages/desktop` is the Electron host: one game window serving `packages/app/dist` and converted
content over the `app://` protocol. The root [`AGENTS.md`](../../AGENTS.md) applies.

## Boundaries

- **Window and preload bridge:** The web app stays shell-agnostic and never imports desktop code.
  Packaged profiles open fullscreen on first launch and restore closed mode, bounds and display
  (`src/window/state.ts`); development starts windowed (preserving bounds) unless
  `ON_DESKTOP_RESTORE_WINDOW=1`. Preload exposes only `window.desktop.{fullscreen, cursorConfine,
  originalGame, maps, faults, editorAgent}`, feature-detected by the app. `maps` never exposes
  filesystem paths to the page; page workers write maps over a forwarded `MessagePort`
  (`src/maps/port.ts`). Validate every IPC argument and sender, and keep sandbox and context
  isolation enabled. Saves stay in the page's IndexedDB. External web and mail links open in the OS
  browser or mail client, never a second Electron window.
- **Cursor confinement (`src/cursor/`):** Keeps the OS cursor inside the focused window per page
  mode (`never`, fullscreen only, `always`): Windows clips, macOS repositions escaped cursors, Linux
  exposes no bridge; frame drags release until button-up. Native calls use `koffi` (the shell's sole
  runtime dependency, left external by `scripts/bundle.mjs` and staged per target platform into
  `resources/koffi/` by `scripts/stage-native.mjs` from the tarball pinned in `package-lock.json`).
  Packaged builds enable confinement; dev and scripted runs require `ON_DESKTOP_CURSOR_CONFINE=1` so
  test windows do not grab the host cursor.
- **Editor agent MCP server (`src/editor-agent/`):** Local bridge letting AI clients call
  `@open-northland/editor-agent` tools on the map open in the editor:
  - Runs only while the AI switch is on and a map is open in the editor (`lifetime.ts`; menu, first
    screen, match, navigation, crash or quit stop it, with a brief detach grace so map switches keep
    it alive). Switch and last port persist in `editor-agent.json` (`{ version, enabled, port }`,
    exact version or reset off). Toggling starts/stops the server before writing (failed writes log
    without desyncing live state); stopping replies to in-flight and queued calls without forwarding
    queued calls to the page.
  - Binds `127.0.0.1` only at the remembered port (`DEFAULT_AGENT_PORT` `52847` first) or the first
    free of the next 10, reporting port changes or `failed` (leaving the switch on).
    `ON_EDITOR_AGENT=1` enables on launch and `ON_EDITOR_AGENT_PORT` sets the initial port (`0` = OS
    pick for tests); neither writes `editor-agent.json`.
  - `/mcp` accepts plain-JSON `POST` only (no streaming or sessions; protocol revisions in `rpc.ts`).
    Blocks browser requests: any `Origin`, `Sec-Fetch-Site` other than `none`, or `Host` other than
    `127.0.0.1:<port>` / `localhost:<port>` answers `403`; wrong content type `415`; body > 1 MiB
    `413`; other methods `405`; never emits CORS headers. Caps concurrent sockets at
    `MAX_CONNECTIONS` and request receipt at `REQUEST_TIMEOUT_MS` (response time unbounded). Never
    logs call arguments, answers or headers. Residual local risks: while enabled, any local process
    can call tools, and a process pre-binding the port before launch receives client traffic.
  - `initialize`, `tools/list` and `server/discover` read build-time `editor-agent-listing.json`
    (emitted beside `main.cjs` by `scripts/bundle.mjs` so main never bundles editor or sim). Tool
    calls cross `bridge.ts` one at a time over `editor-agent:*` IPC; unserved, navigated or crashed
    pages and calls unanswered after two minutes return tool error text.
  - Claude Desktop (`src/editor-agent/claude-desktop/`, `editor-agent:save-claude-bundle`): main
    zips an `.mcpb` bundle on save from `dist/editor-agent-proxy.cjs`, `editor-agent-listing.json`,
    `icon-512.png` and a manifest carrying `app.getVersion()`. The Node stdio proxy
    (`src/editor-agent-proxy.ts`) re-reads `editor-agent.json` from `shellProfileRoot` (or
    `ON_EDITOR_AGENT_PROFILE`; ignores `ON_EDITOR_AGENT_PORT`) on every message so port moves and
    relaunches need no reinstall. While offline or switched off it serves the bundled listing and
    instructs the player to open a map and enable AI; on `editor-agent.json` version mismatch it asks
    to re-save the extension; HTTP refusals, `POST_TIMEOUT_MS` timeouts and transport errors answer
    each request with JSON-RPC errors. `stdout` carries JSON-RPC only; `stderr` logs reachability
    without message payloads.
- **Protocol and installed maps (`src/protocol/`, `src/maps/`):** `app://` serves the app and
  generated content read-only; logical `/maps/` URLs come from snapshot IPC bytes.
  `src/maps/combined.ts` routes `source: 'editor'` writes to `Maps/` and downloaded/converted maps to
  `installed-maps/` (`src/maps/store.ts`, numeric file slots in immutable generations, no aggregate
  budget; app owns record schema):
  - At startup before reads, legacy `maps/` holding `installed.json` renames to `installed-maps/`
    when absent (`src/maps/store-move.ts`); if unmoved, `Maps/` scans skip `installed.json` and
    `files`.
  - Validate IPC shapes, paths, revisions and sizes; native picks enforce shared import limits before
    reading and reject symlinks.
  - Publish packs via one atomic manifest rename after flushing files and folders. Failed writes keep
    the prior manifest and clean staged files; full disk answers `full` and stale revision `changed`
    rather than throwing IPC errors.
  - Reads and commits share one queue (cleanup finishes before advancing). Indeterminate file
    existence fails rather than assuming absence.
  - From an older manifest (`src/maps/manifest.ts`), read only non-reproducible data and leave
    unreadable entries/generations untouched until this build's first commit (publishing an initial
    manifest before staging when none exists).
- **Author's maps folder (`src/maps/folders/`, `src/maps/versions.ts`):** Keeps player-authored maps
  in profile `Maps/`, one loose-file folder per map named after its title. The shell never deletes
  user files, renames folders it did not name, or writes into unreadable folders:

  ```
  Maps/
    Wielka Kolonizacja/             working copy: <mapId>.meta.json, .terrain.json, ... loose
      Versions/  Wielka Kolonizacja 4.0.zip
        Auto/    <local time> <reason>.zip
    Mapa od kolegi.zip              dropped zip, played in place
  ```

  - Disk is the source of truth. Scans `Maps/*.zip` and `Maps/*/` on first call, on `maps:scan`, and
    when size/mtime changes before read/write (skipping `Versions/`, dotfiles and OS files; no FS
    watcher; finishes valid journals first). `maps-folder.json` (versioned) caches records, stats and
    digests and can be deleted safely.
  - Folders validate via `readMapDocuments` (ignoring subfolders except `Versions`). Zips read
    within native-pick limits and serve read-only (writes return `changed`). `maps:unpack` writes a
    title-named folder via journal and moves the zip into `Versions/` (cleaning partial writes and
    keeping the zip on failure); editing unpacks first, „Zagraj” plays in place.
  - Keeps a map's id only when `isEditorMapId` and not a converted original (others list as
    `foreignId`; „Wczytaj z pliku” imports a copy). Duplicate ids elect one playable copy (folder >
    zip, prior cached holder, higher `identity.revision`, code-unit name order); others list as
    `sameMap` with `compareMapCopies` verdict.
  - Unusable entries (and a symlinked or unreadable `Maps/` root) list untouched by name with their
    reason (`folders/problems.ts`).
  - A record retains the page's revision while folder files match that write (including after folder
    renames); otherwise revision derives from file digests so external edits return `changed`.
  - Saves stage changed files and journal under hidden names, flush files and folder, rename the
    journal to `.saving.json`, rename map files (`.meta.json` first), delete obsolete
    `<mapId><suffix>` regular files (never recursively), and remove the journal. Reads finish a
    single-map journal or clean unjournaled staging; foreign journals list untouched as `journal`.
  - Folder names sanitize the title (<= 60 UTF-16 units, case/Unicode-folded ` (2)` suffix, shortened
    so the longest file/version path fits Windows' 259-character limit; overly deep roots refuse).
    Created exclusively; shell-named folders adopt new titles on editor close (ignoring case-only
    edits; user-renamed folders keep their name; refused renames retry next close). A removal from
    the list tries `shell.trashItem`; in a Flatpak (`/.flatpak-info` or `FLATPAK_ID`) or on refusal
    it answers `notTrashed` and leaves the folder, so the page keeps the map in its own bin
    (`editor.binnedAt` in the record). A map emptied from that bin and a removed version go to the
    system trash, or to the profile's `trash/` folder where the system refuses it or the app runs in
    a Flatpak (`src/maps/trash.ts`); `changed` if the map's place no longer holds it.
  - `src/maps/versions.ts` stores `<title> <label>.zip` in `Versions/` and `<local time> <reason>.zip`
    in `Versions/Auto/` on the maps-folder queue (folder-backed maps only, ` (2)` on collision, never
    overwriting, removed via system trash or profile `trash/`, ignored when serving maps).
- **Profile writes, faults, ownership and paths:**
  - The shell writes only window state, `original-game.json`, `editor-agent.json`, `installed-maps/`,
    `Maps/` + `maps-folder.json`, `faults/` and `trash/` inside its profile, plus user-chosen
    save-dialog targets outside it (exported map zip, `.mcpb`).
  - `src/faults/` writes renderer crashes/hangs, GPU deaths and main errors as home-redacted JSON
    files in `faults/` (newest 20 kept until cleared). One crash reloads the start page; a second
    within a minute prompts restart or quit.
  - Packaged builds (or `ON_ORIGINAL_GAME_CHECK=1`) require an original install via
    `src/original-game/`: pre-window detection (or `ON_ORIGINAL_GAME_DIR`) writes
    `original-game.json`, otherwise the app shows its gate screen bound to the native folder dialog.
    `src/original-game/` stays Electron-free (`window/create.ts` wires IPC/dialogs).
  - `src/paths.ts` is the sole owner of filesystem locations (`resources/{app,content}` packaged vs
    checkout `packages/app/dist` and `content/` with `ON_CONTENT_DIR`, profile folders, and external
    `shellProfileRoot` = `appData` + `PROFILE_NAME`).
  - Keep `main.ts` and `window/create.ts` thin; unit-testable routing, containment and path logic
    stays free of `electron` imports (only `main.ts`, `preload.ts`, `application-menu.ts`,
    `protocol/scheme.ts`, `window/create.ts` and `faults/watch.ts` import `electron`).

## Layout

- `src/` root: bundle entries (`main.ts`, `preload.ts`, `editor-agent-proxy.ts`), `paths.ts`,
  `gpu-info.ts`, `application-menu.ts`.
- `src/maps/` and `src/maps/folders/`: map IPC, `installed-maps/` store and manifest, combined page
  store, worker `MessagePort`, disk exports, native picks, `Maps/` scanner/cache/journaled store, and
  map versions.
- `src/protocol/`: `app://` scheme, routing and static responses.
- `src/window/`, `src/cursor/`, `src/original-game/`, `src/faults/`: window lifecycle/state, cursor
  confinement, original-game verification, and crash recording.
- `src/editor-agent/` and `claude-desktop/`: local MCP server, HTTP guard, build-time listing, page
  IPC bridge, stdio proxy and `.mcpb` builder.

Unit tests mirror `src/` under `test/`; `test-e2e/` drives the built shell.

## Build and verification

- `resources/icon*` and `resources/portable-splash.bmp` are generated by `npm run brand`
  (`tools/brand`), never edited by hand (prebuilt small sizes preserve transparency; the static
  English splash renders before preferences load, and `electron-builder-portable.yml` runs in a
  second pass so the portable exe inherits the packaged icon).
- `scripts/bundle.mjs` emits `main.cjs`, `preload.cjs`, `editor-agent-listing.json` and standalone
  `editor-agent-proxy.cjs` (Node 18 target) into `dist/`; `.mcpb` is assembled only on user save.
- Commands live in [`docs/DEVELOPMENT.md`](../../docs/DEVELOPMENT.md). Unit-test routing and path
  rules without Electron; run `npm run test:desktop` for `app://` boot and save/load persistence
  ([`docs/TESTING.md`](../../docs/TESTING.md#desktop-boot-and-persistence)), plus OS-level packaging
  checks (menu boot, map start, save across relaunch, `resources/content/ir.json` present).
