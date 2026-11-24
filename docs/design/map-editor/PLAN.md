# Map editor: implementation plan

The plan for building the editor described in [SPEC.md](SPEC.md) on one branch. It is the working
file for every implementing agent: read "How to work on this branch" first, then your work package.
Nothing here is implemented yet. File references were checked against the code when this plan was
written; re-check a line number before relying on it, since `main` moves daily.

## How to work on this branch

### Documents and which one wins

| Document | Holds | Wins over |
| --- | --- | --- |
| [SPEC.md](SPEC.md) | the owner's decisions | everything below |
| [FORMAT.md](FORMAT.md) | the map format (being rewritten into its final form; cite it by topic, section names may change) | RULES, GLOSSARY, mockup, research |
| [GLOSSARY.md](GLOSSARY.md) | interface words | RULES on words |
| [RULES.md](RULES.md) | rule sentences, catalogue, pickers, recipes, computer plan | mockup, research |
| [mockup/](mockup/README.md) | the approved look and interaction | research |
| `research/` | engine facts with file references ([engine-reuse.md](research/engine-reuse.md)), lane rules, encoding numbers, UX findings | nothing; facts only |
| this file | order of work, scope of each package, status | nothing about the product |

Repository contracts (root `AGENTS.md`, package `AGENTS.md` files, [TESTING.md](../../TESTING.md))
win over the design documents on engineering rules. A contract change the editor needs is a
deliverable of a package below; do not act against a contract before it lands. Report a
contradiction between documents instead of picking a side; M0-D1 and M0-D2 list the known ones.

### Branch, worktrees, commits

- All editor work lives on `feat/map-editor` and reaches `main` once, by fast-forward after the
  owner's explicit go (M10-06). Nobody merges it earlier or pushes any branch unless the owner asks.
