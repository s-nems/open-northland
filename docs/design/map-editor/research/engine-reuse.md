# Map editor: what the engine already offers

Facts read from the code at the commit this file was written on, for planning the editor described in
`../SPEC.md`. Paths are relative to the repository root; `app/` means `packages/app/src/`,
`render/` means `packages/render/src/`. Numbers marked "estimate" come from code structure or file
sizes, not from a measurement.

## 1. World assembly

How `?map=<id>` becomes a drawn world today:

- `app/routes.ts:66` sends `?map=` to `app/entries/map.ts:26` (`renderMap`), which starts a sim worker
  (`map.ts:50`, `entries/map/sim-worker.ts`) and calls `assembleMapWorld` (`entries/map/boot.ts:221`).
- Documents: `mapFetch(mapId)` (`boot.ts:250`) picks the fetch that serves `/maps/<id><suffix>`, shipped
  or installed. The five loaders in `app/content/map/loader.ts:31-139` fetch and validate with the
  `@open-northland/data` schemas (`parseTerrainMap`, `MapScript`, `MapMeta`, `MapStrings`, `MapBriefing`).
- Static view inputs: `terrainSceneFor` (`boot.ts:263`, `app/game/world/demo.ts:51`) wraps render's
  `terrainMapToScene` (`render/data/scene/terrain-scene.ts:71`); `makeElevationField` (`boot.ts:266`).
- Content: `loadIr()` and `loadLocalizedRealContent` (`app/view/runtime/world-bootstrap.ts`), the sprite
  sheet (`app/content/sprite-sheet/`), ground pages `loadRealTerrain` (`app/content/map/terrain.ts:78`).
- Sim world, built in the worker while art loads (`boot.ts:306`): `buildMapWorldFromInputs`
  (`entries/map/world-inputs.ts:49`) then `buildMapWorld` (`entries/map/world.ts:117`): collision grid
  from the map and IR (`world.ts:153`, `app/content/map/script-landscape.ts:142`), authored placements
  (`app/game/world/decoded.ts:30`, `authored-placements.ts:115`), session rules, AI seats, harvestables,
  fields, chests, ground goods, palisades and bushes, then one `sim.step()` to drain the placement
  commands (`PLACEMENT_DRAIN_TICKS`, `world.ts:114`).
- Renderer: `createWorldRenderer` (`boot.ts:347`, `world-bootstrap.ts:53`), `setTerrain`, then map objects
  `loadMapObjects` (`boot.ts:360`, `app/content/object-gfx/objects.ts:153`), ambient creatures, shore waves
  (`boot.ts:379`). `presentMapWorld` (`entries/map/present.ts:103`) binds the static layer, prepares the
  script's landscape sprites (`present.ts:176`) and starts the match view (`present.ts:240`).

Which package owns what:

| Package | Owns for this path |
| --- | --- |
| `data` | document schemas, `mapDocumentsFingerprint`, `mapLobbySlots`, `assertMapModulesFitMap`, IR row schemas |
| `sim` | `Simulation`, `halfCellMapFromCells`, `restoreSimulation`, landscape placements, snapshot indexes |
| `render` | `terrainMapToScene`, elevation and brightness fields, `WorldRenderer`, terrain texture types, atlas loading |
| `map-import` | archive conversion, `mapsIndexEntry` (`index-entry.ts:25`), `mapFiles` (`files.ts:26`), minimap |
| `app` | every join of documents to IR and every spawn: `content/map`, `content/ir`, `content/object-gfx`, `content/sprite-sheet`, `game/world`, `game/sandbox`, `game/match`, `entries/map/world*.ts`; content URLs; the map store; the presentation pack |

An editor mode would need from app internals: the five loaders and `mapFetch`, `loadIr` and the
`ContentIr` row view (`app/content/ir/rows.ts`), `loadRealTerrain`, `resolveSpriteSheet`, `loadMapObjects`,
`loadAmbientCreatures`, `loadGroundWaves`, `loadMinimapCellColours`, `createWorldRenderer`, the
presentation pack, the camera controller and picking, the HUD DOM parts and CSS, i18n, the installed-map
store, and, to draw authored buildings and settlers, `buildMapWorld` with its session inputs.

