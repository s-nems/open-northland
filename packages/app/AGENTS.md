# App package contract

`packages/app` is the browser shell. It translates input into sim commands, advances a
`@open-northland/lockstep` session driver from the frame loop, and feeds snapshots and events to
render, audio, and the HUD. For `?map=` and `?relay=` a worker owns the simulation, session driver
and clock while the main thread owns the mirror, renderer and HUD. It is the only package allowed to
host both a simulation and a renderer; audio may use pure `@open-northland/render/data` projection
helpers.

The root [`AGENTS.md`](../../AGENTS.md) applies. Map editor UI rules live in
[`src/editor/AGENTS.md`](src/editor/AGENTS.md).

## Boundaries

- Browser APIs, I/O, wall-clock time, and presentation floats belong here, not in `sim`.
- Below the app sit `@open-northland/platform` (browser and shell facts, the log ring),
  `@open-northland/i18n` (interface text) and `@open-northland/ui` (DOM controls, windows, the HUD
  plane and `foundation.css`). `src/` layers above them, lowest first: `catalog`, `content`, `game`,
  `session`, `hud`, `view`, `entries`. `biome.json` refuses an upward import out of the layers below `hud`, any import of `editor/`
  but those of `entries/editor.ts` and the lazy one of `entries/main-menu/catalogue/local-import.ts`, and an editor import of `entries/`, `scenes/` or the launcher.
- The sim runs single-threaded and synchronous in its worker; the renderer stays on the main thread
  and interpolates the mirror. Worlds cross `postMessage` as per-tick deltas of written components
  after an initial (or touched-log-overflow) full rebuild; `SharedArrayBuffer` is not used.
- Submit live session commands through the session driver's `submit()` (seat or admin envelope) and
  pre-tick setup through `sim.enqueueSetup()`. Tempo and pause are session clock operations, not
  loop fields. Never mutate live component stores from UI or renderer glue.
- The runtime reads the world exclusively through `src/session/` `SessionHost`. Per-frame reads run
  synchronously off a delta-fed `SnapshotMirror` and host facts (retaining a snapshot past the next
  tick copies its entity list). Request-shaped reads and probes return Promises of cloneable data;
  synchronous callers read via `LastAnswerCache` and include the cache version in memo keys, while
  clicks and orders await fresh answers.
- Kind subsets, per-owner entities, groups, counts and actors come from mirror-maintained indexes
  (`indexesOf`, `entitiesWith`, `groupedBy`, `countedBy` in `@open-northland/sim`; `actorsOf` and
  group readers in `game/snapshot/base.ts`), never from a per-tick walk over `snapshot.entities`.
  Indexes read per frame register in `FRAME_INDEX_READERS` (`view/projections/frame-indexes.ts`) so
  the mirror probe measures their upkeep.
- Read a building's house via `houseOf` (`game/snapshot/house.ts`). Placements carry a look, and
  building art resolves by look, never by tribe (`content/building-gfx/look-art.ts`).
- `Simulation` is constructed and typed only by hosts listed in `biome.json` (entry world builders,
  scenes, `game/sandbox/`, `game/world/`, the inline host, and `session/worker/`). The inline host
  serves scenes and tests; `entries/shot.ts` and one-off sims (such as sub-mission restore checks)
  step `Simulation` directly without a host.
- Both worker entries cap simulation lead at `leadTickLimit` (~2 display frames).
  `entries/map/sim-worker.ts` runs over loopback and slows to drawn frames.
  `entries/relay/net-worker.ts` owns `NetworkConnection`, `RelayClient` and adopted worlds, sending
  display cost (`TickCostSink` in `session/worker/serve.ts`) so the relay paces the room; when a
  hidden tab stops consuming frames, the worker steps and acknowledges on its own, buffering ticks
  until the tab returns so background timer throttling alone limits room pace.
- No relayed `Simulation` exists on the main thread. The main thread reads relay state through
  `RelayClientMirror`, each adopted world through `WorkerSession`, and matches saves by `worldId`.
