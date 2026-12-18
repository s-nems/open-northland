# App package contract

`packages/app` is the browser shell: the entry points and their routes, the main menu, the
acceptance scenes, the in-game HUD and view, the art pack seam and the Vite build. It translates input
into sim commands, advances a `@open-northland/lockstep` session driver from the frame loop, and feeds
snapshots and events to render, audio, and the HUD. For `?map=` and `?relay=` a worker owns the
simulation, session driver and clock while the main thread owns the mirror, renderer and HUD. It and
the map editor's interface are the only packages allowed to host both a simulation and a renderer;
audio may use pure `@open-northland/render/data` projection helpers.

The root [`AGENTS.md`](../../AGENTS.md) applies. The map editor's interface is
`@open-northland/editor-ui` ([contract](../editor-ui/AGENTS.md)).

## Boundaries

- Browser APIs, I/O, wall-clock time, and presentation floats belong here, not in `sim`.
- Below the app sit `@open-northland/platform` (browser and shell facts, the log ring),
  `@open-northland/i18n` (interface text), `@open-northland/ui` (DOM controls, windows, the HUD
  plane and `foundation.css`), `@open-northland/content` (loaders and joins of the generated
  files, map sources, the fallback catalog), `@open-northland/world` (world builders, snapshot
  readers, match rules and the session hosts; [contract](../world/AGENTS.md)),
  `@open-northland/client-shell` (what a page needs with or without a world: fault capture, bug
  reports, settings, boot card, route and update checks; [contract](../client-shell/AGENTS.md)) and
  `@open-northland/world-view` (the screen of a world the editor shares; [contract](../world-view/AGENTS.md)).
  `@open-northland/editor-ui` (the map editor) builds on them too. `biome.json` refuses any import of
  `@open-northland/editor-ui` but those of `entries/editor.ts` and the lazy one of
  `entries/main-menu/catalogue/local-import.ts`.
- The sim runs single-threaded and synchronous in its worker; the renderer stays on the main thread
  and interpolates the mirror. Worlds cross `postMessage` as per-tick deltas of written components
  after an initial (or touched-log-overflow) full rebuild; `SharedArrayBuffer` is not used.
- Submit live session commands through the session driver's `submit()` (seat or admin envelope) and
  pre-tick setup through `sim.enqueueSetup()`. Tempo and pause are session clock operations, not
  loop fields. Never mutate live component stores from UI or renderer glue.
