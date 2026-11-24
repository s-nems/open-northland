# Map editor: independent UX review

Reviewed: [SPEC.md](../SPEC.md), [RULES.md](../RULES.md), [ux-editors.md](ux-editors.md),
[engine-reuse.md](engine-reuse.md) and the clickable mockup, driven in headless Chromium at 1366x768
and 1920x1080 (90 screenshots, named `<width>-<nn>-<step>.png` below; they are review scratch files,
not part of the repository). Sizes and colours were read from the computed styles. Three personas
walked eight tasks: **N** a first-time author, **S** a player making a 4-player skirmish map, **V** a
veteran porting a scenario with 200 rules. Only the shell and Terrain are real in the mockup, so tasks
e to g judge the plan in SPEC and RULES.

## 1. Task walkthroughs

### a. First start, first paint

- The mockup opens inside a finished map, "Fiord Północny", with a red seal and "1 błąd, 3 uwagi"
  (`1366-01-first-load`). SPEC's first screen (blank map, or a game map as a copy) is not mocked, so
  the moment that matters most to N has not been designed. After "Nowa mapa" the blank map still shows
  the red seal (`1366-43-new-map-created`). A map that is 10 seconds old must not look broken.
- "Nowa mapa" asks name, size and ground. Size cards with "2-4 graczy" work. Missing: water as a
  starting ground (an island map starts as sea), and the kind of map (see 5, "Map kind").
- The new map keeps the previous map's tool state: "Piasek", size 5, after "Trawa" in the dialog.
- From dialog to first stroke is two clicks. The hint card works. Its title is "Pierwszy krok" on all
  six stages, Check included (`1366-27-check-problem-clicked`).
- Nothing says how to move the view. The game pans with arrow keys and middle-drag and zooms with the
  wheel; a laptop trackpad has no middle button. The mockup has no pan, no wheel zoom, no right click.
  N's first hesitation after painting will be "how do I get to the other end of the map".

### b. Lake, sand shore, hill, fix a mistake

- "Woda" paints water and the note says shores come by themselves. Whether the automatic shore is sand
  is not stated, so S paints sand, then water inside it, and cannot tell which of the two made the
  beach. Say it in the tool: „Brzeg powstaje sam z podłoża obok wody”.
- Water painted on raised ground drops it to level 0 without a word, and "Podnieś" then lifts water
  like land (`placeholder-terrain.js`). Decide what water does to levels and say it in the tool.
- "Podnieś" with "Siła 1-3" works. "Wygładź" and "Wyrównaj" sit side by side with near-identical
  names and icons; N has to try both. "Wyrównaj" needs a "Poziom" number, yet the eraser calls the
  same act "Spłaszcz teren do zera", and the overlay calls the value "Wysokości". Three words.
- "Pobierz z mapy" only shows a toast about Alt+click (`1366-12-flatten-pick-toast`). It should arm a pick.
- Undo works by stroke. The buttons do not say what they will undo.
- "Gumka" restores "podłoże początkowe". On an imported map, or after a resize, nobody can say what
  the initial ground of a cell is. Ground has no empty state; an eraser belongs to objects.
- Max brush is 15 and there is no fill; a 60-cell lake on a 350 map takes many strokes.

### c. Copy a region, paste it rotated

- The selection is a rectangle in grid axes. On the mockup's diamond view a screen-diagonal drag gave
  "Zaznaczono 72 x 6 pól", a thin strip (`1366-16-region-selected`). On the game's staggered view
  the rule must be "the rectangle I drag on screen is what I get". Mock it on the real projection.
- "Obróć" rotates the clipboard, not the selection. Nothing changes on screen except "72 x 6" turning
  into "6 x 72" in a grey note (`1366-18-region-rotated`). The paste preview is an empty outline with
  no content (`1366-19-paste-preview`), so the user cannot see orientation before committing.
- "Przenieś" deletes the source at once and then waits for a click. Esc in between leaves a hole and
  a clipboard; only undo recovers it. Move must stay a ghost until dropped.
- Ctrl+C and Ctrl+V work only while "Zaznacz" is active, and switching tools clears the selection.
- "Wklej" pastes once and leaves paste mode; four copies need eight clicks. Stay in it until Esc.
- There is no mirror. For a fair map, mirroring is the operation S wants; rotation is second.
- Check geometry before promising quarter turns: on a staggered raster whose column step and row step
  differ, a 90 degree turn of a block that looks round on screen comes out stretched. A half turn and
  the two mirrors are exact.

### d. Why is export blocked

- Three signals point at Check: a red seal on tab 6, "1 błąd, 3 uwagi" in the status bar, and the
  disabled export button. The seal is colour only and carries no number.
- The button "Eksportuj do pliku zip" exists only at the foot of Check and on library cards. S looks
  for "send" or "save to file" in the top bar and finds "Moje mapy".
- Clicking "Gracz 3 nie ma miejsca startu" draws two pink rings on an arbitrary cell
  (`1366-27`). A missing start has no place. The row says "etap Gracze" as plain text, is not a link,
  and offers no action. The user must leave Check, open Gracze, find player 3, find the control.
- The disabled button's tooltip says „Najpierw popraw błąd z listy” (`1366-29`), and the list mixes
  the one blocking row with three optional ones under "Do poprawy".
