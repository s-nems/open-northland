# Editor package contract

`packages/editor` is the map editor's headless core: model, edits and undo, derived lanes, checks,
save. The interface lives in `packages/app/src/editor/`. The root
[`AGENTS.md`](../../AGENTS.md) applies; the documents are
[`docs/formats/MAP-FORMAT.md`](../../docs/formats/MAP-FORMAT.md).

## Boundary

- Imports `@open-northland/data`, `map-format`, `map-import` and `render/data` only. Never the app,
  the sim, `gpu/`, Pixi or the DOM: the package tests in Node.
- IR rows it reads are narrow local types the app's content satisfies structurally.
- A number without a game source is a named constant labelled as an editor design value.
- No interface text (steps and problems name app catalogue keys), no randomness, no text encoding,
  no store writes.

## Steps and ids

- One edit is one undo step of one history per map, across stages and sub-maps (`history/`). Undo
  restores the very documents and lanes, so the map encodes to its earlier bytes. Selection,
  filters, the open tab and the view are never steps.
- An edit that changes nothing leaves no step; a cancelled stroke takes back what it wrote.
- A state token (`history.state`) is how a caller marks a point to come back to: `stepsTo` counts
  undos or redos to it, `undosTo` undos alone (the saver's unsaved mark, an AI agent's rollback).
- A new id is the largest of its kind plus one (`model/ids.ts`). Past the format's largest id the
  edit is refused (`noFreeId`); ids are never reused or guessed.
- Stages, in order (`model/stages.ts`): `terrain` Teren, `objects` Obiekty, `players` Gracze, `rules`
  Reguły, `texts` Teksty i pliki, `check` Sprawdzenie (intended marks only).

## Words and rule sentences

- What the game names keeps the game's word; what only the editor names takes a plain word, with the
  original or script name as a search alias.
- Fixed words: „wysokość” (elevation; „poziom” is a level), „podłoże”, „styki podłoży” (never
  „przejścia”), „folder”, „grupa”, „wehikuł” (alias „pojazd”), „odkryj” / „dostaje odkrycie”,
  „wiersz informacji”, „Mechaniki”.
- A player is „gracz N” from 0 with its name or colour („gracz 2 (czerwony)”), never the lobby's
  „Gracz {n}”. Script positions and ranges are „hexy”; map and brush sizes are „pola”.
- A sentence is its catalogue template with `{slot}`s filled (`rules/sentences/`, MAP-FORMAT.md
  "Typed lines"); a `[...]` part holds one slot and hides at its neutral value.
- The template owns the inflected noun; a value follows as a number or quoted name. A content name
  stays uninflected, after a colon or a count („8 × Żołnierz”).
- No sentence shows an id, a bit or an opcode. Conditions join by the rule's lead word, actions by
  „; potem”, so a condition template never says „i”, „lub” or a colon.

## Map model

- Every edit goes through the model (`editTerrain`, `setDocument`, `setMeta`); nothing writes a lane
  or swaps a document around it. A throwing listener cannot stop a change.
- Lane arrays live as long as the terrain; only `replaceTerrain` (resize) swaps it, and its undo puts
  the very arrays back.
- Computed lanes are never held: `shade` and `roughness` store only exceptions.
- A dictionary only grows at its end; a holder of indexes maps them by name.
- A sub-map is added or removed with its meta document in one change (`addSubMap`, `removeSubMap`).
- An edit replaces only the objects it changes and names the documents it was made from; its commit
  (`commitDocumentEdit` and the `commit*Edit` family) refuses a stale one.
- A text a rule, slot or form names goes through `writtenText` (`texts/records.ts`).
- A document names a person by his identity and a monster by its species; the content's rules know
  both by tribe and job. `objects/played.ts` is the one seam between them: it reads the job a person
  is played as and writes the figure of a tribe and a job.
- What a stored tribe means is the format's rule (`own-people.ts` in data): absent is the
  seat's own people, a seat's own tribe is never written but by a hero, and a change of a seat's tribe
  or a unit's owner renormalizes through it. A unit given away keeps his people; a seat's change of
  people changes who a thing is only where the new people has him (`keptPeople`). No edit restates
  the rule.
