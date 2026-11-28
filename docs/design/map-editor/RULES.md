# Map editor: rules

The rule vocabulary of the editor's Reguły stage and of the per-seat computer plan: the sentence
model, the catalogue, the pickers, the recipes and the forms. Nothing here is implemented. The engine
facts come from [MISSIONS.md](../../formats/MISSIONS.md) (semantics and corpus counts), the opcode
tables in `packages/data/src/missions/opcodes.ts`, the evaluator list in
`packages/sim/src/systems/missions/supported.ts`, the script schema in
`packages/data/src/schema/maps/script.ts` and the module schemas in `packages/data/src/map-modules/`.
The owner's decisions are in [SPEC.md](SPEC.md) and win over this file; [UI.md](UI.md) places every
control and [GLOSSARY.md](GLOSSARY.md) owns the interface words. The words the game already uses come
from the text catalogues in `packages/app/src/i18n/catalogs/` and the Knowledge articles in
`packages/app/src/i18n/knowledge/`.

## Words

The stage is **Reguły** (Rules). One item is a **reguła** (rule): one `[MissionData]` section. Its
parts are **Warunki** (Conditions), the `goal` lines, and **Skutki** (Actions), the `result` lines.

The game itself calls a map's script "misja" (mission): "Cele misji", "Księga misji", "Misja ogłasza
wygraną albo porażkę" in the Knowledge article "Cele misji i koniec gry". The editor keeps "Reguły" on
its labels, and search matches "misja", "mission", "trigger" and "wyzwalacz".

| Polish | English | Game source or search alias |
| --- | --- | --- |
| Reguła | Rule | alias: misja, mission, trigger |
| Warunek | Condition | alias: goal, cel; the opcode name |
| Skutek | Action | alias: result, akcja, wynik; the opcode name |
| Włączona na starcie | Switched on at start | alias: `active 1` |
| Raz / Powtarzaj | Once / Repeat | SPEC "Rules"; alias: `ActivateMission` |
| Cele misji | Mission objectives | the mission book's "Cele" tab (`missionBook.goalsKicker`) |
| Pokaż w celach misji | Show in mission objectives | alias: `visible`, `description` |
| Księga misji | Mission book | `missionBook.tabsLabel` |
| Odprawa | Briefing | `missionBook.noBriefing`; alias: cutscene, `PlayCutscene` |
| Gracz 0 to 15 | Player 0 to 15 | the script numbers of the sim's 16 seats (SPEC "Naming"); the word "gracz" as in `tradeForeignHouse` |
| Dzikie / Wszyscy gracze | Wild / Every player | script player 20, only where the opcode reads it so (MAP-FORMAT.md "Identifiers": `'wild'`, `'every'`) |
| Grupa | Group | SPEC "Rules"; alias: mission object id, etykieta, tag; the number |
| Punkt, Obszar | Point, Area | SPEC "Rules"; alias: the coordinates |
| Hex | Hex | Knowledge distances ("Zwiadowca widzi na 12 hexów"); one step between neighbouring script nodes (MAP-FORMAT.md units) |
| Stosunek: przyjazny, neutralny, wrogi | Attitude: friendly, neutral, hostile | `diplomacyWindow.attitude`, `diplomacyStances` |
| Trybut | Tribute | `diplomacyWindow.tributes`, `tribute` |
| Odkrycie | Discovery | `technologyRequires` "Wymagane odkrycia"; the Enable opcodes read „dostaje odkrycie” |
| Odkryj (obszar) | Reveal (an area) | Knowledge "Mgła i widzenie" ("raz odkryty pozostaje widoczny"); alias: odsłoń, reveal, mgła |
| Zakaz mapy | Map ban | Knowledge "Zawody i szkoła": "Zakazy mapy zostają"; the Allow opcodes |
| Wehikuł | Vehicle | the game's windows and minimap filter („Wehikuły”, `vehicle`); alias: pojazd, the Knowledge article "Pojazdy i statki" |
| Wiersz informacji | Info line | the game's word for the script's lines in the top right corner (content catalogue, scene "Prezentacja skryptu"); alias: napis na ekranie |
| Sygnał | Signal | editor word; alias: external flag, `SetExternalFlag`, `OnExternal` |
| Zachowanie | Behaviour | editor word; alias: behaviour flags, the mask number |
| Gotowe reguły | Recipes | editor word; alias: przepis, recipe, szablon |
| Folder | Folder | SPEC "Naming": a container of rules |
| Dodatki | Add-ons | SPEC "Naming": the modules of `opennorthland.json`, a tab of the Reguły stage |
| Mapa podrzędna | Sub-map | editor word; alias: sub-mission, `StartSubMission`; single-player only |
| Jak kończy się gra | How the match ends | SPEC "Rules"; Knowledge "Jak kończy się mapa" |

A player shows as its script number from 0 with its authored name, or the lobby colour name when it
has none: „gracz 2 (czerwony)” in a sentence, a chip „2 czerwony” (SPEC "Naming"). The lobby and the
result screen label the same seat „Gracz {n}” counted from 1 (`lobby.playerSlotLabel`), so the editor
never shows that second number. Positions are nodes of the half-cell lattice and distances hexes,
the script's own units, both labelled „hexy”; a value typed from a script needs no conversion, and
the status bar shows the cursor in the same units so a position read off the map can be typed into a
rule.

The **Original name** column of the catalogue below is the search alias of each condition and
action: search, the picker's description line and the tooltip carry it, so `SetHumanX` finds "gracz
dostaje". An "Oryginalne nazwy" switch prints it under every sentence for an author who reads
scripts.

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

The picker hides the two opcodes the game does not run, `IsLandscapePlayer10ConstructionSignOnPoint`
(G62) and `CloseMap` (R15). An existing line of either keeps its place and carries a warning that the
game ignores it; the catalogue rows below keep them for that warning text.

### Slots

A slot is one field of a sentence. Slots keep their English names in both language columns; the UI
shows the picked value in its place. `[...]` is a part shown only when it is set.

