# Map folders and `opennorthland.json`

A map is a folder. Open Northland reads the original game's layout unchanged, so every map made for
the original still loads, and adds one file of its own, `opennorthland.json`, for rules the original
script cannot express. The import converts a folder into map format documents
([MAP-FORMAT.md](MAP-FORMAT.md)). Schemas: `packages/data/src/map-modules/` (the file and modules),
`packages/map-import/src/layout.ts` (the folder), `packages/map-format/src/` (the documents).

## The folder

| File | Role |
| --- | --- |
| `map.dat` | terrain, landscape objects and height ([MAPDAT.md](MAPDAT.md)) |
| `map.cif` | the packed script: players, missions, placed objects, AI rows ([CIF.md](CIF.md)) |
| `map.ini`, `mission.inc`, `staticobjects.inc`, `ai.inc`, `player.inc`, `misc.inc` | the same script as the editor's text files, read when `map.cif` is missing or carries no script ([MISSIONS.md](MISSIONS.md)) |
| `text/<lang>/strings.ini` or `strings.cif` | the map's string table per language |
| `text/<lang>/briefings/` | `briefings.txt` blocks, the `NNNN.hlt` pages a `PlayCutscene` opens and, under `graphics/`, their pictures |
| `sfx/<lang>/NNNN.wav` | a briefing page's spoken line |
| `minimap/minimap.pcx` | the menu picture |
| `opennorthland.json` | what this engine adds (below) |

The text form and the packed form convert to the same documents, so a map kept as text is edited with
a text editor: a mission's time, a seat's `playeroption`, a placed settler. A script or text file
that is valid UTF-8 is read as UTF-8. Otherwise script files are CP1250; text files and `strings.cif`
are CP1251 under `text/rus`, CP1252 under `text/ita`, CP1250 elsewhere. Unknown files are ignored.

The map's id comes from its folder name (accents folded, lower-cased, runs of other characters as
`_`), or from the import that installs it. Nothing inside the folder names the map's identity.

## What the import makes of it

| Source | Document |
| --- | --- |
| `map.dat`, with the `objects` edits of `opennorthland.json` applied | terrain |
| the script, its `[StaticObjects]` placements, `people` and `modules` of `opennorthland.json` | script |
| `[misc_mapname]`, `[misc_music]`, `[misc_maptype]`, the folder's path, `mode`, `roomDefaults`, `game` and `author` of `opennorthland.json` | meta |
| the string tables | texts, one record per text id with every language that has it |
| the pages a `PlayCutscene` names | briefing |
| `minimap.pcx`, page pictures, spoken lines | assets: pictures as PNG, spoken lines as Ogg Opus |

