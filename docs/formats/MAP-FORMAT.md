# Map format

The documents a map consists of, as the game loads them and the editor saves them. This file is the
reference for anyone who writes a map or a tool by hand; the code under
`packages/data/src/map-format/` is the authority, and the committed contract
(`packages/data/test/fixtures/map-format/v1/`: `contract.json` and `schema/*.json`) is generated from
it.

## What a map is

A map is five JSON documents and its assets, each a file named after the map's id:

| File | Document | Holds |
| --- | --- | --- |
| `<mapId>.terrain.json` | terrain | size, ground, heights, roads, landscape objects, fish |
| `<mapId>.script.json` | script | who plays, the start, places, groups, rules, computer plans, modules, placed units |
| `<mapId>.meta.json` | meta | id, title, author, listing, sub-maps, the list of assets |
| `<mapId>.texts.json` | texts | every text the player reads, per language |
| `<mapId>.briefing.json` | briefing | the pages of the mission book |
| `<mapId>.asset-<assetId>.<png\|webp\|ogg>` | asset | a picture or a recording |

A map may hold sub-maps, single-player missions a rule travels to and back from; each has its own
terrain, script, texts and briefing document. "Files of a map" lists every file name.

### Units

A **cell** is one diamond of the `W x H` grid; cell lanes are row-major, index `y * W + x`. A
**node** is one half-cell node of the `2W x 2H` lattice, the unit of every coordinate (`hx`, `hy`) a
script, a page or a module holds; cell `(c, r)` sits at node `(2c + (r & 1), 2r)`, and node lanes are
indexed `hy * 2W + hx`. A **hex** is one step between neighbouring nodes in the hexagon metric, the
Knowledge articles' "hex"; every `range` is in hexes. A coordinate that must lie on the map (a unit, a
fish swarm, a module point) is 0..4096 (`MAX_MAP_POINT`); one the game reads anywhere (a place, a
weather rectangle, a page's view) is a 32-bit integer. Times are seconds of game time. A length in
**characters** counts UTF-16 code units, as a JavaScript string's `length` does.

### Version

`MAP_FORMAT_VERSION` (`packages/data/src/map-format/version.ts`) is one integer shared by every
document of a map, independent of `IR_VERSION`; it is 1. Until release 0.9.0 version 1 changes in
place; from 0.9.0 on, "Migration" and "Changing the format" apply. The editor writes exactly what the
game reads: there is no separate project format.

## A minimal map

A complete map that plays: one seat for a person, one placed man, one rule that greets him five
seconds in. Every optional field is left out. A writer's canonical form ("Canonical form") differs
from this only in whitespace.

```json
{
  "header": { "document": "meta", "format": 1, "map": "6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b" },
  "identity": {
    "revision": 1,
    "created": { "release": "0.9.0", "at": "2026-12-01T12:00:00Z" },
    "saved": { "release": "0.9.0", "at": "2026-12-01T12:00:00Z" }
  },
  "title": { "eng": "First steps" },
  "language": "eng",
  "checkedAgainst": { "pack": "0000000000000000000000000000000000000000000000000000000000000000" },
  "origin": { "kind": "editor" },
  "listing": { "types": ["userSinglePlayer"] },
  "subMaps": [],
  "assets": []
}
```

```json
{
  "header": { "document": "terrain", "format": 1, "map": "6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b" },
  "width": 2,
  "height": 2,
  "materials": { "names": ["meadow green"], "cells": { "encoding": "u8", "data": "AAAAAA==" } },
  "ground": {
    "names": ["meadow 01"],
    "a": { "encoding": "u8", "data": "AAAAAA==" },
    "b": { "encoding": "u8", "data": "AAAAAA==" }
  },
  "transitions": {
    "names": [],
    "layers": [
      { "a": { "encoding": "u8", "data": "AAAAAA==" }, "b": { "encoding": "u8", "data": "AAAAAA==" } },
      { "a": { "encoding": "u8", "data": "AAAAAA==" }, "b": { "encoding": "u8", "data": "AAAAAA==" } }
    ]
  },
  "elevation": { "encoding": "u8", "data": "AAAAAA==" },
  "shade": { "cells": { "encoding": "u8", "coding": "gaps", "data": "" }, "values": { "encoding": "u8", "data": "" } },
  "roughness": { "nodes": { "encoding": "u8", "coding": "gaps", "data": "" }, "values": { "encoding": "u8", "data": "" } },
  "roads": { "nodes": { "encoding": "u8", "coding": "gaps", "data": "" } },
  "objects": {
    "names": [],
    "nodes": { "encoding": "u8", "coding": "gaps", "data": "" },
    "types": { "encoding": "u8", "data": "" },
    "levels": { "encoding": "u8", "data": "" },
    "owners": { "nodes": { "encoding": "u8", "coding": "gaps", "data": "" }, "seats": { "encoding": "u8", "data": "" } }
  },
  "fish": [],
  "picks": { "transitions": { "encoding": "u8", "coding": "gaps", "data": "" } }
}
```

```json
{
  "header": { "document": "script", "format": 1, "map": "6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b" },
  "seats": [{ "seat": 0, "control": "human", "tribe": "viking", "color": "blue" }],
  "victory": [],
  "relations": [],
  "relationFlags": [],
  "start": { "papers": [], "bans": [], "weather": [] },
  "places": [],
  "groups": [],
  "signals": [],
  "tributes": [],
  "folders": [
    {
      "id": "f1",
      "rules": [
        {
          "id": "r1",
          "active": true,
          "require": "all",
          "conditions": [{ "kind": "timePassed", "seconds": 5 }],
          "actions": [{ "kind": "showInfoText", "seat": "every", "infoLine": 0, "text": "t1" }]
        }
      ]
    }
  ],
  "computer": [],
  "modules": {},
  "units": [{ "id": "u1", "kind": "person", "hx": 1, "hy": 1, "seat": 0, "tribe": "viking", "job": "carrier" }],
  "families": []
}
```

```json
{
  "header": { "document": "texts", "format": 1, "map": "6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b" },
  "texts": { "t1": { "eng": "Welcome to the fjord." } }
}
```

```json
{
  "header": { "document": "briefing", "format": 1, "map": "6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b" },
  "pages": []
}
```

The lanes of the 2 x 2 map hold four cells each; `AAAAAA==` is four zero bytes: every cell takes the
first name of its dictionary, height 0 and no overlay.

## What a map promises

A map promises what happens and when, not how strong anything is nor how well the computer plays.

- Promised in every later release: what the map states and the defaults this file gives for what it
  leaves out. That is who plays each seat and how the lobby may fill it, tribes, colors, names,
  relations and teams, the start units, stock, papers and bans, the rules as "Rule semantics" runs
  them, the plans as "What a plan promises" reads them, how the match ends ("How a match ends"), and
  the times, counts, chances and seats of its modules.
- Free to change in any release: every number of the content (hit points, damage, costs, production
  and walking times, yields), how well the computer plays, the game's own rules where the map sets
  nothing (what fallen people drop without `deathDrops`, the lobby's choices, what a room setting
  multiplies), and how soon the game notices something within the times this file states.

A map tuned to one soldier, or to how fast the computer answers, may play differently after an
update; that is no broken promise. The editor's help tells authors the same.

## Files of a map

| Served path `/maps/<mapId><suffix>` | Document |
| --- | --- |
| `.terrain.json`, `.script.json`, `.meta.json`, `.texts.json`, `.briefing.json` | the five documents of the main map |
| `.sub-<subMapId>.terrain.json`, `.sub-<subMapId>.script.json`, `.sub-<subMapId>.texts.json`, `.sub-<subMapId>.briefing.json` | the four documents of one sub-map |
| `.asset-<assetId>.png`, `.asset-<assetId>.webp`, `.asset-<assetId>.ogg` | a picture or recording ("Assets") |
| `.editor.json` | the editor's own document ("Editor document"); optional, no document of the format |

All five main documents and the four of every listed sub-map are required, even when empty. The
minimap raster (`.map.png`) is made by whoever stores or serves the map and is not part of the
format; neither is the editor's terrain preview of a map without a menu picture, an `.asset-` picture
its library keeps unlisted beside the map. A store keeps each file on its own and rewrites only the
documents that changed; an asset's bytes never change under its id.

**The export zip** (`@open-northland/map-import/map-zip`) holds these files, the editor's document
among them, at its root under the same names without `/maps/`, in the order of their names, each
stamped 1980-01-01 00:00 with no comment, extra field or attributes, documents deflated and assets
stored, so one map always gives the same bytes. A reader refuses a file larger than a map's documents
and assets at their caps plus the headers of `MAX_MAP_ZIP_ENTRIES` entries (twice `MAX_MAP_FILES`)
before it reads it. While listing it refuses more entries than that, an entry whose declared size
passes its kind's cap, a name with a control character, a path from the root or a drive or a step
out, two names that fold onto one (case and Unicode form), a link, encryption, a method other than
stored or deflate, and bytes after the end record; while inflating, an entry larger than it declared.
It ignores, unread, an entry that names no file of a map, and reads the map whose meta document sits
at the root: a zip with none is no map's zip, a zip with two is refused. The documents then pass
"Validation"; a file refused at stage 1 to 4 or at the asset stage stores nothing, one refused later
is stored as a draft. An imported map always comes in as a new map under a new id
(`copyAsEditorMap`), so an import never replaces a map; it takes a copy name only when a listed map
carries its title in every language.

## Common types

### Header

Every document starts with `header`:

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `document` | `'terrain' \| 'script' \| 'meta' \| 'texts' \| 'briefing'` | required | the document this file is; it must match the file name |
| `format` | integer | required | the `MAP_FORMAT_VERSION` it was written in, the same in every document of the map |
| `map` | map id | required | the map's id; a document of another map is refused |
| `subMap` | sub-map id | main map | present exactly on a sub-map's four documents; the meta document never holds it |

### Lanes

A lane is a run of unsigned integers stored as one tagged string:

| Field | Type | Meaning |
| --- | --- | --- |
| `encoding` | `'u8' \| 'u16' \| 'u32'` | the width every value is packed at, little-endian, 1, 2 or 4 bytes |
| `coding` | `'gaps'` | present exactly on a set (below), refused on any other lane |
| `data` | string | standard base64 (RFC 4648, padded, no line breaks) of the packed values; `""` is an empty lane |

- A writer packs each lane at the narrowest width that holds its largest value. A reader accepts any
  width, decodes, then checks every value against the lane's bound; a value past it refuses the map.
- A cell lane holds `W * H` values; every other column of a list (objects, owners, exceptions) holds
  as many values as the list's first column. A byte count other than `length * width` refuses the map
  with the lane's path and both counts.
- **A set** (`IndexSet`) lists node or cell indexes in strictly ascending order as gaps: the first
  index, then each difference to the previous one, every gap after the first at least 1, the running
  sum below the grid's size. The six sets of the terrain document (`roads.nodes`, `shade.cells`,
  `roughness.nodes`, `objects.nodes`, `objects.owners.nodes`, `picks.transitions`) require `coding`.

### Identifiers

| Thing | Form | Unique within | Made by |
| --- | --- | --- | --- |
| map | `[a-z0-9_-]{1,128}`: a lowercase UUID v4 for editor and generator maps, the folder slug for converted originals | everywhere | editor: `crypto.randomUUID()`; importer: the slug, which never takes the UUID shape (one that would gets the suffix `-map`) |
| sub-map | `s<n>` | the map | importer: order of first `travelToMap`; editor: largest `n` + 1 |
| rule, folder | `r<n>`, `f<n>` | one script document | importer: `r<index>`, one folder `f1`; editor: largest `n` + 1 |
| point, area, square | `p<n>`, `a<n>`, `sq<n>` | one script document | importer: order of first use; editor: largest `n` + 1 |
| group, unit | `g<n>`, `u<n>` | one script document | importer: order of first use, units in placement order |
| tribute, signal | `tr<n>`, `sg<n>` | one script document | importer: `n` is the slot; editor: largest `n` + 1 |
| text | `t<n>` | one texts document | importer: `n` is the original string id; editor: largest `n` + 1 |
| page | `pg<n>` | one briefing document | importer: `n` is the original cutscene id; editor: largest `n` + 1 |
| asset | 16 lowercase hex digits, the start of the SHA-256 of the stored bytes | the map | computed |
| seat | integer 0..15 (`MAP_PLAYER_SLOTS`) | the script | authored |

`n` is a decimal integer without leading zeros, at most 9 digits. A field that holds a reference must
hold an id of the right prefix, or the map is refused. For texts and pages `n` is also the number the
lowered program uses; for every other kind `n` carries no meaning. The script and the meta document of
the main map reference the texts, briefing and assets of the same map; a sub-map's script references
its own texts and briefing and the map's assets. A dangling reference refuses the map, naming the
field's path and the id; the editor still saves such a map as a draft. `listing.mode.of` alone is no
reference that must resolve: the editor warns of a dangling one.

A seat field holds 0..15 or a named form, each of which stands for script player 20
([MISSIONS.md](MISSIONS.md)):

- `'wild'`: every `seat` field of a rule line and the roles a two-seat kind names take it, except the
  seat fields of the info line actions, which take `'every'` instead. The game reads it as the owner
  of wild animals in `seat` of `spawnAnimal`, `animalCount` and `animalCountInArea` and in `from` and
  `to` of `transferAnimalsInArea`; in any other field it reads no seat, and the map warns
  (`script.wildSeatUnread`). An animal unit owned by `'wild'` is a wild animal; no other unit takes
  it.
- `'every'`, every existing player: only `seat` of `clearInfoLine`, `showInfoText` and the five
  `showInfo*` actions that count.
- `'any'`, any seat: only `seat` of the computer conditions `someoneInArea`, `buildingInArea` and
  `soldierCount`.

A seat that `seats` does not list warns (`script.unlistedSeat`); a converted script may address a
seat its roster lacks.

### Texts and languages

A **language record** is a JSON object keyed by language code, three lower-case letters, at most 16
codes. The languages of `LANGUAGES` (`pol`, `eng`, `ger`, `rus`, `ita`, `chs`, `cht`;
`packages/data/src/languages.ts`) are the ones this release reads; any other code is kept and passed
over, so a new language never changes the format. A record is written with the known languages first
in that order, then the others by code.

A **`MapText`** is a language record of strings: at least one language, no empty value (an emptied
translation is removed). The one exception is a record of the texts document, which may hold no
language; each of its translations holds at most 16,384 characters (`MAX_TEXT_CHARS`), as does a
converted page's paragraph. A text missing in `meta.language` warns; the game falls back along the registry order.

### Content names

A map names a record of the data pack by name, never by its type id. Each name space below
(`mapContentNames`, `packages/data/src/map-format/content-names.ts`) is part of the format's API from
release 0.9.0:

| Space | A name is | Held in |
| --- | --- | --- |
| `tribes` | a tribe slug; an animal species is an animal's tribe | `tribe`, `species` |
| `jobs` | a job slug; an animal's age is a job | `job`, `age` |
| `goods` | a good slug | `good`, `gathers`, stock, trades, equipment |
| `vehicles` | a vehicle slug | `vehicleType` |
| `buildings` | a house type slug | `houseType` |
| `houses` | a `[GfxHouse]` EditName, at the levels of its chain | `house` with `level` |
| `experienceTracks` | a `jobExperience` slug | `experience[].track` |
| `palettes` | a `randompalette.ini` recipe | a people group's `palettes` |
| `landscape` | a `[GfxLandscape]` EditName | `objects.names`, `object` |
| `patterns` | a `GfxPattern` EditName | `ground.names` |
| `transitions` | a `GfxPatternTransition` EditName | `transitions.names` |
| `materials` | a ground material: a pattern's smallest `GfxPattern` edit group | `materials.names` |

