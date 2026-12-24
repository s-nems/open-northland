# Mission scripts (`mission.inc`)

Every map carries a trigger script: a list of `[MissionData]` sections, each pairing goal
conditions with result actions. The original engine evaluates the list every few seconds and fires
the results of every mission whose goals hold. Campaign intros, timed enemy waves, tributes, unlocks,
victory and defeat, weather, and sub-missions all run through this one mechanism.

This page records the format and the execution semantics needed to reimplement it. Evidence classes,
strongest first:

- **corpus**: read from the owned installation with the CulturesNation mod (the readable `.inc` files of
  118 map folders and the decoded scripts of 124 maps). Counts below come
  from that baseline.
- **docs**: the CulturesNation goal and result references shipped in the installation's `Tools/`
  folder (`goals list EN.pdf`, `result list EN.pdf`) and the editor manual.
- **reading**: the original's behavior as currently understood, not yet confirmed on the running
  original. A reading is a hypothesis until the running original confirms it; it names the
  mechanism to test, not a fact.
- **byte-level**: read from the owned copy's program bytes; exact for that build, not yet confirmed
  on the running original.
- **observation**: confirmed on the running original.

Constants and semantics are described as behavior; nothing here is copied from the original.

## Files and sections

A map folder's `map.ini` includes `mission.inc`, `staticobjects.inc`, `ai.inc`, `player.inc`, and
`misc.inc` (corpus), the last carrying the `[misc_humannames]`, `[misc_humangraphics]` and
`[misc_weather]` sections beside
the map's name, type and music. `WIELKA BITWA Z SARACENAMI` and `oasis_o_plenty` ship a flattened
`map.ini` that holds every section inline, `[StaticObjects]` included. Packed base-game maps carry
the same sections inside `map.cif`. Texts live in `text/<lang>/strings.ini`
(`[text] stringn <id> "..."`) and briefing pages in `text/<lang>/briefings/NNNN.hlt` with their
prose in a sibling `briefings.txt` (`[blockstart:N]` .. `[blockend:N]`).

One `[MissionData]` section is one mission. Its index is its position in the file, counted from
zero; every `ActivateMission`, `CheckMission`, and `SetVisible` argument is such an index (corpus,
reading). Keys (corpus; defaults are a reading):

| Key | Meaning | Default |
| --- | --- | --- |
| `debuginfo "<text>"` | editor name, kept to 30 characters | empty |
| `description <stringId>` | goal text shown in the mission window; the corpus writes `-1` for none and never writes `0`: a trigger without the line reads string 0, the map's first goal text | 0 |
| `active 0\|1` | active at load; an active mission takes the load counter (1) as its activation | 0 |
| `visible 0\|1` | listed in the mission window | 0 |
| `successfullif 0..3` | how many goals must hold: 0 all, 1 at least one, 2 at least half (rounded up), 3 none; any other value holds never | 0 |
| `goal "<Name>" args...` | one condition, repeated | none |
| `result "<Name>" args...` | one action, repeated, executed in file order | none |

Corpus size: 124 sidecars carrying 5,016 missions, 6,658 goal lines and 26,148 result lines. The
largest script (Walhalla) has 526 missions; a typical campaign map has 60 to 150. Every "Uses" count
below is over that same set.

## Tokens and parameter kinds

