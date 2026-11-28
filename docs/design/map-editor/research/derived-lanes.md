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
| `embr` brightness | A weighted difference of three neighbouring heights on the staggered grid around neutral 127, compressed at both ends of the range; a cell next to a triangle of logic type 0 is black, which is the whole border fade. The coefficients are in MAP-FORMAT.md "Stored and computed lanes" | exact on 129, 99.85% on the last (983 cells in 15 rows above its bottom edge); on the 179 content maps exact on every cell |
| `lmpr` roughness | Floor of the mean `moveresistance` over the triangles of the node's own kind touching it; road nodes take 1, nodes no continent holds 0 | exact on 95 with the continents computed, 111 with the stored `lmco`; on the 179 content maps 99.995% of nodes, exact on 148 ("Roads" below) |
| `lmms` band | Distance, capped at 7, from the nearest node that is void, blocked, at a continent edge or beside one | exact on 109, at least 97.94% on the rest |
| `lmro` | Set where the `emmi` road lane is not zero | exact on 130; on all 180 `map.dat` files of the data pack too |
| `lmco` continents | The rule under "Continents" below | on the 179 content maps: same partition up to renumbering on 151, at least 98.97% of nodes on the rest; the ids themselves match on 91 (on these 130 files: 100 and 49) |
| `emt1..emt4` transitions | The rule in [MAP-GROUND.md](../../../formats/MAP-GROUND.md) | measured there on the 179 decoded maps of the content corpus, not on these 130 files |

What this settles:

- Brightness, roughness, the `lmms` band and the continent partition can be recomputed by the editor
  around an edit and will agree with what original maps already hold.
- The `emt` lane value's `v % 6` is a mask of which of the triangle's three corners the overlay
  covers (the pair table below), and maps use the first two records of a kind about equally with no
  pattern by position. `docs/formats/MAPDAT.md` holds the table.
- Continent ids and their anchor points in the original depend on the order the map was edited in,
  so only the partition is reproducible. No reader in the game needs the original ids ("Continents"
  below).

What stays open:

- The transition rule is a usable editor rule, not a confirmed description of how the original
  computes: see "What stays uncertain" below.
- The walk-sector tables, the `emm1` lane and the `lmlt` lane were not tested.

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

The ground and transition rules and their rates are in
[MAP-GROUND.md](../../../formats/MAP-GROUND.md).
