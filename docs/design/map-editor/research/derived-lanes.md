# Derived terrain lanes: what a byte-level check shows

The editor has to recompute the lanes a map stores as final values. Candidate rules for each were
tested against the 130 `map.dat` files of an owned installation: recompute the lane from the lanes it
depends on, compare byte for byte. The rates below are those experiments. They prove a rule
reproduces the stored data, not that it is how the original computes it.

The check scripts were throwaway. Each rule must be written again here as project code with a
synthetic test and a real-content comparison before the editor relies on it; nothing may be copied
from another implementation (`docs/LEGAL.md`, "Independent implementation").

| Lane | Rule that reproduces it | Result on 130 maps |
| --- | --- | --- |
| `embr` brightness | A weighted difference of three neighbouring heights on the staggered grid around neutral 127, compressed at both ends of the range; a cell next to a triangle of logic type 0 is black, which is the whole border fade. The coefficients are in FORMAT.md "Stored and computed lanes" | exact on 129, 99.85% on the last (983 cells in 15 rows above its bottom edge); on the 179 content maps exact on every cell |
| `lmpr` roughness | Floor of the mean `moveresistance` over the triangles of the node's own kind touching it; road nodes take 1, nodes no continent holds 0 | exact on 95 with the continents computed, 111 with the stored `lmco`; on the 179 content maps 99.995% of nodes, exact on 148 ("Roads" below) |
| `lmms` band | Distance, capped at 7, from the nearest node that is void, blocked, at a continent edge or beside one | exact on 109, at least 97.94% on the rest |
| `lmro` | Set where the `emmi` road lane is not zero | exact on 130; on all 180 `map.dat` files of the data pack too |
| `lmco` continents | The rule under "Continents" below | on the 179 content maps: same partition up to renumbering on 151, at least 98.97% of nodes on the rest; the ids themselves match on 91 (on these 130 files: 100 and 49) |
| `emt1..emt4` transitions | The rule under "Ground materials and transitions" below | measured there on the 179 decoded maps of the content corpus, not on these 130 files |

What this settles:

- Brightness, roughness, the `lmms` band and the continent partition can be recomputed by the editor
  around an edit and will agree with what original maps already hold.
- The `emt` lane value's `v % 6` is a mask of which of the triangle's three corners the overlay
  covers (the pair table below), and maps use the first two records of a kind about equally with no
  pattern by position. `docs/formats/MAPDAT.md` describes it only as a pair index.
- Continent ids and their anchor points in the original depend on the order the map was edited in,
  so only the partition is reproducible. No reader in the game needs the original ids ("Continents"
  below).

What stays open:

- The transition rule is a usable editor rule, not a confirmed description of how the original
  computes: see "What stays uncertain" below.
- The walk-sector tables, the `emm1` lane and the `lmlt` lane were not tested.
- `docs/formats/MAPDAT.md` says the fish table's tail value is 500 throughout. Measured tails run
  0 to 260 and 34 maps carry populated slots past the tail. The decoder reads the right swarms on
  all 130 maps; only the sentence is wrong.

## Continents, fish and roads