That world-assembly code is entangled with the shell: `game/sandbox/content/catalog/jobs.ts` and
`game/sandbox/worker-slots.ts` import `i18n`, `game/sandbox/content/index.ts` imports `content/settler-gfx`,
`game/match/session-url.ts` imports `view/params.ts`, `entries/map/world.ts:53` imports
`view/assistant/grants.ts`, and most files log through `diag`. `game/world`, `game/sandbox`, `game/match`,
`game/map`, `content/map` and `content/ir` hold about 11,000 lines. The content URL prefix is a build-time
define (`app/content/url.ts:1`) and the pack is found by `import.meta.glob` relative to app
(`app/presentation/pack.ts:40`), so neither can be resolved from another package. A `packages/editor`
that imports any of this while app imports the editor is a cycle. See "Proposed package layout".

## 2. Rendering a changing map

Terrain is built once per `setTerrain`:

- `TerrainLayer.set` (`render/gpu/terrain/terrain-layer.ts:110`) destroys every mesh and rebuilds the
  whole map. The renderer says "Call once per map, and again after a terrain edit"
  (`render/gpu/world-renderer/world-renderer.ts:355`).
- It is chunked: 32 x 32 cell blocks (`TERRAIN_CHUNK_TILES`, `render/gpu/terrain/geometry.ts:13`; split in
  `buildChunks`, `:103`), one mesh per texture page per paint layer per block, culled per block
  (`terrain-layer.ts:295`). The per-block callback exists, but no public call rebuilds one block.
- Everything the ground shows is baked into the map document (`packages/data/src/schema/maps/terrain/file.ts:21`):
  per-triangle pattern picks `ground.a/b`, transition lanes `a1/b1/a2/b2` (`build-ground.ts:129`), height
  `elevation`, baked shading `brightness`, plus sim lanes `typeIds`, `continents`, `roughness`, `tints`.
- Whole-map derived state inside `set`: the shading lane (`render/data/terrain/hillshade.ts:38`) uploaded as
  one R8 texture, the water field (`render/data/terrain/water.ts:98`), the vertex-colour index over every
  mesh, the road layer, and the weather ground's water mask (`world-renderer.ts:359`).
- Incremental precedents: roads re-mesh only changed visible blocks (`terrain-layer.ts:182`); vertex colours
  rewrite only the changed nodes (`terrain-layer.ts:278`).

Landscape objects and decor are incremental already:

- `MapObjectLayer.add` (`render/gpu/map-objects/map-object-layer.ts:161`) rebuilds only the decor chunk an
  object falls in (2176 px squares, `:34`); `remove` (`:206`) retires one quad; tall objects go to the
  depth-sorted layer. `WorldRenderer.addMapObjects` / `removeMapObject` (`world-renderer.ts:458`, `:528`).
- A map object sprite bakes its terrain lift at load (`app/content/object-gfx/objects.ts:270`) and takes
  the brightness field, so a height or shading edit must recreate the sprites standing on it.

Static input versus snapshot: terrain, landscape objects (trees, stones, deposits, decor, effects), shore
waves and ambient creatures come from the map document. Buildings, settlers, animals, vehicles, fields,
chests, palisades, fog, roads and weather regions come from the sim snapshot; harvestable objects start as
static quads and hand over to their sim entity once worked (`app/view/map-objects/static-layer.ts`).

Runtime change that exists today:

- `SetLandscape` edits sim landscape placements and collision; the event `missionLandscapeChanged` makes
  `bindScriptLandscapes` (`app/view/script/landscapes.ts:18`) read `host.landscapeEdits()` and add or remove
  sprites. Those sprites are templates prepared at load for exactly the type, point and level combinations
  the script names (`app/content/map/script-landscape-sprites.ts:13`).
- `SetVertexColor` reaches `applyTerrainVertexColors` (`app/view/script/tints.ts:362`, `world-renderer.ts:410`).
- Nothing changes ground patterns, transitions, height or brightness at runtime.

Reuse for brushes: the object add/remove path and the tint path fit object and tint brushes, with sprites
made on demand (`loadMapObjects` over a one-placement list, as the script templates do). Ground, height and
water brushes need a new region rebuild in render. The editor also needs new code that derives what the
map files store as final values: transition picks, baked shading, `typeIds`, `continents`, `roughness`.
The IR carries the inputs (`GfxPattern.editGroups` and `logicType`,
`packages/data/src/schema/landscape/terrain.ts:59`; `GfxPatternTransition.pointType`, `:87`), but no
engine code computes these lanes from a painted ground. This is the largest unknown in the plan.

