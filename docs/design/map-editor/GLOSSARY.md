# Map editor: glossary

The words the editor's interface uses, in Polish and English, and where each comes from. It applies
the naming rules of [SPEC.md](SPEC.md) "Naming": what the game names keeps the game's name, read from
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
| Gracz 0 to 15 | Player 0 to 15 | the word from game catalogue `game` `tradeForeignHouse` ("gracz {player}"); the numbers are the script's, 0 to 15 the sim's 16 seats | player 0 to 15; script player 20 is wild or every player | the number on every chip is the script number |
| Człowiek, Komputer, AI mapy | Human, Computer, Map AI | game catalogue `surfaces` `mainMenu.lobby.human`, `vacantComputer`, `vacantMapAi` | human, AI | same words as the lobby; the lobby shows a seat no person may take as „AI mapy” whether it has a plan or not (FORMAT.md "Seats and the lobby") |
| Drużyna | Team | game catalogue `surfaces`, lobby `team` ("Drużyna {n}") | alliance | search matches "sojusz" |
| Ustawienia pokoju | Room settings | game catalogue `network-room` `settings` | none | Players stage section |
| Edytor map | Map editor | editor term, beside the game's "Katalog map" (`surfaces` `mainMenu.items.catalogue`) | none | main-menu item and the editor's title |
| Pusta mapa | Blank map | editor term | none | first-screen card |
| Kopia mapy z gry | Copy of a game map | editor term | none | first-screen card |
| Minimapa | Minimap | game catalogue `game` `minimap.label` | minimap | same word |
| Hex | Hex | game catalogue `knowledge` `unit.steps` ("1 hex, 2 hexy, 5 hexów") | script coordinates (nodes of the half-cell lattice) and ranges (steps between nodes) | a number typed from an old script needs no conversion |
| Odkryj (obszar); odkryty teren | Reveal (an area); revealed ground | Knowledge "Mgła i widzenie" ("raz odkryty pozostaje widoczny"), game catalogue `surfaces` `alliedVisionDetail` ("odkryty teren") | `ExploreArea` | search matches "odsłoń", "mgła", "reveal" |
| Wiersz informacji | Info line | game catalogue `content`, scene "Prezentacja skryptu" ("wypisuje dwa wiersze informacji w prawym górnym rogu") | `InfoShowString`, `InfoClear`, `InfoCount*` | search matches "napis na ekranie", the script names; kind of text in the „Gdzie” column of „Teksty reguł” |
| Wczytaj z pliku | Load from a file | game catalogue `map-catalogue` `localImport.file` | import | search matches "import"; takes an editor zip or an original-format archive |
| Wczytaj folder | Load a folder | game catalogue `map-catalogue` `localImport.folder` | import | an original-format map folder |
| Mapa wczytana | Map loaded | editor term | none | dialog after an original-format map is converted |
| Wiedza | Knowledge | game catalogue `surfaces` `mainMenu.items.knowledge` | none | help popover link |
| Ląd, Piasek, Plaża, Skała, Śnieg, Bagno | Land, Sand, Beach, Rock, Snow, Swamp | Knowledge, the building rules table ("Teren") | ground pattern names | palette search matches the pattern name |
| Stado | Herd | game catalogue `game` ("Stado nie ma właściciela...") | `setanimal` | "Ile zwierząt w stadzie" in an object's properties |
| Postawa (żołnierzy); Atak, Obrona, Ignorowanie | Stance; Attack, Defence, Ignore | game catalogue `game` `stance`, `stances` | attack stance | slot in the attack task of the computer plan; „Ucieczka” and „brak postawy” are editor words for the two stances the game names nowhere |
| Złoża | Ore yield | game catalogue `surfaces` `oreYield` | none | the one room setting a map presets, in „Ustawienia pokoju” of the Players stage; the room's other settings keep the lobby's words and are not stored in the map |
| Muzyka | Music | game catalogue `surfaces` `musicSource` | music type | „Mapa” tab of Teksty i pliki: the map's music piece, by number |
| Polski, English, Deutsch... | Language names | game catalogue `surfaces` `languageNames` | none | same words as the settings |
| Towary, Mieszkańcy, Żołnierze (as endings) | Goods, Inhabitants, Soldiers | game catalogue `game` match goal names | goal table rows | choices of "Jak kończy się gra" |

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
| wszystkie warunki naraz / którykolwiek z warunków / co najmniej połowa warunków / żaden z warunków | all at once / any of them / at least half / none of them | editor term | `successfullif 0..3` | the value is the option's tooltip |
| Pokaż w celach misji | Show in mission objectives | editor term on the game's "Cele misji" | `visible`, `description` | tooltip |
| Nazwa reguły | Rule name | editor term | `debuginfo` | tooltip; imported names are kept |
| Folder | Folder | editor term | none | rule list; one level only |
| Grupa | Group (of people, buildings, vehicles or animals) | editor term, owner's decision | mission object id, a number | the number sits in "Dla wprawnych" of the group; search matches "etykieta", "tag" |
| wszyscy bez grupy (wszyscy gracze) | everyone in no group (all players) | editor term | mission object id 0 | group lists; search matches "0", "id 0" |
| Punkt | Point | editor term | x, y in a script line | coordinates in hexes on the list row and in the detail |
| Obszar | Area | editor term | x, y and a range | the same, with "Zasięg" |
| Kwadrat | Square | editor term | x, y and a half side of a `SetWeather` line | weather slots and the „Miejsca” tab |
| Miejsca | Places | editor term | none | tab of the Rules stage with points, areas and squares |
| Trybuty i sygnały | Tributes and signals | editor term on the game's "Trybut" | tribute slots, external flags | tab of the Rules stage |
| Zasięg | Range | game catalogue `knowledge` ("Zasięg, hexy") | range | same word |
| Pozycja | Position | editor term | x, y | status bar, in hexes |
| Pole | Cell | Knowledge uses "pole" for a map cell | cell | map size and brush size only; rules never use it |
| Sygnał | Signal | editor term | external flag (`SetExternalFlag`, `OnExternal`) | search matches "flaga", the script names |
| Zachowanie | Behaviour | editor term | behaviour flags, a mask number | search matches "cechy", "flagi" |
| Gotowe reguły | Recipes | editor term | none | search matches "przepis", "szablon" |
| Jak kończy się gra | How the match ends | editor term (SPEC) | none | first block of the Rules stage |
| Mapa podrzędna | Sub-map | editor term | sub-mission (`StartSubMission`) | search matches "podmapa", the script name |
| Dodatki | Add-ons | editor term, SPEC "Naming" | modules of `opennorthland.json` | „Dodatki” tab of the Rules stage |
| Plan komputera | Computer plan | editor term | `[AIData]` tasks and conditions | Players stage, advanced |
| Miejsce startu | Start | editor term | headquarters plus `sethuman`, `sethouse` lines | Players stage |
| Podłoże | Ground | editor term | ground material (a `GfxPattern` edit group); the pattern follows from it | palette search matches the material name |
| Styk podłoży | Ground transition | editor term | transition piece | tool "Popraw pole" |
| Cień zbocza | Slope shade | editor term | shading value | tool "Popraw pole" |
| Wysokość | Height (elevation) | editor term | height | one word in tools, the layer and the value |
| Rzeźba terenu | Relief | editor term (tool group) | none | none |
| Chodzenie i budowa | Walking and building | editor term (view layer) | passability | tooltip |
| Okolice startów | Start surroundings | editor term (view layer) | territories | tooltip |
| Rodzaje podłoża | Ground kinds | editor term (flat view, key V) | none | marks hand-picked cells |
| Siatka | Grid | editor term (view layer) | none | outlines every hex of „Pozycja” |
| Zajęte hexy | Taken hexes | editor term (view layer) on the game's "hex" | walk and build block areas of an object | view bar; a solid outline blocks walking, a dashed one only takes the hex |
| chodzenie i budowa / tylko chodzenie / nie do przejścia / woda, tylko statki | walking and building / walking only / no way through / water, ships only | editor term (states of a hex) | passability, buildability | legend of „Chodzenie i budowa” and the hex line after „Pozycja” |
| przy: (obiekt) | beside: (object) | editor term | the ground a building keeps free | hex line after „Pozycja” |
| Wróć do menu | Back to the menu | game catalogue `game` `hud.returnToMenu` | none | „Moje mapy”, the first screen and the help popover |
| Popraw pole | Fix a cell | editor term (tool) | manual transition and shade | tooltip |
| Zaznacz, Kopiuj, Wklej, Przenieś, Odbij, Obróć | Select, Copy, Paste, Move, Mirror, Rotate | editor term | region tools | keys in tooltips |
| Blokuje grę / Warto sprawdzić / Tak ma być | Blocks play / Worth checking / Intended | editor term | none | Check stage |
| Wersja robocza | Draft | editor term | none | export of a map the game would refuse |
| Zagraj | Play | editor term | none | top bar, F5 |
| Moje mapy | My maps | editor term | none | top bar |
| Zapisz do pliku | Save to a file | editor term, pair of the game's "Wczytaj z pliku" | export | search matches "eksport", "zip" |
| Zapisano / Zapisywanie… / Nie zapisano | Saved / Saving… / Not saved | editor term (save state) | none | top bar |
| Za mało miejsca w bibliotece map / w przeglądarce / na dysku | Not enough room in the map library / in the browser / on the disk | editor term, built on the game's `mapCatalogue.localImport.full` („Za mało miejsca.”) | none | the „Nie zapisano” popover |
| Ostatni zapis z 14:32 jest nienaruszony. | The last save, from 14:32, is intact. | editor term | none | the „Nie zapisano” popover |
| Nie udało się zapisać mapy. | The map could not be saved. | game catalogue `mapCatalogue` `localImport.storageFailed` (first sentence) | none | the „Nie zapisano” popover |
| Otwórz Moje mapy | Open My maps | editor term | none | the „Nie zapisano” popover |
| Spróbuj ponownie | Try again | editor term | none | the „Nie zapisano” popover |
| Zniszczenie wrogów, Limit czasu, Własne reguły | Destroy the enemies, Time limit, Own rules | editor term | rules ending in `MissionWon`, `MissionFailed` | choices of "Jak kończy się gra"; "Limit czasu" only on a scenario |
| Szczegóły / Zwiń | Details / Fold | editor term | none | end of the "Jak kończy się gra" line |
| Wskaż na mapie | Pick on the map | editor term | none | end of every point, area and group list; the map shows a banner with "Anuluj" |
| Uzupełnij | Fill in | editor term | none | first warning of a rule with empty required slots |
| Wróć do: (etap), Wróć do listy | Back to: (stage), Back to the list | editor term (the trail in the status bar) | none | status bar, right of the problem summary |
| Zaznaczono N; Przenieś do folderu; Więcej | N selected; Move to a folder; More | editor term (bulk actions) | none | Ctrl + click or Shift + click on rule rows |
| Nieużywane (reguły) | Unused (rules) | editor term | a mission that is off and never activated | filter of the rule list |
| Pokaż te reguły na liście | Show these rules in the list | editor term | none | "Używają go reguły" of a point, an area or a group |
| Oblężenie; Dostawy uzbrojenia w czasie; Bohaterowie; Łupy po poległych; Start bez wojska; Tryb tej mapy | Siege; Gear schedule; Heroes; Death drops; Demobilized start; Mode of a map | editor term ("Bohater" is the game's word) | modules of `opennorthland.json` | "Dodatki" tab of the Rules stage |
| Twierdza; Ataki; Cele; Straż twierdzy; Części dodatkowe | Stronghold; Attacks; Targets; Guard; Optional parts | editor term (siege form) | siege module fields | „Oblężenie” form |
| Ilu graczy? | How many players? | editor term | none | first screen of the Players stage |
| Postaw start / Przestaw na mapie | Place start / Move on the map | editor term | headquarters position, `sethouse` | player row and start detail |
| Zestaw: Skromny, Zwykły, Bogaty | Kit: modest, standard, rich | editor term | none | start detail |
| Skopiuj start innym graczom | Copy the start to other players | editor term | none | start detail |
| Wybiera pokój | The room decides | editor term | none | control select, Potyczka only |
| bez drużyny | no team | editor term beside game catalogue `surfaces` lobby `team` | none | team select |
| w obie strony | both ways | editor term (same as the rule sentence) | two `SetDiplomacy` lines | pair editor of "Drużyny i stosunki" |
| Porównanie startów; Miejsce pod budowę | Start comparison; Room to build | editor term | none | button under the player list |
| Nazwany warunek | Named condition | editor term | `AI_Condition` slot number | computer plan; "Oryginalne nazwy" prints the keyword |
| Zadanie (komputera) | Task | editor term | `AI_MainTask_*` | computer plan; search matches `Defend`, `Attack` |
| waga | weight | editor term | task priority | slot in defend and attack tasks |
| zawsze / nigdy | always / never | editor term | condition slots 100000 / 100001 | condition list of every task |
| Wyłącz plan i komputer / Wyłącz komputer | Map AI and computer off / Computer off | editor term | `AI_Disable`, `HAI_Disable` | tooltip gives the keyword |
| Rozsiej | Scatter | editor term (tool) | none | key B in the Objects stage |
| Postaw | Place | editor term (tool) | `sethouse`, `sethuman`, `setanimal`, `setvehicle`, `setguide` lines | key P; catalogue search matches the verb |
| Gumka | Eraser | editor term (tool) | none | key E |
| Las, Las iglasty, Grzybowa polana, Żyła rudy żelaza, Łowisko... | Forest, Conifer forest, Mushroom meadow, Iron vein, Fishing ground | editor term (scatter presets) | none | "Rozsiej" catalogue; search matches the kinds inside |
| Gęstość: rzadko, średnio, gęsto | Density: sparse, medium, dense | editor term | none | "Rozsiej" options |
| Skład | Mix | editor term | none | "Rozsiej" options |
| Tylko tam, gdzie to rośnie | Only where it grows | editor term | none | "Rozsiej" options |
| Właściciel; niczyje | Owner; nobody's | editor term on the game's "gracz" | player number of a placed object | owner chips carry the script number |
| Efekty | Effects | editor term (Objects category) | landscape graphics of the `effects` edit groups (`fx fog`, `fx waterfall`, `fx wave`) | catalogue chip; search matches the graphic name |
| Barwa; Bez barwy; Tylko ląd | Tint; No tint; Land only | editor term, after the rule sentence „zabarw ziemię” | vertex colour, `SetVertexColor` / `SetVertexColorOnLand` | Terrain tool; search matches "kolor", "vertex" |
| Droga; Usuń drogę | Road; Remove road | the game's word, Knowledge | painted road | Terrain tool |
| Obszar pogody; Natężenie; Piasek | Weather area; Density; Sand | editor term on the game's "Pogoda", "deszcz", "śnieg" | the map's starting weather rectangles | Terrain tool; search matches "weather" |
| Nierówności | Roughen | editor term | none | Terrain tool |
| Wypełnij podłożem; Zamień podłoże | Fill with ground; Replace ground | editor term | none | actions of „Zaznacz” |
| Inne | Other | editor term (Objects category) | landscape objects outside the other categories | catalogue chip; search matches the graphic name |
| Kolor | Colour | game catalogue `surfaces` `playerColors` | player colour | player row in Gracze |
| Nazwa gracza | Player name | editor term | `nametribe` | player row; kind of text in „Teksty reguł” |
| Ławica ryb | Fish shoal | editor term on game catalogue `content` `goods` "Ryba" | fish resource | search matches "ryby", "fish" |
| Ilość | Amount (of a deposit or shoal) | editor term | resource amount | properties; view layer "Zasoby złóż" |
| Zasoby złóż | Deposit amounts | editor term (view layer) | none | view bar |
| Rodzina: Małżonek, Dziecko kobiety | Family: spouse, child of a woman | editor term | `marry`, `childOfWoman` lines | properties of a placed person |
| Zapasy w budynku | Building stock | editor term | `addgoods` | properties of a placed building |
| Znajdź na mapie | Find on the map | editor term | none | foot of the Objects panel |
| Używają go reguły | Rules that use it | editor term | none | properties of an object, a point, an area, a group, a briefing page |
| Język wymagany | Required language | editor term | none | language bar, first chip |
| Pokaż obok | Show beside | editor term | none | language bar |
| Tylko brakujące | Missing only | editor term | none | filter of "Teksty reguł"; the language chip and the Check row open it |
| Nieużywane (teksty) | Unused (texts) | editor term | none | filter of "Teksty reguł" |
| Teksty reguł | Rule texts | editor term | string table entries of a mission (`description`, text arguments) | tab of Teksty i pliki; search matches the rule number |
| Strona odprawy | Briefing page | editor term on the game's "Odprawa" | cutscene page | "Odprawy" tab |
| Nagranie lektora | Voice recording | editor term | briefing voice file | "Odprawy" and "Pliki" |
| Obraz mapy | Map picture | editor term | map preview picture | "Mapa" tab |
| Pliki | Files | editor term | none | tab of Teksty i pliki |
| Obsługiwane pliki | Supported files | editor term | none | line under the drop area of „Pliki” |
| Konwertuję nagranie | Converting the recording | editor term | none | a recording's row in „Pliki” while it converts |

## Inconsistencies resolved

- **Elevation** is "wysokość" everywhere (SPEC "Naming"): tools (Podnieś, Obniż, Wygładź, Ustaw
  wysokość), the layer "Wysokości", the value. "Poziom" is left to the game, which uses it for building
  levels ("Dom (poziom 2)") and for the computer's strength. The map's size is "rozmiar" in cells per
  side, so "wysokość" never means a dimension.
- **A player's seat** is "gracz" with the script number from 0: "gracz 0". The lobby's "slot" and the
  room's "miejsce" are not used in the editor. A chip shows the number, the colour mark and the name the
  author gave; without a name it shows the lobby colour name ("2 czerwony"); running text always writes
  "gracz 2 (czerwony)". The lobby's „Gracz {n}” counted from 1 never appears beside it.
- **Units**: positions and ranges are in the script's units, labelled "hexy" (a position is a node of
  the half-cell lattice, a range counts steps between nodes); map and brush sizes are in "pola"
  (cells). A cell is two nodes across.
