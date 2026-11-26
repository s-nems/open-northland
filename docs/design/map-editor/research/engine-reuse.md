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
| `data` | document schemas, `mapRulesFingerprint`, `mapLobbySlots`, `assertMapModulesFitMap`, IR row schemas |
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

Terrain is built once per `setTerrain` and redrawn by box after an edit:

- `TerrainLayer.set` (`render/gpu/terrain/terrain-layer.ts:114`) builds the whole map once per map
  (`WorldRenderer.setTerrain`, `render/gpu/world-renderer/world-renderer.ts:370`).
  `WorldRenderer.updateTerrainRegion` (`:391`, `TerrainLayer.updateRegion`, `terrain-layer.ts:168`)
  redraws an edited box: a height edit lifts the vertices in place, a ground edit re-meshes the blocks
  the box meets; `finishTerrainEdit` (`:403`) runs what reads the whole map at a stroke's end.
- It is chunked: 32 x 32 cell blocks (`TERRAIN_CHUNK_TILES`, `render/gpu/terrain/geometry.ts:19`; split in
  `buildChunks`, `:162`), kept by place in `GroundBlocks` (`ground-blocks.ts:28`) and culled per block
  (`terrain-layer.ts:239`). `BlockWriter` (`block-writer.ts:89`) meshes a block into typed arrays: a
  mesh per flat tint, then the textured pages layer by layer, up to eight pages to a mesh.
- Everything the ground shows is baked into the map document (`packages/data/src/schema/maps/terrain/file.ts:21`):
  per-triangle pattern picks `ground.a/b`, transition lanes `a1/b1/a2/b2` (`build-ground.ts:189`), height
  `elevation`, baked shading `brightness`, plus sim lanes `typeIds`, `continents`, `roughness`, `tints`.
- Whole-map derived state inside `set`: the shading lane (`render/data/terrain/hillshade.ts:38`) uploaded as
  one R8 texture, the water field (`render/data/terrain/water.ts:98`), the vertex-colour index over every
  mesh, the road layer, and the weather ground's water mask (`world-renderer.ts:375`).
- Incremental precedents: roads re-mesh only changed visible blocks (`terrain-layer.ts:201`); vertex colours
  rewrite only the changed nodes (`terrain-layer.ts:222`).

Landscape objects and decor are incremental already:

- `MapObjectLayer.add` (`render/gpu/map-objects/map-object-layer.ts:161`) rebuilds only the decor chunk an
  object falls in (2176 px squares, `:34`); `remove` (`:206`) retires one quad; tall objects go to the
  depth-sorted layer. `WorldRenderer.addMapObjects` / `removeMapObject` (`world-renderer.ts:458`, `:528`).
- A map object sprite bakes its terrain lift at load (`app/content/object-gfx/objects.ts:270`) and takes
  the brightness field, so a height or shading edit must move and reshade the sprites standing on it;
  recreating them through `add` rebuilds their whole decor chunks ([terrain-redraw.md](terrain-redraw.md)).
  `WorldRenderer.moveMapObjects` (M3-02b) redraws each one where it lies instead.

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
`packages/data/src/schema/landscape/terrain.ts:65`; `GfxPatternTransition.pointType`, `:93`), but no
engine code computes these lanes from a painted ground. This is the largest unknown in the plan.

Estimate, from structure only, for one brush stamp on a 650 x 650 map; M0-S2 measured it in
[terrain-redraw.md](terrain-redraw.md):

- The map has 422,500 cells, 1,690,000 half-cell nodes and 21 x 21 = 441 terrain blocks of up to 1024
  cells; a block holds up to 2048 base triangles and up to 4096 transition triangles.
- A stamp of radius 5 cells plus a two-cell ring for transitions and slope shading touches about 150 cells
  and 1 to 4 blocks; at the 12 vertex numbers each triangle corner pushes (`build-ground.ts:44-68`), a block
  is on the order of 100,000 numbers to rebuild.
- The full `setTerrain` rebuilds all 441 blocks, 1.07 million triangles measured, tens of millions of
  numbers, the shading lane, the water field and the weather mask. `WorldRenderer.updateTerrainRegion`
  (M3-02a) redraws only an edited box: a height edit moves its vertices in place, a ground edit
  re-meshes the blocks it reaches.
- A height stamp also moves the object sprites in the area, updates the elevation field used by picking
  and culling, and, if the map's highest lift grows, every block's bounds (`geometry.ts:118-126`).
- The minimap needs the changed cells' colours (`app/content/map/minimap-ground.ts`);
  `writeCellColoursInBox` (M3-02b) rewrites a box of them.
- The sim collision grid is a whole-map build (`world.ts:153`); keeping a sim in step per stamp would cost
  a world rebuild, so the editor should not.