| Slot | Meaning | How it renders | Format kind |
| --- | --- | --- | --- |
| `{player}`, `{player2}` | a seat, 0 to 15 as scripts count; script player 20 is wild or "every player" where the opcode says so | the number with the seat's name, or its lobby colour name, beside it | 1, 2 |
| `{tribe}` | a tribe | the game's tribe name ("Wiking", "Frank") | 3 |
| `{species}` | an animal kind, written in the tribe kind | the game's animal name | 3 |
| `{job}` | a profession; also the animal age for `SetAnimal` (`adult_animal`) | the game's profession name | 4 |
| `{vehicle type}`, `{house type}`, `{good}` | content names | the game's name | 5, 15, 6 |
| `{building}` | a house record name plus `{level}`, per tribe | the game's name, which carries the level ("Kuźnia (poziom 2)") | 19, 8 |
| `{landscape}` | a landscape graphic name | thumbnail and graphic name | 18 |
| `{n}` | a count | a number | 7 |
| `{time}` | seconds of game time | minutes and seconds with their units, „10 min”, „1 min 30 s”, „45 s”; the field also accepts seconds | 35 |
| `{range}` | a distance in hexes: steps between nodes of the half-cell lattice, hexagon metric | a number with "hex" | 9 |
| `{point}` | a named point (Punkt); its coordinates are script nodes | the name in quotes | 16, 17 |
| `{area}` | a named area (Obszar): a point and a range in hexes, a hexagon | the name in quotes | 16, 17, 9 |
| `{square}` | a named square (Kwadrat): a point and a half side in hexes, a place of its own kind (weather only) | the name in quotes | 16, 17, 9 |
| `{people}`, `{vehicles}`, `{houses}`, `{animals}` | a named group of the slot's kind (MAP-FORMAT.md groups `people`, `vehicles`, `buildings`, `animals`); the mission object id stays hidden; or „wszyscy bez grupy”, below | the name in quotes; „wszyscy bez grupy” unquoted with its number, „z grupy 0 (wszyscy bez grupy, u wszystkich graczy)” | 10, 12, 14 |
| `{rule}` | another rule | its name in quotes | 21 |
| `{tribute}` | a named tribute; the editor assigns the slot 0 to 39 | the name in quotes | 28 |
| `{attitude}` | friendly, neutral, hostile | the diplomacy window's adjective | 25 |
| `{text}` | a line of the map's string table, in the language shown beside the field | quoted text | 27 |
| `{page}` | a briefing page | its name (the page's `label`) in quotes | 34 |
| `{sound}` | a sound effect: the stored number is the script's sound id, which the sound bank binds by `logicSoundType` | the bound group's name, or the number for an id no group binds | 26 |
| `{traits}` | the human behaviour mask (MISSIONS.md "Human behaviour flags") | preset name or a list of traits | 29 or 7 |
| `{signal}` | an external AI flag, 0 to 99 | its name in quotes | 24 |
| `{line}` | an info line („wiersz informacji”), 0 to 4 | 1 to 5, top to bottom | 36 |
| `{marker}` | a screen marker slot, 0 to 9 (R59) | the slot number | 14 |
| `{chest kinds}` | the reward category mask of a chest (R51, R100): 1 soldiers, 2 tower, 4 catapult, 8 goods, 16 buildings, 32 empty, 64 potions, 128 amulets, 256 wolves, 512 armours, 1024 lions ([MISSIONS.md](../../formats/MISSIONS.md)) | a list of categories | 7 |
| `{tint}` | a vertex colour index (R68, R97) | a swatch | 7 |
| `{map}` | a sub-map of the map (single-player only), or the campaign id and map id pair of a separate map | its name; a pair shows as „{mission} z kampanii {campaign}” („odblokuj mapę 5 z kampanii 2”) | 31, 22 |
| `{on/off}` | a boolean | a word pair in the sentence | 32 |

In the tables below `[...]` marks an optional part, shown only when set, or, beside an `{on/off}` slot, the
words the sentence uses when the slot is off: „zablokuj [odblokuj]” reads „zablokuj” when on and
„odblokuj” when off. The Slots column says which: an `on/off` slot takes the second reading.

An optional part stores its neutral value while unset (MAP-FORMAT.md "Typed lines"): a group part
`'untagged'` (`BuildHumans`: `'keep'`), a tribe part the seat's own tribe, a behaviour part 0, a size
part 1 (size 0 clears the point), the owner of `SetAnimal` `'wild'` and its age `adult_animal`, a
marker ring's step 1, an info line's second number 0. The sentence hides a part holding its neutral
value; the `[tribe: …]` label also hides when the value equals the seat's tribe.

`Uses` counts lines over the 124 corpus sidecars MISSIONS.md counts. `C` marks the common subset
(section 2). `group→` marks a condition that puts what it counts into a group.

### Sentence grammar

The templates follow these rules so that content names never need declension and a Polish reader
does not hear a translation.

1. **The template owns the noun, the slot fills a name after it.** The template inflects "gracz",
   "grupa", "punkt", "obszar", "reguła", "trybut" for the case the sentence needs; the value after
   it is a number or a quoted name, which Polish does not decline: „graczowi 3”, „do punktu
   „Plaża””, „z grupy „Fala””. The game's trade window writes `'{house} (gracz {player})'` the same
   way.
2. **Content names stand in the nominative singular, after a colon or a count.** Goods, buildings,
   professions, vehicles, animals and tribes appear exactly as the game's catalogue names them, as
   the game's own messages place them ("brakuje: {good}", "Mapa zaleca: {tribe}"). A count reads
   `{n} × {good}`: „8 × Żołnierz”, „20 × Drewno”. A tribe goes in a label: „[plemię: Wiking]”. The
   renderer never inflects a content name.
3. **Editor words with a count take the plural form for that number**, picked by the one/few/many
   rule the game's catalogues already use: „1 hex, 2 hexy, 5 hexów”. Masculine personal nouns take
   the genitive after every count above one: „co najmniej 2 żołnierzy”, „co najmniej 50
   mieszkańców”.
4. **A condition describes a state** that holds or does not at the moment of a check (section 3).
   Present tense, or a past form with „już” for counters and facts that stay true: „gracz 3 ma co
   najmniej 50 mieszkańców”, „zginęło już co najmniej 10 ludzi gracza 2”. Never a moment: not „gdy
   gracz osiągnie”, not „gdy zginie”.
5. **An action is an imperative**, as the author's command to the script: „włącz regułę”, „wyślij
   grupę”. Where the outcome belongs to a player, the player is the subject in the third person:
   „gracz 3 wygrywa”, „gracz 3 dostaje: 8 × Żołnierz”, „gracz 2 przejmuje grupę „Fala””.
6. **Optional parts are labels**: „[grupa: „Fala”]”, „[zachowanie: strażnik]”, „[plemię: Frank]”.
7. **No bits, ids, opcode numbers or cross references** in a sentence. Each sentence is complete.

English follows the same shape: „player 3 gets: 8 × Soldier at point "Beach" [group: "Wave"]”.

The rule line reads **„Gdy <warunki>: <skutki>.”**, then **„Raz.”** or **„Powtarzaj.”**:

| Case | Polish lead | English lead |
| --- | --- | --- |
| all conditions must hold | Gdy A i B: | When A and B: |
| any one | Gdy A lub B: | When A or B: |
| at least half | Gdy co najmniej połowa z tych warunków jest spełniona: A; B; C; wtedy | When at least half of these conditions hold: A; B; C; then |
| none | Gdy żaden z tych warunków nie jest spełniony: A; B; wtedy | When none of these conditions holds: A; B; then |
| any of no conditions, or none beside one that always holds: never fires | Nigdy, bo jej warunki nie mogą zostać spełnione: | Never, as its conditions can never be met: |
| no condition, on at start and nothing switches it on | Na początku gry: | At the start of the game: |
| no condition, otherwise | Od razu po włączeniu: | As soon as it is switched on: |
| only a time condition, rule on at start and never switched on again | Po 10 min gry: | After 10 min of play: |
| the same with other conditions that must all hold | Po 10 min gry, gdy A: | After 10 min of play, when A: |
| only a time condition, repeating | Co 10 min: | Every 10 min: |
| the same with other conditions that must all hold | Co 10 min, gdy A: | Every 10 min, when A: |
| repeating, other conditions and the pause | Gdy A, nie częściej niż co 1 min: | When A, not more often than every 1 min: |

The select that picks the case shows UI.md's labels: „wszystkie warunki naraz”, „którykolwiek z
warunków”, „co najmniej połowa warunków”, „żaden z warunków” (English: all at once, any of them, at
least half, none of them).

Several actions are joined by „; potem” / "; then", because they run in order: „pokaż odprawę „Atak”;
potem wyślij grupę „Fala” do punktu „Wioska”; potem włącz regułę „Fala 2”.”. Conditions are joined by
the lead's word („i”, „lub”) or listed after the „co najmniej połowa” and „żaden” leads with semicolons,
so a condition template never says „i” or „lub” itself (it says „oraz”, „albo”) and never holds a colon,
which ends the conditions. A condition that always holds (`True`) is left out where every condition
must hold; under „którykolwiek” it makes the rule fire at once, under „żaden” never.

### Time and rule flow

| # | Original name | Slots | Uses | C | English | Polski |
| --- | --- | --- | --- | --- | --- | --- |
| G0 | `True` | none | 265 | C | at once (no condition) | od razu (bez warunku) |
| G28 | `TimeGone` | time | 1529 | C | {time} of play (rule on at start, never switched on again); {time} have passed since this rule was switched on (otherwise); every {time} (the interval of a repeating rule); not more often than every {time} (the pause the editor adds to a repeating rule that has no time condition) | po {time} gry; minęło {time}, odkąd tę regułę włączono; co {time}; nie częściej niż co {time} |
| G45 | `RandomTimeGone` | time | 28 | | a random time ({half} up to just under {time}) has passed since this rule was switched on | minął losowy czas (od {half} do niespełna {time}), odkąd tę regułę włączono |
| G46 | `IfMissionIsActive` | rule | 210 | C | rule {rule} is switched on (waiting for its conditions) | reguła {rule} jest włączona (czeka na swoje warunki) |
| G50 | `IsMissionDone` | rule | 325 | C | rule {rule} has already fired | reguła {rule} już zadziałała |
| G29 | `CheckMission` | rule | 20 | | the conditions of rule {rule} hold right now | warunki reguły {rule} są w tej chwili spełnione |
| R10 | `ActivateMission` | rule | 4665 | C | switch on rule {rule} | włącz regułę {rule} |
| R11 | `DeactivateMission` | rule | 1905 | C | switch off rule {rule} | wyłącz regułę {rule} |
| R39 | `DisableAll` | none | 83 | | switch off every rule | wyłącz wszystkie reguły |
| R0 | `None` | none | 306 | | do nothing | nic nie rób |

`{half}` is half of `{time}`, computed for display.

### Victory, defeat and campaign

| # | Original name | Slots | Uses | C | English | Polski |
| --- | --- | --- | --- | --- | --- | --- |
| R12 | `MissionWon` | player | 120 | C | player {player} wins | gracz {player} wygrywa |
| R13 | `MissionFailed` | player | 110 | C | player {player} loses | gracz {player} przegrywa |
| R17 | `Exit` | none | 70 | | end the map | zakończ mapę |
| R32 | `StartSubMission` | map | 46 | | travel to the sub-map {map} | przejdź na mapę podrzędną {map} |
| R33 | `EndSubMission` | none | 42 | | return to the main map | wróć na mapę główną |
| R14 | `AllowMap` | map | 0 | | unlock map {map} in the campaign | odblokuj mapę {map} w kampanii |
| R15 | `CloseMap` | map | 0 | | lock map {map} in the campaign (the game does not run this) | zablokuj mapę {map} w kampanii (gra tego nie wykonuje) |
| R48 | `Mission quit and play video` | n (film) | 0 | | end the map and play film {n} | zakończ mapę i odtwórz film {n} |

### Players and diplomacy

| # | Original name | Slots | Uses | C | English | Polski |
| --- | --- | --- | --- | --- | --- | --- |
| G21 | `PlayerDied` | player | 223 | C | player {player} is out | gracz {player} odpadł z gry |
| G24 | `DiplomacyState` | player, player2, attitude | 83 | C | player {player} has a {attitude} attitude toward player {player2} | gracz {player} ma wobec gracza {player2} stosunek {attitude} |
| G32 | `PlayerSeen` | player, player2 | 140 | C | player {player} has met player {player2} | gracz {player} spotkał już gracza {player2} |
| G37 | `PlayerAttackedByPlayer` | player2 (victim), player (attacker) | 5 | | player {player} has hurt someone of player {player2} | gracz {player} zranił już kogoś z ludzi gracza {player2} |
| R19 | `SetDiplomacy` | player, player2, attitude | 632 | C | set the attitude of player {player} toward player {player2}: {attitude} [both ways] | ustaw stosunek gracza {player} wobec gracza {player2}: {attitude} [w obie strony] |
| R45 | `SetDiplomacyNotChangeableFlag` | player, player2, on/off | 189 | | lock [unlock] attitude changes between players {player} and {player2} | zablokuj [odblokuj] zmianę stosunku między graczami {player} i {player2} |
| R22 | `ChangePlayerPlayerId` | player, player2 | 68 | | player {player2} takes over everything of player {player} | gracz {player2} przejmuje wszystko, co ma gracz {player} |
| R44 | `ChangePlayerIdInArea` | player, player2, area | 134 | | player {player2} takes over everything player {player} has in area {area} | gracz {player2} przejmuje wszystko, co gracz {player} ma w obszarze {area} |
| R18 | `SetExternalFlag` | player, signal, on/off | 67 | | send [withdraw] signal {signal} to the computer of player {player} | nadaj [cofnij] sygnał {signal} dla komputera gracza {player} |
| R53 | `StopHumanByPlayerId` | player | 45 | | stop every walking person of player {player} | zatrzymaj wszystkich idących ludzi gracza {player} |

"Odpadł" is the game's word for a player out of the match (Knowledge, "Ostatni na mapie"). "Spotkał"
follows the diplomacy window's „Nie spotkano jeszcze innych plemion”.

### People and animals

| # | Original name | Slots | Uses | C | English | Polski |
| --- | --- | --- | --- | --- | --- | --- |
| G31 | `Population` | player, n | 71 | C | player {player} has at least {n} inhabitants | gracz {player} ma co najmniej {n} mieszkańców |
| G26 | `NumberOfSoldiers` | player, n | 17 | | player {player} has at least {n} soldiers | gracz {player} ma co najmniej {n} żołnierzy |
| G2 | `BuildHumans` | player, job, n, group→people | 21 | | player {player} has at least {n} people with the profession {job} [, the counted people joining group {people}] | gracz {player} ma co najmniej {n} ludzi w zawodzie {job} [, a policzeni ludzie trafiają do grupy {people}] |
| G25 | `HumansWithHome` | player, n | 5 | | player {player} has at least {n} adults who live in a home | gracz {player} ma co najmniej {n} dorosłych, którzy mieszkają w domu |
| G43 | `HumanAttachedToWorkHouse` | player, job, n | 17 | | player {player} has at least {n} people with the profession {job} who have a workplace | gracz {player} ma co najmniej {n} ludzi w zawodzie {job}, którzy mają miejsce pracy |
| G59 | `CheckHumanJob` | people, job | 10 | | someone in group {people} has the profession {job} | ktoś z grupy {people} ma zawód {job} |
| G18 | `HumansDied` | people | 326 | C | nobody in group {people} is alive | w grupie {people} nie ma nikogo żywego |
| G35 | `SoldiersDied` | player, n | 15 | | at least {n} soldiers of player {player} have died | zginęło już co najmniej {n} żołnierzy gracza {player} |
| G40 | `NumberOfHumansDied` | player, n | 118 | C | at least {n} people of player {player} have died | zginęło już co najmniej {n} ludzi gracza {player} |
| G48 | `NumberOfHumansKilled` | player, n | 20 | | player {player} has killed at least {n} people | gracz {player} zabił już co najmniej {n} ludzi |
| G36 | `AnimalsDied` | animals | 10 | | no animal in group {animals} is alive | w grupie zwierząt {animals} nie ma żywego zwierzęcia |
| G47 | `NumberOfAnimals` | player, species, n | 8 | | player {player} owns at least {n} animals of the species {species} (wild animals when the player is wild) | gracz {player} ma co najmniej {n} zwierząt gatunku {species} (dzikie zwierzęta, gdy gracz to dzikie) |
| G44 | `CheckNumberOfWildAnimals` | species, n | 0 | | at least {n} animals of the species {species} live wild on the map | na mapie żyje dziko co najmniej {n} zwierząt gatunku {species} |
| R1 | `SetHuman` | player, tribe, job, point, people, traits | 2067 | C | player {player} gets: {job} at point {point} [tribe: {tribe}] [group: {people}] [behaviour: {traits}] | gracz {player} dostaje: {job} w punkcie {point} [plemię: {tribe}] [grupa: {people}] [zachowanie: {traits}] |
| R86 | `SetHumanX` | as R1, n | 1371 | C | player {player} gets: {n} × {job} at point {point} [tribe: {tribe}] [group: {people}] [behaviour: {traits}] | gracz {player} dostaje: {n} × {job} w punkcie {point} [plemię: {tribe}] [grupa: {people}] [zachowanie: {traits}] |
| R54 | `SetAnimal` | player, species, job (age), point, animals, animal traits | 591 | C | an animal appears at point {point}: {species} [owner: player {player}] [group: {animals}] [age: {job}] [behaviour: {animal traits}] | w punkcie {point} pojawia się zwierzę: {species} [właściciel: gracz {player}] [grupa: {animals}] [wiek: {job}] [zachowanie: {animal traits}] |
| R5 | `RemoveHumans` | people | 96 | | the people of group {people} vanish from the map (not counted as killed) | ludzie z grupy {people} znikają z mapy (nie liczą się jako zabici) |
| R55 | `RemoveAnimals` | animals | 22 | | animal group {animals} vanishes from the map | grupa zwierząt {animals} znika z mapy |
| R52 | `RemoveHumansNearPos` | area | 20 | | remove everyone from area {area} | usuń wszystkich ludzi z obszaru {area} |
| R21 | `ChangeHumanPlayerId` | people, player | 266 | C | player {player} takes over group {people} | gracz {player} przejmuje grupę {people} |
| R80 | `ChangeAnimalPlayerIdInArea` | player, species, area, n, player2 | 6 | | player {player2} takes over the animals of player {player} in area {area}: up to {n} × {species} | gracz {player2} przejmuje zwierzęta gracza {player} z obszaru {area}: najwyżej {n} × {species} |
| R66 | `ChangeMissionIdOfHumanInRange` | player, people, area | 35 | | the people of player {player} in area {area} join group {people} | ludzie gracza {player} w obszarze {area} trafiają do grupy {people} |
| R56 | `ChangeHumanObjectIdInArea` | player, area, people | 16 | | the people of player {player} in area {area} join group {people} | ludzie gracza {player} w obszarze {area} trafiają do grupy {people} |
| R67 | `ChangeMissionIdOfPlayer` | player, people | 1 | | every person of player {player} joins group {people} | wszyscy ludzie gracza {player} trafiają do grupy {people} |
| R50 | `SetHumanBehaviourFlag` | people, traits, on/off | 436 | | group {people} gets [loses] the behaviour: {traits} | grupa {people} dostaje [traci] zachowanie: {traits} |
| R49 | `SetPlayerBehaviourFlag` | player, traits, on/off | 240 | | the people player {player} has on the map now get [lose] the behaviour: {traits} | ludzie gracza {player}, którzy są teraz na mapie, dostają [tracą] zachowanie: {traits} |
| R36 | `SetImportHumanFlag` | people, on/off | 8 | | show [hide] the marker above the heads of the people of group {people} | pokaż [ukryj] znacznik nad głowami ludzi z grupy {people} |
| R57 | `HealHumansInArea` | area | 31 | | heal everyone in area {area} | ulecz wszystkich w obszarze {area} |
| R60 | `SetHumanName` | people, text | 138 | | the first person of group {people} is named "{text}" | pierwsza osoba z grupy {people} dostaje imię „{text}” |

R56 and R66 read the same. Import keeps each line's own opcode and a save never rewrites one into
the other, because the opcode name is part of the resolved program a save is checked against; the
picker lists R66 only, the more used of the two (35 lines against 16 in today's sidecars) and the one
whose argument order matches `ChangeMissionIdOfVehiclesInRange`. The marker of R36 is the
one the game draws over a figure a script singled out ("nosi nad nią znacznik").

### Places and movement

| # | Original name | Slots | Uses | C | English | Polski |
| --- | --- | --- | --- | --- | --- | --- |
| G22 | `FindPosByPlayersMapMoveable` | player, area | 1135 | C | player {player} has someone in area {area} (a person or a vehicle) | gracz {player} ma kogoś w obszarze {area} (człowieka albo wehikuł) |
| G11 | `FindPosByHumans` | people, area | 589 | C | someone in group {people} is in area {area} | ktoś z grupy {people} jest w obszarze {area} |
| G13 | `FindHumansByHumans` | people, people2, range | 20 | | someone in group {people} is within {range} hexes of someone in group {people2} | ktoś z grupy {people} jest najwyżej {range} hexów od kogoś z grupy {people2} |
| G34 | `FindHumansByPlayersMM` | people, player, range | 14 | | a person or vehicle of player {player} is within {range} hexes of someone in group {people} | człowiek albo wehikuł gracza {player} jest najwyżej {range} hexów od kogoś z grupy {people} |
| G16 | `FindHousesByHumans` | people, houses, range | 0 | | someone in group {people} is within {range} hexes of a building in group {houses} | ktoś z grupy {people} jest najwyżej {range} hexów od budynku z grupy {houses} |
| G51 | `NumberOfSoldiersNearPos` | player, area, n | 24 | | player {player} has at least {n} soldiers in area {area} (heroes not counted) | gracz {player} ma w obszarze {area} co najmniej {n} żołnierzy (bez bohaterów) |
| G52 | `NumberOfCivilainsNearPos` | player, area, n | 14 | | player {player} has at least {n} civilians in area {area} (heroes not counted) | gracz {player} ma w obszarze {area} co najmniej {n} cywilów (bez bohaterów) |
| G58 | `NumberOfAnimalsInArea` | player, species, n, area | 11 | | player {player} has at least {n} animals of the species {species} in area {area} (wild animals when the player is wild) | gracz {player} ma w obszarze {area} co najmniej {n} zwierząt gatunku {species} (dzikie zwierzęta, gdy gracz to dzikie) |
| G7 | `FindPos` | player, point | 23 | | player {player} has revealed point {point} | gracz {player} odkrył już punkt {point} |
| G8 | `FindHumans` | player, people | 0 | | someone in group {people} stands on ground player {player} has revealed | ktoś z grupy {people} stoi na terenie odkrytym przez gracza {player} |
| G41 | `FindAnimals` | player, animals | 8 | | an animal in group {animals} stands on ground player {player} has revealed | zwierzę z grupy {animals} stoi na terenie odkrytym przez gracza {player} |
| G27 | `DetectGuide` | player, area | 3 | | player {player} has a signpost in area {area} | gracz {player} ma drogowskaz w obszarze {area} |
| G49 | `HumanIsOnContinent` | people, point | 0 | | someone in group {people} is on the same land as point {point} | ktoś z grupy {people} jest na tym samym lądzie co punkt {point} |
| R23 | `SendHuman` | people, point | 521 | C | send group {people} to point {point} | wyślij grupę {people} do punktu {point} |
| R92 | `MoveHuman` | people, point | 166 | | move up to 20 people of group {people} to point {point} at once, without walking | przenieś od razu (bez marszu) najwyżej 20 osób z grupy {people} do punktu {point} |
| R70 | `MoveUnitsInArea` | player, area, point | 346 | | move the people and vehicles of player {player} from area {area} to point {point} at once, without walking, at most: people 20, vehicles 20 | przenieś od razu (bez marszu) ludzi i wehikuły gracza {player} z obszaru {area} do punktu {point}, najwyżej: ludzie 20, wehikuły 20 |
| R16 | `ExploreArea` | player, area | 1412 | C | reveal area {area} [the whole map] to player {player} | odkryj graczowi {player} obszar {area} [całą mapę] |

The land of a point (G49, G23, R98) is the continent the game computes from the terrain at load
(MAP-FORMAT.md "Stored and computed lanes"), so a map made in the editor needs no stored continent lane.

`MoveUnitsInArea` writes its second point as two generic tokens (`index`, `extra`); the editor treats
them as one `{point}`. `ExploreArea` with any zero in point or range reveals the whole map; the UI offers
that as its own choice ("całą mapę"). "Odkryj" and "odkryty teren" are the game's words (Knowledge
"Mgła i widzenie"); the English Knowledge says "revealed". „Odkryj” means only this in the editor: a
discovery reads „dostaje odkrycie”, and search finds `ExploreArea` by „odsłoń” too.

### Vehicles and ships

| # | Original name | Slots | Uses | C | English | Polski |
| --- | --- | --- | --- | --- | --- | --- |
| G12 | `FindPosByVehicles` | vehicles, area | 46 | | a vehicle in group {vehicles} is in area {area} | wehikuł z grupy {vehicles} jest w obszarze {area} |
| G9 | `FindVehicles` | player, vehicles | 6 | | a vehicle in group {vehicles} stands on ground player {player} has revealed | wehikuł z grupy {vehicles} stoi na terenie odkrytym przez gracza {player} |
| G19 | `VehiclesDied` | vehicles | 1 | | no vehicle in group {vehicles} is left | nie ma już żadnego wehikułu z grupy {vehicles} |
| G1 | `BuildVehicles` | player, vehicle type, n, group→vehicles | 2 | | player {player} owns at least {n} vehicles of the type {vehicle type} [, the counted vehicles joining group {vehicles}] | gracz {player} ma co najmniej {n} wehikułów typu {vehicle type} [, a policzone wehikuły trafiają do grupy {vehicles}] |
| G57 | `NumberOfVehiclesInArea` | player, vehicle type, n, area | 4 | | player {player} has at least {n} vehicles of the type {vehicle type} in area {area} | gracz {player} ma w obszarze {area} co najmniej {n} wehikułów typu {vehicle type} |
| G4 | `GoodsInVehicles` | vehicles, good, n | 3 | | the vehicles of group {vehicles} carry at least {n} × {good} in total | wehikuły z grupy {vehicles} wiozą razem co najmniej {n} × {good} |
| G60 | `NumberOfGoodsInVehiclesInArea` | player, vehicle type, good, n, area | 0 | | the vehicles of the type {vehicle type} of player {player} in area {area} carry at least {n} × {good} in total | wehikuły typu {vehicle type} gracza {player} w obszarze {area} wiozą razem co najmniej {n} × {good} |
| G33 | `IsHumanInVehicle` | people, vehicles | 0 | | everyone in group {people} is aboard a vehicle of group {vehicles} | wszyscy z grupy {people} są na pokładzie wehikułu z grupy {vehicles} |
| G14 | `FindHumansByVehicles` | vehicles, people, range | 0 | | a vehicle in group {vehicles} is within {range} hexes of someone in group {people} | wehikuł z grupy {vehicles} jest najwyżej {range} hexów od kogoś z grupy {people} |
| G15 | `FindVehiclesByVehicles` | vehicles, vehicles2, range | 0 | | a vehicle in group {vehicles} is within {range} hexes of a vehicle in group {vehicles2} | wehikuł z grupy {vehicles} jest najwyżej {range} hexów od wehikułu z grupy {vehicles2} |
| G17 | `FindHousesByVehicles` | vehicles, houses, range | 0 | | a vehicle in group {vehicles} is within {range} hexes of a building in group {houses} | wehikuł z grupy {vehicles} jest najwyżej {range} hexów od budynku z grupy {houses} |
| R2 | `SetVehicle` | player, tribe, vehicle type, point, vehicles, on/off (commander) | 154 | | player {player} gets: {vehicle type} at point {point} [tribe: {tribe}] [group: {vehicles}] [with its commander] | gracz {player} dostaje: {vehicle type} w punkcie {point} [plemię: {tribe}] [grupa: {vehicles}] [z dowódcą] |
| R24 | `SendVehicle` | vehicles, point | 49 | | send the vehicles of group {vehicles} to point {point} | wyślij wehikuły z grupy {vehicles} do punktu {point} |
| R25 | `DockVehicle` | vehicles, point | 30 | | the ships of group {vehicles} moor at the shore at point {point} | statki z grupy {vehicles} przybijają do brzegu w punkcie {point} |
| R89 | `AttachHumanToVehicle` | people, vehicles | 77 | | put group {people} aboard a vehicle of group {vehicles} | wsadź grupę {people} do wehikułu z grupy {vehicles} |
| R90 | `DetachHumanFromVehicle` | people | 74 | | group {people} gets off its vehicle | grupa {people} wysiada z wehikułu |
| R34 | `ChangeVehiclesPlayerId` | vehicles, player | 28 | | player {player} takes over the vehicles of group {vehicles}; the crews keep their owner | gracz {player} przejmuje wehikuły z grupy {vehicles}, załogi zostają przy dawnym właścicielu |
| R6 | `RemoveVehicles` | vehicles | 16 | | the vehicles of group {vehicles} vanish from the map | wehikuły z grupy {vehicles} znikają z mapy |
| R95 | `RemoveVehiclesWithMissionId` | vehicles, on/off (crew) | 0 | | remove up to 50 vehicles of group {vehicles} [with their crews] | usuń najwyżej 50 wehikułów z grupy {vehicles} [razem z załogą] |
| R99 | `ChangeMissionIdOfVehicles` | vehicles, vehicles2 | 12 | | the vehicles of group {vehicles} move to group {vehicles2} | wehikuły z grupy {vehicles} przechodzą do grupy {vehicles2} |
| R94 | `ChangeMissionIdOfVehiclesInRange` | player, vehicles, area | 0 | | the vehicles of player {player} in area {area} join group {vehicles} | wehikuły gracza {player} w obszarze {area} trafiają do grupy {vehicles} |
| R98 | `ChangeMissionIdOfPlayersVehiclesOnContinent` | player, point, vehicles | 0 | | the vehicles of player {player} on the same land as point {point} join group {vehicles} | wehikuły gracza {player} na tym samym lądzie co punkt {point} trafiają do grupy {vehicles} |

"Dowódca" (commander) and "przybij do brzegu" (moor) are the game's words (Knowledge "Pojazdy i
statki", the ship order "Przybij do brzegu"). "Wehikuł" is the word of the game's windows; "pojazd"
is a search alias.

### Buildings

| # | Original name | Slots | Uses | C | English | Polski |
| --- | --- | --- | --- | --- | --- | --- |
| G3 | `BuildHouses` | player, house type, n, group→houses | 165 | C | player {player} has at least {n} × {house type} (construction sites not counted) [, the counted buildings joining group {houses}] | gracz {player} ma co najmniej {n} × {house type} (place budowy się nie liczą) [, a policzone budynki trafiają do grupy {houses}] |
| G55 | `NumberOfHousesInArea` | player, house type, n, area | 33 | | player {player} has at least {n} × {house type} in area {area} (construction sites not counted) | gracz {player} ma w obszarze {area} co najmniej {n} × {house type} (place budowy się nie liczą) |
| G20 | `HousesDied` | houses | 41 | | no building in group {houses} is standing | nie stoi już żaden budynek z grupy {houses} |
| G10 | `FindHouses` | player, houses | 0 | | a building in group {houses} stands on ground player {player} has revealed | budynek z grupy {houses} stoi na terenie odkrytym przez gracza {player} |
| G23 | `BuildHouseOnContinent` | player, point, house type | 0 | | player {player} has a building {house type} on the same land as point {point} (construction sites not counted) | gracz {player} ma budynek {house type} na tym samym lądzie co punkt {point} (place budowy się nie liczą) |
| R3 | `SetHouse` | player, building, level, on/off (finished), point, houses | 30 | | player {player} gets: {building} near point {point} [as a construction site] [group: {houses}] | gracz {player} dostaje: {building} przy punkcie {point} [jako plac budowy] [grupa: {houses}] |
| R7 | `RemoveHouses` | houses | 3 | | the buildings of group {houses} vanish from the map | budynki z grupy {houses} znikają z mapy |
| R35 | `ChangeHousesPlayerId` | houses, player | 28 | | player {player} takes over the buildings of group {houses} | gracz {player} przejmuje budynki z grupy {houses} |
| R81 | `RemoveHPsOfHousesInArea` | player, area, n | 99 | | take {n} health from the buildings of player {player} in area {area} | odbierz {n} pkt zdrowia budynkom gracza {player} w obszarze {area} |
| R87 | `RemoveHPsOfHousesInAreaX` | as R81, houses | 0 | | take {n} health from the buildings of player {player} in area {area}, except group {houses} | odbierz {n} pkt zdrowia budynkom gracza {player} w obszarze {area}, poza grupą {houses} |
| R71 | `SetHouseExtensionLevel` | houses, n (level) | 1 | | rebuild the buildings of group {houses} at level {n} (workers, residents and stock are lost) | przebuduj budynki z grupy {houses} na poziom {n} (pracownicy, mieszkańcy i zapasy przepadają) |
| R93 | `SetHouseBehaviourFlag` | houses, bit, on/off | 113 | | the buildings of group {houses} cannot [can] be destroyed (bit 0; another bit reads as an unknown trait no. {bit}) | budynków z grupy {houses} nie da się [da się] zniszczyć (bit 0; inny bit czyta się jako nieznaną cechę nr {bit}) |
| R88 | `SetHouseOverlayState` | houses, n (overlay 0-9), on/off | 0 | | show [hide] overlay {n} on the buildings of group {houses} | pokaż [ukryj] nakładkę {n} na budynkach z grupy {houses} |
| R91 | `SetHouseBuildForbiddenArea` | area, on/off | 150 | | forbid [allow] building in area {area} | zabroń [pozwól] budować w obszarze {area} |
| R47 | `1 Open/0 CloseWallGate` | player, point, on/off | 14 | | open [close] the gate of player {player} at point {point} | otwórz [zamknij] bramę gracza {player} w punkcie {point} |

R3 places the building on the nearest buildable spot within 12 hexes of the point; the tooltip says
so. "Plac budowy" and "zdrowie" of a building are the game's words.

### Goods, tributes and discoveries

| # | Original name | Slots | Uses | C | English | Polski |
| --- | --- | --- | --- | --- | --- | --- |
| G30 | `PayTribute` | tribute | 702 | C | tribute {tribute} is paid | trybut {tribute} jest zapłacony |
| G54 | `NumberOfGoodsInArea` | player, good, n, area | 113 | C | area {area} holds at least {n} × {good} (the ground and the stock of the buildings of player {player} count) | towaru {good} jest w obszarze {area} co najmniej {n} (liczy się ziemia oraz zapasy budynków gracza {player}) |
| G56 | `NumberOfGoodsInHousesInArea` | player, good, n, area | 8 | | the buildings of player {player} in area {area} hold at least {n} × {good} in stock in total | budynki gracza {player} w obszarze {area} mają razem w zapasach co najmniej {n} × {good} |
| G6 | `GoodsGlobal` | player, good, n | 11 | | player {player} has at least {n} × {good} in stock | gracz {player} ma w zapasach co najmniej {n} × {good} |
| G5 | `GoodsInHouses` | houses, good, n | 10 | | the buildings of group {houses} hold at least {n} × {good} in stock in total | budynki z grupy {houses} mają razem w zapasach co najmniej {n} × {good} |
| G42 | `NumberOfGoodsTraded` | player, player2, n | 3 | | merchants of player {player} have taken at least {n} goods from player {player2} | kupcy gracza {player} odebrali już od gracza {player2} co najmniej {n} sztuk towaru |
| G39 | `GoodProduceable` | player, tribe, good | 150 | C | player {player} can make the good {good} [ (tribe: {tribe})] | gracz {player} może wytwarzać towar {good} [ (plemię: {tribe})] |
| G38 | `JobEnabled` | player, tribe, job | 34 | | player {player} has discovered the profession {job} [ (tribe: {tribe})] | gracz {player} ma odkryty zawód {job} [ (plemię: {tribe})] |
| G53 | `ChestNearPos` | area | 6 | | an unopened chest lies in area {area} | w obszarze {area} leży nieotwarta skrzynia |
| R27 | `CreateTribute` | tribute, player, player2, text | 995 | C | open tribute {tribute} from player {player} to player {player2}, description: "{text}" | otwórz trybut {tribute} od gracza {player} dla gracza {player2}, opis: „{text}” |
| R28 | `AddTributeGoods` | tribute, good, n | 1135 | C | add to tribute {tribute}: {n} × {good} | dodaj do trybutu {tribute}: {n} × {good} |
| R58 | `ClearTribute` | tribute | 818 | C | withdraw tribute {tribute} | wycofaj trybut {tribute} |
| R31 | `AddGoodsToHouses` | houses, good, n | 459 | C | put into the buildings of group {houses}: {n} × {good} | włóż do budynków z grupy {houses}: {n} × {good} |
| R41 | `AddGoodsToAnyStock` | player, good, n | 29 | C | put into the warehouses of player {player}: {n} × {good} | włóż do magazynów gracza {player}: {n} × {good} |
| R40 | `AddGoodsToVehicle` | vehicles, good, n | 14 | | load onto the vehicles of group {vehicles}: {n} × {good} | załaduj na wehikuły z grupy {vehicles}: {n} × {good} |
| R64 | `AddGoodsToMapArea` | good, n, area, on/off, player | 206 | | drop on the ground in area {area}: {n} × {good}; with the flag: drop in area {area}: {n} × {good}, on the ground and into the buildings of player {player} | połóż na ziemi w obszarze {area}: {n} × {good}; z flagą: połóż w obszarze {area}: {n} × {good}, na ziemi i w budynkach gracza {player} |
| R65 | `RemoveGoodsFromMapArea` | good, n, area, on/off, player | 31 | | take away from the ground in area {area}: {n} × {good}; with the flag: take away from area {area}: {n} × {good}, off the ground and from the stock of the buildings of player {player} | zabierz z ziemi w obszarze {area}: {n} × {good}; z flagą: zabierz z obszaru {area}: {n} × {good}, z ziemi i z zapasów budynków gracza {player} |
| R38 | `EnableHouse` | player, tribe, house type | 75 | C | player {player} gets the discovery of the building: {house type} [tribe: {tribe}] | gracz {player} dostaje odkrycie budynku: {house type} [plemię: {tribe}] |
| R30 | `AllowHouse` | player, tribe, house type | 11 | | lift the map ban for player {player}, building: {house type} [tribe: {tribe}] | zdejmij graczowi {player} zakaz mapy, budynek: {house type} [plemię: {tribe}] |
| R37 | `EnableJob` | player, tribe, job | 21 | | player {player} gets the discovery of the profession: {job} [tribe: {tribe}] | gracz {player} dostaje odkrycie zawodu: {job} [plemię: {tribe}] |
| R29 | `AllowJob` | player, tribe, job | 5 | | lift the map ban for player {player}, profession: {job} [tribe: {tribe}] | zdejmij graczowi {player} zakaz mapy, zawód: {job} [plemię: {tribe}] |
| R43 | `EnableGood` | player, tribe, good | 101 | | player {player} gets the discovery of the product: {good} [tribe: {tribe}] | gracz {player} dostaje odkrycie wyrobu: {good} [plemię: {tribe}] |
| R42 | `AllowGood` | player, tribe, good | 34 | | lift the map ban for player {player}, product: {good} [tribe: {tribe}] | zdejmij graczowi {player} zakaz mapy, wyrób: {good} [plemię: {tribe}] |
| R100 | `SetRandomChestOnPosition` | chest kinds, point | 41 | | drop a chest near point {point}, contents, one of: {chest kinds} | połóż skrzynię przy punkcie {point}, zawartość, jedno z: {chest kinds} |
| R51 | `SetRandomChestOnRandomPos` | chest kinds | 0 | | drop a chest somewhere on the map, contents, one of: {chest kinds} | połóż skrzynię w losowym miejscu mapy, zawartość, jedno z: {chest kinds} |

The `[tribe: ...]` label shows only when the opcode's tribe differs from the seat's tribe. The
common list offers "unlock" (PL „odblokuj graczowi {player} budynek: {house type}”), which writes R30 and
R38 together (section 3). A tribute's receiver gets nothing; the tooltip of R27 says so. R100 and R51
always drop a wooden chest ("Skrzynia"), never a magic one.

### Map and terrain

| # | Original name | Slots | Uses | C | English | Polski |
| --- | --- | --- | --- | --- | --- | --- |
| G61 | `IsAnyLandscapeOnPoint` | point | 0 | | an object stands at point {point} | w punkcie {point} stoi jakiś obiekt |
| G62 | `IsLandscapePlayer10ConstructionSignOnPoint` | point | 0 | | a player 10 construction sign stands at point {point} (the game does not check this) | w punkcie {point} stoi znak budowy gracza 10 (gra tego nie sprawdza) |
| R4 | `SetLandscape` | point, landscape, level (size), on/off (force) | 760 | | place object {landscape} at point {point} [size {level}] [even on taken ground] | postaw obiekt {landscape} w punkcie {point} [rozmiar {level}] [także na zajętym miejscu] |
| R8 | `RemoveLandscape` | point | 446 | C | remove the object at point {point} | usuń obiekt z punktu {point} |
| R69 | `RemoveLandscapesInArea` | area | 11 | | remove every object from area {area} | usuń wszystkie obiekty z obszaru {area} |
| R82 | `RemoveBlockerLandscapeInArea` | area | 1 | | remove the invisible blockers from area {area} | usuń niewidoczne blokady z obszaru {area} |
| R46 | `RemoveFXWaveLandscapeInArea` | area | 0 | | remove the waves from area {area} | usuń fale z obszaru {area} |
| R79 | `RemoveFXSmokeLandscapeInArea` | area | 1 | | remove the smoke from area {area} | usuń dym z obszaru {area} |
| R83 | `RemoveFX1LandscapeInArea` | area | 1 | | remove fog and waterfalls from area {area} | usuń mgłę i wodospady z obszaru {area} |
| R84 | `RemoveFX2LandscapeInArea` | area | 1 | | remove fire and smoke from area {area} | usuń ogień i dym z obszaru {area} |
| R68 | `SetVertexColor` | area, n (tint) | 413 | | tint the ground in area {area}, tint: {tint} | zabarw ziemię w obszarze {area}, barwa: {tint} |
| R97 | `SetVertexColorOnLand` | area, n (tint) | 17 | | tint only the land (no water) in area {area}, tint: {tint} | zabarw sam ląd (bez wody) w obszarze {area}, barwa: {tint} |
| R61 | `SetWeather` | square, on/off (snow), n (density) | 207 | C | set the weather in square {square}: rain [snow], density {n} | ustaw pogodę w kwadracie {square}: deszcz [śnieg], natężenie {n} |

A weather density of 0 reads „bez opadów” / "no rain or snow". "Pogoda", "deszcz" and "śnieg" are the
game's words (settings "Pogoda").

### Messages, camera and briefings

| # | Original name | Slots | Uses | C | English | Polski |
| --- | --- | --- | --- | --- | --- | --- |
| R9 | `PlayCutscene` | page, on/off (keep) | 1450 | C | show briefing {page} [(the mission book will open on it)] | pokaż odprawę {page} [(księga misji będzie się na niej otwierać)] |
| R20 | `SetVisible` | rule, on/off | 506 | C | show [hide] rule {rule} in the mission objectives | pokaż [ukryj] regułę {rule} w celach misji |
| R26 | `PlaySound` | sound, point | 498 | C | play sound {sound} at point {point} | odtwórz dźwięk {sound} w punkcie {point} |
| R85 | `SetCameraPosition` | point | 197 | C | move the camera to point {point} | przesuń kamerę do punktu {point} |
| R63 | `SelectHuman` | people, on/off (follow only) | 7 | | select the first person of group {people} and follow them [follow only] | zaznacz pierwszą osobę z grupy {people} i śledź ją kamerą [tylko śledź] |
| R62 | `StartEarthQuake` | time | 122 | | start an earthquake for {time} | wywołaj trzęsienie ziemi na {time} |
| R59 | `SetGuiMarker` | marker, point | 20 | | put marker {marker} at point {point} | postaw znacznik {marker} w punkcie {point} |
| R102 | `SetMapAreaMarkerMagic` | area, on/off, n (every nth) | 7 | | put a magic circle around area {area} [remove it] | otocz obszar {area} magicznym kręgiem [usuń krąg] |
| R101 | `SetMapAreaMarker` | area, on/off, n (every nth) | 0 | | put a circle of markers around area {area} [remove it] | otocz obszar {area} kręgiem znaczników [usuń krąg] |
| R96 | `SetImportLandscapeMarker` | point, on/off | 0 | | put [remove] a story sign at point {point} | postaw [usuń] znak fabularny w punkcie {point} |
| R73 | `InfoShowString` | player, line, text | 112 | | player {player} sees on info line {line}: "{text}" | gracz {player} widzi w wierszu informacji {line}: „{text}” |
| R72 | `InfoClear` | player, line | 202 | | clear info line {line} of player {player} | wyczyść graczowi {player} wiersz informacji {line} |
| R74 | `InfoCountGoodsInArea` | player, line, text, good, area, n | 11 | | player {player} sees on info line {line}: "{text}", where %d is the live count of the good {good} in area {area} [, second %d in the text: {n}] | gracz {player} widzi w wierszu informacji {line}: „{text}”, gdzie %d to bieżąca liczba towaru {good} w obszarze {area} [, drugie %d w tekście: {n}] |
| R75 | `InfoCountHousesInArea` | player, line, text, house type, area, n | 0 | | player {player} sees on info line {line}: "{text}", where %d is the live count of buildings of the type {house type} in area {area} [, second %d in the text: {n}] | gracz {player} widzi w wierszu informacji {line}: „{text}”, gdzie %d to bieżąca liczba budynków typu {house type} w obszarze {area} [, drugie %d w tekście: {n}] |
| R76 | `InfoCountHumenInArea` | player, line, text, area, n | 0 | | player {player} sees on info line {line}: "{text}", where %d is the live count of people in area {area} [, second %d in the text: {n}] | gracz {player} widzi w wierszu informacji {line}: „{text}”, gdzie %d to bieżąca liczba ludzi w obszarze {area} [, drugie %d w tekście: {n}] |
| R77 | `InfoCountSoldiersInArea` | player, line, text, area, n | 0 | | player {player} sees on info line {line}: "{text}", where %d is the live count of soldiers in area {area} [, second %d in the text: {n}] | gracz {player} widzi w wierszu informacji {line}: „{text}”, gdzie %d to bieżąca liczba żołnierzy w obszarze {area} [, drugie %d w tekście: {n}] |
| R78 | `InfoCountAnimalsInArea` | player, line, text, species, area, n | 8 | | player {player} sees on info line {line}: "{text}", where %d is the live count of animals of the species {species} in area {area} [, second %d in the text: {n}] | gracz {player} widzi w wierszu informacji {line}: „{text}”, gdzie %d to bieżąca liczba zwierząt gatunku {species} w obszarze {area} [, drugie %d w tekście: {n}] |

R101 and R102 show their `n` as the optional part „[co {n}. znacznik]” / "[every {n}th marker]", hidden at 1.
R54's age slot (`job`) is written `adult_animal`, the value of every corpus line, and not shown; a line
with another value shows it as „[wiek: {job}]”.

"Trzęsienie ziemi", "magiczny krąg", "znacznik" and "wiersze informacji" are the game's own words for
these effects; the content catalogue's scene "Prezentacja skryptu" says „wypisuje dwa wiersze
informacji w prawym górnym rogu”. The three markers stay apart by their qualifier: R59 is a marker on the map, R36 a
marker above figures, R96 a sign on the ground. The editor's places are Punkt and Obszar, so
"znacznik" never names a place.

## 2. Categories and the common subset

| # | Category | Kategoria | Conditions | Actions |
| --- | --- | --- | --- | --- |
| 1 | Time and rule flow | Czas i przebieg reguł | 6 | 4 |
| 2 | Victory, defeat and campaign | Wygrana, porażka i kampania | 0 | 8 |
| 3 | Players and diplomacy | Gracze i dyplomacja | 4 | 6 |
| 4 | People and animals | Ludzie i zwierzęta | 13 | 16 |
| 5 | Places and movement | Miejsca i ruch | 13 | 4 |
| 6 | Vehicles and ships | Wehikuły i statki | 11 | 11 |
| 7 | Buildings | Budynki | 5 | 10 |
| 8 | Goods, tributes and discoveries | Towary, trybuty i odkrycia | 9 | 16 |
| 9 | Map and terrain | Mapa i teren | 2 | 11 |
| 10 | Messages, camera and briefings | Komunikaty, kamera i odprawy | 0 | 17 |

"Wygrana" and "Porażka" head the Knowledge table "Jak kończy się mapa"; "Dyplomacja" and "Komunikaty"
are Knowledge article titles; "Wehikuły" is the game's minimap filter, where the Knowledge article says
"Pojazdy i statki"; "Trybuty" and "Wymagane odkrycia" come from the diplomacy window and the building
card.

The picker opens on a "Najczęstsze" (Common) list above the ten groups, in corpus order. Common
conditions (16): `TimeGone`, `FindPosByPlayersMapMoveable`, `PayTribute`, `FindPosByHumans`,
`HumansDied`, `IsMissionDone`, `True`, `PlayerDied`, `IfMissionIsActive`, `BuildHouses`,
`GoodProduceable`, `PlayerSeen`, `NumberOfHumansDied`, `NumberOfGoodsInArea`, `DiplomacyState`,
`Population`.

Common actions (23): `ActivateMission`, `SetHuman`, `DeactivateMission`, `PlayCutscene`,
`ExploreArea`, `SetHumanX`, `AddTributeGoods`, `CreateTribute`, `ClearTribute`, `SetDiplomacy`,
`SetAnimal`, `SendHuman`, `SetVisible`, `PlaySound`, `AddGoodsToHouses`, `RemoveLandscape`,
`ChangeHumanPlayerId`, `SetWeather`, `SetCameraPosition`, `MissionWon`, `MissionFailed`,
`EnableHouse`, `AddGoodsToAnyStock`. In the common list `EnableHouse` appears as the "odblokuj"
action, which writes the Allow and Enable pair (section 3).

The rule for "common" is corpus use above about 200 lines or a need of every first map (win, lose,
unlock, reward). Frequent lines that need format knowledge stay out: `SetLandscape` (pressure plates),
`SetVertexColor`, `SetHumanBehaviourFlag`, `MoveUnitsInArea`.

Search matches the English and Polish sentence, the category, the original name and synonyms in both
languages ("spawn", "stwórz", "teleport", "reveal", "fog", "mgła", "kill", "zabij", "die", "zginie"),
so an author who knows the original names still finds `SetHumanX`.

## 3. How rules run, in author terms

What the author needs to know, in the order the UI teaches it. The "?" help of the Reguły stage
carries these five points as its "how rules run" page.

1. Every 3 seconds the game checks every switched-on rule, top to bottom. It also checks once when
   the map opens, so an opening briefing shows at once.
2. A rule fires when enough of its conditions hold (all, any, at least half, none). Firing switches
   the rule off, then runs its actions in order.
3. A rule fires once. To fire again it must be switched on again, by itself ("Powtarzaj") or by
   another rule.
4. A rule's clock starts when the rule is switched on. „Minęło 10:00” in a rule switched on at minute
   20 holds from minute 30.
5. Conditions are levels, read fresh at every check and never remembered. „Gracz 3 ma co najmniej 50
   mieszkańców” holds at every check while it is true; a unit that walks out of the area makes its
   condition false again.

A rule is tried out through „Zagraj” (SPEC "Zagraj"): it saves the map and starts an ordinary match.
There is no test mode, so the editor never predicts the moment a rule fires.

Each concept below names the trap and how the UI handles it.

| Concept | What the engine does | UI proposal |
| --- | --- | --- |
| Rule state | `active` 0/1 at load; cleared on firing; `ActivateMission` sets it | "Włączona na starcie" checkbox in the rule header. At play: Wyłączona, Czeka, Zadziałała |
| Raz / Powtarzaj | the active flag clears before the actions run; 617 corpus rules switch themselves on again (`ActivateMission` of their own index) | The "Raz / Powtarzaj" switch, "Raz" by default. "Powtarzaj" writes the self-activation as the rule's last action and hides it; the editor recognises that shape in existing maps and leaves a self-activation elsewhere as an ordinary line |
| Pause of a repeating rule | conditions are levels, so a repeating rule without a time condition fires at every check while they hold | A repeating rule has one interval, its time condition. A rule with a time condition repeats at it („Co 10 min:”) and gets no pause. Only a rule without one gets the pause when it is switched to „Powtarzaj”: the last line of Warunki, „nie częściej niż co [1 min]”, stored as an ordinary `TimeGone` condition that stays last (MAP-FORMAT.md "Interval and pause": a last `TimeGone` that is not the only condition is the pause; UI.md "Opened rule"). Removing the pause, or an existing repeating rule without a time condition, reads „Powtarzaj co 3 s, dopóki warunki są spełnione.” and carries a warning. A time paces the repeats only where every condition must hold; under the other choices a repeating rule reads the same way |
| Rule clock | `TimeGone` counts from the activation tick; a never-activated rule holds clock 0 | „Po 10 min gry” for a rule on at start that nothing switches on again; „minęło 10 min, odkąd tę regułę włączono” otherwise; „co 10 min” in a repeating rule |
| Check cadence | a pass every 36 ticks (3 s) plus one at load | Times shown with their units („10 min”, „1 min 30 s”); a hint that the game acts within 3 seconds of the time |
| How many must hold | `successfullif` 0 all, 1 any, 2 at least half, 3 none; other values never | A select with UI.md's four labels („wszystkie warunki naraz”, „którykolwiek z warunków”, „co najmniej połowa warunków”, „żaden z warunków”) that also changes the joiner: „i”, „lub”. Corpus: 6,350 all, 628 any, 244 none, 12 half. The pause condition works as a pause only under "wszystkie"; under the others the check list warns |
| No conditions | holds at once under all, half and none; never under any | „Na początku gry:” or „Od razu po włączeniu:”; under „którykolwiek z warunków” a warning |
| Order | rules visited by index; one switched on by an earlier rule fires in the same pass; a briefing stops the pass after its rule | List order is run order. A rule with "pokaż odprawę" carries a note „dalsze reguły czekają na następne sprawdzenie” |
| Actions after switching off | `DeactivateMission` or `DisableAll` does not stop the rest of the issuing rule's actions | Nothing to hide; the sentence reads correctly |
| Three ways to ask about a rule | `IfMissionIsActive` reads the flag; `IsMissionDone` reads the stored result of the last check, true after firing until re-armed and true for a never-checked "none" rule; `CheckMission` evaluates now without firing and redraws random timers | „jest włączona (czeka na swoje warunki)”, „już zadziałała”, „jej warunki są w tej chwili spełnione”. The third is advanced and warns when the target has a timer and is never switched on |
| Mission objectives | `visible` plus `description`; a missing `description` reads string 0, `-1` hides | A "Pokaż w celach misji" switch with the text edited inline; the editor always writes an explicit description |
| Main objective line | an active, visible, described rule with only `True` and a briefing stays listed until the player wins | The opening briefing recipe offers it as "główny cel" |
| Groups | a mission object id names a group, not one object; 0 names every object never given an id, of every player, which is nearly everyone ([MISSIONS.md](../../formats/MISSIONS.md) "Mission object ids") | Named groups ("Bjarni", "Fala 2"), picked on the map or created from the slot; the number sits in an advanced field and search finds it. Id 0 is the entry „wszyscy bez grupy (wszyscy gracze)”, stored as `'untagged'`; its sentence says „każdy, kto nie należy do żadnej grupy, u wszystkich graczy”, the line's own player field does not narrow it, and the check list warns on its use. To act on everyone of one player the catalogue offers the player-scoped lines instead (G22, R16, R44, R49, R53, R70). Imported groups start as „Grupa 200” |
| Conditions that fill a group | `BuildHumans`, `BuildHouses`, `BuildVehicles` put what they count into the group (12345 skips it for humans) | The group part is optional and reads „[każdy z nich trafia do grupy ...]” |
| Amount 0 | the counting goals still need one match; the area and death goals hold at 0 | Amount fields start at 1; 0 warns with the opcode's meaning |
| Empty group | `HumansDied` holds when nobody is in the group, including a group nothing has filled yet | The sentence says „nie ma nikogo żywego”; the check list warns when no placement or earlier action fills the group |
| Silent removal | `RemoveHumans` counts no death and leaves no body | The sentence says „nie liczy się jako zabici” |
| Players | seats 0 to 15 as scripts count them; script player 20 is wild or "every player" for some opcodes; script players 16 and up always count as explored | The seat picker shows the script number with the seat's name or lobby colour name; "dzikie" and "wszyscy gracze" appear only where valid |
| Distance and position | positions are nodes of the half-cell lattice, distances hexes in the hexagon metric, the unit the Knowledge window counts in; rule ranges include the edge, AI ranges and `RemoveLandscapesInArea` exclude it | Positions and ranges in the script's units, labelled „hexy” (SPEC "Naming"). A typed value is drawn on the map as it is typed, with the exact cells it covers |
| Places | a point or a point and a range, repeated in every line | Named Punkt and Obszar (SPEC): put on the map and named, picked from a list, created from the slot ("Wskaż na mapie", then name it). Moving one updates every rule; each place lists the rules that use it |
| Diplomacy direction | `SetDiplomacy` sets one direction; maps write both | „[w obie strony]” checkbox, on by default, writes two lines. The Knowledge article says the same: "Stosunek działa w jedną stronę" |
| Allow and Enable | Allow lifts the map's ban, Enable is the discovery; Enable does not lift a ban | One action „odblokuj” writes both; in the full list they read „zdejmij zakaz mapy” and „dostaje odkrycie”, the Knowledge window's "Zakazy mapy" and "Odkrycie" |
| Tributes | 40 numbered slots; `CreateTribute` starts paid with nothing asked, so `PayTribute` holds until goods are added; at most 5 goods; the receiver gets nothing | A tribute is a named object with a form (payer, receiver, text, goods); slots are assigned by the editor |
| Behaviour mask | a 32-bit mask of traits, some unconfirmed | A checklist of named traits plus presets (section 4) |
| Unknown lines | an unmatched condition reads as always true, an unmatched action does nothing | Shown raw with „gra czyta to jako zawsze spełnione” or „gra nic z tym nie robi” |
| Random timer | a `RandomTimeGone` held back by another condition redraws each check | A hint on the condition when it shares a rule with others |

### How the match ends

"Jak kończy się gra" is a map setting that is always visible (SPEC "Rules"): the first block of the
Reguły stage, and a line in the Players stage. The game's own rules, from the Knowledge article "Cele
misji i koniec gry":

- A story map (misja fabularna) is decided by its rules: `MissionWon`, `MissionFailed`, or a player
  without an adult man.
- A multiplayer map is decided by its goal table (goods, inhabitants, soldiers, a mission's
  announcement). Where the table and the script leave a match nobody can win, the game adds "Ostatni
  na mapie": once one player is out and everyone left is friendly to each other, everyone left wins
  (`packages/sim/src/systems/match/goals.ts`).
- A map without rules ends with "Ostatni na mapie".

The choices, named as the game names them where it does, and the kind of map that offers each
(UI.md "How the match ends" places the control):

| Choice | Polish | Offered on | What the editor writes |
| --- | --- | --- | --- |
| Last one standing | Ostatni na mapie | Potyczka, the default | nothing: the game's own rule on a multiplayer map |
| Defeat the rivals | Pokonanie rywali | Scenariusz | one rule: when every other player is out („gracz N odpadł z gry” for each), the human player wins |
| Goods | Towary | both | a count and a good. On a Potyczka the goal table's goods row; on a Scenariusz one rule: `GoodsGlobal`, then the human player wins |
| Inhabitants or soldiers | Mieszkańcy | both | a count and „mieszkańców” or „żołnierzy”. On a Potyczka the goal table's row; on a Scenariusz one rule: `Population` or `NumberOfSoldiers`, then the human player wins |
| Time limit | Limit czasu | Scenariusz only | one rule on at start: „Po {time} gry: gracz {player} wygrywa [przegrywa]”, and for a deadline „wyłącz wszystkie reguły”. A Potyczka has nobody to name as the winner |
| Own rules | Własne reguły | Scenariusz, the default | nothing; the author's rules call "wygrywa" and "przegrywa" |

A new skirmish map starts with "Ostatni na mapie", a new scenario with "Własne reguły" and an opening
briefing (SPEC "Map kind"). Every rule the setting writes goes into a folder of its own named after the
choice and is an ordinary rule; a goal table row needs no folder. A map with rules and no way to win
is a warning at the top of the check list, never an error: the game loads it (SPEC "Validation").

### Problems and export

No rule problem stops the export: a map the game would refuse exports as a draft (SPEC "Validation").
Every finding in this file is a warning unless the rebuilt format makes the game refuse the document
(for example an empty field left by deleting the rule, group or place it named). Such a finding sits under
the check list's blocking heading, and the draft carries it as its reason.

## 4. Parameter pickers

| Slot | Picker | Map |
| --- | --- | --- |
| player, player2 | dropdown of the Players stage roster: script number, colour, name; plus "dzikie" or "wszyscy gracze" where valid | no |
| tribe, species, job, vehicle type, house type, good | dropdown from content in the game's names, filtered by tribe where the opcode pairs them; icons from the game's art | no |
| building and level | dropdown of the tribe's house records (the IR's `buildingBobs` rows: tribe, type, level 0 to 4, `editName`), each named with its level as the game names it | no |
| landscape | searchable list of landscape graphics with a thumbnail and the allowed size range: 0 to the lower of the graphic's `maxValency` and its logic type's, which every graphic carries (1 for most, at most 100) | no |
| n, level | number field from 0 (counts in a condition from 1, RULES.md section 3 "Amount 0") to 2147483647; a level from the content's levels for that kind; a film 0..2147483647; overlay and marker 0..9 | no |
| time | mm:ss field that also accepts seconds ("600") | no |
| point | named points, „Wskaż na mapie” (click, then name it), or typed x, y in script nodes (labelled hexy) drawn on the map as typed | yes |
| area | named areas, „Wskaż na mapie” (click the centre, drag the range), or typed centre and range in hexes drawn as typed; the covered hexagon shows | yes |
| square | named squares, „Wskaż na mapie” (click the centre, drag the half side), or typed centre and half side in hexes; a square place is its own list beside points and areas | yes |
| range alone (between two groups) | number field in hexes with a ruler drawn around the first group's placement as typed | yes |
| land of a point | a point; highlights its land | yes |
| people, vehicles, houses, animals | named groups of the slot's kind, „wszyscy bez grupy (wszyscy gracze)” (`'untagged'`, with a warning), „nowa grupa”, or „wskaż na mapie”, which puts the clicked placement into the group | yes |
| rule | searchable rule list with a "przejdź" link | no |
| tribute | the map's tributes; „nowy trybut” creates one and opens its form (below) | no |
| attitude | three buttons: przyjazny, neutralny, wrogi | no |
| text | inline text field with the language it writes shown beside it; a missing translation counts in the Texts stage | no |
| page | list of briefing pages by name with a preview; „nowa strona” opens the Texts stage | no |
| sound | list of the 118 sound groups bound to a `logicSoundType` id (ids 1 to 119), each by the bank's own name with a play button; a number field 0..2147483647 beside it for an id no group binds | no |
| traits | checklist of behaviour bits, presets from the corpus masks: 272507 (strażnik w miejscu), 8315 (postać fabularna), 512 (powolny), 8192 (agresywny), 16384 (duch), 32 (bez rozkazów). `SetAnimal` offers the mask as one number field, since no animal bit is named | no |
| chest kinds | checklist of the 11 categories of the slot table, in that order | no |
| signal | a named signal shared with the seat's computer table, or „nowy sygnał”, which takes the lowest free slot 0..99 | no |
| line | buttons 1 to 5, top to bottom | no |
| map | sub-maps of the map (SPEC "Sub-maps"); they play in single-player only. `AllowMap` and `CloseMap` take two number fields, campaign and mission | no |
| tint | swatch palette from the vertex colour table, entries 1 to 255, each drawn as its multiplier over a ground sample (UI.md „Barwa”) | no |
| marker, overlay | number 0 to 9 with a preview | no |
| on/off | a word pair in the sentence ("otwórz"/"zamknij", "deszcz"/"śnieg", "z załogą"/"bez") | no |

