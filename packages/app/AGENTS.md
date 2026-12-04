# App package contract

`packages/app` is the browser shell. It translates input into sim commands, advances a
`@open-northland/lockstep` session driver from the frame loop, and gives snapshots and events to
render, audio, and the HUD. For the `?map=` and `?relay=` entries a worker owns the simulation, the
session driver and the clock; the main thread owns the mirror, the renderer and the HUD. It is the
only package allowed to host both a simulation and a renderer. Audio may use the pure
`@open-northland/render/data` projection helpers.

The root [`AGENTS.md`](../../AGENTS.md) still applies.

## Boundaries

- Browser APIs, I/O, wall-clock time, and presentation floats belong here, not in sim.
- The sim stays single-threaded and synchronous inside its worker: no parallel section inside a tick.
  The renderer stays on the main thread and interpolates the mirror; rendering in a worker would split
  one Pixi scene between two threads without making a frame cheaper. Worlds cross to the main thread
  over `postMessage` as per-tick deltas of written components after an opening rebuild that carries
  every entity whole (as does a rebuild after the touched log overflows); a full structured clone of a
  developed map costs hundreds of milliseconds, a delta a few. `SharedArrayBuffer` is not used.
- Submit a running session's state changes through the session driver's `submit()` in a seat or admin
  envelope, and pre-tick world assembly through `sim.enqueueSetup()`. Tempo and pause are session clock
  operations, not loop fields. Do not mutate live component stores from UI or renderer glue.
- The runtime reads the world through `src/session/` `SessionHost` alone. Per-frame reads answer
  synchronously off a delta-fed `SnapshotMirror` and the facts the host keeps beside it, so a snapshot
  kept past the next tick copies its entity list. Probes and request-shaped reads answer Promises of
  cloneable data; a consumer that must read one synchronously goes through a `LastAnswerCache` and
  keys its memos on the cache's version as well, so an answer that lands under an unchanged snapshot
  still shows. A click never orders on a last answer: it awaits the host's answer as of now.
  A kind subset, an owner's entities, a per-key group or count and the actors come from the indexes the
  mirror maintains per change (`indexesOf`, `entitiesWith`, `groupedBy`, `countedBy` in `@open-northland/sim`;
  `actorsOf` and the group readers in `game/snapshot/base.ts`), never from a per-tick walk over
  `snapshot.entities`. A walk is for a click, an order or a one-off setup. An index the frame reads
  joins `FRAME_INDEX_READERS` (`view/projections/frame-indexes.ts`, render's own beside its readers),
  which the mirror probe registers to measure the upkeep.
- Which house a building stands as is read through `houseOf` (`game/snapshot/house.ts`) and handed to
  the accessors there or the sim's (`systems.houseNationOf`, `houseFootprintOf`). A seat's placement
  names a look: the construction window offers the looks of `houseLooksFromContent`
  (`view/game-tool-panel.ts`, over `systems.startableHouses`), and the command, the probe, the ghost and
  the admin tool's finished building all take the picked look. Only the world build
  (`game/world/build.ts`) writes a map's placements as they come, after the lobby's nation remap.
- A building's art, sign anchors, holy fire and firing post are found by its look, never by its tribe
  or entity: `content/building-gfx/look-art.ts` names each look's `[GfxHouse]` record, and the world's
  sheet binds the looks it stands, offers or gains (`game/world-looks.ts`,
  `view/runtime/world/sheet.ts`) with the looks their upgrades rise into.
- `Simulation` is constructed and typed only by hosts: the entries' world builders, scenes,
  `game/sandbox/`, `game/world/`, the inline host, and in `session/worker/` the served session, its
  facts and the network worker's world port; the `biome.json` override lists them. The inline host
  serves scenes and tests. `entries/shot.ts` and one-off sims, such as a sub-mission's restore check,
  step their `Simulation` on the main thread with no host.
- Two worker entries run a world off the main thread, and in both the worker steps at most
  `leadTickLimit`, about two of the runtime's frames, past the delivered tick. `entries/map/sim-worker.ts`
  serves the `?map=` world over the loopback transport, so its clock slows to what the runtime draws.
  `entries/relay/net-worker.ts` starts with a `NetworkConnection` and owns the relay link, the
  `RelayClient` and each world the client adopts. There the relay runs the clock: a runtime that
  draws too slowly leaves the client's acknowledgements behind, and its load (`TickCostSink` in
  `session/worker/serve.ts`) carries what a tick costs the display, so the relay governs the room
  for it. A hidden tab draws nothing: once its runtime has taken in nothing for a few frames, the
  network worker steps and acknowledges on, holding the ticks for the runtime's return, so the room is
  paced for the tab only while the browser's throttled timers fall behind the clock.