## 3. Editing without running the sim

- `WorldRenderer.update` (`world-renderer.ts:573`) draws any `WorldSnapshot` with a camera; `tick` is only
  the animation clock (`render/gpu/world-renderer/frame.ts:134`). `?shot` (`app/entries/shot.ts:39`) steps a
  sim on the main thread, draws one frame and has no loop, host or HUD.
- `?scene` (`app/entries/scene/index.ts:77`) builds a sim on the main thread, serves it through
  `inlineSessionHost` (`app/session/inline-host.ts:31`) and runs the full match view. The `?map=` worker
  session takes a `paused` option (`map.ts:57`); `renderer.setPaused` (`world-renderer.ts:343`) shows the paused state.
- A built map world stands at tick 2, not 0: `runAuthoredMap` runs one placement tick
  (`app/game/world/decoded.ts:66`, `PLACEMENT_DRAIN_TICKS`, `world.ts:114`) and `buildMapWorld` steps once
  more after the harvestables (`world.ts:133`). Measured on every map of section 8.
- A snapshot that no mirror produced still works: `indexesOf` builds its indexes from the entity list on
  first read (`packages/sim/src/inspect/snapshot-indexes.ts:272`), so a hand-made snapshot can be drawn.
- Weather and decor animate on `tick + alpha`; a sim that never steps freezes them. The water clock
  uses UI time. To show weather as a match does, the editor feeds its own presentation clock as `tick`.
- Basis: the shot pattern (own frame loop, `WorldRenderer` directly, no `game-view.ts`, which is 1762
  match-specific lines). Authored buildings and settlers are sim entities only after their setup commands
  and a step. Section 8 measures the options; the placement ghost (`world-renderer.ts:876`) draws one
  building, signpost, flag, gate or wall line (`render/gpu/placement/ghost.ts:32`), never a settler, an
  animal or a vehicle.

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
- The fingerprint is `mapRulesFingerprint` of terrain and script only, headers, labels, materials and
  picks stripped (`packages/data/src/map-format/fingerprint.ts`); text, pictures and voices are outside it. Saves check the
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
| Import archive / unpacked / entry | 256 / 512 / 128 MiB | `packages/map-import/src/limits.ts:43-45` |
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

## 8. Entities without a running sim: measured

Probe outside the repository's tracked files, in the shape of the `?map=` boot. Machine: Apple M2 Pro,
32 GB, Node 26.5.0, Chromium 158 headless through Playwright 1.65.0, muted. Other work ran on the
machine: every row names its load average; a row is the median of five to eight runs after one warm-up.
The 650 x 650 map mirrors `wielka_kolonizacja_iii_1_0` as [lane-encoding.md](lane-encoding.md) describes
(611,260 objects, passes `parseTerrainMap`); "tiled" also copies the authored units into each mirrored
tile (3,116 placed instead of 1,845).

### World build

The editor world is the authored units and the palisades, no harvestables, no script (`missions` off),
no computer seat, the observer as player. Everything else on the map (trees, stones, deposits,
chests, fields, goods on the ground) stays a static quad of `MapObjectLayer`, and the static layer is
not bound.

Node, load 18 to 12, ms:

| Map | Entities, match world / editor world | `buildMapWorldFromInputs` | Collision terrain | Editor world after the terrain |
| --- | --- | --- | --- | --- |
| `wielka_kolonizacja_iii_1_0` 450 x 550 | 43,990 / 2,356 | 1,221 | 228 | 595 |
| `lowcypustyni2` 500 x 500, most cells | 4,271 / 503 | 717 | 187 | 460 |
| `nowa_nadzieja` 250 x 250 | 37,494 / 2,694 | 543 | 62 | 245 |
| 650 x 650 | 79,713 / 2,635 | 1,543 | 332 | 707 |
| 650 x 650, tiled | 80,989 / 3,915 | 1,546 | 324 | 775 |

Chromium main thread, load 11 to 9, ms: the match world 872 on `wielka_kolonizacja_iii_1_0` and 1,396 on
650 x 650 tiled; the editor world 543 and 907.

Where the time goes (Node, load 24, ms, `wielka_kolonizacja_iii_1_0` / 650 x 650 tiled):

| Part | Depends on | ms |
| --- | --- | --- |
| `buildScriptLandscapeTerrain` (`app/content/map/script-landscape.ts:142`) | ground and landscape objects | 188 / 328 |
| `buildTerrainGraph` in the constructor (`packages/sim/src/simulation.ts:274`) | the collision terrain and the content's landscape types | 253 / 460 |
| `mapFingerprintInput` (`simulation.ts:275`) | terrain | 5 / 7 |
| `FogState` (`simulation.ts:276`), the mapless constructor | nothing large | under 1 |
| the placement tick | units, and per-world caches built from terrain and landscape objects | 136 / 216 |
| the second tick, palisades, snapshot | units | 20 / 30 |

