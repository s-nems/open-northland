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
| M1-06b | Lowering and the world build switched | medium | M1-06a | - | no | todo |
| M1-07a | Listing, rules fingerprint, content stamp | medium | M1-06b | - | no | todo |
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
| M6-08 | „Miejsca” and „Grupy” tabs | medium | M6-04, M6-07 | - | no | todo |
| M6-09 | Goal text, „Przesuń czasy” and sound preview in the rules stage | small | M6-04, M7-01 | - | no | todo |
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

#### M0-S1 Ground materials and transition rule (medium)
Goal: learn whether recomputed ground variants and transitions next to an imported area look like
the original, and what the brush's material lane must hold.
- Read: [derived-lanes.md](research/derived-lanes.md); FORMAT.md "Terrain document", "Stored and
  computed lanes" and U4.
- Inputs: IR `GfxPattern.editGroups` and `GfxPatternTransition.pointType`
  (`packages/data/src/schema/landscape/terrain.ts:65`, `:93`).
- Delivers: per-map rates over the 179 maps for material inference (patterns in several edit
  groups, ambiguous reverse maps), the transition rule and the variant rule (which pattern a
  material's cell gets, and which of a kind's two records a transition takes); `npm run shot -- --map
  <id> --terrain` pictures of a 20-cell box recomputed on five maps, the three lowest-matching among
  them; whether the `transitions.cif` ground-kind table must enter the IR (if yes, M1-11 runs); the
  answer to FORMAT.md U4.

#### M0-S2 Terrain region redraw cost (medium)
Goal: measure what one brush stamp costs to redraw, before M3-02a commits to a design.
- Scope: a prototype rebuilding the 32 x 32 blocks a box touches through `buildChunks`
  (`packages/render/src/gpu/terrain/geometry.ts:103`), with shading rows, water field and weather mask
  in the box.
- Delivers: CPU ms of a full `TerrainLayer.set` (`packages/render/src/gpu/terrain/terrain-layer.ts:110`)
  and of a stamp at radius 1, 5 and 16 cells on synthetic 650 x 650 and 1000 x 1000 maps, built by
  mirroring a real map as [lane-encoding.md](research/lane-encoding.md) describes, and on
  `wielka_kolonizacja_iii_1_0`; GPU upload and memory in a headed muted browser; the cost of recreating
  sprites and decor chunks in a height stamp's box (`MapObjectLayer.add`,
  `packages/render/src/gpu/map-objects/map-object-layer.ts:161`).

#### M0-S3 World and entities without a running sim (small)
Goal: decide how the editor draws authored buildings, settlers, animals and vehicles.
- Scope: a probe over `buildMapWorld` (`packages/app/src/entries/map/world.ts:117`) and the `?shot`
  pattern (`renderShot`, `packages/app/src/entries/shot.ts:39`): one snapshot drawn with
  `WorldRenderer.update`, never stepped.
- Delivers: `buildMapWorld` ms on the largest real map and a 650 x 650 map; whether the tick-1
  world draws correctly; which app internals the route can import without pulling match state
  (i18n, `view/params.ts`, `diag`); which generated content lists the pickers need are reachable
  from the editor route (sound groups by `logicSoundType`, the vertex colour table, house records per
  tribe with levels, landscape sizes; RULES.md "Unknowns to verify").

#### M0-S4 Script round trip over the corpus (medium)
Goal: prove that rules with ids, groups, slugs and typed goals and results lower back to the exact
program the sim runs today.
- Read: FORMAT.md "Script document", "World build", "Import of original maps".
- Scope: a probe from today's `MapScript` through typed rules to `resolveMissionScript`
  (`packages/app/src/game/world/mission-script.ts:81`), with `decodeMissionGoal` and
  `decodeMissionResult` (`packages/data/src/missions/decode.ts:60`, `:63`).
- Delivers: per-map equality; counts of raw lines (FORMAT expects 34), names that resolve to no slug
  (heroes, case variants, the good `49`), links ambiguous by node, AI lines the converter drops
  today, duplicate `mapguid`s, `objectId` numbers that hold both houses and animals; the R56/R66
  spelling choice; the answers to FORMAT.md U5 and U11.

#### M0-S5 Continents and roads: changed outcomes (small)
Goal: the list SPEC asks for before continents stop being stored, and the size of the roads change
(FORMAT.md U3 and U6).
- Delivers: the maps whose fish matching or continent goals (`HumanIsOnContinent`,
  `BuildHouseOnContinent`) change when continents are labelled at load instead of read from the lane
  (`packages/app/src/entries/map/world.ts:158`); the maps with `emmi` roads and what their values
  mean, for the „Droga” tool; what seeding them into the
  sim's road network (`packages/sim/src/components/roads.ts`) changes in roughness, the sim map
  fingerprint and the goldens. The owner decides from the list.

#### M0-S6 Library writes at size (small)
Goal: the autosave cost on both platforms, before M2-07 and M9-01 fix a cadence.
- Delivers: main-thread and wall ms of writing a v1-encoded 650 x 650 and 1000 x 1000 pack to
  IndexedDB (`packages/app/src/content/map-source/storage.ts`) and through the desktop store, where
  every commit is a new generation folder (`packages/desktop/src/maps/store.ts`, `GENERATIONS`); bytes
  written per autosave; behaviour at quota; load time and computed-lane cost of the final lane set at
  1000 x 1000 in Chromium on the reference machine (FORMAT.md U8).

#### M0-S7 Briefing assets and Opus in the browser (small)
Goal: confirm the starting caps and how voices are converted on upload.
- Delivers: sizes and durations of the corpus's briefing pictures and voices against 2 MiB, 1.5 MiB,
  24 MiB per map and the 32 MiB room budget; encode time and chunk size of the pipeline's wasm Opus
  encoder (`tools/asset-pipeline/src/stages/sounds/encode.ts`) with
  `packages/formats/src/audio/ogg-opus.ts` in a browser page, for a 60 s recording; playback through
  the game's Opus path (`packages/audio/src/web/engine/sample-cache.ts`); the envelope with 16 MiB of
  assets against the raised bounds (FORMAT.md U7, U8). Its "Over the cap" counts are against 1 MiB and
  16 MiB; its maximum sizes settle the 1.5 MiB and 24 MiB caps.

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

#### M0-D2 Shell, Terrain, Rules and Check sign-off (small, design, owner review)
Goal: the owner signs off the designed shell and the Terrain, Rules (Dodatki included) and Check
stages (UI.md sections 1, 2, 3, 6 and 8; mockup README decisions 1 to 6, 10 and 11), while engine
packages run. The Terrain tools added after the version 1 review („Barwa”, „Droga”, „Nierówności”,
„Obszar pogody”, the three actions on a selection) enter the mockup in this package.
- Settle: GLOSSARY.md "Questions for the owner" that concern these stages; anything the review
  changes lands in UI.md and the mockup in this package.
- Result: the twelve open points are decided and written into UI.md, RULES.md, GLOSSARY.md,
  FORMAT.md and the mockup; [sign-off-m0-d2.md](research/sign-off-m0-d2.md) lists each decision with
  its reason.
- Verify: owner review in the mockup; UI.md, RULES.md and GLOSSARY.md agree afterwards;
  `npm run check:docs`.

## M1 Format v1 and import

The owner sees every map load, look and play as before. Converters write v1 directly and never
go through a migration chain (FORMAT.md "Import of original maps").

#### M1-01 Lane codec and the format contracts (small)
Goal: base64 of little-endian packed bytes with a width tag, decoded to typed arrays, checked per
lane with errors that name the cell; and the contract changes every later format package relies on.
- Read: SPEC "Map format"; FORMAT.md "Lanes", "Canonical form", "Migration";
  [lane-encoding.md](research/lane-encoding.md) option C.