- Each package runs in its own worktree on `feat/map-editor-<id>` (for example
  `feat/map-editor-m3-02`; a slash after `feat/map-editor` would clash with its ref), created from
  the current tip. Copy the two ignored instruction files into it, use the primary checkout's `.env`
  by absolute path, give it its own `node_modules` ([worktree previews](../../DEVELOPMENT.md#worktree-previews)),
  run `npx tsc --build` before the first app test, and never start `npm run dev` and
  `npm run build` together while its content is first prepared.
- Integrate: `git rebase --fork-point feat/map-editor` (it skips commits the daily rebase rewrote),
  run your checks, then `git merge --ff-only feat/map-editor-<id>` in the `feat/map-editor`
  worktree. Never merge a target into a task branch; never use `git stash` (stashes are shared).
- Conventional Commits, no scope, no AI attribution: `feat: Add terrain region rebuild`. Each
  commit builds.
- At every rebase stop list all conflicts before resolving any, and resolve each from both sides.

### Checks per kind of change

Use the matrix in [TESTING.md](../../TESTING.md#choosing-the-required-checks). For this branch:

| Change | Checks at completion |
| --- | --- |
| Design documents and mockup only | `npm run check:docs`, `npm run check` |
| `packages/editor` (headless) | standard gates (`npm run check`, `npm run build`, `npm test`) |
| Map format schemas, converters, pipeline (`packages/data/src/map-format`, `packages/map-import`, `tools/asset-pipeline`, `packages/formats`) | standard gates, `npm run test:pipeline`, `npm run test:content` |
| Game consumers of map documents (`app/content/map`, `app/entries/map`, `app/game/world`, menu, lobby, mission window) | standard gates, `npm run test:content` |
| Room transfer, session worker, sim save | standard gates, `npm run test:slow`, and with content `ON_RELAY_PARITY=on npm run test:content` |
| Desktop store or IPC (`packages/desktop/src/maps`) | standard gates, `npm run test:desktop` |
| Routes, the original-game check, the leave guard | standard gates, `npm run test:gate` |
| A new or changed GL program | standard gates, `npm run test:shaders` |
| Anything player-visible | the above plus a running preview and a human review step |

During iteration run only the affected test files (`npx vitest run --project='!content' <paths>`).
Run `npm run check:assets` before committing any binary. Report every failure, test counts and any
check you could not run.

### Previews

- Port `5173` belongs to the primary checkout. Pick a free port in `5174-5199` with
  `npm run dev:ports`, run `npm run dev -- --port <port>` from your worktree root, then
  `npm run dev:verify -- 'http://127.0.0.1:<port>/?editor=magiczny_las'` (`?map=magiczny_las`
  until M2-02 adds the route). Open that URL, read the console, exercise the change, and report the
  clickable URL, the branch and what a human still has to judge.
- Track every server you start (PID, port, log) and stop all of them before you finish, failed
  attempts included; confirm with `npm run dev:ports`. Keep one running only when the owner asks.

### Browsers

- Every Chromium or Electron you launch is muted (`--mute-audio`), headless unless you measure GPU
  time or the owner asks to watch, with `fullscreen=off` in the URL. Launch Playwright with
  `channel: 'chromium'` (the default headless shell can hang on WebGL) and a watchdog in the script.
- One browser per session, reused. Headed runs follow the local instructions for window placement
  and focus; never minimize a measuring browser. Seed the original-game flag through
  `scripts/browser/harness-settings.mjs`.

### Pictures

- Reuse the game's UI art first (`packages/app/src/assets/ui/foundation/`, cursors, minimap frame).
  Goods, buildings, settlers, objects and animals show the game's own sprites, never generated ones.
- Missing chrome (tool icons, empty-state and recipe pictures, mouse glyphs, place and group marks)
  is generated with the OpenAI image API under the local instructions' API access rules (the key
  goes only into the generating process). Generate a bounded batch for the part you build, show it
  to the owner, commit only approved pictures and add each to the reviewed list in
  `scripts/check-repository-assets.mjs`.

### Reporting and marking a package done

- Report in the owner's language: what changed (files), checks run with counts, measurements with
  the scenario and machine, the preview URL, open questions, and anything you found outside your
  scope (as a candidate, not a fix).
- In your last commit before integration, update your package's row in the status table below:
  `done <short sha>`, or `partial` with the remaining work rewritten into the package text, or
  `blocked: <reason>`. Touch only your own row; rows are one line each so parallel edits do not
  collide.
- A spike writes its numbers into its "Result" line under "Risks and spikes" and says whether the
  plan changes. If it changes, stop and ask the owner before later packages build on it.

## Staying mergeable with main

`main` took about 2,000 commits in the 30 days before this plan. Paths this branch touches, by
commits on `main` in those 30 days: `app/src/i18n/catalogs` 276, `sim/src/save` 99,
`app/src/entries/main-menu` 68, `render/src/gpu/world-renderer` 64, `hud/dom/foundation.css` 58,
`app/src/entries/map` 45, `IR_VERSION` 19 bumps, `render/src/gpu/terrain` 10, `map-import/src` 6,
`app/src/game/world` 6, `app/src/content/map` 6, `data/src/schema/maps` 5, `content/map-source` 4,
`desktop/src/maps` 0, `app/src/routes.ts` 0.

- **Cadence.** `feat/map-editor` is rebased onto `main` once a day, by one agent, at a moment when
  no package is being integrated. After that rebase run the standard gates (plus `test:content` once
  M1-04 has landed) and fix what broke before new packages integrate. Packages in flight pick up the
  new tip with `git rebase --fork-point feat/map-editor`.
- **New files over shared files.** The editor lives in `packages/editor` and
  `packages/app/src/entries/editor/`; its strings in its own lazily loaded catalogue (M2-02); its
  styles in its own sheet that reads `foundation.css` tokens. A shared file (menu, routes, i18n
  catalogues, `foundation.css`, `world-renderer.ts`) gets the smallest edit in a commit of its own,
  so a rebase conflict is one hunk.
- **Port main's map changes on every rebase.** Before resolving, list `main`'s new commits that
  touch `packages/data/src/schema/maps`, `packages/data/src/missions`, `packages/data/src/map-modules`,
  `packages/map-import`, `tools/asset-pipeline/src/stages/maps`, `app/src/content/map`,
  `app/src/entries/map` and `app/src/game/world`. A new field, opcode, module or test fixture there is
  carried into the v1 format in the rebase, never dropped.
- **The format switch never leaves the branch red.** M1 switches one document at a time, converter,
  loader, consumers and fixtures together (M1-04, M1-05, M1-06), so every intermediate tip loads and
  plays every map. Game code keeps its in-memory world-build inputs; the world build lowers v1 ids
  and names to the numeric program the sim runs today, which FORMAT.md names as its principle.
- **Version numbers.** `IR_VERSION`, `SAVE_FORMAT_VERSION` (now 210), the installed-map record
  version (3) and the desktop manifest version (2) collide with `main` on every rebase that bumps
  them. Keep each bump in as few commits as possible and resolve by taking `main`'s value plus one.
  Bump the save format late (M10-01).
- **Goldens.** The format switch aims at no sim change on the corpus. A golden or state hash that
  must move (continents at load, roads, M0-S5) moves in one named commit, redone on rebase if `main`
  moved it too.

## Milestones

Each milestone ends in a state the owner can look at in a preview.

| Milestone | The owner sees |
| --- | --- |
| M0 Spikes and design closure | measured answers to the risks below; the format's open points settled; shell, Terrain and Rules mockup decisions signed off |
| M1 Format v1 and import | every map loads, looks and plays as before on the new documents; the list of maps whose outcomes changed |
| M2 Editor opens any map read-only | menu button, editor route drawing any map through the game's renderer with weather, shell, undo, save into the game's list |
| M3 Terrain | painting ground, height and water with incremental redraw on a 650 x 650 map; region tools; resize |
| M4 Objects | trees, stones, deposits, animals, fish, scatter brushes |
| M5 Players and starts | roster, tribes, colours, relations, starts with buildings, settlers and stock, lobby settings, computer plan |
| M6 Rules | the Reguły stage on real maps up to 526 rules, recipes, how the match ends, Dodatki |
| M7 Texts and files | languages, missing translations, briefing pages, uploads, files sent with a room |
| M8 Check and export | problem list with jump-to, intended marks, drafts, zip export and import |
| M9 Library, first screen, Zagraj | Moje mapy with autosave, first screen, New map, Zagraj and the way back, sub-maps |
| M10 Polish and merge preparation | translations, Knowledge, performance numbers, contracts, final gates |

## Status and dependencies

`Day 1` marks packages that can start on the first day. Conflicts name shared files or schemas that
make two packages unsafe to run at the same time.

| Id | Title | Size | Depends on | Conflicts with | Day 1 | Status |
| --- | --- | --- | --- | --- | --- | --- |
| M0-S1 | Ground materials and transition rule | medium | - | - | yes | todo |
| M0-S2 | Terrain region redraw cost | medium | - | - | yes | todo |
| M0-S3 | World and entities without a running sim | small | - | - | yes | todo |
| M0-S4 | Script round trip over the corpus | medium | - | - | yes | todo |
| M0-S5 | Continents and roads: changed outcomes | small | - | - | yes | todo |
| M0-S6 | Library writes at size | small | - | - | yes | todo |
| M0-S7 | Briefing assets and Opus in the browser | small | - | - | yes | todo |
| M0-D1 | Format closure (design) | small | FORMAT.md rewrite landed; S4, S5 | - | no | todo |
| M0-D2 | Shell, Terrain and Rules sign-off (design) | small | - | mockup files | yes | todo |
| M1-01 | Lane codec | small | - | - | yes | todo |
| M1-02 | Baseline dump and equivalence check | small | - | - | yes | todo |
| M1-03 | Format v1 schemas | large | M0-D1, M1-01 | - | no | todo |
| M1-04 | Terrain document end to end | large | M1-03, M1-02, S1, S5 | M1-06 (`convert.ts`) | no | todo |
| M1-05 | Texts, briefing, meta and assets end to end | medium | M1-03, M1-02 | M1-04 (`convert.ts`, loader) | no | todo |
| M1-06 | Script document end to end | large | M1-04, M1-05, S4 | - | no | todo |
| M1-07 | Listing, fingerprint, content stamp, sub-maps | medium | M1-06 | M1-08 | no | todo |
| M1-08 | Transfer and map stores on v1 | medium | M1-05, M1-07 | M2-07 | no | todo |
| M1-09 | v1 fixture and format contracts | small | M1-06 | - | no | todo |
| M2-01 | `packages/editor` scaffold | small | - | - | yes, first | todo |
| M2-02 | Route, menu button, lazy editor catalogue | medium | - | main-menu, i18n | yes | todo |
| M2-03 | Editor map model | medium | M2-01, M1-03 | - | no | todo |
| M2-04 | Read-only world view | large | M2-02, S3 | - | no | todo |
| M2-05 | Shell | medium | M2-04, M0-D2 | - | no | todo |
| M2-06 | Undo history | medium | M2-01 | - | yes | todo |
| M2-07 | Save to the library | medium | M2-03, M1-08, S6 | M1-08 | no | todo |
| M3-01 | Ground solvers | large | S1, M2-03 | - | no | todo |
| M3-02 | Region rebuild in render | large | S2 | `world-renderer.ts` | no | todo |
| M3-03 | Ground, height and water brushes | medium | M3-01, M3-02, M2-05, M2-06 | - | no | todo |
| M3-04 | Popraw pole and hand-picked cells | medium | M3-03 | M3-03 files | no | todo |
| M3-05 | Region tools | large | M3-03, M4-01 | - | no | todo |
| M3-06 | Resize and blank map | medium | M3-01 | - | no | todo |
| M4-D | Objects stage design | small | M0-D2 | mockup files | yes | todo |
| M4-01 | Landscape objects | medium | M4-D, M2-04, M2-06 | - | no | todo |
| M4-02 | Scatter brushes | medium | M4-01 | - | no | todo |
| M4-03 | Animals, fish, object eraser, find | medium | M4-01, M2-03 | - | no | todo |
| M5-D | Players stage design | medium | M0-D2 | mockup files | yes | todo |
| M5-01 | Roster, relations, lobby and start settings | medium | M5-D, M2-05, M1-06 | - | no | todo |
| M5-02 | Starts and units | large | M5-01, M2-04, S3 | - | no | todo |
| M5-03 | Computer plan tab | medium | M5-01, M6-02 | - | no | todo |
| M5-04 | Start comparison | medium | M5-02, M3-01 | - | no | todo |
| M6-01 | Rules model | large | M0-D1, M2-03 | - | no | todo |
| M6-02 | Sentence renderer and search | medium | M2-01, M2-02 | - | no | todo |
| M6-03 | Rules list and rule editor | large | M6-01, M6-02, M2-05 | - | no | todo |
| M6-04 | Slot pickers and map picks | medium | M6-03, M2-04 | - | no | todo |
| M6-05 | Recipes and how the match ends | medium | M6-03 | - | no | todo |
| M6-D | Dodatki design | small | M0-D2 | mockup files | yes | todo |
| M6-06 | Dodatki tab | large | M6-D, M6-01 | - | no | todo |
| M7-D | Texts and files design | small | M0-D2 | mockup files | yes | todo |
| M7-01 | Texts and translations | medium | M7-D, M1-05, M2-05 | - | no | todo |
| M7-02 | Briefing pages | medium | M7-01 | - | no | todo |
| M7-03 | Uploads and assets | medium | M7-01, S7 | - | no | todo |
| M7-04 | A room sends the map's files | medium | M7-03, M1-08 | transfer codec | no | todo |
| M8-01 | Problem model | medium | M2-01 | - | yes | todo |
| M8-02 | Game-side refusals and drafts | medium | M1-07 | `sources.ts` | no | todo |
| M8-03 | Check stage and jump-to | medium | M8-01, M2-05 | - | no | todo |
| M8-04 | Checks catalogue | medium | M8-01, M6-01, M5-02, M4-03 | - | no | todo |
| M8-05 | Zip export and import | medium | M2-07 | - | no | todo |
| M9-D | In-game parts design | small | - | mockup files | yes | todo |
| M9-01 | Moje mapy and autosave | medium | M2-07, M9-D | - | no | todo |
| M9-02 | First screen and New map | medium | M9-01, M3-06 | - | no | todo |
| M9-03 | Zagraj and the way back | medium | M9-01, M8-02 | system menu, lobby | no | todo |
| M9-04 | Sub-maps in the editor | medium | M9-01, M6-04, M8-05 | - | no | todo |
| M10-01 | Rules fingerprint in saves | small | M1-07 | `sim/src/save` | no | todo |
| M10-02 | Translation pass | medium | every UI package | i18n | no | todo |
| M10-03 | Knowledge and help | medium | M1-04, M9-03 | Knowledge articles | no | todo |
| M10-04 | Performance pass | medium | M3-03, M9-01 | - | no | todo |
| M10-05 | Contracts and docs | small | all | AGENTS files | no | todo |
| M10-06 | Final rebase, gates and review | medium | all | - | no | todo |

Day one, in parallel: M0-S1 to M0-S7, M0-D2, M1-01, M1-02, M2-01 (integrate it first, it is
minutes), then on its tip M2-06 and M8-01; M2-02; one design package at a time among M4-D, M5-D,
M6-D, M7-D, M9-D, since the owner reviews them in turn and they share the mockup's `index.html` and
`shell.js` (each design package adds its own `<stage>.js` and `.css` and edits only its own section).
M0-D1 starts as soon as the FORMAT.md rewrite lands and gates M1-03 and M6-01.

## M0 Spikes and design closure

A spike measures and decides. It lands code only when that code becomes the start of the package
that depends on it; otherwise its probe stays in a gitignored folder. Its numbers and decision go
into its Result line under "Risks and spikes", where the thresholds are.

#### M0-S1 Ground materials and transition rule (medium)
Goal: learn whether recomputed ground variants and transitions next to an imported area look like
the original, and what the brush's material lane must hold.
- Inputs: [derived-lanes.md](research/derived-lanes.md); FORMAT.md derived lanes and unknowns; IR
  `GfxPattern.editGroups` and `GfxPatternTransition.pointType` (`packages/data/src/schema/landscape/terrain.ts:59`, `:87`).
- Delivers: per-map rates over the 179 maps for material inference (patterns in several edit
  groups, ambiguous reverse maps), the transition rule and the variant rule; `npm run shot -- --map
  <id> --terrain` pictures of a 20-cell box recomputed on five maps, the three lowest-matching
  among them; whether the `transitions.cif` ground-kind table must enter the IR.

#### M0-S2 Terrain region redraw cost (medium)
Goal: measure what one brush stamp costs to redraw, before M3-02 commits to a design.
- Scope: a prototype rebuilding the 32 x 32 blocks a box touches through `buildChunks`
  (`render/src/gpu/terrain/geometry.ts:103`), with shading rows, water field and weather mask in the box.
- Delivers: CPU ms of a full `TerrainLayer.set` (`terrain-layer.ts:110`) and of a stamp at radius
  1, 5 and 16 cells on synthetic 650 x 650 and 1000 x 1000 maps (lane-encoding's mirrored method)
  and on `wielka_kolonizacja_iii_1_0`; GPU upload and memory in a headed muted browser; the cost of
  recreating sprites and decor chunks in a height stamp's box (`MapObjectLayer.add`,
  `map-object-layer.ts:161`).

#### M0-S3 World and entities without a running sim (small)
Goal: decide how the editor draws authored buildings, settlers, animals and vehicles.
- Scope: a probe over `buildMapWorld` (`app/src/entries/map/world.ts:117`) and the `?shot` pattern
  (`entries/shot.ts:39`): one snapshot drawn with `WorldRenderer.update`, never stepped.
- Delivers: `buildMapWorld` ms on the largest real map and a 650 x 650 map; whether the tick-1
  world draws correctly; which app internals the route can import without pulling match state
  (i18n, `view/params.ts`, `diag`).

#### M0-S4 Script round trip over the corpus (medium)
Goal: prove that rules with ids, groups, slugs and typed goals and results lower back to the exact
program the sim runs today.
- Scope: a probe from today's `MapScript` through typed rules to `resolveMissionScript`
  (`app/src/game/world/mission-script.ts:81`), with `decodeMissionGoal` and `decodeMissionResult`
  (`packages/data/src/missions/decode.ts:60`, `:63`).
- Delivers: per-map equality; counts of raw lines (FORMAT expects 34), names that resolve to no slug
  (heroes, case variants, the good `49`), links ambiguous by node, AI lines the converter drops
  today, duplicate `mapguid`s; the R56/R66 spelling choice.

#### M0-S5 Continents and roads: changed outcomes (small)
Goal: the list SPEC asks for before continents stop being stored, and the size of the roads change.
- Delivers: the maps whose fish matching or continent goals (`HumanIsOnContinent`,
  `BuildHouseOnContinent`) change when continents are labelled at load instead of read from the lane
  (`app/src/entries/map/world.ts:158`); the maps with `emmi` roads; what seeding them into the
  sim's road network (`sim/src/components/roads.ts`) changes in roughness, the sim map fingerprint
  and the goldens. The owner decides from the list.

#### M0-S6 Library writes at size (small)
Goal: the autosave cost on both platforms, before M2-07 and M9-01 fix a cadence.
- Delivers: main-thread and wall ms of writing a v1-encoded 650 x 650 and 1000 x 1000 pack to
  IndexedDB (`app/src/content/map-source/storage.ts`) and through the desktop store, where every
  commit is a new generation folder (`packages/desktop/src/maps/store.ts:21-26`); bytes written per
  autosave; behaviour at quota.

#### M0-S7 Briefing assets and Opus in the browser (small)
Goal: confirm the starting caps and how voices are converted on upload.
- Delivers: sizes and durations of the corpus's briefing pictures and voices against 2 MiB, 1 MiB,
  16 MiB per map and the 32 MiB room budget; encode time and chunk size of the pipeline's wasm Opus
  encoder (`tools/asset-pipeline/src/stages/sounds/encode.ts:2`) with
  `packages/formats/src/audio/ogg-opus.ts` in a browser page, for a 60 s recording; playback through
  the game's Opus path (`packages/audio/src/web/engine/sample-cache.ts`).

#### M0-D1 Format closure (small, design, owner review)
Goal: settle every point where the documents disagree on what the format stores, so M1-03 can
write final schemas. Starts after the FORMAT.md rewrite lands; edits FORMAT.md only.
- Settle: where named places live (SPEC: rules pick a named point or area and moving it updates
  every rule; FORMAT stores `point` as `{ hx, hy }` and says no editor-only state is needed); named
  signals and tribute names (RULES section 6, tributes are `{ id, slot }`); rule folders (SPEC and
  GLOSSARY "Folder"; RULES open question 1 still open; no field in `Rule`); "Pomiń w grze" (SPEC: on
  the rule, the world build drops it; RULES section 8 and question 2: editor metadata, export drops
  it); warnings marked intended and the skirmish or scenario kind (SPEC: in meta; FORMAT's
  `MetaDocument` has neither); seat control (FORMAT `human | computer | closed`; the lobby and
  GLOSSARY also have "AI mapy"); room defaults (mockup Players stage lists fog and profession
  development beside ore; the format and `opennorthland.json` carry only `oreYield`); `mode.of` as
  a map id (RULES section 7 says a picker by folder name); the continents and roads outcome of S5;
  the drop counts of S4; the lane type's leftover "or a number array" note (SPEC decided base64).
- Verify: owner review of the changed FORMAT.md sections.

#### M0-D2 Shell, Terrain and Rules sign-off (small, design, owner review)
Goal: confirm the nine decisions in the mockup README and the open words before code copies them.
- Settle: the README's decisions 1 to 9; the status bar unit (RULES question 8; GLOSSARY says
  positions in hexes); whether one hex is one half-cell node, checked against `sim/src/nav/halfcell.ts`
  and the Knowledge `unit.steps` string (GLOSSARY question 3); the terrain eraser (SPEC lists it;
  the UX review proposes dropping it); "Wehikuł" against RULES's "pojazd" (SPEC and GLOSSARY chose
  "Wehikuł"; RULES.md is updated to follow); the Dodatki home (SPEC: a Rules tab; RULES section 7
  still says the Players stage; RULES.md is updated); the "Zniszczenie wrogów" label on scenarios.