Spike M0-S5 measured these on the 179 decoded maps of the content corpus and the 180 `map.dat` files
of the data pack (one is a stray copy in a map's `text` folder that the pipeline does not convert).
Like the rest of this file, a rule here reproduces stored data; it is not known to be the original's
algorithm.

### Continents

Rule: type each node by the `groundLattice` rule (`packages/data/src/ground-lattice.ts`): the best
kind among the triangles touching it, land over void over water. Flood fill nodes of one kind across
the six lattice neighbours, without the edge rule and without the map frame. A void region and any
region under 20 nodes get 0; the other regions are numbered from 1 in row-major order of their first
node.

| Variant | Same partition as `lmco` | Same ids | Worst map |
| --- | --- | --- | --- |
| The rule above | 151 of 179 | 91 | 98.97% of nodes (`mroczny_swiat_sub2`) |
| Void regions numbered too | 20 | 0 | 77.05% |
| Join only across open edges (`lmtw`) | 11 | 10 | 97.88% |

The 28 maps whose partition differs differ in 1 to 238 nodes. What reads the lane:

- **Continent goals.** `HumanIsOnContinent` occurs once (`asgard-campaign_01_04`, point 100, 600)
  and `BuildHouseOnContinent` once (`northland-campaign_02_06`, point 95, 429). On both the region
  the point names is the same node set under the rule and under `lmco` (27,577 and 148,639 nodes),
  so neither goal answers differently anywhere. `ChangeMissionIdOfPlayersVehiclesOnContinent` occurs
  in no map, and the simulation answers it from its movement components, not from this lane.
- **Fish.** A fisher fishes a swarm whose continent equals the lane at the water node beside his
  shore stand, within 20 nodes; a full swarm feeds the nearest swarm of the same continent within
  16. Today a swarm's continent is the number stored in the map's fish table (`lafm`). Labelled at
  load, it is the rule's label at the swarm's node.

Labelled at load, fishing changes on 18 maps and nowhere else. 408 swarms holding 9,725 fish, which
no fisher can reach today, become fishable. No swarm fishable today loses its water. On 7 maps the
pairs of swarms that feed each other change as well.

| Map | Swarms | Unreachable today, fishable at load | Feeding pairs |
| --- | --- | --- | --- |
| `gringo` | 156 | 82 (1,787 fish) | 334 to 340 |
| `wielka_kolonizacja_iii_1_0` | 494 | 81 (2,085) | 440 to 473 |
| `wielka_kolonizacja_ii_1_1` | 118 | 46 (1,310) | 139 to 184 |
| `wonder-campaign_03_06` | 49 | 36 (322) | unchanged |
| `straznicypolnocy` | 168 | 35 (956) | 352 to 468 |
| `saracen_2_sub_1` | 54 | 26 (649) | unchanged |
| `boso_przez_swiat` | 116 | 18 (453) | 201 to 224 |
| `wonder-campaign_03_07` | 30 | 17 (262) | 19 to 37 |
| `saracen_2` | 49 | 16 (476); one more swarm, today fished from a neighbouring water, is fished from its own | unchanged |
| `niezwykla_wyprawa` | 110 | 14 (419) | unchanged |
| `w_oku_niepewnosci` | 24 | 11 (305) | unchanged |
| `piracka_utopia_1_0` | 53 | 10 (300) | 59 to 65 |
| `kraina_tysisca_jezior_1_1` | 14 | 6 (101) | unchanged |
| `kraina_starych_bohaterow_sub1` | 4 | 4 (120) | unchanged |
| `wybrzeze_czarow` | 103 | 3 (90) | unchanged |
| `przekleta_dolina` | 255 | 2 (60) | unchanged |
| `lowcypustyni2` | 6 | 1 (30) | unchanged |
| `magiczny_las` | 1 | its only swarm, today fished from a neighbouring water (14 shore nodes), is fished from its own lake (83) | unchanged |

The cause is the fish table, not the rule: these swarms store a continent number that differs from
`lmco` at their own node. Labelling each swarm from `lmco` at its node gives exactly the same result
on every map, so the partition differences above change nothing a player sees.

Original behavior, read from the original's code and not confirmed against the running game: the
fish table's numbers are loaded as stored, and a catch compares a swarm's stored number with the
continent number at the fisher's water. The 408 swarms are then most likely unreachable in the
original too, and labelling at load is a deliberate difference from it.

### Roads

`emmi` holds 0 or one bit per half-cell node. In the corpus only two values occur, on 45 maps:

| `emmi` | Bit | What draws | Nodes | Maps |
| --- | --- | --- | --- | --- |
| 4 | 3rd | the road, transition `overlay road 1` | 4,360 | 45 |
| 8 | 4th | the road, transition `overlay road 2` | 4,328 | 45 |

Both are one road: the ground pattern `overlay road` (edit group `road all`) where a half triangle
lies wholly on the road, and one of the two transitions of `pointtype` `road` at its edge, both from
`overlay_road.pcx`. The value picks which of the two transitions a node's edge uses. Every map holds
both in about equal numbers, which fits a variant rolled per node when the road is laid. The next two
bits would name `overlay house 1` and `overlay house 2` (the `house` point type and the pattern
`overlay house`); no map uses them. `lmro` equals `emmi != 0` on all 180 files, and the per-cell
`emm1` lane (0 to 3, which of a cell's two triangles show road) follows from `emmi`.

| Nodes | Maps with roads |
| --- | --- |
| 1,000 or more | `asgard-campaign_01_07` 1,909 |
| 300 to 999 | `wybrzeze_czarow` 945, `boso_przez_swiat` 618, `saracen_4_sub_2` 463, `mroczny_swiat` 421, `wielkie_sprzatanie_2_0` 395, `asgard-campaign_01_05` 378, `asgard-campaign_01_01` 362, `cn_0` 340 |
| 100 to 299 | `straznicypolnocy` 281, `saracen_3_sub_3` 280, `wonder-campaign_03_03` 241, `saracen_3_sub_1` 216, `mroczny_swiat_sub1` 198, `kraina_starych_bohaterow` 176, `piracka_utopia_1_0` 105 |
| 50 to 99 | `saga-campaign_04_01_sub3` 95, `mroczny_swiat_sub3` 88, `nowa_nadzieja` and its five tribe copies 71 each, `cn_2` 71, `wielka_kolonizacja_iii_1_0` 67, `saga-campaign_04_05` 65, `saracen_3_sub_2` 63, `mroczny_las` 62, `saracen_4` 59, `mroczny_swiat_sub4` 58, `wyspy_polnocy` 51, `przekleta_kraina` 50 |
| under 50 | `wonder-campaign_03_04` 37, `wielka_kolonizacja_ii_1_1` 35, `upadek_krola` 33, `polski_mlyn_1_1` 28, `asgard-campaign_01_04` 17, `saracen_4_sub_4` 14, `cn_2_dni` and `cn_2_dni_sub` 10 each, `asgard-campaign_01_02` 7, `asgard-campaign_01_06` 6, `wonder-campaign_03_08` 6, `tutorial_002` 2 |

The importer drops `emmi` today, so none of these roads is drawn or known to the simulation.

Original behavior, read from the original's code and not confirmed against the running game: a map
point carries one road flag, loaded from `lmro`, and building a road in a match sets the same flag. A
painted road is an ordinary road of the match.

**Roughness.** `lmpr` is 1 on 8,684 of the 8,688 road nodes; the other 4 hold 0 and are not
walkable. The table's roughness rule, rebuilt here without roads, misses 22,906 nodes over the 179
maps, 7,270 of them road nodes. With road nodes at 1 it misses no road node and 15,636 nodes in all
(0.05% of 29.5 million; worst map 97.72%), exact on 31 maps. About half of that residue (7,629 nodes)
touches a triangle of logic type 0, so the wording misses a detail at the border. The detail is the
continents: a node no continent holds, void or in a region under 20 nodes, is 0. With it and with
the mean taken over the touching triangles of the node's own kind (the walkable ones on land, the water
ones on water), the rule misses 1,537 nodes on 31 maps and is exact on 148: 925 of the nodes lie
where the computed continents split the nodes otherwise than `lmco`, 612 where `lmco` and `lmpr`
disagree with each other. With the stored `lmco` in place of the computed continents it misses 619.

**Seeding the roads into the simulation's road network.** A probe laid each map's `emmi` nodes into
the road network right after the world build of all 45 maps and ran 6,000 ticks (8 minutes 20
seconds of game time, seed 7, no player input) beside the same world without roads and a control
world on seed 8:

- 8,681 road nodes are walkable, 3 lie on water (`wonder-campaign_03_08`), 4 are neither.
- Walking pace: a walker's step reads the road's resistance 1, which `lmpr` already gives on every
  walkable road node, so no step changes speed. A step off a road node costs 4 ticks shod against 6
  on grass, as it does today.
- What changes: a route search weighs nearby roads in its estimate; no field is sown on a road node
  (4,058 of them are plantable ground, 1,259 on `asgard-campaign_01_07` alone); no tree regrows on a
  spot within 2 rings of a road; the computer players join their own roads to these as already laid,
  place no building body over them and never pick a road node as ground to clear. The roads are
  drawn.
- State hash: differs from the first checkpoint on all 45 maps, which the road network itself does.
  Two builds without roads agree on all 45.
- Play: after 8 minutes the counts of settlers, buildings, stockpiles and resources differ from the
  world without roads by about as much as the control world on another seed does (for example
  `asgard-campaign_01_07` 5 settlers fewer with roads, 6 more on the other seed; `straznicypolnocy` 1
  fewer, 15 fewer). One map stands out: `mroczny_swiat_sub3` has 10 more people with roads against 2
  more on the other seed.
- The sim's map fingerprint does not read roads or roughness, so seeding alone leaves it unchanged.
- No committed golden reads a real map: the save fixture, the golden trace and the combat golden are
  synthetic. Real-content tests that run on maps with roads: `maps/mountain-path` and
  `missions/wonder-authored-level` (`wybrzeze_czarow`), `missions/scripted-attack-ships` and
  `missions/dark-world-raid-landing` (`mroczny_swiat`), `missions/dark-world-prologue`
  (`mroczny_swiat_sub1`), `scenes/map-scenes` and `missions/mission-acceptance`
  (`wielkie_sprzatanie_2_0`), `session/paper-ban` (`wonder-campaign_03_03`).

### What stays uncertain

- Whether the original relabels fish swarms anywhere after loading; the reading above covers the load
  and the catch, not every caller.
- The play comparison counts entities after 8 minutes without a human player, so it is coarse. Rerun
  with the roads laid inside the world build (M1-10: 6,000 ticks, seed 7 with and without the roads,
  seed 8 with them as the control): summed over the 45 maps, the roads move the count of people by
  48 (the other seed by 29), buildings by 9 (15), stockpiles by 119 (123), crops by 50 (64) and
  resources by 65 (90).
- `mroczny_swiat_sub3`: every death in those 8 minutes is a Frankish villager of seat 1, killed by the
  player's own soldiers, whose fight with the village starts unordered at tick 72. On seed 7, 25 die
  with the roads and 29 without; on seed 8, 26 and 27. The roads change the routes of the chase,
  which moves the toll about as much as another seed does. The earlier 10 people came from laying
  the roads after the first tick.

## Ground materials and transitions

Spike M0-S1 measured these rules on the 179 decoded maps of the content corpus (14,757,756
triangles), against the ground patterns and transition values each map stores. Every rule below is
an observation on that corpus: it reproduces stored data at the stated rate. None is confirmed as the
way the original computes, and none was checked against the running original.

Geometry is the renderer's (`packages/render/src/data/terrain/tessellation.ts`): a vertex is a
cell's node, triangle A of a cell has the corners own, SE, SW, triangle B has own, E, SE. Six
triangles touch a vertex.

### Ground kind of a triangle

`Data/engine2d/inis/patterntransitions/transitions.cif` holds 19 `[pointtype]` sections, each a
`name` and a `patterngroup`, beside the `[transition]` records. The generated content carries only
the records.

1. A pattern's kind is the `[pointtype]` whose `patterngroup` is one of the pattern's `EditGroups`.
   The comparison ignores letter case: the file spells `DesertBrown all`, the patterns
   `desertBrown all`.
2. When two kinds match (61 patterns: `water bright` with `water`, `DesertBrown a` to `d` with
   `DesertBrown`), the kind with the smaller pattern group wins.
3. 26 patterns have no kind: `plaster`, `lava`, `border`, `black`. They take overlays from every
   kind and give none.
4. Void is the pattern of logic type 0 (`border`).

### Priority

Highest first: `ice`, `snow`, `meadow MegaDark`, `meadow`, `meadow dark`, `mountain`, `swamp`,
`concrete`, `DesertBrown d`, `DesertBrown c`, `DesertBrown b`, `DesertBrown a`, `DesertBrown`, `mud`,
`sand`, `water bright`, `water`.

The file does not hold this order, and its section order is a different one (`meadow`,
`meadow dark`, `meadow MegaDark`, `water`, `water bright`, `mountain`, `sand`, `mud`, `concrete`,
`swamp`, `DesertBrown`, `DesertBrown a` to `d`, `Road`, `House`, `snow`, `ice`). The list is read off
the maps: a stored overlay's kind ranks above its triangle's ground in 2,836,156 cases and below it
in 1,399 (0.05%); with two layers the first ranks higher in 189,636 cases and lower in 1. Each
neighbouring pair of the list, as overlays of the first over the second against the reverse:

| Pair | For | Against |
| --- | --- | --- |
| `ice` over `snow` | 13,935 | 20 |
| `snow` over `meadow MegaDark` | 4,173 | 0 |
| `meadow MegaDark` over `meadow` | 31,715 | 304 |
| `meadow` over `meadow dark` | 164,947 | 118 |
| `meadow dark` over `mountain` | 39,216 | 2 |
| `mountain` over `swamp` | 8,328 | 1 |
| `swamp` over `concrete` | 6,957 | 0 |
| `concrete` over `DesertBrown d` | 10,682 | 96 |
| `DesertBrown d` over `DesertBrown c` | 42,468 | 0 |
| `DesertBrown c` over `DesertBrown b` | 20,338 | 2 |
| `DesertBrown b` over `DesertBrown a` | 14,415 | 0 |
| `DesertBrown a` over `DesertBrown` | 89 | 0 |
| `DesertBrown` over `mud` | 2,590 | 166 |
| `mud` over `sand` | 3,281 | 0 |
| `sand` over `water bright` | 50,493 | 50 |
| `water bright` over `water` | 134,578 | 0 |

### Transition rule

1. A cell in the map frame (0 or 1 cells from an edge) gets no overlay.
2. A void triangle gets no overlay.
3. Each corner has the set of kinds of the six triangles at its vertex. A vertex in the frame has an
   empty set.
4. The candidates are the kinds in those sets that rank above the triangle's own ground, highest
   first. Every kind is a candidate over ground without a kind.
5. Layer 1 (`emt1` for triangle A, `emt2` for B) takes the first candidate, layer 2 (`emt3`, `emt4`)
   the second. A third is dropped: of 7,466 triangles with three or more, 99.1% store the two
   highest.
6. A layer's mask is the corners whose set holds its kind.
7. A kind that covers all three corners leaves its layer empty; the next kind still goes to the
   next layer.
8. A kind without records (`water`) gives no overlay.
9. The stored value is `record * 6 + pair`, the pair from the mask:

| Pair | Triangle A covers | Triangle B covers |
| --- | --- | --- |
| 0 | own, SW | own, E |
| 1 | own, SE | own, SE |
| 2 | SE, SW | E, SE |
| 3 | SE | SE |
| 4 | SW | E |
| 5 | own | own |

The pair table is read off 2.87 million stored overlays: a covered corner's set holds the overlay's
kind in at least 99.9% of them, an uncovered corner's in at most 1.2%.

The sets are of triangles. A rule that reads only one material per vertex reproduces 94.09% of the
land boundary triangles where this one reproduces 98.62%.

The rule is project code (`packages/editor/src/terrain/transition-rule.ts`), and the committed
comparison (`packages/app/test/real-content/maps/terrain-document.test.ts`) gives the spike's counts
again: 98.62% of 2,630,835 land boundary triangles, 99.45% with a doubled layer counted as a match
(21,815 triangles), 32,023 void triangles left out. It asserts only those two totals.

### Which of a kind's records

Original maps hold one of the kind's first two records with no pattern by position: the second
record's share is 50.14% (48.5% to 53.6% per map), the two triangles of a cell agree in 50.0% of
cells, a triangle and its eastern neighbour in 50.0%, layer 1 and layer 2 in 49.8%, and the share
does not move with the pair or with row or column parity. No map uses a later record: `coast 1` and
`coast 2`, the third and fourth records of `meadow`, never occur.

The editor cannot reproduce a choice with no rule, so it picks between the two by a fixed integer
hash of column, row, triangle and layer, an editor design value.

### Which pattern a material's triangle gets

A material is a pattern's smallest edit group (the one with the fewest patterns in the content, the
first listed on a tie). This splits the 927 patterns into 30 materials with no overlap; 918 patterns
list more than one edit group.

