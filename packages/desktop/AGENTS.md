# Desktop package contract

`packages/desktop` is the Electron host: one game window that serves `packages/app/dist` and the
converted content over the `app://` protocol. The root [`AGENTS.md`](../../AGENTS.md) applies.

## Boundaries

- The web app stays shell-agnostic and never imports desktop code. The shell owns its window: it
  opens fullscreen on a packaged profile's first launch and reopens in the mode, bounds and display it
  closed with (`src/window/state.ts`). Development always starts in a normal window, preserving bounds;
  `ON_DESKTOP_RESTORE_WINDOW=1` opts into the packaged startup behavior for explicit window-mode checks.
  Its preload exposes only `window.desktop.fullscreen` (read, set, subscribe),
  `window.desktop.cursorConfine` (set the mode; present only where the shell holds the cursor),
  `window.desktop.originalGame` (status, pick a folder), `window.desktop.maps` (local picks, records,
  snapshots, commits, a map's file, the folders kept unread, a map's versions, showing, scanning and
  unpacking in the maps folder, an author's map closed; never a path to the page) and
  `window.desktop.faults` (pending faults, clear by id, build versions and machine facts, how the
  previous run ended) and `window.desktop.editorAgent` (serve the agent's tool calls, the server's
  status, switch it on or off, say whether a map is open in the editor, subscribe to its status, save
  the Claude Desktop extension and show the saved file in the file manager, its path kept in the
  shell), which the app feature-detects. A page's worker writes maps over the
  `MessagePort` the preload forwards (`src/maps/port.ts`). Keep that bridge narrow, validate every
  IPC argument and sender, and keep sandbox and context isolation on.
  Saves live in the page's IndexedDB like in a browser. A page or mail link the game opens goes to
  the system browser or mail client, never a second window.
- `src/cursor/` keeps the system cursor inside the focused game window in the mode the page sets
  (never, fullscreen only, always). Windows clips the cursor; macOS has no clip, so a cursor found
  outside is put back; Linux has neither and gets no bridge. A frame drag frees the cursor until the
  button lifts. The native calls go through `koffi`, the shell's one runtime dependency, which
  `scripts/bundle.mjs` leaves external. npm installs only the build host's binary, so
  `scripts/stage-native.mjs` stages the packaged platform's as `resources/koffi/`, fetching another
  platform's from the tarball `package-lock.json` pins. A
  packaged build holds the cursor; development and scripted runs do so only with
  `ON_DESKTOP_CURSOR_CONFINE=1`, so a test window never takes the cursor of whoever shares the machine.
- `src/editor-agent/` is a local MCP server through which an AI agent calls the editor's tools
  (`@open-northland/editor-agent`) on the map open in the page. It runs only while the editor's AI switch
  is on and the page has a map open in the editor (`lifetime.ts`): the menu, the editor's first screen,
  a match, another document, a renderer crash and the quit stop it, and the next map the editor opens
  starts it again while the switch stays on. The page tells the shell when its first agent host attaches
  and, a moment after its last one detaches, that the editor closed, so a map switch keeps the server.
  The switch and the port it last bound live in the profile's `editor-agent.json`
  (`{ version, enabled, port }`, exact version or it starts over off), so a relaunch keeps the switch
  and starts nothing before a map opens. The switch starts or stops the server before the choice is written; a write that fails is
  logged and leaves the choice unremembered, never the server and its status apart. Stopping it, by the switch or on quit, answers the calls under way and waiting with a text
  saying so and sends no waiting call to the page.
  - It listens on `127.0.0.1` alone, at the remembered port (first `DEFAULT_AGENT_PORT`, 52847) or the
    first free of the ten after it, and remembers the port it bound; a start on another port reports
    the port it tried first, so the page says the address changed. A start that fails reports why to
    the page (`failed`) and keeps the switch on.
  - `ON_EDITOR_AGENT=1` turns the switch on at launch (it still serves only while a map is open in the
    editor, and the player can switch it off) and `ON_EDITOR_AGENT_PORT` names the first port, `0` the
    system's pick (tests). Neither is written to `editor-agent.json`: only the player's own switching
    is, so on a profile where the player never switched it on the stdio proxy reads the switch as off.
  - It answers POST on `/mcp` with plain JSON, no stream and no session, in the protocol revisions
    `rpc.ts` names. A browser page never reaches it: any `Origin`, a `Sec-Fetch-Site` other than `none`
    (which Fetch Metadata gives no page's request) and any `Host` but `127.0.0.1:<port>` or
    `localhost:<port>` answer 403, another content type 415, a body over 1 MiB 413, another method 405,
    and no answer carries a CORS header. It holds at most `MAX_CONNECTIONS` connections and cuts a
    request not received within `REQUEST_TIMEOUT_MS`; answering is not bounded by it.
  - Residual risks: while the switch is on, any local process can call the tools, as any client of the
    player's can. A process that holds the port before the game starts receives the calls the player's
    clients send there.
  - It never logs a call's arguments, its answer or the request headers.
  - `tools/list`, `initialize` and `server/discover` come from `editor-agent-listing.json`, which
    `scripts/bundle.mjs` evaluates beside `main.cjs` at build time, so the main bundle never holds the
    editor or the sim. Every tool call crosses to the page (`bridge.ts`), one at a time: `editor-agent:call`
    carries `{ id, name, args }`, the page answers `{ id, reply: { text, isError } }` on
    `editor-agent:reply` after it announced itself on `editor-agent:serve`; `editor-agent:status` gives
    `{ enabled, port, defaultPort, failed? }`, `editor-agent:set-enabled` takes a boolean and answers
    the new status, `editor-agent:editor-open` takes a boolean saying whether a map is open in the editor,
    `editor-agent:changed` sends each new status to the page. A page that has not served yet, loads another document or crashes, and a call
    unanswered for two minutes, answer the agent an error text instead.
  - Claude Desktop runs local servers over stdio only, so `editor-agent:save-claude-bundle` saves an
    MCP Bundle (`.mcpb`, `src/editor-agent/claude-desktop/`) to the path the player picks in a save
    dialog, answering `{ kind: 'saved', name }`, `cancelled` or `failed`. Main zips it at save time from
    `editor-agent-proxy.cjs` and the listing in `dist/`, the web app's `icon-512.png` and a manifest
    carrying `app.getVersion()`, which a release sets only at packaging. Claude Desktop runs the proxy
    (`src/editor-agent-proxy.ts`) with the Node.js it ships; the proxy relays each stdio line to the
    server and, for every message, reads the port from `editor-agent.json` in the profile
    `shellProfileRoot` names (or `ON_EDITOR_AGENT_PROFILE`), so a moved port or a later launch needs no
    reinstall. A port named by `ON_EDITOR_AGENT_PORT` is not remembered, so the proxy never finds it.
    While nothing answers, or the switch is off, it answers from the listing beside it and every tool
    call with a text asking the player to start the game, open a map in the map editor and switch the
    connection on; while `editor-agent.json` is of another version (the game was updated since the
    extension was saved), with a text asking the player to save the extension again. A server answer
    that is no JSON-RPC (an HTTP refusal), no answer within `POST_TIMEOUT_MS` (calls wait in the shell
    behind each other, so the shell may answer later) and a message it cannot send answer each request
    in the message with a JSON-RPC error saying which. Its stdout
    carries protocol messages only; stderr says whether the game answers, never a message's content.
- Serve the app and generated content through `app://` as read-only static files. Installed maps use
  the snapshot IPC: the app's map-source store serves their logical `/maps/` URLs from those bytes.
- The shell owns installed records and immutable file generations in the profile's `installed-maps/`
  (`src/maps/store.ts`) for downloaded and converted maps; the app owns the record schema. There is no
  aggregate storage budget. `src/maps/combined.ts` is the one store the page sees: a write of an
  author's map (`source: 'editor'`) goes to the maps folder, any other to `installed-maps/`.
  - At start, before any store reads, an older build's `maps/` holding a regular `installed.json`
    is renamed to `installed-maps/` while that is absent (`src/maps/store-move.ts`). One that cannot
    move stays as it is, and the maps-folder scan passes over its `installed.json` and `files`.
  - The shell validates IPC shapes, paths, revisions and per-request sizes. Native picks enforce the
    shared import limits before reading and refuse symlinks.
  - One atomic manifest replacement publishes a pack, after its files and folders are flushed. Tests
    cannot see a missing flush: review keeps them.
  - A failed write keeps the previous manifest and removes what it staged. A full disk answers `full`,
    a stale revision `changed`, never an error: an IPC rejection keeps only its message.
  - Reads and commits share one queue; cleanup ends before the queue moves on.
  - A read that cannot tell whether a file is there fails instead of taking it for gone.
  - Of an older manifest (`src/maps/manifest.ts`) the store reads only what no download or rebuild
    brings back; anything it cannot read is kept unread, never cleaned.
  - An older manifest's generations stay until this build's first commit; without a manifest every
    generation is kept unread, so a first commit publishes a manifest before it stages anything.
  - Original input paths are metadata; retained bytes use numeric file slots in immutable generations.
- `src/maps/folders/` keeps the author's maps in the profile's `Maps/`, one folder per map named after
  its title in the map's own language, its files loose and named as in the map's zip. These are the
  player's own files: the shell never deletes one, renames no folder it did not name and writes into none
  it cannot read. The tree:

  ```
  Maps/
    Wielka Kolonizacja/             working copy: <mapId>.meta.json, .terrain.json, ... loose
      Versions/  Wielka Kolonizacja 4.0.zip
        Auto/    <local time> <reason>.zip
    Mapa od kolegi.zip              dropped zip, played in place
  ```

  - The disk is the truth. The store scans `Maps/*.zip` and `Maps/*/` at its first call, whenever the
    page lists maps (`maps:scan`, from the game's lists and „Moje mapy”), and when a map's files no
    longer match their sizes and times before a read or a write. It never enters `Versions/`, skips
    dot files and system files, and has no watcher. A folder's journal is finished first. An entry
    whose sizes and times are unchanged is not read again until a read finds other bytes than listed;
    `maps-folder.json` (versioned) caches records, sizes, times and digests per entry name and may be
    deleted: the store reads each entry again, and the page lists it anew.
  - A folder is a map when its files read as one map (`readMapDocuments`, the format's stages before
    content); sub-folders other than `Versions` are ignored. A zip goes through the map zip reader
    within the native-pick limits and is served from the zip, read-only: a write of its files answers
    `changed`. `maps:unpack` turns it into a folder named after its title through the journaled write
    and moves the zip into that folder's `Versions/` under the manual version name; a failed unpack
    removes only what it wrote and leaves the zip. The editor unpacks a zip-held map before it opens
    it to edit it; „Zagraj” plays it in place.
  - A map keeps its id only when it is an editor map's (`isEditorMapId`) and not a converted original;
    any other is listed as unreadable (`foreignId`), and „Wczytaj z pliku” takes a copy of it.
  - One place plays a map id: a folder before a zip, then the place that held it before, then the
    higher `identity.revision`, then the first name in code-unit order. Each other place is listed as
    `sameMap` with the `compareMapCopies` verdict. The place that held it lives only in the cache, so
    after a lost cache the higher revision wins.
  - Every entry it cannot use is listed by name with a reason (`folders/problems.ts`): not a map,
    several maps, a link, too large, a damaged zip, a newer format, a foreign id, a missing file,
    a JSON error with file, line and column, a document error with file and path, the same map as
    another entry, a journal the game did not write, or unreadable from the disk. A `Maps/` that is a
    link, or that the disk refuses to list, is one such entry and serves no map.
  - A record keeps the page's revision while the folder holds the files that write left, under a new
    folder name too; otherwise its revision is named by the digest of the files, so a write over a
    folder somebody changed answers `changed`.
  - A save stages each changed file and then its journal under hidden names, flushes them and the
    folder, gives the journal its name `.saving.json` in one rename, renames the files (the meta document
    first), deletes the map files the map no longer has and deletes the journal. It writes and deletes
    only `<mapId><map file suffix>` and its own staged files, regular files only, never recursively.
    A read of a folder holding one map's meta document finishes a journal that names nothing else, or
    without one deletes the staged files. Any other journal is no save of the game's: the folder is
    listed as `journal` and left as it lies; no other folder's journal is read.
  - A folder name is the title through the shared file-name rules, at most 60 UTF-16 units, ` (2)`
    beside a name taken, case and Unicode forms folded. It is shortened so the longest file and
    version path stays within Windows' 259 characters; a maps folder too deep for any name refuses the
    map. A new folder is made exclusively: a name taken meanwhile takes the next ` (n)`, and a failed
    first save removes only the files it wrote and the folder once empty. A folder the game named takes
    the map's new title when the editor closes the map, a change of case alone not counted; one a
    person renamed keeps its name, and a refused rename is tried at the next close.
  - Removing a map sends its folder, versions and all, to the system's trash (`shell.trashItem`); a
    refusal leaves it and answers `notTrashed`, and a place that no longer holds the map answers
    `changed`. The desktop shows no in-app bin.
- `src/maps/versions.ts` keeps the versions of an author's map as zip files in its folder's
  `Versions/` (`<title> <label>.zip`) and `Versions/Auto/` (`<local time> <reason>.zip`). It shares the
  maps folder's queue; a map without a folder keeps no version. The disk is the truth: a list reads
  the folders and each zip's meta document. A name is free or takes ` (2)`; a write never replaces a
  file. A removed version goes to the system's trash; one the trash refuses stays where it lay. A
  served map reads its loose files alone, never `Versions/`.
- The shell writes only window state, `original-game.json`, `editor-agent.json`, installed-map storage, the maps folder and
  its cache, recorded faults and its run file in its profile, and outside it only a file the player
  chose in a save dialog (a map's zip, the Claude Desktop extension); Electron's crash reporter keeps local minidumps. Saves
  remain in the page's IndexedDB.
- `src/faults/` records renderer crashes and hangs, GPU process deaths and main-process errors as one
  JSON file each in the profile's `faults/`, the newest 20 kept, home directory redacted, until the
  page clears them. A crashed page reloads the start page; a second crash within a minute
  asks the player to restart or quit instead. Main-process errors keep Electron's own handling.
- `src/faults/shell-run.ts` keeps `shell-run.json` while the shell runs and records its quit there.
  At the next start it tells the page how that run ended: an ordinary quit, a minidump newer than the
  run's start and its last child-process death plus a grace (a native crash), a system shutdown or a
  sleep it never woke from (no unclean-exit report for a page that stopped with a quit, a shutdown or
  a sleep), or none of these. Dumps are never uploaded; the start deletes them once judged.
- A packaged build (or a run with `ON_ORIGINAL_GAME_CHECK=1`) requires an installed original game
  through `src/original-game/`. Before the window opens, a profile without `original-game.json`
  runs detection (or checks only the folder `ON_ORIGINAL_GAME_DIR` names) and records a hit. The
  window opens either way; while the record is missing, the app shows its gate screen, whose pick
  button opens the shell's folder dialog. `src/original-game/` imports nothing from `electron`;
  `window/create.ts` binds its handlers to IPC and the dialog.
- `src/paths.ts` owns where the trees are: the packaged app's `resources/app` and
  `resources/content` (the `extraResources` of `electron-builder.yml`), else the checkout's
  `packages/app/dist` and `content/` with `ON_CONTENT_DIR` honoured like Vite does, and the
  profile's `installed-maps/` for installed maps, `Maps/` and `maps-folder.json` for the author's maps
  and `faults/` for recorded faults, and where a process outside the shell finds the profile
  (`shellProfileRoot`: Electron's `appData` plus `PROFILE_NAME`, the same for packaged and development
  runs). Do not duplicate that choice elsewhere.
- Keep `main.ts` and `window/create.ts` free of logic worth a unit test; routing, containment and
  path rules live in modules that import nothing from `electron` at run time. Only `main.ts`,
  `preload.ts`, `application-menu.ts`, `protocol/scheme.ts`, `window/create.ts` and `faults/watch.ts`
  import it.

## Layout

- `src/` root: the bundle entries `main.ts`, `preload.ts` and `editor-agent-proxy.ts`, `paths.ts`,
  `gpu-info.ts`, `application-menu.ts`.
- `src/maps/`: map IPC channels, installed-map storage, its manifest across versions, the store the
  page sees, disk writes, the page worker's port, a map's file saved to disk, the versions of the
  author's maps, and native local-map input.
- `src/maps/folders/`: the author's maps folder: folder names, the journaled save, reading a folder
  or a dropped zip, its documents and records, why an entry is no map, the scan, the cache and the
  store.
- `src/protocol/`: the `app://` scheme, its routing and static-file responses.
- `src/window/`: the game window, its saved state, fullscreen control and leave prompt.
- `src/cursor/`: holding the cursor inside the game window, its native calls and IPC channels.
- `src/original-game/`: original-game detection, its record and IPC channels.
- `src/faults/`: fault recording, its store and IPC channels.
- `src/editor-agent/`: the editor agent's MCP server: its switch, settings and lifetime, HTTP guard,
  protocol handler, build-time listing, the bridge to the page and IPC channels.
- `src/editor-agent/claude-desktop/`: the stdio proxy for Claude Desktop and the `.mcpb` bundle that
  installs it: relay, stdio loop, manifest, assembly and save.

Unit tests mirror `src/` under `test/`; `test-e2e/` drives the built shell.

## Build and verification

`resources/icon.png`, `resources/icon.ico`, `resources/icon.icns` and the badged `resources/icon-*`
variants are generated by `npm run brand` (`tools/brand`), never edited by hand: electron-builder's
own downscaling drops transparency on the small sizes and the prebuilt files carry the flat emblem there.

`resources/portable-splash.bmp` is also generated by `npm run brand`, from the existing logo. The
Windows portable launcher shows it while extracting, before Electron starts; verify its appearance
and dismissal on Windows. Its English message is static because app preferences are not yet loaded.
The portable exe's icon is the packaged app's icon, so `electron-builder-portable.yml` packages it in
a second pass; a release runs both configs.

`scripts/bundle.mjs` emits `main.cjs`, `preload.cjs`, the editor agent's listing and
`editor-agent-proxy.cjs` (one file targeting Node.js 18, about 20 KB) into `dist/`, which the packaged
app carries whole. No `.mcpb` is built or committed: main assembles it when the player saves it.

Root commands are documented in [`docs/DEVELOPMENT.md`](../../docs/DEVELOPMENT.md). Unit-test the
routing and path rules without Electron. `npm run test:desktop` exercises the built `app://` shell
and save/load across a relaunch on a temporary profile; prerequisites and scope are in
[`docs/TESTING.md`](../../docs/TESTING.md#desktop-boot-and-persistence). Packaging needs platform checks: verify that the window opens
on the main menu, a map starts, a save survives a relaunch, and the packaged app carries
`resources/content/ir.json` on the affected operating system.
