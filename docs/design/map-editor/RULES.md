# Map editor: rules

Design research for the editor's Rules and Computer players tabs: the vocabulary, the sentence model
and the forms. Nothing here is implemented. The engine facts come from
[MISSIONS.md](../../formats/MISSIONS.md) (semantics and corpus counts), the opcode tables in
`packages/data/src/missions/opcodes.ts`, the evaluator list in
`packages/sim/src/systems/missions/supported.ts`, the script schema in
`packages/data/src/schema/maps/script.ts` and the module schemas in `packages/data/src/map-modules/`.
The owner's decisions are in [SPEC.md](SPEC.md).

Words used below: a **rule** is one `[MissionData]` section, a **condition** is a `goal` line, an
**action** is a `result` line. Open question 1 asks whether the UI should use these words.

## 1. Catalogue

### Coverage

| Table | In the format | Run by the sim | Not run |
| --- | --- | --- | --- |
| Conditions (goals) | 63 | 62 | `IsLandscapePlayer10ConstructionSignOnPoint` (G62) |
| Actions (results) | 103 | 102 | `CloseMap` (R15) |

The docs and the code agree. Every opcode in MISSIONS.md is in `opcodes.ts` with the same arity,
`supported.ts` lists every evaluator, and the two unsupported opcodes are exactly the ones MISSIONS.md
marks with `*`. No corpus map uses either. The sim implements nothing the docs leave out. Two actions
do the same thing: `ChangeHumanObjectIdInArea` (R56) and `ChangeMissionIdOfHumanInRange` (R66) share
one evaluator and differ only in argument order.

Corpus lines whose opcode matches no table entry (`NumberOfHumansNearPos`, `MissionMissionFailed`,
`DisableMission`, `SetLandspace` and a few more, listed in MISSIONS.md) load as `True` or `None`. The
editor shows them as raw lines (SPEC "Rules").

### Slots

A slot is one field of a sentence. Slots keep their English names in both language columns; the UI
shows the picked value in its place. `[...]` is a part shown only when it is set.

| Slot | Meaning | Format kind |
| --- | --- | --- |
| `{player}`, `{player2}` | a seat, 0 to 19; 20 means wild or "every player" where the opcode says so | 1, 2 |
| `{tribe}` | a people (viking, frank...) | 3 |
| `{species}` | an animal kind, written in the tribe kind | 3 |
| `{job}` | a trade; also the animal age for `SetAnimal` (`adult_animal`) | 4 |
| `{vehicle type}`, `{house type}`, `{good}` | content names | 5, 15, 6 |
| `{building}` | a house record name plus `{level}`, per people | 19, 8 |
| `{landscape}` | a landscape graphic name | 18 |
| `{n}` | a count | 7 |
| `{time}` | seconds of game time | 35 |
| `{range}` | a distance in map points (half-cell nodes, hexagon metric) | 9 |
| `{point}` | a map point | 16, 17 |
| `{area}` | a point and a range: a hexagon | 16, 17, 9 |
| `{square}` | a point and a half side: a square (weather only) | 16, 17, 9 |
| `{people}`, `{vehicles}`, `{houses}`, `{animals}` | a tag: the mission object id a group carries | 10, 12, 14 |
| `{rule}` | another rule | 21 |
| `{tribute}` | a tribute slot, 0 to 39 | 28 |
| `{stance}` | friend, neutral, enemy | 25 |
| `{text}` | a line of the map's string table | 27 |
| `{page}` | a briefing page | 34 |
| `{sound}` | a sound effect | 26 |
| `{traits}` | the human behaviour mask (MISSIONS.md "Human behaviour flags") | 29 or 7 |
| `{signal}` | an external AI flag, 0 to 99 | 24 |
| `{line}` | an on-screen info line, 0 to 4 | 36 |
| `{map}` | a campaign id and map id pair; in the editor, a sub-map of the project | 31, 22 |
| `{on/off}` | a boolean | 32 |

`Uses` counts lines over the 124 corpus sidecars MISSIONS.md counts. `C` marks the common subset
(section 2). `tag→` marks a condition that writes the tag on what it counts.

### Time and rule flow

| # | Name | Slots | Uses | C | English | Polski |
| --- | --- | --- | --- | --- | --- | --- |
| G0 | `True` | none | 265 | C | always | zawsze |
| G28 | `TimeGone` | time | 1529 | C | {time} have passed since this rule switched on | minęło {time} od włączenia tej reguły |
| G45 | `RandomTimeGone` | time | 28 | | a random time between half of {time} and {time} has passed since this rule switched on | minął losowy czas od połowy {time} do {time} od włączenia tej reguły |
| G46 | `IfMissionIsActive` | rule | 210 | C | {rule} is switched on | reguła {rule} jest włączona |
| G50 | `IsMissionDone` | rule | 325 | C | {rule} is done | reguła {rule} jest wykonana |
| G29 | `CheckMission` | rule | 20 | | the conditions of {rule} hold right now | warunki reguły {rule} są teraz spełnione |
| R10 | `ActivateMission` | rule | 4665 | C | switch on {rule} | włącz regułę {rule} |
| R11 | `DeactivateMission` | rule | 1905 | C | switch off {rule} | wyłącz regułę {rule} |
| R39 | `DisableAll` | none | 83 | | switch off every rule | wyłącz wszystkie reguły |
| R0 | `None` | none | 306 | | do nothing | nic nie rób |

### Victory, defeat and campaign

| # | Name | Slots | Uses | C | English | Polski |
| --- | --- | --- | --- | --- | --- | --- |
| R12 | `MissionWon` | player | 120 | C | {player} wins | {player} wygrywa |
| R13 | `MissionFailed` | player | 110 | C | {player} loses | {player} przegrywa |
| R17 | `Exit` | none | 70 | | end the map | zakończ mapę |
| R32 | `StartSubMission` | map | 46 | | travel to the sub-map {map} | przejdź na mapę podrzędną {map} |
| R33 | `EndSubMission` | none | 42 | | return to the main map | wróć na mapę główną |
| R14 | `AllowMap` | map | 0 | | unlock {map} in the campaign | odblokuj {map} w kampanii |
| R15 | `CloseMap` | map | 0 | | lock {map} in the campaign (not run) | zablokuj {map} w kampanii (nieobsługiwane) |
| R48 | `Mission quit and play video` | n (film) | 0 | | play film {n} | odtwórz film {n} |

### Players and diplomacy

| # | Name | Slots | Uses | C | English | Polski |
| --- | --- | --- | --- | --- | --- | --- |
| G21 | `PlayerDied` | player | 223 | C | {player} is out of the game | {player} odpadł z gry |
| G24 | `DiplomacyState` | player, player2, stance | 83 | C | {player} treats {player2} as {stance} | {player} traktuje gracza {player2} jako {stance} |
| G32 | `PlayerSeen` | player, player2 | 140 | C | {player} has met {player2} | {player} napotkał gracza {player2} |
| G37 | `PlayerAttackedByPlayer` | player2 (victim), player (attacker) | 5 | | {player} has hurt someone of {player2} | {player} zranił kogoś z ludzi gracza {player2} |
| R19 | `SetDiplomacy` | player, player2, stance | 632 | C | {player} now treats {player2} as {stance} | {player} odtąd traktuje gracza {player2} jako {stance} |
| R45 | `SetDiplomacyNotChangeableFlag` | player, player2, on/off | 189 | | lock [or unlock] the stances between {player} and {player2} | zablokuj [lub odblokuj] relacje między {player} a {player2} |
| R22 | `ChangePlayerPlayerId` | player, player2 | 68 | | hand everything of {player} to {player2} | przekaż wszystko gracza {player} graczowi {player2} |
| R44 | `ChangePlayerIdInArea` | player, player2, area | 134 | | hand everything of {player} within {area} to {player2} | przekaż wszystko gracza {player} w {area} graczowi {player2} |
| R18 | `SetExternalFlag` | player, signal, on/off | 67 | | raise [or lower] signal {signal} for the computer of {player} | daj [lub cofnij] sygnał {signal} komputerowi gracza {player} |
| R53 | `StopHumanByPlayerId` | player | 45 | | stop every walking person of {player} | zatrzymaj wszystkich idących ludzi gracza {player} |