Estimate, from structure only, for one brush stamp on a 650 x 650 map:

- The map has 422,500 cells, 1,690,000 half-cell nodes and 21 x 21 = 441 terrain blocks of up to 1024
  cells; a block holds up to 2048 base triangles and up to 4096 transition triangles.
- A stamp of radius 5 cells plus a two-cell ring for transitions and slope shading touches about 150 cells
  and 1 to 4 blocks; at the 12 vertex numbers each triangle corner pushes (`build-ground.ts:44-68`), a block
  is on the order of 100,000 numbers to rebuild.
- Today the only path is the full `setTerrain`: all 441 blocks, about 1.3 million triangles at one overlay
  per cell on average, tens of millions of numbers, the shading lane, the water field and the weather mask.
- A height stamp also recreates the object sprites in the area and their decor chunks, updates the
  elevation field used by picking and culling, and, if the map's highest lift grows, every block's bounds
  (`geometry.ts:118-126`).
- The minimap needs the changed cells' colours (`app/content/map/minimap-ground.ts`).
- The sim collision grid is a whole-map build (`world.ts:153`); keeping a sim in step per stamp would cost
  a world rebuild, so the editor should not.

## 3. Editing without running the sim

- `WorldRenderer.update` (`world-renderer.ts:573`) draws any `WorldSnapshot` with a camera; `tick` is only
  the animation clock (`render/gpu/world-renderer/frame.ts:134`). `?shot` (`app/entries/shot.ts:39`) steps a
  sim on the main thread, draws one frame and has no loop, host or HUD.
- `?scene` (`app/entries/scene/index.ts:77`) builds a sim on the main thread, serves it through
  `inlineSessionHost` (`app/session/inline-host.ts:31`) and runs the full match view. The `?map=` worker
  session takes a `paused` option (`map.ts:57`); `renderer.setPaused` (`world-renderer.ts:343`) shows the paused state.
- A built map world already stands at tick 1, not 0, because of the placement step (`world.ts:114`).
- A snapshot that no mirror produced still works: `indexesOf` builds its indexes from the entity list on
  first read (`packages/sim/src/inspect/snapshot-indexes.ts:272`), so a hand-made snapshot can be drawn.
- Weather and decor animate on `tick + alpha`; a sim that never steps freezes them. The water clock
  uses UI time. To show weather as a match does, the editor feeds its own presentation clock as `tick`.
- Basis: the shot pattern (own frame loop, `WorldRenderer` directly, no `game-view.ts`, which is 1762
  match-specific lines). Authored buildings and settlers are sim entities only after their setup commands
  and a step; the editor either rebuilds a world on an entity edit, draws entities from a snapshot it makes
  from the documents, or shows them through the placement ghost (`world-renderer.ts:876`) while editing.

## 4. Storage of own maps

Where maps live:

- Web: one IndexedDB `open-northland-installed-maps` with stores `records` and `files`
  (`app/content/map-source/storage.ts:9`, `:73`); a file key is `<mapId><suffix>`, a retained import source
  `source:<entryId>`. One transaction commits a pack. No OPFS is used.
- Desktop: the shell's profile `maps/` directory, manifest `installed.json` version 2, immutable generation
  folders, one atomic manifest replace per commit (`packages/desktop/src/maps/store.ts:21-26`, `:123`), over
  the `window.desktop.maps` IPC (`storage.ts:129`). Saves stay in the page's IndexedDB on both.
- Files per map (`app/content/map-source/files.ts:13`): `.json`, `.meta.json`, `.script.json`,
  `.strings.json`, `.briefing.json`, `.png`, plus `.pictures-<16 hex>.png` and `.voice-<lang>-<n>.wav`.
  `storedMapFetch` (`files.ts:72`) serves them as `/maps/<id><suffix>` to the normal loaders.
- Record (`app/content/map-source/installed.ts:7`, version 3): revision, mapId, entryId, fingerprint,
  `irVersion`, languages, the `maps-index.json` row with `catalog` or `user` provenance, size, suffixes.

Identity and listing:

- A map id is one token `^[a-z0-9_-]{1,128}$` (`app/content/transfer/documents.ts`, `isMapId`). A local
  import gets `entryId = user-<hash of its maps' fingerprints>` and map ids `<entryId>-<rank>`
  (`app/content/local-import/convert.ts:89-100`); a reconversion keeps them.