The size of the map, not the number of units, decides the cost: `lowcypustyni2` with 489 units costs
as much to construct as `wielka_kolonizacja_iii_1_0` with 1,845. A rebuild that repeats these steps on
every unit edit stays over 300 ms on 650 x 650.

### Rebuild with the terrain reused

`SimOptions` (`simulation.ts:185`) takes `map` only, and the constructor always builds the graph from it.
The probe emulated a seam: a mapless `Simulation` given the previous build's `TerrainGraph`,
fingerprint input and a new `FogState`, then the rest of `newWorldSim`, the placement queue and the
ticks as today. The snapshot and `hashState` equal a fresh build's after eight earlier builds on the same
graph. Rebuild with an edited unit, in a Node worker thread, timed on the main thread from the edit
message to the received snapshot (load 24, ms):

| Map | Fresh build | Build with reuse | Snapshot transfer | Edit to snapshot |
| --- | --- | --- | --- | --- |
| `wielka_kolonizacja_iii_1_0` | 698 | 131 | 9 | 140 |
| 650 x 650 tiled | 1,519 | 257 | 17 | 275 |

What remains is the placement tick. A CPU profile of the reused rebuilds on 650 x 650 puts most of it
into per-world caches that the first placement builds from the terrain and the map's landscape objects,
not from the units: the walk-block mask (`packages/sim/src/systems/footprint/walk-block-mask.ts:211`,
about 70 ms a rebuild), the landscape block counts (`packages/sim/src/systems/landscape/view.ts:469`,
`countAuthored`, about 45 ms) and the route regions (`systems/footprint/route-regions.ts:388`, about 30 ms).
They are keyed by world. Seeding them from a base kept with the graph is a second seam; its saving is an
estimate from the profile, not a measurement. Palisades are commands (`app/content/map/palisades.ts:68`),
so they can join the placement tick and drop the second one (20 to 30 ms).

What the reused parts depend on, so what invalidates them:

- The collision terrain: the ground, height, water and the landscape objects (`buildScriptLandscapeTerrain`
  bakes object collision into it). A unit edit keeps it; a terrain or object edit rebuilds it.
- The `TerrainGraph`: the collision terrain and the content's landscape types. It also mirrors the
  world's roads (`syncRoads`, `extendRoads`, `nav/terrain/graph.ts:280`, `:305`) and their walking
  resistance, so a graph handed to a new world must drop the previous world's road mirror. A road edit is
  a terrain edit.
- The per-world caches of the second seam: the same as the collision terrain.

### Drawing a never-stepped world

The editor world, built once and drawn by `WorldRenderer.update` without a step, draws correctly in
Chromium on `wielka_kolonizacja_iii_1_0`, `boso_przez_swiat`, `mroczny_swiat` and 650 x 650: buildings
with authored building bodies, settlers in seat colours, ghosts at half opacity (behaviour flag 16384),
herds, livestock, ships, carts and catapults, trees and decor from the static layer. One difference from
the match world: palisades drawn as static quads show as single stakes, not a joined wall, so the editor
world spawns them (`spawnMapPalisades`). The first `update` over a view costs 10 to 300 ms while
textures bind, later ones 1 to 9 ms. Drawing the same snapshot with one settler moved or deleted costs
7 to 13 ms on the editor world and 13 to 46 ms on the match world, whose indexes rebuild from 14,000 to
81,000 entities. The editor world's snapshot is 0.9 to 1.4 MB as JSON.

### What the editor route can import

Static runtime imports, followed with the bundler (dynamic imports and asset queries left out):

