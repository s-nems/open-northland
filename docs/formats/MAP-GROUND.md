# Ground the map editor bakes

The editor bakes ground patterns and transition overlays from the materials lane. These rules are
editor behavior, not format ([MAP-FORMAT.md](MAP-FORMAT.md) "Terrain document"). Each is observed on
the 179 decoded content maps (14,757,756 triangles) at the stated rate, not confirmed as the
original's algorithm.

Geometry is the renderer's (`packages/render/src/data/terrain/tessellation.ts`). A vertex is a cell's
node. Triangle A has corners own, SE, SW; triangle B has own, E, SE.

## Ground kind of a triangle

`Data/engine2d/inis/patterntransitions/transitions.cif` holds 19 `[pointtype]` sections (`name`,
`patterngroup`) beside the `[transition]` records. Content carries them as `gfxPatternPointTypes` and
`gfxPatternTransitions`.

1. A pattern's kind is the `[pointtype]` whose `patterngroup` is one of the pattern's `EditGroups`,
   case-insensitive (`DesertBrown all` in the file, `desertBrown all` in patterns).
2. Of two matches (61 patterns: `water bright`/`water`, `DesertBrown a` to `d`/`DesertBrown`), the
   smaller pattern group wins.
3. 26 patterns of the original have no kind (`plaster`, `lava`, `border`, `black`). They take every
   kind's overlays and give none. A data pack may add a `[pointtype]` `lava`, which gives lava a kind.
4. Void is the pattern of logic type 0 (`border`).

## Priority

The file holds no order. The order below is read off the maps. A stored overlay's kind ranks above
its triangle's ground in 2,836,156 cases and below in 1,399 (0.05%). Of two layers, the first ranks
higher in 189,636 cases and lower in 1.

| Kind, highest first | Overlays over the next kind | Against |
| --- | --- | --- |
| `ice` | 13,935 | 20 |
| `snow` | 4,173 | 0 |
| `meadow MegaDark` | 31,715 | 304 |
| `meadow` | 164,947 | 118 |
| `meadow dark` | 39,216 | 2 |
| `mountain` | 8,328 | 1 |
| `swamp` | 6,957 | 0 |
| `concrete` | 10,682 | 96 |
| `DesertBrown d` | 42,468 | 0 |
| `DesertBrown c` | 20,338 | 2 |
| `DesertBrown b` | 14,415 | 0 |
| `DesertBrown a` | 89 | 0 |
| `DesertBrown` | 2,590 | 166 |
| `mud` | 3,281 | 0 |
| `sand` | 50,493 | 50 |
| `water bright` | 134,578 | 0 |
| `water` | | |

`lava` ranks between `sand` and `water bright`, an editor design value: no original map orders it, and
above water its crust shows on every lower ground.

## Transition rule

Code: `packages/editor/src/terrain/transition-rule.ts`.

1. A cell in the map frame (0 or 1 cells from an edge) gets no overlay.
2. A void triangle gets no overlay.
3. Each corner holds the set of kinds of the six triangles at its vertex. A frame vertex holds an
   empty set. One material per vertex instead matches 94.09% of land boundary triangles, not 98.62%.
4. The candidates are the kinds in those sets above the triangle's ground, highest first. Over ground
   without a kind every kind is a candidate.
5. Layer 1 (`emt1` triangle A, `emt2` B) takes the first candidate, layer 2 (`emt3`, `emt4`) the
   second. A third is dropped: 99.1% of the 7,466 triangles with three or more store the top two.
6. A layer's mask is the corners whose set holds its kind.
7. A kind covering all three corners leaves its layer empty. The next kind still takes the next layer.
8. A kind without records (`water` in the original) gives no overlay.
9. The stored value is `record * 6 + pair`, the pair naming the mask's corners
   ([MAPDAT.md](MAPDAT.md) "`emt1` to `emt4` transition overlays").

## Which of a kind's records

Original maps hold one of a kind's first two records with no positional pattern. The second record's
share is 50.14% (48.5% to 53.6% per map). Agreement is 50.0% between a cell's two triangles, 50.0%
with the eastern neighbour, 49.8% between layers. Pair and row or column parity do not change it. No
map uses a later record (`coast 1`, `coast 2` of `meadow`). The editor picks by a fixed integer hash
of column, row, triangle and layer (an editor design value).

## Which pattern a material's triangle gets

Code: `packages/editor/src/terrain/pattern-tile.ts`. A material is a pattern's smallest edit group
(fewest patterns, first listed on a tie). This gives 30 disjoint materials over 927 patterns; 918
patterns list more than one edit group.