Map interaction is needed for point, area, square, land, ranges between groups, and group picking. A
selected rule draws all its places on the map at once, labelled with their names.

**Tributes and signals.** Both are named objects of the script document (MAP-FORMAT.md `tributes`,
`signals`): a name and a slot the editor assigns. The tribute form, opened from the slot picker or the
„Trybuty i sygnały” list of the Reguły stage (UI.md "Reguły"), edits the name and lists the lines that
use the tribute; its payer, receiver, text and goods are the `CreateTribute` and `AddTributeGoods` lines
of the rules, each a link. The form's „Dodaj regułę otwierającą” writes one rule, on at start, with
`CreateTribute` and one `AddTributeGoods` per good, into the selected folder. The signal form edits the
name and lists the rules that send it and the computer conditions that wait for it.

**Shortcuts.** „w obie strony” writes two `SetDiplomacy` lines, A toward B then B toward A, with the
same attitude; „odblokuj” writes `AllowX` then `EnableX` for the same seat, tribe and name. On load the
editor shows two adjacent lines of exactly that shape as one line with the shortcut on; any other pair
stays two lines.

## 5. Recipes (Gotowe reguły)

A recipe asks a few questions and writes ordinary rules into a folder of its own, named after it.
There is no way back to the recipe's form: afterwards the rules are edited like any other (SPEC
"Rules"). The corpus figures are from today's 179 generated script sidecars (7,234 rules). Winning
by elimination and a time limit are not recipes; "Jak kończy się gra" writes them (section 3).

