# Map editor: implementation plan

The plan for building the editor described in [SPEC.md](SPEC.md) on one branch. It is the working
file for every implementing agent: read "How to work on this branch" first, then your work package and
the document sections its "Read" line names. Nothing here is implemented yet. File references were
checked against the code; re-check a line number before relying on it, since `main` moves daily.

## How to work on this branch

### Documents and which one wins

| Document | Holds | Wins over |
| --- | --- | --- |
| [SPEC.md](SPEC.md) | the requirements, the owner's decisions | everything below on what the editor must do |
| [FORMAT.md](FORMAT.md) | the map format, final | everything below on what a map stores |
| [UI.md](UI.md) | the interface specification: layouts, controls, keys, states, wording | RULES, mockup and research on the interface |
| [RULES.md](RULES.md) | rule vocabulary: sentences, catalogue, pickers, recipes, computer plan | mockup, research |
| [GLOSSARY.md](GLOSSARY.md) | interface words | UI, RULES and mockup on words |
| [DECISIONS.md](DECISIONS.md) | why each contested choice was made | nothing; it explains |
| [README.md](README.md) | reading order, branch rule, how to open the mockup | nothing |
| [mockup/](mockup/README.md) | a clickable illustration of UI.md | research; UI.md wins where they differ |
| `research/` | engine facts with file references ([engine-reuse.md](research/engine-reuse.md)), lane rules, encoding numbers, UX findings | nothing; facts only |
| this file | order of work, scope of each package, status | nothing about the product |

Repository contracts (root `AGENTS.md`, package `AGENTS.md` files, [TESTING.md](../../TESTING.md),
[DEVELOPMENT.md](../../DEVELOPMENT.md)) win over the design documents on engineering rules. A contract
change the editor needs is a deliverable of a package below and lands in that package's first commit;
do not act against a contract before it lands. Report a contradiction between documents to the owner
instead of picking a side.

### Roles

- A **package agent** works on one package of the table below, on its own sub-branch in its own
  worktree. It stops at "ready for integration": its commits on its branch, its checks run, its report
  written. It never merges, never edits the status table, never pushes.
- The **integrator** is the session the owner runs as coordinator. It alone rebases package branches
  onto `feat/map-editor`, fast-forwards them into it, runs the daily rebase of `feat/map-editor` onto
  `main`, and writes the status table. It never merges into `main` and never pushes; `feat/map-editor`
  reaches `main` once, by fast-forward, on the owner's explicit go (M10-06).

- Two **reviewers** judge each package before it is integrated, independently of the agent that wrote
  it and of each other. Neither edits code; each returns findings with evidence, and the package
  agent fixes the verified ones on its branch.
  - The **code reviewer** reads the package's exact diff against "Code quality" below: correctness,
    ownership, reuse of existing code, needless complexity, tests that prove rules. It reviews every
    package that lands code.
  - The **experience reviewer** uses the package's running preview as an author would, at 1366 x 768
    and at a wide window, mouse and keyboard, and compares it with UI.md and GLOSSARY.md: does the
    feature do what SPEC.md asks, does it look and read right, are the empty, busy, refused and error
    states there, is anything slow, confusing or missing. It reviews every player-visible package,
    and after each milestone it walks the integrated editor across stages. It also proposes
    improvements. A proposal that fits UI.md is fixed in the package; one that changes UI.md, SPEC.md
    or a signed-off stage goes to the owner as a proposal with a screenshot, and waits.

### Branch, worktrees, commits

