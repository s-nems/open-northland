# Map editor: second independent UX review (mockup version 2)

Reviewed: [SPEC.md](../SPEC.md), [GLOSSARY.md](../GLOSSARY.md), [RULES.md](../RULES.md), the first
review [ux-review.md](ux-review.md) and mockup version 2, driven in headless Chromium at 1366x768 and
1920x1080. Screenshots are scratch files named `<width>-<nn>-<step>.png`; several scripts restarted
the counter, so a name is cited together with its step. Two personas: **N**, a first-time author, and
**V**, a veteran with the 198-rule demo scenario "Fiord Północny". The owner's decisions in SPEC are
taken as settled. Where one of them produced a concrete failure in the walk, the item says so and
proposes a repair that keeps the decision.

Not judged, because the mockup marks it as placeholder: the map picture, object hit areas, ground
names, the three stub stages, add-on forms. The successful "Zagraj" path cannot be reached from any
demo map (every one has a blocking or a to-do row), so it was read from the dialog source.

## 1. Task walkthroughs

### First launch to first painted ground

- First screen (`1366-01-first-screen`): two cards, three starter maps marked „dobra na początek”.
  Clear. N picks "Zacznij od pustej mapy", gets the dialog with kind, size, ground and name
  (`1366-01-new-map-dialog`), confirms with Enter. Two clicks and one stroke to painted ground.
- The new map opens grey: six empty rings on the tabs and „mapa w budowie: 2 kroki do gry” in the
  status bar (`1366-03-_pusta`). Nothing looks broken. After the first stroke Teren shows a tick.
- Hesitation: the hint card „Wybierz podłoże z palety po lewej...” stays over the map until
  dismissed and does not follow the tool. It still says "wybierz podłoże" while "Zaznacz" or
  "Podnieś" is active (`1366-10-paste-mirrored`).
- Hesitation: the status bar shows „Rozmiar: 200 x 200 pól” next to „Pozycja: 224, 264”
  (`1366-10-paste-mirrored`). The position is in hexes, two per cell, and exceeds the size printed
  beside it. The unit is only in the tooltip.
- At 1366 px the mouse line is cut: „Spacja + przeciągnij” loses its text and „Kółko pow” ends
  mid-word (`1366-03-_pusta`, `1366-08-_fiord_rules`).
- The palette shows 9 of 16 placeholder grounds at 768 px high. Search, groups and the "Ostatnie" row
  help; brush size, shape and the protect switch take three rows that could be one.

### A lake with a hill

- "Woda" explains the shore and the height: „Brzeg powstaje sam z podłoża obok wody... Woda leży
  zawsze na wysokości 0, więc malowanie wody obniża teren.” Good.
- "Podnieś" inside the lake turns water into land (`1366-05-hill-in-lake`). The result is what N
  wants, an island. The tool does not say it; only "Woda" mentions heights. One line is missing.
- "Wysokości" layer legend: „jaśniej: wyżej. Liczby od powiększenia 150%”. Works.
- "Ustaw wysokość" with "Pobierz z mapy" now arms a pick and the status bar says „pobiera wysokość z
  pola”. Fixed since version 1.

### Copy, mirror and paste a region

- The drag gives a screen rectangle („Zaznaczysz dokładnie to, co obejmiesz na ekranie”), copy gives
  a toast and a line „Skopiowano 29 x 24 pól. Ułożenie: bez zmian.” The ghost carries the content and
  a label (`1366-10-paste-mirrored`). Paste repeats until Esc. Move keeps the source until the drop.
  Mirrors and the half turn are marked „Dokładne”; the quarter turn says the shape is stretched.
  Selection survives a tool switch.
- Hesitation: the four layout buttons are disabled until something is copied, with no reason shown.
  The note „Skopiuj fragment, a zobaczysz go tu przed wklejeniem” promises a preview in the panel that
  never appears there; the preview is on the map.
- The ghost label says „Klik upuszcza”. Nobody says that; see wording.

### Create a skirmish and understand how it ends

- The dialog card explains it: „Wygrywa ten, kto pokona wszystkich rywali. Reguły są dodatkiem.”
- Reguły on the fresh skirmish (`1366-09-rules-fresh-skirmish`): „Jak kończy się gra: Ostatni na
  mapie. Wygrywa ostatni gracz albo ostatnia drużyna na mapie. Gra pilnuje tego sama, więc edytor
  niczego nie zapisuje.” N understands the ending without opening a rule. This works.
- Dead end: choosing „Limit czasu” on the skirmish writes „Po 60:00 gry gracz 0 wygrywa”
  (`1366-09-skirmish-ending-time`). The map has no players yet, and on a skirmish nobody knows who
  player 0 will be. The option makes no sense as worded.
- Trap: changing the select back removes the folder the previous choice wrote (rule count went from
  2 to 1) with no question. These are "ordinary rules" the author is told to edit freely.