- Who a person may be is what his people offers (`objects/identity-offers.ts`): professions, a
  soldier's weapons, heroes and a civilian's age and sex, read from the content, never a fixed list. A
  pick changes his identity as one step and clears what the new one does not hold.
- A rule line or a plan task shows its figure or identity as one slot, picked whole: a people, the
  seat's own first, then a monster species. No slot shows a figure's tribe or job apart.
- A building unit's house fields are read and written only in `objects/building-house.ts` and the
  app's join of a house to the content; a query of the content takes the unit as its `BuildingHouse`.
- The editor offers every look of every building set for any seat. Nothing assumes one set per tribe
  or a set id equal to a tribe id. An edit of a placed building's set, look or stage stands it anew
  (`restand`), keeping its id, stock and links, and is refused where the new footprint does not fit.
- Asset bytes stay in `assetFiles` for the session, so undo and redo of a file edit find them.
- `decodedTerrainOf` shares the model's lanes until the next edit; a worker gets a clone, never a
  transfer.
- A shipped, catalogue or converted map is never written; it opens as a copy under a new id
  (`copyAsEditorMap`), which drops a siege.
- `saveMap` writes only documents whose canonical text differs and each asset once; it returns null
  when nothing differs. It writes the stored meta's identity, never the model's.

## Terrain

Ground, transitions, `picks` and exceptions follow MAP-FORMAT.md "Terrain document" and "Stored and
computed lanes"; rates are in `docs/formats/MAP-GROUND.md`. Each baking rule is named an observation
where it is written. Computed lanes come from `@open-northland/map-format` `derive/`, never a
copy here.

- One stroke is one terrain edit, one step and one `TerrainUpkeep`, settled once before `finish`,
  also when a stamp threw.
- A stroke or fill whose names do not fit the dictionaries is refused before it writes (`groundFits`).
- `shade` and `roughness` stay canonical: an exception leaves where the rule comes to give its value.
- A triangle's two transition layers change together and return to their old values when the rule
  answer does.
- A brush width is odd (a stamp is centred on a vertex). No height turns water into land.
- A road change reports its nodes to the upkeep: roughness reads the road.
- Heights stop at 250 (`HEIGHT_RANGE`); an imported higher vertex stays until lowered.
- A fill writes in bands of whole rows (`FILL_BAND_CELLS`) so the page draws between them.
- A resize moves everything the documents place on cells or nodes; a new placed field joins it
  (`terrain/resize/`).
- A region edit is refused when anything changed since it was planned; pasted units get fresh ids.

## Check

- Only the game's own refusals block play (`mapStageRefusals`), worded as the game words them; the
  editor adds no blocking rule.
- Editor check ids are `<stage>.<camelCase>` (`check/ids.ts`); each finding names the control that
  fixes it (`FixPlace`).
- `players.foreignBuildings` counts a seat's buildings whose set has a nation other than the seat's
  tribe; a set no nation owns, such as walls and wonders, never counts.

## Layout

One export per folder (`@open-northland/editor/<folder>`) from its `index.ts`, no root barrel. Tests
mirror `src/` under `test/`.

- `model/`: documents, lanes and their undo diffs, change notices, ids, stages, the editor's document,
  regions.
- `history/`: undo history, document commits and the step watch.
- `terrain/`: strokes, fills, cell fixes, weather areas, `region/`, `resize/`, blank maps.
- `objects/`: landscape and the editor lists' groups of it, herds, shoals, a seat's units, selections,
  eraser, census.
- `players/`: seats, relations, starts, offers, room presets, `plan/`, `comparison/`.
- `rules/`: `script/`, `sentences/`, line catalogue and slots, `recipes/`, `modules/`, `flow/` (step
  columns and links of a script's rules).
- `texts/`: texts per language, briefing pages with their rows, changes and converted view, record
  writes.
- `assets/`: pictures and recordings.
- `sub-maps/`: sub-map add, rename, delete.
- `check/`: problems, check ids, the game's refusals, `catalogue/`, conversion losses.
- `io/`: save and copy.