| Module | Files | Match state it reaches |
| --- | --- | --- |
| `view/params.ts` | 1 | none |
| `i18n/index.ts` | 78, all seven catalogues (about 41,000 lines, which the menu loads already) | none |
| `diag/index.ts` | 101 | `diag/session.ts`, a slot that stays null (`:54`) until an entry calls `setDiagGameSession`; `session/worker/stall-watch.ts`, no module state |
| `content/ir/load.ts`, `content/ir/rows.ts`, `presentation/pack.ts`, `view/picking.ts`, `view/weather-feed.ts`, `content/map/minimap-ground.ts`, `view/map-objects/static-layer.ts`, `content/audio/sound-driver.ts` | 1 to 14 each | none |
| `content/map/loader.ts`, `content/map/terrain.ts`, `content/object-gfx/objects.ts`, `content/animal-gfx/`, `content/map/ground-waves.ts`, `content/sprite-sheet/`, `content/building-gfx/authored.ts`, `content/vertex-palette.ts`, `content/real-content.ts`, `game/world/`, `content/map/script-landscape.ts` | 103 to 201 | only the two `diag` files above |
| `entries/map/world.ts`, `entries/map/world-inputs.ts` | 210, 218 | pure helpers: `game/match/ai-control-policy.ts`, `view/assistant/grants.ts`, `view/runtime/save-load/codec.ts`, `@open-northland/lockstep`; no module state |
| `content/map-source/index.ts` (`mapFetch`) | 21 | `view/runtime/save-load/idb.ts`, 18 lines, no state |
| `view/camera/index.ts`, `view/runtime/world-bootstrap.ts` | 102, 189 | the settings store and through it `hud/minimap/model.ts`, `hud/ui-scale.ts`, `hud/keybindings.ts`; `world-bootstrap.ts` also installs crash capture through `view/platform/navigation-guard.ts`. Settings, not a match |
| `entries/map/boot.ts` | 929 (about 176,000 lines) | the whole match view: it re-exports `present.ts` (`boot.ts:62`), which imports `view/runtime/game-view.ts`, the match HUD, `session/`, `net/` and `@open-northland/net-client` |

So the editor route imports the leaf loaders and builders and never `entries/map/boot.ts` or anything
that re-exports `present.ts`; it assembles its own boot from the leaves, as `assembleMapWorld` does.

### Content lists for the pickers

All four come from served content through modules of the table above, with no match state.

- Sound groups: `/ir.json` `sounds.staticGroups` (`ContentIr.sounds`, `app/content/ir/rows.ts`). 233
  groups, 118 bound to `logicSoundType` ids, 119 distinct ids (1 to 119); one id names two groups and
  the later one binds it (`packages/audio/src/data/bank/bank.ts:248`). Names are the bank's own English
  handles ("Hammer Wood"); no translated name exists. The wav files play from `/sounds/<file>`.
- Vertex colours: `/terrain-palettes/vertexcolors.json` through `loadVertexPalette`
  (`app/content/vertex-palette.ts`), 256 `0xRRGGBB` entries that multiply the lit ground with 128 as the
  neutral channel (`app/view/script/tints.ts:25`). Entry 0 and 116 of the entries 1 to 255 are the
  neutral 0x808080; entries 1 to 255 hold 136 distinct values.
- House records per tribe with levels: `/ir.json` `buildingBobs` (`BuildingBobRow`, `rows.ts:84`), 366
  `[GfxHouse]` rows of tribe, type, level 0 to 4 and `editName`, for tribes 1, 2, 3, 4, 5 and 7; the
  `editName` is the name a map's `sethouse` uses. Some tribe, type and level triples repeat (two
  "viking farm" rows at level 0). Display names come from `catalog/building-i18n.ts` and the
  original-names overlay (`app/content/gui/original-names.ts`).
- Landscape sizes: the size a `SetLandscape` takes is capped at the lower of the graphic's
  `maxValency` (`landscapeGfx`, `LandscapeGfxRow`) and its logic type's (`landscape`,
  `LandscapeTypeRow`, `rows.ts:204`) ([MISSIONS.md](../../../formats/MISSIONS.md)); all 866 graphics carry
  both. The cap is 1 for 650 graphics, 3 for 47, 4 for 21, 5 for 132 and 100 for 16.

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
- `render` grows a region update: a height edit moves the vertices and the object quads in the box where
  they lie, a ground edit rebuilds the blocks the box touches; both upload the changed shading rows and
  update the water field and weather mask in the box ([terrain-redraw.md](terrain-redraw.md)).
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
- Entities drawn from a real world build cost a sim build per entity edit; section 8 measures it and the
  reuse that brings it down.

## What to measure

- Terrain and landscape object redraw, per map and per stamp: measured in
  [terrain-redraw.md](terrain-redraw.md).
- `JSON.stringify`, `mapRulesFingerprint`, gzip and the IndexedDB and desktop commit of a full pack.
- Frame time of the editor view at full zoom-out on 650 x 650, with weather on.

## Open questions for the owner

1. May the root persisted-state rule get an exception for map documents with their own version, so map
   schemas stop following `IR_VERSION`?
2. Is a headless `packages/editor` plus a thin `app/entries/editor/` acceptable as "its own package", or
   must the interface live in the package too (which then needs a UI package extracted from app)?
3. What is the largest map size the editor must support, given the 64 MiB local document limit?
4. Should a networked game carry briefing pictures and voices, or is "words only" the rule for editor maps?
5. Should the editor draw a custom-art pack's world, or always the original art?
6. Answered by section 8 and PLAN.md M2-08: authored units are drawn from a rebuilt sim, one owner of
   entity state, with a cursor ghost or marker until the rebuilt snapshot arrives.