### 1. Odprawa na start (Opening briefing)
Asks: the briefing text; a main objective line for the mission objectives (optional).
Writes: "Odprawa na start", on at start: „Na początku gry: pokaż odprawę {page} i niech księga misji
otwiera się na niej.” With a main objective line the rule is also shown in the mission
objectives with that text. Corpus: 134 rules have exactly this shape.

### 2. Porażka po śmierci postaci (Lose when a character dies)
Asks: the character (pick on the map; the recipe puts it into a group); who loses; a defeat page.
Writes: "Porażka", on at start: „Gdy w grupie {hero} nie ma nikogo żywego: pokaż odprawę {page},
potem gracz {player} przegrywa; potem wyłącz wszystkie reguły.” Corpus: 256 rules pair `HumansDied` with
`MissionFailed`, 194 with `DisableAll`.

### 3. Fale ataków (Attack waves)
Asks: attacking seat, tribe, professions and counts, spawn point, target point, first wave time,
interval, number of waves or endless. The recipe opens with „Jak ma atakować wróg?”: a computer seat
attacks by itself (the default, nothing to write), the recipe is the second answer, the siege module
the third.
Writes: "Fala", on at start, repeating: „Co {interval}: gracz {attacker} dostaje: {n} × {job} w
punkcie {spawn} [grupa: „Fala”]; potem wyślij grupę „Fala” do punktu {target}. Powtarzaj.” For a set number
of waves: a chain of rules, one per wave, each switching on the next. Corpus: 146 rules are exactly
time, create, send and re-arm.

