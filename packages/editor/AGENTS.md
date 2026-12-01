# Editor package contract

`packages/editor` is the headless core of the map editor: the map model with its sub-maps, edit
commands and undo, derived lanes, validation, and save and export. The interface, renderer, camera
and store writes live in `packages/app/src/entries/editor/`. The root [`AGENTS.md`](../../AGENTS.md)
applies; the map's documents are [`docs/formats/MAP-FORMAT.md`](../../docs/formats/MAP-FORMAT.md).

## Boundary

- Imports `@open-northland/data`, `@open-northland/map-import`, `@open-northland/render/data` and
  types from `@open-northland/sim`. Never the app, the render root (`gpu/`), Pixi, the DOM or a
  running `Simulation`: the package tests in Node. The app imports the editor, never the reverse.
- IR rows the editor reads are declared here as narrow types that the app's content satisfies
  structurally.
- A number without a game source (brush falloff, height steps, undo limits, kit offsets) is a named
  constant or data row, labelled in one line as an editor design value.
- The package holds no interface text. A step or problem names a key of the app's editor catalogue.

## Steps, ids and stages

- One edit is one undo step of one history per map, across stages and sub-maps (`history/`): a
  stroke, a dialog's confirmation, a recipe. Its undo puts back the very documents and lanes it
  replaced, so the map encodes to the bytes it had before. Selection, filters, the open tab and the
  view are never steps.
- A new thing's id is the largest of its kind plus one (`model/ids.ts`). Once the format's largest id
  is taken the edit is refused (`noFreeId`) and makes nothing; no id is reused or guessed.
- The six stages, in working order (`model/stages.ts`), and what their steps edit: `terrain` (Teren)
  ground, heights, water, tints, roads, weather areas and the map's size; `objects` (Obiekty)
  landscape, herds, shoals and each seat's buildings, people, vehicles and signposts; `players`
  (Gracze) seats and who plays them, relations, starts, trade offers, room presets and the computer
  plan; `rules` (Reguły) the rules with their places, groups, tributes and signals, recipes, how the
  match ends, the Mechaniki modules and the sub-maps; `texts` (Teksty i pliki) the map's name, its
  texts in every language, briefing pages, pictures and recordings; `check` (Sprawdzenie) only the
  intended marks.

## Words and rule sentences

- What the game names keeps the game's word in every language; what only the editor names takes a
  plain word, with the original or script name as a search alias. Kept choices: „wysokość” for
  elevation („poziom” stays a building's or the computer's level), „podłoże” for a ground, „styki
  podłoży” for transitions (never „przejścia”), „folder” for what holds rules, „grupa” for a named set
  of units, „wehikuł” („pojazd” an alias), „odkryj” for ground and „dostaje odkrycie” for a discovery,
  „wiersz informacji”, „Mechaniki” for the modules. A player is „gracz N” counted from 0 with its name
  or lobby colour („gracz 2 (czerwony)”), never the lobby's „Gracz {n}” counted from 1. Positions and
  ranges are in the script's units, labelled „hexy”; map and brush sizes are cells, „pola”.
- A line's sentence is its template in the app's catalogue with each `{slot}` filled; a `[...]` part
  holds exactly one slot and hides while that field holds its neutral value (`rules/sentences/`,
  MAP-FORMAT.md "Typed lines"). A template owns the inflected noun and puts the value after it as a
  number or a quoted name („do punktu „Plaża””); a content name stands as the game names it, after a
  colon or a count („8 × Żołnierz”), never inflected. A condition states what holds at a check, an
  action is an order, and no sentence shows an id, a bit or an opcode number. Conditions are joined
  by the rule's lead word and actions by „; potem”, so a condition template never says „i”, „lub” or a
  colon.

## Map model

- Every edit goes through the map model: terrain lanes, dictionaries and shoals through
  `editTerrain`, every other document through `setDocument` or `setMeta`. The model tells its
  listeners each change, a lane with the box of cells or nodes it touched, the shoals with the box of
  the nodes of those added or taken off, or a dictionary that grew or shrank, and counts it for the
  next save; nothing writes a lane or swaps a document around it. A listener that throws is
  reported after the change, which still completes.
- The terrain's lanes are dense over the cells or the nodes and keep their arrays until a resize
  puts a terrain of another size in place (`replaceTerrain`), whose undo puts the very terrain back,
  its lane arrays and dictionaries included, so an undo step writes into the arrays it saw. The
  listeners hear such a change as one `terrain` change with how far the cells moved. Computed
  lanes are never held: shade and roughness keep only the exceptions to their rules. A node without
  an object holds no level and no owner.