1. A block pattern is `block <family> PQ XX YY` (`Meadow MegaDark PQ XX YY` without `block`;
   `desertStone` variants add ` o` or ` u`). `P` is the block column, `Q` the block row, `rb = YY`
   the row in the block (0 to 3), `cb = XX - [0, 1, 1, 2][rb]` the column in it (0 to 2). A block is
   3 by 4 cells, 12 patterns.
2. A material has `np` by `nq` blocks (1, 2 or 3 a side). With `n = max(blocks a side, 2)`, the period
   is `Cp = 3 * n - 1` columns by `Rp = 4 * n - 1` rows: 5 by 7 up to 2 by 2 blocks, 8 by 11 for 3 by
   3. Exceptions: `plaster 1x1` uses `n = 1` (2 by 3); `mud 2x2` and `desertStone 3x3` (2 by 2 blocks)
   use `n = 4` (11 by 15). A material whose every pattern carries the data pack's `GfxSeamless 1`
   repeats its blocks whole, `Cp = 3 * np` by `Rp = 4 * nq`. The original editor's macro maps
   (`Data/edit/macromaps/*.cif`) also lay each block set whole, 6 by 8 cells for 2 by 2 blocks; the
   shorter period is how the shipped maps repeat it. A material whose every block lays the page of a
   one-block material is grounds of their own side by side (`desertBrown 3x3`: the pages of
   `desertBrown a` to `d`) and lays its first block alone, at that one-block material's period. The
   shipped maps paint those grounds with the one-block materials (1,656,110 triangles against 3,854
   of the four-block set), and 94% of the block cells under `desertBrown 3x3` hold its first block.
3. For cell `(c, r)`: `u = c mod Cp`, `v = r mod Rp`, `P = floor(u / 3) mod np`, `cb = u mod 3`,
   `Q = floor(v / 4) mod nq`, `rb = v mod 4`. The phase is absolute, from cell (0, 0).
4. Both triangles of a cell take the same pattern (true in 96.27% of cells whose triangles share a
   block material).
5. A material without block patterns takes its first pattern.

Share of a material's triangles holding the rule's pattern:

| Material | Share |
| --- | --- |
| `ice 2x2` | 85% |
| `desertBrown d` | 75% |
| `lava 1x1` | 66% |
| `desertBrown b`, `plaster 1x1` | 65% |
| `sandNosound 2x2` | 64% |
| `meadow dark`, `water 2x2`, `mud 2x2` | 62% |
| `desertBrown a` | 61% |
| `meadow MegaDark` | 60% |
| `water shallow` | 54% |
| `meadow green` | 52% |
| `mountain 3x3` | 50% |
| `desertStone 3x3` | 49% |
| `swamp 1x1` | 48% |
| `desertBrown c` | 39% |
| `snow 2x2` | 36% |
| `sand 2x2` | 35% |
| `desertBrown 3x3` | 6% at its seamless period, 8% at the general one; 3% laying all four blocks |
| `snow buildable 2x2`, `desertStone underworld`, `desertStone oracle` | 1% to 4% |

The shares mix two kinds of map:

| Maps | Rule's pattern on block-material triangles |
| --- | --- |
| 103 (106) | all (at least 99%) |
| 24 | between |
| 49, 42 of them campaign and tutorial | under 5% |

The 49 maps tile in blocks (59% of eastern neighbours continue the block) at a phase changing per
patch. The best single phase per map and material reaches 50.25%, phase (0, 0) 49.45%. The general
period for `mud 2x2` and `desertStone 3x3` gave 49.45% overall, 2% to 3% on those two, median map
82.17%, 33 maps at 95% or more. Single patterns outside blocks (`meadow 01`; 12,165 triangles) never come out of the rule.

## The material lane and the brush stamp

1. Import: a vertex takes the highest-priority material of its six triangles.
2. A triangle takes the lowest-priority material of its three corners.
3. A material ranks as its kind, then by a fixed name order within the kind (reversed: 99.67%
   instead of 99.68%). `plaster`, and `lava` in the original, rank below every kind. Void (`misc`)
   ranks lowest (ranked highest: 99.55%).

A stamp of material M at a vertex:

1. The vertex takes M.
2. Each of its six neighbours ranking below M takes M.
3. Every triangle with a changed corner takes the lowest-priority material of its corners.

Any M yields the same six-triangle hexagon. Without step 2, a high vertex changes no triangle.

A triangle lane allows a low triangle with all corners touching a higher kind, which no pair softens
(1,143 left bare in original maps). The vertex lane cannot hold one; those are its 0.32% misses.

