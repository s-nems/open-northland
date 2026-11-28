# Map editor: requirements

The single statement of what the map editor must do. Where another document of this folder disagrees
on a requirement, this file wins. [MAP-FORMAT.md](../../formats/MAP-FORMAT.md) owns the map format, [UI.md](UI.md) the exact
interface, [RULES.md](RULES.md) the rule vocabulary, [GLOSSARY.md](GLOSSARY.md) the words,
[PLAN.md](PLAN.md) the work and [DECISIONS.md](DECISIONS.md) the reasons. Unknowns live in PLAN.md's
spikes and MAP-FORMAT.md's "Unknowns", never here.

## What the editor is

A map editor built into Open Northland. An author makes a new map or changes an existing one: the
ground and its objects, the players and their starts, the rules a scenario runs, the texts and
files the player reads and hears, and a check of what the game would refuse. The saved map is at once
a map of the game, listed and played like any other.

It is for players who have never seen the original's file formats or script language, and for
veterans of the original editor. The first map must need no knowledge of either; a veteran must still
find every original term (see "Naming").

## Scope of the first merge

All editor work lives on one branch and reaches `main` once, as a whole, on the owner's explicit
word. Everything in this table is required before that merge.

| Area | Required |
| --- | --- |
| Terrain and objects | ground, height, water, ground tint, painted roads, weather areas, trees, stones, deposits, effects (fog, waterfalls), animals, fish swarms |
| Players and starts | roster, tribes, colours, alliances, starting settlers, buildings and stock, lobby settings, computer players |
| Rules (mission script) | goals, triggers, briefings, in graphical form |
| Modes and modules | everything `opennorthland.json` carries today: siege, heroes, gear schedule, death drops, demobilized start, room defaults, map modes |
| Texts and files | translations, briefing pages, the map picture, briefing pictures and voice recordings |
| Sub-maps | a map holds its sub-maps (see "Sub-maps") |
| Library and exchange | "Moje mapy" with autosave, zip export and import, opening an original-format map from disk, "Zagraj" |

Out of scope: creating campaigns (stage order, world map, films), publishing to the map catalogue from
the editor, random map generation, templates, symmetry painting, a day and night setting, export to
the original game's format, touch devices, editing by several authors at once. DECISIONS.md "Rejected or deferred" says
why.

## Product

### A mode of the game

- The editor is a mode of the game application, opened from a main menu button. It ships in the same
  web build and the same desktop application as the game; there is no separate deployment.
- Its code lives in this repository: a headless `packages/editor` (map model, undo, derived lanes,
  validation, save and export; it depends on `data`, `map-import`, `render/data` and sim types) and a
  thin route in `packages/app/src/entries/editor/` for the interface, renderer, camera and store. The
  app imports the editor, never the reverse.
- The route and its strings load lazily: a game boot does not download the editor.
- The view draws through the game's renderer, so a map looks in the editor exactly as in a match,
  weather included. The editor draws with the presentation pack of the checkout it runs in and adds no
  seam of its own; a change to the `PresentationPack` shape is named in its commit.
- The interface follows the game's UI style and reuses the game's UI parts and art.

### Storage shared with the game

- The editor keeps a library, "Moje mapy", with autosave. It is the same store the game lists the
  player's own maps from, on web and on desktop, so a saved map is in the game at once.
- An editor map is its own kind of entry in that store: kept without an original archive, and valid
  for a map format version, not for a content IR version, so a content rebuild never hides it.
- Autosave writes the map's real documents into that store. The editor keeps no second stored form of
  a map. If kept versions exist, each is a whole copy in the library; they are not required for the
  first merge.
- Editing a map shipped with the game or installed from the catalogue always saves a copy under a new
  identity; the shipped map stays as it is. Any map can be saved under a new identity.
- An author can open a map in the original game's format from disk: a map folder, or an archive in
  one of the forms the game's own "Wczytaj mapę" accepts. The editor converts it with the game's
  importer and opens the converted copy as an editor map in "Moje mapy". Work continues on that copy;
  the file on disk is never changed, and the editor never writes the original format. Whatever the
  conversion could not carry over is listed for the author at once and stays visible in the Check
  stage.

### Zagraj

