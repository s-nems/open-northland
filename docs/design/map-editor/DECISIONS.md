# Map editor: decision records

Why the editor is shaped as [SPEC.md](SPEC.md) states, for the choices someone will be tempted to
reopen. Each record cites the measurement or finding in `research/` instead of repeating it in full.
Reopening a decision means bringing new evidence of the same kind.

## Product

### A mode of the game, not a separate application

- **Decision.** The editor is a mode of the game application, behind a main menu button, in the same
  web build and desktop application.
- **Alternatives.** A separate application or a separate site on its own subdomain.
- **Why.** The editor needs the game's renderer, content loading, presentation pack, camera, UI parts
  and map store, all of which live in `packages/app`; the pack is found by `import.meta.glob`
  relative to app and cannot be resolved from elsewhere. A saved map must be in the game's list at
  once, which only a shared store gives, and "Zagraj" must start the real game.
- **Cost.** The editor follows the app's routing, lazy-loading and catalogue rules.
- **Evidence.** `research/engine-reuse.md` sections 1, 4 and 5.

### Headless `packages/editor` and a thin app route

- **Decision.** Map model, undo, derived lanes, validation, save and export live in a headless
  package; the interface, renderer, camera and store writes live in `packages/app/src/entries/editor/`.
  The app imports the editor, never the reverse.
- **Alternatives.** Everything inside the app; the interface inside the package too.
- **Why.** World assembly in app is about 11,000 lines entangled with i18n, view parameters and
  diagnostics, so a package that imports it while app imports the package is a cycle. Only listed app
  hosts may construct a `Simulation`. A headless package tests in Node.
- **Cost.** The package declares narrow types for the IR rows it reads; world assembly stays in app
  until a second caller proves a move.
- **Evidence.** `research/engine-reuse.md` sections 1 and 7, "Proposed package layout".

### "Zagraj" is a shortcut, not a test mode

- **Decision.** "Zagraj" saves the map and opens the ordinary match start; the pause menu leads back.
- **Alternatives.** No play button; a test mode with time controls and cheats.
- **Why.** Without a play path every rule test costs a menu round trip and authors stop testing. A
  test mode is a second runtime to keep equal to the game, and the editor cannot predict when a rule
  fires anyway: random timers and `CheckMission` draw from the simulation's random stream.
- **Cost.** A rule at minute 10 takes ten minutes of play to see.
- **Evidence.** `research/ux-review.md` section 4 (rated high) and question 2; RULES.md section 3.

### Export always works, as a draft when needed

- **Decision.** Export never refuses. A map the game would refuse is a draft that the editor opens and
  the game lists greyed out with the reason.
- **Alternatives.** Block export on errors; a draft only the editor opens.
- **Why.** A blocked export stops a co-author, a second machine and bug reports; authors delete a
  player to get the file out. Listing the draft in the game tells its receiver why it does not play.
- **Cost.** The game must carry refusal reasons into its map list instead of dropping a bad map.
- **Evidence.** `research/ux-review.md` section 4 ("Export blocked", high) and question 3.

### Map kind sets defaults and blocks nothing

- **Decision.** "Potyczka" or "Scenariusz" is asked once; it sets the ending, the lobby goal table and
  the menu listing, and can be changed later.
- **Alternatives.** No kind at all; two editors' worth of stages.
- **Why.** The kind decides sensible defaults in three stages; nothing about a skirmish forbids rules.
- **Cost.** The game never reads the kind; what it reads (lobby table, listing types) can drift from
  it, so the editor writes those as defaults only.
- **Evidence.** `research/ux-review.md` question 1; MAP-FORMAT.md "Meta document".

### All work on one branch, merged once

- **Decision.** Every package of the editor lands on `feat/map-editor`, which reaches `main` once by
  fast-forward on the owner's explicit word. Nothing is pushed.
