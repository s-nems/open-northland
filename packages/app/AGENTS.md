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
- `entries/editor/view/world/worker.ts` builds the `?editor` world through the `?map=` world builder,
  as an observer's match starts, each time the view posts the map's documents: it lowers a posted
  terrain as a match does and keeps the collision terrain and the terrain graph for the builds that
  post none. It posts each world's snapshot without the resource nodes the static layer draws, with the
  simulation's facts of every node (`Simulation.nodeFacts`) and the ground lattice's edges its walks
  step along; the editor's view draws it and nothing steps it.
- `entries/editor/view/bridge.ts` is the one way from the editor's map model to the view. It writes a
  changed box into the scene lanes the renderer reads in place (`ground.ts`), places the landscape
  objects of a changed box again (`landscape.ts`), and at an edit's end gives the shore waves on
  moved ground their lift (`waves.ts`) and asks the worker for the world of the documents as they
  stand, which `drawn-world.ts` shows in place of the one before. No stage draws the map itself: a
  tool writes the model and ends its history step, as the Terrain stage's brush does through
  `beginBrushStroke` (`entries/editor/stages/terrain/`), and draws over the map only what is not the
  map, as the brush's outline (`entries/editor/brush/`, shared by every stage's brush). A terrain put
  in place whole, as a resize does, holds nothing the view drew of the map's size: at that edit's end
  the view is built anew over the same model, history and saves (`view/session.ts`), its camera over
  the cells it showed; a build that fails takes the step back (`view/reopen.ts`). The editor's world
  never plays: it lowers the script with each rule that holds an empty field skipped and a computer
  plan's emptied fields left out (`view/world/drawn-script.ts`), so a map the game would refuse still
  shows its units.
- `entries/editor/save/` is the one way from the editor's map model into the map library. A map the
  editor did not save opens as a copy under a new id (`open.ts`) and is never written; the library
  first hears of the copy at its first save. `saver.ts` counts the model's changes since the last
  save the store took and posts what changed to `worker.ts`, which keeps its own copy of the lanes
  and the store's texts, encodes the documents that differ and writes them through the store's
  `install` and `update`, never around them: on the web through IndexedDB, on desktop over the port
  `desktopMapsPort` hands the shell, since a worker sees no `window.desktop`. A refused write leaves
  the stored map whole and the map unsaved, with the reason the store gave (`SaveFailure`); a map
  somebody else saved since is never written over. While the map is unsaved the editor holds the
  document (`holdDocument`) and the update flow reloads nothing (`holdEditorPlace`). `autosave.ts`
  saves a map the library holds after a pause in the editing, never during a stroke, a drag, a held
  editor or typing, and never beside a running save; a copy the author has not saved yet is never
  saved on its own.
- `entries/editor/check/` is Sprawdzenie. The session's problems (`problems.ts`) run the editor's
  checks of the parts a change touched on the page and, once the map rests, the game's stages and the
  checks of the ground in `worker/`, which keeps its own copy of the map as the save worker does and
  turns a terrain into the format's form and its ground lattice once per terrain; it ends once the map
  rests and the next check starts it with the map as it stands. The list, the stage
  tabs, the status bar, „Zagraj”, the foot's draft and the file's draft mark read the same rows; „Tak ma być”
  is an edit of the intended marks of the editor's document.
- `entries/editor/library/` is „Moje mapy”. It reads the store's records alone (`inventory`), never a
  map's files, so a list of hundreds of maps opens at once; a map moved into the bin stays stored with
  its record's `binnedAt` and is none the game lists. Every write it makes is against the record it
  showed (`update` or `remove` at a revision), so two windows never undo each other's step. A copy
  („Powiel”) is made in its worker through the save's own reading and writing, and so is a map's
  file: „Zapisz do pliku” writes the stored files as one zip (`library/map-file.ts`), and „Wczytaj z
  pliku” reads a zip in under a new id through `installNew`, which stores only while no record holds
  the id, with the record `editorRecord` builds, checked as the game reads it. A save's first write of
  a map goes through `installNew` too, so neither ever replaces a map. The open map's file comes from the save
  worker, as a save of it would store it now (`entries/editor/map-file/`). A file or folder in the
  original game's format converts in the game's local import worker, and each map the author keeps
  goes in the same way under a new id (`map-file/original.ts`); what its conversion lost waits in
  the page for the editor's first opening of the map (`map-file/converted-note.ts`).