A goal or result line is an opcode name followed by positional tokens. The original reads exactly as
many tokens as the opcode takes; extra tokens are ignored and a missing token reads as
zero (reading; the corpus has `SetLandscape` lines with 5 to 8 tokens and the opcode takes 5).
Opcode matching ignores case (reading; the corpus mixes `explorearea` and `ExploreArea`). An
unknown opcode maps to index 0: goal `True` or result `None` (reading). Corpus misspellings such as
`setlandspace` and `missionmissionfailed` therefore load silently as no-ops or always-true goals.
A doubled closing quote leaves a bare `"` (`WIELKA INWAZJA` writes
`"hero_sword_BJARNI"" 112 163 100 33 7`). The parameter reader takes it for the start of a string,
which no number parameter accepts, and does not move past it, so that number parameter and every
number parameter after it read 0 and such a `SetHumanX` line spawns nobody (reading). A `sethuman` placement reads its
numbers with the integer reader, which steps over anything before the next digit or sign. A doubled
opening quote reads as an empty name instead: `WIELKA INWAZJA`'s `sethuman 3 "viking" ""soldier_bow_long"
299 52 0 0` names no `[jobtype]`, so it places a human of the undefined job 0, not an archer (reading).
Any `sethuman` tribe or job name no table holds reads as id 0 the same way, and such a human counts
as an adult man for the player-dead check. `oasis_o_plenty` relies on it: each seat's
`sethuman <seat> " " " "` line places an unseen, invulnerable man by its headquarters that keeps the
seat alive through the opening duel until the script swaps him for settlers. This build places only
the blank shape, an undrawn idle man of tribe 0, stored as a man of no people; every other unresolved
name is dropped (approximation).

Every parameter has a kind. A quoted name is resolved to an id for the kinds marked *name*; an
integer token is accepted for any kind, including name kinds (corpus: `EnableHouse 0 "viking" 41`
beside `AllowHouse 0 "viking" "work druid 01"`). Kind ids follow the original's own numbering (reading), the
descriptions match the docs.

| Kind | Meaning | Kind | Meaning |
| --- | --- | --- | --- |
| 1 | player id (0..19; 20 is the wild "player") | 20 | built flag (0 is a construction site; docs and reading) |
| 2 | second player id | 21 | mission index |
| 3 | tribe *name* | 22 | map id |
| 4 | job *name* | 24 | external AI flag id |
| 5 | vehicle type *name* | 25 | diplomacy state *name* (`friend`, `neutral`, `enemy`) |
| 6 | good *name* | 26 | sound id (`ATOMIC_ANIMATION_EVENT_SOUND_FX_TYPE_*` in `logicdefines.inc`) |
| 7 | amount | 27 | string id in the map's `strings.ini` |
| 8 | level | 28 | tribute slot (0..39) |
| 9 | range in map points | 29 | human behaviour flags (bitmask, see below) |
| 10 | human mission object id | 30 | captain flag |
| 11 | second human object id | 31 | campaign id |
| 12 | vehicle mission object id | 32 | boolean flag |
| 13 | second vehicle object id | 33 | cutscene replay flag |
| 14 | house or animal mission object id, each kind its own numbers | 34 | cutscene id (briefing page number) |
| 15 | house type *name* | 35 | seconds of game time |
| 16 | x (map point) | 36 | info line index or bit index |
| 17 | y (map point) | 37 | opcode-specific |
| 18 | landscape name, kept as text | | |
| 19 | house name, kept as text | | |

Coordinates are map points of the original's grid, the same unit as `staticobjects.inc`: the
half-cell nodes of the `2W x 2H` lattice that `TerrainEntities` already stores as `hx` and `hy`
(corpus, pipeline). Range tests use the original's hexagonal map-point distance: one step per row,
with a diagonal walk carrying one column per two rows for free, so the distance is
`rows + max(0, columns - floor(rows / 2))`. Over an odd row span one further column step is free, in
the direction the destination row's parity picks: odd rows sit half a node east, so the region a range
selects is a hexagon symmetric about its centre (reading, the same distance every range test uses).

## Mission object ids

Placed objects carry an id that goals and results address. The columns below are the corpus layout
and match the format the original itself writes when it exports a `[StaticObjects]` section (reading):

| Line | Columns |
| --- | --- |
| `sethouse` | `<player> "<house name>" <level> <built> <x> <y> <id>` |
| `sethuman` | `<player> "<tribe>" "<job>" <x> <y> <id> <behaviourFlags>` |
| `setvehicle` | `<player> "<tribe>" "<vehicle type>" <x> <y> <id>` |
| `setanimal` | `<player> "<species>" "<animal type>" <x> <y> <id> <behaviour>` |
| `setguide` | `<player> <x> <y>` |

An id is compared for equality with the unit's own, and 0 is the id of every unit never given one: a
human born in play, a unit the map places without an id, a house or vehicle built in play, livestock a
worker breeds and an animal from a chest; a wild newborn takes its leader's id and flags. No goal or
result filters by player, and none but `SelectHuman` tests for 0, so every line that names a group of
humans, vehicles, houses or animals reads id 0 as every unit of that kind never given an id, of every
player (reading). `SelectHuman` finds its human the same way and uses 0 only to choose between
selecting and following (row 63).
The four kinds number apart: a house and an animal of one id are unrelated. `RemoveHPsOfHousesInAreaX`
spares the houses whose id equals its own, so 0 spares every house without an id; `IsHumanInVehicle`
holds while every human of its group is aboard a vehicle of its vehicle group, an empty group included;
`SetHumanName` and `SelectHuman` act on the first match only. Here: a destroyed house leaves the map at
once, where the original keeps it as a collapsing ruin that `HousesDied` still counts, so that goal can
hold up to a collapse earlier (approximation).

A `setanimal`'s player is 20 for a wild herd; its second column is the species (the animal tribe the
extractor keeps) and its third the animal type, `adult_animal` throughout the corpus. A
run of `addgoods "<good>" <count>` after a `sethouse` or a `setvehicle` stocks what it just placed;
197 corpus lines stock a vehicle.

Corpus: 122 of the 124 maps place something, together 4,018 houses of which 772 carry an id (73
distinct values, `69` and `1000` to `1002` the most common), 35,279 settlers and 28,699 animals. In
the readable `staticobjects.inc` files, 4,578 of 34,650 `sethuman` lines carry an id (135 distinct,
`200` alone on 1,385 of them) and 21,730 carry a nonzero behaviour mask, against 47 of 592
`setvehicle` and 43 of 26,451 `setanimal` lines with an id; the 2,027 `setguide` lines have no id
column at all. Ids are not unique: one id names a group, and every lookup scans every entity
(reading), which is why a reimplementation wants an id-to-entities index. Ids are also assigned
at runtime by `SetHuman`, `SetHouse`, `SetAnimal`, `SetVehicle`, the `ChangeMissionId*` results, and,
as a side effect, by the `BuildHumans`, `BuildHouses`, and `BuildVehicles` goals.

## Placed families

Two more `[StaticObjects]` lines name two placed humans by the map points they were placed on (reading):

| Line | Columns |
| --- | --- |
| `marry` | `<woman x> <woman y> <man x> <man y>` |
| `childOfWoman` | `<child x> <child y> <woman x> <woman y>` |

Each line runs where it stands in the file, over the humans placed so far, so a hand-written map repeats
a `marry` after its second spouse's `sethuman`; the packed tutorial maps write them all after the
placements (corpus). Only the two named points are searched: `marry` takes the most recently placed
woman on its first point who may marry (an adult who is no soldier, hero or scout and is neither married
nor about to be) and the most recently placed such man on its second, with no player or tribe check, and
weds them at once. A line naming the man first weds no one. If the wife has a home, the couple settles:
a homeless husband joins her, one without a workplace takes her into his home, and one with a workplace
keeps whichever home lies nearer to it, his own on a tie; no move checks the home's capacity, and a
child of hers follows her. A homeless wife leaves both where they live.

`childOfWoman` takes the most recently placed non-adult without a mother on its first point and the most
recently placed female without a child on its second. The child becomes hers and, when she is married,
her husband's, and moves into her home.

Corpus: 30 `marry` lines on 9 maps and one `childOfWoman` (`tutorial_002`), together 26 couples.
`Mroczny_Swiat_sub1` writes `marry 54 59`, a single point holding a man, which weds no one;
`SARACEN_1`'s one line names the man first; `WIELKA INWAZJA` writes two lines before their husbands are
placed and repeats both after them.

The loader reads exactly these verbs, matched ignoring case: `sethouse`, `sethuman`, `setanimal`,
`setvehicle`, `setguide`, `addgoods`, `setproducedgood`, `attachtohouse`, `attachtovehicle`,
`moveintovehicle`, `setexpierence`, `marry` and `childOfWoman`; any other line is skipped (reading). The
corpus uses no other verb.

## Execution model

All of this section is a reading unless marked otherwise. What a map may rely on is the format's
[rule semantics](MAP-FORMAT.md#rule-semantics).

- Timing (byte-level): the game-time counter is set to 1 before the script loads and raised at the
  start of every tick; at the end of that tick the missions are evaluated when the counter is a
  multiple of 36, every 3 seconds at 12 ticks per second. Nothing else starts a pass: none runs on
  load, so the first pass comes 35 ticks into the map, and an opening briefing shows about three
  seconds in. A save carries the counter, so a loaded game continues it. Missions active at load
  carry activation 1, a mission never activated carries 0, and `TimeGone n` holds once the counter
  reaches `activation + 12 * n`, so a 2-second timer of a mission active at load fires on the first
  pass and a 3-second one on the second. Here: the script clock
  starts at 1 on the tick the script is enabled, the map's first live tick, and the pass runs before
  that tick's world systems, so a pass on clock `c` has seen `c - 1` ticks, as the original's has.
  A load pass also runs on clock 1, so the opening briefing shows as the map opens instead of three
  seconds in (a deliberate deviation); a mission it activates records clock 1 as well, and the cadence
  passes are unchanged.
- A pass clears the pending sub-mission flags, then visits missions in index order, skipping inactive
  ones. The active flag is read at each visit, and a satisfied mission's results run before the next
  mission is visited: a `DisableAll` in mission 12 leaves a satisfied mission 15 unvisited in that
  pass, and inactive until something re-activates it, while a lower-index mission has already fired.
  `DisableAll` and `DeactivateMission` do not stop the issuing mission's remaining results. Only a
  stop flag ends a pass early (`PlayCutscene` raises it, and our `PlayVideo`); the pass ends after that mission. After
  the loop the pending `EndSubMission` returns to the parent map, else a pending `StartSubMission`
  loads the sub map.
- One mission check evaluates every goal in order and stores each goal's current truth in the goal's
  done flag. Flags are not latched: a goal that stops holding clears its flag on the next check.
  `TimeGone` and `RandomTimeGone` are evaluated against the activation counter; every other goal runs
  through the evaluator described in the goals table.
- The count of true goals is judged by `successfullif`. On success the mission's active flag is
  cleared first, then every result executes in order, then the mission's "evaluated true" flag is
  set. That last flag is rewritten at every check and is not what `IsMissionDone` reads.
- Activation records the current counter only on the inactive-to-active transition. Activating an
  already active mission does not restart its timer. A mission may re-activate itself from its own
  results to loop (corpus: waves every N seconds). A mission never activated carries activation
  0, so a `CheckMission` probe of one reads its `TimeGone` as long since elapsed.
- `RandomTimeGone n` draws from the game's random generator, `n/2 + rand % (n/2)` under integer
  division (so `[n/2, 2 * (n/2))`, byte-level), and caches the draw in the goal record. The cache is cleared the moment the span elapses,
  not when the mission fires, so a goal held back by a second goal redraws on every later check. A
  reimplementation must draw from the simulation's seeded generator.
- A mission with no goals holds at once under `successfullif` 0, 2, and 3, and never under 1. A rule
  outside 0 to 3 never holds (byte-level; no corpus map writes one).
- `CheckMission n` evaluates mission `n`'s goals immediately (updating its goal flags), whatever its
  active flag, and reports its `successfullif` verdict without executing results or deactivating `n`. `IsMissionDone n` reads mission `n`'s stored goal
  flags and applies `n`'s own `successfullif` without re-evaluating, so it stays true after `n` fired
  until `n` is re-activated and checked again, and it is true for a never-checked mission whose rule is
  3 (no goals hold). `IfMissionIsActive n` reads the active flag.
- Implementation safety rule (not an original-game claim): a goal needing data the map lacks, or a
  recursive `CheckMission` cycle, has an unknown answer, distinct from false. A mission fires only
  when its `successfullif` is true for every possible answer to unknown goals. Thus one known true goal
  can satisfy `any`, but `none` cannot turn an unknown answer into success. Unknown goal indices are
  saved beside the last goal flags and retained by `IsMissionDone`; the field is omitted while every
  answer is known.
- `RemoveHumans` and `RemoveAnimals` raise a "silent removal" flag around the removal so the deaths do
  not count in the player statistics; `RemoveHumans` also skips the cadaver.
- Results that only affect presentation reach the display: open briefing, play a
  sound at a position, notification (won, lost), camera, selection, marker, explored area, player
  died, load and leave sub map, map point changed. For the reimplementation these are simulation
  events consumed by the app; the simulation never touches the display. What outlives the frame
  stays simulation state: the current briefing page, the info lines, a human's name.

## Goals

Index and name follow the original's numbering (reading). The goal reference shipped in the installation's
`Tools/` folder names the same 63 goals and gives each an example with the same number of arguments,
so the names and arities below are corroborated (docs); the semantics stay readings. Parameters list
kinds in order. A goal that counts what a player has (`BuildVehicles`, `BuildHumans`, `BuildHouses`,
`GoodsInVehicles`, `GoodsInHouses`, `GoodsGlobal`, `HumansWithHome`, `NumberOfSoldiers`,
`Population`, `HumanAttachedToWorkHouse`, `CheckNumberOfWildAnimals`, `NumberOfAnimals`,
`NumberOfAnimalsInArea`) compares as it counts, so an `amount` of 0 still needs one match
(for the goods goals, one house that carries the id or can hold the good). The area goods and house
goals, the near-point goals and the death tallies compare once after counting, so 0 holds there.

| # | Goal | Kind | Parameters | Holds when | Uses |
| --- | --- | --- | --- | --- | --- |
| 0 | `True` | `always` | | always | 265 |
| 1 | `BuildVehicles` | `vehicleCount` | 1, 5, 7, 12 | the player owns at least `amount` vehicles of the type; every match gets object id `arg4` (0 clears the id it carried). Here: 12345 leaves the ids as they are, as for `BuildHumans`; an imported line of 12345 is this approximation ([MAP-FOLDER.md](MAP-FOLDER.md) `keptGroups`) | 2 |
| 2 | `BuildHumans` | `personCount` | 1, 4, 7, 10 | the player has at least `amount` humans with the job; every match gets object id `arg4` (0 clears the id it carried) unless `arg4` is 12345 | 21 |
| 3 | `BuildHouses` | `buildingCount` | 1, 15, 7, 14 | the player owns at least `amount` finished houses of the type; every match gets object id `arg4` (0 clears the id it carried). Here: 12345 leaves the ids as they are, as for `BuildHumans`; an imported line of 12345 is this approximation ([MAP-FOLDER.md](MAP-FOLDER.md) `keptGroups`) | 165 |
| 4 | `GoodsInVehicles` | `goodsAmountInGroup` (vehicles) | 12, 6, 7 | vehicles with the id hold at least `amount` of the good in total, read under the hold's alias | 3 |
| 5 | `GoodsInHouses` | `goodsAmountInGroup` (buildings) | 14, 6, 7 | houses with the id hold at least `amount` of the good in total | 10 |
| 6 | `GoodsGlobal` | `goodsAmount` | 1, 6, 7 | the player's houses hold at least `amount` of the good as their own stock: everything a storage or a home shelves, of a workplace only what it makes, never its inputs | 11 |
| 7 | `FindPos` | `pointRevealed` | 1, 16, 17 | the map point has been explored by the player (player 16 or more: always). Here: every seat keeps an explored map; an imported line of player 16 or more is stored as `always` ([MAP-FOLDER.md](MAP-FOLDER.md) `exploredAtOnce`) | 23 |
| 8 | `FindHumans` | `groupRevealed` (people) | 1, 10 | any human with the id stands on a point explored by the player, a human aboard a vehicle counting where the vehicle stands | 0 |
| 9 | `FindVehicles` | `groupRevealed` (vehicles) | 1, 12 | as above for vehicles | 6 |
| 10 | `FindHouses` | `groupRevealed` (buildings) | 1, 14 | as above for houses | 0 |
| 11 | `FindPosByHumans` | `groupInArea` (people) | 10, 16, 17, 9 | any human with the id is within `range` of the point, a human aboard a vehicle counting where the vehicle stands | 589 |
| 12 | `FindPosByVehicles` | `groupInArea` (vehicles) | 12, 16, 17, 9 | as above for vehicles | 46 |
| 13 | `FindHumansByHumans` | `groupNear` (people, people) | 10, 11, 9 | any human with id A is within `range` of any human with id B | 20 |
| 14 | `FindHumansByVehicles` | `groupNear` (vehicles, people) | 12, 10, 9 | any vehicle with id A is within `range` of any human with id B | 0 |
| 15 | `FindVehiclesByVehicles` | `groupNear` (vehicles, vehicles) | 12, 13, 9 | vehicle-to-vehicle range test | 0 |
| 16 | `FindHousesByHumans` | `groupNear` (people, buildings) | 10, 14, 9 | any human with id A is within `range` of any house with id B | 0 |
| 17 | `FindHousesByVehicles` | `groupNear` (vehicles, buildings) | 12, 14, 9 | vehicle-to-house range test | 0 |
| 18 | `HumansDied` | `groupGone` (people) | 10 | no living human carries the id | 326 |
| 19 | `VehiclesDied` | `groupGone` (vehicles) | 12 | no vehicle carries the id | 1 |
| 20 | `HousesDied` | `groupGone` (buildings) | 14 | no house carries the id | 41 |
| 21 | `PlayerDied` | `seatDefeated` | 1 | the player's dead flag is set (see statistics) | 223 |
| 22 | `FindPosByPlayersMapMoveable` | `seatInArea` | 1, 16, 17, 9 | any human or vehicle of the player is within `range` of the point | 1135 |
| 23 | `BuildHouseOnContinent` | `buildingOnLand` | 1, 16, 17, 15 | the player has a finished house of the type whose anchor shares the authored continent of the point | 0 |
| 24 | `DiplomacyState` | `stanceIs` | 1, 2, 25 | the first player's stance toward the second equals the state | 83 |
| 25 | `HumansWithHome` | `housedCount` | 1, 7 | at least `amount` adult humans of the player live in a finished home | 5 |
| 26 | `NumberOfSoldiers` | `soldierCount` | 1, 7 | the player has at least `amount` soldiers | 17 |
| 27 | `DetectGuide` | `signpostInArea` | 1, 16, 17, 9 | the player has a standing signpost within `range` of the point. Here: live `Signpost` ownership and inclusive map-point hex distance, including authored and scout-built posts | 3 |
| 28 | `TimeGone` | `timePassed` | 35 | `seconds` of game time have passed since activation | 1529 |
| 29 | `CheckMission` | `ruleHolds` | 21 | mission `n`'s goals hold now (evaluated without firing) | 20 |
| 30 | `PayTribute` | `tributePaid` | 28 | the tribute slot is open and paid: fresh from `CreateTribute` with nothing demanded, or paid by its owner (reading) | 702 |
| 31 | `Population` | `inhabitantCount` | 1, 7 | the player has at least `amount` humans of any age | 71 |
| 32 | `PlayerSeen` | `seatMet` | 1, 2 | the first player has seen the second | 140 |
| 33 | `IsHumanInVehicle` | `peopleAboard` | 10, 12 | every human with the id is aboard a vehicle with the vehicle id; nobody with the id holds, so people id 0 holds only while every human without an id is aboard | 0 |
| 34 | `FindHumansByPlayersMM` | `seatNearPeople` | 10, 1, 9 | any human with the id has a human or vehicle of the player within `range` | 14 |
| 35 | `SoldiersDied` | `casualtyCount` (`soldiersLost`) | 1, 7 | at least `amount` soldiers of the player have died | 15 |
| 36 | `AnimalsDied` | `groupGone` (animals) | 14 | no animal carries the id | 10 |
| 37 | `PlayerAttackedByPlayer` | `seatAttacked` | 2, 1 | the first player has had a human damaged by the second (the victim's row, one direction) | 5 |
| 38 | `JobEnabled` | `professionDiscovered` | 1, 3, 4 | the job is enabled for the player's tribe | 34 |
| 39 | `GoodProduceable` | `goodProducible` | 1, 3, 6 | the good is produceable for the player's tribe | 150 |
| 40 | `NumberOfHumansDied` | `casualtyCount` (`peopleLost`) | 1, 7 | at least `amount` humans of the player have died | 118 |
| 41 | `FindAnimals` | `groupRevealed` (animals) | 1, 14 | any animal with the id stands on a point explored by the player | 8 |
| 42 | `NumberOfGoodsTraded` | `tradedGoodsAmount` | 1, 2, 7 | the first player's traders have taken at least `amount` goods aboard out of the second player's houses under a trade agreement: one per unit of the agreement's take good, the goods handed over not counted (byte-level) | 3 |
| 43 | `HumanAttachedToWorkHouse` | `workerCount` | 1, 4, 7 | at least `amount` humans of the player with the job are attached to a workplace | 17 |
| 44 | `CheckNumberOfWildAnimals` | `animalCount` (`'wild'`) | 3, 7 | at least `amount` ownerless animals of the species (zero still needs a match) | 0 |
| 45 | `RandomTimeGone` | `randomTimePassed` | 35 | a random `[n/2, n)` seconds have passed since activation; our `minSeconds` draws from `[minSeconds, n]` | 28 |
| 46 | `IfMissionIsActive` | `ruleActive` | 21 | mission `n` is active | 210 |
| 47 | `NumberOfAnimals` | `animalCount` | 1, 3, 7 | the player owns at least `amount` animals of the species; implemented against living animal groups | 8 |
| 48 | `NumberOfHumansKilled` | `casualtyCount` (`peopleKilled`) | 1, 7 | the player has killed at least `amount` humans (soldiers plus civilians) | 20 |
| 49 | `HumanIsOnContinent` | `peopleOnLand` | 10, 16, 17 | any human with the id shares the point's authored continent, using its carrier position when aboard | 0 |
| 50 | `IsMissionDone` | `ruleLastHeld` | 21 | mission `n`'s stored goal flags satisfy its rule | 325 |
| 51 | `NumberOfSoldiersNearPos` | `soldierCountInArea` | 1, 16, 17, 9, 7 | at least `amount` non-hero soldiers of the player within `range`, vehicle crews included | 24 |
| 52 | `NumberOfCivilainsNearPos` | `civilianCountInArea` | 1, 16, 17, 9, 7 | as above for civilians; a hero counts in neither | 14 |
| 53 | `ChestNearPos` | `chestInArea` | 16, 17, 9 | a still-closed wooden or magical chest lies within `range` of the point | 6 |
| 54 | `NumberOfGoodsInArea` | `goodsAmountInArea` | 1, 6, 7, 16, 17, 9 | goods on the ground plus the own stock (as `GoodsGlobal`) of the player's finished houses within `range` reach `amount` | 113 |
| 55 | `NumberOfHousesInArea` | `buildingCountInArea` | 1, 15, 7, 16, 17, 9 | the player has at least `amount` finished houses of the type within `range` | 33 |
| 56 | `NumberOfGoodsInHousesInArea` | `goodsAmountInBuildingsInArea` | 1, 6, 7, 16, 17, 9 | the own stock of the player's finished houses within `range` reaches `amount` | 8 |
| 57 | `NumberOfVehiclesInArea` | `vehicleCountInArea` | 1, 5, 7, 16, 17, 9 | the player has at least `amount` vehicles of the type within `range`; 0 holds | 4 |
| 58 | `NumberOfAnimalsInArea` | `animalCountInArea` | 1, 3, 7, 16, 17, 9 | the player has at least `amount` animals of the species within `range` | 11 |
| 59 | `CheckHumanJob` | `peopleHaveProfession` | 10, 4 | any human with the id has the job | 10 |
| 60 | `NumberOfGoodsInVehiclesInArea` | `goodsAmountInVehiclesInArea` | 1, 5, 6, 7, 16, 17, 9 | goods in the player's vehicles of the type within `range` reach `amount`; 0 holds | 0 |
| 61 | `IsAnyLandscapeOnPoint` | `objectAtPoint` | 16, 17 | the point is marked as holding a landscape, which a good lying there or a large landscape covering the point also satisfies. Here: a live landscape placement anchored on the point, when the map provides the mutable landscape catalog (approximation) | 0 |
| 62 | `IsLandscapePlayer10ConstructionSignOnPoint` | `constructionSignAtPoint` | 16, 17 | the landscape anchored exactly on the point is `player10 construction sign`, whoever laid it (byte-level). Construction sites draw their sign without laying it (reading), so only a map or script lays one. Here: a standing placement of it there, given the mutable landscape catalog | 30 |

Range tests use the original's hexagonal map-point distance. "Explored" is the per-player seen bit
of a map point, set once and never cleared (reading), which matches the classic map without fog of war.

A human aboard a vehicle, commander or passenger, has no map point of its own. The human goals that
measure a position (11, 13, 14, 16, 22, 34 and 49) find it where its vehicle stands. Goals 51 and 52
count the humans on the map, then add the commander and passengers aboard each of the player's
vehicles within `range`, counted at the vehicle by job and whoever owns them. Heroes need no
exception: the position goals treat them as any human, and goals 51 and 52 leave them out of both
counts wherever they stand. These are readings of original behavior, unconfirmed against the running
original.

## Results

Same conventions. The result reference corroborates 102 of the 103 names and every arity;
`SetMapAreaMarker` (101) is absent there and unused by the corpus. "Sim" marks results that change
simulation state; "app" marks results that only drive presentation and become events; "both" do some
of each.

| # | Result | Kind | Parameters | Effect | Layer | Uses |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | `None` | `nothing` | | nothing | | 306 |
| 1 | `SetHuman` | `spawnPeople` (`count` 1) | 1, 3, 4, 16, 17, 10, 29 | spawn one human at the point with the id and behaviour flags; a monster of the species the line names, holding no profession | sim | 2067 |
| 2 | `SetVehicle` | `spawnVehicle` | 1, 3, 5, 16, 17, 12, 30 | spawn a vehicle with the id; with the captain flag also spawn its commander of the type's `logiccommander` trade at the door, carrying the vehicle's id, attach and board it, and take the human back when either is refused ([VEHICLES.md](VEHICLES.md#map-scripts)) | sim | 154 |
| 3 | `SetHouse` | `spawnBuilding` | 1, 19, 8, 20, 16, 17, 14 | place a house of the named type at the nearest buildable spot within 12 points, finished when the built flag is set and as a construction site when it is 0, with the id; warns when no spot exists | sim | 30 |
| 4 | `SetLandscape` | `placeObject`, `placeChest` (a closed chest) | 16, 17, 18, 8, 32 | lay the named graphic at the point at the given size, replacing what is anchored there; size 0 clears the point, and the force flag skips the free-ground check (rules below) | both | 760 |
| 5 | `RemoveHumans` | `removeGroup` (people) | 10 | remove every human with the id, silently (no death statistics, no cadaver) | sim | 96 |
| 6 | `RemoveVehicles` | `removeGroup` (vehicles) | 12 | remove every vehicle with the id, no wreck and no spill; a crew steps onto a door on land | sim | 16 |
| 7 | `RemoveHouses` | `removeGroup` (buildings) | 14 | remove every house with the id | sim | 3 |
| 8 | `RemoveLandscape` | `removeObject` | 16, 17 | remove the live landscape at the point and its sprite | both | 446 |
| 9 | `PlayCutscene` | `showPage` | 34, 33 | open briefing page `NNNN.hlt` in the mission window and add it to the shown-page history; with the replay flag the page is also stored as the map's current briefing, which the window opens on from the tool button; raises the pass's stop flag; plays the briefing pop-up sound (reading). Here: the `missionCutscene` event, the `MissionBriefing` page, and the pass ends after this mission; a line of ours may name the one seat the page is for (below); the pop-up sound is not in the decoded bank | both | 1450 |
| 10 | `ActivateMission` | `switchOnRule` | 21 | set the active flag (records the activation counter on the transition) | sim | 4665 |
| 11 | `DeactivateMission` | `switchOffRule` | 21 | clear the active flag | sim | 1905 |
| 12 | `MissionWon` | `winMatch` | 1 | set the map's won flag, send the "won" message and the notification with the player; in multiplayer also notify the multiplayer goals. Here: the player's script verdict, announced like the skirmish rule's; on a multiplayer map it also raises the goal table's rows and plays its jingle at once, while the result window waits for the table's verdict at the next goal check, which does not repeat the jingle | both | 120 |
| 13 | `MissionFailed` | `loseMatch` | 1 | as above for "lost"; the player's dead flag stays clear and, here, its commands stay accepted (approximation) | both | 110 |
| 14 | `AllowMap` | `unlockMap` | 31, 22 | retain a campaign/map unlock and emit `missionCampaignUnlock` once per pair | both | 0 |
| 15 | `CloseMap` | none, not run | 31, 22 | lock a campaign map. Here: not run; no map is locked | | 0 |
| 16 | `ExploreArea` | `revealArea` | 1, 16, 17, 9 | reveal the hexagon of `range` map points around the point for the player, ring by ring, and the area of any house or landscape on a revealed point; `0 0 0 0` (any zero x, y, or range) reveals the whole map; a player at or above 16 explores nothing. Here: the fog mask's cells, set as fully visible as ground an own eye covers and kept so under every fog mode, for every player sharing the player's vision; nothing with fog off. A house anchor in the hexagon reveals its authored build-exclusion footprint; a landscape walk cell in it reveals that landscape's build area, without recursively revealing neighbouring objects. These trigger details remain unconfirmed against the running original | sim | 1412 |
| 17 | `Exit` | `endMap` | | leave the map (restart) | app | 70 |
| 18 | `SetExternalFlag` | `setSignal` | 1, 24, 32 | set or clear condition slot `n` (below 100) of the player's scripted AI, accepted only when that slot is an external-activate condition of its `ai.inc`; a seat without one drops it. Here: kept per player with no reader (see below) | sim | 67 |
| 19 | `SetDiplomacy` | `setStance` | 1, 2, 25 | set the first player's stance toward the second (one direction only, both slots in use), through any lock on the pair; the original sends a message unless the pair is hidden (`relationhide`) | sim | 632 |
| 20 | `SetVisible` | `setRuleVisible` | 21, 32 | show or hide mission `n` in the mission window | app | 506 |
| 21 | `ChangeHumanPlayerId` | `transferGroup` (people) | 10, 1 | hand every human with the id to the player, cut loose: out of its home, school, workplace and the site, road or wall it built on, a trader without its route, its family links cleared on both sides, and ordered out of a vehicle another player owns (here a ship at sea holds that order until it moors, approximation). A soldier or hero forgets its targets, takes the defend mode and may eat and sleep again (the map AI's prohibition does not carry over), as on every change of player. A walk it is on stands | sim | 266 |
| 22 | `ChangePlayerPlayerId` | `transferEverything` | 1, 2 | hand every vehicle, house, human, animal, and guide of the first player to the second; nobody is cut loose, a soldier or hero stands down as under `ChangeHumanPlayerId`, and an animal leaves its herd and farm | sim | 68 |
| 23 | `SendHuman` | `sendGroup` (people, to a point) | 10, 16, 17 | order every human with the id to walk to the nearest unblocked point; the walk is queued outright, so the signpost confinement a player's order obeys does not apply. Here (authored): each human walks to his own place around the point, seated as a player's group order seats a band but avoiding only standing fighters, and a fighter goes on an attack-move, fighting what he meets, unless the line is `peaceful`; a man whose order already leads into that formation, or a fighter fighting within it, keeps it, and a man the line adds takes a place nobody holds; a passenger of a moored ship or a standing land vehicle steps out at the door first; aboard a ship at sea the order is dropped for him without a note and nothing waits for landfall, and a moving land vehicle is stopped and his walk dropped (the original, unconfirmed against the running original); one whose detach is already held for the mooring walks on from the shore | sim | 521 |
| 24 | `SendVehicle` | `sendGroup` (vehicles, to a point) | 12, 16, 17 | order every vehicle with the id to drive there: the seat's goto, snapped within radius 9 on the vehicle's continent and refused like a click. It never docks or unloads by itself; on arrival a ship moors only when its commander is not aboard and land lies on its door ring ([VEHICLES.md](VEHICLES.md#ships-and-docking)) | sim | 49 |
| 25 | `DockVehicle` | `dockVehicles` | 12, 16, 17 | order every ship with the id to dock at the shore point: snap a blocked point to an open node on its terrain component within nine hexagon rings, then use the seat's dock order. The boundary is tested synthetically; the original's no-snap fallback remains unconfirmed (here, the authored point is retained) | sim | 30 |
| 26 | `PlaySound` | `playSound` | 26, 16, 17 | play the sound effect at the point; the id is an `ATOMIC_ANIMATION_EVENT_SOUND_FX_TYPE_*` value (`logicdefines.inc`), the sound bank's `logicSoundType` (reading of the corpus's 56, 58, 60 against the bank). The format names it by the define's tail (`LOGIC_SOUND_NAMES`); a code no define names (195, 254, 5663 in the corpus) is no sound and the line is left out. Here: the `missionSound` event, played by the audio director like an animation's cue. Ours beside it: `player` hears it alone (20 or absent: every player), no point plays it alike everywhere, and `recording`, the map's recording by its place among the map's recordings, plays in place of the id | app | 498 |
| 27 | `CreateTribute` | `openTribute` | 28, 1, 2, 27 | open tribute slot `n` from the first player to the second with the description string, over whatever the slot held; starts paid and empty (reading) | sim | 995 |
| 28 | `AddTributeGoods` | `addTributeGoods` | 28, 6, 7 | add to the slot's demand for the good or append a new one, up to 5 kinds, and mark the slot unpaid; skipped on a closed slot (reading) | sim | 1135 |
| 29 | `AllowJob` | `allowProfession` | 1, 3, 4 | allow the job for the player's tribe and refresh its humans | sim | 5 |
| 30 | `AllowHouse` | `allowHouseType` | 1, 3, 15 | allow the house type for the player's tribe | sim | 11 |
| 31 | `AddGoodsToHouses` | `addGoodsToGroup` (buildings) | 14, 6, 7 | add the amount to every house with the id that has a slot for the good, up to the slot's capacity (the original's write is not capped; a refill every pass would show stocks far past the slot) | sim | 459 |
| 32 | `StartSubMission` | `travelToMap` | 31, 22 | after the pass: resolve campaign/map pair, freeze and embed parent save, load a separate world | both | 46 |
| 33 | `EndSubMission` | `returnToMainMap` | | after the pass: validate and restore the embedded parent world | both | 42 |
| 34 | `ChangeVehiclesPlayerId` | `transferGroup` (vehicles) | 12, 1 | hand vehicles with the id to the player; the crews keep their owner and their seats | sim | 28 |
| 35 | `ChangeHousesPlayerId` | `transferGroup` (buildings) | 14, 1 | hand houses with the id to the player. Here (authored, the original's handling unverified): once the pass has run, a person a handed building still holds for another side is released: unbound from its work, tower post, home and shelter and stepped out; one on the building's side stays, so people the same pass hands along, in either order, keep their bindings | sim | 28 |
| 36 | `SetImportHumanFlag` | `setPeopleBehavior` (`['imported']`) | 10, 32 | set or clear behaviour bit 7 on humans with the id | sim | 8 |
| 37 | `EnableJob` | `discoverProfession` | 1, 3, 4 | enable the job for the player's tribe | sim | 21 |
| 38 | `EnableHouse` | `discoverHouseType` | 1, 3, 15 | enable the house type and its well, beehive or animal-farm goods; catalog-name bindings | sim | 75 |
| 39 | `DisableAll` | `switchOffAllRules` | | deactivate every mission | sim | 83 |
| 40 | `AddGoodsToVehicle` | `addGoodsToGroup` (vehicles) | 12, 6, 7 | on every vehicle with the id that can carry the good: book, stow and ask for the amount, each write clamped to the type's budget; with no carrier attached the stow first sets wanted to the new actual amount ([VEHICLES.md](VEHICLES.md#cargo)) | sim | 14 |
| 41 | `AddGoodsToAnyStock` | `addGoodsToStock` | 1, 6, 7 | fill the player's warehouses that store the good, spilling to the next until the amount is placed | sim | 29 |
| 42 | `AllowGood` | `allowGood` | 1, 3, 6 | allow the good for the player's tribe | sim | 34 |
| 43 | `EnableGood` | `discoverGood` | 1, 3, 6 | mark the good produceable for the player's tribe; the producing job is untouched (only a chest reward enables it) | sim | 101 |
| 44 | `ChangePlayerIdInArea` | `transferEverythingInArea` | 1, 2, 16, 17, 9 | hand everything of the first player within `range` to the second; its humans are cut loose as under `ChangeHumanPlayerId`, one aboard a vehicle counting where the vehicle stands, so a crew changes hands with its vehicle and keeps its seats; an animal leaves its herd and farm; a handed house releases the other side's people as under `ChangeHousesPlayerId` | sim | 134 |
| 45 | `SetDiplomacyNotChangeableFlag` | `setStanceLocked` | 1, 2, 32 | set or clear the pair's not-changeable flag in both directions (original behavior), which takes the diplomacy window's stance buttons away; this build's lock refuses a seat's `declareDiplomacy` | sim | 189 |
| 46 | `RemoveFXWaveLandscapeInArea` | `removeObjectsInArea` (`waves`) | 16, 17, 9 | remove the wave-group graphics within `range` (membership below) | both | 0 |
| 47 | `1 Open/0 CloseWallGate` | `setGateOpen` | 1, 16, 17, 32 | open or close the player's completed wall gate at the point; with no gate of that player exactly at the point nothing happens, without a search or an error. Here: the point may be the gate's anchor or any node its closed body blocks, and the swap takes the same transition a seat's own gate command does, so a close onto an occupied passage is refused and reported, where the original swaps the gate unconditionally (adaptation) | sim | 14 |
| 48 | `Mission quit and play video` | `endMapWithFilm` | 7 | retain the campaign-local movie sequence and emit `missionVideo`; host playback is separate | both | 0 |
| 49 | `SetPlayerBehaviourFlag` | `setSeatPeopleBehavior` | 1, 7, 32 | OR or clear the mask on every current human of the player | sim | 240 |
| 50 | `SetHumanBehaviourFlag` | `setPeopleBehavior` | 10, 7, 32 | OR or clear the mask on humans with the id | sim | 436 |
| 51 | `SetRandomChestOnRandomPos` | `dropChest` (`'anywhere'`) | 7 | choose a reward from the category mask, then try six random land points whose six neighbours are free and drop a wooden chest at the first that passes; mask 0, the empty category or six failed tries place nothing, silently and without a later retry | sim | 0 |
| 52 | `RemoveHumansNearPos` | `removePeopleInArea` | 16, 17, 9 | mark every human within `range` for removal | sim | 20 |
| 53 | `StopHumanByPlayerId` | `stopPeople` | 1 | stop every walking human of the player and reset its work target | sim | 45 |
| 54 | `SetAnimal` | `spawnAnimal` | 1, 3, 4, 16, 17, 14, 29 | spawn one animal with the id and the behaviour as its `setanimal` flags word (`ANIMAL_FLAG`), as a placed one carries it (reading). The job `baby_animal` (age `young`) spawns it young, on its species' `hitpoints_baby` pool, grown up 3600 ticks later as a farm-born calf is (approximation); any other job spawns it grown, and the format stores it as `adult` (`adult_animal`) | sim | 591 |
| 55 | `RemoveAnimals` | `removeGroup` (animals) | 14 | remove every animal with the id, silently | sim | 22 |
| 56 | `ChangeHumanObjectIdInArea` | `groupPeopleInArea` | 1, 16, 17, 9, 10 | give the player's humans within `range` the id | sim | 16 |
| 57 | `HealHumansInArea` | `healPeopleInArea` | 16, 17, 9 | set every human within `range` to full hit points | sim | 31 |
| 58 | `ClearTribute` | `withdrawTribute` | 28 | close the tribute slot; its data stays for a later `CreateTribute` to replace (reading) | sim | 818 |
| 59 | `SetGuiMarker` | `setScreenMarker` | 14, 16, 17 | move GUI marker slot 0 to 9 to the point; the origin clears the slot; the world cursor draws each set slot as six GUI-sheet bobs cycled every 150 ms in the player's palette (reading). Here: the `missionGuiMarker` event and the marker overlay | both | 20 |
| 60 | `SetHumanName` | `namePerson` | 10, 27 | name the first human with the id after the string in the map's own table (reading). Here: the `ScriptedName` component, resolved by the app in the player's language | both | 138 |
| 61 | `SetWeather` | `setWeather` | 16, 17, 9, 32, 7 | set the rain (flag 0) or snow (flag 1) density of every 10-point weather sector under the square of half-side `range` to `amount` times 100, clamped to 10000, where 0 clears it; the map's `[misc_weather]` `setrainrectangle`, `setsnowrectangle` and `setsandrectangle` write the same fields (reading). Here: the `missionWeather` event updates a 10-node sector field sampled at each visible particle, bilinearly between sector centres. Particle appearance remains project-tuned, not a reproduction of the original's pixels | both | 207 |
| 62 | `StartEarthQuake` | `startEarthquake` | 35 | shake the display until `seconds` have passed, with `earthquak.wav` (reading). Here: the `missionEarthquake` event and a camera jitter; the sound is not in the decoded bank | app | 122 |
| 63 | `SelectHuman` | `selectPerson` | 10, 32 | with id 0, select the first human without an id and, when that succeeded, follow it with the camera; with any other id, follow the first human with the id without selecting it; the flag is not read (reading). Here: the `missionSelectHuman` event selects for id 0 only, and the format stores no flag; the view follows the positioned human until it disappears, a script moves the camera, or the player moves or zooms the view. Exact interruption and hidden-human behavior remain unconfirmed against the running original | app | 7 |
| 64 | `AddGoodsToMapArea` | `addGoodsInArea` | 6, 7, 16, 17, 9, 32, 1 | drop goods on the ground, spiralling outward from the point until the amount is placed; with the flag, the player's finished house standing on a point takes its fill first | sim | 206 |
| 65 | `RemoveGoodsFromMapArea` | `removeGoodsInArea` | 6, 7, 16, 17, 9, 32, 1 | pick goods up the same way; with the flag, out of the player's houses' own stock first | sim | 31 |
| 66 | `ChangeMissionIdOfHumanInRange` | `groupPeopleInArea` | 1, 10, 16, 17, 9 | give the player's humans within `range` the id | sim | 39 |
| 67 | `ChangeMissionIdOfPlayer` | `groupPeopleOfSeat` | 1, 10 | give every human of the player the id | sim | 1 |
| 68 | `SetVertexColor` | `tintArea` (`landOnly` false) | 16, 17, 9, 7 | save a tint on the map cells within `range` and update the display (rules below) | both | 413 |
| 69 | `RemoveLandscapesInArea` | `removeObjectsInArea` (`all`, `range` + 1) | 16, 17, 9 | remove live landscape placements and their sprites strictly closer than `range` to the point (a range of 0 or 1 clears the point alone); the group removals below include the ring at `range` | both | 11 |
| 70 | `MoveUnitsInArea` | `teleportSeatFromArea` | 1, 16, 17, 9, 36, 37 | teleport up to 20 free humans and up to 20 vehicles of the player from within `range` of the first point to near the second, when the second lies farther than `range`; a vehicle riding a carrier stays. Here: vehicles are placed on the destination even when occupied, then each receives the ordinary move order; a missing commander can refuse that order without undoing the teleport. Not yet verified against the running original | sim | 346 |
| 71 | `SetHouseExtensionLevel` | `setBuildingLevel` | 14, 7 | remove up to 10 houses with the id and set each again on its anchor, finished at the new level, with the same owner and id; workers, residents and stock are lost. The level picks the type on the house's upgrade chain, or, for a wonder whose levels share one type, the drawn stage; a level the type does not reach fails the line. Original behavior, unconfirmed against the running original. Here: hitpoints and footprint stay per type, not per level | sim | 1 |
| 72 | `InfoClear` | `clearInfoLine` | 1, 36 | clear the player's info line `index` (0 to 4); player 20 or -1 clears every player's | sim | 202 |
| 73 | `InfoShowString` | `showInfoText` | 1, 36, 27 | show the string on the line; its `%d` prints a zero (reading) | sim | 112 |
| 74 | `InfoCountGoodsInArea` | `showInfoGoodsAmountInArea` | 1, 36, 27, 6, 16, 17, 9, 37 | show the string with a live count of the good on the ground, whoever dropped it, plus in the player's finished houses within `range`, in its first `%d`, and `extra` in its second (reading) | sim | 11 |
| 75 | `InfoCountHousesInArea` | `showInfoBuildingCountInArea` | 1, 36, 27, 15, 16, 17, 9, 37 | live count of the player's finished houses of the type within `range` | sim | 0 |
| 76 | `InfoCountHumenInArea` | `showInfoPersonCountInArea` | 1, 36, 27, 16, 17, 9, 37 | live count of the player's humans within `range`, civilians and soldiers | sim | 0 |
| 77 | `InfoCountSoldiersInArea` | `showInfoSoldierCountInArea` | 1, 36, 27, 16, 17, 9, 37 | live count of the player's soldiers within `range` | sim | 0 |
| 78 | `InfoCountAnimalsInArea` | `showInfoAnimalCountInArea` | 1, 36, 27, 3, 16, 17, 9, 37 | live count of the player's animals of the species within `range` | sim | 8 |
| 79 | `RemoveFXSmokeLandscapeInArea` | `removeObjectsInArea` (`smoke`) | 16, 17, 9 | remove the smoke-group graphics within `range` (membership below) | both | 1 |
| 80 | `ChangeAnimalPlayerIdInArea` | `transferAnimalsInArea` | 1, 3, 16, 17, 9, 7, 2 | hand up to `amount` (0: all, cap 50) animals of the species within `range` to the second player, each leaving its herd and farm | sim | 6 |
| 81 | `RemoveHPsOfHousesInArea` | `damageBuildingsInArea` (`except` `'none'`) | 1, 16, 17, 9, 7 | take `hp` from up to 100 houses of the player within `range` unless the house is indestructible; floor at zero | sim | 99 |
| 82 | `RemoveBlockerLandscapeInArea` | `removeObjectsInArea` (`blockers`) | 16, 17, 9 | remove `block` landscapes and their collision within `range` | both | 1 |
| 83 | `RemoveFX1LandscapeInArea` | `removeObjectsInArea` (`fogAndWaterfalls`) | 16, 17, 9 | remove the fog and waterfall graphics within `range` (membership below) | both | 1 |
| 84 | `RemoveFX2LandscapeInArea` | `removeObjectsInArea` (`fireAndSmoke`) | 16, 17, 9 | remove the fire and smoke graphics within `range` (membership below) | both | 1 |
| 85 | `SetCameraPosition` | `moveCamera` | 16, 17 | end any follow mode and set the display's wanted position to the point (reading). Here: the `missionCamera` event and an eased glide there | app | 197 |
| 86 | `SetHumanX` | `spawnPeople` | 1, 3, 4, 16, 17, 10, 29, 7 | `SetHuman` repeated `count` times | sim | 1371 |
| 87 | `RemoveHPsOfHousesInAreaX` | `damageBuildingsInArea` | 1, 16, 17, 9, 7, 14 | as 81, skipping houses with the id; id 0 skips every house without one | sim | 0 |
| 88 | `SetHouseOverlayState` | `setBuildingOverlay` | 14, 37, 32 | retain an explicit landscape-overlay slot override on every house with the id | both | 0 |
| 89 | `AttachHumanToVehicle` | `embarkPeople` | 10, 12 | the seat's attach order for every human with the id that the attach gate admits (same owner, allowed trade, free slot), on the first vehicle with the vehicle id | sim | 77 |
| 90 | `DetachHumanFromVehicle` | `disembarkPeople` | 10 | the seat's detach order for every rider with the id | sim | 74 |
| 91 | `SetHouseBuildForbiddenArea` | `setBuildBanInArea` | 16, 17, 9, 32 | forbid or allow building within `range` | sim | 150 |
| 92 | `MoveHuman` | `teleportPeople` | 10, 16, 17 | teleport up to 20 humans with the id, lowest entity first, to the point, then let them settle with a walk order; explores around the destination | sim | 166 |
| 93 | `SetHouseBehaviourFlag` | `setBuildingBehavior` | 14, 36, 32 | set or clear bit `index` on houses with the id | sim | 113 |
| 94 | `ChangeMissionIdOfVehiclesInRange` | `groupVehiclesInArea` | 1, 12, 16, 17, 9 | give the player's vehicles within `range` the id | sim | 0 |
| 95 | `RemoveVehiclesWithMissionId` | `removeVehiclesCapped` | 12, 32 | remove up to 50 vehicles with the id, and their crews first when the flag is set; the presentation callback the original stages around each is not mirrored (open) | sim | 0 |
| 96 | `SetImportLandscapeMarker` | `setStorySign` | 16, 17, 32 | place a kind-2 marker entity on the point, or with the flag clear free every kind-2 marker there (reading). The original draws a kind-2 marker as landscape `fx Marker` 60 px above its point (reading). Here: the `missionImportMarker` event and that landscape among the world's map objects | both | 0 |
| 97 | `SetVertexColorOnLand` | `tintArea` (`landOnly` true) | 16, 17, 9, 7 | `SetVertexColor` limited to land cells (rules below) | both | 17 |
| 98 | `ChangeMissionIdOfPlayersVehiclesOnContinent` | `groupVehiclesOnLand` | 1, 16, 17, 12 | give the player's vehicles standing on the continent of the point the id, a moored ship judged by its mooring point | sim | 0 |
| 99 | `ChangeMissionIdOfVehicles` | `regroupVehicles` | 12, 36 | renumber vehicles from one id to another | sim | 12 |
| 100 | `SetRandomChestOnPosition` | `dropChest` | 7, 16, 17 | choose a reward from the category mask and drop a wooden chest at the nearest free point on the same landmass, searching through radius 9 | sim | 41 |
| 101 | `SetMapAreaMarker` | `setAreaMarkers` (`plain`) | 16, 17, 9, 32, 36 | walk the hexagon ring `range` points out from the point, starting `range` steps north-west of it and turning east, south-east, south-west, west, north-west, north-east with `range` steps a side, and on every `index`th step of each side (the count restarts per side; a range or index of 0 reads as 1) place a kind-3 marker entity, or with the flag clear free the kind-3 markers there (reading). The original draws a kind-3 marker as landscape `player01 work extern 01`, the work flag (reading). Here: the `missionAreaMarkers` event with the ring's points and that landscape among the world's map objects | both | 0 |
| 102 | `SetMapAreaMarkerMagic` | `setAreaMarkers` (`magicCircle`) | 16, 17, 9, 32, 36 | as 101 with kind-4 markers, which the original draws as landscapes `fx fire incense`, `fx fire small`, `fx star` and `fx fog waterfall` stacked on the point (reading) | both | 7 |

### Lines of our own

Goals and results outside the original's tables, defined by their fields (`OwnGoalArgs`,
`OwnResultArgs`, `packages/data/src/missions/opcodes.ts`). The importer does not read them from an
original script. Any goal or result of a map of ours may also carry `live`: by parameter name, the
number it reads from the running map in place of the one it holds, and `at`, where each of its places
that moves stands now (`LiveParams`).

| Goal | Kind | Parameters | Holds | Layer |
| --- | --- | --- | --- | --- |
| `False` | `never` | none | never; editor maps and the importer ([MAP-FOLDER.md](MAP-FOLDER.md#the-script)) write it | sim |
| `CounterIs` | `counterIs` | counter, comparison, value | the script counter, by its index, is at least, at most or exactly the value; unknown for an index the script lacks | sim |
| `Chance` | `chance` | percent | one draw of the match's generator per judging, holding below the percent of 100 | sim |
| `HumansHealthAtMost`, `VehiclesHealthAtMost`, `HousesHealthAtMost` | `groupHealthAtMost` | 10, 12 or 14, percent, comparison | some living member with the id has at most the percent of its full hit points, or with `comparison` `below` less than it, read through the id index to the first; id 0 (the untagged units) of humans or houses walks that kind's store per check, as the other untagged-group goals do, and of vehicles the vehicle index's untagged list; an empty or dead group fails; a building still rising to its first level is no member | sim |
| `HumansCarryEquipment` | `peopleCarryEquipment` | 10, 6, every | some living human with the id carries the good in the slot its equip category names, any misc place for a misc good, or with `every` each living one does, read through the id index; id 0 (the untagged humans) walks the human store per check, as the other untagged-group goals do; a group with no living member fails, and so does a good no slot takes | sim |
| `DefenceDied` | `seatDefenceless` | 1 | the player owns no building whose type can raise defence mode (`canEnableDefenceMode`), walking its building roster to the first one; a foundation still rising is none yet, a building being upgraded still counts | sim |
| `PlayerHouseSeen` | `seatBuildingRevealed` | 1, 2 | some building of the second player, a construction site included, stands on a point the first player's own sight has reached, so unlike `FindHouses` terrain known from the start does not count; walks the second player's building roster to the first; with fog off any building holds | sim |
| `FindHousesByPlayersMM` | `seatNearBuildings` | 1, 2, 9 | a human or vehicle of the first player, a passenger where its carrier stands, is within `range` of a building of the second, a construction site included; the second player's buildings are indexed and the first's units walked to the first match | sim |
| `PeaceHolds` | `peaceHolds` | none | the peace time the lobby set for the match still lasts (`PeaceRules`); fails once it ended and in a match started without one, whatever the stances say | sim |
| `ButtonPressed` | `buttonPressed` | button, 1 | only in the pass the player's press of the button, by its index in the script's buttons, calls for (`runActPass`); never in a pass of the clock. The player presses only a button it holds shown and unlocked, once the button's `cooldownSeconds` passed since its last answered press and while the player's houses hold the button's `cost`. Where a mission fired in that pass, a `once` button leaves the player unless one of those missions showed it again, the wait starts, and the cost leaves the player's houses as a tribute is paid; a press no mission answered spends none of them | sim |
| `QuestionAnswered` | `questionAnswered` | question, answer, 1 | only in the pass the player's answer calls for (`runActPass`): the question by its index in the script's questions, the answer by its place among the question's answers, from 0; never in a pass of the clock. The answer closes the question first; an answer to a question the player does not have open is lost | sim |

Parameters of our own on any goal: `negated` turns a known answer round and leaves an unknown one
unknown, after the goal ran with all its judging effects. On `NumberOfHumansDied`, `SoldiersDied` and
`NumberOfHumansKilled`, `sinceActivation` subtracts the tally the goal's mission held at its last
activation, recorded then for those missions alone (`tallyBaselines` of the mission record); a mission
never activated counts from the start. On `RandomTimeGone`, `minSeconds` draws the span uniformly
over `[minSeconds, n]` seconds, both included, with one draw of the generator where the original
draw makes its own, cached and cleared as that draw is. On `RemoveHPsOfHousesInArea` and `RemoveHPsOfHousesInAreaX`,
`percent` takes that share of each house's full hit points, rounded up, instead of the points. On
`SendHuman`, `peaceful` walks a fighter as a civilian walks, so nobody attacks what he meets on the
way; the original's line carries no such parameter.

| Result | Kind | Parameters | Effect | Layer |
| --- | --- | --- | --- | --- |
| `EquipHumans` | `equipPeople` | 10, 6, share | put a fresh good in each living member's equip-class slot, replacing the old: grown non-heroes get what their trade may wear, heroes only carried goods working without needs, women and children nothing. A carried good takes the first free place or is lost. A weapon is taken up as at a store, so a soldier's class follows. With a share, each member who could take the good draws once from the match's generator, in member order, and gets it below the share; without one nobody draws. A person with the hero glow (bit 19) is left as he is. A slotless good reports `missionResultFailed` | sim |
| `ReplaceHumansWeapon` | `replacePeopleWeapon` | 10, 6, 6 | each living member whose weapon is the first good takes up a fresh second one as at a store, his class following it, his stance and its anchor kept; the old weapon is gone. A man posted to a tower keeps his weapon, so the tower's split between its bow classes holds, a hero keeps the arms of his class, and one with the hero glow keeps his. A good that is no weapon reports `missionResultFailed` | sim |
| `SetPlayerLootless` | `setSeatLootless` | 1, flag | while set, a fallen human of the player drops nothing of what he wore or carried; a player table, saved and hashed | sim |
| `SetHumansHitpoints` | `setPeopleMaxHitpoints` | 10, hit points | give each living grown member a life pool of his own of that many hit points, filled, as a person a map places with them starts; he heals up to it from then on. Babies and children keep their stage's pool | sim |
| `SetHumansScale` | `setPeopleScale` | 10, percent | draw each living grown member at that size, as a placed person's `scalePct`; 100 gives back his look's own size. Only the look and picking box change. Babies and children keep their stage's size | sim |
| `SetHumansFrostBlows` | `setPeopleFrostBlows` | 10, flag | give each living member chilling blows, as a placed person's `frostBlows`, or take them away: his damaging blows and shots add frost to what they hit by the share of its full hit points they take, as a carried frost amulet makes them, the two never adding up | sim |
| `ApplyEffectInArea`, `ApplyEffectToHumans` | `applyEffectInArea`, `applyEffectToPeople` | 1, 16, 17, 9, effect, percent; or 10, effect, percent | lay the effect on every living human of the player, of every player for 20, within `range`, or on each living member with the id. `frost` adds the percent of a full frost, rounded up to a frost point: it slows the body, freezes it solid once full and melts by itself. A human aboard a vehicle and one already frozen take none | sim |
| `SetHumansFightExperience` | `setPeopleFightExperience` | 10, points | set each living member's one fight counter to that many points of the full 100, as a placed person's `fight` experience; 0 takes it away. Heroes keep their own, as a map gives a placed hero none | sim |
| `SetCounter` | `setCounter` | counter, value | set the script counter to the value | sim |
| `AddToCounter` | `addToCounter` | counter, amount, operation | add the amount, of either sign, to the counter; with `operation` take it away, multiply or divide by it, rounding down, a division by 0 changing nothing; a result past the 32-bit range stops at its end | sim |
| `MovePlace` | `movePlace` | place, group, groupKind | put the script's place, by its index, where the group stands now; nothing while no member stands on the map | sim |
| `ShowInfoCounter` | `showInfoCounter` | 1, index, string, counter, extra | set an info line as `InfoShowString` does whose first `%d` prints the counter's live value, the second `extra` | both |
| `ActivateRandomMissions` | `switchOnRandomRules` | mission indexes, count | switch on `count` of the listed missions, each drawn once from the match's generator among those not drawn yet; a count of at least the list switches all on without a draw | sim |
| `RunMissionResults` | `runRuleActions` | mission index | run the mission's results at once, in place of the line, as results of the mission that fires: its goals unjudged, its active flag, activation and firing records untouched, and a last result switching the mission itself on, which a repeating mission ends with, left out. A mission whose results are running already, the firing one included, a run nesting more than 8 deep below the firing mission, a run past the pass's 1024th, and an index outside the script report `missionResultFailed` and run nothing | sim |
| `ShowInfoCountdown` | `showInfoCountdown` | 1, index, string, seconds | set an info line as `InfoShowString` does whose first `%t` prints the time left of the seconds from the tick it ran, as `mm:ss`; the line stores the tick it runs out on | both |
| `ShowNotice` | `showNotice` | 1, string, string or none | the `missionNotice` event: a centre-screen notice in the map's own words, title and optional second line, for the player or every player; nothing saved | app |
| `SetMapAreaMarkerFire` | `setAreaMarkers` (`fireCircle`) | 16, 17, 9, 32, 36 | as `SetMapAreaMarker`, each marker drawn as landscape `fx fire` on its point: a ring of fire. Like the original's markers it is only drawn: nothing is blocked, burnt or wounded | both |
| `HighlightControl`, `HighlightBuilding` | `highlightControl`, `highlightBuilding` | 1, interface control or house type, string or none | the `missionHighlight` event: the control, or the construction window's card of the house type, pulses for the player or every player while it is on screen, with the string in a bubble beside it. Kept with the game until cleared; set again for the same player and target it takes the new string | both |
| `HighlightHumans` | `highlightPeople` | 1, 10, string or none | the `missionHighlight` event for the humans carrying the id as it runs, at most 12: the GUI marker's arrows stand over each of them for the player or every player and follow them as they walk, with the string in a bubble over the first one on screen. Kept with the game until cleared, as `HighlightControl`; a later member of the group is not pointed at | both |
| `ClearHighlights` | `clearHighlights` | 1 | take away the highlights set for the player, or every highlight for every player (20); one set for every player stays when one player's are cleared | both |
| `PlayMusic` | `playMusic` | 1, music | the `missionMusic` event: the player, or every player, hears the music from now on, a piece of the original's, a recording of the map looping, or the map's own listed music again; kept with the game, a choice for every player taking each player's own away. With `once` the `missionMusicOnce` event instead: one pass of the music over what the player hears, which plays on after it, kept nowhere | both |
| `PlayVideo` | `playVideo` | 1, film | the `missionFilm` event: the player, or every player (20), watches the map's film by its place among the map's films, with its subtitles; the pass ends after this mission, as after `PlayCutscene`; kept nowhere. A player outside the table reports `missionResultFailed` | both |
| `ExploreAreaFor` | `revealAreaFor` | 1, 16, 17, 9, seconds | show the player, and every player sharing its vision, the cells within `range` of the point as fully visible, as ground an own eye covers, for the seconds; the vision system raises them again on each refresh until then, and under fog of war they fall back to explored after, unless an eye or `ExploreArea` still covers them. Unlike `ExploreArea` it reveals no house or landscape area beyond the hexagon. Nothing with fog off or for no seconds. The running reveals are kept with the game. A player outside the table reports `missionResultFailed` | sim |
| `LimitSight` | `limitSight` | 1, range | shrink the sight of every eye of the player, of every player for 20, people, buildings and vehicles alike, to at most `range` map points, an eye that sees less keeping its own, from the fog's next refresh; without `range` each eye sees as far as its own again. What the player explores at once around where a shot or a stone lands and a catch came from is limited alike. The player still sees what the eyes of every player sharing its vision see, and reveals still show. People on foot spot and attack enemies as far as before, unseen ones included; deck archers and war vehicles aim only at what the player sees, its people keep watch only for enemies it sees, and only enemies it sees keep it from building near them. Nothing with fog off. The limits are kept with the game. A player outside the table reports `missionResultFailed` | sim |
| `ShowButton`, `HideButton`, `LockButton`, `UnlockButton` | `showButton`, `hideButton`, `lockButton`, `unlockButton` | button, 1; `LockButton` also string or none | the player, or every player (20), holds the button shown or hidden, or locked, refusing a press with an optional reason, or unlocked. Whether a player holds a button shown and whether it is locked change apart: locking shows nothing and showing unlocks nothing, so a locked button the player does not hold stays hidden. A player starts with each button hidden, or shown where the script's button says `shownAtStart`, and unlocked. The `Buttons` player table, saved and hashed, and the `missionButtons` event, which only tells a reader to read `Simulation.shownButtons` again. A button the script lacks and a player outside the table are reported | sim |
| `AskQuestion`, `CloseQuestion` | `askQuestion`, `closeQuestion` | question, 1 | ask the player, or every player (20), the question, by its index in the script's questions, or take it back unanswered. It stays open for the player until the player answers it or `CloseQuestion` closes it; asking a question the player has open changes nothing, and a player may have several open, in the order asked. A computer player answers with the question's `computerAnswer` before the next pass of the clock, and leaves a question without one open. The `Questions` player table, saved and hashed, and the `missionQuestions` event, which only tells a reader to read `Simulation.openQuestions` again. A question the script lacks and a player outside the table are reported | sim |
| `FixCameraPosition` | `fixCamera` | 1, 16, 17, seconds | the `missionCameraHolds` event with every player's holds: the player's view, or every player's (20), glides to the point as on `SetCameraPosition` and stays there at its zoom, which no pan, zoom, minimap click or other camera result moves, until the first pass at least the seconds after, before its results run, or for 0 until `UnfixCameraPosition`; that pass sends the event again. A hold for every player takes each player's own away. Kept with the game. A player outside the table reports `missionResultFailed` | both |
| `UnfixCameraPosition` | `unfixCamera` | 1 | the `missionCameraHolds` event: give the player, or every player (20), the view back where it stands, a player's own release covering a hold for every player too. A player outside the table reports `missionResultFailed` | both |
| `SendAnimals` | `sendAnimals` | 14, 16, 17, 9 | bind every living wild animal with the id to the circle of `range` around the point, at least 3, as MAP-FORMAT.md "Rule semantics" 41 says: its birth, stay and work-center points move to the point, its stay range is at most the range and its stay and birth ranges together are the range, its grazing walks end inside the circle, and a walk under way that no fight or flight holds is cut at its next map point so it decides again at once. The binding is saved; an animal a player owns is not reached | sim |
| `SetAnimalsHoldPlace` | `setAnimalsHoldPlace` | 14, flag | make every living wild animal with the id stand on its own point, as a placed animal's `holdsPlace` and MAP-FORMAT.md "Rule semantics" 48 say, or let it roam again | sim |
| `SendHumanAlongRoute` | `sendGroup` (people, along a route) | 10, points, reverse, atEnd, peaceful | send every living human with the id through the points in order, or backwards, each on a march of his own, as MAP-FORMAT.md "Rule semantics" 43 says; with `peaceful` a fighter walks each leg as a civilian does | sim |
| `SendVehicleAlongRoute` | `sendGroup` (vehicles, along a route) | 12, points, reverse, atEnd, peaceful | send every vehicle with the id through the points in order, or backwards, each on a march of its own, as MAP-FORMAT.md "Rule semantics" 43 says; with `peaceful` a siege vehicle drives each leg as a plain goto | sim |
| `SetDarkness` | `setDarkness` | percent 0..100 | the `missionDarkness` event: the whole world's light falls for every player toward a full night, the percent of the way from the map's own light, fading over three game seconds; 0 lifts it. It never brightens a map already darker and changes no ground tint; at 100 the night lamps burn. Kept with the game until another line changes it | both |
| `DamageHumansInArea` | `damagePeopleInArea` | 1, 16, 17, 9, amount, percent | wound every living human of the player, of every player for 20, within `range` as a blow wounds: a healing draught he carries is drunk, and one at 0 dies through the reaper, counted in his player's deaths and nobody's kills. With `percent` the amount is that share of each one's full hit points, rounded up. Invulnerable humans and children are spared, as from a blow; one aboard a vehicle is not reached | sim |
| `DamageHumans` | `damagePeople` | 10, amount, percent | wound each living member as `DamageHumansInArea` wounds, with the same people spared | sim |
| `KillHumans` | `killPeople` | 10, 16, 17, 9, whole map | bring each living member within `range` of the point, found aboard a vehicle where it stands, or on the whole map, to 0 hit points: the reaper takes him at the end of the tick as one felled in a fight, with bones and dropped gear where he fell, counted in his player's deaths and nobody's kills. Nobody is spared: no healing draught is drunk, and invulnerable humans, children and humans aboard die too, one aboard leaving neither bones nor gear, as a crew lost with its ship | sim |
| `DressHumans` | `dressPeople` | 10, palettes | dress each living member in the `randompalette.ini` recipes, laid in order as a people group's `palettes` dress a placed member; none gives him his own look back. People who join the group later wear the group's own `palettes`, not the line's | sim |
| `HealHumansInAreaBy`, `HealHumans` | `healPeopleInAreaBy`, `healPeople` | 1, 16, 17, 9, amount, percent, beyond full; or 10, amount, percent, beyond full | give every living human of the player, of every player for 20, within `range`, or each living member, the hit points, or the share of his full ones rounded up, up to full; beyond full, up to the most a temple's blessing raises them to (the full ones and half again). A surplus he holds is never taken away; the area line does not reach a human aboard a vehicle | sim |
| `SetHumansBehaviourInArea` | `setPeopleBehaviorInArea` | 1, 16, 17, 9, mask, flag, seconds | set or clear the mask on every living human of the player, of every player for 20, within `range`, as `SetHumanBehaviourFlag` does without touching his id, a human aboard a vehicle not reached; 0 seconds holds for good, otherwise each bit the line changed goes back at the first pass at least that long after, so the time rounds up to the 3-second pass; overlapping lines follow MAP-FORMAT.md "Rule semantics" 37, and what is pending is saved and hashed | sim |
| `RepairHouses` | `repairBuildings` | 14, amount, percent | give each standing house with the id the hit points, or the share of its full ones rounded up, up to full | sim |
| `SetHousesHitpoints`, `SetVehiclesHitpoints` | `setBuildingHitpoints`, `setVehicleHitpoints` | 14 or 12, amount, percent | set each living house or vehicle with the id to the hit points, or the share of its full ones rounded down, kept between 1 and full | sim |
| `AddFishInArea` | `spawnFish` | 16, 17, 9, amount | fill the fish swarms within `range` up to 30 each, then lay new swarms of up to 30 on its water nodes without one, nearest the point first, while the world holds fewer than 500; land takes none | sim |
| `RemoveFishInArea` | `removeFishInArea` | 16, 17, 9 | empty every fish swarm within `range`, as fishing it out does | sim |
| `RemoveLandscapeTypeInArea` | `removeObjectType` | 16, 17, 9, landscape name, whole map | remove every standing placement of the named landscape within `range`, the ring at `range` included as in the group removals, or on the whole map, with its backing resource, leaving the map border standing as every removal does. A name the map's landscape catalog lacks reports `missionResultFailed` | both |
| `TurnHumansIntoAnimals` | `transformPeople` | 10, species | turn each living grown member of the `people` group into an animal of the species, or into a monster when the species is a monster species, in place, keeping its entity id, owner, mission object id, name, experience, equipment and durable bindings in a `StashedPerson`; the animal body has the species' full life pool, moves, fights and takes move, attack and stance orders as a controlled soldier, ignores signpost navigation limits, turns on and raises the alarm when struck, and counts as the seat's living adult man for match defeat. A person in animal form's needs are frozen at the last tick before the form and resume from there on return; his wife cannot take or continue a child order while he is an animal (a standing one waits as `husbandAway`). A monster body is a person of the monster species' tribe with no job, keeps `Person` and `Monster`, has the species' hit points. In either form he stays a member of his `people` group and one of his player's people for every other line, and no `animals` line reaches him; only the lines that change a person's body, clothes, gear or skill (`EquipHumans`, `ReplaceHumansWeapon`, `DressHumans`, `SetHumansHitpoints`, `SetHumansScale`, `SetHumansFrostBlows`, `SetHumansFightExperience`) pass him over. A member already transformed, a child, one aboard a vehicle, resting, garrisoned or sheltering is skipped; a species that is neither a monster species nor an animal tribe with hit points changes nobody | sim |
| `TurnAnimalsIntoHumans` | `transformPeople` (`form: 'ownForm'`) | 10 | return each living member of the same `people` group that is a person in animal or monster form to its stashed person in place, with its own name, experience, equipment, health and a stance whose anchor stands where it returned; its needs resume at the tick before the return without catching up over the time spent as an animal, and durable bindings whose house, spouse or flag is gone are dropped. Dead members are ignored | sim |

A counter write (`SetCounter`, `AddToCounter`) naming a counter outside the script reports
`missionResultFailed`, as does a notice, a highlight or a lootless switch for a player outside the table, a highlight of
a house type the content lacks or of a group nobody carries, a darkness outside 0..100, and a fish line on a world without terrain. `ShowInfoCounter` prints 0 for such a counter, and `ActivateRandomMissions` skips
a listed index outside the script, still spending its draw. The counters are saved and
hashed with the mission records.

Chest categories for 51 and 100 are a bitmask (docs): 1 soldiers, 2 tower, 4 catapult, 8 goods,
16 buildings, 32 empty (places nothing), 64 potions, 128 amulets, 256 wolves, 512 armours, 1024
lions. The category and reward draws are deterministic simulation RNG draws. Category 4 (chest row 91)
stands a catapult on the chest's node for the opener's player and tribe.

The corpus never uses goals 8, 10, 14, 15, 16, 17, 23, 33, 44, 49, 60, 61 and results 14, 15, 46,
48, 51, 75, 76, 77, 87, 88, 94, 95, 96, 98, 101. Twenty result opcodes cover 82 percent of all result
lines.

Eight opcode names in the corpus match no table entry, so the original runs them as `True` or `None`:
`NumberOfHumansNearPos` (12 goal lines, a goal the reference does not list either), `BuildHouse` (1),
and the results `MissionMissionFailed` (8), `DisableMission` (4), `SetLandspace` (4), `Disable All`
(3), `AddGoodsToHouse` (2) and one mangled `'ExploreArea"`. Case and spacing variants
(`timegone`, `EndSubmission`, `StartEarthQuake`) are not among them: matching ignores case.