1. A block pattern is named `block <family> PQ XX YY` (`Meadow MegaDark PQ XX YY` without the
   `block`; the `desertStone` variants add ` o` or ` u`). `P` is the block's column, `Q` its row,
   `rb = YY` the row inside the block (0 to 3), and `cb = XX - [0, 1, 1, 2][rb]` the column inside
   it (0 to 2). A block is 3 by 4 cells, 12 patterns.
2. A material has `np` by `nq` blocks: 1 by 1, 2 by 2 or 3 by 3. Its tiling repeats over `n` blocks
   a side, `n` the larger of its blocks a side and 2, and its period is one cell short of that:
   `Cp = 3 * n - 1` columns and `Rp = 4 * n - 1` rows, 5 by 7 for one block and for 2 by 2, 8 by 11
   for 3 by 3. Three materials repeat otherwise: `plaster 1x1` over 1 block (2 by 3), `mud 2x2` and
   `desertStone 3x3`, both 2 by 2 blocks, over 4 (11 by 15).
3. For cell `(c, r)`: `u = c mod Cp`, `v = r mod Rp`, `P = floor(u / 3) mod np`, `cb = u mod 3`,
   `Q = floor(v / 4) mod nq`, `rb = v mod 4`. The phase is absolute, from cell (0, 0).