- Only the Check tab shows a seal. The Gracze tab, which owns the error, shows nothing.

### e. Four player starts (plan)

- The stub says „Dodaj graczy i kliknij na mapie miejsce, w którym każdy z nich zaczyna”. It does not
  say what the click places. A start in this game is a headquarters, settlers and stock, and it needs
  flat buildable room. One click must place a default kit and show the room it needs before the click.
- "Gracz 1 · człowiek / Gracz 2 · komputer" suits a scenario. On a skirmish map the room decides who
  is human. The plan does not separate the two kinds of map, so S meets a choice with no right answer.
- Four starts need: "copy this start kit to the other players", a table comparing starts (buildable
  cells, trees, stone, each ore, fish, walking distance to the nearest enemy), and the Terytoria
  overlay. Only the overlay is planned. Without symmetry tools this table is how S gets fairness.
- Stage order works against S: resources (stage 2) are balanced around starts (stage 3).
- The game's lobby says "Miejsce" and "Drużyna"; the stub says "Gracz", "Sojusze", "poczekalnia".

### f. "Enemy attacks every 10 minutes" and a way to win (plan)

- Four planned ways produce an attacking enemy: a computer seat (the bot attacks by itself), the
  "Fale ataków" recipe, the siege module, and the "Attack" task of the advanced computer table. N
  cannot choose. Put one question in front: „Jak ma atakować wróg?” with the bot as the default answer
  and the recipe and siege as the next two.
- The recipe's result reads, in RULES.md's templates: „minęło 10:00 od włączenia tej reguły ... stwórz
  8 × wojownik (wiking) dla gracza Gracz 3 w Plaża z etykietą Fala, wyślij Fala do Wioska, włącz
  regułę Fala”. Exact, and unreadable for N. Rewrites are in section 3.
- **"Once / every time" will be misread.** Conditions are levels, read fresh every 3 seconds
  (RULES.md section 3). "Every time player 1 has at least 50 people" fires every 3 seconds while it
  holds and floods the map with units. The label promises an event; the engine delivers a loop.
  Call the switch „Raz / Powtarzaj”, print the cadence in the sentence („powtarzaj co 3 s, dopóki
  warunek jest spełniony”), and let Check flag a repeating rule that has no time condition.
- "Since this rule was switched on" requires knowing that rules have an on/off state. For a rule that
  starts on and is never re-armed, print „po 10:00 gry”. For a repeating time rule print „co 10:00”.
  Keep the exact form for the rest.
