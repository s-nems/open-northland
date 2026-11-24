# Map editor: requirements

The owner's decisions for the map editor, gathered before any implementation. All editor work lives
on one branch and reaches `main` once, as a whole. Sections marked "Open" are not decided.

## Product

- The editor is a mode of the game application, opened from a main menu button. It ships in the
  same web build and the same desktop application as the game; there is no separate deployment.
- Its code lives in this repository, next to the engine, in its own package, loaded lazily so a
  game boot does not download it.
- The view draws through the game's renderer, so a map looks in the editor exactly as it does in a
  match, weather included.
- The interface follows the game's UI style. It must be easy for a new player: the first map should
  need no knowledge of the original's file formats or script language.
- A "Zagraj" shortcut saves the map and opens the game's ordinary match start on it; the pause menu
  then offers a way back to the editor. There is no test mode and no cheats: it is the same game.
- A new map is a skirmish or a scenario, asked once in the "New map" dialog. The choice sets defaults
  and what the editor suggests (a skirmish starts with "destroying the enemies wins" and keeps rules
  in the background; a scenario starts from rules and a briefing). It blocks nothing and can change.
- One author at a time; no shared live editing.
- Designed for mouse and keyboard, from a small laptop screen up. A phone or tablet does not offer
  the editor.

## Screen layout

The starting point for the mockups: tabs across the top name the stages of making a map in working
order (Terrain, Objects, Players, Rules, Texts, Check). A stage shows only its own tools, in one
side panel beside the map view. A status bar carries the warning count, the map size, the cursor
position, undo and redo. A new author works left to right. A tab shows its stage's state (empty,
started, has problems with a count) instead of a number.

The owner accepted the first Terrain mockup. One request for the build: a larger minimap that the
author can enlarge.

## Scope of the first merged version

Everything below is required before the branch merges.

| Area | Required |
| --- | --- |
| Terrain and objects | ground, height, water, trees, stones, deposits, animals, fish swarms |
| Players and starts | roster, tribes, colours, alliances, starting settlers, buildings and stock, lobby settings |
| Rules (mission script) | goals, triggers, briefings, in graphical form |
| Modes and modules | what `opennorthland.json` carries today: siege, heroes, gear schedule, room defaults |
| Sub-maps | a map holds its sub-maps: the author adds one in the same project, switches between them, and a rule picks its target from the list; export packs them together |

Not in scope: creating campaigns (stage order, world map, films), publishing to the catalogue from
the editor, random map generation, templates, export to the original game's format.

## Maps the editor opens

- Every map the game can load opens for editing without a change in how it looks, including maps
  converted from the original's folders and archives.
- A new map starts blank: the author picks a size and a ground.
- An existing map can be saved under a new identity (this follows from opening every map).

## Terrain tools

- Brush with a variable size, eraser, undo and redo.
- Copy, paste, move and rotate a region with its terrain and objects, also between maps.
- Scatter brushes: one stroke places a natural-looking group (a forest, a mushroom meadow, an ore
  vein).
- Resize a map: grow or crop, choosing the side.
- Transitions between grounds, slope shading and shorelines are computed by the editor around each
  change. An advanced mode lets the author pick a specific transition or shade in one place.
  Hand-picked values in an existing map stay until the author paints next to them.
- Symmetry painting is not required in the first version.

## Rules

Interface words: the tab is "Reguły", one item is a "reguła", its parts are "Warunki" and "Skutki".

Naming rules, in this order:

1. Whatever the game already names keeps that name in the editor: buildings, goods, jobs, tribes,
   mechanics and windows are called what the game's own interface calls them in each language (what
   the diplomacy window calls "Trybut" is "Trybut"). The editor reads these words from the game's
   text catalogues instead of carrying its own.
2. For what only the editor names, a label uses the plain word a new player understands, and the
   original editor's term stays findable through search, a tooltip or an alias.

Players are numbered from 0 and distances and coordinates are in the script's own units, as map
scripts and the original editor have them.