- No relayed world's `Simulation` is referenced on the main thread. The main thread reads the client
  through `RelayClientMirror` (the relay messages the worker's client applied, and its facts), each
  adopted world through that world's `WorkerSession`, and matches a save to the running world by
  `worldId`.
- Load generated content by its content path (`/ir.json`, `/bobs/atlases.json`) through
  `src/content/net.ts` or `contentFetch`, and validate it with the `@open-northland/data` schemas. A
  build serves content under `/c/<hash>/`, so a browser API (`img.src`, a texture or audio URL) takes
  `contentUrl(path)` from `src/content/url.ts`, never a bare content path. A checkout without
  `content/` must still boot using synthetic fallback content or a clear unavailable state.
- Keep `main.ts` and `launch.ts` a small URL dispatcher. Entry modules assemble their mode and share
  the common game runtime. Reach them only through the `src/routes.ts` thunks: a static `entries/`
  import anywhere in the shell puts every mode back into the first download. The build's size report
  shows that without blocking it, except for the editor: a module, catalogue or stylesheet of the
  editor in the menu's or a match's first download fails `scripts/test/first-download.test.mjs`.
- A world is assembled from the session descriptor alone, never from the local seat: two clients of
  one relayed session must enqueue the same setup. The `?relay=` entry assembles the shared map boot
  on the main thread when the worker's client asks for a world, and posts its inputs to the network
  worker, which builds, adopts and serves it.
- `entries/main-menu/original-game/` is the one folder-check screen, shown before the menu while
  the check is owed; `launch.ts` sends an owed `?map=`, `?relay=` or `?editor` visit to the menu. A
  browser-served production page owes it until `originalGameVerified` is set in the menu settings
  store; a dev server checks only when the URL carries `originalGameCheck`, and browser harnesses
  seed the flag (`scripts/browser/harness-settings.mjs`, `test-e2e/settings.ts`). Under the desktop shell,
  `window.desktop.originalGame` decides instead: `status()` owes the check when it is required and
  unverified, and the pick button calls `pickFolder()`, whose native dialog checks the folder in
  the shell. Browser folder access goes through the `@open-northland/ownership` rule and reads only
  file heads.
- The menu hands over to a game through `swapToEntry`, never by assigning `window.location`. A
  document navigation ends the browser's fullscreen grant, and the next document can only take it
  back on the player's next click. Entries that still navigate owe the player that flash.

The supported development entries and debug flags are documented in
[`docs/DEVELOPMENT.md`](../../docs/DEVELOPMENT.md). Add a new entry only when it is a distinct mode,
not as a shortcut around normal UI.

## Map editor

`editor/` is the interface over `packages/editor`, which owns model, steps and save rules.
Paths below are under `editor/`.

- `view/bridge.ts` is the one way from the map model to the view. No stage draws the map: a tool
  writes the model and draws only what is not the map (`brush/`).
- A resize rebuilds the view over the same model, history and saves; a failed build takes the step
  back (`view/reopen.ts`).
- The drawn world (`view/world/`) never plays and nothing steps it; its script skips rules with empty
  fields, so a map the game refuses still shows its units.
- `save/` is the one way into the map library, only through the store's `install` and `update` (on
  desktop over `desktopMapsPort`: a worker sees no `window.desktop`).
- A refused save leaves the stored map whole and the map unsaved (`SaveFailure`); a map someone else
  saved since is never written over.