- Scope: `packages/data/src/map-format/lanes.ts` (encode at the narrowest width, decode any width,
  gap-coded node and cell sets) and its test. The codec takes the lane's shape (`{ kind: 'cell', width,
  height }` or `{ kind: 'column', length }`) so a value error names `x, y` for cell lanes and the index
  otherwise; errors carry the lane's path. Base64 goes through the byte helpers the repository
  already has, moved into `packages/data` so the codec and the room transfer share them: the native
  typed-array methods where the runtime has them, `atob`/`btoa` with a chunked string build
  otherwise; no `Buffer`. A lane decodes into the in-memory width its caller names for the lane's
  kind, not the width the file used, so an edit never meets an array too narrow for a valid value.
  Not: schemas of whole documents.
- Contracts, in the first commit: `packages/data/AGENTS.md` lists `src/map-format/` in Layout and
  its rule reads "Any schema change outside `src/map-format/` bumps `IR_VERSION`, a new lane included;
  `src/map-format/` follows `MAP_FORMAT_VERSION` (`docs/design/map-editor/FORMAT.md` "Migration")"
  (the schemas in `src/map-modules/` also land in the IR); the root `AGENTS.md`
  "Persisted state" section takes the wording of FORMAT.md "Migration".
- Verify: unit tests in `packages/data/test/map-format/lanes.test.ts`: each width round-trips; a
  truncated string and a wrong byte count are refused with both counts; a lane written wider than
  needed decodes to the same values; a value over the bound is refused naming `x, y`; a gap of 0 in a
  set is refused. Measure in Node a 1000 x 1000 decode of all cell lanes and report it beside
  lane-encoding's 54 ms, which was the whole document load (parse, validation, conversion). Standard
  gates; `npm run check:docs` for the contracts.

#### M1-02 Baseline dump and equivalence check (small)
Goal: freeze what today's code produces per map, so the switch can prove it changed nothing.
- Read: FORMAT.md "Import of original maps" ("Proof").
- Scope: one file, `packages/app/test/real-content/maps/format-baseline.test.ts`, gated by
  `hasRealIr()`. With `ON_FORMAT_BASELINE=write` it writes, per map of `content/maps-index.json`, the
  SHA-256 of each seam output into the ignored `bench-out/format-baseline/<mapId>.json`; with
  `ON_FORMAT_BASELINE=compare` it compares the current code against that dump and fails when the dump
  is absent, incomplete or made over other content; without the variable it skips, so the ordinary
  `npm run test:content` pays nothing. The seams are the
  inputs the world build takes, so they survive the format switch: the resolved mission program
  (`resolveMissionScript` output), the authored placements (`resolveAuthoredPlacements`), the sim
  `mapFingerprint` of the built world (`buildMapWorld`), the terrain scene lanes (`terrainMapToScene`)
  and the lobby rows (`mapLobbySlots`). Not: committing the dump.
- Every package that names this comparison in its Verify line runs it as
  `ON_FORMAT_BASELINE=compare npm run test:content`; the integrator copies the dump into the package's
  worktree. A package that changes a converter writes the dump on its starting tip and compares after
  `npm run build:content`, or does both under `npm run test:pipeline`, because a cloned `content/`
  does not prove this checkout's converter made it.
- A difference FORMAT.md "Proof" or "Lossy cases" accepts is handled by a named normalisation applied
  to both sides in the test, never by accepting a changed hash.
- The comparison ends with M1-06b: M1-07b takes the sub-maps out of the index. The file leaves the
  tree in M1-09, since after the switch no "before" exists to compare with.
- Must land before M1-04a changes any converter. When a daily rebase brings `main` changes that alter
  these outputs, regenerate the dump in a temporary worktree of current `main` with the file copied in,
  so the comparison never reports `main`'s own changes.
- Verify: `ON_FORMAT_BASELINE=write npx vitest run --project=content packages/app/test/real-content/maps/format-baseline.test.ts`,
  then the same command with `ON_FORMAT_BASELINE=compare` passes on an unchanged tree; break one map's lowering by
  hand once and see it fail naming the map and the seam.

#### M1-03a Document schemas and canonical writer (medium)
Goal: header, ids, terrain, strings, briefing, meta and assets as strict schemas with
`MAP_FORMAT_VERSION = 1`, and the canonical writer.
- From M1-01: this package owns the table of in-memory widths per lane kind that `decodeLane` is
  given, and its schema reads the width tags from the codec's exported list.
- Read: FORMAT.md "Common types", "Terrain document", "Meta document", "Strings document", "Briefing
  document", "Assets".
- Scope: `packages/data/src/map-format/` (`version.ts`, `header.ts`, `ids.ts`, `terrain.ts`,
  `strings.ts`, `briefing.ts`, `meta.ts`, `assets.ts`, `canonical.ts`). Not: `packages/data/src/schema/maps/`,
  app, map-import. A later M0-D1 part that changes a field lands as a follow-up commit.
- Verify: schema tests in `packages/data/test/map-format/`: a document of another map id or another
  version is refused; a meta with an unknown field is refused, and the frozen fields parse in a document
  whose other fields are unknown; the canonical writer gives equal bytes for two equal documents built
  in different key orders.

#### M1-03b Script schema and the typed-line table (medium)
Goal: the script document, with typed lines generated from the opcode table.
- From M1-03a: ids, `documentHeader`, `mapText(maxChars)` and the canonical writer are in
  `packages/data/src/map-format/`; the 1..256 label rule is `MAX_LABEL_CHARS`, private in
  `briefing.ts`: share it. Record keys sort through the writer's transforms, so the script's records
  follow the same pattern.
- Read: FORMAT.md "Script document" (all subsections).
- Scope: `packages/data/src/map-format/script.ts` and `lines.ts`, generated from
  `packages/data/src/missions/opcodes.ts` and `params.ts` with the override table. `lines.ts` declares
  its overrides as `satisfies` a record keyed by opcode name, so an opcode without a stored form is a
  compile error, not a test.
- Verify: the generator, run on a two-row synthetic table, gives the expected fields, the `point` plus
  `range` merge and an override; a line with a `null` field parses; a `SetWeather` line takes a square
  and refuses an area.
- From M0-S4: its stored-field table (parameter kind to field name, the `point` plus `range`, sub-map
  and `MoveUnitsInArea` merges, the override rows) built from the two opcode tables gives unique field
  names for all 166 opcodes; start `lines.ts` from it.

#### M1-03c Validation stages and reasons (medium)
Goal: `validate.ts` with the ten stages of FORMAT.md "Validation", their refusal reasons and the
warnings; the content-name check over a narrow IR view. FORMAT.md "Engine work" items 1, 2 and 5.
- From M1-03a: the schemas are `@open-northland/data/map-format`. `headerMismatch(header, expected)`
  gives stage 2 its reason and does not compare `format` across documents; `FrozenMeta` reads what
  stage 3 names. The strict schemas refuse a wrong id prefix, a repeated dictionary name and an
  `identity.id` unlike `header.map` at stage 4. Stage 5 owns id, page label and asset id uniqueness.
  The asset caps in `assets.ts` are private: stage 8 exports what it needs. No function computes an
  asset id yet (16 hex of SHA-256); stage 9 and M1-05 share one.
- From M1-03b: `ScriptDocument` is in `script.ts`, the computer seat's program in `computer.ts`; a rule
  holds `conditions: GoalLine[]` and `actions: ResultLine[]`. Stage 4 already refuses, through the
  strict schemas: id prefixes (so a point, an area and a square cannot stand for one another),
  `from` equal to `to` in a relation, `a` not below `b` in a lock, the arity of combined conditions,
  a document without a folder, an empty optional list, a neutral optional value, every range. Sets
  parse sorted, which removes no duplicate: stage 5 owns uniqueness of seats, computer seats, offer
  rows, the values of `allowed`, `hidden` and `disabledModules`, ids in each scope, signal and tribute
  slots, group numbers per kind (buildings and animals share one space), relations per pair, locks
  per kind and pair, condition slots in a computer seat, a good in a stock. Stage 6 walks a line
  through `GOAL_FIELDS[op]` / `RESULT_FIELDS[op]`, whose `value` says what a field names; "empty
  field" covers a line's fields and, in the computer seat, `condition`, `area`, `rally`, `point`, the
  slots of a combined condition and `defaultPosition`. The warning about a 20 the game does not read
  is `'wild'` in a field whose `value` is `'seat'`. Stage 8: `map-modules/fit.ts` takes the IR's
  `MapModules`, which the format's modules are not assignable to; type the fit by the fields it reads.
  Settle here, with FORMAT.md: an absent `unitLimit` means the game's default (80, a constant private
  to the sim), so 80 and absent are one content with two spellings, and an `experience` row with
  amount 0 adds nothing; move the default beside the schema and refuse both neutral spellings.
- Verify: one test per stage that a document failing it is refused with its reason and that the later
  stages do not run; one test that a converted original skips stages 7 and 10.

#### M1-04a Content joins to data; terrain lift (medium)
Goal: both converters lift the terrain into the v1 terrain document in memory; M1-04c writes it.
- Read: FORMAT.md "Terrain document", "Import of original maps".
- Scope: first commit moves `contentJoins` and its narrow row types from
  `packages/app/src/game/world/content-joins.ts` to `packages/data` (app imports them from there);
  then `packages/map-import/src/terrain/`, `tools/asset-pipeline/src/stages/maps/`,
  `packages/formats/src/mapdat/` (read `emmi`), materials inferred per vertex by S1's rule, `roads`
  stored, landscape as columns with `level` and `owners`, `shore` and fish `continent` dropped.
- From M0-S1: a pattern's material is its smallest edit group, and a vertex takes the
  highest-priority material among its six triangles (derived-lanes.md "The material lane and the
  brush stamp"). The inference reads the ground-kind rows of M1-11 and the priority list, so this
  package runs after M1-11 and lands the list and the inference in `packages/data/src/map-format/`;
  M3-01a uses the same two.
- From M1-11: the rows are `GfxPatternPointType` in the IR lane `gfxPatternPointTypes` (`name`,
  `patternGroup`); the source calls them point types. Join them to a transition's `pointType` and to
  a pattern's edit groups ignoring case, on the names as well as the groups: the rows say `Road` and
  `House` where the transitions say `road` and `house`. `water` has no transition record. Generated
  content must be at the IR version M1-11 set before the real-content tests mean anything.
- Verify: `npm run test:pipeline`; a synthetic `map.dat` with roads and owned walls lifts to the
  expected columns; `npm run test:content` with M1-02's comparison.

#### M1-04b Computed lanes in `derive/` (medium)
Goal: continents, brightness, roughness and road presence as project code with their exceptions.
FORMAT.md "Engine work" item 3; settles U1 and U2.
- Scope: `packages/data/src/map-format/derive/`, integer-only; the importer writes exceptions where
  the stored lane differs; the exception count per map goes into FORMAT.md. The sim hygiene scan
  (`packages/sim/test/core/hygiene.test.ts`) adds `packages/data/src/map-format/` to its paths.
- Continents: the rule of FORMAT.md "Stored and computed lanes" (node kinds of `groundLattice`, six
  lattice neighbours, void and regions under 20 nodes 0, numbered by rows); the loader labels each
  fish swarm from it at the swarm's node. Continents get no exceptions: against `lmco` the test
  checks the partition (151 of 179 maps equal, at least 98.97% of nodes on the rest) and that the
  fish outcome matches the 18-map list of [derived-lanes.md](research/derived-lanes.md). Roughness:
  the table's wording is exact on only 31 maps when rebuilt, with the residue beside border
  triangles; settle the rule before counting exceptions (U2).
- Worth carrying over from M0-S5: a partition comparison that maps each computed label to the
  stored label it shares most nodes with and counts the nodes that agree; a per-swarm count of the
  shore water nodes within 20 that match its continent, under the stored and the computed labels.
- Verify: per rule a synthetic test from a hand-built terrain (a slope, a lake under 20 nodes, a road
  node); in `npm run test:content` the computed lane plus exceptions equals the stored lane on every
  map, and for continents the partition and fish checks above; `npm run test:engines`.
- From M1-04a: `liftTerrain` (`packages/map-import/src/terrain/lift.ts`) writes `shade` and
  `roughness` as empty sets; this package writes their exceptions there. The served file still holds
  the stored `embr` and `lmpr` as `brightness` and `roughness`: add them to the lift's input lanes
  (`LiftedLanes`). The corpus check of the lifted document is
  `packages/app/test/real-content/maps/terrain-document.test.ts`.

#### M1-04c Terrain consumers switched (medium)
Goal: the game reads the v1 terrain document, with picture and play unchanged.
- Owner's ruling, one form of a map everywhere: every converter writes the v1 documents, the
  catalogue API included. The content build writes a small conversion view (the IR rows the lift
  joins on) and the API reads it from its data directory, keyed by the IR version; the app hands the
  same view to its import worker. This package writes the view's file in the content build, passes it to the app's import worker and to the API's converter, and makes the view required in `convertMapFolder`; the API's deployment must carry the file, which is named in the commit and the report.
- Scope: `packages/app/src/content/map/` loaders, collision and minimap,
  `packages/render/src/data/scene/terrain-scene.ts`, the world build's terrain inputs, the transition
  value convention in render (`packages/data/src/map-format/terrain-lanes.ts`,
  `packages/render/src/gpu/terrain/build-ground.ts`), `typeIds` dropped from `TerrainMapFile`
  (`packages/data/src/schema/maps/terrain/file.ts:27`) with its readers (the no-content path in
  `packages/app/src/entries/map/world.ts:153`, the render fallback without ground, the demo world),
  fixtures that hold a terrain document; continents per S5. FORMAT.md "Engine work" items 4 (terrain
  half) and 8. Knowledge: any article the continent labelling contradicts, every language.
- Verify: `npm run test:content` with M1-02's comparison (lanes and fingerprint equal, or the S5 list
  exactly); `npm run test:pipeline`; preview of three maps in `?map=`.
- From M1-04a: `convertMapFolder` lifts when its options carry `terrainTables` (`TerrainTables`,
  `{ materials, grounds }`, from `@open-northland/map-import`), which the caller builds once from
  one view: `{ materials: materialTable(view), grounds: groundTable(view) }` with
  `view = mapConversionView(ir)`, as `tools/asset-pipeline/src/run.ts` does; make it required (with
  the pipeline stages' parameters) and let `mapFiles` write `terrainDocument` at `.json`. Every caller
  that renames a converted map goes through `renamedMap`, which moves the document's header too
  (the local import and the API already do). The view, JSON for 927 patterns, 19 point types and 10
  triangle types, is 92,816 bytes, 4,062 gzipped; its fields are `patterns[].editName?`,
  `.editGroups`, `.logicType`, `pointTypes[].name`, `.patternGroup` and `triangleTypes[].type`,
  `.isWater`, `.humanCanWalkOn`, `.moveResistance`. The synthetic `map.dat` fixtures of the pipeline tests
  have no ground lanes: with the table required the lift refuses them (`decode-failed`, "no ground
  lanes"). The served file still carries `entities` and `typeIds`, which the document has not;
  units move into the script only in M1-06a. The document's transition values are
  `documentTransition` of the stored ones (0 none, else stored + 1, `NO_OVERLAY`), exported from
  `terrain-lanes.ts` for render.
- From M1-04b: the loader computes the lanes with `derivedLanes(decoded, grounds, kinds)`
  (`packages/data/src/map-format/derive/`): `continents` per node (0 none), `shade` per cell and
  `roughness` per node, the document's exceptions written over the rules. Pass the `kinds` of the
  lattice the collision already builds (`groundLatticeOf` over `groundTable`, as `collision.ts` does
  now) rather than building a second one: at 1000 x 1000 the lattice costs 640 to 720 ms, continents
  160 to 330, roughness 135 to 160 and shade 25 to 35 (Node on the reference machine at a load of 21
  to 33). The sim's `waterContinents` is `continents`, a fish swarm's continent the label at its
  node; render reads `shade`, the sim `roughness`. `BRIGHTNESS_NEUTRAL`, `SHADE_MAX` and
  `ROAD_RESISTANCE` live in `@open-northland/data`. The corpus tests
  `packages/app/test/real-content/maps/terrain-document.test.ts` and `continents.test.ts` compare with
  the served `brightness`, `roughness`, `continents` and fish `continent`: when the served file stops
  carrying them, give the tests another source of the stored values or retire them as M1-02's
  comparison is. The served file has no roads, so the terrain test counts each road node as a
  roughness exception (8,807 nodes instead of 1,537); tighten `ROUGHNESS_RULE_FLOOR` once the served
  document carries its roads. The render fallback that hillshades a map without `embr` has no
  caller once shade is always computed.

#### M1-05 Texts, briefing, meta and assets end to end (medium)
Goal: strings as one record per text, briefing pages by id, pictures and voices as hashed assets,
identity inside meta, strict meta.
- Read: FORMAT.md "Meta document", "Strings document", "Briefing document", "Assets".
- Scope: `packages/map-import/src/` `text.ts`, `briefing.ts`, `voices.ts`, `pictures.ts`, `meta.ts`;
  the pipeline's map stage, per-map assets instead of `/gui/hypertext/`
  (`tools/asset-pipeline/src/stages/gui/hypertext-pictures.ts`), voices converted to Opus at import; page
  labels; app loaders and the mission window's text and page lookup;
  `packages/app/src/content/map-source/briefing-voices.ts`, `briefing-pictures.ts`. FORMAT.md "Engine
  work" items 13 (assets and voices) and 16 (converted pages). Not: the transfer codec (M1-08), the
  script.
- Required: narration decodes Opus. `Narration.play` (`packages/audio/src/web/engine/narration.ts`)
  takes WAV bytes and refuses Ogg Opus, so the voice loader decodes a recording through the context's
  `decodeAudioData` before it reaches `narrate` (FORMAT.md "Engine work" item 16). Recordings follow
  FORMAT.md "Recording conversion"; the local import runs in the app, so the encoder's browser loader
  (FORMAT.md U7) lands here and is shared with the pipeline and M7-03.
- Verify: `npm run test:pipeline`, `npm run test:content`; a mission book with a voice and a picture in
  a preview, the voice a converted briefing recording that plays to its end.
- From M0-S7: its browser loader that instantiates the package's `simd.wasm` and encodes Ogg Opus with
  the pipeline's settings, byte-identical to Node; its corpus scan that joins sub-maps and totals each
  map's pictures and converted recordings against the caps, as a `test:content` check that no shipped
  map exceeds them.
- From M1-04c: `mapFiles` writes the terrain as `writeMapDocument(TerrainDocument, …)`; the other files
  keep their sidecar forms. The game loads a map with `loadTerrainMap` (a `DecodedTerrain`) and lowers
  it with `lowerMapTerrain(decoded, ir)` once the IR is in (`entries/map/boot.ts`). Real-content tests
  read a served map through `servedTerrain` (`packages/app/test/real-content/helpers.ts`); unit tests
  build one with `decodedTerrain`, `meadowMap`, `tinyTerrainDocument` and `scriptEntities`
  (`packages/app/test/support/world-maps.ts`).

#### M1-06a Script lift in the importer (medium)
Goal: the converters write the v1 script document: rules with ids, places (squares included), groups of
four kinds, signals, tributes, units moved from terrain, typed AI tables, slugs, raw lines.
- From M1-03b: the importer leaves out an empty optional list (an empty goals section imports as no
  `goals`), a `behaviour` of 0, a `maxUnitLimit` of 0 and an empty `unparsed`; the schema sorts the
  sets; a rule's fields are `conditions` and `actions`. A typed line's fields come in token order from
  `GOAL_FIELDS` / `RESULT_FIELDS`, and a field's `params` names the decoded parameters it joins
  (area from point and range, destination from index and extra, map from campaign and map id).
- Owner's ruling, one form of a map everywhere: every converter writes the v1 documents, the
  catalogue API included. The content build writes a small conversion view (the IR rows the lift
  joins on) and the API reads it from its data directory, keyed by the IR version; the app hands the
  same view to its import worker. The script lift's slug joins add their rows to the same view, not to a second file.
- Read: FORMAT.md "Script document", "Import of original maps".
- Scope: `packages/map-import/src/script.ts`, the pipeline, script fixtures; the legacy unit rewrite
  moved from world build to import (FORMAT.md "Engine work" item 7). Not: sim source.
- Verify: `npm run test:pipeline`; the S4 counts reproduced in `npm run test:content` (raw lines, drops).
- From M0-S4: its line lift (decode, join names to slugs with the legacy unit rewrite, check each value
  against its field's range, fall back to a raw line with a named reason) and its `[AIData]` lift; its
  scan of the raw script sources, which counts what the sidecars cannot show (a missing `description`
  line, undecoded AI lines).
- From M1-04a: `contentJoins` and `AuthoredJoinRows` live in `packages/data/src/content-joins.ts`
  (`@open-northland/data`). Their rows join `MapConversionView` and `mapConversionView` in
  `packages/data/src/map-format/conversion-view.ts`, narrowed to the fields the joins read.
- From M2-05b: a converted building or person of the script's player 20 (FORMAT.md `seat: 'wild'`)
  has no owner in the world the editor draws: the sim keeps owners 0 to 15 (`MAX_PLAYERS`), and the
  world build's authored placements (`app/src/game/world/authored-placements.ts`) leave a player past
  them without `Owner`, so „Właściciele” gives it no pennant and the hex line names no owner. If the
  editor is to show it, this lift carries `seat: 'wild'` onto the unit, and M1-06b's lowering keeps it
  on the entity in a form the snapshot carries; M5-01 decides how the view shows it.
- From M6-01a: with the lifted scripts, add to `npm run test:content` what the rules model could not
  prove without them: every corpus script opens in the editor model (`openMapModel`), its 527
  repeating rules read `repeat: true` with their pause or interval by position (`repeatTimes` in
  `packages/editor/src/rules/script/repeat.ts`), the used-by index (`scriptIndex`) builds over it,
  and the map saves to byte-equal documents with an unchanged revision.
- From M6-01b: the corpus check can count the action rows `actionRows` reads as shortcuts (adjacent
  `SetDiplomacy` lines the other way round with one attitude, an Allow line and the Enable line of
  its seat, tribe and name) and show that every lifted script opens, renders and saves with them.
  `readEnding` reads an imported map's `meta.ending` as this lift sets it: with no ending folder, and
  on a skirmish the goal table's goods and inhabitants rows as the choice when exactly one row
  matches it; any other set of such rows (two goods, or goods and people) reads `edited`, and the
  next `setEnding` asks the author to keep or remove them.
- From M1-04c: the authored units live in the served script sidecar as `MapScript.entities`
  (`TerrainEntities`, `packages/data/src/schema/maps/script.ts`); a map whose script does not decode
  carries them in an otherwise empty script (`MapScript.parse({ entities })`), which lists no seat.
  The world build reads `script.entities` through `MapWorldOptions.entities`
  (`packages/app/src/entries/map/world.ts`), set by `entries/map/boot.ts`, the network save check
  (`entries/main-menu/network/save.ts`) and the editor's scene (`entries/editor/view/scene.ts`).
  Lifting them into `units` removes `MapScript.entities` and bumps `IR_VERSION` again.

#### M1-06b Lowering and the world build switched (medium)
Goal: the world build lowers v1 to today's program.
- From M1-03b: lowering follows a field's `value`: `'wild'` and `'every'` give 20, `'untagged'` 0
  (also `toVehicles`), `'keep'` 12345 (the constant is private to the sim's population goal: move it
  to `packages/data/src/missions/` with this package), `'wholeMap'` `0 0 0`, a sub-map id
  `2147483647 k`. A `null` never reaches lowering, since stage 6 refuses it. An absent `behaviour` or
  `maxUnitLimit` lowers to 0, an absent `defaultPosition` to no line.
- Scope: `packages/data/src/map-format/lower.ts`; `packages/app/src/game/world/` (`mission-script.ts`,
  `authored-placements.ts`, `decoded.ts`), `packages/app/src/entries/map/world*.ts`,
  `packages/app/src/game/map/`, `packages/app/src/game/match/`, mission tools (`npm run mission:script`),
  the playtest driver. A sim change here is a defect.
- Verify: `npm run test:content` comparison (mission program and placements equal on every map), the
  standard gates; preview of a scenario map's opening briefing and first rule.
- From M0-S4: its lowering of typed lines, rules and computer seats to today's rows, and its per-map
  comparison of the resolved program before and after, which names the first differing rule and line.
- From M1-04c: `packages/data/src/map-format/lower.ts` holds `lowerTerrain`, the terrain half of the
  lowering; the script's goes beside it. A format baseline recorded before M1-04c differs on its
  continent labels on 89 maps and on the built world on 54 (the 18 maps whose fishing changes, U3,
  and renumbered swarm labels on the rest): record it again over the integration branch
  (`ON_FORMAT_BASELINE=write`) before comparing.
- From M1-06a: every converter holds the lifted document as `ConvertedMap.scriptDocument`
  (`liftScript` in `packages/map-import/src/script/lift.ts`); no file holds it yet, and
  `ConvertedMap.script`, the legacy sidecar with `MapScript.entities`, is still what `mapFiles` writes
  at `.script.json` and what the game reads. This package writes `scriptDocument` there with
  `writeMapDocument(ScriptDocument, …)`, drops `MapScript.entities` and bumps `IR_VERSION`. The
  corpus tests lift the served sidecar again (`liftedScript` in
  `packages/app/test/real-content/maps/served-documents.ts`); read the served document there once it
  exists. Still in the world build, to remove with the switch (FORMAT.md "Engine work" item 7): the
  `joins.unit` calls in `mission-script.ts` (`spawnedUnit`, `createdUnits`) and
  `authored-placements.ts`; the lift already stores the played tribe and trade (643 corpus rows), so
  on a lowered document they change nothing (`script-document.test.ts` asserts it for every lifted
  settler). What lowering must give back, beside the table of
  M1-03b: a rule's `unparsed` to `other`, except `debuginfo`, `description` and `successfullif`,
  which are header values the rule could not hold and are not lowered: a rule that never held is
  stored with `require: 'all'` and a last `TimeGone` of `NEVER_SECONDS`
  (`packages/map-import/src/script/rules.ts`), which lowers as any condition and keeps a probe of
  the rule false. With that rule the computer player's map reading sees a delay that never ends in
  practice instead of a rule that never holds, nothing reads `surviveUntil`, and the editor will
  show a wait of 68 years, a display matter for the rules packages. A seat's `name` and `shortName` to
  `nametribe` and `nametribeshort` lines of `misc`, `neverDies` and `hideInMenu` to
  `playerneverdies` and `playerhideinmenu`, a `noFirstSeenMessage` lock to `noseenfirstmessage`, all
  in section `playermisc`; a script `unparsed` row to a `misc` line of its section, or, where its
  section and key are a typed row's (`playerdata` `player` and `diplomacy`, `specialitems` `add`,
  `allowedthings` `allow*` and `forbid*`, `misc_tradeagreement`, `misc_multiplayer_goals`,
  `misc_weather`, `playermisc` `relation*`), back into that row: its values are the row's numbers as
  decimal tokens in the source's order (also `playermisc` and `playerdata` pairs of one seat,
  `misc_humannames` `setname`, `misc_humangraphics` `setpalette`). A computer seat's `unparsed`
  lines, and the script's `aidata` lines, are lines as the original reads them
  (`packages/map-import/src/script/computer-lines.ts` writes them, times in authored minutes and
  seconds): decode them with the extractor's `[AIData]` reader
  (`packages/formats/src/ini/map-script.ts`, which the lowering can share by moving its line tables
  to `packages/data`), append what decodes to the seat's rows, since the game runs them, and put
  the rest into `misc` under `aidata`. The game reads seat lines of `misc` only in `playermisc` and
  `playerdata` (`mapSeatLines`, `packages/data/src/schema/maps/script.ts`). `'keep'` is
  `KEEP_GROUP_NUMBER` in `packages/data/src/map-format/ids.ts`, which the sim's population goal
  reads too. `liftScript` throws `ScriptRefused` for a script no document holds (FORMAT.md
  "Refusals the original does not make"). Per map the lift reports what it kept raw, kept unparsed,
  dropped and changed (`ScriptLiftReport`); `script-document.test.ts` holds the corpus totals and
  compares the lifted units with `resolveAuthoredPlacements` of the same served script, so the
  placements half of this package's comparison starts from equal.

#### M1-07a Listing, rules fingerprint, content stamp (medium)
Goal: everything derived from the documents follows v1, and generated content is rebuilt when the
format changes.
- Scope: `mapsIndexEntry` (`packages/map-import/src/index-entry.ts:25`), `mapLobbySlots`
  (`packages/data/src/map-lobby.ts`), the rules fingerprint replacing `mapDocumentsFingerprint`
  (`packages/data/src/fingerprint/json.ts:54`), the content build stamp
  (`scripts/content/build-content.mjs`, `contentIsCurrent` keys only archive, IR version and
  translations; add the map format version), the catalogue API's conversion key
  (`packages/api/src/conversion/`, `packages/api/src/main.ts:26`). FORMAT.md "Engine work" items 10
  and 17.
- Verify: `npm run test:content`; a script test that a stamp with another format version reads stale.
- From M1-04c: `mapDocumentsFingerprint` leaves the terrain document's `header` out (`withoutHeader`
  in `packages/data/src/fingerprint/json.ts`), so a renamed map keeps its fingerprint; the rules
  fingerprint keeps that. The API reads the view through `viewConverter`
  (`packages/api/src/conversion/view.ts`, called from `main.ts`): without the file of its IR version
  every conversion fails naming the path, and the rest of the API serves.
- From M1-06a: the conversion view also holds the rows a script's names join through, under `joins`
  (`ConversionJoinRows`, `packages/data/src/map-format/conversion-view.ts`): 166,004 bytes for the
  current pack, 14,576 gzipped. Its shape changed with `IR_VERSION` 100, so the API's deployment must
  carry `map-conversion-view/100.json`; an API with the file of another shape converts nothing and
  serves the rest. The listing row still reads the legacy script (`mapsIndexEntry`, `mapLobbySlots`):
  the lifted `seats`, `lobby` and `relations` hold the same facts by seat, `computer` for `ai`.
- From M1-06b: the listing row still reads the legacy script: `ConvertedMap.script` is kept in the
  converter only for `mapsIndexEntry`, and nothing serves it. The game computes lobby rows from the
  lowered script (`mapLobbySlots(lowerMapScript(document, ir, { strings, meta }).script)`), so every
  lobby path waits for the IR: the boot makes its session after the content is in, and a room's
  seats (`roomAssets`, `entries/main-menu/network/assets.ts`) arrive after `loadIr`. A listing that
  reads `seats`, `lobby` and `relations` off the document needs no content but the seat's tribe id.
  `mapDocumentsFingerprint` hashes the served script document without its header, so a label or a
  place name changes it until the rules fingerprint leaves the editor-only fields out. `IR_VERSION`
  is 101: the API's deployment carries `map-conversion-view/101.json`.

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

#### M1-10 Road seeding (medium)
Goal: the painted roads the format keeps (`roads`) seed the sim's road network at world build, so
an original map plays with its roads and a road painted with „Droga” is a road of the match.
- Scope: a setup path in `packages/sim/src/systems/roads/` and the world build call (FORMAT.md
  "Engine work" item 20). Lay the `roads` nodes a walker can stand on, before the first tick; skip the
  rest (3 water nodes on `wonder-campaign_03_08`, 4 others). The network carries no variant, and roads
  stay out of the sim's map fingerprint: saves carry the network. The Knowledge articles on roads,
  every language, where seeding contradicts them.
- Inputs: S5 ([derived-lanes.md](research/derived-lanes.md) "Roads"): 45 maps, 8,688 nodes; pace
  unchanged; fields, regrowth, routes and computer players change; no committed golden moves.
- Rerun in `npm run test:content`: `maps/mountain-path`, `missions/wonder-authored-level`,
  `missions/scripted-attack-ships`, `missions/dark-world-raid-landing`,
  `missions/dark-world-prologue`, `scenes/map-scenes`, `missions/mission-acceptance`,
  `session/paper-ban`. Trace why `mroczny_swiat_sub3` gains 10 people in 8 minutes with roads
  against 2 on another seed.
- Worth carrying over from M0-S5: a run of each road map with and without its roads beside a
  control run on another seed, comparing entity counts per component after a fixed number of ticks.
- Verify: standard gates, the tests above; preview of a map with roads (`asgard-campaign_01_07`).
- From M1-04c: the served document carries the roads the converter reads from `map.dat`, and the boot
  holds them decoded (`DecodedTerrain.roads.nodes`, `entries/map/boot.ts`); `TerrainMapFile` has no
  roads, so the seeding takes them from the decoded terrain or adds them to the lowering.

#### M1-11 Ground-kind table in the IR (small)
Goal: the `transitions.cif` ground kinds as an IR lane, for material inference and the transition
rule. S1 asks: the link from a kind to its pattern group exists only in that file's `[pointtype]`
sections, which the extractor skips, and names do not give it away (`concrete` is the group
`desertStone all`, `meadow` is `meadow green`).
- Scope: the extractor of `transitions.cif` (`packages/formats/src/ini/terrain.ts`) and the IR schema
  with an `IR_VERSION` bump: one row per `[pointtype]`, its `name` and `patterngroup`, in file order
  (19 rows). A reader joins `patterngroup` to `GfxPattern.editGroups` ignoring letter case: the file
  spells `DesertBrown all`, the patterns `desertBrown all`.
- Not: a priority order. The file holds none and its section order is not one. The priority list is
  a table keyed by kind name and labelled as an observation on the corpus (derived-lanes.md
  "Priority"). The importer infers materials with it and `packages/map-import` cannot import
  `packages/editor`, so the list and the inference sit in `packages/data/src/map-format/`, beside
  `derive/`; the rules only the editor runs (stamp, pattern by position, transitions) sit in
  `packages/editor/src/terrain/`.
- Verify: `npm run test:pipeline`; a schema test for the new lane; in `npm run test:content` every
  `GfxPatternTransition.pointType` names a row and every row's group is an edit group of some
  pattern.

#### M1-12 `docs/formats/MAP-FOLDER.md` for v1 (small)
Goal: the map-folder reference says that `opennorthland.json` objects edits are applied at import and
that modules live in the script document.
- Verify: `npm run check:docs`.
- From M1-06a: what the reference can now say of a folder's script files: which lines become typed
  rows, which stay raw or `unparsed` and why (FORMAT.md "Import of original maps", "Lossy cases" and
  "Rows the typed form cannot hold"; the reasons are `RawLineReason`, `UnparsedReason` and
  `DropReason` in `packages/map-import/src/script/report.ts`), and that `[misc_startpositions]` is
  kept and read by nothing. The served script sidecar's `misc` lines carry their `section` since
  `IR_VERSION` 100.

## M2 Editor opens any map read-only

#### M2-01 `packages/editor` scaffold (small)
Goal: the package exists and builds, so day-one packages have a home.
- Scope: `packages/editor/` (`package.json` named `@open-northland/editor` with `source` and `default`
  exports like `packages/render`, one subpath export per folder: `./model`, `./history`, `./terrain`,
  `./rules`, `./check`, `./players`, `./objects`, `./io`; `tsconfig.json`; `AGENTS.md` with that folder
  map); the root `tsconfig.json` reference; the root `AGENTS.md` package list; `npm install` to link the
  workspace (`package-lock.json`). Depends on `data`, `map-import`, `render/data` and sim types only; no
  DOM, no Pixi, no app import. Not: anything else.
- Verify: `npx tsc --build` builds the package; `npm run check`; `npm run check:docs`. The first test
  arrives with M2-06.

#### M2-02 Route, menu button, lazy editor catalogue (medium)
Goal: a main menu button opens an `?editor` route that shows a placeholder, downloaded only when
opened, with its words in every language.
- Read: UI.md section 2; GLOSSARY.md.
- Scope: `packages/app/src/routes.ts` (an `editor` route before `map`), `packages/app/src/entries/editor/index.ts`,
  `MAIN_NAV` (`packages/app/src/entries/main-menu/model.ts:37`) and its copy in all seven catalogues,
  `CHECKED_ROUTES` (`packages/app/src/view/platform/original-game-check.ts:38`), the leave guard's game
  routes (`packages/app/src/view/platform/navigation-guard.ts`), the touch notice
  (`packages/app/src/view/platform/device-notice.ts`), `packages/app/scripts/dev-verify.mjs` reading
  `editor` beside `map`.
- The editor catalogue: `packages/app/src/i18n/editor/<lang>/<stage>.ts`, one file per language and
  stage (`shell`, `terrain`, `objects`, `players`, `rules`, `texts`, `check`), the English files defining
  the `EditorMessages` type and each other language `satisfies` it, so a missing key is a compile error.
  `entries/editor/index.ts` awaits the language's catalogue with a dynamic import before its first
  render; nothing outside the entry imports it. `?editor` without a value opens the first screen.
- Verify: `npm run test:gate`, `npm run test:boot`; a unit test that `routeFor` sends `?editor=x&map=y`
  to the editor; preview from the menu on web and desktop.

#### M2-03 Editor map model (medium)
Goal: a map with its sub-maps held as typed v1 documents, loaded and saved in canonical form.
- From M8-01: `packages/editor/src/model/` already owns the stage list and the catalogue text shape.
  The sub-map and subject id types that `check/subject.ts` declares move to the map format's id types
  in this package, and `check/` imports them: `SubMapId` and the other ids are exported by
  `@open-northland/data/map-format`, and `decodeTerrain` / `encodeTerrain` give the typed arrays.
- Read: FORMAT.md "Canonical form", "Files of a map".
- Scope: `packages/editor/src/model/`, `packages/editor/src/io/`. Lanes as typed arrays in memory. A
  save with byte-equal documents writes nothing; `revision` and `saved` change only when a document
  changes. Not: app.
- Verify: round trip of the M1-09 fixture is byte-equal; in `npm run test:content` (tests under
  `packages/app/test/real-content/`, the only real-content path in `vitest.config.ts`), every shipped
  map opens and saves to byte-equal documents with an unchanged revision.

#### M2-04a Read-only world view (medium)
Goal: any map draws in the editor exactly as in a match, weather included, with pan, zoom and picking.
- Read: UI.md section 1 "Mouse", section 2 "Map view"; [engine-reuse.md](research/engine-reuse.md)
  sections 2 and 6.
- Scope: `packages/app/src/entries/editor/view/`: content loading as `packages/app/src/entries/map/boot.ts`
  does (IR, sprite sheet, `loadRealTerrain`, `loadMapObjects`, ambient creatures, ground waves), from
  those leaf loaders and never from `boot.ts` itself, which re-exports the match view
  ([engine-reuse.md](research/engine-reuse.md) section 8), through `presentationPack()`
  (`packages/app/src/presentation/pack.ts`), its own frame loop and
  presentation clock, `WorldRenderer` (`packages/render/src/gpu/world-renderer/world-renderer.ts`),
  `createCameraController` (`packages/app/src/view/camera/controller.ts:125`), picking
  (`packages/app/src/view/picking.ts`), weather from the script's weather areas (`buildWeatherField`
  from render, as `packages/app/src/view/weather-feed.ts:70` calls it; `setWeatherField`,
  `world-renderer.ts:369`). Every landscape object of the map, harvestable ones, chests, fields and
  goods on the ground included, stays a static quad of the map object layer; the static layer is not
  bound to a sim. Not: `game-view.ts`, match HUD, sim source.
- Verify: three maps side by side with `?map=` in a preview, judged by a human; console clean.

#### M2-04b Entities in the view and `bench:editor` (medium)
Goal: authored buildings, settlers, animals and vehicles drawn from the editor world, as S3 decided;
the editor's browser benchmark.
- From M2-04a: `buildMapScene` gives `MapScene` (`renderer`, `terrainGrid`, `elevation`, `objects`);
  the sprite sheet joins where the renderer is made. `startMapViewLoop` draws the empty `NO_WORLD`
  snapshot and its clock already gives the tick: swap in the worker's snapshot. The view reads only
  the IR's graphics view, with no content version check; the world build brings
  `loadLocalizedRealContent`'s check. The view does not handle a lost WebGL context, which a match
  does by relinking its programs: cover it here.
- Read: [engine-reuse.md](research/engine-reuse.md) sections 3 and 8.
- Scope: `packages/app/src/entries/editor/view/`: the editor world, built in a worker from the map's
  documents through the leaf builders the map entry uses (`buildScriptLandscapeTerrain`,
  `runAuthoredMap`, `setupPlacementTribes`, `spawnMapPalisades`): the authored units and palisades, no
  harvestables, the script off, no computer seat, the observer as player. The worker posts its
  snapshot; the view draws it with `WorldRenderer.update` and never steps it, feeding its presentation
  clock as `tick` so animation and weather move. Palisades come from the sim because a static quad
  draws a lone stake, not a joined wall. `scripts/bench/browser/editor.mjs` and the `bench:editor`
  script, a muted Playwright probe in the shape of `bench:browser` with windows for full zoom-out
  (`wide`), a scripted brush stroke (filled in by M3-03) and a unit edit (filled in by M2-08).
- Verify: the `bench:editor` script on a 650 x 650 map with weather, `wide` window, against the target in
  "Measuring"; preview with a map that places units and palisades (`mroczny_swiat`), judged by a human
  against the same map in `?map=`.

#### M2-05 Shell (medium)
Goal: the frame of the approved mockup around the live view.
- From M0-D2: the scale is the game HUD's own (`packages/app/src/hud/ui-scale.ts`), with no steps
  of the editor's; the side panel is 420 px in Teren, Gracze and Sprawdzenie and 320 px in Obiekty;
  saving a map to a file is „Zapisz do pliku” wherever it appears; „Wróć do menu” sits on „Moje
  mapy”, on the first screen and in the help.
- From M2-02's review: the focus ring and the 32 px minimum target live in the editor's sheet for
  every control under the editor root; the shell follows the window's size while open; the way back
  to the game's menu and the scale steps follow the owner's answers (GLOSSARY.md questions 2 and 3).
- From M2-04a: the view is `packages/app/src/entries/editor/view/`. `createMapCamera` returns the
  game's `CameraController` (`zoomStep` for the zoom buttons, `camera().scale` for the percent,
  `jumpTo` for the minimap); `setPointerGuard(root.claims)` already narrows edge scrolling over any
  control on the HUD plane to the last 4 px, so the shell's bars and panes sit on that plane. The pan
  bounds must count from the uncovered part of the view (UI.md "Map view"). Picking a landscape
  object under the cursor has no code yet: it arrives with its first caller, here or in M4-01, ranked
  by the layer's depth key (`depthKey(x, y) + drawPassDepth(...)` in
  `packages/render/src/gpu/map-objects/tall-blocks.ts`), so ground-pass objects lie under sorted ones
  and `x` breaks ties. The back button in the view's corner leaves when the shell lands. Left from
  the review: give the Space grab cursor a slot of its own beside `'pick'`
  (`view/cursors/element.ts`), and snap a zoom within an epsilon of 100 % onto it before a key step.
  To check by hand: a trackpad pinch (a Ctrl wheel event) zooms at a natural rate, and Space after a
  mouse click on a button grabs the map instead of pressing the button.
- Read: UI.md sections 1 and 2.
- Scope: `packages/app/src/entries/editor/shell/`: stage tabs with their states, side panel and
  workspace layouts with the splitter, status bar (problem summary from M8-01, size, cursor in hexes,
  undo and redo from M2-06, mouse line), toast area, the trail and the jump to another stage's thing
  with the way back, the armed banner, the view bar with its layers, a larger resizable minimap from
  `packages/app/src/hud/minimap/`, keyboard map, help popover; built from `packages/app/src/hud/dom/parts/`.
  Produces the status bar's mouse-button glyphs. Toast durations and layout widths are editor design
  values in `shell/`. Not: `foundation.css` except a shared pattern in its own commit.
- Verify: unit tests of the trail (a new entry replaces the old; returning to the origin stage clears
  it) and of the key map (no stage letter reuses V or M); preview at 1366 x 768 and 2560 wide; focus
  order; owner review against M0-D2.

#### M2-05b Hex layers and the hex line (medium)
Goal: the view layers „Chodzenie i budowa” and „Zajęte hexy” and the status bar's line about the hex
under the cursor, as UI.md "View layers" states them.
- Read: UI.md section 2 "View layers"; the mockup's `map-layers.js` for the look.
- Scope: `packages/app/src/entries/editor/view/` and `shell/`. The editor world's snapshot gives, per
  half-cell node, whether a settler can walk it, whether a building can stand on it, and what
  occupies it (blocking or only holding the node); the layers draw from that, by what the screen
  shows, never by a pass over the map per frame. M2-05 keeps the view bar, the legend and the layers
  that need no world („Siatka”, „Wysokości”, „Rodzaje podłoża”); „Zasoby złóż” and „Okolice startów”
  stay with M4 and M5.
- From M0-D2: a hex on screen is the half-cell node's rhombus, odd rows shifted half a step, as
  `halfCellToScreen` places it. Outlines leave under 12 px a hex, marks under 17 px, colours stay.
- Verify: unit tests of a node's state from a synthetic world (ground, water, an object's footprint,
  a unit); `bench:editor` at full zoom out on 650 x 650 with both layers on, inside the frame budget;
  screenshots beside the mockup.
- From the design gaps: this package also draws the view layer „Właściciele” (UI.md "View layers"):
  a pennant with the owner's number over every owned unit of the editor world's snapshot and every
  owned wall and gate of the terrain document, by what the screen shows; the number leaves under
  50 % zoom; things of a closed seat are not in the snapshot and get none.

#### M2-06 Undo history (medium)
Goal: one history per map across stages, its sub-maps included, each step named and tagged with its
stage (and sub-map), strokes coalesced, lane edits stored as diffs.
- Read: UI.md section 1 "Undo".
- Scope: `packages/editor/src/history/`, written against this interface so it does not wait for
  M2-03: `interface Change { readonly stage: StageId; readonly subMap: SubMapId | null; readonly name:
  { readonly key: string; readonly params: Readonly<Record<string, string | number>> }; apply(): void;
  revert(): void; readonly bytes: number }`, with `StageId` = `'terrain' | 'objects' | 'players' |
  'rules' | 'texts' | 'check'`; `begin(name)` / `end()` group the changes of one stroke or dialog. The
  name key is a catalogue key of M2-02's editor catalogue; the history holds no text. Depth and byte
  limits are UI.md's design values. Not: UI.
- Verify: unit tests: a stroke between `begin` and `end` undoes as one step; a new change after an undo
  drops the redo steps; a step reports its stage and sub-map; when the byte budget (set small in the
  test) is passed the oldest step leaves. Measure in Node the bytes of 200 radius-25 stroke steps on a
  1000 x 1000 model and report them against the 256 MiB limit.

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

#### M2-09 `test:boot` on the editor route (small)
Goal: the boot check opens `?editor=<id>` as it opens `?map=`.
- Scope: `scripts/test-modes/boot.mjs`.
- Verify: `npm run test:boot` passes on both routes and fails when the editor entry throws at boot.

#### M2-10 First-download check for the editor (small)
Goal: the menu's first download never carries the editor or its catalogue.
- Scope: a script test under `scripts/test/` reading the build manifest that `packages/app/scripts/bundle-report.mjs`
  reads, failing when an editor module or catalogue file is in the menu entry's chunks.
- Verify: `npm run test:scripts` after `npm run build`; it fails when the menu imports the editor
  statically once by hand.

## M3 Terrain

#### M3-01a Materials and ground variants (medium)
Goal: recompute materials and ground variants inside a box, from the material and height lanes.
- From M0-D2: the stamp's step to lower-ranked neighbours is decided; a tool writes 24 of the 30
  materials (21 land, void, two waters), and the six others stay valid and untouched in a document
  (FORMAT.md "Terrain document", UI.md "Teren").
- Read: FORMAT.md "Terrain document"; derived-lanes.md "Ground materials and transitions".
- Scope: `packages/editor/src/terrain/`. Brightness and roughness come from M1-04b's `derive/`, called
  over the box; continents are the game's at load. Not: render.
- Rules, from M0-S1: the vertex stamp (the vertex takes the material, each of its six neighbours that
  ranks below it takes it too); a triangle with a changed corner takes the lowest-priority material
  of its three corners; a triangle whose material changed takes the pattern its material and cell
  position give, both triangles of a cell the same one. A triangle whose material did not change
  keeps its pattern, so imported tiling, single patterns and the 0.32% of triangles the lane does not
  give back stay as they are.
- From M0-S1's probe, to write again as project code: the split of the content's patterns into
  materials by smallest edit group; the block name reader (block column and row, column and row
  inside the block) and the period table per material; the material priority with its ties; the
  stamp; the per-map comparison that produced the rates.
- Verify: per rule a synthetic test; a test that recomputing over an edited box equals a full
  recompute of the edited map, both as the difference between the map before and after the stroke;
  in `npm run test:content` the lane gives back at least 99.6% of all triangles over the corpus (S1:
  99.68%) and the pattern rule matches at least 54% of the triangles of materials with blocks:
  measured 54.72% with the four-block period of `mud 2x2` and `desertStone 3x3` (the spike's 49.45%
  used the general period). 103 of the 179 maps hold the rule on every such triangle and 49, mostly
  campaign and tutorial maps, on under 5%, because they tile in patches whose phase changes by a
  rule we do not know; the floor only guards against a broken tile table.
- From M1-04a: `materialTable(view)` (materials highest first, ties in content order, void last) and
  `inferMaterials` are in `packages/data/src/map-format/materials.ts`, the kind priority private
  there; export a pattern's kind from that file when the transition rule needs it. The 99.6% floor
  over the corpus is already asserted in
  `packages/app/test/real-content/maps/terrain-document.test.ts` with a local corner rule; switch it
  to the editor's triangle rule when that lands.
- From M1-04b: `derive/` computes whole lanes only; the box variants are this package's. A cell's
  shade reads the six triangles at its vertex and the heights at (c − 1, r + 2), (c, r + 2) and
  (c − 2 + (r & 1), r + 1), so a height edit changes the shade of cells up to two rows above it. A
  node's roughness reads the triangles touching it, the lattice kinds and the continents, and
  continents are global: a stroke that changes node kinds can carry a region across 20 nodes far from
  the box, so recompute the continents of the whole map (or of every region the box touches) before
  the roughness inside it. `shadeLane`, `roughnessLane` and `continentLabels` are exported from their
  modules, not yet from the map-format index. Exceptions follow FORMAT.md "Canonical form": store
  only values that differ from the rule, through `laneExceptions`.
- From M2-03: write through `model.editTerrain(subMap)`. `set(lane, index, value)` checks the value
  against the dictionaries; a box recompute calls `keep(lane, from, to)` and writes in place, and
  `finish` checks the kept values (about 0.05 ms for a radius-16 box of seven lanes, 9,583 values),
  undoing the whole edit with a RangeError on a value `set` would refuse. A pattern or record the map
  lacks comes from `nameIndex`, which appends it and leaves with the edit's undo. The exceptions are
  the lanes `shade` (u16) and `roughness` (u8), holding the value or `NO_SHADE_EXCEPTION` /
  `NO_ROUGHNESS_EXCEPTION`: write the sentinel where the rule gives the value. `picks` holds `IN_SET`
  on a picked cell, transition values are the document's (0, or record * 6 + pair + 1), and a node
  row holds 2W nodes.

#### M3-01b Transitions in a box and hand picks (medium)
Goal: transitions recomputed inside a box, with picks protected or dropped as FORMAT.md states.
- Read: derived-lanes.md "Transition rule", "Which of a kind's records".
- Rules, from M0-S1: the rule reads the ground kinds of the triangles around each corner, not the
  vertex lane (one material per vertex gives back 94.09% where the triangles give 98.62%). A stroke
  rewrites a triangle's transitions only where the rule's answer, kind and mask per layer, differs
  between the map before the stroke and after it; the box to compare is the stroke's cells and two
  more on every side. A rewritten layer takes one of the kind's first two records by the fixed hash
  of column, row, triangle and layer.
- From M0-S1's probe, to write again as project code: the kind of a pattern from the M1-11 rows; the
  six triangles of a vertex and the corner order of both triangles; the pair table between masks and
  pair indices; the rule with its frame, void and full-cover cases; the per-map comparison with void
  triangles and doubled layers counted apart.
- Verify: unit tests on a hand-built map: with protection on, a stroke next to a picked cell leaves its
  `transitions` and `shade` values and keeps it in `picks`; with it off, the cell is recomputed and
  leaves `picks`; a stroke leaves a doubled layer and an overlay on void outside its reach untouched;
  box recompute equals full recompute, both as the difference before and after the stroke; in
  `npm run test:content` the rule gives back at least 98.5% of the corpus's land triangles with an
  overlay (S1: 98.62%).
- From M2-03: the same edit, `keep` and `nameIndex` as in M3-01a.
- From M3-01a: extend `groundStroke.paint` (`packages/editor/src/terrain/ground-stroke.ts`): one
  stroke paints one material, so vertices only turn into it and the patterns baked stamp by stamp
  equal one comparison of the map before and after the stroke; prove the same for transitions or
  compare per stroke. `bake` holds each triangle's rank before the stamp only over the changed
  vertices and one cell around them, and the transition rule needs the ground kinds before the
  stamp two cells out: copy them before `writeMaterials`. `TerrainUpkeep`
  (`terrain-upkeep.ts`) has only the protected mode for `shade`: an exception keeps its value and
  leaves the lane where its rule came to give it. This package adds the mode with „Chroń ręcznie
  poprawione pola” off, where a stroke that touches the cell or one of its six neighbours drops the
  cell's `shade` exception and takes it out of `picks` (FORMAT.md "Terrain document"). A pattern's
  ground kind is not exported yet: export it from `packages/data/src/map-format/materials.ts`. Test
  support is `packages/editor/test/support/ground.ts` (a content view of six materials, `openGround`,
  `uniformGround`, `blockNames`, `randomBelow`).

#### M3-02a Region rebuild of the ground in render (medium)
Goal: redraw only what a box of cells changed: terrain blocks, shading rows, water field, weather mask,
block bounds.
- Scope: `packages/render/src/gpu/terrain/`, a `WorldRenderer` region method beside `setTerrain`
  (`packages/render/src/gpu/world-renderer/world-renderer.ts:355`), `packages/render/src/data/terrain/`.
  Not: app, the `PresentationPack` shape (if the shape must change, name it in the commit).
- From M0-S2 ([terrain-redraw.md](research/terrain-redraw.md)), two region paths. A height edit
  rewrites the lifted `y` of the vertices on its nodes where they lie, through the per-mesh node ids
  `registerTerrainNodes` keeps, with a partial upload, and refits every block's cull box when the map's
  highest lift grows; it rebuilds no block. A ground or water edit rebuilds the blocks its box touches
  (the edited cells and two more on every side, for the water field's 3 x 3 neighbourhood) and swaps
  them in at their child index. Per stamp on both paths: the shading lane over the edited cells and
  one more, the water fractions and neighbourhood, the weather mask's box, each written into the arrays
  the layer keeps and uploaded by changed rows. At stroke end: `dominantGroundColour` (10 ms) and
  `GroundTone`; the weather mask holds the elevation byte on a fixed scale, so a raised peak needs no
  whole-mask rewrite. A rebuilt block takes the tints already applied; the road layer swaps it
  in and re-meshes a lifted block. M2-08's bridge writes the lowered box into the lanes the renderer
  holds before it calls the region method. Targets on 650 x 650 at radius 5: the in-place path under
  1.5 ms; a rebuild over four blocks with today's mesher is measured and reported, and reaches its
  6.5 ms target in M3-02c.
- Seams, from M0-S2: the region method keeps `this.elevation` as one field over the editor's lane
  whose highest lift can grow, seen by the weather ground, `GroundTone`, culling and picking, and does
  not call `weatherGround.setTerrain` (it resets the cover and drops the mask); `TerrainLayer` keeps its
  blocks keyed by first cell; a ground mesher made once per map with a one-block build, where
  `buildGround` is private and loops the map; `TerrainChunk` bounds that can be refitted; box
  writers for the shading lane, its padded rows and the water field, whose builders return new
  whole-map arrays or `NO_WATER` today, with `hasWater` checked again when water first appears; an
  uploader of written rows for buffer textures beside `textures/written-page-source.ts`;
  `TerrainVertexColors` bound per block; `RoadLayer` taking a rebuilt block.
- Verify: a render test that after a region update every block's geometry hash equals the hash a full
  `setTerrain` of the edited terrain builds, for a height edit (in place) and a ground edit (rebuilt);
  stamp numbers on 650 x 650 and 1000 x 1000 against S2's target;
  `packages/render/test/gpu/shaders/budget.test.ts` and `npm run test:shaders` if a program changes.
- Result: `updateTerrainRegion` at radius 5, 20 seeded stamps and 5 on block corners, medians, the
  stamp alone and with the next frame's update and upload. Height in place: 0.15 ms (corner 0.20),
  with the frame 0.28 ms on 650 x 650; 0.14 ms (0.23), 0.32 ms on 1000 x 1000. Ground rebuild with
  today's mesher: 5.3 ms, over four blocks 10.6 ms (with the frame 5.8 and 11.2 ms) on 650 x 650;
  7.3 ms and 13.6 ms on 1000 x 1000. A stamp that raises the highest lift 0.1 to 0.6 ms;
  `finishTerrainEdit` 10.3 ms on 650 x 650 and 23.8 ms on 1000 x 1000, nearly all
  `dominantGroundColour`. After every stamp each of the 441 and 1024 blocks equals a full set of the
  edited lanes. Apple M2 Pro, Chromium 158 headless through Playwright, ANGLE Metal, muted; lanes
  mirrored from `wielka_kolonizacja_iii_1_0`; load 7.7 to 8.0 on 10 cores from other work.

#### M3-02c Typed-array ground mesher and shared terrain shaders (medium)
Goal: a block's ground meshes are written straight into typed arrays and share their shaders, so a
rebuilt block fits the stamp budget and every map loads faster.
- Scope: `packages/render/src/gpu/terrain/`, `packages/render/src/data/terrain/`. After M3-02a, which
  owns the same folders. Not: the region method, objects, app.
- From M0-S2 ([terrain-redraw.md](research/terrain-redraw.md)): a two-pass typed-array block writer
  in place of `number[]`, `ChunkBatcher`'s merge and `meshGeometry`, the same geometry 2.1 to 2.6
  times faster (a whole 650 x 650 map 950 ms against 372 ms); one shader per page set and layer, or
  shaders kept across a rebuild, since a mesh's own `Shader` and `Texture` make tearing a block down
  walk every mesh's listeners (0.5 ms a stamp on 650 x 650, 1.1 ms on 1000 x 1000). The spike's
  writer fell back to today's path on an unresolved pattern and never ran the stand-in triangles;
  the package covers both. Target on 650 x 650 at radius 5: a rebuild over four blocks under 6.5 ms.
- It lands with the branch's one merge like every package, though the game gains from it too (owner's
  ruling).
- Verify: a render test that every block's geometry equals what today's mesher builds, on a real map
  and on a fixture with an unresolved pattern; map load time and the ground stamp on 650 x 650 and
  1000 x 1000 before and after; `packages/render/test/gpu/shaders/budget.test.ts` and
  `npm run test:shaders`; the game's golden screenshots unchanged.
- From M3-02a: the new writer is one more `BlockMesher` (`gpu/terrain/geometry.ts`), made once per map
  in `TerrainLayer.set` beside `texturedMesher`. It reads `lane.water` and `lane.cover` each time it
  meshes a block, since both are replaced while a map is edited, and takes the dictionaries' new names
  through `appendedNames`. It keeps `registerTerrainNodes` on every geometry (the per-block vertex
  colours and the in-place lift read `terrainNodesOf`), `aPosition` as f32 pairs (the lift writes `y` at
  `2v + 1`) and `aBrightnessUV` only on meshes that sample the shading lane: a block holding a mesh
  without it is re-meshed on a height edit. A block is torn down in `GroundBlocks.remesh` through
  `destroyTerrainMeshes`, which frees each mesh's geometry and shader; the page views and the map's
  bind groups stay with the map (`TerrainMaterials`). `test/gpu/terrain/terrain-layer.test.ts` (every
  block against a full set) and the probe's real-map check guard the geometry.
- From M3-02c, for every package that draws terrain: a block is written through `BlockWriter`
  (`gpu/terrain/block-writer.ts`), the cell triangles through `CellTriangles`, and the shaders come from
  `TerrainMaterials` (`gpu/terrain/materials.ts`), the only place that may make a shader of the
  `shaded-terrain` and `tinted-terrain` programs: Pixi binds a program's resources by the bind-group
  layout of the first shader drawn with it, and these shaders put the map's lane, water clock and cover
  in one group per map. Meshing stays on the main thread.

#### M3-02b Region rebuild of objects and minimap (medium)
Goal: object sprites and decor chunks standing in the box, and the minimap cells, follow an edit.
- Scope: `MapObjectLayer` (`packages/render/src/gpu/map-objects/map-object-layer.ts`), the minimap
  raster (`packages/render/src/data/minimap/`).
- From M0-S2 ([terrain-redraw.md](research/terrain-redraw.md)): a height edit moves the objects in
  its box (the edited cells and one more) where they stand instead of removing and adding them. A
  decor object's quad takes its new lift and shade in place (positions, `aAnchor`, `aBrightness`,
  through `updateByteRange`), the new record replaces the old in the chunk's `quads`, the layer's
  `decorByObject` and `objects` and the animated and clipped batch slots, and the chunk's bounds grow;
  a tall object is removed and added. That costs about 0.5 ms for 200 objects at radius 5 on
  650 x 650, against 4.8 to 5.1 ms today, where `add` rebuilds every 2176 px chunk an object falls in
  from all its objects. `MapObjectSprite` bakes `lift` and `brightness`, so the seam is a layer call
  taking the old record and the new one, beside `addMapObjects` in `world-renderer.ts`. The spike did
  not compare a moved quad with a rebuilt chunk; the Verify test does. The minimap cells refresh at
  stroke end.
- Verify: a render test that the decor chunks after a region update equal those a full load builds; a
  minimap test that an edited box's cells equal a full rebake.
- From M3-02a: the renderer's height field is one `EditableElevationField` per map, raised by
  `updateTerrainRegion`, but not exposed; the objects' lift needs that instance (an accessor beside
  `brightnessField()`) or the app's own field raised with `raiseMaxLift`, and the app builds its own
  today (`entries/editor/view/scene.ts:70`). `finishTerrainEdit` re-tones the grounded buildings from
  the `cells` last given to `setGroundColours`, so refresh the minimap cells before it. Both packages
  edit `world-renderer.ts`.
- Result: `MapObjectLayer.move` over the objects in a height stamp's box (edited cells and one more),
  20 seeded stamps and 5 on block corners, medians of two runs, the layer call alone; building the new
  records adds 0.15 to 0.2 ms at radius 5 and 0.7 to 0.9 ms at radius 16, the next frame's update and
  upload 0.3 to 0.8 ms. 650 x 650 (464,143 sprites): radius 5, 254 objects, 0.83 / 0.88 ms against
  8.0 / 8.1 ms for today's remove and add; radius 16, 1427 objects, 3.4 / 3.1 ms against
  15.5 / 17.6 ms. 1000 x 1000 (1,212,264 sprites): radius 5, 263 objects, 0.84 / 0.85 ms against
  6.5 / 5.9 ms; radius 16, 1726 objects, 3.4 / 4.0 ms against 16.3 / 18.4 ms. About 0.2 ms of the
  radius-5 call keeps each touched chunk's records in the build's order, which S2's prototype did not.
  After the stamps every mesh of the 252 and 576 decor chunks equals a load of the moved records
  attribute by attribute, and six 1440 x 900 views draw the same pixels. The cell colours of a
  radius-16 box take 0.02 ms; a whole minimap cell field 158 ms on 650 x 650 and 341 ms on
  1000 x 1000 (Node 26). Apple M2 Pro, Chromium 158 headless through Playwright, ANGLE Metal, muted;
  objects and lanes mirrored from `wielka_kolonizacja_iii_1_0`; load 6.5 to 7.9 on 10 cores from
  other work.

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

#### M4-D Objects stage sign-off (small, design, owner review)
Goal: the owner signs off the designed Objects stage (UI.md section 4, mockup README decision 8)
while engine packages run; anything the review changes lands in UI.md and the mockup here.
- Verify: owner review in the mockup; `npm run check:docs`.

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

#### M5-D Players stage sign-off (small, design, owner review)
Goal: the owner signs off the designed Players stage (UI.md section 5, mockup README decision 7)
while engine packages run: seats 0 to 15, teams written as relations, ore yield as the only room
default. UI.md section 5 also places papers, map bans, trade offers, a closed seat („Zamknięte”),
the locks of a pair and the seat switches for a veteran;
[research/sign-off-stages.md](research/sign-off-stages.md) records each of those decisions.
- Verify: owner review in the mockup; `npm run check:docs`.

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
  seat, under the note `rules.signals.waitsLater`; make each line a link into the plan and drop the
  note once the plan exists.

#### M5-04 Start comparison (medium)
Goal: per start, buildable space, trees, stone, deposits, fish and walking distance to rivals.
- Scope: computed on demand over `groundLattice` and the sim's nav types; the radius as an editor
  design value.
- Verify: unit tests on a hand-built map with known counts and a known route length.

## M6 Rules

#### M6-01a Rules model (medium)
Goal: rules in the model with ids and folders, Raz / Powtarzaj written and recognised, the pause by
position, the skip flag, references to places, groups, tributes, signals, pages and sub-maps, the
used-by index, delete that sets referring fields to `null`.
- Read: RULES.md sections 3 and 8; FORMAT.md "Rules", "Typed lines".
- Scope: `packages/editor/src/rules/`.
- Verify: unit tests per operation; a seeded walk of edits, undos and redos keeps the used-by index
  equal to one built anew; the corpus check waits for the script lift (M1-06a, "From M6-01a").
- From M2-03: a document changes through `model.setDocument(subMap, kind, next, parts)` or
  `model.setMeta(next, parts)`, which keeps its header and tells the listeners; the caller builds the
  undo `Change` from the values before and after.

#### M6-01b Rule operations (medium)
Goal: duplicate with rewiring, bulk edits, the shortcuts that write several lines and their
recognition on load, the "Jak kończy się gra" writer.
- Read: RULES.md sections 3 ("How the match ends"), 4 ("Shortcuts"), 8.
- Verify: unit tests: a duplicated folder's internal references point to the copies; two adjacent
  `SetDiplomacy` lines of the shortcut's shape read as one „w obie strony” line and any other pair as
  two; the ending writer replaces its untouched folder and keeps an edited one.
- From M6-01a: an edit is a function of the script in `packages/editor/src/rules/script/` that
  returns a `ScriptEdit` (`base`, `script`, the undo step's name, the model parts) and changes only
  the objects it touches, which keeps the used-by index cheap; `commitScriptEdit` records it and
  refuses one made from another script than the one in place. Chain edits on `edit.script` and commit
  the last with the first one's `base` and a step name of your own (`RuleStep`, `rules.steps` in all
  seven languages). Duplicating rewires with `replaceReferents` and new ids from `nextId`; new lines
  start from `blankGoal` / `blankResult`; lines enter a rule through `addLine`, which keeps the pause
  last. Deleting a folder does not exist yet; the ending writer adds it.

#### M6-02 Sentence renderer and search (medium)
Goal: every goal and result as a sentence by RULES.md's grammar, with plural forms, categories, the
common list and search over aliases and original names.
- Scope: renderer in `packages/editor/src/rules/sentences/`, catalogue rows in
  `packages/editor/src/rules/catalogue.ts`, templates in the editor catalogue's `rules` files in all
  seven languages.
- Verify: tests of the grammar rules (lead choice, joiner, plural form, hidden neutral parts), not of
  each row; search finds `SetHumanX` by "spawn".
- Follow-up from M6-03a: a row's short form cuts the full line sentences, read without their asides
  (`SentenceContext.brief`); hand-written short templates for the most frequent entries remain a
  candidate.

#### M6-03a Rule list (medium)
Goal: the Reguły stage's list on real maps: folders, search, filters, bulk selection, a virtual list.
- Read: UI.md section 6 "Rule list".
- Scope: `packages/app/src/entries/editor/stages/rules/`.
- Verify: the `bench:editor` script rule-list window on Walhalla against "Measuring"; owner review.
- From M6-01a: hold one `scriptIndex(scope)` per shown scope; it catches up at each question. A rule's
  `run` counts from 0, the game's index; the number shown (`#n`, search `#41`) is `run + 1`, as in
  the accepted mockup. `situation(id)` feeds `ruleSentence`. „Nieużywane”: off at start and no other
  rule the game plays switches it on (`usesOf(id)` without its own lines and without `skipped`).
  „Które używają”: the rules of `usesOf(place, group or seat number)`. „Usuń”: the dialog lists
  `usesOf` of the selection from other rules; `deleteRules(…, 'clear' | 'remove')` returns
  `withoutConditions`, the rules that lost their last condition with the removed lines, which under
  „wszystkie warunki naraz” now fire as soon as they are on: the dialog says so. Commit every edit
  with `commitScriptEdit`. Measured on a script of Walhalla's size: the index builds in 3 ms, an edit
  with its undo step and the index catching up costs under 0.1 ms.