- Verify: owner review; RULES.md and GLOSSARY.md agree with SPEC afterwards.

## M1 Format v1 and import

The owner sees every map load, look and play as before. Converters write v1 directly and never
go through a migration chain (FORMAT.md, import of original maps).

#### M1-01 Lane codec (small)
Goal: base64 of little-endian packed bytes with a width tag, decoded to typed arrays, checked per
lane with errors that name the cell.
- Scope: `packages/data/src/map-format/lanes.ts` and its test. Not: schemas of whole documents.
- Inputs: SPEC map format; [lane-encoding.md](research/lane-encoding.md) option C.
- Verify: unit tests for each width, a truncated string, a widened tag, an out-of-range value naming
  `x, y`; a Node measurement of a 1000 x 1000 decode in the report (lane-encoding measured 54 ms).

#### M1-02 Baseline dump and equivalence check (small)
Goal: freeze what today's code produces per map, so the switch can prove it changed nothing.
- Scope: a session script under `packages/app/test/real-content/maps/` that writes, per map, the
  resolved mission program, the sim `mapFingerprint`, the terrain scene lanes (`terrainMapToScene`)
  and the lobby rows into gitignored `bench-out/format-baseline/`; a `test:content` test that
  compares the current code against it and skips when the dump is absent.
- Must land before M1-04 changes any converter. Not: committing the dump. When a daily rebase
  brings `main` changes that alter these outputs, regenerate the dump in a temporary worktree of
  current `main` with the script copied in, so the comparison never reports `main`'s own changes.