- `entries/editor/play/` is „Zagraj”. Only the game's refusals stop it; it saves through the saver's
  queue and hands the page to the menu with the way back (`editorReturn`, `view/editor-address.ts`),
  whose lobby start, sub-map hand-overs and restart carry it and whose pause menu leads back to the
  editor's map and stage. Only the live session carries the way back: a save's entry, the menu and
  any other match drop it, and the menu and the match build the editor's address from
  `view/editor-address.ts` alone, never from a module of the editor.
- `entries/editor/sub-maps/` adds, renames, deletes and switches the open map's sub-maps. A view
  shows one scope, the main map or a sub-map, which every stage edits (`scope`), and the address names
  it (`?submap=`, `view/editor-address.ts`), as the way back from a match does; another scope's view is
  built anew over the same session (`view/index.ts`), after the task that asked, and an undo of
  another scope's step shows that scope. A check row's fix, a rule's text or a page's rule of another
  scope leads there (`ShellLanding`).
- `entries/editor/first-screen/` is the editor without a map: „Nowa mapa”, a game map opened as a
  copy, and „Moje mapy” over it once the author has maps. A new map opens at
  `?editor&new=<kind>&width=&height=&ground=&name=` (named in `view/editor-address.ts`, read in
  `entries/editor/address.ts`), each part read as a forged link
  may carry it, as a map no store holds until its first save, which takes `?editor=<id>`; its pictures
  are drawn at run time from the content's own ground texture and a shipped map's minimap. A map from
  the author's own picture (`first-screen/picture/`) takes `&picture=<token>` in place of the sides:
  the page holds the picture's ground, which a reload loses, and the address then refuses the map.
- The editor's interface keeps these rules in every stage:
  - Esc undoes the innermost thing only (`shell/keys.ts`): a control that answers it itself keeps
    it, as a search field emptying, a stroke taken back, a text field or a dialog; else the open
    popover or armed pick closes; else the stage's tool goes down for the pointer; last the editor's
    menu opens.
  - A refused action makes nothing and says why beside its control, or at the cursor in place of the
    left button's hint on the map, never only later in Sprawdzenie.
  - A step that takes away what something else uses asks first in a dialog that names with counts
    what goes, opens on „Anuluj” (`startOn: 'cancel'`) and wears the danger red; one that takes
    nothing used goes at once with „Cofnij” in its toast.
  - Whatever a stage draws over the map draws only round the part the view shows, as the layers
    do (`layers/index.ts`); a pass over the whole map per frame is a scale violation.
  - A control that closes or leaves hands the keyboard on, to its opener or the stage's panel, so
    the focus never falls to the page body; a press on the map leaves the focus where it was.
  - Undoing or redoing a step of another stage opens that stage with the way back in the trail; a
    step of another scope shows that scope and says so.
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
  seed the flag (`scripts/browser/harness-settings.mjs`). Under the desktop shell,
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

## Content and scenes

`src/content/` adapts decoded files to sim, render, and audio. Keep network loading separate from pure
joins so the join can be tested headlessly.