- The fresh scenario says „Edytor zapisał to jako zwykłą regułę w folderze „Zniszczenie wrogów”” while
  the list below says „Reguły 0” and „Ta mapa nie ma jeszcze reguł” (`1366-10-rules-fresh-scenario`).
  RULES.md also says a new scenario starts with „Własne reguły”. Two contradictions on one screen.

### An attack wave every 10 minutes: recipe

- "Fale ataków" opens with the question the first review asked for: „Jak ma atakować wróg?” with the
  bot, the recipe and the siege add-on (`1366-01-recipe-waves`). Six fields, a live preview sentence,
  one button. On the demo map this takes N under a minute and the result reads well: „Co 10:00: gracz
  2 (czerwony) dostaje: 8 × Miecznik w punkcie „Plaża”, grupa: „Fala” i wyślij grupę „Fala” do punktu
  „Kwatera Eryka”. Powtarzaj.”
- Dead end on a new map (`1366-07-recipe-empty-map`): „Kto atakuje” is an empty select, both place
  selects hold only „wybierz punkt”, and a note sends N to another tab. "Utwórz reguły" still works
  and writes a rule for a non-existent „gracz 0” with two holes (`1366-08-recipe-empty-create`).
  The slot editor can create a point from the map; the recipe cannot.
- After creation the opened rule shows the time twice: line 1 „co 10:00” in Warunki and „nie częściej
  niż co 10:00” under "Ile razy" (`1366-03-recipe-created`). N cannot tell which one to change.

### The same wave by hand

- "Dodaj regułę" gives „#199 Nowa reguła” with the sentence „Od razu po włączeniu: nic. Raz.”
  (`1366-01-new-rule-empty`). It lands at the end of the list, in the last folder, far from the
  folder the author was reading.
- Condition picker (`1366-02-picker-conditions`): "Najczęstsze" first, ten categories, search, a
  detail column with the script name. Typing „minęło” and Enter adds „po 10:00 gry”. Good.
- Search misses: „wojownik” finds nothing in either picker although the glossary promises it;
  „co 10 minut” finds nothing; „cel”, „goal” and „akcja” return every entry (62 and 102) because they
  match the kind, not an entry. „spawn”, „stwórz”, „teleport”, „SetHumanX”, „danina” work.
- The picker rows read „gracz gracz dostaje: zawód w punkcie punkt plemię: plemię grupa: grupa
  zachowanie: zachowanie” (`1366-04-picker-actions`). Every slot name repeats the word before it.
  Two rows differ only by „ile ×”. N cannot read these aloud.
- Adding the action gives three dashed gold slots and three dashed "+" chips
  (`1366-06-action-added-empty-slots`). The gold slots read as required. The warning box repeats one
  identical line three times: „Puste pole w zdaniu „gracz ... dostaje: ... w punkcie ...””.
- Player, profession and tribe open small lists. Point opens the list of named points with „Wskaż na
  mapie nowy punkt” last (`1366-08-slot-point`). Good order for V, hidden for N on a map with 8 points.
- Pick on the map (`1366-10-pick-armed`): the only signs are a toast over the editor column and the
  word „wskazuje punkt” in the status bar. The map pane stays 410 px wide at 20 percent zoom and shows
  nothing. After the click a dialog asks the name („Pozycja 120, 209”), Enter confirms, the slot is
  filled and „Używa: punkt „Plaża północna”” appears. The flow is right; the armed state is too quiet.
- Group: „+ grupa” lists named groups with „na mapie: 0”, „wszyscy ludzie gracza N” and „Nowa
  grupa”. N does not know why a wave needs a group until the second action, „wyślij grupę”, asks for
  one. The recipe hides this; the hand path does not explain it.

### Make a rule repeat

- "Ile razy: Raz / Powtarzaj" is below the fold at 768 px; N scrolls for it. The switch itself is
  clear. On a rule that had „po 10:00 gry” the sentence becomes „Co 10:00: ...” and the field „nie
  częściej niż co 1:00” appears (`1366-01-repeat-on`). Two different times now govern one rule.
- The note under the switch is accurate and too long for the moment: „Gra sprawdza warunki co 3 s. Po
  wykonaniu reguła włącza się sama i czeka co najmniej tyle, zanim zadziała znowu.”

### Find all rules that use one point

- "Punkty i obszary" lists every place with coordinates and „14 reguł” or „nieużywane”
  (`1366-02-place-detail`). Selecting one shows it on the map and lists „Używają go reguły” as links
  (`1366-03-place-used-by`). V gets the answer in two clicks.
- The answer is fourteen links, eight of them named „Zasadzka”. The links open rules one at a time
  and switch the tab; there is no "show these in the list". The filter „Używa:” exists behind
  "Filtry" but is one select mixing 4 players, 15 places and 14 groups (`1366-05-filters-open`).
- Search does not accept „#41”, the form every row and every Check line uses.

### Disable a rule

- "Pomiń w grze" is the last control of the rule, below Powiązania. The row gets a tag „pominięta”.
  It works and nobody will find it without scrolling. There is no multi-select, so V cannot switch
  off a folder for a test. "Włączona na starcie" at the top will be tried first and does something
  else; its off state says so well: „Czeka, aż włączy ją inna reguła. Teraz nie robi tego żadna.”

