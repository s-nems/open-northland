# Map format

The documents of a map, as the game loads them and the editor saves them. The code under
`packages/data/src/map-format/` is the authority. The committed contract
(`packages/data/test/fixtures/map-format/v1/`: `contract.json`, `schema/*.json`) is generated from it.

## What a map is

Five JSON documents and assets ("Files of a map"). A sub-map is a single-player mission a rule travels
to and back from. It has its own terrain, script, texts and briefing.

### Units

| Unit | Meaning |
| --- | --- |
| cell | one diamond of the `W x H` grid; cell lanes are row-major, index `y * W + x` |
| node | one node of the `2W x 2H` half-cell lattice; every `hx`, `hy` is a node; cell `(c, r)` is node `(2c + (r & 1), 2r)`; node lanes index `hy * 2W + hx` |
| hex | one step between neighbouring nodes in the hexagon metric (the Knowledge articles' "hex"); every `range` is in hexes |
| time | seconds of game time |
| characters | UTF-16 code units, as JavaScript `length` counts |

An on-map coordinate (unit, fish swarm, module point) is 0..4096 (`MAX_MAP_POINT`). A coordinate the
game reads anywhere (place, weather rectangle, page view) is a 32-bit integer.

### Version

`MAP_FORMAT_VERSION` (`packages/data/src/map-format/version.ts`) is 1. Every document of a map shares
it. It is independent of `IR_VERSION`. Version 1 changes in place until release 0.9.0; from then on
"Migration" and "Changing the format" apply. The editor writes exactly what the game reads; there is
no separate project format.

## A minimal map

One person's seat, one placed man, one rule that greets him after five seconds, no optional field, in
canonical form ("Canonical form"). `AAAAAA==` is four zero bytes: each of the four cells takes its
dictionary's first name, height 0, no overlay.

```jsonc
// <mapId>.meta.json
{
"header":{"document":"meta","format":1,"map":"6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b"},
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
"header":{"document":"terrain","format":1,"map":"6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b"},
"width":2,
"height":2,
"materials":{"names":["meadow green"],"cells":{"encoding":"u8","data":"AAAAAA=="}},
"ground":{"names":["meadow 01"],"a":{"encoding":"u8","data":"AAAAAA=="},"b":{"encoding":"u8","data":"AAAAAA=="}},
"transitions":{"names":[],"layers":[{"a":{"encoding":"u8","data":"AAAAAA=="},"b":{"encoding":"u8","data":"AAAAAA=="}},{"a":{"encoding":"u8","data":"AAAAAA=="},"b":{"encoding":"u8","data":"AAAAAA=="}}]},
"elevation":{"encoding":"u8","data":"AAAAAA=="},
"shade":{"cells":{"encoding":"u8","coding":"gaps","data":""},"values":{"encoding":"u8","data":""}},
"roughness":{"nodes":{"encoding":"u8","coding":"gaps","data":""},"values":{"encoding":"u8","data":""}},
"roads":{"nodes":{"encoding":"u8","coding":"gaps","data":""}},
"objects":{"names":[],"nodes":{"encoding":"u8","coding":"gaps","data":""},"types":{"encoding":"u8","data":""},"levels":{"encoding":"u8","data":""},"owners":{"nodes":{"encoding":"u8","coding":"gaps","data":""},"seats":{"encoding":"u8","data":""}}},
"fish":[],
"picks":{"transitions":{"encoding":"u8","coding":"gaps","data":""}}
}
// <mapId>.script.json
{
"header":{"document":"script","format":1,"map":"6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b"},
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
"modules":{},
"units":[
{"id":"u1","kind":"person","hx":1,"hy":1,"seat":0,"tribe":"viking","job":"carrier"}],
"families":[]
}
// <mapId>.texts.json
{
"header":{"document":"texts","format":1,"map":"6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b"},
"texts":{
"t1":{"eng":"Welcome to the fjord."}}
}
// <mapId>.briefing.json
{
"header":{"document":"briefing","format":1,"map":"6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b"},
"pages":[]
}
```

## What a map promises

A map promises what happens and when. It does not promise how strong anything is or how well the
computer plays.

| Promised in every later release | Free to change in any release |
| --- | --- |
| What the map states, and this file's defaults for what it leaves out: seat control and lobby filling, tribes, colors, names, relations, teams, start units, stock, papers, bans; rules as "Rule semantics" runs them; plans as "What a plan promises" reads them; the match end ("How a match ends"); module times, counts, chances and seats | Every content number (hit points, damage, costs, production and walking times, yields); how well the computer plays; the game's own rules where the map sets nothing (drops without `deathDrops`, the lobby's choices, what a room setting multiplies); how soon the game notices something within the times this file states |

A map tuned to one soldier or to the computer's reaction time may play differently after an update.
That breaks no promise. The editor's help says the same.

## Files of a map

| Served path `/maps/<mapId><suffix>` | Document | Holds |
| --- | --- | --- |
| `.terrain.json` | terrain | size, ground, heights, roads, landscape objects, fish |
| `.script.json` | script | seats, start, places, groups, rules, computer plans, modules, placed units |
| `.meta.json` | meta | id, title, author, listing, sub-maps, asset list |
| `.texts.json` | texts | every text the player reads, per language |
| `.briefing.json` | briefing | mission book pages |
| `.sub-<subMapId>.terrain.json`, `.script.json`, `.texts.json`, `.briefing.json` | one sub-map's four documents | |
| `.asset-<assetId>.png`, `.webp`, `.ogg` | asset | picture or recording ("Assets") |
| `.editor.json` | editor document, optional, outside the format | "Editor document" |

- Required, even when empty: the five main documents and each listed sub-map's four.
- Outside the format: the minimap `.map.png` (made by the store or server); the editor's terrain
  preview of a map without a menu picture (an unlisted `.asset-` picture in its library).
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
| Which map | the one whose meta document is at the root; none: not a map zip; two: refused |
| Then | "Validation". Refused at stages 1-4 or the asset stage: nothing stored. Refused later: stored as a draft |
| Identity | always a new map under a new id (`copyAsEditorMap`), never a replacement; a copy name only when a listed map carries its title in every language |

## Common types

### Header

Every document starts with `header`:

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `document` | `'terrain' \| 'script' \| 'meta' \| 'texts' \| 'briefing'` | required | must match the file name |
| `format` | integer | required | `MAP_FORMAT_VERSION` written; equal in every document of the map |
| `map` | map id | required | another map's id refuses the document |
| `subMap` | sub-map id | main map | exactly on a sub-map's four documents; never in meta |

### Lanes

A lane is a run of unsigned integers in one tagged string:

| Field | Type | Meaning |
| --- | --- | --- |
| `encoding` | `'u8' \| 'u16' \| 'u32'` | value width, little-endian, 1, 2 or 4 bytes |
| `coding` | `'gaps'` | exactly on a set; refused on other lanes |
| `data` | string | standard base64 (RFC 4648, padded, no line breaks) of the values; `""` is empty |

- A writer packs each lane at the narrowest width holding its largest value. A reader accepts any
  width, then checks every value against the lane's bound. A value past it refuses the map.
- A cell lane holds `W * H` values. Every other column of a list (objects, owners, exceptions) holds as
  many values as the list's first column. A byte count other than `length * width` refuses the map,
  naming the lane's path and both counts.
- **A set** (`IndexSet`) lists node or cell indexes, strictly ascending, as gaps: the first index,
  then each difference to the previous (at least 1). The running sum stays below the grid's size. The
  six terrain sets require `coding`: `roads.nodes`, `shade.cells`, `roughness.nodes`, `objects.nodes`,
  `objects.owners.nodes`, `picks.transitions`.

### Identifiers

| Thing | Form | Unique within | Made by |
| --- | --- | --- | --- |
| map | `[a-z0-9_-]{1,128}`: lowercase UUID v4 for editor and generator maps, folder slug for converted originals | everywhere | editor: `crypto.randomUUID()`; importer: the slug, never UUID-shaped (one that would be gets suffix `-map`) |
| sub-map | `s<n>` | the map | importer: order of first `travelToMap`; editor: largest `n` + 1 |
| rule, folder | `r<n>`, `f<n>` | script document | importer: `r<index>`, one folder `f1`; editor: largest `n` + 1 |
| point, area, square | `p<n>`, `a<n>`, `sq<n>` | script document | importer: order of first use; editor: largest `n` + 1 |
| group, unit | `g<n>`, `u<n>` | script document | importer: order of first use, units in placement order |
| tribute, signal | `tr<n>`, `sg<n>` | script document | importer: `n` is the slot; editor: largest `n` + 1 |
| text | `t<n>` | texts document | importer: `n` is the original string id; editor: largest `n` + 1 |
| page | `pg<n>` | briefing document | importer: `n` is the original cutscene id; editor: largest `n` + 1 |
| asset | 16 lowercase hex digits starting the SHA-256 of the stored bytes | the map | computed |
| seat | integer 0..15 (`MAP_PLAYER_SLOTS`) | the script | authored |

- `n` is decimal, no leading zeros, at most 9 digits. For texts and pages, `n` is also the lowered
  number. Elsewhere it means nothing.
- A reference with the wrong prefix refuses the map.
- Scope: the main map's script and meta reference the map's texts, briefing and assets. A sub-map's
  script references its own texts and briefing and the map's assets.
- A dangling reference refuses the map, naming the field's path and the id. The editor still saves
  the map as a draft. `listing.mode.of` need not resolve; the editor warns of a dangling one.

A seat field holds 0..15 or a named form. Each named form lowers to script player 20
([MISSIONS.md](MISSIONS.md)):

| Form | Means | Allowed in |
| --- | --- | --- |
| `'wild'` | owner of wild animals | every rule line `seat` field and both roles of two-seat kinds, except the info line actions. Read only in `seat` of `spawnAnimal`, `animalCount`, `animalCountInArea` and `from`, `to` of `transferAnimalsInArea`; elsewhere it warns (`script.wildSeatUnread`). An animal unit owned by `'wild'` is wild; no other unit takes it |
| `'every'` | every existing player | `seat` of `clearInfoLine`, `showInfoText` and the five counting `showInfo*` actions |
| `'any'` | any seat | `seat` of the computer conditions `someoneInArea`, `buildingInArea`, `soldierCount` |

A seat missing from `seats` warns (`script.unlistedSeat`). A converted script may address one.

### Texts and languages

- A **language record** is an object keyed by language code: three lower-case letters, at most 16
  codes. This release reads `LANGUAGES` (`pol`, `eng`, `ger`, `rus`, `ita`, `chs`, `cht`;
  `packages/data/src/languages.ts`). Other codes are kept and passed over; a new language never changes
  the format. Written order: known languages in that order, then others by code.
- A **`MapText`** is a language record of strings with at least one language and no empty value. An
  emptied translation is removed. Only a texts document record may hold no language.
- A texts document translation and a converted page paragraph hold at most 16,384 characters
  (`MAX_TEXT_CHARS`).
- A text missing in `meta.language` warns. The game falls back along the registry order.

### Content names

A map names pack records by name, never by type id. Each space (`mapContentNames`,
`packages/data/src/map-format/content-names.ts`) is format API from release 0.9.0:

| Space | A name is | Held in |
| --- | --- | --- |
| `tribes` | tribe slug; an animal species is a tribe | `tribe`, `species` |
| `jobs` | job slug; an animal's age is a job | `job`, `age` |
| `goods` | good slug | `good`, `gathers`, stock, trades, equipment |
| `vehicles` | vehicle slug | `vehicleType` |
| `buildings` | house type slug | `houseType` |
| `houses` | `[GfxHouse]` EditName, at its chain's levels | `house` with `level` |
| `experienceTracks` | `jobExperience` slug | `experience[].track` |
| `palettes` | `randompalette.ini` recipe | a people group's `palettes` |
| `landscape` | `[GfxLandscape]` EditName | `objects.names`, `object` |
| `patterns` | `GfxPattern` EditName | `ground.names` |
| `transitions` | `GfxPatternTransition` EditName | `transitions.names` |
| `materials` | ground material: a pattern's smallest `GfxPattern` edit group | `materials.names` |

- Modules use the same slugs for tribes, jobs, goods, vehicles and house types.
- A content name holds 1..256 characters (`MAX_NAME_CHARS`; the content's longest has 38).
- A name is never renamed or removed. A rename adds the old name to `CONTENT_NAME_ALIASES`
  (`packages/data/src/map-format/content-aliases.ts`) and needs no format version.
- Under an alias: every reader gets documents with the current name (`validateMap` returns them so);
  lowering writes the new name; the editor's next save writes every document; a terrain dictionary
  then holding a name twice keeps it once, its lanes following.
- The real-content tier pins a hash of every name per space. It fails when a name disappears without
  an alias.
- "Validation" stage 7 checks names against the running pack.

### Canonical form

A writer emits one form: equal content, equal bytes. A reader accepts any key order, whitespace and
lane width.

- Text: `JSON.stringify` without indentation, UTF-8 without byte order mark. A line break precedes each
  top-level key, the closing brace, and each entry of any list or record named `units`, `places`,
  `groups`, `rules`, `pages`, `texts` or `assets`. No final line break.
- Keys in this file's table order. Absent optional fields are left out, never `null`. `null` marks only
  an unfilled rule line or computer seat field ("Typed lines").
- Flags outside rule lines are written only as `true`, named for the exception (`active`, `visible`,
  `repeat`, `skip`, `neverDies`, `planOnly`, `sticky`, `once`). `false` is refused. A rule line `flag`
  field takes both values.
- Required lists are always written. Optional lists refused empty: `lobby.hidden`, `switchedOff`, a
  group's `palettes` and `trades`, a unit's `stock`, `experience` and `behavior`, `equipment.misc`, a
  siege target's `landings`, a gear step's `grants` and `weaponUpgrades`.
- Value defaults ("Defaults") are left out, as is an empty `civilians`. Exception: parsing writes out
  the module defaults `chancePct`, `extraChancePct` and `revealNodes`, so every writer stores them.
- Sets parse sorted: `seats`, `computer`, `lobby.offers` by seat; `lobby.hidden` ascending; a seat's
  `allowed` and `switchedOff` in table order; `relations` by `from`, `to`; `relationFlags` by `kind`,
  `a`, `b`; mask names by bit. Id-keyed records ascend by number; language records as "Texts and
  languages". Other lists keep the author's order.
- Lanes at narrowest width, sets gap-coded, an all-zero `tints` left out. `shade` and `roughness` hold
  only values differing from the computed ones, ascending, derived with `laneExceptions`
  (`packages/data/src/map-format/derive/`). A terrain document is canonical only as `encodeTerrain`
  (`terrain-lanes.ts`) writes its decoded lanes.
- Numbers are JSON integers; the format has no fractions.

A save byte-equal to the stored documents writes nothing. `identity.revision` and `identity.saved`
change only with a document. Fingerprints hash parsed documents; whitespace changes none.

### Defaults

An absent optional field's meaning belongs to the format, never to a game constant.
`packages/data/src/map-format/defaults.ts` gives every optional field (`TERRAIN_DEFAULTS`,
`SCRIPT_DEFAULTS`, `META_DEFAULTS`, `TEXTS_DEFAULTS`, `BRIEFING_DEFAULTS`) one meaning, the "Absent"
column of each table:

| Meaning | Absence stands for | Lowering writes |
| --- | --- | --- |
| a value (`civilians.target` 80, a grant's `chancePct` 100) | that value; written out is accepted too | the value |
| none | nothing: no name, label, cap, flag, entry, place or module part | the game's form of nothing |
| standard | the game's standard rules or the room (absent module, seat without idle post, room setting, a person's own hit points); only for fields that configure nothing, and free to change in any release | |

- A default belongs to the format version. Changing one is a format change; its step writes the old
  value into maps that left the field out.
- `packages/data/test/map-format/defaults.test.ts` fails for an optional field without an entry. It
  also requires a script lowered with value defaults omitted to equal one with them written.

### Lengths

Every list and id-keyed record has a maximum length; a longer one refuses the map unread at
"Validation" stage 4. This bounds a hostile document's cost. The bounds lie far past content maps and
past what a 1000 x 1000 map uses:

| List | Longest | Most on a content map |
| --- | --- | --- |
| `places`, `groups`, `units`, `families`, `start.bans`, a folder's `rules`, `texts` (`MAX_LONG_LIST_ENTRIES`) | 65,536 | 2,422 units, 526 rules, 497 places |
| `meta.subMaps` | 256 | 4 |
| a name dictionary; `transitions.names` | 65,536; 10,922 | 927 patterns |
| `meta.assets`; `fish`; `victory`; a victory row's goods; a `combined` condition's conditions | 512; 500; 19; 8; 10 | |
| a language record | 16 | 7 |
| a module's lists | as its table states | |
| every other list (`MAX_LIST_ENTRIES`) | 4,096 | 242 blocks on a page, 240 relations, 61 actions in a rule, 60 papers, 40 tasks of a computer seat |

- A reader stops checking a list after 8 failed entries (`MAX_REFUSED_ENTRIES`) and reports how many
  it checked. A uniqueness check names 8 repeats, then stops. Both live in `boundedLists`
  (`packages/data/src/map-format/bounded.ts`), which every document schema uses.
- A `label` holds 1..256 characters (the editor offers 64). It is the author's name for a thing; the
  player never sees it and no check reads it.
- Other texts are bounded by the 64 MiB document cap. A finding cuts any text it carries to 300
  characters.

## Terrain document

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `header` | Header | required | `document: 'terrain'` |
| `width`, `height` | integer 1..1024 | required | size in cells; the editor makes 60..1000 a side |
| `materials` | `{ names, cells }` | required | editor-only: ground material at each cell's vertex (the corner `elevation` lifts); `names` are `GfxPattern` edit groups |
| `ground` | `{ names, a, b }` | required | pattern of each cell's top (`a`) and bottom (`b`) triangle; `names` are `GfxPattern` EditNames |
| `transitions` | `{ names, layers: [{ a, b }, { a, b }] }` | required | two overlay layers per triangle, the first drawn over the second; `names` are `GfxPatternTransition` EditNames |
| `elevation` | cell lane | required | vertex height |
| `tints` | cell lane | none: untinted | `vertexcolors` palette index, 0 untinted |
| `shade` | `{ cells: set, values }` | required | cells whose slope shade differs from the computed one, and their shade |
| `roughness` | `{ nodes: set, values }` | required | nodes whose walking roughness differs from the computed one, and their roughness |
| `roads` | `{ nodes: set }` | required | nodes the road covers |
| `objects` | `{ names, nodes: set, types, levels, owners: { nodes: set, seats } }` | required | landscape objects, one per node: trees, stones, deposits, crops, decor, shore waves, walls, gates |
| `fish` | `{ hx, hy, count }[]` | required | at most 500 swarms, each at a lattice node (`hx`, `hy` 0..4096) with 1..30 fish |
| `picks` | `{ transitions: set }` | required | editor-only: cells whose overlays the author picked by hand |

| Lane | Per | Values | Width a writer reaches |
| --- | --- | --- | --- |
| `materials.cells`, `ground.a`, `ground.b` | cell | index into `names` | u8; u16 past 256 names |
| `transitions.layers[].a`, `.b` | cell | 0 none; else `record * 6 + pair + 1`, `record` indexing `names`, `pair` 0..5 | u8 up to 42 records, then u16 |
| `elevation` | cell | 0..255 | u8 |
| `tints` | cell | 0..255 (`VERTEX_PALETTE_ENTRIES - 1`) | u8 |
| `shade.values`, `roughness.values` | exception | shade 0..255; roughness 0..15 (`ROUGHNESS_MAX`) | u8 |
| `objects.types`, `objects.levels` | object | index into `objects.names`; level 1..255 | u8, u16 past 256 types; u8 |
| `objects.owners.seats` | owned object | seat 0..15; `owners.nodes` ⊆ `objects.nodes` | u8 |
| every set | | gap-coded indexes | u32 or narrower |

- **Dictionaries**: each name once (a repeat refuses the map), none empty. Limits: "Lengths"; 10,922
  transition records is the most a u16 lane indexes. A reader keeps index lanes at u16 whatever the
  file's width.
- A writer keeps a dictionary as read, order and unused names included, and appends new names.
  ("Fingerprints and saves" hashes both.)
- `TRANSITION_VARIANTS`, six corner variants per transition record, is fixed in format 1. The game
  reads lowered lanes as they stand, so its own count must match; the build checks it.
- Missing from the pack: a `ground.names` or `objects.names` entry a lane uses refuses an editor or
  generator map at "Validation" stage 7 and warns on a converted original. An unused name plays no
  part. A missing transition record or material only warns: transitions only draw, and the game never
  reads `materials`.
- **`objects.levels`** means what the landscape class of the object's `[GfxLandscape]` record reads.
  A stage is one drawn state of the graphic, counted from the lowest. Stage counts, `maxValency` and
  the chest table belong to the pack and engine; a pack changing them changes what stored levels mean.

  | Landscape class | `level` is | Editor writes |
  | --- | --- | --- |
  | growing plant (tree, bush, crop, herb) | growth stage; the highest is full-grown | 1..stage count |
  | deposit or rock yielding a good | fill: `floor(units × level / stages)` of the graphic's `maxValency` units, at least 1 | 1..stage count |
  | other object of several stages (decor, barren rock) | the stage drawn | 1..stage count |
  | object of one stage | nothing | 1 |
  | goods pile | units lying there | 1..the graphic's `maxValency` |
  | chest | contents type, a key of the engine's chest table (`CHEST_CONTENTS`, `packages/sim/src/systems/chests/contents.ts`); 13 and 100 hand out nothing, for chests whose rule pays | a type with a row |
  | wall or gate | condition 1..100, the share of hit points it starts with; a damaged post stands lower in the ground | 1..100 |

  The loader checks 1..255 only. A level past a class's range draws the highest stage. Maps index the
  chest table and the `vertexcolors` palette (used by `tints` and the tint actions) by number: rows are
  added, never renumbered or removed. Tests pin both.
- **Owners**: only walls and gates have one; the loader ignores others. Chests have no owner.
- **`roads`**: there is one road, so the lane is its node set. Each node draws one of the road's two
  texture variants by a fixed hash of the node, like a road built in a match. A stored node no walker
  can stand on stays in the document and is not laid.
- **`fish`**: a swarm references no continent. It belongs to the water of the computed continent at
  its node.
- **`materials`** is required. A writer without materials (the external generator) infers them like
  the importer: a vertex stores the highest-priority material of its six touching triangles.
  [MAP-GROUND.md](MAP-GROUND.md) holds the material, priority and baking rules. The editor's palette
  offers 24 of 30 materials; `road all` and `house all`, which no tool writes, stay valid.
- **`picks`**: with „Chroń ręcznie poprawione pola” on (default, not stored), a stroke leaves a picked
  cell's `transitions` and `shade` and a node's `roughness` exception alone. With it off, a stroke
  touching the cell or a neighbour recomputes it and drops it from `picks`. „Popraw pole” writes a
  cell's layer 1 from the first two transition records of its ground kind and adds it to `picks`.
  „Przywróć dobór automatyczny” removes it and recomputes the cell.
- A stroke rewrites a triangle's pattern only where its material changed, and a transition only where
  the rule's answer changed. Imported values the rules do not reproduce stay until a stroke changes
  what they rest on.

### Stored and computed lanes

| Lane | Kind | Rule | Measured on the 179 content maps |
| --- | --- | --- | --- |
| ground, transitions, objects, elevation, tints, roads, fish | stored | authored or baked by the editor | |
| continents | computed at load, never stored | flood fill over nodes typed land, water or void by their touching triangles; neighbouring nodes of one type join, without the edge rule and the map frame; a region under 20 nodes is void (0); regions numbered from 1 in row-major order of their first node | same partition up to renumbering on 151; at least 98.97% of nodes on the rest. Fishing changes on 18 maps: 408 swarms with 9,725 fish, whose original continent number differs from the lane at their node and which no fisher reached in the original, become fishable |
| brightness | computed at load; `shade` exceptions overwrite | with `h` the cell's height, `b` the height two rows below, `c` the height west of that and `w` the height west of its south-west neighbour: `d = 3 · (h − c) + b − w`, `s = 127 + trunc(3d / 2)`, `trunc` toward zero; shade `200 + trunc((s − 200) / 4)` above 200, `60 − trunc((60 − s) / 4)` below 60, else `s`, clamped to 4..255. 0 when a triangle at the vertex is logic type 0 or off the map, or a height read is off the map | every cell; exact on 129 of 130 owned `map.dat` files |
| roughness | computed at load from the continents; `roughness` exceptions overwrite | 0 off any continent; 1 on a road node; else the floor of the mean `moveresistance` (`trianglepatterntypes`) over touching triangles of the node's kind (walkable on land, water on water); a pattern the content lacks is land of resistance 0 | 29,513,975 of 29,515,512 nodes; exact on 148 maps; 1,537 exceptions on 31 |

- Ground and transitions are stored. The editor bakes them from `materials` around each stroke, by
  editor rules outside the format ([MAP-GROUND.md](MAP-GROUND.md)). The game draws stored values
  whatever wrote them.
- The rules (`packages/data/src/map-format/derive/`) are integer-only and deterministic: the
  simulation reads continents and roughness, and brightness must match byte for byte between editor
  and game.
- All three read the pack's ground tables (pattern logic type; a logic type's walk, water and
  `moveresistance`). A pack changing them changes every map's computed lanes. Stored exceptions stay.
- The continent rule is format meaning: fishing, the computer player and `buildingOnLand` read it. No
  map stores an exception to it. Changing it raises `MAP_FORMAT_VERSION`; the step adds a field naming
  an older map's rule, and the engine keeps that rule's code.
- The brightness and roughness rules are engine behavior. A release may change them with a note and
  no step. Exceptions stay absolute values.

## Script document

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `header` | Header | required | `document: 'script'` |
| `seats` | Seat[] | required | roster, a set by seat ("Seats and the lobby") |
| `lobby` | Lobby | none | lobby table; present on a multiplayer map |
| `victory` | VictoryRow[], at most 19 | required | how a multiplayer seat wins or loses ("How a match ends") |
| `relations` | `{ from, to, stance }[]` | required | directed stances, a set |
| `relationFlags` | `{ kind, a, b }[]` | required | flags of unordered seat pairs, a set |
| `start` | Start | required | papers, bans, weather ("Start") |
| `places` | Place[] | required | every location a rule or plan names |
| `groups` | Group[] | required | numbered groups of people, vehicles, buildings or animals |
| `signals` | `{ id, slot, label? }[]` | required | `slot` 0..99, unique: the computer condition slot it raises |
| `tributes` | `{ id, slot, label? }[]` | required | `slot` 0..39, unique |
| `folders` | Folder[], at least one | required | rules in run order ("Rules") |
| `computer` | ComputerSeat[] | required | computer plans, a set by seat ("Computer seats") |
| `modules` | Modules | required | added mechanics ("Modules"); `{}` for none |
| `units` | Unit[] | required | placed units, in placement order |
| `families` | Family[] | required | couples and children among placed people |

The document holds typed fields only; it has no place for an original's raw line. Keys follow the
order above.

- `relations`: `stance` is `'friend'`, `'neutral'` or `'enemy'`. One row per `(from, to)`,
  `from ≠ to`. A pair without a row starts neutral (`mapSeatRelations`,
  `packages/data/src/map-lobby.ts`). A team is a set of seats all `friend` both ways; victory and
  shared vision read teams. The editor shows the largest such sets as „Drużyna 1”, „Drużyna 2”, ordered
  by lowest seat.
- `relationFlags`: `a < b`, one row per `(kind, a, b)`.

  | `kind` | Effect |
  | --- | --- |
  | `locked` | the pair's stance cannot change |
  | `hidden` | the pair is left out of the diplomacy window |
  | `detailsHidden` | its details are hidden there |
  | `firstMeetingSilent` | no first-sighting message between the two; the game does not read it yet |

### Seats and the lobby

A seat (`seats[]`):

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `seat` | 0..15 | required | script player |
| `control` | `'human' \| 'computer' \| 'none'` | required | who plays; `none` is closed |
| `tribe` | tribe slug | required | its people |
| `color` | color name | required | `PLAYER_COLOR_NAMES`: the original's ten (`blue`, `red`, `yellow`, `cyan`, `green`, `purple`, `grey`, `orange`, `neon`, `black`), then `spring`, `teal`, `azure`, `indigo`, `magenta`, `pink`, `maroon`, `navy`, `khaki`, `brown`, `forest`, `plum`, `white`, `lavender` |
| `name`, `shortName` | text id | none | seat name, short name |
| `neverDies` | `true` | none | never counts as dead |

The lobby table (`lobby`):

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `offers` | `{ seat, allowed: ('human' \| 'computer' \| 'none')[] }[]` | required | controls offered per seat; a set by seat, `allowed` in that order |
| `hidden` | seat[] | none | seats the lobby and map card leave out |
| `fixedColors` | `true` | none | players cannot change authored colors |

The lobby reads `control` and the seat's `offers` row (`mapSlotEligibility`,
`packages/data/src/map-lobby.ts`):

| Question | Yes when |
| --- | --- |
| a person may take it | not closed and the row offers `human`; or no row and `control: 'human'` |
| the machine is allowed | the row offers `computer`, or there is no row |
| reserved for the map's computer („AI mapy”) | no person may take it, not closed, machine allowed. The engine's computer player plays it, plus its `computer` plan if any |
| an untaken person's seat is computer-played („Komputer”) | `control: 'computer'` and machine allowed. Else it idles in a room; the single-player lobby fills it with the computer when the machine is allowed |

The editor's control choices:

| Control | On | Written as | Lobby shows |
| --- | --- | --- | --- |
| Człowiek | Scenariusz | `control: 'human'`; no lobby table | the player's seat |
| Komputer | Scenariusz | `control: 'computer'`; no lobby table; no `computer` entry | „AI mapy” (engine's computer player) |
| Komputer | Potyczka | `control: 'computer'`, offers `['computer']`; no `computer` entry | „AI mapy” (engine's computer player) |
| AI mapy | both | as „Komputer”, plus a `computer` entry | „AI mapy” (the plan and the engine's player) |
| Wybiera pokój | Potyczka | `control: 'computer'`, offers `['human', 'computer', 'none']` | a person's seat; „Komputer” when untaken; „Brak” on the room's choice |
| Zamknięte | both | `control: 'none'` | absent |

Any other combination shows as the first match of: Zamknięte; Bezczynny (not closed, no person, no
machine: idle; read, never written); AI mapy (reserved, with a `computer` entry); Komputer (reserved,
without); Człowiek (a person may take it; row absent or offering only `human`); Wybiera pokój (any
other seat a person may take).

### How a match ends

A victory row (`victory[]`):

| `kind` | Fields | Holds for a seat when |
| --- | --- | --- |
| `goods` | `goods`: `{ good, amount }[]`, 1..8, amount 1..2147483647 | it holds the goods |
| `inhabitants` | `count` 1..2147483647; `soldiers: true` (absent none) counts soldiers only | it has that many people |
| `wonByRule` | | a rule's `winMatch` named it |
| `lostByRule` | | a rule's `loseMatch` named it |

- With a `lobby` table the map plays by `victory`. The first row holding for a seat decides it for
  good. A seat that dies out loses. `winMatch` and `loseMatch` decide their seat with or without a
  `wonByRule` or `lostByRule` row.
- Last one standing: when no played rule (not `skip`) has `winMatch` or `loseMatch` and no row counts
  goods or inhabitants, once one of two or more seats is out, the remaining seats win if every pair is
  friends both ways. A `neverDies` seat is no rival. No map stores this default; the editor's „Ostatni
  na mapie” writes nothing.
- Without a `lobby` table, the map ends by its rules and by seats dying out. `victory` rows there warn
  (`script.victoryWithoutLobby`).
- When a seat counts as dead is free to change.

### Places, groups, units

A place (`places[]`). `hx`, `hy` are 32-bit integers; a node off the lattice warns:

| `kind` | Id | Fields | Meaning |
| --- | --- | --- | --- |
| `point` | `p<n>` | `hx`, `hy`, `label?` | one node |
| `area` | `a<n>` | `hx`, `hy`, `range` 0..2147483647, `label?` | hexes within `range` of the node; 0 is the node alone |
| `square` | `sq<n>` | `hx`, `hy`, `range` 0..2147483647, `label?` | square of half-side `range` round the node; only `setWeather` reads it |

Rules and computer tasks name locations only through places. Modules, pages and weather rectangles
hold nodes inline.

A group (`groups[]`):

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `id` | `g<n>` | required | |
| `kind` | `'people' \| 'vehicles' \| 'buildings' \| 'animals'` | required | a unit joins only a group of its own kind |
| `number` | 1..2147483647 | required | the game's mission object id; unique per kind, `buildings` and `animals` sharing one space. Explicit because the game also numbers groups at run time (`personCount`, `groupPeopleInArea`, `regroupVehicles`) |
| `label` | label | none | |
| `name` | text id | none | `people` only: carried by the group's first placed person |
| `palettes` | recipe names | none | `people` only: `randompalette.ini` recipes laid on every placed member |
| `trades` | `{ give: Goods, take: Goods }[]` | none | `buildings` only: trade agreements its houses offer |

Group 0 does not exist; rule fields say `'untagged'` or `'none'` ("Typed lines").

A unit (`units[]`) has `id` (`u<n>`), `kind`, `hx`, `hy` (0..4096, on the map), optional `label`, and
by kind:

| `kind` | Fields | Absent | Meaning |
| --- | --- | --- | --- |
| `building` | `seat` | required | owner |
| | `house` | required | `[GfxHouse]` EditName; with `level` the identity whose pack record gives look, house type and people |
| | `level` | required | 0..255, position on the house's chain from 0 |
| | `group` | none | a `buildings` group |
| | `stock` | none | Goods[], one entry per good |
| | `conditionPct` | none: full | 1..99, starting share of hit points |
| `person` | `seat` | required | owner |
| | `tribe`, `job` | required unless `noPeople` | people and trade slugs |
| | `noPeople` | none | `true`: a man of no people, without `tribe` and `job` |
| | `group` | none | a `people` group |
| | `behavior` | none | person trait names, at least one ("Masks") |
| | `gathers` | none | good slug he gathers |
| | `home`, `work` | none | building units he lives in, and works at or is posted to |
| | `crews` | none | `{ vehicle: unit id, inside?: true }`: his vehicle; aboard with `inside` |
| | `experience` | none | `{ track, amount 1..2147483647 }[]` |
| | `equipment` | none | `{ armor?, boots?, tool?, misc? }`: good slugs; `misc` 1..4 carried goods; never empty |
| | `hitpoints` | standard: his people's | 1..1000000, own hit point pool |
| | `scalePct` | none: full size | 50..200, never 100; drawn size about his feet |
| `animal` | `seat` | required | owner, or `'wild'` |
| | `species` | required | animal tribe slug |
| | `group` | none | an `animals` group |
| | `behavior` | none | animal trait names, at least one |
| `vehicle` | `seat`, `tribe`, `vehicleType` | required | owner, people and vehicle slugs |
| | `group` | none | a `vehicles` group |
| | `stock` | none | Goods[] |
| `signpost` | `seat` | required | owner |

`Goods` is `{ good, amount }`: good slug, 1..2147483647. A family (`families[]`) is
`{ kind: 'couple', woman, man }` or `{ kind: 'child', child, mother }`, each a person unit id.

- **Order.** The world build creates units kind by kind (buildings, vehicles, persons, animals,
  signposts), each in `units` order. Entity ids and spawn random draws follow that order.
- **A seat's start** is its first `building` in `units` order whose house record is the headquarters
  (building id `headquarters` in the IR), else its first unit. A seat without units has no start. No
  headquarters is needed: the camera opens on the seat's people (`mapStartFocus`,
  `packages/app/src/game/map/start.ts`).
- **Names.** Outside building units, house types are slugs in `houseType`. `species` also takes an
  animal tribe without a living record (butterflies): drawn, never simulated.
- **`noPeople`**: the man is placed idle in tribe 0, drawn nowhere, and counts as an adult man of his
  seat. The original places a `sethuman` with names no table holds the same way
  ([MISSIONS.md](MISSIONS.md)). He holds no equipment, home or work.
- **`home`, `work`** attach him in that role. Original behavior: a home takes him only with room for
  his family; a workplace only if it employs his trade and has a free post. A misfit attaches nothing;
  the editor warns.
- **`experience`**: `track` is a `jobExperience` slug, `fight` (his single fight counter) or
  `catapult` (a catapult commander's aim).
- **`equipment`** is held from the start. Each good fills its equip class's slot. His `job` must allow
  it (`mayStartWith`, `packages/sim/src/systems/spawn/start-equipment.ts`): a grown non-hero man
  anything his trade may wear; a hero only carried goods that work without needs; women and children
  nothing. There is no weapon slot; a soldier holds his class weapon.
- **`hitpoints`, `scalePct`** are a grown person's own. He starts full and heals to his pool.
  `scalePct` changes only look and picking box. On a baby's or child's job (`mayTakeOwnBody`) either
  refuses the map (`contentNames.unfitBody`). Bounds are shared with `opennorthland.json` `people`
  (`packages/data/src/schema/actors/body.ts`).
- **`conditionPct`**: the building starts at `floor(pool × conditionPct / 100)` hit points, at least
  1, marked damaged so builders mend it, and smokes and burns by that share. A finished vehicle house
  ignores it.

#### Masks

`behavior` (unit or line) and `chestContents` are name sets from `packages/data/src/map-format/masks.ts`,
written in bit order. Lowering writes the original's bits ([MISSIONS.md](MISSIONS.md) "Human behaviour
flags" explains each).

- An unnamed bit is written `bit<n>`, `n` 0..31, kept and lowered as is.
- `bit<n>` reads for every bit and parses to the bit's name where one exists. A name added later keeps
  old `bit<n>` readable. A bit named twice is refused.
- Our own flags never take a free bit; they become named fields.

| Bit | Person trait | Animal trait | Chest contents |
| --- | --- | --- | --- |
| 0 | `needsFrozen` | `fixedPlace`: fixed work centre | `soldiers` |
| 1 | `idle`: does not work | `neverBreeds` | `tower` |
| 2 | `passive` | `staysClose`: narrow stay range | `catapult` |
| 3 | `invulnerable` | `takesNoDamage` | `goods` |
| 4 | `noMessages`: raises no notices | | `buildingsAndPapers` |
| 5 | `uncontrollable` | | `empty`: places nothing |
| 6 | `jobLocked` | | `potions` |
| 7 | `imported`: import marker | | `amulets` |
| 8 | `walksAnywhere`: unlimited walk range | | `wolves` |
| 9 | `walksSlowly` | | `armor` |
| 10 | | | `lions` |
| 11 | `noJobExperience` | | |
| 12 | `shoesLast`: shoes do not wear | | |
| 13 | `hiddenFromAnimals` | | |
| 14 | `ghost` | | |
| 15 | `quietBlow`: a blow raises no alarm | | |
| 16 | `spawnsDefending`: a weresnake or werewolf starts defending | | |
| 17 | `walksFast` | | |
| 18 | `ageless` | | |
| 19 | `glows` as a hero | | |

The one named building trait, set alone by `setBuildingBehavior`, is bit 0, `indestructible`.

### Start

| Field | Type | Meaning |
| --- | --- | --- |
| `papers` | Paper[] | each seat's starting papers, in hand-out order |
| `bans` | Ban[] | what a seat may not learn, build or make |
| `weather` | `{ kind: 'rain' \| 'snow' \| 'sand', min: { hx, hy }, max: { hx, hy }, density }[]` | rectangles; `min`, `max` corner nodes (32-bit integers); `density` 0..10000 = full (`MAP_WEATHER_DENSITY_FULL`) |

A paper is `{ seat, kind }` plus a name by kind:

| `kind` | Name field | Lowered code |
| --- | --- | --- |
| `indulgence` | | 1 |
| `placeAny` | | 2 |
| `placeHouse`, `placeStockedHouse`, `buildPermit` | `houseType` | 3, 4, 5 |
| `learnPermit` | `job` | 6 |
| `producePermit` | `good` | 7 |

The codes are the format's own (`PAPER_KIND_CODES`, `packages/data/src/map-format/script.ts`). The
game spends the three placing kinds on a placement; the others are only listed.

A ban is `{ seat, tribe, kind }`, `kind` `job`, `houseType` or `good`, with the slug in the field of
that name. While the seat plays `tribe`, it may not learn, build or make it. No row allows; rules lift
bans (`allowJob`, `allowHouseType`, `allowGood`).

### Rules

A folder (`folders[]`) is `{ id, label?, rules }`. Folders are one level deep. Run order concatenates
their rules. A new map has one empty folder `f1`.

A rule:

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `id` | `r<n>` | required | |
| `label` | label | none | author's name |
| `active` | `true` | none: off | on at the start |
| `visible` | `true` | none | listed among mission goals |
| `objective` | text id | none: lists nothing | text it is listed by |
| `require` | `'all' \| 'any' \| 'half' \| 'none' \| 'never'` | required | conditions needed ("Rule semantics" 6) |
| `conditions` | line[] | required | judged in order |
| `actions` | line[] | required | run in order |
| `repeat` | `true` | none | switches itself on again as its last action |
| `skip` | `true` | none | runs as a rule that does nothing |

- **Repeat**: the world build appends the self switch-on. It is never stored as a line.
- **Interval and pause**: a repeating rule has one time condition. A `timePassed` that is the last but
  not the only condition is the pause („nie częściej niż co”). Otherwise the first `timePassed` is the
  interval. Either paces repeats only under `require: 'all'`. The editor keeps the pause last. No
  field marks it. A repeating rule without a time condition warns (`script.repeatWithoutTime`).
- **Skip**: lowers to an empty rule (inactive, invisible, no lines), so other rules keep their index.
  `require: 'never'` differs: that rule never fires, but its conditions are judged and other rules may
  read it.

### Typed lines

A condition or action is `{ kind, ...fields }`.

- Every field of a kind is written, neutral values too (`[]` no trait, `'none'` no group, `false`).
- An unfilled field holds `null`. The editor saves it; the loader refuses the map at "References"
  with the path (`references.emptyField`). Deleting a seat, place, group, page, text, tribute or signal
  sets the lines' fields naming it to `null`.
- The kinds are ours; the game reads a line by field names. Each kind except `never` and
  `equipPeople` stands for an original goal or result (`groupPeopleInArea` for two the game runs
  alike). [MISSIONS.md](MISSIONS.md) "Goals" and "Results" give original names and effects. `CloseMap`
  has no kind: the game does not run it (`RESULTS_NOT_RUN`).
- Naming: a condition is a statement, subject first; counting ones end in `Count` (heads, things) or
  `Amount` (goods), then `InArea` if they take an area. An action is an order, verb first; a set and
  clear action is `set<Thing><State>` with a boolean named as the state. No kind is both.

Value types (`LINE_VALUES`, `packages/data/src/map-format/lines.ts`). A field named as its type alone
(`area`) holds that type:

| Type | Holds | Lowered |
| --- | --- | --- |
| `seat` | seat 0..15 or `'wild'` | the seat; `'wild'` 20 |
| `wildSeat` | seat or `'wild'` (owner of wild animals) | the seat; 20 |
| `everySeat` | seat or `'every'` (every existing player) | the seat; 20 |
| `tribe`, `job`, `vehicleType`, `good`, `houseType` | content slug; a species is a tribe, an animal's age a job | type id, joined at load |
| `house` | `[GfxHouse]` EditName, with the line's `level` | |
| `landscape` | `[GfxLandscape]` EditName | |
| `point`; `pointOrClear` | point id; or `'clear'` (removes a marker) | its node |
| `area`; `areaOrWholeMap` | area id; or `'wholeMap'`, the only way to reveal everything | node and range |
| `square` | square id | node and range |
| `people`, `vehicles`, `buildings`, `animals` | group id of that kind, or `'untagged'`: everything of the kind never grouped, every seat | group number; 0 |
| `newPeople`, `newVehicles`, `newBuildings`, `newAnimals` | group id receiving what the line makes, counts or renumbers, or `'none'`: no group, removed from any | group number; 0 |
| `newPeopleOrKeep` | as `newPeople`, or `'keep'`: count without regrouping | 12345 for `'keep'` |
| `rule`, `text`, `page`, `tribute`, `signal` | id | rule index in run order; the id's `n`; the slot |
| `map` | sub-map id, or `{ campaign, mission }` for a separate map | "World build" |
| `separateMap` | `{ campaign, mission }`, 32-bit integers, `campaign` never 2147483647 | the pair |
| `stance` | `'friend' \| 'neutral' \| 'enemy'` | the state |
| `personTraits`, `animalTraits`, `chestContents` | name list, possibly empty ("Masks") | the mask |
| `buildingTrait` | one building trait name or `bit<n>` | its bit 0..31 |
| `flag` | `true` or `false` | the flag |
| `seconds`, `range`, `count` | 0..2147483647 | the number |
| `atLeastOne` | 1..2147483647; such a condition needs one match even when asked for none (Original behavior, "Rule semantics" 15) | the number |
| `integer` | -2147483648..2147483647 | the number |
| `limit` | 1..2147483647, or `'all'` | the number; 0 |
| `weather` | `'rain' \| 'snow'` | flag, true for snow |
| `density` | 0..10000 in steps of 100 (the game reads whole hundredths), the `start.weather` scale; 0 clears | divided by 100 |
| `landscapeSize` | 0..255; 0 clears the point | the number |
| `marker`, `infoLine` | 0..9, 0..4 | the number |

`'untagged'`, `'none'`, `'keep'`, `'wholeMap'` and `'clear'` are named forms, never numbers or places
with special coordinates. An `area` of range 0 or on the first row reveals that area. A marker sent to
node (0, 0) stands there. Original behavior: the original says both with zeros; the importer reads
them.

Kinds with the same fields share a row.

| Condition | Fields |
| --- | --- |
| `always`, `never` |  |
| `animalCount` | `seat: wildSeat`, `species: tribe`, `count: atLeastOne` |
| `animalCountInArea` | `seat: wildSeat`, `species: tribe`, `count: atLeastOne`, `area` |
| `animalsGone` | `animals` |
| `animalsRevealed` | `seat`, `animals` |
| `buildingCount` | `seat`, `houseType`, `count: atLeastOne`, `buildings: newBuildings` |
| `buildingCountInArea` | `seat`, `houseType`, `count`, `area` |
| `buildingOnLand` | `seat`, `point`, `houseType` |
| `buildingsGone` | `buildings` |
| `buildingsRevealed` | `seat`, `buildings` |
| `chestInArea` | `area` |
| `civilianCountInArea`, `soldierCountInArea` | `seat`, `area`, `count` |
| `constructionSignAtPoint`, `objectAtPoint` | `point` |
| `deathCount`, `killCount`, `soldierDeathCount` | `seat`, `count` |
| `goodProducible` | `seat`, `tribe`, `good` |
| `goodsAmount` | `seat`, `good`, `amount: count` |
| `goodsAmountInArea`, `goodsAmountInBuildingsInArea` | `seat`, `good`, `amount: count`, `area` |
| `goodsAmountInBuildingGroup` | `buildings`, `good`, `amount: count` |
| `goodsAmountInVehicleGroup` | `vehicles`, `good`, `amount: count` |
| `goodsAmountInVehiclesInArea` | `seat`, `vehicleType`, `good`, `amount: count`, `area` |
| `housedCount`, `inhabitantCount`, `soldierCount` | `seat`, `count: atLeastOne` |
| `jobDiscovered` | `seat`, `tribe`, `job` |
| `peopleAboard` | `people`, `vehicles` |
| `peopleGone` | `people` |
| `peopleHaveJob` | `people`, `job` |
| `peopleInArea` | `people`, `area` |
| `peopleNearBuildings` | `people`, `buildings`, `range` |
| `peopleNearPeople` | `people`, `otherPeople: people`, `range` |
| `peopleOnLand` | `people`, `point` |
| `peopleRevealed` | `seat`, `people` |
| `personCount` | `seat`, `job`, `count: atLeastOne`, `people: newPeopleOrKeep` |
| `pointRevealed` | `seat`, `point` |
| `randomTimePassed`, `timePassed` | `seconds` |
| `ruleActive`, `ruleHolds`, `ruleLastHeld` | `rule` |
| `seatAttacked` | `victim: seat`, `attacker: seat` |
| `seatDefeated` | `seat` |
| `seatInArea`, `signpostInArea` | `seat`, `area` |
| `seatMet` | `seer: seat`, `seen: seat` |
| `seatNearPeople` | `people`, `seat`, `range` |
| `stanceIs` | `from: seat`, `to: seat`, `stance` |
| `tradedGoodsAmount` | `seat`, `partner: seat`, `amount: count` |
| `tributePaid` | `tribute` |
| `vehicleCount` | `seat`, `vehicleType`, `count: atLeastOne`, `vehicles: newVehicles` |
| `vehicleCountInArea` | `seat`, `vehicleType`, `count`, `area` |
| `vehiclesGone` | `vehicles` |
| `vehiclesInArea` | `vehicles`, `area` |
| `vehiclesNearBuildings` | `vehicles`, `buildings`, `range` |
| `vehiclesNearPeople` | `vehicles`, `people`, `range` |
| `vehiclesNearVehicles` | `vehicles`, `otherVehicles: vehicles`, `range` |
| `vehiclesRevealed` | `seat`, `vehicles` |
| `wildAnimalCount` | `species: tribe`, `count: atLeastOne` |
| `workerCount` | `seat`, `job`, `count: atLeastOne` |

| Action | Fields |
| --- | --- |
| `addGoodsInArea`, `removeGoodsInArea` | `good`, `amount: count`, `area`, `housesFirst: flag`, `seat` |
| `addGoodsToBuildings` | `buildings`, `good`, `amount: count` |
| `addGoodsToStock` | `seat`, `good`, `amount: count` |
| `addGoodsToVehicles` | `vehicles`, `good`, `amount: count` |
| `addTributeGoods` | `tribute`, `good`, `amount: count` |
| `allowGood`, `discoverGood` | `seat`, `tribe`, `good` |
| `allowHouseType`, `discoverHouseType` | `seat`, `tribe`, `houseType` |
| `allowJob`, `discoverJob` | `seat`, `tribe`, `job` |
| `clearInfoLine` | `seat: everySeat`, `infoLine` |
| `damageBuildingsInArea` | `seat`, `area`, `hitpoints: count` |
| `damageBuildingsInAreaExcept` | `seat`, `area`, `hitpoints: count`, `buildings` |
| `disembarkPeople`, `removePeople` | `people` |
| `dockVehicles`, `sendVehicles` | `vehicles`, `point` |
| `dropChest` | `chestContents`, `point` |
| `dropChestAnywhere` | `chestContents` |
| `embarkPeople` | `people`, `vehicles` |
| `endMap`, `nothing`, `returnToMainMap`, `switchOffAllRules` |  |
| `endMapWithFilm` | `film: count` |
| `equipPeople` | `people`, `good` |
| `groupPeopleInArea` | `seat`, `area`, `people: newPeople` |
| `groupPeopleOfSeat` | `seat`, `people: newPeople` |
| `groupVehiclesInArea` | `seat`, `vehicles: newVehicles`, `area` |
| `groupVehiclesOnLand` | `seat`, `point`, `vehicles: newVehicles` |
| `healPeopleInArea`, `removeBlockersInArea`, `removeFireAndSmokeInArea`, `removeFogAndWaterfallsInArea`, `removeObjectsInArea`, `removePeopleInArea`, `removeSmokeInArea`, `removeWavesInArea` | `area` |
| `loseMatch`, `stopPeople`, `winMatch` | `seat` |
| `moveCamera`, `removeObject` | `point` |
| `namePerson` | `people`, `text` |
| `openTribute` | `tribute`, `from: seat`, `to: seat`, `text` |
| `placeObject` | `point`, `object: landscape`, `size: landscapeSize`, `force: flag` |
| `playSound` | `sound: count`, `point` |
| `regroupVehicles` | `vehicles`, `toVehicles: newVehicles` |
| `removeAnimals` | `animals` |
| `removeBuildings` | `buildings` |
| `removeVehicles` | `vehicles` |
| `removeVehiclesCapped` | `vehicles`, `withCrew: flag` |
| `revealArea` | `seat`, `area: areaOrWholeMap` |
| `selectPerson` | `people`, `followOnly: flag` |
| `sendPeople`, `teleportPeople` | `people`, `point` |
| `setAreaMagicCircle`, `setAreaMarkers` | `area`, `placed: flag`, `step: count` |
| `setBuildBanInArea` | `area`, `forbidden: flag` |
| `setBuildingBehavior` | `buildings`, `trait: buildingTrait`, `active: flag` |
| `setBuildingLevel` | `buildings`, `level: count` |
| `setBuildingOverlay` | `buildings`, `overlay: count`, `shown: flag` |
| `setGateOpen` | `seat`, `point`, `open: flag` |
| `setPeopleBehavior` | `people`, `behavior: personTraits`, `active: flag` |
| `setPeopleMarked` | `people`, `marked: flag` |
| `setRuleVisible` | `rule`, `visible: flag` |
| `setScreenMarker` | `marker`, `point: pointOrClear` |
| `setSeatPeopleBehavior` | `seat`, `behavior: personTraits`, `active: flag` |
| `setSignal` | `seat`, `signal`, `raised: flag` |
| `setStance` | `from: seat`, `to: seat`, `stance` |
| `setStanceLocked` | `a: seat`, `b: seat`, `locked: flag` |
| `setStorySign` | `point`, `placed: flag` |
| `setWeather` | `square`, `weather`, `density` |
| `showInfoAnimalCountInArea` | `seat: everySeat`, `infoLine`, `text`, `species: tribe`, `area`, `secondNumber: integer` |
| `showInfoBuildingCountInArea` | `seat: everySeat`, `infoLine`, `text`, `houseType`, `area`, `secondNumber: integer` |
| `showInfoGoodsAmountInArea` | `seat: everySeat`, `infoLine`, `text`, `good`, `area`, `secondNumber: integer` |
| `showInfoPersonCountInArea`, `showInfoSoldierCountInArea` | `seat: everySeat`, `infoLine`, `text`, `area`, `secondNumber: integer` |
| `showInfoText` | `seat: everySeat`, `infoLine`, `text` |
| `showPage` | `page`, `current: flag` |
| `spawnAnimal` | `seat: wildSeat`, `species: tribe`, `age: job`, `point`, `animals: newAnimals`, `behavior: animalTraits` |
| `spawnBuilding` | `seat`, `house`, `level: count`, `built: flag`, `point`, `buildings: newBuildings` |
| `spawnPeople` | `seat`, `tribe`, `job`, `point`, `people: newPeople`, `behavior: personTraits`, `count` |
| `spawnPerson` | `seat`, `tribe`, `job`, `point`, `people: newPeople`, `behavior: personTraits` |
| `spawnVehicle` | `seat`, `tribe`, `vehicleType`, `point`, `vehicles: newVehicles`, `withCaptain: flag` |
| `startEarthquake` | `seconds` |
| `switchOffRule`, `switchOnRule` | `rule` |
| `teleportSeatFromArea` | `seat`, `area`, `destination: point` |
| `tintArea`, `tintLandInArea` | `area`, `tint: count` |
| `transferAnimalsInArea` | `from: wildSeat`, `species: tribe`, `area`, `limit`, `to: wildSeat` |
| `transferBuildings` | `buildings`, `seat` |
| `transferEverything` | `from: seat`, `to: seat` |
| `transferEverythingInArea` | `from: seat`, `to: seat`, `area` |
| `transferPeople` | `people`, `seat` |
| `transferVehicles` | `vehicles`, `seat` |
| `travelToMap` | `map` |
| `unlockMap` | `map: separateMap` |
| `withdrawTribute` | `tribute` |

Fields whose name does not say what they hold:

| Kind | Field | Holds |
| --- | --- | --- |
| `tradedGoodsAmount` | `seat`, `partner` | seat whose traders took goods; seat they took them from |
| `setStance`, `stanceIs` | `from`, `to` | seat whose stance it is; seat it is toward |
| `openTribute` | `from`, `to` | payer; payee |
| `showPage` | `current` | page becomes the book's current page, which the book opens on |
| `setSeatPeopleBehavior`, `setPeopleBehavior`, `setBuildingBehavior` | `active` | traits in force after the line; false removes them |
| `setStorySign`, `setAreaMarkers`, `setAreaMagicCircle` | `placed` | markers stand after the line; false removes them |
| `setAreaMarkers`, `setAreaMagicCircle` | `step` | every which ring step takes a marker |
| `selectPerson` | `followOnly` | true: camera follows without selecting |
| `addGoodsInArea`, `removeGoodsInArea` | `housesFirst` | goods go to, or come from, the seat's houses first; `seat` matters only then |
| `transferAnimalsInArea` | `limit` | most animals handed over, or `'all'` |
| `spawnAnimal` | `age` | `adult_animal` or `baby_animal` |
| `placeObject` | `size`, `force` | placed size, 0 clears the point; replace what stands there |
| `tintArea`, `tintLandInArea` | `tint` | row of the pack's `vertexcolors` palette |
| `endMapWithFilm` | `film` | campaign film number |
| `playSound` | `sound` | logic sound type of the pack's sound bank |
| `setBuildingOverlay` | `overlay`, `shown` | the house's overlay slot; whether it shows |
| info line actions | `infoLine`, `secondNumber` | line from the top; number the text's second `%d` prints ("Rule semantics" 16) |

Two lines as the original writes them, as stored, and lowered:

```jsonc
// goal "FindPosByHumans" 200 120 88 10
{ "kind": "peopleInArea", "people": "g3", "area": "a2" }
// groups: { "id": "g3", "kind": "people", "number": 200, "label": "Bjarni" }
// places: { "id": "a2", "kind": "area", "hx": 120, "hy": 88, "range": 10, "label": "Plaża" }
// lowered: { opcode: "FindPosByHumans", humanId: 200, point: { hx: 120, hy: 88 }, range: 10 }

// result "SetHumanX" 3 "viking" "soldier_sword_short" 64 40 201 0 8
{ "kind": "spawnPeople", "seat": 3, "tribe": "viking", "job": "soldier_sword_short",
  "point": "p4", "people": "g7", "behavior": [], "count": 8 }
// lowered: { opcode: "SetHumanX", player: 3, tribe: "viking", job: "soldier_sword_short",
//            point: { hx: 64, hy: 40 }, humanId: 201, behaviour: 0, amount: 8 }, each name
//          joined to its type id at load
```

**Adding to a kind.** Every format 1 field of a kind is always stored. A field a later version adds is
optional, with a default reproducing the old behavior (`AddedField`, `ADDED_FIELDS` in `lines.ts`;
none yet). A line without it reads as the default. The writer omits a field holding its default.
`null` still means unfilled. An older line is byte for byte a line of the later version.

### Rule semantics

A map may rely on every clause in every later release. Changing one is a format change; its step
writes the old behavior into older maps ("Migration"). What the clauses leave open is free to change,
including every approximation [MISSIONS.md](MISSIONS.md) marks. Each kind keeps the meaning
MISSIONS.md's goal and result tables give: what it tests or changes, for whom, where.

1. **Clock and passes.** The rule clock reads 1 on the first live tick and counts game ticks, 12 a
   second. Saves keep it. A pass runs on that first tick and whenever the clock is a multiple of 36
   (every 3 seconds), never otherwise.
2. **Times.** `timePassed` of `n` seconds holds once the clock reaches activation + `12 × n`. Its rule
   fires on the first pass from then: from the start, on clock 36 for 2 seconds, 72 for 3.
3. **Order.** A pass visits rules in run order and reads each switch on arrival. A rule's actions run
   before the next visit. A rule switched on by an earlier rule is judged in the same pass; by a later
   rule, in the next.
4. **Firing.** A holding rule is switched off, runs its actions in order, then `repeat` switches it on
   again (a new activation). Without `repeat` it fires once unless switched on again.
5. **Conditions.** Every condition of a visited rule is judged on every visit, in order, even after the
   verdict is decided. No verdict carries over. Judging may act: `personCount`, `buildingCount` and
   `vehicleCount` group what they count; `randomTimePassed` and `ruleHolds` act per clauses 8 and 9.
6. **`require`.** `all`: every condition. `any`: at least one. `half`: at least half, rounded up.
   `none`: none. `never`: no count. Without conditions, `all`, `half` and `none` hold at once; `any`
   never. The condition kind `never` is one false condition: a `require: 'none'` rule with only `never`
   conditions fires.
7. **Activation** is the clock at the last off-to-on switch: 1 if on from the start, 0 if never on.
   Switching on a rule already on changes nothing and restarts no time.
8. **`randomTimePassed` of `n` seconds** draws whole seconds from `h` to `2h − 1`, `h = floor(n / 2)`,
   from the match's seeded generator, and holds once that time has passed since activation. With
   `n` < 2 it holds at once. The draw stays until its time passes; the next judging draws anew. Which
   time a seed draws is free to change.
9. **Reading other rules.** `ruleHolds` judges the named rule's conditions anew per probe, whatever its
   switch, with every judging effect, and holds when that rule's `require` does. It never fires that
   rule. `ruleLastHeld` applies the named rule's `require` to its last judged conditions; it stays true
   after that rule fired until the next judging. A never-judged rule counts every condition as false.
   `ruleActive` reads the named rule's switch.
10. **Unknown answers.** A condition the game cannot judge (data the map lacks; a `ruleHolds` loop back
    to a rule being judged) is neither true nor false. A rule fires only when its known conditions
    decide `require` regardless of the unknown ones: one known true condition fires `any`; one unknown
    holds back `all` or `none`. `ruleLastHeld` keeps the answer unknown.
11. **What ends a pass.** `showPage` ends the pass after its rule's remaining actions. `switchOffAllRules`
    switches every rule off, its own included; its rule's remaining actions still run. `travelToMap` and
    `returnToMainMap` act after the pass: an end beats any start; of several starts the last wins.
12. **Groups and seats.** An action on a group without living members does nothing. `peopleGone`,
    `vehiclesGone`, `buildingsGone` and `animalsGone` hold while their group has no living member, even
    if never filled. `'untagged'` is everything of the kind in no group, of every seat, whatever seat
    the line names. Placing for, or handing to, an unplayed seat does nothing.
13. **The first of a group.** One member (`namePerson`, `selectPerson`, the vehicle `embarkPeople`
    fills, a group's `name`, a briefing person view) or a capped number (clause 14) is taken in arrival
    order: placed units in `units` order, then rule placements in placing order. Reordering `units`
    changes who that is.
14. **Caps per line.** Moves: 20 people (`teleportPeople`, `teleportSeatFromArea`), 20 vehicles
    (`teleportSeatFromArea`). Removes: 50 vehicles (`removeVehiclesCapped`). Places: 500 people
    (`spawnPerson`, `spawnPeople`). Damages: 100 buildings (`damageBuildingsInArea`,
    `damageBuildingsInAreaExcept`). Levels: 10 (`setBuildingLevel`). Hands over: 50 animals
    (`transferAnimalsInArea`; `limit: 'all'` = 50). A tribute demands at most 5 goods; adding a sixth
    does nothing.
15. **Counting conditions** hold when the tally reaches `count` or `amount`. `personCount`,
    `buildingCount`, `vehicleCount`, `inhabitantCount`, `soldierCount`, `housedCount`, `workerCount`,
    `wildAnimalCount`, `animalCount` and `animalCountInArea` take a `count` ≥ 1. Asked for 0,
    `goodsAmountInBuildingGroup` and `goodsAmountInVehicleGroup` still need one group member, and
    `goodsAmount` one seat building that can hold the good. The other eleven hold at once:
    `goodsAmountInArea`, `goodsAmountInBuildingsInArea`, `goodsAmountInVehiclesInArea`,
    `buildingCountInArea`, `vehicleCountInArea`, `soldierCountInArea`, `civilianCountInArea`,
    `deathCount`, `soldierDeathCount`, `killCount`, `tradedGoodsAmount`.
16. **Info line texts.** In `showInfoText` and counting `showInfo*` texts, the first `%d` prints the
    live count, the second `secondNumber`; `showInfoText` prints 0 for both. Everything else prints as
    written.
17. **Every kind runs** and is promised alike, including kinds no converted original uses: conditions
    `buildingsRevealed`, `vehiclesNearPeople`, `vehiclesNearVehicles`, `peopleNearBuildings`,
    `vehiclesNearBuildings`, `goodsAmountInBuildingsInArea`, `vehicleCountInArea`, `objectAtPoint`;
    actions `showInfoPersonCountInArea`, `showInfoSoldierCountInArea`, `damageBuildingsInAreaExcept`,
    `groupVehiclesOnLand`, `equipPeople`.

### Computer seats

A computer seat (`computer[]`) is the plan its computer player runs beside its own play:

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `seat` | 0..15 | required | the seat |
| `disabled` | `true` | none | neither plan nor computer player runs: the seat stands still, builds nothing, runs no task |
| `planOnly` | `true` | none | computer player off; only the plan's tasks run, keeping what stands |
| `switchedOff` | switch[] | none | computer player parts that are off; a set in table order below |
| `civilians` | `{ target?, cap? }` | value `{ target: 80 }` | `target` 0..2147483647 (absent 80, `FORMAT_AI_UNIT_LIMIT`): civilian men the plan breeds towards; `cap` 1..2147483647 (absent none): people it stops at. Counts only while the plan breeds: not `disabled`, and `planOnly` or `homeExpansion` off |
| `idleArea` | area id | standard | where idle soldiers stand. Absent: the plan posts them at the seat's center while the military part is off; the computer posts them while it runs |
| `conditions` | condition[] | required | what the plan watches, by slot |
| `tasks` | task[] | required | what the plan wants done |

Each switch promises what the computer player stops doing while neither `disabled` nor `planOnly` is
set. A new computer player part falls under a switch or gets a new one, on where a map names none:

| Switch | While off |
| --- | --- |
| `collectResources` | it only staffs standing buildings; the game refills the stores |
| `guideBuild` | no signposts |
| `homeExpansion` | the plan founds families, by `civilians` |
| `houseBuild` | it only rebuilds razed buildings and walls |
| `military` | soldiers stand at their post and run only the tasks |
| `roadBuild` | no roads |

- The game's `houseUpgrade` part gates nothing; it has no switch.
- Times are seconds of game time, 0..360000 (100 hours). Lowering writes ticks, 12 a second.
- Lowering writes `combined.require` as `never` 0, `all` 1, `any` 2, `not` 3, `either` 4;
  `attack.orders` as `MILITARY_MODE_*` in listed order from 0; `houseType: 'any'` as 0.
- Unfilled or pointing at a deleted place, these are `null` and refused at "References" as empty: a
  task's `condition`, `area`, `rally`, `point`; a `combined` entry; a condition's `area`; `idleArea`.

A condition (`conditions[]`) has a `slot` 0..99, unique per seat (the game addresses it by number), and
an optional `label`. `sticky: true` (absent none) keeps it held once it held. A condition reference
(`AiRef`) holds a slot, `'always'` or `'never'`.

| `kind` | Fields | Holds |
| --- | --- | --- |
| `always` | | always |
| `timeSinceStart` | `seconds` | from its time on, counted from map start |
| `timerCycle` | `delaySeconds`, `activeSeconds`, `inactiveSeconds` | after the delay, alternately for the active time, then not for the rest |
| `combined` | `sticky?`, `require: 'all' \| 'any' \| 'not' \| 'either' \| 'never'`, `conditions`: AiRef[] | all, any, `not` the one, `either` exactly one of two, `never` never. `not` takes 1 condition, `either` 2, others 1..10 |
| `delayedChange` | `sticky?`, `of`: slot, `onDeactivation?: true`, `delaySeconds` | its delay after `of` last turned on (off with `onDeactivation`); never before a change |
| `stanceIs` | `sticky?`, `from`, `to`, `stance` | while `from` holds `stance` towards `to` |
| `someoneInArea` | `sticky?`, `area`, `seat`: seat or `'any'`, `enemiesOnly?: true`, `soldiersOnly?: true` | while a person of `seat` (`'any'`: any other seat) is in the area; an enemy with `enemiesOnly`, a soldier with `soldiersOnly` |
| `buildingInArea` | `sticky?`, `area`, `seat`: seat or `'any'`, `enemiesOnly?: true`, `houseType`: slug or `'any'`, `finishedOnly?: true` | while such a building of `seat` (likewise) stands in the area; finished with `finishedOnly`, an enemy's with `enemiesOnly` |
| `seatMet` | `sticky?`, `seer`, `seen` | once `seer` met `seen` |
| `seatDefeated` | `seat` | once `seat` has nobody left |
| `soldierCount` | `sticky?`, `seat`: seat or `'any'`, `count` 0..2147483647 | while `seat` fields at least that many soldiers |
| `signalRaised` | `signal`: signal id, `raised?: true`; no `slot` | while its signal is raised; starts raised with `raised` |

- Always sticky: `always`, `timeSinceStart`, `seatDefeated`. Never sticky: `signalRaised`,
  `timerCycle`.
- A `signalRaised` condition takes its signal's slot and lowers there, so `setSignal` naming the signal
  raises it. That slot counts among the seat's slots.
- Deleting a signal in the editor deletes its `signalRaised` conditions. It is refused while a delay
  counts from one of them.

A task (`tasks[]`) has a `condition` (AiRef) and optional `label`. Every kind except `disband` has a
`weight` 1..2147483647 (its share among tasks) and `inactive: true` (absent none). An inactive task
does not run; it lowers as weight 0 and keeps `weight` for later. Soldier tasks (`defend`, `attack`)
have `soldiers: { min, max? }`: at least `min` (0..2147483647) or none; at most `max`
(1..2147483647, absent no cap).

| `kind` | Fields | Does while its condition holds |
| --- | --- | --- |
| `defend` | `area`, `soldiers` | keeps the seat's soldiers in the area within bounds; none while `min` > 0 and no `max` (`players.defendWithoutCap` warns) |
| `attack` | `area`, `soldiers`, `rally`: point id, `orders: 'none' \| 'attack' \| 'defend' \| 'ignore' \| 'flee'` | gathers soldiers within bounds at the rally point and attacks the area; `orders` is what they are told |
| `spawnPeople` | `tribe`, `job`, `point`, `group?`, `count` 0..2147483647, `once?: true` | places `count` people of that tribe and job at the point, in the group; once with `once`, else repeatedly at the game's pace |
| `setStance` | `to`, `stance` | sets the seat's stance towards `to`, once |
| `disband` | (no `weight`) | takes the seat's people off the map, once |

Kinds shared with rule lines mean the same and name fields alike (`always`, `stanceIs`, `seatMet`,
`seatDefeated`, `soldierCount`, `spawnPeople`, `setStance`). `timeSinceStart` counts from map start,
`timePassed` from the rule's switch-on.

### What a plan promises

A plan says what a computer seat watches for and wants done; how is the game's. A map may rely on each
condition and task above, read in game time, and on:

- With several soldier tasks holding, a larger `weight` takes a larger share of soldiers. An
  `inactive` task never runs.
- On a seat reserved for the map's computer ("Seats and the lobby"), `disabled` runs neither the plan
  nor the computer player; `planOnly` runs the plan alone.
- A condition is noticed within 5 seconds of game time, an area condition within a minute.
  `seatDefeated` never holds within the map's first minute.

Free to change: which soldiers a task takes, share rounding, how soldiers walk, gather and fight, how
often within those times the plan is judged, the seat's own rebuilding, town and family work, guarding
its center when no soldier task holds, and everything the computer player does beside the plan.

### Modules

`modules` holds the mechanics a map adds, the editor's „Mechaniki”. A present module is on. An absent
one leaves the game's standard rules.

- The schemas are the format's own (`packages/data/src/map-format/modules.ts`, bounds in
  `module-limits.ts`). Changing the game's module rows changes no map.
- Times: seconds from match start, 0..360000. Seats: 0..15. Slugs: 1..256 characters.
- A notice is `{ title: text id, description?: text id }`, shown centre-screen at its event.
- A module node is `{ hx, hy }`, each 0..4096, on the map ("Validation" stage 8).
- A `range` is in hexes everywhere in the script. A node distance ends in `Nodes`.
- Lowering (`lowerModules`) writes this build's game rows under the game's names (`landMen`,
  `x`/`y`, `building`, `vehicle`, `radius`, `slots`, a notice's `detail`). An original folder's
  `opennorthland.json` uses those names; the importer renames them
  ([MAP-FOLDER.md](MAP-FOLDER.md#modules)).

`gearSchedule` hands out gear over time. A step grants, upgrades weapons, or both. A soldier with the
`glows` trait keeps what he was placed with.

| Field | Type | Meaning |
| --- | --- | --- |
| `seats` | seat[], 1..16 | seats whose soldiers get it |
| `steps` | step[], 1..50, ascending by `atSeconds` | |
| `steps[].atSeconds` | seconds | when the seats' soldiers, and every later one, get the step |
| `steps[].notice` | notice, absent none | |
| `steps[].grants` | grant[], 1..50, absent none | `{ goods: slug[] 1..50, chancePct 1..100 (default 100), extraChancePct 0..100 (default 0) }`: each soldier draws `chancePct` for one of `goods`, then `extraChancePct` for one more, different |
| `steps[].weaponUpgrades` | `{ from: slug, to: slug }[]`, 1..50, absent none | weapons swapped |

`deathDrops` is `{ withheldSeats: seat[] 1..16 }`: fallen characters of those seats drop nothing.
What they wore and carried stays.

`siege`: a stronghold seat grows its garrison and attacks every occupied target seat on a fixed
schedule. It reconstructs the original's siege and is free to change with it.

- Only a converted original (reconverted at each content build) holds one. Any other origin is
  refused (`shape.originalOnly`). The editor's copy of a map, a file read into the editor and a room's
  copy from a peer (`outsideCopyRefusal`) drop or refuse it.
- One attack sends at most 1000 people on foot over all targets.
- Each target seat and each raider appears once. No raider is the stronghold or a target.

Fields; lists 1..50 unless stated:

| Field | Holds |
| --- | --- |
| `stronghold` | `{ seat, houseType, at: node, range }`: the keep, a finished `houseType` building within `range` hexes (0..4096) of `at` |
| `tribe`, `jobMix` | raiders' tribe slug; `{ job, weight 1..100 }[]`, trades they are drawn from |
| `attacks.launches` | `{ landPeople 0..500, ships 0..5, atSeconds, notice? }[]`, 1..200, ascending |
| `attacks.repeat` | `{ everySeconds 60..360000, waves: { landPeople, ships }[] }` |
| `attacks.endDeadPct`, `attacks.endAfterSeconds` | 1..100, share of an attack's men whose death ends it; 1..360000 |
| `attacks.targets` | `{ seat, raider: seat, at: node, landings?: { spawn: node, at: node }[] 1..5 }[]`, 1..16: target seat, its raider, where the men march, where each ship appears and lands |
| `attacks.notice` | notice, absent none |
| `guard` | `{ base 0..2000, perSeatStep 0..500, stepSeconds 1..360000, perSeatMax 0..500, refill: { everySeconds 10..360000, basePeople, stepPeople, stepSeconds, maxPeople } }`, `basePeople` ≤ `maxPeople` |
| `landings` | `{ vehicleType, peoplePerShip 0..500, notice?, revealNodes 0..50 (default 0) }`, absent none |
| `catapults` | `{ respawnSeconds 1..360000 }`, absent none |
| `builders` | `{ count 0..50 }`, absent none |
| `porters` | `{ count 0..50, vehicleType, at: node, rangeNodes 0..4096 }`, absent none: their flag; the work area reaches `rangeNodes` nodes along lattice rows and columns |
| `towerGarrison` | `{ posts: { job, count 1..50 }[] }`, absent none |

## Meta document

Strict: an unknown field refuses the map.

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `header` | Header without `subMap` | required | `document: 'meta'`; `header.map` is the map id |
| `identity.revision` | 1..2147483647 (`MAX_REVISION`) | required | 1 on creation or import; +1 per save that changes a document; held at the maximum |
| `identity.created`, `identity.saved` | `{ release, at }` | none: exactly on a converted original | release (`[0-9A-Za-z.+-]{1,32}`) and UTC instant (`YYYY-MM-DDTHH:MM:SSZ`) of creation and last save |
| `title` | `MapText`, each 1..256 characters | required | editor offers 40 |
| `description` | `MapText`, each 1..4096 characters | none | editor offers 240 |
| `author` | `{ name }`, 1..64 characters | none | display name, never contact data |
| `language` | language code | required | every text must carry it |
| `checkedAgainst` | `{ pack }`, 64 lowercase hex | none: exactly on a converted original | SHA-256 of the pack content names were checked against |
| `origin` | `{ kind: 'original' \| 'editor' \| 'generator', folder?, game?, copyOf? }` | required | source; `folder` (source folder or archive path, 1..1024 characters) and `game` (`'asgard' \| 'northland' \| 'wonder'`, the shipping original game) only on `original`, absent none |
| `origin.copyOf` | `{ map: map id, revision?: 1..2147483647 }` | none | map a copy was made from, and its revision if known. Lineage only; need not resolve |
| `listing.types` | list of `'campaign' \| 'singlePlayer' \| 'demo' \| 'multiplayer' \| 'userSinglePlayer' \| 'userMultiplayer'` | required | menu lists showing the map; empty for none, as a converted original whose `[misc_maptype]` names no list |
| `listing.multiplayerOnly` | `true` | none | |
| `listing.music` | 0..38 (`DM_MUSIC_TYPE_*`) | standard: the game's choice | |
| `listing.campaignMission` | `{ campaign, mission }` | none | a converted campaign map's place in its campaign |
| `listing.mode` | `{ of?: map id, title: MapText, description?: MapText }` | none | this map as another map under other rules; without `of`, the base of its modes, texts naming its own rules. A dangling `of` only warns; only the library holder can tell |
| `listing.roomDefaults` | `{ oreYield?: 1..10 }` | standard: the room chooses | starting room settings |
| `picture` | asset id | none | menu picture |
| `subMaps` | `{ id, title: MapText, description?: MapText, music? }[]`, at most 256 | required | sub-maps; lowered sub-map starts number them from 1 in this order; `music` as `listing.music` |
| `assets` | Asset[], at most 512 | required | every asset ("Assets") |

- Editor and generator maps have `identity.created`, `identity.saved` and `checkedAgainst`. Converted
  originals have none: a converter knows no release or instant and checks no names. The schema refuses
  either mix-up.
- The game shows `created`, `saved` and `origin` and never branches on them.
- A new map's `language` is the editor's interface language. A converted map takes the first source
  language with texts. The game plays a map in an unknown language; the editor opens none, since it
  edits every text in that language. A `title`, `description`, sub-map or mode text missing in
  `language` warns.
- `oreYield` multiplies map-placed ore; 1 is the authored amount. The lobby starts at its nearest
  offer (smaller on a tie) and logs when none matches (`mapOreYield`,
  `packages/app/src/game/match/session-rules.ts`). A preset never refuses a map. Other lobby settings
  have no map default.
- `header.format` and `identity.saved.release` form the version envelope ("Migration").
- Not stored (the game derives it): player count, seats and teams, map size, text languages, minimap,
  fingerprint, whether a converted map may travel.

## Texts document

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `header` | Header | required | `document: 'texts'` |
| `texts` | record of text id to language record of strings, at most 65,536 | required | every text of the scope, keyed `t<n>` |

- One record per text. The script, meta and modules never copy a text.
- A record with no language: the importer writes one for a text the script names and the string tables
  lack. The game shows it as a missing string. It warns as untranslated and refuses nothing.

## Briefing document

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `header` | Header | required | `document: 'briefing'` |
| `pages` | Page[] | required | mission book pages |

A page is `{ id: pg<n>, label, layout }` (editor) or `{ id, label, converted }` (converted original).
`label` holds 1..256 characters, unique in the document. Authors and the rules' `{page}` slot see it;
the player never does.

A **layout** lists blocks in book order, any number of each kind. Their words live in the texts
document:

| `kind` | Fields | Meaning |
| --- | --- | --- |
| `title`, `body` | `text`: text id, `align?`, `color?` | heading; prose |
| `signature` | `text` | author's signature |
| `speech` | `speaker`: text id, `text` | a line under the speaker's name; under none while that text is empty |
| `picture` | `asset` | picture |
| `voice` | `assets`: language record of asset ids, at least one | one recording per language |
| `blank` | `lines` 1..20 | empty lines |
| `view` | `shows`: view | live view in the book |

- `align`: `'justify'`, `'center'`, `'right'`; absent: flush left. `color`: `'dark'`, `'red'`,
  `'white'`, `'dimmed'`; absent: the style's colour.
- A view is `{ kind: 'node', hx, hy }` (map round the node), `{ kind: 'person', group }` (map round
  the people group's first person, following him) or `{ kind: 'portrait', group }` (him alone on a
  portrait card).
- The book parses nothing in layout words. A `body` paragraph is prose whatever it starts with.

A **converted** page is a language record of block lists, each language's words and recordings in its
own list. A page with no language stands for one a converted script names and its folder lacks.

| `kind` | Fields | Meaning |
| --- | --- | --- |
| `paragraph` | `style: 'title' \| 'body'`, `words`: at most 16,384 characters, `align?`, `color?` | a paragraph |
| `blank` | `lines` 1..32 (`MAX_CONVERTED_BLANK_LINES`; shipped pages hold at most 29) | empty lines |
| `picture` | `asset` | picture |
| `voice` | `asset?` | the language's recording. Absent where the map lacks it: plays nothing, but still stops a view move read before it on the same spread |
| `lookAt` | `hx`, `hy` | view moves to the node |
| `lookAtGroup` | `group` | view moves to the mean place of a `people`, `vehicles` or `buildings` group |
| `views` | `views`: (view or `{ kind: 'empty' }`)[], at least one, `align?` | views side by side; `empty` leaves its place empty, where the original holds a picture its mission window does not draw |

- Converted words are parsed: a line framed in tildes or starting `by ` or `made by ` is a signature;
  `Name: words` is a speaker's line. A paragraph with empty `words` is skipped, except a page's first
  `title`, which stays its title.
- The editor keeps that form. It edits the author's reading language and every language whose blocks
  match it in kind and order. Other languages keep their blocks.
- View and `lookAt` nodes are 32-bit integer pairs and may lie off the map, as in original pages.
  Nothing refuses them.
- Deleting a group deletes its person views and moves to it.
- The importer labels a converted page with its first title line, or `Strona <n>`, made unique with
  ` (2)`, ` (3)`.

## Assets

An asset (`meta.assets[]`):

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | asset id | first 16 hex digits of the SHA-256 of the stored bytes |
| `type` | `'image/png' \| 'image/webp' \| 'audio/ogg'` | `audio/ogg` holds Opus |
| `bytes` | integer ≥ 1 | file length, within its type's cap |
| `width`, `height` | px 1..1024 | required for pictures, absent for recordings |

| Kind | Format | Cap |
| --- | --- | --- |
| picture | PNG or still WebP (RFC 9649, lossy or lossless); every picture slot takes both | 2 MiB, 1024 px a side |
| recording | Ogg Opus, mono (channel mapping family 0), 48 kHz | 1.5 MiB: about 393 s at 32 kbit/s (corpus longest: 263 s, 1,026 KiB) |
| per map | | 512 assets, 24 MiB; every corpus map fits at 32 kbit/s, the largest at 18.98 MiB |

- Equal bytes are one asset. "Validation" stage 9 checks files.
- `meta.picture` and a page's `picture` and `voice` blocks reference assets. An unreferenced asset
  warns (`meta.unreferencedAsset`); the editor drops it on save.
- A room sends a joiner the main map's five documents and assets in one gzip envelope within the
  32 MiB relay limit ([NETWORK.md](../NETWORK.md#maps)). Sub-map documents never travel: sub-maps are
  single-player only. If the whole does not fit, the documents go alone and the joiner plays without
  pictures and recordings.
- Assets travel as binary after the documents. The largest corpus map with 24 MiB of assets measures
  25.07 MiB; a 1000 x 1000 map about 29.9 MiB (computed). A delivered asset passes the installed-asset
  checks before it is stored or shown.

### Recording conversion

The editor (on upload) and the importer use one encoder and one setting. Within one JavaScript engine
family (V8: Node, Chromium, Electron) a source gives the same bytes and asset id either way. Nothing
depends on equal ids across engines.

| Step | Rule |
| --- | --- |
| Encoder | libopus as WebAssembly from `@evan/opus` (MIT; libopus BSD 3-clause), one `simd.wasm`, through `packages/formats/src/audio/opus.ts`. Its resampler's `Math.sin` limits equal ids to one engine family |
| Setting | mixed to mono, resampled to 48 kHz, 20 ms packets, complexity 10, VBR 32 kbit/s, muxed as Ogg Opus (`packages/formats/src/audio/ogg-opus.ts`). An uploaded Ogg Opus is re-encoded too |
| Inputs | WAV in 8 or 16-bit PCM or IMA ADPCM via `decodeWav` (`packages/formats/src/audio/wav.ts`); anything else via the browser's `decodeAudioData` (Chromium: float WAV, MP3, AAC in M4A, FLAC, Ogg Vorbis, Ogg Opus, WebM Opus) |
| Refused | more than two channels, faster than 48 kHz, or longer than the cap holds. Length is read before decoding: a WAV's header, an Ogg Opus file's packets and head, any other container's declared length |

- At import a refused clip is left out with a warning. A converted map past the asset caps drops
  recordings, largest first, until it fits. It is refused only when its pictures alone do not fit.
- An installed map's recordings are read before decoding. Refused: an OpusHead not mono of mapping
  family 0, or packets (RFC 6716 TOC bytes) lasting longer than the cap holds plus one packet.

### Picture conversion

- **Inputs**: PNG, JPEG, GIF (first frame), BMP, WebP. The header must name every size the decoder
  allocates; it is read before `createImageBitmap` (`packages/formats/src/picture-header.ts`). AVIF,
  TIFF, HEIC and TGA are refused, each with its reason.
- **Downscale**: a longer side past 1024 px scales to 1024 px, aspect kept. While the file exceeds
  2 MiB, the longer side drops by a quarter and the picture is rewritten. The mission book draws
  pictures at most 318 x 230 CSS px.
- **Type**: each size is written as PNG and, where the canvas writes WebP (Chromium and Electron yes,
  Safari no), as lossy WebP at quality 0.8 and lossless WebP. The smaller lossless file is stored,
  unless the lossy one is at most half its size. The stored file is never larger than the PNG.
- A picture already in a map is never rewritten. The importer keeps converted pictures as PNG.

## Editor document

`<mapId>.editor.json` holds the editor's own data beside a map. It is no map format document.
`<mapId>.sub-<id>.editor.json` is reserved; this release writes none.

- The game never reads it: no fingerprint, no room transfer, no refusal. A map without it is whole;
  the editor derives one.
- Stores, zips from a card or the open map, zip imports, duplicates and copies carry it (`map` set to
  the new id). Room copies, fingerprints and the map catalogue (converted originals only) exclude it.

| Field | Type | Meaning |
| --- | --- | --- |
| `editorFormat` | `1` | own version (`EDITOR_FORMAT`, `packages/editor/src/model/editor-document.ts`) |
| `map` | map id | owning map |
| `kind` | `'skirmish' \| 'scenario'` | editor defaults only |
| `ending.choice` | `'eliminate' \| 'goods' \| 'inhabitants' \| 'soldiers' \| 'timeLimit' \| 'ownRules'` | „Jak kończy się gra” |
| `ending.folder` | folder id, absent none | folder holding the ending's rules; absent when the choice writes no rules or only victory rows |
| `intended` | `{ check, subMap?, target }[]`, at most 4,096 | warnings marked „Tak ma być”: check id (1..64 characters); sub-map (absent for the main map and assets); `target` `{ kind: 'map' }`, `{ kind: 'seat', seat }`, `{ kind: 'cell', cell }` (terrain cell index), `{ kind: 'id', id }` (rule, folder, place, group, unit, tribute, signal, text or page, 1..64 characters) or `{ kind: 'asset', asset }` |

- Dropped at open with a notice: newer `editorFormat`, over 1 MiB, or unreadable. The first save
  writes a new one. One naming another map is read as this map's.
- Derived when absent: `kind` from the script (a `lobby` table: skirmish). Ending of a skirmish: its
  first goods or people victory row, else last one standing where it applies, else own rules. Of a
  scenario: own rules.
- The game reads the `lobby` table and `listing.types` instead. The editor writes both from `kind`:
  skirmish gets a lobby table, `ending: 'eliminate'`, `['userMultiplayer', 'userSinglePlayer']`;
  scenario `ending: 'ownRules'`, `['userSinglePlayer']`. Choice parameters are read back from the
  rules and rows it wrote.
- On save the editor drops marks whose warning no longer fires. A mark about something gone shows as a
  warning. Saving only this document keeps the map's revision.

## World build

The loader validates, then lowers the main map or one sub-map: terrain to `TerrainMapFile`
(`lowerTerrain`); script to the decoded program and authored units (`lowerScript`: `LoweredMapScript`,
`TerrainEntities`); pages to mission book blocks (`lowerBriefingPage`). `mapScriptWorld`,
`resolveMissionScript` (`packages/app/src/game/world/mission-script.ts`) and `buildMapWorld`
(`packages/app/src/entries/map/world.ts`) continue.

1. **Rules**: folders flatten; index = position. Skipped rules become empty. Each line becomes the
   game's goal or result, fields under their parameters (`lowerGoal`, `lowerResult`). `repeat` appends
   `ActivateMission` of the rule's index. `objective` becomes string id `n`, absent -1. Absent
   `active`, `visible`: false.
2. **Sub-maps**: `travelToMap` to a sub-map lowers to (`SUB_MAP_CAMPAIGN_ID` = 2147483647, 1-based
   position in `meta.subMaps`), resolved inside the current map before other maps. `{ campaign,
   mission }` lowers to its pair. Example: original `StartSubMission 0 52190`, joined as `s1`, stores
   `{ "kind": "travelToMap", "map": "s1" }`, lowers to `campaignId: 2147483647, mapId: 1`.
3. **Units** split by kind in stored order. References become anchor nodes and `home`/`work`
   attachment rows (role 1 home, 2 work). Groups become mission object ids plus name, palette and trade
   rows.
4. **Seats and tables**: slugs to type ids; colors to ids 0..23 (0..9 the original's codes); `name`,
   `shortName` to texts; relation flags to the game's rows (`firstMeetingSilent` to
   `noseenfirstmessage`); `wonByRule`, `lostByRule` to `wonByMission`, `lostByMission`; computer kinds
   to the game's, seconds to ticks, signals to slots. Absent flags become false, absent lists empty,
   value defaults explicit ("Defaults"). The game never interprets absence.
5. **Terrain**: decode lanes; compute continents, brightness, roughness; apply exceptions; place fish;
   lay walkable `roads` nodes into the road network before the first tick.
6. **Texts, pages, modules**: `t<n>` to string id `n`, `pg<n>` to cutscene `n`; modules to this
   build's game rows. A page lowers in the reader's language: an editor page from its texts, each
   paragraph in its block's role; a converted page in the first language along the reader's text order
   that has blocks. Voice blocks share one recording table by language and clip, numbered from 1 in
   document order (`briefingVoices`).

   | Block | Lowered |
   | --- | --- |
   | voice | callback `[2000, clip, 0]` |
   | `lookAt` | `[1000, hx, hy]` |
   | `lookAtGroup` of number `n` | `[1001 \| 1002 \| 1003, n, 0]` for people, vehicles, buildings |
   | view, node | user icon `[1, hx, hy, 0]` |
   | view, person | `[2, n, 0, 0]` |
   | view, portrait | `[0, n, 0, 0]` |
   | view, `empty` | `[36, 25, 0, 0]` |

Lowering refuses (`ScriptNotLowered`) with a reason and path: an empty field, an id naming nothing, an
id used twice, a name without content record. The game then does not start the map and tells the
player its script could not be read.

## Validation

The loader checks in this order and stops at the first refusing stage
(`packages/data/src/map-format/validate/`):

| Stage | Checks |
| --- | --- |
| 1. Size | every asset file within its type's cap; the map's and sub-maps' documents together at most 64 MiB (`MAX_MAP_DOCUMENT_BYTES`), which bounds each document too |
| 2. Version | a newer `format` in the meta document refuses as "made with release X" (`version.newer`) before stage 1, by the version envelope alone; so does any newer document once parsed. Mixed formats: `version.mixed`. An older format is lifted by the migration chain; unliftable or a failing step: `version.unliftable`. `format` below 1 is a damaged file (`parse.unreadableHeader`) |
| 3. Parse and header | every document present and valid JSON; `document` matches the file; one `map` everywhere; `subMap` exactly on listed sub-maps' files; more than 256 sub-maps refused once, before reading any. A room's copy holds the main map alone |
| 4. Shape | strict schemas, types, bounds, enums, list lengths; lane tags, base64, lengths, value bounds; fish on the lattice; id prefixes; no repeated dictionary name. `origin.kind: 'original'` holds no action of ours such as `equipPeople` (`shape.editorOnly`); any other origin no `modules.siege` (`shape.originalOnly`) |
| 5. Identity | ids unique per scope; page labels, asset ids, seats unique; group numbers unique per kind; signal and tribute slots unique; a computer seat's condition slots unique (`signalRaised` taking its signal's slot); each pair's relation and relation flag once |
| 6. References | every reference resolves in scope to the right kind; no rule line or computer seat field is `null`. No sub-map's `travelToMap` starts itself (`references.subMapStartsItself`) or reaches itself through others (`references.subMapCycle`) |
| 7. Content names | against the running pack, unless `origin.kind` is `original`: every name in a document, and the terrain dictionary patterns and object types a lane uses; missing names come with `meta.checkedAgainst.pack`. Also `equipment` against its rule (`contentNames.unfitEquipment`), a baby's or child's `hitpoints` or `scalePct` (`contentNames.unfitBody`), an `equipPeople` good no slot takes (`contentNames.notEquipment`). A converted original (reconverted per content build, dropping lines naming missing content) gets only its persons' `equipment`, `hitpoints`, `scalePct` checked, the fields its `opennorthland.json` people write. A missing name is refused once, at its first place |
| 8. Fit | units and module nodes on the lattice; every module seat in `seats` (`module-fit.ts`); an editor page's text at most 4096 paragraphs per language |
| 9. Assets | only on install or room delivery (hashing 24 MiB takes over 100 ms; a load skips it): every listed file present, length equal to `bytes`, SHA-256 starting with the id, type matching. The file has its type's suffix and signature (PNG signature, `RIFF` form of type `WEBP`, Ogg capture pattern). A PNG's IHDR gives the listed `width`, `height`. A WebP gives them only when its whole container reads (RFC 9649): RIFF size equals the file's, no chunk runs past it, and it is one `VP8 ` or `VP8L` bitstream alone, or a `VP8X` header without animation and one bitstream with the canvas's sides; else `assets.wrongSize`. Unlisted files are ignored |
| 10. Playable | unless `origin.kind` is `original`: the main map lists at least one seat a person may take ("Seats and the lobby"), and each such seat owns at least one unit |

- A refused map does not play. The game lists it greyed out with the first reason; the editor opens it
  as a draft. These refusals are exactly the editor's „Blokuje grę” rows and exactly what stops
  „Zagraj”.
- Each refusal has a stable id `<stage>.<camelCase>` with parameters, document and path. The ids and
  parameters are the tables of `validate/findings.ts`; the game and editor translate them.
- Past stage 4, the result carries the parsed documents, even when a later stage refuses. The editor
  also asks for every stage from 5 on (`mapStageRefusals`).
- A result lists at most 1,000 refusals per stage and 1,000 warnings, and counts the rest. The
  validator never throws.

Warnings never stop a load; the game logs them and the editor shows them. The validator's
(`<document>.<camelCase>`): `script.unlistedSeat`, `script.wildSeatUnread`, `script.placeOffMap`,
`script.repeatWithoutTime`, `script.animalsReadBuildings` (a `buildings` group a slot reads as
animals), `script.victoryWithoutLobby`, `texts.missingMainLanguage`, `meta.missingMainLanguage`,
`meta.unreferencedAsset`, `terrain.unknownMaterial`, `terrain.unknownPattern`,
`terrain.unknownTransition`, `terrain.unknownObjectType`. The editor adds its own checks
(`packages/editor/src/check/ids.ts`), such as an owner or level an object's kind does not take and a
dangling `listing.mode.of`. Warnings and editor check ids are outside the frozen contract.

## Fingerprints and saves

| Fingerprint | Hashes | Used by |
| --- | --- | --- |
| rules (`mapRulesFingerprint`, `packages/data/src/map-format/fingerprint.ts`) | SHA-256 of the main map's terrain and script, plus each listed sub-map's under its id in `meta.subMaps` order (the order numbers lowered sub-map starts) | listings, installed records, the catalogue, saves |
| room (`roomRulesFingerprint`) | the main map as above plus the sub-map id list from the sent meta; never sub-map documents; equals the rules fingerprint without sub-maps | room handshake (`verifyMapDocuments`), room copy check (`decodeMapTransfer`), room map cache |

- Excluded: headers (a copy under a new id matches), every `label`, `materials`, `picks`, texts,
  briefing, meta, assets. Equal rules with different translations play together. Assets have their
  own hashes.
- Lanes hash as `encodeTerrain` writes them. Dictionary order and every name, unused included, are
  hashed. A save without a terrain edit keeps the fingerprint.
- A save records `mapId`, `subMapId` (null on the main map) and `mapRulesFingerprint` (the room
  fingerprint in a room's match) beside the sim's `mapFingerprint`. It covers heights and roughness,
  which `mapFingerprint` misses.
- Restore refuses a changed fingerprint and says the map changed since the save. Label and material
  edits keep saves valid. Any edit the game reads, shading included, does not.
- A room refuses a map whose main script starts a sub-mission (`assertMultiplayerMap`).
- Saves are not migrated. A save of another release is refused with a message saying so.

## Import of original maps

The converters (`packages/map-import` for local and catalogue imports, the asset pipeline for shipped
maps) lift an original folder directly into this format, never through migration. Shipped and
catalogue originals are reconverted at each content build. Each converter reads content through one
view (`map-conversion-view/<irVersion>.json` beside the IR, or the IR in the pipeline), so a map has
one form everywhere. [MAP-FOLDER.md](MAP-FOLDER.md) covers each file and every reason a line is
resolved, lost or left out. This section holds the fidelity facts.

| Original | Format |
| --- | --- |
| map id from the folder | `header.map`, same slug; `origin.kind: 'original'`, `origin.folder` |
| `typeIds`, `shore`; continents, a fish swarm's continent | dropped; continents computed at load |
| `brightness`, `roughness` | rule values plus exceptions where the stored lane differs |
| `emmi` | `roads`: nodes where non-zero (originals hold only texture variants 4 and 8, not kept) |
| `ground.patterns`; `transitions.types`, `a1`, `b1`, `a2`, `b2` | `ground.names`; `transitions.names` and the two `layers`, `a1`/`b1` first |
| transition value `v`, 255 none | `v + 1`; 255 becomes 0 |
| objects | `objects`, owners only where non-null; `opennorthland.json` `objects` edits applied first |
| none | `materials` inferred per vertex |
| placements | `units` in kind order; `marry`, `childOfWoman`, vehicle seats from nodes to unit ids; `attachtohouse` role 1 to `home`, 2 to `work`; `setexpierence` fight tracks 71..75 summed into one `fight` row (held to 2147483647), track 76 a `catapult` row; `equipment`, `hitpoints`, `scalePct` only from `opennorthland.json` `people` |
| mission object ids, names, palettes, trades | groups per kind, numbers kept |
| roster, `nametribe`, `nametribeshort`, `playerneverdies` | `seats` |
| relation rows, `noseenfirstmessage` | `relationFlags`, each pair once with `a < b` |
| `[allowedthings]` `forbid*`; `[misc_multiplayer_goals]` | `start.bans`; `victory`, `goalwonbymission` as `wonByRule`, `goallostbymission` as `lostByRule` |
| `[AIData]` | `computer`; ticks to seconds (between two whole seconds: the nearer; 3 of the corpus's 129 times, one map); 100000, 100001 to `'always'`, `'never'`; player 20 to `'any'`; priority 0 to `inactive` with `weight` 1; soldier cap 0 to no `max` |
| `[MissionData]` | one folder `f1` of rules `r<index>`; `debuginfo` to `label` (cut to 256 characters); `description` to `objective`, -1 to none, missing to `t0`; a final self switch-on to `repeat` |
| `goal` / `result` lines | typed lines; points and ranges become places: one point per `(hx, hy)`, one area or square per `(hx, hy, range)` |
| `SetExternalFlag` flags and `OnExternal` slots; tribute slots | signals; tributes; one per used slot |
| string tables | `texts`; an empty record per text id the script names and no table has |
| `.hlt` pages | `converted` pages; pictures and `sfx/<lang>/NNNN.wav` clips become assets; groups named by a callback or icon join the script's groups; an empty page per `PlayCutscene` page the folder lacks |
| `[misc_mapname]`, `[misc_music]`, `[misc_maptype]`, `opennorthland.json` `mode`, `roomDefaults`, `game`, `author` | `title`, `listing`, `origin.game`, `author.name` |

- **Names**: slugs come from the world build's joins (`contentJoins`,
  `packages/data/src/content-joins.ts`), numeric names included (867 corpus lines such as
  `EnableHouse 0 "viking" 41`). `LEGACY_SPELLINGS` (`packages/map-import/src/legacy-spellings.ts`:
  original spellings of renamed records, such as the good `sword_shord`) feed the joins; current
  spellings are written. A format map with an old spelling is refused like any missing name.
  `LEGACY_HOUSE_NAMES`, `LEGACY_JOBS` and `LEGACY_UNITS` (the Byzantine wooden spearman placed and
  spawned as the dragon) apply once, at import.
- **Objective**: a rule without a `description` line gets `objective: 't0'`. Original behavior,
  unconfirmed against the running original: rule fields start at zero, so it shows string 0. 152
  corpus rules on 60 maps lack the line; 58 appear in the mission window, where string 0 is the main
  goal.
- **A rule that never holds**: `successfullif` outside 0..3 holds for no count, yet its conditions are
  judged, it lists its objective and a probe answers false. It imports as `require: 'never'`. None in
  the corpus.
- **Not read**: `[misc_startpositions]`; starts are derived ("Places, groups, units").
- **Macros and headers**: a `#NAME` macro in a `goal` or `result` line reads as its `#define` value
  (original behavior); one map's 28 `SetDiplomacy` lines with `#DIPLOMACY_STATE_FRIEND` or
  `#DIPLOMACY_STATE_ENEMY` import as ordinary lines. A section header's name runs from `[` to the
  first `]` (one shipped map has `[MissionData] 4` to `[MissionData] 7`).
- **Form changes, play unchanged** ([MAP-FOLDER.md](MAP-FOLDER.md#the-script)): 308 lines with a token
  count other than their opcode's; 403 `ExploreArea` lines with a zero (`'wholeMap'`); 12 repeated
  computer condition lines on 2 maps (first kept); 5 repeated `diplomacy` rows; 54 relation rows
  repeated or reversed; 58 repeated first-sighting pairs; 4 name lines of seats outside the roster; 31
  empty `debuginfo`. `mapguid` is dropped: two pairs of corpus maps share one.
- **Groups**: an `objectId` holding houses becomes a `buildings` group; one holding animals, `animals`.
  A number only rules name takes its slots' kind (`animals` for 11 corpus numbers, `buildings` for 26).
  One corpus number holds a placed house and five rule-spawned cattle: a `buildings` group, whose
  animal slot warns (`script.animalsReadBuildings`).
- **Missing references**: 63 texts and pages named but not shipped, on 26 maps (10 `PlayCutscene`
  pages, 12 objectives, 22 `setname` names, 19 seat names). Each gets an empty record; references
  resolve and lowered numbers stay.
- **Resolved lines**: 69 corpus lines fit no typed line. 51 actions are dropped (21 unknown names such
  as `MissionMissionFailed`; 29 for players 16, 17, 100 and above; 1 adding 0 of good `none`). 13
  unknown conditions become `always`. 5 `Population` conditions of players 1001 and 2147483647 become
  `never`. No shipped map loses a row the game reads; counts live in
  `packages/app/test/real-content/maps/script-document.test.ts`.
- **Play changes**: continent labelling (408 fish swarms on 18 maps become fishable); painted roads on
  45 maps become match roads; recordings become Opus at 32 kbit/s; joined sub-maps leave the menu and
  campaigns index.
- **Refusals the original does not make** (no place in the format for something the game reads): more
  than 65,536 rules, units, places, groups or bans; more than 4,096 lines in a rule, tasks of a computer
  seat, palettes or trades of a group, starting papers, weather rectangles, or stock or experience
  entries of a unit; a unit number outside its field (group number, behavior mask, stock or experience
  amount, building level); experience on an unrecorded track other than the original's fight, catapult
  and training tracks; a landscape object at level 0; an animal with a `buildings` group's number; a
  placement name joining a record no slug leads back to. None in the corpus.
- **Held to format bounds**, each with a warning:

  | Source | Result |
  | --- | --- |
  | string or page paragraph past 16,384 characters | cut |
  | empty page lines past 32 in a run | held to 32 |
  | page view or view move at a node past 32-bit | left out |
  | source folder path past 1,024 characters | not named |
  | `map.dat` dictionary entry without a name | named `unnamed` (numbered on where taken), which no pack record has |
  | fish swarm off the lattice | left out |
  | fish swarm above 30 fish | starts with 30 |
  | `goalwonwhengoods` row naming no goods (every seat meets it at once) | lost (`goalOfNoGoods`) |

  None of the text bounds is reached in the corpus: the largest are a 3,387-character paragraph, an
  8,613-character page, a 767-character string and 29 empty lines.
- **Sub-maps**: `StartSubMission` pairs resolve within the map's source (data pack, catalogue
  archive, local folder or archive), among the maps the game resolves them among. A target joins as
  sub-map `s<k>`, `k` counting targets in order of first start (`joinSubMaps`,
  `packages/map-import/src/sub-maps.ts`), when all hold:
  - the pair names exactly it; no other map's pair names it; it is not the map itself;
  - it starts no sub-mission; only its pair reaches it (listing types `campaign` alone);
  - it belongs to the map's group (base map to base map, campaign map to its campaign) and is no stage
    of the campaign screen;
  - the joined assets still fit the caps.

  Its title, description and music move to `meta.subMaps`; its pages' assets join `meta.assets`; its
  menu picture is dropped. A non-joining target keeps the `{ campaign, mission }` form. All 72 corpus
  targets join.
- **Proof**: on the 179 content maps, a converted map lowers to the same world inputs as its original
  decoded directly: lobby rows, rule headers, decoded lines, computer rows, modules, placements by kind,
  scene lanes, map fingerprint and built world state, with set-stored rows read in format order. Trades
  lower group by group, so their order changes on 20 maps. A house reads only its own agreements, in
  order; no corpus map exceeds the sim's 60.

## Migration

From release 0.9.0:

- A saved map opens, plays and edits in every later release. Each release that changed the format adds
  one step. The store serves documents lifted to the current format to the game, rooms, the editor and
  exports. The validator lifts files read from outside.
- Stored files stay unchanged until the author's next save writes every document in the current
  format. The store keeps the old documents once per older format in `.format-<n>-copy.zip` beside the
  map: not a format file, in no list or export, removed with the map.
- A map from a newer release lists as "made with release X" in an older one. There it cannot be
  played, sent or edited; that build changes nothing and exports its files as they are.
- **The version envelope** is all every format keeps and all a reader takes before knowing the format:
  `<mapId>.meta.json` exists, is JSON, holds the integer `header.format`, and optionally
  `identity.saved.release` (`^[0-9A-Za-z.+-]{1,32}$`, else none). A converted original has no `saved`
  and lists as made with a newer release.
- **The file name syntax** is kept by every format, so any store handles any map's files. After the
  map id: `.json` or `.<name>.json` (document), the same after `.sub-<id>` (sub-map document),
  `.asset-<16 hex digits>.<extension>` (asset), `.format-<n>-copy.zip` (kept copy). A name is a
  lower-case letter plus up to 31 lower-case letters, digits or hyphens; a sub-map id up to 32 of
  those; an extension up to 8 lower-case letters or digits. A store keeps at most 8,192 files per map
  (`MAX_STORED_MAP_FILES`).
- No version change deletes a map. An unreadable map, or one a step fails on (`version.unliftable`),
  stays stored and listed, and its files can be saved.
- A store's data beside an editor map (rules fingerprint, list row, what the game makes of it) is a
  cache. A build with other code, content or format rebuilds it from the lifted documents, so a
  recorded fingerprint names the rules as the running release reads them.
- Steps key on `format`, never the release. Content renames take no step ("Content names"). Converted
  originals are reconverted, not migrated. Writing a step: `packages/data/AGENTS.md` "Map format
  migration".

## Changing the format

`RELEASED_MAP_FORMATS` (`packages/data/src/map-format/version.ts`) names every format a published
release wrote, each with the SHA-256 of its corpus's `SHA256SUMS`. `RELEASED_MAP_FORMAT` is the
highest. `packages/data/test/fixtures/map-format/v<N>/` holds each format's contract and corpus:

| Entry | Holds |
| --- | --- |
| `schema/` | JSON Schema of every document and the version envelope as a reader accepts them, shared parts in `$defs`. Checks JSON Schema cannot state are listed by message under `x-checks`; the corpus test parses boundary samples the reader must accept and refuse (`test/support/map-format/check-samples.ts`) |
| `contract.json` | sorted keys: file names, limits, refusal reasons, validation stages, defaults, rule line kinds with fields in written order, mask names, content name spaces, language order. Of the editor document: its name, its cap, and that maps may omit it and readers drop it |
| the corpus | small invented maps holding every kind, enum value, optional field present and absent, unfilled field, mask name form, and an unknown language. Rule lines are hand-written in `test/fixtures/map-format/corpus-lines.json` |
| `lowered.json` | per corpus map: plays or its refusals; each scope's script, terrain and pages lowered against an invented content table; the type id content joins give each placed unit and landscape object. Simulation behavior is guarded by its own tests and "Rule semantics" |
| `SHA256SUMS` | every file above |

- `npx tsx packages/data/test/support/map-format/write.ts` writes the current unreleased format's
  directory and prints the digest a release pins. It never writes a released one.
- `packages/data/test/map-format/fixture.test.ts` fails, with instructions, when a released
  directory's digest moves; a released corpus map stops reading, changes acceptance or lowers
  differently; or the current contract and corpus differ from the code.
- zod writes the JSON Schema and is pinned. An upgrade that moves the output changes the published
  schema like any other change.

Until release, the current format changes in place and `write.ts` reruns. Once released
(`MAP_FORMAT_VERSION` equals `RELEASED_MAP_FORMAT`):

| Change | What it takes |
| --- | --- |
| Add a kind, an enum value, a block kind or a module part | Raise `MAP_FORMAT_VERSION`; the step is the identity with the new header. The coverage test asks for the new part in a corpus map or `corpus-lines.json`. |
| Add an optional field | As a kind; absent means the old behavior, and the default goes into `defaults.ts`. A rule line field added to a released kind goes into `ADDED_FIELDS` (`lines.ts`) with its default. |
| Rename a field, a kind or a value | Raise the version; the step renames in every document that holds it, total over any JSON (`packages/data/AGENTS.md` "Map format migration"). |
| Remove a field, a kind or a value, lower a limit or tighten a check | Raise the version; the step rewrites every older document into the new accept set, or the change is not made. |
| Raise a limit, loosen a check or accept more | Raise the version, so an older release reads a newer map as newer, not as damaged. |
| Change what a stored field means | Raise the version; the step writes the old meaning out. The corpus test fails with "behavior of existing maps changed". |
| Change how the game plays a field, keeping its meaning | No version. A released corpus keeps its `lowered.json`: acknowledge the change in `PLAY_CHANGES` of `fixture.test.ts` by name and the printed digest, and name it in the commit. |
| Change the editor document | No map format change. Once `RELEASED_EDITOR_FORMATS` (`packages/editor/src/model/editor-document.ts`) names the current `EDITOR_FORMAT`, raise it (an editor drops other versions). `packages/editor/test/fixtures/editor-document/v<N>/` holds its schema and documents, written by `npx tsx --conditions=source packages/editor/test/support/write-editor-document.ts` and compared by `packages/editor/test/model/editor-document.test.ts`. |
| Rename a content name | No version: an alias ("Content names"). |
| Add a warning | No version. |

A release shipping a format change:

1. The contract test failed at the first change after the last release, and `MAP_FORMAT_VERSION` was
   raised then (the freeze test allows one format above the released one).
2. `src/map-format/migrate/v<N>.ts` lifts format `N - 1` and is listed in `FORMAT_STEPS`
   (`migrate/steps.ts`); the freeze test fails without it. The corpus test lifts every older corpus,
   which must read, be accepted or refused as before, and lower to its own `lowered.json`.
3. `write.ts` wrote `v<N>/`. Every older directory is unchanged, as its pinned digest proves.
4. Every new refusal reason has text in the refused-map catalogs (the type check enforces it).
5. This file states the version's change.
6. The release commit adds `N: '<digest>'` to `RELEASED_MAP_FORMATS` with the printed digest, and
   likewise to `RELEASED_EDITOR_FORMATS` when the editor document changed. From then each writer
   refuses its frozen directory. For 0.9.0 that edit is the whole freeze:
   `RELEASED_MAP_FORMATS = { 1: '<digest>' }` and `RELEASED_EDITOR_FORMATS = { 1: '<digest>' }`.