- The fingerprint is `mapDocumentsFingerprint` of terrain and script only, provenance stripped
  (`packages/data/src/fingerprint/json.ts:54`); text, pictures and voices are outside it. Saves check the
  sim's own `mapFingerprint` of the navigated grid (`packages/sim/src/simulation.ts:285`).
- `mergeMapSources` (`app/content/map-source/sources.ts:43`) joins the shipped index with installed records;
  a shipped id wins. A record whose `irVersion` differs from the build is stale (`sources.ts:61`) and the
  New Game list (`playableMapSources`, `sources.ts:137`) leaves it out.
- `install` refuses a `user` map without its retained source (`app/content/map-source/store.ts:149`); the
  source is an archive or folder input (`app/content/local-import/input.ts:9`) with a `user-` entry id
  (`source.ts:32`), and a stale map is rebuilt from it (`app/content/local-import/install.ts:44`).

Limits:

| Limit | Value | Where |
| --- | --- | --- |
| Relay blob, compressed | 32 MiB | `packages/net-protocol/src/limits.ts:52`, `documents.ts:12` |
| Five JSON documents, uncompressed, local and inflate bound | 64 MiB | `app/content/transfer/documents.ts:14`, `codec.ts:31` |
| What a room sends | the five JSON documents only, no pictures or voices | `app/content/transfer/codec.ts:28` |
| Relay map cache | 4 maps, 64 MiB | `app/content/transfer/cache-store.ts:5-6` |
| Web map store budget, user maps never evicted | 512 MiB | `installed.ts:11`, `:123` |
| Desktop file / commit | 64 MiB / 512 MiB | `packages/desktop/src/maps/installed.ts:24`, `store.ts:25` |
| Desktop voice suffix | languages `pol`, `eng`, `ger`, `rus` only | `packages/desktop/src/maps/installed.ts:21` |
| Import archive / unpacked / entry | 64 / 128 / 16 MiB | `packages/map-import/src/limits.ts:41-43` |
| Import cells per map / picture | 1024 x 1024 / 16 Mpx | `limits.ts:49`, `:55` |

The terrain documents are plain JSON number arrays (`terrain/layers.ts:5`). The largest generated map
(450 x 550) is 21.3 MB raw and 2.4 MB gzipped. Estimate by linear scaling: 650 x 650 is about 36 MB raw
and 4 MB gzipped, inside both limits; a 1024 x 1024 map the importer accepts is about 90 MB raw, over the
64 MiB local document limit.

"Saved in the editor, listed in the game" needs: a store write API the editor calls (today only
`install(entryId, maps, source)`); a source kind for an editor map, which has no archive to rebuild from;
a listing row built with `mapsIndexEntry`; a fingerprint and revision per save; the files above with
generated `.png`; a decision on staleness, since an IR bump would otherwise hide every editor map; and
ids that never collide with shipped or catalogue ids. Autosave writes the whole pack per commit on both
platforms.

## 5. Main menu and UI reuse

- The menu is DOM. `renderMainMenu` (`app/entries/main-menu/index.ts:99`) builds screens from `MAIN_NAV`
  (`model.ts:37`, `mainNavFor` `:49`) through `navButton` (`index.ts:46`) and `screenFor` (`:191`); a mode
  starts with `swapToEntry` (`index.ts:162`, `app/launch.ts:94`). An editor button needs a nav id, copy in
  every catalogue, a route, membership in `CHECKED_ROUTES` (`app/view/platform/original-game-check.ts:38`)
  and the leave guard's game routes (`app/view/platform/navigation-guard.ts:32`), and the touch notice
  (`app/view/platform/device-notice.ts`).
- The UI is mixed: menu, windows and panels are DOM (`app/hud/dom/`); the minimap is Pixi with a bake
  worker (`app/hud/minimap/`); world overlays (placement wash, selection) are render layers.
- Styles: `app/fonts.css` (type tokens `--font-body`, `--font-title`, `--font-caps`),
  `app/hud/dom/foundation.css` (10,263 lines: palette, sizes, spacing, states), `app/hud/dom/theme.css`,
  menu sheets under `app/entries/main-menu/`. Chrome art: `app/assets/ui/foundation/` (`surface.png`,
  `icons.png`, `notices.png`, `runtime.json`), `cursors/`, `minimap/`, `mission-book/`.