### Find and fix the blocking problem

- Three signs agree: a round seal with 1 on Gracze and Sprawdzenie, „1 problem blokuje grę, 12 uwag”
  in the status bar, and the top section „Blokuje grę” with the button „Ustaw start gracza 3”
  (`1366-09-check-intended`). The button opens Gracze. The stage is a stub, so the last step is unseen.
- Each visit leaves a toast with „Wróć do listy”. They stack and stay. After two steps they cover the
  rule's actions and the "Ile razy" block, which is where the warning tells the author to act
  (`1366-08-check-open-rule`).
- The rule warning „Ustaw „nie częściej niż co”” is plain text; the field is one screen lower.
- Four rows are the same finding on rules named „Dźwięk w tle”. Each needs its own „Tak ma być”.

### Export a draft, press Zagraj, return

- Check's foot says what will happen and the button says „Zapisz do pliku (wersja robocza)”. Clear.
- "Zagraj" on the demo map and on a fresh map opens „Na tej mapie nie da się jeszcze zagrać” with
  „Pokaż, co poprawić” (`1366-11-zagraj-fiord`, `1366-07-zagraj-blank`). On the fresh map the reason
  text is fixed („brakuje jej graczy i miejsc startu”) and the to-do count that blocks it includes
  „Dodaj krótki opis mapy”. A missing description must not stop a test game.
- The success dialog (source): „Edytor zapisze mapę i otworzy zwykły start gry... Powrót: w grze
  naciśnij Esc i wybierz Wróć do edytora w menu gry. Edytor otworzy się na tym samym etapie.” That is
  enough. It does not say which seat the author will play on a scenario.

## 2. The Rules stage

**Can a new author read a rule aloud and predict the game?** Mostly yes for the opened rule. „Po
10:00 gry: ustaw stosunek gracza 0 (Osada Eryka) wobec gracza 2 (czerwony): przyjazny, w obie strony”
is a sentence. Four things break the prediction:

1. „Od razu po włączeniu:” on a rule that is on from the start. N does not know what "włączenie" is.
   The time condition already has the right pattern („po 10:00 gry”); the empty case needs „Na
   początku gry:”.
2. Actions are joined with „i”, and one action contains its own „i” and a stray comma: „pokaż odprawę
   „Wstęp”, i niech księga misji otwiera się na niej i przesuń kamerę...”. Order matters, so the joiner
   should be „, potem”.
3. Nested brackets: „(na ziemi i w zapasach budynków gracza 0 (Osada Eryka))”.
4. The doubled time of a repeating rule (see must-change 1).

**Is the list usable at 198 rules at 1366x768?** No. The list viewport is 379 x 368 px and a row is
50 px: 7.4 rows of 198. The ending block, tabs, search, three buttons and the count line take 300 px
above it; open filters take 66 more (`1366-05-filters-open`). A row shows the name and about 55
characters of the sentence, which is the condition and the repeated „gracz 0 (Osada Eryka)”; the
action is cut. Folders, counts, warning squares, „cel” and „wył.” tags, "Zwiń" and search are right.
At 1920 the list shows 10.8 rows, still one line each in a 530 px column.

**Is the picker findable for both audiences?** The entry is: "Dodaj warunek" and "Dodaj skutek" sit
where the line will appear. V finds entries by script name and sees it in the detail column. N is
served by "Najczęstsze" and fails on the row text (doubled slot words) and on plain-word search
(„wojownik”, „co 10 minut”, „atak” gives one hit).

**Is „Raz / Powtarzaj” with „nie częściej niż co” understood?** The pair is. The pause is not, for
two reasons: it sits under "Ile razy" although it is a time, and a rule that already has a time
condition gets a second, different time. The Check line „Powtarza się co 3 s, dopóki warunki są
spełnione” is exact and useful.

**Points, areas and groups.** Points and areas are understandable: created from the slot, named,
drawn, listed with users, coordinates editable „w hexach”. Groups are half explained. The tab says
what a group is; the rule does not say why „dostaje” wants one, „na mapie: 0” reads as an error for
a group that rules fill, and picking members in a 410 px pane at 20 percent is not possible.

**Full-width layout with the map pane.** The split is right and "M" works. At 1366 the three columns
are 379, 564 and 410 px. The pane is open by default even when the map is empty or no rule is
selected, where it shows nothing (`1366-10-rules-fresh-scenario`). With the pane hidden the columns
are 545 and 818 px and the editor breathes (`1366-06-map-hidden`). A click in the pane on a tree,
three pixels wide at that zoom, threw the walk into Obiekty and closed the open rule
(`1366-05-map-click-marker`); the toast offers no way back.

## 3. The first review's items

### "Fix before any more mockups"