4. Both triangles of a cell take the same pattern name (96.27% of the cells whose two triangles
   share a material with blocks).
5. A material without block patterns takes its first pattern.

Share of a material's triangles that hold exactly this pattern. The rule is project code
(`packages/editor/src/terrain/pattern-tile.ts`); the committed comparison
(`packages/app/test/real-content/maps/terrain-document.test.ts`) asserts only the total over the
corpus, and this table and the counts of maps below come from one run of the same comparison that
kept its per-material and per-map numbers:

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
| `desertBrown 3x3`, `snow buildable 2x2`, `desertStone underworld`, `desertStone oracle` | 1% to 4% |

The maps fall into two kinds, and the shares above are the mix of the two. 103 of the 179 maps hold
the rule's pattern on every triangle of a material with blocks, and 106 on at least 99%. 49 maps
hold it on under 5%, 42 of them campaign and tutorial maps: on those a cell's eastern neighbour
continues its block in about 59% of the pairs, so the ground is tiled in blocks, but the phase changes
from patch to patch, and no single phase per map and material does better (50.25% over all maps
against 49.45% for the phase of cell (0, 0), measured with the general period). 24 maps lie between.
Over all triangles of materials with blocks the rule matches 54.72% (13,624,449 triangles; per map
the median is 100%, the 10th percentile 2.85%, the lowest 1.05%). With the general period for
`mud 2x2` and `desertStone 3x3` it matched 49.45%, 2% to 3% on those two, the median map 82.17% and
33 maps at 95% or more. The four materials of the last row occur on no map of the first kind in
300 triangles or more, so nothing shows their period. The 12,165 triangles (0.08%) of single
patterns outside blocks (`meadow 01`, `mountain 01` and the like) cannot come out of the rule.