- Rules are a list read as sentences ("When 10 minutes have passed, create 8 warriors of player 3
  at this point"), with fields chosen from lists. A field accepts only values of its kind.
- Each rule has a "Raz / Powtarzaj" switch, once by default. The editor writes and hides the result
  that re-arms the rule, and recognises it in existing maps. Conditions are checked every few
  seconds, so a new repeating rule gets a "not more often than" pause, stored as an ordinary time
  condition. An existing map's repeating rule without one loads unchanged with a warning.
- "How the match ends" is a map setting that is always visible: destroying the enemies, gathering
  goods, a time limit, or the author's own rules. The editor writes the rules it needs. A map with
  rules and no way to win is a warning in the check list, since the game still loads it.
- Places are named markers: the author puts a point or an area on the map and names it, rules pick
  it from a list, moving it updates every rule, and the editor shows which rules use it.
- Groups of people are named groups picked on the map; the script's group numbers are hidden, and
  "all people of a player" is its own entry in the list.
- A sentence says what the script does exactly ("10:00 since this rule was switched on"). Shortcuts
  write several steps at once ("change diplomacy both ways"). The check list warns about the known
  traps. The simulation's script model does not change.
- Rules sit in collapsible groups of one level, named and counted, in run order, with a search over
  the sentence text and filters.
- Recipes create common rule sets for a new author: a victory condition, attack waves, a task with
  a reward. A recipe produces ordinary rules in a group of its own; there is no way back to its form.
- Every goal and result the game supports is available, grouped, searchable, the common ones first.
- A line of an existing map the game does not understand is kept and shown as raw text with a
  warning.

## Editing behaviour

- One undo history per map across all stages. Undoing a change shows the stage it was made in.
- A warning can be marked as intended: it stays in the list dimmed, leaves the count, and the mark
  is saved in the map.
- Clicking something that belongs to another stage switches to that stage with it selected. This
  applies to a click that selects; a click with a painting tool paints (interpretation, not yet
  confirmed by the owner).
- The first screen, when the author has no map yet, offers two choices: start from a blank map, or
  open a map of the game as a copy.

## Computer players

- Marking a seat as computer-run is enough: the engine's own bot plays it.
- The per-seat table of conditions and tasks is an advanced tab in the same sentence form. Existing
  maps keep their tables.

## Texts and files

- One language is required. Other languages are optional tabs with a list of missing translations.
- The author can upload the map picture, briefing pictures and briefing voice recordings. The
  minimap is generated.

## Storage and exchange

- The editor keeps a "My maps" library with autosave.
- The library is the same store the game lists the player's own maps from, so a saved map is in the
  game at once, on web and on desktop.
- Export and import of one zip file moves a map between machines and players.

## Validation

- A list of problems is always visible; choosing one moves the view to it.
- Export always works. A map the game would refuse is exported as a draft: the editor opens it, the
  game lists it greyed out with the reason. Balance, connectivity and similar findings are warnings,
  since an author may want an unfair map on purpose.

## Map format

- One format: the documents the game loads are the documents the editor saves. No separate editor
  project format. The five documents per map stay separate files; JSON stays.
- The format is rebuilt for the editor before the first release that carries it:
  - a map carries its own identity, version and author instead of taking an id from a folder name;
  - rules, players, texts and placed objects have stable identifiers, not positions in a file;
  - goals and results are typed fields, not raw tokens;
  - tribes, goods, jobs and buildings are named, not numbered.
- Importing an original map translates positions and codes to identifiers and names.
- The format becomes a contract at the first release with the editor. From then on each release
  migrates maps of the previous release. Between commits on `main` nothing is promised.
- Migration reaches back to every release since the first one with the editor.
- A map that names a building, good or object the player's data pack lacks is refused with the list
  of missing names. A rename in the data pack travels as a migration step.
- Editing a map shipped with the game or installed from the catalogue always saves a copy under a
  new identity; the shipped map stays as it is.
- Continents are not stored: the game computes them from the terrain at load. Before this is final,
  count the existing maps whose fish or rule outcomes change and show the owner the list.
- A briefing page made in the editor has one layout and translated texts. Pages of converted maps
  stay as they are.
- Import joins a map and its sub-maps into one map when each link resolves to exactly one map of the
  same source; otherwise they stay separate maps linked as today.
- A room sends a joining player the map's pictures and voice recordings with its documents, inside
  the transfer limit. The editor shows how much of the limit a map uses and converts recordings to a
  small format on upload.
- Grid lanes and placement columns are base64 of little-endian packed bytes inside the JSON, each
  tagged with its width; dictionaries and short lists stay plain JSON. Measured on a synthetic
  1000 x 1000 map in Chromium: 45.9 MB stored against 88.4 MB as numbers, 48 ms to load against
  1657 ms through the schema, 17 ms to save against 446 ms (`research/lane-encoding.md`). The map
  then fits the existing 64 MiB document limit.
- The largest map the editor creates is 1000 x 1000 cells.
- The format has no compression of its own. The web server, the room transfer and the export zip
  compress already.
- Autosave writes the same five documents to the same library the game reads; the editor keeps no
  second stored form of a map.
- Save games get no such promise: a save of another release is refused with a clear message.
- The catalogue keeps converting original archives and would migrate editor maps the same way.

## Map metadata

Decided by the agent on the owner's delegation; `FORMAT.md` has the field shapes.

Stored in every one of the five documents:

- the format version, one integer shared by the five. Migration and "this map needs a newer game"
  key on it, never on the game release;
- the map's id, so a document of another map is refused instead of silently mixed in.

Stored once, in the meta document:

- identity: a generated id that never changes, and a revision that grows by one on every save;
- title and description per language, and the author's display name. No e-mail or account: a
  public file should not carry contact data;
- the game release the map was created with and the one it was last saved with, with the times.
  These are for people and bug reports: the game shows them and never branches on them;
- the data pack the map's content names were checked against, so a refused map can say which pack
  it expects;
- origin: converted original, editor or generator, and for a copy the id of the map it came from;
- the kind the author chose, skirmish or scenario;
- warnings the author marked as intended.

Not stored, because the game derives it from the documents and a second copy would drift: player
count, seats and teams, map size, the languages a map has texts in, the minimap, the fingerprint.

Left out until something needs them: a licence statement and tags (they belong to publishing), a
difficulty level, and a version label typed by the author beside the revision. Each can arrive
later as an optional field in one migration step.

The meta document becomes strict like the other four: an unknown field refuses the map.

## Decisions taken on the owner's delegation

The owner handed the remaining open points to the agent. Each is a decision, with its reason.

- Code layout: a headless `packages/editor` (map model, undo, derived lanes, validation, save and
  export; depends on `data`, `map-import`, `render/data` and sim types) and a thin route in
  `packages/app/src/entries/editor/` for the interface, renderer, camera and store. The app imports
  the editor, never the reverse, so nothing moves out of the app and no cycle appears.
- Presentation: the editor draws with the presentation pack of the checkout it runs in. It adds no
  seam of its own; a change to the `PresentationPack` shape is named in its commit.
- Storage: an editor map is its own kind of entry in the installed-maps store, kept without an
  original archive, and valid for a map format version, not for a content IR version.
- Terrain keeps a per-vertex ground material lane, inferred on import, as the brush's source of
  truth; the final patterns and transitions are computed from it around each change.
- The map's rules fingerprint covers terrain and script, words excluded, so two players with the
  same rules and different translations can play together. A save game records it beside the
  simulation's own fingerprint, which closes the gap where edited heights went unnoticed.
- The importer keeps the painted roads of original maps, which it drops today.
- Uploaded files: pictures are stored as PNG, voice recordings are converted to Ogg Opus on upload,
  in any language the map has texts in. Starting caps, to be confirmed by a measurement of real
  briefings: 2 MiB a picture, 1 MiB a recording, 16 MiB of files in one map.
- A click with a painting tool paints; a click with the selecting pointer on something of another
  stage switches to that stage.
- A player is shown as its script number from 0 with its authored name, or the lobby colour name
  when it has none. A distance is drawn on the map while it is typed.
- A rule can be left out of the game without deleting it ("Pomiń w grze"); the flag is stored on
  the rule and the world build drops such a rule.
- Conditions and actions the game does not run are hidden from the picker; an existing line of that
  kind is kept and warned about.
- Modules ("Dodatki") are a tab of the Rules stage.
- Wording: `GLOSSARY.md` is the list of terms. Elevation is "Wysokość", a ground pattern is
  "Podłoże", a rule container is "Folder", a named set of people is "Grupa", a vehicle is "Wehikuł",
  a multiplayer skirmish ends by the game's own "Ostatni na mapie".

## New graphics

When the editor needs raster art the game does not have (tool icons, panel chrome, empty-state
pictures), generate it with the OpenAI image API, which the owner prefers for its quality, under the
local instructions' API access rules. Reuse the game's existing UI art first. Mockups mark a missing
picture as a placeholder instead of drawing a substitute by hand.

Pictures are generated during implementation, by the agent building the part that needs them, in
bounded batches the owner reviews; the planning phase only lists what is missing.

## Review of the interface

Wireframes are clickable HTML mockups under this folder, in the game's UI style, opened locally.
They are reviewed with the owner at length before the interface is built.

## Open

- How much of what the editor needs (assembling a world from map documents, content loading, camera)
  is reachable from a mode of the app without restructuring it.
- The cost of redrawing after one brush stroke on a 650 x 650 map. Unmeasured.
- Limits: largest map size, uploaded audio and picture sizes, and their fit in the 32 MiB transfer
  a room sends to a player who lacks the map.
- The interface for each module.
- Where authors publish maps, given that the catalogue only syncs from its upstream today.