#### M1-03 Format v1 schemas (large)
Goal: the five documents of FORMAT.md as strict schemas with `MAP_FORMAT_VERSION = 1`, typed goals
and results generated from the opcode table, no consumer yet.
- Scope: `packages/data/src/map-format/` (header, ids, meta, terrain, script, strings, briefing,
  sub-maps, assets), generated from `packages/data/src/missions/opcodes.ts` and `params.ts`. Not:
  `packages/data/src/schema/maps/` (replaced later by M1-04 to M1-06), app, map-import.
- Inputs: FORMAT.md proposed format after M0-D1.
- Verify: schema tests in `packages/data/test/map-format/`; one test that every opcode row has a
  stored form; a document of another map id or another version is refused.

#### M1-04 Terrain document end to end (large)
Goal: the terrain document is v1 everywhere: written by both converters, read by the game, with the
picture and the play unchanged.
- Scope: `packages/map-import/src/terrain/`, `tools/asset-pipeline/src/stages/maps/`,
  `packages/formats/src/mapdat/` (read `emmi`), `app/src/content/map/` loaders, collision and
  minimap, `render/data/scene/terrain-scene.ts`, world build terrain inputs, fixtures that hold a
  terrain document. Materials inferred per vertex by S1's rule; `typeIds`, `shore`, fish
  `continent` dropped; continents and roads per S5; landscape as columns with `level` and
  `contents`. Not: script entities (M1-06 moves them).
- Verify: `test:pipeline`, `test:content` with M1-02's comparison (lanes and fingerprint equal, or
  the S5 list exactly); preview of three maps in `?map=`.