- From M6-01b: a row's short form counts action rows, not lines: `actionRows(rule.actions)`, where a
  shortcut's two lines are one row (`count` 2) read through `shortcutSentence`, as `ruleSentence`
  does. The bulk bar: „Pomiń w grze” / „Przywróć do gry” and „Włączone” / „Wyłączone na starcie” are
  `setRules(script, ids, { setting: 'skip' | 'active', value })`; „Przenieś do folderu” is
  `moveRules(script, ids, folder)`, which puts them at the folder's end in run order; „Zmień gracza w
  polach” is `replaceInRules(script, ids, fromSeat, toSeat)`; „Zamień punkt, obszar albo grupę” is
  `replaceInRules(script, ids, from, to)` with a place or group of the same kind, which throws
  otherwise; „Przesuń czasy” is `shiftTimes(script, ids, seconds)`, which leaves the pause of a
  repeating rule, refuses with `refused: 'outOfRange'` (the script unchanged) a time that would fall
  before 0, and lists in `paceChanged` the repeating rules whose interval moved, which now repeat at
  another pace: the dialog says so. Every bulk step's name counts the selection. A folder's „Powiel”
  is `duplicateFolder(script, id)`, which returns the copy's id.

#### M6-03b Rule editor and picker (medium)
Goal: the opened rule, its state row, sentence, Warunki and Skutki, and the picker dialog.
- Read: UI.md section 6 "Opened rule", "Picker".
- Verify: unit tests of the pause handling (switching to „Powtarzaj” adds the pause last; adding a time
  condition removes it); preview; owner review.