- Load generated content (`/ir.json`, `/bobs/atlases.json`) through `src/content/net.ts` or
  `contentFetch`, validated with `@open-northland/data` schemas. Browser URLs (`img.src`, textures,
  audio) must wrap paths in `contentUrl(path)` (`src/content/url.ts`) so `/c/<hash>/` builds
  resolve. Checkouts without `content/` must still boot via synthetic fallback content or a clear
  unavailable state.
- Keep `main.ts` and `launch.ts` a thin URL dispatcher. Reach `entries/` only through dynamic thunks
  in `src/routes.ts`: any static `entries/` import pulls modes back into the initial bundle, and
  editor code/styles/catalogues in menu or match initial downloads fail
  `scripts/test/first-download.test.mjs`.
- Assemble worlds from the session descriptor alone, never the local seat, so relayed peers enqueue
  identical setup. `?relay=` prepares shared map boot inputs on the main thread on worker request
  and posts them to `net-worker` to build and adopt.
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

## Content, maps and scenes

`src/content/` adapts decoded data to sim, render, and audio; keep network loading separate from
pure joins so joins test headlessly.

Resolve maps through `src/content/map-source/`, joining `maps-index.json` with installed maps and
providing each map's `fetch` (installed web maps live in IndexedDB, never at network `/maps/<id>`):

- Editor records (`source: 'editor'`) store loose files without an archive, play in every build of
  their format, and count against no web storage budget.
- Only the store reads stored map files; older formats are served lifted (`served-files.ts`, covered
  in `test/content/map-source/format-rehearsal.test.ts`). Stores preserve every file accepted by
  `isMapFileSuffix` so newer-format maps stay whole.
- Editor record fingerprints, rows, languages and `editor.check` are a rebuildable cache
  (`relist.ts`); an unreadable row never hides the map.
- Bumping `INSTALLED_MAP_RECORD_VERSION` adds a `RECORD_STEPS` step and unit test. Unreadable
  records stay untouched with their files unless `reproducibleRecord` marks them rebuildable.

API and model endpoints:

- Catalogue API: `?api=`, else `ON_API_URL`, else `DEFAULT_API_URL` (override explicitly for local
  `http://127.0.0.1:8790`; `test/support/mock-catalogue-api.ts` mocks it in browser tests).
- Translation models: `?translate-models=`, else `ON_TRANSLATE_MODEL_URL`, else
  `DEFAULT_TRANSLATE_MODEL_URL` (`<sha256>.gz` blobs; `npm run build:translation-models` stages
  `.cache/translate-models/pack`, and releases pin hashes append-only).

`src/catalog/` and `src/game/sandbox/` assemble the shared fallback `ContentSet`; scenes define
setup only without duplicating catalog data. Add an acceptance scene when a player-visible mechanic
benefits from it (headless check, localized menu text, browser pass — see
[`docs/SCENES.md`](../../docs/SCENES.md)).

## Presentation, HUD and graphics

- **Presentation packs:** Replacement world art enters through `src/presentation/pack.ts`. Optional
  `src/custom/`, `vite/custom/plugins.ts` and `scripts/custom-art-policy.mjs` hooks (loaded by the
  pack seam, `src/routes.ts`, `vite.config.ts` and `check:assets` when present) never exist in this
  repo; keep the seam working and the original-art path complete without a pack.
- **In-game HUD (`src/hud/dom/`):** `src/fonts.css` owns font tokens (`--font-body`, `--font-title`,
  `--font-caps`) and `foundation.css` in `@open-northland/ui` owns shared palette, type sizes, spacing
  and states.
  New or redesigned panels start from real models/commands/content, get owner approval on a concrete
  preview before full implementation, and delete superseded legacy code/styles/tests. HUD chrome uses
  project-owned art, never original GUI art; goods, buildings and settlers use the game's sprites.
- **Graphics settings:** Expose player-facing options in shared Graphics settings with persisted
  defaults, localized labels, and a next-game hint when not live-applicable. World smoothing must
  not alter HUD text rendering.

## Diagnostics