Modules name tribes, jobs, goods, vehicles and house types by the same slugs. A content name holds 1
to 256 characters (`MAX_NAME_CHARS`; the content's longest has 38).

A name is never renamed or removed. A rename adds the old name to `CONTENT_NAME_ALIASES`
(`packages/data/src/map-format/content-aliases.ts`) and needs no format version: every reader gets a
map's documents with the name it has now (`validateMap` returns them so), lowering writes the new
name, the editor's next save writes every document of such a map, and a terrain dictionary that then
holds a name twice keeps it once, its lanes following. The real-content tier pins a hash of every name
of each space and fails when one disappears without an alias. Whether the running pack holds a name
is checked at "Validation" stage 7.

### Canonical form

A writer emits every document in one form, so equal content gives equal bytes. A reader accepts any
key order, whitespace and lane width.

- `JSON.stringify` without indentation, UTF-8 without a byte order mark, except that a line break
  stands before each top-level key, before the document's closing brace, and before each entry of a
  list or record named `units`, `places`, `groups`, `rules`, `pages`, `texts` or `assets`, wherever it
  stands; no line break ends the file.
- Object keys in the order this file's tables list them. An absent optional field is left out, never
  written as `null`; `null` is only an unfilled field of a rule line or a computer seat ("Typed
  lines").
- A flag outside rule lines is written only as `true`; absent means false, and `false` is refused.
  Each is named for the exception, such as `active`, `visible`, `repeat`, `skip`, `neverDies`,
  `planOnly`, `sticky`, `once`. A rule line's boolean field (type `flag`) is written either way.
- A required list is always written, an empty one as `[]`. An optional list holds at least one entry
  and is refused empty: `lobby.hidden`, `switchedOff`, a group's `palettes` and `trades`, a unit's
  `stock`, `experience` and `behavior`, `equipment.misc`, a siege target's `landings`, a gear step's
  `grants` and `weaponUpgrades`.
- An optional field holding its value default ("Defaults") is left out: a `civilians.target` of 80,
  and a `civilians` that would hold nothing. A module's `chancePct`, `extraChancePct` and
  `revealNodes` are the exception: parsing writes their defaults out, so every writer stores them.
- A list that is a set parses sorted, so equal sets give equal bytes: `seats`, `computer` and
  `lobby.offers` by seat, `lobby.hidden` ascending, a seat's `allowed` and `switchedOff` in the order
  their tables list them, `relations` by `from` then `to`, `relationFlags` by `kind`, `a`, `b`, a mask
  name list by bit. Records keyed by id ascend by number, records keyed by language follow "Texts and
  languages". Every other list keeps the order the author made.
- Every lane at its narrowest width, sets gap-coded, an all-zero `tints` lane left out. `shade` and
  `roughness` hold only the cells and nodes whose value differs from the computed one, ascending;
  every writer derives them with `laneExceptions` (`packages/data/src/map-format/derive/`). A terrain
  document is canonical only as `encodeTerrain` (`terrain-lanes.ts`) writes its decoded lanes.
- Integers as JSON integers; the format has no fractional numbers.

A save whose documents are byte-equal to the stored ones writes nothing; `identity.revision` and
`identity.saved` change only when a document of the map changes. The fingerprints hash parsed
documents, so whitespace changes none.

### Defaults

What an absent optional field means belongs to the format, never to a game constant that may change.
`packages/data/src/map-format/defaults.ts` names every optional field of the five documents
(`TERRAIN_DEFAULTS`, `SCRIPT_DEFAULTS`, `META_DEFAULTS`, `TEXTS_DEFAULTS`, `BRIEFING_DEFAULTS`) with
one of three meanings, which the "Absent" column of each table states:

- **a value** (`civilians.target` 80, a gear grant's `chancePct` 100): absence stands for it, and a
  reader also accepts it written out. Lowering writes the value.
- **none**: the document holds none of it (no name, label, cap, flag, entry, place or module part);
  lowering writes the game's form of nothing.
- **standard**: the map leaves the matter to the game's standard rules or to the room (an absent
  module, a seat without a post for its idle soldiers, a room setting, a person's own hit points).
  Only a field that configures nothing at all may mean this, and such a matter may change in any
  release.

A default is part of the format version: changing one is a format change whose step writes the old
value into every map that left the field out. A test fails when an optional field has no entry, and
lowering a script with its value defaults left out must equal lowering it with them written out
(`packages/data/test/map-format/defaults.test.ts`).

### Lengths

Every list and every record keyed by ids has a longest length, so a hostile document costs a reader a
bounded amount of work; a longer one refuses the map at "Validation" stage 4 unread. The lengths leave
room far past the content maps and past what a 1000 x 1000 map can use:

| List | Longest | Most on a content map |
| --- | --- | --- |
| `places`, `groups`, `units`, `families`, `start.bans`, a folder's `rules`, `texts` (`MAX_LONG_LIST_ENTRIES`) | 65,536 | 2,422 units, 526 rules, 497 places |
| `meta.subMaps` | 256 | 4 |
| a name dictionary; `transitions.names` | 65,536; 10,922 | 927 patterns |
| `meta.assets`; `fish`; `victory`; a victory row's goods; a `combined` condition's conditions | 512; 500; 19; 8; 10 | |
| a language record | 16 | 7 |
| a module's lists | as its table states | |
| every other list (`MAX_LIST_ENTRIES`) | 4,096 | 242 blocks on a page, 240 relations, 61 actions in a rule, 60 papers, 40 tasks of a computer seat |

A reader stops checking a list once 8 of its entries failed (`MAX_REFUSED_ENTRIES`) and says how many
it checked; a check that a list holds each id, name or slot once names 8 repeats and looks no
further. Both rules live in `boundedLists` (`packages/data/src/map-format/bounded.ts`), which every
document schema passes through.

A `label` holds 1 to 256 characters (the editor offers 64); it is the author's name for a thing,
which the player never sees and no check reads. Other texts are bounded by the 64 MiB document cap,
and a finding cuts any text it carries to 300 characters.

## Terrain document

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `header` | Header | required | `document: 'terrain'` |
| `width`, `height` | integer 1..1024 | required | the size in cells; the editor makes maps of 60 to 1000 a side |
| `materials` | `{ names, cells }` | required | editor-only: the ground material of each cell's vertex, the corner `elevation` lifts; `names` are `GfxPattern` edit group names, `cells` a cell lane of indexes into them |
| `ground` | `{ names, a, b }` | required | the pattern of each cell's top (`a`) and bottom (`b`) triangle, cell lanes of indexes into `names`, `GfxPattern` EditNames |
| `transitions` | `{ names, layers: [{ a, b }, { a, b }] }` | required | two overlay layers per triangle, the first drawn over the second; `names` are `GfxPatternTransition` EditNames |
| `elevation` | cell lane | required | each cell's vertex height |
| `tints` | cell lane | none: no cell tinted | each cell's `vertexcolors` palette index, 0 untinted |
| `shade` | `{ cells: set, values }` | required | cells whose slope shade differs from the computed one, and that shade |
| `roughness` | `{ nodes: set, values }` | required | nodes whose walking roughness differs from the computed one, and that roughness |
| `roads` | `{ nodes: set }` | required | the nodes the road covers |
| `objects` | `{ names, nodes: set, types, levels, owners: { nodes: set, seats } }` | required | landscape objects, one per node: trees, stones, deposits, crops, decor, shore waves, walls and gates |
| `fish` | `{ hx, hy, count }[]` | required | fish swarms, at most 500, each at a node of the lattice (`hx`, `hy` 0..4096) with 1..30 fish |
| `picks` | `{ transitions: set }` | required | editor-only: cells whose transition overlays the author picked by hand |

| Lane | Per | Values | Width a writer reaches |
| --- | --- | --- | --- |
| `materials.cells`, `ground.a`, `ground.b` | cell | index into its `names` | u8, u16 past 256 names |
| `transitions.layers[].a`, `.b` | cell | 0 for none, else `record * 6 + pair + 1`, `record` an index into `names`, `pair` 0..5 | u8 up to 42 records, then u16 |
| `elevation` | cell | 0..255 | u8 |
| `tints` | cell | 0..255 (`VERTEX_PALETTE_ENTRIES - 1`) | u8 |
| `shade.values`, `roughness.values` | exception | shade 0..255; roughness 0..15 (`ROUGHNESS_MAX`) | u8 |
| `objects.types`, `objects.levels` | object | index into `objects.names`; level 1..255 | u8, u16 past 256 types; u8 |
| `objects.owners.seats` | owned object | seat 0..15; `owners.nodes` is a subset of `objects.nodes` | u8 |
| every set | | gap-coded indexes | u32 or narrower |

- A name dictionary holds each name once, none empty, at most 65,536 names, `transitions.names` at
  most 10,922 records, the most a u16 lane indexes; a repeated name refuses the map. A reader keeps the index
  lanes at u16 whatever width the file used.
- Six corner variants per transition record (`TRANSITION_VARIANTS`) is a fixed property of format
  version 1: the game reads the lowered lanes as they stand, so its own count must be the same, which
  the build checks.
- `ground.names` and `objects.names` are content names: one the pack lacks that a lane uses refuses
  an editor or generator map at "Validation" stage 7 and warns on a converted original. A name no lane
  uses plays no part. A transition record or a material the pack lacks only warns, since a transition
  only draws and the game never reads `materials`.
- The writer keeps a dictionary as it read it, in its order and with its unused names, and appends a
  name it adds: the order and every name are part of the rules fingerprint ("Fingerprints and
  saves").
- `objects.levels` means what the landscape class of the object's `[GfxLandscape]` record reads it
  as. A stage is one of the graphic's drawn states, counted from the lowest; the stage counts, a
  `maxValency` and the chest table are the pack's and the engine's, so a pack that changes them
  changes what a stored level means:

  | Landscape class | What `level` is | Levels the editor writes |
  | --- | --- | --- |
  | a plant that grows (tree, bush, crop, herb) | its growth stage; the highest is full-grown | 1 to the stage count |
  | a deposit or a rock that yields a good | how full it is: `floor(units × level / stages)` of the graphic's `maxValency` units, at least 1 | 1 to the stage count |
  | another object of several stages (decor, a barren rock) | the stage it draws | 1 to the stage count |
  | an object of one stage | nothing | 1 |
  | a goods pile | the units lying there | 1 to the graphic's `maxValency` |
  | a chest | its contents type, a key of the engine's chest table (`CHEST_CONTENTS`, `packages/sim/src/systems/chests/contents.ts`); 13 and 100 hand out nothing, for chests whose rule pays | a type with a row |
  | a wall or a gate | its condition, 1 to 100, the share of its hit points it starts with; a damaged post stands lower in the ground | 1 to 100 |

  The loader checks 1..255 only; a level past a class's range draws its highest stage. The chest
  table and the `vertexcolors` palette that `tints` and the tint actions index are tables maps index
  by number: a row is added, never renumbered or removed, and tests pin them.
- Only walls and gates carry an owner; the loader ignores an owner on any other object. Chests have
  no owner.
- `roads`: there is one road, so the lane is the set of its nodes. The renderer draws each road node
  with one of the road's two texture variants by a fixed hash of the node, as for a road built in a
  match. A stored node no walker can stand on stays in the document and is not laid.
- `fish`: a swarm references no continent: it belongs to the water of the computed continent at its
  node.
- `materials` is required in every map. A writer that has none (the external generator) infers it from
  the patterns as the importer does: a vertex stores the highest-priority material among the six
  triangles that touch it. [MAP-GROUND.md](MAP-GROUND.md) states the material, priority and baking
  rules; the editor's palette offers 24 of the 30 materials, and `road all` and `house all`, which no
  tool writes, stay valid.
- `picks`: with the editor's „Chroń ręcznie poprawione pola” on (the default, not stored), a stroke
  leaves a picked cell's `transitions` and `shade` and a node's `roughness` exception alone; with it
  off, a stroke that touches the cell or a neighbour recomputes it and drops it from `picks`.
  „Popraw pole” writes one cell's layer 1 from the first two transition records of its ground kind and
  adds it to `picks`; „Przywróć dobór automatyczny” removes it and recomputes the cell. A stroke
  rewrites a triangle's pattern only where its material changed and a transition only where the
  rule's answer changed, so imported values the rules do not reproduce stay until a stroke changes
  what they rest on.

### Stored and computed lanes

| Lane | Kind | Rule | Measured on the 179 content maps |
| --- | --- | --- | --- |
| ground, transitions, objects, elevation, tints, roads, fish | stored | authored or baked by the editor | |
| continents | computed at load, never stored | flood fill over nodes typed land, water or void by their touching triangles; neighbouring nodes of one type join, without the edge rule and without the map frame; a region under 20 nodes is void (0); regions are numbered from 1 in row-major order of their first node | the same partition up to renumbering on 151, at least 98.97% of nodes on the rest. Fishing changes on 18 maps: 408 swarms with 9,725 fish whose original continent number differs from the lane at their node, which no fisher reached in the original, are fishable |
| brightness | computed at load, then `shade` exceptions overwrite | with `h` the cell's height, `b` the height two rows below, `c` the height west of that and `w` the height west of its south-west neighbour, `d = 3 · (h − c) + b − w` and `s = 127 + trunc(3d / 2)`, `trunc` toward zero; the shade is `200 + trunc((s − 200) / 4)` above 200, `60 − trunc((60 − s) / 4)` below 60, `s` otherwise, clamped to 4..255. A cell is 0 when a triangle at its vertex is of logic type 0 or off the map, or a height it reads is off the map | every cell; exact on 129 of 130 owned `map.dat` files |
| roughness | computed at load from the continents, then `roughness` exceptions overwrite | 0 where no continent is; 1 on a road node; otherwise the floor of the mean `moveresistance` (`trianglepatterntypes`) over the touching triangles of the node's own kind, the walkable ones on land and the water ones on water; a pattern the content lacks counts as land of resistance 0 | 29,513,975 of 29,515,512 nodes, exact on 148 maps; 1,537 exceptions on 31 |

Ground and transitions are stored; the editor bakes them from `materials` around each stroke, by rules
that are editor behavior, not part of the format ([MAP-GROUND.md](MAP-GROUND.md)): a map's stored
values are what the game draws, whatever rule wrote them.

The game reads continents and roughness in the simulation, so the rules
(`packages/data/src/map-format/derive/`) are integer-only and deterministic; brightness follows the
same rule so the editor and the game agree byte for byte. All three read the pack's ground tables (a
pattern's logic type and a logic type's walk, water and `moveresistance` fields): a pack that changes
them changes the computed lanes of every map, while the stored exceptions stay as written.

- The continent rule is part of the format's meaning: fishing, the computer player and
  `buildingOnLand` read it, and a map stores no exception to it. A release that must change it raises
  `MAP_FORMAT_VERSION`; its step adds a field naming the rule an older map was made under, and the
  engine keeps that rule's code.
- The brightness and roughness rules are engine behavior a release may change, saying so in its notes,
  with no step. A map's exceptions stay absolute values.

## Script document

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `header` | Header | required | `document: 'script'` |
| `seats` | Seat[] | required | the roster, a set by seat ("Seats and the lobby") |
| `lobby` | Lobby | none | the lobby table; its presence makes a multiplayer map |
| `victory` | VictoryRow[], at most 19 | required | how a seat of a multiplayer map wins or loses ("How a match ends") |
| `relations` | `{ from, to, stance }[]` | required | directed stances, a set |
| `relationFlags` | `{ kind, a, b }[]` | required | flags of unordered seat pairs, a set |
| `start` | Start | required | papers, bans and weather ("Start") |
| `places` | Place[] | required | every location a rule or a computer plan names |
| `groups` | Group[] | required | numbered groups of people, vehicles, buildings or animals |
| `signals` | `{ id, slot, label? }[]` | required | `slot` 0..99, unique: the computer condition slot a signal raises |
| `tributes` | `{ id, slot, label? }[]` | required | `slot` 0..39, unique |
| `folders` | Folder[], at least one | required | the rules in run order ("Rules") |
| `computer` | ComputerSeat[] | required | the computer plans, a set by seat ("Computer seats") |
| `modules` | Modules | required | mechanics the map adds ("Modules"); `{}` for none |
| `units` | Unit[] | required | the placed units, in placement order |
| `families` | Family[] | required | couples and children among the placed people |

The document holds typed fields only: it has no place for a line as an original wrote it. Its keys
are written in the order above.

- `relations`: `stance` is `'friend'`, `'neutral'` or `'enemy'`; at most one row per `(from, to)`,
  `from ≠ to`. A pair without a row starts neutral (`mapSeatRelations`,
  `packages/data/src/map-lobby.ts`). A team is a set of seats whose every pair is `friend` both ways,
  the rule victory and shared vision read; the editor shows the largest such sets as „Drużyna 1”,
  „Drużyna 2” in order of their lowest seat.
- `relationFlags`: `kind` is `locked` (the pair's stance cannot change), `hidden` (the pair is left out
  of the diplomacy window), `detailsHidden` (its details are hidden there) or `firstMeetingSilent`
  (no first-sighting message between the two seats; the game does not read it yet); `a < b`, one row
  per `(kind, a, b)`.

### Seats and the lobby

A seat (`seats[]`):

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `seat` | 0..15 | required | the script player |
| `control` | `'human' \| 'computer' \| 'none'` | required | who plays it; `none` is closed |
| `tribe` | tribe slug | required | its people |
| `color` | color name | required | one of `PLAYER_COLOR_NAMES`: the original's ten (`blue`, `red`, `yellow`, `cyan`, `green`, `purple`, `grey`, `orange`, `neon`, `black`), then `spring`, `teal`, `azure`, `indigo`, `magenta`, `pink`, `maroon`, `navy`, `khaki`, `brown`, `forest`, `plum`, `white`, `lavender` |
| `name` | text id | none | the seat's name |
| `shortName` | text id | none | its short name |
| `neverDies` | `true` | none | the seat never counts as dead |

The lobby table (`lobby`):

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `offers` | `{ seat, allowed: ('human' \| 'computer' \| 'none')[] }[]` | required | the controls the lobby offers per seat, a set by seat, `allowed` in that order |
| `hidden` | seat[] | none | seats the lobby and the map card leave out |
| `fixedColors` | `true` | none | players cannot change the authored colors |

The lobby reads `control` and the seat's `offers` row (`mapSlotEligibility` in
`packages/data/src/map-lobby.ts`):

- a person may take a seat that is not closed and whose row offers `human`, or that has no row and is
  `human`;
- the machine is allowed when the row offers `computer`, or there is no row;
- a seat no person may take, not closed, with the machine allowed, is reserved for the map's computer:
  the lobby labels it „AI mapy” and plays it with the engine's computer player and, when the seat has a
  `computer` entry, that plan beside it;
- a seat a person may take that nobody takes is played by the computer when its `control` is
  `computer` and the machine is allowed (the lobby's „Komputer”); otherwise it stays idle in a room,
  and the single-player lobby fills it with the computer when the machine is allowed.

The editor writes its control choices of a seat as follows; the last column is what the lobby then
shows:

| Control | On | Written as | Lobby shows |
| --- | --- | --- | --- |
| Człowiek | Scenariusz | `control: 'human'`; no lobby table | the player's seat |
| Komputer | Scenariusz | `control: 'computer'`; no lobby table; no `computer` entry | „AI mapy” (engine's computer player) |
| Komputer | Potyczka | `control: 'computer'`, offers `['computer']`; no `computer` entry | „AI mapy” (engine's computer player) |
| AI mapy | both | as „Komputer”, plus a `computer` entry | „AI mapy” (the plan and the engine's player) |
| Wybiera pokój | Potyczka | `control: 'computer'`, offers `['human', 'computer', 'none']` | a seat a person may take, „Komputer” when nobody does, „Brak” on the room's choice |
| Zamknięte | both | `control: 'none'` | absent |

The editor shows any other combination by the first row it matches in this order: Zamknięte;
Bezczynny (not closed, no person may take it, the computer not allowed: idle; read, never written); AI
mapy (reserved, with a `computer` entry); Komputer (reserved, without one); Człowiek (a person may take
it and its row is absent or offers only `human`); Wybiera pokój (any other seat a person may take).

### How a match ends

A victory row (`victory[]`):

| `kind` | Fields | Holds for a seat when |
| --- | --- | --- |
| `goods` | `goods`: `{ good, amount }[]`, 1 to 8, amount 1..2147483647 | it holds the goods |
| `inhabitants` | `count` 1..2147483647; `soldiers: true` (absent none) counts soldiers only | it has that many people |
| `wonByRule` | | a rule's `winMatch` named it |
| `lostByRule` | | a rule's `loseMatch` named it |

- A map with a `lobby` table plays by its `victory` table: each seat is decided by the first row that
  holds for it and stays decided, and a seat that dies out loses. A `winMatch` or `loseMatch` decides
  the seat it names whether or not the table has a `wonByRule` or `lostByRule` row.
- When nothing else can end such a match, because no rule the game plays (one not `skip`) has a
  `winMatch` or `loseMatch` and no row counts goods or inhabitants, the last seat or team standing
  wins: once one of two or more seats is out, the seats still standing win when every pair of them is
  friends both ways. A `neverDies` seat is no rival. No map stores this default; the editor's
  „Ostatni na mapie” writes nothing.
- A map without a `lobby` table ends by its rules and by seats dying out and does not read `victory`;
  rows there warn (`script.victoryWithoutLobby`).
- When the game counts a seat as dead is free to change.

### Places, groups, units

A place (`places[]`); `hx`, `hy` are 32-bit integers, a node outside the lattice warns:

| `kind` | Id | Fields | Meaning |
| --- | --- | --- | --- |
| `point` | `p<n>` | `hx`, `hy`, `label?` | one node |
| `area` | `a<n>` | `hx`, `hy`, `range` 0..2147483647, `label?` | the hexes within `range` of the node; 0 is the node alone |
| `square` | `sq<n>` | `hx`, `hy`, `range` 0..2147483647, `label?` | the square of half-side `range` round the node (only `setWeather` reads one) |

Every location a rule or a computer task names is a place, so a rule never holds bare coordinates;
modules, pages and weather rectangles hold nodes inline.

A group (`groups[]`):

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `id` | `g<n>` | required | |
| `kind` | `'people' \| 'vehicles' \| 'buildings' \| 'animals'` | required | what it holds |
| `number` | 1..2147483647 | required | the mission object id the game uses; unique per kind, `buildings` and `animals` sharing one space |
| `label` | label | none | |
| `name` | text id | none | `people` only: the first placed person of the group carries it |
| `palettes` | recipe names | none | `people` only: `randompalette.ini` recipes laid on every placed member |
| `trades` | `{ give: Goods, take: Goods }[]` | none | `buildings` only: trade agreements its houses offer |

A group's `number` stays explicit because the game also gives numbers at run time (`personCount`,
`groupPeopleInArea`, `regroupVehicles`). 0 is never a group; rule fields name it `'untagged'` or
`'none'` ("Typed lines"). A building joins a `buildings` group, an animal an `animals` group, a person
a `people` group, a vehicle a `vehicles` group.

A unit (`units[]`). Every unit has `id` (`u<n>`), `kind`, `hx`, `hy` (0..4096, on the map) and an
optional `label`:

| `kind` | Fields | Absent | Meaning |
| --- | --- | --- | --- |
| `building` | `seat` | required | owner |
| | `house` | required | `[GfxHouse]` EditName; with `level` the building's identity, whose pack record gives its look, house type and people |
| | `level` | required | 0..255, its place on the house's chain, counted from 0 |
| | `group` | none | a `buildings` group |
| | `stock` | none | Goods[], one entry per good |
| | `conditionPct` | none: full | 1..99, the share of its hit points it starts with |
| `person` | `seat` | required | owner |
| | `tribe`, `job` | required, unless `noPeople` | slugs of his people and trade |
| | `noPeople` | none | `true`: a man of no people, without `tribe` and `job` (below) |
| | `group` | none | a `people` group |
| | `behavior` | none | person trait names, at least one ("Masks") |
| | `gathers` | none | good slug he gathers |
| | `home`, `work` | none | building units he lives in, and works at or is posted to |
| | `crews` | none | `{ vehicle: unit id, inside?: true }`: the vehicle he starts at, aboard with `inside` |
| | `experience` | none | `{ track, amount 1..2147483647 }[]` |
| | `equipment` | none | `{ armor?, boots?, tool?, misc? }`: good slugs, `misc` 1..4 carried goods, never empty |
| | `hitpoints` | standard: his people's | 1..1000000, his own hit point pool |
| | `scalePct` | none: full size | 50..200 but never 100, how large he draws about his feet |
| `animal` | `seat` | required | owner, or `'wild'` |
| | `species` | required | an animal tribe slug |
| | `group` | none | an `animals` group |
| | `behavior` | none | animal trait names, at least one |
| `vehicle` | `seat`, `tribe`, `vehicleType` | required | owner, people and vehicle slugs |
| | `group` | none | a `vehicles` group |
| | `stock` | none | Goods[] |
| `signpost` | `seat` | required | owner |

`Goods` is `{ good, amount }`, a good slug and 1..2147483647. A family (`families[]`) is
`{ kind: 'couple', woman, man }` or `{ kind: 'child', child, mother }`, each a person unit id.

- **Order.** The world build creates the units of each kind in `units` order, the kinds one after
  another (buildings, vehicles, persons, animals, signposts), so an entity's id and the random draws a
  spawn takes follow it within a kind.
- **A seat's start** is its first `building` unit in `units` order whose house record is the
  headquarters (building id `headquarters` in the IR), otherwise the seat's first unit. A seat with no
  unit has no start. The game needs no headquarters: the camera opens on the seat's people
  (`mapStartFocus`, `packages/app/src/game/map/start.ts`).
- **Names.** Everywhere but a building unit a house type is named by its slug, in `houseType`.
  `species` also takes an animal tribe without a living record (the butterflies), which the game draws
  and never simulates.
- **A man of no people** (`noPeople: true`) is placed idle in tribe 0 and drawn nowhere, and counts as
  an adult man of his seat, as the original places a `sethuman` whose names no table holds
  ([MISSIONS.md](MISSIONS.md)). He holds no equipment, home or work.
- **`home` and `work`** attach him in the role the field names. Original behavior: a home attachment
  takes only a home with room for his family, a work attachment only another building that employs his
  trade and has a free post; one that does not fit attaches nothing, and the editor warns.
- **`experience`**: `track` is a `jobExperience` slug or one of the engine's own tracks, `fight` (his
  one fight counter) and `catapult` (a catapult commander's aim).
- **`equipment`** is what he holds from the start. Each good fills the slot its equip class names, and
  his `job` must hold it by the game's rule (`mayStartWith`, `packages/sim/src/systems/spawn/start-equipment.ts`):
  a grown man who is no hero anything his trade may wear, a hero only carried goods that work without
  needs, a woman or a child nothing. There is no weapon slot: a soldier holds his class weapon.
- **`hitpoints` and `scalePct`** are a grown person's own: he starts full and heals up to his pool,
  and `scalePct` changes only his look and his picking box. On a baby's or a child's job
  (`mayTakeOwnBody`) either refuses the map (`contentNames.unfitBody`). The bounds are shared with the
  `people` of a folder's `opennorthland.json` (`packages/data/src/schema/actors/body.ts`).
- **`conditionPct`**: the building starts at `floor(pool × conditionPct / 100)` hit points, at least
  one, marked damaged so its owner's builders mend it, and draws smoking and burning by that share. A
  finished vehicle house ignores it.

#### Masks

`behavior` (of a unit or a line) and `chestContents` are sets of names from the format's tables
(`packages/data/src/map-format/masks.ts`), written in bit order; lowering writes the mask by the
original's bits ([MISSIONS.md](MISSIONS.md) "Human behaviour flags" says what each does). A bit no
name stands for is written `bit<n>`, `n` its position 0..31, kept and lowered as it is. `bit<n>` reads
for every bit, a named one too, and parses to the bit's name where the table has one, so a name a later
release gives a bit keeps every written `bit<n>` readable; a bit named twice is refused. A flag of our
own never takes a free bit: it becomes a named field.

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

A building's one named trait, which `setBuildingBehavior` sets alone, is bit 0, `indestructible`.

### Start

| Field | Type | Meaning |
| --- | --- | --- |
| `papers` | Paper[] | the papers each seat starts with, in the order the game hands them out |
| `bans` | Ban[] | what a seat may not learn, build or make |
| `weather` | `{ kind: 'rain' \| 'snow' \| 'sand', min: { hx, hy }, max: { hx, hy }, density }[]` | weather rectangles, `min` and `max` their corner nodes (32-bit integers), `density` 0..10000 for full (`MAP_WEATHER_DENSITY_FULL`) |

A paper is `{ seat, kind }` and, by kind, a name:

| `kind` | Name field | Lowered code |
| --- | --- | --- |
| `indulgence` | | 1 |
| `placeAny` | | 2 |
| `placeHouse`, `placeStockedHouse`, `buildPermit` | `houseType` | 3, 4, 5 |
| `learnPermit` | `job` | 6 |
| `producePermit` | `good` | 7 |

The codes are the format's own table (`PAPER_KIND_CODES`, `packages/data/src/map-format/script.ts`).
The game spends the three placing kinds on a placement and only lists the others.

A ban is `{ seat, tribe, kind }` with `kind` `job`, `houseType` or `good` and the slug in the field of
that name: while the seat plays `tribe`, it may not learn the job, build the house type or make the
good. The format holds no row that allows; a rule lifts a ban (`allowJob`, `allowHouseType`,
`allowGood`).

### Rules

A folder (`folders[]`) is `{ id, label?, rules }`. Folders are one level, in run order; run order is
the concatenation of the folders' rules. A new map has one folder `f1` with no rules.

A rule:

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `id` | `r<n>` | required | |
| `label` | label | none | the author's name for it |
| `active` | `true` | none: off | switched on at the start |
| `visible` | `true` | none | listed among the mission's goals |
| `objective` | text id | none: lists nothing | the text the rule is listed by |
| `require` | `'all' \| 'any' \| 'half' \| 'none' \| 'never'` | required | how many conditions must hold ("Rule semantics" 6) |
| `conditions` | line[] | required | conditions, judged in order |
| `actions` | line[] | required | actions, run in order |
| `repeat` | `true` | none | the rule switches itself on again as its last action |
| `skip` | `true` | none | the game runs the rule as one that does nothing |

- **Repeat**: the world build appends the switch-on of the rule itself; it is never stored as a line.
- **Interval and pause**: a repeating rule has one time condition. In a repeating rule, a
  `timePassed` that is the last line of `conditions` and not its only line is the pause („nie częściej
  niż co”); otherwise the rule's first `timePassed` is its interval. Either paces the repeats only
  where every condition must hold (`require: 'all'`). The editor keeps the pause the last line. No
  field marks it; a repeating rule without a time condition warns (`script.repeatWithoutTime`).
- **Skip**: a skipped rule lowers to an empty rule (inactive, invisible, no lines), so every other rule
  keeps its index. `skip` is "do not run this rule"; `require: 'never'` is a rule that never fires but
  whose conditions are judged and which other rules may read.

### Typed lines

A condition or an action is a typed line `{ kind, ...fields }`: the kind names the line, and the
fields hold what it reads. A field the author has not filled yet holds `null`: the editor saves it,
and the loader refuses the map at "References" with the field's path (`references.emptyField`), so
the map is a draft until every field is filled. Deleting a seat, place, group, page, text, tribute or
signal that lines name sets those fields to `null`. Every field of a kind is always written, a field
holding its neutral value too (`[]` for no trait, `'none'` for no group, `false`).

The kinds are ours, and the game reads a line by its field names. Each kind but `never` and
`equipPeople` stands for a goal or result of the original (`groupPeopleInArea` for two the game runs
alike); [MISSIONS.md](MISSIONS.md) "Goals" and "Results" give each kind's original name and what the
game does with it. `CloseMap`, which the game does not run, has no kind (`RESULTS_NOT_RUN`). A condition is named as a
statement, subject first, and one that counts ends in `Count` (heads and things) or `Amount` (goods),
then `InArea` where it takes an area; an action is an order, verb first, and one that sets and clears
a state is `set<Thing><State>` with a boolean named as the state. No kind is both a condition and an
action.

What a field holds, by the value type the kind tables name (`LINE_VALUES` in
`packages/data/src/map-format/lines.ts`). A field written as its type's name alone (`area`) holds that
type:

| Type | Holds | Lowered |
| --- | --- | --- |
| `seat` | seat 0..15 or `'wild'` | the seat; `'wild'` 20 |
| `wildSeat` | seat or `'wild'`, the owner of wild animals | the seat; 20 |
| `everySeat` | seat or `'every'`, every existing player | the seat; 20 |
| `tribe`, `job`, `vehicleType`, `good`, `houseType` | content slug; a species is an animal's tribe, an age an animal's job | joined to its type id at load |
| `house` | `[GfxHouse]` EditName, with the line's `level` | |
| `landscape` | `[GfxLandscape]` EditName | |
| `point`; `pointOrClear` | point id; or `'clear'`, which takes a marker away | its node |
| `area`; `areaOrWholeMap` | area id; or `'wholeMap'`, the one way to reveal everything | its node and range |
| `square` | square id | its node and range |
| `people`, `vehicles`, `buildings`, `animals` | group id of that kind, or `'untagged'`: everything of the kind never given a group, of every seat | the group's number; 0 |
| `newPeople`, `newVehicles`, `newBuildings`, `newAnimals` | group id of that kind the line gives what it makes, counts or renumbers, or `'none'`: no group, and out of any it was in | the group's number; 0 |
| `newPeopleOrKeep` | as `newPeople`, or `'keep'`: count without regrouping | 12345 for `'keep'` |
| `rule`, `text`, `page`, `tribute`, `signal` | id | the rule's index in run order; the id's `n`; the slot |
| `map` | sub-map id, or `{ campaign, mission }` for a separate map | see "World build" |
| `separateMap` | `{ campaign, mission }`, 32-bit integers, `campaign` never 2147483647 | the pair |
| `stance` | `'friend' \| 'neutral' \| 'enemy'` | the state |
| `personTraits`, `animalTraits`, `chestContents` | list of names, possibly empty ("Masks") | the mask |
| `buildingTrait` | one building trait name or `bit<n>` | its bit 0..31 |
| `flag` | `true` or `false` | the flag |
| `seconds`, `range`, `count` | 0..2147483647 | the number |
| `atLeastOne` | 1..2147483647 | the number |
| `integer` | -2147483648..2147483647 | the number |
| `limit` | 1..2147483647, or `'all'` | the number; 0 |
| `weather` | `'rain' \| 'snow'` | the flag, true for snow |
| `density` | 0..10000 in steps of 100, the scale of `start.weather`; 0 clears | divided by 100 |
| `landscapeSize` | 0..255; 0 clears the point | the number |
| `marker`, `infoLine` | 0..9, 0..4 | the number |

`'untagged'`, `'none'`, `'keep'`, `'wholeMap'` and `'clear'` are named forms beside the real value,
never a number or a place with special coordinates: an `area` of range 0 or on the map's first row
reveals that area, and a marker sent to a point at node (0, 0) stands there. Original behavior: the
original says both by zeros, which the importer reads.

The conditions with a `count: atLeastOne` compare as they count, so they need one match even when
asked for none (Original behavior); the format stores the count the game needs. Every other counting
condition holds at once for a `count` or an `amount` of 0 ("Rule semantics" 15).

| Condition | Fields |
| --- | --- |
| `always` |  |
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
| `civilianCountInArea` | `seat`, `area`, `count` |
| `constructionSignAtPoint` | `point` |
| `deathCount` | `seat`, `count` |
| `goodProducible` | `seat`, `tribe`, `good` |
| `goodsAmount` | `seat`, `good`, `amount: count` |
| `goodsAmountInArea` | `seat`, `good`, `amount: count`, `area` |
| `goodsAmountInBuildingGroup` | `buildings`, `good`, `amount: count` |
| `goodsAmountInBuildingsInArea` | `seat`, `good`, `amount: count`, `area` |
| `goodsAmountInVehicleGroup` | `vehicles`, `good`, `amount: count` |
| `goodsAmountInVehiclesInArea` | `seat`, `vehicleType`, `good`, `amount: count`, `area` |
| `housedCount` | `seat`, `count: atLeastOne` |
| `inhabitantCount` | `seat`, `count: atLeastOne` |
| `jobDiscovered` | `seat`, `tribe`, `job` |
| `killCount` | `seat`, `count` |
| `never` |  |
| `objectAtPoint` | `point` |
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
| `randomTimePassed` | `seconds` |
| `ruleActive` | `rule` |
| `ruleHolds` | `rule` |
| `ruleLastHeld` | `rule` |
| `seatAttacked` | `victim: seat`, `attacker: seat` |
| `seatDefeated` | `seat` |
| `seatInArea` | `seat`, `area` |
| `seatMet` | `seer: seat`, `seen: seat` |
| `seatNearPeople` | `people`, `seat`, `range` |
| `signpostInArea` | `seat`, `area` |
| `soldierCount` | `seat`, `count: atLeastOne` |
| `soldierCountInArea` | `seat`, `area`, `count` |
| `soldierDeathCount` | `seat`, `count` |
| `stanceIs` | `from: seat`, `to: seat`, `stance` |
| `timePassed` | `seconds` |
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
| `addGoodsInArea` | `good`, `amount: count`, `area`, `housesFirst: flag`, `seat` |
| `addGoodsToBuildings` | `buildings`, `good`, `amount: count` |
| `addGoodsToStock` | `seat`, `good`, `amount: count` |
| `addGoodsToVehicles` | `vehicles`, `good`, `amount: count` |
| `addTributeGoods` | `tribute`, `good`, `amount: count` |
| `allowGood` | `seat`, `tribe`, `good` |
| `allowHouseType` | `seat`, `tribe`, `houseType` |
| `allowJob` | `seat`, `tribe`, `job` |
| `clearInfoLine` | `seat: everySeat`, `infoLine` |
| `damageBuildingsInArea` | `seat`, `area`, `hitpoints: count` |
| `damageBuildingsInAreaExcept` | `seat`, `area`, `hitpoints: count`, `buildings` |
| `discoverGood` | `seat`, `tribe`, `good` |
| `discoverHouseType` | `seat`, `tribe`, `houseType` |
| `discoverJob` | `seat`, `tribe`, `job` |
| `disembarkPeople` | `people` |
| `dockVehicles` | `vehicles`, `point` |
| `dropChest` | `chestContents`, `point` |
| `dropChestAnywhere` | `chestContents` |
| `embarkPeople` | `people`, `vehicles` |
| `endMap` |  |
| `endMapWithFilm` | `film: count` |
| `equipPeople` | `people`, `good` |
| `groupPeopleInArea` | `seat`, `area`, `people: newPeople` |
| `groupPeopleOfSeat` | `seat`, `people: newPeople` |
| `groupVehiclesInArea` | `seat`, `vehicles: newVehicles`, `area` |
| `groupVehiclesOnLand` | `seat`, `point`, `vehicles: newVehicles` |
| `healPeopleInArea` | `area` |
| `loseMatch` | `seat` |
| `moveCamera` | `point` |
| `namePerson` | `people`, `text` |
| `nothing` |  |
| `openTribute` | `tribute`, `from: seat`, `to: seat`, `text` |
| `placeObject` | `point`, `object: landscape`, `size: landscapeSize`, `force: flag` |
| `playSound` | `sound: count`, `point` |
| `regroupVehicles` | `vehicles`, `toVehicles: newVehicles` |
| `removeAnimals` | `animals` |
| `removeBlockersInArea` | `area` |
| `removeBuildings` | `buildings` |
| `removeFireAndSmokeInArea` | `area` |
| `removeFogAndWaterfallsInArea` | `area` |
| `removeGoodsInArea` | `good`, `amount: count`, `area`, `housesFirst: flag`, `seat` |
| `removeObject` | `point` |
| `removeObjectsInArea` | `area` |
| `removePeople` | `people` |
| `removePeopleInArea` | `area` |
| `removeSmokeInArea` | `area` |
| `removeVehicles` | `vehicles` |
| `removeVehiclesCapped` | `vehicles`, `withCrew: flag` |
| `removeWavesInArea` | `area` |
| `returnToMainMap` |  |
| `revealArea` | `seat`, `area: areaOrWholeMap` |
| `selectPerson` | `people`, `followOnly: flag` |
| `sendPeople` | `people`, `point` |
| `sendVehicles` | `vehicles`, `point` |
| `setAreaMagicCircle` | `area`, `placed: flag`, `step: count` |
| `setAreaMarkers` | `area`, `placed: flag`, `step: count` |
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
| `showInfoPersonCountInArea` | `seat: everySeat`, `infoLine`, `text`, `area`, `secondNumber: integer` |
| `showInfoSoldierCountInArea` | `seat: everySeat`, `infoLine`, `text`, `area`, `secondNumber: integer` |
| `showInfoText` | `seat: everySeat`, `infoLine`, `text` |
| `showPage` | `page`, `current: flag` |
| `spawnAnimal` | `seat: wildSeat`, `species: tribe`, `age: job`, `point`, `animals: newAnimals`, `behavior: animalTraits` |
| `spawnBuilding` | `seat`, `house`, `level: count`, `built: flag`, `point`, `buildings: newBuildings` |
| `spawnPeople` | `seat`, `tribe`, `job`, `point`, `people: newPeople`, `behavior: personTraits`, `count` |
| `spawnPerson` | `seat`, `tribe`, `job`, `point`, `people: newPeople`, `behavior: personTraits` |
| `spawnVehicle` | `seat`, `tribe`, `vehicleType`, `point`, `vehicles: newVehicles`, `withCaptain: flag` |
| `startEarthquake` | `seconds` |
| `stopPeople` | `seat` |
| `switchOffAllRules` |  |
| `switchOffRule` | `rule` |
| `switchOnRule` | `rule` |
| `teleportPeople` | `people`, `point` |
| `teleportSeatFromArea` | `seat`, `area`, `destination: point` |
| `tintArea` | `area`, `tint: count` |
| `tintLandInArea` | `area`, `tint: count` |
| `transferAnimalsInArea` | `from: wildSeat`, `species: tribe`, `area`, `limit`, `to: wildSeat` |
| `transferBuildings` | `buildings`, `seat` |
| `transferEverything` | `from: seat`, `to: seat` |
| `transferEverythingInArea` | `from: seat`, `to: seat`, `area` |
| `transferPeople` | `people`, `seat` |
| `transferVehicles` | `vehicles`, `seat` |
| `travelToMap` | `map` |
| `unlockMap` | `map: separateMap` |
| `winMatch` | `seat` |
| `withdrawTribute` | `tribute` |

Fields whose name alone does not say what they hold:

| Kind | Field | Holds |
| --- | --- | --- |
| `seatAttacked` | `victim`, `attacker` | the seat that was hurt, and the seat that hurt it |
| `seatMet` | `seer`, `seen` | the seat that met, and the seat it met |
| `tradedGoodsAmount` | `seat`, `partner` | the seat whose traders took the goods, and the seat they took them from |
| `setStance`, `stanceIs` | `from`, `to` | the seat whose stance it is, and the seat it is toward |
| `openTribute` | `from`, `to` | the seat that pays, and the seat that is paid |
| `transferEverything`, `transferEverythingInArea`, `transferAnimalsInArea` | `from`, `to` | the seat that hands over, and the seat that takes |
| `setStanceLocked` | `a`, `b`, `locked` | the two seats, and whether the stance between them is locked |
| `showPage` | `current` | whether the page becomes the book's current page, which the book opens on |
| `setSeatPeopleBehavior`, `setPeopleBehavior`, `setBuildingBehavior` | `active` | whether the traits are in force once the line ran; false takes them off |
| `setStorySign`, `setAreaMarkers`, `setAreaMagicCircle` | `placed` | whether the markers stand once the line ran; false takes them away |
| `setAreaMarkers`, `setAreaMagicCircle` | `step` | every which step of the ring takes a marker |
| `selectPerson` | `followOnly` | true follows the person with the camera without selecting them |
| `addGoodsInArea`, `removeGoodsInArea` | `housesFirst` | whether the goods go to, or come from, the seat's houses first; `seat` matters only then |
| `removeVehiclesCapped` | `withCrew` | whether the crews go with the vehicles |
| `transferAnimalsInArea` | `limit` | the most animals handed over, or `'all'` |
| `spawnAnimal` | `age` | `adult_animal` or `baby_animal` |
| `placeObject` | `size`, `force` | the size placed at, 0 clearing the point; whether it replaces what stands there |
| `setScreenMarker` | `marker` | the marker slot |
| `tintArea`, `tintLandInArea` | `tint` | a row of the pack's `vertexcolors` palette |
| `endMapWithFilm` | `film` | a campaign film number |
| `playSound` | `sound` | a logic sound type of the pack's sound bank |
| `setBuildingOverlay` | `overlay`, `shown` | an overlay slot of the house, and whether it shows |
| `the info line actions` | `infoLine`, `secondNumber` | the line from the top; the number the text's second `%d` prints ("Rule semantics" 16) |
| `personCount` | `people` | also `'keep'`: count without regrouping |

`density` moves in hundredths of the full density because the game's weather action reads whole
hundredths; a `start.weather` row holds any whole density of the same scale.

Three lines as the original writes them, as stored, and lowered:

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

// result "StartSubMission" 0 52190, the target joined as sub-map s1
{ "kind": "travelToMap", "map": "s1" }
// lowered: { opcode: "StartSubMission", campaignId: 2147483647, mapId: 1 }
```

**Adding to a kind.** Every field a kind has in format 1 is always stored. A field added to a kind by
a later format version is optional with a default that reproduces what the kind did before it
(`AddedField` and `ADDED_FIELDS` in `lines.ts`; none yet): a line that leaves it out reads as the
default, the writer leaves a field holding its default out, and `null` still means "not filled yet".
So a line written before the field existed is byte for byte a line of the later version.

### Rule semantics

How the game runs the rules is part of the format: a map may rely on every clause below in every later
release. Changing a clause is a format change, made by a step that writes the old behavior into every
older map so it plays as it did ("Migration"). What the clauses leave open is free to change,
including every detail [MISSIONS.md](MISSIONS.md) marks as an approximation; each kind keeps the
meaning MISSIONS.md's goal and result tables give it, what it tests or changes, for whom and where.

1. **Clock and passes.** The rule clock reads 1 on the map's first live tick and counts ticks of game
   time, 12 a second; a save keeps it. The rules are judged in a pass on that first tick and whenever
   the clock is a multiple of 36, every 3 seconds; nothing else starts a pass.
2. **Times.** `timePassed` of `n` seconds holds once the clock reaches the rule's activation plus
   `12 × n`, so its rule fires on the first pass at or after that: a rule on from the start fires on
   clock 36 for 2 seconds and on clock 72 for 3.
3. **Order.** A pass visits the rules in run order, reads each rule's switch when it reaches it and
   runs a rule's actions before it visits the next. A rule switched on by an earlier rule is judged in
   the same pass, one switched on by a later rule in the next.
4. **Firing.** A rule that holds is switched off, then its actions run in list order, then `repeat`
   switches it on again as its last step, which is a new activation. A rule without `repeat` fires
   once, unless something switches it on again.
5. **Conditions.** Every condition of a visited rule is judged on every visit, in list order, even when
   the verdict is already decided, and none keeps an earlier verdict. Judging may act: `personCount`,
   `buildingCount` and `vehicleCount` put what they count into their group, and `randomTimePassed` and
   `ruleHolds` act as clauses 8 and 9 say.
6. **`require`.** `all` holds when every condition holds, `any` when at least one does, `half` when at
   least half do, rounded up, `none` when none does, and `never` for no count of them. Without
   conditions `all`, `half` and `none` hold at once and `any` never holds. The condition kind `never`
   is one condition that does not hold, not `require: 'never'`: a rule that requires `none` and holds
   only `never` conditions fires.
7. **Activation.** A rule's activation is the clock at which it was last switched from off to on: 1 for
   a rule on from the start, 0 for one never switched on. Switching on a rule that is on changes
   nothing, so it does not restart its times.
8. **`randomTimePassed` of `n` seconds.** It draws a whole number of seconds from `h` to `2h − 1`, `h`
   being half of `n` rounded down, from the match's seeded generator, and holds once that time has
   passed since activation; with `n` under 2 it holds at once. The draw is kept until its time has
   passed, then drawn anew at the next judging. Which time a seed draws is free to change.
9. **Reading other rules.** `ruleHolds` judges the named rule's conditions anew on every probe,
   whatever its switch and with every effect of judging, and holds when that rule's `require` does; it
   never fires that rule. `ruleLastHeld` applies the named rule's `require` to its conditions as last
   judged, so it stays true after that rule fired until it is judged again, and a rule never judged
   counts every condition as not held. `ruleActive` reads the named rule's switch.
10. **Unknown answers.** A condition the game cannot judge (one that needs map data the map lacks, a
    `ruleHolds` that leads back to a rule being judged) is neither true nor false. A rule fires only
    when its known conditions decide its `require` whatever the unknown ones say, so one known true
    condition fires an `any` rule and an unknown one holds back an `all` or `none` rule;
    `ruleLastHeld` keeps the answer unknown.
11. **What ends a pass.** `showPage` ends the pass once the rest of its rule's actions have run; the
    later rules wait for the next pass. `switchOffAllRules` switches every rule off, its own included,
    and the rest of its rule's actions still run. `travelToMap` and `returnToMainMap` take effect once
    the pass is over: an end wins over any start, and of several starts the last wins.
12. **Groups and seats when a line runs.** An action on the members of a group with none alive does
    nothing, and `peopleGone`, `vehiclesGone`, `buildingsGone` and `animalsGone` hold while their
    group has no living member, a group nobody was ever put in included. `'untagged'` in a line that
    tests or acts on a group is every person, vehicle, building or animal of that kind no group holds,
    of every seat whatever seat the line names. A line that puts what it places or counts into a group
    names no group as `'none'`. A line that places for, or hands over to, a seat nobody plays does
    nothing.
13. **The first of a group.** Where a line means one member (`namePerson`, `selectPerson`, the vehicle
    `embarkPeople` fills, a group's `name`, a briefing view of a person) or takes at most a number of
    them (clause 14), it takes the members in the order they came into the world: placed units first,
    in `units` order, then those rules placed, in the order they placed them. So reordering `units`
    changes who that is.
14. **Caps.** One line moves at most 20 people (`teleportPeople`, `teleportSeatFromArea`) and 20
    vehicles (`teleportSeatFromArea`), removes at most 50 vehicles (`removeVehiclesCapped`), places
    at most 500 people (`spawnPerson`, `spawnPeople`), damages at most 100 buildings
    (`damageBuildingsInArea`, `damageBuildingsInAreaExcept`), changes the level of at most 10
    (`setBuildingLevel`) and hands over at most 50 animals (`transferAnimalsInArea`, whose `limit`
    `'all'` means 50). A tribute demands at most 5 different goods; a line adding a sixth does
    nothing.
15. **Counting conditions.** A condition with a `count` or an `amount` holds when what it counts
    reaches that number. `personCount`, `buildingCount`, `vehicleCount`, `inhabitantCount`,
    `soldierCount`, `housedCount`, `workerCount`, `wildAnimalCount`, `animalCount` and
    `animalCountInArea` take a `count` of at least 1. Asked for 0, `goodsAmountInBuildingGroup` and
    `goodsAmountInVehicleGroup` still need one member of their group and `goodsAmount` one building of
    the seat that can hold the good; the other eleven (`goodsAmountInArea`,
    `goodsAmountInBuildingsInArea`, `goodsAmountInVehiclesInArea`, `buildingCountInArea`,
    `vehicleCountInArea`, `soldierCountInArea`, `civilianCountInArea`, `deathCount`,
    `soldierDeathCount`, `killCount`, `tradedGoodsAmount`) hold at once.
16. **Info line texts.** In the text of `showInfoText` and of the `showInfo*` actions that count, the
    first `%d` prints the live count and the second the line's `secondNumber`; `showInfoText` prints 0
    for both. Nothing else in the text is read: a further `%d` and every other character print as
    written.
17. **Every kind runs.** The game runs every condition and action kind and promises each alike, the
    kinds no converted original uses included: the conditions `buildingsRevealed`,
    `vehiclesNearPeople`, `vehiclesNearVehicles`, `peopleNearBuildings`, `vehiclesNearBuildings`,
    `goodsAmountInBuildingsInArea`, `vehicleCountInArea`, `objectAtPoint` and the actions
    `showInfoPersonCountInArea`, `showInfoSoldierCountInArea`, `damageBuildingsInAreaExcept`,
    `groupVehiclesOnLand`, `equipPeople`.

### Computer seats

A computer seat (`computer[]`) is the plan a seat's computer player runs beside its own play:

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `seat` | 0..15 | required | the seat it plays |
| `disabled` | `true` | none | neither the plan nor the game's computer player runs: the seat stands still, builds nothing and runs no task |
| `planOnly` | `true` | none | the game's computer player is off and the plan's tasks alone run, so it keeps what stands |
| `switchedOff` | switch[] | none | parts of the game's computer player that are off, a set in the order below |
| `civilians` | `{ target?, cap? }` | value `{ target: 80 }` | `target` 0..2147483647 (absent 80, `FORMAT_AI_UNIT_LIMIT`): the civilian men the plan breeds towards; `cap` 1..2147483647 (absent none): the people it stops at |
| `idleArea` | area id | standard | where the seat's idle soldiers stand |
| `conditions` | condition[] | required | what the plan watches for, by slot |
| `tasks` | task[] | required | what the plan wants done |

The switches are promises of what the seat's computer player stops doing; each counts while neither
`disabled` nor `planOnly` is set. A part the computer player gains falls under one of them, or takes
a new switch that is on where a map names none:

| Switch | While off |
| --- | --- |
| `collectResources` | it only staffs standing buildings, and the game refills the stores |
| `guideBuild` | it puts up no signposts |
| `homeExpansion` | the plan founds the families, by `civilians` |
| `houseBuild` | it only rebuilds razed buildings and walls |
| `military` | the soldiers stand at their post and run only the tasks |
| `roadBuild` | it builds no roads |

- `civilians` counts only while the plan breeds the seat's people: while the seat is not `disabled`
  and its computer founds no families itself (`planOnly`, or `homeExpansion` off). A `civilians`
  that would hold only the default is left out.
- Without `idleArea` the plan posts the seat's idle soldiers at its center while the computer's
  military part is off, and the computer posts them itself while that part runs.
- Times are seconds of game time, 0..360000 (a hundred hours); lowering writes ticks, 12 a second.
  Lowering writes `combined.require` as the codes `never` 0, `all` 1, `any` 2, `not` 3, `either` 4,
  `attack.orders` as `MILITARY_MODE_*` in their listed order from 0, and `houseType: 'any'` as 0.
- The game's `houseUpgrade` part gates nothing, so the format has no switch for it.
- A task's `condition`, `area`, `rally` or `point`, a `combined` condition's entry, a condition's
  `area` or `idleArea` the author has not filled, or whose place was deleted, is `null`, refused at
  "References" as an empty field.

A condition (`conditions[]`) has a `slot` 0..99, its identity within the seat, unique because the
game addresses it by that number, and an optional `label`. `sticky: true` (absent none) keeps it held
once it held. A field that names a condition (`AiRef`) holds a slot 0..99, `'always'` or `'never'`.

| `kind` | Fields | Holds |
| --- | --- | --- |
| `always` | | always |
| `timeSinceStart` | `seconds` | from its time on, counted from the start of the map |
| `timerCycle` | `delaySeconds`, `activeSeconds`, `inactiveSeconds` | after its delay, then for its active time and not for its rest, in turn |
| `combined` | `sticky?`, `require: 'all' \| 'any' \| 'not' \| 'either' \| 'never'`, `conditions`: AiRef[] | when the named conditions meet `require`: all, any, `not` the one, `either` exactly one of two, `never` never; `not` takes exactly one condition, `either` exactly two, the others 1..10 |
| `delayedChange` | `sticky?`, `of`: slot, `onDeactivation?: true`, `delaySeconds` | its delay after condition `of` last turned on, or off with `onDeactivation`, never before a change |
| `stanceIs` | `sticky?`, `from`, `to`, `stance` | while `from` holds `stance` towards `to` |
| `someoneInArea` | `sticky?`, `area`, `seat`: seat or `'any'`, `enemiesOnly?: true`, `soldiersOnly?: true` | while a person of `seat` (of any seat but this one for `'any'`) stands in the area, an enemy with `enemiesOnly`, a soldier with `soldiersOnly` |
| `buildingInArea` | `sticky?`, `area`, `seat`: seat or `'any'`, `enemiesOnly?: true`, `houseType`: slug or `'any'`, `finishedOnly?: true` | while a building of `seat` (likewise) of that type stands in the area, finished with `finishedOnly`, an enemy's with `enemiesOnly` |
| `seatMet` | `sticky?`, `seer`, `seen` | once `seer` has met `seen` |
| `seatDefeated` | `seat` | once `seat` has nobody left |
| `soldierCount` | `sticky?`, `seat`: seat or `'any'`, `count` 0..2147483647 | while `seat` fields at least that many soldiers |
| `signalRaised` | `signal`: signal id, `raised?: true`; no `slot` | while its signal is raised, which it starts as with `raised` |

`always`, `timeSinceStart` and `seatDefeated` are always sticky, `signalRaised` and `timerCycle`
never. A `signalRaised` condition holds its signal's slot and lowers there, so a rule's `setSignal`
naming the signal raises it; the slot counts among the seat's slots. Deleting a signal in the editor
deletes the conditions that wait for it, and is refused while a delay counts from one of them.

A task (`tasks[]`) has a `condition` (AiRef) and an optional `label`. Every kind but `disband` has a
`weight` 1..2147483647, its share beside the other tasks, and `inactive: true` (absent none), which
keeps it from running (lowered as weight 0, its `weight` kept for when it runs again). A soldiers'
task (`defend`, `attack`) has `soldiers: { min, max? }`: at least `min` (0..2147483647) soldiers or
none, at most `max` (1..2147483647, absent no cap).

| `kind` | Fields | Does, while its condition holds |
| --- | --- | --- |
| `defend` | `area`, `soldiers` | keeps soldiers of the seat in its area, within its bounds; none while it has a `min` above 0 and no `max` (`players.defendWithoutCap` warns) |
| `attack` | `area`, `soldiers`, `rally`: point id, `orders: 'none' \| 'attack' \| 'defend' \| 'ignore' \| 'flee'` | gathers soldiers within its bounds at its rally point and attacks its area; `orders` is what they are told |
| `spawnPeople` | `tribe`, `job`, `point`, `group?`, `count` 0..2147483647, `once?: true` | places `count` people of that tribe and job at its point, in its group, once with `once` and otherwise repeatedly, how often being the game's |
| `setStance` | `to`, `stance` | sets the seat's stance towards `to`, once |
| `disband` | (no `weight`) | takes the seat's people off the map, once |

A kind a rule line shares means the same there and names its fields alike (`always`, `stanceIs`,
`seatMet`, `seatDefeated`, `soldierCount`, `spawnPeople`, `setStance`). `timeSinceStart` counts from
the start of the map, `timePassed` from the rule's switch-on.

### What a plan promises

A plan says what a computer seat watches for and what it wants done; how the seat does it is the
game's. A map may rely on what each condition and task above does, read as game time, and on this:

- When several soldier tasks hold, a larger `weight` takes a larger share of the soldiers. An
  `inactive` task never runs.
- On a seat reserved for the map's computer ("Seats and the lobby"), `disabled` runs neither the plan
  nor the game's computer player and `planOnly` runs the plan alone.
- A condition is noticed within 5 seconds of game time, a condition on an area within a minute, and
  `seatDefeated` not before the map's first minute is over.

Free to change: which soldiers a task takes and how shares are rounded, how soldiers walk, gather and
fight, how often within those times the plan is judged, the seat's own rebuilding, town and family
work, the guard of its center when no soldier task holds, and everything the game's computer player
does beside the plan.

### Modules

`modules` holds the mechanics a map adds to its script, the editor's „Mechaniki”. A module's presence
switches it on; an absent one leaves the game's standard rules. The schemas are the format's own
(`packages/data/src/map-format/modules.ts`, bounds in `module-limits.ts`): a change to the game's
module rows changes no map. Times are seconds from match start, 0..360000; a notice is
`{ title: text id, description?: text id }`, shown centre-screen when its event happens. Seats are
0..15, slugs 1..256 characters.

`gearSchedule`: gear handed out over time.

| Field | Type | Meaning |
| --- | --- | --- |
| `seats` | seat[], 1..16 | the seats whose soldiers get it |
| `steps` | step[], 1..50, ascending by `atSeconds` | |
| `steps[].atSeconds` | seconds | when every soldier of the seats gets the step, and every soldier they create later |
| `steps[].notice` | notice, absent none | |
| `steps[].grants` | grant[], 1..50, absent none | `{ goods: slug[] 1..50, chancePct 1..100 (default 100), extraChancePct 0..100 (default 0) }`: each soldier draws `chancePct` for one of `goods`, then `extraChancePct` for a different one more |
| `steps[].weaponUpgrades` | `{ from: slug, to: slug }[]`, 1..50, absent none | weapons swapped |

A step gives grants, weapon upgrades or both. A soldier with the `glows` trait keeps what he was
placed with.

`deathDrops`: `{ withheldSeats: seat[] 1..16 }`: a fallen character of those seats drops nothing; what
it wore and carried stays.

`siege`: a stronghold seat that keeps its garrison growing and sends a fresh attack against every
occupied target seat on a fixed schedule. It is the game's reconstruction of the original's siege and
stays free to change with it: only a converted original, converted again at each content build, holds
one. A map of any other origin that holds one is refused (`shape.originalOnly`); the editor's copy of
a map, a map file read into the editor and a room's copy from a peer (`outsideCopyRefusal`) leave it
out or refuse it. Its fields, with the lists 1..50 unless stated:

| Field | Holds |
| --- | --- |
| `stronghold` | `{ seat, houseType, at: node, range }`: the keep, a finished building of `houseType` within `range` hexes (0..4096) of `at` |
| `tribe`, `jobMix` | the raiders' tribe slug, and `{ job, weight 1..100 }[]`, the trades they are drawn from |
| `attacks.launches` | `{ landPeople 0..500, ships 0..5, atSeconds, notice? }[]`, 1..200, ascending |
| `attacks.repeat` | `{ everySeconds 60..360000, waves: { landPeople, ships }[] }` |
| `attacks.endDeadPct`, `attacks.endAfterSeconds` | 1..100, the share of an attack's men whose death ends it; 1..360000 |
| `attacks.targets` | `{ seat, raider: seat, at: node, landings?: { spawn: node, at: node }[] 1..5 }[]`, 1..16: each target seat, the seat that raids it, where its men march and where each ship appears and lands |
| `attacks.notice` | notice, absent none |
| `guard` | `{ base 0..2000, perSeatStep 0..500, stepSeconds 1..360000, perSeatMax 0..500, refill: { everySeconds 10..360000, basePeople, stepPeople, stepSeconds, maxPeople } }`, `basePeople` at most `maxPeople` |
| `landings` | `{ vehicleType, peoplePerShip 0..500, notice?, revealNodes 0..50 (default 0) }`, absent none |
| `catapults` | `{ respawnSeconds 1..360000 }`, absent none |
| `builders` | `{ count 0..50 }`, absent none |
| `porters` | `{ count 0..50, vehicleType, at: node, rangeNodes 0..4096 }`, absent none: their flag, whose work area reaches `rangeNodes` nodes along the lattice's rows and columns |
| `towerGarrison` | `{ posts: { job, count 1..50 }[] }`, absent none |

A module node is `{ hx, hy }`, 0..4096 each, and must lie on the map ("Validation" stage 8). One
attack sends at most 1000 people on foot over all its targets; a target seat, and a raider, appears
once, and no raider is the stronghold or a target. A distance named `range` is hexes everywhere in
the script; one in nodes ends in `Nodes`. Lowering (`lowerModules`) writes the game's rows of this
build's revision under the game's names (`landMen`, `x`/`y`, `building`, `vehicle`, `radius`, `slots`,
a notice's `detail`); an original folder's `opennorthland.json` holds those names and the importer
renames them ([MAP-FOLDER.md](MAP-FOLDER.md#modules)).

## Meta document

Strict: an unknown field refuses the map.

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `header` | Header without `subMap` | required | `document: 'meta'`; `header.map` is the map's id |
| `identity.revision` | 1..2147483647 (`MAX_REVISION`) | required | 1 on creation or import, one more on every save that changes a document, held at the highest |
| `identity.created`, `identity.saved` | `{ release, at }` | none: exactly on a converted original | the release (`[0-9A-Za-z.+-]{1,32}`) and UTC instant (`YYYY-MM-DDTHH:MM:SSZ`) the map was made and last saved with |
| `title` | `MapText`, each 1..256 characters | required | the editor offers 40 |
| `description` | `MapText`, each 1..4096 characters | none | the editor offers 240 |
| `author` | `{ name }`, 1..64 characters | none | display name, never contact data |
| `language` | language code | required | the language every text must carry |
| `checkedAgainst` | `{ pack }`, 64 lowercase hex | none: exactly on a converted original | SHA-256 of the data pack the content names were checked against |
| `origin` | `{ kind: 'original' \| 'editor' \| 'generator', folder?, game?, copyOf? }` | required | where the map came from; `folder` (the source folder or archive path, 1..1024 characters) and `game` (`'asgard' \| 'northland' \| 'wonder'`, the original game it ships with) only on `original`, absent none |
| `origin.copyOf` | `{ map: map id, revision?: 1..2147483647 }` | none | the map a copy was made from, and its revision where known |
| `listing.types` | list of `'campaign' \| 'singlePlayer' \| 'demo' \| 'multiplayer' \| 'userSinglePlayer' \| 'userMultiplayer'` | required | the menu lists that show the map; empty lists it in none, as a converted original whose `[misc_maptype]` names no list |
| `listing.multiplayerOnly` | `true` | none | |
| `listing.music` | 0..38 (`DM_MUSIC_TYPE_*`) | standard: the game's choice | |
| `listing.campaignMission` | `{ campaign, mission }` | none | a converted campaign map's place in its campaign |
| `listing.mode` | `{ of?: map id, title: MapText, description?: MapText }` | none | this map as another map played by other rules; without `of` the map is the base of its modes, and the texts name its own rules |
| `listing.roomDefaults` | `{ oreYield?: 1..10 }` | standard: the room chooses | room settings the lobby starts at |
| `picture` | asset id | none | the menu picture |
| `subMaps` | `{ id, title: MapText, description?: MapText, music? }[]`, at most 256 | required | the sub-maps, in the order the lowered sub-map starts number them from 1; `music` as `listing.music` |
| `assets` | Asset[], at most 512 | required | every asset of the map ("Assets") |

- An editor or generator map has `identity.created`, `identity.saved` and `checkedAgainst`; a
  converted original has none, since a converter knows neither the release nor the instant the map
  was made and checks no names against a pack. The schema refuses a map that breaks this either way.
- The game shows `created`, `saved` and `origin` and never branches on them. `origin.copyOf` is
  lineage, never a reference that must resolve.
- `language` of a new map is the editor's interface language; a converted map takes the first source
  language with texts. The game plays a map of a language it does not know; the editor opens none,
  since it edits every text in that language. A `title`, `description`, sub-map or mode text missing
  in `language` warns.
- `listing.mode.of` that names no map only warns, and only the holder of the map library can tell.
- `listing.roomDefaults.oreYield` is a factor of the map-placed ore, 1 for its authored amount; the
  lobby starts the room at its offer nearest it, the smaller of two as near, and logs where none
  matches (`mapOreYield`, `packages/app/src/game/match/session-rules.ts`). A preset never refuses a
  map. The lobby's other settings have no map default.
- **Version envelope**: `header.format` and `identity.saved.release` are all a later format keeps of
  this document ("Migration"), so a game lists a map of a newer version as "made with release X"; a
  converted original has no `saved` and lists as made with a newer release.
- Not stored, because the game derives it: player count, seats and teams, map size, the languages a
  map has texts in, the minimap, the fingerprint, and whether a converted map may travel.

## Texts document

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `header` | Header | required | `document: 'texts'` |
| `texts` | record of text id to language record of strings, at most 65,536 | required | every text of the scope, keyed `t<n>` |

One record per text, so the editor lists missing translations from one place; the script, the meta
document and modules never copy a text. A record may hold no language: the importer writes one for a
text the script names and the string tables lack, and the game shows it as a missing string. On any
map such a record warns as untranslated and refuses nothing.

## Briefing document

| Field | Type | Absent | Meaning |
| --- | --- | --- | --- |
| `header` | Header | required | `document: 'briefing'` |
| `pages` | Page[] | required | the mission book's pages |

A page is `{ id: pg<n>, label, layout }` (made in the editor) or `{ id, label, converted }`
(converted from an original). `label` (1..256 characters, unique in the document) is the name the
author and the rules' `{page}` slot see; the player never sees it.

A **layout** is a list of blocks in book order, any number of each kind, their words in the texts
document:

| `kind` | Fields | Meaning |
| --- | --- | --- |
| `title`, `body` | `text`: text id, `align?`, `color?` | a heading, or prose |
| `signature` | `text` | the author's signature |
| `speech` | `speaker`: text id, `text` | a line the speaker says, under the speaker's name, or under none while that text holds no words |
| `picture` | `asset` | a picture |
| `voice` | `assets`: language record of asset ids, at least one | one recording per language |
| `blank` | `lines` 1..20 | empty lines |
| `view` | `shows`: view | what the book draws live |

`align` is `'justify'`, `'center'` or `'right'`, absent none: flush left; `color` is `'dark'`,
`'red'`, `'white'` or `'dimmed'`, absent none: the style's own colour. A view is
`{ kind: 'node', hx, hy }` (the map round the node), `{ kind: 'person', group }` (the map round the
people group's first person, following him) or `{ kind: 'portrait', group }` (him alone on a portrait
card). The book reads nothing from a layout's words: a `body` paragraph is prose whatever it starts
with.

A **converted** page is a language record of block lists, a language's own words and recordings in
its own list; a page with no language stands for one a converted script names and its folder lacks:

| `kind` | Fields | Meaning |
| --- | --- | --- |
| `paragraph` | `style: 'title' \| 'body'`, `words`: string of at most 16,384 characters, `align?`, `color?` | a paragraph of the language's words |
| `blank` | `lines` 1..32 (`MAX_CONVERTED_BLANK_LINES`; the shipped pages hold 29 at most) | empty lines |
| `picture` | `asset` | a picture |
| `voice` | `asset?` | the language's recording; absent where the map lacks it, which plays nothing but still stops a view move read before it on the same spread |
| `lookAt` | `hx`, `hy` | the game's view moves to the node |
| `lookAtGroup` | `group` | the view moves to the mean place of a `people`, `vehicles` or `buildings` group |
| `views` | `views`: (view or `{ kind: 'empty' }`)[], at least one, `align?` | a row of views side by side; `empty` leaves its place empty, where the original page holds a picture its mission window draws nothing for |

The book reads a converted paragraph's words: a line framed in tildes or starting `by ` or `made by `
is the author's signature, a line `Name: words` a speaker's line under the name, and it passes over a
paragraph with empty `words`, except that a page's first `title` is its title even then. The editor
keeps that form when it edits a converted page, and edits it in the language the author reads it in
and in each other language whose blocks are of the same kinds in the same order; a language laid out
otherwise keeps its blocks.

- A node of a view or a `lookAt` is a 32-bit integer pair and may lie off the map, as an original
  page's may; nothing refuses it.
  Deleting a group deletes the views of its person and the moves to it.
- An editor page's text holds at most 4096 paragraphs in each language ("Validation" stage 8).
- The importer labels a converted page with its first title line, or `Strona <n>`, made unique with
  ` (2)`, ` (3)`.

## Assets

An asset (`meta.assets[]`):

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | asset id | the first 16 hex digits of the SHA-256 of the stored bytes |
| `type` | `'image/png' \| 'image/webp' \| 'audio/ogg'` | `audio/ogg` holds Opus |
| `bytes` | integer 1 or more | the file's length, within its type's cap |
| `width`, `height` | px 1..1024 | required for a picture, absent for a recording |

- A picture is a PNG or a still WebP (RFC 9649, lossy or lossless) of at most 2 MiB and 1024 px a
  side. A place that takes a picture takes either type.
- A recording is Ogg Opus, mono (channel mapping family 0), 48 kHz, at most 1.5 MiB (about 393 s at
  32 kbit/s; the corpus's longest clip, 263 s, is 1,026 KiB). At 32 kbit/s every corpus map fits the
  caps, the largest at 18.98 MiB.
- A map holds at most 512 assets and 24 MiB of asset bytes. Equal bytes are one asset. The loader
  refuses a listed file that is missing or whose SHA-256 does not start with its id, and ignores
  unlisted files ("Validation" stage 9).
- `meta.picture`, a page's `picture` and `voice` blocks reference assets. An asset nothing references
  warns (`meta.unreferencedAsset`), and the editor drops it on save.
- A room sends a joining player the five documents of the main map and its assets in one gzip
  envelope within the 32 MiB relay limit ([NETWORK.md](../NETWORK.md#maps)), never sub-map
  documents: sub-maps are single-player only. When the whole does not fit, it sends the documents
  alone and the joiner plays without pictures and recordings. Assets travel as binary after the
  documents: the largest corpus map's documents with 24 MiB of assets measure 25.07 MiB, a
  1000 x 1000 map's about 29.9 MiB (computed). A delivered asset passes the checks an installed one
  passes before it is stored or shown.

### Recording conversion

The editor on upload and the importer convert every recording with one encoder and one setting, so
within one JavaScript engine family (V8: Node, Chromium, Electron) the same source gets the same
bytes and asset id whichever way it enters a map. Nothing depends on equal ids across engines.

- **Encoder.** libopus as WebAssembly from `@evan/opus` (MIT; libopus BSD 3-clause), one `simd.wasm`
  through `packages/formats/src/audio/opus.ts`; its resampler's `Math.sin` is why ids hold only within
  an engine family.
- **Setting.** Channels mixed to one, resampled to 48 kHz, 20 ms packets, complexity 10, VBR at
  32 kbit/s, muxed as Ogg Opus (`packages/formats/src/audio/ogg-opus.ts`). An uploaded Ogg Opus file is
  decoded and encoded again like any other input.
- **Inputs.** WAV in 8 or 16-bit PCM or IMA ADPCM through `decodeWav`
  (`packages/formats/src/audio/wav.ts`); any other file through the browser (`decodeAudioData`), which
  in Chromium reads float WAV, MP3, AAC in M4A, FLAC, Ogg Vorbis, Ogg Opus and WebM Opus. A source has
  one or two channels; its length is read before it decodes (a WAV's header, an Ogg Opus file's packets
  and head, any other container's declared length), and one longer than the cap holds, with more
  channels or faster than 48 kHz, is refused with its reason. At import such a clip is left out with a
  warning, and a converted map past the asset caps leaves recordings out, the largest first, until it
  fits; it is refused only when its pictures alone do not fit.
- An installed map's recordings are read before anything decodes them: one whose OpusHead is not mono
  of mapping family 0, or whose packets (RFC 6716 TOC bytes) last longer than the cap holds plus one
  packet, is refused.

### Picture conversion

- **Inputs.** A picture whose header names every size its decoder allocates for, read before
  `createImageBitmap` decodes it (`packages/formats/src/picture-header.ts`): PNG, JPEG, GIF (its first
  frame), BMP and WebP. AVIF, TIFF, HEIC and TGA are refused, each with its reason.
- **Downscale.** A picture whose longer side exceeds 1024 px is scaled to 1024 px, aspect kept. While
  the stored file exceeds 2 MiB the longer side steps down by a quarter and the picture is written
  again. The mission book draws a picture at most 318 x 230 CSS px.
- **Type.** At each size the picture is written as PNG and, where the browser's canvas writes WebP
  (Chromium and Electron do, Safari does not), as lossy WebP at quality 0.8 and as lossless WebP. The
  smaller lossless file is stored, unless the lossy one holds at most half of it, so the stored file
  is never larger than the PNG. A picture already in a map is never written again; the importer keeps
  converted pictures as the PNGs they are.

## Editor document

What the editor keeps of a map beside its documents: `<mapId>.editor.json`, no document of the map
format. The game never reads it: no fingerprint covers it, a room never sends it, and it never refuses
a map. A map without it is whole; the editor then makes one from the map's documents. A sub-map's name,
`<mapId>.sub-<id>.editor.json`, is reserved; this release writes none.

It travels with the map wherever the editor moves it: a store keeps it with the map's files, a zip
written from a card or from the open map holds it, and an import of a zip, a duplicate and a copy of
another map keep it, its `map` written as the new id. It stays out of every path the game takes: a
room's copy, the fingerprints and the map catalogue, which holds converted originals only.

| Field | Type | Meaning |
| --- | --- | --- |
| `editorFormat` | `1` | its own version (`EDITOR_FORMAT`, `packages/editor/src/model/editor-document.ts`) |
| `map` | map id | the map it belongs to |
| `kind` | `'skirmish' \| 'scenario'` | sets editor defaults only |
| `ending.choice` | `'eliminate' \| 'goods' \| 'inhabitants' \| 'soldiers' \| 'timeLimit' \| 'ownRules'` | „Jak kończy się gra” |
| `ending.folder` | folder id, absent none | the folder the ending's rules were written into; absent when the choice writes none or only victory rows |
| `intended` | `{ check, subMap?, target }[]`, at most 4,096 | warnings the author marked „Tak ma być” |

An `intended` mark names the editor check's id (1..64 characters), the sub-map it is on (absent for
the main map and for an asset), and its `target`: `{ kind: 'map' }`, `{ kind: 'seat', seat }`,
`{ kind: 'cell', cell }` (a terrain cell's index), `{ kind: 'id', id }` (a rule, folder, place, group,
unit, tribute, signal, text or page, 1..64 characters) or `{ kind: 'asset', asset }`.

- One of a newer `editorFormat`, past its 1 MiB cap or that does not read is dropped at open with a
  notice; the first save writes a new one. One that names another map is read as this map's.
- A map the editor did not make has none. The editor reads its kind off the script (a map with a
  `lobby` table is a skirmish) and its ending: a skirmish's first goods or people row of its victory
  table, else the last-one-standing rule where it applies, else its own rules; a scenario's own rules.
- What the game reads is elsewhere: a `lobby` table makes the map play by its victory table, and
  `listing.types` decides the menu lists. The editor writes both from the kind: a skirmish gets a
  lobby table, `ending: 'eliminate'` and `['userMultiplayer', 'userSinglePlayer']`, a scenario
  `ending: 'ownRules'` and `['userSinglePlayer']`. The choice's parameters are read back from the
  rules and rows it wrote.
- The editor drops a mark whose warning no longer fires when it saves, and lists a mark about something
  the map no longer has as a warning. A save that changes only this document leaves the map's revision
  as it is.

## World build

The loader validates the documents, then lowers the main map or one sub-map to the in-memory shapes
the game reads: the terrain to `TerrainMapFile` (`lowerTerrain`), the script to the decoded program and
the authored units (`lowerScript`: `LoweredMapScript`, `TerrainEntities`), and each page to the
mission book's blocks (`lowerBriefingPage`). `mapScriptWorld` and `resolveMissionScript`
(`packages/app/src/game/world/mission-script.ts`) and `buildMapWorld`
(`packages/app/src/entries/map/world.ts`) take it from there.

1. **Rules**: the folders flatten; a rule's index is its position. A skipped rule becomes an empty
   rule. Each line becomes the goal or result the game runs, each field written under the parameter it
   stands for (`lowerGoal`, `lowerResult`). `repeat` appends `ActivateMission` of the rule's own index.
   `objective` becomes the string id `n`, absent -1; an absent `active` or `visible` is false.
2. **Sub-maps**: `travelToMap` naming a sub-map lowers to the pair (`SUB_MAP_CAMPAIGN_ID` =
   2147483647, the sub-map's 1-based position in `meta.subMaps`), which the app resolves inside the
   current map before it searches other maps. The `{ campaign, mission }` form lowers to its pair.
3. **Units** split by kind in stored order; unit references become anchor nodes, `home` and `work`
   attachment rows (role 1 home, 2 work); groups become mission object ids, and group names, palettes
   and trades rows of the script.
4. **Seats and tables**: slugs become type ids, a color its id 0..23 (0..9 the original's codes),
   `name` and `shortName` texts, relation flags the game's rows (`firstMeetingSilent` the
   `noseenfirstmessage` line), `wonByRule` and `lostByRule` the game's `wonByMission` and
   `lostByMission`, a computer seat's kinds the game's, its seconds ticks and its signals their slots.
   Every absent flag is written false, every absent list empty and every value default written out
   ("Defaults"), so the game never decides what an absent field means.
5. **Terrain**: decode the lanes, compute continents, brightness and roughness, apply the exceptions,
   place each fish swarm, and lay the `roads` nodes a walker can stand on into the road network before
   the first tick.
6. **Texts, pages, modules**: `t<n>` becomes string id `n`, `pg<n>` cutscene `n`; each module becomes
   the game's module row of this build's revision. A page is lowered for the reader's language: an
   editor page from its texts, each paragraph with the role its block states; a converted page in the
   first language along the reader's text order that holds blocks. Voice blocks share one table of
   recordings by language and clip, numbered from 1 in document order (`briefingVoices`). A voice
  becomes the callback `[2000, clip, 0]`, a `lookAt` `[1000, hx, hy]`, a `lookAtGroup`
  `[1001 | 1002 | 1003, n, 0]` for a people, vehicles or buildings group of number `n`, and a view a
  user icon: `[1, hx, hy, 0]` for a node, `[2, n, 0, 0]` round a person, `[0, n, 0, 0]` for a portrait,
  `[36, 25, 0, 0]` for `empty`.

Lowering refuses with a reason and the value's path (`ScriptNotLowered`): an empty field, an id that
names nothing, an id used twice, a name the content has no record for. The game then does not start
the map and tells the player its script could not be read.

## Validation

The loader checks in this order and stops at the first stage that refuses
(`packages/data/src/map-format/validate/`):

1. **Size**: every asset file within its type's cap; the documents of the map and its sub-maps
   together at most 64 MiB (`MAX_MAP_DOCUMENT_BYTES`), which also bounds each document.
2. **Version**: a map whose meta document names a newer `format` is refused as "made with release X"
   (`version.newer`) before stage 1, by its version envelope alone; so is a map with any document of a
   newer format once the documents are parsed. Documents of different formats refuse the map
   (`version.mixed`). A map in an older format is lifted by the migration chain; one no chain lifts,
   or whose step fails, is refused (`version.unliftable`). A `format` below 1 is a damaged file
   (`parse.unreadableHeader`), not an older map.
3. **Parse and header**: every document present and valid JSON; `document` matches the file; the same
   `map` everywhere; `subMap` exactly on a listed sub-map's files; more than 256 sub-maps refused once,
   before any is read. A room's copy holds the main map alone.
4. **Shape**: strict schemas, types, bounds, enum values, list lengths; lane tags, base64, lengths and
   value bounds; fish inside the lattice; id prefixes; no repeated dictionary name. A map whose
   `origin.kind` is `original` holds no action of our own such as `equipPeople`
   (`shape.editorOnly`); a map of any other origin holds no `modules.siege` (`shape.originalOnly`).
5. **Identity**: ids unique in each scope, page labels unique, asset ids unique, group numbers unique
   per kind, signal and tribute slots unique, seats unique, a computer seat's condition slots unique
   (a `signalRaised` condition holding its signal's slot), a pair's relation and relation flag once.
6. **References**: every reference resolves in its scope and to the right kind; no field of a rule line
   or a computer seat is `null`. No sub-map's `travelToMap` starts its own sub-map
   (`references.subMapStartsItself`) or reaches it again through others (`references.subMapCycle`).
7. **Content names** against the running data pack, for every map whose `origin.kind` is not
   `original`: every name a document holds, and of the terrain dictionaries the ground patterns and
   object types a lane uses; the list of missing names comes with `meta.checkedAgainst.pack`. A
   person's `equipment` against its rule (`contentNames.unfitEquipment`), a baby's or a child's own
   `hitpoints` or `scalePct` (`contentNames.unfitBody`), and an `equipPeople` good no slot takes
   (`contentNames.notEquipment`). A converted original, converted again at each content build, which
   leaves out a line naming content the pack lacks, has only its persons' `equipment`, `hitpoints` and
   `scalePct` checked, the fields its `opennorthland.json` people write. A missing name is refused
   once, at the first place that holds it.
8. **Fit**: units and module nodes inside the lattice, every seat a module names among `seats`
   (`module-fit.ts`), an editor page's text at most 4096 paragraphs in each language.
9. **Assets**, when the map is installed or a room delivers it (hashing 24 MiB takes over 100 ms, so a
   load skips it): every listed file present, its length equal to `bytes`, its hash and type matching:
   the file is stored under the type's suffix and opens as that type (the PNG signature, a `RIFF` form
   of type `WEBP`, the Ogg capture pattern). A PNG's IHDR gives the listed `width` and `height`. A WebP
   gives them only when its whole container reads (RFC 9649): its RIFF size is the file's, no chunk
   runs past it, and it is one `VP8 ` or `VP8L` bitstream alone, or a `VP8X` header without animation
   and with one bitstream whose sides are the canvas's; any other is refused (`assets.wrongSize`).
10. **Playable**, for every map whose `origin.kind` is not `original`: the main map lists at least one
    seat a person may take ("Seats and the lobby"), and every such seat owns at least one unit.

A refused map does not play: the game lists it greyed out with the first reason and the editor opens it
as a draft. These refusals are exactly the editor's „Blokuje grę” rows and exactly what stops
„Zagraj”. Each has a stable reason id `<stage>.<camelCase>` with its parameters, document and path;
the ids and their parameters are the tables of `validate/findings.ts`, which the game and the editor
translate. Once the documents pass stage 4 the result carries them parsed, also for a map a later
stage refuses; the editor also asks for every stage from 5 on (`mapStageRefusals`). A result lists at
most 1,000 refusals of a stage and 1,000 warnings and counts the rest. The validator never throws.

Warnings never stop a load; the game logs them and the editor shows them. The validator's own,
`<document>.<camelCase>`: `script.unlistedSeat`, `script.wildSeatUnread`, `script.placeOffMap`,
`script.repeatWithoutTime`, `script.animalsReadBuildings` (a `buildings` group a slot reads as
animals), `script.victoryWithoutLobby`, `texts.missingMainLanguage`, `meta.missingMainLanguage`,
`meta.unreferencedAsset`, `terrain.unknownMaterial`, `terrain.unknownPattern`,
`terrain.unknownTransition`, `terrain.unknownObjectType`. The editor's check list adds its own
(`packages/editor/src/check/ids.ts`), among them an owner or a level an object's kind does not take
and a dangling `listing.mode.of`. Warnings and editor check ids are not part of the frozen contract.

## Fingerprints and saves

- The **rules fingerprint** (`mapRulesFingerprint`, `packages/data/src/map-format/fingerprint.ts`) is
  the SHA-256 of the main map's terrain and script and, when the map lists sub-maps, each sub-map's
  under its id in `meta.subMaps` order, since that order numbers the lowered sub-map starts. Headers
  are left out (a copy under a new id matches its original), lanes hash as `encodeTerrain` writes
  them, and every `label`, `materials` and `picks` is left out. Texts, briefing, meta and assets stay
  out, so two players with the same rules and different translations play together; assets are checked
  by their own hashes.
- The order of a terrain dictionary and every name in it are hashed, a name no lane indexes included;
  so a writer keeps a dictionary as it read it, and a save without a terrain edit keeps the
  fingerprint.
- The **room fingerprint** (`roomRulesFingerprint`) hashes the main map as above and the list of its
  sub-map ids, read from the meta document the room sends; a sub-map's documents never enter it. For a
  map without sub-maps the two are equal. The room handshake (`verifyMapDocuments`), a room copy's
  check (`decodeMapTransfer`) and the room map cache use it; listings, installed records and the
  catalogue use the rules fingerprint.
- A save records `mapId`, `subMapId` (null on the main map) and `mapRulesFingerprint` beside the
  sim's `mapFingerprint`: the rules fingerprint of the files the world was built from, and in a room's
  match the room fingerprint. It covers the heights and roughness `mapFingerprint` misses.
  Restore refuses a map whose fingerprint differs and says the map changed since the save. A room
  refuses a map whose main script starts a sub-mission (`assertMultiplayerMap`). A label or material
  edit keeps saves valid; any edit the game reads, shading included, does not.
- Saves are not migrated: a save of another release is refused with a message that says so.

## Import of original maps

The converters (`packages/map-import` for local and catalogue imports, the asset pipeline for shipped
maps) lift an original folder into this format directly, never through the migration chain, and
shipped and catalogue originals are converted again at each content build. Each converter reads the
content through one narrow view (`map-conversion-view/<irVersion>.json` beside the IR, or the IR
itself in the pipeline), so a map has one form everywhere. [MAP-FOLDER.md](MAP-FOLDER.md) says what
the import makes of each file and every reason a line is resolved, lost or left out; this section
holds what matters for fidelity.

| Original | Format |
| --- | --- |
| map id from the folder | `header.map`, the same slug; `origin.kind: 'original'`, `origin.folder` |
| `typeIds`, `shore`; continents, a fish swarm's continent | dropped; continents computed at load |
| `brightness`, `roughness` | the rule's values plus exceptions where the stored lane differs |
| `emmi` | `roads`: the nodes where it is not 0 (original maps hold only the two texture variants 4 and 8, which are not kept) |
| `ground.patterns`; `transitions.types`, `a1`, `b1`, `a2`, `b2` | `ground.names`; `transitions.names` and the two `layers`, `a1`/`b1` the first |
| transition value `v`, 255 none | `v + 1`; 255 becomes 0 |
| objects | `objects`, owners only where non-null; the `objects` edits of `opennorthland.json` applied first |
| none | `materials` inferred per vertex |
| placements | `units` in kind order; `marry`, `childOfWoman` and vehicle seats from nodes to unit ids; `attachtohouse` by its role, 1 to `home` and 2 to `work`; the fight tracks 71..75 of `setexpierence` summed into one `fight` row (held to 2147483647), track 76 a `catapult` row; `equipment`, `hitpoints` and `scalePct` only on the `people` of `opennorthland.json` |
| mission object ids, names, palettes, trades | groups per kind keeping their numbers |
| roster, `nametribe`, `nametribeshort`, `playerneverdies` | `seats` |
| relation rows, `noseenfirstmessage` | `relationFlags`, each pair once with `a < b` |
| `[allowedthings]` `forbid*`; `[misc_multiplayer_goals]` | `start.bans`; `victory`, `goalwonbymission` as `wonByRule`, `goallostbymission` as `lostByRule` |
| `[AIData]` | `computer`, ticks to seconds (a time between two whole seconds as the nearer one: 3 of the corpus's 129 times, one map), 100000 and 100001 to `'always'` and `'never'`, player 20 to `'any'`, priority 0 to `inactive` with `weight` 1, a soldiers' cap of 0 to no `max` |
| `[MissionData]` | one folder `f1` of rules `r<index>`; `debuginfo` to `label` (cut to 256 characters); `description` to `objective`, -1 to none, a missing line to `t0`; a self switch-on as last action to `repeat` |
| `goal` / `result` lines | typed lines; points and ranges become places, one point per `(hx, hy)`, one area or square per `(hx, hy, range)` |
| `SetExternalFlag` flags and `OnExternal` slots; tribute slots | signals; tributes; one per slot used |
| string tables | `texts`, an empty record for each text id the script names and no table has |
| `.hlt` pages | `converted` pages; pictures and `sfx/<lang>/NNNN.wav` clips become assets; a group a callback or icon names joins the script's groups; an empty page for each page a `PlayCutscene` names and the folder lacks |
| `[misc_mapname]`, `[misc_music]`, `[misc_maptype]`, `opennorthland.json` `mode`, `roomDefaults`, `game`, `author` | `title`, `listing`, `origin.game`, `author.name` |

- **Names**: the importer writes slugs through the joins the world build uses (`contentJoins`,
  `packages/data/src/content-joins.ts`), numeric names included (867 corpus lines such as
  `EnableHouse 0 "viking" 41`). It passes the joins `LEGACY_SPELLINGS`
  (`packages/map-import/src/legacy-spellings.ts`: the original's spellings of records the pack renamed,
  such as the good `sword_shord`) and writes every name as the pack spells it now; a map of the format
  that names an old spelling is refused like any name the pack lacks. `LEGACY_HOUSE_NAMES`,
  `LEGACY_JOBS` and `LEGACY_UNITS` (the Byzantine wooden spearman placed and spawned as the dragon)
  apply once, at import.
- **Objective**: a rule without a `description` line imports as `objective: 't0'`. Original behavior,
  unconfirmed against the running original: a rule's fields start at zero, so such a rule shows the
  map's string 0. 152 corpus rules on 60 maps have no line; 58 of them are listed in the mission window
  at some point, where string 0 is the map's main goal.
- **A rule that never holds**: a rule whose `successfullif` is none of 0..3 holds in the game for no
  count of conditions, yet its conditions are judged, it lists its objective and a probe of it answers
  false. It imports as `require: 'never'`. None in the corpus.
- **Not read**: nothing reads `[misc_startpositions]`; a seat's start is the derived one ("Places,
  groups, units"). A `#NAME` macro inside a `goal` or `result` line is read as its `#define` value
  (original behavior), so the 28 `SetDiplomacy` lines of one map that write
  `#DIPLOMACY_STATE_FRIEND` or `#DIPLOMACY_STATE_ENEMY` are ordinary typed lines. A section header's
  name runs from `[` to the first `]` (one shipped map numbers its headers `[MissionData] 4` to
  `[MissionData] 7`).
- **Changes of form without a change in play** ([MAP-FOLDER.md](MAP-FOLDER.md#the-script) lists
  them): 308 lines with a token count other than their opcode's, 403 `ExploreArea` lines with a zero
  (`'wholeMap'`), 12 repeated computer condition lines on 2 maps (the game keeps the first), 5
  repeated `diplomacy` rows and 54 relation rows repeated or written in the other order, 58 repeated
  first-sighting pairs, 4 name lines of seats the roster lacks, 31 empty `debuginfo`. `mapguid` is not
  kept: two pairs of corpus maps share one.
- **Groups**: an original `objectId` number holding houses becomes a `buildings` group, one holding
  animals an `animals` group; a number only rules name takes the kind of the slots that name it
  (`animals` for 11 corpus numbers, otherwise `buildings`, 26). One corpus number holds a placed house
  and five cattle a rule spawns: it is a `buildings` group, and the slot reading it as animals warns
  (`script.animalsReadBuildings`).
- **References the source lacks**: a converted script names 63 texts and pages its folder does not
  ship, on 26 maps (10 `PlayCutscene` pages, 12 objectives, 22 `setname` names, 19 seat names); the
  importer writes an empty record for each, so every reference resolves and the lowered program keeps
  its numbers.
- **Resolved lines**: the corpus has 69 lines no typed line holds: 51 actions left out (21 of unknown
  names such as `MissionMissionFailed`, 29 for players 16, 17, 100 and above, 1 adding 0 of a good
  `none`), 13 conditions of unknown names stored as `always`, and 5 `Population` conditions of players
  1001 and 2147483647 stored as `never`. No shipped map loses a row the game reads; the corpus test in
  `packages/app/test/real-content/maps/script-document.test.ts` holds the counts.
- **Changes in play**: the continent labelling (408 fish swarms on 18 maps become fishable); the painted
  roads of 45 maps become roads of the match; recordings become Opus at 32 kbit/s; joined sub-maps
  leave the menu and the campaigns index.
- **Refusals the original does not make**: a script is refused at import only where the format has no
  place for something the game reads: more than 65,536 rules, units, places, groups or bans; more than
  4,096 lines in a rule, tasks of a computer seat, palettes or trades of a group, starting papers,
  weather rectangles, or stock or experience entries of a unit; a placed unit with a number outside its
  field (group number, behavior mask, stock or experience amount, building level); experience on a
  track with no record that is none of the original's fight, catapult and training tracks; a landscape
  object at level 0; an animal placed with the number of a `buildings` group; a placement whose name
  joins a record no slug leads back to. None in the corpus.
- **Held to the format's bounds**, each with a warning: a string or a page paragraph past 16,384
  characters is cut, a run of empty page lines past 32 is held to 32, a page's view or view move of a
  node past a 32-bit integer is left out, a source folder path past 1,024 characters is not named, a
  `map.dat` name dictionary entry without a name is named `unnamed` (numbered on where taken), which no
  pack record has, and a fish swarm off the lattice is left out.
  A `goalwonwhengoods` row naming no goods, which every seat meets at once, is lost
  (`goalOfNoGoods`). None in the corpus: the largest are a paragraph of 3,387 characters, a whole
  page of 8,613, a string of 767 and 29 empty lines.
- **Sub-maps**: a map's `StartSubMission` pairs resolve within its source (the data pack, a catalogue
  archive, a local folder or archive) among the maps the game resolves them among. A target joins as
  sub-map `s<k>`, `k` counting targets in the order the script first starts them (`joinSubMaps`,
  `packages/map-import/src/sub-maps.ts`), when the pair names exactly it, no other map's pair names it,
  it is not the map itself, it starts no sub-mission of its own, only its pair reaches it (its listing
  types are `campaign` alone), it belongs to the map's own group (a base map to a base map, a campaign
  map to its campaign) and is no stage of the campaign screen, and the joined assets still fit a map's
  caps. Its title, description and music move to `meta.subMaps`, its pages' assets join `meta.assets`,
  and its menu picture is not kept. Otherwise the line keeps the `{ campaign, mission }` form. In the
  corpus all 72 targets join.
- **Proof**: a converted map lowers to the same world inputs as its original decoded directly,
  compared on the 179 content maps: every lobby row, rule header and decoded line, the
  computer rows, the modules, the placements by kind, the scene lanes, the map fingerprint and the
  built world's state, with rows the format stores as sets read in the format's order. Trades lower
  group by group, so their order changes on 20 maps; a house reads only its own agreements, in their
  order, and no corpus map has more than the sim's 60.

## Migration

What an author may rely on from release 0.9.0 on:

- A map saved by a release opens, plays and is edited in every later release. A release that changed
  the format lifts it, one step per released version, where the map is read: the store that holds it
  serves its documents lifted, so the game, a room, the editor and an export all take it in the current
  format, and a file read in from outside is lifted by the validator.
- The stored files stay as they are until the author's next save, which writes every document in the
  current format. The store keeps the documents as they stood before, once per older format, as a zip
  beside the map's files (`.format-<n>-copy.zip`): no file of the format, in no list and in no export,
  removed with the map. A map saved by a newer release never opens in an older one: it is listed as
  "made with release X" and cannot be played, sent or edited there; that build changes nothing of it
  and exports its files as they are.
- **The version envelope** is all every format keeps, and all a reader takes of a map before it knows
  its format: the meta file `<mapId>.meta.json` exists, is JSON, and holds `header.format`, an integer,
  and optionally `identity.saved.release`, a release's name (`^[0-9A-Za-z.+-]{1,32}$`; anything else
  reads as none). Everything else may change with a version.
- **The file name syntax** is kept by every format too, so a store of any release holds, lists and
  writes out every file of a map of any other. After the map id a file is named `.json` or
  `.<name>.json` for a document, the same after `.sub-<id>` for a sub-map's,
  `.asset-<16 hex digits>.<extension>` for an asset and `.format-<n>-copy.zip` for a kept copy; a name
  is a lower-case letter and up to 31 more lower-case letters, digits or hyphens, a sub-map id up to 32
  of those, an extension up to 8 lower-case letters or digits. A store keeps at most 8,192 files of one
  map (`MAX_STORED_MAP_FILES`).
- No version change deletes an author's map: a map a build cannot read, or a step fails on
  (`version.unliftable`), stays stored and listed, and its files can be saved to a file.
- What a store keeps beside an editor map's files (its rules fingerprint, its row in the lists, what
  the game makes of it) is a cache, made again from the lifted documents by a build with other code,
  content or format, so a fingerprint a game records always names the rules as the running release
  reads them.
- Migration keys on `format`, never on the game release. A renamed content name takes no step ("Content
  names"). Converted originals are converted again, not migrated. How a step is written:
  `packages/data/AGENTS.md` "Map format migration".

## Changing the format

What a release froze lives in code. `RELEASED_MAP_FORMATS` (`packages/data/src/map-format/version.ts`)
names every format a published release wrote, each with the SHA-256 of its corpus's `SHA256SUMS`;
`RELEASED_MAP_FORMAT` is the highest of them. `packages/data/test/fixtures/map-format/v<N>/` holds each
format's contract and corpus:

- `schema/`: the JSON Schema of every document and of the version envelope as a reader accepts them,
  shared parts under their name in `$defs`. A check a JSON Schema cannot state is listed by its message
  under `x-checks`, and the corpus test parses samples at its boundary that the reader must accept and
  refuse (`test/support/map-format/check-samples.ts`).
- `contract.json`, written with sorted keys: file names, limits, refusal reasons, validation stages,
  defaults, rule line kinds with their fields in written order, mask names, content name spaces and
  the language order. Of the editor's document it holds only its name, its cap, and that a map may
  leave it out and a reader drop it.
- the corpus: small invented maps that together hold every kind, every enum value, every optional field
  present and absent, every unfilled field, every mask name form and a language this release does not
  know. Their rule lines are written by hand in `test/fixtures/map-format/corpus-lines.json`.
- `lowered.json`: whether each corpus map plays, else its refusals; each scope's script, terrain and
  pages lowered against an invented content table, and the type id the content joins give each placed
  unit and landscape object. What the simulation does with the lowered lines is guarded by its own
  tests and "Rule semantics".
- `SHA256SUMS`: every file above.

`npx tsx packages/data/test/support/map-format/write.ts` writes the current, unreleased format's
directory, prints the digest a release pins, and never writes a released one.
`packages/data/test/map-format/fixture.test.ts` fails, saying what to do, when a released directory's
digest moves, a released corpus map stops reading, is accepted or refused otherwise or lowers
otherwise, or the current contract and corpus differ from the code. zod writes the JSON Schema and is
pinned to one version: an upgrade that moves the output changes the published schema like any other
change.

How to make a change once the current format is released (`MAP_FORMAT_VERSION` equals
`RELEASED_MAP_FORMAT`); before that the current format changes in place and `write.ts` is run again:

| Change | What it takes |
| --- | --- |
| Add a kind, an enum value, a block kind or a module part | Raise `MAP_FORMAT_VERSION`; the step is the identity with the new header. The coverage test asks for the new part in a corpus map or `corpus-lines.json`. |
| Add an optional field | As a kind; absent means the old behavior, and the default goes into `defaults.ts`. A rule line field added to a released kind goes into `ADDED_FIELDS` (`lines.ts`) with its default. |
| Rename a field, a kind or a value | Raise the version; the step renames in every document that holds it, total over any JSON (`packages/data/AGENTS.md` "Map format migration"). |
| Remove a field, a kind or a value, lower a limit or tighten a check | Raise the version; the step rewrites every older document into the new accept set, or the change is not made. |
| Raise a limit, loosen a check or accept more | Raise the version, so an older release reads a newer map as newer, not as damaged. |
| Change what a stored field means | Raise the version; the step writes the old meaning out. The corpus test fails with "behavior of existing maps changed". |
| Change how the game plays a field, keeping its meaning | No version. A released corpus keeps its `lowered.json`: the change is acknowledged in `PLAY_CHANGES` of `fixture.test.ts` by its name and the digest the failure prints, and named in the commit. |
| Change the editor document | No map format change. Once `RELEASED_EDITOR_FORMATS` (`packages/editor/src/model/editor-document.ts`) names the current `EDITOR_FORMAT`, raise it, since an editor drops a document of another version; `packages/editor/test/fixtures/editor-document/v<N>/` holds its schema and documents, written by `npx tsx --conditions=source packages/editor/test/support/write-editor-document.ts` and compared by `packages/editor/test/model/editor-document.test.ts`. |
| Rename a content name | No version: an alias ("Content names"). |
| Add a warning | No version. |

A release that ships a format change:

1. The contract test failed at the first change after the last release, and `MAP_FORMAT_VERSION` was
   raised then (the freeze test allows one format above the released one).
2. `src/map-format/migrate/v<N>.ts` lifts format `N - 1` and is listed in `FORMAT_STEPS`
   (`migrate/steps.ts`); the freeze test fails without it, and the corpus test lifts every older
   corpus, which must read, be accepted or refused as before and lower to its own `lowered.json`.
3. `write.ts` wrote `v<N>/`; every older directory is unchanged, as its pinned digest proves.
4. Every new refusal reason has its text in the refused-map catalogs (the type check).
5. This file states the new version's change.
6. The release commit adds `N: '<digest>'` to `RELEASED_MAP_FORMATS` with the digest `write.ts`
   printed, and the same for `RELEASED_EDITOR_FORMATS` when the editor document changed; from then each
   writer refuses its frozen directory. For 0.9.0 that edit is the whole freeze:
   `RELEASED_MAP_FORMATS = { 1: '<digest>' }` and `RELEASED_EDITOR_FORMATS = { 1: '<digest>' }`.