Ground kinds cannot name materials: none covers `plaster`, `lava` or void, and one kind spans `snow
2x2` (logic type 7) and `snow buildable 2x2` (4), `sand 2x2` and `sandNosound 2x2`, or the three
`desertStone` sets.

## Rates

A boundary triangle has an overlay in the map or the rule's answer. "Pooled" is over all maps; the
other columns are per map.
`packages/app/test/real-content/maps/terrain-document.test.ts` asserts the two land-boundary totals
(98.62%, 99.45%) and the pattern total.

| What | Pooled | Min | 10th percentile | Median | Worst maps |
| --- | --- | --- | --- | --- | --- |
| Transitions, all triangles | 99.54% | 92.09% | 96.32% | 99.74% | |
| Transitions, boundary triangles (174 maps have any) | 97.43% of 2,662,858 | 2.69% | 67.83% | 98.64% | `boso_przez_swiat_sub2` 2.69%, `saga-campaign_04_02_sub1` 3.15%, `wonder-campaign_03_06_sub2` 26.68% |
| Same, without the 32,023 void triangles | 98.62% of 2,630,835 | 20.59% | 91.84% | 99.07% | `saga-campaign_04_02_sub1` 20.59% (34 triangles), `wonder-campaign_03_06_sub2` 60.19%, `saga-campaign_04_01_sub3` 61.35% |
| Same, a doubled layer counts as a match | 99.45% | 20.59% | 95.59% | 99.72% | |
| Vertices whose six triangles differ in material | 20.62% | 2.80% | 12.39% | 21.05% | highest 44.36% |
| Material to vertex and back, all triangles | 99.68%, 46,766 wrong | 94.85% | 99.12% | 99.69% | `wonder-campaign_03_06_sub1` 94.85%, `saga-campaign_04_01_sub1` and `_sub2` 96.24% |
| Same, boundary triangles | 99.17% | 92.50% | 97.32% | 99.12% | `saga-campaign_04_01_sub1` 92.50% |
| Majority of six, majority of three, all triangles | 94.28%, 836,006 wrong | 85.68% | 91.27% | 94.28% | `wonder-campaign_03_06_sub1` 85.68% |
| Same, boundary triangles | 85.12% | 73.55% | 83.35% | 85.27% | |
| Pattern by position, block-material triangles | 54.72% of 13,624,449 | 1.05% | 2.85% | 100% | 49 maps under 5% |

Lowest of maps with 2,000+ land boundary triangles: `saracen_3_sub_3` 86.32% (99.78% with doubled
layers), `saracen_4_sub_3` 89.81% (99.80%). The majority rule ties at 590,686 vertices (38.8% of mixed).

| Where rule and maps differ | Detail |
| --- | --- |
| Overlays on void | 28,620 void triangles hold the overlay rule 2 forbids, 54,760 none; brightness 0 hides them. The whole low tail of the boundary row |
| Doubled layers | 21,815 triangles hold the same kind and mask in both layers; the rule gives one |
| `DesertBrown` for `DesertBrown c` | `desert c` patterns carry the plain kind's records in 11 maps (2,136 triangles) |
| Row beside the frame | 88.8% of 20,655 land boundary triangles two cells from an edge, 98.5% at three |
| Rest | about 1.4% of land boundary triangles, no common cause |

## What recomputing looked like

A recomputed 20 by 20 cell box, drawn by the game's terrain renderer on five maps, changed 0.17% to
30.9% of its pixels and nothing more than one cell outside it. The changes are overlays on black void,
re-tiling at another phase, wider channels at doubled overlays and the other record on edges. No seam
showed, so painted ground may ignore the neighbouring phase. Painted blobs got edges like imported
ones. A per-triangle stamp left hard-edged channels; the vertex stamp ends them soft. Painted void
stays black where stored brightness is 0.

## What stays uncertain

- The visual check is one reviewer's, at 0.8 zoom with a few full-size crops.
- Plain `DesertBrown` is the weakest rank (3,647 triangles).
- `Road` and `House` never occur as ground.
- Rule 7 rests on about 95 triangles for, 30 against.
- Rule 1's frame is read off the data.
- The periods of `snow buildable 2x2`, `desertBrown 3x3` (its first block), `desertStone oracle` and
  `desertStone underworld` (as `desertStone 3x3`) lack evidence: none has 300 triangles on a
  rule-following map.
- How patch-tiled maps choose a patch's phase is unknown.
- Three maps name transition records the content lacks (`sand 3`, `sand 4`, `Trawa Jesien 1`,
  `Trawa Jesien 2`), on 15 triangles.