### People and animals

| # | Name | Slots | Uses | C | English | Polski |
| --- | --- | --- | --- | --- | --- | --- |
| G31 | `Population` | player, n | 71 | C | {player} has at least {n} people | {player} ma co najmniej {n} ludzi |
| G26 | `NumberOfSoldiers` | player, n | 17 | | {player} has at least {n} soldiers | {player} ma co najmniej {n} żołnierzy |
| G2 | `BuildHumans` | player, job, n, tag→people | 21 | | {player} has at least {n} {job} [and they get tag {people}] | {player} ma co najmniej {n} × {job} [i dostają etykietę {people}] |
| G25 | `HumansWithHome` | player, n | 5 | | at least {n} adults of {player} live in a home | co najmniej {n} dorosłych gracza {player} mieszka w domu |
| G43 | `HumanAttachedToWorkHouse` | player, job, n | 17 | | at least {n} {job} of {player} work in a building | co najmniej {n} × {job} gracza {player} pracuje w budynku |
| G59 | `CheckHumanJob` | people, job | 10 | | one of {people} is a {job} | ktoś z {people} ma zawód {job} |
| G18 | `HumansDied` | people | 326 | C | nobody of {people} is alive | nikt z {people} nie żyje |
| G35 | `SoldiersDied` | player, n | 15 | | at least {n} soldiers of {player} have died | zginęło co najmniej {n} żołnierzy gracza {player} |
| G40 | `NumberOfHumansDied` | player, n | 118 | C | at least {n} people of {player} have died | zginęło co najmniej {n} ludzi gracza {player} |
| G48 | `NumberOfHumansKilled` | player, n | 20 | | {player} has killed at least {n} people | {player} zabił co najmniej {n} ludzi |
| G36 | `AnimalsDied` | animals | 10 | | none of {animals} is alive | żadne ze zwierząt {animals} nie żyje |
| G47 | `NumberOfAnimals` | player, species, n | 8 | | {player} owns at least {n} {species} | {player} ma co najmniej {n} × {species} |
| G44 | `CheckNumberOfWildAnimals` | species, n | 0 | | at least {n} wild {species} live on the map | na mapie żyje co najmniej {n} dzikich {species} |
| R1 | `SetHuman` | player, tribe, job, point, people, traits | 2067 | C | create a {job} ({tribe}) for {player} at {point} [tagged {people}] [with {traits}] | stwórz {job} ({tribe}) dla gracza {player} w {point} [z etykietą {people}] [z cechami {traits}] |
| R86 | `SetHumanX` | as R1, n | 1371 | C | create {n} {job} ({tribe}) for {player} at {point} [tagged {people}] [with {traits}] | stwórz {n} × {job} ({tribe}) dla gracza {player} w {point} [z etykietą {people}] [z cechami {traits}] |
| R54 | `SetAnimal` | player, species, job (age), point, animals, animal traits | 591 | C | create a {species} for {player} at {point} [tagged {animals}] | stwórz {species} dla gracza {player} w {point} [z etykietą {animals}] |
| R5 | `RemoveHumans` | people | 96 | | remove {people} from the map, no death counted | usuń {people} z mapy, bez liczenia śmierci |
| R55 | `RemoveAnimals` | animals | 22 | | remove {animals} from the map | usuń {animals} z mapy |
| R52 | `RemoveHumansNearPos` | area | 20 | | remove everyone within {area} | usuń wszystkich ludzi w {area} |
| R21 | `ChangeHumanPlayerId` | people, player | 266 | C | hand {people} over to {player} | przekaż {people} graczowi {player} |
| R80 | `ChangeAnimalPlayerIdInArea` | player, species, area, n, player2 | 6 | | hand up to {n} {species} of {player} within {area} to {player2} | przekaż najwyżej {n} × {species} gracza {player} w {area} graczowi {player2} |
| R66 | `ChangeMissionIdOfHumanInRange` | player, people, area | 39 | | give tag {people} to the people of {player} within {area} | nadaj etykietę {people} ludziom gracza {player} w {area} |
| R56 | `ChangeHumanObjectIdInArea` | player, area, people | 16 | | same as R66 | jak R66 |
| R67 | `ChangeMissionIdOfPlayer` | player, people | 1 | | give tag {people} to every person of {player} | nadaj etykietę {people} wszystkim ludziom gracza {player} |
| R50 | `SetHumanBehaviourFlag` | people, traits, on/off | 436 | | give [or take away] {traits} for {people} | nadaj [lub odbierz] {people} cechy {traits} |
| R49 | `SetPlayerBehaviourFlag` | player, traits, on/off | 240 | | give [or take away] {traits} for every current person of {player} | nadaj [lub odbierz] cechy {traits} wszystkim obecnym ludziom gracza {player} |
| R36 | `SetImportHumanFlag` | people, on/off | 8 | | put [or take] the story marker on {people} | pokaż [lub ukryj] znacznik fabularny nad {people} |
| R57 | `HealHumansInArea` | area | 31 | | heal everyone within {area} | ulecz wszystkich w {area} |
| R60 | `SetHumanName` | people, text | 138 | | name {people} "{text}" | nazwij {people} „{text}” |

### Places and movement

| # | Name | Slots | Uses | C | English | Polski |
| --- | --- | --- | --- | --- | --- | --- |
| G22 | `FindPosByPlayersMapMoveable` | player, area | 1135 | C | a person or vehicle of {player} is within {area} | człowiek lub pojazd gracza {player} jest w {area} |
| G11 | `FindPosByHumans` | people, area | 589 | C | one of {people} is within {area} | ktoś z {people} jest w {area} |
| G13 | `FindHumansByHumans` | people, people2, range | 20 | | one of {people} is within {range} of one of {people2} | ktoś z {people} jest najwyżej {range} od kogoś z {people2} |
| G34 | `FindHumansByPlayersMM` | people, player, range | 14 | | someone of {player} is within {range} of one of {people} | ktoś gracza {player} jest najwyżej {range} od kogoś z {people} |
| G16 | `FindHousesByHumans` | people, houses, range | 0 | | one of {people} is within {range} of one of {houses} | ktoś z {people} jest najwyżej {range} od budynku {houses} |
| G51 | `NumberOfSoldiersNearPos` | player, area, n | 24 | | at least {n} soldiers of {player} are within {area} | co najmniej {n} żołnierzy gracza {player} jest w {area} |
| G52 | `NumberOfCivilainsNearPos` | player, area, n | 14 | | at least {n} civilians of {player} are within {area} | co najmniej {n} cywilów gracza {player} jest w {area} |
| G58 | `NumberOfAnimalsInArea` | player, species, n, area | 11 | | {player} has at least {n} {species} within {area} | {player} ma co najmniej {n} × {species} w {area} |
| G7 | `FindPos` | player, point | 23 | | {player} has explored {point} | {player} odkrył {point} |
| G8 | `FindHumans` | player, people | 0 | | {player} has found one of {people} | {player} odnalazł kogoś z {people} |
| G41 | `FindAnimals` | player, animals | 8 | | {player} has found one of {animals} | {player} odnalazł zwierzę {animals} |
| G27 | `DetectGuide` | player, area | 3 | | {player} has a signpost within {area} | {player} ma drogowskaz w {area} |
| G49 | `HumanIsOnContinent` | people, point | 0 | | one of {people} is on the same land as {point} | ktoś z {people} jest na tym samym lądzie co {point} |
| R23 | `SendHuman` | people, point | 521 | C | send {people} to {point} | wyślij {people} do {point} |
| R92 | `MoveHuman` | people, point | 166 | | move {people} to {point} at once | przenieś {people} od razu do {point} |
| R70 | `MoveUnitsInArea` | player, area, point | 346 | | move up to 20 people and 20 vehicles of {player} from {area} to {point} at once | przenieś od razu najwyżej 20 ludzi i 20 pojazdów gracza {player} z {area} do {point} |
| R16 | `ExploreArea` | player, area | 1412 | C | reveal {area} to {player} | odkryj {area} dla gracza {player} |