- Follow-up from M6-03a: highlighting the search's hits in the rows and the opened rule is left for
  later.
- From M6-01a: the pause handling is in the model, with its tests (`rules/script/repeat.ts`,
  `lines.ts`); this package shows its results. `setRepeat`, `setRequire`, `addLine` and `deleteLine`
  return `pause`: `added`, `removed` or `unpaced` for the toast or warning; the editor writes no pause
  where not every condition must hold. `addLine` refuses a second `TimeGone` in a repeating rule with
  an interval (`refused: 'oneInterval'`, the script unchanged): the picker offers „zmień interwał”
  there instead. `repeatTimes(rule)` says which condition is the pause and which the interval, for
  the „nie częściej niż co” control and the interval line. Header and state row: `setRule`;
  „↑” „↓”: `moveRule` at ±1; Skutki order: `moveAction`; a slot edit: `setLine` (same opcode); a
  picker entry: `blankGoal` / `blankResult`, then `addLine`. „Powiązania”: `usesOf(rule)` by op,
  lines of skipped rules marked; „Używa:”: `namedBy(rule)`.
- From M6-01b: Skutki are rows. `actionRows(rule.actions)` gives each row's first line `index`, its
  `count` (2 for a shortcut's two lines) and `shortcut`: the shortcut its first line starts, on with
  two lines and off with one, null for any other line. Every action edit addresses a row by its
  first line: `setLine` writes both lines of a shortcut row from the new first one, `deleteLine`
  removes the row, and `moveAction(from, to)` moves it to line `to` counted without it, which must
  start a row or follow the last: „↑” is `rows[k - 1].index`, „↓” `rows[k].index + rows[k + 1].count`.
  A line index from `usesOf` maps to the row that holds it with `actionRowOf(actions, line)`. „w obie strony” is `setShortcut(script,
  id, index, on)`; RULES.md has it on by default, so the picker's `SetDiplomacy` entry calls
  `addShortcut(script, id, 'bothWays', blankResult('SetDiplomacy'))` and the „odblokuj” entry
  `addShortcut` with its shortcut's blank first line; a blank pair reads as the shortcut. „Powiel” is
  `duplicateRule(script, id)`: the copy follows the rule, takes the next free id, keeps its name,
  settings and goal text, and its lines that name the rule itself name the copy.
- From M6-06a: a text the editor writes into the map's texts goes through `writeRecord` and
  `newTextId` (`texts/records.ts`), committed with the script as one step by
  `commitScriptAndTextsEdit`; the goal text and a text slot can use them.
- From M6-03b: „Notatka” (UI.md "Opened rule") waits for a field of the format. Proposal for the
  owner: an optional `note` on `Rule`, a text of at most 2,000 characters, stored and kept on export,
  never lowered into the game's program; the opened rule then shows it as a multi-line field under
  „Cele misji”, each change one undo step „notatka reguły”.
- From M6-03b, a text package candidate: the picker describes an entry only by its example sentence
  and its script name. The 38 entries on „Najczęstsze” (16 conditions, 22 effects; `COMMON_GOALS`,
  `COMMON_RESULTS`) would each take one or two sentences on what the game does with it, in every
  language, shown in the picker's description; it fits M10-03 or a small package of its own.
- From M7-01: a rule's goal text and the text slots of its lines are records of the strings document,
  written as the note from M6-06a above says, so the step is one of Reguły. „Gdzie” in „Teksty reguł”
  calls `RulesStage.select(rule)` and leaves the trail „Teksty reguł · Wróć do: Teksty i pliki”;
  putting the focus on the slot itself is this package's part.

#### M6-04 Slot pickers and map picks (medium)
Goal: every slot kind's picker, places and groups created from the slot, typed values drawn on the
map as typed. Produces the point, area, square and group marks.
- From M0-D2: a sound slot lists the sound bank's English names as they are, each with a play
  button; no translated names are written.
- Read: RULES.md section 4.
- Verify: unit tests of the hexes a range covers and of a square's nodes; preview.
- From M6-01a: a new place, group, tribute or signal takes its id from `nextId(prefix, ids)`
  (`model/ids.ts`, exported by `@open-northland/editor/model`); a tribute's slot 0..39 and a signal's
  lowest free slot are not assigned anywhere yet. „14 reguł” counts the rules of `usesOf(place)`;
  computer-plan uses come as `where: 'computer'`. Deleting a place, group, tribute or signal is
  `deleteFromScript`, which empties lines and computer fields and takes units and created creatures
  out of a deleted group; its dialog lists `usesOf`.
- From M6-01b: a slot of a shortcut row edits the row's first line through `setLine`, which writes
  the second (the seats the other way round, or the same names). „Zamień punkt, obszar albo grupę”
  over a bulk selection is `replaceInRules`, which takes only a place or a group of the kind it
  replaces.
- From M6-06a: the siege form's points (the keep, the porters' flag, each target's march point and
  sea landings) are typed `x`, `y` fields (`addons/fields.ts` `pointControl`) bounded by the map's
  lattice; „Wskaż na mapie” for them, and drawing them on the map while the form is open, come with
  the map picks. The `mm:ss` field that also takes seconds is `shell/clock.ts`, which the time picker
  reuses.