A map is resolved through `src/content/map-source/`, which joins the shipped `maps-index.json` with
the installed catalogue maps and gives each map the `fetch` its files load through. Never assume
`/maps/<id>` is served by the page: an installed web map lives in IndexedDB. An installed record
names what its documents were made from (`source`): a converted map is rebuilt from its archive or
downloaded again for another content version, an editor map is kept without one and plays in every
build of its map format (`convertedFor`), and counts against no budget of the web build's own. An
editor record's facts (`editor`) also keep what its last save found its documents to be (`check`), so
the map lists tell a draft and its reason from the records alone; a map start reads the documents
whole and checks them again (`content/map/documents.ts`). The store is where a stored map is read:
`servedFiles` and `fetchFor` serve the documents of a map stored in an older map format lifted
(`served-files.ts`), so no loader reads stored bytes by itself or meets an older format, and
`update` keeps the older documents once when a save takes the map into a newer one
(`kept-copy.ts`). An editor record's fingerprint, row, languages and check are a cache of its
documents, which the page's store makes again for another build, content version or map format
(`listingDue`, `relist.ts`): behind `list`, which answers at once with the cache a record holds,
since a rebuild reads the map's documents (about 0.1 s a map), and `fresh` waits for one map's, as
a map start does for its fingerprint. A row that does not read never hides the map. The stores take
any file name of the syntax every map format keeps (`isMapFileSuffix`), so a later format's map
keeps all its files.
`test/content/map-source/format-rehearsal.test.ts` runs these paths over a stand-in older format;
a new reader of stored maps joins it. An editor record of an older layout is
lifted through `RECORD_STEPS` (`installed.ts`): a bump of `INSTALLED_MAP_RECORD_VERSION` adds the step
from the layout before, with a test that lifts a record of that layout. Any other record a build
does not read stays with its files and is never written over, „Moje mapy” saving its files to a file
or removing it for good after a question (`removeKept`), unless its map comes back without it
(`reproducibleRecord`: a download, or a conversion of a kept original), which the next write drops.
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
- `entries/editor/`: the map editor over `packages/editor`: `shell/` (frame, bars, popovers, keys; its
  `view-bar/` the view layers' toggles, their list and the legend),
  `stages/<stage>/` (each stage's panels and tools), `view/` (the drawn map and the world it builds),
  `layers/`, `marks/` and `brush/` (what a stage draws over the map), `controls/` and `units/`
  (form parts the stages share), `check/`, `save/`, `library/`, `first-screen/`, `map-file/`,
  `uploads/`, `sub-maps/`, `play/`, `help/` and `menu/` (the editor's menu with the game's own settings
  page); its words are `i18n/editor/<lang>/`;
- `session/`: the host interface the runtime reads the world through, the inline host, the worker host
  (`session/worker/`) and the last-answer cache;
- `view/runtime/`: frame loop, game view and the host's cached answers; `view/<feature>/`: platform,
  boot, settings, graphics, script, placement, map-objects, net, unit-controls (orders, panels,
  right-click resolution, action-hint: the cursor label naming a click's action), admin-debug (debug
  panel tools and catalogs), assistant (builder assistant orders in flight), camera (pan, zoom and
  drag), cursors (cursor theme and hotspots), map-overlays (signpost reach overlay), map-ping (a relayed game's pings to allies), escalation (a map's
  siege notices, attack night, mode mark and countdown), projections (per-frame snapshot
  projections for labels, badges and markers);
- `content/`: generated-content loaders and pure joins by kind: map, object-gfx, gui, audio and the
  `*-gfx` sprite joins;
- `catalog/` and `game/sandbox/`: fallback content and rules; `game/snapshot/`, `game/map/`,
  `game/match/`: snapshot readers, per-map script facts, session and seat setup;
- `game/world/`: the deterministic worlds a playable entry builds over decoded or fallback content;
- `hud/`: interface models, layout, drawing, and controllers; `hud/dom/`: DOM panels, with notices,
  system and network windows grouped;
- `scenes/<domain>/`: acceptance setups by mechanic; `scenes/` itself holds the registry and runtime;
- `map-translation/`: machine translation of a map's own texts on the device: the pinned Firefox
  Translate (Bergamot) models, their verified download cache, the engine worker, and the bridge the
  mission book and the map card read through;
- `diag/`: logging, crash reports, replay diagnostics, and performance instrumentation.

Tests mirror `src/` under `test/` (`test/content/` holds the `src/content/` tests). `test/real-content/`
is the opt-in real-content tier (vitest `content` project, `npm run test:content`); `test/support/` and
`test/engines/` hold shared helpers and the cross-engine check.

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