- A first save goes through `installNew`, so it never replaces a map. „Wczytaj z pliku” keeps a
  zip's map id when it is an editor map's (`isEditorMapId`) and not the unsaved open map's; a map
  held under it is replaced only after the question (`map-file/held-dialog.ts`) and after the store
  kept it as an automatic version, which blocks the replace when it fails. A download or a
  conversion is never replaced.
- Autosave never runs during a stroke, a drag, a held editor, typing or another save, nor for an
  unsaved copy.
- An export of changes no save stored hands out the next revision; the save worker remembers it for
  the editing session, and a later save or export of other documents in it writes past it (`taken`,
  `pastHandedOut`). A reload forgets the export: the comparison then reports the two `diverged`.
- Every surface that shows a problem reads the same `check/` rows.
- „Moje mapy” (`library/`) reads records alone, never a map's files, and writes at the revision it
  showed, so two windows never undo each other. On the desktop it has no bin: „Usuń” sends the map's
  folder to the system's trash after a question, and it opens the maps folder (`mapsFolder`).
- Every list of maps asks the desktop shell to scan its maps folder first (`scannedMapsFolder`), so
  a map a person put there or edited by hand shows. „Moje mapy” shows a map played from a zip with
  „Edytuj”, which unpacks it, and „Zagraj” alone, which goes to the game's match start on the zip as
  it lies (`playInPlace`). The editor never opens a zip-held map: an address that edits it, the
  catalogue's „Otwórz w edytorze” among them, unpacks the zip first, and one that plays it or comes
  back from its match opens the library (`editorOpening`). „Moje mapy” lists each entry the shell
  cannot use by name with its reason (`library/folder-problem.ts`); it never touches those entries. It draws once more
  when the records it listed were made again behind it (`relisted`), and the first screen opens it
  over such entries too.
- A save retried after `changed` goes on only over the documents it last read, and a session's first
  save over a store revision other than the one it opened at only over the documents it opened
  (`documentsKey`), as a move into the bin and back leaves them; on the desktop a record's revision
  follows the folder's files, so a hand edit there answers `changed`. The
  editor's session tells the shell when it closes a stored map, which renames its folder.