### 4. Cel z nagrodą (Objective with a reward)
Asks: the objective text; what is asked (bring goods to an area, reach a place, build N buildings,
gather N people); the reward (goods to warehouses, units, an unlock, a reveal); a page on completion.
Writes: "Cel", on at start and shown in the mission objectives with the text: „Gdy {condition}: the
reward actions; potem pokaż odprawę {page}.” Corpus: `NumberOfGoodsInArea`, `FindPosByHumans` and
`BuildHouses` are the usual asks. The game calls an item of its mission window "cel" (the "Cele"
tab); its "Zadanie" tab holds the briefing, so the editor does not say "zadanie" for a shown rule.

### 5. Sklep: trybut za nagrodę (Shop: pay goods for something)
Asks: buyer seat, seller seat, the price (up to 5 goods), what the buyer gets, repeatable or once.
Writes: "Sklep otwarty", on at start: „Na początku gry: otwórz trybut {tribute}; potem dodaj do
trybutu każdy towar; potem włącz regułę „Sklep”.” "Sklep": „Gdy trybut {tribute} jest zapłacony: the
reward[; potem otwórz trybut ponownie z tymi samymi towarami].” Repeatable means "Powtarzaj". The tribute
is opened and priced in one rule, so it is never paid empty. Corpus: 702 `PayTribute` lines; 192 such
rules re-arm themselves.

