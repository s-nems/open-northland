# Editor package contract

`packages/editor` is the map editor's headless core: model, edits and undo, derived lanes, checks,
save. The interface lives in `packages/editor-ui`
([`packages/editor-ui/AGENTS.md`](../editor-ui/AGENTS.md)). The root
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
  „wiersz informacji”.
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
- A document names a person by identity and a monster by species. `objects/played.ts` alone maps
  them to the content's tribe and job; what a person may be is what his people offers
  (`objects/identity-offers.ts`), never a fixed list.
- What a stored tribe means is data's `own-people.ts`; no edit restates it.
- A building's house fields are read and written only in `objects/building-house.ts`. Any seat may
  place any set's look; a change of set, look or stage stands the building anew (`restand`).
- Asset bytes stay in `assetFiles` for the session, so undo and redo of a file edit find them.
- `decodedTerrainOf` shares the model's lanes until the next edit; a worker gets a clone, never a
  transfer.
- A shipped, catalogue or converted map is never written; it opens as a copy under a new id
  (`copyAsEditorMap`).
- `saveMap` writes only documents whose canonical text differs and each asset once; it returns null
  when nothing differs. It writes the stored meta's identity, never the model's.
- An edit that grows a map past the game's cap on its documents is refused (`growsPastCap`): a resize
  and an added sub-map measure it through `mapBytes`, which writes only the documents changed since
  its last measure; the app's save refuses any other. A map past the cap already may shrink.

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
- „Bez tła” of a paste leaves a region's background off the map with what stands on it
  (`regionBackground`: the ground of its border as far as it reaches in), and lifts the rest by how far
  the map stands above that background where it lands. A move carries all it lifted.
- A saved fragment is a map of its region's cells alone, from the first cell to the last, with no mark
  of its own (`terrain/region/fragment.ts`): a region is saved from an even row (`fragmentCells`), any
  map reads back as a fragment, and the rule lays the overlays along its border where it lands.

## Check

- Only the game's own refusals block play (`mapStageRefusals`), worded as the game words them; the
  editor adds no blocking rule.
- Editor check ids are `<stage>.<camelCase>` (`check/ids.ts`); each finding names the control that
  fixes it (`FixPlace`).
- `players.foreignBuildings` counts buildings of another nation's set than the seat's.

## Layout

One export per folder (`@open-northland/editor/<folder>`) from its `index.ts`, no root barrel. Tests
mirror `src/` under `test/`.

- `model/`: documents, lanes and their undo diffs, change notices, ids, stages, the editor's document,
  regions.
- `history/`: undo history, document commits and the step watch.
- `terrain/`: strokes, fills, cell fixes, weather areas, `region/`, `resize/`, blank maps.
- `objects/`: landscape, the catalogue's tree of departments and sections (`tree.ts`) and what files a
  graphic in it (`sections.ts`), the sets „Postaw” places and brushes, ours and the pack lists', with
  where each family grows (`assortments/`), herds, shoals, a seat's units, selections, eraser, census.
- `players/`: seats, relations, starts, offers, room presets, `plan/`, `comparison/`.
- `rules/`: `script/`, `sentences/`, line catalogue and slots, `recipes/`, `flow/` (step
  columns and links of a script's rules).
- `texts/`: texts per language, briefing pages with their rows, changes and converted view, record
  writes.
- `assets/`: pictures and recordings.
- `sub-maps/`: sub-map add, rename, delete.
- `check/`: problems, check ids, the game's refusals, `catalogue/`, conversion losses.
- `io/`: save, copy and the size of the documents a save writes.