- **"Przejścia"** is not used at all. Ground transitions are "styki podłoży"; passability is the view
  layer "Chodzenie i budowa".
- **Etykieta or grupa**: "grupa", and only for named people, buildings or vehicles. What holds rules
  is a "folder" (SPEC "Naming"); "Rozdział" stays the mission book's.
- **Znacznik** has one meaning left: the screen marker a rule puts on the player's map (R59). The
  editor's own places are "punkt" and "obszar". The story marks above people and on the map keep the
  sentences of RULES.md ("znacznik nad głowami", "znak fabularny", "krąg znaczników").
- **Wehikuł or pojazd**: "wehikuł" (SPEC "Naming"), as the game's windows and minimap filter say far
  more often than "pojazd". Every sentence and the category „Wehikuły i statki” use it; "pojazd" and
  the Knowledge article title "Pojazdy i statki" are search aliases.
- **Odkryj or odsłoń**: "odkryj" is the game's word for revealing ground (Knowledge "Mgła i
  widzenie", "odkryty teren"), so `ExploreArea` reads „odkryj graczowi 0 obszar „Dolina””, and
  "odsłoń" is a search alias. A discovery is given, not revealed: „gracz 0 dostaje odkrycie: Farma”.
- **Wiersz informacji** is the game's word for the script's on-screen lines, so the sentences and the
  „Gdzie” column of „Teksty reguł” use it; "napis na ekranie" is a search alias.

## Questions for the owner

Open until the owner's sign-off of the stage that shows the word (PLAN.md M0-D2 and the per-stage
sign-off packages). Every other word in this file is decided by SPEC.md "Naming" or by UI.md.

1. **Zniszczenie wrogów.** On a scenario the choice of "Jak kończy się gra" that writes an elimination
   rule has this label (UI.md "How the match ends"). The game's skirmish text says "rywali" ("Pokonaj
   wszystkich rywali w rozgrywce"), so "Pokonanie rywali" would follow the game's word. The owner
   decides at the Rules stage sign-off (M0-D2).
2. **The way back to the game's menu.** Decided: the control is „Wróć do menu”, the game's own word
   (`hud.returnToMenu`), and Esc never leaves the editor. In the shell it sits on „Moje mapy”, on
   the first screen and in the F1 help, not on the top bar of an open map (UI.md "Shell").
3. **Interface scale.** UI.md gives 1.0 under 1800 px, 1.15 from 1800 and 1.4 from 2400, "as the
   game's HUD"; the HUD's scale function gave 1.0 at 1920 x 1080 and 1.167 at 2560 x 1440 in a
   headless probe. The owner decides whether the editor follows the HUD's function or UI.md's steps
   (M0-D2).