- The runtime reads the world through `SessionHost`, as the [world contract](../world/AGENTS.md#sessions)
  says.
- Kind subsets, per-owner entities, groups, counts and actors come from mirror-maintained indexes
  (`indexesOf`, `entitiesWith`, `groupedBy`, `countedBy` in `@open-northland/sim`; `actorsOf` and
  group readers in `game/snapshot/base.ts` of `@open-northland/world`), never from a per-tick walk
  over `snapshot.entities`.
  Indexes read per frame register in `FRAME_INDEX_READERS` (`view/projections/frame-indexes.ts`) so
  the mirror probe measures their upkeep.
- `Simulation` is constructed and typed only by the hosts the [world contract](../world/AGENTS.md#sessions)
  names.
- Both worker entries cap simulation lead at `leadTickLimit` (~2 display frames).
  `entries/map/sim-worker.ts` runs over loopback and slows to drawn frames.
  `entries/relay/net-worker.ts` owns `NetworkConnection`, `RelayClient` and adopted worlds, sending
  display cost (`TickCostSink` in `session/worker/serve.ts` of `@open-northland/world`) so the relay paces the room; when a
  hidden tab stops consuming frames, the worker steps and acknowledges on its own, buffering ticks
  until the tab returns so background timer throttling alone limits room pace.
- No relayed `Simulation` exists on the main thread. The main thread reads relay state through
  `RelayClientMirror`, each adopted world through `WorkerSession`, and matches saves by `worldId`.
- Load generated content and build its URLs as
  [`packages/content/AGENTS.md`](../content/AGENTS.md) says. Checkouts without `content/` must
  still boot via synthetic fallback content or a clear unavailable state.
- Keep `main.ts` and `launch.ts` a thin URL dispatcher. Reach `entries/` only through dynamic thunks
  in `src/routes.ts`: any static `entries/` import pulls modes back into the initial bundle, and
  editor code/styles/catalogues in menu or match initial downloads fail
  `scripts/test/first-download.test.mjs`.
- `?relay=` prepares shared map boot inputs on the main thread on worker request and posts them to
  `net-worker` to build and adopt.
- `entries/main-menu/original-game/` is the sole ownership gate before the menu (`launch.ts`
  redirects owed `?map=`, `?relay=` or `?editor` visits there). Production web builds require
  `originalGameVerified` in menu settings; dev checks only under `?originalGameCheck` (browser
  harnesses seed the flag in `scripts/browser/harness-settings.mjs` and `test-e2e/settings.ts`);
  desktop delegates to `window.desktop.originalGame` (`status()` / `pickFolder()`). Browser folder
  checks use `@open-northland/ownership` and read file heads only.
- Hand over from the menu to a game via `swapToEntry`, never by assigning `window.location`, which
  drops the browser's fullscreen grant until the next user click.

Development entries and `?debug=` flags are documented in
[`docs/DEVELOPMENT.md`](../../docs/DEVELOPMENT.md). Add a new entry only for a distinct mode, never
as a shortcut around normal UI.

## Maps and scenes

Maps resolve through `map-source/` in `@open-northland/content`; its contract holds the store's
rules and the catalogue API's address (`test/support/mock-catalogue-api.ts` mocks it in browser
tests). Translation models: `?translate-models=`, else `ON_TRANSLATE_MODEL_URL`, else
`DEFAULT_TRANSLATE_MODEL_URL` (`<sha256>.gz` blobs; `npm run build:translation-models` stages
`.cache/translate-models/pack`, and releases pin hashes append-only).

The content package's `catalog/` and the world package's `game/sandbox/` assemble the shared fallback `ContentSet`;
scenes define setup only without duplicating catalog data. Add an acceptance scene when a
player-visible mechanic benefits from it (headless check, localized menu text, browser pass — see
[`docs/SCENES.md`](../../docs/SCENES.md)).

## Presentation, HUD and graphics

- **Presentation packs:** Replacement world art enters through `src/presentation/pack.ts`, which
  re-exports the seam's types from `@open-northland/world-view` for a checkout's pack. Optional
  `src/custom/`, `vite/custom/plugins.ts` and `scripts/custom-art-policy.mjs` hooks (loaded by the
  pack seam, `src/routes.ts`, `vite.config.ts` and `check:assets` when present) never exist in this
  repo; keep the seam working and the original-art path complete without a pack.
- **In-game HUD (`src/hud/dom/`):** `src/fonts.css` owns font tokens (`--font-body`, `--font-title`,
  `--font-caps`) and `foundation.css` in `@open-northland/ui` owns shared palette, type sizes, spacing
  and states.
  New or redesigned panels start from real models/commands/content, get owner approval on a concrete
  preview before full implementation, and delete superseded legacy code/styles/tests. HUD chrome uses
  project-owned art, never original GUI art; goods, buildings and settlers use the game's sprites.

## Diagnostics

Log as the [platform contract](../platform/AGENTS.md#logging) says. Fault capture and bug reports
live in `@open-northland/client-shell` ([contract](../client-shell/AGENTS.md#diagnostics));
`main.ts` installs the route namer, then the capture, before anything else runs.

The sim exposes a single instrument slot, fanned out solely from `installSessionInstruments`.
`window.__opennorthland.perf()` returns a JSON-serializable Promise (structured-clone safe for
Playwright `page.evaluate`). Replays rebuild the entry world, discard setup enqueues already
baked into that world, and apply the command log up to the target tick.

## Structure

- `entries/`: URL modes (`anim/`, `scene/`, `sound/`, `main-menu/`, `map/`, `relay/`, `shot.ts`).
- `view/runtime/` (frame loop, game view, save and load, `world/` events and teardown) and
  `view/<feature>/` domain folders of the game's screen: `boot` (the page's first stylesheets),
  `platform` (the touch-device notice), `match-rules`, `script`, `placement`, `map-objects`,
  `map-ping`, `net`, `unit-controls`, `admin-debug`, `assistant`, `projections`.
- `hud/` and `hud/dom/`: HUD models, controllers (`match-rules/`, `highlights.ts`), and DOM panels;
  `hud/statistics/` holds the statistics window whole (reads, shell, header, `tabs/`, and the
  `chart/` it draws game time on) and the post-match summary in the result window (`result/`, its
  PNG in `result/snapshot/`), over the table of `@open-northland/ui` (`parts/`).
- `campaign/`, `net/`, `presentation/`, `assets/`: campaign progression, lobby networking helpers,
  art-pack seam, and owned UI assets.
- `film/`: a running map's films, their one line of turns and the gate that holds a rule's pass
  under its film; the player they open is `film/` of `@open-northland/client-shell`.
- `map-translation/`: on-device Bergamot translation worker, verified model cache, and UI bridge.
- `scenes/<domain>/`: acceptance setups, registry and runtime.
- `diag/`: the boot header, the session's instruments and perf probes.

Tests mirror `src/` under `test/`. A test of a lower package's module that also needs the map
editor or the app's scenes, entries, HUD or menu code stays here, beside the app code it needs
(`test/content/` and `test/catalog/` hold those of `@open-northland/content`). `test/real-content/`
is the opt-in `content` Vitest tier (`npm run test:content`), with the editor's in
`real-content/editor/`; shared helpers live in `test/support/` and `test/engines/`, the editor's in
`packages/editor-ui/test/support/`, the map and envelope fixtures and the Knowledge window's content
set in `packages/content/test/support/`, the snapshot and script fixtures in
`packages/world/test/support/`, the minimap plot and sight fixtures in
`packages/world-view/test/support/`.
`test-e2e/` runs the browser gate (`npm run test:gate`), including `test-e2e/editor-journey/`
shared with desktop tests. Keep this section a folder map, not a file inventory.

## Performance and verification

- `bench/` and shared real-map helpers compile via `tsconfig.bench.json` into package-rooted
  `dist-tsc/` (keeping `dist/` solely for Vite); `bench/net-lab*` bundles from source instead.
- Read world subsets and aggregates from snapshot indexes at the runtime seam; never rescan or clone
  the world inside HUD controls. Cache decoded assets and joins by stable inputs.
- Draw small icons as the [UI contract](../ui/AGENTS.md#small-icons) says.
- Keep viewport work screen-bounded and accumulate events across all sim steps in a display frame
  before dispatching to audio or effects.
- Unit-test pure joins, layout and table-reading functions (with minimal hand-built entities, not
  table row assertions or full scene boots). Run `npm run test:content` when touching generated map
  or IR consumers, and use the screenshot harness for human visual review.