### The material lane and the brush stamp

The lane holds one material per vertex.

1. Import: a vertex takes the highest-priority material among its six triangles.
2. A triangle takes the lowest-priority material of its three corners.
3. A material ranks as its kind. Within a kind the order is a fixed order of names (reversing it
   moves the result from 99.68% to 99.67%). `plaster` and `lava` rank below every kind, void (`misc`)
   lowest; void ranked highest gives 99.55%.

A stamp at a vertex with material M:

1. The vertex takes M.
2. Each of its six neighbours that ranks below M takes M.
3. Every triangle with a changed corner takes the lowest-priority material of its corners.

The result is the same hexagon of six triangles for a high and a low material. Without step 2 a
single vertex of a high material changes no triangle.

A lane per triangle would reproduce every imported triangle, but it allows a low triangle whose
three corners all touch a higher kind. No pair covers three corners, so such a triangle cannot be
softened; original maps leave 1,143 of them with no overlay at all. The vertex lane cannot hold one,
and the 0.32% of triangles it does not reproduce are those places.

Ground kinds cannot name the materials. There are 19 of them, none for `plaster`, `lava` or void,
and one kind covers materials the game treats differently: `snow 2x2` (logic type 7) and
`snow buildable 2x2` (logic type 4), `sand 2x2` and `sandNosound 2x2`, the three `desertStone` sets.