#### M1-05 Texts, briefing, meta and assets end to end (medium)
Goal: strings as one record per text, briefing pages by id, pictures and voices as hashed assets,
identity inside meta, strict meta.
- Scope: `packages/map-import/src/` `text.ts`, `briefing.ts`, `voices.ts`, `pictures.ts`, `meta.ts`;
  the pipeline's map stage; app loaders and the mission window's text and page lookup;
  `app/content/map-source/briefing-voices.ts`, `briefing-pictures.ts`. Not: the transfer codec
  (M1-08), the script.
- Verify: `test:pipeline`, `test:content`; a mission book with a voice and a picture in a preview.

#### M1-06 Script document end to end (large)
Goal: rules with ids, groups, units moved from terrain into the script, typed AI tables, slugs; the
world build lowers them to today's program.
- Scope: `packages/map-import/src/script.ts`, the pipeline, `app/src/game/world/` (`mission-script.ts`,
  `authored-placements.ts`, `decoded.ts`), `app/src/entries/map/world*.ts`, `app/src/game/map/`,
  `app/src/game/match/`, mission tools (`npm run mission:script`), the playtest driver, script
  fixtures. Not: sim source; a sim change here is a defect.
- Verify: `test:content` comparison (mission program equal on every map), `test:pipeline`, standard
  gates; preview of a scenario map's opening briefing and first rule.

#### M1-07 Listing, fingerprint, content stamp, sub-maps (medium)
Goal: everything derived from the documents follows v1, and generated content is rebuilt when the
format changes.
- Scope: `mapsIndexEntry` (`packages/map-import/src/index-entry.ts:25`), `mapLobbySlots`, the rules
  fingerprint replacing `mapDocumentsFingerprint` (`packages/data/src/fingerprint/json.ts:54`), the
  content build stamp (`scripts/content/build-content.mjs:247-256` keys only archive, IR version and
  translations; add the map format version), the catalogue API's conversion key
  (`packages/api/src/conversion/`), `StartSubMission` by sub-map id instead of the campaign pair pool
  (`app/src/entries/map/sub-missions.ts:23`, `:89`), sub-maps joined at import when every pair
  resolves to one map, the campaign catalogue and saves that name sub-mission maps.
- Verify: `test:content`; a campaign with a sub-mission played into and back in a preview.

#### M1-08 Transfer and map stores on v1 (medium)
Goal: rooms, installed catalogue maps and the desktop store carry v1 documents and asset files.
- Scope: `app/src/content/transfer/` (envelope keys at `codec.ts:28`), `app/src/content/map-source/`
  (`files.ts` suffixes, record version), `packages/desktop/src/maps/` (the suffix rule at
  `installed.ts:21` accepts four voice languages and `.wav` only), both sides of the IPC in one
  commit. Not: sending assets through a room (M7-04).
- Verify: standard gates, `test:slow`, `test:desktop`, `ON_RELAY_PARITY=on npm run test:content`.

#### M1-09 v1 fixture and format contracts (small)
Goal: the first fixture of the migration chain and the contract text that allows it.
- Scope: `packages/data/test/fixtures/map-format/v1/` (one small map with every document, every
  rule shape, a sub-map and an asset) and its read test; an empty `map-format/migrate/`; root
  `AGENTS.md` "Persisted state" exception (draft in FORMAT.md, migration); `packages/data/AGENTS.md`
  layout and the `IR_VERSION` exception; `docs/DATA-FORMAT.md` map section; `docs/formats/MAPDAT.md`
  fixes (fish tail, `emt` corner mask, from derived-lanes.md); a TESTING.md matrix row.
- Verify: `npm run check:docs`; the fixture test fails when a schema changes without the fixture.

## M2 Editor opens any map read-only

#### M2-01 `packages/editor` scaffold (small)
Goal: the package exists, builds and tests, so day-one packages have a home.
- Scope: `packages/editor/` (`package.json`, `tsconfig.json`, `src/index.ts`, `AGENTS.md` with the
  folder map: `model/`, `history/`, `terrain/`, `rules/`, `check/`, `io/`), the root `tsconfig.json`
  reference, root `AGENTS.md` package list. Depends on `data`, `map-import`, `render/data`, sim
  types only; no DOM, no Pixi, no app import. Not: anything else.
- Verify: `npm run build`, `npm test` pick the package up (the `core` Vitest project covers it).

#### M2-02 Route, menu button, lazy editor catalogue (medium)
Goal: a main menu button opens an `?editor` route that shows a placeholder, downloaded only when
opened, with its words in every language.
- Scope: `app/src/routes.ts` (an `editor` route before `map`), `app/src/entries/editor/index.ts`,
  `MAIN_NAV` (`entries/main-menu/model.ts:37`) and its copy in all seven catalogues,
  `CHECKED_ROUTES` (`view/platform/original-game-check.ts:38`), the leave guard's game routes
  (`view/platform/navigation-guard.ts`), the touch notice (`view/platform/device-notice.ts`), and a
  lazily imported editor catalogue: today every catalogue is imported statically into the first
  download (`app/src/i18n/pl.ts`), so the editor's strings need their own namespace loaded by the
  entry, split by stage so parallel packages edit different files.
- Verify: `test:gate`; the build's size report shows the menu chunk unchanged except the button;
  preview from the menu on web and desktop.

#### M2-03 Editor map model (medium)
Goal: a map with its sub-maps held as typed v1 documents, loaded and saved byte for byte.
- Scope: `packages/editor/src/model/`, `src/io/`. Not: app.
- Verify: round trip of the M1-09 fixture and, in `test:content` (tests live under
  `packages/app/test/real-content/`, the only real-content path in `vitest.config.ts`), of every
  shipped map: open and save without edits gives equal documents.

#### M2-04 Read-only world view (large)
Goal: any map draws in the editor exactly as in a match, weather included, with pan, zoom and picking.
- Scope: `app/src/entries/editor/view/`: content loading as `entries/map/boot.ts` does (IR, sprite
  sheet, `loadRealTerrain`, `loadMapObjects`, ambient creatures, ground waves) through
  `presentationPack()` (`app/src/presentation/pack.ts`), its own frame loop and presentation clock,
  `WorldRenderer`, `createCameraController` (`view/camera/controller.ts:125`), picking
  (`view/picking.ts`), weather from the script's weather areas (`buildWeatherField`,
  `view/weather-feed.ts:70`; `setWeatherField`, `world-renderer.ts:369`), entities per S3. Not:
  `game-view.ts`, match HUD, sim source.
- Verify: three maps side by side with `?map=` in a preview, judged by a human; frame time at full
  zoom-out on a 650 x 650 map with weather, with the number; console clean.

#### M2-05 Shell (medium)
Goal: the frame of the approved mockup around the live view.
- Scope: `app/src/entries/editor/shell/`: stage tabs with their states, side panel and workspace
  layouts with the splitter, status bar (warnings, size, cursor, undo, redo), toast area, a larger
  resizable minimap from `app/src/hud/minimap/`, keyboard map, help popover; built from
  `app/src/hud/dom/parts/`. Not: `foundation.css` except a shared pattern in its own commit.