`MoveUnitsInArea` writes its second point as two generic tokens (`index`, `extra`); the editor treats
them as one `{point}`. `ExploreArea` with any zero in point or range reveals the whole map; the UI offers
that as its own choice ("the whole map").

### Vehicles and ships

| # | Name | Slots | Uses | C | English | Polski |
| --- | --- | --- | --- | --- | --- | --- |
| G12 | `FindPosByVehicles` | vehicles, area | 46 | | one of {vehicles} is within {area} | pojazd {vehicles} jest w {area} |
| G9 | `FindVehicles` | player, vehicles | 6 | | {player} has found one of {vehicles} | {player} odnalazł pojazd {vehicles} |
| G19 | `VehiclesDied` | vehicles | 1 | | none of {vehicles} is left | nie ma już żadnego pojazdu {vehicles} |
| G1 | `BuildVehicles` | player, vehicle type, n, tag→vehicles | 2 | | {player} owns at least {n} {vehicle type} [and they get tag {vehicles}] | {player} ma co najmniej {n} × {vehicle type} [i dostają etykietę {vehicles}] |
| G57 | `NumberOfVehiclesInArea` | player, vehicle type, n, area | 4 | | {player} has at least {n} {vehicle type} within {area} | {player} ma co najmniej {n} × {vehicle type} w {area} |
| G4 | `GoodsInVehicles` | vehicles, good, n | 3 | | {vehicles} carry at least {n} {good} | pojazdy {vehicles} wiozą co najmniej {n} × {good} |
| G60 | `NumberOfGoodsInVehiclesInArea` | player, vehicle type, good, n, area | 0 | | {vehicle type} of {player} within {area} carry at least {n} {good} | {vehicle type} gracza {player} w {area} wiozą co najmniej {n} × {good} |
| G33 | `IsHumanInVehicle` | people, vehicles | 0 | | all of {people} are aboard {vehicles} | wszyscy z {people} są na pokładzie {vehicles} |
| G14 | `FindHumansByVehicles` | vehicles, people, range | 0 | | one of {vehicles} is within {range} of one of {people} | pojazd {vehicles} jest najwyżej {range} od kogoś z {people} |
| G15 | `FindVehiclesByVehicles` | vehicles, vehicles2, range | 0 | | one of {vehicles} is within {range} of one of {vehicles2} | pojazd {vehicles} jest najwyżej {range} od pojazdu {vehicles2} |
| G17 | `FindHousesByVehicles` | vehicles, houses, range | 0 | | one of {vehicles} is within {range} of one of {houses} | pojazd {vehicles} jest najwyżej {range} od budynku {houses} |
| R2 | `SetVehicle` | player, tribe, vehicle type, point, vehicles, on/off (captain) | 154 | | create a {vehicle type} for {player} at {point} [tagged {vehicles}] [with its captain] | stwórz {vehicle type} dla gracza {player} w {point} [z etykietą {vehicles}] [z kapitanem] |
| R24 | `SendVehicle` | vehicles, point | 49 | | send {vehicles} to {point} | wyślij {vehicles} do {point} |
| R25 | `DockVehicle` | vehicles, point | 30 | | dock {vehicles} at the shore at {point} | przybij {vehicles} do brzegu w {point} |
| R89 | `AttachHumanToVehicle` | people, vehicles | 77 | | put {people} aboard {vehicles} | wsadź {people} na {vehicles} |
| R90 | `DetachHumanFromVehicle` | people | 74 | | let {people} get off | wysadź {people} z pojazdu |
| R34 | `ChangeVehiclesPlayerId` | vehicles, player | 28 | | hand {vehicles} over to {player}, crews stay | przekaż {vehicles} graczowi {player}, załogi zostają |
| R6 | `RemoveVehicles` | vehicles | 16 | | remove {vehicles} from the map | usuń {vehicles} z mapy |
| R95 | `RemoveVehiclesWithMissionId` | vehicles, on/off (crew) | 0 | | remove up to 50 of {vehicles} [with their crews] | usuń najwyżej 50 pojazdów {vehicles} [razem z załogą] |
| R99 | `ChangeMissionIdOfVehicles` | vehicles, vehicles2 | 12 | | change tag {vehicles} to {vehicles2} | zmień etykietę {vehicles} na {vehicles2} |
| R94 | `ChangeMissionIdOfVehiclesInRange` | player, vehicles, area | 0 | | give tag {vehicles} to the vehicles of {player} within {area} | nadaj etykietę {vehicles} pojazdom gracza {player} w {area} |
| R98 | `ChangeMissionIdOfPlayersVehiclesOnContinent` | player, point, vehicles | 0 | | give tag {vehicles} to the vehicles of {player} on the land of {point} | nadaj etykietę {vehicles} pojazdom gracza {player} na lądzie {point} |

### Buildings

| # | Name | Slots | Uses | C | English | Polski |
| --- | --- | --- | --- | --- | --- | --- |
| G3 | `BuildHouses` | player, house type, n, tag→houses | 165 | C | {player} has at least {n} finished {house type} [and they get tag {houses}] | {player} ma co najmniej {n} ukończonych {house type} [i dostają etykietę {houses}] |
| G55 | `NumberOfHousesInArea` | player, house type, n, area | 33 | | {player} has at least {n} finished {house type} within {area} | {player} ma co najmniej {n} ukończonych {house type} w {area} |
| G20 | `HousesDied` | houses | 41 | | none of {houses} is standing | żaden budynek {houses} już nie stoi |
| G10 | `FindHouses` | player, houses | 0 | | {player} has found one of {houses} | {player} odnalazł budynek {houses} |
| G23 | `BuildHouseOnContinent` | player, point, house type | 0 | | {player} has a finished {house type} on the land of {point} | {player} ma ukończony {house type} na lądzie {point} |
| R3 | `SetHouse` | player, building, level, on/off (finished), point, houses | 30 | | build a {building} for {player} near {point} [as a site] [tagged {houses}] | postaw {building} dla gracza {player} koło {point} [jako plac budowy] [z etykietą {houses}] |
| R7 | `RemoveHouses` | houses | 3 | | remove {houses} | usuń budynki {houses} |
| R35 | `ChangeHousesPlayerId` | houses, player | 28 | | hand {houses} over to {player} | przekaż budynki {houses} graczowi {player} |
| R81 | `RemoveHPsOfHousesInArea` | player, area, n | 99 | | damage the buildings of {player} within {area} by {n} | uszkodź budynki gracza {player} w {area} o {n} |
| R87 | `RemoveHPsOfHousesInAreaX` | as R81, houses | 0 | | as R81, sparing {houses} | jak R81, z pominięciem {houses} |
| R71 | `SetHouseExtensionLevel` | houses, n (level) | 1 | | rebuild {houses} at level {n} | przebuduj {houses} na poziom {n} |
| R93 | `SetHouseBehaviourFlag` | houses, bit, on/off | 113 | | make {houses} indestructible [or not] (bit 0) | uczyń {houses} niezniszczalnymi [lub nie] (bit 0) |
| R88 | `SetHouseOverlayState` | houses, n (overlay 0-9), on/off | 0 | | show [or hide] overlay {n} on {houses} | pokaż [lub ukryj] nakładkę {n} na {houses} |
| R91 | `SetHouseBuildForbiddenArea` | area, on/off | 150 | | forbid [or allow] building within {area} | zabroń [lub zezwól] budować w {area} |
| R47 | `1 Open/0 CloseWallGate` | player, point, on/off | 14 | | open [or close] the gate of {player} at {point} | otwórz [lub zamknij] bramę gracza {player} w {point} |