### Rates

A boundary triangle is one with an overlay in the map or in the rule's answer. "Pooled" counts
triangles over all maps; the other columns are per map.

| What | Pooled | Min | 10th percentile | Median | Worst maps |
| --- | --- | --- | --- | --- | --- |
| Transitions, all triangles | 99.54% | 92.09% | 96.32% | 99.74% | |
| Transitions, boundary triangles (174 maps have any) | 97.43% of 2,662,858 | 2.69% | 67.83% | 98.64% | `boso_przez_swiat_sub2` 2.69%, `saga-campaign_04_02_sub1` 3.15%, `wonder-campaign_03_06_sub2` 26.68% |
| The same without void triangles | 98.62% of 2,630,835 | 20.59% | 91.84% | 99.07% | `saga-campaign_04_02_sub1` 20.59% (34 triangles), `wonder-campaign_03_06_sub2` 60.19%, `saga-campaign_04_01_sub3` 61.35% |
| The same, a doubled layer counted as a match | 99.45% | 20.59% | 95.59% | 99.72% | |
| Vertices whose six triangles differ in material | 20.62% | 2.80% | 12.39% | 21.05% | highest 44.36% |
| Material to vertex and back, all triangles | 99.68%, 46,766 wrong | 94.85% | 99.12% | 99.69% | `wonder-campaign_03_06_sub1` 94.85%, `saga-campaign_04_01_sub1` and `_sub2` 96.24% |
| The same, boundary triangles | 99.17% | 92.50% | 97.32% | 99.12% | `saga-campaign_04_01_sub1` 92.50% |
| Majority of six, majority of three, all triangles | 94.28%, 836,006 wrong | 85.68% | 91.27% | 94.28% | `wonder-campaign_03_06_sub1` 85.68% |
| The same, boundary triangles | 85.12% | 73.55% | 83.35% | 85.27% | |
| Pattern by position, triangles of materials with blocks | 54.72% | 1.05% | 2.85% | 100% | 49 maps under 5%, the campaign and tutorial maps among them |