- Verify: preview at 1366 x 768 and 2560 wide; focus order; owner review against M0-D2.

#### M2-06 Undo history (medium)
Goal: one history per map across stages, each step named and tagged with its stage, strokes
coalesced, lane edits stored as diffs.
- Scope: `packages/editor/src/history/`, written against a small model interface so it does not
  wait for M2-03. Not: UI.
- Verify: unit tests for coalescing, the stage tag, the memory of a 1000 x 1000 stroke history.

#### M2-07 Save to the library (medium)
Goal: the editor saves a map into the store the game lists from, on web and desktop, and it is in
the New Game list at once.
- Scope: `packages/editor/src/io/save.ts` (documents, minimap via `packages/map-import/src/minimap.ts`,
  row via `mapsIndexEntry`); `app/src/content/map-source/` an editor source kind kept without an
  original archive (`store.ts` refuses a local map without its source today) and valid for a map
  format version rather than an IR version (`sources.ts:61`); new ids as UUIDs; a shipped or
  catalogue map is saved as a copy under a new identity; desktop record and manifest in one commit.
- Verify: `test:desktop`; preview: save, open New Game, the map is listed and plays.

## M3 Terrain

#### M3-01 Ground solvers (large)
Goal: recompute ground variants, transitions, brightness and roughness inside a box, from the
material and height lanes.
- Scope: `packages/editor/src/terrain/`. Continents labelling, needed by the game at load, lives in
  `packages/data` beside `ground-lattice.ts` (M1-04), not here.
- Inputs: S1 result; derived-lanes.md rules.
- Verify: per rule a synthetic test; a test that recomputing every lane over an edited box equals a
  full recompute; in `test:content` the corpus rates reach derived-lanes.md's numbers.

#### M3-02 Region rebuild in render (large)
Goal: redraw only what a box of cells changed: terrain blocks, shading rows, water field, weather
mask, block bounds, object sprites and decor chunks standing in it, minimap cells.
- Scope: `packages/render/src/gpu/terrain/`, a `WorldRenderer` region method beside `setTerrain`
  (`world-renderer.ts:355`), `render/data/terrain/`. Not: app, the `PresentationPack` shape (sprites
  come from `mapObjects` over a short list; if the shape must change, name it in the commit).
- Verify: render tests for which blocks rebuild and their bounds; stamp numbers on 650 x 650 and
  1000 x 1000 against S2's target; `test/gpu/shaders/budget.test.ts` if a program changes.

#### M3-03 Ground, height and water brushes (medium)
Goal: the Terrain stage's brushes with size, the height tools, water, the outline, all through the
history.
- Scope: `app/src/entries/editor/stages/terrain/`, `packages/editor/src/terrain/` commands. Brush
  outline through the placement overlay (`world-renderer.ts:848`). Generates the tool icons and
  mouse glyphs (one batch).
- Verify: preview on a 650 x 650 map, painting latency measured; owner review.

#### M3-04 Popraw pole and hand-picked cells (medium)
Goal: pick a transition or a shade in one cell; show hand-picked cells; keep them as S1 decided.
- Scope: as M3-03. Verify: a test that painting beside a protected cell leaves it; preview.

#### M3-05 Region tools (large)
Goal: select, copy, paste, move, mirror and turn a region with its terrain, objects and units,
also between maps.
- Scope: `packages/editor/src/model/region.ts`, the Terrain stage. Quarter turn resamples and says so.
- Verify: unit tests for each transform's exactness (mirror, half turn) and the resample; preview.

#### M3-06 Resize and blank map (medium)
Goal: grow or crop on a chosen side with a picture of the result and the list of what is lost; a
new map of a size up to 1000 x 1000 and one ground.
- Scope: `packages/editor/src/model/resize.ts`, a Terrain dialog. Verify: unit tests; preview.

## M4 Objects

#### M4-D Objects stage design (small, design, owner review)
Goal: turn the Objects stub into a reviewed mockup stage.
- Covers: the palette of landscape objects with the game's thumbnails and search by graphic name,
  growth and deposit levels, animals (wild or owned, behaviour), fish swarms (count 1 to 30, water
  only), the scatter presets (forest, mushroom meadow, ore vein) and their parameters, the object
  eraser, find on map, the walking and building overlay; the list of missing pictures.

#### M4-01 Landscape objects (medium)
Goal: place and remove single trees, stones and deposits with levels, one object per node.
- Scope: `app/src/entries/editor/stages/objects/`, `packages/editor/src/model/landscape.ts`; sprites
  through `MapObjectLayer.add` / `remove` and `loadMapObjects` over a one-placement list.
- Verify: unit tests for node occupancy; preview; a big map stays smooth while placing.

#### M4-02 Scatter brushes (medium)
Goal: one stroke places a natural group, from presets kept as data, seeded per stroke.
- Verify: unit test that a seed gives the same placement; preview; owner review of the look.

#### M4-03 Animals, fish, object eraser, find (medium)
Goal: animals as units, fish swarms, the eraser that leaves ground alone, find on map.
- Verify: unit tests; preview.

## M5 Players and starts

#### M5-D Players stage design (medium, design, owner review)
Goal: turn the Players stub into a reviewed mockup stage.
- Covers: roster of seats 0 to 19 with tribe, colour and control; teams and attitudes with locks;
  one-click starts (headquarters, settlers, stock) and "copy start to other players"; lobby
  settings per seat and room defaults (after M0-D1); match goals; papers, map bans, trade
  agreements and weather areas (or their home in Texts); the computer plan tab; deleting a seat
  that owns units; the start comparison table (an option, see cuts).

#### M5-01 Roster, relations, lobby and start settings (medium)
Goal: edit seats, relations, lobby options and the script's start section.
- Scope: `app/src/entries/editor/stages/players/`, reusing `entries/main-menu/lobby-controls/`;
  `packages/editor/src/model/seats.ts`. Verify: unit tests for relation shortcuts; preview of the
  lobby on the saved map.

#### M5-02 Starts and units (large)
Goal: buildings with level and stock, settlers, vehicles and signposts placed on the map, links by
unit id, drawn as S3 decided.
- Verify: unit tests for link rewiring on delete; preview; the saved map's starts play in `?map=`.

#### M5-03 Computer plan tab (medium)
Goal: the per-seat conditions and tasks in sentence form, ids instead of slots, times in mm:ss.
- Inputs: RULES.md section 6. Verify: round trip of every corpus AI table in `test:content`; preview.

#### M5-04 Start comparison (medium)
Goal: per start, buildable space, trees, stone, deposits, fish and walking distance to rivals.
- Scope: computed on demand over `groundLattice` and the sim's nav types. Verify: unit tests.

## M6 Rules