- A dictionary only gains names at its end, and an undo takes them off again: an index names the
  same thing only while its name stays in the dictionary, so a holder of indexes maps them by name.
- A sub-map is added or taken off with the meta document that lists it (`addSubMap`,
  `removeSubMap`), one change whose undo puts the very sub-map back, so a view of it stays valid; a
  sub-map put in place is new to the next save as a whole.
- An edit of a document replaces only the objects it changes and keeps the others, so the rules'
  index (`scriptIndex`) reads again only the rules whose object is new. An edit of documents is a
  function of them that names each document it replaces with the one it was made from, and
  `commitDocumentEdit` (`history/`) puts them in place as one undo step, refusing an edit made from
  another document than the one in place. A rule edit is a function of the script, committed by
  `commitScriptEdit`; an edit of how the match ends also changes the editor's document, and
  `commitEndingEdit` records both as one step, `commitMetaScriptEdit` likewise with the meta document, as `commitScriptAndTextsEdit` does for an edit that
  names texts it writes. An edit of the Players stage (seats, relations, starts, room defaults, a
  player's name) is committed by `commitPlayersEdit` (`players/`) as a step of that stage. A record
  of the map's texts is written by `writeRecord` and a new one takes `newTextId`; a text a rule, a
  slot or a form names is written through `writtenText`, which makes the record where it names none
  (`texts/records.ts`), for the rules and the Texts stage alike.
- The bytes of the map's assets sit in the model's `assetFiles` by the id their hash gives, those
  the map opened with and every one added since, for the session: an edit of the map's files changes
  only the meta and briefing documents, so its undo and redo find the bytes in place.
- The terrain's format view (`decodedTerrainOf`) costs a pass over every set lane and shares the
  model's lanes: it holds until the next edit, and a worker gets a structured clone, never a
  transfer.

## Save

- A map the game ships, the catalogue installed or a player converted is never written: the editor
  opens it as a copy under a new id (`copyAsEditorMap`, `io/copy.ts`), an editor map of revision 1
  that names the map it copies, and the store first hears of it at its first save. The copy leaves out
  a siege, which only a converted original holds (MAP-FORMAT.md "Modules").
- `saveMap` (`io/save.ts`) is one save as a store takes it: every document the first time, later the
  edited documents whose canonical text differs from the stored one, each asset once, the files the
  map has afterwards and its row in the game's lists. It returns null when the store already holds
  the map as it stands. The identity a save writes is the stored meta document's, never the model's.
  The editor's document (`model/editor-document.ts`, MAP-FORMAT.md "Editor document") is saved
  beside the map's documents; a save of it alone leaves the map's revision as it is.
- The package neither encodes text nor writes a store: the app turns the documents into bytes and
  writes them through its map store.

## Terrain

- A ground stroke paints one material, and one `TerrainUpkeep` serves the whole terrain edit: every
  tool tells it the cells its brush covered and the box of ground patterns or heights it changed,
  and `settle` runs once before the edit's `finish`. It rewrites the transition overlays as the
  ground changes and keeps `shade` and `roughness` canonical: an exception holds its value through
  the edit and leaves the lane where its rule came to give that value. With „Chroń ręcznie
  poprawione pola” off, a roughness exception also leaves where the stroke rewrote a triangle touching
  its node (MAP-FORMAT.md "Terrain document").
- A triangle's two transition layers are rewritten together, and only where the transition rule
  answers for either otherwise, kind and corners, than on the map before the edit; where a later
  stamp brings the answer back, both take back the values they held before the edit. Imported
  overlays the rule does not give, doubled layers and overlays on void among them, stay until an
  edit changes the ground they rest on.
- A cell in `picks` keeps its transitions under every stroke. With „Chroń ręcznie poprawione pola”
  off, a cell whose vertex the brush covers, whatever the brush changed there, and each of its six
  neighbours leave `picks`, take the rule's overlays and drop their `shade` exception.
- „Popraw pole” edits one cell (`cell-fix.ts`): a variant, a pair of one of the two records of the
  kind the rule lays over the cell, goes into layer 1 of both triangles and puts the cell in `picks`;
  „Cień zbocza” is one step per run of shades, and a shade the rule gives leaves no exception;
  „Przywróć dobór automatyczny” takes the cell out of `picks`, drops its `shade` exception and gives
  it the rule's overlays in every layer, imported ones included.
- A stroke rewrites a triangle's pattern only where the triangle's material, the lowest-priority one
  of its corners, changed between the map before the stroke and after it. Imported ground the rules
  do not give back stays until a stroke changes what it rests on.
- A brush is a width in cells centred on one vertex, so its widths are odd, and a stamp is the
  vertices it covers with the distance of each from the centre (`brush.ts`). „Koło” measures on
  ground whose vertices are equally far apart, so the six neighbours of a vertex lie one cell away;
  „Kwadrat” covers as many rows as columns and measures by the farther of the two.
- One stroke of a brush is one terrain edit and one undo step (`beginBrushStroke`): it makes the
  upkeep, writes each stamp, tells the listeners, and settles before the edit finishes, also when a
  stamp threw. A stroke that changed nothing leaves no step, and a cancelled one takes back what it
  wrote and leaves none. A ground stroke whose names the dictionaries have no room for is refused
  before it writes (`groundFits`), as a fill is.
- Water is a ground like any other and its height is free, as on the content maps: the height tools
  move a water vertex as they move land, and no height turns water into land. „Woda” paints its
  material as „Podłoże” does and levels the covered vertices that were not water before the stroke
  to the height the vertex under the brush's centre had when it began, within the tools' cap; a
  vertex that already was water keeps its height.
- „Barwa” writes one entry of the vertex colour table on each covered cell; with „Tylko ląd” a cell
  whose vertex node is not of the land kind keeps its tint. „Droga” lays the one road on the covered
  nodes of the land kind and lifts it from any; a road change tells the upkeep its nodes, whose
  roughness rule reads the road. Both read a node's kind off the ground lattice of the cells round
  the stamp (`ground-kinds.ts`). The weather areas a map starts with are the script's
  `start.weather`, edited as one document step of the Terrain stage (`weather.ts`).
- A resize (`terrain/resize/`) moves every cell and node the new frame keeps, and everything the
  documents place on them: units, places, weather areas, add-on points, a converted map's start
  positions, the briefing's views onto a node and the intended marks on cells. The north side moves
  by pairs of rows, since an odd row sits half a cell over. A weather area that reached an edge
  reaches the new one. What the frame cuts off goes, a place with every field that names it emptied,
  and the preview says it all before, with the places and views the old map did not hold, which move
  on. New cells take the ground, height and tint of the nearest edge
  cell; along each moved side the ground is baked as a stroke bakes it, the overlays follow the rule
  where it answers otherwise than on the map before, and the exceptions stay canonical. One resize is
  one step. A blank map (`blank-map.ts`) is one material baked by place, with nothing on it.
- A region (`model/region.ts`) is a rectangle of cells with what stands on its nodes, measured in
  half-node steps so that its mirrors and its half turn map vertices, edge middles and triangles onto
  themselves exactly; a triangle's corner masks turn with it. A paste lands it on the nearest place
  where every vertex is a vertex of the map, half a cell over after an odd number of rows. It writes
  the copied lanes, takes the rule's tile where the copy was tiled, bakes the triangles that reach
  past it as a stroke does, and keeps a copied overlay where the rule answers as it did where it was
  copied (`terrain/region/`). Pasted units get new ids past every id of the map, leave their groups and
  drop their links out of the region; a move keeps its units and takes its objects off the old place,
  whose ground stays; a cut takes them off. Places, weather areas, add-on points and briefing views
  stay where they are. One edit is one step, refused when anything changed since it was planned.
- A fill of a selection (`fill.ts`) is the brushes' writes over exactly the vertices inside it,
  without a stamp's step to lower-ranked neighbours: „Wypełnij podłożem…” one material on every
  vertex, „Zamień podłoże…” the second material on each vertex of the first, over the whole map
  without a selection, „Ustaw wysokość…” one height. It is one terrain edit and one undo step,
  written band by band of whole rows (`FILL_BAND_CELLS`) so the page draws between them, and it
  refuses a fill that would change nothing or whose ground a full dictionary has no room for.
  `strandedUnits` counts the units that need land and stand on land the fill turns to water or void.
- A height tool reads every height of a stamp before it writes one, tells the upkeep only heights
  it changed, and writes nothing above 250; a vertex an imported map holds higher stays until a
  tool lowers it (`cappedHeight`). „Nierówności” moves each covered vertex by the whole amount its
  pattern gives that vertex (`noiseAmount`), with the falloff of „Podnieś”: a pattern number fixes the
  shape of the bumps, each stamp adds it once more, and no randomness enters the package.
- The ground rules are observations on the content maps, each named as one where it is written
  (`docs/formats/MAP-GROUND.md` holds the rates). The computed lanes' rules
  live in `@open-northland/data/map-format` (`derive/`); the editor calls them at a cell or over a
  box and never writes one again.

## Check

- The rows that block play are the game's own refusals: the stages after the shape stage
  (`mapStageRefusals`) over the open documents, each refusal a finding whose id is the refusal's reason
  (`references.emptyField`), told in the game's words, never a rule of the editor's own. The format's
  warnings are rows of the editor's checks named after them (`check/validation.ts`).
- The editor's own checks have ids `<stage>.<camelCase>` (`check/ids.ts`), stored in the intended
  marks of the editor's document (`model/editor-document.ts`); each finding names its subject and the control that fixes it (`FixPlace`), which a path of the
  validator gives through `locate` (`check/places.ts`). The checks of the main map's ground read its
  lattice (`check/catalogue/ground.ts`) and run where the lattice is held, beside the game's stages.

## Layout

One package export per folder (`@open-northland/editor/<folder>`), each from its `index.ts`. There
is no root barrel, so a folder's owner never edits a shared file. Tests mirror `src/` under `test/`.

| Folder | Holds |
| --- | --- |
| `model/` | the map and its sub-maps as typed v1 documents, terrain lanes as dense typed arrays, change notices, the ids of new things, the cell that holds a node and the units that need land under them; a region's lattice with its mirrors and half turn, resize |
| `history/` | one undo history per map across stages: named steps, strokes grouped, byte and depth limits |
| `terrain/` | ground materials and transitions, height and water brushes, the selection fills, tints, roads, weather areas, a region's copy, paste, move and cut (`region/`), a resize with its documents and edge bake (`resize/`), a blank map |
| `objects/` | landscape objects, scatter presets, herds of animals and fish shoals, a seat's buildings, people, vehicles and signposts placed and edited one at a time (`owned.ts`), a selection of objects copied, pasted and moved (`selection.ts`, `set-edit.ts`, with the copies of units the region paste shares in `copies.ts`) and edited (`object-edit.ts`), the eraser's marks and removal, the census and the hits „Znajdź na mapie” reads |
| `players/` | seats and who plays each, relations, starts with their kits and units, a seat's trade offers, the room's presets, a seat's computer plan (`plan/`) and the start comparison (`comparison/`: what each seat starts with and has round its start, the walk to its nearest rival, and the values it marks) |
| `rules/` | the rule model (`script/`: edits of the script's rules with their undo steps, and the index of what names what), its sentence renderer (`sentences/`), the condition and action catalogue with its search, what each slot of a line takes and the picks that fill it (`slots.ts`), the recipes (`recipes/`), and the forms of the Mechaniki tab (`modules/`: edits of the script's modules and of the map's mode in the meta document) |
| `texts/` | the map's texts in every language: where each lives and what names it, missing translations, text edits, the removal of a language, briefing pages (`pages.ts`: a new page, a rename, a removal that empties the rule fields showing it, a paragraph of a converted page written in place with every other block kept, a translation of one started as a copy of another language's layout, the paragraphs left without words, what a converted page keeps and loses under the editor's layout, a converted page replaced by that layout, a page's picture and its recording in a language), and the write of one record (`records.ts`) the rules share |
| `assets/` | the map's pictures and recordings: what uses each and its place among its page's files, adding, replacing and removing one with its uses, and the caps of the format's "Assets" |
| `sub-maps/` | a sub-map added blank, renamed and described in the map's language, deleted with every start of it emptied and what it takes counted, and a start that would lead back to its own sub-map |
| `check/` | the problem model and its table of check ids, the game's refusals and the format's warnings as rows (`validation.ts`, `places.ts`), the editor's own checks (`catalogue/`: seats, the way to win, rule traps, unused places and groups, texts, the ground), and what a copy of an original-format map lost in its conversion (`conversion.ts`) |
| `io/` | a save of the map as its store takes it (`save.ts`, over the document rule of `save-documents.ts`), and a map as a copy under a new id (`copy.ts`) |