"Zagraj" saves the map and opens the game's ordinary match start on it. The pause menu then offers a
way back to the editor, on the stage the author left. There is no test mode and no cheats: it is the
same game. Only what the game refuses stops "Zagraj"; the refusal lists those problems with a way to
each fix.

### Export and drafts

- One zip file moves a map, its sub-maps and its files between machines and players. A zip of a map
  comes in as a new map of the library; there is no replace dialog.
- Export always works. A map the game would refuse is a draft: the editor opens it, exports it and
  saves it; the game lists it greyed out with the reason and does not play it.

### Map kind

A new map is a skirmish ("Potyczka") or a scenario ("Scenariusz"), asked once in the "New map" dialog.
The kind sets defaults: what the editor suggests, how the match ends, whether the map gets a lobby
goal table, and which menu lists show it. A skirmish starts with the game's own end of a multiplayer
match and keeps rules in the background; a scenario starts from its own rules and an opening briefing.
MAP-FORMAT.md "Meta document" gives the exact defaults. The kind blocks nothing in the editor and can be
changed later.

### First screen and new maps

- When the author has no map open, the first screen offers two choices: start from a blank map, or
  open a map of the game as a copy.
- A blank map takes a size, up to 1000 x 1000 cells, and one ground.
- Every map the game can load opens for editing without a change in how it looks, including maps
  converted from the original's folders and archives.

### Devices and authors

- Designed for mouse and keyboard, from a small laptop screen (1366 x 768) up. A phone or tablet
  does not offer the editor.
- One author at a time; no shared live editing.

## Shell

- Tabs across the top name the stages in working order: Terrain, Objects, Players, Rules, Texts and
  files, Check. A new author works left to right; every tab is reachable at any time. A tab shows its
  stage's state (empty, started, problems with a count), not a number.
- A stage shows only its own tools, in one of two layouts: a side panel beside the map view, or a
  full-width workspace with the map as a pane the author can hide, for stages that are mostly lists
  (Rules, Texts and files). UI.md says which stage uses which.
- A status bar carries the problem count, the map size, the cursor position in script units, undo,
  redo, and what the mouse buttons do with the current tool.
- A minimap the author can enlarge.
- One undo history per map, its sub-maps included, across all stages. Undoing a change shows the stage
  it was made in and names the step.
- Clicking with the selecting pointer on something that belongs to another stage switches to that
  stage with it selected, and shows a way back. A click with a painting tool paints.

UI.md specifies the layouts, controls, keys and states.

## Stages

### Terrain

- Paint ground, raise, lower, smooth and set height, and paint water, with a brush of variable size.
  Terrain has no separate eraser: painting the starting ground does the same. Water is a ground like
  any other and its height is free, as on the game's own maps: the height tools move it, no height
  turns it into land, and newly painted water lies flat at the height of the place where the stroke
  began while water that is already there keeps its heights.
- Tint the ground per cell with a colour of the game's vertex colour table, or clear the tint, with
  the same brush. A switch keeps the tint off water.
- Paint and remove roads on land. A painted road is a road of the match (see "Map format").
- Draw the weather areas a map starts with: rain, snow or sand over a rectangle, each with a density.
- Roughen the height under the brush by seeded amounts, so flat land does not have to be sculpted by
  hand.
- On a selection: fill it with one ground, replace one ground with another, set one height. Replacing
  a ground also works on the whole map and says first how many cells change.
- Transitions between grounds, slope shading and shorelines are computed by the editor around each
  change. "Popraw pole" lets the author pick a specific transition or shade in one cell, and a view
  shows hand-picked cells. While the author keeps hand-picked cells protected (UI.md), a stroke next
  to one leaves it; otherwise a stroke that touches the cell or a neighbour recomputes it.
- The brush paints a ground material per cell vertex, which the editor infers on import; the final
  patterns and transitions are computed from it.
- Select, copy, paste, move, mirror and turn a region with its terrain, objects and units, also
  between maps. Mirrors and the half turn are exact; a quarter turn resamples and says so.
- Resize a map: grow or crop on a chosen side, with a picture of the result and the list of what a
  crop removes.
- A brush stroke redraws only what it changed and stays responsive on a 650 x 650 map; PLAN.md
  M0-S2 holds the target.

### Objects

- Place and remove trees, stones, deposits and every other landscape object the terrain document
  holds, with their levels, one object per node. Fog, waterfalls and the other effect objects have a
  category of their own.
