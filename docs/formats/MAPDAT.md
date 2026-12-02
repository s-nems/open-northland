# `map.dat` container

`map.dat` stores the binary landscape grids and placed landscape objects for a map. Its sibling
`map.cif` carries logic headers and authored entity commands.

The facts below come from byte-level comparisons across owned maps, rendered probes, and synthetic
decoder tests. Facts credited to the CulturesNation
[`Cultures2-dat-format`](https://github.com/Mikulus6/Cultures2-dat-format) documentation are marked
as such; everything marked "verified" was re-checked against the owned corpus (130 map files, 5184
chunks). [`DATA-FORMAT.md`](../DATA-FORMAT.md#input-formats) defines that corpus.

## Chunk stream

The file is a sequence of `hoix` chunks. Each chunk has a 32-byte little-endian header followed by
its payload:

```text
+0x00 u32 marker       # 0x78696F68, bytes "hoix"
+0x04 u32 id           # four-character subtag
+0x08 u32 version      # constant per tag: 0 group/terminator, 1 default, 2 `lafm`, 4 `lasw` (verified)
+0x0C u32 length
+0x10 u32 depth        # 0 on every chunk of the owned corpus (verified)
+0x14 u32 checksum     # of the payload, algorithm below
+0x18 u32 reserved
+0x1C u32 reserved
```

Zero-length group chunks delimit nested sections. `lsiz` is an unpacked pair of `u32` values for
width and height. Grid lanes are packed byte or word planes. Their RLE control byte uses the high bit
for a repeated run and a clear high bit for a literal run. Decoding stops at the declared output
length.

## Payload checksum

The `+0x14` field is a rolling checksum of the payload. Zero-length chunks store 0, not the
pseudocode's empty-input value. The constants follow the CulturesNation documentation; the algorithm
is verified against every chunk of the owned corpus:

```text
sum = 0; a = 1695929585; b = 1876105387; c = 1677611962    # all u32 arithmetic
for each payload byte v at index i:
    sum = (sum << 8) | v
    if i % 4 == 3: a = a ^ b ^ sum; b = (b ^ sum) + c
checksum = sum ^ a
```

The decoder does not validate it. Whether the original engine validates it on load is unverified;
every owned chunk carries a matching value, so a writer targeting the original engine should fill it
in.

## Grid resolutions

- Cell lanes contain `width * height` values.
- Half-cell lanes contain `(2 * width) * (2 * height)` values.
- A/B ground lanes describe the two triangles rendered inside each cell.

The simulation uses the half-cell lattice directly. Cell `(column, row)` maps to node
`(2 * column + (row & 1), 2 * row)`.

## Lanes emitted by the pipeline

| Tag | Stored resolution | Current use |
| --- | --- | --- |
| `lmhe` | cell | elevation |
| `embr` | cell | terrain brightness |
| `lmlt` | half-cell | collapsed to cell landscape logic ids |
| `lmlv` | half-cell | landscape valency: each placement's growth level; a chest placement's entry is its chest-contents type instead, and a goods placement's (an object of a good's `landscapetype`) is its unit count, 1 to 5 across the owned corpus |
| `lmlp` | half-cell | authored landscape-object owner: a player slot at an `emla` anchor (0..12 observed), 255 for neutral |
| `empa`, `empb` | cell triangles | final ground-pattern ids |
| `emla` | half-cell | placed landscape-object ids |
| `emt1` to `emt4` | cell | transition overlays: the record and the covered corners of each triangle's two layers (below) |
| `lmms` | half-cell | max moveable-unit size per the CulturesNation docs: distance from blocked nodes capped at 7 (range verified); collapsed to the cell `shore` lane |
| `lmpr` | half-cell | walking roughness 0..5 per node: a human's step off a node costs `2·lmpr + 2` ticks shod and `2·lmpr + 4` barefoot (rested; two more once due for sleep, one more hauling), and the same value wears its shoes or, barefoot, its food bar. Every owned map carries it and every `lmro` road node holds 1 |
| `lafm` | fixed records | authored fish swarms: each populated record's position and count become a persistent sim stock (below) |
| `emvc` | cell | the author's `vertexcolors` palette index per cell, 0 neutral; emitted as `tints` only when a cell is tinted |
| `emmi` | half-cell | the painted road: 0 none, 4 or 8 the road's two texture variants, the only values the data pack's maps hold; the terrain lift keeps the nodes that are not 0 as the road and warns on any other value |

### Verified `lafm` fish table

Version 2 is a fixed 6004-byte payload: 500 little-endian 12-byte records followed by a `u32`
slot count, the number of leading records the table uses. Each record is `{ u16 hx, u16 hy,
u32 count, u32 continent }`; a zero count is an unused slot. Across the 130 owned `map.dat` files,
all carry the version-2 table and the slot count runs from 0 to 500, 500 on two of them. 84 hold
populated records before their slot count, the largest count 30. On 34 a record past the slot count
still holds fish (4,711 in all). The pipeline reads the records before the slot count, imports the
populated ones in slot order, validates their half-cell coordinates against the map's dimensions,
starts a swarm authored above 30 fish (a user map can hold one) at 30 with a warning,
and drops the stored continent: on 18 of the pack's maps some records name another water than the one
under them, so a swarm takes its water from the continent the loader computes at its node
([MAP-FORMAT.md](MAP-FORMAT.md) "Stored and computed lanes").

The loader also exposes per-lane dimensions and dictionaries needed to resolve numeric ids.

### `emt1` to `emt4` transition overlays

Four `u8` cell lanes give each of a cell's two triangles up to two overlays: `emt1` and `emt2` the
upper layer of triangle A and triangle B, `emt3` and `emt4` the layer beneath. 255 draws nothing.
Any other value `v` names record `⌊v / 6⌋` of the map's `eatd` transition dictionary, and `v % 6`
names the corners of the triangle the overlay covers. A cell's vertex is its node; triangle A has
the corners own, SE and SW, triangle B own, E and SE:

| `v % 6` | Triangle A covers | Triangle B covers |
| --- | --- | --- |
| 0 | own, SW | own, E |
| 1 | own, SE | own, SE |
| 2 | SE, SW | E, SE |
| 3 | SE | SE |
| 4 | SW | E |
| 5 | own | own |

No value covers all three corners. Observed on the 2.87 million overlays the 179 converted maps of
the data pack store, not checked against the running original: a covered corner touches a triangle
of the overlay's ground kind in at least 99.9% of them, an uncovered corner in at most 1.2%.

### Verified `lmlp` ownership lane

`lmlp` is an `X8el` row-major `2W × 2H` lane parallel to `emla`. At every placed landscape object's
`emla` anchor, a byte other than 255 is an authored player slot and 255 is neutral. The pipeline emits one
`objects.owners` entry per placement triple, mapping 255 to `null`; it omits the array only when the
source map lacks the chunk.

The result is byte-level verified across all 124 decodable mod maps: every `lmlp` length matches its
`emla` length, all 19,937 non-neutral values occur at wall or gate anchors, and all other placed
objects are neutral. The mod maps contain player slots 0, 1, 2, 3, 4, 5, 6, 8 and 12; the owned
install's maps also contain slot 11. Spot checks
also join to the readable decoded roster: `tutorial_002` walls use slot 1, `SPECJALNA- FORTECA` walls
use slot 6, and `WIELKA BITWA Z SARACENAMI` includes slot 12 walls.

The byte carries no separate palette value. For example, `SPECJALNA- FORTECA` writes owner 6 in
`lmlp`, while its player-6 roster record selects colour 9. A consumer derives fortification colour
from the owner slot's roster entry.

### Verified `emvc` vertex colour lane

`emvc` is an optional `X8el` per-cell lane (exactly `width * height` bytes, chunk version 1, the
same packed header as `embr`) holding the index each cell takes in the `vertexcolors` palette that a
script's `SetVertexColor` also addresses; 0 is the neutral entry. Verified across the 124 mod maps:
120 carry the chunk (`SPECJALNA- MOSTY NA RZECE`, `WALKA- NIEKONCZACE`, `tutorial_005` and
`tutorial_006` lack it), and every carried lane matches its `lsiz` cell count. Most lanes are all
zero; 39 tint at least one cell, from a 0.5% decor patch (`oasis_o_plenty`) to 98% of
`Czarnoksieznik_z_Szeolu`. The pipeline emits a nonzero lane as `tints`; the sim starts each node's
tint from its cell's entry, so a script write replaces the author's colour and a save restores it.

## Lanes not imported

The remaining chunks are dropped on import. Meanings below follow the CulturesNation documentation,
which reports replaying each derivable section byte-identically against original maps; of these the
`lmwb`/`lmbb` and `lmtw` derivations are independently verified here (see below). "Derivable" sections
can be recomputed from the imported lanes plus landscape data; "authored" ones carry map content we
currently lose.

Treat these meanings as probe targets, not implementation evidence, until they are re-checked.

| Tag | Kind | Meaning |
| --- | --- | --- |
| `lmpa`, `lmpb` | derivable | pattern `LogicType` per triangle (water = 1, void = {0, 5, 6}, land = rest) |
| `lmco` | derivable | continent id per node; the loader computes continents itself |
| `laco` | derivable | continent table: a `u32` count, then 16-byte records `{ u32 type, u16 x, u16 y, i32 size, u32 }` with type 1 land, 2 water and record 0 type 0; on `Mroczny_Swiat` the land sizes equal their `lmco` node counts |
| `lmtw` | derivable | per-node passability bits for the 6 lattice edge directions; replayed by `groundLattice` (derivation verified below) |
| `lmwb`, `lmbb` | derivable | landscape walk/build blocking stamped from `emla` block areas (derivation verified below) |
| `lmro`, `lmsb`, `lmhf`, `emm1` | derivable | road presence, walk-sector point marks, zeros, road-overlay visibility |
| `lmao` | derivable | attach-point vector per node, encoded `(-dx - (dy << 8)) & 0xffff` |
| `lasw` | derivable | pathfinding sector graph: 10x10-cell sectors, land and water planes, 52 bytes each |

Ground collision currently joins `empa` and `empb` through `gfxPatterns` to
`trianglePatternTypes`. Imported maps already contain their final ground patterns and transition
overlays, so the renderer does not invent a terrain-transition algorithm.

Landscape objects from `emla` are anchored on half-cell nodes. Their blocking offsets are stamped at
that resolution before the terrain graph reaches placement and pathfinding.

### Verified `lmwb`/`lmbb` derivation (byte-level, owned corpus)

Replaying `lmwb` from `emla` + `lmlv` + the `landscapes.cif` block areas reproduces the owned maps
byte-identically (129 of 130 decodable maps; the single residual bit is a provably stale cell where
the map swapped a blocking object for its non-blocking variant after the section was computed). The
verified stamp rule, per placement at half-cell `(x, y)` and per block-area row `[state, dx, dy, run]`:

- rows are gated cumulatively by valency: a row stamps when `lmlv[y][x] >= state` (so a full-grown
  object stamps every state's rows, a sapling only its lowest);
- each row stamps `run` nodes starting at `(x + dx, y + dy)` along +x, clipped to the grid;
- **odd-row parity shift**: when the anchor row `y` is odd and the target row `y + dy` is even, the
  whole row lands one node further +x. Offsets are authored in the even-row frame, and odd lattice
  rows sit half a node (17 px) to +x, matching `lmtw`'s parity-dependent 6-neighbour table. Original
  behavior: the running original draws odd-row landscape objects half a node right of the even rows,
  confirmed against a screenshot of the same map spot; the sim and renderer place node `(x, y)` there
  (`packages/sim/src/nav/halfcell.ts`, `halfCellToScreen`).

`lmbb` follows the same rule; it replays byte-identically on most maps, with residues consistent with
stale sections (several maps carry an empty or outdated `lmbb`). The original's runtime stamping is what
the sim mirrors (`footprintCellDx` and the valency gate `levelBlockAreaCells` in `packages/data`).
Two named gaps remain: a resource keeps its placed level's cells until it is removed, where the
original's shrink as the valency is spent, and walls block at their full-grown state's cells
(`fullStateBlockAreaCells`), since a wall's valency sets its hitpoints. A decor placement on a map with no
`lmlv` lane counts as level 1.

### Verified `lmtw` derivation: ground walkability is per triangle, and land wins

Replaying `lmtw` from `empa`/`empb` alone reproduces all 130 decodable owned maps byte-identically,
which settles how the original classes ground under a mixed cell. Each of the `2W x 2H` lattice nodes
takes a type from the triangles touching it, by priority `land > void > water`, where land is every
`trianglepatterntypes` row with `humancanwalkon 1`, water is the `iswater` row, and void is the rest
plus the row-less `border` type. An edge between two nodes carries its direction bit when both nodes
and the best of the triangles the edge lies in resolve to the same type other than void. Bit `d` is
direction `d` of E, SE, SW, W, NW, NE, on a lattice whose odd rows sit half a node to +x: from an even
row SE is `(x, y + 1)` and SW `(x - 1, y + 1)`, from an odd row `(x + 1, y + 1)` and `(x, y + 1)`. The
outer band is unconditionally impassable: 4 node rows top and bottom, and 3 to 5 node columns per side
depending on `y % 4`.

So one blocking triangle never seals its cell: every node the cell's walkable triangle touches is a
land node. The 124 decoded maps paint 58738 cells with exactly one walkable triangle (43664 mixed
with water, 7733 with moor, 7341 with `border`, which is also the interior void filler and not only
the frame band), so shoreline and void margins drawn out of them walk in the original.

### How `content/map/collision.ts` uses it

`groundLattice` (`packages/data`) replays the rule from each cell's two triangle kinds, and over the
123 mod maps the pipeline converts with their ground lane its edge masks equal `lmtw` byte for byte.
Original behavior: a person's route search expands a node's six edges, each only where its bit is
set, so this lane is the walk graph itself. A vehicle's search and stepping ignore the lane and gate a
step only by the destination's blocked state and the vehicle's size class. The join hands the masks
to the sim, where every step is one of those edges (`packages/sim/src/nav/terrain/edges.ts`), and the
searches over a node's neighbours (nearest free node, eviction, door passage, rally spots) walk the
same six edges, so with objects stripped our land and water components are the components of `lmtw`
by construction. Deviation: the sim applies the lane to vehicles and ships too
(`docs/tickets/sim/vehicle-search-ignores-edge-lane.md`).

A node walks when a walkable triangle touches it and an edge leaves it, so the frame is closed, and it
is sea for ships when every triangle touching it is water. Against the original's continent table
(`laco` type per `lmco` id) over the interior nodes, 16.5 million, the land and water split differs on
60 nodes; the cell-resolution join this replaced differed on 193,569. Building and sowing keep the
cell rule, the worse of the cell's two triangles over its 2×2 node block, since no per-node build rule
is verified. A node that walks inside a cell that cannot be walked is margin: it walks and builds
nothing.

`lmco` joins nodes of one kind without the edge rule or the frame, so a continent may hold ground the
walk graph splits. It is also saved stale on some maps: on `Oczy_Weza`, `Mroczny_Swiat` and
`FLAGOMANIA_1.0_01` its node counts disagree with the `laco` sizes, and on `KRAINA TYSISCA JEZIOR 1.1`
an `lmtw` edge joins two lakes it numbers apart.

## Tests

Container, dictionary, packed-layer, terrain, and conversion tests build synthetic chunk streams.
`npm run test:pipeline` checks real map dimensions, joins, lane sizes, and generated output against the
owned input corpus without committing a map file.