### Goods, tributes and technology

| # | Name | Slots | Uses | C | English | Polski |
| --- | --- | --- | --- | --- | --- | --- |
| G30 | `PayTribute` | tribute | 702 | C | {tribute} is paid | {tribute} jest zapłacona |
| G54 | `NumberOfGoodsInArea` | player, good, n, area | 113 | C | at least {n} {good} lie or are stored by {player} within {area} | w {area} leży lub jest w magazynach gracza {player} co najmniej {n} × {good} |
| G56 | `NumberOfGoodsInHousesInArea` | player, good, n, area | 8 | | buildings of {player} within {area} hold at least {n} {good} | budynki gracza {player} w {area} mają co najmniej {n} × {good} |
| G6 | `GoodsGlobal` | player, good, n | 11 | | {player} has at least {n} {good} in stock | {player} ma w zapasach co najmniej {n} × {good} |
| G5 | `GoodsInHouses` | houses, good, n | 10 | | {houses} hold at least {n} {good} | budynki {houses} mają co najmniej {n} × {good} |
| G42 | `NumberOfGoodsTraded` | player, player2, n | 3 | | traders of {player} have taken at least {n} goods from {player2} | handlarze gracza {player} odebrali co najmniej {n} towarów od gracza {player2} |
| G39 | `GoodProduceable` | player, tribe, good | 150 | C | {player} ({tribe}) can make {good} | {player} ({tribe}) umie wytwarzać {good} |
| G38 | `JobEnabled` | player, tribe, job | 34 | | {player} ({tribe}) has the trade {job} | {player} ({tribe}) ma dostępny zawód {job} |
| G53 | `ChestNearPos` | area | 6 | | an unopened chest lies within {area} | w {area} leży nieotwarta skrzynia |
| R27 | `CreateTribute` | tribute, player, player2, text | 995 | C | open {tribute}: {player} pays {player2}, titled "{text}" | otwórz {tribute}: {player} płaci graczowi {player2}, opis „{text}” |
| R28 | `AddTributeGoods` | tribute, good, n | 1135 | C | add {n} {good} to {tribute} | dodaj {n} × {good} do {tribute} |
| R58 | `ClearTribute` | tribute | 818 | C | withdraw {tribute} | wycofaj {tribute} |
| R31 | `AddGoodsToHouses` | houses, good, n | 459 | C | put {n} {good} into {houses} | włóż {n} × {good} do {houses} |
| R41 | `AddGoodsToAnyStock` | player, good, n | 29 | C | put {n} {good} into the storehouses of {player} | włóż {n} × {good} do magazynów gracza {player} |
| R40 | `AddGoodsToVehicle` | vehicles, good, n | 14 | | load {n} {good} onto {vehicles} | załaduj {n} × {good} na {vehicles} |
| R64 | `AddGoodsToMapArea` | good, n, area, on/off, player | 206 | | drop {n} {good} within {area} [into the buildings of {player} first] | rozłóż {n} × {good} w {area} [najpierw do budynków gracza {player}] |
| R65 | `RemoveGoodsFromMapArea` | good, n, area, on/off, player | 31 | | take away {n} {good} within {area} [from the buildings of {player} first] | zabierz {n} × {good} z {area} [najpierw z budynków gracza {player}] |
| R38 | `EnableHouse` | player, tribe, house type | 75 | C | make {house type} available to {player} ({tribe}) | udostępnij {house type} graczowi {player} ({tribe}) |
| R30 | `AllowHouse` | player, tribe, house type | 11 | | permit {house type} for {player} ({tribe}) | zezwól na {house type} graczowi {player} ({tribe}) |
| R37 | `EnableJob` | player, tribe, job | 21 | | make the trade {job} available to {player} ({tribe}) | udostępnij zawód {job} graczowi {player} ({tribe}) |
| R29 | `AllowJob` | player, tribe, job | 5 | | permit the trade {job} for {player} ({tribe}) | zezwól na zawód {job} graczowi {player} ({tribe}) |
| R43 | `EnableGood` | player, tribe, good | 101 | | make {good} producible for {player} ({tribe}) | udostępnij wytwarzanie {good} graczowi {player} ({tribe}) |
| R42 | `AllowGood` | player, tribe, good | 34 | | permit {good} for {player} ({tribe}) | zezwól na {good} graczowi {player} ({tribe}) |
| R100 | `SetRandomChestOnPosition` | n (chest kinds), point | 41 | | drop a chest of {n} near {point} | połóż skrzynię {n} koło {point} |
| R51 | `SetRandomChestOnRandomPos` | n (chest kinds) | 0 | | drop a chest of {n} somewhere on the map | połóż skrzynię {n} w losowym miejscu mapy |

### Map and terrain

| # | Name | Slots | Uses | C | English | Polski |
| --- | --- | --- | --- | --- | --- | --- |
| G61 | `IsAnyLandscapeOnPoint` | point | 0 | | something stands on {point} | coś stoi w {point} |
| G62 | `IsLandscapePlayer10ConstructionSignOnPoint` | point | 0 | | a player 10 construction sign stands on {point} (not run) | w {point} stoi znak budowy gracza 10 (nieobsługiwane) |
| R4 | `SetLandscape` | point, landscape, level (size), on/off (force) | 760 | | place {landscape} at {point} [size {level}] [even on taken ground] | postaw {landscape} w {point} [rozmiar {level}] [także na zajętym terenie] |
| R8 | `RemoveLandscape` | point | 446 | C | remove the object at {point} | usuń obiekt z {point} |
| R69 | `RemoveLandscapesInArea` | area | 11 | | remove every object within {area} | usuń wszystkie obiekty w {area} |
| R82 | `RemoveBlockerLandscapeInArea` | area | 1 | | remove the invisible blockers within {area} | usuń niewidzialne blokady w {area} |
| R46 | `RemoveFXWaveLandscapeInArea` | area | 0 | | remove the wave effects within {area} | usuń efekty fal w {area} |
| R79 | `RemoveFXSmokeLandscapeInArea` | area | 1 | | remove the smoke group within {area} | usuń grupę dymów w {area} |
| R83 | `RemoveFX1LandscapeInArea` | area | 1 | | remove fog and waterfalls within {area} | usuń mgłę i wodospady w {area} |
| R84 | `RemoveFX2LandscapeInArea` | area | 1 | | remove fire and smoke within {area} | usuń ogień i dym w {area} |
| R68 | `SetVertexColor` | area, n (tint) | 413 | | tint the ground within {area} with {n} | zabarw ziemię w {area} kolorem {n} |
| R97 | `SetVertexColorOnLand` | area, n (tint) | 17 | | tint the land within {area} with {n} | zabarw ląd w {area} kolorem {n} |
| R61 | `SetWeather` | square, on/off (snow), n (density) | 207 | C | let it rain [or snow] over {square} at {n} | niech pada deszcz [lub śnieg] nad {square} z siłą {n} |