Field by field: [MAP-FORMAT.md "Import of original maps"](MAP-FORMAT.md#import-of-original-maps). A
map is refused when its `map.dat` does not decode, its `opennorthland.json` does not fit, or its
script makes no valid document; the archive's other maps still convert. Another unreadable file is
left out with a warning.

## The script

The import lifts the script into the script document
([MAP-FORMAT.md "Script document"](MAP-FORMAT.md#script-document)). Content names, numeric ones
included, become slugs. A settler the content plays as another tribe and trade is stored as that one.
A settler of a trade his people does not offer is stored all the same and plays as placed: a converted
original skips the loader's check of who a people offers ([MAP-FORMAT.md
"Validation"](MAP-FORMAT.md#validation) stage 7).

**Folders.** `[MissionData]` sections become rules `r0`, `r1`, ... in folders `f1`, `f2`, .... A
separator starts the next folder and stays its first rule, so run order and every rule's index are
the source's. A separator is a rule without lines, off, not visible, of `description -1`, named by
no line, whose `debuginfo` is a run of three or more hyphens, alone (`-----`) or on both sides of a
title (`--- Attack ---`). The title becomes the folder's `label`; without one the folder has none and
the editor numbers it.

**Typed rows.** A `goal` or
`result` line becomes its opcode's kind ([MISSIONS.md](MISSIONS.md) "Kinds of the map format"). These
change form as the game reads them; only `roundedTime`, `keptGroups` and `filmlessEnd` change play:

| Source | Stored |
| --- | --- |
| `#NAME` macro in a `goal` or `result` line | its `#define` value (`#DIPLOMACY_STATE_FRIEND` is 1), as the original's reader |
| too few or too many tokens | 0 per missing token, surplus dropped, as the mission decoder |
| `ExploreArea` with a zero in point or range | `'wholeMap'` |
| `SetGuiMarker` to (0, 0) | `'clear'` |
| `SelectHuman` flag | dropped: the game does not read it, so `selectPerson` stores none and lowers it as 0 |
| `ChangeAnimalPlayerIdInArea` amount below 1 | `'all'` |
| `SetAnimal` of a job neither `adult_animal` nor `baby_animal` | `'adult'` (`grownAnimal`): the game spawns it grown |
| group number 0 | `'none'` where the line gives a group to what it makes, counts or renumbers; where it reads a group, the untagged group of the field's kind (`'untaggedPeople'`, `'untaggedVehicles'`, `'untaggedBuildings'`, `'untaggedAnimals'`), every unit of that kind never given a group |
| `BuildVehicles` or `BuildHouses` of group 12345 | `'keep'` (`keptGroups`). Approximation: the original gives the matches number 12345, which takes them out of their groups and which no group id holds; here they stay in their groups |
| `Mission quit and play video` of a film past 15 | `endMap` (`filmlessEnd`): play finds no such film and ends the map without one. Approximation: a person playing alone on past a verdict (after a defeat, or a victory on a map whose script does not end it) passes over an `endMap`, where the end with a film leaves the map then too |
| `SetWeather` density (hundredths), flag | density times 100 on the start weather's scale; `'snow'` or `'rain'` |
| a number past what the game tells apart | the last value it tells apart: weather density past full as full, a counting condition below the game's minimum as that minimum, a negative condition time or count as 0, a negative mask as its unsigned bits |
| `successfullif` none of 0..3 | `require: 'all'` and a `never` condition after the rule's own (`ruleNeverHolds`) |
| an action switching its own rule on that no later `DeactivateMission` of the rule or `DisableAll` follows | `repeat`, which switches it on after its last action: the rule is off while its actions run and none reads its switch, so the rule ends the same |
| unit of a player neither a seat nor 20 | `wild` (the game gives it no owner) |
| computer combinator the game never holds, or soldier count of a player that is no seat | a `combined` condition `require: 'any'` of `'never'` alone |
| computer soldier count below 1 | `always` (`heldAtOnce`): the game holds it at once |
| computer condition reference the game never holds | `never`; `not` and `either` keep only conditions the game reads |
| `debuginfo` past 256 characters | cut to 256 (`labelCut`) |
| computer condition time between whole seconds | the nearer second (`roundedTime`) |

**Mapped rows.** These rows are stored under the format's own names, with no change to play:

| Old-folder input | What the importer writes | Note |
| --- | --- | --- |
| `setexpierence` on tracks 71..75 and 78 | one `fight` row of their sum | held to 2147483647; track 76 becomes one `catapult` row the same way, 77 is dropped (`unreadExperience`) |
| `sethouse` and `SetHouse` house name and level | the building's `houseType`, `set`, `variant`, `stage` | the look of the first record bearing the name at that level ([MAP-FORMAT.md "Import of original maps"](MAP-FORMAT.md#import-of-original-maps)) |
| `attachtohouse` role 1, role 2 | the person's `home`, `work` | role 1 needs a home and role 2 another building; role 4 (builder) and other roles attach nothing |
| `[AIData]` task priority 0; soldier cap 0 or `AI_MaxUnitLimit` 0 | an `inactive` task of `weight` 1; no `max`, no civilian `cap` | 0 is the original's "never runs" and "no cap" |
| a point, or a point and range, in a `goal` or `result` line | a named place: one `point` per node, one `area` per node and range (`square` for `SetWeather`) | the same values reuse one place; ids `p1`, `a1`, `sq1` count up in order of first use |
| `SetLandscape` of a closed chest's graphic at a size the chest table names | a `placeChest` line, the size as its `contents` | a size the table lacks stays a `placeObject` line; such a chest hands out nothing |

**Resolved lines.** A `goal` or `result` line no typed line holds is reported with its rule, tokens
and outcome (`ResolvedLine`, `packages/map-import/src/script/report.ts`). It names no place, group,
signal or tribute.

- An action is left out. Original behavior: an unknown result name does nothing. The original's
  handling of the other reasons is unconfirmed. `CloseMap` is not run: this game keeps no locked maps.
- A condition stays, because `any`, `half` and `none` rules count conditions. It becomes `always` for
  an unknown name, `HumansDied`, `VehiclesDied`, `HousesDied` or `AnimalsDied` on a group no line
  can name, or a once-compared count asked for none or fewer
  ([MAP-FORMAT.md "Rule semantics"](MAP-FORMAT.md#rule-semantics) clause 15). Any other becomes
  `never`. Approximation, none in shipped maps: `GoodsInHouses` and `GoodsInVehicles` asking for
  none of a recordless good hold once their group has a member.
- Group 12345, which a count's `'keep'` lowers to, is no group id: a line naming it other than as a
  count's group is resolved as `valueOutOfRange`. `HumansDied`, `VehiclesDied`, `HousesDied` and
  `AnimalsDied` of it become `always`, any other condition `never`, and an action is left out.

| `UntypedReason` | The line has |
| --- | --- |
| `unknownOpcode` | an opcode in neither table |
| `notRun` | an opcode the game does not run (`CloseMap`) |
| `nameUnresolved` | a content name joining no record |
| `playerNotASeat` | a player neither 0..15 nor 20, or 20 in a field without a named form for it |
| `ruleOutOfScript` | a rule past the script's last |
| `stanceUnreadable` | a stance that is no state name, code 1..3 or `#DIPLOMACY_STATE_*` |
| `valueOutOfRange` | a value outside its field's range |
| `figureNotPlayed` | a tribe and job no document names: a pair the tribe does not offer, an animal's tribe, a job no person has |

**Lost.** A row the game reads that no typed field holds is left out and counted as lost: it may
change play. No shipped map has one.

| `LostReason` | The row |
| --- | --- |
| `seatPastSeats` | names a seat past 15, or programs one |
| `nameWithoutRecord` | names a tribe, job, house type or good without a slug |
| `nameUnfaithful` | bans a job, house type or good whose slug another record takes; the game still bans it |
| `valueOutOfRange` | holds a number outside its field's range |
| `figureNotPlayed` | is a task making people, a paper or a ban of a tribe and job no document names |
| `partialSoldierBan` | bans some of a tribe's soldier jobs and not all; a ban of the soldier bans every one |
| `externalOfRepeatedSlot` | repeats `OnExternal` for a computer slot (the game reads its flag) |
| `ruleHeaderOutOfRange` | is a rule `description` that is no text id |
| `allowRow` | is an allowing `[allowedthings]` row; the format holds bans only |
| `goalOfNoGoods` | is a `goalwonwhengoods` row with no goods (met at once) |
| `unitNotPlayed` | places a settler of a tribe and job no unit names: a vehicle crew's or an animal age's job, a monster's tribe at a job none of its forms is, a soldier class his people binds no weapon to, a tribe that is no people, monster or animal. The world build places him |
| `monsterDetail` | gives a monster what a monster unit does not hold: a gathered good, a home, a work place, a vehicle, experience or a family. The world build gives them to a placed settler of any tribe |

**Left out.** A row the game gives no effect is dropped.

| `DropReason` | The row |
| --- | --- |
| `undecodedLine` | decodes nowhere: script section (`startposition`, `[playermisc]` `playerhideinmenu`, `[misc_humannames]` `setpalette`), lobby table or rule |
| `nameOfUnlistedSeat` | names a seat the roster lacks |
| `flagOfUnlistedSeat` | is `playerneverdies` for a seat the roster lacks |
| `pairOfOneSeat` | relates a seat to itself |
| `relationOfNoSeat` | is a `diplomacy` row or relation flag with a non-seat player |
| `banOfNothing` | bans a job, house type or good without a record |
| `repeatedRow` | repeats a row; the one the game keeps is stored |
| `repeatedConditionSlot` | repeats a computer condition slot; the game keeps the first |
| `unitNameUnresolved` | places a unit of no record (blank tribe and job instead store a man of no people) |
| `houseInNoSet` | places a house whose record no building set holds |
| `unitOffMap` | places a unit off the map |
| `buildingOnTakenNode` | places a building on an earlier building's node |
| `unitOfNoSeat` | places a non-animal unit of a non-seat player |
| `unitOfAnimalTribe` | places a settler of an animal's tribe; the world build creates no person of one |
| `unitDetailUnresolved` | stocks or gathers a recordless good; the unit stays |
| `linkToNothing` | attaches, seats or links a person to something unplaced |
| `repeatedRole` | sets a role a later row replaces; the game keeps the last |
| `linkOfNoRole` | uses a role column other than 1, 2, 4 |
| `linkUnfit` | makes a resident of no home or a worker of a home |
| `builderLink` | attaches a builder to a construction site (role 4); the game plays it, the format cannot hold it (none in the corpus) |
| `unreadExperience` | gives experience on training track 77, which nothing reads |

The import warns per map with each reason's count (`script lines no typed line holds: unknownOpcode
2`) and per resolved line. `undecodedLine`, `pairOfOneSeat`, `repeatedRow` and changes of form other
than `roundedTime` give no warning. A script past the document's limits (over 65,536 rules, for
example) is refused ([MAP-FORMAT.md "Import of original maps"](MAP-FORMAT.md#import-of-original-maps)).

## `opennorthland.json`

UTF-8 JSON, strict: an unknown key, a wrong type or a value out of bounds refuses the whole map,
naming each refused field and why, because a mode converted without its rules would be another map
under the same name. Stored fields take the map format's bounds. A reader accepts exactly its own
`version`.

```json
{
  "version": 1,
  "mode": { "of": "SPECJALNA- FORTECA", "name": 3, "detail": 4 },
  "roomDefaults": { "oreYield": 3 },
  "modules": { "deathDrops": { "version": 1, "withheldSeats": [1, 2] } }
}
```

| Key | Meaning |
| --- | --- |
| `version` | `1` |
| `mode` | this map is another map played by other rules: `of` is that map's folder name, `name` and `detail` are ids in this map's own string table (the mode's name and one line about it). Without `of`, the map is the base of its modes and `name` and `detail` describe its own rules among them |
| `game` | the original game the map ships with, `asgard`, `northland` or `wonder`; the map card names it as the map's source and the map list shows the game's logo, for a map of the data pack only |
| `author` | who made the map, as its author signs it (at most 64 characters); the map card credits it |
| `roomDefaults` | the room settings a lobby starts at when the map is chosen; the host may change them. `oreYield`: the ore richness factor, a whole number 1 to 10; the lobby takes its nearest offer (2, 3 or 5, or the authored amount at 1) |
| `objects` | ordered edits to `map.dat` landscape objects, for what a script cannot place (an owned wall post), applied before terrain conversion. Each has a half-cell node `hx`/`hy`, `from` and `to`, each `null` or `{ "type": <EditName>, "level": <level>, "owner": <player slot or null> }`. Refused: a node not holding `from`, off the map, a `to` type the map does not place, a `map.dat` without landscape objects, levels or owners |
| `people` | up to 50 people beyond what a `sethuman` line carries (below) |
| `modules` | rules the simulation runs over the map's script (below) |

Every key but `version` is optional. Checked at import: a string id is 0..999999999 and in the
string tables, a seat 0..15 and in the roster, a point 0..4096 and on the map. Content names (jobs, tribes, buildings, goods, vehicles, by their
slug in the game's data) are checked when the world is assembled, where the content is known.

### People

Each entry becomes an ordinary placed person after the script's units:

```json
{
  "seat": 6, "tribe": "frank", "job": "soldier_sword_long", "hx": 250, "hy": 243,
  "behaviour": 524321, "hitpoints": 30000, "scalePct": 120,
  "equipment": { "armor": "armor_plate", "misc": ["amulet_strength", "amulet_defense"] },
  "name": 90001
}
```

| Field | Meaning |
| --- | --- |
| `seat`, `tribe`, `job`, `hx`/`hy` | required; slugs and a half-cell node; a building there moves him off it |
| `behaviour` | the `sethuman` mask ([MISSIONS.md](MISSIONS.md#human-behaviour-flags)), e.g. bit 5 no orders, bit 19 hero glow, bit 0 needs that never change |
| `hitpoints` | 1 to 1000000 |
| `scalePct` | 50 to 200, absent for full size |
| `equipment` | `armor`, `boots`, `tool` and up to four `misc` goods; a soldier's weapon is his job's |
| `name` | a string id; puts him alone in a new people group past the script's, out of reach of script lines |

Script edits neither move nor drop the entries. Refused at import: a node off the map, a seat not in
the roster, an unknown slug or string.

### Modes in the menu

A mode whose base map is listed from the same source joins the base map's tile. The lobby offers the
base and its modes in a dropdown: the base first, by the name of its own rules or, without a `mode`
of its own, as the original, then the modes by name. Only a map with a `siege` module names its mode
on the goal slip in a match. A mode without its base map in the same source, such as a locally imported
copy, is listed as a map of its own under its own name.

### Modules

Each module stands alone, carries a `version` of its own and changes nothing when absent. Times are
seconds of game time from match start; points are half-cell nodes, as the script's own AI rows name
them. The exact fields and bounds are in `packages/data/src/map-modules/schema.ts`.

| Module | What it does |
| --- | --- |
| `siege` | A stronghold seat keeps a growing guard at its keep and sends attacks against every occupied target seat, both of the soldiers in `soldierMix`: `attacks.launches` at fixed times, then `attacks.repeat`; each target names the raider seat that attacks it, the point its men march on and its sea landings. Optional parts: `landings` (ships), `catapults` (lost ones return), `builders`, `porters`, `towerGarrison` |
| `gearSchedule` | At each step every soldier of the listed seats gets the step's goods and weapon upgrades, as does every soldier those seats create later; a hero-glow soldier (behaviour bit 19) keeps his gear |
| `deathDrops` | Fallen characters of the listed seats drop nothing |

A notice (`{ "title": <string id>, "detail": <string id> }`) is shown centre-screen in the map's own
words when its event happens.

The bounds cap what one beat may ask of the simulation (men per spawn, men per attack, the shortest
pulse), since a map can come from anywhere. They do not cap how many men a long match gathers.

The script document stores modules ([MAP-FORMAT.md "Modules"](MAP-FORMAT.md#modules)) with the same
bounds, no `version`, and these renames:

| `opennorthland.json` | Map format |
| --- | --- |
| notice `{ title, detail }` of string ids | `{ title, description }` of text ids, `t<n>` for string `n` |
| point `x`, `y` (`stronghold.at`, target `at`, landing `spawn` and `at`, `porters.at`) | node `{ hx, hy }` |
| `building`, `vehicle` | `houseType`, `vehicleType` |
| `landMen`, `baseMen`, `stepMen`, `maxMen`, `menPerShip` | `landPeople`, `basePeople`, `stepPeople`, `maxPeople`, `peoplePerShip` |
| porter `radius` | `rangeNodes` |
| tower garrison `slots` | `posts` |

## Identity and delivery

- The modules are part of the map's script document, so the map's fingerprint covers them: two
  players start a match only on the same script and the same modules.
- A save records the fingerprint of the modules it was made under and loads only under the same ones.
- A missing map comes from the room as its main map's documents and assets
  ([MAP-FORMAT.md "Assets"](MAP-FORMAT.md#assets)). The fingerprint covers terrain and script; a
  player who already holds the map under the same fingerprint reads the words of their own copy. A
  locally imported map is also kept by the relay for members who join later; a map of the base game
  is never sent.

## Changing a rule

Edit the folder, import it in the menu (it is listed as your own map), host a room on it. Nothing in
the game build changes. A module revision the build does not know refuses the map with a message
naming the key.
