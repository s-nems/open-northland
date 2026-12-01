# Map folders and `opennorthland.json`

A map is a folder. Open Northland reads the original game's layout unchanged, so every map made for
the original still loads, and adds one file of its own, `opennorthland.json`, for rules the original
script cannot express. The import converts a folder into the documents of the map format
([MAP-FORMAT.md](MAP-FORMAT.md)). The schemas are the authority:
`packages/data/src/map-modules/` for the file and its modules, `packages/map-import/src/layout.ts` for
the folder, `packages/data/src/map-format/` for the documents.

## The folder

| File | Role |
| --- | --- |
| `map.dat` | terrain, landscape objects and height ([MAPDAT.md](MAPDAT.md)) |
| `map.cif` | the packed script: players, missions, placed objects, AI rows ([CIF.md](CIF.md)) |
| `map.ini`, `mission.inc`, `staticobjects.inc`, `ai.inc`, `player.inc`, `misc.inc` | the same script as the editor's text files, read when `map.cif` is missing or carries no script ([MISSIONS.md](MISSIONS.md)) |
| `text/<lang>/strings.ini` or `strings.cif` | the map's string table per language |
| `text/<lang>/briefings/` | `briefings.txt` blocks, the `NNNN.hlt` pages a `PlayCutscene` opens and, under `graphics/`, the pictures they show |
| `sfx/<lang>/NNNN.wav` | a briefing page's spoken line |
| `minimap/minimap.pcx` | the menu picture |
| `opennorthland.json` | what this engine adds (below) |

The text form and the packed form convert to the same documents, so a map kept as text is edited with
a text editor: a mission's time, a seat's `playeroption`, a placed settler. Each script file,
`strings.ini`, `briefings.txt` and page is read as UTF-8 when the whole file is valid UTF-8. Otherwise
a script file is read as CP1250, and a text file, like a `strings.cif`, as CP1251 under `text/rus`,
CP1252 under `text/ita` and CP1250 elsewhere. A file the importer does not know is ignored.

The map's id comes from its folder name (accents folded, lower-cased, runs of other characters as
`_`), or from the import that installs it. Nothing inside the folder names the map's identity.

## What the import makes of it

| Source | Document |
| --- | --- |
| `map.dat`, with the `objects` edits of `opennorthland.json` applied | terrain |
| the script, its `[StaticObjects]` placements and the `people` and `modules` of `opennorthland.json` | script |
| `[misc_mapname]`, `[misc_music]`, `[misc_maptype]`, the folder's path, and the `mode`, `roomDefaults`, `game` and `author` of `opennorthland.json` | meta |
| the string tables | texts: one record per text id, with every language that has it |
| the pages a `PlayCutscene` names | briefing |
| `minimap.pcx`, page pictures, spoken lines | assets: pictures as PNG, spoken lines as Ogg Opus |

The texts document holds a record for every text the script names, empty when no table has it, so
every reference resolves. A map whose `map.dat` does not decode, whose `opennorthland.json` does not
fit it, or whose script makes no valid document is refused and skipped; the other maps of the same
archive still convert. Any other unreadable file is left out with a warning.

## The script