- **Alternatives.** Merge each milestone to `main` behind a flag.
- **Why.** The format becomes a contract at the first release that carries the editor, so the format
  and the editor that writes it must arrive together, and the owner judges the editor as a whole. A
  menu button or a half-switched format on `main` would reach players in the next release.
- **Cost.** A daily rebase against a busy `main` and version numbers that collide on each rebase.
- **Evidence.** PLAN.md "Staying mergeable with main": about 2,000 commits on `main` in 30 days,
  19 `IR_VERSION` bumps; risk 3.

## Map format

### One format, no editor project format

- **Decision.** The documents the game loads are the documents the editor saves.
- **Alternatives.** An editor project format exported to game documents.
- **Why.** Two formats need a converter both ways and drift; the library is shared with the game, and
  a map saved in the editor must play at once.
- **Cost.** Editor-only data (labels, materials, hand picks, intended marks) sits in game documents;
  the fingerprint leaves it out so a cosmetic edit keeps saves and rooms valid.
- **Evidence.** MAP-FORMAT.md "Fingerprints and saves", "Choices made in this document".

### Five JSON documents with packed base64 lanes

- **Decision.** A map stays five JSON documents. Grid lanes and placement columns are base64 of
  little-endian packed bytes tagged with their width; dictionaries and short lists are plain JSON.
- **Alternatives.** Number arrays as today; run-length pairs; gzip at rest; a binary side file.
- **Why.** At 1000 x 1000 in Chromium: number arrays store 88.4 MB and load in 1657 ms through the
  schema or 220 ms with a plain loop, and exceed the 64 MiB document cap; run-length stores 81.5 MB
  and loads in 970 ms, because ground and height barely repeat; gzip at rest stores 9.6 MB but saves
  in 2046 ms. Base64 stores 45.9 MB, loads in 48 ms, saves in 17 ms and peaks at 98 MB in Node
  against 247 MB for numbers. The planned lane set with gap-coded nodes is 35.7 MB, 6.1 MB gzipped.
  A binary side file was not measured: it would add a sixth kind of file to every store, room
  envelope, zip and fingerprint, with a check that it belongs to its document, for a gain over base64
  of a quarter of the lane bytes, which the cap does not need.
- **Cost.** Lanes cannot be read or hand-edited in a text editor; outside tools need a two-line
  decode; the format states byte order and widths.
- **Evidence.** `research/lane-encoding.md` "Results" and "Non-performance costs".

### No compression in the format

- **Decision.** The documents are stored uncompressed.
- **Alternatives.** gzip inside the format or at rest.
- **Why.** The web server, the room transfer and the export zip compress already. Every encoding
  gzips to 8.9 to 11.2 MB at 1000 x 1000, a third of the 32 MiB room limit; the binding limit is the
  64 MiB uncompressed cap, which base64 meets. gzip at rest adds 1.6 to 2 s to a 1000 x 1000 save.
- **Cost.** A map takes its full size in the library.
- **Evidence.** `research/lane-encoding.md` "What the numbers say about the framing".

### Autosave writes the real documents

- **Decision.** Autosave writes the map's documents into the store the game reads. No second stored
  form; kept versions, if any, are whole copies and not required for the first merge.
- **Alternatives.** The typed model stored by structured clone; a separate draft store.
- **Why.** One stored form cannot drift from what the game plays. At 1000 x 1000 base64 serializes in
  14 ms on the main thread and the IndexedDB put takes 76 ms; structured clone takes 49 ms in all, at
  the price of a second format.
- **Cost.** A half-made map appears in the game at once (greyed when refused); without kept versions
  one bad session overwrites the only copy. The desktop store writes a generation folder per commit,
  measured by PLAN.md M0-S6.
- **Evidence.** `research/lane-encoding.md` "Autosave in Chromium"; `research/ux-review.md` section 4.

### The format version is its own number

- **Decision.** `MAP_FORMAT_VERSION` is one integer in every document, independent of `IR_VERSION`
  and of the game release. Migration and "needs a newer game" key on it.