- From M6-03b: a slot is a `.editor-slot` button of the opened rule (`stages/rules/opened/line-view.ts`)
  keyed `data-focus` `<list>:<index>:slot:<field>` (`lineKey`), an optional part left out a chip keyed
  `<list>:<index>:chip:<field>`; both carry `aria-disabled` and the tip `opened.slotNotBuilt` until
  this package opens their popovers, and the standing line `opened.slotsNotBuilt` under the remarks
  (`opened/remarks.ts`) goes with them. „Uzupełnij” and the picker's „Zmień interwał” land on them. A
  tribe beside a seat is stored null while the seat is unfilled (`blankFields`): when the author picks
  the seat, write the seat's tribe, or the part shows as an empty slot named „plemię”. „Używa:” names
  the places and groups as text; make them links once „Miejsca” and „Grupy” exist.
- From M6-06b: a hero's point is the same `pointField` (`heroes.<n>.point`) and needs „Wskaż na
  mapie” too.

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

#### M6-06a Dodatki: the siege form (medium)
Goal: the „Oblężenie” form of UI.md "Dodatki" (fields in RULES.md section 7) with its timeline.
- Verify: the M1-09 fixture's siege module round-trips; a siege map plays its first wave after
  editing, in a preview.

#### M6-06b Dodatki: the other forms and sub-map list (medium)
Goal: the five other add-on forms and the „Mapy podrzędne” list.
- Verify: the M1-09 fixture's modules round-trip; preview.
- From M6-06a: the tab is `stages/rules/addons/tab.ts`: six rows with their state, the five forms
  this package builds stand in its `elsewhere` card. The siege's model (`rules/modules/`) is the
  pattern: an edit of the module returns a `SiegeEdit` with `refused` and a step under
  `rules.addons.<module>.steps`; a form keeps what an add-on held for the session when it is switched
  off. The controls of `addons/fields.ts` show a `Siege`: give them the module's value as a type
  parameter when the second form reads another module. A hero's name and a gear step's notice are
  texts of the map: `writeRecord` and `newTextId` (`texts/records.ts`) with
  `commitScriptAndTextsEdit`, as `setSiegeNotice` writes. „Tryb tej mapy” lives in the meta
  document: a meta edit commits as `commitEndingEdit` does. The module bounds come from
  `MAP_SIEGE_BOUNDS` in `map-modules/schema.ts`; add the other modules' beside it.
