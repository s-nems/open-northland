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
| Zakaz mapy; Zakazy mapy: Zawody, Budynki, Wyroby | Map ban; map bans: professions, buildings, products | Knowledge "Zawody i szkoła" ("Zakazy mapy zostają"); „wyrób” as the rule sentence „zdejmij zakaz mapy … na wyrób” | allow, a row of `[allowedthings]` | „Zakazy mapy” in a player's start; search matches `AllowHouse`, `AllowJob`, `AllowGood` |
| Papiery; Umieść wybrany przez ciebie budynek, Umieść '…', Umieść '…' i zapełnij jego skład, Prolongata | Papers; the paper kinds | game catalogue `game` `papers`, `hud.papers` | special items (`[specialItems]`) | „Papiery” in a player's start; search matches "special item", "papier" |
| Oferty handlowe | Trade offers | game catalogue `game` trade window `offers` | trade agreement, a row of a house group | a player's start and a building's properties; search matches "umowa handlowa", "trade" |
| Cele misji | Mission objectives | game catalogue `game` `missionBook.goalsKicker` | visible mission, goals window | search matches "zadanie", "cel", `visible` |
| Księga misji | Mission book | game catalogue `game` `missionBook.tabsLabel` | mission window | same word |
| Odprawa | Briefing | game catalogue `game` `missionBook.noBriefing` | cutscene | search matches "briefing", "cutscene", `PlayCutscene` |
| Wygrana, Porażka | Win, Defeat | Knowledge "Jak kończy się mapa" table head | mission won, mission failed | search matches "zwycięstwo", "przegrana" |
| Ostatni na mapie | Last one standing | Knowledge "Jak kończy się mapa" | none | first choice of "Jak kończy się gra" on a skirmish |
| Gracz 0 to 15 | Player 0 to 15 | the word from game catalogue `game` `tradeForeignHouse` ("gracz {player}"); the numbers are the script's, 0 to 15 the sim's 16 seats | player 0 to 15; script player 20 is wild or every player | the number on every chip is the script number |
| Człowiek, Komputer, AI mapy | Human, Computer, Map AI | game catalogue `surfaces` `mainMenu.lobby.human`, `vacantComputer`, `vacantMapAi` | human, AI | same words as the lobby; the lobby shows a seat no person may take as „AI mapy” whether it has a plan or not (MAP-FORMAT.md "Seats and the lobby") |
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
| Mapa wczytana; Nie przeniesiono; Zmieniono przy konwersji | Map loaded; Not carried over; Changed in conversion | editor term | none | dialog after an original-format map is converted, and its two lists |
| Nie wczytano mapy; Wybierz inny plik, Wybierz inny folder | The map was not loaded; Pick another file, Pick another folder | editor term beside the game's `localImport` refusals | none | refusal of a picked file or folder: it says what the map lacks |
| Wczytaj zaznaczone | Load the ticked ones | editor term | none | list of an archive's maps |
| Z pliku | From a file | game catalogue `map-catalogue` `localImport.local` | none | the game's tag of a map loaded through its own „Wczytaj mapę” |
| Zmiana zablokowana przez scenariusz | Change locked by the scenario | game catalogue `game` `diplomacyWindow.blocked.details` | `notChangeable` relation flag | what „Gracze nie mogą zmienić tego stosunku” makes the diplomacy window say |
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
| Mysz i klawisze, Etapy, Mapy i gra, Jak działają reguły | Mouse and keys, Stages, Maps and play, How rules run | editor term (the help's pages) | none | help (F1) |
| Wskazówka; Rozumiem; Pokaż wskazówki etapów | Hint; Got it; Show the stage hints | editor term | none | the hint card of a side stage; help (F1) |
| Potyczka / Scenariusz | Skirmish / Scenario | editor term, owner's decision | multiplayer map / mission map | "New map" dialog |
| Rodzaj mapy; Zmieni się; Zostaje | Map kind; Will change; Stays | editor term | none | first control of the „Mapa” tab in Teksty i pliki, and the two lists of its dialog |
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
| Łąka; Ciemna łąka; Bardzo ciemna łąka | Meadow; Dark meadow; Very dark meadow | editor term (grounds, group „Ląd”) | `meadow green`; `meadow dark`; `meadow MegaDark` | tooltip and palette search |
| Brunatna pustynia; Brunatna pustynia A, B, C, D; Błoto; Lód; Śnieg pod budowę | Brown desert; Brown desert A to D; Mud; Ice; Buildable snow | editor term (grounds, group „Piasek”) | `desertBrown 3x3`; `desertBrown a` to `d`; `mud 2x2`; `ice 2x2`; `snow buildable 2x2` | tooltip and palette search |
| Piasek plaży; Piasek bez szumu fal | Beach sand; Sand without the sound of waves | editor term (grounds, group „Plaża”) | `sand 2x2`; `sandNosound 2x2` | tooltip and palette search |
| Kamienista pustynia; Kamienista pustynia (wyrocznia); Kamienista pustynia (podziemia); Bruk | Stony desert; Stony desert (oracle); Stony desert (underworld); Paving | editor term (grounds, group „Kamienista pustynia i bruk”) | `desertStone 3x3`; `desertStone oracle`; `desertStone underworld`; `plaster 1x1` | tooltip and palette search |
| Skała; Śnieg | Rock; Snow | the kind's word from Knowledge (grounds, group „Skała i śnieg”) | `mountain 3x3`; `snow 2x2` | tooltip and palette search |
| Bagno; Lawa | Swamp; Lava | „Bagno” from Knowledge, „Lawa” an editor term (grounds, group „Bagno”) | `swamp 1x1`; `lava 1x1` | tooltip and palette search |
| Pustka | Void | editor term (last ground of the palette) | `misc` (patterns `border`, `black`) | tooltip and palette search |
| Płytka woda; Głęboka woda | Shallow water; Deep water | editor term (tool „Woda”) | `water shallow`; `water 2x2` | „Płytka” / „Głęboka” of the tool |
| Styk podłoży | Ground transition | editor term | transition piece | tool "Popraw pole" |
| Cień zbocza | Slope shade | editor term | shading value | tool "Popraw pole" |
| Wysokość | Height (elevation) | editor term | height | one word in tools, the layer and the value |
| Rzeźba terenu | Relief | editor term (tool group) | none | none |
| Chodzenie i budowa | Walking and building | editor term (view layer) | passability | tooltip |
| Okolice startów | Start surroundings | editor term (view layer) | territories | tooltip |
| Rodzaje podłoża | Ground kinds | editor term (flat view, key V) | none | marks hand-picked cells |
| Siatka | Grid | editor term (view layer) | none | outlines every hex of „Pozycja” |
| Zajęte hexy | Taken hexes | editor term (view layer) on the game's "hex" | walk and build block areas of an object | view bar; a solid outline blocks walking, a dashed one only takes the hex |
| Właściciele | Owners | editor term (view layer) on the editor's own „Właściciel” | none | view bar: a pennant with the owner's number over everything a player owns |
| chorągiewka | pennant | editor term | none | the mark of the layer „Właściciele”, in its legend |
| 20 dzikie | 20 wild | editor term on the script's number | script player 20 on a building or a person | owner chip of a converted unit; grey pennant |
| chodzenie i budowa / tylko chodzenie / nie do przejścia / woda, tylko statki | walking and building / walking only / no way through / water, ships only | editor term (states of a hex) | passability, buildability | legend of „Chodzenie i budowa” and the hex line after „Pozycja” |
| przy: (obiekt) | beside: (object) | editor term | the ground a building keeps free | hex line after „Pozycja” |
| Wróć do menu | Back to the menu | game catalogue `game` `hud.returnToMenu` | none | „Moje mapy”, the first screen and the help popover |
| Popraw pole | Fix a cell | editor term (tool) | manual transition and shade | tooltip |
| Zaznacz, Kopiuj, Wklej, Przenieś, Odbij, Obróć | Select, Copy, Paste, Move, Mirror, Rotate | editor term | region tools | keys in tooltips |
| Blokuje grę / Warto sprawdzić / Tak ma być | Blocks play / Worth checking / Intended | editor term | none | Check stage |
| Wersja robocza | Draft | editor term | none | export of a map the game would refuse |
| Z edytora | From the editor | editor term, pair of the game's „Z pliku” | none | tag of an editor map in the game's map lists |
| wersja robocza (tag); Gra jej nie wczyta: …; Otwórz w edytorze | draft (tag); The game will not load it: …; Open in the editor | editor term | none | a draft's row and card in the game's map lists |
| z nowszej wersji gry | from a newer version of the game | editor term | none | tag of a map of a newer format in the game's map lists |
| Zagraj | Play | editor term | none | top bar, F5 |
| Moje mapy | My maps | editor term | none | top bar |
| Zapisz do pliku | Save to a file | editor term, pair of the game's "Wczytaj z pliku" | export | search matches "eksport", "zip" |
| Zapisano / Zapisywanie… / Nie zapisano | Saved / Saving… / Not saved | editor term (save state) | none | top bar |
| Za mało miejsca w bibliotece map / w przeglądarce / na dysku | Not enough room in the map library / in the browser / on the disk | editor term, built on the game's `mapCatalogue.localImport.full` („Za mało miejsca.”) | none | the „Nie zapisano” popover |
| Ostatni zapis z 14:32 jest nienaruszony. | The last save, from 14:32, is intact. | editor term | none | the „Nie zapisano” popover |
| Nie udało się zapisać mapy. | The map could not be saved. | game catalogue `mapCatalogue` `localImport.storageFailed` (first sentence) | none | the „Nie zapisano” popover |
| Otwórz Moje mapy | Open My maps | editor term | none | the „Nie zapisano” popover |
| Spróbuj ponownie | Try again | editor term | none | the „Nie zapisano” popover |
| Niezapisane: N zmian | Unsaved: N changes | editor term | none | the „Nie zapisano” popover and the dialog „Mapa nie jest zapisana” |
| Mapa nie jest zapisana; Wyjdź bez zapisu; Zostań w edytorze | The map is not saved; Leave without saving; Stay in the editor | editor term | none | dialog before „Zagraj”, „Wróć do menu” or another map while the last write was refused |
| Mapa zapisana. | The map is saved. | editor term | none | toast after a write that follows „Nie zapisano” |
| Pokonanie rywali, Limit czasu, Własne reguły | Defeat the rivals, Time limit, Own rules | editor term; „rywali” is the game's word (game catalogue, „Pokonaj wszystkich rywali w rozgrywce”) | rules ending in `MissionWon`, `MissionFailed` | choices of "Jak kończy się gra"; "Limit czasu" only on a scenario |
| Szczegóły / Zwiń | Details / Fold | editor term | none | end of the "Jak kończy się gra" line |
| Wskaż na mapie | Pick on the map | editor term | none | end of every point, area and group list; the map shows a banner with "Anuluj" |
| Uzupełnij | Fill in | editor term | none | first warning of a rule with empty required slots |
| Wróć do: (etap), Wróć do listy | Back to: (stage), Back to the list | editor term (the trail in the status bar) | none | status bar, right of the problem summary |
| Zaznaczono N; Przenieś do folderu; Więcej | N selected; Move to a folder; More | editor term (bulk actions) | none | Ctrl + click or Shift + click on rule rows |
| Nieużywane (reguły) | Unused (rules) | editor term | a mission that is off and never activated | filter of the rule list |
| Pokaż te reguły na liście | Show these rules in the list | editor term | none | "Używają go reguły" of a point, an area or a group |
| Oblężenie; Dostawy uzbrojenia w czasie; Bohaterowie; Bez łupów po poległych; Start bez wojska; Tryb tej mapy | Siege; Gear deliveries over time; Heroes; No loot from the fallen; Start without an army; Mode of this map | editor term ("Bohater" is the game's word) | modules of `opennorthland.json` | "Dodatki" tab of the Rules stage |
| Twierdza; Ataki; Cele ataku; Straż twierdzy; Części dodatkowe | Stronghold; Attacks; Attack targets; Guard; Optional parts | editor term (siege form); „Cele ataku” stays apart from the stage's „Cele misji” | siege module fields | „Oblężenie” form |
| Atak (a row of „Zaplanowane ataki”); Początek; Napastnik; Desant; Komunikat; Drugi wiersz | Attack; Start; Raider; Landing; Notice; Second line | editor term (siege form) | a launch, its `atSeconds`, a target's raider seat, a sea landing, a notice's title and detail | „Oblężenie” form; the step names say „atak”, never „start” |
| Chorągiewka tragarzy | Porters' flag | the game's „chorągiewka” of a work area (game catalogue `game` „Wbij chorągiewkę”, „przy chorągiewce”) | the porters' flag point | „Części dodatkowe” of the „Oblężenie” form |
| do ustawienia | to set | editor term | none | tag of a point, or of the map a mode is of, that the editor filled in and the author has not set yet |
| Dostawa; Pora; Przydział; Drugi towar; Ulepszenie broni | Delivery; Time; Grant; Second good; Weapon upgrade | editor term (gear form); „Towar” is the game's word | a gear step, its `atSeconds`, a grant, its `extraChancePct`, a weapon upgrade | „Dostawy uzbrojenia w czasie” form |
| Postacie; Wygląd bohatera; Rozmiar; Wyposażenie | Characters; A hero's look; Size; Equipment | editor term (heroes form) | the placed heroes, a hero's `hero` mark, his `scalePct`, his `equipment` | „Bohaterowie” form |
| Mapa, której to tryb; Nazwa trybu; Jedno zdanie o trybie | Map it is a mode of; Name of the mode; One line about the mode | editor term | `listing.mode` `of`, `name`, `detail` | „Tryb tej mapy” form |
| nie ma na mapie | not on the map | editor term | a seat an imported add-on names that the map lacks | the seats of the add-on forms |
| Ilu graczy? | How many players? | editor term | none | first screen of the Players stage |
| Postaw start / Przestaw na mapie | Place start / Move on the map | editor term | headquarters position, `sethouse` | player row and start detail |
| Zestaw: Skromny, Zwykły, Bogaty | Kit: modest, standard, rich | editor term | none | start detail |
| Skopiuj start innym graczom | Copy the start to other players | editor term | none | start detail |
| Wybiera pokój | The room decides | editor term | none | control select, Potyczka only |
| Zamknięte; zamknięty (gracz); Otwórz gracza | Closed; closed (player); Open the player | editor term; the lobby shows nothing for such a seat, and its own „Brak” is the room's choice on an open one | player type `none` | last choice of „Sterowanie”; search matches "none", "brak", "wyłączony" |
| ukryty (start); Ukryte: N obiektów zamkniętego gracza | hidden (start); Hidden: N objects of a closed player | editor term | none | a closed player's row in Gracze; the line under the count in Obiekty |
| Dla wprawnych: Nie odpada z gry, Ukryty na liście graczy | For the advanced: never out of the game, hidden in the player list | editor term | `playerneverdies`, `playerhideinmenu` | disclosure at the end of a player's start; the tooltip gives the script key |
| Blokady tej pary: Gracze nie mogą zmienić tego stosunku, Ukryj tę parę w oknie Dyplomacja, Bez przycisków stosunku | Locks of the pair: players cannot change the attitude, hide the pair in the diplomacy window, no attitude buttons | editor term on the game's "Dyplomacja" | `notChangeable`, `hide`, `hideDetails` relation flags | under the pair editor of „Drużyny i stosunki”; the tooltip gives the script key |
| Kolory z mapy | Colours from the map | editor term | `playerfixcolors` | switch of „Ustawienia pokoju” on a Potyczka |
| kupiec oddaje … i dostaje … | the merchant gives … and gets … | editor term, after the game's „Oferujesz {n} {good}, dostajesz {m} {good}” | the give and take columns of a trade agreement | a trade offer's two lines |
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
| Krótka nazwa gracza | Short player name | editor term | `nametribeshort` | filter „Nieużywane” of „Teksty reguł”, on converted maps only |
| Ławica ryb | Fish shoal | editor term on game catalogue `content` `goods` "Ryba" | fish resource | search matches "ryby", "fish" |
| Ilość | Amount (of a deposit or shoal) | editor term | resource amount | properties; view layer "Zasoby złóż" |
| Wzrost; Różny wiek | Growth; Mixed age | editor term | object level of a growing landscape object | properties of a plant; switch of „Rozsiej” |
| Zawartość skrzyni | Chest contents | editor term on the game's "Skrzynia" | object level of a chest, the contents type 1 to 96 | properties of a chest; the number leads the name |
| Ile sztuk | How many pieces | editor term | object level of a goods pile | properties of a pile of goods |
| Z mapy: … | From the map: … | editor term | attachments, crew place, experience, behaviour, gathered good, load of a unit | read-only line in a unit's properties |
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
| Plików: N z 512 | Files: N of 512 | editor term | none | after the budget bar of „Pliki” |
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

PLAN.md M0-D2 settled the scenario ending („Pokonanie rywali”), the way back to the game's menu
(„Wróć do menu”, UI.md "Shell") and the interface scale (the game HUD's own, UI.md "Focus, contrast
and size"). Two words wait for the owner's word, with the editor's choice in use until then
([research/sign-off-stages.md](research/sign-off-stages.md)):

- the view layer of ownership marks is „Właściciele”, a noun like every other layer of the view bar,
  in place of the working name „Pokaż oznaczenia”;
- a seat that is not in the match is „Zamknięte” in the control select and „zamknięty” as a word
  about the player, beside the lobby's „Brak” for a seat the room leaves empty.