The import lifts the folder's script into the format's script document
([MAP-FORMAT.md "Script document"](MAP-FORMAT.md#script-document)). Content names, numeric
ones included, become the content's slugs, and a settler the content plays as another tribe and trade
is stored as that one. Each line ends in one of four ways.

**A typed row.** Seats, the lobby table, the victory table, relations and their flags, starting
papers, bans, weather, the names, palettes and trades of numbered groups, the placed units, the rules and the
computer programs. The `[MissionData]` sections become the rules `r0`, `r1` and so on of one folder
`f1`, and each `goal` or `result` line a typed line of the kind the format names its opcode by
([MISSIONS.md](MISSIONS.md) "Kinds of the map format"). Some rows change form without a change in play:

- a `#NAME` macro in a `goal` or `result` line is read as its `#define` value, as the original's
  reader replaces it before the line is read (`#DIPLOMACY_STATE_FRIEND` is 1);
- a line with fewer or more tokens than its opcode reads takes 0 for each missing token and loses the
  surplus, as the mission decoder reads it;
- an `ExploreArea` with a zero in its point or range is stored as revealing the whole map
  (`'wholeMap'`), a `SetGuiMarker` sent to the point (0, 0) as taking the marker away (`'clear'`), and
  a `ChangeAnimalPlayerIdInArea` of an amount below 1 as handing over `'all'`, as the game reads each;
- a group number 0 is stored as `'none'` on a line that gives a group to what it makes, counts or
  renumbers, and as `'untagged'` on a line that picks by a group;
- a `SetWeather` line's density, hundredths of the full one, is stored times 100 on the scale of the
  start weather, and its flag as `'snow'` or `'rain'`;
- a number the game reads no further is stored as the last value it tells apart: a weather density
  past the full one as the full one, a counting condition asked for fewer than the game needs as that count, a negative
  time or count of a condition as 0, a mask written as a negative number as the unsigned number of
  the same bits;
- a rule whose `successfullif` is none of 0..3, which holds in the game for no count of conditions,
  is stored as `require: 'never'`;
- a rule whose last action switches the same rule on again is stored with `repeat`;
- a unit of a player that is neither a seat nor 20 is stored as `wild`, since the game gives it no
  owner either;
- a computer condition's combinator or condition reference that the game never holds is stored as
  `never`, and a `not` or `either` condition keeps only the conditions the game reads;
- a rule's `debuginfo` longer than a label's 256 characters is cut to them (`labelCut`);
- a computer condition's time between two whole seconds is stored as the nearer one (`roundedTime`),
  the one change of form that moves play, by up to half a second.

**A resolved line.** A script document holds typed lines only, so a `goal` or `result` line no typed
line holds is resolved at conversion and named in the report with its rule, its tokens and what
became of it (`ResolvedLine` in `packages/map-import/src/script/report.ts`). It names no place,
group, signal or tribute.

- An action is left out. Original behavior: the game does nothing for a result whose name it does not
  know. This game also acts on none of the values below (a player that is no seat, a rule past the
  script, a name of no record, a stance it cannot read, a number outside its field); what the original
  does with those is unconfirmed. It does not run `CloseMap` either, which locks a campaign map in the
  original: this game keeps no locked maps.
- A condition stays, because a rule that needs `any`, `half` or `none` of its conditions counts them.
  It becomes `always` where the game always meets it: a name it does not know, a wait for nothing of a
  group to be left (`HumansDied`, `VehiclesDied`, `HousesDied`, `AnimalsDied`) whose group no line can
  name, and a count that compares once after counting and is asked for none or fewer (the eleven of
  [MAP-FORMAT.md "Rule semantics"](MAP-FORMAT.md#rule-semantics) clause 15). Any other known
  condition becomes `never`: it counts or finds something, and finds nothing with such a value. Two
  cases of that are approximations, with none in the shipped maps: `GoodsInHouses` and
  `GoodsInVehicles` asked for none of a good without a record hold once their group has a member, and
  `BuildHouses` stamping the number of an animals group holds once enough houses stand.

The reasons are `UntypedReason`:

| Reason | The line |
| --- | --- |
| `unknownOpcode` | has an opcode in neither opcode table |
| `notRun` | has an opcode the game does not run, which the format has no kind for (`CloseMap`) |
| `nameUnresolved` | names content that joins to no record |
| `playerNotASeat` | has a player token that is neither a seat 0..15 nor 20 |
| `ruleOutOfScript` | names a rule past the script's last |
| `stanceUnreadable` | has a stance that is neither a state name, a code 1..3 nor a `#DIPLOMACY_STATE_*` macro |
| `valueOutOfRange` | has a value outside its stored field's range |
| `groupOfOtherKind` | names an animals group's number in a slot that reads buildings |

**Lost.** A script document holds typed fields only and keeps nothing of the source as text. A row
the game reads and the typed form cannot hold is left out and counted as lost, since leaving it out
may change play. The reasons are `LostReason`, and no shipped map has one:

| Reason | The row |
| --- | --- |
| `seatPastSeats` | names a seat past 15, or is the computer program of such a seat |
| `nameWithoutRecord` | names a tribe, job, house type or good no slug of the content stands for |
| `nameUnfaithful` | forbids a job, house type or good the content has, but under a slug another record takes, so no name leads back to it; the game still bans it |
| `valueOutOfRange` | has a number outside its stored field's range |
| `groupOfOtherKind` | is a trade on an animals group's number |
| `externalOfRepeatedSlot` | is a second `OnExternal` line of a computer seat's slot, whose raised flag the game reads |
| `ruleHeaderOutOfRange` | is a rule's `description` that is no text id |
| `allowRow` | is an `[allowedthings]` row that allows; the format holds bans |
| `goalOfNoGoods` | is a `goalwonwhengoods` row naming no goods, which every seat meets at once; a goods row of the format names one good at least |

**Left out.** A row the game gives no effect is dropped. The reasons are `DropReason`:

| Reason | The row |
| --- | --- |
| `undecodedLine` | is a line no reader decodes: of a script section (`startposition`, a `playerhideinmenu` under `[playermisc]`, a `setpalette` under `[misc_humannames]` among them), of the lobby table or of a rule |
| `nameOfUnlistedSeat` | names a seat the roster lacks |
| `flagOfUnlistedSeat` | is a `playerneverdies` line of a seat the roster lacks |
| `pairOfOneSeat` | is a relation or relation flag of a seat with itself |
| `relationOfNoSeat` | is a `diplomacy` row or a relation flag naming a player that is no seat; the game keeps both between seats only |
| `banOfNothing` | forbids a job, house type or good the content has no record of, which nothing can be asked for |
| `repeatedRow` | is written again; the one the game keeps is stored |
| `repeatedConditionSlot` | is a second computer condition for one slot; the game keeps the first |
| `unitNameUnresolved` | places a unit whose name joins to no record, other than a settler of blank tribe and job names, stored as a man of no people |
| `unitOffMap` | places a unit outside the map |
| `buildingOnTakenNode` | places a building on a node an earlier building stands on |
| `unitOfNoSeat` | places a unit other than an animal of a player that is no seat, which the game skips |
| `unitDetailUnresolved` | stocks or gathers a good with no record; the unit is kept without it |
| `linkToNothing` | attaches or seats a person in nothing placed, or links a family member who is not placed |
| `repeatedRole` | attaches a person in a role a later row of his takes; the game keeps the last |
| `linkOfNoRole` | attaches a person in a role column other than 1, 2 and 4, which attaches nothing |
| `linkUnfit` | attaches a person as a home's resident to no home, or as a worker to a home, which attaches nothing |
| `builderLink` | attaches a builder to a construction site (role 4), which the format does not hold; the one row of this table the game plays (none in the corpus) |
| `unreadExperience` | gives experience on the original's training track 77, which nothing reads |

A seat's start comes from its placed units
([MAP-FORMAT.md "Places, groups, units"](MAP-FORMAT.md#places-groups-units)), not from
`[misc_startpositions]`.

For each map the import warns once per kind of loss, naming each reason with its count, for example
`script lines no typed line holds: unknownOpcode 2`, and once per resolved line, naming it.
`undecodedLine`, `pairOfOneSeat` and `repeatedRow` lose nothing the author wrote and are not warned
of, and of the changes of form only `roundedTime` is. A script the document cannot hold at all, such as more than 65,536 rules, is refused
([MAP-FORMAT.md "Import of original maps"](MAP-FORMAT.md#import-of-original-maps) lists
those limits and the counts over the shipped maps).

## `opennorthland.json`

UTF-8 JSON, strict: an unknown key, a wrong type or a value out of its bounds refuses the whole map,
naming each refused field and why, because a mode converted without its rules would be another map
under the same name. Every field the import stores in the map format takes the format's own bounds,
so the file refuses what the format would. A reader accepts exactly its own `version`.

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
| `mode` | this map is another map played by other rules: `of` is that map's folder name, `name` and `detail` are ids in this map's own string table (the mode's name and one line about it). Without `of`, the map is the base of its modes and `name` and `detail` describe its own rules among them. The import stores both texts, in each language the tables carry, and the base map's id when `of` names one, in the meta document |
| `game` | the original game the map ships with, `asgard`, `northland` or `wonder`; the map card names it as the map's source and the map list shows the game's logo, for a map of the data pack only. The import stores it as the meta document's `origin.game` |
| `author` | who made the map, as its author signs it (at most 64 characters); the map card credits it. The import stores it as the meta document's `author` |
| `roomDefaults` | the room settings a lobby starts at when the map is chosen; the host may change them. `oreYield`: the ore richness factor, a whole number from 1 to 10, of which the lobby takes its nearest offer (2, 3 or 5, or the authored amount at 1) |
| `objects` | edits to the landscape objects `map.dat` places, applied in order at import, before the terrain is converted: each names a half-cell node `hx`/`hy`, what it holds now (`from`) and what it gets (`to`), each `null` or `{ "type": <EditName>, "level": <level>, "owner": <player slot or null> }`. The terrain document holds the edited objects and no list of edits. A node holding anything but `from`, a node off the map, a `to` type the map does not already place, or a `map.dat` without landscape objects or their levels and owners refuses the map. For what a script cannot place, such as an owned wall post |
| `people` | people placed after the script's own, at most 50, for what a `sethuman` line cannot carry (below) |
| `modules` | rules the simulation runs over the map's script (below) |

Every key but `version` is optional. A string id is 0..999999999, the numbers a text id names, and
must exist in the map's string tables; a seat is 0..15 and must be in the script's roster; a point is
0..4096 and must lie on the map. These are checked
at import. Content names (jobs, tribes, buildings, goods, vehicles, by their slug in the game's data)
are checked when the world is assembled, where the content is known.

### People

Each entry is one person the import adds to the script document after the units its script places,
as an ordinary placed person the editor shows and edits like the others:

```json
{
  "seat": 6, "tribe": "frank", "job": "soldier_sword_long", "hx": 250, "hy": 243,
  "behaviour": 524321, "hitpoints": 30000, "scalePct": 120,
  "equipment": { "armor": "armor_plate", "misc": ["amulet_strength", "amulet_defense"] },
  "name": 90001
}
```

`seat`, `tribe` and `job` (content slugs) and the half-cell node `hx`/`hy` are required; a building
standing there moves him off it, as it does any placed person. `behaviour` is the mask a `sethuman`
line carries ([MISSIONS.md](MISSIONS.md#human-behaviour-flags)), for example bit 5 for no orders, bit
19 for the hero glow and bit 0 for needs that never change. `hitpoints` (1 to 1000000), `scalePct` (50
to 200, absent for full size) and `equipment` (`armor`, `boots`, `tool` and up to four `misc` goods; a
soldier's weapon is his job's) are the map format's own person fields. `name` is a string id: the
import puts a named person alone in a new people group numbered past every people group the script
names, since a people group's number is what a name is given by, so no line of the script reaches
him. The entries do not depend on the `.inc` files: an edit of the script neither moves nor drops
them. A node off the map, a seat the roster lacks, a slug the content lacks or a string the tables lack
refuses the map at import.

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
| `siege` | A stronghold seat keeps a growing guard at its keep and sends attacks against every occupied target seat, both of the soldier trades in `jobMix` (another trade sends nobody): `attacks.launches` at fixed times, then `attacks.repeat`; each target names the raider seat that attacks it, the point its men march on and its sea landings. Optional parts: `landings` (ships), `catapults` (lost ones return), `builders`, `porters`, `towerGarrison` |
| `gearSchedule` | At each step every soldier of the listed seats gets the step's goods and weapon upgrades, as does every soldier those seats create later; a soldier with the hero glow (behaviour bit 19) keeps what he was placed with |
| `deathDrops` | Fallen characters of the listed seats drop nothing |

A notice (`{ "title": <string id>, "detail": <string id> }`) is shown centre-screen in the map's own
words when its event happens.

The bounds cap what one beat may ask of the simulation (men per spawn, men per attack, the shortest
pulse), since a map can come from anywhere. They do not cap how many men a long match gathers.

The import stores the modules in the script document's `modules` with the same bounds, named as the
format names them ([MAP-FORMAT.md "Modules"](MAP-FORMAT.md#modules)): no module carries a `version`,
since the format's version covers them; a notice is `{ title, description }` of text ids (`t<n>` for
string `n`); a point's `x` and `y` are a node `{ hx, hy }` (`stronghold.at`, a target's `at`, a
landing's `spawn` and `at`, `porters.at`); `building` is `houseType`, `vehicle` `vehicleType`,
`landMen`, `baseMen`, `stepMen`, `maxMen` and `menPerShip` end in `People` (`peoplePerShip`), a
porter's `radius` is `rangeNodes` and the tower garrison's `slots` are `posts`.

## Identity and delivery

- The modules are part of the map's script document, so the map's fingerprint covers them: two
  players start a match only on the same script and the same modules.
- A save records the fingerprint of the modules it was made under and loads only under the same ones.
- A map a player lacks reaches them from the room with the documents of its main map and its assets
  ([MAP-FORMAT.md "Assets"](MAP-FORMAT.md#assets)). The fingerprint covers terrain and script; a player who already holds the
  map under the same fingerprint reads the words of their own copy. A locally imported map is also
  kept by the relay for members who join later; a map of the base game is never sent.

## Changing a rule

Edit the folder, import it in the menu (it is listed as your own map), host a room on it. Nothing in
the game build changes. A module revision the build does not know refuses the map with a message
naming the key.