- From M7-01: the texts an add-on names (`moduleTexts`, exported by the map format) are rows
  „Dodatki: …” of „Teksty reguł” that lead nowhere yet (`rowLeads`).
- From M6-04: `pointControl` (`addons/fields.ts`) takes `pick`, a crosshair button that arms the map
  for the point (`SiegeFormContext.pick(label)`, `FormMap` in `siege-form.ts`); the tab draws the
  shown form's points while Dodatki is open (`createSiegeForm(…).points()`, `AddonsTabDeps.map.show`).
  A form with points of its own lists them the same way. `ContentChoices` (`addons/choices.ts`) now
  also holds the species, jobs, ages, vehicles, goods, house records, landscapes and sounds the slots
  offer; it serves the whole Reguły stage, so moving it beside `stage.ts` would fit once both
  packages landed.

#### M6-07 Tribute and signal forms (small)
Goal: the „Trybuty i sygnały” tab and the tribute and signal forms of RULES.md section 4.
- Verify: a unit test that „Dodaj regułę otwierającą” writes one rule with `CreateTribute` and one
  `AddTributeGoods` per good; preview.
- From M6-04: a tribute or signal slot's „Nowy trybut” / „Nowy sygnał” names it in a dialog and makes
  it with `addTribute` (lowest free slot of 40, `refused: 'noFreeSlot'`) or `addSignal` (lowest slot
  0..99 no signal takes), set in the slot in the same step (`slots/makers.ts`). RULES.md has „nowy
  trybut” also open its form, which this package leaves to the form's package.