| # | Item | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Second layout; a 200-row list | Fixed as a layout. The list itself fails at 768 px | section 2 |
| 2 | Vocabulary frozen | Fixed. Residue: „przepis” in the recipe text, "Grupa" as the picker's category label, „pola” beside „hexy”, RULES.md still writes „pojazd” | `1366-01-recipe-waves` |
| 3 | First screen, map kind | Fixed | `1366-01-first-screen`, `1366-01-new-map-dialog` |
| 4 | „Jak kończy się gra” has a home | Fixed in place and wording. Partly: false statement on a fresh scenario, „gracz 0” before players exist, silent folder removal | `1366-10-rules-fresh-scenario` |
| 5 | „Raz / Powtarzaj”, cadence, Check warning | Fixed. New defect: two times in one rule | `1366-01-repeat-on` |
| 6 | Region tool model | Fixed in the mockup: screen rectangle, ghost with content, move on drop, sticky paste, mirrors, quarter-turn warning. Still to prove on the game's projection | `1366-10-paste-mirrored` |
| 7 | Moving the view, mouse buttons | Fixed: Space-drag, middle-drag, wheel, arrows, right or Esc cancels, help sheet, status line. Partly: the line is cut at 1366 | `1366-06-help` |
| 8 | Check leads to the fix; stages show problems | Fixed: a button per row, counts on tabs, no marker for placeless rows, F8. Partly: the trail of toasts, plain-text warning in the rule | `1366-08-check-open-rule` |

### "Next mockup round"

| # | Item | Status |
| --- | --- | --- |
| 1 | Selected tab vanishes on hover | Fixed (`1366-07-selected-tab-hover`) |
| 2 | Focus ring, dialog focus, roving focus | Fixed: 2 px light ring with a dark outer line; the dialog focuses its field and Enter confirms; arrows move in tabs and palette. Tool tiles are eight tab stops |
| 3 | Small targets | Fixed: switch 36 x 34, zoom 32 x 32, status buttons 40 x 32 |
| 4 | Palette | Partly: recent row, groups, search. 9 of 16 visible at 768 px |
| 5 | Overlays | Fixed: tints exclude each other, marks instead of colour („kreska”, „krzyżyk”, dashed start outline), legend under the view bar, numbers from 150 percent |
| 6 | Undo feedback | Fixed: „Cofnij: malowanie wody” on the button, toast „Cofnięto: wklejenie fragmentu (etap Teren)”, Ctrl+Shift+Z. The jump is SPEC's decision; the toast has no way back |
| 7 | Minimap, toast area | Partly: enlarge and hide buttons exist. Toasts sit bottom centre over the workspace and over each other |
| 8 | Eraser, „Pobierz z mapy” | Fixed |
| 9 | Resize | Fixed: side picker, picture, and „Po ucięciu zniknie: start gracza 2, punkt „Obóz najeźdźców”, którego używa 26 reguł, około 140 obiektów” |
| 10 | Library | Fixed: Zagraj, Powiel, Kosz, sorting, states, one export label. No search or rename on the card |
| 11 | Save states | Fixed in text: versions popover, „Zapisz kopię do pliku”, described „Nie zapisano”. The failure state itself is not drawn |
| 12 | New map opens red | Fixed: grey rings, „mapa w budowie”, sub-map control hidden, title „Wskazówka” |

## 4. Polish wording

Strings that are wrong, stiff or inconsistent with GLOSSARY.md. Everything not listed read naturally.