### 6. Dotrzyj do miejsca (Reach a place)
Asks: whose units (anyone of a seat, or a group); the area; what happens (page, reveal, next
objective).
Writes: "Dotarcie: {name}": „Gdy gracz {player} ma kogoś w obszarze {area}” (or „ktoś z grupy
{people} jest w obszarze {area}”) „: the chosen actions.” Corpus: the two most used conditions after
`TimeGone`.

### 7. Odkryj obszar (Reveal an area)
Asks: for whom; the area or the whole map; when (at start, after a time, when another rule has
fired).
Writes: one rule: „{trigger}: odkryj graczowi {player} obszar {area}[; potem przesuń kamerę do
punktu ...].” Corpus: 1,412 `ExploreArea` lines.

### 8. Zmiana stosunku (Change of attitude)
Asks: the two seats; the new attitude; when (time, a rule fired, a seat met); lock the attitude; a
page.
Writes: „{trigger}: ustaw stosunek gracza {A} wobec gracza {B}: {attitude} (w obie strony)[; potem zablokuj
zmianę stosunku między graczami {A} i {B}]; potem pokaż odprawę {page}.” Corpus: 632 `SetDiplomacy` lines,
mostly in pairs.

### 9. Wioska się przyłącza (A village joins you)
Asks: the village seat; the player; the trigger (met, reached, objective done).
Writes: „Gdy gracz {player} spotkał już gracza {village}: gracz {player} przejmuje wszystko, co ma
gracz {village}; potem pokaż odprawę {page}.” This is the shape of the first rule of several campaign
maps.