## M7 Texts and files

#### M7-D Texts and files sign-off (small, design, owner review)
Goal: the owner signs off the designed Texts and files stage (UI.md section 7, mockup README
decision 9) while engine packages run; anything the review changes lands in UI.md and the mockup here.
- Verify: owner review in the mockup; `npm run check:docs`.

#### M6-08 „Miejsca” and „Grupy” tabs (medium)

The rules stage shows the tabs „Miejsca” and „Grupy” with their counts, and no package builds them.
Read: UI.md, the rules stage („Miejsca”, „Grupy”, the left column and what is selected on the right).

- „Miejsca”: the lists of points, areas and squares with position and range or half side, „Dodaj
  punkt”, „Dodaj obszar”, „Dodaj kwadrat” through the map pick of M6-04, rename, change position and
  size (typed, or picked on the map again), delete with the dialog that names the lines using the
  place. The selected place is drawn on the map by the marks layer and the view moves to it.
- „Grupy”: the list by kind with member counts, „Dodaj”, rename, members picked on the map, delete
  with the same dialog. The selected group's members are drawn on the map.
- Each form lists the rules that use the thing, as the tribute form does, and the opened rule's
  „Używa:” line and the sentence chips become links to these forms.
- One owner per concept: the tab frame, lists, capped use lists, delete dialog and free names of
  „Trybuty i sygnały” (`stages/rules/signals/`, `stages/rules/listing.ts`) move to a place both use.