- **Alternatives.** Key on the release string; let map schemas follow `IR_VERSION`.
- **Why.** Installed maps go stale on every `IR_VERSION` bump and are rebuilt from their source; an
  editor map has no source. Many releases leave the format alone, and release strings are labels for
  people.
- **Cost.** One more version to bump and to name in the content build stamp and the catalogue's
  conversion key.
- **Evidence.** `research/engine-reuse.md` sections 4 and 7 (`sources.ts:61`); PLAN.md: 19
  `IR_VERSION` bumps in 30 days.

### Maps migrate release to release; save games do not

- **Decision.** From the first release with the editor, each release that changes the format adds one
  step from the previous released version, and a reader migrates every version since. A save of
  another release is refused with a clear message.
- **Alternatives.** Replace maps like every other persisted format; a floor of N releases; migrate
  saves too.
- **Why.** An author's map is work that outlives a release; a save is a moment of play that a new
  release may simulate differently. Converted originals are converted again instead.
- **Cost.** An exception to the root "Persisted state" rule, and one step and one fixture per
  format-changing release, kept forever.
- **Evidence.** MAP-FORMAT.md "Migration" with the contract wording.

### Meta is strict except a frozen subset

- **Decision.** An unknown meta field refuses the map, except that header, id, last-saved release and
  title keep their shape in every version. Meta stores the main language.
- **Alternatives.** A lenient meta; derive the main language from the texts.
- **Why.** Strictness keeps one owner per field; the frozen subset lets an older game say which
  release a newer map needs. Missing translations need a reference language.
- **Cost.** Those four fields can never change shape.
- **Evidence.** MAP-FORMAT.md "Meta document", "Validation" step 3.

### Refuse unknown content in editor maps

- **Decision.** A map made in the editor that names content the player's data pack lacks is refused
  with the list of names. A converted original keeps today's behaviour: an unknown line stays raw
  with a warning and a placement the game skips stays skipped.
- **Alternatives.** Load without the missing things; substitute them.
- **Why.** A silently missing building changes what rules do and what the author built. Renames
  travel as migration steps. Converted originals are converted again at each content build, so their
  names always resolve or become raw lines, as today.
- **Cost.** A map made against a newer pack does not play on an older one.
- **Evidence.** MAP-FORMAT.md "World build" (last paragraph), "Import of original maps" (98 raw lines).

### Editing a shipped map saves a copy

- **Decision.** A map shipped with the game or installed from the catalogue is never changed; editing
  saves a copy under a new identity.
- **Alternatives.** Edit in place; store an overlay of changes.
- **Why.** Shipped maps are converted again at each content build, a shipped id wins over an installed
  one, and campaigns, saves and modes name shipped maps by their slug.
- **Cost.** A fix to a shipped map made in the editor reaches players only as a separate map.
- **Evidence.** `research/engine-reuse.md` section 4 (`mergeMapSources`); MAP-FORMAT.md "Identifiers".

### Continents are computed at load

- **Decision.** The continent lane is not stored; the game computes it from the terrain at load.
- **Alternatives.** Keep the original's lane and relabel it after an edit (a PLAN.md cut option).
- **Why.** One rule for game and editor, no stale lane. The computed partition equals the original's
  up to renumbering on 151 of the 179 content maps and covers at least 98.97% of nodes on the rest;
  the original ids match on 91, and no reader needs them. Neither continent goal of the corpus
  answers differently.
- **Cost.** A fish swarm takes the continent at its node. On 18 maps 408 swarms, which store a
  continent number no water around them has, become fishable; the original most likely keeps them
  unreachable, so this is a deliberate difference from it. The simulation's map fingerprint changes on
  the 88 maps whose ids differ.
- **Evidence.** `research/derived-lanes.md`; MAP-FORMAT.md U3; PLAN.md M0-S5.

### Derived lanes are recomputed by a stated rule