### Messages, camera and briefings

| # | Name | Slots | Uses | C | English | Polski |
| --- | --- | --- | --- | --- | --- | --- |
| R9 | `PlayCutscene` | page, on/off (keep) | 1450 | C | show briefing {page} [and keep it as the current one] | pokaż odprawę {page} [i zostaw ją jako bieżącą] |
| R20 | `SetVisible` | rule, on/off | 506 | C | show [or hide] {rule} in the goals list | pokaż [lub ukryj] regułę {rule} na liście zadań |
| R26 | `PlaySound` | sound, point | 498 | C | play {sound} at {point} | odtwórz {sound} w {point} |
| R85 | `SetCameraPosition` | point | 197 | C | move the camera to {point} | przesuń kamerę do {point} |
| R63 | `SelectHuman` | people, on/off (follow only) | 7 | | select {people} and follow [follow only] | zaznacz {people} i śledź [tylko śledź] |
| R62 | `StartEarthQuake` | time | 122 | | shake the screen for {time} | trzęś ekranem przez {time} |
| R59 | `SetGuiMarker` | n (marker 0-9), point | 20 | | put marker {n} at {point} | postaw znacznik {n} w {point} |
| R102 | `SetMapAreaMarkerMagic` | area, on/off, n (every nth) | 7 | | ring {area} with magic markers [or clear them] | otocz {area} magicznymi znacznikami [lub je usuń] |
| R101 | `SetMapAreaMarker` | area, on/off, n (every nth) | 0 | | ring {area} with markers [or clear them] | otocz {area} znacznikami [lub je usuń] |
| R96 | `SetImportLandscapeMarker` | point, on/off | 0 | | put [or clear] a story marker at {point} | postaw [lub usuń] znacznik fabularny w {point} |
| R73 | `InfoShowString` | player, line, text | 112 | | show "{text}" on line {line} for {player} | pokaż „{text}” w wierszu {line} graczowi {player} |
| R72 | `InfoClear` | player, line | 202 | | clear line {line} for {player} | wyczyść wiersz {line} gracza {player} |
| R74 | `InfoCountGoodsInArea` | player, line, text, good, area, n | 11 | | show "{text}" with the live count of {good} within {area} on line {line} | pokaż „{text}” z bieżącą liczbą {good} w {area} w wierszu {line} |
| R75 | `InfoCountHousesInArea` | player, line, text, house type, area, n | 0 | | as R74, counting finished {house type} | jak R74, licząc ukończone {house type} |
| R76 | `InfoCountHumenInArea` | player, line, text, area, n | 0 | | as R74, counting people | jak R74, licząc ludzi |
| R77 | `InfoCountSoldiersInArea` | player, line, text, area, n | 0 | | as R74, counting soldiers | jak R74, licząc żołnierzy |
| R78 | `InfoCountAnimalsInArea` | player, line, text, species, area, n | 8 | | as R74, counting {species} | jak R74, licząc {species} |

Polish plural forms (1 wojownik, 2 wojowników, 5 wojowników) need the renderer to pick a form per
number; the templates above show the genitive plural, which fits most counts.

## 2. Categories and the common subset

| # | Category | Kategoria | Conditions | Actions |
| --- | --- | --- | --- | --- |
| 1 | Time and rule flow | Czas i przebieg reguł | 6 | 4 |
| 2 | Victory, defeat and campaign | Wygrana, przegrana i kampania | 0 | 8 |
| 3 | Players and diplomacy | Gracze i dyplomacja | 4 | 6 |
| 4 | People and animals | Ludzie i zwierzęta | 13 | 16 |
| 5 | Places and movement | Miejsca i ruch | 13 | 4 |
| 6 | Vehicles and ships | Pojazdy i statki | 11 | 11 |
| 7 | Buildings | Budynki | 5 | 10 |
| 8 | Goods, tributes and technology | Towary, daniny i technologia | 9 | 16 |
| 9 | Map and terrain | Mapa i teren | 2 | 11 |
| 10 | Messages, camera and briefings | Komunikaty, kamera i odprawy | 0 | 17 |

The picker opens on a "Common" list above the ten groups, in corpus order. Common conditions (16):
`TimeGone`, `FindPosByPlayersMapMoveable`, `PayTribute`, `FindPosByHumans`, `HumansDied`,
`IsMissionDone`, `True`, `PlayerDied`, `IfMissionIsActive`, `BuildHouses`, `GoodProduceable`,
`PlayerSeen`, `NumberOfHumansDied`, `NumberOfGoodsInArea`, `DiplomacyState`, `Population`.

Common actions (23): `ActivateMission`, `SetHuman`, `DeactivateMission`, `PlayCutscene`,
`ExploreArea`, `SetHumanX`, `AddTributeGoods`, `CreateTribute`, `ClearTribute`, `SetDiplomacy`,
`SetAnimal`, `SendHuman`, `SetVisible`, `PlaySound`, `AddGoodsToHouses`, `RemoveLandscape`,
`ChangeHumanPlayerId`, `SetWeather`, `SetCameraPosition`, `MissionWon`, `MissionFailed`,
`EnableHouse`, `AddGoodsToAnyStock`. In the common list `EnableHouse` appears as the "unlock"
action, which writes the Allow and Enable pair (section 3).

The rule for "common" is corpus use above about 200 lines or a need of every first map (win, lose,
unlock, reward). Frequent lines that need format knowledge stay out: `SetLandscape` (pressure plates),
`SetVertexColor`, `SetHumanBehaviourFlag`, `MoveUnitsInArea`.

Search matches the English and Polish template, the category, the original opcode name and synonyms
("spawn", "create", "teleport", "reveal", "fog", "kill", "die"), so an author who knows the original
names still finds `SetHumanX`.

## 3. How rules run, in author terms

What the author needs to know, in the order the UI teaches it:

1. Every 3 seconds the game checks every switched-on rule, top to bottom. It also checks once when
   the map opens, so an opening briefing shows at once.
2. A rule fires when enough of its conditions hold ("all", "any", "at least half", "none"). Firing
   switches the rule off, then runs its actions in order.
3. A rule fires once. To fire again it must be switched on again, by itself (a loop) or by another
   rule.
4. A rule's timer starts when the rule is switched on. "10 minutes have passed" in a rule switched on
   at minute 20 fires at minute 30.
5. Conditions are read fresh every check and never remembered. A unit that walks out of the area
   makes the condition false again.

Each concept below names the trap and how the UI handles it.