### 10. Odblokuj budynek, zawód lub wyrób (Unlock a building, profession or product)
Asks: the seat, the tribe, what to unlock, when.
Writes: „{trigger}: odblokuj graczowi {player} budynek: {house type}” (both lines)[; potem pokaż odprawę]. It
reminds the author that a thing banned from the start is set in the Players stage permissions.

### 11. Otwórz przejście (Open a path)
Asks: the objects to remove (pick on the map or an area); the trigger (a unit reaches a point, an
objective done, a time).
Writes: „{trigger}: usuń obiekt z punktu {point}” (one line each) or „usuń wszystkie obiekty z obszaru
{area}”[; potem odtwórz dźwięk][; potem pokaż odprawę]. Corpus: 269 rules pair `FindPosByPlayersMapMoveable` with
`RemoveLandscape`.

### 12. Posiłki (Reinforcements)
Asks: seat, units, arrival point, by land or by ship, the trigger.
Writes: „{trigger}: gracz {player} dostaje: the units[; potem statek z dowódcą; potem wsadź grupę na
statek; potem przybij do brzegu]; potem przesuń kamerę; potem pokaż odprawę.”

## 6. Computer players (advanced tab)

Marking a seat as computer-run is enough (SPEC). This tab edits the per-seat table that the Map AI
runs, in the same sentence form and the same grammar (section 1). Condition slot numbers are hidden
behind names; slot 100000 reads "zawsze" and 100001 "nigdy". Times are shown as mm:ss whatever the
line stores (minutes, seconds or ticks). Joiners are lower case: "gdy" for a one-off task, "dopóki"
for a lasting one.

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
| `OnTimer` | 13 | off for {delay}, then on for {on} and off for {off}, repeating | najpierw przez {delay} niespełniony, potem na zmianę: przez {on} spełniony, przez {off} nie |
| `OnConditions` | 232 | all of / any of {conditions}; not {condition}; either of {a} and {b} | wszystkie z / któryś z {conditions}; nie {condition}; jeden z dwóch: {a}, {b} |
| `OnConditionChangeDelayed` | 1 | {time} after {condition} became true [false] | {time} od chwili, gdy warunek {condition} zaczął [przestał] być spełniony |
| `OnDiplomacyChange` | 0 | player {from} has a {attitude} attitude toward player {to} | gracz {from} ma wobec gracza {to} stosunek {attitude} |
| `OnCreatureInRange` | 59 | someone of player {player} is in area {area} [only an enemy] [only a soldier] | ktoś gracza {player} jest w obszarze {area} [tylko wróg] [tylko żołnierz] |
| `OnHouseInRange` | 314 | player {player} has {house type} in area {area} [only an enemy] [construction sites not counted] | gracz {player} ma w obszarze {area}: {house type} [tylko wróg] [bez placów budowy] |
| `OnPlayerSeen` | 0 | player {seer} has met player {seen} | gracz {seer} spotkał już gracza {seen} |
| `OnPlayerDead` | 0 | player {player} is out | gracz {player} odpadł z gry |
| `OnNumberOfSoldiers` | 143 | player {player} has at least {n} soldiers | gracz {player} ma co najmniej {n} żołnierzy |
| `OnExternal` | 36 | the rules have sent signal {signal} [sent at start] | reguły nadały sygnał {signal} [nadany na starcie] |