- **Decision.** Brightness and roughness are computed by a rule, with sparse exceptions stored where a
  map differs; ground and transitions are baked by the editor around each change. Lanes nobody reads
  are dropped.
- **Alternatives.** Bake every lane; compute ground and transitions too.
- **Why.** The byte-level check over 130 owned `map.dat` files: brightness exact on 129 maps and
  99.85% on the last; roughness exact on 105 and at least 99.66% on the rest; road presence exact on
  all. Exceptions keep imports lossless and make shade picks one mechanism.
- **Cost.** A computed-lane rule is part of the format: changing it bumps the version, and its step
  writes the exceptions that keep old values. The brightness coefficients are still owed.
- **Evidence.** `research/derived-lanes.md`; MAP-FORMAT.md "Stored and computed lanes", U1, U2.

### The transition rule is the largest known risk

- **Decision.** Ground and transitions stay stored. The editor recomputes them only around a stroke,
  from the per-vertex material lane it infers on import, and hand-picked cells can be protected.
- **Alternatives.** Compute transitions at load for every map; leave transitions to hand picking.
- **Why.** The rule gives back 98.62% of the land triangles that carry an overlay over the 179 maps
  (median map 99.07%, 91.84% at the 10th percentile), and the vertex lane gives back 99.68% of
  triangles. That is good enough to paint with and not good enough to replace what maps store: maps
  hold overlays on void, doubled layers and a record choice no rule reproduces, and 49 of them tile
  their ground in patches of changing phase where the pattern rule has one. The rules are
  observations on the corpus, not the original's algorithm.
