# Map editor: glossary

The words the editor's interface uses, in Polish and English, and where each comes from. It applies
the naming rules of [SPEC.md](SPEC.md) "Rules": what the game names keeps the game's name, read from
the game's text catalogues; what only the editor names gets a plain word, and the original editor's
term stays findable. The [mockup](mockup/README.md) uses these words everywhere. The rule sentences
themselves are in [RULES.md](RULES.md).

"Game catalogue" means `packages/app/src/i18n/catalogs/pl-<file>.ts`; the key is the path inside that
file. "Knowledge" means the articles under `packages/app/src/i18n/knowledge/pol/`. The fourth column
is the word of the original editor or of map scripts. The last column says how an author who knows
that word finds the thing.

## Words the game already has

| Polish label | English label | Source | Original term | How a veteran finds it |
| --- | --- | --- | --- | --- |
| Plemię; Wiking, Frank, Bizantyjczyk, Saracen, Egipcjanin | Tribe | game catalogue `surfaces` `mainMenu.lobby.tribe`, `tribeNames` | tribe | same word |
| Zawód; Tragarz, Kowal, Zwiadowca... | Profession | game catalogue `game` `changeProfession`, `content` `profession.*` | job | search matches "job" and the script name of each profession |
| Żołnierz; Włócznik, Miecznik, Łucznik | Soldier | game catalogue `content` `profession.soldier`, `soldierClasses.*` | soldier, warrior | search matches "wojownik" |
| Mieszkańcy | Inhabitants | game catalogue `game` `matchGoalInhabitants` | population | search matches "ludność", "population" |
| Budynek; Kwatera główna, Magazyn, Koszary... | Building | game catalogue `content` `building.*` | house | search matches "house", "dom" and the record name |
| Towar; Drewno, Kłoda, Żelazo... | Good | game catalogue `game` `diplomacyWindow.good`, `content` `goods.*` | good | search matches the script name (`wood`, `plank`) |
| Wehikuł; Statek, Zaprzęg, Katapulta | Vehicle | game catalogue `game` minimap filter and inspector group "Wehikuły" | vehicle | search matches "pojazd", "vehicle" |
| Zwierzę | Animal | game catalogue `game` `animal` | animal | same word |
| Złoże | Deposit | game catalogue `game` inspector "Złoże", lobby "Złoża" | resource, deposit | search matches "ruda", "surowiec" |
| Skrzynia | Chest | game catalogue `game` chest names | chest | same word |
| Drogowskaz | Signpost | game catalogue `game` `signpost` | guide | search matches "guide" |
| Bohater | Hero | game catalogue `game` minimap filter "Bohaterowie" | hero | same word |
| Stosunek: przyjazny, neutralny, wrogi | Attitude: friendly, neutral, hostile | game catalogue `game` `diplomacyWindow.attitude`, `diplomacyStances` | diplomacy state | search matches "dyplomacja", "sojusznik", "wróg" |
| Trybut | Tribute | game catalogue `game` `tribute`, `diplomacyWindow.tributes` | tribute | search matches "danina", "opłata" |
| Odkrycie | Discovery | game catalogue `game` `technologyRequires` ("Wymagane odkrycia") | enable (technology) | search matches "technologia", `EnableHouse` |
| Zakaz mapy | Map ban | Knowledge "Zawody i szkoła" ("Zakazy mapy zostają") | allow | search matches `AllowHouse` |
| Cele misji | Mission objectives | game catalogue `game` `missionBook.goalsKicker` | visible mission, goals window | search matches "zadanie", "cel", `visible` |
| Księga misji | Mission book | game catalogue `game` `missionBook.tabsLabel` | mission window | same word |
| Odprawa | Briefing | game catalogue `game` `missionBook.noBriefing` | cutscene | search matches "briefing", "cutscene", `PlayCutscene` |
| Wygrana, Porażka | Win, Defeat | Knowledge "Jak kończy się mapa" table head | mission won, mission failed | search matches "zwycięstwo", "przegrana" |
| Ostatni na mapie | Last one standing | Knowledge "Jak kończy się mapa" | none | first choice of "Jak kończy się gra" on a skirmish |
| Gracz 0 to 19 | Player 0 to 19 | the word from game catalogue `game` `tradeForeignHouse` ("gracz {player}"); the numbers are the script's | player 0 to 19 | the number on every chip is the script number |
| Człowiek, Komputer, AI mapy | Human, Computer, Map AI | game catalogue `surfaces` `mainMenu.lobby.human`, `vacantComputer`, `vacantMapAi` | human, AI | same words as the lobby |
| Drużyna | Team | game catalogue `surfaces`, lobby `team` ("Drużyna {n}") | alliance | search matches "sojusz" |
| Ustawienia pokoju | Room settings | game catalogue `network-room` `settings` | none | Players stage section |
| Mgła wojny | Fog of war | game catalogue `surfaces` `fogOfWarLabel` | fog | same word |
| Minimapa | Minimap | game catalogue `game` `minimap.label` | minimap | same word |
| Hex | Hex | game catalogue `knowledge` `unit.steps` ("1 hex, 2 hexy, 5 hexów") | map point, the unit of script coordinates and ranges | a number typed from an old script is already in hexes |
| Wczytaj z pliku | Load from a file | game catalogue `map-catalogue` `localImport.file` | import | search matches "import" |
| Wiedza | Knowledge | game catalogue `surfaces` `mainMenu.items.knowledge` | none | help popover link |
| Ląd, Piasek, Plaża, Skała, Śnieg, Bagno | Land, Sand, Beach, Rock, Snow, Swamp | Knowledge, the building rules table ("Teren") | ground pattern names | palette search matches the pattern name |