The sticky flag reads „(raz spełniony, zostaje spełniony)”. `OnCreatureInRange` and `OnHouseInRange` are
judged on every tenth AI turn (50 s), which the UI states, since an author will expect an instant
reaction. Their ranges exclude the edge.

Tasks:

| Kind | Uses | English | Polski |
| --- | --- | --- | --- |
| `Defend` | 962 | while {condition}: defend area {area} with {min} to {max} soldiers, weight {priority} | dopóki {condition}: broń obszaru {area}, od {min} do {max} żołnierzy, waga {priority} |
| `Attack` | 41 | while {condition}: attack area {area} with {min} to {max} soldiers, gather at point {point}, stance {stance} | dopóki {condition}: atakuj obszar {area}, od {min} do {max} żołnierzy, zbiórka w punkcie {point}, postawa {stance} |
| `CreateCreatures` | 237 | when {condition}: this player gets: {n} × {job} at point {point} [tribe: {tribe}] [group: {people}] [once] | gdy {condition}: ten gracz dostaje: {n} × {job} w punkcie {point} [plemię: {tribe}] [grupa: {people}] [raz] |
| `ChangeDiplomacy` | 0 | when {condition}: attitude toward player {player}: {attitude}, once | gdy {condition}: stosunek wobec gracza {player}: {attitude}, raz |
| `SelfDestroyPlayer` | 0 | when {condition}: this player lets all its people go, once | gdy {condition}: ten gracz puszcza wolno wszystkich swoich ludzi, raz |

`{stance}` in `Attack` is the soldiers' stance, the game's "Postawa" (game catalogue `game` `stance`), not
the diplomacy attitude. Its values read as the game names them where it does: `attack` „Atak”, `defend`
„Obrona”, `ignore` „Ignorowanie” (`stances` in the game catalogue); `flee` „Ucieczka” and `none` „brak
postawy” are editor words. `AI_MainTask_BuildHouse` is not decoded and four recognized keywords do nothing; existing
lines stay raw. Priority is a weight: active tasks share the free soldiers in proportion to it, so the
UI calls it "waga" and shows the resulting share in a preview. A seat with no task defends its centre.

The bridge between the two tabs is the signal: a rule's "nadaj sygnał" action and an AI `OnExternal`
condition name the same thing. The UI makes the signal a named object shared by both, so the author
never types slot numbers. An `OnExternal` condition receives the signal whose slot equals its own slot
(MAP-FORMAT.md "Computer seats"), so picking a signal in that condition moves the condition to the
signal's slot and rewrites every reference to it in the seat's plan; a condition already at that slot
moves to the lowest free slot the same way, in the same undo step.

The plan's number fields offer, as editor design values beside the format's wider bounds: unit limit
and cap 0..999 (80 when unset, the game's default), weight 0..100, soldiers 0..500, created people
1..100; times as mm:ss, stored in ticks.

## 7. Modules

The modules are the „Dodatki” tab of the Reguły stage (SPEC "Rules"; UI.md "Dodatki" places the
forms): one form per module, off until switched on, keeping its values while off. Fields follow
`packages/data/src/map-modules/`; bounds come from the schema.

**Siege.** Five groups on one page, top to bottom:
- Stronghold: seat, keep building, keep point and range (map), tribe of the spawned men, profession
  mix (rows of profession and weight).
- Attacks: a launch table (time, men on foot, ships, optional notice), the repeat block (every N
  seconds, cycling wave sizes), end rule (share dead, or seconds after launch), the default notice.
- Targets: one row per targeted seat: seat, raider seat, march point (map), up to 5 sea landings each
  as a pair of map points (spawn at sea, landing shore).
- Guard: base cap, per-seat step and its time, per-seat max, and the refill pulse (every, base, step,
  step time, max).
- Optional parts, each a switch with its fields: landings (ship type, men per ship, notice, reveal
  radius), catapult respawn time, builders count, porters (count, cart type, flag point and radius),
  tower garrison (profession and count rows).
A timeline strip above the form draws the launches and the repeat beat over the first hour.

**Gear schedule.** The seats it applies to, then a list of steps sorted by time. Each step: time,
optional notice, grants (goods list, chance, extra chance) and weapon upgrades (from good, to good).

**Heroes.** A list of placed defenders. Each row: seat, tribe, profession, point (map), hitpoints,
equipment (goods list), name (inline text), hero look (checkbox), drawn size percent. A hero's point is
picked on the map from the form.

**Death drops.** A seat checklist: "fallen characters of these seats drop nothing".

**Demobilized start.** One checkbox: "computer-run seats start with civilians instead of soldiers".

**Mode.** "This map is a mode of": a picker that lists the game's maps by title, each with its id in
small type, and stores the id (MAP-FORMAT.md `listing.mode.of`), plus the mode's name and one line about it
as inline texts. Listed with the other add-ons and off until the author switches it on (UI.md "Dodatki").

Room defaults are not a form here: ore yield, the one room setting a map presets, sits in the Players
stage's „Ustawienia pokoju” (UI.md "Ustawienia pokoju").

The `objects` list of `opennorthland.json` is a terrain edit, so the Objects stage writes it and the
Reguły stage never shows it.

## 8. Large scripts

Today's content has a median of 26 rules per map and a largest of 526 (Walhalla); 98 percent of the
7,234 rules carry a `debuginfo` name, 86 percent have one condition, and one rule is referenced by up to
100 others.

- **Rows.** One line per rule: state badge, name, the first condition and first action as a short
  sentence, counts of the rest, "Raz" or "Powtarzaj". A rule opens in place. A virtual list keeps 526
  rows cheap. An empty slot shows in a collapsed row.
- **Folders.** „Folder” (SPEC "Naming"): one level, contiguous blocks in run order, collapsible, named
  and counted, named by the author, by a recipe or by "Jak kończy się gra". Imported maps start with
  one folder; an "auto-group" command proposes folders from name prefixes and activation chains for
  the author to accept.
- **Search.** Over names, sentence text, objective text, original names, and slot values ("Bjarni",
  "gracz 3", "Żywność").
- **Filters.** State at start (on, off), shown in the mission objectives, category of any line, uses a
  group, uses a place, uses a seat, has warnings, raw lines, unused (no rule switches it on and it does
  not start on).
- **Used by.** Each rule shows the rules that switch it on or off, show it, or ask about it, and each
  group, place, tribute and signal shows its users. A graph view of activation chains is a later step.
- **Duplicate.** Copies a rule or a folder; references inside the copy that point into the copied set
  are rewired to the copies.
- **Pomiń w grze.** A per-rule switch for trying a map without a rule. It is stored on the rule
  (MAP-FORMAT.md `Rule.skip`) and kept on export; the world build lowers the rule to an empty one, so no
  index or reference moves (SPEC "Rules").
- **Bulk edit.** Over a selection: move to a folder, set "Włączona na starcie", change a seat in every
  slot (seat 3 to seat 4), shift a time by an amount, replace a group or a place.
- **Delete with references.** The dialog lists every line that names the rule. The author chooses to
  remove those lines too, or to keep them with an empty rule field (`null`, MAP-FORMAT.md "Typed lines"),
  which the problem list shows as blocking play. Because
  rules have stable identifiers (SPEC "Map format"), deleting or moving a rule never shifts another
  rule's references; positions are written only when the game's format needs them.

## Where the tables live

The catalogue rows (category, the common flag, search aliases), the common lists of section 2, the
trait presets of section 4 and the recipes of section 5 are editor design values, not game data:
`packages/editor/src/rules/catalogue.ts` holds them as named data rows, each list with a one-line note
that it is an editor choice and, for the common lists and presets, that its basis is corpus use. The
sentence templates live in the editor catalogue in all seven languages (PLAN.md M2-02, M6-02).

## Unknowns to verify

- A countdown on screen: the info lines count goods, buildings, people, soldiers and animals, never
  time. A time limit shows no timer unless the engine adds one.
- The behaviour bits marked as readings in MISSIONS.md, before the trait presets carry plain names.
- How "Ostatni na mapie" interacts with a multiplayer map whose rules call `MissionWon` for one seat
  only: whether the game still adds the row for the others.
- Who the second player of `CreateTribute` is in the diplomacy window (the row that lists the
  tribute), before the tribute form labels payer and receiver. Default: the sentence of R27, „od gracza
  {player} dla gracza {player2}”.
- `RandomTimeGone` redraws and `CheckMission` probes use the simulation's random stream; an editor
  preview of when a rule fires cannot show a fixed time.
- `SetMapAreaMarker` (R101) is absent from the shipped result reference and unused; its ring walk is a
  reading. Keep it in the advanced list until confirmed.