### Kinds of the map format

A map document stores each line as its "Kind" above (`packages/map-format/src/script/line-kinds.ts`;
fields in [MAP-FORMAT.md "Typed lines"](MAP-FORMAT.md#typed-lines)). The editor's picker accepts
either name. A kind several goals or results share picks among them by what the brackets name: a
tally, a named form, an object class, a flag, a style or the kind of each group the line names, else
the line lowers to the unbracketed one. `groupNear` of a people group near a vehicles group lowers to
`FindHumansByVehicles` with its two groups the other way round.
`removeObjectsInArea` of `all` stores the circle the other removals clear and lowers its `range` one
wider, since its result clears strictly inside it. `ChangeHumanObjectIdInArea` and
`ChangeMissionIdOfHumanInRange` share `groupPeopleInArea`, which lowers as the first and is imported
from either. `placeChest` lowers to `SetLandscape` with its contents' number as the size, and a
`SetLandscape` line of a closed chest whose size the chest table names is imported as one.
`CloseMap` has no kind (`RESULTS_NOT_RUN`).

## Human behaviour flags

`sethuman`'s last column, `SetHuman`'s seventh parameter, and the two `*BehaviourFlag` results share
one 32-bit mask stored on the human (reading; the `SetImportHumanFlag` result sets bit 7, which pins
the encoding). Bits with a known effect (reading; each is a hypothesis to confirm on the original):

| Bit | Value | Effect |
| --- | --- | --- |
| 0 | 1 | needs never grow and are never serviced (the original sets it on player 0 in one game mode) |
| 1 | 2 | does not work: takes up no trade or larder work and stays put when idle instead of drifting back to its anchor |
| 2 | 4 | passive: a soldier does not retaliate when hit, a civilian does not flee |
| 3 | 8 | invulnerable: a hit-point event that would take life off is refused while healing still lands; animals ignore the human |
| 4 | 16 | user messages about the human are suppressed |
| 5 | 32 | not player-controllable: no command set, ignored by send-to; the scripted AI never lists it as a soldier |
| 6 | 64 | cannot change job |
| 7 | 128 | import marker: drawn over the human, and its name cannot be changed |
| 8 | 256 | unlimited walk range: a civilian walks anywhere, as a soldier or scout does, past the signpost confinement |
| 9 | 512 | walks at half speed |
| 11 | 2048 | earns no job experience |
| 12 | 4096 | shoes do not wear while walking; tools still wear, and barefoot food reserves are not protected |
| 13 | 8192 | aggressive target search; also hidden from animal aggression. This build reads the second half alone, and on a walk a script ordered a fighter with it takes up no wild animal that attacks nobody (authored: that walk is an attack-move here, a plain walk in the original) |
| 14 | 16384 | ghost: body and head drawn at half opacity, and it leaves no cadaver |
| 15 | 32768 | a hit does not spread to nearby units |
| 16 | 65536 | a weresnake or werewolf starts defensive instead of aggressive; every other human starts defensive anyway |
| 17 | 131072 | walks faster |
| 18 | 262144 | does not age: a baby or child keeps its age while the bit is set, and ages on from there once it clears |
| 19 | 524288 | drawn with the owner-coloured glow a hero wears, except on the Frankish heroine slot |

Bit 0 acts twice: urgent needs skip such a human, and animation events never change its four need
bars, so they neither fall nor refill.

Original behavior: bit 1 replaces the job a human would run with idling; it still shelters, eats,
sleeps, prays and follows orders. Approximations: a load it holds goes to a store first, where the
original drops it beside the human; a hauling cart it pulled is set down for another carrier; it seeks
no company on its own; and a vehicle's cargo hand keeps serving the hold.

Original behavior: bit 12 stops only shoe wear; a barefoot step checks bit 0 instead.

Authored: bit 6 keeps a soldier in the soldier band, not in one class. The band is one trade, so his
class still follows the weapon he takes up or lays down, and the builder assistant arms him like any
other bare-handed soldier.

Original behavior: bit 10 only skips repainting the human in its player's colours when the
renderer is asked to; play is unaffected, and this build ignores it. Bit 18 appears in mask 272507.
Bits 8, 10 and 18 are read from the original's behavior and not yet confirmed against the running
original; which event asks for that repaint is unknown. The original ORs 0x1800 plus bits 0 and 6
into every hero it creates, and bit 7 into all but the Frankish heroine.
Corpus masks: `sethuman` mostly 0, then 272507, 8315, 64; `SetPlayerBehaviourFlag` mostly 512,
131200, 16384, 8192; `SetHumanBehaviourFlag` mostly 32, 512, 33, 128, 8.

Houses keep their own mask; only bit 0 has a known effect: an indestructible house ignores weapon hits and
script damage (reading). No fighter picks one on its own and no computer player marches on one, while a
player's or a script's order still takes one on (approximation: the original's choice is not observed).
`SetHouseBehaviourFlag` takes a bit index, not a mask. The animal behaviour value is the animal's own
mask, kept whole and passed to its young: 1 its work centre never moves, 2 it never breeds, 4 it stays
within 5 map points of its stay point, 8 a blow takes none of its hitpoints (original behavior).

## Player state the goals read

Readings unless marked otherwise.

- **Humans died, soldiers died**: incremented per owner when a human is removed from the world, except
  during a script removal. Dying humans drop their carried good and worn equipment and leave a cadaver
  landscape unless bit 14 is set.
- **Humans killed**: two counters per player (soldiers, civilians), incremented for the attacker when
  a hit takes a victim below one hit point. Houses destroyed have a third counter that no goal reads.
- **Attacked by**: a hit on a human whose computed damage is above zero, shield or no shield, marks
  the attacker in the victim's row, one direction. The same hit escalates the
  victim's stance to enemy when the attacker already treats the victim as an enemy and the victim
  still treats the attacker as friend or neutral, with no regard to the not-changeable flag. This
  build keeps the row in `components/players/relations.ts`, written by the hit resolution.
- **Player dead**: every 125 ticks after tick 720, a player with no living adult male human is marked
  dead (with a message) unless `playerneverdies` is set in `[playermisc]`. The
  flag is permanent and turns off both of the player's AI handlers (unconfirmed against the owned
  build). `MissionFailed` does not set it. This build reads the match rule's dead flag.
- **Won, lost**: `MissionWon` and `MissionFailed` set one won and one lost flag for the whole map,
  not per player, and hand the player to the notification. This build records the verdict per player
  (`components/match.ts`), which the match outcome and the end-of-match panel read.
- **Seen**: every tick, each attached human, animal, vehicle and house of a player below 16 marks
  its owner as seen by every existing player whose explored bit is set on the map point under it (the
  once-set bit the explore goals read), with a first-sighting message. This build records the contact
  in the vision system's pass over its masks when the entity's cell is explored for the viewer, in
  sight or not, at the vision cadence rather than every tick, and reads everyone as seen with fog
  off (approximation).
- **Diplomacy**: a per-player matrix, one direction per entry; scripts issue both directions when
  they want symmetry (corpus). After `[playerdata]` loads, every pair of declared players still unset
  becomes neutral, and each player's own entry becomes self (original behavior), so seats a map never relates neither fight nor ally; map world assembly
  writes those rows (`withNeutralRosterPairs`), and a world without a roster keeps the sim's
  everyone-hostile default. `[playermisc]` rows flag a pair in both directions (original behavior,
  a missing second slot read as 0):
  `relationnotchangeable` sets the not-changeable flag, `relationhide` sets it and the hidden flag,
  `relationhidedetails` the no-details flag. The diplomacy window lists no hidden player, gives a
  no-details one no page, and shows a player's three stance buttons only for a pair without the
  not-changeable flag; the stance command and every other change ignore that flag, and a hidden pair
  gets no stance message. This build locks a pair
  (`components/players/relations.ts`) for the first two rows and for `SetDiplomacyNotChangeableFlag`, and
  refuses a locked pair at the seat's `declareDiplomacy` command rather than in the window alone.
  Its window drops a hidden player, and with it the messages about that player, and keeps a
  no-details player's readout but gives it no stance buttons, having no overview page to list it on.
- **Computer diplomacy**: a computer seat's strategic AI ends its turn with a look at one slot
  of 20, in turn (reading), so `AI_Disable`, `HAI_Disable`
  and a monster tribe silence it: a neutral seat turns enemy toward a player that holds it as enemy,
  and a friendly seat drops to the other's stance; an enemy seat never makes peace. It also turns a
  neutral seat enemy toward a player whose people stood in its villages on six looks in a row, which
  this build leaves out (`systems/computer-player/diplomacy.ts`).
- **External flags**: up to 100 condition slots on a seat's scripted AI; a slot takes a script's flag
  only when its `ai.inc` condition is the external-activate kind (see [AI data](#ai-data)). This build
  keeps the raised slots per player (`components/ai/flags.ts`), whatever the slot's kind, and the
  scripted program's `OnExternal` slots read them.
- **Allowed and enabled tables**: per player and tribe: 56 job, 66 good and 55 house-type slots,
  one byte each in an allowed table and an enabled table (produceable for goods). Allowed is the
  map's permission: the per-human update that opens a trade, a good or a house type for a settler
  (its experience or education permitting, or an AI seat) first requires the player's allowed byte,
  and `Allow*` writes it. Enabled is the tech-tree progress that update records once any settler of
  the player gained the ability, with a "new ability" message; `Enable*` writes it outright, a chest
  reward writes the produceable byte the same way, and `JobEnabled` and `GoodProduceable` read it.
  This build keeps script grants per player and tribe (`components/players/unlocks.ts`). Initial permissions
  come from `tribetypes.ini` `allowjob`, `allowhouse`, `allowgood`; map `[allowedthings]` overrides
  (`forbid*` / `allow*`) are saved in `MapPermissions`. Pack `Walhalla/player.inc` forbids the
  wooden spear for players 0-5, tribe 1; `StraznicyPolnocy/player.inc` forbids good 63. A `forbid*`
  line clears both bytes; an `allow*` line writes the enabled byte, for a job or good only when the
  tribe's own table allows the type (reading). This build reads an `allow*` line as a
  permission grant instead (approximation; no corpus map writes one). The `Allow*` results remove
  the restriction without granting progress. `Enable*` grants availability and leaves a ban in place: a forbidden
  type stays unusable however often a script enables it. A synthetic catalog without permission tables
  remains unrestricted. Unknown permission macros remain in the sidecar's `misc` instead of inventing an id.
  Building placement, upgrades, the profession picker and production use shared sim gates; disabled
  UI choices explain the restriction or prerequisite. The progression toggle lifts profession
  prerequisites and civilian XP gates, but not map permissions or military training requirements.
  Authored building attachments preserve their existing trade even if the building is not yet unlocked.
  Extracted catalogs now retain player discoveries and require all listed profession and product
  discoveries for new buildings. Individual XP or a completed school course gates a worker's new
  profession and products. A catalog without the technology table keeps the live-profession
  approximation. See
  [PROGRESSION.md](PROGRESSION.md) for rules, save conversion and remaining fidelity limits.
- **Explored**: a 16-bit per-map-point mask, one bit per player up to player 15. This build answers
  from its per-cell fog masks: explored everywhere with fog off, known terrain counting on a Recon
  map, a script reveal reading VISIBLE for good, and allies under the allied-vision rule reading one
  mask.

## AI data

The `[AIData]` section (`ai.inc` in the plaintext skin; the corpus spells the header both `AIData`
and `aidata`) configures the two AI layers every existing player owns. Readings unless marked otherwise:

- **Map AI** runs authored tasks and maintains the existing settlement. It runs only for a
  machine-controlled seat with `AiControl.mapAiEnabled`. `AI_Disable <player>` disables it and
  the autonomous computer player, while retaining machine-player identity. Each
  seat takes a turn every 60 ticks (seat `p` on tick `3p` of the round). Every turn it lists the
  seat's soldiers that man no workhouse and carry no [behaviour bit 5](#human-behaviour-flags), and
  a soldier joining the list gets the hold stance and its regenerate-in-world flag cleared, so it
  never starts a need task and never walks off to eat or sleep; on every twelfth turn it
  writes a full bar over every food and stamina bar of the seat's soldiers, heroes and vehicle
  commanders that has fallen below the critical mark (the refill walks the seat's soldiers and heroes),
  which is all that feeds a listed man; a civilian of the
  seat seeks food and sleep like anyone's. Needs themselves run for every human as
  [behaviour bit 0](#human-behaviour-flags) allows, and two rules of the human itself apply to every
  computer-type player, AI enabled or not: a need task that fails (nothing to eat within 40 nodes, no
  bed, no temple) writes the sated level over that need's bar, and no message the human raises
  reaches the player, so a computer seat shows no need icons. This build keeps all four: the list
  (its flag written over a posted garrison again, since this build's posting order lifts it) and the
  refill on the scripted AI's turn (`ai-shared/military/defence`, `systems/lifecycle/needs`),
  the reset in the needs drives and the silence in the HUD, for every seat carrying the `AiControl`
  marker, which `AI_Disable` leaves in place with both AI layers off.
- The **computer player** (the source format's HAI) independently plans the economy and army.
  `HAI_Disable <player>` clears its master permission, preserved as `computerDisabled` in content;
  it is not expanded into the current list of modules. `AI_Disable` is preserved as `allDisabled`.
  The `HAI_Disable{CollectResources,GuideBuild,HomeExpansion,Military,RoadBuild}` directives disable
  individual modules through `disabledComputerModules`. The indexed house build/upgrade variants
  are not extracted. Monster tribes have no autonomous computer player.

`systems/computer-player` owns autonomous strategy; `systems/map-ai` owns the map program and town
maintenance; `systems/ai-shared` owns common roster, cadence, soldier accounting and local defence.
`AiControl` identifies a machine-controlled player even with both decision sources disabled. Human
and idle lobby seats have no such identity; idle is therefore not identical to `AI_Disable`.
Reserved scenario seats use Map AI and respect authored control settings, including permission to
run the computer player. Map AI is not selectable on open slots. A Computer choice on an offered
seat enables supported autonomous modules and runs the seat's map program beside them, without its
authored control settings; Idle and, where allowed, None are the other choices.

Approximation: `HAI_DisableMilitary` stops autonomous targets, campaigns, recruitment and military
outfit publications while civilian modules, map tasks and local defence continue. On disabling a
controller, its pending decisions lose command authority, its recorded movement orders are released,
and an autonomous military campaign is retired rather than resumed on re-enable. Planner commands
carry `decisionSource` in replay and diagnostic logs: a computer module id, `map-ai`, or
`settlement-defence`.

Map conditions and one-shot tasks are evaluated even when autonomous military is enabled.
Approximation: explicit map tasks reserve their assigned soldiers before the computer player's
campaign and shared defence use the remainder. The implicit home guard and default position do not
reserve soldiers against autonomous military. This prevents competing controllers from repeatedly
redirecting the same soldier without assuming the original's exact allocation policy.

Corpus counts below are over the 121 mod maps that carry the section (91 author a program;
`//` comment lines occur). Brackets: map format names
([MAP-FORMAT.md "Computer seats"](MAP-FORMAT.md#computer-seats)). Positions are map points; a range
test holds strictly inside the range. Where a field is a player, 20 means any player. Readings:

| Line | Uses | Parameters after `<player>` |
| --- | --- | --- |
| `AI_UnitLimit`, `AI_MaxUnitLimit` (`civilians.target`, `civilians.cap`) | 280, 39 | `<n>`: the civilian men the scripted AI breeds towards (80 when unset), and the whole people it stops at (0 for none); read only by its breeding below, as `unitLimit` and `maxUnitLimit` |
| `AI_SoldiersDefaultPosition` (`idleArea`) | 248 | `<x> <y> <range>`: where the men no task takes stand; without one, or with one in the border band or on water, the seat's centre with range 15 |
| `AI_MainTask_Defend` (`defend`) | 962 | `<priority> <condition> <x> <y> <range> <min> <max>` |
| `AI_MainTask_Attack` (`attack`) | 41 | `<priority> <condition> <x> <y> <range> <min> <max> <rallyX> <rallyY> <stance>` |
| `AI_MainTask_CreateCreatures` (`spawnPeople`) | 237 | `<priority> <condition> <tribe> <job> <x> <y> <missionId> <count> <once>`: `count` humans of `tribe`/`job` at the point with behaviour mask 0, on every task recheck that finds the condition active, once only with `once`; this build places at most 500 a run |
| `AI_MainTask_ChangeDiplomacy` (`setStance`) | 0 | `<priority> <condition> <player> <state>` (1 friend, 2 neutral, 3 enemy), once |
| `AI_MainTask_SelfDestroyPlayer` (`disband`) | 0 | `<condition>`: frees every human of the seat, once, at priority 1 |
| `AI_MainTask_BuildHouse` (no kind) | 0 | `<priority> <condition> <houseType name> <n> <x> <y> <n>`, not extracted |
| `AI_MainTask_ClearTributes`, `BuildMilestone`, `AI_AddTribute`, `AI_SetTributeHireling` | 0 | recognized keywords, but the original ignores all of them |
| `AI_SetCondition_True` (`always`) | 22 | `<slot>` |
| `AI_SetCondition_OnTime` (`timeSinceStart`) | 1 | `<slot> <minutes>` (stored as `720 * minutes` ticks) |
| `AI_SetCondition_OnConditions` (`combined`) | 232 | `<slot> <flag> <mode> <slot>...` up to ten slots; mode 1 all of, 2 any of, 3 not the first, 4 either of the first two; any other mode never judges |
| `AI_SetCondition_OnConditionChangeDelayed` (`delayedChange`) | 1 | `<slot> <flag> <slot> <bool> <seconds>` (stored as `12 * seconds` ticks): holds that long after the named slot's activation (`bool` set) or deactivation, never before one |
| `AI_SetCondition_OnDiplomacyChange` (`stanceIs`) | 0 | `<slot> <flag> <from> <to> <state>` |
| `AI_SetCondition_OnCreatureInRange` (`someoneInArea`) | 59 | `<slot> <flag> <x> <y> <range> <player> <enemiesOnly> <soldiersOnly>`: a human, owned animal or vehicle of `player` (never the seat's own unless it names itself) inside the range |
| `AI_SetCondition_OnHouseInRange` (`buildingInArea`) | 314 | `<slot> <flag> <x> <y> <range> <player> <enemiesOnly> <houseType> <finishedOnly>`: a house of `player` (any but the seat's own for 20), of `houseType` unless 0 |
| `AI_SetCondition_OnPlayerSeen` (`seatMet`) | 0 | `<slot> <flag> <seer> <seen>`: the seer has met the seen |
| `AI_SetCondition_OnPlayerDead` (`seatDiedOut`) | 0 | `<slot> <player>`: no human left, judged only after tick 720 |
| `AI_SetCondition_OnNumberOfSoldiers` (`soldierCount`) | 143 | `<slot> <flag> <n> <player>`: the player's soldiers and heroes reach `n`, so `n` 0 holds at once; the import writes that line as `always`, and a player that is no seat as never holding |
| `AI_SetCondition_OnExternal` (`signalRaised`) | 36 | `<slot> <bool>`: the slot `SetExternalFlag` writes, starting as `bool` |
| `AI_SetCondition_OnTimer` (`timerCycle`) | 13 | `<slot> <delay> <on> <off>` in ticks: off for `delay` after the load, then on for `on` and off for `off` in turn |

The `<flag>` makes a slot sticky: once it has held it stays held. `True`, `OnTime` and
`OnPlayerDead` are always sticky, `OnExternal` and `OnTimer` never. A slot is judged on every turn
of the scripted AI, the two range scans on every tenth, and a turn repeats the pass while a slot
changed, ten passes at most. The first declaration of a slot wins; a slot at or past 100 is
refused.

Tasks are rechecked on the scripted AI's first turn and on every turn a condition changed. A task
whose condition slot holds gets its priority (slot 100000 always holds, 100001 never, and a slot at
or past 100 or left unset never); the one-shot kinds run in the recheck, and the Defend and Attack
tasks go to the soldier assignment. A seat that authored no task at all defends its centre (its
first storage building, else the mean of what it owns) with range 40 and no bounds.

The scripted AI lists the seat's soldiers and heroes that man no workhouse and carry no behaviour bit
5. On every second turn it hands them out: the active Defend and Attack tasks become groups (Attack
tasks on one point pool into a group that sums their priority and bounds and averages their rally
points), sorted by priority. A first pass serves the Attack groups and the Defend groups bounded on
both sides: each takes its priority's share of the men still free, at most its `max`, or none when
that is under its `min`; a second pass serves the rest from their share of the pooled priority. A
group takes the nearest men, preferring the ones already on it, then the armed and armoured; a hero
never takes an Attack. A man keeps his task until the task's condition drops; the men no task takes
hold the default position. On every turn it then orders them: a Defend post's man walks
back when farther than half the range (and more than 10) from the post and guards there; an Attack
band's man goes for the enemy house on the target, else to within half the range of it, unless the
band is regrouping, when he gathers within the group's regroup range of the rally point. A band is
the men the group took that pass; it regroups when fewer than a third of it (half, while
regrouping) stands within the range of the target and fewer than that stand within three times its
size (twice, while regrouping) of its foremost man, and a task recheck starts every band attacking
again; the regroup range is a third of the band. This build issues those walks as attack-moves and
sets the guard stance on arrival (the original sets it on assignment and anchors it at the post).
Shared raid defence leaves soldiers reserved by explicit map tasks under those tasks' control.
For a map-only settlement, responders stay within the defended camp’s radius. A per-tick leash
ends their pursuit when the threat leaves or dies and returns them to their saved starting position
without acquiring another chase. This local assignment survives save/load and yields to explicit
map orders. The autonomous computer player can mobilize its available army more widely. These
defence boundaries are approximations, not a claim of exact original tactical behavior.

The scripted AI also keeps up to 30 of the seat's vehicles. On every turn it attaches the nearest
listed soldier or hero within 20 map points to each one without a commander, and every vehicle,
since no map task takes one, looks 30 map points around where it stands and is sent at the nearest
enemy catapult, else soldier or hero, else defended house (a reading); a vehicle joining the list
gets the hold stance. Of the 537 catapults the decoded maps place, 516 have a soldier or hero of
their seat within 20 points, most within five. This build crews every catapult of the seat, with no
cap on how many, and only while the computer player's military module, which crews and parks its
own, is off. A crewed catapult keeps the hold stance at its spot instead of the turn's search: it
fires only at an enemy its band (8 to 24 map points for the catapult) reaches from the spot, never
drives after one, and once idle more than 4 points off the spot it drives back (project rule; the
original's search from wherever the catapult stands lets it drift after its targets).

Every radius below is a hex distance between map points, the radius itself included.

The scripted AI mans the seat's finished towers with one free soldier of each bow class the tower
offers a post for, and with every post while the tower is in defence mode. A blow on the seat puts
every finished tower within 40 points of it in defence mode and mans it at once; the mode drops on all
the seat's towers together 360 ticks after the seat's last blow. Each turn it walks the towers in turn
from the one after the last it manned, sending one man of each class out of a tower holding more than
it keeps, until one tower gains men, and takes only soldiers within 20 points. This build mans every
tower each decision, one man per tower a round so a short garrison spreads over all of them, takes the
nearest free archer it can reach for the peace posts and only one within 20 points for the extra ones,
and reads defence mode per tower as an enemy fighter inside its watch band, the extra men leaving once
none stands within a further margin (`ai-shared/military/defence/posts.ts`). A plan of our own format
replaces the one man of each class with the crew its `manTowers` task names, which the towers take
before any task's band (`map-ai/towers.ts`, MAP-FORMAT.md "Computer seats").

The scripted AI also keeps its town (this build: `systems/map-ai/town.ts`, `families.ts`, `rebuild.ts`;
walls are left to the ordinary foundation and builder rules; gates are handled by shared gate control,
each pass only while the strategic module owning that concern is off; the gates, which no module owns,
always):

- First turn: it remembers the seat's first 100 houses, its first 1000 wall points out from the seat's
  centre, and the first 50 gates of any player out from the centre, each as it stands, open or shut.
- Every turn: each remembered gate the seat holds is shut while an enemy stands within 40 points and
  opened once none does. It acts only when its remembered state flips: it opens any gate it remembers
  shut, one it found shut on its first turn included, and a gate shut behind its back stays shut until
  the next enemy comes and goes.
- Every third turn, while fewer than three of the seat's houses are unfinished: a site for each
  remembered house with no house of its upgrade line within 12 points, on a free spot within 12
  points, when no enemy stands within 40 points and one of the seat's civilians does. A tier without a
  construction cost is never raised.
- Every sixth turn: a wall site on each remembered wall point standing empty, at most 10 a pass, when
  no enemy stands within 40 points and one of the seat's people does; builders drawn from within 400
  points for them.
- Every sixth turn: 5 written over every stock slot of its finished warehouses, a fuller shelf cut down
  too; one man, the nearest within 80 points and retrained, for the first trade a finished house other
  than a home or tower employs nobody in; builders turned from men within 400 points, a site's full
  crew and 2 for a damaged house; the nearest homeless woman within 80 points moved into each home with
  a free family slot. A house with an enemy within 40 points is skipped.
- Every twelfth turn: every single woman sent to marry, and each married woman at home whose larder
  holds more than 2 `food_simple` bears a child while the seat's civilian men stay under
  `AI_UnitLimit` and its whole people under `AI_MaxUnitLimit`: a girl while the adult women number
  under a third of the civilian men, else a boy. A girl ends the pass.

This build departs from it here:

- A standing house answers for one remembered house, the one on its own anchor first, so a razed house
  among others of its line is raised again; a spot inside enemy tower fire is refused; the site is the
  highest tier at or below the remembered one the seat may place.
- Every open trade of every house is posted each pass, and every free family slot filled, where the
  original posts one man per house and houses one woman per home a pass.
- The men already in a trade are posted to it before builders are drawn, and a plain man goes before a
  builder and a builder before a craftsman of another trade, where the original takes the nearest man.
- A woman is housed only in a home of her tribe; marriages go out only as many as there are single men.
- Each finished workshop's recipe inputs are filled to capacity and its products cut to half their slot,
  so a craftsman always works; the original's workshops run on what the carriers haul.
- The gatherers' and fishers' posts stay open, since their holders would roam without a flag.
- Enemy vehicles are left out of the enemy tests, except the gates'.
- A gate shuts only for an enemy fighter off a tower post, not for every enemy adult, and while the
  enemy stays an open gate is shut again every turn, so a shut refused for someone standing in it is
  retried.
- Gates are taken out from the centre in order of distance, ties by entity, not ring by ring, and
  remembered as entities, not points: a gate cut anew where a remembered one fell is not watched.
- The handler remembers no walls or gates and orders no wall sites: a destroyed wall or gate leaves a
  foundation for the seat's ordinary builders to raise again, once no enemy is near, instead of a
  remembered wall point raised as a wall site.
- Not run here: builders for road plans, and the houses a mission result hands the seat joining its
  list.

## Tributes

A reading of the original's tributes, which the goal `PayTribute` and results 27, 28, and 58 drive.

- 40 slots (byte-level; the corpus addresses 0 to 39). A slot holds: active flag, paid flag, payer,
  receiver, description string id, and up to 5 demands (good, amount). `CreateTribute` initialises
  the slot as active and paid with no demands and the string id from the fourth parameter.
  `AddTributeGoods` adds to an existing demand or appends a new one and clears the paid flag; a sixth
  kind is dropped and leaves the slot as it was, paid flag included (byte-level). It is skipped on an
  inactive slot. `ClearTribute` clears the active flag and nothing else.
- No message, sound or notice accompanies opening, extending, paying or clearing a tribute
  (byte-level): the slot shows up in, and drops out of, the diplomacy window, and `PayTribute` reads it.
- Where it shows: the diplomacy window, under the selected player's tab, lists every active unpaid
  slot from the viewer to that player as one button: the description from the map's string table
  (`"<MISSION STRINGS NOT LOADED>"` without one), then each demand as `amount good (have "in stores")`,
  where "have" is the payer's warehouses and workplaces summed. The button is disabled unless the
  slot is payable, and pressing it sends the pay network command for the slot.
- Payable: the demand amounts are copied once, then every warehouse and workplace of the payer
  subtracts what it holds from each copy, counted like the goal counts (a workplace's product slots,
  never its inputs); the slot is payable when the running sums cover every demand, so several
  houses pay one slot together. Each demand reads a house's full stock, so two demands one house
  answers with the same stocked good both count it. A food demand is met by the first good of the
  same food class (simple or extra) the house stores, walking the food goods in id order
  (`food_simple` and `food_extra` first, then the dishes), so a warehouse pays bread out of its
  `food_simple` and a bakery out of its bread. Homes, towers and every other house type never count,
  and no technology or warehouse permission is checked: a payer with neither a warehouse nor a
  workplace can never pay a slot (byte-level).
- Paying takes goods out of a copy of the demands, house by house until every demand reaches zero:
  the first house of the headquarters type, then every warehouse in array order, then every
  workplace, each giving what it holds of what is still owed, so a payment can drain several houses
  although one held everything. Two demands sharing one stocked good share it as it drains, so a slot that
  read payable can fall short: the goods taken are gone and the slot stays unpaid. The slot's own
  demand amounts are untouched; only the paid flag is set. The receiver gets nothing (the goods
  vanish). The command does not check who sent it.
- `PayTribute n` holds when slot `n` is active and paid.
- This build keeps the table in `components/missions/tributes.ts`, pays it through the `payTribute` seat
  command (`systems/missions/tributes.ts`) and lists it in the diplomacy window, with the same rules
  and drain order: the first finished headquarters (the `headquarters` content id), then the other
  finished storages, then the finished workplaces, each group ascending by entity id; the food class
  is the dish table of `readviews/food.ts`. The seat command is admitted only for the slot's payer,
  and only while the slot is open, unpaid and payable, which every pay button the window offers is.
  The window lists a slot under a discovered roster player, which every corpus receiver is.

## Trade agreements

A reading of the original's trade agreements and trader work, which the goal `NumberOfGoodsTraded` reads.

- `[misc_tradeagreement]` in `misc.inc` holds `tradeagreement <houseId> <give> <n> <take> <m>` rows:
  at every house placed with mission object id `houseId`, a visiting trader hands over `n` of the
  `GOOD_TYPE_*` `give` for `m` of `take`. A row is kept for every house but one of a `human player`
  seat (the player types are `none`, `human player` and `ai player`), one entry per house the id
  stamps, and stops at 60 entries. The corpus authors 300 rows over 35 maps; a house can offer
  several, and most trade houses belong to ordinary computer seats.
- A trader (`jobtypes.ini` 25) commands a cart vehicle and holds a route of two houses
  (`AttachTradeHouse` / `DetachTradeHouse`), each with
  per-good import marks the player toggles, and one chosen agreement. At an own house before a
  foreign trip it unloads everything but the give good, then loads give goods while the cart keeps
  room for the take goods every aboard batch brings back and the house has spare above its minimum;
  at the foreign house it hands one batch over unit by unit, then loads the take goods, then repeats
  while another batch is aboard. A foreign house joins the route only while both players hold
  `friend` toward each other (original behavior); after that the agreement holds while the trader's
  player is `friend` toward the house's owner. Between two own houses the marks decide: a good marked at one house only
  is carried to it while the other house has stock above its minimum, a good both houses mark is
  balanced toward the house that is shorter of it, and cargo neither house marks is unloaded at the
  first house that stores it. With no mark on either house the original balances every good; this
  build moves nothing until the player sets a mark (owner's choice). A stop with nothing to move hands
  the turn to the other stop and the cart stays parked until that stop has a unit to move. The two
  stops are fixed slots: a new house takes the first free one, and a full route, which refuses a
  third house in the original, gives this build's new house the first slot (owner's choice). The
  panel's balance row marks a good at both own stops in one click, and every stop offers a mark for
  each good its house stores, held anywhere or not (owner's choice). This build also takes only an own
  house that keeps a stock, or another player's house that offers an agreement, and takes or reads no
  import mark on a route with a foreign stop, where the agreement alone decides (owner's choice). Which stop
  is foreign is read off the live owners, so a script's handover changes the rules a route runs under,
  and a route it leaves with two foreign stops trades nothing. Every unit
  loaded out of the foreign house adds one to the player's tally with the house's owner, which the
  goal compares.
- The trader works from his commanded cart, idling without one (reading). A cart over 5 hexagon
  steps from the house's work point drives to a move point within radius 20, else the trader
  detaches. He carries goods one unit at a time between house and hold.
  Deviation: he may also work on foot, one unit a trip, or with a pulled hauling cart by the door
  (`systems/trade/drive.ts`).
- The partner pays out of real stock: the trader's fetch fails at a shelf holding nothing, and he
  comes back for the goods he is owed without paying again (reading). A computer seat's houses of the
  storage main type hold it because its scripted handler writes 5 over every one of their stock
  slots on every sixth turn (`turn % 6 == 0`), a fuller shelf cut down too (reading). The corpus relies on it: most computer seats' trade houses are authored empty, the trade
  tutorial's among them, and no row pays out more than 5 a batch.
- This build registers the rows through the `addTradeAgreement` setup command
  (`components/trade.ts`), resolves the house by its mission object id at use, refuses a house of a
  human seat (a match participant without the `AiControl` marker) when a match is set up, and runs
  the trader through the planner's trade rung (`systems/trade/`). Owner's ruling: at every house
  carrying a map agreement the agreement itself pays the take goods and takes the give goods, whatever
  the house stores, banking the give goods on its shelf while it has room (a mission may count them)
  and dropping them otherwise; the original pays out of the house's stock, which the computer seat's
  handler refills. Owner's choices: the trader works
  the route on foot, a unit in its hands a trip, or with a hauling cart (VEHICLES.md "Hauling cart"),
  where the original's trader idles without a commanded cart; a hold too small for a whole exchange
  carries it over several trips, where the original waits for room; a stop the trader cannot reach is
  waited out for its failed-goal memo's span. Approximations: the load and unload clips at the
  house move the unit straight between the shelf and the hold, where the original carries each unit
  to the cart; the trader's hold write keeps the wanted amount on the actual one whatever crew
  is attached (`tradeVehicleStock`, see VEHICLES.md "Cargo"); a house's minimum
  stock is its recipe inputs; the request counters that rank the import-mark candidates are not kept,
  so the lowest good id goes first; a chosen agreement that stops holding is kept and waited on, where the original's merchant drops its choice. The table holds rows and
  resolves their houses live, so a row several houses carry costs one entry here and one per house there. The tally is `TradeLedger`,
  saved with the game; the diplomacy window prints it (`miscwindow` 360) at its foot for a player
  both sides hold as `friend`, the one case the original's window draws the line in (byte-level). Above
  that line the window lists what the selected player's houses trade, each agreement once
  (`Simulation.tradeOffersOf`), greyed out under a lock note while either side's stance is not
  `friend`, with the viewer's own declaration offered in place; authored, since the original names a
  tribe's agreements only in a trader's own window.

## On-screen info lines

Five lines per player, twenty players, plus broadcast (player 20 or -1 writes every existing player).
A line is cleared, a plain string, or a string with a live count (goods, houses, humans, soldiers,
animals in an area) substituted into the string's `%d` (reading). A counting line counts the units of
the player who reads it; a line of ours may name whose units it counts instead
([MAP-FORMAT.md](MAP-FORMAT.md) "Rule semantics" 16). Our `ShowInfoCounter` line prints a script
counter's live value there instead, and our `ShowInfoCountdown` line the time left until the tick it
stores at its `%t`, which the display counts on its own clock each second. The lines are logic state,
saved with the game.

The static window that draws them rebuilds its strings at most every two seconds, walks the local
player's five slots in order and packs the set ones top-down with no gap for a cleared one, prints
each through the same formatter with the count and the line's `extra` as its two arguments (a plain
string prints zeros), and right-aligns every line 8 px from the display's right edge, the first 4 px
from its top, 12 px apart, in white over a dark outline (reading). This build draws them at the same
inset and pitch in the HUD font, outline left out; the tally is re-read every two seconds (24 ticks),
as the original's window rebuilds its lines.

## Briefings and the mission window

`PlayCutscene id replay` opens `text/<lang>/briefings/<id as 4 digits>.hlt`, whose
`<include:$local$\briefings.txt,<label>,1>` splices in the prose, in the mission window on its
briefing tab (every id the corpus plays has its page) and adds
the id to the
shown-page history, which holds up to 50 distinct ids and drops the oldest past that; when `replay`
is set the id is also stored as the map's current briefing, the page the window opens on from the
tool button, and that page joins the history the same way. Once the history holds two pages the
briefing tab gains a previous and a next button at the ends of the row under the text, which walk
it (reading). The history is saved with the game, in the original and here.

A `showPage` line of ours may name a seat. Its page then opens, rings and joins the history for that
seat alone, and with `replay` it is that seat's current briefing until a page for every seat replaces
it. The pass still ends after the line's mission on every peer, so the script runs alike for every
seat. A viewer of no seat reads every seat's pages. This is how a multiplayer map briefs each player
apart: one rule with a `showPage` line per seat, which all run before the pass ends. A rule's
`objectiveSeat` does the same for the goals list.

A page lays its words out in lines (reading). A line ends at
a `\n` marker and, inside an include whose third argument is non-zero, at every line end of the block;
anywhere else a line end is a space, so the history book's `,0` blocks flow as paragraphs. A line is
its font's nominal size × 3/2 tall (font12: 18 px, fonthead16bld: 21 px) and a line ending with
nothing on it is an empty 20 px line, which gives the corpus its blank rows around headlines and
pictures. `<block:N>` aligns the lines that end after it: 0 left, 1 justified (while each gap stays
within 12 px), 2 centred (the page wrappers set it), 3 right. A `<picture:…>` sits centred on a row of
its own, 2 px taller than the picture. `<usericon:kind,a,b,c>` is inline like a word and draws a
bitmap: kind 1 is a live 280×220 view of
the map centred on half-cell node (a, b), kind 2 the same view centred 25 px above the first human
stamped with mission id `a`, kind 0 a 50×80 card of that human alone on a parchment fill with its
feet 20 px above the bottom, an empty card when no human carries the id; any other kind, or kind 2
for an id no human carries, draws nothing and leaves the line empty. The map view ignores the fog. The history book
draws no user icons. Here the mission book reads the lines into paragraphs, speech, pictures and
views and sets them as flowing text across two pages in the HUD's own face; a view keeps the live
map at the HUD's scale in the column's width, and a mat stands in for the frame the original draws
around the bitmap.

`<onscreencallback:kind,a,b>` draws nothing. Each argument is read on its own as the integer it starts
with. The first time the callback's line is drawn in the visible part of the text, it hands the window
its three integers, once per laid-out text (reading). The window keeps one pending callback, which each
one drawn overwrites, so of those drawn in one frame only the last counts, and it acts on that only on
the briefing tab. Kind 1000 centres the main display on half-cell node (a, b). Kinds 1001, 1002 and
1003 centre it on the mean position of the humans, vehicles or houses stamped with mission id `a`, of
every player: each coordinate's sum, kept in a signed 16-bit value, divided by the count and rounded
toward zero. A human inside a vehicle stands where the vehicle stands and a vehicle inside a ship
where the ship stands, except that what a moored ship carries stands at its mooring point; the moored
ship itself stands where it lies. Only the first of these acts per window.
A one-shot flag is cleared when the window is built and kept when a script plays a briefing into the
open window. A 1001 to 1003 that finds nobody spends the flag and moves nothing. Kind 2000 ignores the
flag, stops the window's sample and plays `<map>\SFX\<lang>\<a as 4 digits>.wav`, which no corpus map
ships (reading). The corpus opens a page with each callback of kind 1000 or 1001 (13,577 of kind 1001,
172 of kind 1000) and puts its 44 of kind 2000 after the page's header.

The goals tab lists every mission whose `visible` flag is set and whose `description` is not `-1`,
in script order, printing the string from the map's own table under the heading: with an `X` when
the mission's last check satisfied its `successfullif` rule, with an `o` when it is active, and with
no mark and dimmed when it is neither. A description starting with `@` prints without it, in black
rather than the list's colour (reading); this build strips the mark and sets the goal in the book's
accent ink. The
`visible` flag is the `SetVisible` result's; the satisfied flag is rewritten by every check. This
build also keeps `X` once the mission has fired, so a repeatable trigger that consumes its input
does not erase an earned completion mark (UI approximation). For map HUDs, an initially active,
visible mission with a description, only `True` goals under `all`/`any`/`half`, and either a
`PlayCutscene` result or no result at all (a goal text the map writes as its own trigger) is treated
as the map's overall objective: it stays open until the local player wins. This
is a UI approximation based on the readable opening-briefing pattern; it does not change script
execution or `IsMissionDone`. Later activated chapters and conditional goals retain their script
status. A visible overall objective replaces the generic skirmish goal text. A mission whose
`descriptionCounter` names a script counter (ours, a map document's `objectiveCounter`) prints the
counter's live value at the first `%d` of its description; one with `descriptionCountdown` (ours, a
map document's `objectiveCountdown`) prints the time left of those seconds since its activation at the
first `%t`. The status probe names the tick the countdown runs out on, so the list changes once a game
second and costs nothing between. A mission with `descriptionPlayer` (ours, a map document's
`objectiveSeat`) is listed in that player's goals alone; the rule itself runs alike for every seat.
The app-side page format is documented with the `.briefing.json` briefing document schema in
`packages/map-format/src/texts/briefing.ts`.

The markers (`SetGuiMarker`, the area and import markers) and weather squares are retained in a lazy
`MissionPresentation` singleton and restored into the view before its first frame. GUI slots replace
their previous marker. Ground markers keep one marker per point, and clearing any of them clears
what stands there (approximation: the original keeps and clears each kind on its own). Weather
regions retain write order, including zero-density clears, with repeated extents replacing their
earlier entry. A map's
`[misc_weather]` rectangles (`set<rain|snow|sand>rectangle <x1> <y1> <x2> <y2> <density>`, half-cell
nodes, raw density) are seeded into the singleton in file order while the world is built, so a later
`SetWeather` over the same extent wins; like the original, reversed corners are ordered and the
density is clamped to 10000. Sand comes only from these rows. The GUI markers draw as a screen
overlay at their points, the ground markers as map objects, so fog hides them on unexplored ground;
the renderer lays the weather squares onto the original's sector field (10 half-cell nodes per
sector, bilinear between sector centres).

Mission records also retain the first and last execution ticks and an execution count. Goal-only
`CheckMission` probes do not increment them, and later failed checks do not erase them. The optional
`?debug=missions` inspector lists the latest 100 executed missions; this records execution attempts,
not proof that every result succeeded. A record without these fields has not executed yet.

Fresh maps with scripts run them automatically and default to classic fog (black start, no fog of
war); an explicit fog override wins. A map with a roster declares every authored seat the lobby left
on the map as a match participant, idle claimable seats included, except `playerneverdies`
exemptions. It does so whatever decides the match, as the original's checks loop every slot in use.
A separate lazy `ScriptMatchRules` policy allows death checks even with one participant and leaves
victory to the script, avoiding an early skirmish victory while story objectives remain. Restores
preserve the saved rules. Changing the mission toggle during a running session does not reset its fog
or match rules. `?missions=off` disables scripts for diagnostics on a fresh map.
Campaign completion remains unaccepted; enabling scripts does not imply full opcode fidelity.

Scripted briefing history retains up to fifty distinct emitted pages in first-shown order, including
pages without the replay flag. It survives save/load and populates the window navigation; this records
delivery, not whether the player read the text.

## Human names

`misc.inc` may carry `[misc_humannames]` with `setname <humanId> <stringId>` rows. After the
`StaticObjects` placements load, each row names the first human carrying the mission object id
after the string in the map's table, the same way the `SetHumanName` result does; a row
naming an id no human carries does nothing (reading). Here the row becomes the settler's
`ScriptedName` at spawn and the app resolves the string in the player's language.

## Human looks

`[misc_humangraphics]` holds `setpalette <humanId> "<recipe>"` rows, 278 of them on 55 CnMod maps
(the 1.3.2 corpus). The name is a `randompalette.ini` `[RandomPalette]` recipe, matched ignoring case
(the maps write `Vik_WoMan_POW` and `Vik_WoMan_Pow` for one recipe); every corpus name resolves. After
the `StaticObjects` placements load, each row lays its recipe over the body and head palettes of every
human then carrying the mission object id, not only the first as `setname` does, rolling each band as
any recipe rolls. Rows for one id stack in file order, so a later recipe wins the bands it shares with
an earlier one (`Diamentowa_Dolina` dresses its hero with ten). An unknown name changes nothing. The
rows run once, at load: a human a script spawns later with the same id keeps its own look (reading). The
palette lives on the human, so a later job change or armor recipe goes over it rather than resetting
it (reading). One map (`SMOCZA_KRAINA`) writes a `setpalette` under `[misc_humannames]`, which reads
`setname` only, so that row does nothing.

## Mutable landscape and terrain

Scripted maps load a ground-only collision grid and a separate numeric landscape catalog. The app
joins `SetLandscape` text against `GfxLandscape.EditName` once, passing its positional `index` to the
sim. All 109 distinct authored names resolve in the baseline corpus. The source is the owned
`Data/engine2d/inis/landscapes/landscapes.cif`, decoded by
`packages/formats/src/ini/types/landscape.ts`; generated `landscapeGfx` carries the names,
footprints and indices. `Data/logic/landscapetypes.ini` provides logic classification. Effects and
`block` all have logic type 1 (`void`), so that classification cannot distinguish removal groups.

Each group removal matches the anchored placements of these exact names on every point within
`range` (original behavior). Every removal, a plain one included, leaves a landscape anchored in the
two-cell map border standing. The shipped `Tools/result list EN.pdf` disagrees for two groups: it lists
FX1 with small fire and smoke, and Smoke without small fire or land waves.

| Removal group | Exact graphic names |
| --- | --- |
| Blocker | `block` |
| Wave | `fx wave`, `fx wave land` |
| FX1 | `fx fog`, `fx fog waterfall`, `fx fog waterfall00`, `fx waterfall` |
| FX2 | `fx fire`, `fx fire 2`, `fx fire house 0`, `fx fire house 1`, `fx fire house 2`, `fx fire small`, `fx smoke` |
| Smoke | `fx smoke`, `fx fire`, `fx fire 2`, `fx fire small`, `fx wave land`, `fx fire incense`, `fx fog`, `fx fog waterfall`, `fx fog waterfall00`, `fx waterfall` |

Placement removals/additions, construction exclusions and tint colours persist in the
simulation save. Live resources own the lifetime of their associated landscape placement, so depletion
cannot restore a removed tree or mineral deposit. Changing a landscape updates collision and its
sprite; ordinary maps keep the existing collision path.

`SetLandscape point name size force` follows these rules (original behavior):

- An unknown name, a point in the two-cell map border, or a point a house, another graphic's attach
  point or one other, unidentified occupant kind holds, lays nothing.
- Size 0 clears the landscape anchored on the point.
- The logic type's `allowedoneverything`, `allowedonland` and `allowedonwater` must admit the
  point's ground and the ground under every node of the graphic's build area. A node is land when a
  triangle touching it can be walked, water when every triangle touching it is water, and neither
  otherwise; only `allowedoneverything` admits the latter.
- The size is read unsigned and capped at the lower of the graphic's `LogicMaximumValency` and the
  logic type's `maximumValency`, so a negative size lays the maximum.
- The same graphic at the same size already anchored on the point is left as it is.
- A graphic with a walk area at that size needs, without the force flag, a walk area that no build
  area covers, the build area of the placement being replaced included; it then clears every
  landscape anchored on its walk area. With the flag it skips both. A graphic without a walk area
  needs a point no walk area blocks, flag or not.
- A graphic with `LogicAdditionalAttachPointArea` lines (`dx dy run`, the same at every size) needs
  every such point on the map and free of houses, attach points and the unidentified kind, flag or
  not. It clears every landscape anchored on them and holds them until it is removed, so its own
  points refuse another graphic at its anchor; the shipped scripts swap trigger plates with a
  `RemoveLandscape` first.

The shipped scripts set the force flag on most lines. Chest sizes reach 96 although their
graphics have one frame state: the size cannot generally mean a frame number. On a closed chest's
graphic the size is the chest's type, a number of the chest table, as a map chest's level is; a
`placeChest` line names it.

`SetVertexColor point range index` stores one palette index per map cell. The point's cell takes it,
and so do `range >> 1` less one rings of cells around it, clipped to the map; the index is the low
byte of the value. `SetVertexColorOnLand` skips a cell in the two-cell map border and a cell whose
own node is not land (original behavior). The index points into the owned
`Data/engine2d/bin/palettes/misc/vertexcolors.pcx`. A map of our format writes the colour instead
(`tintArea`, [MAP-FORMAT.md](MAP-FORMAT.md)), conversion taking each index's colour from that table
(`vertexPalette` of the IR), and the sim stores the colour's 24 bits per cell. The ground multiplies
its lit colour by each channel / 128,
clamped to 255, and shades each triangle between the colours of its three corner cells (original
behavior). [SCRIPT-TINTS.md](SCRIPT-TINTS.md) covers how the shipped maps use it and how the scene
draws it.

## Campaign command state

`HumanIsOnContinent` and `BuildHouseOnContinent` compare the authored `lmco` node labels, which
can differ from navigation connectivity. The house must be finished and owned by the named player;
its anchor selects the continent. The human uses its carrier position when aboard, including a
moored ship's entry point. These semantics are a reading of original behavior, not yet confirmed
against the running original. Maps without the authored lane use static movement components as an
approximation. An out-of-bounds point never matches; missing terrain leaves the goal unknown.
`CheckNumberOfWildAnimals` counts ownerless wildlife of the requested species, not people or claimed
livestock, through the same count threshold as `NumberOfAnimals`.

`AllowMap` retains distinct numeric campaign/map pairs in `MissionCampaign`; a duplicate does not
emit another `missionCampaignUnlock`. `Mission quit and play video` retains the sequence there and
emits `missionVideo` on each request. It does not discard later results or triggers in the same pass.
Both outputs survive save/load; loading does not re-emit them. A host must read retained state on
restore as well as live events, scope identifiers to the source pack, persist unlocks outside a
single world (including child worlds), and resolve the film for that pack and locale. Campaign
scripts follow `MissionWon` with their won page, their `AllowMap` some seconds later and `Exit`, so
on a campaign map a victory opens no result panel and the script's `Exit` leaves the map even after
a verdict. Movies stop the worker at the requesting tick boundary; restoring a pending movie replays
it. The app owns the campaign screen, film playback and progress persistence; the manifest format
(`campaigns-index.json`) is in [DATA-FORMAT.md](../DATA-FORMAT.md#campaign-manifest). A mission
launch is `?map=<id>&missions=on&lang=<language>`, plus `tribe=<id>` when the person picks a
civilization for their own seat; map AIs keep theirs, sub-missions keep the choice, and a save
replays the civilization its own entry names. What the script hands that seat follows
[the seat rule](#seats-played-as-another-civilization).

`SetHouseOverlayState` writes the house landscape overlay slots of every house with the authored
object id. Slots 0 through 9 retain independent true/false overrides; a missing slot is off. Other
slot numbers are ignored. The ten-slot bound is a reading of original behavior, not confirmed against
the running original. The overrides are saved, hashed and exposed through snapshots. The
`gfxoverlaylandscape` rows bind each slot to named landscape frames and pixel offsets at the house's
level; the renderer draws enabled slots over the completed building body, preserving the frozen mask
in fog. Animated overlays use the existing two-tick frame cadence, an approximation, and do not
reproduce individual landscape timing or shadows. Repeated identical writes do not invalidate a
component.

## Seats played as another civilization

A session may play a seat as another civilization than the roster row authors (`tribe=`, `tribes=`,
a lobby choice). That seat's authored people become the chosen people, and so does everything of the
authored people the script will hand it. Things of another people stay that people: a scenario that
gives a viking seat saracen allies keeps them saracen, and a seat's own authored franks stay franks.
A hero keeps his people, a monster or an animal its kind; a vehicle takes the chosen people. A house
of the authored people's set takes the chosen set's default look for its type; walls, wonders and types
the chosen set lacks keep their look. A soldier becomes the chosen people's soldier of the same class.
The dragon a map places as a byzantine wooden spearman is a monster, so it stays a dragon. A house a
handover delivers keeps its look when the two looks stand on different cells; the seat's own houses
and spawns are placed fresh. A thing a re-tribed seat hands another keeps its giver's choice. Other
seats keep their people, except a seat handed whole, whose roster row takes the chosen people when
it was authored as the same people, so what it raises reaches the seat as the chosen people too. This is our rule; the original has no civilization choice for a map.

A person stored without a tribe is of his seat's people and follows the seat's choice. One who names
a tribe, a hero, a man of no people and a monster are pinned and keep their people
(`Settler.membership`; a newborn takes his mother's). What a script hands a re-tribed seat moves when
its tribe is that seat's authored tribe, pinned or not.

The world build reads every result line of the script, whether or not it can fire, and moves what
will reach a re-tribed seat before tick 0:

- a seat `ChangePlayerPlayerId` hands to it whole, followed through chains of seats handed on, unless
  another person plays that seat;
- humans, houses and vehicles whose mission id `ChangeHumanPlayerId`, `ChangeHousesPlayerId` or
  `ChangeVehiclesPlayerId` hands to such a seat, including vehicle ids `ChangeMissionIdOfVehicles`
  renumbers onto a handed one;
- a seat's things standing in a `ChangePlayerIdInArea` area, and its humans or vehicles in an area
  whose id-stamping line (`ChangeHumanObjectIdInArea`, `ChangeMissionIdOfHumanInRange`,
  `ChangeMissionIdOfVehiclesInRange`) gives them a handed id; `ChangeMissionIdOfPlayer` and
  `ChangeMissionIdOfPlayersVehiclesOnContinent` count every human or vehicle of the seat, the
  continent being unknown before the map is built.

Areas are judged at the authored places, and a spawn (`SetHuman`, `SetHumanX`, `SetVehicle`,
`SetHouse`) at its line's point, owner and id: a spawn that reaches the seat spawns in the chosen
people. Read from the script alone, the pass misses a unit that walks into an area later, a handover
of id 0 (every unit of its kind without an id) and an id a `Build*` goal stamps. A handover that still delivers
the seat's authored people moves them as it runs, by the same house rules as the build, and emits
`missionSeatTribeCorrected` for what it moved; a converted house keeps its health fraction of the
chosen people's hit points. A handover to the seat that already holds a thing delivers nothing, so a
repeated line leaves it as it is. The net knows only the seat that handed a thing, so a re-tribed seat's
things passed on through a third seat handed whole take the receiver's choice.
`seat-tribes-handovers.test.ts` runs every map's spawns, stamps and handovers with the seat on another
civilization, also from a second seat, with two seats re-tribed and with two seats playing each
other's people, and requires that the net never fires.

Another person's seat is left to the net: its things keep their people until a handover delivers
them into a re-tribed seat. A thing follows the first re-tribed seat of its own people it reaches,
in script line order, so a re-tribed computer seat's own people follow its choice while a thing of
another seat's people it holds follows the seat the script hands it to.

The chosen tribes are stamped at the build and saved with the world; the spawns and the net read the
seated script, which a restore rebuilds from the session, so saves, replays and lockstep peers see the
same people. A seat resumed under another mode (a person's seat taken by the computer) stages from
then on. Each sub-mission applies the rule to its own script.

## Sub-missions

`StartSubMission campaign map` saves the running game to a temporary slot, loads the clean campaign
map and embeds the saved parent inside the new game; `EndSubMission`
restores the embedded parent and discards the temporary slot (reading). A sub-mission is therefore a
separate world with the parent frozen, not a shared map. `AllowMap` and `CloseMap` toggle campaign map
availability; this game runs `AllowMap` only.

Here the sim emits one transition after the evaluation pass. Later results and missions finish first;
`EndSubMission` takes precedence over any start in the same pass. The app stops at that tick boundary,
resolves the pair (campaign 2147483647: that place in the map's `meta.subMaps`; otherwise the map
with that `listing.campaignMission`; `packages/app/src/entries/map/sub-missions.ts`), preflights the destination map and script, then
hands over through the normal map entry without document navigation. Duplicate or missing pairs are
refused rather than selecting a map arbitrarily. A failed preflight retains the paused current world
and offers retry or an explicit choice to remain without completing the transition. A submap loaded directly has no parent for `EndSubMission` to restore.

The pair comes from `[misc_maptype] mapcampaignid` in readable `misc.inc` or `map.ini`, falling back
to decoded `map.cif`. Owned `CnModMaps/Boso_Przez_Swiat/mission.inc` starts pair `0 52190`;
`Boso_Przez_Swiat_sub2/misc.inc` declares that pair. This is also a custom-map mechanism, even though
the parameter is named campaign. Only maps present in generated content can be selected. A pair
number past 32 bits, which catalogue maps write (`0 150320251905`), wraps to a signed 32-bit number on
both sides, so it may read negative. Approximation: the original's overflow is unverified, but those
maps pair distinct numbers that a saturating read would merge.

Save format 7 embeds optional `parent` envelopes recursively. Each includes its own map identity,
commands, RNG, fog and mission state. The app session retains that envelope on subsequent saves;
restoring a single simulation does not itself manage the world stack. Returning discards the child, so
neither inhabitants nor goods are merged into the parent. Our shared counters of one map are the
exception: the child starts with the values the frozen parent holds (`counterStarts` of
`setMissionsEnabled`), and the values it leaves them at are written into the parent save before that save is restored
(`withMissionCounters`), so a replay of the parent starts with them. Parent simulation time stays frozen. The
parser limits nesting to 16 parents, a defensive approximation. A fresh child reuses the parent's
construction seed and URL session rules, an approximation. The in-game load menu loads any map's save
through that map's own entry, after restoring it off to the side as a destination preflight.
Automatic handovers resume play; ordinary user loads remain paused. The temporary IndexedDB handover
records this distinction separately from the saved game.

## Guide detection

`DetectGuide` reads standing signposts, so a pending scout order or a decorative landscape does not
satisfy it. Ownership changes and demolition affect the next mission evaluation; no detection latch
is added. Existing signpost state supplies save/load persistence.

Decoded `setguide` rows create posts at their authored half-cell positions before the first tick,
using the same constructor as scout-built posts. Interactive spacing and terrain restrictions do not
filter authored placements; invalid player slots and out-of-bounds points are skipped and counted.
Navigation and spacing radii use the existing signpost approximations.

The owned `CnModMaps/Polski_Mlyn_1.1/mission.inc` uses the goal for players 0, 1 and 2 at
point (130, 130), range 200, alongside worker goals to identify human-controlled seats. This confirms
the argument use, but does not establish exact range boundaries. Readings suggest owner filtering and inclusive hex
distance. This build shares the existing mission area metric; the boundary remains unconfirmed
by observation of the running original. Negative ranges match nothing, rather than reproducing
the unsigned wraparound a reading suggests.

## Multiplayer goals

`[misc_multiplayer_goals]` ships with 13 corpus maps, 9 plaintext (`misc.inc`) and 4 packed (`map.cif`).
Five carry an empty section; the rest author one `goalwonbymission` line and nothing else. Original
behavior (a reading, the same in the owned 2001 copy; not timed against the running game):

- The table is read and checked only when the map's first `maptype` is `MULTI_PLAYER_FREE` (4), whether
  a network or a single computer plays it; on any other map the section is ignored. Keys match in any
  case.
- The table has 20 slots. The first is always "lose once dead", so a map authors at most 19 rows, in
  file order: `goalwonwhengoods <good> <amount>...` (up to 8 pairs, read while numbers follow; it wins
  once the player's houses hold every listed amount in their stock slots, and wins at once with no
  pair), `goalwonwheninhabitants <count> <soldiers>` (wins once the player has `count` humans, or with
  `soldiers` non-zero `count` adult men in a soldier job), `goalwonbymission` (wins once a
  `MissionWon` named the player) and `goallostbymission` (loses once a `MissionFailed` named it). An
  unknown key and a row past the last slot are skipped.
- A `MissionWon` or `MissionFailed` only raises the matching rows for the named player; it decides
  nothing on its own, and with no such row it decides nothing in the match at all. Its message and
  jingle are immediate; the goal check does not repeat that local notification. Other players hear
  an elimination only when the goal table confirms defeat.
- Every 120 ticks, on each tick count divisible by 120, every existing player the table has not
  decided, a `playerneverdies` one included, is checked in slot order: the dead flag first, then the
  rows in table order, and the first that holds decides the player. A decided player is never checked
  again, so a winner that later dies stays a winner. Each player's verdict is its own: no team,
  alliance or "last one standing" rule exists, and one player winning ends nothing for the others.
- Each verdict is announced with the player and numbered, wins and losses on separate counters. The
  ranking lists the winners by their number, then the losers from the last to lose to the first
  (checked against the owned copy). A player that lost has every house, human, vehicle and signpost removed
  on the next check, a wild chicken left in place of each removed human that stood on land, and its
  animals turned wild; a winner keeps playing.
- The goods and inhabitants rows also show their progress (`have/need`) in the on-screen info lines.

Here: the map format adds two defaults ([how a match ends](MAP-FORMAT.md#how-a-match-ends)), and a
session may play the map as a duel of its two people (`GameSession.duel`). The table then runs as above,
guards included, but the match counts the two seats alone and the first verdict of either decides both: a
win of one is the other's loss, a death, loss or surrender of one the other's win. A death, a surrender and
a script's verdict are read on their own tick instead of the next check, so the earlier of two wins; two of
the same kind on one check leave no winner and both seats lose. A map without a table plays a duel by its
script's verdicts and by deaths.

## Open questions

- Readings above may not match the owned 2001 build; it has not been checked for the check period,
  the tick reset, `SelectHuman`'s flag, the load-time job seeding or a death turning off the AI.

## Multiplayer integration

Map scripts execute in the simulation on every lockstep peer. Mission state, landscape edits,
tributes, discoveries and school qualifications participate in the sync digest and saved state.
The verified map identity includes the script document; restore resolves that same document again.
Player tribute payments, button presses, answers to questions and school orders pass through the serializable seat-command
boundary.

Network play requires the map's authored multiplayer table. Maps without it remain single-player,
even if they contain several factions. Network world transitions are refused before boot: the
session descriptor and reconnect snapshot name one map. No StartSubMission or EndSubMission appears
in the locally extracted multiplayer corpus. Single-player transitions retain the suspended world
and accepted future commands through the session driver's save capture.

A multiplayer map's match plays by its goal table ("Multiplayer goals"); a story map's by its script
verdicts. The shared match completes once every participant has a verdict, a duel once either player does.
Briefings open locally without holding the shared clock. Scripted camera and selection effects
remain local presentation of the same events on every peer.