Among maps with at least 2,000 land boundary triangles the lowest are `saracen_3_sub_3` at 86.32%
and `saracen_4_sub_3` at 89.81%; with doubled layers counted as matches they reach 99.78% and
99.80%. The majority rule ties at 590,686 vertices, 38.8% of those with mixed triangles.

Where the transition rule and the maps differ:

- **Overlays on void.** Maps disagree with themselves: 28,620 void triangles hold the overlay the
  rule would give without rule 2, 54,760 hold none. The rule gives none. The stored brightness is 0
  at every one of them, so the overlay does not show. This is the whole low tail of the boundary
  row. The earlier figure on 130 maps (median 98.62%, 70.8% at the 10th percentile, 2.7% at worst)
  counted the same way has the same shape, so it most likely has the same cause.
- **Doubled layers.** 21,815 triangles hold the same kind and mask in both layers. The rule gives
  one.
- **`DesertBrown` for `DesertBrown c`.** In 11 maps `desert c` patterns carry the records of the
  plain kind (2,136 triangles).
- **The row beside the frame.** Two cells from an edge the rule matches 88.8% of 20,655 land
  boundary triangles, three cells in 98.5%.
- The rest, about 1.4% of land boundary triangles, has no common cause.

### What recomputing looked like

A box of 20 by 20 cells was recomputed on five maps, the three lowest by boundary triangles among
them, and drawn by the game's terrain renderer beside the imported map. The pictures show game
content and are not kept here.