| Need | Component | Path |
| --- | --- | --- |
| DOM plane, scale | `mountHudDomRoot`, `createHudPlane` | `app/hud/dom/root.ts:30`, `:61` |
| Framed window | `createHudWindow` | `app/hud/dom/window.ts:42` |
| Dialog, confirm | `openSystemDialog`, `createHudConfirm`; `menuConfirm` | `app/hud/dom/system/confirm.ts:21`, `:143`; `app/entries/main-menu/confirm.ts:15` |
| Buttons | `button`, `createRoundButton` | `app/hud/dom/parts/dom.ts:21`, `round-button.ts:54` |
| Tabs, segmented, switch | `createCategoryTabs`, `createSegmented`, `createSwitch` | `parts/category-tabs.ts:22`, `segmented.ts:54`, `switch.ts:9` |
| Lists, pickers | `dropdownControl`, `createLedger`, `createMeterRow`, `createCounter` | `parts/dropdown.ts:107`, `ledger.ts:49`, `meter-row.ts:42`, `counter.ts:83` |
| Text input, search | `quietTextField`, name search | `parts/text-field.ts:6`, `name-search.ts` |
| Tooltips | `attachTipLayer`, `setTip`, `createTooltip` | `parts/tip-layer.ts:38`, `dom.ts:77`, `app/view/tooltip.ts:39` |
| Section, screen head | `createSection`, `screenHead` | `parts/section.ts:10`, `app/entries/main-menu/screen-head.ts:6` |
| Pictures | `createStaticPictures` | `app/hud/dom/static-picture.ts:39` |
| Seat controls | tribe, colour, select, seat mode | `app/entries/main-menu/lobby-controls/` |

Most parts depend only on `parts/dom.ts`; `dropdown.ts` also reads `hud/hotkeys.ts` and `good-art.ts`,
`stock-browser.ts` and `choice-window.ts` read i18n and game art.

## 6. Camera and input

- Pure helpers: `screenToHalfCell` and `screenToCell` (`render/data/projection/iso.ts:69`, `:104`),
  `cameraViewport`; `panCamera`, `zoomCameraAt`, `clampCameraToBounds` (`app/view/camera/pan-zoom.ts:142`,
  `:207`); `cameraCenteredOnTile` (`app/view/camera/frame.ts:16`); `screenToWorld` and the elevation-aware
  `worldToTile` (`app/view/picking.ts:68`, `:87`).
- The DOM controller `createCameraController` (`app/view/camera/controller.ts:125`) takes a canvas, a camera,
  a resolution reader, key bindings and input settings. It reads `hud/hotkeys.ts`, `hud/keybindings.ts`
  and the cursor confine, and the scene entry already uses it outside a match.
- Picking: entity hits over `renderer.drawnItems()` (`world-renderer.ts:895`) with `pickTopAt`,
  `pickNearestAt`, `pickInRect` (`app/view/picking.ts:189-279`); landscape object hits through
  `mapObjectPixelHit` (`render/gpu/map-objects/map-object-pick.ts:30`). Hover cards (`app/view/world-hover.ts:91`)
  and `app/view/unit-controls/` are match-specific.
- A brush outline can use the placement overlay (`world-renderer.ts:848`), which washes node diamonds.

All of this is reusable outside a match; it lives in app, so only code inside app can import it.

## 7. Contract conflicts and changes

- Root `AGENTS.md` "Persisted state": formats are replaced, never migrated. The spec promises that each
  release migrates maps of the previous one. Needs a root contract exception for map documents, with its
  own document version.
- `packages/data/AGENTS.md`: any schema change bumps `IR_VERSION`, and map schemas sit under it. Installed
  maps go stale on that bump (`sources.ts:61`) and are rebuilt from their retained source; an editor map has
  none. Either the editor document becomes its own retained source with a migration step, or map documents
  get a version independent of `IR_VERSION`.
- Installed record v3, local source v1 and the desktop manifest v2 change shape for an editor source kind;
  the desktop contract says the app owns the record schema and the shell validates IPC shapes, so both sides
  change in one commit.
- `packages/app/AGENTS.md`: app is the only package allowed to host both a simulation and a renderer, and
  `Simulation` may be constructed only by listed hosts (`biome.json:41-50`). An editor host goes on that list;
  a separate package must not hold both.
- Route rules: reach the mode only through a `routes.ts` thunk; a static import of the editor anywhere in
  the shell puts it into the first download (the bundle report shows it but does not block it).