| Concept | What the engine does | UI proposal |
| --- | --- | --- |
| Rule state | `active` 0/1 at load; cleared on firing; `ActivateMission` sets it | Three badges: Off, Waiting, Done. "Starts switched on" checkbox in the rule header |
| Firing once | the active flag clears before the actions run | Sentence ends with "once" or "every time" |
| Loop | 617 rules switch themselves on again (`ActivateMission` of their own index) | A "Repeat" toggle that writes that action; open question 3 |
| Rule clock | `TimeGone` counts from the activation tick; a never-activated rule holds clock 0 | Template says "since this rule switched on", or "since the map started" for a rule that starts on and nothing re-activates |
| Check cadence | a pass every 36 ticks (3 s) plus one at load | Times shown as mm:ss; a hint that the game acts within 3 seconds of the time |
| How many must hold | `successfullif` 0 all, 1 any, 2 at least half, 3 none; other values never | A dropdown that also changes the joiner word: AND, OR, "at least half of", "none of". Corpus: 6,350 all, 628 any, 244 none, 12 half |
| No conditions | holds at once under all, half and none; never under any | Shown as "WHEN the rule is switched on"; under "any" a warning |
| Order | rules visited by index; one switched on by an earlier rule fires in the same pass; a briefing stops the pass after its rule | List order is run order. A rule with "show briefing" carries a note "later rules wait for the next check" |
| Actions after switching off | `DeactivateMission` or `DisableAll` does not stop the rest of the issuing rule's actions | Nothing to hide; the sentence reads correctly |
| Three ways to ask about a rule | `IfMissionIsActive` reads the flag; `IsMissionDone` reads the stored result of the last check, true after firing until re-armed and true for a never-checked "none" rule; `CheckMission` evaluates now without firing and redraws random timers | Name them "is switched on", "is done", "would fire now". The third is advanced and warns when the target has a timer and is never switched on |
| Goals list | `visible` plus `description`; a missing `description` reads string 0, `-1` hides | A "Show in the goals list" toggle with the text edited inline; the editor always writes an explicit description |
| Main goal line | an active, visible, described rule with only `True` and a briefing stays listed until the player wins | The opening briefing recipe offers it as "main goal" |
| Tags | a mission object id names a group, not one object; 0 is every human without an id, which is nearly everyone | Named tags ("Bjarni", "Wave 2"), numbers hidden. Id 0 only through an explicit "everyone without a tag" choice with a warning |
| Conditions that tag | `BuildHumans`, `BuildHouses`, `BuildVehicles` stamp the tag on what they count (12345 skips it for humans) | The tag part is optional and labelled "and give them tag" |
| Amount 0 | the counting goals still need one match; the area and death goals hold at 0 | Amount fields start at 1; 0 warns with the opcode's meaning |
| Dead tag | `HumansDied` holds when nobody carries the tag, including a tag nothing has received yet | Check tab warns when no placement or earlier action gives the tag |
| Silent removal | `RemoveHumans` counts no death and leaves no body | The sentence says "no death counted" |
| Seats | 0 to 19; 20 is wild or "every player" for some opcodes; seats 16 and up always count as explored | Seat picker shows name and colour; "wild" and "every player" appear only where valid |
| Distance | map points (half-cell nodes), hexagon; rule ranges include the edge, AI ranges and `RemoveLandscapesInArea` exclude it | The area is drawn on the map with the exact cells it covers |
| Diplomacy direction | `SetDiplomacy` sets one direction; maps write both | "Both ways" checkbox, on by default, writes two lines |
| Allow and Enable | Allow is the map's permission, Enable is the progress; Enable does not lift a ban | One action "unlock {house type}" writes both; the two stay separate in the full list |
| Tribute slots | 40 numbered slots; `CreateTribute` starts paid with nothing asked, so `PayTribute` holds until goods are added; at most 5 goods; the receiver gets nothing | A tribute is a named object with a form (payer, receiver, text, goods); slots are assigned by the editor |
| Behaviour mask | a 32-bit mask of traits, some unconfirmed | A checklist of named traits plus presets (section 4) |
| Victory | a map that runs rules is decided only by `MissionWon` and `MissionFailed`, or by its multiplayer goal table; nobody wins by elimination | Check tab warns when no rule makes anyone win; the victory recipe fixes it |
| Losing | `MissionFailed` does not stop the player; scripts follow it with `DisableAll` or `Exit` | The defeat recipe adds both |
| Unknown lines | an unmatched condition reads as always true, an unmatched action does nothing | Shown raw with "the game reads this as always true" or "does nothing" |
| Random timer | a `RandomTimeGone` held back by another condition redraws each check | A hint on the condition when it shares a rule with others |

## 4. Parameter pickers

