# Map format

The documents of a map as the game loads them and the editor saves them. This file owns their meaning.
The schemas under `packages/map-format/src/` own the field lists; the committed contract
(`packages/map-format/test/fixtures/current/`: `contract.json`, `schema/*.json`) is generated from them.

## What a map is

Five JSON documents plus assets ("Files of a map"). A sub-map is a single-player mission a rule travels
to and back from, with its own terrain, script, texts and briefing.

### Units

| Unit | Meaning |
| --- | --- |
| cell | one diamond of the `W x H` grid; cell lanes are row-major, index `y * W + x` |
| node | one node of the `2W x 2H` half-cell lattice; every `hx`, `hy` is a node; cell `(c, r)` is node `(2c + (r & 1), 2r)`; node lanes index `hy * 2W + hx` |
| hex | one step between neighbouring nodes in the hexagon metric (the Knowledge articles' "hex"); every `range` is in hexes, but a square's (`sq<n>`), which counts nodes along each axis |
| time | seconds of game time |
| characters | UTF-16 code units, as JavaScript `length` counts |

An on-map coordinate (unit, fish swarm) is 0..4096 (`MAX_MAP_POINT`). A coordinate the
game reads anywhere (place, weather rectangle, page view) is a 32-bit integer.

### Version

`MAP_FORMAT_VERSION` (`packages/map-format/src/version.ts`) is 2, shared by every document of a
map and independent of `IR_VERSION`. Release 0.9.0 froze version 1; "Migration" and "Changing the
format" apply. Version 2 adds `showPage`'s `seat`, a rule's `objectiveSeat`, `sharedCounters`, a
counter's `values` and `option`, numbers read from the map ("Numbers read from the map"), the casualty
tallies among them, places that move ("Places that move"), films and subtitles ("Assets") with the page's `film` block, the
`playVideo`, `removeObjectType`, `runRuleActions`, `revealAreaFor`, `limitSight`, `healPeopleInAreaBy`, `healPeople`,
`damagePeople`, `killPeople`, `dressPeople`, `setPeopleBehaviorInArea`, `fixCamera`, `unfixCamera`,
`sendAnimals` and `setAnimalsHoldPlace` lines, an animal's `holdsPlace`, the `peopleCarryEquipment`, `seatDefenceless`, `seatBuildingRevealed` and `seatNearBuildings` conditions, the plan conditions `randomTimeSinceStart`, `seatDefenceless` and `enemyNearBuildings`, `setAreaMarkers`' `fireCircle` style, rules for each seat with what each seat has one of ("Rules for each seat"), the
counting info lines' `countedSeat`, `addToCounter`'s `operation`, `groupHealthAtMost`'s `comparison`, `randomTimePassed`'s `minSeconds`, buttons ("Buttons") and questions ("Questions"), and routes: the
`route` place, a `sendGroup` line's `destination`, which takes a point or a route, with its `fromEnd`,
`atEnd` and `peaceful`, a `patrol` task's `route`, and the map's own items (`meta.items`, "Custom items"), peoples (`meta.peoples`, "Custom
peoples") and balancing values (`meta.balance`, "Balancing"). Its step bumps the headers, turns each patrol's
`points` into a new route through those points' nodes, a patrol left with fewer than 2 points it can
find taking `route: null`, and stores the `point` of each `sendGroup` line as its `destination`. The
editor writes exactly what the game reads.

## A minimal map

One person's seat, one placed man, one rule that greets him after five seconds, no optional field,
shown with one top-level key to a line for brevity: a written file indents every level ("Canonical
form"). `AAAAAA==` is four zero bytes: each of the four cells takes its dictionary's first name,
height 0, no overlay.

```jsonc
// <mapId>.meta.json
{
"header":{"document":"meta","format":2,"map":"6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b"},
"identity":{"revision":1,"created":{"release":"0.9.0","at":"2026-12-01T12:00:00Z"},"saved":{"release":"0.9.0","at":"2026-12-01T12:00:00Z"}},
"title":{"eng":"First steps"},
"language":"eng",
"checkedAgainst":{"pack":"0000000000000000000000000000000000000000000000000000000000000000"},
"origin":{"kind":"editor"},
"listing":{"types":["userSinglePlayer"]},
"subMaps":[],
"assets":[]
}
// <mapId>.terrain.json
{
"header":{"document":"terrain","format":2,"map":"6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b"},
"width":2,
"height":2,
"materials":{"names":["meadow green"],"cells":{"encoding":"u8","data":"AAAAAA=="}},
"ground":{"names":["meadow 01"],"a":{"encoding":"u8","data":"AAAAAA=="},"b":{"encoding":"u8","data":"AAAAAA=="}},
"transitions":{"names":[],"layers":[{"a":{"encoding":"u8","data":"AAAAAA=="},"b":{"encoding":"u8","data":"AAAAAA=="}},{"a":{"encoding":"u8","data":"AAAAAA=="},"b":{"encoding":"u8","data":"AAAAAA=="}}]},
"elevation":{"encoding":"u8","data":"AAAAAA=="},
"shade":{"cells":{"encoding":"u8","coding":"gaps","data":""},"values":{"encoding":"u8","data":""}},
"roughness":{"nodes":{"encoding":"u8","coding":"gaps","data":""},"values":{"encoding":"u8","data":""}},
"roads":{"nodes":{"encoding":"u8","coding":"gaps","data":""}},
"objects":{"names":[],"nodes":{"encoding":"u8","coding":"gaps","data":""},"types":{"encoding":"u8","data":""},"levels":{"encoding":"u8","data":""},"owners":{"nodes":{"encoding":"u8","coding":"gaps","data":""},"seats":{"encoding":"u8","data":""}},"chests":[]},
"fish":[],
"picks":{"transitions":{"encoding":"u8","coding":"gaps","data":""}}
}
// <mapId>.script.json
{
"header":{"document":"script","format":2,"map":"6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b"},
"seats":[{"seat":0,"control":"human","tribe":"viking","color":"blue"}],
"victory":[],
"relations":[],
"relationFlags":[],
"start":{"papers":[],"bans":[],"weather":[]},
"places":[],
"groups":[],
"signals":[],
"tributes":[],
"folders":[{"id":"f1","rules":[
{"id":"r1","active":true,"require":"all","conditions":[{"kind":"timePassed","seconds":5}],"actions":[{"kind":"showInfoText","seat":"every","infoLine":0,"text":"t1"}]}]}],
"computer":[],
"units":[
{"id":"u1","kind":"person","hx":1,"hy":1,"seat":0,"profession":"carrier"}],
"families":[]
}
// <mapId>.texts.json
{
"header":{"document":"texts","format":2,"map":"6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b"},
"texts":{
"t1":{"eng":"Welcome to the fjord."}}
}
// <mapId>.briefing.json
{
"header":{"document":"briefing","format":2,"map":"6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b"},
"pages":[]
}
```

## What a map promises

| Promised in every later release | Free to change in any release |
| --- | --- |
| What the map states, and this file's defaults for what it leaves out: seat control and lobby filling, tribes, colors, names, relations, teams, start units, stock, papers, bans; rules as "Rule semantics" runs them; plans as "What a plan promises" reads them; the match end ("How a match ends") | Every content number (hit points, damage, costs, production and walking times, yields); how well the computer plays; the game's own rules where the map sets nothing (the lobby's choices, what a room setting multiplies); how soon the game notices something within the times this file states |

## Files of a map

| Served path `/maps/<mapId><suffix>` | Document |
| --- | --- |
| `.terrain.json` | terrain: size, ground, heights, roads, landscape objects, fish |
| `.script.json` | script: seats, start, places, groups, rules, computer plans, units |
| `.meta.json` | meta: id, title, author, listing, sub-maps, asset list |
| `.texts.json` | texts: every text the player reads, per language |
| `.briefing.json` | briefing: mission book pages |
| `.sub-<subMapId>.terrain.json`, `.script.json`, `.texts.json`, `.briefing.json` | one sub-map's four documents |
| `.asset-<assetId>.png`, `.webp`, `.ogg`, `.webm`, `.vtt`, `.bmd` | a picture, recording, film, subtitles or graphic ("Assets") |
| `.editor.json` | optional editor document, outside the format ("Editor document") |

- Required, even when empty: the five main documents and each listed sub-map's four.
- Outside the format: the minimap `.map.png` and the editor's unlisted terrain preview picture.
- A store keeps each file separately and rewrites only changed documents. An asset's bytes never
  change under its id.

**Export zip** (`@open-northland/map-import/map-zip`):

| Rule | Detail |
| --- | --- |
| Layout | these files, editor document included, at the root without `/maps/`, sorted by name; stamped 1980-01-01 00:00; no comment, extra field or attributes; documents deflated, assets stored. One map, one byte sequence |
| Refused unread | larger than a map's documents and assets at their caps plus the headers of `MAX_MAP_ZIP_ENTRIES` (2 × `MAX_MAP_FILES`) entries |
| Refused while listing | more entries than that; a declared size past its kind's cap; a control character in a name; a root, drive or step-out path; two names folding onto one (case, Unicode form); a link; encryption; a method other than stored or deflate; bytes after the end record |
| Refused while inflating | an entry larger than declared |
| Ignored | entries naming no map file |
| Which map | the one whose meta document is at the root, else in a folder (a map zipped or copied with its folder); none: not a map zip; two: refused |
| Then | "Validation". Refused at stages 1-4 or the asset stage: nothing stored. Refused later: stored as a draft |
| Identity | an author's map keeps its id, `identity` and `origin` while nothing is stored under that id and the id is a lowercase UUID v4 (`isEditorMapId`), so it cannot take a catalogue, converted or shipped map's place; a held map is compared first (`compareMapCopies`: newer, older, identical or another copy of the same revision, by `identity.revision` and a digest of the format documents, leaving out the editor document and `identity.saved`) and replaced only on the author's word, after an automatic version of it, or kept beside as a new map. A converted original, a map under any other id, a file of the unsaved map open in the editor, a version opened as a map of its own, and "keep both" go in under a new id (`copyAsEditorMap`), with a copy name only when a listed map carries its title in every language |

## Common types

### Header

Every document starts with `header` (`header.ts`):

| Field | Rule |
| --- | --- |
| `document` | `'terrain' \| 'script' \| 'meta' \| 'texts' \| 'briefing'`; must match the file name |
| `format` | the `MAP_FORMAT_VERSION` written; equal in every document of the map |
| `map` | the map id; another map's id refuses the document |
| `subMap` | exactly on a sub-map's four documents; never in meta |

### Lanes

A lane is a run of unsigned integers: `{ encoding: 'u8' | 'u16' | 'u32', coding?: 'gaps', data }`,
`data` standard base64 (RFC 4648, padded, no line breaks) of the little-endian values, `""` empty.

- A writer packs each lane at the narrowest width holding its largest value. A reader accepts any
  width, then checks every value against the lane's bound; a value past it refuses the map.
- A cell lane holds `W * H` values. Every other column of a list (objects, owners, exceptions) holds as
  many values as the list's first column. A byte count other than `length * width` refuses the map,
  naming the lane's path and both counts.
- **A set** (`IndexSet`) carries `coding: 'gaps'`, refused on any other lane. It lists node or cell
  indexes strictly ascending as gaps: the first index, then each difference (at least 1); the running
  sum stays below the grid's size. The ten terrain sets: `roads.nodes`, `roads.kinds.nodes`,
  `tints.cells`, `shade.cells`, `roughness.nodes`, `objects.nodes`, `objects.owners.nodes`,
  `objects.tints.nodes`, `objects.infinite`, `picks.transitions`.

### Identifiers

| Thing | Form | Unique within |
| --- | --- | --- |
| map | `[a-z0-9_-]{1,128}`: a lowercase UUID v4 for editor and generator maps; the folder slug for converted originals, never UUID-shaped (one that would be gets suffix `-map`); a slug, never UUID-shaped, for a map the data pack ships in the format ([DATA-PACK.md](../DATA-PACK.md#maps-in-the-map-format)) | everywhere |
| sub-map | `s<n>` | the map |
| rule `r<n>`, folder `f<n>`, point `p<n>`, area `a<n>`, square `sq<n>`, group `gp<n>` (people), `gv<n>` (vehicles), `gb<n>` (buildings) or `ga<n>` (animals), unit `u<n>`, tribute `tr<n>`, signal `sg<n>`, counter `ct<n>`, shared counter `sc<n>`, button `bt<n>`, question `q<n>` | | script document |
| computer condition | `c<n>` | its computer seat |
| text; page | `t<n>`; `pg<n>` | texts; briefing document |
| asset | 16 lowercase hex digits starting the SHA-256 of the stored bytes | the map |
| seat | 0..19 (`MAP_PLAYER_SLOTS`) | the script |

- `n` is decimal, no leading zeros, at most 9 digits. For texts and pages it is the lowered number
  (the importer keeps the original string or cutscene id); for groups the game's mission object id
  ([Places, groups, units](#places-groups-units)); for a tribute its slot, 0..39; for a signal and a
  computer condition the condition slot, 0..99 ([Computer seats](#computer-seats)); elsewhere it means
  nothing.
- A reference with the wrong prefix refuses the map.
- Scope: the main map's script and meta reference the map's texts, briefing and assets; a sub-map's
  script its own texts and briefing and the map's assets.
- A dangling reference refuses the map, naming the field's path and the id; the editor saves it as a
  draft. `listing.mode.of` need not resolve.

A seat field holds 0..19, the original's twenty players. Where the game reads script player 20, a named form stands for it and
lowers to 20 ([MISSIONS.md](MISSIONS.md)):

| Form | Means | Allowed in |
| --- | --- | --- |
| `'wild'` | owner of wild animals | `seat` of `spawnAnimal`, `animalCount`, `animalCountInArea` and `from` of `transferAnimalsInArea`. The only owner of a wild animal unit |
| `'every'` | every existing player | `seat` of `clearInfoLine`, `showInfoText` and the five counting `showInfo*` actions |
| `'others'` | every seat but the plan's own | `seat` of the computer conditions `someoneInArea`, `buildingInArea` |

A seat missing from `seats` warns (`script.unlistedSeat`).

### Texts and languages

- A **language record** is keyed by language code: three lower-case letters, at most 16 codes. This
  release reads `LANGUAGES` (`pol`, `eng`, `ger`, `rus`, `ita`, `chs`, `cht`;
  `packages/data/src/languages.ts`). Other codes are kept and passed over, so a new language never
  changes the format. Written order: known languages in that order, then others by code.
- A **`MapText`** is a language record of strings with at least one language and no empty value. Only
  a texts document record may hold no language.
- A texts document translation and a converted page paragraph hold at most 16,384 characters
  (`MAX_TEXT_CHARS`).
- A text missing in `meta.language` warns. The game falls back along the registry order.

### Content names

A map names pack records by name, never by type id. Each space (`mapContentNames`, `content/names.ts`;
`contentNameSpaces` in `contract.json`) is format API from release 0.9.0: `tribes` (an animal's
species too), `monsters` (a monster's species), `jobs` (a trade's slug is its job's), `goods`, `vehicles`,
`buildings` (house types, in `houseType`), `experienceTracks` (`jobExperience` slugs), `palettes`
(`randompalette.ini` recipes), `landscape` (`[GfxLandscape]` EditNames), `patterns` (`GfxPattern`
EditNames, `ground.names`), `transitions` (`GfxPatternTransition` EditNames) and `materials` (a
pattern's smallest `GfxPattern` edit group).

- **A building** is named by four fields, on a unit and a `spawnBuilding` line alike
  (`script/building.ts`): `houseType`, a `buildings` slug; `set`, a building set of the pack
  ([DATA-PACK.md "Building sets"](../DATA-PACK.md#building-sets)); `variant`, held exactly when the
  look has one; `stage` 0..255, counted over the record levels that draw the look. Set and variant ids
  take no alias. Any seat may hold a look of any set.
- **A person** is named by who he is, never by a job (`script/identity.ts`), as the pack's people
  table answers it (`packages/data/src/people-table.ts`).

  | Field | Holds |
  | --- | --- |
  | `profession` | `civilian`, `soldier`, `hero`, or a trade: the slug of a job that is none of those, no animal's age and no vehicle's crew |
  | `hero` | the hero's name (`unarmed`, `siegfried`, `bjarni`, `hatschi`, `xena`); held exactly when the profession is `hero` |
  | `stage`, `sex` | a civilian's alone: `baby` or `child`, absent for a grown one; `female`, absent for a man |
  | `weapon` | a soldier's alone: the weapon good his people fights his class with, absent for the unarmed soldier. A unit holds it in `equipment.weapon` |
  | `tribe` | his people. Absent: the people of the seat he is made for, by the seat's `seats` row. A hero always names it |

  An **identity** is these fields without `tribe`; a **figure** is an identity with the optional
  `tribe`, or `{ species }` for a monster. A monster's species is the name the pack gives one form of a
  monster tribe ([DATA-PACK.md "Monster tribes"](../DATA-PACK.md#monster-tribes)).
- A content name holds 1..256 characters (`MAX_NAME_CHARS`).
- `chests` (`MapContentNames.chests`) is no space of its own: the `landscape` names a closed chest
  stands as ("Chests"), renamed with them.
- A name is never renamed or removed. A rename adds the old name to `CONTENT_NAME_ALIASES`
  (`content/aliases.ts`) and needs no format version: readers get current names (`validateMap` returns
  them), lowering writes them, the editor's next save writes every document, and a terrain dictionary
  then holding a name twice keeps it once, its lanes following.
- The real-content tier pins a hash of every name per space, of every set and of every look at each
  stage, and fails when one disappears without an alias.
- "Validation" stage 7 checks names against the running pack.

### Canonical form

A writer emits one form: equal content, equal bytes. A reader accepts any key order, whitespace and
lane width.

- Text: `JSON.stringify` indented by two spaces (`writeMapDocument`, `canonical.ts`), UTF-8 without
  byte order mark, no final line break. The same form holds on disk, in a zip, in the browser store,
  in generated content and for the editor document. Terrain lanes are base64 strings, so a lane stays
  on one line.
- Keys in schema order. Absent optional fields are left out, never `null`. `null` marks only an
  unfilled rule line or computer seat field ("Typed lines").
- Flags outside rule lines are written only as `true`, named for the exception (`active`, `visible`,
  `repeat`, `skip`, `neverDies`, `planOnly`, `sticky`, `once`, `frostBlows`, `holdsPlace`), as is a condition's `not`; `false` is
  refused. A rule line `flag` takes both values.
- Required lists are always written. Optional lists refused empty: `lobby.hidden`, `switchedOff`,
  `counters`, `sharedCounters`, a counter's `values`, a group's `palettes` and `trades`, a unit's `stock`, `experience` and `behavior`, and
  `equipment.misc`.
- Value defaults ("Defaults") are left out, as is an empty `civilians`.
- A person, vehicle, ban or figure of its seat's own people holds no `tribe`: one equal to the seat's
  is refused (`references.ownTribeNamed`), but a hero's. A grown civilian holds no `stage`, a man no
  `sex`, an unarmed soldier no weapon. A monster is a `monster` unit or a `{ species }` figure, never
  a person.
- Sets parse sorted: `seats`, `computer`, `lobby.offers` by seat; `lobby.hidden` ascending; a seat's
  `allowed`, `switchedOff`, `listing.types` and a `setParts` task's `parts` in schema order;
  `relations` by `from`, `to`; `relationFlags` by `kind`, `a`, `b`; mask names by bit. Id-keyed
  records ascend by number; language records as "Texts and languages". Other lists keep the author's
  order.
- Lanes at narrowest width, sets gap-coded, a `tints` of no cell, an `objects.tints`, an
  `objects.infinite` and a `roads.kinds` of no node left out; a stored tint is never the neutral
  `0x808080`, which an untinted cell or object is. `shade` and `roughness` hold
  only values differing from the computed ones, ascending (`laneExceptions`, `derive/`). A terrain
  document is canonical only as `encodeTerrain` (`terrain/decoded.ts`) writes its decoded lanes.
- Numbers are JSON integers; the format has no fractions.

A save byte-equal to the stored documents writes nothing. `identity.revision` and `identity.saved`
change only with a document. Fingerprints hash parsed documents; whitespace changes none.

### Defaults

An absent optional field's meaning belongs to the format, never to a game constant. `defaults.ts`
(`TERRAIN_DEFAULTS`, `SCRIPT_DEFAULTS`, `META_DEFAULTS`, `TEXTS_DEFAULTS`, `BRIEFING_DEFAULTS`) gives
every optional field one meaning:

| Meaning | Absence stands for | Lowering writes |
| --- | --- | --- |
| a value (`civilians.target` 80, a building's `stage` 0) | that value; written out is accepted too | the value |
| none | nothing: no name, label, cap, flag, entry or place | the game's form of nothing |
| own people | the people of the seat it stands on or is made for (`tribe` of a person, vehicle, ban or figure) | that seat's tribe |
| standard | the game's standard rules or the room (seat without idle post, room setting, a person's own hit points); only for fields that configure nothing, free to change in any release | |

- A default belongs to the format version. Changing one is a format change whose step writes the old
  value into maps that left the field out.
- `test/defaults.test.ts` fails for an optional field without an entry, and requires a
  script lowered with value defaults omitted to equal one with them written.

### Lengths

Every list and id-keyed record has a maximum; a longer one refuses the map unread at "Validation"
stage 4, which bounds a hostile document's cost. Bounds lie far past content maps and past what a
1500 x 1500 map uses:

| List | Longest | Most on a content map |
| --- | --- | --- |
| `places`, `groups`, `units`, `families`, `start.bans`, `texts` (`MAX_LONG_LIST_ENTRIES`) | 65,536 | 2,422 units |
| the rules of all folders together, a rule for each seat counted once per seat (`MAX_SCRIPT_RULES`); a rule's `conditions`, its `actions` (`MAX_RULE_LINES`) | 8,192; 512 each | 526 rules; 61 actions, 30 conditions |
| `meta.subMaps` | 256 | 4 |
| `buttons` (`MISSION_BUTTONS`) | 256 | |
| `questions` (`MISSION_QUESTIONS`) | 256 | 2..6 answers each |
| a name dictionary; `transitions.names` | 65,536; 10,922 | 927 patterns |
| `meta.assets`; `fish`; `victory`; a victory row's goods; a `combined` condition's conditions; a route's nodes | 512; 500; 19; 8; 10; 64 | |
| a language record | 16 | 7 |
| every other list (`MAX_LIST_ENTRIES`) | 4,096 | 242 blocks on a page |

- Every rule is judged on every pass, so these caps bound one pass's work; the game may further budget
  what a single pass does (how many units it places, how many lines it runs), and that budget is free
  to change.
- A reader stops checking a list after 8 failed entries (`MAX_REFUSED_ENTRIES`) and reports how many
  it checked. A uniqueness check names 8 repeats, then stops. Both live in `boundedLists`
  (`bounded.ts`), which every document schema uses.
- A `label` holds 1..256 characters. It is the author's name for a thing; the player never sees it and
  no check reads it.
- Other texts are bounded by the 128 MiB document cap. A finding cuts any text it carries to 300
  characters.

## Terrain document

Schema: `terrain/document.ts`, lanes `terrain/decoded.ts`.

| Field | Absent | Rule |
| --- | --- | --- |
| `width`, `height` | required | cells, 1..1500 |
| `materials` | required | editor-only `{ names, cells }`: the ground material at each cell's vertex (the corner `elevation` lifts) |
| `ground` | required | `{ names, a, b }`: pattern of each cell's top (`a`) and bottom (`b`) triangle |
| `transitions` | required | `{ names, layers: [{ a, b }, { a, b }] }`: two overlays per triangle, the first drawn over the second |
| `tints` | none: untinted | `{ cells: set, values }`: the tinted cells, each with its colour ("Tints") |
| `shade` | required | `{ cells: set, values }`: cells whose slope shade differs from the computed one |
| `roughness` | required | `{ nodes: set, values }`: nodes whose walking roughness differs from the computed one |
| `roads` | required | `{ nodes: set, kinds? }`: the road; a stored node no walker can stand on stays and is not laid |
| `roads.kinds` | none: every road stone | `{ names, nodes: set, values }`: the road kind of each road node not of the game's own stone road, by ground pattern (`overlay road earth`); a node off the road refuses the map. Only the ground draws it; how fast a kind walks is the game's to change, today every kind as the stone road. The kind belongs to the node: a road the game lays again there shows it, one laid elsewhere is stone |
| `objects` | required | `{ names, nodes: set, types, levels, owners: { nodes: set, seats }, tints?, infinite?, chests }`: one landscape object per node; `chests` is `{ hx, hy, contents }[]`, a set by node ("Chests") |
| `objects.tints` | none: no object tinted | `{ nodes: set, values }`: the colour each tinted object's picture is multiplied by, as the same colour multiplies the ground ("Tints"). Only the renderer reads it |
| `objects.infinite` | none: every deposit finite | `set` ⊆ `objects.nodes`: the mine deposit nodes whose stock does not deplete; ignored on non-deposit objects |
| `fish` | required | `{ hx, hy, count }[]`, at most 500, on the lattice, 1..30 fish; a swarm belongs to the water of the computed continent at its node |
| `picks` | required | editor-only `{ transitions: set }`: cells whose overlays the author picked by hand ([MAP-GROUND.md](MAP-GROUND.md)) |

| Lane | Values | Width a writer reaches |
| --- | --- | --- |
| `materials.cells`, `ground.a`, `ground.b` | index into its `names` | u8; u16 past 256 names |
| `transitions.layers[].a`, `.b` | 0 none; else `record * 6 + pair + 1`, `record` indexing `names`, `pair` 0..5 | u8 up to 42 records, then u16 |
| `elevation` | 0..255 | u8 |
| `shade.values`, `roughness.values` | shade 0..255; roughness 0..15 (`ROUGHNESS_MAX`) | u8 |
| `objects.types`, `objects.levels` | index into `objects.names`; level 1..255 | u8, u16 past 256 types; u8 |
| `objects.owners.seats` | seat 0..19; `owners.nodes` ⊆ `objects.nodes` | u8 |
| `tints.values`, `objects.tints.values` | a colour `0xRRGGBB`, never `0x808080`; `objects.tints.nodes` ⊆ `objects.nodes` | u32 for most colours |
| every set | gap-coded indexes | u32 or narrower |

- **Dictionaries** (`names`) hold each name once (a repeat refuses the map), none empty; limits in
  "Lengths". A reader keeps index lanes at u16. A writer keeps a dictionary as read, order and unused
  names included, and appends new names ("Fingerprints and saves").
- `TRANSITION_VARIANTS`, six corner variants per transition record, is fixed in format 1; the build
  checks the game's count matches.
- Missing from the pack: a `ground.names` or `objects.names` entry a lane uses refuses an editor or
  generator map at "Validation" stage 7 and warns on a converted original; unused names play no part.
  A missing transition record or material only warns: transitions only draw, and the game never reads
  `materials`.
- **`objects.levels`** means what the object's `[GfxLandscape]` class reads. A stage is a drawn state,
  counted from the lowest. Stage counts, `maxValency` and the chest table belong to the pack and
  engine.

  | Landscape class | `level` is | Valid |
  | --- | --- | --- |
  | growing plant (tree, bush, crop, herb) | growth stage; highest is full-grown | 1..stage count |
  | deposit or rock yielding a good | fill: `floor(units × level / stages)` of `maxValency` units, at least 1 | 1..stage count |
  | other object of several stages | the stage drawn | 1..stage count |
  | object of one stage | nothing | 1 |
  | goods pile | units lying there | 1..`maxValency` |
  | chest | nothing; its contents are its `objects.chests` entry | 1 |
  | wall or gate | condition 1..100, starting share of hit points; a damaged post stands lower | 1..100 |

  The loader checks 1..255 only; a level past a class's range draws the highest stage.
- **Tints** are colours `0xRRGGBB` (`TINT_COLOUR_MAX`): the lit ground, or an object's picture, is
  multiplied by each channel / 128, so `0x808080` (`NEUTRAL_TINT`) changes nothing and is never
  stored. A standing object is never brightened: a channel over 128 leaves it as drawn. An original
  map's tint numbers index the pack's `vertexcolors` table; conversion stores the colour of each, so a
  map does not depend on that table.
- **Chests**: `objects.chests` names the contents of each closed chest, one entry on the node of each
  object whose graphic is a chest kind's (`[GfxLandscape]` of the `chest_wooden` or `chest_magical`
  landscape type), none on another object. A chest without one, or laid by a `placeObject` line, still
  plays: it opens to what its level or size names, nothing for a number the table lacks, as a converted
  original keeps one. On any other map the validator warns of it (`terrain.chestWithoutContents`,
  `script.chestWithoutContents`). The names are the chest table (`CHEST_TYPES`,
  `packages/data/src/catalog/chest-types.ts`; `chestTypes` in `contract.json`), which also gives the
  original's number each lowers to; a row is added, never renamed, renumbered or removed. What a
  contents type hands out is the sim's (`packages/sim/src/systems/chests/contents.ts`); a magical chest
  holds more of the same goods.

  | Contents | Number | Hands out |
  | --- | --- | --- |
  | `smallNourishingPotion`, `largeNourishingPotion`, `smallStaminaPotion`, `largeStaminaPotion`, `smallHealingPotion`, `largeHealingPotion` | 1..6 | one potion |
  | `nourishingAmulet`, `staminaAmulet`, `strengthAmulet`, `defenseAmulet`, `precisionAmulet`, `windAmulet` | 7..12 | one amulet |
  | `empty` | 13 | nothing: for a chest whose rule pays |
  | `food`, `largeNourishingPotions`, `largeStaminaPotions`, `largeHealingPotions`, `chainMail`, `plateArmor`, `shoes` | 20..26 | a heap of the good |
  | `indulgence`, `anyHousePaper` | 50, 51 | a paper to place any house |
  | `towerPaper`, `templePaper`, `barracksPaper`, `warehousePaper`, `smallDwellingPaper`, `largeDwellingPaper` | 52..57 | a paper for that house |
  | `wellPaper`, `farmPaper`, `millPaper`, `bakeryPaper`, `headquartersPaper`, `schoolPaper` | 60..65 | a paper for that house |
  | `smithyPaperAndSmith`, `alchemistHut1PaperAndDruid`, `coinMintPaperAndCoinMaker`, `alchemistHut2PaperAndDruid`, `armoryPaperAndArmorer` | 70..74 | the house's paper, its worker and its production |
  | `wolves`, `catapult`, `civilians`, `women`, `swordsmen`, `archers`, `lions` | 90..96 | wolves, a catapult, three settlers of the kind, lions |
  | `nothing` | 100 | nothing, as `empty`; the original's second empty row, which campaign maps hold |

  Lowering writes the number into the chest's `TerrainObjects.levels` entry.
- **Bridges**: an object of the pack's `misc_bridges` edit group - plus the `ice bridge`, which the
  pack files in the dungeon's `xMissionCD_ice wall` group - walks across the build-blocking cells its
  walk-blocking parapet outline encloses, so its deck is walkable even over open water. The piers and
  abutment stonework the build block also covers outside the parapets stay unbuildable and, over
  water, unwalkable, so the deck never widens past the railings. The map need not paint walkable
  ground under a bridge. The deck itself takes no road, palisade or signpost: the crossing is the
  bridge, so such a command on a deck node is refused while the banks beside it keep all three.
- **Owners**: only walls and gates have one; the loader ignores others.
- **Roads** draw one of two texture variants per node by a fixed hash of the node.
- **`materials`** is required: the materials an author painted are authored data the ground bake does
  not keep, and the editor paints on with them. A writer without one infers it as the importer does:
  a vertex takes the highest-priority material of its six triangles ([MAP-GROUND.md](MAP-GROUND.md)).
  `road all` and `house all`, which no tool writes, stay valid.

### Stored and computed lanes

| Lane | Kind | Rule | Measured on the 179 content maps |
| --- | --- | --- | --- |
| ground, transitions, objects, elevation, tints, roads, fish | stored | authored, or baked by the editor ([MAP-GROUND.md](MAP-GROUND.md)) | |
| continents | computed at load, never stored | flood fill over nodes typed land, water or void by their touching triangles; neighbouring nodes of one type join, without the edge rule and the map frame; a region under 20 nodes is void (0); regions numbered from 1 in row-major order of their first node | same partition on 151 maps; 408 fish swarms on 18 maps that no fisher reached become fishable |
| brightness | computed at load; `shade` exceptions overwrite | with `h` the cell's height, `b` the height two rows below, `c` the height west of that, `w` the height west of its south-west neighbour: `d = 3 · (h − c) + b − w`, `s = 127 + trunc(3d / 2)`, `trunc` toward zero; shade `200 + trunc((s − 200) / 4)` above 200, `60 − trunc((60 − s) / 4)` below 60, else `s`, clamped to 4..255. 0 when a triangle at the vertex is logic type 0 or off the map, or a height read is off the map | exact on 129 of 130 owned `map.dat` files |
| roughness | computed at load from the continents; `roughness` exceptions overwrite | 0 off any continent; 1 on a road node; else the floor of the mean `moveresistance` (`trianglepatterntypes`) over touching triangles of the node's kind (walkable on land, water on water); a pattern the content lacks is land of resistance 0 | exact on 148 maps |

- The rules (`derive/`) are integer-only and deterministic: the simulation reads continents and
  roughness, and brightness must match byte for byte between editor and game. They read the pack's
  ground tables; a pack changing them changes every computed lane, while stored exceptions stay.
- The continent rule is format meaning: fishing, the computer player and `buildingOnLand` read it, and
  no map stores an exception. Changing it raises `MAP_FORMAT_VERSION`; the step adds a field naming an
  older map's rule, and the engine keeps that rule's code.
- The brightness and roughness rules are engine behavior a release may change with a note and no step.
  Exceptions stay absolute values.

## Script document

Schema: `script/document.ts`. Keys follow this order:

| Field | Absent | Rule |
| --- | --- | --- |
| `seats` | required | a set by seat ("Seats and the lobby") |
| `lobby` | none: no seat offers, none hidden, colors free | only on the main script of a map `listing.types` lists for multiplayer (`multiplayer` or `userMultiplayer`), which alone makes a map multiplayer; elsewhere refused (`fit.lobbyOffMultiplayer`) |
| `victory` | required | at most 19 rows |
| `relations` | required | `{ from, to, stance }`, a set; one row per `(from, to)`, `from ≠ to`; a pair without a row starts neutral |
| `relationFlags` | required | `{ kind, a, b }`, a set; `a < b`, one row per `(kind, a, b)` |
| `signals` | required | `{ id, label? }`: the id's `n` is the computer condition slot it raises |
| `tributes` | required | `{ id, label?, perSeat? }`: the id's `n` is the tribute's slot; `perSeat` in "Rules for each seat" |
| `counters` | none | `{ id, label?, start, values?, option?, perSeat? }`: a whole number of the rules, 32-bit signed, `start` when the map loads ("Rule semantics" 19). `perSeat` ("Rules for each seat") never stands beside `option`. `values`, `{ value, label }[]`, each value once, are the author's names of some of its values: the editor offers them, a rule stores the number, and the counter may hold any other. `option` lets the player pick the start ("Options of a map") |
| `sharedCounters` | none | the same under ids `sc<n>`: counters the main script and every sub-map's read and write ("Rule semantics" 19). Only on the main script; on a sub-map's refused (`identity.sharedOffMain`) |
| `buttons` | none | the buttons a rule shows a seat ("Buttons") |
| `questions` | none | the questions a rule asks a seat ("Questions") |
| `folders` | required | at least one ("Rules") |
| `computer` | required | a set by seat |
| `units` | required | placement order |
| `families` | required | `{ kind: 'couple', woman, man }` or `{ kind: 'child', child, mother }`, person unit ids |

- A team is a set of seats all `friend` both ways (`mapSeatRelations`, `packages/data/src/map-lobby.ts`);
  victory and shared vision read teams.
- Relation flag kinds: `locked` (stance cannot change), `hidden` (pair left out of the diplomacy
  window), `detailsHidden` (details hidden there).

### Buttons

A button is something a seat presses to make the rules act. A rule shows it to a seat (`showButton`),
the game lists it for that seat, and a press fires the rules that wait for it (`buttonPressed`,
"Rule semantics" 38). A sub-map's script has buttons of its own.

| Button field | Absent | Rule |
| --- | --- | --- |
| `id` | required | `bt<n>` |
| `label` | none | the author's name for it in the editor |
| `text` | required | its caption, a text of the map's texts |
| `hint` | none | a longer text its hover shows |
| `icon` | required | its picture, a name of `BUTTON_ICONS` (`packages/data/src/missions/buttons.ts`); a released name stays, a new one joins at the end |
| `pinned` | none | `true`: it also stands on the main screen's shortcut row |
| `once` | none | `true`: a press takes it away from the seat that pressed, until a rule shows it again |
| `cooldownSeconds` | none: no wait | 1..86,400: the seconds the seat that pressed waits before its next press |
| `shownAtStart` | none: hidden until a rule shows it | `true`: every seat holds it shown from the start, until a rule hides it |
| `cost` | none: a press is free | 1..4 of `{ good, amount }`, each good once: the goods an answered press takes from the pressing seat's houses, as a tribute is paid; a seat whose houses do not hold them all presses nothing |

A button without a `cost` is free. What else a button asks for is the rule's to judge, by its other
conditions.

### Questions

A question is something the map asks a seat: a rule asks it (`askQuestion`), the game opens it before
the player, and the answer the seat picks fires the rules that wait for it (`questionAnswered`, "Rule
semantics" 39). A sub-map's script has questions of its own.

| Question field | Absent | Rule |
| --- | --- | --- |
| `id` | required | `q<n>` |
| `label` | none | the author's name for it in the editor |
| `title` | required | its heading, a text of the map's texts |
| `text` | none | the longer text under the heading; its line breaks are kept, `**words**` read bold and `*words*` in italics within a line, as they do in an answer's `text` |
| `picture` | none | a picture asset of the map shown beside the words, such as the speaker's portrait |
| `answers` | required | 2..6 of `{ text, icon? }`: an answer's words, a text of the map's texts, and its picture, a name of `BUTTON_ICONS` |
| `computerAnswer` | none: a computer seat leaves the question open | 1..the number of answers: the answer a computer seat picks |

### Options of a map

A counter of the main script, own or shared, may hold `option`: `{ title, choices }`, where `title` and
each of 2 to 8 `choices: { value, title }[]` name a text of the map's texts and every value stands once.
The game's menu then shows the title and the choices before the map starts, opened at the choice equal to
`start`, else at the first, and the counter starts at the picked value. A game started past the menu starts
it at `start`. A map gives at most 16 options (`identity.tooManyOptions`); a sub-map gives none
(`identity.optionOffMain`), its shared counters arriving from the map that opened it.

### Seats and the lobby

A seat: `seat` 0..19, `control` (`'human' | 'computer' | 'none'`, `none` closed), `tribe`, `color`,
optional `name` and `shortName` (text ids) and `neverDies: true` (never counts as dead). `color` is one
of the 24 `PLAYER_COLOR_NAMES`, the original's ten first (`blue` .. `black`).

The lobby table sets up the seats of a multiplayer map (`listing.types`, "Meta document"): `offers`
(`{ seat, allowed, noIdle? }[]`, a set by seat, `allowed` in the order `human`, `computer`, `none`),
optional `hidden` (seats the lobby and map card leave out) and `fixedColors: true`. `noIdle: true` bars
an untaken seat from idling; it is ignored on a hidden seat and on a row that does not offer `human`,
or offers neither `computer` nor `none`.

The lobby reads `control` and the seat's `offers` row (`mapSlotEligibility`,
`packages/data/src/map-lobby.ts`):

| Question | Yes when |
| --- | --- |
| a person may take it | not closed and the row offers `human`; or no row and `control: 'human'` |
| the machine is allowed | the row offers `computer`, or there is no row |
| reserved for the map's computer („AI mapy”) | no person may take it, not closed, machine allowed. The engine's computer player plays it, plus its `computer` plan if any |
| an untaken person's seat may idle („Bezczynny”) | the row does not bar it (`noIdle`) |
| an untaken person's seat is computer-played („Komputer”) | `control: 'computer'` and machine allowed, or idling barred and machine allowed. Else it idles, or is absent („Brak”) where idling is barred; only the single-player lobby of a multiplayer map fills it with the computer when the machine is allowed |

The editor's control choices:

| Control | On | Written as | Lobby shows |
| --- | --- | --- | --- |
| Człowiek | Scenariusz | `control: 'human'`; no lobby table | the player's seat |
| Komputer | Scenariusz | `control: 'computer'`; no lobby table; no `computer` entry | „AI mapy” (engine's computer player) |
| Komputer | Potyczka | `control: 'computer'`, offers `['computer']`; no `computer` entry | „AI mapy” (engine's computer player) |
| AI mapy | both | as „Komputer”, plus a `computer` entry | „AI mapy” (the plan and the engine's player) |
| Wybiera pokój | Potyczka | `control: 'computer'`, offers `['human', 'computer', 'none']` | a person's seat; „Komputer” when untaken; „Brak” on the room's choice |
| Zamknięte | both | `control: 'none'` | absent |

Under „Wybiera pokój” the switches „Może nim grać komputer” and „Może wypaść z meczu” drop `computer`
and `none` from the row, and „Może stać bezczynnie” switched off writes `noIdle: true` while either of
them is on.

A `computer` entry stays with a seat whatever its control, and the editor shows it. On a seat not
reserved for the map's computer, its conditions and tasks run whenever the computer plays the seat (a
room's untaken seat), beside the engine's computer player; its `disabled`, `planOnly` and `switchedOff`
are read only on a reserved seat.

Any other combination shows as the first match of: Zamknięte; Bezczynny (not closed, no person, no
machine: idle; never written); AI mapy (reserved, with a `computer` entry); Komputer (reserved,
without); Człowiek (a person may take it; row absent or offering only `human`); Wybiera pokój (any
other seat a person may take).

### How a match ends

| Victory row `kind` | Fields | Holds for a seat when |
| --- | --- | --- |
| `goods` | `goods`: `{ good, amount }[]`, 1..8, amount 1..2147483647 | it holds the goods |
| `inhabitants` | `count` 1..2147483647; `soldiers: true` counts soldiers only | it has that many people |
| `wonByRule`, `lostByRule` | | a rule's `winMatch` or `loseMatch` named it |

- A multiplayer map plays by `victory`. The first row holding for a seat decides it for
  good. A seat that dies out loses. `winMatch` and `loseMatch` decide their seat with or without a
  `wonByRule` or `lostByRule` row.
- Last one standing: when no played rule (not `skip`) has `winMatch` and no row counts goods or
  inhabitants, once one of two or more seats is out (dead, or lost by a `loseMatch`), the remaining
  seats win if every pair is friends both ways. A `neverDies` seat is no rival. No map stores this
  default.
- Any other map, and every sub-map, ends by its rules and by seats dying out; `victory` rows warn
  (`script.victoryOffMultiplayer`). There a loss outranks a win: a seat a `winMatch` named still loses
  to a later `loseMatch` or by dying out.
- When a seat counts as dead is free to change.

### Places, groups, units

| Place `kind` | Id | Covers |
| --- | --- | --- |
| `point` | `p<n>` | the node `hx`, `hy` |
| `area` | `a<n>` | hexes within `range` (0..2147483647) of the node; 0 is the node alone |
| `square` | `sq<n>` | the square of half-side `range` nodes along each axis round the node; only `setWeather` reads it |
| `route` | `rt<n>` | the nodes `nodes` (2..64, each `hx`, `hy`) in walking order; a `sendGroup` line and a `patrol` task read it |

Place coordinates are 32-bit integers; a node off the lattice warns. A route holds its nodes inline
and neither follows a group nor differs by seat. A point or an area may hold
`follows` ("Places that move"), and `perSeat` with `seatNodes` ("Rules for each seat"). Rules and computer tasks name locations only through places. Pages and
weather rectangles hold nodes inline.

#### Places that move

A point or an area may hold `follows`, a group id: it then stands where that group stands, and its own
`hx` and `hy` are never read. `movePlace` puts a point or an area that follows no group where a group
stands when the line runs, and it stays there until the next `movePlace`; before the first it stands on
its own node. "Rule semantics" 34 says where a group stands. A computer plan takes neither
(`references.placeMoves`), nor does `movePlace` one that follows a group. Lowered, a line and a number
source keep the place's own node in their parameters, and `at` lists each place that moves: the
`params` its point stands in, and `{ kind: 'group', group, groupKind }` or `{ kind: 'moved', place }`.

#### Groups and units

| Group field | Rule |
| --- | --- |
| `id` | `gp<n>`, `gv<n>`, `gb<n>` or `ga<n>` by `kind`, each kind numbering apart as the game does: `n` is the game's mission object id, which the game also gives at run time (`personCount`, `groupPeopleInArea`, `regroupVehicles`). `n` is never 0, which rule fields say as an untagged group or `'none'`, nor 12345, which a count's `'keep'` lowers to |
| `kind` | `'people' \| 'vehicles' \| 'buildings' \| 'animals'`; a unit joins only a group of its kind |
| `name` | `people` only: carried by the group's first placed person |
| `palettes` | `people` only: `randompalette.ini` recipes laid on every member, placed or put in it by a `spawnPeople` line or task |
| `trades` | `buildings` only: `{ give: Goods, take: Goods }[]`, agreements its houses offer |
| `perSeat` | `true`: each seat has one such group ("Rules for each seat") |

A unit has `id`, `kind` (`building`, `person`, `monster`, `animal`, `vehicle`, `signpost`), `hx`, `hy` (on the
map), `seat` and the kind's fields (schema: `script/document.ts`). `Goods` is `{ good, amount }`, amount
1..2147483647; a `stock` holds one entry per good.

| Field | Kind | Absent | Rule |
| --- | --- | --- | --- |
| `houseType`, `set` | building | required | the house type and the building set of its look ("Content names"): the look's pack record gives graphics, level and the people the house belongs to |
| `variant` | building | none | the look's variant id; held exactly when the look has one |
| `stage` | building | 0 | the look's stage; above 0 only on a look with several stages |
| `conditionPct` | building | none: full | 1..99: starts at `floor(pool × conditionPct / 100)` hit points (at least 1), marked damaged, smoking and burning by that share; ignored by a finished vehicle house |
| `hitpoints` | building | standard: its type's | 1..1000000, its own pool in place of its type's, which the building hitpoint rule sizes; a change of its people keeps it, an upgrade or a script line that sets another type gives it that type's. Ignored by a type without hit points and by a finished vehicle house |
| `noUpgrade` | building | none | `true`: it stays at its tier; neither its owner nor a computer seat upgrades it, and its panel says why. A script line that sets its level still does, and it stays held there |
| `noStockLimit` | building | none | `true`: each good its type stores fills to 100000 instead of its slot; it takes no other good. It stays through an upgrade; its `stock` lines are not clamped |
| `profession`, `hero`, `stage`, `sex` | person | `profession` required | who he is ("Content names") |
| `tribe` | person, vehicle | own people | the people of another tribe than the seat's; a hero always holds it. A vehicle's is the tribe whose look it is drawn in |
| `noPeople` | person | none | `true`: no identity, `tribe`, equipment, home or work; placed idle in tribe 0, drawn nowhere, counted as an adult man of his seat, as the original places a nameless `sethuman` ([MISSIONS.md](MISSIONS.md)) |
| `species` | monster | required | a monster species ("Content names"). A monster joins a `people` group and holds only `behavior`, `hitpoints`, `scalePct` and `frostBlows` beside it: no home, work, vehicle, experience, equipment or family |
| `behavior` | person, monster, animal | none | trait names ("Masks") |
| `home`, `work` | person | none | building units. Original behavior: a home takes him only with room for his family, a workplace only if it employs his trade and has a free post; a misfit attaches nothing |
| `crews` | person | none | `{ vehicle, inside?: true }`: his vehicle, aboard with `inside` |
| `experience` | person | none | `{ track, amount 1..2147483647 }[]`; `track` a `jobExperience` slug, `fight` (his one fight counter, `amount` at most 100, `FIGHT_EXPERIENCE_FULL`) or `catapult` (a commander's aim) |
| `gathers` | person | none: every good his trade may harvest | a good, the original's `setproducedgood`: a flag gatherer not posted to a workplace harvests only it. Approximation: ignored otherwise, also where the original names a workshop's product (`shoes`, `sword_short`) |
| `equipment` | person | none | `{ weapon?, armor?, boots?, tool?, misc? }`, `misc` 1..4 carried goods. `weapon` is a soldier's alone: he holds the good, which plays him as its class, and stores the soldier's job. The job he is played as must allow each other slot (`mayStartWith`, `packages/sim/src/systems/spawn/start-equipment.ts`): a grown non-hero man what his trade may wear, a hero only carried goods that work without needs, women and children nothing |
| `hitpoints` | person, monster | standard: his people's | 1..1000000, his own pool; he starts full and heals to it |
| `scalePct` | person, monster | none: full | 50..200, never 100; changes only look and picking box about his feet |
| `frostBlows` | person, monster | none | `true`: his damaging blows and shots chill what they hit ("Rule semantics" 32) |
| `seat` | animal | required | a seat, or `'wild'` |
| `species` | animal | required | animal tribe slug; also a tribe without a living record (butterflies), drawn and never simulated |
| `holdsPlace` | animal | none | `true`: a wild animal stands on its own point; ignored on one a seat owns ("Rule semantics" 48) |

- `hitpoints` and `scalePct` on a baby or a child (`mayTakeOwnBody`) refuse the map
  (`contentNames.unfitBody`). Bounds are shared with `opennorthland.json` `people`
  (`packages/data/src/schema/actors/body.ts`).
- **Order.** The world build creates units kind by kind (buildings, vehicles, persons and monsters
  as one kind, animals, signposts), each in `units` order; entity ids and spawn random draws follow
  it.
- **A seat's start** is its first `building` whose house record is the headquarters (building id
  `headquarters` in the IR), else its first unit; without units, none. The camera opens on the seat's
  people (`mapStartFocus`, `packages/world/src/game/map/start.ts`).

#### Masks

`behavior` and `chestContents` are name sets, written in bit order. The person trait, animal trait and
chest contents names and their bits are in `script/masks.ts` and `contract.json` (`masks`); [MISSIONS.md](MISSIONS.md) "Human behaviour flags" says what each bit does. Lowering writes
the original's bits.

- An unnamed bit is written `bit<n>`, `n` 0..31, kept and lowered as is. `bit<n>` reads for every bit
  and parses to the bit's name where one exists. A bit named twice is refused.
- Our own flags never take a free bit; they become named fields, as a person's `frostBlows`.
- The one named building trait, set by `setBuildingBehavior`, is bit 0, `indestructible`.

### Start

- `papers`: `{ seat, kind }` per starting paper, in hand-out order. The game spends the placing kinds on
  a placement and only lists the others. Codes are the format's own (`PAPER_KIND_CODES`, `script/document.ts`):

  | `kind` | Name field | Lowered code |
  | --- | --- | --- |
  | `indulgence` | | 1 |
  | `placeAny` | | 2 |
  | `placeHouse`, `placeStockedHouse`, `buildPermit` | `houseType` | 3, 4, 5 |
  | `learnPermit` | a profession: `profession`, `hero`, `stage`, `sex` ("Content names"), never a weapon; a soldier's permits the soldier's one job | 6 |
  | `producePermit` | `good` | 7 |

- `bans`: `{ seat, tribe?, kind }`, `kind` `profession`, `houseType` or `good`. A house type or a good
  is the slug in the field of that name; a profession is an identity without a weapon. While the seat
  plays `tribe`, its own people where the row names none, it may not learn, build or make it. A ban
  may name a profession its tribe does not offer. A ban of the `soldier` bans the soldier's one job,
  whatever weapon he would hold. No row allows; rules lift bans (`allowProfession`, `allowHouseType`,
  `allowGood`).
- `weather`: `{ kind: 'rain' | 'snow' | 'sand', min, max, density }`, corner nodes as 32-bit integers,
  `density` 0..10000 = full (`MAP_WEATHER_DENSITY_FULL`).

### Rules

A folder is `{ id, label?, rules }`, one level deep; run order concatenates the folders' rules.

| Rule field | Absent | Rule |
| --- | --- | --- |
| `seats` | none: the rule runs once | the seats the rule runs for, a set, each with a rule of its own ("Rules for each seat") |
| `active` | none: off | on at the start |
| `visible` | none | listed among mission goals |
| `objective` | none: lists nothing | text it is listed by |
| `objectiveCounter` | none | counter whose live value the objective's first `%d` prints in the mission goals list |
| `objectiveCountdown` | none | `{ seconds }`, 1..2147483647: the time left of it since the rule's activation, which the objective's first `%t` prints ("Rule semantics" 23) |
| `objectiveSeat` | none: every seat | the one seat whose mission goals list the rule, or `'thisSeat'` in a rule for each seat; a viewer of no seat reads every seat's |
| `require` | required | `'all' \| 'any' \| 'half' \| 'none'` ("Rule semantics" 6) |
| `conditions`, `actions` | required | judged, run in list order |
| `repeat` | none | switches itself on again as its last action |
| `skip` | none | runs as a rule that does nothing |

- **Repeat**: the world build appends the self switch-on; it is never stored as a line.
- **Interval and pause**: a repeating rule has one time condition, a `timePassed` without `not`. One
  that is the last but not the only condition is the pause („nie częściej niż co”); otherwise the first
  is the interval. Either paces repeats only under `require: 'all'`. No field marks it. A repeating rule
  with neither a time condition nor a `buttonPressed` or `questionAnswered` without `not`, which paces it
  by the presses or answers,
  warns (`script.repeatWithoutTime`).
- **Skip** lowers to an empty rule (inactive, invisible, no lines, `any` of no conditions), so other
  rules keep their index. It never fires, also when a rule switches it on, and never holds for a
  `ruleHolds` or `ruleLastHeld` that names it. A `never` condition under `require: 'all'` differs: the
  rule never fires, but its conditions are judged and other rules may read it.

### Rules for each seat

A rule with `seats` is one rule for every seat it lists: the game runs it once per seat, each run a rule
of its own with its own switch, activation and last judging ("Rule semantics" 35). In such a rule a
seat field of a line, of a number source or `objectiveSeat` may hold `'thisSeat'`, the seat the run
is for; in a rule that runs once it is refused (`references.thisSeatOutside`).

A counter, a group, a tribute, a point or an area with `perSeat: true` is one thing for every seat a
rule runs for, a unit placed in a group each seat has one of stands on, or a place holds a node for
(`ownerSeats`, `script/seats.ts`); a seat of the roster none of them names has none. A line of a rule
for each seat names it by its one id and reads and writes the one of the run's seat.

| Thing | Each seat's |
| --- | --- |
| counter | starts at `start`; it gives no `option` |
| group | holds the placed units of that seat which name the group; its `name`, `palettes` and `trades` hold for every seat's |
| tribute | takes a slot of its own, so a map holds at most 40 tributes counted once per seat (`fit.tooManyTributes`) |
| point, area | stands on the node its `seatNodes` row gives the seat (`{ seat, hx, hy }[]`, a set by seat, only beside `perSeat`), else on the place's own; one that `follows` a group each seat has one of follows the seat's own, and `movePlace` moves the seat's own |

What each seat has one of is named only where a seat is given: by a line or the `objectiveCounter` of
a rule for each seat, by a placed unit of a seat (never a wild animal), by a place each seat has one of
that follows it, and by a computer plan, which names its own seat's. Elsewhere it is refused
(`references.perSeatOutside`): a rule that runs once, a place that is one place, a page.

A line that names a rule for each seat means the run of its own seat, where the rule runs for that
seat: so does a computer plan's `switchOnRule`. Where it does not, or in a rule that runs once,
an action that names a rule (`switchOnRule`, `switchOffRule`, `runRuleActions`, `setRuleVisible`) and a list of rules mean every seat's run, in the order of its seats, while a condition
(`ruleActive`, `ruleHolds`, `ruleLastHeld`) and a plan's `switchOnRule` are refused
(`references.seatRuleAmbiguous`).

The rules and tributes of a seat nobody plays run as any other: "Rule semantics" 12 says what placing
for it and handing to it do.

### Typed lines

A condition or action is `{ kind, ...fields }`. The kinds and their fields in written order are in
`contract.json` (`lines`) and in `GOAL_FIELDS` and `RESULT_FIELDS` of `script/lines.ts`;
`script/line-kinds.ts` maps each kind to the original goal or result ([MISSIONS.md](MISSIONS.md)
"Goals", "Results").

- Every field of a kind is written, neutral values too (`[]`, `'none'`, `false`), but a field with a
  default, left out while it holds it (`stage: buildingStage = 0`, `sharePct: share = 100`), and the two fields a line holds
  or leaves out and never `null`: `spawnBuilding`'s `variant` (`variant?: buildingVariant`) and
  `spawnVehicle`'s `tribe`, absent for the people of the line's seat.
- An unfilled field holds `null`: the editor saves it, the loader refuses it at "References"
  (`references.emptyField`). Deleting a seat, place, group, page, text, tribute, signal, counter, question or
  button nulls the fields naming it, and a deleted counter leaves no `objectiveCounter`. A deleted rule leaves
  a list of rules that names it, which holds `null` once it names none.
- Every kind except `never`, `equipPeople`, `setPeopleMaxHitpoints`, `setPeopleScale`,
  `setPeopleFightExperience`, `counterIs`, `chance`, `groupHealthAtMost`, `peopleCarryEquipment`,
  `seatDefenceless`, `seatBuildingRevealed`, `seatNearBuildings`, `setCounter`, `addToCounter`,
  `showInfoCounter`, `showInfoCountdown`, `showNotice`, `highlightControl`, `highlightBuilding`,
  `highlightPeople`, `clearHighlights`, `switchOnRandomRules`, `runRuleActions`, `damagePeopleInArea`,
  `damagePeople`, `killPeople`, `dressPeople`, `healPeopleInAreaBy`, `healPeople`,
  `setPeopleBehaviorInArea`, `repairBuildings`, `setBuildingHitpoints`, `setVehicleHitpoints`,
  `spawnFish`, `removeFishInArea`, `playMusic`, `replacePeopleWeapon`, `setSeatLootless`,
  `setDarkness`, `applyEffectInArea`, `applyEffectToPeople`, `setPeopleFrostBlows`, `playVideo`,
  `removeObjectType`, `revealAreaFor`, `limitSight`, `fixCamera`, `unfixCamera`, `buttonPressed`,
  `showButton`, `hideButton`, `lockButton`, `unlockButton`, `questionAnswered`, `askQuestion`,
  `closeQuestion`, `sendAnimals` and `setAnimalsHoldPlace` stands for an original goal or result (`groupPeopleInArea` for
  two), `setAreaMarkers` but for its `fireCircle` style, and `sendGroup` for one of ours where its
  `destination` names a route.
  `CloseMap` has no kind (`RESULTS_NOT_RUN`).
- A condition of any kind may carry `not: true` after its kind (`CONDITION_MODIFIERS`, `contract.json`
  `lines.conditionModifiers`): it holds where its kind's answer fails ("Rule semantics" 18). Lowering
  marks the goal `negated`.
- A kind of several goals or results lowers to the first one its line's values pick (`GOAL_PICKS`,
  `RESULT_PICKS`): by a field no goal or result reads, by a named form or value of a field, or by the
  kind of group a field names. A line lowers to the first pick its values match, which may be a twin
  the game runs alike rather than the opcode its source spelled: `SetHumanX` of one person lowers as
  `SetHuman`, an imported-only `SetHumanBehaviourFlag` as `SetImportHumanFlag`, `NumberOfAnimals` of
  player 20 as `CheckNumberOfWildAnimals`. `groupNear` of a people group near a vehicles group runs `FindHumansByVehicles` with
  its two groups the other way round; a group of a kind no goal or result reads is refused at
  "References" (`references.wrongKind`). `removeObjectsInArea` of `objects: 'all'` lowers its `range` plus one, so every removal
  clears the circle its area draws ([MISSIONS.md](MISSIONS.md) result 69). An alias is only imported:
  `groupPeopleInArea` lowers as `ChangeHumanObjectIdInArea` and is imported from
  `ChangeMissionIdOfHumanInRange` too.
- A parameter the game does not read has no field and lowers as 0 (`unreadParams`): `selectPerson`
  stores no flag, and its group alone decides what it does ([MISSIONS.md](MISSIONS.md) result 63):
  the first of the untagged people is selected and followed, a group's first person only followed.
- A condition is a statement, subject first; counting ones end in `Count` (heads, things) or `Amount`
  (goods), then `InArea`. An action is an order, verb first; set and clear is `set<Thing><State>` with
  a boolean named as the state. No kind is both.
- A group a line reads is named by its kind (`people`, `vehicles`, `buildings`) or `group` where the
  kind picks the goal or result; the group a line puts what it makes, counts or renumbers into is
  `into`. A seat a line hands something to or acts toward is `to`, one it comes from `from`.
- `buildingOnLand` and `peopleOnLand` read the computed continent at their `point`.

Value types (`LINE_VALUES`, `script/lines.ts`). A field named as its type alone (`area`) holds that type:

| Type | Holds | Lowered |
| --- | --- | --- |
| `seat`; `wildSeat`; `everySeat` | seat 0..19; or `'wild'`, the owner of wild animals; or `'every'`; each also `'thisSeat'` in a rule for each seat ("Rules for each seat") | the seat; named forms 20; `'thisSeat'` the seat of the run |
| `countedSeat` | seat 0..19; `'own'`, the seat that reads the line; `'enemies'`, every seat at enemy stance with it; or `'thisSeat'` in a rule for each seat | the seat, or `'enemies'`; nothing for `'own'`; `'thisSeat'` the seat of the run |
| `tribe`, `vehicleType`, `good`, `houseType` | content slug; a `species` field holds a `tribe` that has an animal record | type id, joined at load |
| `figure` | a figure ("Content names"): `{ species }`, or an identity with `tribe`, absent for the people of the line's first seat | the tribe and the job of the profession, with `weapon`, `stage`, `female` and `hero` beside it; a line that makes a monster, the tribe and its species alone; a line that permits, discovers or asks of a profession, the tribe and the job a ban of the identity names |
| `identity` | an identity ("Content names"), a person of whatever people | the job of the profession, with `weapon`, `stage`, `female` and `hero` beside it |
| `building`, `buildingSet`, `buildingVariant`, `buildingStage` | a building's `houseType`, `set`, `variant` (the one field a line may leave out) and `stage` ("Content names") | the look's house type, the tribe of its record and the record level its stage stands at |
| `landscape` | `[GfxLandscape]` EditName | |
| `point`; `pointOrClear`; `pointOrAnywhere`; `pointOrEverywhere` | point id; or `'clear'` (removes a marker); or `'anywhere'` (a random free place); or `'everywhere'` (a sound with no place) | its node; `'anywhere'` picks the result that reads none; `'everywhere'` leaves the point out |
| `area`; `areaOrWholeMap` | area id; or `'wholeMap'`, the whole map (for `revealArea`, the only way to reveal everything) | node and range |
| `square` | square id | node and range |
| `route` | route id | its nodes in order, as the points of the march |
| `pointOrRoute` | point id or route id | a point's node, or a route's nodes in order; the kind of place picks the result |
| `routeEnd` | `'stay'`, `'loop'` or `'backAndForth'` | itself |
| `movedPlace` | id of a point or an area that follows no group | its index in `places` |
| `people`, `vehicles`, `buildings`, `animals` | group id, or the untagged group of the kind: `'untaggedPeople'`, `'untaggedVehicles'`, `'untaggedBuildings'`, `'untaggedAnimals'` ("Rule semantics" 12) | group number; 0 |
| `group` | group id, or untagged group, of a kind the field takes (`LineField.groups`) | group number; its kind picks the goal or result |
| `namedGroup` | group id of any kind, never an untagged group | group number, its kind as `groupKind` |
| `newPeople`, `newVehicles`, `newBuildings`, `newAnimals` | group id receiving what the line makes, counts or renumbers, or `'none'`: no group, removed from any | group number; 0 |
| `newPeopleOrKeep`, `newVehiclesOrKeep`, `newBuildingsOrKeep` | as `newPeople`, `newVehicles`, `newBuildings`, or `'keep'`: count without regrouping | 12345 for `'keep'` |
| `buildingsOrNone` | buildings group id, `'untaggedBuildings'`, or `'none'`: no building spared | group number; 0; `'none'` picks the result that spares none |
| `rule`, `text`, `page`, `tribute`, `signal` | id | rule index in run order; the id's `n` |
| `textOrNone` | text id, or `'none'`: no such text | the id's `n`; nothing for `'none'` |
| `rules` | 1..4,096 rule ids, each once ("Validation" stage 5) | their indexes in run order, in the list's order |
| `button` | id of a button of the script | its place among the script's buttons, from 0 |
| `question` | id of a question of the script | its place among the script's questions, from 0 |
| `questionAnswer` | 1..6, an answer by its place among the question's answers; one past them is refused (`references.dangling`) | its place, from 0 |
| `counter` | id of a counter of the script, or of a shared one | its place among the shared counters, then the script's own, from 0 |
| `counterValue` | 32-bit signed, or a number read from the map ("Numbers read from the map") | the number; 0 beside `live` |
| `sourcedCount` | a `count`, or a number read from the map, which counts as none below 0 | the number; 0 beside `live` |
| `counterComparison` | `'atLeast' \| 'atMost' \| 'equal'` | the name |
| `counterOperation` | `'add' \| 'subtract' \| 'multiply' \| 'divide'` | `operation`, the name; nothing for `'add'` |
| `map`; `separateMap` | sub-map id or `{ campaign, mission }`; only the pair, 32-bit integers, `campaign` never 2147483647 | "World build" |
| `stance` | `'friend' \| 'neutral' \| 'enemy'` | the state |
| `personTraits`, `animalTraits`, `chestContents` | name list, possibly empty ("Masks") | the mask |
| `palettes` | `randompalette.ini` recipe names, laid in order as a people group's `palettes`; empty for a person's own look | the names |
| `buildingTrait` | one building trait name or `bit<n>` | bit 0..31 |
| `flag` | `true` or `false` | the flag |
| `seconds`, `range`, `count` | 0..2147483647 | |
| `minSeconds` | 0..2147483647, at most the line's `seconds`; 0 is no fewest | `minSeconds`, the number; nothing for 0 |
| `atLeastOne` | 1..2147483647 ("Rule semantics" 15) | |
| `integer` | 32-bit signed | |
| `limit` | 1..2147483647 or `'all'` | `'all'` 0 |
| `weather` | `'rain' \| 'snow'` | flag, true for snow |
| `casualtyTally` | `'peopleLost' \| 'soldiersLost' \| 'peopleKilled'` | picks the goal |
| `casualtySince` | `'start' \| 'activation'` | `sinceActivation: true` for `'activation'`; nothing for `'start'` |
| `musicPlay` | `'loop' \| 'once'` | `once: true` for `'once'`; nothing for `'loop'` |
| `markerStyle` | `'plain' \| 'magicCircle' \| 'fireCircle'` | picks the result |
| `removalObjects` | `'all' \| 'blockers' \| 'waves' \| 'smoke' \| 'fogAndWaterfalls' \| 'fireAndSmoke'` | picks the result |
| `density` | 0..10000 in steps of 100 (the game reads whole hundredths); 0 clears | divided by 100 |
| `landscapeSize` | 0..255; 0 clears the point | |
| `marker`, `infoLine` | 0..9, 0..11 | |
| `tint` | a colour as `'#rrggbb'`, lowercase ("Tints"); `'#808080'` takes the tint off | its `0xRRGGBB` value |
| `film` | 0..15 (`CAMPAIGN_FILM_SLOTS - 1`) | |
| `overlay` | 0..9 (`HOUSE_LANDSCAPE_OVERLAY_SLOTS - 1`): the slot number of the house graphic's `gfxoverlaylandscape` lines in the pack, a key the pack owns as it owns a slug | |
| `sound` | a name of `LOGIC_SOUND_NAMES` (`packages/data/src/missions/sounds.ts`): the tail of a `logicdefines.inc` sound define in camelCase, `'horn'` for `..._HORN`; or `{ recording }`, an asset id of an `audio/ogg` asset of the map ("Assets") | its code, 1..119; a recording its place, from 0, among the map's recordings in `meta.assets` order (`recordingIds`), as the parameter `recording` in place of the code |
| `music` | a name of `MAP_MUSIC_NAMES`, as `listing.music`; `{ recording }`, an `audio/ogg` asset of the map; or `'mapMusic'`, the music the map or sub-map lists | `{ kind: 'piece', music }`, `{ kind: 'recording', recording }` by its place as a sound's, or `{ kind: 'listed' }` |
| `mapFilm` | an asset id of a `video/webm` asset of the map ("Assets"); a campaign's film is `film` | its place, from 0, among the map's films in `meta.assets` order (`filmIds`) |
| `uiControl` | a name of `UI_CONTROLS` (`packages/data/src/missions/ui-controls.ts`): a button of the beam, a tool of the construction window, the orders medallion of the settler or group panel or an order of the ring | the name |
| `animalAge` | `'adult' \| 'young'` | the job `adult_animal` or `baby_animal` |
| `chestType` | a name of the chest table (`CHEST_TYPES`), as a terrain chest's `contents` | its number |
| `personHitpoints`; `personScale` | a person's own pool and drawn size, a placed person's `hitpoints` and `scalePct` bounds, or a number read from the map; `personScale` also takes 100, his look's own size | the number; 0 beside `live` |
| `fightPoints` | points of a person's one fight counter, 0..100 (`FIGHT_EXPERIENCE_FULL`), or a number read from the map; a placed person's `fight` experience counts the same points | the number; 0 beside `live` |
| `chance` | 1..100 (`CHANCE_MAX_PCT`), percent | |
| `healthShare` | 1..100 (`HEALTH_SHARE_MAX_PCT`), percent of a unit's full hit points | |
| `healthComparison` | `'atMost' \| 'below'` | `comparison`, the name; nothing for `'atMost'` |
| `memberQuantifier` | `'some' \| 'every'` | `every: true` for `'every'`; nothing for `'some'` |
| `share` | 1..100 (`SHARE_WHOLE_PCT`), percent of a group's members, each drawn alone; 100 is the whole group | nothing for 100 |
| `darkness` | 0..100 (`FULL_DARKNESS_PCT`), percent of the way from the map's own light to a full night | |
| `hitpointUnit` | `'points' \| 'percent'`: hit points, or a share in percent of each target's full hit points; in `'percent'` the line's hit points field (`HITPOINT_QUANTITIES`) holds 1..100 (`HEALTH_SHARE_MAX_PCT`), in `'points'` its own value's bounds | `percent: true` for `'percent'`; nothing for `'points'` |
| `fishCount` | 1..300 (`FISH_PER_LINE_MAX`, ten full swarms) | |
| `effect` | `'frost'` (`SCRIPT_EFFECTS`, `packages/data/src/missions/opcodes.ts`) | the name |
| `effectShare` | 1..100 (`HEALTH_SHARE_MAX_PCT`), percent of a full effect | |

#### Numbers read from the map

A `counterValue`, `sourcedCount`, `personHitpoints`, `personScale` or `fightPoints` field may hold a
number source in place of a number: `{ kind,
...fields }`, every field written, an unfilled one `null` (`NumberSource`, `script/numbers.ts`;
`contract.json` `lines.numberSources`).

| Kind | Fields | Reads |
| --- | --- | --- |
| `counter` | `counter` | the counter's value |
| `people`, `soldiers`, `civilians` | `seat`, `area` | the seat's living people there, as `showInfoPersonCountInArea`, `soldierCountInArea` and `civilianCountInArea` count them |
| `peopleLost`, `soldiersLost`, `peopleKilled` | `seat` | the seat's casualty tally since the match started, as `casualtyCount` with that `tally` reads it |
| `goods` | `seat`, `area`, `good` | units of the good there, as `goodsAmountInArea` counts them |
| `buildings` | `seat`, `area`, `houseType` | finished houses of the type there |
| `vehicles` | `seat`, `area`, `vehicleType` | vehicles of the type there |
| `animals` | `seat` (or `'wild'`), `area`, `species` | animals of the species there |
| `group` | `group` | the group's living members, of any kind; an untagged group is none |

`area` is an area id or `'wholeMap'`. The number is read once as its line is judged or run ("Rule
semantics" 33). A computer plan holds written numbers alone. Lowered, the line's parameter holds 0 and
`live` gives the parameter by name its source, with a group's kind as `groupKind`.

Named forms (the untagged groups, `'none'`, `'keep'`, `'wholeMap'`, `'clear'`, `'anywhere'`) are never numbers or places
with special coordinates: an `area` of range 0 or on the first row reveals that area, and a marker
sent to node (0, 0) stands there. Original behavior: the original says both with zeros.

Fields with a meaning their name does not give:

| Kind | Field | Holds |
| --- | --- | --- |
| `tradedGoodsAmount` | `seat`, `from` | seat whose traders took goods; seat they took them from |
| `seatBuildingRevealed` | `seat`, `owner` | seat that discovers; seat whose buildings it discovers ("Rule semantics" 46) |
| `seatNearBuildings` | `seat`, `owner` | seat whose people and vehicles come near; seat whose buildings they come near ("Rule semantics" 47) |
| `setStance`, `stanceIs` | `from`, `to` | seat whose stance it is; seat it is toward |
| `openTribute` | `from`, `to` | payer; payee |
| `showPage` | `current`, `seat` | page becomes the one the book opens on; who is shown the page, absent `'every'` ("Rule semantics" 11) |
| `casualtyCount` | `tally`, `since` | people of the seat who died, its soldiers who died, or people it killed; counted from the start or since the rule's last switch on ("Rule semantics" 20) |
| `counterIs`, `setCounter`, `addToCounter` | `value`, `amount` | what the counter is compared with or set to; what `operation` adds, takes away, multiplies or divides by, of either sign |
| `addToCounter` | `operation` | what the line does with `amount`: adds it, takes it away, or multiplies or divides the counter by it; absent `'add'` ("Rule semantics" 19) |
| `switchOnRandomRules` | `count` | how many of `rules` it switches on ("Rule semantics" 22) |
| `randomTimePassed` | `minSeconds` | the fewest seconds the time draws, up to `seconds`; absent 0, a draw from half of `seconds` ("Rule semantics" 8) |
| `set*Behavior`, `setStorySign`, `setAreaMarkers` | `active`, `placed` | state after the line; false removes |
| `setAreaMarkers` | `step`, `style` | every which ring step takes a marker; plain markers, a magic circle or a ring of fire |
| `damageBuildingsInArea` | `except`, `unit` | buildings group the damage spares; `amount` in points or percent ("Rule semantics" 24) |
| `damagePeopleInArea`, `damagePeople`, `healPeopleInAreaBy`, `healPeople`, `repairBuildings` | `amount`, `unit` | hit points taken or given, in points or percent |
| `healPeopleInAreaBy`, `healPeople` | `beyondFull` | whether the heal goes past full hit points ("Rule semantics" 24) |
| `setPeopleBehaviorInArea` | `seconds` | how long the behaviour holds; absent or 0 for good ("Rule semantics" 37) |
| `sendAnimals` | `area` | where the animals go, its centre, and how far they roam from it, its range ("Rule semantics" 41) |
| `setAnimalsHoldPlace` | `active` | state after the line; false lets the animals roam again ("Rule semantics" 48) |
| `sendGroup` | `destination`, `fromEnd`, `atEnd`, `peaceful` | `destination` is the point the group goes to, or the route it marches along; along a route, `fromEnd` (absent `false`) starts from its last node and `atEnd` (absent `'stay'`) is what the group does at the last node it comes to ("Rule semantics" 43). A line whose `destination` names a point, or nothing yet, leaves both out and is refused with either set. With `peaceful` (absent `false`) the group only walks or drives and nobody attacks what he meets on the way; a vehicle sent to a point never attacks on the way, and its line lowers without it |
| `setBuildingHitpoints`, `setVehicleHitpoints` | `value`, `unit` | hit points each member is set to, in points or percent of full |
| `groupHealthAtMost` | `healthPct`, `comparison` | the share of full hit points the group's weakest living member is at most, or with `'below'` less than; absent `'atMost'` ("Rule semantics" 25) |
| `peopleCarryEquipment` | `good`, `members` | the equipment good asked for; whether some living member carries it or every one, absent `'some'` ("Rule semantics" 44) |
| `equipPeople` | `sharePct` | the chance each member who could take the good gets it ("Rule semantics" 30) |
| `replacePeopleWeapon` | `weapon`, `newWeapon` | the weapon good a member fights with; the fresh one he takes up instead |
| `setSeatLootless` | `lootless` | state after the line; false lets the seat's fallen drop their goods again |
| `setDarkness` | `darknessPct` | how far the whole world's light falls toward a full night ("Rule semantics" 31); 0 lifts it |
| `applyEffectInArea`, `applyEffectToPeople` | `effect`, `amountPct` | what is laid on each person; how much of a full effect ("Rule semantics" 32) |
| `setPeopleFrostBlows` | `active` | state after the line; false takes the frost blows away |
| `showNotice` | `title`, `description` | the notice's first line; its second line, or `'none'` |
| `buttonPressed` | `button`, `seat` | the button; the seat whose press the condition waits for |
| `showButton`, `hideButton` | `button`, `seat` | the button; the seat that gets or loses it, or `'every'` |
| `lockButton`, `unlockButton` | `button`, `seat`, `text` | the button; the seat whose press it refuses or takes again, or `'every'`; `lockButton` alone: the reason its hover gives, or `'none'` |
| `questionAnswered` | `question`, `answer`, `seat` | the question; the answer by its place among the question's answers, from 1; the seat whose answer the condition waits for |
| `askQuestion`, `closeQuestion` | `question`, `seat` | the question; the seat asked, or the seat it is taken back from unanswered, or `'every'` |
| `highlightControl`, `highlightBuilding`, `highlightPeople` | `text` | the bubble beside the highlighted control or over the group, or `'none'` |
| `showInfoCountdown` | `seconds` | the time `%t` counts down from, from when the action ran |
| `revealAreaFor` | `seconds` | how long the area stays in sight, from when the action ran ("Rule semantics" 36) |
| `limitSight` | `seat`, `range` | the seat whose eyes the line limits, or `'every'`; the most hexes each of its eyes sees, or `'normal'`: each its own ("Rule semantics" 42) |
| `fixCamera` | `seconds` | how long the view stays held, from when the action ran, up to the next pass; 0 holds it until an `unfixCamera` ("Rule semantics" 38) |
| `addGoodsInArea`, `removeGoodsInArea` | `housesFirst` | to or from the seat's houses first; `seat` matters only then |
| `allowProfession`, `discoverProfession`, `professionDiscovered` | `figure` | one job of one tribe, the job a ban of the identity names: a soldier is the soldier's one job, and a figure here naming a weapon refuses the map (`fit.armedProfessionLine`); a hero his own job; a woman or a child the job of the stage and sex |
| `personCount`, `workerCount`, `peopleHaveProfession` | `identity` | one exact job: a soldier with a weapon is the soldiers played as its class, one without a weapon the unarmed soldier alone; a monster counts as the job its species is played as |
| `placeObject` | `size`, `force` | size, 0 clears the point; replace what stands there |
| `placeChest` | `object`, `contents`, `force` | a closed chest's graphic; what it hands out; as `placeObject` |
| `tintArea` | `landOnly` | tint the land cells alone |
| `endMapWithFilm` | `film` | number of the campaign's film it ends with |
| `playSound` | `sound`, `seat`, `point` | the logic sound the pack's sound bank plays a group of clips for, or a recording of the map; who hears it, absent `'every'`; `'everywhere'` plays it with no place ("Rule semantics" 29) |
| `playMusic` | `play` | the music plays from then on, or one pass before the music heard before plays on; absent is `'loop'` ("Rule semantics" 29) |
| `playVideo` | `seat`, `film` | who watches, or `'every'`; the map's film they watch with its subtitles ("Rule semantics" 11) |
| `setBuildingOverlay` | `overlay` | the house's overlay slot |
| info line actions | `secondNumber` | what the text's second `%d` prints ("Rule semantics" 16) |
| counting `showInfo*` | `countedSeat` | whose units the line counts, absent `'own'` ("Rule semantics" 16) |

**Adding to a kind.** A field a later version adds is optional, with a default reproducing the old
behavior (`AddedField`, `ADDED_FIELDS` in `script/lines.ts`: `casualtyCount`'s `since`, default
`'start'`; `damageBuildingsInArea`'s `unit`, default `'points'`; `playSound`'s and `showPage`'s
`seat`, default `'every'`; the counting `showInfo*` lines' `countedSeat`, default `'own'`;
`addToCounter`'s `operation`, default `'add'`; `groupHealthAtMost`'s `comparison`, default `'atMost'`; `randomTimePassed`'s `minSeconds`, default 0; `sendGroup`'s `peaceful`, default `false`). An imported original line never holds it and reads as the default. The writer omits it at its default; `null` still means unfilled. An older line is byte for
byte a line of the later version.

### Rule semantics

A map may rely on every clause in every later release; changing one is a format change whose step
writes the old behavior into older maps ("Migration"). What the clauses leave open, including every
approximation [MISSIONS.md](MISSIONS.md) marks, is free to change. Each kind keeps the meaning
MISSIONS.md's goal and result tables give.

1. **Clock and passes.** The rule clock reads 1 on the first live tick and counts game ticks, 12 a
   second; saves keep it. A pass runs on that tick and whenever the clock is a multiple of 36 (every
   3 seconds), never otherwise.
2. **Times.** `timePassed` of `n` seconds holds from clock activation + `12 × n`; its rule fires on the
   next pass. Every time of a line counts game seconds, which are real seconds at game speed ×1. From the start: clock 36 for 2 seconds, 72 for 3.
3. **Order.** A pass visits rules in run order, reads each switch on arrival, and runs a rule's actions
   before visiting the next. A rule switched on by an earlier rule is judged in the same pass, by a
   later rule in the next.
4. **Firing.** A holding rule is switched off, runs its actions in order, then `repeat` switches it on
   (a new activation). Without `repeat` it fires once unless switched on again. `runRuleActions` runs
   the named rule's actions at once, in its own place, as actions of the rule that holds it: it judges
   none of the named rule's conditions, leaves its switch and activation alone and leaves out its last
   action where that switches the named rule itself on, as `repeat` does. It runs nothing when it names a rule whose actions are running already, the firing rule
   included, when it would nest more than 8 runs deep below the firing rule, or past the pass's 1024th
   run.
5. **Conditions.** Each visit judges every condition in order, even after the verdict is decided; no
   verdict carries over. `personCount`, `buildingCount` and `vehicleCount` put what they count `into`
   its group, take it out of every group at `'none'` and leave its groups at `'keep'`;
   `randomTimePassed` and `ruleHolds` act per clauses 8 and 9.
6. **`require`.** `all`: every condition. `any`: at least one. `half`: at least half, rounded up.
   `none`: none. Without conditions, `all`, `half` and `none` hold, `any` does not.
   The condition kind `never` is one false condition: a `require: 'none'` rule of `never` conditions
   fires.
7. **Activation** is the clock at the last off-to-on switch: 1 if on from the start, 0 if never on.
   Switching on a rule already on restarts no time.
8. **`randomTimePassed` of `n` seconds** draws whole seconds from `h` to `2h − 1`, `h = floor(n / 2)`,
   from the match's seeded generator and holds once they have passed since activation; `n` < 2 holds
   at once. With `minSeconds` above 0 it draws whole seconds from `minSeconds` to `n`, both included.
   The draw stays until its time passes; the next judging draws anew. Which time a seed draws is free
   to change.
9. **Reading other rules.** `ruleHolds` judges the named rule's conditions anew per probe, whatever its
   switch and with every judging effect, and holds when its `require` does; it never fires that rule.
   `ruleLastHeld` applies the named rule's `require` to its last judged conditions, so it stays true
   after that rule fired until the next judging; a never-judged rule counts every condition false.
   `ruleActive` reads the switch.
10. **Unknown answers.** A condition the game cannot judge (data the map lacks; a `ruleHolds` loop; a
    `ruleHolds` probe nested more than 8 deep below the judged rule, or past the pass's 1024th probe)
    is neither true nor false, with `not` too. A rule fires only when its known conditions decide
    `require` regardless: one known true condition fires `any`; one unknown holds back `all` or
    `none`. `ruleLastHeld` stays unknown.
11. **What ends a pass.** `showPage` and `playVideo` end the pass after their rule's remaining actions,
    whichever seat they address. A page opens for that seat alone, or for every seat, and joins the pages
    its mission book keeps; with `current` the book of that seat opens on it from then on, a page for
    every seat taking the seats' own away. A viewer of no seat reads every seat's pages.
    `switchOffAllRules` switches every rule off, its own included; its remaining actions still run.
    `travelToMap` and `returnToMainMap` act after the pass: an end beats any start; the last start wins.
12. **Groups and seats.** An action on a group without living members does nothing. `groupGone`
    holds while its group has no living member, even if never filled. An untagged group is every unit of
    its kind never given a group, of every seat, whatever seat the line names (Original behavior: a line
    compares the unit's group number with its own, 0 for a unit never given one). Placing for, or
    handing to, an unplayed seat does nothing.
13. **The first of a group.** One member (`namePerson`, `selectPerson`, the vehicle `embarkPeople`
    fills, a group's `name`, a briefing person view) or a capped number (clause 14) is taken in arrival
    order: placed units in `units` order, then rule placements in placing order.
14. **Caps per line.** 1000 people moved (`teleportPeople`, `teleportSeatFromArea`), 1000 vehicles moved
    (`teleportSeatFromArea`), 50 vehicles removed (`removeVehiclesCapped`), 500 people placed
    (`spawnPeople`, one run of a computer seat's `spawnPeople` task), 100 buildings damaged
    (`damageBuildingsInArea`), 10 levels changed (`setBuildingLevel`), 50 animals handed over
    (`transferAnimalsInArea`, `limit: 'all'` = 50), 300 fish added (`spawnFish`, `fishCount`). A
    tribute demands at most 5 goods; a sixth does nothing.
15. **Counting conditions** hold when the tally reaches `count` or `amount`. `personCount`,
    `buildingCount`, `vehicleCount`, `inhabitantCount`, `soldierCount`, `housedCount`, `workerCount`,
    `animalCount` and `animalCountInArea` take `count` ≥ 1 (Original behavior: they
    need one match even when asked for none). Asked for 0, `goodsAmountInGroup` still needs one group
    member, and `goodsAmount` one seat building that
    can hold the good. Every other counting condition holds at once.
16. **Info line texts.** In `showInfoText`, counting `showInfo*` and `showInfoCounter` texts, the first
    `%d` prints the live count, or the counter's live value, the second `secondNumber`; `showInfoText`
    and `showInfoCountdown` print 0 for both. A rule's `objectiveCounter` prints the counter's live value
    at the first `%d` of its objective in the mission goals list. The first `%t` of a `showInfoCountdown`
    text or of an objective with `objectiveCountdown` prints a countdown (clause 23). Everything else
    prints as written. A counting line counts the units of its `countedSeat`: the seat that reads it,
    one seat, or the sum over the seats at enemy stance with its reader, either way, as the stances
    stand when it is read; `showInfoGoodsAmountInArea` counts the goods on the ground once beside the
    houses of each. The count reaches units its reader cannot see.
17. **Every kind runs** and is promised alike, including kinds no converted original uses.
18. **`not`** turns a condition's known answer round. Its judging effects happen as without it: a
    count puts what it counts into its group, `randomTimePassed` and `chance` draw. A negated
    `timePassed` is no time condition: it is neither interval nor pause.
19. **Counters** start at `start` when the script loads and are saved with the game. `setCounter` sets
    one, `addToCounter` adds `amount` to it, takes it away, or multiplies or divides it by `amount` as its
    `operation` says, `counterIs` compares it. A quotient rounds down, toward the lower whole number, and
    dividing by 0 leaves the counter as it was. A result past the 32-bit ends stops at them instead of
    wrapping. A rule later in a pass reads what an earlier one wrote (clause 3). A shared counter starts at
    `start` when the main map loads. A sub-map starts with the value it holds at the end of the pass
    that travels there, whatever line of that pass wrote it, and hands its value back when it returns:
    the map it returns to reads it from its next pass on. This holds at every depth, also through a
    sub-map whose rules never name the counter. A sub-map played again starts with the values it was
    entered with. A sub-map opened by itself starts from `start`, and a separate map shares nothing.
20. **A tally since activation.** `casualtyCount` with `since: 'activation'` counts only what its tally
    gained since the rule's activation (clause 7); a rule never switched on counts from the start.
21. **`chance` of `n`** holds `n` times in a hundred: each judging draws once from the match's seeded
    generator, each `ruleHolds` probe of its rule too (clause 9). Which answer a seed draws is free to
    change.
22. **`switchOnRandomRules`** switches on `count` of its listed rules, each at most once, drawing each
    from the match's seeded generator among those not drawn yet; at least as many as it lists switches
    every one on without a draw, and more than it lists warns (`script.randomCountPastRules`). A rule already on restarts nothing (clause 7). Which rules a seed draws
    is free to change.
23. **Countdowns** print the game time left as `mm:ss`, `h:mm:ss` from an hour on, a part second as a
    whole one, and stay at `00:00` once it ran out. An objective's runs from its rule's activation
    (clause 7), so it reaches `00:00` on the clock its `timePassed` of the same seconds holds from;
    while the rule was never switched on it shows its whole time. A `showInfoCountdown` line's runs from
    the pass that set it.
24. **Hit points.** `percent` is of each target's full hit points: a line that takes or gives them
    (`damageBuildingsInArea`, `damagePeopleInArea`, `damagePeople`, `healPeopleInAreaBy`, `healPeople`,
    `repairBuildings`) rounds the share up, so `n` lines of `100 / n` take or give a whole pool; one
    that sets them (`setBuildingHitpoints`, `setVehicleHitpoints`) rounds it down.
    `damageBuildingsInArea` floors at 0 and a house at 0 is razed, in either unit. `damagePeopleInArea`
    and `damagePeople` wound as a blow does: a person at 0 dies as a fallen one, counted among his
    seat's losses and nobody's kills; an invulnerable person, a child and one aboard a vehicle take
    nothing. `killPeople` brings every member it reaches to 0 and spares nobody: no draught is drunk,
    and an invulnerable person, a child and one aboard, found where his vehicle stands, die as a fallen
    one does, one aboard leaving no bones or gear. `repairBuildings` stops at full, and so do
    `healPeopleInAreaBy` and `healPeople` without `beyondFull`; with it they stop at the most a temple's
    blessing raises a person to, his full hit points and half again. A heal never takes away hit points
    a person holds past it, and `healPeopleInAreaBy` does not reach one aboard a vehicle. A set line
    leaves each member between 1 and full, so it never destroys; `setPeopleMaxHitpoints` likewise takes
    no pool below 1. `repairBuildings`, the set lines and `groupHealthAtMost` leave out a building still
    rising to its first level, whose hit points its build gives; an upgrade site counts.
25. **`groupHealthAtMost`** holds while some living member of its group has at most `healthPct` percent
    of its full hit points, which is its weakest member having so; with `comparison: 'below'` less than
    that, so below 100 holds for any member that has taken damage. An empty or wholly dead group does
    not hold (`groupGone` says that).
26. **Fish.** `spawnFish` fills the swarms already within its area first, in the order they were made,
    each up to 30, then lays new swarms of up to 30 on the area's water nodes that hold none, nearest
    its node first; a land node takes none, and what finds no room is lost. No swarm is laid while the
    world holds 500. Its swarms are fished, fed and grow as the terrain's own (`fish`).
    `removeFishInArea` empties every swarm within its area, as fishing one out does. Which node a swarm
    is laid on among nodes of one distance is free to change.
27. **`showNotice`** shows its notice in the middle of the screen once, to its seat or every seat; a
    save keeps no notice. `highlightControl` and `highlightBuilding` make a
    control, or a building's card in the construction window, pulse for their seat or every seat while it
    is on screen, and `highlightPeople` sets the screen marker's arrows over each human of the group as
    it stands when the line runs, at most 12, following them as they walk; `clearHighlights` takes the
    seat's own away (`every` takes all); a save keeps them.
28. **A computer plan's `switchOnRule`** switches its rule on outside a pass, on the tick the plan acts:
    its activation (clause 7) is the clock of that tick, a since-activation tally counts from then
    (clause 20), and the first pass after that tick judges it. A rule already on restarts nothing.
29. **Map audio.** `playSound` plays its game sound or recording once for its seat or every seat: from
    its point, heard as the world's sounds are while the point is on screen, or alike everywhere. A
    viewer of no seat hears every seat's. `playMusic` sets the music its seat, or every seat, hears from then on,
    whatever music the player picked in the settings; a choice for every seat takes the seats' own
    away, and a seat without a choice hears the one for every seat, else what the map or sub-map
    lists. `mapMusic` plays that listed music again under the player's choice. A save keeps the
    choices; a recording loops with a short fade and a breath between its passes. With `play: 'once'`
    the music plays one pass over what the seat hears, which plays on after it; it changes no choice,
    and a save keeps nothing of it, as of a sound. `mapMusic` played once on a map that lists no
    music plays nothing.
30. **Gear.** `equipPeople` with a `sharePct` below 100 draws once from the match's seeded generator for
    each living member who could take the good, in arrival order (clause 13), and gives it where the
    draw falls within the share; at 100 every such member gets it and nothing is drawn. Which members a
    seed draws is free to change. `replacePeopleWeapon` gives each living member whose weapon is
    `weapon` a fresh `newWeapon`, taken up as at a store: his class follows it, his stance and its anchor
    stay, the old weapon is gone. A man posted to a tower keeps his weapon, since each post of a tower
    takes one bow class and another class would take him off it, and a hero keeps the arms of his class.
    Neither line touches a person with
    the hero glow (`glows`), who keeps what the map placed him with. `setSeatLootless` with
    `lootless: true` makes a fallen person of its seat drop nothing of what he wore or carried, until a
    line sets it false; a save keeps it.
31. **`setDarkness`** darkens the whole world's light for every seat, `darknessPct` of the way from the
    map's own light, its whole-map tint included, to a full night, until another `setDarkness` changes
    it; a save keeps it. It never brightens: a map already as dark keeps its own darkness. It changes no
    tint: `tintArea`'s colours stay on the ground under it. At 100 the night lamps burn as at a scripted
    night; each change fades over three seconds of game time. How a level looks is free to change.
32. **Frost.** `applyEffectInArea` adds `amountPct` percent of a full frost to each living person of
    its seat, or of every seat, within its area as the line runs, and `applyEffectToPeople` to each
    living member of its group; 100 freezes a person solid at once. A person aboard a vehicle and one
    already frozen take none. Frost slows a person's walking,
    striking and working the more of it he holds, holds him in ice for a while once full, and melts by
    itself. A person with `frostBlows` chills what his damaging blows and shots hit, by the share of the
    target's full hit points the blow takes; a carried good that chills alike adds nothing to it.
    `setPeopleFrostBlows` gives it to each living member of its group, or takes it away; a save keeps
    it. How much frost slows, how long the ice holds, how fast frost melts and how much a blow chills
    are free to change.
33. **A number read from the map** is read as its line is judged or run, after every earlier line of
    the pass (clause 3), and holds for that line alone: what the line changes does not change it. A
    line that hands out or makes a number below none does nothing. A person's hit points, size or
    fight points read past the bounds of their field count as the nearest bound.
34. **A place that moves** is read as its line is judged or run, as a number is (clause 33). A group
    stands where its member longest on the map stands; one aboard a vehicle or a ship stands where the
    carrier does. While no member of the group stands on the map, a condition that names the place does
    not hold, so the same condition under `not` does, an action that names it does nothing, and `movePlace` leaves its place where it was. What
    a line made or set at a place stays there when the place moves on. A save keeps where `movePlace`
    put each place.
35. **A rule for each seat** is as many rules as it lists seats, standing where it stands in run order,
    one after another in ascending order of seat. Each is switched, judged and fired alone, with its own
    activation (clause 7), last judging (clause 9), random draws and since-activation tally (clause 20),
    and its `repeat` switches itself on. What each seat has one of is as many things, each read and
    written alone. Which counter place, group number, tribute slot and rule index the game gives each
    is free to change.
36. **`revealAreaFor`** shows its seat, and every seat sharing its vision, the cells within its area
    as an own eye standing there would, for `seconds` of game time from when the line runs. Under fog
    of war the ground then falls back to explored at the fog's next refresh, unless an eye or
    `revealArea` still covers it. Without fog of war ground once seen stays in sight, so there the line
    reveals for good as `revealArea` does; with fog off it does nothing. A save keeps the time left.
    How often the fog refreshes is free to change.
37. **A timed behaviour.** `setPeopleBehaviorInArea` sets or clears its traits on each living person of
    its seat, or of every seat, within its area as the line runs, and leaves his group alone; one aboard
    a vehicle is not reached. With `seconds` above 0, each trait the line changed goes back at the first
    pass at least that long after it ran (clause 2), to what it was before the first timed line still
    pending on it: a later timed line on the same trait keeps it until the later one runs out, and any
    line that sets the trait for good, a `setPeopleBehavior` or `setSeatPeopleBehavior` included, keeps
    what it wrote. A save keeps what is pending.
38. **A button** is held by each seat on its own, in two things each changed alone: whether the seat
    holds it shown (hidden at the start unless it says `shownAtStart`; `showButton`, `hideButton`) and
    whether it is locked (`lockButton`, `unlockButton`), so a locked button a seat does not hold stays
    hidden. A seat presses only a button it holds shown and unlocked, once the seconds of its
    `cooldownSeconds` have passed since its last answered press and while its houses hold the
    button's `cost`. On the tick of the press, without
    waiting for the next judging of the rules, the rules that are switched on and hold a
    `buttonPressed` of that button and that seat are judged in run order, and those that hold fire as
    in any judging, a page or a film one of them shows holding back none of the others; no other rule
    is judged then. `buttonPressed` holds in that judging alone and in no other, so a press nothing
    waited for is lost, and a rule that asks for more than the press fires only when the rest holds as
    the button is pressed. Where a rule fired, a `once` button leaves the seat, unless one of those
    rules showed it again, the wait of `cooldownSeconds` starts, and the `cost` leaves the seat's
    houses after those rules ran; a press no rule answered spends none of the three. One judging is of one act, so a rule
    where every condition must hold and two of them wait for an act never fires. A computer seat presses nothing. A save keeps what each seat holds and when it may press
    again.
39. **A question** a rule asks a seat (`askQuestion`) stays open for that seat until the seat picks one
    of its answers; asking a seat a question it has open changes nothing, and a seat may have several
    open. An answer closes the question. Then, on the tick of the answer, the rules that are switched on
    and hold a `questionAnswered` of that question, answer and seat are judged as the rules of a press
    are (clause 38), and `questionAnswered` holds in that judging alone. A computer seat picks the
    question's `computerAnswer` at the next judging of the rules, and leaves a question that names none
    open. `closeQuestion` takes an open question back unanswered, and an answer sent for it after that
    is lost. A save keeps the questions each seat has open.
40. **A held camera.** `fixCamera` moves its seat's view, or every seat's, to its point as `moveCamera`
    does and holds it there at the zoom it had: no pan, zoom, minimap click or other camera line moves it
    until the first pass at least `seconds` of game time after the line ran (clause 2), before that
    pass's rules run, or for 0 until an `unfixCamera` frees it. A later `fixCamera`
    for the same seat replaces the hold; one for every seat, and `unfixCamera` for every seat, replaces
    each seat's own. `unfixCamera` for one seat frees it from a hold of every seat too; a seat's own hold
    that runs out leaves it to the hold of every seat. A viewer of no seat keeps the hold of every seat.
    A save keeps the holds and the time left.
41. **`sendAnimals`** binds each living wild animal of its group to its area from the line on, a range
    under 3 counting as 3: the herd walks into the area at once, unless a fight or a flight holds an
    animal, and from then on no walk its grazing starts ends farther from the area's centre than its
    range, however far its species roams; nor does the area drift away from buildings as a wild range
    does. A fight or a flight may carry an animal out, and it walks back before it eats. A herd holds
    only animals bound alike, so the line takes its animals out of any herd they share with others and
    they form herds of their own. An animal bred in the herd is bound as its leader is, a later
    `sendAnimals` binds the group anew, and one to the same area and range changes nothing. An animal a
    seat owns is not reached. A herd too large for its area may stand up to 2 points past its edge as its
    members step apart, and an area with no ground the herd can reach leaves it standing where it is. A
    save keeps the binding.
42. **`limitSight`** shrinks the sight of every eye of its seat, or of every seat, its people,
    buildings and vehicles alike, to at most `range` hexes, an eye that sees less keeping its own,
    from the fog's next refresh until a later `limitSight` for the seat changes it; `normal` gives
    each eye its own sight back. What else the seat explores at once, around where a shot lands or a
    catch came from, is limited alike. The seat still sees what the eyes of allies sharing its vision
    see, and `revealArea` and `revealAreaFor` still show their areas. Its people on foot spot and
    attack enemies as far as before, unseen ones included, while archers on a ship's deck and war
    machines aim only at what the seat sees, its people keep watch only for enemies it sees, and only
    enemies it sees keep it from building near them. Under fog of war the ground out of the shrunken
    sight falls back to explored; without fog of war ground once seen stays in sight, so there the
    line only limits what the seat explores next; with fog off it does nothing. A save keeps the
    limits. How often the fog refreshes is free to change.
43. **`sendGroup` along a route** (`destination` names a route) sends each living person, or each vehicle, of
    its group through the nodes of the route in order, or from the last to the first with `fromEnd`.
    Each member marches on its own and remembers the node it goes to: it counts as there within 6
    hexes of it and sets out for the next, the game finding the way between two nodes. A node no way
    leads to is passed by, and a route with no node a member can reach ends its march. At the last
    node, `stay` ends the march; `loop` goes on to the first node and round again; `backAndForth`
    turns and takes the route back, again and again. The line run again leaves a member on the same
    march (the same nodes in the same order, `atEnd` and `peaceful`) where it is and starts the
    others, so a new wave into the group does not call the earlier one back; with `stay`, a member
    that took the route to its end is not sent again. Any other order to a member ends its march, and
    so does a teleport. A save keeps where each member is on the route.
    - A person: a fighter attacks what he meets as on a `sendGroup` to a point and walks on to the
      same node afterwards; so does anyone who fled or ate. With `peaceful` a fighter walks each leg as
      a civilian does. With `stay` the group stands in formation round the last node as after a
      `sendGroup` to a point, and a person something took off his place there walks back to it when
      the line runs again. A person a ship is setting ashore walks to the first node he would walk to
      and no farther.
    - A vehicle drives each leg as on a `sendGroup` to a point; a siege vehicle drives it as an
      attack-move, shooting at what it meets and driving on after, unless the line is `peaceful`. A
      ship takes a route whose nodes lie on water. A vehicle nobody commands is refused its first leg
      with the goto's note and marches no further, and one carried aboard a ship is not sent.
    - Animals are not sent.
44. **`peopleCarryEquipment`** holds while some living member of its people group carries `good` in his
    equipment: in the slot its equip category names, any misc place for mead, a draught or an amulet.
    With `members: 'every'` each living member must carry it. A group with no living member holds
    neither way, and nobody carries a good no slot takes. A person who wears nothing carries nothing.
45. **`seatDefenceless`** holds while its seat owns no building whose type can be put in defence mode
    (`canEnableDefenceMode`, read from `houses.ini`'s `logicCanEnableDefenceMode`: the headquarters,
    barracks and towers of the standard content). A foundation still rising to its first level is no
    such building yet; one being upgraded still stands as the building it was.
46. **`seatBuildingRevealed`** holds while some building of `owner`, a construction site included,
    stands on a point `seat`'s own sight has reached, in sight now or not. Unlike `groupRevealed`,
    terrain known from the start reveals nothing until `seat`'s sight reaches the building; with fog
    off every building is revealed.
47. **`seatNearBuildings`** holds while a person or vehicle of `seat`, a passenger where his carrier
    stands, is within `range` hexes of a building of `owner`, a construction site included, measured to
    the building's own node as `groupNear` measures a building.
48. **A held place.** A wild animal placed with `holdsPlace`, or given it by `setAnimalsHoldPlace`, stands
    on its own point: where it was placed or where its range was when the line ran, moved by a later
    `sendAnimals` to that area's centre. It eats the grass under it and walks nowhere else; a fight or a
    flight may carry it off, and it walks straight back. It joins no herd and leads none, so it bears no
    young. Holders placed together part once: one beside its point where another holder holds its own
    place keeps the spot it stepped aside to, and of holders waiting beside one point the earliest placed
    walks in first. A point has eight such spots around it, so of more than nine holders on one point the
    rest stand stacked on it. A point no animal may stand on, such as one a building, a doorway or a tree covers,
    moves to where the animal stands once it stands on ground it may keep. `setAnimalsHoldPlace` with
    `false` lets each animal of its group roam again and look for a herd. An animal a seat owns never
    holds its place: the field is ignored on it, and the line does not reach it. A save keeps it.

### Computer seats

A computer seat is the plan its computer player runs beside its own play (`script/computer.ts`):

| Field | Absent | Rule |
| --- | --- | --- |
| `disabled` | none | neither plan nor computer player runs: the seat stands still, builds nothing, runs no task |
| `planOnly` | none | computer player off; only the plan's tasks run, keeping what stands |
| `switchedOff` | none | computer player parts that are off, a set |
| `civilians` | value `{ target: 80 }` | `target` 0..2147483647 (`FORMAT_AI_UNIT_LIMIT`): civilian men the plan breeds towards; `cap` 1..2147483647, absent none: people it stops at. Counts only while the plan breeds: not `disabled`, and `planOnly` or `homeExpansion` off |
| `idleArea` | standard | where idle soldiers stand. Absent: the plan posts them at the seat's center while the military part is off; the computer posts them while it runs |
| `conditions`, `tasks` | required | what the plan watches; what it wants done |

Each switch promises what the computer player stops doing while neither `disabled` nor `planOnly` is
set; a new part falls under a switch or gets a new one, on by default. `houseUpgrade` gates nothing
and has no switch. A `setParts` task turns switches on or off during the match, over `switchedOff`.

| Switch | While off |
| --- | --- |
| `collectResources` | it only staffs standing buildings; the game refills the stores |
| `guideBuild` | no signposts |
| `homeExpansion` | the plan founds families, by `civilians` |
| `houseBuild` | it only rebuilds razed buildings and walls |
| `military` | soldiers stand at their post and run only the tasks |
| `roadBuild` | no roads |

- Times are seconds, 0..360000; lowering writes ticks, 12 a second. Lowering writes `combined.require`
  as `all` 1, `any` 2, `not` 3, `either` 4; `orders` as `MILITARY_MODE_*` in listed order from 0; an
  absent `houseType` as 0.
- Unfilled or pointing at a deleted place, condition, counter or rule, a task's `condition`, `area`,
  `rally`, `point`, `landAt` or `rule`, a `combined` entry, a delay's `of`, a condition's `area` or `counter`, or
  `idleArea` is `null`, refused at "References"; so is a `patrol`'s `route`.
- A condition has an `id` `c<n>`, unique per seat; `n` is the slot the game addresses it by. `sticky:
  true` keeps it held once it held. A condition reference (`AiRef`) holds a condition's id, the signal
  a `signalRaised` condition of the seat waits for, `'always'` or `'never'`.
- Always sticky: `always`, `timeSinceStart`, `randomTimeSinceStart`, `seatDiedOut`, `seatAttacked`
  (the attacked-by mark never clears). Never: `signalRaised`, `timerCycle`.
- A kind named like a rule kind names its fields alike. `always`, `stanceIs`, `seatAttacked`,
  `goodsAmount`, `inhabitantCount` (`count` ≥ 1), `counterIs` and `seatDefenceless` read as the rule
  kinds do; `seatMet`, `soldierCount` and `casualtyCount` read differently (below); the `spawnPeople`
  and `setStance` tasks act for the plan's own seat, `spawnPeople` placing people with no `behavior`.
  `timeSinceStart` counts from map start.

Conditions whose meaning the names do not give:

| `kind` | Holds |
| --- | --- |
| `timerCycle` | after `delaySeconds`, alternately for `onSeconds`, then not for `offSeconds` |
| `randomTimeSinceStart` | from a time after map start drawn once, uniformly from `minSeconds` to `maxSeconds`, both included; `minSeconds` is at most `maxSeconds` |
| `combined` | `require` over `conditions` (AiRef): `all`, `any`, `not` the one, `either` exactly one of two. `not` takes 1 condition, `either` 2, others 1..10 |
| `delayedChange` | `delaySeconds` after condition `of` last turned on (off with `onDeactivation`); never before a change |
| `someoneInArea`, `buildingInArea` | while a person or building (of `houseType`, absent for all) of `seat` stands in `area`, of any other seat for `'others'`; filtered by `enemiesOnly`, `soldiersOnly`, `finishedOnly` |
| `seatDiedOut` | once `seat` has no person left, women and children included. The rule kind `seatDefeated` reads the match's defeat instead |
| `soldierCount` | while `seat` fields at least `count` (≥ 1) soldiers, heroes among them |
| `seatMet` | once `seer` has met `seen` under fog of war; never for a seat itself or with fog off, where the rule kind holds at once |
| `casualtyCount` | while `seat`'s `tally` (`peopleLost`, `soldiersLost`, `peopleKilled`) since map start reaches `count`; it has no `since` |
| `enemyNearBuildings` | while a person or vehicle of a seat that `seat` stands as an enemy to, a passenger where his carrier stands, is within `range` hexes of a building of `seat`, a construction site included, measured to the building's own node as `seatNearBuildings` measures; with `soldiersOnly` only its soldiers, heroes among them |
| `forceInArea` | while the plan's own soldiers in `area` number at least `atLeastPct` (1..1000) percent of the soldiers there of the seats it stands as an enemy to, heroes among both; with no such soldier there it holds, also with none of its own |
| `signalRaised` | while its `signal` is raised, from the start with `raisedAtStart`. It has no `id`: its signal names it and gives its slot, which counts among the seat's, so a rule's `setSignal` raises it. Deleting a signal deletes these conditions and empties what named them |

A task has a `condition` (AiRef). The soldier tasks (`defend`, `attack`, `attackSeat`, `patrol`,
`landing`) have a `weight` 1..2147483647 (its share); every kind except `disband` has `inactive: true`,
which stops it (lowered as weight 0, `weight` kept). Soldier tasks have `soldiers: { min, max? }`: at
least `min` or none, at most `max` (absent no cap).

| `kind` | Does while its condition holds |
| --- | --- |
| `defend` | keeps soldiers in `area` within bounds; none while `min` > 0 and no `max` (`players.defendWithoutCap` warns) |
| `attack` | gathers soldiers at `rally` and attacks `area`; `orders` (`'none' \| 'attack' \| 'defend' \| 'ignore' \| 'flee'`) is what they are told |
| `attackSeat` | gathers soldiers at `rally` and strikes `target`'s building nearest `rally` on `rally`'s land, the next once it falls, then `target`'s people there; `orders` as for `attack`. Takes nobody while the seat does not stand as an enemy to `target` or `target` has nothing left on that land |
| `patrol` | walks soldiers through the nodes of `route` in order and from the last back to the first, standing `pauseSeconds` (absent 0) at each; `orders` as for `attack` |
| `landing` | gathers soldiers at `rally`, sails them on one of the seat's ships moored empty on `rally`'s land (of `vehicleType`; absent, any that carries people) to the shore of its water nearest `landAt`, sets them ashore and attacks `area`; `orders` as for `attack` |
| `spawnPeople` | places `count` of `figure` (at most 500, clause 14) at `point`, in the people group `into` or `'none'`; once with `once`, else again each time the plan judges its tasks while the condition holds: at map start and whenever one of the seat's conditions changes. A figure without a tribe is of the computer seat's people |
| `build` | keeps `count` (1..20, absent 1) buildings of `houseType`'s upgrade line standing or going up inside `area`: orders a site for each one missing, which the seat's builders raise and its stores pay for, and one again for one razed |
| `manTowers` | keeps `archers` (1..32, absent every post) men on each of the seat's finished towers, dealt over the tower's fighters' posts one at a time in their order, none past a post's own count: 5 on a tower of two posts of 4 are 3 and 2 |
| `setStance`, `disband` | once |
| `setParts` | each time its condition turns on: turns `parts` (a set of the switches above, at least one) of the seat's computer player on with `on: true`, else off |
| `switchOnRule` | each time its condition turns on: switches `rule` on ("Rule semantics" 28) |

### What a plan promises

A plan says what a computer seat watches for and wants done; how is the game's. A map may rely on each
condition and task above, read in game time, and on:

- With several soldier tasks holding, a larger `weight` takes a larger share of soldiers. An
  `inactive` task never runs.
- `attack` tasks holding at once whose areas have one centre form one band: their weights and soldier
  bounds add up, with no cap where one of them has none; it strikes the widest of their areas and
  gathers midway between their rallies.
- An `attackSeat` band strikes one target at a time: of what `target` holds on `rally`'s land when the
  band picks, its building nearest `rally`, a person only once no building is left. It keeps that target
  until it falls or changes hands, and picks afresh each time its condition holds again. What stands
  across water is never a target, so a `target` with nothing on `rally`'s land takes nobody; reaching it
  is a `landing`'s work. A `rally` on no walkable ground limits the pick to no land.
- A `patrol` band sets out for its first point when the task first holds and walks on to the next once
  it stood at a point its pause; a point it cannot reach holds it up a few minutes at most. A save keeps
  where the band is on its round, and a task whose condition holds again goes on from there.
- A `landing` takes one ship a voyage, its men as many as it seats; without such a ship the band waits
  at `rally`. Once the men board, the voyage goes on to its shore whether the condition holds or not;
  ashore the band attacks `area` while it holds. A ship that has not moored at its shore 5 minutes after
  it cast off sets the men down where it lies moored, or sails back to `rally`'s land and sets them down
  there; a band set down off its shore's land is free for the plan again. A ship lying still at sea 10
  minutes after it cast off, every dock refused, ends its voyage with the men aboard. The ship stays where it set the men down and none comes back for
  more, so each voyage takes another ship. A ship pinned to a trader takes no band. A save keeps the
  voyage.
- A `build` orders its sites inside `area`, at most 40 hexes from its centre, by the seat's own
  placement rules (its reach, the ground, an enemy's fighters near the site). It notices a missing
  building within a minute, and waits while no spot fits, while the seat may not build `houseType` yet
  or has no nation, or for a house type without a construction cost. It runs under `planOnly` and
  whatever the switches say; its sites count among the seat's open sites, so the computer player's own
  building paces itself by them. While it holds, the seat's own rebuilding leaves the buildings of
  `houseType`'s line inside `area` to it, so the plan never raises that line there past `count`.
- A `manTowers` mans the towers before any soldier task takes its soldiers: the towers take the
  seat's free archers of the classes their posts take, a band's archers too once they stand, and no
  band takes a man off a tower. The towers keep their crew in peace and once a raid is over; it stands
  within seconds after the task holds. Of several holding, the largest `archers` wins, an absent one
  above any. It makes nobody: a post whose class the seat has no free archer of stays short, and
  `spawnPeople` makes more. It runs under `planOnly` and whatever the switches say. Once none holds,
  the towers go back to the game's own crew.
- On a seat reserved for the map's computer ("Seats and the lobby"), `disabled` runs neither the plan
  nor the computer player; `planOnly` runs the plan alone.
- A condition is noticed within 5 seconds of game time, an area condition and `enemyNearBuildings`
  within a minute.
  `seatDiedOut` never holds within the map's first minute.
- `setParts` and `switchOnRule` act once per off-to-on change of their condition, at the check that
  notices it; a condition that holds from the start acts at the first check, and a `switchOnRule` whose
  condition holds before the rules load acts at the first check after they do. Of two `setParts` acting
  at one check, the later in the list has the last word. A save keeps the switches as the last
  `setParts` left them, and whether each of these tasks has acted for its condition's current holding.
  A `setParts` turning a part on under `planOnly` or `disabled` runs nothing.

Free to change: which soldiers a task takes, share rounding, how soldiers walk, gather and fight, how
often within those times the plan is judged, how near its point a patrol counts as there, which ship and
shore a landing takes and how long it waits for stragglers or a berth, which spot within its area a
build takes, which archers man a tower and how many it holds during a raid, the seat's own rebuilding,
town and family work, guarding its center when no soldier task holds, and everything the computer
player does beside the plan.

## Meta document

Schema: `meta.ts`. Strict: an unknown field refuses the map.

| Field | Absent | Rule |
| --- | --- | --- |
| `header` | required | no `subMap` |
| `identity.revision` | required | 1..2147483647 (`MAX_REVISION`); 1 on creation or a copy, kept by an import, +1 per save that changes a document, held at the maximum. A file exported with changes no save stored takes the next revision; a later save of other documents in the same editing session writes past it, so there two contents never share a revision; past a reload the editor no longer knows the export, and the comparison reports such copies `diverged` at an equal revision |
| `identity.created`, `identity.saved` | none: exactly on a converted original | `{ release, at }`: release `[0-9A-Za-z.+-]{1,32}`, UTC instant `YYYY-MM-DDTHH:MM:SSZ` |
| `identity.version` | none | `{ label, description?, revision }`: the author's name for a version of the map (`"4.0"`), 1..64 characters (`MAX_VERSION_LABEL_CHARS`); a description given with it, such as a changelog, 1..2000 characters with line breaks (`MAX_VERSION_DESCRIPTION_CHARS`); and the `identity.revision` it was given at, at most the map's |
| `title` | required | `MapText`, each 1..256 characters |
| `description` | none | `MapText`, each 1..4096 characters |
| `author` | none | `{ name }`, 1..64 characters, never contact data |
| `language` | required | the language every text must carry |
| `checkedAgainst` | none: exactly on a converted original | `{ pack }`: SHA-256 (64 lowercase hex) of the pack names were checked against |
| `origin` | required | `{ kind: 'original' \| 'editor' \| 'generator', folder?, game?, copyOf? }`; `folder` (1..1024 characters) and `game` (`'asgard' \| 'northland' \| 'wonder'`) only on `original` |
| `origin.copyOf` | none | `{ map, revision? }`: lineage only, need not resolve |
| `listing.types` | required | set of `'campaign' \| 'singlePlayer' \| 'demo' \| 'multiplayer' \| 'userSinglePlayer' \| 'userMultiplayer'`; empty lists the map in no menu |
| `listing.multiplayerOnly` | none | `true`, only with a multiplayer list in `types`: the map leaves the single-player list of free maps (`[misc_maptype]` `mapmultiplayeronly`) |
| `listing.campaignMission` | none | `{ campaign, mission }`, only on a converted original with `campaign` in `types`: its place in its campaign, the pair a sub-map start and `AllowMap` name it by. An editor copy drops it |
| `listing.music` | standard: the player's nation's music | a name of `MAP_MUSIC_NAMES` (`packages/data/src/schema/maps/meta.ts`): `cultureViking`, `attackFranken`, `missionByzanz1`, `addonMissionAsgard` and the other `DM_MUSIC_TYPE_*` pieces with segments of their own, by the define's tail in camelCase, and `colossalBossBattle`, music the game ships of its own (`OWN_MUSIC_NAMES`); or `{ recording }`, an `audio/ogg` asset of the map, which loops whatever music the player picked in the settings ("Rule semantics" 29) |
| `listing.mode` | none | `{ of?, title, description? }`: this map as another map under other rules; without `of`, the base of its modes. A dangling `of` only warns |
| `listing.roomDefaults` | standard | `{ oreYield?: 1..10 }`: factor on map-placed ore, 1 as authored; the lobby starts at its nearest offer, smaller on a tie (`mapOreYield`); never refuses a map |
| `subMaps` | required | `{ id, title, description?, music? }[]`, at most 256; lowered sub-map starts number them from 1 in this order; `music` as `listing.music`, never the main map's |
| `assets` | required | at most 512 ("Assets") |
| `items` | none | at most 128 (`MAX_CUSTOM_ITEMS`): `{ id, typeId, name, base, slot, icon, values? }`; every `id` and `typeId` unique ("Custom items") |
| `peoples` | none | at most 32 (`MAX_CUSTOM_PEOPLES`): `{ id, typeId, name, base, names, settlerArt, buildings }`; every `id` and `typeId` unique ("Custom peoples") |
| `balance` | none | values the map replaces for its own play ("Balancing"): `{ personHitpoints?, weapons?, buildings? }` |

- Editor and generator maps have `identity.created`, `identity.saved` and `checkedAgainst`; converted
  originals have none. The schema refuses either mix-up.
- The game shows `created`, `saved`, `origin` and `version` and never branches on them.
- A map past its version's revision changed since the label was given and shows as "4.0 + changes"
  (`mapVersion`). A copy under a new id starts without a version; the converters write none. A
  network room shows the version of its creator's copy (`mapVersion` in [NETWORK.md](../NETWORK.md#maps)).
- Naming a version is a save: it writes the meta document at the next revision with the label and
  description given at that revision, and writes nothing when the map already holds both unchanged.
  Later saves keep the version as it is.
- A restore of a version takes one past the higher of the map's and the version's revision. A label
  given at the version's own revision is given again at the new one, with its description; one given
  earlier keeps its distance behind the new revision, so the map still shows "label + changes"
  (`restoredIdentity`).
- The game plays a map whose `language` it does not know; the editor does not open it. A `title`,
  `description`, sub-map or mode text missing in `language` warns.

### Custom items

`meta.items` holds items the map defines itself beside the content's own. The game compiles each
into ordinary content rows before a script lowers: a good copying the base item's equipment class,
its permissions and tech unlocks, production and storage slots, weapon or armor row and world
graphics. No simulator rule names a custom item.

| Field | Rule |
| --- | --- |
| `id` | slug `[a-z][a-z0-9-]*`, 1..48 characters, unique in the map and never a content good's slug |
| `typeId` | positive integer, unique in the map and never a content good's type id (the editor allocates from 1000 up) |
| `name` | display name, 1..64 characters |
| `base` | content good whose function the item copies; it must be equippable and its slot must equal `slot` |
| `slot` | `'boots' \| 'tool' \| 'weapon' \| 'armor' \| 'misc'` |
| `icon` | `{ kind: 'good', good }` shows a content good's icon (the base good's when `good` is `base`), `{ kind: 'picture', asset }` one of the map's pictures |
| `ground` | optional: `{ kind: 'good', good }` shows another content good's or custom item's ground graphic, `{ kind: 'picture', asset }` one of the map's pictures; absent for the base good's ground graphic |
| `values` | optional overrides of the copied equipment values; absent fields keep the base item's values |
| `values.uses` | positive integer: rated uses, only on a wearing base item |
| `values.workFactorPct`, `values.damageDealtPct`, `values.walkStepTicksSaved`, `values.frostOnHitPct` | positive integers |
| `values.restorePct` | replaces the whole block: `{ hunger?, fatigue?, healthMax? }`, each 1..100; `healthMax` needs a wearing base item |
| `values.stopsToDrink` | boolean: only with `restorePct` hunger or fatigue and no `healthMax` |
| `values.criticalHit` | replaces the whole block: `{ chancePct: 1..100, damagePct: positive integer }` |
| `values.damageTakenPct` | 0..100 |
| `values.weaponDamage` | on a weapon only: up to 10 `{ armor, value }` columns replacing the named armor columns of the base weapon; each armor column once |
| `values.weaponWeight` | on a weapon only: non-negative integer |
| `values.armorBlockingValue`, `values.armorWeight` | on armor only: non-negative integers |

The format refuses duplicate item ids or type ids and values that do not fit the base item. A base
that is not a content item, is not equippable or has another slot is refused by validation
(`contentNames.itemBase`). The computer player's tables name standard goods, so it does not use a
map's new items by itself.

### Custom peoples

`meta.peoples` holds peoples the map defines itself beside the content's own. The game compiles each
one into ordinary content rows before a script lowers: a tribe copied from `base` with its rules,
soldier bindings and weapons, the people's own building set, copied job graphics, personal-name
pools and house permission for exactly `buildings.allowed`. No simulator rule names a custom people.

| Field | Rule |
| --- | --- |
| `id` | slug `[a-z][a-z0-9-]*`, 1..48 characters, unique in the map and never a content people's slug |
| `typeId` | positive integer, unique in the map and never a content tribe's type id (the editor allocates from 1000 up) |
| `name` | display name, 1..64 characters |
| `base` | content people whose rules the people copies |
| `icon` | optional: `{ kind: 'people', tribe }` shows another content people's emblem in the lobby, `{ kind: 'picture', asset }` one of the map's pictures; absent for the base people's emblem |
| `names` | `{ kind: 'source', tribe }` copies another people's name pools, or `{ kind: 'own', male, female }` gives 1..512 single words per list, each unique ignoring case |
| `settlerArt.tribe` | content people whose job graphics draw the settlers; absent when `graphics` is given |
| `settlerArt.graphics` | optional `CustomGraphic[]`: imported `.bmd` files replacing the base people's settler graphics, matched by `source`; draw the base people's jobs with the replaced body, head and shadow files |
| `settlerArt.slots` | optional `CustomPeopleArtistSlot[]` (at most 512, one per job and part): `{ job, part: 'body' \| 'head', tribe?, graphics? }`; a slot's `tribe` draws that job's body or heads from another content people, and its `graphics` replaces the base people's files in slot order (one for a body, many for heads). `tribe` and `graphics` are exclusive |
| `buildings.allowed` | building type ids the people may build, each once |
| `buildings.looks` | `{ typeId, tribe?, custom? }`; `tribe` names the content people whose building art draws that type, absent for `base`; `custom` is a `CustomGraphic` replacing the type's base body graphic and takes precedence |
| `CustomGraphic` | `{ asset, source, palettes, shadow }`: `asset` an `application/x-bmd` asset of the map, `source` the base graphic's file name such as `cr_hum_body_00.bmd` or `ls_houses_viking.bmd`, `palettes` the base graphic's recolour palettes `{ name, palette }` (empty for a shadow), `shadow` whether it replaces a shadow silhouette |

A script may name a custom people's `id` in a seat's `tribe` or in a person or rule; validation accepts
the names of all `meta.peoples`. A custom people's lobby entry carries its `icon` and is playable there
alongside the content civilizations. A custom people's buildings follow the target people's upgrade chain
when their art is copied. Imported graphics are `.bmd` assets in the same format as the game's own
graphics; the game draws them with the base graphic's palettes.
- `header.format` and `identity.saved.release` form the version envelope ("Migration").
- Derived, never stored: player count, seats and teams, map size, text languages, minimap,
  fingerprint, whether a converted map may travel.

### Balancing

`meta.balance` holds absolute values a map replaces for its own play; an absent field keeps the content's
standard value. The game applies the override to the resolved content after the custom peoples compile,
so every people, custom peoples included, plays by the same values. Names are content slugs.

| Field | Rule |
| --- | --- |
| `personHitpoints` | 1..1,000,000: hit points every person of the map starts with, every civilization people included; a monster keeps its species' pool and an authored spawn its own `hitpoints`. Absent keeps the common person's pool |
| `weapons` | at most 256 entries `{ tribe, weapon, damage? }`; every `(tribe, weapon)` pair once. `tribe` names a content people or a custom people of the map; `weapon` the `id` of one of its weapon rows. `damage` is up to 10 columns `{ armor, value }`, `armor` 0..9 (the target armor material) and `value` 0..1,000,000 whole hit points, each column once; absent or a missing column keeps the content's value |
| `buildings` | at most 128 entries `{ house, hitpoints?, construction? }`; every `house` once, naming a building type's slug. `hitpoints` 1..1,000,000 applies to every look of the building type. `construction` replaces the building's whole bill, at most 32 `{ good, amount }` entries, each `good` a content good slug once and `amount` 1..1,000,000; an empty list makes the building free to build. Each field left out keeps the content's value |

The format refuses duplicate entries and names a people, building type or good the content lacks
(`contentNames.missing`); an unknown weapon slug is left out when the content compiles. Aliases apply
to the people, building and good names of `meta.balance` as to the script's names. The override is part
of the map's rules fingerprint and resolved content fingerprint, so a room or save with other values
refuses the map.

## Texts document

`texts` is a record of text id (`t<n>`) to language record of strings, at most 65,536. One record per
text; the script and meta never copy one. A record may hold no language (the importer writes
one for a text the script names and the tables lack): the game shows a missing string, the record warns
as untranslated and refuses nothing.

## Briefing document

`pages` holds pages `{ id, label, layout }` (editor) or `{ id, label, converted }` (converted original).
`label` (1..256 characters, unique in the document) is what authors and the rules' `{page}` slot see.
Schema: `texts/briefing.ts`.

A **layout** lists blocks in book order; their words live in the texts document. Besides `signature`
(`text`) and `picture` (`asset`):

| `kind` | Fields | Rule |
| --- | --- | --- |
| `title`, `body` | `text`, `align?`, `color?` | a `body` is prose whatever it starts with |
| `speech` | `speaker`, `text` | under the speaker's name; under none while that text is empty |
| `voice` | `assets` | language record of asset ids, at least one |
| `film` | `asset` | a film of the map, shown as its poster; the reader may open the film |
| `blank` | `lines` | 1..20 |
| `view` | `shows` | a live view |

- `align`: `'justify'`, `'center'`, `'right'`; absent flush left. `color`: `'dark'`, `'red'`,
  `'white'`, `'dimmed'`; absent the style's colour.
- A view is `{ kind: 'node', hx, hy }` (map round the node), `{ kind: 'person', group }` (map round the
  people group's first person, following him) or `{ kind: 'portrait', group }` (him on a portrait
  card).

A **converted** page is a language record of block lists, one per language; it has `picture` blocks
too. A page with no language stands for one a converted script names and its folder lacks.

| `kind` | Fields | Rule |
| --- | --- | --- |
| `paragraph` | `style: 'title' \| 'body'`, `words`, `align?`, `color?` | `words` at most 16,384 characters |
| `blank` | `lines` | 1..32 (`MAX_CONVERTED_BLANK_LINES`; shipped pages reach 29) |
| `voice` | `asset?` | absent where the map lacks it: plays nothing, but still stops a view move read before it on the same spread |
| `lookAt` | `hx`, `hy` | view moves to the node |
| `lookAtGroup` | `group` | view moves to the mean place of a `people`, `vehicles` or `buildings` group |
| `views` | `views`, `align?` | views side by side, at least one; `{ kind: 'empty' }` leaves a place empty where the original draws nothing |

- Converted words are stored as written. The game sets some lines apart as it draws the page, today a
  line framed in tildes or starting `by ` or `made by ` as a signature and `Name: words` as a speaker's
  line; which lines it sets apart is free to change. A paragraph with empty `words` is skipped, except a
  page's first `title`.
- View and `lookAt` nodes are 32-bit integer pairs and may lie off the map; nothing refuses them.
- Deleting a group deletes its person views and moves to it.

## Assets

An asset (`meta.assets[]`, `assets.ts`) is `{ id, type, bytes, width?, height?, poster?, subtitles?,
label? }`: `id` the first 16 hex digits of the SHA-256 of the stored bytes; `bytes` the file length;
`width`, `height` 1..1024 px, exactly on pictures; `poster`, exactly on a film, the picture asset
shown in its place until it plays; `subtitles`, only on a film, a language record of `text/vtt`
asset ids, absent when it has none; `label` an optional author name (1..256 characters), which the
player never sees. Equal bytes are one asset.

| `type` | Format | Cap |
| --- | --- | --- |
| `image/png`, `image/webp` | PNG or still WebP (RFC 9649, lossy or lossless); every picture slot takes both | 2 MiB, 1024 px a side |
| `audio/ogg` | Ogg Opus, mono or stereo (channel mapping family 0), 48 kHz, in one of two profiles (`RECORDING_PROFILES`): a voice mono at 32 kbit/s, music stereo at 96 kbit/s | 6 MiB; a mono recording at most about 393 s, the voice profile's 1.5 MiB at its rate, a stereo one about 524 s |
| `video/webm` | WebM of one VP9 profile 0 picture track, at most 854 × 480 px, and at most one Opus sound track at 48 kHz, mono or stereo, with Cues (`packages/formats/src/video/webm.ts`) | 32 MiB |
| `text/vtt` | WebVTT subtitles, opening with `WEBVTT` | 256 KiB |
| `application/x-bmd` | `.bmd` bob set (`decodeBmd`), at least one bob | 8 MiB |
| per map | | 512 assets; 24 MiB of every asset but films, the largest corpus map needing 18.98 MiB, and 64 MiB of films beside them |

- `meta.picture`, `listing.music`, a sub-map's `music`, a film's `poster` and `subtitles`, a page's
  `picture`, `voice` and `film` blocks, the `sound`, `music` and `mapFilm` fields of rule lines and a
  custom people's icons and custom graphics reference assets. An unreferenced asset warns (`meta.unreferencedAsset`); a film names its poster
  and subtitles, so only the film warns while nothing plays it. The editor drops it on save; its
  removal of unused files repeats until none is left, so a film takes along the poster and subtitles
  nothing else uses. "Validation" stage 9 checks the files.
- A room sends a joiner the main map's five documents and assets in one gzip envelope within the
  32 MiB relay limit ([NETWORK.md](../NETWORK.md#maps)). Sub-map documents never travel: sub-maps are
  single-player only. If the documents and every asset but the films do not fit, the documents go alone
  and the joiner plays without any asset. Films go after the other assets, each while the envelope
  stays within the limit; a joiner plays without those left behind, and a copy without them keeps its
  fingerprint. Estimate: a synthetic 1500 x 1500 terrain of 600 ground patterns with an
  object on one node in twenty gzips to about 11 MiB, so a map of that size leaves about 20 MiB for its
  other documents and assets. A map whose documents alone pass the limit cannot be played in a room. A delivered asset passes the installed-asset checks before it is stored or shown.

### Recording conversion

The editor and the importer encode every recording with one encoder and the setting of its profile.
Nothing depends on equal ids across engines or between the two.

- **Encoder**: libopus as WebAssembly from `@evan/opus` (MIT; libopus BSD 3-clause), one `simd.wasm`,
  through `packages/formats/src/audio/opus.ts`. Its resampler's `Math.sin` limits equal ids to one
  engine family.
- **Setting**: 48 kHz, 20 ms packets, complexity 10, Ogg Opus (`packages/formats/src/audio/ogg-opus.ts`);
  a voice mixed to mono at VBR 32 kbit/s, music stereo at VBR 96 kbit/s, a mono source on both sides.
  Ogg Opus input is re-encoded too. A converted original's briefing recording is a voice. The editor
  encodes a page's recording as a voice, a map's music as music, and a file added to the list alone
  by its source: stereo as music, mono as a voice.
- **Loudness**: the editor levels an author's recording before it encodes it, by its integrated
  loudness after ITU-R BS.1770-4 (`packages/formats/src/audio/loudness.ts`): a voice toward -16 LUFS,
  the measured middle of the original maps' briefing recordings, music toward the -20 LUFS of the
  game's rendered music; a boost stops at a -1 dBFS sample peak. The importer keeps an original's level.
- **Refused input**: more than two channels, faster than 48 kHz, or longer than its profile holds, judged
  from the header or declared length before decoding. The importer leaves such a clip out with a
  warning, and drops recordings largest first while a converted map exceeds the asset caps; it refuses
  the map only when its pictures alone do not fit.
- An installed map's recordings are read before decoding. Refused: an OpusHead of mapping family 0 with
  neither one nor two channels, or packets (RFC 6716 TOC bytes) lasting longer than its channels'
  profile holds plus one packet.

### Picture conversion

- **Inputs**: PNG, JPEG, GIF (first frame), BMP, WebP, with a header naming every size the decoder
  allocates, read before `createImageBitmap` (`packages/formats/src/picture-header.ts`). AVIF, TIFF,
  HEIC and TGA are refused with their reason.
- **Downscale**: a longer side past 1024 px scales to 1024 px, aspect kept. While the file exceeds
  2 MiB the longer side drops by a quarter. The mission book draws pictures at most 318 x 230 CSS px.
- **Type**: each size is written as PNG and, where the canvas writes WebP (Chromium and Electron, not
  Safari), as lossy WebP at quality 0.8 and lossless WebP. The smaller lossless file is stored unless
  the lossy one is at most half its size; the result is never larger than the PNG.
- A picture already in a map is never rewritten. Converted originals keep PNG.

## Editor document

`<mapId>.editor.json` holds the editor's own data beside a map; it is no map format document.
`<mapId>.sub-<id>.editor.json` is reserved; this release writes none. The game never reads it: no
fingerprint, room transfer or refusal covers it. Stores, exports, imports and copies carry it, one this
build does not read as it came; room copies and the map catalogue do not. Editor behavior around it:
[`packages/editor/AGENTS.md`](../../packages/editor/AGENTS.md).

| Field | Rule |
| --- | --- |
| `editorFormat` | `2` (`EDITOR_FORMAT`, `packages/editor/src/model/editor-document.ts`); an older one is lifted by `EDITOR_FORMAT_STEPS`; a newer one, one no step lifts, one over 1 MiB or an unreadable one is left out at open with a notice and stays stored until a save writes the editor document anew |
| `kind` | `'skirmish' \| 'scenario'`, editor defaults only; without the document, a map listed for multiplayer is a skirmish |
| `ending.choice` | `'eliminate' \| 'goods' \| 'inhabitants' \| 'soldiers' \| 'timeLimit' \| 'ownRules' \| 'mainBuilding'` („Jak kończy się gra”); `mainBuilding` from version 2 |
| `ending.folder` | the folder holding the ending's rules; absent when the choice writes none |
| `ending.seats` | `mainBuilding` only, from version 2: the seats the ending's rules were written for; one of them without a rule has no main building by the author's choice, a seat in use outside them has its ending outdated |
| `intended` | at most 4,096 warnings marked „Tak ma być”: `{ check, subMap?, target }`, check id 1..64 characters; `target` a `map`, `seat`, `cell` (terrain cell index), `id` (1..64 characters) or `asset` |

A save that changes only this document keeps the map's revision.

## World build

The loader validates, then lowers the main map or one sub-map: terrain to `TerrainMapFile`
(`lowerTerrain`); script to the decoded program and authored units (`lowerScript`: `LoweredMapScript`,
`TerrainEntities`); pages to mission book blocks (`lowerBriefingPage`). `mapScriptWorld`,
`resolveMissionScript` (`packages/world/src/game/world/mission-script.ts`) and `buildMapWorld`
(`packages/world/src/game/world/map-world.ts`) continue.

1. **Rules**: folders flatten; index = position, a rule for each seat taking one index per seat in
   ascending order of seat, each lowered with `'thisSeat'` as that seat and what each seat has one of
   as that seat's (`lower/seats.ts`). Of those the first seat's keeps the number of the document's id
   (a group's number, a tribute's slot, a moved place's index) and each further seat's takes the next
   number past every group of its kind, the lowest free slot, or the next index past the places; a
   counter each seat has one of takes one place per seat where it stands in the list. Skipped rules
   become empty. Each line becomes the
   game's goal or result (`lowerGoal`, `lowerResult`). `repeat` appends `ActivateMission` of the
   rule's index. `objective` becomes string id `n`, absent -1; `objectiveCounter` the counter's place
   (`descriptionCounter`). Absent `active`, `visible`: false. The shared counters
   of the main script, then the script's own, become their start values in list order, so a shared one
   has the same place in every script of the map (`sharedCounters` counts them). `options` holds each
   counter with an `option`: its id, its place and the values offered.
2. **Sub-maps**: `travelToMap` to a sub-map lowers to (`SUB_MAP_CAMPAIGN_ID` = 2147483647, 1-based
   position in `meta.subMaps`), resolved inside the current map before other maps. `{ campaign,
   mission }` lowers to its pair.
3. **Units** split by kind in stored order. References become anchor nodes and `home`/`work`
   attachment rows (role 1 home, 2 work). Groups become mission object ids plus name, palette and trade
   rows. A building, and a `spawnBuilding` line, resolves to one look of the pack
   (`packages/data/src/building-looks.ts`) and its stage. A person lowers to his tribe, or his seat's,
   and the job of his profession (`peopleIndex().played`), with his weapon, stage, sex and hero beside
   it; a monster to its species' tribe with no job. A person who names a tribe, a hero, a man of no
   people and a monster lower `pinned` (`packages/data/src/own-people.ts`; [MISSIONS.md](MISSIONS.md)
   "Seats played as another civilization"). A vehicle that names no tribe gets its seat's. A line's
   `figure` or `identity` lowers the same way; a ban, a paper and a line that permits, discovers or asks
   of a profession name the profession's job, never a weapon class. A `spawnPeople` line or task into a
   group with `palettes` carries them as `palettes`.
4. **Seats and tables**: slugs to type ids; colors to ids 0..23 (0..9 the original's codes); `name`,
   `shortName` to texts; relation flags to the game's rows; `wonByRule`, `lostByRule` to `wonByMission`, `lostByMission`; computer kinds
   to the game's, seconds to ticks, condition, signal and tribute ids to their slots. Absent flags
   become false, absent lists empty, value defaults explicit: the game never interprets absence.
5. **Terrain**: decode lanes; compute continents, brightness, roughness; apply exceptions; place fish;
   lay walkable `roads` nodes into the road network before the first tick.
6. **Texts and pages**: `t<n>` to string id `n`, `pg<n>` to cutscene `n`. A page lowers in the
   reader's language: an editor page from its texts; a converted page in the first language along the
   reader's text order that has blocks. Voice blocks share one recording table by language and clip,
   numbered from 1 in document order (`briefingVoices`).

   | Block | Lowered |
   | --- | --- |
   | voice | callback `[2000, clip, 0]` |
   | `lookAt` | `[1000, hx, hy]` |
   | `lookAtGroup` of number `n` | `[1001 \| 1002 \| 1003, n, 0]` for people, vehicles, buildings |
   | view: node, person, portrait, `empty` | user icon `[1, hx, hy, 0]`, `[2, n, 0, 0]`, `[0, n, 0, 0]`, `[36, 25, 0, 0]` |
   | `film` | its poster's picture block with `film`, the film's asset id; none for a film the map lacks |

Lowering refuses (`ScriptNotLowered`) with a reason and path: an empty field, an id naming nothing, an
id used twice, a name without content record, a person or monster the pack plays as no job (the same
reason, with what it misses), a person, vehicle or ban of its seat's people on a seat the roster lacks
(as an id naming nothing), a building that names no look of the pack (`unknownBuilding`, with what it
misses), `'thisSeat'` in a rule that runs once (`noSeat`), what each seat has one of where no seat is
given (as an id naming nothing), and more tributes than the game has slots (`noFreeSlot`). The game then does not start the map and says its script could not be read.

## Validation

The loader checks in this order and stops at the first refusing stage (`validate/`):

| Stage | Checks |
| --- | --- |
| 1. Size | every asset file within its type's cap; the map's and sub-maps' documents together at most 128 MiB (`MAX_MAP_DOCUMENT_BYTES`) |
| 2. Version | a newer `format` in the meta document refuses as "made with release X" (`version.newer`) before stage 1, by the envelope alone; so does any newer document once parsed. Mixed formats: `version.mixed`. An older format is lifted by the migration chain; unliftable or a failing step: `version.unliftable`. `format` below 1 is a damaged file (`parse.unreadableHeader`) |
| 3. Parse and header | every document present and valid JSON; `document` matches the file; one `map` everywhere; `subMap` exactly on listed sub-maps' files; more than 256 sub-maps refused before reading any. A room's copy holds the main map alone |
| 4. Shape | strict schemas, types, bounds, enums, list lengths; lane tags, base64, lengths, value bounds; fish on the lattice; id prefixes; no repeated dictionary name. `origin.kind: 'original'` holds no action that runs as a result of ours, such as `equipPeople` or a `fireCircle` of `setAreaMarkers` (`shape.editorOnly`) |
| 5. Identity | ids unique per scope; page labels, asset ids, seats unique, also in a rule's `seats` and a place's `seatNodes`; each member of `listing.types`, `lobby.hidden`, `allowed`, `switchedOff`, a `setParts` task's `parts` and a list of rules once; a computer seat's condition ids and slots unique (`signalRaised` taking its signal's slot); each pair's relation and relation flag once |
| 6. References | every reference resolves in scope to the right kind; no rule line or computer seat field is `null`. A person, vehicle, ban or figure that names no `tribe` stands on a seat `seats` lists (`references.noSeatTribe`), and one that names a tribe names another than its seat's, a hero excepted (`references.ownTribeNamed`). A family, a home, a work place and a crew name persons, never a monster. No sub-map's `travelToMap` starts itself (`references.subMapStartsItself`) or reaches itself through others (`references.subMapCycle`). `'thisSeat'`, what each seat has one of and a rule for each seat are named only as "Rules for each seat" says |
| 7. Content names | against the running pack, unless `origin.kind` is `original`: every name in a document and the terrain dictionary names a lane uses; missing names come with `meta.checkedAgainst.pack`, each refused once, at its first place. A building whose type and set exist is checked as one look: a type its set lacks (`contentNames.buildingNotInSet`), no variant where every look of the type in the set has one (`contentNames.buildingVariantRequired`), a variant the pair lacks (`contentNames.unknownBuildingVariant`), a stage past the look's last (`contentNames.buildingStageOutOfRange`) or above 0 on a look of one stage (`contentNames.buildingNotStaged`). A person or figure whose names exist is checked as one: a tribe that is a monster's or an animal's (`contentNames.notAPeople`), none named on a seat whose tribe is no people (`contentNames.noOwnPeople`), an identity his people has no job for or a weapon it fights as no class, and an identity or a banned profession no job plays (`contentNames.unofferedFigure`, once per identity). Also `equipment` against its rule (`contentNames.unfitEquipment`), a baby's or child's `hitpoints` or `scalePct` (`contentNames.unfitBody`), an `equipPeople` good no slot takes (`contentNames.notEquipment`), a `replacePeopleWeapon` good that is no weapon (`contentNames.notWeapon`), a `chests` entry or a `placeChest` line on an object the pack draws as no chest (`contentNames.notChest`). A converted original gets only its persons' `equipment`, `hitpoints`, `scalePct` checked. The rules of what a person may hold and be (`unfitEquipment`, `unfitBody`, `notEquipment`, `notWeapon`) are the game's; a holder of the names without them (the asset pipeline) leaves those checks out |
| 8. Fit | units on the lattice; an editor page's text at most 4096 paragraphs per language; a `lobby` only on the main script of a map listed for multiplayer (`fit.lobbyOffMultiplayer`); no weapon on a line that permits, discovers or asks of a profession (`fit.armedProfessionLine`); the tributes, counted once per seat for each a seat has one of, within the game's 40 slots (`fit.tooManyTributes`) |
| 9. Assets | only on install or room delivery (hashing 24 MiB takes over 100 ms): every listed file present, length equal to `bytes`, SHA-256 starting with the id, the type's suffix and signature (PNG signature, `RIFF` form of type `WEBP`, Ogg capture pattern, EBML header, `WEBVTT`). A PNG's IHDR gives the listed `width`, `height`. A WebP gives them only when its whole container reads (RFC 9649): RIFF size equals the file's, no chunk runs past it, and it is one `VP8 ` or `VP8L` bitstream alone, or a `VP8X` header without animation and one bitstream with the canvas's sides; else `assets.wrongSize`. Unlisted files are ignored |
| 10. Playable | unless `origin.kind` is `original`: the main map lists at least one seat a person may take ("Seats and the lobby"), and each such seat owns at least one unit, never dies (`neverDies`), or is made a unit or handed one by an action of a rule the game plays (`spawn*`, `transfer*`) |

- A refused map does not play: the game lists it greyed out with the first reason; the editor opens it
  as a draft. These refusals are exactly the editor's „Blokuje grę” rows and what stops „Zagraj”.
- Each refusal has a stable id `<stage>.<camelCase>` with parameters, document and path, from the
  tables of `validate/findings.ts`.
- Past stage 4 the result carries the parsed documents, even when a later stage refuses. The editor
  also asks for every stage from 5 on (`mapStageRefusals`).
- A result lists at most 1,000 refusals per stage and 1,000 warnings and counts the rest. The validator
  never throws.

Warnings never stop a load. The validator's (`<document>.<camelCase>`): `script.unlistedSeat`,
`script.placeOffMap`, `script.repeatWithoutTime`, `script.seatRunsAlike`, `script.randomCountPastRules`,
`script.victoryOffMultiplayer`,
`texts.missingMainLanguage`, `meta.missingMainLanguage`, `meta.unreferencedAsset`,
`terrain.unknownMaterial`, `terrain.unknownPattern`, `terrain.unknownTransition`,
`terrain.unknownObjectType`, `terrain.chestWithoutContents`, `script.chestWithoutContents`. Warnings and the editor's own checks (`packages/editor/src/check/ids.ts`)
are outside the frozen contract.

## Fingerprints and saves

| Fingerprint | Hashes | Used by |
| --- | --- | --- |
| rules (`mapRulesFingerprint`, `fingerprint.ts`) | SHA-256 of the main map's terrain, script, custom items, custom peoples and balance, plus each listed sub-map's terrain and script under its id in `meta.subMaps` order | listings, installed records, the catalogue, saves |
| room (`roomRulesFingerprint`) | the main map as above plus the sub-map id list from the sent meta, never sub-map documents; equals the rules fingerprint without sub-maps | room handshake (`verifyMapDocuments`), room copy check (`decodeMapTransfer`), room map cache |

- Excluded: headers (a copy under a new id matches), every `label`, a counter's `values`, `materials`, `picks`, texts,
  briefing, meta (except `items`, `peoples` and `balance`, which change what the map plays), assets. Equal rules with different translations play together. Assets have their
  own hashes.
- Lanes hash as `encodeTerrain` writes them. Dictionary order and every name, unused included, are
  hashed. A save without a terrain edit keeps the fingerprint.
- A save records `mapId`, `subMapId` (null on the main map) and `mapRulesFingerprint` (the room
  fingerprint in a room's match) beside the sim's `mapFingerprint`, covering the heights and roughness
  it misses. Restore refuses a changed fingerprint and says the map changed. Label and material edits
  keep saves valid; any edit the game reads, shading included, does not.
- A room refuses a map whose main script starts a sub-mission (`assertMultiplayerMap`).
- Saves are not migrated; a save of another release is refused with a message saying so.

## Import of original maps

The converters (`packages/map-import`, and the asset pipeline for shipped maps) lift an original folder
directly into this format, never through migration; shipped and catalogue originals are reconverted at
each content build. Both read content through one view (`map-conversion-view/<irVersion>.json` beside
the IR, or the IR itself), so a map has one form everywhere. [MAP-FOLDER.md](MAP-FOLDER.md) owns what
the import makes of each file and line. Format facts:

| Original | Format |
| --- | --- |
| folder slug | `header.map`; `origin.kind: 'original'`, `origin.folder` |
| `typeIds`, `shore`, stored continents | dropped; continents computed at load |
| `brightness`, `roughness` | exceptions where the stored lane differs from the rule |
| `emmi` | `roads`: nodes where non-zero; the texture variants 4 and 8 are not kept |
| `ground.patterns`; `transitions.types`, `a1`, `b1`, `a2`, `b2` | `ground.names`; `transitions.names` and `layers`, `a1`/`b1` first |
| transition value `v`, 255 none | `v + 1`; 255 becomes 0 |
| none | `materials` inferred per vertex |
| `lmlv` of a closed chest | its `objects.chests` entry, by the chest table's name of the number; the level becomes 1. A number the table lacks stays the level, with a warning, and the chest gets no entry |
| a text, page or seat name the script names and the folder lacks | an empty record or page, so references resolve and lowered numbers stay |

- **Names** come from the content's joins (`contentJoins`, `packages/data/src/content-joins.ts`)
  through `LEGACY_SPELLINGS` (`packages/map-import/src/legacy-spellings.ts`). `LEGACY_HOUSE_NAMES`,
  `LEGACY_JOBS` and `LEGACY_UNITS` apply once, at import. A format map with an old spelling is refused
  like any missing name.
- **Houses**: a `sethouse` row and a `SetHouse` line name a `[GfxHouse]` EditName and a level.
  Original behavior: the name, ASCII case folded, joins the first record that bears it at that level.
  The import stores that record's look (`buildingLooks().ofRecord`) as `houseType`, `set`, `variant`
  and `stage`; only the import joins a house by name. A name no record bears leaves the unit out
  (`unitNameUnresolved`), and so does a record no set holds (`houseInNoSet`); either leaves a
  `SetHouse` line out as a line naming no content.
- **People**: a `sethuman` row, a `SetHuman` or `SetHumanX` line and a `createCreatures` task name a
  tribe and a job, stored as the figure that names it (`peopleIndex().named`), without `tribe` where
  it is the seat's and he is no hero. A pair no figure names is lost (`unitNotPlayed`,
  `figureNotPlayed`); an animal's tribe is left out (`unitOfAnimalTribe`). A vehicle keeps its tribe
  only where it is not its seat's. Bans of every soldier job of a seat and tribe become one `soldier`
  ban; bans of some of them are lost (`partialSoldierBan`).
  Original behavior: `SetAnimal` makes the animal young at the young animal's job and grown at any
  other, so its job is stored as `baby` or `adult`.
- **Objective**: a rule without a `description` line gets `objective: 't0'`. Original behavior,
  unconfirmed against the running original: rule fields start at zero, so it shows string 0, the
  map's main goal.
- **Play changes**: continent labelling (some fish become fishable); painted roads become match roads;
  recordings become Opus at 32 kbit/s; joined sub-maps leave the menu and campaigns index.
- **Refusals the original does not make**: more than 8,192 rules; more than 65,536 units, places,
  groups or bans; more than 512 conditions or actions in a rule; more than 4,096 tasks of a computer seat, palettes or trades of a group, palettes of a line, starting papers,
  weather rectangles, or stock or experience entries of a unit; a unit number outside its field;
  experience on an unrecorded track within the original's range other than its fight, catapult and
  training tracks; a landscape object at level 0; a placement name joining a
  record no slug leads back to.
- **Held to format bounds**, each with a warning: strings and page paragraphs cut at 16,384 characters;
  empty page line runs held to 32; page views or moves at nodes past 32-bit left out; source folder
  paths past 1,024 characters not named; `map.dat` dictionary entries without a name named `unnamed`;
  fish swarms off the lattice left out, above 30 fish started with 30; a `goalwonwhengoods` row naming
  no goods lost (`goalOfNoGoods`); a `[misc_music]` code without segments of its own (no music, the
  culture mission, a jingle) left out, so the map plays its player's nation's music as the code did;
  a `[multiplayer]` lobby section on a map no multiplayer list shows left out, and on a joined
  sub-map without a warning; experience on track 77 or past track 78 left out (`unreadExperience`).
- **Sub-maps**: `StartSubMission` pairs resolve within the map's source (data pack, catalogue archive,
  local folder or archive). A target joins as sub-map `s<k>`, `k` in order of first start
  (`joinSubMaps`, `packages/map-import/src/sub-maps.ts`), when the pair names exactly it, no other
  map's pair names it, it is not the map itself, it starts no sub-mission, only its pair reaches it
  (listing types `campaign` alone), it belongs to the map's group (base map to base map, campaign map to
  its campaign) and is no campaign screen stage, and the joined assets fit the caps. Its title,
  description and music move to `meta.subMaps`, its pages' assets join `meta.assets`, its menu picture
  is dropped. Otherwise the line keeps `{ campaign, mission }`.
- **Proof**: on the 179 content maps a converted map lowers to the same world inputs as its original
  decoded directly, with set-stored rows read in format order and a self switch-on the import stores
  as `repeat` read as the rule's last action, except where the import changes a line: a twin opcode
  lowers as its kind's first pick (above), a `RemoveLandscapesInArea` of range 0 as range 1, a row
  stored in another form as that form, and a line no typed line holds as left out, `always` or
  `never` ([MAP-FOLDER.md](MAP-FOLDER.md) "Typed rows" and "Resolved lines"). Trades lower group by group, so their order may change; a house reads only its
  own agreements. The pipeline tier holds every house to it at each build: a placed or scripted house
  of a converted map resolves to the record its original's name and level join
  (`packages/app/test/real-content/maps/house-conversion.test.ts`).

## Migration

From release 0.9.0:

- A saved map opens, plays and edits in every later release. Each release that changed the format adds
  one step. The store serves documents lifted to the current format; the validator lifts files read
  from outside.
- Stored files stay unchanged until the author's next save writes every document in the current
  format.
- A map from a newer release lists as "made with release X" in an older one and cannot be played, sent
  or edited there; that build changes nothing and exports its files as they are.
- **The version envelope** is all every format keeps and all a reader takes before knowing the format:
  `<mapId>.meta.json` exists, is JSON, holds the integer `header.format`, and optionally
  `identity.saved.release` (`^[0-9A-Za-z.+-]{1,32}$`, else none). A converted original has no `saved`
  and lists as made with a newer release.
- **The file name syntax** is kept by every format, so any store handles any map's files. After the
  map id: `.json` or `.<name>.json` (document), the same after `.sub-<id>`, `.asset-<16 hex
  digits>.<extension>`. A name is a lower-case letter plus up to 31 lower-case letters, digits or
  hyphens; a sub-map id up to 32 of those; an extension up to 8 lower-case letters or digits. At most 8,192 files per map (`MAX_STORED_MAP_FILES`).
- No version change deletes a map. An unreadable map, or one a step fails on (`version.unliftable`),
  stays stored and listed, and its files can be saved.
- A save that moves a stored editor map into a newer format first keeps the stored files, unlifted,
  as an automatic version; one that cannot keep them writes nothing, and the map stays stored in its
  older format.
- A store's data beside an editor map (rules fingerprint, list row) is a cache, rebuilt from the
  lifted documents by a build with other code, content or format.
- Steps key on `format`, never the release. Content renames take no step. Converted originals are
  reconverted. Writing a step: `packages/map-format/AGENTS.md` "Map format migration".

## Changing the format

`RELEASED_MAP_FORMATS` (`version.ts`) names every format a published release wrote, each with the
SHA-256 of its corpus's `SHA256SUMS`; `RELEASED_MAP_FORMAT` is the highest.
`packages/map-format/test/fixtures/` holds each format's contract and corpus: `current/` the current
one's, file by file, and `released/v<N>.json.gz` each released one's, packed. Each holds:

| Entry | Holds |
| --- | --- |
| `schema/` | JSON Schema of every document and the version envelope, shared parts in `$defs`; checks JSON Schema cannot state under `x-checks`, with boundary samples the corpus test parses (`test/support/check-samples.ts`) |
| `contract.json` | sorted keys: file names, limits, refusal reasons, validation stages, defaults, rule line kinds with fields in written order, mask names, content name spaces, language order; of the editor document its name, cap and optionality |
| the corpus | small invented maps holding every kind, enum value, optional field present and absent, unfilled field, mask name form, and an unknown language; rule lines hand-written in `test/fixtures/corpus-lines.json` |
| `lowered.json` | per corpus map: plays or its refusals; each scope lowered against an invented content table; the type id each placed unit and landscape object joins to |
| `SHA256SUMS` | every file above |

- `npx tsx packages/map-format/test/support/write.ts` rewrites `current/` while its format is unreleased.
- `npx tsx packages/map-format/test/support/freeze.ts` packs `current/` for the release that ships it and
  prints the digest to pin.
- `packages/map-format/test/fixture.test.ts` fails, with instructions, when a released digest
  moves; a released corpus map stops reading, changes acceptance or lowers differently; or the current
  contract and corpus differ from the code.
- zod writes the JSON Schema and is pinned; an upgrade that moves the output changes the published
  schema.

Until release the current format changes in place and `write.ts` reruns. Once released
(`MAP_FORMAT_VERSION` equals `RELEASED_MAP_FORMAT`):

| Change | What it takes |
| --- | --- |
| Add a kind, enum value, block kind or optional field | Raise `MAP_FORMAT_VERSION`; the step is the identity with the new header. An optional field's absence means the old behavior; its default goes into `defaults.ts`, a rule line field's into `ADDED_FIELDS`. The coverage test asks for the new part in a corpus map or `corpus-lines.json` |
| Rename, remove or narrow (lower a limit, tighten a check) | Raise the version; the step rewrites every older document into the new accept set, total over any JSON, or the change is not made |
| Widen (raise a limit, loosen a check) | Raise the version, so an older release reads a newer map as newer, not damaged |
| Change what a stored field means | Raise the version; the step writes the old meaning out. The corpus test fails with "behavior of existing maps changed" |
| Change how the game plays a field, keeping its meaning | No version. Acknowledge it in `PLAY_CHANGES` of `fixture.test.ts` by name and printed digest, and in the commit |
| Change the editor document | No map format change. Once `RELEASED_EDITOR_FORMATS` names the current `EDITOR_FORMAT`, raise it and add the step from the version before to `EDITOR_FORMAT_STEPS`; the corpus test lifts every older directory. Fixtures: `packages/editor/test/fixtures/editor-document/v<N>/`, written by `npx tsx --conditions=source packages/editor/test/support/write-editor-document.ts`, compared by `packages/editor/test/model/editor-document.test.ts` |
| Rename a content name; add a warning | No version (an alias, "Content names") |

A release shipping a format change:

1. `MAP_FORMAT_VERSION` was raised at the first change after the last release (the freeze test allows
   one format above the released one).
2. `src/migrate/v<N>.ts` lifts format `N - 1` and is listed in `FORMAT_STEPS`. The corpus
   test lifts every older corpus, which must read, be accepted or refused, and lower as before.
3. `write.ts` rewrote `current/`; the archives in `released/` stay as they are.
4. Every new refusal reason has text in the refused-map catalogs (the type check enforces it).
5. This file states the version's change.
6. The release commit runs `freeze.ts` and adds `N: '<digest>'` to `RELEASED_MAP_FORMATS`; when the
   editor document changed, it adds its digest to `RELEASED_EDITOR_FORMATS`. Each writer then refuses
   until its version is raised.