- A version (`versions/`) is the export zip of its map, immutable, with a free-text label, an optional
  description (`identity.version` holds both) and no branches, merges or diffs; it is kept by map id
  outside the map store: the browser in the installed maps' database (`versions`, `version-files`;
  a record layout bump lifts the one before, `VERSION_RECORD_STEPS`), the shell as zip files in the
  map's folder. No serve of the map and no web budget reads it. It follows its map into the bin
  (the system's trash on the desktop) and leaves only when the map leaves the store; a prune removes
  automatic versions alone (`prunedVersions`).
- The first save of an editing session that writes over the stored map keeps that map as the
  session found it as an automatic version first; one it cannot keep is told and the save goes on.
  „Zapisz wersję” is a save that writes the label and description (`nameVersion`), never a step of
  the history. A label a named version already holds (`sameVersionLabel`) asks first, unless that
  version holds the stored map unchanged under the same description; „Zastąp” then removes every
  named version of the label, only after the new one is kept, and says so where one stays because
  its removal failed.
- A restore puts a version back as the working copy under the same id (`versions/restore.ts`, in the
  library's worker), after keeping the stored map as an automatic version; one it cannot keep blocks
  it. The editor then opens the map again, and a stored map that opens without a terrain preview
  stores one alone once its view shows it; such a write keeps no session version. The versions panel
  (`versions/panel.ts`) works through the narrow `MapVersions` (`versions/stored-map.ts`): the editor's
  versions button beside the map's name gives it `versions/open-map.ts`, which saves named versions
  and saves before a restore; a card's „Wersje” in „Moje mapy” gives it the stored map's
  (`library/versions.ts`), which saves none. A restore says what it kept and offers its way back.
- A write that moves a stored map into a newer format goes through only after the store kept the
  stored files, unlifted, as a version (`keepBeforeMigration`); otherwise the save is refused
  (`migrationNotKept`) and the map stays readable in its older format.
- Only the live session carries the way back from „Zagraj” (`editorReturn`). The menu and a match
  build the editor address from the app's `view/address/editor-address.ts` alone, never an editor
  module.
- Every stage edits the view's scope (main map or sub-map, `?submap=`); a link or undo into another
  scope opens it (`ShellLanding`).
- An AI agent's tools (`agent/`) place on the view's newest world only once it is of the documents
  as they stand (`view/world/documents.ts`), and on a scope the view does not show on a world built
  for it in a worker of its own, one scope at a time. Its writes wait for what the player holds open
  (a history group, an editor dialog, typing, a pressed pointer, a held editor) and for a view being
  built, and are then refused.
- The agent's writes are ordinary steps of the map's one history. The page holds its newest calls
  and an anchor, the state before its first step since the switch went on, the map opened, the last
  rollback or the player undid all its steps (`agent/activity.ts`, `agent/anchor.ts`), in memory
  only. The AI popover undoes to the anchor as one gesture, the player's steps between included, and
  „Przywróć” redoes it all.
- A client's steps in the AI popover (`agent-panel/clients.ts`) follow that client's own current
  documentation for a local Streamable HTTP server; a client that runs servers only over stdio gets
  no tab unless the shell's proxy serves it (Claude Desktop, through the saved extension).
- A new map's address (`?editor&new=…`) is read as a forged link may carry it; the map is stored only
  at its first save. A picture map's address does not survive a reload.
- First-screen pictures are drawn at run time from content, never shipped.

Interface rules for every stage:

- Esc undoes the innermost thing only (`shell/keys.ts`): the focused control, then a popover or
  armed pick, then the tool, last the menu.
- A refused action makes nothing and says why at its control or the cursor, not only in Sprawdzenie.
- A step that removes what something else uses asks first, in danger red, opening on „Anuluj”
  (`startOn: 'cancel'`); otherwise it goes at once with „Cofnij” in its toast.
- What a stage draws over the map covers only the visible part (`layers/index.ts`).
- Closing or leaving a control hands focus to its opener or the stage's panel, never the page body.
- Undo of another stage's or scope's step opens it and says so.

## Content and scenes

`src/content/` adapts decoded files to sim, render, and audio. Keep network loading separate from pure
joins so the join can be tested headlessly.

A map is resolved through `src/content/map-source/`, which joins the shipped `maps-index.json` with
the installed catalogue maps and gives each map the `fetch` its files load through. Never assume
`/maps/<id>` is served by the page: an installed web map lives in IndexedDB.

- An editor record (`source: 'editor'`) has no archive, plays in every build of its map format and
  counts against no web budget.
- Only the store reads stored maps: older formats are served lifted (`served-files.ts`). A new reader
  joins `test/content/map-source/format-rehearsal.test.ts`. Stores keep every file `isMapFileSuffix`
  accepts, so a later format's map stays whole.
- An editor record's fingerprint, row, languages and `editor.check` are a cache, rebuilt per build,
  content version and format (`relist.ts`); a row that does not read never hides the map.
- A record layout bump (`INSTALLED_MAP_RECORD_VERSION`) adds a `RECORD_STEPS` step with a test.
- A record a build cannot read stays with its files, never written over, unless `reproducibleRecord`
  says its map comes back without it.

The catalogue API is `?api=`, else `ON_API_URL`, else `DEFAULT_API_URL` in both dev and production.
Use an explicit override for a local API (`http://127.0.0.1:8790`).
`test/support/mock-catalogue-api.ts` serves a synthetic catalogue for browser checks.

The translation models download from `?translate-models=`, else `ON_TRANSLATE_MODEL_URL`, else
`DEFAULT_TRANSLATE_MODEL_URL`, as `<sha256>.gz` files. `npm run build:translation-models` stages
that pack under `.cache/translate-models/pack` for a local server; a released build pins its
hashes, so the published folder only ever gains files.

`src/catalog/` is committed fallback data. `src/game/sandbox/` assembles the shared fallback
`ContentSet`. Scenes consume that shared content and define setup only; they do not copy jobs, goods,
buildings, or animation rules.

For player-visible mechanics, add a registered scene when it provides useful acceptance coverage.
Each scene needs headless checks, localized menu text, and a human browser pass. See
[`docs/SCENES.md`](../../docs/SCENES.md).

## Presentation packs

World art that replaces the original's enters through `src/presentation/pack.ts`. A checkout that adds
its own art supplies `src/custom/`, `vite/custom/plugins.ts` and `scripts/custom-art-policy.mjs`,
which the pack seam, `src/routes.ts`, `vite.config.ts` and `check:assets` load when present. This
repository never contains them. Keep those hooks and the pack interface working, and keep the
original-art path complete without a pack.

## In-game HUD panels

Windows and panels are DOM components in `src/hud/dom/`. `src/fonts.css` owns the typefaces and the
type tokens (`--font-body`, `--font-title`, `--font-caps`); `hud/dom/foundation.css` is the one source
of palette, type sizes, spacing and states. A new shared pattern goes there and is checked against the
panels already using it.

- A new or redesigned panel starts from the real models, commands and content. Its concrete design
  (states, long text, real controls) is shown in a preview and approved by the owner before it is
  built. A mockup is design evidence, not proof of runtime behavior.
- A replacement panel deletes the legacy code, styles and tests it leaves unreachable.
- HUD chrome is the project's own art, never the original's GUI art. Goods, buildings and settlers
  show the game's own sprites, not generated substitutes.

## Graphics settings

Player-facing graphics options belong in the shared Graphics settings, with persisted defaults,
localized labels, and an explicit next-game hint when they cannot apply live. World smoothing must
not change HUD text rendering.

## Diagnostics

Use `src/diag/` instead of ad hoc logging:

- `diag.warn(channel, message, data?)` writes to the bounded diagnostic ring;
- `debug=diag` records state-hash diagnostics;
- `debug=perf` emits browser performance measures;
- `debug=trace` records an exportable trace;
- `debug=profile` accumulates per-system sim cost in constant memory.
- `reportProblem` (`diag/report/problem.ts`) hands a failure to the bug report flow, which sends its
  light report and shows the one problem dialog; a passing condition keeps the crash banner instead.

`?debug=` is a comma-separated set. The sim exposes one instrument slot, so every consumer of it is
fanned out from `installSessionInstruments`, the one caller of the host's `installInstruments`.

`window.__opennorthland.perf()` is the machine-readable performance seam an automated probe reads
instead of the on-canvas overlay. It answers a Promise, since the per-system rows are kept where the
sim runs. Keep it JSON-serialisable: it is returned through `page.evaluate`, which throws on anything
that does not survive structured cloning.

Do not add raw `console.*` calls to app source. A diagnostic report must remain bounded and safe to
serialize. Replays rebuild the named entry/world, discard setup enqueues already represented by that
world, then apply the recorded command log to the stored tick.

## Structure

Group code by user-facing concern, one feature folder each:

- `entries/`: URL modes; a mode with parts is a folder (`anim/`, `scene/`, `sound/`, `main-menu/`);
- `editor/`: the map editor, a folder per stage (`stages/<stage>/`) and per part (`shell/`,
  `view/`, `save/`, `library/`, `check/`, ...); parts several stages share sit beside them, never in
  a stage: `controls/`, `units/`, `marks/`, `tints/` (the vertex colour palette Podłoże and Obiekty
  tint with), `reading/` (how the editor names the map's content and rules), `rule-lines/` (a rule's lines and slot pickers, which the players' plan also edits),
  `agent/` (the ports an AI agent's tools read the open map and its ground through, and the host
  that answers the desktop shell's agent calls on the open session), `agent-panel/` (the top bar's AI
  switch and its popover: the address, a tab per client with its numbered steps, the agent's calls
  and the undo of its changes; a browser build says the connection needs the desktop version); its words are in `i18n/editor/<lang>/`. Reguły builds the one „Przebieg” window
  (`stages/rules/flow/`), shown over Reguły and Gracze; its pane borrows Reguły's rule form or Gracze's
  player detail (`stages/players/plan/host.ts`) and gives each back to its stage;
- `session/`: the host interface the runtime reads the world through, the inline host, the worker host
  (`session/worker/`) and the last-answer cache;
- `view/runtime/`: frame loop, game view and the host's cached answers, `view/runtime/world/` a
  world's bootstrap, events, sheet and teardown; `view/<feature>/`: address (URL parameters and the
  editor's address), platform (the shell bridge, and the page's one registration for agent calls,
  which never imports editor code), boot, settings, match-rules (rule readout, presets and their
  shared text, read by the lobby and the game menu alike), graphics, script, placement, map-objects, net,
  unit-controls (orders, panels, right-click resolution, action-hint: the cursor label naming a click's action), admin-debug (debug
  panel tools and catalogs), assistant (builder assistant orders in flight), camera (pan, zoom and
  drag), cursors (cursor theme and hotspots), map-overlays (signpost reach overlay), map-ping (a relayed game's pings to allies), escalation (a map's
  siege and rule notices, attack night, mode mark and countdown), projections (per-frame snapshot
  projections for labels, badges and markers);
- `content/`: generated-content loaders and pure joins by kind: map, object-gfx, gui, audio and the
  `*-gfx` sprite joins;
- `catalog/` and `game/sandbox/`: fallback content and rules; `game/snapshot/`, `game/map/`,
  `game/match/`: snapshot readers, per-map script facts, session and seat setup;
- `game/world/`: the deterministic worlds a playable entry builds over decoded or fallback content;
- `hud/`: interface models, layout, drawing, and controllers (`hud/match-rules/`: the running match's
  rules for the game menu); `hud/dom/`: DOM panels, with notices, system and network windows grouped;
- `scenes/<domain>/`: acceptance setups by mechanic; `scenes/` itself holds the registry and runtime;
- `map-translation/`: machine translation of a map's own texts on the device: the pinned Firefox
  Translate (Bergamot) models, their verified download cache, the engine worker, and the bridge the
  mission book and the map card read through;
- `diag/`: logging, crash reports, replay diagnostics, and performance instrumentation.

Tests mirror `src/` under `test/` (`test/content/` holds the `src/content/` tests). `test/real-content/`
is the opt-in real-content tier (vitest `content` project, `npm run test:content`); `test/support/` and
`test/engines/` hold shared helpers and the cross-engine check, `test/editor/support/` the editor tests'
helpers. `test-e2e/` is the browser gate (`npm run test:gate`); `test-e2e/editor-journey/` holds the
journey's steps, which the desktop shell's run takes too.

Do not extend this list with a file-by-file inventory. The tree and local barrels are the current
source of truth.

## Performance and verification

- `bench/` holds the benchmark programs. `tsconfig.bench.json` compiles them, and the two real-map
  test helpers they share, into `dist-tsc/` beside the package's own tsc output. That output is
  rooted at the package rather than at `src/`, so a compiled helper's `../../src/...` import still
  resolves, and stays out of `dist/`, which Vite owns and which ships. The
  net lab (`bench/net-lab*`) uses the network tests' headless clients outside that root, so its runner
  bundles it from source instead.
- Snapshot at the normal runtime seam; do not clone or scan the full world again in individual HUD
  controls. A control that needs a subset or an aggregate reads or defines a snapshot index.
- Cache decoded assets and joins by stable inputs.
- Do not cache small images as one canvas each. Chrome backs every 2d canvas, `OffscreenCanvas`
  included, with its own GPU surface until garbage collection; thousands of them exhaust macOS
  surfaces and lose the map's WebGL context. Pack them onto a shared page or keep `ImageBitmap`s
  and `close()` them on eviction; a still picture a panel shows (a building thumbnail, an emblem,
  notice art) goes through `hud/dom/static-picture.ts`, one scratch canvas kept as data-URL images.
- Keep viewport-driven work screen-bounded.
- Accumulate events from every sim step in a display frame before handing them to audio or effects.
- Test pure layout, content joins, and input decisions without a browser where possible.
- Test the function that reads a table (actions, bindings, defaults, labels), never the table's
  rows; hand-build the few entities a pure function reads instead of booting a registered scene.
- Run `npm run test:content` for changes that consume generated maps or IR rows.
- Use the screenshot harness for reproducible input, then ask a human to judge visual output.