| Where | Now | Replace with |
| --- | --- | --- |
| New map, Potyczka | Gracze siadają w pokoju lub w lobby. ... Reguły są dodatkiem. | O tym, kto gra którym graczem, decyduje się przed startem gry. ... Reguł nie potrzebujesz. |
| New map, Scenariusz | ustalony gracz-człowiek | z góry wiadomo, którym graczem gra człowiek |
| Region | Zaznaczono 29 x 24 pól; Skopiowano 29 x 24 pól | Zaznaczono fragment 29 x 24 pola; Skopiowano fragment 29 x 24 pola |
| Paste ghost | Wklejanie: bez zmian. Klik upuszcza | Wklejasz bez zmian. Kliknij, żeby wkleić |
| Region note | Skopiuj fragment, a zobaczysz go tu przed wklejeniem. | Skopiuj fragment, a potem ułóż go tymi przyciskami. Podgląd idzie za kursorem. |
| Heights legend | jaśniej: wyżej. Liczby od powiększenia 150% | Im jaśniej, tym wyżej. Liczby widać od powiększenia 150%. |
| Status bar | Pozycja: 224, 264 | Pozycja: 224, 264 (hexy) |
| Library subtitle | Te same mapy widzi gra na liście map. | Te mapy są też na liście map w grze. |
| Check, to-do head | Nowa mapa: to zwykłe kolejne kroki, nie błędy. | To nie błędy, tylko kolejne kroki nowej mapy. |
| Check buttons | Przejdź do Graczy; Przejdź do Tekstów | Otwórz etap Gracze; Otwórz etap Teksty i pliki |
| Check, blocking head | Gra nie wczyta mapy, dopóki to zostaje. Zapis do pliku da wersję roboczą. | Gra nie wczyta mapy, dopóki tego nie poprawisz. Plik zapisze się jako wersja robocza. |
| Check rows | etap Gracze · bez miejsca na mapie | etap Gracze |
| Check row | Gracz 3 Kupcy z południa nie ma miejsca startu. | Gracz 3 (Kupcy z południa) nie ma miejsca startu. |
| Check row | Liczba 0 w zdaniu „...”: gra potraktuje ją po swojemu. | Liczba 0 w zdaniu „...”: say the actual effect, for example „nikt się nie pojawi” |
| Check | Cofnij „zamierzone” | Cofnij oznaczenie |
| Zagraj refusal | Gra nie wczyta mapy, dopóki zostaje to, co blokuje grę. | Gra nie wczyta tej mapy: 1 problem na liście „Blokuje grę”. |
| Jump toast | Drzewo: to należy do etapu Obiekty, więc edytor go otworzył. | To drzewo należy do etapu Obiekty. [Wróć do Reguł] |
| How rules run | Reguła działa, gdy spełnione są jej Warunki. ... Reguła działa raz. | Reguła zadziała, gdy spełnione są jej warunki. ... Reguła zadziała raz. |
| Rule sentence | Od razu po włączeniu: (rule on from the start) | Na początku gry: |
| Rule sentence | Od razu po włączeniu: nic. Raz. | Ta reguła jeszcze nic nie robi. |
| Action joiner | ... przyjazny, w obie strony i zablokuj zmianę ... | ... przyjazny, w obie strony, potem zablokuj zmianę ... |
| R9 | pokaż odprawę „Wstęp”, i niech księga misji otwiera się na niej | pokaż odprawę „Wstęp” (księga misji będzie się na niej otwierać) |
| Goods condition | (na ziemi i w zapasach budynków gracza 0 (Osada Eryka)) | , licząc towary na ziemi i w budynkach gracza 0 |
| Area condition | gracz 0 ma kogoś w obszarze „Zatoka” (człowieka lub wehikuł) | człowiek lub wehikuł gracza 0 jest w obszarze „Zatoka” |
| Random time | minął losowy czas (od połowy 6:00 do 6:00), odkąd tę regułę włączono | minęło od 3:00 do 6:00 (losowo), odkąd tę regułę włączono |
| Info line | gracz 0 widzi w wierszu informacji 1: „...” | gracz 0 widzi napis na ekranie (wiersz 1): „...” |
| Discovery | odkryj dla gracza 0: Farma (beside „odkryj graczowi 0 obszar”) | gracz 0 dostaje odkrycie: Farma; and for ground: odsłoń graczowi 0 obszar „Dolina” |
| Rule foot | Reguła zostaje w edytorze, ale gra jej nie dostaje. Do prób. | Reguła zostaje w edytorze, ale w grze jej nie ma. Przydaje się przy próbach. |
| Powiązania | #4 „Odkryj: Kopalnia żelaza” czeka, aż zadziała. | Na tę regułę czeka #4 „Odkryj: Kopalnia żelaza”. |
| Powiązania | Żadna inna reguła nie wymienia tej reguły. | Żadna inna reguła nie odwołuje się do tej. |
| Delete dialog | 1 linia innej reguły ją wymienia. | Odwołuje się do niej 1 linia innej reguły. |
| Picker foot | Format ma 63 takich linii; 1 z nich gra nie wykonuje, więc tu jej nie ma. | Jednego warunku z oryginalnego edytora gra nie obsługuje, więc tu go nie ma. |
| Picker detail | Grupa: Czas i przebieg reguł | Kategoria: Czas i przebieg reguł ("Grupa" is a glossary term for people) |
| Recipe | To robi ten przepis: poniżej. | To robią te gotowe reguły. Ustaw je poniżej. |
| Recipe fields | Kogo dostaje; Gdzie się pojawiają (punkt); Dokąd idą (punkt) | Jakie wojsko; Gdzie się pojawia; Dokąd idzie |
| Recipe toast | Folder „Fale ataków”: powstała 1 zwykła reguła. Zmieniasz je jak każde inne. | W folderze „Fale ataków” powstała 1 reguła. Zmienisz ją jak każdą inną. |
| Ending, own rules | Nikt nie może wygrać. Gra wczyta mapę, ale to trafi do Sprawdzenia. | Żadna reguła nie daje wygranej. Gra wczyta mapę, a Sprawdzenie pokaże to jako uwagę. |
| Places list | nieużywane (for a point, an area, a group) | bez reguł |
| Groups list | nikogo na mapie, tworzą ją reguły | pusta na starcie, zapełniają ją reguły |
| Group detail | Nikogo z mapy; reguła ze słowem „grupa” | Usuń wszystkich z grupy; reguła z polem „grupa” |
| Row tag | wył. | wył. na starcie (tooltip already says it; the tag is read as „pominięta”) |
| Players stub | 2 null | 2 czerwony (the lobby colour name, as the chips do) |
| Texts stub | zajęte 3,1 z 32 MiB | SPEC's cap is 24 MiB of files in one map; use one number |

