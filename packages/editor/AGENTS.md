# Editor package contract

The map editor's headless core: model, edits, undo, checks and save. The interface is
[`packages/editor-ui`](../editor-ui/AGENTS.md); the documents are
[`MAP-FORMAT.md`](../../docs/formats/MAP-FORMAT.md) and the ground rules
[`MAP-GROUND.md`](../../docs/formats/MAP-GROUND.md). No DOM, interface text, randomness or store
writes here: steps and problems carry catalogue keys.

## Edits and undo

- One gesture is one undo step in the map's single history, across stages and sub-maps. Undo restores
  the very documents and lanes, so the map encodes to its earlier bytes. Selection, filters, the open
  tab and the view are not steps; an edit that changes nothing or is cancelled leaves none.
- Every change goes through the model and a `commit*Edit`, which refuses an edit made from documents
  that have changed since. Writing a lane or a document around them loses undo and the saver's record
  of what changed.
- An edit replaces only the objects it changes, because caches and checks key on object identity.
- Ids are the largest of their kind plus one and are never reused; past the format's limit the edit is
  refused (`noFreeId`).
- Lane arrays live as long as their terrain, and `decodedTerrainOf` shares them until the next edit.
  Give a worker a clone, never a transfer. Dictionaries only grow at the end.
- One stroke is one terrain edit with one `TerrainUpkeep`, settled before `finish` even when a stamp
  threw. Roads report their nodes to it too, because roughness reads them.
- `shade` and `roughness` store only exceptions to the computed value; an exception leaves where the
  rule gives the same value.
- A new field that places something on cells or nodes also joins `terrain/resize/`, or a resize leaves
  it behind.

## An author's map

- A shipped, catalogue or converted map is never written; it opens as a copy under a new id
  (`copyAsEditorMap`).
- A save writes only what differs, and nothing when nothing does.
- An edit that would grow the map past the game's size cap is refused (`growsPastCap`); a map already
  past it may still shrink.
- A saved fragment is itself a map (`terrain/region/fragment.ts`), so any map reads back as one.

## Owner decisions

- Only the game's own refusals block play. The editor adds warnings, never a blocking rule.
- Any seat may place any nation's building look. What a person may be comes from what his people
  offers in the content, not from a fixed list.
- A number without a game source is a named constant called an editor design value.
- „Bez tła” leaves out the ground a region was cut from and fits its height to where it lands; a move
  carries everything it lifted.

## Words

What the game names keeps the game's word. What only the editor names gets a plain word, with the
original or script name as a search alias.

- Fixed Polish words: „wysokość” for elevation („poziom” is a building's level), „podłoże”, „styki
  podłoży” (not „przejścia”), „folder”, „grupa”, „wehikuł” (alias „pojazd”), „odkryj” for an area and
  „dostaje odkrycie” for a discovery, „wiersz informacji”.
- A player is „gracz N” from 0 with a name or colour, not the lobby's „Gracz {n}”. Script positions
  and ranges are „hexy”; map and brush sizes are „pola”.
- A rule sentence never shows an id, a bit or an opcode. The template owns the inflected noun; a
  content name stays uninflected after a colon or a count („8 × Żołnierz”).
- The rule's lead word joins conditions and „; potem” joins actions, so a condition template holds no
  „i”, „lub” or colon.