- Named markers will be understood if they are created where they are needed: from the slot ("wskaż
  na mapie", then name it), not from a separate list first. The word "znacznik" is taken three times
  in RULES.md (R59 screen marker, R36 and R96 story marker, R101 ring markers). Call the editor's
  places "Punkt" and "Obszar".
- Named groups will be understood as "Grupa". RULES.md writes "etykieta" (tag) throughout, SPEC says
  group. One word: grupa.
- "How the match ends" is the right idea and has no home. SPEC says "always visible"; RULES.md
  question 10 puts it in the Players tab; the mockup's Rules hint says „Mapa działa bez żadnych zasad”,
  which stops being true the moment one rule exists (a map with rules is decided only by its rules).
  S adds the attack recipe and silently loses victory by elimination. Put „Jak kończy się gra” first in
  the Reguły stage, default „Zniszczenie wrogów”, and have the editor keep that promise by writing the
  elimination rules whenever the map gains its first rule.
- SPEC contradicts itself: "a map with rules and no way to win is an error" (Rules) and "export is
  blocked only by what would make the game refuse the map" (Validation). The game loads such a map.
- V with 200 rules cannot work in a 320 px panel. The one mock sentence already wraps to two lines
  (`1366-32-stage-rules`); RULES.md section 8 lists rows, folders, filters, "used by", bulk edit. See 5.

### g. English translation (plan)

- "Dodaj język" as a chip is clear. A two-column table (ux-editors rec 33) does not fit 320 px.
- Rule text slots write "the current language" (RULES.md section 4). No control shows which language
  is current while the author is in Reguły. It must be visible next to every inline text field.
- Nobody says what a player sees when their language is missing. State the fallback in the tab.

### h. Save, find again, send to a friend

- "Zapisano" with a green dot is the only save feedback. No state exists for a failed save, a full
  store or a browser that cleared its data. On the web the library lives in browser storage; a map
  can vanish without the author doing anything.
- Autosave with undo that dies on reload means closing the tab makes every mistake permanent. There
  is no "save a copy now", no version list. "Powiel" in the library is the only safety net.
- Finding the map: "Moje mapy" is clear. The subtitle says every map here is in the game's list at
  once, and two of the four cards have errors (`1366-38-library`). What the game shows for those is
  undefined. The card states are "1 błąd", "2 uwagi", "gotowa do gry"; the middle one is playable too.
- Sending: "Eksport zip" is disabled on a map with an error, with a tooltip. So a half-made map
  cannot go to a co-author. The friend's side is not designed: where does a player who never opens the
  editor import the zip? Also unsaid: a multiplayer room sends the map by itself, so "play it with a
  friend" needs no file at all.
- "Usuń" is final („Tego nie da się cofnąć”). With autosave and no versions, deleting needs a bin.

## 2. Heuristic review: shell and Terrain

**Hierarchy.** The top bar spends its centre on six tabs and its right on map name, "Mapa główna",
save state and help. "Mapa główna" is a permanent control for a feature N will never use. Undo and redo
are at the bottom left, far from where the eye works; acceptable, but they need names ("Cofnij:
piasek"). The Terrain panel is ordered well: tools, then the chosen tool's options.

**Density at 1366x768.** The map view is 1046 x 678. The Terrain panel body is 582 px and fits with
zero spare pixels; the palette box shows 207 of 262 px, that is 12 of 16 swatches with a fourth row
peeking (`1366-01`). The real game has several times more grounds, so the palette will show about a
fifth of its content. With "Podnieś" selected two thirds of the panel is empty (`1366-07-hill`). The
190 px minimap plus frame covers the bottom right of the map, and the owner wants it larger. The
legend, the toast and the "Makieta" tag collide in the bottom left (`1366-22-all-overlays`).

**Discoverability.** Tool tiles have text labels and tooltips with keys; good. Hidden: panning,
zooming, Alt+click, `[` `]`, that Esc cancels, that the map name is editable (it looks like a title),
that "200 x 200 zmień rozmiar" in the status bar is the resize command. "Ręczne przejścia i cienie" is
a 26 x 14 px switch in the panel foot.

**Feedback.** Present: brush outline, cursor cell, save state, selection size. Missing: what undo did,
ghost content on paste, a rotate preview, any sign that an overlay is on besides the button colour,
progress for long operations (resize, paste of a large region).

**Consistency with the game.** The game's fonts, panel surface, buttons and seals are used, and it
shows. Deviations: selected state is `aria-pressed` gold tiles in some places and parchment tabs in
others; tooltips appear instantly and cover neighbours; "poczekalnia" is not a word the game uses;
overlay keys 1 to 4 will collide with "owner on number keys" proposed for Objects (ux-editors rec 15).

**Error prevention.** Destructive without guard: "Przenieś" (see c), crop in resize (the text warns,
but does not list what is lost: starts, markers used by rules), delete map. Painting next to
hand-picked transitions destroys them by design, silently (see 4).

**Undo.** One stroke is one step. Pressing Ctrl+Z in the Texts stage changed the terrain behind the
panel with no message (`1366-34-undo-in-texts-stage`). SPEC's answer, switching stage automatically,
trades an invisible change for a surprising jump. Ctrl+Y only; add Ctrl+Shift+Z and Cmd on macOS.

**Keyboard.** Single-letter tool keys are fine. Tab order walks all 16 swatches one by one before
reaching brush size; the hint button and view toggles come after the whole panel; undo and redo come
last. Stage tabs have `role="tab"` but no arrow-key movement. Dialogs do not take focus and do not trap
it; Enter does not confirm. The palette needs one tab stop with arrow keys inside.

**Accessibility, measured.**

| Item | Measured | Verdict |
| --- | --- | --- |
| Body text `#f0e6cf`, muted `#c1baa8`, section labels `#c9a262` on panel `#182521` | 8.2:1, 6.7:1 | pass |
| Hint card text `#5c4c37` on parchment `#d9c9a4` | 5.0:1 | pass |
| Selected tab while hovered: label `#fff6de` on `#ebdfc0` | 1.2:1 | fail, label vanishes (`1366-32`) |
| Focus ring: 1 px `#f3e3bb`; on a pressed gold tile `#e8c479` | 1.3:1 | fail on every selected control |
| Disabled controls: opacity 0.45 (not pixel-measured) | about 3:1 | readable enough to tempt, too faint to read the label |
| Passability legend green `#5fbf5f` vs amber `#e0a03c` vs red `#d9463f` | 1.0:1, 1.9:1 luminance | colour only; red-green confusable |
| Territory colours player 1 `#3f7fd9` vs player 2 `#a765d6` | 1.0:1 luminance | colour only |
| Text sizes | swatch labels and tab numbers 11.5 px, labels and subtitles 12 px, notes 12.5 px | small; the HUD scale starts only at 2200 px wide, so a 1920 monitor gets laptop sizes |
| Targets | switch 26 x 14, zoom buttons 24 x 24, slider track 16 high, status links 26 high | below 32 px on the three most-used small controls |
| Colour-only signals | error seal on the tab, save dot, problem rows, overlay toggles | add a number, an icon shape or a word |

All four overlays at once produce an unreadable view (`1366-22`): two tints stacked, height digits
under 8 px. Make the tints exclusive and the height numbers appear only above a zoom threshold.

**Stage tabs as a workflow.** The order holds for N's first map. It breaks in three places: starts are
needed before resources (e), rule markers need the map while texts need rules (f, g), and Check sends
the author back to every stage. The digits 1 to 6 say "sequence" and carry no information after the
first hour. Replace them with a state per tab (empty, has content, has a problem with its count). That
keeps the left-to-right reading for N and turns the row into a checklist for S and V.

## 3. Naming

### Labels in the mockup

| Where | Now | Problem | Proposed |
| --- | --- | --- | --- |
| Stage 4 | Zasady, "Lista zasad", "Dodaj zasadę" | the owner chose Reguły | Reguły, "Dodaj regułę" |
| Stage 4 subtitle | Cele, zdarzenia i tryby gry | three more words for rule parts | Co się dzieje w trakcie gry i jak się ona kończy |
| Stage 4 | Zacznij od przepisu | kitchen word, and SPEC says "no templates" one line away | Gotowe reguły |
| Stage 4 | Tryby i moduły, harmonogram wyposażenia | developer jargon | Dodatki do rozgrywki; Dostawy uzbrojenia w czasie |
| View bar | Przejścia i budowa | "przejścia" also means ground transitions in the same screen | Chodzenie i budowa |
| Panel foot, tool | Ręczne przejścia i cienie; Ręcznie | jargon; the tool name says nothing | Ręczna poprawka pól; Popraw pole |
| Terrain note | Przejścia między podłożami, cienie zboczy i brzegi dobierają się same | long, and reused under every tool | Styki podłoży, cienie i brzegi robią się same |
| Tool group, overlay, flatten | Wysokość, Wysokości, Poziom, "Spłaszcz do zera" | four words for elevation; "wysokość" is also the map's second dimension in resize | Rzeźba terenu (group), Poziomy (overlay), poziom (value) |
| Tools | Wygładź, Wyrównaj | near twins | Wygładź, Ustaw poziom |
| Tool | Gumka | no meaning for ground | remove from Terrain; keep for objects |
| Tool group | Fragment + Zaznacz | fine | keep; add Odbij (mirror) |
| Region | Przenieś; Obróć "zawartość schowka" | clipboard is an implementation word | Przenieś; Obróć wklejany fragment |
| View bar | Terytoria | not a game concept | Okolice startów |
| Hint card | Pierwszy krok | shown on every stage | Wskazówka |
| Top bar | Mapa główna | meaningless until sub-maps exist | hide until the map has a sub-map |
| Status bar | Mapa 200 x 200 zmień rozmiar; Kursor - | resize hidden in a readout; units unnamed | Rozmiar: 200 x 200 pól; Pole: 133, 89 |
| Check | Sprawdzenie; Do poprawy; Uwaga | the list mixes blocking and optional | keep Sprawdzenie; two headings: Blokuje grę, Warto sprawdzić |
| Check, library | Eksportuj do pliku zip; Eksport zip; Importuj z pliku zip | three forms, "zip" is jargon for N | Zapisz do pliku; Wczytaj z pliku (".zip" in the tooltip) |
| Library | Otwórz mapę z gry | hides that it makes a copy | Otwórz kopię mapy z gry |
| Library card | gotowa do gry / 2 uwagi / 1 błąd | the middle state is playable too | gotowa do gry (2 uwagi) / nie da się zagrać: 1 błąd |
| Players | Ustawienia poczekalni | the game says "pokój" | Ustawienia pokoju |
| Players | Gracz komputerowy (zaawansowane) | fine | Plan komputera (zaawansowane) |
| Objects | Pędzel grupowy | unclear | Rozsiewanie |
| Resize | Obecna mapa zostaje przy; "Kotwica 1" | abstract; unlabeled 3 x 3 grid | Dodaj lub utnij z której strony, with arrows on the map picture |
| Texts | Teksty, with pictures and voice inside | label hides files | Teksty i pliki |

### Sentence templates in RULES.md

General rules for the Polish column:

1. Put slots where Polish needs the nominative. „dla gracza {player}” renders „dla gracza Gracz 3”;
   „{n} × {job}” avoids number agreement but „ukończonych {house type}” does not. Write the sentence
   around the slot: „{player} dostaje: {n} × {job}”.
2. One joiner: „Gdy ..., to ...”. The computer table's „KIEDY” and „DOPÓKI” in capitals read as code.
   Keep „dopóki” in lower case, since it means something different.
3. A condition list that is empty reads „Od razu po włączeniu” and never „Gdy zawsze”.
4. Never show bits, ids or opcode numbers in a sentence („(bit 0)”, „jak R66”, „skrzynię {n}”).
5. One word per thing: grupa (not etykieta), obszar, punkt, gracz (not strona, not miejsce).

| # | RULES.md now | Problem | Proposed |
| --- | --- | --- | --- |
| mockup | Gdy minie 10 minut, stwórz 8 wojowników gracza 3 w tym miejscu. | genitive chain; "tym miejscu" is not a name | Po 10:00 gry: Gracz 3 dostaje 8 × wojownik w punkcie „Plaża”. Raz. |
| G28 | minęło {time} od włączenia tej reguły | "włączenie reguły" is unknown to N | po {time} gry (rule on from the start); minęło {time}, odkąd ta reguła działa (otherwise); co {time} (repeating) |
| G50 | reguła {rule} jest wykonana | passive, stiff | reguła {rule} już zadziałała |
| G46 | reguła {rule} jest włączona | fine, needs the state shown as a badge | reguła {rule} czeka na swoje warunki |
| G24, R19 | {player} [odtąd] traktuje gracza {player2} jako {stance} | "jako wróg" is ungrammatical | stosunek {player} do {player2}: {stance} / ustaw stosunek {player} do {player2}: {stance} |
| G32 | {player} napotkał gracza {player2} | bookish | {player} zobaczył ludzi lub budynki, które ma {player2} |
| G37 | {player} zranił kogoś z ludzi gracza {player2} | chain | {player} zaatakował ludzi, których ma {player2} |
| R22 | przekaż wszystko gracza {player} graczowi {player2} | two cases in a row | {player2} przejmuje wszystko, co ma {player} |
| R21 | przekaż {people} graczowi {player} | fine with "grupa" | {player} przejmuje grupę {people} |
| G18 | nikt z {people} nie żyje | hides that an empty group also counts | w grupie {people} nie ma nikogo żywego |
| G2, G3 | ... [i dostają etykietę {people}] | "etykieta" | ... [zapisz ich jako grupę {people}] |
| R1, R86 | stwórz {n} × {job} ({tribe}) dla gracza {player} w {point} [z etykietą {people}] [z cechami {traits}] | long, mixed cases | {player} dostaje: {n} × {job} ({tribe}) w punkcie {point} [grupa: {people}] [zachowanie: {traits}] |
| R5 | usuń {people} z mapy, bez liczenia śmierci | office tone | grupa {people} znika z mapy (nie liczy się jako zabici) |
| R50 | nadaj [lub odbierz] {people} cechy {traits} | "cechy" for behaviour | grupa {people}: włącz [wyłącz] zachowanie {traits} |
| G22 | człowiek lub pojazd gracza {player} jest w {area} | fine, reorder | {player} ma kogoś (człowieka lub pojazd) w obszarze {area} |
| G13 | ktoś z {people} jest najwyżej {range} od kogoś z {people2} | "najwyżej 12 od" has no unit | grupy {people} i {people2} są nie dalej niż {range} pól od siebie |
| R16 | odkryj {area} dla gracza {player} | fine | odsłoń {player} obszar {area} [całą mapę] |
| R92, R70 | przenieś {people} od razu do {point} | "od razu" is weak for teleport | przenieś natychmiast (bez marszu) grupę {people} do punktu {point} |
| G30, R27, R28, R58 | {tribute} jest zapłacona; otwórz {tribute}: {player} płaci graczowi {player2}, opis „{text}”; wycofaj {tribute} | "danina" suggests the receiver gains; RULES.md says the receiver gets nothing | opłata {tribute} została zapłacona; wystaw opłatę {tribute}: płaci {player}, opis „{text}”; wycofaj opłatę {tribute} |
| R38 / R30 | udostępnij {house type} ... / zezwól na {house type} ... | the pair cannot be told apart | odblokuj {house type} (writes both); in the full list: „odblokuj postęp” and „zdejmij zakaz mapy” |
| R18 | daj [lub cofnij] sygnał {signal} komputerowi gracza {player} | chain | nadaj [cofnij] sygnał {signal} (słucha go komputer: {player}) |
| R9 | pokaż odprawę {page} [i zostaw ją jako bieżącą] | "bieżąca" is internal | pokaż odprawę {page} [i zostaw ją pod przyciskiem zadań] |
| R93 | uczyń {houses} niezniszczalnymi [lub nie] (bit 0) | biblical verb, a bit number | budynków {houses} nie da się [da się] zniszczyć |
| R62 | trzęś ekranem przez {time} | comic | trzęsienie ziemi: ekran drży przez {time} |
| R100 | połóż skrzynię {n} koło {point} | {n} is a set of kinds | połóż skrzynię ({chest kinds}) przy punkcie {point} |
| G39 | {player} ({tribe}) umie wytwarzać {good} | the tribe repeats the player | {player} umie wytwarzać {good}; tribe shown only when it differs from the player's |
| AI | uwolnij wszystkich ludzi tej strony | "strona" is a third word for a seat | ten gracz oddaje wszystkich swoich ludzi |
| joiners | AND, OR, "at least half of", "none of" | not given in Polish | wszystkie z, któryś z, co najmniej połowa z, żaden z |

### Glossary: plain word, veteran word, how the interface serves both

The veteran's words are the original's script names, which RULES.md and `docs/formats/MISSIONS.md`
list. Default pattern: the plain Polish word is the label; the original name is an alias that search
matches, shown in the picker's description line and in the tooltip; an "Oryginalne nazwy" switch in
the Reguły stage prints the alias under every sentence for an author who reads scripts.

| Polish label | English | What veterans call it | How both are served |
| --- | --- | --- | --- |
| Reguła | Rule | mission, one `[MissionData]` section; "trigger" | label Reguła; search matches "mission", "misja", "trigger"; the row can show the section index "#17" in the veteran view |
| Warunek | Condition | `goal` line, by opcode name (`TimeGone`) | sentence as label; opcode name in the picker description and in search |
| Skutek | Action | `result` line (`SetHumanX`) | same as Warunek |
| Na starcie włączona | Starts on | `active 1` | checkbox; tooltip „active 1” |
| Raz / Powtarzaj | Once / Repeat | a mission that calls `ActivateMission` on itself | switch; the veteran view shows the hidden line greyed |
| Wszystkie z / któryś z / połowa z / żaden z | All / any / half / none | `successfullif 0..3` | dropdown; number in the tooltip |
| Zadanie | Task (a rule listed for the player) | `visible 1` plus `description` | switch „Pokaż graczowi jako zadanie”, text inline |
| Lista zadań | Goals list | mission window | label; no alias needed |
| Nazwa reguły | Rule name | `debuginfo` | plain field; imported names kept |
| Grupa | Group | mission object id, a number | name as label; the number in an advanced field and in search ("200"); imported groups start as „Grupa 200” |
| Punkt, Obszar | Point, Area | x y coordinates; point plus range | name as label; coordinates and radius in the tooltip and editable in an advanced row; search matches "112, 40" |
| Gracz 1..n | Player (seat) | player 0 to 19 | **no middle ground, see below** |
| Wszyscy gracze / Dzikie | Every player / Wild | player 20 | named entries, shown only where valid |
| Plemię | Tribe | tribe | same word as the game |
| Zawód | Trade | job | same word as the game |
| Odprawa | Briefing | cutscene (`PlayCutscene`), `.hlt` page | label Odprawa; "cutscene" in search |
| Opłata | Payment | tribute, slots 0 to 39 | **owner must pick**: "danina" is the literal word and misleads; recommend Opłata with "tribute" and "danina" as search aliases |
| Sygnał | Signal | external flag (`SetExternalFlag`, `OnExternal`), 0 to 99 | named signal; number in the tooltip |
| Zachowanie | Behaviour | behaviour flags, a mask such as 272507 | named presets and a checklist; the mask as an editable number in the advanced row |
| Stosunek: wróg, neutralny, sojusznik | Stance | diplomacy state | the game's words „Wrogowie, Neutralni, Sojusznicy” |
| Mapa podrzędna | Sub-map | sub-mission (`StartSubMission`) | label; alias in search |
| Obiekt | Object | landscape | label; "landscape" and the graphic name in search |
| Podłoże | Ground | ground pattern | label; pattern name in the swatch tooltip and in palette search |
| Styk podłoży | Transition | transition piece | label; used only in the manual tool |
| Poziom | Level (elevation) | height | one word everywhere |
| Pole | Cell | **no middle ground, see below** | |
| Czas 10:00 | Time | seconds (`600`) | the field accepts both "10:00" and "600" |
| Plan komputera | Computer plan | `[AIData]` tasks and conditions | advanced tab; original keys in tooltips |
| Miejsce startu | Start | headquarters and `sethuman`, `sethouse` lines of a seat | one object on the map that expands into its parts |
| Błąd, Uwaga | Error, Warning | none | none |
| Gotowe reguły | Recipes | none | none |
| Moje mapy | My maps | none; the game's list calls them „Własne” | use „Własne mapy” if that is the game's tab name |

Terms with no middle ground, where the owner picks a side:

1. **Player numbers.** Scripts count seats from 0; the mockup shows "Gracz 1". V will write rules for
   the wrong seat or misread an imported one. Either the interface counts from 1 and V must translate,
   or it counts from 0 and N meets "Gracz 0". Showing both numbers on every chip is noise.
   Recommended: names and colours on chips, numbering from 1, the script number only in the tooltip.
2. **Distance and position units.** Rule ranges and coordinates are half-cell map points; the status
   bar shows cells. "12 pól" in a sentence and "12" in the script would differ by a factor of two.
   Recommended: the interface speaks only in pola and draws every range on the map; the script value
   sits in the advanced row. V loses copy-paste of numbers from old scripts unless that row accepts them.
3. **Opłata or Danina.** See the table.
4. **Skutek.** The owner chose it. Search must also match "akcja" and "wynik", which veterans and
   players of other editors type.

## 4. Decisions in SPEC.md that will hurt users

| Decision | Risk | Likelihood | Smallest change |
| --- | --- | --- | --- |
| No play-test button | Every check of a rule or a start costs: leave the editor, menu, new game, pick the map, set seats, wait in game for minute 10. Authors stop testing and ship broken rules | high for anyone who uses rules | A „Zagraj” button that opens the saved map through the game's normal start and offers „Wróć do edytora” in the pause menu. No test mode, no extra state: a shortcut and a way back to the same stage |
| One undo history, automatic stage switch | Ctrl+Z either changes something invisible or throws the author into another stage mid-thought | medium, daily for V | Keep one history. Do not switch. Show „Cofnięto: malowanie piasku (Teren)” with a „Pokaż” button, and name the step on the Cofnij button |
| A click on a foreign element switches stage | A stray click on a tree while aiming at a marker swaps the whole panel and tool | medium to high | A one-line card on the map: „Dąb · etap Obiekty · Przejdź”. Double click switches. This is ux-editors rec 5 and SPEC marks its own reading unconfirmed |
| Export blocked by load errors | A draft cannot go to a co-author, to a second machine or into a bug report. The author deletes a player to get the file out | high for S and V | Export always works. The file carries „wersja robocza”; the editor opens it; the game lists it greyed with the reason |
| "No way to win" is an error | Contradicts the validation rule; blocks a sandbox map on purpose | certain to confuse | Make it the top warning, and remove the case by default through „Jak kończy się gra” |
| Rules as a list beside the map | 200 to 526 rules in a 320 px column: three-line rows, no room for folders, filters or "used by" | certain for V | The Reguły and Teksty stages take the full width; the map becomes a pane that opens when a slot needs a place. Decide before those stages are mocked |
| Hand-picked transitions "stay until the author paints next to them" | V ports a hand-tuned map, makes one stroke and loses tuned cells around it with no message | medium, severe for imported maps | Mark hand-picked cells in a view mode (ux-editors rec 8), protect them by default on imported maps („Chroń ręczne pola”), and report „Pędzel zmienił 14 ręcznie ustawionych pól” with undo |
| Advanced mode as one switch at the panel foot | N never finds it (fine); V does not find it either; it conflicts with ux-editors rec 8 | low | A „Popraw pole” entry at the end of the tool list, always visible, in the quiet style |
| No symmetry in v1 | S cannot make a fair 4-player map without redoing each quarter by hand | high for skirmish maps | Not live symmetry: mirror and half-turn on paste, paste mode that repeats, and the start comparison table |
| No templates | N faces a green rectangle | medium | „Otwórz kopię mapy z gry” already covers it. Mark three shipped maps „dobre na początek” on that screen |
| Autosave straight into the game's list | Half-made maps appear in the game at once; one bad session overwrites the only copy | medium | Drafts with errors are greyed in the game. Keep the last 10 autosaved versions per map („Wersje”) |
| Eraser for terrain | Undefined result on imported and resized maps | medium | Drop it from Terrain |
| Rotate a region | Quarter turns may distort shapes on the staggered grid | unknown, check first | Offer mirror and half turn first; quarter turn only if the preview shows a faithful result |
| Stages numbered 1 to 6 | Reads as a wizard; hides which stage owns a problem | medium | State marks on tabs instead of digits |

### What the plan does not mention and users will expect

- **Map kind.** Skirmish (seats filled in the room, victory by elimination, rules optional) versus
  scenario (fixed human seat, computer plan, rules, briefings). It decides defaults in Gracze, Reguły
  and Check. One question in "Nowa mapa", changeable later.
- **Moving the view.** Pan, zoom, right click, trackpads, Space-drag. A status bar line that says
  what each button does with the current tool (ux-editors rec 4, absent from the mockup).
- **What each player sees at the start.** Explored area and fog per seat, and a "view as Gracz 2"
  preview. S needs it to know whether opponents see each other's start.
- **Measuring.** Walking distance between two points and between starts; resource counts per start.
- **Legends.** Only two overlays have one. Markers, areas, starts and groups need an overlay of their
  own that is on by default in Gracze and Reguły.
- **Search across the map.** "Find every iron deposit", "find group Fala", "find point Plaża",
  "what is at 112, 40". V navigates old maps by coordinates.
- **Save failures.** States for "nie zapisano", storage full, storage cleared by the browser, and a
  prompt to keep a file copy of a map that exists only in browser storage.
- **Versions and recovery.** A version list per map, a bin for deleted maps, and a message after a
  crash that says which version was restored.
- **Updating a shared map.** When a friend imports a newer file of the same map: replace or keep both?
  SPEC gives maps identity and version; the import dialog needs the question.
- **Map-wide settings.** Author, weather, music, day and night. No stage holds them.
- **Help.** The "?" button only replays hints. Expected: a shortcut sheet, a link to the Knowledge
  window for game rules, and short "what a start needs" and "how rules run" pages (RULES.md section 3,
  five sentences, is that page).
- **Deleting things in use.** A player with buildings, a point used by six rules. RULES.md covers rules only.

## 5. Priorities

### Fix before any more mockups are built

| # | Problem | Evidence | Change |
| --- | --- | --- | --- |
| 1 | The shell assumes "320 px panel plus map" for every stage. Reguły and Teksty cannot live in it | `1366-32-stage-rules`; RULES.md section 8; ux-editors rec 33 | Define a second layout: full-width workspace with the map as a pane. Mock one rule list of 200 rows before detailing the rule editor |
| 2 | Vocabulary is not frozen: Zasady/Reguły, przejścia with two meanings, four words for elevation, etykieta/grupa, gracz/miejsce/strona, three kinds of znacznik | mockup `data.js`, `index.html`; RULES.md tables | Adopt the glossary in section 3 and decide its four open terms. Every later mockup uses it |
| 3 | The first screen and the kind of map are undesigned | `1366-01-first-load` opens inside a map; SPEC "Editing behaviour" | Mock the first screen (Nowa mapa, Otwórz kopię mapy z gry, three starter maps) and add the map kind question |
| 4 | "Jak kończy się gra" has no home and SPEC contradicts itself about its error | SPEC "Rules" vs "Validation"; RULES.md question 10; mockup Rules hint | First block of Reguły, default „Zniszczenie wrogów”, kept true by the editor. "No way to win" is a warning |
| 5 | "Once / every time" promises events; the engine has levels checked every 3 s | RULES.md section 3, points 1 to 5 | „Raz / Powtarzaj”, cadence printed in the sentence, Check warning for a repeating rule with no time condition |
| 6 | The region tool's model is wrong in four ways: selection shape, destructive move, no content preview, no mirror | `1366-16`, `1366-18`, `1366-19`; `map-view.js` `cut()` | Screen-rectangle selection, ghost with content, move commits on drop, sticky paste, mirror; verify quarter-turn geometry |
| 7 | No model for moving the view or for the mouse buttons | no pan or wheel in the mockup; README "no panning" | Decide pan, zoom, right click and Esc; put the mouse line in the status bar |
| 8 | Check does not lead to the fix, and stages do not show their problems | `1366-27-check-problem-clicked` | Each row: a button that opens the owning stage with the thing selected or the missing control focused; no marker for problems without a place; a count on each stage tab |

### Fix in the next mockup round

| # | Problem | Evidence | Change |
| --- | --- | --- | --- |
| 1 | Selected tab label disappears on hover (1.2:1) | `1366-31`, `1366-32`; `.ed-stages .on-tab:hover` | Exclude the selected tab from the hover colour |
| 2 | Focus ring is 1 px and invisible on gold; dialogs do not take or trap focus; palette is 16 tab stops; tabs ignore arrow keys | `1366-45-focus-tab9`; tab-order log | 2 px ring with a dark outer line; focus management in dialogs; roving focus in palette and tabs |
| 3 | Small targets: switch 26 x 14, zoom 24 x 24, slider 16 | computed sizes | 32 px minimum hit area |
| 4 | The palette shows 12 of 16 placeholder grounds at 768 px and will hold several times more | `1366-01` | Recent grounds row (last 6) above a grouped, collapsible list; let the palette take the free panel height |
| 5 | Overlays stack into noise and signal by colour only | `1366-22-all-overlays` | Exclusive tints, hatch patterns beside colours, legend docked to the view bar, numbers only when zoomed in |
| 6 | Undo gives no feedback and acts across stages silently | `1366-34-undo-in-texts-stage` | Named steps, toast with „Pokaż”, Ctrl+Shift+Z |
| 7 | Minimap covers the map and collides with legend and toasts; the owner wants it larger | `1366-22`; SPEC "Screen layout" | Resizable and collapsible minimap with a remembered size; one stacking area for toasts above the status bar |
| 8 | "Gumka" has no defined result; "Pobierz z mapy" only shows a toast | `1366-10`, `1366-12` | Remove the terrain eraser; make the button arm a one-click pick |
| 9 | Resize: unlabeled 3 x 3 anchor, no picture of the result, no list of what a crop destroys | `1366-37-resize-crop` | Map picture with the new border drawn on it; list of lost starts, points and objects |
| 10 | Library: no play, rename, sort or search; delete is final; export wording varies; states mislead | `1366-38-library` | Add Zagraj, a bin, sorting; states from section 3; one export label |
| 11 | Save indicator has two states and no failure | `.ed-save` | Add „Nie zapisano” with the reason and a retry; add „Wersje” |
| 12 | A new map opens red, keeps the old tool state, and shows "Mapa główna" and "Pierwszy krok" everywhere | `1366-43-new-map-created` | Unfinished steps are grey checklist items until the author asks for a check; reset tools per map; hide the sub-map control until used; title „Wskazówka” |

### Watch during implementation

- Brush latency on a 650 x 650 map and autosave of the whole pack after every stroke. "Zapisywanie..."
  on each stroke will read as lag; batch saves and keep painting responsive.
- Polish number and case agreement in sentences. Nominative-slot templates reduce the problem; they
  do not remove it for „{n} × {job}”.
- Ctrl+Z inside a text field must undo typing, not the map. The mockup skips shortcuts while typing,
  which leaves text edits outside the one history SPEC promises.
- Test every screen with the 526-rule imported map (raw lines, shared group numbers, hand-picked
  cells) and in a longer language (tool tiles are 66 px wide), not with the four-row sample.
- Check rows must not jump while the author edits, or F8 stepping (ux-editors rec 37) breaks.
- An empty slot must show in a collapsed rule row; players need a number or shape beside colour.

## 6. Questions only the owner can answer

1. **Map kind at creation.** (a) No such notion, every map shows everything; (b) a "Potyczka /
   Scenariusz" choice that sets defaults and can be changed; (c) two separate editors' worth of
   stages. Recommended: (b).
2. **Playing from the editor.** (a) None, as in SPEC; (b) a „Zagraj” shortcut into the normal game
   start with a way back; (c) a real test mode with time controls. Recommended: (b).
3. **Export of a map with errors.** (a) Blocked; (b) allowed as a draft that only the editor opens;
   (c) allowed, and the game tries to load it. Recommended: (b).
4. **Player numbering.** (a) From 1 with the script number in a tooltip; (b) from 0 as in scripts;
   (c) both on every chip. Recommended: (a).
5. **Units in rules.** (a) Pola everywhere, script points in an advanced row; (b) script points
   everywhere; (c) a per-author setting. Recommended: (a).
6. **Tribute word.** (a) Opłata; (b) Danina; (c) Zapłata. Recommended: (a), with the others as search
   aliases.
7. **Repeating rules without a time condition.** (a) Allowed with a warning; (b) the editor adds a
   minimum pause the author sets; (c) forbidden. Recommended: (a) for imported rules, (b) as the
   default for new ones, if the script model can express the pause as an ordinary time condition.
8. **Stage tabs.** (a) Keep digits and the order; (b) keep the order, replace digits with state
   marks; (c) also move Gracze before Obiekty. Recommended: (b), and test (c) with one skirmish author.