Verify: every edit is one undo step and undo opens what changed; a place or group that lines use
deletes only through the dialog and leaves those slots empty; lists of tens of thousands of places
draw a window; a script from another player with ids at their bounds opens every form.

#### M6-09 Goal text, „Przesuń czasy” and sound preview in the rules stage (small)

Three designed pieces of the rules stage that no package built. Read: UI.md, the opened rule
(„Cele misji”), the list's bulk actions, the sound slot.

- The opened rule's mission objective text is written in place, in the map's languages shown, as
  one step with the rule (`commitScriptAndTextsEdit`); the tip `opened.goalTextLater` goes and
  „Napisz w Tekstach” leads to the text's row.
- The bulk action „Przesuń czasy” runs `shiftTimes` through its dialog as one undo step; the
  disabled entry `bulk.notBuilt` goes.
- The sound slot's list plays an entry, and the music select on the „Mapa” tab of the texts stage
  plays a piece, both through one preview player for game sounds; `texts.map.musicListenLater`
  goes. UI.md says what the music select lists.

Verify: a new rule gets an objective text without leaving the rule and the texts table shows it;
shifted times undo in one step; a sound stops when the popover closes or the stage is left.

#### M7-01 Texts and translations (medium)
Goal: one required language, optional languages with their missing lists, inline edits shared with
the rules and the player rows.
- Verify: unit tests of the missing count (a skipped rule's text does not count; a player name does);
  preview.
- From the design gaps: the missing count also takes sub-map titles and the name and detail of
  „Tryb tej mapy”; a converted seat's short name is a row of „Nieużywane” (UI.md section 7).
- From M6-06a: the siege's notices are texts of the map (`setSiegeNotice`); „Teksty reguł” lists them
  too, with a kind of text of their own in „Gdzie”, and an emptied notice leaves its text to
  „Nieużywane”.
- From M6-03b: „Cele misji” of the opened rule shows the objective's text read-only
  (`stages/rules/opened/about.ts`, tip `opened.goalTextLater`); the inline edit with its language tag
  (UI.md „PL”) writes `goalText` and the strings document in one step.

#### M7-02 Briefing pages (medium)
Goal: pages made in the editor with one layout and translated texts, previewed through the game's
mission book; converted pages kept as they are; page labels unique.
- Verify: a unit test that a new page gets a unique label and that a rename keeps every rule's
  reference; preview in the editor and in a match.
- From M7-01: the texts model is `packages/editor/src/texts/`. A page's title and body are records of
  its scope's strings, named as `{ kind: 'page' }` uses, so they already count among the missing
  texts and show under „Tylko brakujące”; `setText` writes them with the step „tekst odprawy” in the
  required language. A new page's texts take `newTextId` and `writeRecord` (`texts/records.ts`).
  `removeLanguage` already takes a page's recording in the language (a voice block left without one
  goes) and a converted page's blocks and clips in it, keeping a converted page's last language; its
  dialog counts both. The tab
  is `panels.pages` in `stages/texts/stage.ts`, a not-built card under a count of every scope's
  pages; page rows of „Tylko brakujące” lead nowhere yet (`rowLeads`).
- From M7-03: the picture slot is `stages/texts/files/slot.ts` (pictures only; a recording slot
  adds „Odtwórz” from `files/media.ts`). An upload goes through `FileSession.upload(files, place)`
  (`files/session.ts`) with `AssetPlace` of `editor/assets/edit.ts`, today `'list' | 'mapPicture'`:
  a page's picture or voice is a new place of `addAsset`, which puts the file and its use in one
  step. `assetUses` already lists page uses, and removing or replacing a file already rewrites
  layout picture and voice blocks and converted pages; a „Gdzie używany” link opens „Odprawy” without
  selecting the page (`files/panel.ts` `open`).

#### M7-03 Uploads and assets (medium)
Goal: PNG pictures and voices converted to Ogg Opus on upload, stored as hashed assets, with the caps
from S7.
- Read: FORMAT.md "Assets", "Recording conversion", "Picture conversion"; UI.md 7 „Pliki”.
- Scope: conversion runs in a worker. The encoder module and its wasm (392 KiB, 146 KiB brotli) load
  lazily on the first voice upload. A WAV is decoded by `decodeWav` in the worker; any other recording
  by `decodeAudioData` on the page (under 70 ms for 60 s, no long task), whose samples move to the
  worker. Every recording is re-encoded, an uploaded Ogg Opus included, and mixed to mono. Pictures go
  through `createImageBitmap` and an `OffscreenCanvas` to PNG, scaled to 1024 px on the longer side and
  stepped down by a quarter while the PNG exceeds 2 MiB. Accepted and refused inputs as FORMAT.md
  lists them; a refused file names its reason. Never encode on the main thread: there a 60 s
  recording is one 0.9 s task.
- Verify: unit tests that equal bytes give one asset, that a file over its cap is refused with its
  reason, that an undecodable file is refused with its reason, and that a picture over 2 MiB at
  1024 px steps down until it fits; preview playing a voice in a match.
- From M0-S7: its worker that takes WAV bytes or decoded samples and returns the Ogg Opus file with
  per-step times; its picture conversion that measures PNG sizes per longest side.
- From the design gaps: „Pliki” shows the count against the 512-asset cap and refuses the 513th
  upload with its reason (UI.md section 7).
- From M7-01: „Obraz mapy” on the „Mapa” tab is a note (`texts.map.pictureNotBuilt`) in
  `stages/texts/map-tab.ts`, and the card „Tak zobaczy ją gracz” shows neither the picture nor the
  minimap; the tab „Pliki” is `panels.files` in `stages/texts/stage.ts`, a not-built card under the
  count of `meta.assets`. An edit that changes which assets a page names reports the model parts
  `['texts', 'assets']`, as `removeLanguage` does.
- From M7-02: the open page of „Odprawy” (`stages/texts/pages/editor.ts`) shows its picture and its
  recording per shown language read-only, each with a note (`texts.pages.pictureLater`, `voiceNote`);
  the file slots take their place. The edits that set them belong in `packages/editor/src/texts/pages.ts`
  beside `addPage`, writing the one layout through `layoutOf` (title, picture when set, body, voice
  when set) as the steps „obraz odprawy” and „nagranie lektora” with `BRIEFING_PARTS`. The preview
  (`stages/texts/pages/book.ts`) is the game's mission book: it takes no picture URL and its narration
  player is silent (notes `pictureNotShown`, `voiceShown`); give it the map's asset URLs and a player.
  In a match an editor page's picture and recordings already resolve by asset id
  (`lowerPage`, `editorPageClips` in `data/map-format/lower/page.ts`; `mapBriefingPictures`,
  `mapBriefingVoices`), so a voice uploaded here plays in a match.

#### M7-05 Picture and recording slots on a briefing page (small)

The briefing page editor shows its picture and its recordings read-only. This package lets the
author set them from the page.

- Model: `setPagePicture` and `setPageVoice` in `packages/editor/src/texts/pages.ts`, written through
  `layoutOf` with `BRIEFING_PARTS`, as the undo steps „obraz odprawy” and „nagranie lektora” in every
  language. An upload from a page slot is one `DocumentEdit`: the meta swap of `addAsset` and the
  briefing swap together.
- Slot: `stages/texts/files/slot.ts` gains the recording kind, with the list of the map's recordings
  and „Odtwórz” from `files/media.ts`. The page editor (`pages/editor.ts`) uses it in place of the
  notes `pictureLater` and `voiceNote`; the files panel hands it its upload session.
- Preview: `pages/book.ts` receives the files' addresses and a player, so the book draws the picture
  and plays the recording; the note `pictureNotShown` goes and `voiceShown` names the language the
  narrator reads in (UI.md „lektor czyta ten tekst”).
- A refusal from a page slot stands beside the slot, as on the map picture slot.

Verify: a picture and a recording set from a page show in the preview and, by the match probe of
M7-02, in the game's book; each is one undo step; removing the file in „Pliki” empties the slot.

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

#### M8-01 Problem model (medium)
Goal: problems with severity (blocks play, worth checking, to do, intended), owning stage, place,
stable keys for intended marks, re-checked by changed area.
- Read: UI.md section 8; FORMAT.md "Validation", `intended`, U10.
- Scope: `packages/editor/src/check/` with `ids.ts`, the table of check ids (`<stage>.<camelCase>`). A
  check declares the model parts it reads (`terrain`, `objects`, `units`, `seats`, `rules`, `texts`,
  `assets`); a change marks those parts dirty and only their checks rerun. The to-do steps replace the
  Playable stage's rows while the map has no seat.
- Verify: unit tests: a stale intended mark is dropped on save; a map with no seat shows the to-do
  steps and no Playable row; a change to texts reruns no terrain check (by its answer: a terrain finding
  planted by hand stays until a terrain change).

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

#### M8-03 Check stage and jump-to (medium)
Goal: the always-visible list, stepping with F8, counts on the tabs, a click opens the owning stage.
- Verify: a unit test that the tab counts equal the list's rows per stage; preview.
- Follow-up from M6-03a: the Rules stage lives in `entries/editor/stages/rules/` as this plan places
  stages, the Check stage in `entries/editor/check/`; the folder convention is settled separately.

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

#### M8-05 Zip export and import (medium)
Goal: one zip with documents, sub-maps and assets; import asks to replace or keep both when the id
exists. `fflate` is already a `map-import` dependency; only unpacking exists today
(`unpackZip`, `packages/map-import/src/archives/zip.ts:126`).
- Verify: a round-trip test (export, import, byte-equal documents and assets); preview on web and
  desktop.
- From M7-03: the asset bytes are `model.assetFiles.get(id)` for each `meta.assets` entry.

## M9 Library, first screen, Zagraj

#### M9-D Library, first screen and Zagraj sign-off (small, design, owner review)
Goal: the owner signs off the first screen, „Nowa mapa”, „Moje mapy” and the „Zagraj” flow of UI.md
"Shell" while engine packages run. UI.md also holds the New Game row of a draft (M8-02), the save
failure state, the place where the author changes the map's kind later (SPEC "Map kind") and the
flow of loading an original-format map;
[research/sign-off-stages.md](research/sign-off-stages.md) records each of those decisions.
- Verify: owner review in the mockup; `npm run check:docs`.

#### M9-01 Moje mapy and autosave (medium)
Goal: the library with rename, delete, sort and search, autosave at S6's cadence, save states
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

#### M10-04 Performance pass (medium)
Goal: every row of "Measuring" measured with `bench:editor` on 650 x 650 and 1000 x 1000, and fixed
where it misses its target.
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