| Map | Changed pixels inside the box | What showed |
| --- | --- | --- |
| `boso_przez_swiat_sub2` | 0.17% | a strip of desert between void; the two pictures cannot be told apart, all 88 changed triangles are overlays on black void |
| `saga-campaign_04_02_sub1` | 2.15% | void and two scraps of rock; only the rock's texture moved |
| `wonder-campaign_03_06_sub2` | 30.9% | cobble and mountain in a cave; 552 of 800 triangles took another tile because the map is tiled at another phase; no seam at the box edge on cobble or rock |
| `saracen_3_sub_3` | 16.5% | desert with channels of dark cobble; the same layout, channels slightly wider where doubled overlays went; no seam |
| `magiczny_las` | 5.7% | meadow, mountain, dark meadow and a patch of stone; meadow and mountain unchanged, the stone patch re-tiled, single triangles on edges with the other record |

No pixel changed more than one cell outside a box. Further checks:

- Blobs of sand, dark meadow, shallow water, mud, meadow, stone and mountain painted onto three of
  the maps, with only the changed triangles rewritten, have edges like the imported ones around
  them: grass runs ragged onto sand and rock, rock onto water and mud.
- The same strokes stamped per triangle left a rhombus of cobble with hard edges where a stroke cut
  a channel. With the vertex stamp the channel ends soft.
- A 12 by 12 box of meadow re-tiled at another phase shows no seam at full size, so a painted area
  need not follow the phase of the imported ground beside it.

Painting over void left the new ground black where the stored brightness was 0: the probe did not
recompute brightness.

### What stays uncertain

- None of the rules is known to be the original's algorithm. The visual judgement above is one
  reviewer's, at 0.8 zoom with a few crops at full size.
- The place of plain `DesertBrown` is the weakest link of the priority list (89 to 0 below
  `DesertBrown a`, 2,590 to 166 above `mud`); its patterns cover 3,647 triangles.
- `Road` and `House` never occur as ground, and nothing orders `plaster` against `lava`.
- Rule 7 rests on about 95 triangles for and about 30 against.
- The frame of rule 1 is read off the data, and the row beside it matches less well.
- `snow buildable 2x2` and `desertBrown 3x3` get the general period, `desertStone oracle` and
  `desertStone underworld` the period of `desertStone 3x3`, all four without evidence.
- How the 49 maps that tile in patches choose a patch's phase is not known.
- Three maps name transition records the content lacks (`sand 3`, `sand 4`, `Trawa Jesien 1`,
  `Trawa Jesien 2`); 15 triangles use them.