- HUD rules: a new panel's design is approved by the owner in a preview before it is built;
  `foundation.css` is the one source of palette and states; chrome is the project's own art. UI strings go
  into every catalogue at once.
- Custom-art fork seams: `PresentationPack` (`app/presentation/pack.ts:20`) loads terrain and map objects for
  a whole map. Drawing a pack's world in the editor needs a per-object sprite call and region rebuilds; any
  change to that interface breaks the fork on its next merge and is named in the commit. The editor gets the
  pack from app, since only app can resolve it.
- Map format: `typeIds` are numeric IR landscape ids and placements are positional (`terrain/file.ts:16-19`,
  `layers.ts`), which the spec's rebuilt format replaces with names and stable ids.

## Proposed package layout

- `packages/editor` (new), headless: the map document model with sub-maps, edit commands and undo, the
  derived lanes (transitions, shading, `typeIds`, `continents`, `roughness`), validation, and save and export
  serialization through `map-import` (`mapFiles`, `mapsIndexEntry`, minimap). Depends on `data`,
  `map-import`, `@open-northland/render/data` (pure projection and scene types) and `sim` types. No DOM, no
  Pixi, so it tests in Node. It declares the IR rows it reads as its own narrow types; app's `ContentIr`
  satisfies them structurally.
- `app/entries/editor/` (new route `editor` in `routes.ts`): the DOM interface built from `hud/dom/parts`,
  the frame loop, `WorldRenderer`, camera controller and picking, content loading, and store writes through
  `content/map-source`. It imports `@open-northland/editor`; nothing in the shell imports it statically.
- Direction: app -> editor -> data, map-import, render/data, sim (types). The editor never imports app, so
  there is no cycle and nothing moves out of app for the first version.
- `render` grows a region update: rebuild the blocks a cell box touches, upload the changed shading rows,
  update the water field and weather mask in the box, recreate object sprites standing in it.
- `content/map-source` grows a write path and a source kind for editor maps.
- Only when a second caller proves it: move world assembly (`game/world`, `game/sandbox`, the pure joins of
  `content/map` and `content/ir`) into a package, and the HUD DOM parts with `foundation.css` into a UI
  package. Both untangle i18n, diag and view imports first.

## Risks

- No transition, shading, continent or roughness solver exists; an imported map's look depends on picks
  the original's tools made. Painting next to them must reproduce plausible results, and the rules are not
  documented in the IR beyond group names and point types.
- Without a region rebuild, a brush stroke falls back to a whole-map `setTerrain`.
- Editor maps go stale on every `IR_VERSION` bump unless the identity and migration design changes.
- A 650 x 650 map's documents are tens of MB of JSON; parse, fingerprint and IndexedDB writes per autosave
  may stall the main thread.
- Pictures and voices never travel through a room, so a networked player sees a map without them.
- Desktop voice files accept four languages only; a voice in any other language is refused by the shell.
- A pack-drawn world (custom art) needs interface changes the fork must follow.
- Entities drawn from a real world build cost a sim build per entity edit on large maps.

## What to measure

- Full `TerrainLayer.set` on the largest real maps and a synthetic 650 x 650: CPU ms, GPU upload, memory.
- One block rebuild with the batcher, and a stamp's total at radius 1, 5 and 16 cells.
- `loadMapObjects` and decor chunk rebuild for a region; whole-map object load.
- `buildMapWorld` and `resolveAuthoredPlacements` on a 650 x 650 map, to decide how entities are drawn.
- `JSON.stringify`, `mapDocumentsFingerprint`, gzip and the IndexedDB and desktop commit of a full pack.
- Frame time of the editor view at full zoom-out on 650 x 650, with weather on.

## Open questions for the owner

1. May the root persisted-state rule get an exception for map documents with their own version, so map
   schemas stop following `IR_VERSION`?
2. Is a headless `packages/editor` plus a thin `app/entries/editor/` acceptable as "its own package", or
   must the interface live in the package too (which then needs a UI package extracted from app)?
3. What is the largest map size the editor must support, given the 64 MiB local document limit?
4. Should a networked game carry briefing pictures and voices, or is "words only" the rule for editor maps?
5. Should the editor draw a custom-art pack's world, or always the original art?
6. Are authored settlers and buildings drawn from a rebuilt sim, or from editor-made snapshots without
   one, accepting small differences until the author saves?