## Words only the editor has

| Polish label | English label | Source | Original term | How a veteran finds it |
| --- | --- | --- | --- | --- |
| Teren, Obiekty, Gracze, Reguły, Teksty i pliki, Sprawdzenie | Terrain, Objects, Players, Rules, Texts and files, Check | editor term (stage names) | none | tabs |
| Potyczka / Scenariusz | Skirmish / Scenario | editor term, owner's decision | multiplayer map / mission map | "New map" dialog |
| Reguła | Rule | editor term, owner's decision | mission, one `[MissionData]` section; trigger | search matches "misja", "mission", "trigger", "wyzwalacz" |
| Warunek / Warunki | Condition | editor term, owner's decision | `goal` line, by its name (`TimeGone`) | picker search matches the script name; "Oryginalne nazwy" prints it under every line |
| Skutek / Skutki | Action | editor term, owner's decision | `result` line (`SetHumanX`) | as above; search also matches "akcja", "wynik" |
| Raz / Powtarzaj | Once / Repeat | editor term, owner's decision | a mission that calls `ActivateMission` on itself | with "Oryginalne nazwy" on, the hidden lines show greyed |
| nie częściej niż co | not more often than | editor term | a `TimeGone` line the editor adds | shown greyed with "Oryginalne nazwy" |
| Włączona na starcie | Switched on at start | editor term | `active 1` | tooltip "active 1" |
| Pomiń w grze | Leave out of the game | editor term | none | filter "Pominięte" |
| wszystkie warunki naraz / którykolwiek / co najmniej połowa / żaden | all / any / at least half / none | editor term | `successfullif 0..3` | the value is the option's tooltip |
| Pokaż w celach misji | Show in mission objectives | editor term on the game's "Cele misji" | `visible`, `description` | tooltip |
| Nazwa reguły | Rule name | editor term | `debuginfo` | tooltip; imported names are kept |
| Folder | Folder | editor term | none | rule list; one level only |
| Grupa | Group (of people, buildings or vehicles) | editor term, owner's decision | mission object id, a number | the number sits in "Dla wprawnych" of the group; search matches "etykieta", "tag" |
| Punkt | Point | editor term | x, y in a script line | coordinates in hexes on the list row and in the detail |
| Obszar | Area | editor term | x, y and a range | the same, with "Zasięg" |
| Zasięg | Range | game catalogue `knowledge` ("Zasięg, hexy") | range | same word |
| Pozycja | Position | editor term | x, y | status bar, in hexes |
| Pole | Cell | Knowledge uses "pole" for a map cell | cell | map size and brush size only; rules never use it |
| Sygnał | Signal | editor term | external flag (`SetExternalFlag`, `OnExternal`) | search matches "flaga", the script names |
| Zachowanie | Behaviour | editor term | behaviour flags, a mask number | search matches "cechy", "flagi" |
| Gotowe reguły | Recipes | editor term | none | search matches "przepis", "szablon" |
| Jak kończy się gra | How the match ends | editor term (SPEC) | none | first block of the Rules stage |
| Mapa podrzędna | Sub-map | editor term | sub-mission (`StartSubMission`) | search matches "podmapa", the script name |
| Dodatki do rozgrywki | Add-ons | editor term | modules of `opennorthland.json` | "Dodatki" tab of the Rules stage |
| Plan komputera | Computer plan | editor term | `[AIData]` tasks and conditions | Players stage, advanced |
| Miejsce startu | Start | editor term | headquarters plus `sethuman`, `sethouse` lines | Players stage |
| Podłoże | Ground | editor term | ground pattern | palette search matches the pattern name |
| Styk podłoży | Ground transition | editor term | transition piece | tool "Popraw pole" |
| Cień zbocza | Slope shade | editor term | shading value | tool "Popraw pole" |
| Wysokość | Height (elevation) | editor term | height | one word in tools, the layer and the value |
| Rzeźba terenu | Relief | editor term (tool group) | none | none |
| Chodzenie i budowa | Walking and building | editor term (view layer) | passability | tooltip |
| Okolice startów | Start surroundings | editor term (view layer) | territories | tooltip |
| Rodzaje podłoża | Ground kinds | editor term (flat view, key V) | none | marks hand-picked cells |
| Popraw pole | Fix a cell | editor term (tool) | manual transition and shade | tooltip |
| Zaznacz, Kopiuj, Wklej, Przenieś, Odbij, Obróć | Select, Copy, Paste, Move, Mirror, Rotate | editor term | region tools | keys in tooltips |
| Blokuje grę / Warto sprawdzić / Tak ma być | Blocks play / Worth checking / Intended | editor term | none | Check stage |
| Wersja robocza | Draft | editor term | none | export of a map the game would refuse |
| Zagraj | Play | editor term | none | top bar, F5 |
| Moje mapy | My maps | editor term | none | top bar |
| Zapisz do pliku | Save to a file | editor term, pair of the game's "Wczytaj z pliku" | export | search matches "eksport", "zip" |