Consistency notes: the chip writes „0 Osada Eryka”, the sentence „gracza 0 (Osada Eryka)”, Check
„Gracz 3 Kupcy z południa”. Use the bracket form in running text everywhere. "Zniszczenie wrogów" on
a scenario and "Ostatni na mapie" on a skirmish are two names for what N sees as one choice; the
glossary's question 5 should be closed before the Players stage repeats the line.

## 5. Briefs for the three stub stages

### Gracze

**Tasks.** Add and remove players. Give each a name, tribe, colour and who controls it. Place each
start and edit what it holds: people by profession, buildings, stock. Copy a start to the others and
compare starts. Set teams and attitudes. Mark a player as computer-run; for the veteran, edit the
computer plan. Set room defaults. See „Jak kończy się gra” as one line with a link to Reguły.

**Layout.** Side layout, map dominant, panel at the Check width. The panel is a list of player rows
on top and the selected player's detail under it, with three more tabs at the Rules tab size:
"Gracze i starty", "Drużyny i stosunki", "Ustawienia pokoju". "Plan komputera (dla wprawnych)" and
"Porównanie startów" open the wide layout with the map as a pane, because both are tables.

**Controls.** Player row: number chip from 0 with colour, name field, tribe select, control select,
start state („start ustawiony” or a button „Postaw start”). On a Potyczka the control default is
„Wybiera pokój” and tribe default is „Do wyboru w pokoju”; on a Scenariusz exactly one „Człowiek” is
preset. Start: a place tool with a ghost that shows the footprint and the buildable ring before the
click; three kits (skromny, zwykły, bogaty) and then steppers per profession, a building list, a
stock list with the game's names and icons. „Skopiuj start innym graczom” copies the kit, not the
position. Teams: a team chip on each row („Drużyna 1”); the attitude matrix only on a Scenariusz,
three buttons per pair, „w obie strony” on by default as in the rule sentence. Computer: the select
is enough; the plan opens the same sentence rows and the same picker as rules. Room settings: each
default has a lock „gracze mogą zmienić”.

**Empty state.** One question: „Ilu graczy?” with 2, 3, 4, 6, 8. One click creates them with lobby
colours, arms „Postaw start gracza 0”, and moves to the next player after each click. The status bar
says „Lewy: stawia start gracza 1”.

**Traps.** Numbers come from scripts: deleting player 1 must not renumber player 2, so show the gap
and say „numery się nie zmieniają”; deleting a player that rules use needs the same dialog as
deleting a rule. A start on ground that cannot hold the kit: red ghost and the reason in the status
bar, not a Check row later. „Człowiek” on a skirmish has no meaning. Do not print "gracz 0" anywhere
before players exist. Stage order: starts are needed before resources, so let Obiekty show starts
and offer „Postaw start” there too.

**Consistent with Terrain and Rules.** The player chip is the Rules chip. Positions in hexes with the
unit shown. The same tool tile, Esc and right-click cancel, status-bar mouse line, named undo steps.
„Okolice startów” turns on by itself in this stage. Check rows land on the player row with the
control focused. The plan tab reuses the rule editor component, not a look-alike.

### Obiekty

**Tasks.** Scatter natural groups (forest, mushroom meadow, ore vein). Place one object. Place
deposits with an amount, animals, fish shoals. Place things that have an owner (buildings, people,
vehicles, chests, signposts outside a start) and choose the owner. Select, move, copy, delete, and
edit properties. Erase by kind. Find objects on the map.

**Layout.** Side layout with the Terrain panel width and the same tile grid on top: "Rozsiej",
"Postaw", "Zaznacz", "Gumka". Under it category chips (Drzewa, Skały, Złoża, Zwierzęta, Ławice ryb,
Budynki i ludzie), then a thumbnail catalogue with search and an "Ostatnie" row, built like the
ground palette. The selected tool's options sit under the catalogue. With "Zaznacz" and a selection
the catalogue gives way to a properties block.

**Controls.** Scatter: brush size, density with a word beside the number („rzadko, średnio, gęsto”),
the mix (which trees), a switch „tylko tam, gdzie to rośnie”. One stroke is one undo step. Single
placement: ghost under the cursor, click places, stays armed. Owner: a row of player chips plus
„niczyje”, shown only for kinds that have an owner, and repeated as a colour ring on the ghost.
Deposits: amount field, and a view layer with amounts. Fish: only on water. Animals: count and kind.
Selection: click, Shift-click, rectangle; properties show kind, owner, amount, position in hexes,
the groups it belongs to and „Używają go reguły” as links. "Gumka" has a kind filter. „Znajdź na
mapie” reuses Check's "Poprzedni / Następny" stepping.

**Empty state.** The hint „Wybierz „Las” i pociągnij po mapie” with "Rozsiej" and "Las" preselected,
and a count line „Na mapie: 0 drzew, 0 złóż, 0 zwierząt” that later becomes the stage's summary.