#### M6-01 Rules model (large)
Goal: everything the Reguły stage does to a script, headless.
- Scope: `packages/editor/src/rules/`: rules with ids and folders, Raz / Powtarzaj written and
  recognised, the pause condition, the skip flag, references to places, groups, tributes, signals,
  pages and sub-maps, the used-by index, delete with references, duplicate with rewiring, bulk edits,
  recipes as functions, the "Jak kończy się gra" writer.
- Inputs: RULES.md sections 3, 5, 8. Verify: unit tests per operation; in `test:content` every
  corpus script loads, recognises its repeating rules and saves unchanged.

#### M6-02 Sentence renderer and search (medium)
Goal: every goal and result as a Polish and English sentence by RULES.md's grammar, with plural
forms, categories, the common list and search over aliases and original names.
- Scope: renderer in `packages/editor/src/rules/sentences/`, templates in the editor catalogue
  (all seven languages, M10-02 reviews the other five). Verify: tests of the grammar rules, not of
  each row; search finds `SetHumanX` by "spawn".

#### M6-03 Rules list and rule editor (large)
Goal: the Reguły stage of the mockup on real maps, a virtual list that keeps Walhalla's 526 rules
smooth.
- Scope: `app/src/entries/editor/stages/rules/`. Verify: preview on Walhalla with frame numbers;
  owner review.

#### M6-04 Slot pickers and map picks (medium)
Goal: every slot kind's picker, places and groups created from the slot, typed values drawn on the
map as typed. Generates the point, area and group marks.
- Verify: preview; unit tests of the hexagon a range covers.

#### M6-05 Recipes and how the match ends (medium)
Goal: the twelve recipes of RULES.md section 5 and the always-visible match-end setting. Generates
the recipe pictures. Verify: a recipe's rules fire in a headless run of the saved map; preview.

#### M6-D Dodatki design (small, design, owner review)
Goal: forms for siege, gear schedule, heroes, death drops, demobilized start, room defaults and mode
inside the Rules stage's Dodatki tab (SPEC "Open": the interface for each module).

#### M6-06 Dodatki tab (large)
Goal: the modules of `packages/data/src/map-modules/` edited through M6-D's forms.
- Verify: the M1-09 fixture's modules round trip; a siege map plays its first wave after editing.

## M7 Texts and files

#### M7-D Texts and files design (small, design, owner review)
Goal: language tabs with the missing list, the text table by where a text is used, the one-layout
briefing page editor, uploads with the transfer budget bar, the map picture, map settings (author,
music, weather if M5-D did not take it), converted pages shown read-only.

#### M7-01 Texts and translations (medium)
Goal: one required language, optional languages with their missing lists, inline edits shared with
the rules. Verify: unit tests; preview.

#### M7-02 Briefing pages (medium)
Goal: pages made in the editor with one layout and translated texts, previewed through the game's
mission book; converted pages kept as they are. Verify: preview in the editor and in a match.

#### M7-03 Uploads and assets (medium)
Goal: PNG pictures and voices converted to Ogg Opus on upload, stored as hashed assets, with the
caps from S7. Verify: unit tests for hashing and caps; preview playing a voice in a match.

#### M7-04 A room sends the map's files (medium)
Goal: a joining player receives pictures and voices with the documents, inside the 32 MiB limit
(`packages/net-protocol/src/limits.ts:52`).
- Scope: `app/src/content/transfer/`, `cache-store.ts`. Verify: `test:slow`,
  `ON_RELAY_PARITY=on npm run test:content`; a two-browser room in a preview.

## M8 Check and export

#### M8-01 Problem model (medium)
Goal: problems with severity (blocks play, worth checking, intended), owning stage, place, stable
keys for intended marks, re-checked by changed area. Scope: `packages/editor/src/check/`.

#### M8-02 Game-side refusals and drafts (medium)
Goal: the game refuses a map naming content the pack lacks, with the names; lists a newer-format map
as "made with release X"; lists a draft greyed with its reason (today `playableMapSources` drops
stale maps, `sources.ts:137`). Scope: `app/src/content/map-source/`, the New Game list. Verify:
unit tests; preview.

#### M8-03 Check stage and jump-to (medium)
Goal: the always-visible list, stepping with F8, counts on the tabs, a click opens the owning stage.

#### M8-04 Checks catalogue (medium)
Goal: the rule traps of RULES.md section 3, no way to win, seats without a start, unreachable
starts, fish on land, unused groups and places, missing translations, asset sizes, raw lines.
Verify: one test per check; the 526-rule map's list in a preview.

#### M8-05 Zip export and import (medium)
Goal: one zip with documents, sub-maps and assets; import asks to replace or keep both when the id
exists. `fflate` is already a `map-import` dependency; only unpacking exists today
(`packages/map-import/src/archives/zip.ts:126`). Verify: round trip test; preview on web and desktop.

## M9 Library, first screen, Zagraj

#### M9-D In-game parts design (small, design, owner review)
Goal: the parts outside the editor: the New Game row of a draft, the pause menu's "Wróć do
edytora", the Zagraj flow, save failure states; checks the mockup's first screen and library.

#### M9-01 Moje mapy and autosave (medium)
Goal: the library with rename, delete, sort and search, autosave at S6's cadence, save states
including failure.

#### M9-02 First screen and New map (medium)
Goal: blank map (size, ground, skirmish or scenario setting the defaults) or a game map opened as a
copy. Generates the first-screen pictures.

#### M9-03 Zagraj and the way back (medium)
Goal: save, open the game's ordinary match start on the map, and offer the way back in the pause
menu to the same stage.
- Scope: an optional entry in `SystemMenuDeps` (`app/src/hud/dom/system/menu.ts:28`), a return
  parameter kept across the match, the lobby with the map chosen. Verify: preview round trip on web
  and desktop.

#### M9-04 Sub-maps in the editor (medium)
Goal: add, switch, rename and delete sub-maps; rules pick their target; export packs them.

## M10 Polish and merge preparation

#### M10-01 Rules fingerprint in saves (small)
Goal: a save records the map's rules fingerprint beside the sim's own; a save of another release is
refused with a clear message. Scope: `packages/sim/src/save/`, `SAVE_FORMAT_VERSION` bump with its
fixture. Verify: standard gates, `test:slow`, `test:desktop`.

#### M10-02 Translation pass (medium)
Goal: every editor string and sentence template reviewed in German, Russian, Italian and both
Chinese scripts, in long-language layouts.

#### M10-03 Knowledge and help (medium)
Goal: Knowledge articles that the branch contradicts (continents at load, roads on original maps,
drafts in the list) updated in every language; the editor's help pages.

#### M10-04 Performance pass (medium)
Goal: brush latency, autosave, library load to first frame, frame time at full zoom-out with
weather, on 650 x 650 and 1000 x 1000, each with its number and scenario.

#### M10-05 Contracts and docs (small)
Goal: every contract change in "Definition of done" written; documents moved or removed as the
owner decides.