- Scatter brushes: one stroke places a natural-looking group (a forest, a mushroom meadow, an ore
  vein). The same seed gives the same placement.
- Animals, wild or owned; fish swarms on water.
- Find things on the map; an overlay for walking and building.

### Players

- Seats are numbered 0 to 15, the simulation's limit. Each has a tribe, a colour, a name and a
  control as the lobby reads it (person, the engine's computer player, the map's own computer plan,
  room choice, closed).
- Teams, attitudes between seats in each direction, and their locks.
- Starts: headquarters, settlers, buildings with level and stock, vehicles, signposts, families; a
  start can be copied to other seats. A seat's start is its headquarters, or its first unit when it has
  none (MAP-FORMAT.md "Places, groups, units"); a seat a person may take needs at least one unit before the
  map plays. A scenario may start a player with people only. Start papers, map bans and trade agreements.
- Lobby settings per seat, the match goal table, and room defaults. Ore yield is the only room
  setting a map presets.
- Marking a seat as computer-run is enough: the engine's computer player plays it. The per-seat
  computer plan ("Plan komputera", RULES.md section 6) is an advanced tab in the same sentence form as
  rules; existing maps keep their plans.
- Deleting a seat that owns units says what goes with it.

### Rules

- The stage is "Reguły"; one item is a "reguła"; its parts are "Warunki" and "Skutki".
- Rules are a list read as sentences ("Po 10:00 gry: gracz 3 dostaje: 8 × Żołnierz w punkcie
  „Plaża”"), with fields chosen from lists. A field accepts only values of its kind. A sentence says
  exactly what the script does ("minęło 10:00, odkąd tę regułę włączono").
- Every goal and result the game runs is available, grouped, searchable by plain words and by the
  original names, the common ones first. Conditions and actions the game does not run are hidden from
  the picker; an existing line of that kind is kept with a warning.
- Each rule has a "Raz / Powtarzaj" switch, "Raz" by default. "Powtarzaj" re-arms the rule; the
  editor writes and hides that step and recognises it in existing maps.
- A repeating rule has one interval: its time condition. Only a repeating rule without a time
  condition is offered the "nie częściej niż co" pause, stored as an ordinary time condition. An
  existing repeating rule without either loads unchanged with a warning.
- "Jak kończy się gra" is a map setting, always visible: destroying the enemies, gathering goods,
  reaching a number of inhabitants or soldiers, a time limit, or the author's own rules. On a
  multiplayer skirmish destroying the enemies is the game's own "Ostatni na mapie" and the editor
  writes nothing for it; goods and inhabitants are rows of the goal table. Otherwise the editor writes
  the rules the choice needs into a folder of its own. UI.md lists which choice each kind offers. A
  map with rules and no way to win is a warning.
- Places are named points and areas: the author puts one on the map or creates it from a field, names
  it, and rules pick it from a list. Moving a place updates every rule; each place lists the rules
  that use it. A distance or position typed into a field is drawn on the map as it is typed.
- Groups are named sets of people, buildings, animals or vehicles, picked on the map or created from
  a field. The script's group numbers stay hidden; "wszyscy bez grupy", the script's group 0 (everyone
  of every player who is in no group), is its own entry with a warning.
- Signals between rules and computer plans, and tributes, are named objects; their slots stay hidden.
- Rules sit in collapsible folders ("Folder") of one level, named and counted, in run order, with a
  search over the sentence text and filters. Each rule shows what uses it.
- A rule can be left out of the game without deleting it ("Pomiń w grze"). The flag is stored on the
  rule; the world build lowers such a rule to an empty one, so no reference moves.
- Shortcuts write several steps at once ("w obie strony" for an attitude, "odblokuj" for a ban and a
  discovery). Recipes ("Gotowe reguły") create common rule sets for a new author, such as attack waves,
  an objective with a reward or a defeat when a character dies; a recipe writes ordinary rules into a
  folder of its own, and there is no way back to its form. Victory conditions come from "Jak kończy
  się gra", not from a recipe.
- The check list warns about the known traps RULES.md section 3 lists.
- A line of an existing map the game does not understand is kept and shown as raw text with a warning.
- Modules ("Dodatki") are a tab of this stage: one form per module of `opennorthland.json`.
- The simulation's script model does not change: the world build lowers rules to the program the
  game runs today (MAP-FORMAT.md "World build").

### Texts and files

- The map's main language, stored in its meta, is required for every text. Other languages are
  optional, each with a list of its missing translations.
- Texts are edited where they are used and listed in one table here.
- A briefing page made in the editor has one layout with translated texts. Pages of converted maps
  stay as they are.
- The author uploads the map picture, briefing pictures and briefing voice recordings, a recording
  per language the map has texts in. Pictures are stored as PNG; recordings are converted to Ogg Opus
  on upload. The minimap is generated.
- File caps are 2 MiB a picture, 1.5 MiB a recording and 24 MiB of files per map, confirmed by PLAN.md
  M0-S7; MAP-FORMAT.md "Assets" holds the numbers.
- The stage shows how much of the room transfer limit the map uses (see "Map format").
- Title, description, author name and music are map settings; UI.md places them.

### Check

- A list of problems is always visible: the count in the status bar and on the tabs, the full list in
  this stage. Choosing a problem opens its stage with the thing selected and moves the view to it.
- A problem either blocks play ("Blokuje grę": the game refuses the map) or is a warning ("Warto
  sprawdzić"). A new map also lists the steps still to do before its first game.
- A warning can be marked as intended ("Tak ma być"): it stays in the list dimmed and leaves the
  count. The mark is saved in the map.
- Balance, connectivity and similar findings are warnings, since an author may want an unfair map on
  purpose.

## Sub-maps

- A map holds its sub-maps. The author adds one to the map, switches between them, and a rule that
  travels to a sub-map picks it from a list. Export packs them together.
- Each sub-map has its own terrain, script, strings and briefing; it shares the map's meta and files.
- Sub-maps work in single-player only, as sub-missions do today.
- Import joins an original map and its sub-maps into one map when each link resolves to exactly one
  map of the same source; otherwise they stay separate maps linked as today.

## Naming

1. Whatever the game already names keeps that name in the editor: buildings, goods, jobs, tribes,
   mechanics and windows are called what the game's own interface calls them in each language (the
   diplomacy window's "Trybut" is "Trybut"). The editor reads these words from the game's text
   catalogues instead of carrying its own.
2. What only the editor names gets the plain word a new player understands, and the original editor's
   term stays findable through search, a tooltip or an alias.

Fixed words: elevation is "Wysokość", a ground pattern "Podłoże", a rule container "Folder", a named
set of things "Grupa", a vehicle "Wehikuł", the modules "Dodatki". GLOSSARY.md lists every term.

- Players are numbered from 0, as map scripts and the original editor number them. A player shows as
  its number with its authored name, or with the lobby colour name when it has none ("gracz 2
  czerwony").
- Coordinates and distances are in the script's own units: a position is a node of the half-cell
  lattice and a distance counts hexes, the unit the Knowledge window uses. A value typed from an old
  script needs no conversion. Map and brush sizes are in cells ("pola").
- Every editor string and sentence template exists in all seven languages of the game.

## Validation

- The game loads a map only when its documents pass the checks MAP-FORMAT.md "Validation" lists, in that
  order; for a map made in the editor they include that every seat a person may take owns at least one
  unit. A map that fails is refused with the first reason; the game lists it greyed out and the editor
  opens it as a draft.
- A map made in the editor that names content the player's data pack lacks (a building, good, job,
  object or tribe) is refused with the list of missing names and the pack it was checked against.
- A converted original keeps today's behaviour: a line naming unknown content stays a raw line with a
  warning, and a placement the game already skips stays skipped.
- A map of a newer format is listed as "made with release X" and cannot be played, sent or edited.
- Warnings never stop a load. The game logs them; the Check stage lists them.

## Map format

MAP-FORMAT.md owns every field. The rules it implements:

- One format: the documents the game loads are the documents the editor saves. There is no editor
  project format.
- A map is five JSON documents in separate files: terrain, script, meta, strings and briefing. Each
  sub-map adds its own four, and the map's uploaded files travel beside them.
- Grid lanes and placement columns are base64 of little-endian packed bytes inside the JSON, each
  tagged with its width; dictionaries and short lists stay plain JSON.
- The format has no compression of its own. The web server, the room transfer and the export zip
  compress already.
- The map carries its own identity, version and author instead of taking an id from a folder name.
  Rules, folders, places, groups, units, texts, pages and files have stable identifiers, not positions
  in a file. Goals and results are typed fields, not raw tokens. Tribes, goods, jobs and buildings are
  named, not numbered.
- Importing an original map translates positions and codes to identifiers and names, keeps its
  painted roads, and gives no lossy change in play beyond what MAP-FORMAT.md "Import of original maps"
  lists.
- Continents are not stored: the game computes them from the terrain at load. No rule outcome of an
  existing map changes; on 18 maps fish swarms that no fisher reaches today become fishable
  (MAP-FORMAT.md U3).
- Brightness and roughness are computed by a stated rule, with stored exceptions where a map differs.
- The world build seeds the roads the format keeps into the simulation's road network, so a road
  painted in the editor or kept from an original map is a road of the match (PLAN.md M1-10).
- The rules fingerprint covers terrain and script, words excluded, so two players with the same rules
  and different translations play together. A save records it beside the simulation's own fingerprint
  and restore refuses a map whose rules changed.
- A room sends a joining player the map's files with its documents when the whole package fits the
  transfer limit. Otherwise the room sends the documents alone and the joining player sees the
  briefing without pictures and voice.

## Metadata

Stored in every document: the format version, one integer shared by all of them, and the map's id, so
a document of another map is refused instead of mixed in.

Stored once, in the meta document:

- identity: an id that never changes (generated for editor maps; converted originals keep their folder
  slug) and a revision that grows by one on every save;
- title and description per language, and the author's display name. No e-mail or account: a public
  file does not carry contact data;
- the map's main language;
- the release the map was created with and last saved with, with the times. People and bug reports
  read them; the game never branches on them;
- the data pack the map's content names were checked against;
- origin: converted original, editor or generator, and for a copy the id of the map it came from;
- the kind, the "Jak kończy się gra" choice, and the warnings marked as intended;
- the menu listing, the menu picture, the sub-maps and the files.

Not stored, because the game derives it and a second copy would drift: player count, seats and teams,
map size, the languages a map has texts in, the minimap, the fingerprint.

Left out until something needs them: a licence statement and tags (they belong to publishing), a
difficulty level, and a version label typed by the author. Each can arrive later as an optional field
in one migration step.

The meta document is strict like the other four: an unknown field refuses the map. The exception is
the small frozen subset MAP-FORMAT.md names, which keeps its shape in every version so an older game can
say which release a newer map needs.

## Migration

- The format becomes a contract at the first release that carries the editor. Until then its single
  version is replaced freely; between commits on `main` nothing is promised.
- From that release on, each release that changes the format adds one migration step from the previous
  released version. A reader migrates every released version since the first one with the editor and
  refuses a newer one.
- Migration and "this map needs a newer game" key on the format version, never on the game release.
- A rename in the data pack travels as a migration step.
- Converted originals are converted again, not migrated. The catalogue keeps converting original
  archives and would serve editor maps migrated the same way.
- Save games get no such promise: a save of another release is refused with a clear message.
- The root `AGENTS.md` "Persisted state" rule gets an exception for map documents; MAP-FORMAT.md
  "Migration" has its wording.

## Graphics

- Reuse the game's existing UI art first. Goods, buildings, settlers, objects and animals always show
  the game's own sprites.
- Raster art the game does not have (tool icons, panel chrome, empty-state and recipe pictures,
  marks for places and groups) is generated during implementation, for the part that needs it, in
  bounded batches the owner reviews. Approved pictures land in `packages/app/src/assets/ui/editor/`
  as plain reviewed files and join the reviewed list of `scripts/check-repository-assets.mjs`; each
  batch's sources and recipe are committed too (PLAN.md "Pictures"). Until then a mockup marks a missing picture as a placeholder instead of a hand-drawn
  substitute.

## Review of the interface

The interface is designed as clickable HTML mockups under `mockup/`, in the game's UI style, opened
locally, and reviewed with the owner before a stage is built. UI.md records the result.

## Non-goals

- A test mode, time controls or cheats: "Zagraj" plays the real game.
- A node graph for rules: rules are sentences.
- A second stored form of a map, a project format, or compression inside the format.
- Any change to the simulation's script model or its numeric program.
- Migrating save games.
- Everything listed as out of scope above.