| Slot | Picker | Map |
| --- | --- | --- |
| player, player2 | dropdown of the Players tab roster with colour, plus "wild" or "every player" where valid | no |
| tribe, species, job, vehicle type, house type, good | dropdown from content, filtered by tribe where the opcode pairs them; icons from the game's art | no |
| building and level | dropdown of the tribe's house records with their levels | no |
| landscape | searchable list of landscape graphics with a thumbnail and the allowed size range | no |
| n, level | number field with the opcode's bounds | no |
| time | mm:ss field | no |
| point | pick a point on the map; shows coordinates and a pin | yes |
| area | click the centre, drag the radius; draws the covered hexagon | yes |
| square | click the centre, drag the half side (weather) | yes |
| range alone (between two tags) | number field with a ruler preview around the first tag's placement | yes |
| land of a point | pick a point; highlights its continent | yes |
| people, vehicles, houses, animals | tag picker: existing tags, "new tag", or "pick on the map", which tags the clicked placement | yes |
| rule | searchable rule list with a "go to" link | no |
| tribute | list of the map's tributes, "new tribute" opens the tribute form | no |
| stance | three buttons | no |
| text | inline text field that writes the string table in the current language; a missing translation counts in the Texts tab | no |
| page | list of briefing pages with a preview; "new page" opens the Texts tab | no |
| sound | list of sound groups by name (the sound bank's `logicSoundType` binding) with a play button | no |
| traits | checklist of behaviour bits, presets from the corpus masks: 272507 (still guard), 8315 (story figure), 512 (slow), 8192 (aggressive), 16384 (ghost), 32 (not controllable) | no |
| chest kinds | checklist of the 11 categories | no |
| signal | name of an "On signal" condition of that seat's computer table, or "new signal" | no |
| line | buttons 1 to 5 | no |
| map | sub-maps of the project (SPEC "Sub-maps") | no |
| tint | swatch palette from the vertex colour table | no |
| marker, overlay | number 0 to 9 with a preview | no |
| on/off | a word pair in the sentence ("open"/"close", "rain"/"snow", "with crew"/"without") | no |

Map interaction is needed for point, area, square, land, ranges between tags, and tag picking. A
selected rule draws all its points and areas on the map at once, labelled with the slot they fill.

## 5. Recipes

A recipe asks a few questions and writes plain rules into a folder named after it. The corpus figures
are from today's 179 generated script sidecars (7,234 rules).

### 1. Opening briefing
Asks: the briefing text; a main goal line for the goals list (optional).
Writes: "Opening briefing", on at start: WHEN always THEN show briefing {page}, kept as current. With a
main goal line the rule is also listed with that text. Corpus: 134 rules have exactly this shape.

### 2. Win by eliminating the enemies
Asks: who wins (default the first human seat); which seats must be out; a victory page.
Writes: "Victory", on at start, all of: {enemy} is out of the game (one condition per seat) THEN show
the page, {winner} wins. On a multiplayer map it also adds a `goalwonbymission` row. Corpus:
`PlayerDied` is the most frequent condition in rules that call `MissionWon`.

### 3. Lose when a character dies
Asks: the character (pick on the map, tagged by the recipe); who loses; a defeat page.
Writes: "Defeat", on at start: WHEN nobody of {hero} is alive THEN show the page, {player} loses,
switch off every rule. Corpus: 256 rules pair `HumansDied` with `MissionFailed`, 194 with `DisableAll`.

### 4. Time limit or survival
Asks: the time; win at the end (survive) or lose at the end (deadline); a page.
Writes: one rule on at start: WHEN {time} have passed THEN show the page, {player} wins or loses, and for
a deadline also switch off every rule. Corpus: `TimeGone` precedes `MissionWon` in 26 rules and
`MissionFailed` in 25. There is no countdown display (section "Unknowns").

### 5. Attack waves
Asks: attacking seat, tribe, trades and counts, spawn point, target point, first wave time, interval,
number of waves or endless.
Writes: "Wave", on at start: WHEN {interval} have passed THEN create {n} {job} for {attacker} at {spawn}
tagged "Wave", send "Wave" to {target}, switch on "Wave" (repeat). For a set number of waves: a chain of
rules, one per wave, each switching on the next. Corpus: 146 rules are exactly time, create, send and
re-arm. For long matches with scaling, suggest the siege module instead.

### 6. Task with a reward
Asks: the task text; what is asked (bring goods to an area, reach a place, build N buildings, gather N
people); the reward (goods to storehouses, units, an unlock, a reveal); a page on completion.
Writes: "Task", on at start and listed with the text: WHEN {condition} THEN the reward actions, show the
page. Corpus: `NumberOfGoodsInArea`, `FindPosByHumans` and `BuildHouses` are the usual asks.

### 7. Shop: pay goods for something
Asks: buyer seat, seller seat, the price (up to 5 goods), what the buyer gets, repeatable or once.
Writes: "Shop opens", on at start: WHEN always THEN open the tribute, add each good, switch on "Shop".
"Shop": WHEN the tribute is paid THEN the reward, [open the tribute again with the same goods, switch
on "Shop"]. The tribute is opened and priced in one rule, so it is never paid empty. Corpus: 702
`PayTribute` lines; 192 such rules re-arm themselves.

### 8. Reach a place
Asks: whose units (any unit of a seat, or a tagged character); the area; what happens (page, reveal,
next task).
Writes: "Reach {name}": WHEN a person or vehicle of {player} is within {area} (or one of {people} is
within {area}) THEN the chosen actions. Corpus: the two most used conditions after `TimeGone`.

### 9. Reveal an area
Asks: for whom; the area or the whole map; when (at start, after a time, when another rule is done).
Writes: one rule: WHEN {trigger} THEN reveal {area} to {player} [move the camera to it]. Corpus: 1,412
`ExploreArea` lines.

### 10. Change of sides
Asks: the two seats; the new stance; when (time, a rule done, a seat met); lock the stance; a page.
Writes: WHEN {trigger} THEN {A} treats {B} as {stance}, {B} treats {A} as {stance}, [lock the stances],
show the page. Corpus: 632 `SetDiplomacy` lines, mostly in pairs.

### 11. A village joins you
Asks: the village seat; the player; the trigger (met, reached, task done).
Writes: WHEN {player} has met {village} THEN hand everything of {village} to {player}, show the page.
This is the shape of the first rule of several campaign maps.

### 12. Unlock a building, trade or good
Asks: the seat, the tribe, what to unlock, when.
Writes: WHEN {trigger} THEN permit and make available {house type} (both lines), [show a page]. It
reminds the author that a thing locked from the start is set in the Players tab permissions.

### 13. Open a path
Asks: the objects to remove (pick on the map or an area); the trigger (a unit reaches a point, a task
done, a time).
Writes: WHEN {trigger} THEN remove the object at {point} (one line each) or every object within {area},
[play a sound], [show a page]. Corpus: 269 rules pair `FindPosByPlayersMapMoveable` with
`RemoveLandscape`.

### 14. Reinforcements
Asks: seat, units, arrival point, by land or by ship, the trigger.
Writes: WHEN {trigger} THEN create the units [and a ship with its captain, put them aboard, dock it],
move the camera, show a page.

## 6. Computer players (advanced tab)

Marking a seat as computer-run is enough (SPEC). This tab edits the per-seat table that the Map AI
runs, in the same sentence form. Condition slot numbers are hidden behind names; slot 100000 reads
"always" and 100001 "never". Times are shown as mm:ss whatever the line stores (minutes, seconds or
ticks).

Seat switches, shown as a form at the top of each seat:

| Field | Line | Control |
| --- | --- | --- |
| Map AI off and computer off | `AI_Disable` | checkbox |
| Computer player off | `HAI_Disable` | checkbox |
| Computer modules off | `HAI_Disable<Module>` | seven checkboxes: resources, signposts, homes, building, upgrades, military, roads |
| People it breeds toward, and its cap | `AI_UnitLimit`, `AI_MaxUnitLimit` | numbers (80 when unset; 0 for no cap) |
| Where idle soldiers stand | `AI_SoldiersDefaultPosition` | area picker |

Conditions:

| Kind | Uses | English | Polski |
| --- | --- | --- | --- |
| `True` | 22 | always | zawsze |
| `OnTime` | 1 | {time} after the map starts | {time} od startu mapy |
| `OnTimer` | 13 | off for {delay}, then on for {on} and off for {off}, repeating | wyłączony przez {delay}, potem na zmianę włączony {on} i wyłączony {off} |
| `OnConditions` | 232 | all of / any of {conditions}; not {condition}; either of {a} and {b} | wszystkie / któryś z {conditions}; nie {condition}; jeden z {a} i {b} |
| `OnConditionChangeDelayed` | 1 | {time} after {condition} turned on [or off] | {time} po włączeniu [lub wyłączeniu] {condition} |
| `OnDiplomacyChange` | 0 | {from} treats {to} as {stance} | {from} traktuje {to} jako {stance} |
| `OnCreatureInRange` | 59 | a unit of {player} [enemy only] [soldier only] is within {area} | jednostka gracza {player} [tylko wroga] [tylko żołnierz] jest w {area} |
| `OnHouseInRange` | 314 | a [finished] {house type} of {player} [enemy only] stands within {area} | [ukończony] {house type} gracza {player} [tylko wroga] stoi w {area} |
| `OnPlayerSeen` | 0 | {seer} has met {seen} | {seer} napotkał {seen} |
| `OnPlayerDead` | 0 | {player} is out of the game | {player} odpadł z gry |
| `OnNumberOfSoldiers` | 143 | {player} has at least {n} soldiers | {player} ma co najmniej {n} żołnierzy |
| `OnExternal` | 36 | the rules raised signal {name} [starts raised] | reguły dały sygnał {name} [na starcie dany] |

The sticky flag reads "and stays true once it held". `OnCreatureInRange` and `OnHouseInRange` are
judged on every tenth AI turn (50 s), which the UI states, since an author will expect an instant
reaction. Their ranges exclude the edge.

Tasks:

| Kind | Uses | English | Polski |
| --- | --- | --- | --- |
| `Defend` | 962 | WHILE {condition}, defend {area} with {min} to {max} soldiers, weight {priority} | DOPÓKI {condition}, broń {area} siłami od {min} do {max} żołnierzy, waga {priority} |
| `Attack` | 41 | WHILE {condition}, attack {area} with {min} to {max} soldiers, regroup at {point}, stance {stance} | DOPÓKI {condition}, atakuj {area} siłami od {min} do {max} żołnierzy, zbiórka w {point}, postawa {stance} |
| `CreateCreatures` | 237 | WHEN {condition}, create {n} {job} ({tribe}) at {point} [tagged {people}] [once] | KIEDY {condition}, stwórz {n} × {job} ({tribe}) w {point} [z etykietą {people}] [raz] |
| `ChangeDiplomacy` | 0 | WHEN {condition}, treat {player} as {stance}, once | KIEDY {condition}, traktuj {player} jako {stance}, raz |
| `SelfDestroyPlayer` | 0 | WHEN {condition}, let every person of this seat go, once | KIEDY {condition}, uwolnij wszystkich ludzi tej strony, raz |

`AI_MainTask_BuildHouse` is not decoded and four recognized keywords do nothing; existing lines stay
raw. Priority is a weight: active tasks share the free soldiers in proportion to it, so the UI calls it
"weight" and shows the resulting share in a preview. A seat with no task defends its centre.

The bridge between the two tabs is the signal: a rule's "raise signal" action and an AI `OnExternal`
condition name the same thing. The UI makes the signal a named object shared by both, so the author
never types slot numbers.

## 7. Modules

Each module is a panel in a Modules section of the Players tab (open question 9), off until switched
on. Fields follow `packages/data/src/map-modules/`; bounds come from the schema.

**Siege.** Five groups on one page, top to bottom:
- Stronghold: seat, keep building, keep point and range (map), tribe of the spawned men, trade mix
  (rows of trade and weight).
- Attacks: a launch table (time, men on foot, ships, optional notice), the repeat block (every N
  seconds, cycling wave sizes), end rule (share dead, or seconds after launch), the default notice.
- Targets: one row per targeted seat: seat, raider seat, march point (map), up to 5 sea landings each
  as a pair of map points (spawn at sea, landing shore).
- Guard: base cap, per-seat step and its time, per-seat max, and the refill pulse (every, base, step,
  step time, max).
- Optional parts, each a switch with its fields: landings (ship type, men per ship, notice, reveal
  radius), catapult respawn time, builders count, porters (count, cart type, flag point and radius),
  tower garrison (trade and count rows).
A timeline strip above the form draws the launches and the repeat beat over the first hour.

**Gear schedule.** The seats it applies to, then a list of steps sorted by time. Each step: time,
optional notice, grants (goods list, chance, extra chance) and weapon upgrades (from good, to good).

**Heroes.** A list of placed defenders. Each row: seat, tribe, trade, point (map), hitpoints,
equipment (goods list), name (inline text), hero look (checkbox), drawn size percent. Placing a hero on
the map from the Objects tab could fill this list; open question 9.

**Death drops.** A seat checklist: "fallen characters of these seats drop nothing".

**Demobilized start.** One checkbox: "computer-run seats start with civilians instead of soldiers".

**Room defaults.** Ore richness: three buttons (2, 3, 5) or "lobby default".

**Mode.** "This map is a mode of": a map picker by folder name, plus the mode's name and one line
about it as inline texts. Shown only when the author asks to make a mode.

The `objects` list of `opennorthland.json` is a terrain edit, so the Objects tab writes it and the
Rules tab never shows it.

## 8. Large scripts

Today's content has a median of 26 rules per map and a largest of 526 (Walhalla); 98 percent of the
7,234 rules carry a `debuginfo` name, 86 percent have one condition, and one rule is referenced by up to
100 others.

- **Rows.** One line per rule: state badge, name, the first condition and first action as a short
  sentence, counts of the rest. A rule opens in place. A virtual list keeps 526 rows cheap.
- **Folders.** Contiguous blocks in run order, collapsible, named by the author or by a recipe.
  Imported maps start with one folder; an "auto-group" command proposes folders from name prefixes and
  activation chains for the author to accept.
- **Search.** Over names, sentence text, goals list text, and slot values ("Bjarni", "player 3",
  "food_simple").
- **Filters.** State at start (on, off), listed in the goals list, category of any line, uses a tag,
  uses a seat, has warnings, raw lines, unused (no rule switches it on and it does not start on).
- **Used by.** Each rule shows the rules that switch it on or off, show it, or ask about it, and each
  tag and tribute shows its users. A graph view of activation chains is a later step.
- **Duplicate.** Copies a rule or a folder; references inside the copy that point into the copied set
  are rewired to the copies.
- **Enable or disable.** A per-rule "left out" switch that the editor keeps and the export drops,
  for trying a map without a rule. Open question 7.
- **Bulk edit.** Over a selection: move to a folder, set "starts on", change a seat in every slot
  (seat 3 to seat 4), shift a time by an amount, replace a tag.
- **Delete with references.** The dialog lists every line that names the rule. The author chooses to
  remove those lines too, or to keep them as broken references that the problem list shows. Because
  rules have stable identifiers (SPEC "Map format"), deleting or moving a rule never shifts another
  rule's references; positions are written only when the game's format needs them.

## Open questions for the owner

1. **Names in the UI.** (a) Rule, condition, action, with "task" for a rule in the goals list;
   (b) mission, goal, result as the original. Recommendation: (a), with the original name in a tooltip
   for experienced authors.
2. **Folders and order.** (a) Folders are contiguous blocks and the list is run order; (b) folders are
   tags and order is a hidden detail. Recommendation: (a). Order changes behaviour within a 3-second
   pass, and what the author sees should be what runs.
3. **Repeat.** (a) A "Repeat" toggle that writes the self-activation action; (b) the action stays an
   ordinary line. Recommendation: (a), shown only when the action is the rule's last one, so nothing
   about running changes.
4. **Tag numbers.** (a) Named tags only, numbers hidden; (b) names with the number beside them.
   Recommendation: (a), with the number in an advanced field, since imported maps use one number for
   several groups (`200` on 1,385 settlers).
5. **Recipes after generation.** (a) One-way: plain rules in a folder; (b) re-editable recipe
   objects. Recommendation: (a) for the first version; (b) needs a stored recipe document and rules
   that may not be hand-edited.
6. **Quirks of the original.** (a) Keep them and warn in the Check tab (amount 0, empty tags, tributes
   opened empty, unknown lines as `True`); (b) let the editor's sentences mean something cleaner and
   translate on save. Recommendation: (a). One meaning for the game and the editor.
7. **Disabled rules.** (a) A "left out" switch kept only by the editor; (b) no such switch, the author
   deletes or switches off with a rule. Recommendation: (a), stored in the editor's metadata of the
   rule. It needs a field the game ignores.
8. **Opcodes the game does not run.** `CloseMap` and the player 10 sign condition. (a) Hide from the
   picker, show existing lines with a warning; (b) list them greyed. Recommendation: (a).
9. **Where modules and heroes live.** (a) A Modules panel in the Players tab, heroes placed from the
   Objects tab; (b) a separate Modules tab. Recommendation: (a). SPEC's tab list has no Modules tab.
10. **Victory setup.** (a) A "how the match ends" choice in the Players tab that writes both the
    rules and the multiplayer goal rows; (b) the author writes them by hand. Recommendation: (a),
    since a map with rules decides nothing on its own.

## Unknowns to verify

- The two duplicate tag actions (R56, R66): which one the editor writes on save, and whether import
  keeps the original spelling for round trips.
- Which content lists the editor can read for each picker: the sound group names by
  `logicSoundType`, the vertex colour table, the house records per tribe with levels, the landscape
  sizes. Each exists in generated content; their reach from an editor mode is open (SPEC "Open").
- Continent ids come from the map's `continents` lane. A new map made in the editor needs that lane
  computed, or the continent conditions read unknown.
- A countdown on screen: the info lines count goods, buildings, people, soldiers and animals, never
  time. A deadline recipe shows no timer unless the engine adds one.
- The behaviour bits marked as readings in MISSIONS.md, before the trait presets carry plain names.
- The briefing page id and the sub-map pair: how the rebuilt format names them (stable ids or
  numbers), since `PlayCutscene` and `StartSubMission` take numbers today.
- Whether a skirmish map that gains one rule should switch from elimination to script victory, as it
  does today, or whether the editor should offer an elimination fallback.
- The Polish plural rule for counted slots and the gender of nouns in templates ("ukończonych {house
  type}"): the content names need grammatical data, or the templates need a neutral form.
- `RandomTimeGone` redraws and `CheckMission` probes use the simulation's random stream; an editor
  preview of when a rule fires cannot show a fixed time.
- `SetMapAreaMarker` (R101) is absent from the shipped result reference and unused; its ring walk is a
  reading. Keep it in the advanced list until confirmed.