**Traps.** An invalid spot must refuse at the cursor with a reason („ryby tylko na wodzie”), never
place silently and report in Check. The sticky owner is forgotten: show it on the ghost. Erasing or
moving something a rule's group holds needs a warning with the group name. Number keys are taken by
nothing yet; do not give them to owners if the view layers ever get keys. Thousands of trees: the
selection rectangle needs a kind filter or it always grabs the forest. Density without a preview
teaches by undo; draw the outline and an estimated count.

**Consistent with Terrain and Rules.** Same tiles and keys, `[` `]` for brush size, Alt+click picks
the kind under the cursor, right-click and Esc cancel, the mouse line, the recent row, search that
matches original graphic names. Region copy in Terrain says „Razem z obiektami”; the objects it
carries must be these objects. Deposit counts feed the start comparison in Gracze. Groups are the
Rules groups: one list, one name.

### Teksty i pliki

**Tasks.** Name and describe the map. Write every text rules show. Add a language and fill what is
missing. Build briefing pages. Upload the map picture, briefing pictures and voice recordings and
stay inside the size budget. Remove what nothing uses.

**Layout.** Wide layout, map pane closed by default. A language bar on top: the required language,
each other language with its missing count, „Dodaj język”, and „Pokaż obok:” to pick the second
column. Under it tabs at the Rules tab size: "Mapa", "Teksty reguł", "Odprawy", "Pliki". List left,
detail right, as in Reguły.

**Controls.** Mapa: name (the same field as the top bar), description, map picture, author; weather
and music belong here too unless the owner gives them another home. Teksty reguł: a table with
"Gdzie" as a link that opens the rule at that slot, the required language, the second language;
inline editing, Tab moves down a column; filters „Tylko brakujące” and „Nieużywane”; search. The
missing-translation list is this table with the filter on, reached from the language chip and from
the Check row. Odprawy: page list left; one page editor with the single layout (title, text, picture
slot, voice slot) and a preview drawn as the mission book; text and voice per language; „Używają jej
reguły” with links. Pliki: a drop area and a list with kind, size, where used, preview or play,
replace, remove; one budget bar („zajęte 3,1 z 24 MiB”) with the per-file caps stated at the drop
area; after conversion say „Nagranie zmniejszono z 4,2 do 0,6 MiB”.

**Empty state.** Potyczka: name, description and picture only, with the line „Potyczka nie potrzebuje
więcej”; the other tabs show a one-line explanation. Scenariusz: the table already lists the texts
rules created, and Odprawy offers „Nowa strona” and the recipe „Odprawa na start”.

**Traps.** The fallback rule must stay visible („Gdy brakuje tłumaczenia, gracz zobaczy tekst po
polsku”). In Reguły an inline text field must show which language it writes; state it once and
reuse it here. Removing a language deletes texts: confirm with the count. Pages of converted maps
keep their own layout: show them read-only with the reason. A file nobody uses still counts in the
budget: flag it. Ctrl+Z in a text field undoes typing first. Coming from a rule slot („nowa strona”)
needs a „Wróć do reguły” that returns to the same slot.

**Consistent with Terrain and Rules.** The wide shell, tab row, search field and link form („#6
„Napis na ekranie””) of Reguły. The game's words: Odprawa, Księga misji, Cele misji. Tab mark counts
equal the Check rows. One undo history with named steps.

## 6. Priorities

### Must change before implementation