Log through `@open-northland/platform/log` (`diag.warn(channel, message, data?)` into the bounded
ring) and never add raw `console.*` calls in app source. `reportProblem` (`diag/report/problem.ts`) routes failures to the
light bug-report flow and problem dialog (keeping the crash banner when its guard passes).

The sim exposes a single instrument slot, fanned out solely from `installSessionInstruments`.
`window.__opennorthland.perf()` returns a JSON-serializable Promise (structured-clone safe for
Playwright `page.evaluate`). Replays rebuild the entry world, discard setup enqueues already
baked into that world, and apply the command log up to the target tick.

## Structure

- `entries/`: URL modes (`anim/`, `scene/`, `sound/`, `main-menu/`, `map/`, `relay/`, `shot.ts`).
- `editor/`: map editor UI; see [`src/editor/AGENTS.md`](src/editor/AGENTS.md). Menu and match code
  build editor URLs only through `view/address/editor-address.ts`.
- `session/`: `SessionHost`, inline host, worker host (`session/worker/`), `LastAnswerCache`, and the
  save and replay file formats the hosts write (`save-files/`).
- `view/runtime/` (frame loop, game view, `world/` bootstrap/halts/events/teardown) and
  `view/<feature>/` domain folders: `address`, `platform` (the shell's window features and agent-call
  registration, free of `editor/` imports), `boot`, `settings`, `match-rules`, `graphics`,
  `accessibility`, `script`, `placement`, `map-objects`, `map-overlays`, `map-ping`, `net`,
  `unit-controls`, `admin-debug`, `assistant`, `camera`, `cursors`, `projections`.
- `content/`: loaders and pure joins (`map-source/`, `object-gfx`, `gui`, `audio`, `*-gfx`).
- `catalog/` (`ids/`) and `game/` (`sandbox/`, `snapshot/`, `map/`, `match/`, `world/`): fallback
  catalog and its ids, snapshot readers, script facts, match/seat setup, and deterministic playable
  world builders, the map world the editor previews included.
- `hud/` and `hud/dom/`: HUD models, controllers (`match-rules/`, `highlights.ts`), and DOM panels.
- `campaign/`, `net/`, `update/`, `i18n/editor/`, `presentation/`, `assets/`: campaign progression,
  lobby networking helpers, update checks, the map editor's catalogues, art-pack seam, and owned UI
  assets.
- `map-translation/`: on-device Bergamot translation worker, verified model cache, and UI bridge.
- `scenes/<domain>/`: acceptance setups, registry and runtime.
- `diag/`: problem/crash reports, the diagnostics bundle, replay diagnostics, and perf probes.

Tests mirror `src/` under `test/`. `test/real-content/` is the opt-in `content` Vitest tier
(`npm run test:content`); shared helpers live in `test/support/`, `test/engines/`, and
`test/editor/support/`. `test-e2e/` runs the browser gate (`npm run test:gate`), including
`test-e2e/editor-journey/` shared with desktop tests. Keep this section a folder map, not a file
inventory.

## Performance and verification

- `bench/` and shared real-map helpers compile via `tsconfig.bench.json` into package-rooted
  `dist-tsc/` (keeping `dist/` solely for Vite); `bench/net-lab*` bundles from source instead.
- Read world subsets and aggregates from snapshot indexes at the runtime seam; never rescan or clone
  the world inside HUD controls. Cache decoded assets and joins by stable inputs.
- Never cache small icons as one `HTMLCanvasElement` or `OffscreenCanvas` each (thousands exhaust
  macOS GPU surfaces in Chromium and drop WebGL): pack onto shared pages, hold `ImageBitmap`s and
  `close()` on eviction, or render panel thumbnails through `static-picture.ts` in `@open-northland/ui`.
- Keep viewport work screen-bounded and accumulate events across all sim steps in a display frame
  before dispatching to audio or effects.
- Unit-test pure joins, layout and table-reading functions (with minimal hand-built entities, not
  table row assertions or full scene boots). Run `npm run test:content` when touching generated map
  or IR consumers, and use the screenshot harness for human visual review.