- All editor work lives on `feat/map-editor`, checked out in the integration worktree.
- Each package runs in its own worktree on `feat/map-editor-<id>` (for example
  `feat/map-editor-m3-02a`; a slash after `feat/map-editor` would clash with its ref), created from the
  current tip of `feat/map-editor`. Copy the two ignored instruction files into it, use the primary
  checkout's `.env` by absolute path, give it its own `node_modules`
  ([worktree previews](../../DEVELOPMENT.md#worktree-previews)), and run `npx tsc --build` before the
  first app test.
- Integration, by the integrator only: `git -C <package worktree> rebase --fork-point feat/map-editor`,
  check the package's reported checks still hold, then
  `git -C <integration worktree> merge --ff-only feat/map-editor-<id>`, and confirm with
  `git -C <integration worktree> reflog -1` that it reads "Fast-forward". Never merge a target into a
  task branch. Nobody runs `git stash`: stashes are shared across worktrees.
- Conventional Commits, no scope, no AI attribution: `feat: Add terrain region rebuild`. Each commit
  builds.
- At every rebase stop list all conflicts before resolving any, and resolve each from both sides.

### Content in a worktree

The real-content tiers (`npm run test:content`, `npm run test:pipeline`, previews of real maps) need
`content/`. In a new worktree run `node scripts/content/build-content.mjs --if-stale` once, alone: it
clones the primary checkout's `content/` when that tree's stamp matches this checkout's archive, IR
version and translations, and converts otherwise ([Local game content](../../DEVELOPMENT.md#local-game-content)).
Never start `npm run dev` and `npm run build` together while content is first prepared. After a
converter or pipeline change that keeps the IR version, run `npm run build:content`. Without content
those tiers cannot run; report that instead of skipping them silently.

### Checks per kind of change

Use the matrix in [TESTING.md](../../TESTING.md#choosing-the-required-checks). For this branch:

| Change | Checks at completion |
| --- | --- |
| Design documents and mockup only | `npm run check:docs`, `npm run check` |
| `packages/editor` (headless) | standard gates (`npm run check`, `npm run build`, `npm test`) |
| Map format schemas, converters, pipeline (`packages/data/src/map-format`, `packages/map-import`, `tools/asset-pipeline`, `packages/formats`) | standard gates, `npm run test:pipeline`, `npm run test:content` |
| `derive/` rules the simulation reads (continents, roughness) | the above plus `npm run test:engines` |
| Game consumers of map documents (`app/content/map`, `app/entries/map`, `app/game/world`, menu, lobby, mission window) | standard gates, `npm run test:content` |
| Room transfer, session worker, sim save | standard gates, `npm run test:slow`, and with content `ON_RELAY_PARITY=on npm run test:content` |
| Desktop store or IPC (`packages/desktop/src/maps`) | standard gates, `npm run test:desktop` |
| Routes, the original-game check, the leave guard | standard gates, `npm run test:gate`, `npm run test:boot` |
| A new or changed GL program | standard gates, `npm run test:shaders` |
| Anything player-visible | the above plus a running preview and a human review step |

During iteration run only the affected test files (`npx vitest run --project='!content' <paths>`).
Run `npm run check:assets` before committing any binary. Report every failure, test counts and any
check you could not run.

### Writing tests on this branch

[TESTING.md "Writing a test"](../../TESTING.md#writing-a-test) applies to every Verify line below. In
particular: a test asserts a rule's answer, never a spy count or a memo identity; a seed is not tested
by calling the same function twice; memory, latency and frame time are measured with a named tool and
reported, never asserted in a unit test; a table is covered by the function that reads it, not one test
per row. Where a Verify line names a measurement, the number goes into the report and, for a spike, its
Result line.

### Measuring

A performance claim names the scenario, the tool and the number ([PERFORMANCE.md](../../PERFORMANCE.md)).
Numbers on this branch are taken on the reference machine of [lane-encoding.md](research/lane-encoding.md)
(Apple M2 Pro, Chromium through Playwright, muted, headed for GPU numbers, headless otherwise); a report
from another machine names its CPU and GPU. The editor's browser numbers come from the `bench:editor`
script, which M2-04b adds beside `bench:browser`. Targets, as editor design values:

| What | Scenario | Target |
| --- | --- | --- |
| One brush stamp | radius 5, main-thread ms of the stamp and its redraw, 650 x 650 synthetic map | under 8 ms (risk 2) |
| A stroke | 30 stamps at radius 5 dragged over 2 s, 650 x 650 | p95 frame interval under 33 ms |
| Frame at full zoom-out | 650 x 650 with weather, `wide` window | p95 frame interval under 20 ms |
| Placing one object | a click with „Postaw” on a 650 x 650 map with 30,000 objects | main-thread under 8 ms |
| Rule list | scrolling Walhalla's 526 rules for 5 s | p95 frame interval under 20 ms |
| Autosave | 650 x 650 and 1000 x 1000 pack, main-thread ms of the whole save, encoding and the write in a worker | under 16 ms main thread (risk 7) |
| Library to first frame | open a 650 x 650 map from „Moje mapy” | under 3 s |
| A unit edit | move one building on a 650 x 650 map, from the edit to the rebuilt snapshot drawn | under 300 ms (risk 4) |

### Previews

- Port `5173` belongs to the primary checkout. A package previews from its own worktree; the integrator
  previews from the integration worktree. Pick a free port in `5174-5199` with `npm run dev:ports`,
  run `npm run dev -- --port <port>` from that worktree's root, then
  `npm run dev:verify -- 'http://127.0.0.1:<port>/?editor=magiczny_las'`. Open the URL,
  read the console, exercise the change, and report the clickable URL, the branch and what a human
  still has to judge.
- The root rule "after integration verify the primary app on :5173" applies only at the final merge of
  `feat/map-editor` into `main` (M10-06).
- Track every server you start (PID, port, log) and stop all of them before you finish, failed
  attempts included; confirm with `npm run dev:ports`. Keep one running only when the owner asks.

### Browsers

- Every Chromium or Electron you launch is muted (`--mute-audio`), headless unless you measure GPU
  time or the owner asks to watch, with `fullscreen=off` in the URL. Launch Playwright with
  `channel: 'chromium'` (the default headless shell can hang on WebGL) and a watchdog in the script.
- One browser per session, reused. Headed runs follow the local instructions for window placement
  and focus; never minimize a measuring browser. Seed the original-game flag through
  `scripts/browser/harness-settings.mjs`.

### Contracts every package keeps

- **Words in every language.** Every editor string and sentence template lands in all seven languages
  in the commit that adds it (M2-02's catalogue). M10-02 reviews the five beyond Polish and English.
- **Knowledge and help text.** A package that changes a player-visible rule, number or recipe updates,
  in the same commit, the Knowledge articles it contradicts in every language under
  `packages/app/src/i18n/knowledge/`, the pack help text through
  `tools/asset-pipeline/corrections/strings/tables.json` and the `chs` help overlays
  (`translations/AGENTS.md`). A number the game owns enters an article as a `{{token}}`.
- **Persisted layouts.** A change to a persisted layout bumps that layout's version and regenerates its
  fixture in the commit that makes it: the save format (`SAVE_FORMAT_VERSION`), the installed-map
  record, the desktop manifest, the room envelope, each time it changes. `MAP_FORMAT_VERSION` stays 1
  and unreleased; once M1-09's fixture exists, a commit that changes the format regenerates it.
- **Determinism.** The `derive/` rules whose output the simulation reads (continents, roughness) and
  the lowering are integer-only and deterministic: no floats, `Math.random`, wall-clock time or
  hash-order iteration. M1-04b adds `packages/data/src/map-format/` to the sim hygiene scan's paths.
- **Content as data and named numbers.** A number without a game source (kit offsets, start gap, rings,
  height steps, brush falloff, comparison radius, trait presets, common lists, undo limits, measuring
  targets) is a named constant or data row, labelled in one line as an editor design value, in the file
  this plan or UI.md names for it. Content facts come from the IR.
- **Navigation.** The editor and the match hand over through the app's entry swap (`swapToEntry`), never
  a page navigation (`packages/app/AGENTS.md`).
- **Comments and documents.** Comments state the current contract; design notes stay in this folder
  until the merge moves them (Definition of done).

### Code quality

The editor is a large body of new code, so the bar is the root `AGENTS.md` "Code quality" section
applied without exceptions, and a package that cannot meet it in its scope says so instead of landing
a shortcut.

- **Reuse first.** Before writing a function, search the owning feature and
  [engine-reuse.md](research/engine-reuse.md) for one that already does it. The editor draws through
  the game's renderer, reads maps through the game's importer and loader, and validates through the
  format's own validators; a second implementation of any of them is a defect. Extract a shared piece
  only when the second real caller exists, and move it instead of copying it.
- **No debt.** No `TODO`, no temporary shim, no flag kept for a later package, no duplicated rule, no
  dead export, no stub that pretends to work. What a package leaves out, the plan already assigns to
  another package; anything else goes into the report as a candidate.
- **Small, single-purpose modules.** One responsibility per file and per function; a narrow interface
  with a concrete caller; state owned in one place; data flowing one way from the map model to the
  views. No framework, service layer or base class without a second real use.
- **The simplest design that meets the plan.** No configuration nobody sets, no extension point nobody
  uses, no abstraction for a future package.
- **Tests on rules.** Each rule a package adds is proved at the lowest useful layer
  ("Writing tests on this branch").
- **Review before integration.** The code reviewer of "Roles" reviews every package that lands code.
  Verified findings are fixed on the package branch before it is fast-forwarded; nothing is deferred
  to M10.

### Pictures

- Reuse the game's UI art first (`packages/app/src/assets/ui/foundation/`, cursors, minimap frame).
  Goods, buildings, settlers, objects and animals show the game's own sprites, never generated ones.
- Missing chrome is generated by the package that needs it, in one bounded batch the owner reviews,
  following the root rules on API access and keys. The pictures are the project's own art: approved
  ones land in `packages/app/src/assets/ui/editor/` as plain reviewed files, and the batch's sources
  and recipe (prompt, model, settings, source images, the steps from source to shipped file) land in
  `docs/design/map-editor/art/<package id>/` in the same commit. Every binary joins the reviewed
  list of `scripts/check-repository-assets.mjs`. Until a batch is approved the package ships a
  labelled placeholder.
- The missing pictures, from [mockup/README.md](mockup/README.md), and the package whose input they
  are, one batch each:

  | Pictures | Package |
  | --- | --- |
  | mouse-button glyphs for the status bar | M2-05 |
  | eight Terrain tool icons | M3-03 |
  | four Terrain tool icons: „Barwa”, „Droga”, „Obszar pogody”, „Nierówności” | M3-07 |
  | four Objects tool icons | M4-01 |
  | fifteen scatter preset pictures | M4-02 |
  | marks for point, area, square and group | M6-04 |
  | three recipe pictures (one more per further recipe, in the same style) | M6-05 |
  | first-screen pictures: „Pusta mapa”, „Kopia mapy z gry” | M9-02 |

  Never generated: thumbnails of the object kinds and the icons of professions, buildings and goods
  come from the game's art; library thumbnails, the map picture, its minimap card and briefing
  pictures are made by the editor or uploaded by the author, so the interface only frames them.

### Reporting

- Report in the owner's language: what changed (files), checks run with counts, measurements with
  scenario, tool and machine, the preview URL, open questions, and anything found outside the scope
  (as a candidate, not a fix).
- A spike writes its numbers and decision into its report; the integrator copies them into its Result
  line under "Risks and spikes". If the plan changes, the integrator asks the owner before later
  packages build on it.
- Deferred work goes through the owner's ticket process.

## Staying mergeable with main

`main` took about 2,000 commits in the 30 days before this plan. Paths this branch touches, by
commits on `main` in those 30 days: `app/src/i18n/catalogs` 276, `sim/src/save` 99,
`app/src/entries/main-menu` 68, `render/src/gpu/world-renderer` 64, `hud/dom/foundation.css` 58,
`app/src/entries/map` 45, `IR_VERSION` 19 bumps, `render/src/gpu/terrain` 10, `map-import/src` 6,
`app/src/game/world` 6, `app/src/content/map` 6, `data/src/schema/maps` 5, `content/map-source` 4,
`desktop/src/maps` 0, `app/src/routes.ts` 0.

- **Cadence.** The integrator rebases `feat/map-editor` onto `main` once a day, between integrations.
  After that rebase it runs the standard gates (plus `test:content` once M1-04a has landed) and fixes
  what broke before the next integration. Packages in flight pick up the new tip with
  `git rebase --fork-point feat/map-editor`.
- **New files over shared files.** The editor lives in `packages/editor` and
  `packages/app/src/entries/editor/`; its strings in its own lazily loaded catalogue, one file per
  stage and language (M2-02); its styles in its own sheet that reads `foundation.css` tokens. A shared
  file (menu, routes, i18n catalogues, `foundation.css`, `world-renderer.ts`) gets the smallest edit in
  a commit of its own, so a rebase conflict is one hunk.
- **Port main's map changes on every rebase.** Before resolving, list `main`'s new commits that
  touch `packages/data/src/schema/maps`, `packages/data/src/missions`, `packages/data/src/map-modules`,
  `packages/map-import`, `tools/asset-pipeline/src/stages/maps`, `app/src/content/map`,
  `app/src/entries/map` and `app/src/game/world`. A new field, opcode, module or test fixture there is
  carried into the v1 format in the rebase, never dropped.
- **The format switch never leaves the branch red.** M1 switches one document at a time, converter,
  loader, consumers and fixtures together (M1-04a to M1-04c, M1-05, M1-06a and M1-06b), so every
  intermediate tip loads and plays every map. Game code keeps its in-memory world-build inputs; the
  world build lowers v1 ids and names to the numeric program the sim runs today, which FORMAT.md
  names as its principle.
- **Version numbers.** `IR_VERSION`, `SAVE_FORMAT_VERSION` (now 210), the installed-map record version
  (3), the desktop manifest version (2) and the room envelope version (4) collide with `main` on every
  rebase that bumps them. Resolve by taking `main`'s value plus one.
- **Goldens.** The format switch aims at no sim change on the corpus. A golden or state hash that
  must move (continents at load, roads, M0-S5) moves in one named commit, redone on rebase if `main`
  moved it too.

## Milestones

Each milestone ends in a state the owner can look at in a preview.

| Milestone | The owner sees |
| --- | --- |
| M0 Spikes and sign-off | measured answers to the risks below; the spike outcomes that can change the format written into FORMAT.md; each stage's design signed off |
| M1 Format v1 and import | every map loads, looks and plays as before on the new documents; the list of maps whose outcomes changed |
| M2 Editor opens any map read-only | menu button, editor route drawing any map through the game's renderer with weather, shell, undo, save into the game's list |
| M3 Terrain | painting ground, height, water, tint and roads with incremental redraw on a 650 x 650 map; weather areas; region tools; resize |
| M4 Objects | trees, stones, deposits, animals, fish, scatter brushes |
| M5 Players and starts | roster, tribes, colours, relations, starts with buildings, settlers and stock, lobby settings, computer plan |
| M6 Rules | the Reguły stage on real maps up to 526 rules, recipes, how the match ends, Dodatki |
| M7 Texts and files | languages, missing translations, briefing pages, uploads, files sent with a room |
| M8 Check and export | problem list with jump-to, intended marks, drafts, zip export and import |
| M9 Library, first screen, Zagraj | Moje mapy with autosave, first screen, New map, Zagraj and the way back, sub-maps |
| M10 Polish and merge preparation | translations, help, performance numbers, contracts, final gates |

## Status and dependencies

`Day 1` marks packages that can start on the first day. Conflicts name shared files or schemas that
make two packages unsafe to run at the same time. Only the integrator edits the Status column.

| Id | Title | Size | Depends on | Conflicts with | Day 1 | Status |
| --- | --- | --- | --- | --- | --- | --- |
| M0-S1 | Ground materials and transition rule | medium | - | - | yes | done |
| M0-S2 | Terrain region redraw cost | medium | - | - | yes | done |
| M0-S3 | World and entities without a running sim | small | - | - | yes | done |
| M0-S4 | Script round trip over the corpus | medium | - | - | yes | done |
| M0-S5 | Continents and roads: changed outcomes | small | - | - | yes | done |
| M0-S6 | Library writes at size | small | - | - | yes | done |
| M0-S7 | Briefing assets and Opus in the browser | small | - | - | yes | done |
| M0-D1 | Spike outcomes into FORMAT.md | small | S1, S4, S5, S7 (each part when its spike reports) | FORMAT.md | no | every part written; owner's confirmation of the choices open |
| M0-D2 | Shell, Terrain, Rules and Check sign-off | small | - | UI.md, mockup files | yes | done |
| M1-01 | Lane codec and the format contracts | small | - | `packages/data/AGENTS.md`, root `AGENTS.md` | yes | done |
| M1-02 | Baseline dump and equivalence check | small | - | - | yes | done |
| M1-03a | Document schemas and canonical writer | medium | M1-01 | - | no | done |
| M1-03b | Script schema and the typed-line table | medium | M1-03a | - | no | done |
| M1-03c | Validation stages and reasons | medium | M1-03b | - | no | done |
| M1-04a | Content joins to data; terrain lift | medium | M1-03a, M1-02, M1-11, M0-D1 (S1 part) | M1-05 (`packages/map-import/src/convert.ts`, `tools/asset-pipeline/src/stages/maps/convert.ts`) | no | done |
| M1-04b | Computed lanes in `derive/` | medium | M1-04a, M0-D1 (S5 part) | - | no | done |
| M1-04c | Terrain consumers switched | medium | M1-04b | M1-05 (loader) | no | done |
| M1-05 | Texts, briefing, meta and assets end to end | medium | M1-03c, M1-02 | M1-04a, M1-04c | no | done |
| M1-06a | Script lift in the importer | medium | M1-04c, M1-05, M1-03c, M0-D1 (S4 part) | - | no | done |
| M1-06b | Lowering and the world build switched | medium | M1-06a | - | no | done |
| M1-07a | Listing, rules fingerprint, content stamp | medium | M1-06b | - | no | done |
| M1-07b | Sub-maps joined and resolved | medium | M1-07a | `sim/src/save` | no | todo |
| M1-08 | Transfer and map stores on v1 | medium | M1-05, M1-07a | - | no | todo |
| M1-08b | Per-document writes in the map stores | medium | M1-08 | `desktop/src/maps`, `app/src/content/map-source/` | no | todo |
| M1-09 | v1 fixture and remaining format contracts | small | M1-06b | - | no | todo |
| M1-10 | Road seeding | medium | M1-04c, S5 | `sim/src/systems/roads`, goldens | no | done |
| M1-11 | Ground-kind table in the IR | small | S1 | `IR_VERSION` | no | done |
| M1-12 | `docs/formats/MAP-FOLDER.md` for v1 | small | M1-06a | - | no | done |
| M2-01 | `packages/editor` scaffold | small | - | `package-lock.json` | yes, first | done |
| M2-02 | Route, menu button, lazy editor catalogue | medium | - | main-menu, i18n | yes | done |
| M2-03 | Editor map model | medium | M2-01, M1-03c | - | no | done |
| M2-04a | Read-only world view | medium | M2-02, S3 | - | no | done |
| M2-04b | Entities in the view and `bench:editor` | medium | M2-04a | - | no | done |
| M2-05 | Shell | medium | M2-04a, M2-06, M8-01, M0-D2 | - | no | done |
| M2-05b | Hex layers and the hex line | medium | M2-05, M2-04b | - | no | done |
| M2-06 | Undo history | medium | M2-01 | - | yes | done |
| M2-07 | Save to the library | medium | M2-03, M1-08b, S6 | - | no | todo |
| M2-08 | Model-to-renderer bridge | medium | M2-03, M2-04a, M1-06b | - | no | todo |
| M2-09 | The shell hands every stage the real map model | small | M2-08 | - | no | todo |
| M2-09 | `test:boot` on the editor route | small | M2-04a | - | no | done |
| M2-10 | First-download check for the editor | small | M2-02 | - | no | done |
| M3-01a | Materials and ground variants | medium | S1, M2-03, M1-04b, M1-11 | - | no | done |
| M3-01b | Transitions in a box and hand picks | medium | M3-01a | - | no | done |
| M3-02a | Region rebuild of the ground in render | medium | S2 | `world-renderer.ts` | no | done |
| M3-02b | Region rebuild of objects and minimap | medium | M3-02a | `world-renderer.ts` | no | done |
| M3-02c | Typed-array ground mesher and shared terrain shaders | medium | M3-02a | - | no | done |
| M3-03 | Ground, height and water brushes | medium | M3-01b, M3-02b, M3-02c, M2-05, M2-06, M2-08 | - | no | todo |
| M3-04 | Popraw pole and hand-picked cells | medium | M3-03 | M3-03 files | no | todo |
| M3-05a | Region select, copy, paste, mirror, half turn | medium | M3-03, M4-01, M5-02b | - | no | todo |
| M3-05b | Quarter turn and paste between maps | medium | M3-05a | - | no | todo |
| M3-06 | Resize and blank map | medium | M3-01b, M4-01, M5-02b, M6-01a, M2-05 | - | no | todo |
| M3-07 | Tint, road and weather tools | medium | M3-03, M1-06b | M3-03 files | no | todo |
| M3-08 | Selection fills and height noise | small | M3-05a | M3-03 files | no | todo |
| M4-D | Objects stage sign-off | small | - | UI.md, mockup files | yes | done |
| M4-01 | Landscape objects | medium | M4-D, M2-03, M2-05, M2-06, M2-08 | - | no | todo |
| M4-02 | Scatter brushes | medium | M4-01 | - | no | todo |
| M4-03 | Animals, fish, object eraser, find | medium | M4-01 | - | no | todo |
| M4-04 | Object selection, properties, clipboard and the jump to a thing's stage | medium | M4-01, M4-03, M5-02a, M6-08 | - | no | todo |
| M5-D | Players stage sign-off | small | - | UI.md, mockup files | yes | done |
| M5-01 | Roster, relations, lobby and start settings | medium | M5-D, M2-03, M2-05, M1-06b | - | no | todo |
| M5-02a | Starts and kits | medium | M5-01, M2-04b, M2-08, S3 | - | no | todo |
| M5-02b | Units, families, deleting a seat | medium | M5-02a | - | no | todo |
| M5-02c | Buildings and people in the Objects stage | small | M5-02b, M4-01 | - | no | todo |
| M5-03 | Computer plan tab | medium | M5-01, M6-02, M6-04 | - | no | todo |
| M5-04 | Start comparison | medium | M5-02a, M3-01a | - | no | todo |
| M6-01a | Rules model | medium | M2-03, M0-D1 (S4 part) | - | no | done |
| M6-01b | Rule operations | medium | M6-01a | - | no | done |
| M6-02 | Sentence renderer and search | medium | M2-01, M2-02, M1-03b | - | no | done |
| M6-03a | Rule list | medium | M6-01a, M6-02, M2-05, M0-D2 | - | no | done |
| M6-03b | Rule editor and picker | medium | M6-03a, M6-01b | - | no | done |
| M6-04 | Slot pickers and map picks | medium | M6-03b, M2-04a | - | no | done |
| M6-05 | Recipes and how the match ends | medium | M6-03b, M2-07, M1-06b | - | no | todo |
| M6-06a | Dodatki: the siege form | medium | M0-D2, M6-01a, M6-03a | - | no | done |
| M6-06b | Dodatki: the other forms and sub-map list | medium | M6-06a | - | no | done |
| M6-07 | Tribute and signal forms | small | M6-04 | - | no | done |
| M6-08 | „Miejsca” and „Grupy” tabs | medium | M6-04, M6-07 | - | no | done |
| M6-09 | Goal text, „Przesuń czasy” and sound preview in the rules stage | small | M6-04, M7-01 | - | no | done |
| M7-D | Texts and files sign-off | small | - | UI.md, mockup files | yes | done |
| M7-01 | Texts and translations | medium | M7-D, M1-05, M2-03, M2-05 | - | no | done |
| M7-02 | Briefing pages | medium | M7-01 | - | no | done |
| M7-03 | Uploads and assets | medium | M7-01, M0-D1 (S7 part) | - | no | done |
| M7-04 | A room sends the map's files | medium | M7-03, M1-08 | `app/src/content/transfer/` | no | todo |
| M7-05 | Picture and recording slots on a briefing page | small | M7-02, M7-03 | - | no | done |
| M8-01 | Problem model | medium | M2-01 | - | yes | done |
| M8-02 | Game-side refusals and drafts | medium | M1-07a, M2-07 | `app/src/content/map-source/sources.ts` | no | todo |
| M8-03 | Check stage and jump-to | medium | M8-01, M2-05, M0-D2 | - | no | done |
| M8-04 | Checks catalogue | medium | M8-01, M6-01a, M5-02b, M4-03 | - | no | todo |
| M8-05 | Zip export and import | medium | M2-07, M7-03 | - | no | todo |
| M9-D | Library, first screen and Zagraj sign-off | small | - | UI.md, mockup files | yes | done |
| M9-01 | Moje mapy and autosave | medium | M2-07, M9-D | - | no | todo |
| M9-02 | First screen and New map | medium | M9-01, M3-06 | - | no | todo |
| M9-03 | Zagraj and the way back | medium | M9-01, M8-02 | system menu, lobby | no | todo |
| M9-04 | Sub-maps in the editor | medium | M9-01, M6-04, M8-05, M1-07b | - | no | todo |
| M9-05 | Original-format maps from disk | medium | M9-02, M8-05, M1-08, M7-03 | M8-05 („Wczytaj z pliku”) | no | todo |
| M10-01 | Rules fingerprint in saves | small | M1-07b | `sim/src/save` | no | todo |
| M10-02 | Translation review | medium | every package that adds strings | i18n | no | todo |
| M10-03 | Editor help pages | small | M9-03 | - | no | todo |
| M10-04 | Performance pass | medium | M3-03, M9-01, M6-03a | - | no | todo |
| M10-05 | Contracts and docs | small | every package except M10-06 | AGENTS files | no | todo |
| M10-07 | End-to-end journeys | medium | M9-03, M9-04, M9-05, M8-05, M3-07, M4-03, M5-02c, M6-05, M7-02 | - | no | todo |
| M10-06 | Final rebase, gates and review | medium | every other package | - | no | todo |

Day one, in parallel: M0-S1 to M0-S7; M1-01 (then M1-03a on its tip); M1-02; M2-01 (integrate it
first, it is minutes), then on its tip M2-06 and M8-01; M2-02. The sign-offs M0-D2, M4-D, M5-D, M7-D and
M9-D run beside the engine packages, one at a time, since the owner reviews them in turn and any change
they bring lands in UI.md and the stage's mockup files. A sign-off gates only the interface packages of
its stage. M0-D1 has one part per spike that can still change the format (S1, S4, S5, S7); each part
lands when its spike reports and gates only the packages named in its row.

Day-one packages touch disjoint files: M1-01 `packages/data/src/map-format/lanes.ts` and two
contracts; M1-02 `packages/app/test/real-content/maps/`; M2-01 `packages/editor/`, the root
`tsconfig.json`, root `AGENTS.md` package list and `package-lock.json`; M2-02 `packages/app/src/`
route, menu, platform and i18n files; M2-06 `packages/editor/src/history/`; M8-01
`packages/editor/src/check/`. M2-01 declares one package export per folder so M2-06 and M8-01 never
edit a shared barrel. Spikes keep their probes in the ignored `bench-out/`.

## M0 Spikes and sign-off

A spike measures and decides. It lands code only when that code becomes the start of the package
that depends on it; otherwise its probe stays in the ignored `bench-out/<spike id>/`. Its numbers and
decision go into its report; the thresholds are under "Risks and spikes".

#### M0-D1 Spike outcomes into FORMAT.md (small, design, owner review)
Goal: the format is closed except where a spike can still change it. This package writes each such
outcome into FORMAT.md, closes its unknown, and asks the owner where a choice is the owner's.
- Parts, each landing when its spike reports: S1 (the material lane's vocabulary, U4; whether the
  ground-kind table enters the IR); S4 (raw-line and drop counts, U5, U11, the R56/R66 spelling);
  S5 (the owner accepts the list of maps whose outcomes change, or keeps continents baked, U3; the
  roads count and meaning, U6); S7 (the asset caps in "Assets", U7, U8).
- Also for the owner: whether a translation stores the source text it was written for, which UI.md's
  „do sprawdzenia” tag would need to survive a reload (FORMAT.md's strings document has no such
  field today).
- Verify: owner review of the changed FORMAT.md sections; `npm run check:docs`.

## M1 Format v1 and import

The owner sees every map load, look and play as before. Converters write v1 directly and never
go through a migration chain (FORMAT.md "Import of original maps").

#### M1-07b Sub-maps joined and resolved (medium)
Goal: sub-maps join their parent at import and play through the sub-map pair.
- Scope: `StartSubMission` by sub-map id instead of the campaign pair pool
  (`packages/app/src/entries/map/sub-missions.ts`, `subMissionPool` and the transition lookup), joining
  at import when every pair resolves to one map, the campaign catalogue
  (`tools/asset-pipeline/src/stages/campaigns.ts`, `listings.ts`: joined sub-maps leave it), saves that
  name a sub-mission map (bump `SAVE_FORMAT_VERSION` and regenerate its fixture here). FORMAT.md
  "Engine work" items 9 and 13 (campaigns index).
- Verify: `npm run test:content`; `npm run test:slow`; a campaign with a sub-mission played into and back
  in a preview.
- From M1-06a: a lifted `StartSubMission` holds the `{ campaign, mission }` form on every map
  (`liftScript` knows one folder); this package rewrites the `map` field to the sub-map id where the
  pair joins, and `renamedMap` (`packages/map-import/src/convert.ts`) already moves the script
  document's header with the others.

- From M1-06b: lowering writes a `StartSubMission` of a sub-map id as the pair
  (`SUB_MAP_CAMPAIGN_ID`, the sub-map's place in `meta.subMaps` from 1), and nothing in the app reads
  that campaign number yet: the transition would look the pair up among the campaign's maps and
  throw "expected one map, found 0". This package resolves it inside the current map.
- From M1-07a: `mapRulesFingerprint` (`packages/data/src/map-format/fingerprint.ts`) hashes the main
  map's `{ terrain, script }`; joined sub-maps enter it as a `subMaps` key by sub-map id, present
  only when the map has one, so a map without sub-maps keeps its fingerprint. Its callers are
  `mapsIndexEntry` and `verifyMapDocuments`; a room sends no sub-map documents, so decide what the
  handshake hashes. The order of `meta.subMaps` sets the lowered sub-map numbering
  (`SUB_MAP_CAMPAIGN_ID` pairs) yet stays outside the hash, since meta is: reordering the sub-maps
  changes what plays under an equal fingerprint unless their order joins the hash. The listing
  lowers with `meta.subMaps`; the pipeline's `mapsIndexEntries` copies `MapDatConversion.index`, and
  the campaign stage reads the mission slot through `missionOf` (`documents.meta.listing.campaign`).

#### M1-08 Transfer and map stores on v1 (medium)
Goal: rooms, installed catalogue maps and the desktop store carry v1 documents.
- Owner's ruling, one form of a map everywhere: every converter writes the v1 documents, the
  catalogue API included. The content build writes a small conversion view (the IR rows the lift
  joins on) and the API reads it from its data directory, keyed by the IR version; the app hands the
  same view to its import worker. The API's conversion store keys on the view's IR version with `MAP_FORMAT_VERSION` (FORMAT.md "Engine work" item 17).
- Scope: `packages/app/src/content/transfer/` (envelope keys at `codec.ts:28`, envelope version 6 to 7),
  `packages/app/src/content/map-source/` (`files.ts` suffixes, record version 3 to 4 with its fixture),
  `packages/desktop/src/maps/` (the suffix rule at `installed.ts:21` accepts four voice languages and
  `.wav` only; manifest version 2 to 3), both sides of the IPC in one commit; the travel rule moved off
  `meta.provenance` to the listing row and installed record, so editor maps can be delivered
  (`mapDeliveryAllowed`, `codec.ts`). A room never sends sub-map documents. FORMAT.md "Engine work" items
  14 and 15 (documents). Not: sending assets through a room (M7-04).
- Raised bounds (FORMAT.md "Engine work" item 15): the inflate bound of a received envelope from
  `MAX_MAP_DOCUMENT_BYTES` + 1 KiB (64 MiB) to that plus the base64 of 24 MiB of assets (32 MiB) and
  their keys, about 96 MiB (100,700,000 bytes, computed); `MAX_CACHED_MAP_BYTES` (`cache-store.ts`)
  from 64 to 144 MiB, a proposal: one envelope with 24 MiB of assets is about 35.2 MiB of stored text
  (computed), so 128 MiB holds three and the four maps `MAX_CACHED_MAPS` keeps need 144 MiB.
  `MAX_BLOB_BYTES` and the relay's message bound stay: an envelope with 24 MiB of assets is about
  26.4 MiB of gzip (computed).
- From the recording decision: the bounds above are computed from the 16 MiB measurement of
  [briefing-assets.md](research/briefing-assets.md); the unit test builds its envelope with 24 MiB of
  assets.
- Verify: standard gates, `npm run test:slow`, `npm run test:desktop`,
  `ON_RELAY_PARITY=on npm run test:content`; a unit test that an envelope at the raised inflate bound
  decodes and one byte past it is refused.
- From M1-04c: envelope version 4 carries the terrain document as served. `verifyMapDocuments`
  decodes it to refuse a bad lane, then the boot (`entries/map/boot.ts`) and the network save check
  (`entries/main-menu/network/save.ts`) decode it again, about 8 ms each on lowcypustyni2: the verified
  parse is frozen, and decoded lanes are typed arrays it cannot freeze, so the handle keeps the
  document. The save check also lowers the terrain to restore the world, about 0.46 s on
  lowcypustyni2, and the boot lowers it again; handing the lowered terrain on needs a cache keyed by
  the handle and the IR. The local import's request (`LocalImportRequest`) carries the view, which
  the main menu fetches from `/map-conversion-view/<irVersion>.json`.
- From M1-07a: the API keys its stored conversions and the content path by IR version and map
  format (`converted/<ir>-<format>/`, `/v1/content/<ir>/<format>/maps/`), but the catalogue verdict
  (`CatalogConversion`, `serverStatus` in `entries/main-menu/catalogue/model.ts`) and the installed
  record (`InstalledMapRecord`) gate on `irVersion` alone, and `CatalogConversion` takes no new
  field, since released clients parse browse entries strictly. Before any `MAP_FORMAT_VERSION` bump
  without an `IR_VERSION` bump, the API sends the map format in a response header beside
  `CATALOG_GAME_VERSION_HEADER` and the client folds it into `serverStatus`, together with the
  installed record's format; until then a format bump also bumps `IR_VERSION`. The listing row's
  `provenance` is the converter's input (`MapsIndexSource.provenance`), not a document field. An
  installed record and a room cache entry keep the fingerprint the old function wrote: the record
  reads as an update once the API converts again, the cache entry misses.

#### M1-08b Per-document writes in the map stores (medium)
Goal: an autosave writes only the documents that changed, on web and desktop, and a full store
reaches the page as a reason it can name.
- Scope: `packages/app/src/content/map-source/store.ts` and `storage.ts`: a store operation that
  replaces named documents of one stored map and its record in one transaction, without the
  delete-all of `dropInTxn` before the write; `packages/desktop/src/maps/store.ts`: the same as one
  commit, a new generation folder with the changed files written, every unchanged file hard-linked
  from the live generation, each written file flushed with `fsync` before the manifest rename, one live
  generation kept; the IPC for it in `packages/desktop/src/maps/channels.ts`, `src/preload.ts`,
  `src/window/create.ts` and `packages/app/src/view/platform/desktop-bridge.ts`, both sides in one
  commit. Assets are immutable and never rewritten by an autosave: a write names them only when they
  are added. A full disk or quota reaches the page as one recognisable error on both platforms:
  `QuotaExceededError` and `MapStorageFullError` on web, and on desktop a typed failure the app maps to
  the same error, since an IPC rejection keeps only its message and `ENOSPC` arrives today as a plain
  `Error` that `localImportMessage` (`packages/app/src/entries/main-menu/catalogue/local-import.ts`)
  reads as a generic failure. The record and manifest versions bump with their fixtures if their
  layouts change. Not: the editor's save (M2-07), the save states (M9-01).
- From the recording decision: [lane-encoding.md](research/lane-encoding.md) measured writes and
  quota with 16 MiB of assets; a write timing taken here uses 24 MiB, the map cap.
- From M0-S6, worth carrying into the tests: a stored map survives a refused write whole, checked
  against a store whose space is really used up (a small disk image for the desktop store and for a
  browser profile, since the DevTools quota override has no effect in Chromium 158).
- Verify: standard gates, `npm run test:desktop`, `npm run test:content`; unit tests in
  `packages/app/test/content/map-source/store.test.ts` and `packages/desktop/test/maps/store.test.ts`
  that a one-document write leaves the other files byte-equal and a refused write leaves the stored
  map whole.

#### M1-09 v1 fixture and remaining format contracts (small)
Goal: the first fixture of the migration chain and the contract text that goes with it.
- Scope: `packages/data/test/fixtures/map-format/v1/` (one small map with every document, every rule
  shape, a sub-map, a raw line and an asset) and its read test; an empty `map-format/migrate/`;
  `docs/DATA-FORMAT.md` map section; `docs/formats/MAPDAT.md` fixes (fish tail, `emt` corner mask, from
  derived-lanes.md); a TESTING.md matrix row for the format; M1-02's baseline file, its
  `ON_FORMAT_BASELINE` paragraph in TESTING.md and the `mapFingerprint` export it added to the sim
  package's index removed, unless another caller uses that export by then.
- Verify: `npm run check:docs`; the fixture test reads the fixture and compares the canonical
  re-encoding byte for byte.
- From M1-06b: the baseline test holds named normalisations (`inFormatOrder`, `storedLine`), since
  the format stores sets and group rows in its own order; with them every one of the 179 maps
  compared equal on every seam, and the dump was recorded over the base tip with the same test. The
  fixture should hold what lowering reads back: an `unparsed` row of a typed section (`playerdata`
  `player` of a seat above 15), a computer seat's `unparsed` line, a rule with a header line in its
  `unparsed`, a `repeat`, a `skip` and a raw line (`packages/data/test/map-format/lower/script.test.ts`
  shows each lowered).

## M2 Editor opens any map read-only

#### M2-07 Save to the library (medium)
Goal: the editor saves a map into the store the game lists from, on web and desktop, and it is in
the New Game list at once.
- From M2-02: the editor route holds the document (the browser's leave question, the leave guard)
  only while the map has unsaved changes; this package adds the editor to the guard with that
  condition, and gives the update flow an editor place of its own with its own wording.
- Scope: `packages/editor/src/io/save.ts` (documents, minimap via `packages/map-import/src/minimap.ts`,
  row via `mapsIndexEntry`); `packages/app/src/content/map-source/` an editor source kind kept without an
  original archive (`store.ts` refuses a local map without its source today) and valid for a map
  format version rather than an IR version (`sources.ts:61`); new ids as UUIDs; a shipped or catalogue
  map is saved as a copy under a new identity; the record and manifest versions bump with fixtures, one
  commit for both sides.
- From M0-S6: encoding and the write run in a worker, never on the main thread. The worker keeps the
  lanes it last saved and receives only the lanes changed since (1 MB of `elevation` posts in 0.1 ms,
  the whole 1000 x 1000 model in 7 ms). The documents a save considers come from the model's change
  count (`MapModel.edited`), and among them the canonical text decides: a document equal to the stored
  one is not written, so an edit undone before the save writes nothing and keeps the revision. On web
  the worker writes IndexedDB through M1-08b's operation; on desktop it posts the commit over a
  `MessagePort` to the shell's main process, which needs a preload channel that hands the page's port
  to the shell and the matching line in
  `packages/desktop/AGENTS.md` ("Its preload exposes only..."), a deliverable of this package's first
  commit.
- Verify: `npm run test:desktop`; a unit test that a saved editor map stays listed after an IR version
  change; preview: save, open New Game, the map is listed and plays.
- From M2-03: `saveDocuments(map, edited, stored, stamp)` (`packages/editor/src/io/save-documents.ts`)
  is that rule. It writes each candidate whose canonical text differs from the stored one, then the
  meta document at the next revision with the stamp, and returns the store's texts after the writes;
  the identity comes from the stored meta text alone, never from the model. Take
  `savedAt = model.generation` when a save starts and `model.edited(savedAt)` as the candidates, each
  terrain with the lanes and dictionaries it changed; once the write succeeded `savedAt` becomes that
  count, so edits made meanwhile stay listed. The worker keeps the store's texts (its `MapFiles` at
  open) and a `MapContent` of its own lanes, and receives the changed lanes and changed dictionaries.
  `decodedTerrainOf` shares the lanes it reads: clone, never transfer. A terrain's format view and its
  canonical write take 51 and 65 ms on 650 x 650, 129 and 109 ms on 1000 x 1000 (Node 26, M2 Pro,
  loaded machine); a save without a changed terrain builds none. Adding or removing a sub-map (M9-04)
  also adds or deletes its files, which the save step does not cover.
- From M7-03: the bytes of a map's pictures and recordings sit in `model.assetFiles`
  (`packages/editor/src/model/asset-files.ts`) by the id their hash gives, the opened map's and every
  upload of the session, whether or not `meta.assets` lists them; `openMapModel(documents, files)`
  takes the store's `MapFiles.assets`. A save writes the files `meta.assets` lists and the store
  lacks, and leaves the others.

#### M2-08 Model-to-renderer bridge (medium)
Goal: an edit to the model reaches the screen without a full reload.
- From M2-04b: the editor's world is the world a match starts in, built by the match's own builder
  (`buildMapWorldFromInputs` with an observer's session, seed 1 and the script off) in
  `packages/app/src/entries/editor/view/world/`, because the renderer picks a building's skin and a
  settler's look by entity id: any other build order shows the author another map than the player
  gets. A test compares the two worlds entity by entity. The seam for a prebuilt terrain graph
  therefore goes into `buildMapWorld` (`entries/map/world.ts`), shared with the match. What a rebuild
  must change: the worker builds once and ends; the authored building bodies are baked once by entity
  id into the sheet the renderer takes when it is made; the snapshot is a fixed dependency of the view
  loop; the static layer's binding is one way (cleared scenery and retired quads do not come back).
  Building the largest map's world takes 1.0 to 1.3 s in the worker, the snapshot reaches the main
  thread in 4 to 11 ms. Units of a closed seat are hidden as in a match; no shipped map has any.
- Scope: `packages/app/src/entries/editor/view/bridge.ts`: lowering a changed box of the v1 terrain to
  the scene lanes the renderer draws (`terrainMapToScene` for the box), handing it to M3-02a's region
  method once that exists (a whole `setTerrain` until then). Units have one owner, the sim's own build:
  a unit edit sends the edited documents to M2-04b's worker, which rebuilds the editor world with the
  collision terrain and the terrain graph kept from the last build, and the snapshot it posts replaces
  the drawn one. Until it arrives the view shows feedback at once: the building ghost
  (`updatePlacementGhost`) for a building or a signpost, a node marker (`updatePlacementOverlay`) for a
  settler, an animal or a vehicle and for a deleted unit. Edits made while a rebuild runs wait and only
  the newest document is built. A ground, height, water, road or landscape object edit drops the kept
  terrain, and the next rebuild makes it again (1 to 1.5 s on 650 x 650 in the worker; the drawn
  snapshot stays until then).
- Sim seams, in `packages/sim`, each in a commit of its own:
  - a prebuilt graph: `SimOptions` (`packages/sim/src/simulation.ts:185`) takes a `TerrainGraph` that
    `buildTerrainGraph` made from the same map and content, instead of building one, and the
    constructor drops the road mirror (`syncRoads`, `nav/terrain/graph.ts:280`) a graph kept from an
    earlier world carries;
  - only if the unit edit row of `bench:editor` misses its target with the first seam: the per-world
    caches the placement tick builds from terrain and landscape objects (walk-block mask, landscape
    block counts, route regions; engine-reuse section 8) seeded from a base kept with the graph.
  Palisades join the placement tick, so the build takes one tick.
- Verify: a unit test that the scene lanes of an edited box equal the same box of a full lowering of
  the edited map; a sim unit test that a world built on an adopted graph, after earlier worlds used it,
  has the snapshot and `hashState` of a world built from the map; standard gates and
  `npm run test:content`; the unit edit row of `bench:editor` against "Measuring"; preview: a unit and a
  terrain edit through a debug command redraw. If the row misses 300 ms after both seams, report it
  before building further: the fallback patches the drawn snapshot for a move and a delete only, and an
  added unit still waits for the rebuild.
- From M3-02a: the region method is `WorldRenderer.updateTerrainRegion(box, 'height' | 'ground')`, and
  `finishTerrainEdit()` ends a stroke. The bridge keeps the scene lanes it gave `setTerrain` as `number[]`
  and writes the lowered box into them in place; a ground or transition dictionary may only gain names
  at its end (anything else throws). `box` holds every cell whose lane changed, brightness included,
  which reaches past a height edit; a box past the map is clipped. `'ground'` covers a box whose height
  and brightness changed too. The map must carry a brightness lane. `setTerrain` stays for loading and
  for a resize. The app builds its own height fields for picking and the objects' lift
  (`entries/editor/view/scene.ts:70`, `entries/map/boot.ts:264`), whose `maxLift` does not grow: the
  bridge or M3-02b takes the renderer's instance through an accessor or raises its own with
  `raiseMaxLift`. `finishTerrainEdit` tones the grounded buildings from the `cells` array last given to
  `setGroundColours`: the bridge rewrites that array in place where the edit changed a cell's colour
  before calling it, or hands a new array to `setGroundColours`.
- From M3-02b: the editor view reads its height field from the renderer (`renderer.elevationField()`,
  `entries/editor/view/scene.ts`): one field for the ground, culling, picking and the objects' lift,
  whose highest lift grows with `updateTerrainRegion`; read it again after every `setTerrain`. After an
  `updateTerrainRegion` that changed heights or shading, the bridge calls
  `WorldRenderer.moveMapObjects(moves)`: each drawn record whose lift or shade changed (its node, or a
  cell of its walk footprint, within the edited cells plus one) maps to the same object placed
  again, its other fields the same, `lift` from the renderer's field (`liftAtNode`, left out at 0) and
  `brightness` from `renderer.brightnessField()` over its walk footprint as `loadMapObjects` reads it,
  and a clip's `once.rest` placed again the same way. The layer then holds what a load of the new
  records builds; a pair that batches otherwise is removed and added, correct but slower. `loadMapObjects`
  places a record in a closure (`placeAt`, `content/object-gfx/objects.ts`), so the bridge moves that
  out to place one again, and keeps the new records in its placement map. Before `finishTerrainEdit`
  it rewrites the box of the cell colours it gave `setGroundColours` with
  `writeCellColoursInBox(ground, width, box, colourOfPattern, cells)`; `loadMinimapCellColours` keeps
  its per-pattern colours to itself, and a name the ground dictionary gains needs its page read. The
  minimap picture is this package's too: it bakes its scene once (`createMinimapSurface`), and a height
  edit moves the map's mean height, which every cell's light reads, so at a stroke's end the bridge
  hands the surface a new scene and the worker rebakes the whole picture (the cell field alone 158 ms
  on 650 x 650, 341 ms on 1000 x 1000).
- From M3-01a: a cell's brightness is `shadeRule(source, grounds)(column, row)`
  (`@open-northland/data/map-format`) with the `shade` lane written over it; make the rule again
  after the pattern dictionary gained a name. The cells to recompute are
  `shadeReachOfElevation(box, width, height)` for an `elevation` change and
  `shadeReachOfGround(box, width, height)` for a `groundA` or `groundB` change
  (`@open-northland/editor/terrain`): ground changes the brightness too, since a cell beside a void
  triangle is black. A stroke's `groundA` and `groundB` boxes span whole row runs and hold unchanged
  cells. `shade` and `roughness` changes of a ground stroke arrive at its end, from the upkeep; a
  `shade` change then only takes an exception equal to the rule out of the lane, so the drawn value
  stays.
- From M3-01b: a ground stroke changes `transitionsA1` to `transitionsB2` at each flush, each lane
  with the box of the values that changed, up to two cells past the changed ground, and the
  `transitions` dictionary gains the records it lays. With „Chroń ręcznie poprawione pola” off a
  `shade` change also arrives at a stamp, where the brush took an exception off a cell: that one
  moves the cell's brightness to the rule's, unlike the `shade` changes of a stroke's end.
- From M2-03: the bridge listens with `model.listen`. A `cells` change carries its lane and a
  `CellBox` for `updateTerrainRegion`: `elevation` and `shade` (an exception changes the brightness)
  take `'height'`, `groundA/B` and `transitions*` take `'ground'`, `tints` the vertex colours;
  `materials` and `picks` draw nothing. A `nodes` change carries a `NodeBox` in half-cell nodes:
  `objectType`, `objectLevel` and `objectOwner` add, remove or move sprites, `roads` the road layer,
  `roughness` only the world. A `names` change says a dictionary grew or shrank at its end: an index
  names the same thing only while its name stays, so map model indexes to the scene's by name and let
  the scene's dictionaries only grow. A `document` change of the script asks for a rebuild. Lane
  changes arrive at each `flush` of a stroke and again, as the edit's whole boxes, on every undo and
  redo. A stroke's end is no model event: `finishTerrainEdit` and the minimap rebake run after
  `history.end()`, `undo()` and `redo()`. The model holds no brightness: compute it with `derive/` over
  the elevation box grown two rows up, then take the `shade` lane where it is not
  `NO_SHADE_EXCEPTION`. The world worker gets a terrain as `decodedTerrainOf(scope.terrain)` cloned
  (51 / 129 ms a scope on 650 / 1000), or the lanes cloned and converted in the worker.
- From M1-06b: `lowerScript(document, rows, { texts, subMaps })`
  (`packages/data/src/map-format/lower/script.ts`) gives `{ script, entities }`; the app's
  `lowerMapScript(document, ir, { strings, meta })` (`content/map/loader.ts`) wraps it and the
  editor's scene calls it once the IR is in (`entries/editor/view/scene.ts`), passing `entities`
  to `EditorWorldInputs`. Lowering is whole-document: no part of it lowers one unit or one rule.
  A document with an empty field, an id that names nothing or a name the content lacks throws
  `ScriptNotLowered` (`reason`, `where`), which `lowerMapScript` throws on as `MapScriptUnreadable`,
  the failure a match tells the player of. The editor's scene catches it, so a draft draws as a map
  without a script until the bridge decides what a draft shows.

## M3 Terrain

#### M2-09 The shell hands every stage the real map model (small)

Stages receive `model: null` and every landed stage was verified with a fixture model in a probe.
This package opens the map named by `?editor=` as a `MapModel` (`openMapModel` over the served
documents and their files), hands it to every stage and to the view through the bridge of M2-08,
and removes the no-model variants and their strings (`rules.list.unavailable`,
`texts.unavailable`).

Verify, on three existing maps of different kinds (a campaign map with a long script, a
multiplayer map, a map with add-ons): the rules list, an opened rule, the texts table, the
briefing pages and the files open with the map's own content; a changed rule, text and file undo
and redo; the map marks of an opened rule stand where the map has them; no console error.
Record the pass as a probe under `scripts/` or the acceptance scenes, as TESTING.md says.

From M2-08: the view already opens the model and draws from it. `loadMapModel(mapId, names)`
(`entries/editor/view/scene.ts`) reads the five served documents of the main map through
`validateMap` and opens what passes the shape stage, a map the game refuses included; it loads no
asset file and no sub-map, so a map whose meta lists a sub-map does not open yet (no content map
lists one). `openMapView` holds that model and still gives `mountEditorShell` `model: null`: this
package passes the model and its asset files on. Keep the one `History` the view makes
(`settlingHistory`, `view/bridge.ts`) for every stage: its `end()`, `undo()`, `redo()` and a `record()`
outside a group tell the bridge an edit ended, which no stage does itself. The bridge draws the
main map only (`subMap` null). A probe edits through `window.__opennorthlandEditor` (`model`,
`history`, `idle()`), as `bench:editor`'s unit edit row does. A script the content cannot lower draws
as a map without a script, and the loader warns of it at every rebuild.

#### M3-03 Ground, height and water brushes (medium)
Goal: the Terrain stage's brushes with size, the height tools, water, the outline, all through the
history.
- From M0-D2: the „Podłoże” palette is the 22 grounds of UI.md "Teren" under the Polish names of
  GLOSSARY.md, void last as „Pustka”, the material name in the tooltip and in search; Alt + click on
  one of the six materials no tool paints picks nothing and says so. The tool grid is six to a row.
- From M2-06: a stroke is one history group, opened on pointer down and closed in a `finally` on
  pointer up; the brush command wraps its lane diff in a `Change` that reports the changed box to the
  bridge (M2-08), since the history does not redraw.
- Read: UI.md section 3; FORMAT.md "Terrain document".
- Scope: `packages/app/src/entries/editor/stages/terrain/`, `packages/editor/src/terrain/` commands
  with the brush constants of UI.md (steps, falloff). Brush outline through the placement overlay
  (`updatePlacementOverlay`, `world-renderer.ts:848`). Produces the eight Terrain tool icons (one
  batch). Adds the stroke window to `bench:editor`.
- From M0-S2: „Podnieś”, „Obniż”, „Wygładź”, „Nierówności” and „Ustaw wysokość” take M3-02a's in-place
  path, „Podłoże” its block rebuild, and „Woda”, which writes ground and height, the rebuild with the
  objects moved in place (M3-02b). The renderer's share of a radius-5 stamp on 650 x 650 leaves 3 to
  7 ms of the 8 ms for the editor's own work per stamp (the material stamp, M3-01a's variants, M3-01b's
  transitions, M1-04b's brightness and roughness over the box); the stamp window measures them
  together. The boxes of one frame are joined and each block rebuilt once. Brush size 25 was not
  measured: as a radius its ground box spans up to nine blocks, and if it misses 8 ms it takes risk 2's middle
  band. S2's numbers were taken at a load of 8 to 15 on 10 cores; take the stamp and stroke windows
  on a quiet machine and report them beside S2's.
- From M3-02a: the five height tools send `'height'`, „Podłoże” and „Woda” send `'ground'` to
  `updateTerrainRegion`, with one call per frame for the frame's joined boxes; `finishTerrainEdit()`
  runs in the stroke's `finally`. The renderer's share is in M3-02a's Result line.
- From M3-02b: the five height tools and „Woda” also move the objects standing on the changed cells,
  through the bridge's `moveMapObjects` call (M2-08) in the same frame as `updateTerrainRegion`; its cost
  is in M3-02b's Result line. The shore waves (`setGroundWaves`) bake their lift at load and
  `GroundWaveLayer` has no move seam: this package gives them a way to follow a „Woda” edit.
- From M3-02c: the renderer's share of a radius-5 ground stamp, `updateTerrainRegion` alone, medians:
  1.5 to 1.6 ms at a random place and 2.6 ms on a block corner (four blocks rebuilt), 3.1 ms with the
  next frame, on 650 x 650; 1.6 ms, 3.1 to 3.2 ms and 3.6 to 3.7 ms on 1000 x 1000. That leaves about
  5 ms of the 8 ms for the editor's own work on the worst box. The height path is unchanged (0.13 to
  0.26 ms). Apple M2 Pro, Chromium 158 headless, load 4.6 to 5.6 on 10 cores.
- Verify: unit tests of the height falloff and of „Wygładź” on a hand-built grid against values written
  by hand; one test that a stroke is one undo step restoring every lane it changed; the `bench:editor`
  script's stamp and stroke windows against "Measuring"; preview on a 650 x 650 map; owner review.
- From M3-01a: build the rules once per content, `groundRules` (3 ms; M3-01b's note has its call). Per
  stroke: `edit = model.editTerrain(subMap)`, `upkeep = terrainUpkeep(terrain, edit, rules, options)`,
  `stroke = groundStroke(terrain, edit, rules, upkeep, { material, spread: true })`; per stamp
  `stroke.paint(cells)` with the cell indexes of the covered vertices, then `edit.flush()`; in the
  `finally`, `upkeep.settle()` before `edit.finish(step)`. „Podłoże” offers `rules.materials` whose
  `tool` is `'ground'` (22, void last), „Woda” those of `'water'` (`water shallow`, `water 2x2`); a
  material of `tool` null is the one Alt + click refuses. The stroke does not check the tool.
  „Wypełnij podłożem…” and „Zamień podłoże…” are one `paint` with `spread: false`. A height tool
  calls `upkeep.elevationChanged(box)` after its writes, and „Woda” does both. The editor's share,
  Node 26 on an Apple M2 Pro at a load of 10 to 14 on 10 cores: a radius-5 stamp (79 vertices) 0.03
  to 0.05 ms, a radius-16 stamp (797) 0.13 to 0.30 ms, on 650 x 650 and 1000 x 1000 alike; a
  stroke's end 0.1 to 1.2 ms.
- From M3-01b: the rules are `groundRules(mapConversionView(ir), ir.gfxPatternTransitions)`, and the
  upkeep `terrainUpkeep(terrain, edit, rules, { protectHandPicked })`, the option being „Chroń
  ręcznie poprawione pola” as it stands when the stroke begins. The upkeep bakes the transitions
  inside `groundChanged`, which `groundStroke.paint` calls each stamp, so „Podłoże”, „Woda” and the
  fills get them with no further call, and each `edit.flush()` tells the four `transitions*` lanes
  with the boxes of the values that changed. `paint` also tells the upkeep the cells the brush
  covered; a height tool calls `upkeep.covered(cells)` itself, with the cells of its stamp, beside
  `elevationChanged(box)`. A triangle's two layers are compared together with the map before the
  edit, not before the stamp, and rewritten together: where a later stamp brings the rule's answer
  back, they take back the values they held, so one
  edit gives the transitions of one comparison however many stamps or materials it paints. With
  the protection off a covered cell and its six neighbours lose their `shade` exception at the
  stamp, which moves the drawn brightness then and not at the stroke's end. The editor's share with
  transitions, medians of three runs, Node 26 on an Apple M2 Pro at a load of 15 to 25 on 10 cores,
  650 x 650 and 1000 x 1000 alike: a radius-5 stamp (79 vertices) 0.08 to 0.17 ms, a radius-16
  stamp (797) 0.40 to 0.81 ms (1.2 ms in one run), the higher figures where every stamp lands on
  fresh ground; the first stamp of a stroke, which makes the recorder's buffers for the four
  transition lanes, 0.2 to 0.6 ms at radius 5 and 0.8 to 1.1 ms at radius 16 (2.6 ms in one run);
  the stroke's end 0.15 to 1.4 ms, and 4 to 9 ms beside road-like roughness exceptions, as M3-01a
  measured it. The protection off costs nothing a median shows.
- From M2-03: a stroke is ONE terrain edit and one history group, never an edit a stamp: the lane
  recorder allocates a lane-length buffer per lane an edit touches, which a stroke pays once.
  `history.begin(name)` on pointer down, `const edit = model.editTerrain(subMap)`, per stamp the
  writes and `edit.flush()`; in the stroke's `finally`,
  `try { const change = edit.finish({ name, stage: 'terrain' }); if (change) history.record(change); } finally { history.end(); }`,
  since `finish` throws after undoing an edit whose kept values a lane refuses. Measured on 650 x 650
  and 1000 x 1000 (Node 26, M2 Pro, load 12 to 24): a radius-5 stamp inside a stroke 0.10 ms, the
  stroke's finish 0.13 and 0.28 ms, its undo and redo 0.01 ms; a radius-5 stamp as an edit of its own
  0.22 + 0.20 and 0.39 + 0.42 ms, radius 16 0.71 + 0.16 and 0.78 + 0.28 ms (stamp + finish); an undo
  step keeps 3,190 B at radius 5, 18,158 B at radius 16 and 15,486 B for 30 stamps of radius 5.
- From M6-04: the shell arms the map for a click (`shell/armed.ts` `MapPick`: banner with „Anuluj”, a
  drag's size in hexes or nodes, right button and Esc cancel, `frame.setArmed` opens a wide stage's
  pane at half the frame) and passes the left button's hint to the status bar; a stage reaches it
  through a narrow interface of its own, as the Rules stage's `RulesMap` (`stages/rules/map-marks.ts`)
  does. The marks over the sprites are `marks/layer.ts` (`PlaceMark`, `MemberMark`, drawn per change
  and per view range, screen-sized badges).
- From M2-08: a brush writes the model and ends its history group, nothing else: no call to the
  renderer or the bridge. `bindModelToView` (`entries/editor/view/bridge.ts`) writes each flushed lane
  box into the scene lanes at once and, in a microtask of the same task, redraws the boxes joined in
  one `updateTerrainRegion` (`'ground'` when a ground or transition lane is among them), then places
  the objects on the moved ground again, so ground and objects are on the renderer before the next
  frame. One task is one region redraw: stamp once per frame. The shell's ground layers are drawn
  again at each redraw; the ground's cell colours, `finishTerrainEdit`, the minimap's rebake and the
  world's rebuild run when `history.end()` settles the bridge. The legend of „Wysokości” keeps the
  range the map opened with, and the shore waves do not follow, as M3-02b says. Measured through the
  bridge, model writes included, from a stamp to the next task, headless Chromium 159 on an Apple M2
  Pro at a load of 4 to 6 on 10 cores, medians of 30 stamps in forest: on 650 x 650 a radius-5
  height stamp 3.1 ms and a radius-16 one 11.1 ms, a radius-5 ground stamp 3.7 ms and a radius-16 one
  6.0 ms; on `magiczny_las` 4.6, 22.3, 4.0 and 7.7 ms. A stamp places again every object whose walk
  footprint can lie on the changed ground, up to the content's widest footprint from its node
  (`walkFootprintReach`), which is most of a small stamp's cost in forest. A stroke's end costs the main thread 28 to 33 ms
  on 650 x 650 (56 to 90 ms on 1000 x 1000, taken before the object loader kept its types): the
  minimap's scene and the buildings' tone are made over every cell. The world drawn after a terrain
  stroke arrives 1.7 to 2.1 s later on 650 x 650 and 0.4 s on `magiczny_las`; until then the hex
  layers and the units stand as before the stroke.

#### M3-04 Popraw pole and hand-picked cells (medium)
Goal: pick a transition or a shade in one cell; show hand-picked cells; keep them as FORMAT.md says.
- Scope: as M3-03.
- From M3-01b: `rules.transitions` (`@open-northland/editor/terrain`) reads the content for the
  rule: `kindOf(pattern)` and `kindOfRecord(record)` give a ground kind as an index into
  `GROUND_KINDS` (`@open-northland/data/map-format`), `recordAt` one of a kind's first two records
  by the place. A lane value is `overlayValue(edit.nameIndex('transitions', record), pair)`, the
  pair of a corner mask `pairOfCorners(triangle, corners)` (`terrain/transition-rule.ts`, not yet
  exported from the folder; `PAIR_BY_CORNERS` of `@open-northland/render/data` is the table). A
  cell in `picks` is skipped by every stroke; a cell an edit takes out of `picks`
  (`edit.set('picks', cell, OUT_OF_SET)`) takes the rule's overlay in every layer the next time
  `transitionBake(terrain, edit, rules.transitions).rewrite(box)` passes it
  (`terrain/transition-bake.ts`), which is what „Przywróć dobór automatyczny” needs for one cell:
  the upkeep's `covered` frees a cell together with its six neighbours. `edit.before(lane, index)`
  reads a value as it was before the edit.
- Verify: a test that a variant writes the expected `transitions` values and joins `picks`;
  „Przywróć dobór automatyczny” removes the pick and the exception; preview with the „Rodzaje podłoża”
  view.

#### M3-05a Region select, copy, paste, mirror, half turn (medium)
Goal: select, copy, paste, move, mirror and half turn a region with its terrain, objects and units.
- Scope: `packages/editor/src/model/region.ts`, the Terrain stage. A pasted unit gets a new id; a rule
  reference into the region is not copied.
- Verify: unit tests that a mirror twice and a half turn twice give the original region back, and
  that a pasted region's units have fresh ids; preview.

#### M3-05b Quarter turn and paste between maps (medium)
Goal: the quarter turn resamples and says so; the clipboard survives opening another map.
- Verify: unit test that a quarter turn of a region of one ground gives a region of that ground with
  the turned size; preview between two maps.

#### M3-06 Resize and blank map (medium)
Goal: grow or crop on a chosen side with a picture of the result and the list of what is lost; a new
map of a size up to 1000 x 1000 and one ground.
- From M2-06: an undo step's lane diff writes into the array objects it saw. Resize replaces the
  lanes, so its `Change` restores the very same array objects on revert, or older steps undo into
  arrays the model no longer holds.
- Scope: `packages/editor/src/model/resize.ts`, a Terrain dialog.
- Verify: unit tests that growing keeps every node's content at its shifted node and that a crop lists
  exactly the objects, units and rule places outside the new size; preview.
- From M2-03: a scope's terrain is fixed in `model/map-model.ts`; this package makes it replaceable,
  and its change tells the listeners every lane over the whole map and every dictionary.
- From M3-01a: a blank map holds one material on every vertex and, in both triangles of each cell,
  `rules.patternAt(rank, column, row)`, which is what a stroke bakes. `groundStroke` and
  `terrainUpkeep` take the lane arrays when they are made, so make them after a resize, never
  across one. A crop moves the map's edge and takes triangles from the nodes along it: report each
  lost triangle of the cells beside the new edge through `upkeep.patternChanged`, so an edge node
  that lost a triangle drops its roughness exception, then call `groundChanged` for that strip, so
  a `shade` exception equal to the 0 the shading rule gives at the edge leaves the lane.
- From M6-06a: the siege's points are inline nodes the fit stage holds to the lattice: a resize moves
  them with the map and a crop lists the ones it cuts off.
- From M6-06b: a placed hero's point (`heroes.placed[n]` `x`, `y`) is one of them too.

- From M3-01b: a blank map of one material holds no transition (`NO_OVERLAY` in the four lanes and
  an empty `transitions` dictionary), which is what the rule gives ground of one kind. The rule lays
  nothing in the two cells along each edge, and a stroke compares with the map before its edit cell
  by cell, so it cannot see an edge that moved: after a crop the cells that came into the frame
  keep the overlays they stored, and after growing the old frame stays bare until a stroke changes
  the ground there. Make `terrainUpkeep` after the resize, with the rules and the option of
  M3-03's note.

#### M3-07 Tint, road and weather tools (medium)
Goal: „Barwa”, „Droga” and „Obszar pogody” of UI.md section 3, all through the history.
- From M0-D2: „Barwa” shows one swatch per distinct colour of the table (135 and „Bez barwy”),
  each the lowest entry of its colour, with the entry number in the tooltip.
- Read: UI.md section 3; FORMAT.md "Terrain document" (`tints`, `roads`) and "Start" (`weather`);
  [engine-reuse.md](research/engine-reuse.md) on the tint path.
- Scope: as M3-03, plus `packages/editor/src/terrain/weather.ts` for the weather areas. Tints redraw
  through the path `SetVertexColor` uses (`applyTerrainVertexColors`); the weather field rebuilds
  from the edited areas. „Droga” lays the one road as a set of nodes (FORMAT.md `roads`). Inputs: S3 on the vertex colour table. Produces the
  four tool icons.
- Verify: unit tests that „Tylko ląd” leaves a water cell's tint, that a road stroke skips water
  nodes and that a stroke of each tool is one undo step; the `bench:editor` stroke window for a tint
  stroke against "Measuring"; preview of a tinted map and of a map with rain and snow areas.
- From M1-10: the world build lays the document's `roads` before tick zero: `lowerTerrain` writes
  them to `TerrainMapFile.roads`, the collision terrain carries them as `TerrainMap.roads`, and
  `newWorldSim` (`packages/app/src/game/world/build.ts`) calls `systems.seedMapRoads`. A stroke
  therefore needs no game code: the match and the editor's world (`buildMapWorldFromInputs`) pick
  the edited set up at their next build. Only the nodes `TerrainGraph.isWalkable` holds are laid:
  water, rock, void and the map frame (land no lattice edge leaves) get none, so a stroke that keeps
  to walkable ground is laid whole and a node elsewhere stays in the document unlaid. The static
  layer keeps the map's scenery on the document's road nodes (`StaticLayerObjects.roads`, 1,136
  objects stand on painted roads in the corpus, mostly grass and ferns); a road built in the match
  clears its node's scenery as before.
- From M1-06b: `start.weather` lowers to the script's weather rows unchanged, and `SetWeather` to
  `hx hy half snow density` of its square place. `lowerTerrain` moved to
  `packages/data/src/map-format/lower/terrain.ts` unchanged.

#### M3-08 Selection fills and height noise (small)
Goal: „Wypełnij podłożem…”, „Zamień podłoże…”, „Ustaw wysokość…” and „Nierówności”.
- From M0-D2: „Wypełnij podłożem…” writes exactly the vertices inside the selection, without the
  stamp's step to neighbours; void is a ground it may write.
- Scope: as M3-03 and M3-05a; the noise amounts are editor design values beside the brush constants.
- Verify: unit tests that a replace changes exactly the vertices of the first ground and reports
  their count, that hand-picked cells stay under „Chroń ręcznie poprawione pola”, and that the same
  seed gives the same heights; preview of a whole-map replace on a 650 x 650 map.

## M4 Objects

#### M4-01 Landscape objects (medium)
Goal: place and remove single trees, stones, deposits, chests and the other landscape objects with
levels, one object per node; walls and gates with owners.
- Read: UI.md section 4; FORMAT.md "Terrain document".
- Scope: `packages/app/src/entries/editor/stages/objects/`, `packages/editor/src/objects/landscape.ts`;
  the categories of UI.md, chosen by IR kind; sprites through `MapObjectLayer.add` / `remove` and
  `loadMapObjects` over a one-placement list. Produces the four Objects tool icons.
- Verify: unit tests that a second object on a taken node is refused and that an owner is accepted only
  on walls and gates; the `bench:editor` script placing window against "Measuring"; preview.
- From the design gaps: the object level has a field per kind (UI.md section 4 "Options"): „Wzrost”
  for a growing object, „Zawartość skrzyni” for a chest (1 to 96, the editor's names), „Ile sztuk”
  for a pile of goods. The eraser's filter has one chip per category, eight with „Efekty” and „Inne”.
- From M2-03: the object lanes are `objectType` (`NO_OBJECT` where none stands), `objectLevel` and
  `objectOwner` (`NO_OWNER`), dense over the nodes. Removing an object clears its level and owner, and
  a level or owner where no object stands is refused. One placement as an edit of its own costs
  0.56 ms on 650 x 650 and 1.43 ms (up to 4.8) on 1000 x 1000, most of it the recorder's lane-length
  buffers (about 24.5 MiB for the object lanes at 1000 x 1000); anything that places or removes many
  objects at once is one edit.
- From M2-08: the stage writes the object lanes and ends its history step; the bridge draws them. It
  places the objects of each changed node box again through the map's own loader
  (`DrawnLandscape`, `entries/editor/view/landscape.ts`; `landscapeObjectLoader`, which reads a
  type's art on first use), so the stage calls neither `MapObjectLayer.add` nor `loadMapObjects`. The
  view keeps its sprites by node; no placement ordinal outlives an edit. An object on a node the
  world draws itself (a field, a chest, goods, a wall) or builds over stays off the static layer, and
  which nodes those are comes with the world rebuilt at the edit's end: a chest just placed shows as
  its static picture until then. An object edit is a terrain change to the world, so that rebuild
  makes the collision terrain anew (1.7 to 2.1 s on 650 x 650, 0.35 s on `magiczny_las`, in the
  worker). One object placed as an edit of its own costs the main thread 5.4 ms on 650 x 650 from the
  write to the next task, the model's edit, the sprite and the post to the worker included (headless
  Chromium 159, Apple M2 Pro, load 10 to 16 on 10 cores, median of 12).

From the design audit: this package also builds the view layer „Zasoby złóż” (UI.md, view layers) and replaces the stage card `shell.notBuilt` and `mouse.nothing` for the Objects stage.

#### M4-02 Scatter brushes (medium)
Goal: one stroke places a natural group, from presets kept as data
(`packages/editor/src/objects/presets.ts`, editor design values), seeded per stroke. Produces the
fifteen scatter preset pictures.
- Verify: a unit test on a hand-built 20 x 20 grid that a stroke never puts a kind on ground its preset
  excludes, never two objects on one node, and with „Tylko tam, gdzie to rośnie” off still never a land
  object on water; preview; owner review of the look.
- From the design gaps: „Rozsiej” places grown plants; the switch „Różny wiek” draws each plant's
  growth state by the stroke's seed (UI.md section 4 "Options").
- From M2-03: one scatter stroke is ONE terrain edit, never an edit an object: an edit allocates a
  lane-length buffer for each object lane it touches (about 24.5 MiB at 1000 x 1000, 1.4 ms and up to
  4.8 ms for one placed object), which a stroke pays once.

#### M4-03 Animals, fish, object eraser, find (medium)
Goal: animals as units, fish swarms, the eraser that leaves ground alone, find on map, the walking
and building view layer.
- Verify: unit tests that a herd of N places N animal units and that a shoal off water is refused;
  preview.
- From the design gaps: the 501st shoal is refused at the cursor with „na mapie jest już 500 ławic”
  (UI.md section 4 "Refusal").
- From M2-03: an eraser stroke and a herd are one edit each, as in M4-02. The terrain's `fish` is
  held as the document's list with no edit of its own yet: this package adds it to the terrain edit,
  with its undo and a change told to the listeners.

## M5 Players and starts

#### M4-04 Object selection, properties, clipboard and the jump to a thing's stage (medium)

Read: UI.md, the Objects stage („Zaznacz”, „Zaznaczaj”, properties, several objects, clipboard) and
the shell rule that a click on a thing opens its stage (the 12 px rule); SPEC.md "Shell".

- The „Zaznacz” tool with the „Zaznaczaj” filter, a hit test that costs by what is under the
  pointer, moving by drag, and the properties panel (Rodzaj, Właściciel, Ilość, Pozycja, the links
  „Grupy” and „Używają go reguły”).
- Several objects: the summary, Kopiuj, Wklej and Usuń, a clipboard that survives a change of map,
  and the dialog „Usunąć obiekty z grup?”.
- From any stage, a click on a thing on the map opens the stage that owns it with the thing
  selected.
- From M6-08: the properties' „Grupy” links open the group's form in Reguły through
  `RulesStage.openGroup(id)` (`stages/rules/stage.ts`), as the Texts stage's „Gdzie” does.

Verify: each move, paste and delete is one undo step; a pasted object off the map is refused with
its reason; the hit test on a 1000 x 1000 map with dense scenery is measured.

#### M5-01 Roster, relations, lobby and start settings (medium)
Goal: edit seats 0 to 15 with colour, name, tribe and control, relations (teams included), lobby
options, the match goal table, the ore yield preset (the only room default) and the script's start
section (papers, map bans).
- From M2-04b: the view hides the units of a closed seat as a match does, since it is the match's
  world. If the Players stage must show them, the seam is an option of `buildMapWorld`. A match's
  own projections are absent in the editor: door signs, smoke, hearts over a player's animals, a
  tower's crew flag, open gates; the owner decides here whether ownership marks get a view toggle.
- Read: UI.md section 5; FORMAT.md "Seats and the lobby".
- Scope: `packages/app/src/entries/editor/stages/players/`, reusing
  `packages/app/src/entries/main-menu/lobby-controls/`; `packages/editor/src/players/seats.ts`.
- Verify: unit tests that each control writes FORMAT.md's "Written as" row and that `mapLobbySlots` and
  `authoredVacantMode` then read the lobby column; that teams read back from relations; preview of the
  lobby on the saved map.
- From the design gaps: UI.md section 5 now places what M5-D left open. This package builds
  „Zamknięte” (the control, the row, the hollow start mark, the note with „Otwórz gracza”, the two
  Sprawdzenie rows; the view keeps hiding the seat's units, so `buildMapWorld` needs no option),
  „Papiery” and „Zakazy mapy” in the start detail, „Blokady tej pary”, the two „Dla wprawnych”
  switches and „Kolory z mapy”. Before building, confirm against the lobby and the map card what
  `hideInMenu` and `lobby.hidden` each hide, and that a `type: 'none'` seat may keep its lobby row
  and its `computer[]` entry through validation; UI.md states both as the design intends them.
  `start.papers` stores a building only, so a converted „Zezwolenie na naukę” or „na produkcję”
  cannot name its profession or good: report what the lift does with those rows.
- From M2-05b: a converted building or person of the script's player 20 shows no owner in the view:
  the world build leaves an owner past seat 15 out (`components.isValidPlayer`), so „Właściciele” draws
  no pennant for it and the grey „20” pennant UI.md once named cannot occur. Showing „20 dzikie” in
  the view needs M1-06a to carry `seat: 'wild'` onto the unit and the world build to keep it on the
  entity; decide here whether the editor shows it and how.
- From M6-01b: the line „Jak kończy się gra: {choice}” reads `readEnding(meta, script)`: `choice`, and
  `waiting` for „czeka na graczy”. On a skirmish the goal table's goods and inhabitants rows are the
  ending's: `setEnding` writes and removes them and keeps the `wonByMission` and `lostByMission`
  rows, so this stage writes no such row. A scenario's ending rule names seats: the lowest human seat
  wins, and „Pokonanie rywali” waits for every other seat in use that can die (a `neverDies` seat is
  no rival). After a roster change `readEnding(...).written` reads `outdated`; opening Reguły rewrites
  it (M6-05).
- From M7-01: a player's name is a record of the strings document (`seats[].name`). The player row
  edits it as „Teksty reguł” does, with `setText` and `commitTextEdit` (`@open-northland/editor/texts`),
  finding the record's entry by its `place` in `mapTexts(model).entries()`; the required language's
  step is „nazwa gracza”. A new player's name takes `newTextId` (`texts/records.ts`). Player rows
  in „Teksty reguł” lead nowhere yet: `rowLeads` (`stages/texts/row-words.ts`) gets the seat case.
- From M1-06a: a converted building, person or animal of player 20 is `seat: 'wild'` on its unit,
  and so is one of a player that is neither a seat nor 20 (none in the corpus); M1-06b's lowering
  decides what reaches the entity. The corpus's seat rows lift
  with `name` and `shortName` text ids, `neverDies` (349 lines) and `hideInMenu` (16 `[playermisc]`
  lines, which the game does not read); 8 computer programs belong to seats the roster lacks, and
  stay in `computer` without a seat row. A `[multiplayer]` `playerfixcolors` lifts to
  `lobby.fixedColours` (3 maps true, 42 false).
- From M1-06b: a unit of `seat: 'wild'` lowers to script player 20, which the world build gives
  no owner, so nothing in the snapshot tells a wild building or person from an unowned one: the
  view reads `'wild'` off the document's unit. A seat lowers to a roster row by its tribe's type id
  (a civilization or monster the content joins, else the map does not lower), `computer` as `ai`,
  its `name` as the strings document's text at lowering, so a renamed seat shows after the script
  is lowered again. Seats, relations and locks lower in the document's order, which is ascending;
  a relation or lock the document cannot hold as a pair lowers from `unparsed` after them.

#### M5-02a Starts and kits (medium)
Goal: a seat's start (its headquarters, or its first unit when it has none) placed and moved with its
kit; kits always place a headquarters.
- Scope: `packages/editor/src/players/kits.ts` (the kit table from shipped multiplayer maps, UI.md
  "Start detail"; footprint radii, rings and `MIN_START_GAP_HEXES` as editor design values), placement
  and „Przestaw”, „Skopiuj start innym graczom”. Placing or moving a start is one edit for the whole
  kit, so the view rebuilds once (M2-08); while the author drags it, the headquarters shows as the
  building ghost and the kit's other units as node markers.
- Verify: unit tests that a placed kit's units sit at their offsets or the nearest free node, that a
  start closer than the gap is refused, and that „Przestaw” moves a people-only start's units together; the saved map's starts play in `?map=`.
- From M6-04: „Postaw start” arms the map through `shell/armed.ts` (`MapPick` with `drag: null`,
  `stays` for arming the next player); a start's mark can join `marks/layer.ts` as a `PlaceMark` of
  kind `point` or a mark of its own beside it.
- From M2-08: a unit edit is one `model.setDocument(null, 'script', ...)` inside a history step. At the
  step's end the bridge posts the lowered script to the world's worker, which builds the world again
  on the collision terrain and the terrain graph it kept, and `DrawnWorld.show`
  (`entries/editor/view/drawn-world.ts`) puts it in place of the one drawn: the snapshot, the authored
  building bodies, the landscape objects under the buildings, the weather areas, the tints, the
  ambient swarms, the hex layers and the hex line. Edits made while a world builds are answered by
  one build of the newest documents. From the edit to the frame that draws the rebuilt world,
  medians of six moves of one building, headless Chromium 159 on an Apple M2 Pro at a load of 7 to
  10 on 10 cores: `magiczny_las` 236 ms, `lowcypustyni2` 139 ms, `wielka_kolonizacja_iii_1_0` 474 ms,
  650 x 650 mirrored 801 ms (776 ms headed in `bench:editor`, its load gate not met), 1000 x 1000
  mirrored 1,776 ms. The 300 ms target is missed on the large maps: the worker's build is 760 of the
  801 ms, spent spawning the map's harvestables from its 600,000 objects and not in the caches the
  second sim seam names, so that seam was not built; the main thread holds no task over 50 ms. The sprite sheet holds the tribes
  the opened map fields, so a unit of another tribe draws without its art until the map is opened
  again. Documents that build no world leave the drawn one and warn.
- From M2-08, in this package's scope: the feedback between a unit edit and the rebuilt world. The
  stage that makes the edit holds a building ghost (`updatePlacementGhost`) for a building or a
  signpost, and a node marker (`updatePlacementOverlay`) for a settler, an animal, a vehicle and a
  deleted unit, from the edit until `DrawnWorld.listen` answers with the world that has it. The stage
  knows the unit's type, tribe and node, so nothing is lowered for it. M5-02b and M5-02c need the
  same hold for their units, buildings and people: build it once, where all three reach it.

From the design audit: this package also builds the view layer „Okolice startów” and switches it on when the Players stage is entered (UI.md, view layers and the Players stage).

#### M5-02b Units, families, deleting a seat (medium)
Goal: buildings with level and stock, settlers, vehicles, signposts and families as units, links by
unit id, trade agreements of a building group, deleting a seat with what it owns.
- Verify: unit tests that deleting a seat removes its units and empties the rule fields that name it,
  and that deleting a unit drops the family links naming it; preview.
- From the design gaps: „Oferty handlowe” (UI.md section 5): an offer is edited per building and
  stored on its buildings group; the first offer of a building in no group creates the group. At
  most 60 offers a map. A unit's fields no control edits (home and workplace, crew place,
  experience, behaviour, gathered good, load) travel with it through move, copy and paste, and show
  as the read-only line „Z mapy: …”; a converted unit of player 20 shows the chip „20 dzikie”.
- From M6-06a: the siege names seats (stronghold, each target and its raider) and the format's fit
  stage refuses a module that names a seat the map lacks (`assertMapModulesFitMap`): deleting such a
  seat takes it out of the siege or switches the siege off, and the dialog says so.
- From M6-06b: the gear schedule's seats, each hero's seat and the death drops' withheld seats name
  seats too (`mapModuleSeats`). Deleting such a seat takes it out of the gear and death drops lists
  (`setGearSeat`, `setWithheldSeat`, which refuse the last one: switch the add-on off then) and deletes
  the seat's heroes (`deleteHero`, or switch the heroes off with the last).

#### M5-02c Buildings and people in the Objects stage (small)
Goal: the „Budynki i ludzie” category of the Objects stage places, selects and edits units outside a
start (UI.md section 4).
- Verify: a unit test that a person placed for a seat is a unit of that seat; preview.
- From the design gaps: a building's properties carry „Oferty handlowe”, the same rows as the start
  detail; the foot of the stage says what the view hides of closed seats (UI.md section 4).

#### M5-03 Computer plan tab (medium)
Goal: the per-seat conditions and tasks in sentence form, named conditions over the slots the format
stores (FORMAT.md "Computer seats"), times in mm:ss.
- Read: RULES.md section 6.
- Verify: round trip of every corpus AI table in `npm run test:content`; a unit test that picking a
  signal moves the condition to its slot and rewrites the task references; preview.
- From M1-06a: the corpus lifts to 702 computer seats with 1,228 conditions and 2,352 tasks
  (`liftComputer`, `packages/map-import/src/script/computer.ts`). 12 second condition lines for a
  slot are dropped on 2 maps and one `not` keeps its first slot; no reference or combinator lifts as
  `never`. An `onExternal` condition registers the signal `sg<slot>` of its slot as a
  `SetExternalFlag` line does: 53 signals over the corpus. A seat's undecoded `[AIData]` lines are its
  `unparsed` (none in the corpus has a seat).
- From M6-04: the slot popovers are `stages/rules/slots/`: `choiceList` (search from 9 entries, the
  arrows), `typedValue` (number or mm:ss, bounds said, a value past one taken only on the second
  confirm), `slotChoices` for the lists of a field kind, `pickPlace` (`slots/map-picks.ts`) for a new
  place picked on the map and named, as one step with the field. `slotPick` reads a rule line's
  field; a computer task's field needs its own small table into the same picks. New signals take
  `addSignal` (lowest free slot 0..99 among the signals).
- From M6-07: the signal form (`stages/rules/signals/signal-form.ts`) lists the computer conditions
  that wait for a signal (`signalWaits` in `signals/links.ts`: `onExternal` at the signal's slot) as
  plain lines, each saying „nadany na starcie” and whether a rule the game plays sends it to that
  seat, under the note `rules.things.computerLater`; make each line a link into the plan and drop the
  note once the plan exists.
- From M6-08: the place and group forms (`stages/rules/places/form.ts`, `groups/form.ts`) name the
  computer seats whose plan uses the thing (`computerUsers`, `computerSeats` in
  `stages/rules/things/lines.ts`) in one plain line under the same note, and deleting the thing says
  the plan loses it; make those links too.

#### M5-04 Start comparison (medium)
Goal: per start, buildable space, trees, stone, deposits, fish and walking distance to rivals.
- Scope: computed on demand over `groundLattice` and the sim's nav types; the radius as an editor
  design value.
- Verify: unit tests on a hand-built map with known counts and a known route length.

## M6 Rules

#### M6-05 Recipes and how the match ends (medium)
Goal: the twelve recipes of RULES.md section 5 as functions and forms, and the always-visible
match-end setting. Produces the recipe pictures.
- From M0-D2: the scenario ending that writes the elimination rule is „Pokonanie rywali”, and so is
  its folder.
- Verify: per recipe a unit test of the rules it writes; one recipe's rules fire in a headless run of
  the saved map through `npm run mission:script`; preview.
- From M6-01b: the writer is `setEnding(meta, script, setting, label, edited?)`, committed with
  `commitEndingEdit` as one step over the script and the meta document. `label` is the choice's name
  in the author's language and names a new folder; rewriting the same choice keeps the names, and
  rewriting a rule nobody changed keeps its folder's and its own id even when the choice changes, so
  a rule that waits for it now waits for the new ending. `readEnding` gives the line its state:
  `setting` holds the numbers read back from the written rule or row, null where nothing written
  holds them (the form then shows UI.md's defaults, 200 and 60:00, which the map does not store);
  `written: 'edited'` (ending rules, or goal table rows that count goods or people, the author
  changed) asks „Zostaw jako moje reguły” (`'keep'`) or „Usuń te reguły” (`'remove'`), and
  `setEnding` throws there without the answer; kept rows stay and get no row written over them.
  `removed` names the folder that went and counts the goal table rows that went, for the toast with
  „Cofnij”; the lines of other rules that named a rule that went are emptied, so the toast can count
  `usesOf` of its rules before the commit. On opening Reguły, when not `waiting` and
  `written` is `none` or `outdated` for a choice that writes a rule, write it with `setting` or the
  form's values and say so in a toast. A recipe that writes a shortcut's lines uses `addShortcut`.
- From M6-03b: while no rule is open the right column shows the card `opened.nothingOpen`
  (`stages/rules/opened/column.ts`, `show(null)`); „Gotowe reguły” take its place there.
- From M1-06a: over the lifted corpus `readEnding` reads `current` on every map: `ownRules` on the
  134 scenarios and on the 11 skirmishes whose goal table holds `goalwonbymission`, `eliminate` on
  the other 34 skirmishes. No corpus goal table holds a goods or inhabitants row, so no map reads
  `edited` and none offers a setting to prefill. `actionRows` pairs 225 `SetDiplomacy` rows written
  both ways, 6 house unlocks and 6 job unlocks; `repeatTimes` reads an interval on 116 of the 527
  repeating rules, a pause on 4, and no time on 407, which fire at every check while their
  conditions hold.
- From M6-04: a recipe's place field is the slot's pick: `pickPlace(deps, kind, purpose, proposed,
  made, ended)` from `stages/rules/slots/map-picks.ts` arms the map, the dialog names the place with
  its position typed again and drawn as typed, and `made` gets the new place to write with
  `addPlace`; a preview mark goes through `RuleMarks.preview`. New groups take `addGroup` (the lowest
  number the kind's space lacks).
- From M7-02: „Odprawa na start” in the list of the Odprawy tab (`stages/texts/pages/list.ts`) is
  disabled with the tip `rules.list.recipesNotBuilt`; it opens „Gotowe reguły” in Reguły with a trail
  back (UI.md "Tab „Odprawy”"). A recipe that shows a page writes it with `addPage`.
- From M6-08: `pickPlace` takes its banner as `{ purpose, detail, proposed }`, so a recipe's field
  words its own; what the map shows while a tab other than the rule list is open is
  `RuleMarks.showTab` (`TabMarks`), and a recipe's form adds its kind there. Places and groups a recipe
  makes show at once in „Miejsca” and „Grupy”.
- From M6-07: „Sklep” opens and prices its tribute with `addTributeOpening(script, strings, language,
  opening, place, label)` (`rules/script/tributes.ts`): one rule, on at start, with `CreateTribute`
  and one `AddTributeGoods` per good, at most `MISSION_TRIBUTE_GOODS`, the description written as a
  new text; commit it with `commitScriptAndTextsEdit`. A form whose values are a draft for the session
  until one button writes them is `stages/rules/signals/opening.ts`, built on the add-on controls.
- From M1-06b: `goals` lower to the match's goal table with goods as type ids, and a document
  without `goals` to no table; the `lobby`'s presence alone makes the lowered script a multiplayer
  one that plays by that table (`mapScriptWorld`). `repeat` lowers to a last `ActivateMission` of
  the rule's own index, `skip` to a rule that does nothing and keeps the next rule's index, and
  `require` to its `successfullif` code; a `MissionWon` or `MissionFailed` is found in the lowered
  program as before.

## M7 Texts and files

#### M7-04 A room sends the map's files (medium)
Goal: a joining player receives pictures and voices with the documents, inside the 32 MiB limit
(`packages/net-protocol/src/limits.ts:52`).
- Scope: `packages/app/src/content/transfer/`, `cache-store.ts`; envelope version 7 to 8 with its
  fixture. The relay keeps the creator's map text for the room's life
  (`packages/net-server/src/relay/lobby/transfers.ts`): up to about 37 MB per room with 24 MiB of
  assets, against 2.4 MB for the largest corpus map's documents today, and a joiner receives about
  37 MB (30 s at 10 Mbit/s), both computed.
- From the recording decision: re-measure the envelope of
  [briefing-assets.md](research/briefing-assets.md) with 24 MiB of assets (gzip, wire size, the
  joiner's decode) in place of the computed numbers above.
- Verify: `npm run test:slow`, `ON_RELAY_PARITY=on npm run test:content`; a two-browser room in a
  preview.
- From M0-S7: its envelope builder that packs a map's documents with real assets as base64 in the
  JSON and reports the gzip, wire and inflated sizes against the bounds.
- From M7-03: „Pliki” has no room bar yet (UI.md „Pokój: … po kompresji”): this package adds it under
  the files' budget (`stages/texts/files/tab.ts`) with the envelope's gzip size against the relay
  limit. The bytes come from `model.assetFiles`.

## M8 Check and export

#### M8-02 Game-side refusals and drafts (medium)
Goal: the game refuses a map naming content the pack lacks, with the names; lists a newer-format map
as "made with release X"; lists a draft greyed with its reason (today `playableMapSources` drops
stale maps, `packages/app/src/content/map-source/sources.ts:137`); the loader refuses with a reason
where today a malformed document falls back to null (`packages/app/src/content/map/loader.ts:31`,
`packages/app/src/entries/map/boot.ts:250`; FORMAT.md "Engine work" item 6).
- Scope: `packages/app/src/content/map-source/`, `packages/app/src/content/map/`, the New Game list;
  Knowledge articles about the map list, if any, every language.
- Verify: unit tests per refusal kind; preview.
- From the design gaps: UI.md "An editor map in the game's map list" is the row: the tag „Z edytora”
  on every map of „Moje mapy”, and for a draft the dashed row, the tag „wersja robocza”, the first
  reason as a third line, a card that explains and offers „Otwórz w edytorze”, and a disabled play
  button, also in a room's map picker. A newer-format map is the same row without the editor button.

#### M8-04 Checks catalogue (medium)
Goal: the rule traps of RULES.md section 3, no way to win, seats that own no unit, a Potyczka person
seat without a headquarters (warning), unreachable
starts, fish on land, unused groups and places, missing translations, asset sizes, raw lines; each
check with its stable id.
- From M8-01: one check may report several ids, so the format validator (M1-03c) is wrapped once.
  The refusal stage list in `check/ids.ts` is then imported from the validator instead of declared.
- Verify: one test per check on a hand-built map; the 526-rule map's list in a preview.
- From the design gaps: rows for a closed seat that owns units or is named by rules, for a trade
  offer at a building of a seat no computer runs, and one row per kind of import finding (UI.md
  section 8).
- From M2-03: a check runs on the `MapModel` and reads its documents and lanes directly; wire the
  checker with `model.listen((change) => checker.markChanged(change.parts))`. The validator's stages
  take `MapDocuments`, whose terrain is `decodedTerrainOf`, a full pass (51 / 129 ms a scope on
  650 / 1000): run them off the main thread, and only after the terrain changed.
- From M6-01a: rule checks import `../rules/script/` and hold one `scriptIndex` per scope. Unused
  places and groups: an empty `usesOf(id)`; computer-plan uses count, unit membership does not. A
  closed seat named by rules: `usesOf(seat)` (rule lines only). A pause that paces nothing:
  `repeatTimes(rule).pause` under another `require` than `all`; a repeating rule without a time
  (`script.repeatWithoutTime`) is what `pause: 'unpaced'` leaves. `situation(id)` reads the game as it
  plays: lines of skipped rules switch nothing on. Rule edits report the part `rules`, a deleted
  group also `units`, a changed computer plan `seats`. The emptied fields of a deletion are the
  validator's `references.emptyField`, a draft to fill.
- From M6-01b: "no way to win" reads `readEnding(meta, script)`: a choice other than „Własne reguły”
  whose rule or row is `current` is a way to win; under „Własne reguły” a rule the game plays must
  hold a `MissionWon` line. `written: 'outdated'` (the rule names other players than the map has) and
  `waiting` can each be a row of their own. A check on the second line of a shortcut lands on the
  row's first line: `actionRowOf(actions, line).index`.
- From M6-06a: candidate siege rows: an attack with ships while no target has a landing or the
  landings part is off, a trade of the mix or the garrison that does not fight (the game spawns only
  fighters), a target or raider seat that is closed, and a keep building the stronghold seat's
  tribe cannot raise.
- From M6-03b: the opened rule states three findings of its own, each a link to its control: empty
  required slots („Uzupełnij”), off at start with nothing to switch it on, and repeating unpaced
  (`stages/rules/opened/remarks.ts`). Under them it lists the sentences of the Check stage's warning
  rows about the rule, as text, since a finding's subject names the rule and not its line; to land a
  row on a line, give the subject a line address and find the control by `lineKey`. A fix opens the
  rule through the Check stage's `show(subject)`, which calls `RulesStage.select(id)`.
- From M7-01: the row of missing translations counts `mapTexts(model).missingCount(language)`
  (`packages/editor/src/texts/`) for each of `mapTexts(model).languages()` but `meta.language`: the
  number the language chip and „Tylko brakujące” show. Its fix opens the
  Texts stage with „Tylko brakujące” on, as the chip does (`pick` in `stages/texts/stage.ts`), and
  puts the focus on the first missing cell, which needs an entry point on `TextsStage`. A record
  nothing names is what `dropText` removes; a test proves the map then still passes the validator.
- From M1-06a: the lifted corpus passes stages 5, 6 and 8 on all 179 maps
  (`terrain-document.test.ts`), so every warning or refusal a check shows on a converted original
  comes from stages 7 and 10 or from the warnings. What a check can count on a converted map: its 98
  raw lines on 17 maps (34 unknown opcodes, 34 players that are no seat, 28 stances written as a
  macro, 2 rules past the script), each a row „linia, której gra nie rozumie”; the 407 repeating
  rules without a time; rows in `unparsed` (140 undecoded lines, 124 of them `startposition`; 8
  permissions for retired trades; 1 relation toward player 20). The one corpus number that holds a
  placed house and animals a rule spawns is a `buildings` group that an animals slot reads.
- From M6-06b: candidate rows for the other add-ons: a hero whose trade or tribe the content lacks
  (the game does not place him), a granted good without an equip slot (the game skips it), a weapon
  upgrade whose goods are not weapons, an add-on naming a seat the map lacks (the forms show it as „nie
  ma na mapie”), and a mode of a map the game does not list.
- From M7-03: unused files and the map's file budget come from `assetUses` and `assetBudget`
  (`@open-northland/editor/assets`); their rows land on the tab „Pliki” of Teksty i pliki.
- From M6-07: candidate rows for tributes and signals: rules wait for or withdraw a tribute that no
  rule opens (the tribute form says `rules.signals.neverOpened`), a computer condition waits for a
  signal no rule the game plays sends to its seat, and an opening line asks for more than
  `MISSION_TRIBUTE_GOODS` goods of one tribute (the game drops the rest).

From the design audit: add the check row for an object or unit stranded by a stroke (a tree left on new water, a unit on a cell it can no longer stand on; UI.md, terrain strokes). Wiring the checker removes the placeholders `shell.problems.notBuilt`, `stageState.notBuilt`, `check.notRunning`, `check.notRunningWalk` and `rules.list.filters.warningsWait` (`view/index.ts` passes `problems: null` today).

#### M8-05 Zip export and import (medium)
Goal: one zip with documents, sub-maps and assets; import asks to replace or keep both when the id
exists. `fflate` is already a `map-import` dependency; only unpacking exists today
(`unpackZip`, `packages/map-import/src/archives/zip.ts:126`).
- Verify: a round-trip test (export, import, byte-equal documents and assets); preview on web and
  desktop.
- From M7-03: the asset bytes are `model.assetFiles.get(id)` for each `meta.assets` entry.

From the design audit: build the Check stage foot with the export note and „Zapisz do pliku (wersja robocza)” (UI.md, Check stage). A zip of a map the library already holds is imported as a copy; there is no replace dialog.

## M9 Library, first screen, Zagraj

#### M9-01 Moje mapy and autosave (medium)
Goal: the library with delete, sort and search, autosave at S6's cadence, save states
including failure.
- Cadence, as editor design values: an autosave starts about 2 s after the last finished operation,
  never during a stroke or a drag; under continuous work at most every 30 s; always before „Zagraj”
  and when the author leaves the editor; nothing when no document is dirty. At 1000 x 1000 a save
  takes 120 to 180 ms wall in the worker, and 30 s bounds the work a crash can lose.
- The web build asks `navigator.storage.persist()` when the first editor map is saved, so the browser
  does not evict the library under storage pressure.
- Owner choice: whether editor maps count against `MAX_INSTALLED_MAP_BYTES`
  (`packages/app/src/content/map-source/installed.ts`, 512 MiB of uncompressed sizes), which holds
  about 20 maps of 1000 x 1000 or 11 with full assets. Recommended: keep editor maps out of the
  catalogue budget and bound them only by the browser's quota, and show each map's size in „Moje mapy”.
- Opening a map from the library loads in a worker: decode, checks and computed lanes there (593 ms at
  1000 x 1000), the typed lanes handed to the page by transfer, and continents built on the ground
  lattice the collision build already computes (`packages/app/src/content/map/collision.ts`) instead
  of a second one.
- From M0-S6, worth carrying into `bench:editor`: the longest main-thread task during an asynchronous
  save, read from the largest gap between ticks of a `MessageChannel` loop, with the synchronous time
  inside the store call beside it; and the 650 x 650 and 1000 x 1000 v1 packs built by mirroring the
  largest converted map.
- Verify: a unit test that autosave of an unchanged map writes nothing; the `bench:editor` script
  autosave and library-to-first-frame numbers against "Measuring"; preview.
- From the design gaps: UI.md "„Nie zapisano”" is the failure state: the seal and one toast, the
  popover with the cause, the last save and the unsaved count, retries on the autosave's cadence
  only, and the dialog „Mapa nie jest zapisana” before „Wróć do menu”, another map, or a closed tab
  or window.
- From M2-03: "nothing when no document is dirty" is `model.edited(savedAt)` being empty; the save
  step is M2-07's note.

From the design audit: the map name in the top bar is an inline field (UI.md, top bar); library cards have the bin kept 30 days with „Przywróć” in the toast, „Powiel”, „Zagraj” and the two orders (UI.md, library); a card has no rename, the name is edited in the top bar and in the texts stage. This package removes `shell.libraryNotBuilt`.

#### M9-02 First screen and New map (medium)
Goal: blank map (size, ground, skirmish or scenario setting the defaults) or a game map opened as a
copy; changing the kind later. Produces the two first-screen pictures.
- Verify: unit tests that each kind writes FORMAT.md's defaults; preview.
- From the design gaps: the kind is changed in „Rodzaj mapy” on the „Mapa” tab of Teksty i pliki;
  UI.md section 7 has the dialog and the table of what each direction writes. Verify also that a
  change and its undo give back equal documents.
- From M6-01b: a kind change sets `meta.kind` and leaves `meta.ending` as it was; `readEnding` then
  reads what the old kind wrote as `outdated` (or `edited` where the author changed it) and its
  `setting`. It calls `setEnding` with that meta, the setting UI.md's table names for the new kind
  and `edited: 'keep'`, and commits the whole change as one step: a rule or goal table row nobody
  changed goes without asking (a skirmish writes no rule, a scenario no goods or people row), one the
  author changed stays.
- From M7-01: the „Mapa” tab shows the kind as a line with a note (`texts.map.kindNotBuilt`) in
  `stages/texts/map-tab.ts`; the segmented control „Rodzaj mapy” takes its place.

#### M9-03 Zagraj and the way back (medium)
Goal: save, open the game's ordinary match start on the map through `swapToEntry`, and offer the way
back in the pause menu to the same stage.
- Scope: an optional entry in `SystemMenuDeps` (`packages/app/src/hud/dom/system/menu.ts:28`), a return
  parameter kept across the match, the lobby with the map chosen.
- Verify: a unit test that „Zagraj” is refused exactly when the check model has a blocking row;
  preview round trip on web and desktop.
- From the design gaps: while the last write was refused, „Zagraj” opens „Mapa nie jest zapisana”
  and does not start the match (UI.md "„Nie zapisano”").
- From M7-05: an editor page's picture and recording, set in its slots, show and play in the match's
  book once the documents and the files of `model.assetFiles` reach it: the book reads both by asset
  id, as the match probe of the M7-05 report shows on a rewritten shipped map.

#### M9-04 Sub-maps in the editor (medium)
Goal: add, switch, rename and delete sub-maps; rules pick their target; export packs them.
- Verify: unit tests that deleting a sub-map empties the rule fields naming it; preview.
- From M7-01: `mapTexts` lists the texts of every scope, the sub-maps' after the main map's, so the
  missing counts are map-wide; a sub-map's rows of „Teksty reguł” show its title before „Gdzie” and
  lead nowhere while the Rules stage shows the main map only.
- From M6-06b: the „Mapy podrzędne” list under the add-ons is `stages/rules/addons/sub-maps.ts`, read
  only: each sub-map's title in the editor's language and its size. „Dodaj mapę podrzędną” and a row's
  „Edytuj” (switch to it) belong here: the map model's sub-maps are fixed when the map opens.
- From M6-04: the map slot lists `meta.subMaps` by title, then two number fields for a separate map's
  campaign and number (`slots/typed.ts` `pairPart`); it says sub-maps play in single-player only.
- From M7-02: „Odprawy” lists every scope's pages, a sub-map's under its title, and edits them;
  „Nowa strona” adds to the main map (`pages/tab.ts` `add`), and the links to a sub-map's rules lead
  nowhere (`leads: row.subMap === null`). With the sub-map switch, add to the scope shown.
- From M7-05: a page's slots already write a sub-map's page: an upload's place
  (`AssetPlace` `{ kind: 'page', subMap, page, language }`) and its step carry the page's scope.

#### M9-05 Original-format maps from disk (medium)
Goal: an author picks or drops a map folder or archive in the original game's format; the editor
converts it and opens the converted copy from „Moje mapy” (SPEC.md "Storage shared with the game",
UI.md "First screen, library, dialogs").
- Scope: the entrance only. Reuse the game's local import (`packages/app/src/content/local-import/`:
  picker, drop, limits, worker conversion, desktop path) and `packages/map-import`; store the result
  as an editor map under a new identity instead of an installed map; turn the importer's warnings
  (raw script lines, names without a slug, dropped lines, missing texts or pictures) into rows of the
  problem model (M8-01) and into the „Mapa wczytana” list. „Wczytaj z pliku” tells an editor zip
  (M8-05) from an original archive by its content, not its name.
- From M0-S7: the importer leaves a converted map's pictures as they are, since it also runs where
  no image decoder exists, and a picture over the side limit refuses the whole map at load. This
  entrance runs in the browser, so it downscales such a picture with the upload path's conversion
  (M7-03) and names it in the „Mapa wczytana” list; a map is never refused for a picture's size.
- A lone `map.dat` without its folder: report what the importer makes of it. If it converts to a
  usable terrain-only map, accept it and say in the list what was missing; otherwise refuse it with
  the reason and name the folder as the thing to pick.
- Verify: a test that a synthetic original-format folder and the same map as an archive both end as
  one editor map with equal documents, and that a second load makes a second map, never a
  replacement; a test that each importer warning kind reaches the problem model; preview on web and
  desktop with a real map folder, a C2M and an archive holding several maps.
- From the design gaps: UI.md "Loading an original-format map" is the flow: progress with „Anuluj”,
  the list of an archive's maps, „Mapa wczytana” with „Nie przeniesiono” and „Zmieniono przy
  konwersji”, the summary for several maps, and the refusal „Nie wczytano mapy” with the table of
  reasons, each saying what the map lacks and what to pick. The dialog names a copy that is a draft:
  stored as an editor map, a converted original meets validation stages 7 and 10, which it never
  met as an original, so say in the report how many corpus maps become drafts this way.
- From M1-06a: with `origin.kind: 'editor'` every lifted corpus map passes stage 7: the lift writes
  only names the pack has, and a line naming another stays raw. 20 of the 179 fail stage 10
  (`playable.personSeatWithoutUnit`), the maps a copy would open as a draft. The import's warnings
  come from `liftWarnings` (`packages/map-import/src/script/report.ts`), at most four per map:
  „script lines kept as raw lines”, „script rows kept unparsed”, „script rows left out”, „script
  rows changed”, each with its reasons and counts; a script no document holds skips the map with
  the reason (`ScriptRefused`); the dialog's table of reasons can read `ScriptLiftReport` once the
  converter returns it beside the warnings.
- From M7-03: a picture is fitted to the caps by `convertUpload({ kind: 'picture', … })` in the upload
  worker (`entries/editor/uploads/serve.ts`, its page side `convert.ts`), which reads the picture's
  declared size first (`@open-northland/formats/picture-header`).

## M10 Polish and merge preparation

#### M10-01 Rules fingerprint in saves (small)
Goal: a save records the map's rules fingerprint and sub-map id beside the sim's own; a save of
another release is refused with a clear message.
- Scope: `packages/sim/src/save/`, `validateSavedMap` (`packages/app/src/entries/map/sub-missions.ts:40`),
  `SAVE_FORMAT_VERSION` bump with its fixture (FORMAT.md "Engine work" item 11).
- Verify: standard gates, `npm run test:slow`, `npm run test:desktop`.

#### M10-02 Translation review (medium)
Goal: every editor string and sentence template reviewed in German, Russian, Italian and both Chinese
scripts, in long-language layouts.
- Verify: preview in each language at 1366 x 768; `npm run build` typechecks every catalogue.

#### M10-03 Editor help pages (small)
Goal: the editor's help popover pages and the "how rules run" page of RULES.md section 3, in every
language.
- Verify: preview of the help in two languages.

From the design audit: build the hint card of each stage with „Rozumiem”, and the help entries „Pokaż wskazówki etapów” and „Otwórz Wiedzę” (UI.md, help).

#### M10-04 Performance pass (medium)
Goal: every row of "Measuring" measured with `bench:editor` on 650 x 650 and 1000 x 1000, and fixed
where it misses its target.
- From M2-08: the baseline of the world's rebuild, headless Chromium 159 on an Apple M2 Pro at a load
  of 7 to 16 on 10 cores. A unit edit, from the edit to the frame that draws the rebuilt world, on
  the kept terrain: 801 ms on 650 x 650 mirrored (776 ms headed in `bench:editor`, load gate not
  met), 474 ms on `wielka_kolonizacja_iii_1_0`, 1,776 ms on 1000 x 1000 mirrored, against the 300 ms
  target; the worker's build is 760 of the 801 ms and the main thread holds no task over 50 ms. The
  world after a terrain edit, built in the worker with its terrain made anew: 1.7 to 2.1 s on
  650 x 650, 4.0 to 4.9 s on 1000 x 1000. A profile puts the build's time into the spawners that
  each walk the map's whole object list (`forEachPlacement`, 600,000 objects on 650 x 650) and into
  making the harvestables, not into the caches of M2-08's second sim seam, which was not built. The
  spawn order sets the entity ids, and the renderer picks looks by id: a placement index by type, or
  any other change of that order, changes the match's build too and is held to the format baseline
  (`ON_FORMAT_BASELINE=compare`). At a stroke's end the editor's minimap makes a new bake worker with
  the new scene (`shell/minimap.ts` `redraw`) and the scene is made over every cell on the main
  thread, 28 to 33 ms on 650 x 650 and 56 to 90 ms on 1000 x 1000 with the buildings' tone: post the
  scene, or its changed box, to the worker that is there.
- From M6-06b: the gear form at the schema's largest (50 deliveries of 50 grants of 20 goods each)
  opens in about 2.5 s and shows again in 1.7 s (headless Chromium, Apple M2 Pro, load about 10); the
  content's siege map's 13 deliveries open within two frames. Collapse a delivery's grants past a
  count if an author meets it.
- From M0-S2 ([terrain-redraw.md](research/terrain-redraw.md)): the terrain geometry takes 228 bytes
  a triangle, held in the page and again on the GPU once drawn: 243 MB on 650 x 650 and 570 MB on
  1000 x 1000, with a JS heap of 0.84 and 1.8 GB once the objects are loaded. The owner ruled that
  the editor supports maps up to 1000 x 1000. The desktop app must hold them. Where a browser has a
  hard limit a tab cannot pass (memory per tab, GPU buffers), the editor says so before it opens or
  resizes to such a map, names the limit and points the author to the desktop app. Measure the
  editor's memory at 1000 x 1000 in both, first cut the vertex (shared vertices, values
  read from lane textures, page copies kept only for attributes the editor rewrites), and add the
  browser notice only for what still does not fit. Its wording goes to the owner with UI.md.
- From M3-01a: the end of a ground stroke (`TerrainUpkeep.settle`) takes 0.1 to 1.2 ms, and 5 to
  10 ms (median; 20 ms at worst) when a radius-16 stroke passes within 20 nodes of some hundreds of
  roughness exceptions, as a map's unlifted roads are (Node 26, Apple M2 Pro, load 10 on 10 cores).
  `roughnessInBox` builds a lattice with its unused edge lane for each square of 256 nodes; a
  kinds-only lattice would cut that if the stroke row of `bench:editor` shows it.
- From M3-01b: the transition rule adds 0.05 to 0.12 ms to a radius-5 stamp and 0.3 to 0.5 ms to a
  radius-16 one (medians, Node 26, Apple M2 Pro, load 15 to 25 on 10 cores). Per stamp it reads the
  ground kinds of the changed box and four cells around it twice, as they are and as they were
  before the edit, and allocates both kind boxes, two sets of vertex masks and two answer arrays;
  buffers kept across the stamps of an edit would cut the allocations if the stroke row of
  `bench:editor` shows them. A stroke's first transition write makes the recorder's lane-length
  buffers for up to four more lanes (the M2-03 note below).
- From M3-02c: `TerrainLayer.set` takes 295 ms on 650 x 650 and 737 ms on 1000 x 1000, of which
  meshing 214 and 568 ms (958 and 2289 ms before); the geometry's memory is unchanged, and a map keeps
  a writer's scratch arrays (up to about 1.2 MB) and a node table (about 0.26 MB) beside it. Two points
  stay open. Destroying a whole map still grows faster than the map (79 ms on 650 x 650, 596 ms on
  1000 x 1000): each mesh's shader subscribes to its page sources on eight slots, the unused ones
  padded with its first page, so a popular page's listener list grows with the map. Cutting it changes
  the page bindings, for example a 1 x 1 page in the unused slots. A freed block's geometry leaves its
  buffers, GPU memory and the typed arrays behind them, to Pixi's GC, which frees what was unused for
  60 s; destroying the buffers with the geometry would free them at once.
- From M1-05: `npm run build:content` converts every map's briefing recordings to Ogg Opus at each
  run: 414 recordings, 68.1 MiB at 32 kbit/s, about 4.96 hours of speech, so about 270 s of encoding
  at the 0.9 s per 60 s FORMAT.md U7 measured. The corpus shares 4 of its 414 recordings between
  maps, so a per-run memo of equal clips was tried and dropped: the maps and campaigns stages took
  384 s of a 637 s build without it and 386 s of 581 s with it (Apple M2 Pro, 10 cores, load average
  7 to 17 from other work, so the stages vary by a fifth between runs). A persistent cache would cut
  the encoding: Ogg Opus files kept across runs by the SHA-256 of the source clip and the encoder
  setting, outside `content/`, leave only changed clips to encode. Measure it on an idle machine
  before deciding.
- Verify: the numbers in the report, each with scenario, tool and machine.
- From M2-03: the lane recorder (`history/lane-diff.ts`) allocates a zeroed lane-length buffer and
  a bit set for every lane an edit touches: about 24.5 MiB for one placed object at 1000 x 1000
  (1.43 ms median, up to 4.8 ms; 0.56 ms on 650 x 650), paid once a stroke. A sparse tracker (old
  values by index) for edits that touch few cells would remove it; measure the placing and stroke
  windows before choosing. `decodedTerrainOf` (51 / 129 ms a scope) reads node lanes value by value;
  reading the u8 and u16 lanes as 32-bit words and skipping empty words took roads from 22 to 3 ms and
  roughness from 20 to 3 to 8 ms in a probe at 1000 x 1000.
- From M1-04c: a map's load computes the ground lattice, continents, shade and roughness on the main
  thread. A Node probe of load, lowering and collision on an Apple M2 Pro, lowcypustyni2 (500 x 500):
  486 ms before at a load average of 2.2 and 595 ms after at 10.8, so that pair ran at different
  loads; run back to back at about 9, 491 ms before (parse 297, collision 194) and 544 ms after
  (decode 8, lowering 461, collision 75); in a 418 ms lowering the lattice took 114 ms and the
  computed lanes 241 ms.
  wielka_kolonizacja_iii_1_0: 596 and 623 ms at about 9. Move the lattice, continents and roughness
  to the session worker, and measure the browser boot before and after at one load.
- From M1-10: a world build lays the map's roads once, before tick zero (`seedMapRoads`); the first
  lay mirrors the network into the terrain's road lanes at a cost that follows the map's nodes, not
  its roads. Median of 7 in Node on an Apple M2 Pro at a load of about 8: 26 ms on
  asgard-campaign_01_07 (220 x 432, 1,909 road nodes), 13 ms on wybrzeze_czarow (250 x 250, 945) and
  on boso_przez_swiat (250 x 250, 618). Every editor world rebuild (M2-08) pays it again on a map
  with roads; measure it at 1000 x 1000 with the unit edit row of `bench:editor`. The worst case to
  measure is a 1000 x 1000 map with a road on every node: about 4 million ids copied by the lowering,
  cloned to the session worker, held in the road shards and written into every save.
  A known cosmetic limit: the static layer keeps the scenery on every node of the map's own road set,
  so where an upgrade lifted a painted road, the building later fell and the player laid a road there,
  a restore without the layer's memory draws that scenery again on the player's road. The snapshot
  cannot tell that road from the map's own.

#### M10-05 Contracts and docs (small)
Goal: every contract change in "Definition of done" written; documents moved or removed as the owner
decides.
- The design mockup is a wireframe, not product code, so `biome.json` leaves it out of
  `npm run check`; that exclusion goes when the mockup leaves the tree.
- Verify: `npm run check:docs`.

#### M10-07 End-to-end journeys (medium)
Goal: automated proof that a map of the original game survives the whole path an author takes:
converted, opened, edited, saved, opened again and played. Package tests cover each step alone; this
package covers the chain.
- Scope: four tiers, each in the existing test mode that fits it, none a new runner.
  1. Corpus, headless, in `npm run test:content`: every converted map is opened as a copy through the
     editor model, takes one scripted edit per stage (a ground and height stamp, a tint, a placed and a
     removed object, a moved start, a changed rule, a changed text), is saved, and is opened again. The
     reopened documents hold exactly those edits and differ from the unedited copy nowhere else.
  2. Play, headless, in `npm run test:content`: for a named handful of those edited maps (the
     smallest, the largest, the scenario with the most rules, one skirmish, one with sub-maps) the
     world builds, the simulation runs a fixed number of ticks without an error, and two builds from
     the same saved documents reach the same state hash.
  3. Browser, in `npm run test:gate`, and once on desktop in `npm run test:desktop`: menu, editor,
     „Kopia mapy z gry” of one small map, a brush stroke, save, reload the page, open the map from
     „Moje mapy”, „Zagraj”, the match runs, the way back returns to the same stage; then zip export
     and import of that map give equal documents.
- A fourth tier, from disk, in `npm run test:content`: a handful of the corpus's maps in their
  original folder form go through M9-05's entrance instead of the content build, take the same
  scripted edits, are saved, reopened and played as in tier 2. The converter's own byte-level tests
  stay in `npm run test:pipeline`.
- The tick count, the handful of maps and the scripted edits are named constants in one support
  file, labelled as test design values.
- Verify: the four tiers pass; the report gives each tier's run time and the tiers' cost added to
  `test:content` and `test:gate`. A map that fails is reported by name, never skipped.

#### M10-06 Final rebase, gates and review (medium)
Goal: rebase, run every gate in "Definition of done", one independent review per milestone diff,
report to the owner. No merge without the owner's go.
- Verify: the gates' outputs and the reviews in the report.

## Definition of done for the branch

- Every package above is `done` or the owner cut it in writing in this file.
- On the final commit, after the last rebase: `npm run check`, `npm run build`, `npm test`,
  `npm run test:slow`, `npm run check:assets`, `npm run check:docs`, `npm run test:pipeline`,
  `npm run test:content` with `ON_RELAY_PARITY=on`, `npm run test:gate`, `npm run test:desktop`,
  `npm run test:boot` (both routes, M2-09), `npm run test:engines`, and `npm run test:shaders` if a GL
  program changed.
- Real content: M1-02's comparison passed at M1-06b on all converted maps, or differed exactly by the list the
  owner accepted in M0-S5; every shipped map opens in the editor and saves byte-equal documents without
  edits, with an unchanged revision; M10-07's journeys pass on the corpus, in the browser and on
  desktop; catalogue conversion through `packages/api` writes v1.
- Format: `MAP_FORMAT_VERSION` is 1 and unreleased; the v1 fixture with its test is committed;
  `map-format/migrate/` has no step; a reader refuses another version, naming the release; the
  content build stamp and the API's conversion key include the version.
- Saves: every save layout change bumped its version with its fixture; saves record the rules
  fingerprint.
- Contracts: root `AGENTS.md` "Persisted state" exception (M1-01) and the package list with
  `packages/editor/AGENTS.md` (M2-01); `packages/data/AGENTS.md` layout and the `IR_VERSION` exception
  (M1-01); `packages/app/AGENTS.md` structure (`entries/editor/`), the hosts that construct a
  `Simulation` (and `biome.json` if the editor builds worlds outside `entries/`), map sources; render
  and desktop contracts where their folders or stores changed; `packages/sim/AGENTS.md` if the save
  changed; TESTING.md matrix rows for the format and the editor; DEVELOPMENT.md browser entries and
  `bench:editor` in PERFORMANCE.md; `CHECKED_ROUTES` and the leave guard include the editor; generated
  art in the reviewed list.
- Presentation seams: the `PresentationPack` shape unchanged or its change named in the commit; the
  custom hooks in `routes.ts`, `vite.config.ts` and `scripts/check-repository-assets.mjs` still load;
  the original-art path complete without a pack.
- First download: M2-10's check passes.
- Words: every string in all seven languages; Knowledge articles and pack help text agree with every
  changed mechanic, each updated in the commit that changed it.
- Documents: FORMAT.md's final content becomes `docs/formats/MAP-FORMAT.md` without its "Choices"
  table and unknowns; this file, the spikes' notes and finished research leave the tree in the merge
  (history keeps them), as the owner decides; deferred work goes through the owner's ticket process.
- The owner has reviewed every stage in a preview, and gives the go for the fast-forward.
- Outside this repository, named in the merge report: the external map generator must write v1, and
  the deployed catalogue API reconverts its cache.

## Risks and spikes

Ranked by how likely they are to sink the branch.

1. **Painting next to imported ground does not look like the original.** The transition rule
   matches a median 98.6% of triangles but 70.8% at the 10th percentile, and patterns sit in several
   edit groups. Spike M0-S1. If seams show on low-matching maps, imported transitions are protected by
   a rule and a stroke rewrites only triangles whose corner materials changed (M3-01b grows); if the
   ground-kind table must enter the IR, M1-11 runs before M3-01a. Result: no seam, the fallback is
   not needed as a rescue, M1-11 runs. A 20-cell box recomputed on five maps, the three
   lowest-matching among them, shows no seam against the imported ground, and blobs painted onto
   three of them look like the ground around them. The transition rule gives back 98.62% of the land
   triangles with an overlay (median map 99.07%, 10th percentile 91.84%); the low tail of the earlier
   figure is overlays stored on void triangles, which do not show. The material lane stays per
   vertex with another rule than the default (highest of six, lowest of three: 99.68% of triangles
   against 94.28%). A stroke still rewrites only what it changed, because a full recompute drops
   doubled layers, redraws the record choice and moves the tile phase on about half of the maps.
   The rules and rates are in [derived-lanes.md](research/derived-lanes.md).
2. **A brush stroke redraws the whole map.** `TerrainLayer.set` destroys and rebuilds every block
   (`terrain-layer.ts:110`); a height stamp also recreates sprites and decor chunks. Spike M0-S2,
   target a radius-5 stamp under 8 ms of main-thread time. 8 to 30 ms: one rebuild per frame for
   all of that frame's stamps. Above 30 ms: rebuild at stroke end behind an overlay preview, which
   the owner must accept. Result: under 8 ms with two region paths, so a stamp redraws in its own
   frame and no overlay preview is needed; the renderer's present shape misses. A radius-5 stamp on
   650 x 650, main thread with its upload: a height stamp that moves the vertices and the object quads
   where they stand costs 0.7 to 0.9 ms, a ground stamp that rebuilds the 32 x 32 blocks its box
   touches with a typed-array mesher 2.2 to 2.7 ms (4.8 to 6.5 ms when the box spans four blocks).
   Today's path, blocks through `ChunkBatcher` and objects through `MapObjectLayer.add`, costs 11.3 to
   11.5 ms for a height stamp (18 to 19 ms over four blocks) and 5.8 to 5.9 ms for a ground stamp
   (11 to 21 ms over four); a full `TerrainLayer.set` costs 1.0 s on 650 x 650 and 2.3 to 2.5 s on
   1000 x 1000. Uploads are small: about 1.2 MB a rebuild, 0.3 ms of render and 1 ms of GPU. Taken in
   Chromium 158 on the reference machine at a load of 8 to 15 on its 10 cores from other work, two
   runs each. Not in the numbers: the editor's own work per stamp (materials, transitions,
   brightness), which shares the 8 ms, brushes above radius 16, an idle machine (M3-03 measures again).
   The terrain geometry, 570 MB on 1000 x 1000 and held twice, goes to M10-04. Numbers, method and the
   renderer's seams in [terrain-redraw.md](research/terrain-redraw.md).
3. **The format switch drifts from `main`.** About 60 files use `MapScript` and 28 `TerrainMapFile`
   across app, map-import, the pipeline and tests, and `main` changes map code every week. Retired
   by M1-02 first, one document at a time, and the rebase rules above. If a rebase costs more than
   a session, M1-04a to M1-08 run as one burst while nothing else integrates. Result: pending.
4. **The editor cannot reuse world assembly without a sim per edit.** About 11,000 lines entangled
   with i18n, view params and diagnostics (engine-reuse section 1). Spike M0-S3: rebuild the world
   on each entity edit when that costs under 300 ms on 650 x 650; else edited entities draw as
   placement ghosts (`updatePlacementGhost`, `world-renderer.ts:877`) until an idle rebuild, and M2-08
   grows. Result: rebuild, with the terrain reused. The editor world (authored units and palisades,
   no harvestables, script or computer seat) built once and never stepped draws correctly. Built from
   scratch it costs about 1.1 s on 650 x 650, most of it terrain alone: the collision terrain 330 ms
   and the terrain graph the `Simulation` constructor builds 460 ms. Reusing both from the previous
   build, a unit edit comes back from a worker thread as a snapshot in 275 ms on 650 x 650 and 140 ms
   on the largest real map, measured on a loaded machine; drawing it adds 7 to 13 ms. That is under the
   threshold but not far under. The sim takes no
   prebuilt graph today, so M2-08 adds that seam, and a second one for the per-world caches the
   placement tick builds from terrain if its measurement misses the target. The app imports the leaf
   loaders and builders without match state, never `entries/map/boot.ts`. Numbers and import evidence
   in [engine-reuse.md](research/engine-reuse.md) section 8.
5. **Rules do not survive the trip through ids and names.** 7,234 rules and 44,418 lines, names in
   several spellings, AI lines dropped today. Spike M0-S4. Any lost line or differing program gets
   its own package before M1-06a. Result: the trip holds, no package added. Lifted to typed rules
   and lowered, all 179 maps give the same resolved mission program and the same `[AIData]` rows;
   44,320 of 44,418 lines are typed and 98 raw (34 unknown opcodes, 34 player values, 28 unreadable
   stances, 2 rule references past the script). No link is ambiguous by node, today's converter drops
   1 of 5,069 AI lines, 2 pairs of maps share a `mapguid`, 1 `objectId` number holds houses and
   animals. The format changed where the corpus did not fit: a missing `description` is text 0 (60
   maps differed otherwise), empty records for 63 references on 26 maps, building level from 0,
   fight tracks as numbers, `noFirstSeenMessage` as a pair (FORMAT.md, U5 and U11 closed).
6. **Continents and roads change outcomes on original maps.** The original's continent lane is
   stale on several maps; roads were never imported. Spike M0-S5 gives the owner the list; if many
   maps change, the lane stays baked (an option below). Result: continents labelled at load, roads
   seeded. No continent goal answers differently; on 18 maps 408 fish swarms, unreachable today
   because the fish table stores a stale continent number, become fishable, a deliberate difference
   from the original. 45 maps carry one road with two texture variants, 8,688 nodes; seeding keeps
   walking pace, stops sowing and regrowth on and beside the roads, draws them, and moves no
   committed golden. Numbers in [derived-lanes.md](research/derived-lanes.md).
7. **Autosave stalls or fills the disk.** The desktop store writes a generation folder per commit.
   Spike M0-S6; main-thread cost over 16 ms or tens of MB written per autosave adds a desktop store
   package (replace one map's documents) before M2-07. Result: the package is added (M1-08b).
   Encoding a 1000 x 1000 pack on the main thread costs 69 ms (650 x 650: 28 ms) and one IndexedDB
   `put` of its 24.55 MB terrain is a single 37 ms task, so lane-by-lane chunking does not help. A worker
   that encodes and writes leaves the page 7 ms (4 ms) on web; on desktop a `maps.commit` from the page
   costs 11 to 22 ms, and a worker posting over a `MessagePort` to the shell 7 to 9 ms. Wall time is
   120 to 180 ms. A whole-pack autosave writes 26 MB at 1000 x 1000 (43 MB with 16 MiB of assets,
   about 51 MB with 24 MiB computed) raw on desktop and about 9 MB compressed on web, also for a
   one-word rule edit, and at a full disk or quota
   the overwrite of a stored map fails on both while a small document write still passes. Loading
   costs 593 ms at 1000 x 1000, 400 of them `groundLattice`. Numbers in
   [lane-encoding.md](research/lane-encoding.md) "Library writes at size".
8. **Briefing files do not fit a room.** A room sends words only today (`codec.ts:28`). Spike
   M0-S7 may lower the caps or keep networked play to words (an option). Result: the files travel;
   recordings are encoded at 32 kbit/s under a 1.5 MiB recording cap and a 24 MiB map cap, and the
   picture side cap is 1024 px. At 32 kbit/s every corpus map fits 24 MiB, the largest
   (`straznicypolnocy`, 104 MiB of WAV) at 18.98 MiB. No picture comes near 2 MiB (largest
   151 KiB, 593 px), no recording near 1.5 MiB (largest 1,026 KiB). The pipeline's WebAssembly encoder
   runs in a page through its own loader (392 KiB of wasm, 146 KiB brotli) and gives the bytes Node
   gives; a 60 s recording takes about 0.9 s, one long task on the main thread and none in a worker.
   `SampleCache` plays the result sample-exact, but narration takes WAV only (M1-05). An envelope
   with 16 MiB of assets measured 18.19 MiB of gzip; with 24 MiB it is about 26.4 MiB (computed),
   inside 32 MiB once two bounds are raised (M1-08).
   Numbers in [briefing-assets.md](research/briefing-assets.md).
9. **Parallel agents collide.** Shared files: the mockup, the editor catalogue, `world-renderer.ts`.
   Retired by the conflicts column, per-stage catalogue files, per-folder exports and one integrator
   who alone writes the status table.
10. **Seven languages of sentences.** RULES.md writes 166 templates in Polish and English only.
    Retired by M6-02 writing all seven at once and M10-02 reviewing; if quality lags, an option below.

## Options to cut scope

Each keeps the owner's stated scope reachable later; none is cut without the owner's word.

- Sub-maps stay separate maps linked by their pair, as today, with a picker over maps of the same
  source; no import joining, no sub-map tab (removes M9-04 and M1-07b).
- Networked play carries words only; pictures and voices stay local (removes M7-04).
- Voices accepted as WAV within the cap; no conversion on upload (shrinks M7-03, removes the encoder).
- Continents stay a baked lane, relabelled by the editor after an edit; no load-time labelling, no
  changed outcomes on original maps (shrinks M1-04b and M0-S5's follow-up).
- Roads stored as a lane but not seeded into the sim (removes M1-10; no golden moves). „Droga” then
  paints appearance only and has to say so.
- Region tools without the quarter turn; mirror and half turn are exact (removes M3-05b).
- Four recipes at first (opening briefing, attack waves, objective with a reward, lose when a
  character dies) instead of twelve.
- Rules without bulk edit, auto-grouping and folder duplication.
- The start comparison table (M5-04), which SPEC does not ask for.
- Dodatki as forms generated from the module schemas instead of a designed page per module.
- The rules fingerprint in saves (M10-01) after the first merge.
- Sentence templates beyond Polish and English shown in English until translated, which needs the
  owner to relax the every-catalogue-at-once rule for the editor.