- **Cost.** A stroke rewrites only what it changed (a pattern where the triangle's material changed,
  a transition where the rule's answer before and after differs), so the editor keeps the map before
  the stroke long enough to compare. Spike M0-S1 found no seam between recomputed and imported
  ground.
- **Evidence.** `research/derived-lanes.md` "Ground materials and transitions"; PLAN.md "Risks and
  spikes" item 1.

### Stable ids and typed rules lower to today's program

- **Decision.** Rules, places, groups, units, texts and pages have stable ids; goals and results are
  typed fields with content names. The world build lowers them to the numeric program the simulation
  runs today.
- **Alternatives.** Keep positional rules and raw tokens; teach the world build and simulation the new
  form.
- **Why.** Deleting or moving a rule never shifts another's references, and content names survive
  data pack renumbering. Lowering leaves the simulation, victory, lobby and seat code unchanged, and
  the corpus can prove the round trip.
- **Cost.** A lowering layer and a corpus proof over 7,234 rules and 44,418 lines.
- **Evidence.** MAP-FORMAT.md "World build", "Import of original maps" ("Proof"); PLAN.md M0-S4, risk 5.

### Painted roads are kept and seed the simulation

- **Decision.** The importer keeps the painted roads of original maps in the format, the editor paints
  them, and the world build seeds them into the simulation's road network, in a work package of its
  own.
- **Alternatives.** Keep dropping them; keep them as appearance only.
- **Why.** Roughness depends on roads, an import should not lose authored data, and an author who
  paints a road expects it to be one in the match. In the original a painted road is the same road
  flag that building a road in a match sets (read from its code, not confirmed in the running game).
  45 of the 179 maps carry roads, 8,688 nodes, and none is drawn or known to the simulation today.
- **Cost.** On those 45 maps the roads are drawn, fields are no longer sown on 4,058 road nodes of
  plantable ground, trees do not regrow within 2 rings of a road, routes and computer players take the
  roads into account, and the state hash changes. Walking pace does not change: `lmpr` already holds
  1 on every walkable road node. After 8 minutes of play the counts of settlers, buildings and goods
  differ by about as much as another seed makes them differ. No committed golden moves, and the
  simulation's map fingerprint does not include roads.
- **Evidence.** `research/derived-lanes.md` "Roads"; MAP-FORMAT.md U6; PLAN.md M1-10 and
  "Options to cut scope".

### Sub-maps live inside the map, single-player only

- **Decision.** A map holds its sub-maps, each with its own terrain, script, strings and briefing and
  the map's meta and files. Sub-maps play in single-player only.
- **Alternatives.** Separate maps linked by a campaign pair (a PLAN.md cut option).
- **Why.** Export, copy and the library move one thing. All 72 sub-map targets in the corpus join
  their parent. A network world refuses sub-mission transitions today.
- **Cost.** A converted sub-map leaves the menu and the campaigns index.
- **Evidence.** MAP-FORMAT.md "Import of original maps"; `assertMultiplayerMap` in
  `packages/app/src/game/map/multiplayer.ts`.

### Files travel with the map when they fit

- **Decision.** A room sends a joining player the map's pictures and recordings when the whole
  package fits the transfer limit; otherwise the documents alone. The editor shows the budget.
- **Alternatives.** Words only in rooms; send part of the files.
- **Why.** A scenario's briefing is part of the map. One rule is easy to explain; with voices
  converted to Opus at 32 kbit/s every corpus map fits the 24 MiB cap, the largest at 18.98 MiB of
  files.
- **Cost.** A joiner of a large map reads the briefing without pictures and voice.
- **Evidence.** `research/engine-reuse.md` section 4 (32 MiB relay limit, documents only today);
  MAP-FORMAT.md "Assets", U7; `research/briefing-assets.md` (the largest map holds 104 MiB of WAV with
  its sub-maps; an envelope with 16 MiB of files measured 18.19 MiB of gzip, so one with 24 MiB is
  about 26.4 MiB, computed).

## Rules

### Sentences and recipes, not a node graph

- **Decision.** Rules are a list of sentences with typed fields; recipes write common sets as
  ordinary rules.
- **Alternatives.** A node graph; raw script text with help.
- **Why.** Trigger-action lists are learnable by novices, and typed slots prevent malformed rules as
  block shapes do. A corpus map has a median of 26 rules and 86% of rules have one condition.
  Recipes match real shapes: 134 rules are exactly the opening briefing, 146 the attack wave.
- **Cost.** 166 sentence templates in seven languages; activation chains have no picture yet.
- **Evidence.** `research/ux-editors.md` section 4 and recommendation 32; RULES.md sections 5 and 8;
  PLAN.md risk 10.

### "Raz / Powtarzaj" with a single interval

- **Decision.** A rule fires once by default; "Powtarzaj" re-arms it. A repeating rule has one
  interval, its time condition; the "nie częściej niż co" pause exists only without one.
- **Alternatives.** "Once / every time" wording; a required pause on every repeating rule; storing the
  hidden re-arm line.
- **Why.** The engine checks levels every 3 s, not events, so "every time" promises the wrong thing.
  A required pause beside a time condition put two times in one rule. A flag lowered at world build
  has nothing to keep in sync; 527 corpus rules end with their own re-arm, 90 re-arm elsewhere.
- **Cost.** The pause is told from the interval by its position: a last `TimeGone` that is not the only
  condition is the pause (MAP-FORMAT.md "Interval and pause").
- **Evidence.** RULES.md section 3; `research/ux-editors.md` section 4; `research/ux-review-2.md`
  "Must change" item 1; MAP-FORMAT.md "Rules".

### Named points, areas and groups

- **Decision.** Every location a rule names is a named point, area or (for weather) square; every set
  of units a named group of one of four kinds. Numbers stay hidden.
- **Alternatives.** Coordinates and group numbers typed per line.
- **Why.** Moving a place updates every rule and "used by" becomes possible; no mainstream RTS
  editor offers it. Corpus maps hold at most 341 points and 129 areas, which import deduplicates by
  coordinates. The group number stays stored because the game assigns numbers at run time.
- **Cost.** Import may merge two places an author meant apart; imported groups start as "Grupa 200".
- **Evidence.** `research/ux-editors.md` recommendation 27 and question 9; `research/ux-review-2.md`
  section 1; MAP-FORMAT.md "Places, groups, units".

### How the match ends, and what the game does by itself

- **Decision.** "Jak kończy się gra" is always visible. On a multiplayer skirmish the game's own
  "Ostatni na mapie" and goal table end the match and the editor writes nothing; on a scenario the
  editor writes the rules the choice needs. No way to win is a warning.
- **Alternatives.** One editor-written elimination for every map; no setting.
- **Why.** The game already adds "Ostatni na mapie" on multiplayer maps, and a second, slightly
  different elimination would confuse authors and players. An error would block sandbox maps the
  game loads.
- **Cost.** The choices differ by kind; a time limit has no winner on a skirmish.
- **Evidence.** RULES.md "How the match ends"; `packages/sim/src/systems/match/goals.ts`;
  `research/ux-review.md` section 4.

### A skipped rule is stored and lowered to an empty rule

- **Decision.** "Pomiń w grze" is a flag on the rule; the world build lowers the rule to an empty one.
- **Alternatives.** Editor metadata that export drops; removing the rule and renumbering.
- **Why.** Export is the documents, so there is no separate metadata to drop. An empty rule keeps
  every index and every line that names it.
- **Cost.** A field the game reads only to ignore it.
- **Evidence.** MAP-FORMAT.md "Rules" and "Choices made in this document"; RULES.md section 8.

## Interface

### Stage tabs with two layouts

- **Decision.** Six stage tabs in working order with state marks; map stages use a side panel, list
  stages a full-width workspace with the map as a pane.
- **Alternatives.** One 320 px panel for every stage; numbered wizard steps; floating palettes.
- **Why.** In a side column the rule list showed 7.4 of 198 rows at 1366 x 768 (a 379 x 368 px
  viewport, 50 px rows), and real maps reach 526 rules. Digits read as a wizard and hide which stage
  owns a problem.
- **Cost.** Two layouts to build and test at 1366 x 768 and 1920 x 1080.
- **Evidence.** `research/ux-review.md` section 5 item 1 and question 8; `research/ux-review-2.md`
  section 2; `research/ux-editors.md` recommendations 1 and 6.

### Stage switch on click and undo that shows the stage

- **Decision.** A selecting click on another stage's thing switches to that stage with a way back;
  one undo history per map shows the stage of the undone step.
- **Alternatives.** A card with a switch button; per-stage histories; undo that stays put.
- **Why.** The owner's decision; it stands over the reviews. The way back answers their finding that
  a stray click lost the open rule, and things under 12 px on screen are not targets.
- **Cost.** A stray click still moves the author; the trail must always offer the return.
- **Evidence.** `research/ux-review.md` section 4; `research/ux-editors.md` questions 6 and 7;
  `research/ux-review-2.md` "Must change" item 8; UI.md "Toasts and the trail".

### Players from 0 and script units

- **Decision.** Players are numbered from 0, seats 0 to 15; positions are lattice nodes and distances
  hexes, as map scripts write them. A seat shows its name or colour beside the number.
- **Alternatives.** Players from 1 with the script number in a tooltip; cells everywhere; seats 0 to
  19.
- **Why.** A number or coordinate read from a script or the original editor is typed without
  conversion, and a hex is the Knowledge window's unit. The simulation has 16 seats; the 22 corpus
  values 16 and 17 stay raw lines.
- **Cost.** The lobby and result screen count from 1; showing a name instead of a second number
  avoids "gracz 0 · Gracz 1". Map size stays in cells, so the status bar shows two units.
- **Evidence.** `research/ux-review.md` questions 4 and 5; RULES.md "Words"; MAP-FORMAT.md
  "Identifiers", "Choices made in this document".

### The game's names first

- **Decision.** What the game names keeps the game's word in each language, read from its catalogues
  ("Trybut", "Wehikuł"); only editor concepts get new plain words, with original terms as aliases.
- **Alternatives.** Plain words everywhere ("Opłata" for tribute, "poziom" for elevation); the
  Knowledge window's "pojazd".
- **Why.** A player meets the same word in the editor and the match; the in-game windows say
  "Wehikuł" far more often than "pojazd".
- **Cost.** Some words differ from a Knowledge article title; search carries the other word.
- **Evidence.** `research/ux-review.md` section 3 and question 6; GLOSSARY.md; RULES.md "Words".

### Terrain tools beyond ground and height

- **Decision.** The Terrain stage also tints the ground, paints roads, draws the starting weather
  areas, roughens height and fills or replaces ground in a selection. Effect objects get their own
  category in Objects. Alt + click picks whatever the current tool paints.
- **Alternatives.** Leave tint and weather to rules; leave roads and effects to imported maps.
- **Why.** The format already stores all of them, so an imported map shows what an author could not
  make. One community map of the corpus tints about 39 000 of its 40 000 cells in the terrain
  document, not in its script. A brush of 25 cells is too slow for a 1000 x 1000 map without a fill.
- **Cost.** Two work packages (PLAN.md M3-07, M3-08) and road seeding stops being optional.
- **Evidence.** MAP-FORMAT.md `tints`, `roads`, `start.weather`; `research/engine-reuse.md` on the tint
  path.

### Pictures are generated during implementation

- **Decision.** Missing raster art is generated by the part that needs it, in bounded batches the
  owner reviews, and lands as plain reviewed files in `packages/app/src/assets/ui/editor/`. The
  pictures are the project's own art, so each batch's sources and recipe are committed beside the
  design documents (PLAN.md "Pictures"). Planning only lists what is missing.
- **Alternatives.** Generate everything up front; draw substitutes by hand.
- **Why.** Art made before a part exists misses its final size and states. A committed recipe lets a
  later batch match the style of an earlier one.
- **Cost.** Review rounds during implementation; mockups carry placeholders.
- **Evidence.** SPEC.md "Graphics"; mockup/README.md list of missing pictures.

### Original-format maps open from disk, one way

- **Decision.** „Wczytaj z pliku” and „Wczytaj folder” accept a map in the original game's format and
  open its converted copy as an editor map. There is no way back to the original format.
- **Alternatives.** Only maps already installed in the game; a separate converter tool; writing the
  original format too.
- **Why.** Most authors keep their maps in progress as original-format folders and archives, so
  without this they would start from nothing. The game's importer already reads those forms and
  writes the editor's documents after M1, so the editor adds an entrance, not a converter. Writing
  the original format would bind every new field to what that format can hold.
- **Cost.** What the conversion cannot carry over has to be shown to the author; the importer's
  limits and refusals become the editor's.
- **Evidence.** `packages/map-import`; `packages/app/src/content/local-import/`.

## Rejected or deferred

| Item | Status and reason |
| --- | --- |
| Day and night setting | Deferred: the game draws no night. When it does, the setting arrives as an optional field in one migration step |
| Ramp and plateau tools | Rejected: „Ustaw wysokość” and „Wygładź” make both |
| Symmetry painting | Deferred. Mirror and half turn of a region cover fair maps for now (`research/ux-review.md` section 4) |
| Templates | Rejected for the first merge. Opening a copy of a game map, with starter maps marked, covers it |
| Random map generator | Out of scope; the external map generator is a separate tool |
| Campaigns | Out of scope: stage order, world map and films need their own design |
| Publishing to the catalogue | Deferred: the catalogue syncs only from its upstream today |
| Touch devices | Rejected: the editor needs mouse and keyboard; phones and tablets get the game's device notice |
| Live collaboration | Rejected: one author at a time |
| Licence field, tags, difficulty, version label | Deferred: they belong to publishing; each arrives as an optional meta field in one migration step |