| # | Problem | Evidence | Change |
| --- | --- | --- | --- |
| 1 | A repeating rule shows two times: the condition „co 10:00” and the field „nie częściej niż co 1:00” (or the same value twice after a recipe) | `1366-01-repeat-on`, `1366-03-recipe-created` | One interval per rule. When the rule has a time condition, that line is the interval and the pause field is absent. Otherwise the pause is shown as the last line of Warunki: „i nie częściej niż co [1:00]” |
| 2 | The rule list shows 7.4 of 198 rows at 1366x768 and each row cuts the action | list viewport 379 x 368, row 50 px; `1366-08-_fiord_rules` | Fold „Jak kończy się gra” to one line with the detail on demand; put the three buttons in the search row; filters as a popover. Row: name, then a short form „Po 10:00 → stosunek 0 i 2: przyjazny”, player as a colour chip with the number, no bracketed name. Target 12 rows at 768 px, two-line rows from 1800 px |
| 3 | Check's „Wróć do listy” toasts stack, never leave, and cover the control to fix | `1366-08-check-open-rule`, `1366-09-check-intended` | One trail in a fixed place in the status bar: „Sprawdzenie 9 z 13 · Poprzedni · Następny · Wróć do listy”. The warning inside a rule is a link that scrolls to the field and focuses it |
| 4 | Screens that depend on players speak before players exist: „gracz 0 wygrywa”, an empty „Kto atakuje”, „Edytor zapisał to jako zwykłą regułę” with zero rules | `1366-10-rules-fresh-scenario`, `1366-09-skirmish-ending-time`, `1366-07-recipe-empty-map` | Without players the ending block and the recipes say „Najpierw dodaj graczy” with a button to Gracze. The editor writes ending rules when the players exist and says so then. Define who wins on a skirmish time limit or hide the option for Potyczka. Start a scenario on „Własne reguły” as RULES.md says, or change RULES.md |
| 5 | Changing „Jak kończy się gra” deletes the folder the previous choice wrote, without a question | rule count 2 to 1 after the select changed | If the folder's rules were edited, ask: keep them as the author's rules or remove them. If untouched, replace and say it in a toast with "Cofnij" |
| 6 | A recipe cannot create a place and can be confirmed with holes | `1366-07-recipe-empty-map`, `1366-08-recipe-empty-create` | Each place field in a recipe offers „Wskaż na mapie nowy punkt”, the same control as the slot. "Utwórz reguły" is disabled until the required fields are set and lists what is missing |
| 7 | Picking on the map is nearly silent, and the pane is too small for it | `1366-10-pick-armed`: toast over the editor, pane 410 px at 20 percent | While a pick is armed the pane grows to at least half the window, shows a banner on the map („Wskaż punkt dla: gracz 2 dostaje ... w punkcie”) with "Anuluj", and returns to its size afterwards. Group picking gets the same |
| 8 | A stray click in the map pane switches stage and closes the open rule, with no way back | `1366-05-map-click-marker` | Keep SPEC's rule. Add „Wróć do Reguł” to the toast, returning to the same rule, and do not treat things under about 12 px on screen as click targets |
| 9 | Picker rows cannot be read and plain-word search fails | `1366-04-picker-actions`; „wojownik” 0 hits, „cel” 62, „akcja” 102, „co 10 minut” 0 | Row text with gaps instead of slot names („gracz … dostaje: … w punkcie …”) and an example under it with real values. Merge the two „dostaje” rows into one with an optional „ile ×”. Aliases per entry as the glossary lists them; kind words must not match every entry; an empty result offers "Najczęstsze" and the other picker |
| 10 | "Zagraj" is refused for a missing map description and gives a fixed reason | `1366-07-zagraj-blank`; to-do count includes „Dodaj krótki opis mapy” | Only what the game refuses stops "Zagraj". The refusal lists the exact rows with their fix buttons. Add one demo map that can be played, so the way back can be reviewed with the owner |

### Should change

| # | Problem | Evidence | Change |
| --- | --- | --- | --- |
| 1 | Two units on one bar: size in „pola”, position in hexes, and a position larger than the size | `1366-10-paste-mirrored` | „Pozycja: 224, 264 (hexy)”; size tooltip gives both („200 x 200 pól, 400 x 400 hexów”) |
| 2 | The map pane is open when it has nothing to show | `1366-10-rules-fresh-scenario` | Under 1500 px the pane starts closed and opens when a selected rule or place has something on the map; the choice is remembered |
| 3 | „Od razu po włączeniu:” on rules that are on from the start | `1366-08-_fiord_rules` rows 1 and 7 | „Na początku gry:”; keep the exact form for rules another rule switches on |
| 4 | Empty-slot warnings repeat one line per slot; required and optional slots look alike | `1366-06-action-added-empty-slots` | One line: „Uzupełnij: gracz, zawód, punkt”, each word focusing its slot. Optional chips in a muted style without the gold dash |
| 5 | A new rule goes to the end of 198 rules | „#199” after "Dodaj regułę" | Insert after the selected rule, in its folder; focus the name |
| 6 | "Used by" is a list of look-alike links; the „Używa:” filter is one long select | `1366-03-place-used-by`, `1366-05-filters-open` | A button „Pokaż te reguły na liście” that sets the filter; each link shows a sentence fragment; the filter becomes a search-as-you-type field |
| 7 | Search ignores „#41” | „Pasuje 0 z 199” | Accept `#n` and a bare number |
| 8 | "Pomiń w grze" is below the fold and works on one rule only | rule editor foot | Put it in the rule header beside "Powiel" and add multi-select with the bulk actions RULES.md section 8 lists |
| 9 | "Ile razy" is below the fold at 768 px, under Skutki | `1366-01-rule-open` | Move "Raz / Powtarzaj" into the header row beside "Włączona na starcie" |
| 10 | The quorum select shows with a single condition | `1366-01-rule-open` | Show it from two conditions on |
| 11 | The undo jump has no way back | `1366-04-undo-from-texts` | Add „Wróć do: Teksty i pliki” to the toast |
| 12 | The mouse line is cut at 1366 px | `1366-03-_pusta` | Drop whole hints from the right as space shrinks; never cut a word |
| 13 | The hint card does not follow the tool and stays after the action is done | `1366-10-paste-mirrored` | One hint per stage, dismissed by doing what it says |
| 14 | "Podnieś" does not say what it does to water; groups do not say why a wave needs one | `1366-05-hill-in-lake`, `1366-13-slot-group` | „Dno podniesione powyżej 0 staje się lądem” under the tool; „Grupa pozwala potem wysłać tych ludzi dalej” in the group popover |
| 15 | Identical findings need one click each | four „Dźwięk w tle” rows in Check | Group equal findings into one row with a count and one „Tak ma być” for all |