## Inconsistencies resolved

- **Elevation** is "wysokość" everywhere: tools (Podnieś, Obniż, Wygładź, Ustaw wysokość), the layer
  "Wysokości", the value. "Poziom" is left to the game, which uses it for building levels ("Dom
  (poziom 2)") and for the computer's strength. The map's size is "rozmiar" in cells per side, so
  "wysokość" never means a dimension.
- **A player's seat** is "gracz" with the script number: "gracz 0". The lobby's "slot" and the room's
  "miejsce" are not used in the editor. A chip shows the number, the colour mark and the name the
  author gave; without a name it shows the lobby colour name ("2 czerwony").
- **"Przejścia"** is not used at all. Ground transitions are "styki podłoży"; passability is the view
  layer "Chodzenie i budowa".
- **Etykieta or grupa**: "grupa", and only for named people, buildings or vehicles. What holds rules
  is a "folder".
- **Znacznik** has one meaning left: the screen marker a rule puts on the player's map (R59). The
  editor's own places are "punkt" and "obszar". The story marks above people and on the map keep the
  sentences of RULES.md ("znacznik nad głowami", "znak fabularny", "krąg znaczników").
- **Wehikuł or pojazd**: "wehikuł", as the game's interface catalogues say far more often than
  "pojazd". RULES.md writes "pojazd" in its sentences and its category "Pojazdy i statki"; the
  mockup replaces the word when it reads those sentences, and "pojazd" is a search alias. Resolved in
  favour of "Wehikuł"; RULES.md should follow.
- **Odkryj** names two things in RULES.md's sentences: revealing ground ("odkryj graczowi 0 obszar")
  and granting a discovery ("odkryj dla gracza 0: Kuźnia"). Both follow the game's own use of the
  word, so the mockup keeps both.

## Questions for the owner

1. **Wysokość or poziom for elevation.** The UX review proposed "poziom"; this glossary chose
   "wysokość" because the game already uses "poziom" for building levels, which rules also name.
2. **Podłoże.** The game has no word for a ground pattern; its Knowledge table heads the column
   "Teren". The editor keeps "Teren" for the stage and "podłoże" for what the brush paints.
3. **Hex.** The Knowledge articles measure reach in "hexy". This glossary assumes one hex there is
   one script map point (a node of the half-cell lattice), so a range typed from a script needs no
   conversion. This equality was not checked against the simulation's constants for this task.
4. **Pole next to hex.** Map size and brush size are in "pola" (cells), positions and ranges in
   hexes; one cell is two hexes across. Two units on one screen may confuse. Alternative: show the
   map size in hexes too.
5. **Zniszczenie wrogów.** On a scenario the first choice of "Jak kończy się gra" has this label and
   writes rules; on a skirmish it is the game's "Ostatni na mapie". The game's skirmish text says
   "rywali" ("Pokonaj wszystkich rywali w rozgrywce"), so "Pokonanie rywali" is the alternative.
6. **Dodatki do rozgrywki** for the modules, and their names ("Oblężenie", "Dostawy uzbrojenia w
   czasie", "Łupy po poległych"). None of these has a game word yet.
7. **Tak ma być** as the button that marks a warning as intended, with "Zamierzone" as the list
   heading.
8. **Pomiń w grze** beside "Włączona na starcie". Two switches about a rule being "on" need words
   that cannot be mixed up; the mockup hides the first at the bottom of the rule.
9. **Wersja robocza** for a map that exports with blocking problems.
10. **Plan komputera**, **Miejsce startu**, **Okolice startów**: editor words for stages that are
    still stubs.
11. **Folder** is a computer word in an interface styled after wood and parchment. "Rozdział" is
    taken by the mission book.