#### M10-06 Final rebase, gates and review (medium)
Goal: rebase, run every gate in "Definition of done", one independent review per milestone diff,
report to the owner. No merge without the owner's go.

## Definition of done for the branch

- Every package above is `done` or the owner cut it in writing in this file.
- On the final commit, after the last rebase: `npm run check`, `npm run build`, `npm test`,
  `npm run test:slow`, `npm run check:assets`, `npm run check:docs`, `npm run test:pipeline`,
  `npm run test:content` with `ON_RELAY_PARITY=on`, `npm run test:gate`, `npm run test:desktop`,
  `npm run test:boot` (on the editor route as well as `?map=`), and `npm run test:shaders` if a GL
  program changed.
- Real content: M1-02's comparison passes on all converted maps or differs exactly by the list the
  owner accepted in M0-S5; every shipped map opens in the editor and saves equal documents without
  edits; catalogue conversion through `packages/api` writes v1.
- Format: `MAP_FORMAT_VERSION` is 1 and unreleased; the v1 fixture with its test is committed;
  `map-format/migrate/` has no step; a reader refuses another version, naming the release; the
  content build stamp and the API's conversion key include the version.
- Saves: the save format bumped once, its fixture regenerated, saves record the rules fingerprint.
- Contracts: root `AGENTS.md` "Persisted state" exception and the package list with
  `packages/editor/AGENTS.md`; `packages/data/AGENTS.md` layout and the `IR_VERSION` exception;
  `packages/app/AGENTS.md` structure (`entries/editor/`), the hosts that construct a `Simulation`
  (and `biome.json` if the editor builds worlds outside `entries/`), map sources; render and desktop
  contracts where their folders or stores changed; `packages/sim/AGENTS.md` if the save changed;
  TESTING.md matrix rows for the format and the editor; DEVELOPMENT.md browser entries;
  `CHECKED_ROUTES` and the leave guard include the editor; generated art in the reviewed list.
- Presentation seams: the `PresentationPack` shape unchanged or its change named in the commit; the
  custom hooks in `routes.ts`, `vite.config.ts` and `scripts/check-repository-assets.mjs` still load;
  the original-art path complete without a pack.
- First download: the build's size report shows the menu chunk without the editor or its catalogue.
- Words: every string in all seven languages; Knowledge articles and pack help text agree with the
  changed mechanics.
- Documents: FORMAT.md's final content becomes the format reference under `docs/`; this file, the
  spikes' notes and finished research leave the tree in the merge (history keeps them), as the owner
  decides; no editor work stays in `docs/tickets/`; deferred work is filed through the project's
  ticket process.
- The owner has reviewed every stage in a preview, and gives the go for the fast-forward.
- Outside this repository, named in the merge report: the external map generator must write v1, and
  the deployed catalogue API reconverts its cache.

## Risks and spikes

Ranked by how likely they are to sink the branch.

1. **Painting next to imported ground does not look like the original.** The transition rule
   matches a median 98.6% of triangles but 70.8% at the 10th percentile, and patterns sit in several
   edit groups. Spike M0-S1. If seams show on low-matching maps, imported cells are protected by
   default and a stroke rewrites only triangles whose corner materials changed (M3-04 grows); if the
   ground-kind table must enter the IR, a pipeline package comes before M3-01. Result: pending.
2. **A brush stroke redraws the whole map.** `TerrainLayer.set` destroys and rebuilds every block
   (`terrain-layer.ts:110`); a height stamp also recreates sprites and decor chunks. Spike M0-S2,
   target a radius-5 stamp under 8 ms of main-thread time. 8 to 30 ms: one rebuild per frame for
   all of that frame's stamps. Above 30 ms: rebuild at stroke end behind an overlay preview, which
   the owner must accept. Result: pending.
3. **The format switch drifts from `main`.** About 60 files use `MapScript` and 28 `TerrainMapFile`
   across app, map-import, the pipeline and tests, and `main` changes map code every week. Retired
   by M1-02 first, one document at a time, and the rebase rules above. If a rebase costs more than
   a session, M1-04 to M1-08 run as one burst while nothing else integrates. Result: pending.
4. **The editor cannot reuse world assembly without a sim per edit.** About 11,000 lines entangled
   with i18n, view params and diagnostics (engine-reuse section 1). Spike M0-S3: rebuild the world
   on each entity edit when that costs under 300 ms on 650 x 650; else edited entities draw as
   placement ghosts (`world-renderer.ts:876`) until an idle rebuild, and M5-02 grows. Result: pending.
5. **Rules do not survive the trip through ids and names.** 7,234 rules and 44,418 lines, names in
   several spellings, AI lines dropped today. Spike M0-S4. Any lost line or differing program gets
   its own package before M1-06. Result: pending.
6. **Continents and roads change outcomes on original maps.** The original's continent lane is
   stale on several maps; roads were never imported. Spike M0-S5 gives the owner the list; if many
   maps change, the lane stays baked (an option below). Result: pending.
7. **Autosave stalls or fills the disk.** The desktop store writes a generation folder per commit.
   Spike M0-S6; main-thread cost over 16 ms or tens of MB written per autosave adds a desktop store
   package (replace one map's documents) before M2-07. Result: pending.
8. **Briefing files do not fit a room.** A room sends words only today (`codec.ts:28`). Spike
   M0-S7 may lower the caps or keep networked play to words (an option). Result: pending.
9. **Parallel agents collide.** Shared files: the mockup, the editor catalogue, PLAN.md rows,
   `world-renderer.ts`. Retired by the conflicts column, per-stage catalogue files and one-line rows.
10. **Seven languages of sentences.** RULES.md writes 166 templates in Polish and English only.
    Retired by M6-02 writing all seven at once and M10-02 reviewing; if quality lags, an option below.

## Options to cut scope

Each keeps the owner's stated scope reachable later; none is cut without the owner's word.

- Sub-maps stay separate maps linked by their pair, as today, with a picker over maps of the same
  source; no import joining, no sub-map tab (removes M9-04 and half of M1-07).
- Networked play carries words only; pictures and voices stay local (removes M7-04).
- Voices accepted as WAV within the cap; no conversion on upload (shrinks M7-03, removes the encoder).
- Continents stay a baked lane, relabelled by the editor after an edit; no load-time labelling, no
  changed outcomes on original maps (shrinks M1-04 and M0-S5's follow-up).
- Roads of original maps stored as a lane but not seeded into the sim (no golden moves).
- Region tools without the quarter turn; mirror and half turn are exact.
- Four recipes at first (opening briefing, attack waves, objective with a reward, lose when a
  character dies) instead of twelve.
- Rules without bulk edit, auto-grouping and folder duplication.
- The start comparison table (M5-04), which SPEC does not ask for.
- Dodatki as forms generated from the module schemas instead of a designed page per module.
- The rules fingerprint in saves (M10-01) after the first merge.
- Sentence templates beyond Polish and English shown in English until translated, which needs the
  owner to relax the every-catalogue-at-once rule for the editor.
