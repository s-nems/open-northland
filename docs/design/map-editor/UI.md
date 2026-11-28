# Map editor: interface specification

What an implementer reads beside the [mockup](mockup/README.md). [SPEC.md](SPEC.md) holds the owner's
decisions and wins every disagreement; [GLOSSARY.md](GLOSSARY.md) holds the words; [RULES.md](RULES.md)
holds the rule sentences. Polish labels are quoted exactly as the interface shows them. Where the
mockup and this file could be read differently, this file states the rule. Each section ends with what
the mockup fakes.

Units: a position is a node of the half-cell lattice and a range or distance counts hexes, the
script's own units, both labelled „hexy” (a cell is two nodes across). Map size and brush size are in
cells („pola”). A height is in the format's elevation units: the editor writes 0 to 250, the format
stores 0 to 255, and one unit lifts the ground by 1/32 of half a tile's height (MAP-FORMAT.md "Terrain
document"). A time is shown as `mm:ss` and accepts plain seconds.
A player is shown as its script number from 0 with the authored name, or the lobby colour name when it
has none: a chip „2 czerwony”, running text „gracz 2 (czerwony)”.

## 1. Rules for the whole interface

### Mouse

| Input | Does |
| --- | --- |
| Left button | uses the stage's tool: paints, places, selects, picks |
| Right button, Esc | cancels what is in progress: a brush stroke (it is taken back and leaves no undo step), a paste, a move, an armed pick, a selection. Never opens a menu |
| Middle button drag, Space + drag | pans the view by grabbing the map: the point under the cursor stays under it, whatever the game's drag settings say. With the cursor over the map Space grabs it whatever control holds the focus, except a text field |
| Cursor at a screen edge | pans the view as in the game, by the player's edge scrolling setting |
| Wheel, two fingers on a touchpad | zooms at the cursor, 20 % to 300 %, a step an event exactly as in a match |
| Alt + click | picks from the map what the tool paints: a ground, a height, a tint, an object kind. It never paints: with a relief tool it takes the height for „Ustaw wysokość” |
| Click on the minimap, drag on it | moves the view there |

A click with a painting or placing tool always paints or places. A click with a selecting pointer on a
thing of another stage opens that stage with the thing selected, and the trail offers the way back.
A thing drawn smaller than 12 px on screen is never a click target for that jump. The status bar's
mouse line says first what the left button does now („Lewy: maluje podłoże”), then tool keys, then the
constant hints; a stage without its tools yet says „Lewy: na razie nic (narzędzia w budowie)”. When the
bar is narrow, things leave whole in this order: the constant hints from the right, then „Rozmiar”, last
the left button's hint; a word is never cut.

### Keyboard

| Key | Does |
| --- | --- |
| Ctrl + Z, Ctrl + Shift + Z, Ctrl + Y | undo, redo (Cmd on a Mac). Inside a text field they belong to the field while it holds typing it has not committed; after that they step the editor's history |
| Arrows | pan the view whatever keys the player bound in the game. A tab row, a toolbar, a table or the splitter takes them only while it holds the keyboard focus (reached with the keyboard, shown by the focus ring) and moves there; after a click on it they pan as always |
| Ctrl + C, Ctrl + X, Ctrl + V | on Teren, copy, cut and paste the selection of „Zaznacz”; Ctrl + V from another tool of the stage picks „Zaznacz” |
| Ctrl + plus, Ctrl + minus, Ctrl + 0 | zoom in, zoom out, zoom to 100 %; a step that crosses 100 % stops at it, which the wheel does not |
| `[` and `]` | smaller and larger brush (Terrain, Objects) |
| V | flat view „Rodzaje podłoża” |
| M | show or hide the map pane of a wide stage |
| F1 | the help popover: its pages „Mysz i klawisze”, „Etapy”, „Mapy i gra” and „Jak działają reguły” (RULES.md section 3), which it opens on in Reguły, then „Pokaż wskazówki etapów”, „Otwórz Wiedzę” (the game's Knowledge window over the editor), „Wróć do menu” |
| F5 | „Zagraj” |
| F8, Shift + F8 | next and previous problem |
| Esc | closes the top popover or dialog, else cancels the tool's action, else leaves the text field. Never leaves the editor |
| Enter | confirms a dialog (not inside a multi-line field or on a button) |
| Tab | moves the focus; a dialog keeps it inside. A popover takes the focus itself when it opens, never a button in it, and closes when the focus leaves it |

Every tool has one letter, shown in its tooltip. Letters are per stage and never reuse V, M or the keys
above; holding a letter switches its toggle once. A tab row, a palette and a tool grid are one tab stop
each, walked with the arrows; Home and End go to the first and the last.

### Undo

One history per map across all stages, its sub-maps included, at most 200 steps and at most 256 MiB of
stored changes; the oldest step leaves first. Both limits are editor design values, named constants in
`packages/editor/src/history/` (the mockup keeps 40). Every change is one step with a Polish name in the lower case that completes „Cofnij: …”:
„malowanie podłoża (Trawa)”, „start gracza 1”, „rozsianie: Las”, „nowy warunek”, „tłumaczenie tekstu”.
One brush stroke, one scatter stroke, one dialog confirmation and one recipe are one step each. A step
restores everything it changed, derived lanes, hand picks and exceptions included. The
undo button's tooltip names the next step. Undoing a change made in another stage opens that stage,
shows a toast „Cofnięto: … (etap …)” and leaves a trail „Wróć do: …”. Selection, filters, the open tab
and view state are not undo steps.

### Toasts and the trail

- A toast is a passing note, bottom centre of the window above the status bar. Only one shows at a
  time; a new one replaces the old. It leaves after 4.2 s, or 7 s when it carries an action („Cofnij”
  or „Przywróć”). A toast carries no other navigation, but one: after deleting a player, „Pokaż reguły
  do uzupełnienia (N)” beside „Cofnij”, which a standing line of the Players stage repeats. A toast is
  never the only place where a result is stated, and never covers the control a step of Sprawdzenie
  lands on: the stage scrolls that control clear of it.
- The trail is one fixed slot in the status bar, right of the problem summary. It answers "where did I
  come from" and holds at most one entry: a bold label, optional actions, the way back and a close
  button. A new trail replaces the old. It leaves when the author uses the way back, closes it, or
  returns to its origin stage by any other way; closed, it hands the keyboard to the open stage. Forms: „Sprawdzenie 9 z 13 · Poprzedni · Następny ·
  Wróć do listy”; „Otwarto etap Obiekty · Wróć do: Reguły”; „Cofnięto na etapie Teren · Wróć do:
  Teksty i pliki”; „Teksty reguł · Wróć do: Teksty i pliki”; „Nowa strona odprawy · Wróć do: Reguły”.
  The way back restores the selection and the tab the author left.
- The armed banner sits at the top centre of the map while the next click means something special
  (a point for a sentence, a start, group members). It names the purpose and has „Anuluj”. The map view
  gets a gold inner edge. In a wide stage the pane opens and takes at least half of the window, and
  returns to its width and open state afterwards; under 1700 px the list column steps aside meanwhile.

### Focus, contrast and size

- Every text and every glyph that carries meaning has at least 4.5:1 against its background, measured
  on the lightest part of a textured surface. Disabled controls keep readable labels; a dashed edge
  says "not now", and the tooltip says what the control waits for.
- The focus ring is 2 px light (`#fff6de`) with a 5 px dark outer line, visible on wood, parchment and
  gold. It shows for keyboard focus on every control, including slots inside sentences.
- Every pointer target is at least 32 x 32 px, including switches (the hit area is padded), stepper
  buttons, row remove buttons and the trail's close button.
- State is never colour alone: a tab mark is an empty ring, a tick, a count in a square (warnings) or
  a count in a round seal (blocks play); layers use a slash, a cross, a dashed ring; a player chip
  carries its number.
- Interface scale is the game HUD's own: the editor's plane takes the scale the HUD computes for the
  display and the player's interface size setting (`packages/app/src/hud/ui-scale.ts`), so a control
  is the same size in the game and in the editor. The editor has no steps of its own.
  The minimum window is 1366 x 768; layouts are checked there and at 1920 x 1080.

### Stored in the map or only in the session

Stored in the map documents: everything an undo step changes, warnings marked „Tak ma być”, the map
kind, the forms of switched-on add-ons. Kept only for the editor session: the values of a switched-off
add-on, the „do sprawdzenia” marks of translations, the open stage and tab, selection, search and
filters, folder open state, the tool and its options, recent rows, view layers, zoom and position,
minimap size, pane width and whether it was hidden by hand, the clipboard of a copied region (it
survives opening another map). Kept for the viewer in the browser, for every map and session: the hint
cards they dismissed. Per section below, "Session" lists anything that needs saying beyond this.

## 2. Shell

**Purpose.** One frame for six stages in working order, with the map always one key away.

**Layout.** Top bar 52 px, status bar 40 px, between them a panel and the map view. Two layouts share
the frame. *Side*: a tool panel on the left (320 px in Obiekty; 420 px in Teren, Gracze and Sprawdzenie) and the map.
*Wide*: the panel is the workspace and the map is a pane on the right behind a splitter (default 30 %
of the window, at least 260 px, the workspace keeps at least 620 px). Teren, Obiekty, Gracze and
Sprawdzenie are side; Reguły and Teksty i pliki are wide; Gracze switches to wide for its two tables.

**Top bar.** „Moje mapy” (library), which is also the way out: „Wróć do menu”, the game's own word
for leaving to the main menu, sits on „Moje mapy”, on the first screen and in the help popover, never
on the top bar of an open map; six stage tabs „Teren”, „Obiekty”, „Gracze”, „Reguły”, „Teksty i
pliki”, „Sprawdzenie”, each with a state mark (empty ring: nothing yet; tick: started; square with a
count: warnings; round seal with a count: blocks play) and a tooltip naming the state; the map name
(inline field, the same value as „Nazwa mapy” in Teksty i pliki); the sub-map switch (hidden while the
map has none); the save state „Zapisano” / „Zapisywanie…” / „Nie zapisano” (opens „Zapisz do
pliku” and the list of saved versions; saved versions are not required for the first merge, SPEC
"Storage shared with the game", and the list is left out until they exist); „Zagraj” (F5); help (F1).
Typing a field has not committed yet (a field commits on Enter or when it loses the keyboard) is an
unsaved change: the save state shows it and leaving asks first. A copy whose title another listed
map carries in every language, the original's or an earlier copy's, takes the name „{nazwa} (kopia)”
at its first save, and a further copy of that name „(kopia 2)” and on, each language of the title in
its own words; a copy the author already renamed keeps its name. The toast names it and „Nazwa mapy”
edits it.

**„Nie zapisano”.** The map stays open and editable and its undo history stays; only the store refused
the write. The popover names the cause with its numbers, one of two: „Za mało miejsca w przeglądarce
na tę mapę (26 MiB).” (the browser's quota or a full device) and „Za mało miejsca na dysku na tę mapę
(26 MiB).” (desktop). The editor's maps count against no budget of the game's own: the web build's
512 MiB bounds downloads and converted maps alone, and each card of „Moje mapy” shows its map's size. Under it „Ostatni zapis z 14:32 jest nienaruszony.”, since a
refused write leaves the stored version whole. Then „Niezapisane: 3 zmiany. Są w otwartym edytorze:
pracujesz dalej, cofanie działa. Przepadną dopiero, gdy zamkniesz edytor bez zapisu.”, counting the
undo steps made since the last write that succeeded. Then „Zapisz do pliku”, which always works and
writes the map as it is open now, „Otwórz Moje mapy”, which lists the maps with their sizes so the
author can delete some, and „Spróbuj ponownie” (primary). Any other failure reads „Nie udało się
zapisać mapy.” with the same lines and buttons, its technical text folded under „Szczegóły”. A map
saved in another window since says that „Moje mapy” now holds that window's version and offers
„Zapisz jako nową mapę” and „Wczytaj zapisaną wersję”; a map removed since says so and offers
„Zapisz jako nową mapę” alone. Neither claims a last save is intact. A map moved into the bin
since says so, keeps its last save intact and offers „Przywróć i zapisz”, which takes it out of the
bin with the edits, and „Zapisz jako nową mapę”; once it is back, restored here or elsewhere, the next
save goes through. While such a copy saves the
editor holds still: the map and the panels take no input, the save state says „Zapisuję kopię…”, and
the copy opens once it is stored; a refused copy lets the editor go with its cause in the popover.

- How it shows: the save state turns into a round red seal with an exclamation mark and the bold
  words „Nie zapisano”; its tooltip gives the time of the last save. One toast says „Nie udało się
  zapisać mapy. Powód jest pod „Nie zapisano” na górnym pasku.” The popover opens on a click, never by
  itself, so it does not take the focus from a field or a stroke.
- Retries follow the autosave's own cadence (PLAN.md M9-01): a write is tried about 2 s after the
  last finished operation and, under continuous work, at most every 30 s. While the store refuses,
  each such try ends in „Nie zapisano” again without a second toast; nothing retries in a loop
  between changes. A try that succeeds turns the state to „Zapisano” and says „Mapa zapisana.” in a
  toast.
- Nothing is lost while the editor stays open, so nothing blocks editing. What could lose work asks
  first, in the dialog „Mapa nie jest zapisana” with the cause as its subtitle, the last-save line
  and the unsaved count: „Zagraj” (it plays the stored map, so the dialog says „„Zagraj” gra na
  zapisanej mapie, więc najpierw mapa musi się zapisać.” and offers no way around), „Wróć do menu”,
  and opening or creating another map. Buttons: „Wyjdź bez zapisu” (not for „Zagraj”), „Zapisz do
  pliku”, „Spróbuj ponownie”, „Zostań w edytorze” (primary). Opening „Moje mapy” itself does not
  ask, since the map stays open under it. Closing the browser tab or the desktop window gets the
  platform's own "leave without saving" question.

**Status bar.** Undo, redo; the problem summary („1 problem blokuje grę, 12 uwag”, „mapa w budowie:
2 kroki do zrobienia”, „gotowa do gry”), which opens Sprawdzenie; the trail; the mouse line;
„Rozmiar: 120 x 120 pól (240 x 240 hexów)”, the size in cells and in the hexes „Pozycja” counts (opens resize); „Pozycja: 224, 264 (hexy)”
with the hex line after it (see "View layers"); zoom buttons and the percentage.

**Map view.** View bar „Widok”: „Siatka”, „Wysokości”, „Barwy”, „Zasoby złóż”, „Chodzenie i budowa”, „Zajęte
hexy”, „Właściciele”, „Okolice startów”, „Rodzaje podłoża” (V); "View layers" below says what each draws. Minimap in the bottom right corner with three sizes (180, 240, up to 420 px) and a hide
button; it starts at 240, at 180 in a map view narrower than 400 px, where the view bar drops its title. One hint card per side stage, top left under the view bar: it leaves when the author does what it says (a step made on the stage; on Sprawdzenie, a row followed) or presses
„Rozumiem”, and comes back only through help. The view pans a margin past the map's edge, measured
from the part of the view no bar or pane covers, so every corner of the map can be brought out from
under them. A map opens at its centre at the game's opening zoom; a reopened map returns to the
session's last position and zoom.

**View layers.** A hex is a node of the half-cell lattice, the same one „Pozycja” reads. On screen it
is the node's diamond, half a cell wide and half a cell tall (34 x 38 px at 100 %), the shape the
game's build preview gives a node. Every layer is a toggle of the view bar, kept for the session, and
prints its rows in one legend under the bar while it is on. The legend's title folds and opens it,
kept for the session; until the author does, it starts folded in a map view narrower than 400 px. It
takes the pointer only over its own box, and a screen reader hears its rows as they change.
„Chodzenie i budowa” and „Okolice startów” both colour the ground, so switching one on switches the
other off; every other pair may be on together. „Chodzenie i budowa” and „Zajęte hexy” draw over the
sprites, translucent, so a forest or a building does not hide the states it causes and a tree still
shows through the colour; „Wysokości” and the flat colours of „Rodzaje podłoża” draw under them, its dots over them. Colours and sizes below
are editor design values in `layers/`.

| Layer | Draws | Legend | When zoomed out |
| --- | --- | --- | --- |
| „Siatka” | the outline of every hex, a dark line at 45 %, 1 screen px wide and 2 px and more from 200 % | „Siatka hexów: jedno oczko to jeden hex z odczytu „Pozycja”.” | not drawn while a hex is under 12 px wide (below 35 % zoom at scale 1.0); the button stays pressed and the legend says from which zoom it shows, „Siatka pojawi się od powiększenia 35% (teraz 20%).” |
| „Wysokości” | a wash from dark to light, from the map's lowest height to its highest; the height as a number in each cell | „Im jaśniej, tym wyżej: od 0 do 190.” | numbers from 150 %, and until then the legend says so as „Siatka” does |
| „Zasoby złóż” | the amount beside every deposit and shoal | „liczba przy złożu: ile surowca w nim jest” | always |
| „Chodzenie i budowa” | a wash over every hex by its state, see below | the four rows below | the colours stay at every zoom; the marks inside a hex leave under 12 px (below 35 %), as the grid |
| „Zajęte hexy” | the outline of every hex an object takes, see below | „ciągła linia: obiekt blokuje przejście (drzewo, skała, złoże, budynek)”, „przerywana linia: tylko zajmuje hex (jednostka, drogowskaz albo miejsce przy budynku lub drzewie)” | not drawn under 12 px, as the grid |
| „Właściciele” | a pennant in the owner's colour, with the owner's script number, over everything that has an owner, see below | „chorągiewka: właściciel, w środku numer gracza”, „bez chorągiewki: dzikie albo niczyje” | the pennant stays at every zoom; under 50 % it is a small flag without its number |
| „Okolice startów” | a dashed ring in the player colour around each start, ending at the map's edge, with the player number in its middle (on the Gracze stage the stage's own start mark carries it) | „przerywana linia: okolica startu, w środku numer gracza” | always |
| „Barwy” | a diamond on the vertex of every tinted cell in its tint over a light grey, in a dark rim | „romb w kolorze barwy: pole jest zabarwione” | not drawn under 12 px, as the grid |
| „Rodzaje podłoża” (V) | the ground kinds flat, without shading or tint, and a dot on every cell fixed by hand: one in `picks` or with a `shade` exception | „kropka: pole poprawione ręcznie”; until hand-picked cells exist, „Podłoże płaskimi kolorami, bez cieni i barw.” | always |

„Chodzenie i budowa” gives every hex one of four states. The three land states differ in lightness
and in their mark as well as in hue, so they read without telling red from green, also under
deuteranopia and protanopia:

| State | Wash | Mark | Legend |
| --- | --- | --- | --- |
| walking and building | green `#35c759` at 42 % | none | „zielony: chodzenie i budowa” |
| walking only | yellow `#ffd21f` at 55 % | one dark slash | „żółty z kreską: tylko chodzenie, budynek tu nie stanie” |
| no way through | red `#c4161c` at 68 % | a white cross | „czerwony z krzyżykiem: nie do przejścia” |
| water | none, the water shows | none | „woda bez koloru: tylko statki” |

The state is read from the editor world (PLAN.md M2-04b), never worked out a second time by the
editor: a hex takes walking when a settler may stand on its node (the ground type's walking flag, no
water, no landscape object or building blocking it), and building when the ground type's building flag
is set and no footprint blocks or keeps the hex. Building means a building may cover the hex, not that
a given building fits: that takes every hex of its footprint. An object's body on water keeps its
blocking: the hex is no way through. Slope is not a source: the simulation
reads no height when it decides walking or building, and steepness is the „Wysokości” layer. The game's build
preview dims what a building cannot stand on and leaves the rest clear; the editor colours all three
states because the layer is switched on to read them, and keeps the preview's refusal red.

„Zajęte hexy” outlines the footprints the view does not draw by default: every hex a landscape
object, a building or a unit takes, in the pale `#fff4d0` of the game's build preview over a dark
line. A solid outline with a faint dark fill is a hex that blocks walking (the body of a tree, a
rock, a deposit, a building, a wall). A dashed outline is a hex that is only taken: the ground a
building keeps free around itself and the ground its upgrades grow over, the build margin of a tree,
a rock or a deposit, and the hex a person, an animal, a vehicle or a signpost stands on. Settlers walk
through a signpost, and a building placed over one pushes it aside, so its hex stays walking and
building. It is a
layer of its own, not a part of „Chodzenie i budowa”: that one answers what a hex allows, this one
which object is the reason and how far it reaches, and the two read well together.

„Właściciele” says whose a thing is. A match shows that through marks of its running state (a heart
over a player's animal, the signs by a building's door, the crew flag of a tower); the editor's world
is built once and never stepped, so it has none of them, and an owned sheep looks like a wild one.
The layer draws one mark instead of the three: a pennant on a short pole, 13 x 11 px on screen at
every zoom, filled with the owner's lobby colour inside a dark outline, the owner's script number in
it; a flag darker than a luminance of 0.4 takes a light outline and number (`#fff6de`), so a black
player's pennant shows on a dark map. It stands over every animal, building, person, vehicle and
signpost of a seat and over every owned wall and gate. A wild animal and a wall or gate that is
„niczyje” get none, so the absence of a pennant is the statement. The world keeps owners 0 to 15 only,
so a converted building or person of the script's player 20 has no owner in the view and no pennant.
The colour is never the only sign: the number is in the pennant, and under 50 %
zoom, where the number leaves, the hex line still names the owner. Off by default, since a map
should first look as it does in a match; kept for the session like every layer and the same in every
stage. Things of a closed seat are not in the view (section 5), so they get no pennant. The layer
reads owners from the editor world's snapshot, where the map's walls and gates stand as entities too,
and draws by what the screen shows.

The hex line follows „Pozycja” in the status bar at all times, whatever layers are on: what stands on
the hex under the cursor, or else its ground, then its state in the legend's words. „Pozycja: 224,
264 (hexy) · Łąka · chodzenie i budowa”; „· Skała · tylko chodzenie”; „· Dąb · nie do przejścia”;
„· Koszary, gracz 1 (żółty) · nie do przejścia”; „· Warsztat ciesielski, poziom 4, gracz 1 (żółty) ·
nie do przejścia” for a building of a level chain; „· przy: Koszary, gracz 1 (żółty) · tylko chodzenie”
on ground a building keeps, and „· przy: Drzewo · tylko chodzenie” in the build margin of a tree, a rock
or a deposit; „· Miecznik, gracz 1 (żółty) · chodzenie i budowa”, since a unit moves on; „· Drogowskaz,
gracz 1 (żółty) · chodzenie i budowa”, since a building pushes it aside; „· Droga, Łąka · chodzenie i
budowa”; „· Głęboka woda · woda, tylko statki”. While „Siatka”, „Chodzenie i budowa” or „Zajęte hexy”
is on, the hex under the cursor gets a white outline, drawn over the sprites.

**Map pane of a wide stage.** Toggle with the header button „Pokaż mapę” / „Schowaj mapę” or M; drag
the splitter, arrows resize it by 40 px, double click or Enter hides the pane, and after Enter the focus
goes to „Pokaż mapę”. Edge scrolling waits while the splitter is dragged. A hidden map neither moves
nor draws: no pan, no edge scrolling, no layer toggle; the mouse line and the zoom grey out and
„Pozycja” reads „-”. In Reguły the pane
starts open from 1500 px window width and closed below. Selecting a point, an area or a group opens it,
unless the author has hidden it by hand in this session. Opening a rule never moves the layout.

**„Zagraj”.** Blocked exactly by the „Blokuje grę” rows, which are exactly the game's refusals
(MAP-FORMAT.md "Validation" stages 5 to 10 over the open documents, among them a seat a person may take that
owns no unit; stages 1 to 4 hold for any map the editor opened, and a save checks them all). Never by
warnings, a missing description or a missing translation. The
refusal dialog „Na tej mapie nie da się jeszcze zagrać” lists those rows, each with its fix button, and
„Otwórz Sprawdzenie”. Otherwise „Zagraj na tej mapie” explains that the editor saves and opens the
ordinary match start, names the human player on a scenario, and says how to return („Wróć do edytora”
in the game's pause menu, to the same stage). There is no test mode. The editor hands over to the match,
and the match back to the editor, through the app's entry swap (`swapToEntry`), never a page
navigation.

**First screen, library, dialogs.** With no maps: two cards, „Pusta mapa” and „Kopia mapy z gry” with
starter maps marked „dobra na początek”, plus „Wczytaj z pliku” and „Wczytaj folder”; „Pusta mapa”
says in one sentence that a new map needs players and their starts before it can be played. An author
with maps finds „Moje mapy” open over the first screen, which then also offers „Moje mapy (N)”. Both take an
editor zip or a map in the original game's format (ZIP, RAR, C2M, an installer EXE, or a map folder),
as does a drop on the first screen or on „Moje mapy”; the hint under them is the game's own
`localImport.hint`. "Loading an original-format map" below is the flow. „Nowa mapa” asks the kind („Potyczka”
or „Scenariusz”, Potyczka first), the size (150, 250 or 350 cells, 250 first since most shipped
skirmishes are 250 x 250, or „Własny rozmiar” from 60 up to 1000 a side), the ground (one of five, each
a piece of its texture, „Łąka” first since the shipped skirmishes are mostly of it) and the name;
Enter confirms. Each row of choices is one tab stop walked with the arrows. The new map is unsaved
until its first save, which Ctrl+S makes at once. „Moje mapy”: cards with „Otwórz”, „Zagraj”, „Powiel”, „Zapisz do pliku”, „Usuń”
(to a bin kept 30 days, with „Przywróć” in the toast), search and two orders. „Zmień rozmiar mapy”: new
width and height, 60 to 1000 cells each, a nine-way side picker, a picture of old against new, what
each side gains or loses, and the list of what a crop removes: the starts and units first, then the
places with the rules that use them, the add-ons, the briefing's views, the weather and the landscape.
Fields a crop empties keep the game from loading the map until they are filled in, which the list says.
New cells take the ground, height and tint of the nearest edge cell; the top gains and loses rows in
pairs, since every other row sits half a cell over, and says so. A crop that removes something has a
red „Utnij i usuń” that Enter does not press. After the resize the toast carries „Cofnij” and, while
rules have an empty field, „Pokaż reguły do uzupełnienia (N)”.

**Loading an original-format map.** The author picks one file or one folder; the system's own picker
opens, and a drop works the same, anywhere over the first screen or „Moje mapy”. Nothing asks which
format it is: the editor tells an editor zip from an original archive by its content.

1. *Progress.* The line beside „Wczytaj z pliku” and „Wczytaj folder” says „„{name}”: …” with the
   game's progress lines in turn („Odczytywanie plików…”, „Rozpakowywanie…”, „Przygotowywanie map: 1 /
   3”, „Zapisywanie map…”), a bar and „Anuluj”, which leaves „Moje mapy” as it was and says so on the
   line. Once the library starts to store what was read, „Anuluj” is held, so a load never leaves some
   maps in and some out.
2. *Several maps.* An archive or folder that holds more than one map first lists them, „W „{name}”
   są 3 mapy”, each with a checkbox, all ticked, and „Wczytaj zaznaczone”. Each chosen map becomes a
   map of its own; none replaces another, and a second load of the same file makes second copies.
3. *Result, one map.* The copy is stored in „Moje mapy” at once, a saved editor map under a new
   identity. The editor opens it on Teren and shows the dialog „Mapa wczytana”: „To kopia w nowym
   formacie, już zapisana w „Moich mapach”. Plik na dysku zostaje bez zmian, a edytor nie zapisuje map
   w starym formacie.” Under it up to three lists, each row one plain sentence with its count: „Nie
   przeniesiono” (rule rows the game never reads, left out; objects, buildings and people whose name
   the game's data lacks or that stand outside the map or on a taken spot, skipped as the game skips
   them; texts and briefing pages the script names and the folder lacks, left empty), „Zachowano jako
   tekst” (script lines the editor cannot type, kept as the original wrote them and read by the game as
   before, with a note that the condition and action lines stand in their rules in „Reguły” and the
   editor keeps the other rows without showing them) and „Zmieniono przy konwersji” (recordings
   converted to Ogg Opus with the sizes, painted roads that became roads of the match, rules whose
   condition the game never meets). A copy the game would refuse says so first, on a parchment note:
   „Kopia jest wersją roboczą. Gra jej nie wczyta, dopóki tego nie poprawisz: …”, the first blocking
   reason, a player named as the editor names it („Gracz 0 (niebieski)”). Buttons: for a draft
   „Otwórz Sprawdzenie”, which opens it at that row, and „OK” (primary). The note under „Zachowano jako
   tekst” also says Sprawdzenie lists those lines. „Nie przeniesiono” is shown, and its rows are rows
   of Sprawdzenie, on the copy's first opening in the window that loaded it; they are not stored with
   the map. With every list empty and nothing blocking, the dialog is the toast „Mapa „{title}”
   wczytana jako kopia w nowym formacie. Wszystko się przeniosło.”
4. *Result, several maps.* „Moje mapy” shows the new cards and one dialog, „Wczytano 2 z 3 map”,
   which says the copies are saved in „Moje mapy” and lists every map: a converted one with „Nie
   przeniesiono: 2, zachowano jako tekst: 14, zmieniono: 1. Szczegóły zobaczysz, gdy otworzysz tę
   mapę.” or „Wszystko się przeniosło.”, a draft with its reason, a refused one with a dashed edge and
   its reason.
5. *A lone `map.dat`.* When the importer makes a terrain-only map of it, the map loads whatever the
   file is called, and the dialog says „Wczytano sam teren. Żeby wczytać całą mapę, wybierz jej folder,
   a nie sam plik map.dat.”, with „Nie przeniesiono” naming the missing script (no players, buildings,
   people or rules) and the missing texts. When it cannot, the refusal below names the folder as the
   thing to pick. A folder's name never refuses its map either.

A refusal is one sentence on the line beside the buttons, in the refusal's colour: „Nie wczytano pliku
„{name}”.” or „Nie wczytano folderu „{name}”.” and the reason, which says what the picked thing lacks
and what to pick instead. The buttons keep the keyboard, and the next pick or drop replaces the
sentence. The reasons:

| Picked | Reason |
| --- | --- |
| a file or folder with no map in it | „Nie ma w nim mapy. Mapa starej gry to folder z plikiem map.dat: wybierz archiwum, w którym jest taki folder.” |
| a folder without `map.dat` | „Brakuje w nim pliku map.dat, czyli terenu mapy. Wybierz folder, w którym leży map.dat.” |
| a folder with no file at all | „W tym folderze nie ma plików. Wybierz folder, w którym leży map.dat.” |
| a lone `map.dat` that does not decode | „Nie umiem odczytać terenu mapy: plik map.dat jest uszkodzony albo pochodzi z innej gry.” |
| an archive of another kind, one over the import limit, files that could not be read, a conversion that did not start, two things dropped at once | the game's own `localImport` texts (`unsupported`, `tooLarge`, `readFailed`, `workerFailed`, `oneInput`) |
| no room to store the copy | „Za mało miejsca na tę mapę ({needs} MiB).” |

A picture's size never refuses a map: the importer leaves a picture over the cap out. Scaling it down
and listing it under „Zmieniono przy konwersji” waits until the importer reports such a picture in
structure, not only in free text.

**An editor map in the game's map list.** The game lists the author's maps in the lists their kind
names (MAP-FORMAT.md `listing.types`: a Potyczka under „Wolna gra” and „Multiplayer”, a Scenariusz under
„Wolna gra”) and under „Wszystkie”, among its own maps. Every map from „Moje mapy” carries the tag
„Z edytora” after its name, in the row and on the details card; a shipped or catalogue map carries
none, and a map loaded through the game's own „Wczytaj mapę” keeps the game's „Z pliku”. A draft is
the same row with three differences: a dashed edge and a darker ground under text of full contrast,
the tag „wersja robocza” after „Z edytora”, and a third line with a warning sign and the game's
first reason, „Gra jej nie wczyta: Gracz 3 (Kupcy z południa) nie ma żadnej jednostki.” The row can
be selected, so the card can explain: „Gra nie wczyta tej mapy.”, the reason, „To wersja robocza z
edytora map: popraw ją tam, a wróci na listę jako zwykła mapa.”, the button „Otwórz w edytorze”
(primary; opens the editor on that map's Sprawdzenie) and the play button disabled with a dashed
edge. A room's map picker shows the same row and cannot choose it. A map of a newer format is the
same row with the tag „z nowszej wersji gry”, the reason „Zrobiona w wersji {release}. Zaktualizuj
grę, żeby na niej zagrać.” and no editor button, since it cannot be edited either.

**Fakes.** The map view is flat diamonds, not the renderer, at half the game's size: a hex is 17 px
wide at 100 %, so the grid and „Zajęte hexy” start at 70 % there and the marks at 100 %. Hex states
come from the placeholder ground and from footprints invented per kind of object; zoomed out, the
mockup colours blocks of four hexes. Edge scrolling is named in the help and not built. The mockup
scales by its own steps (1.15 from 1800 px wide, 1.4 from 2400 px), not by the HUD's function. Nothing
is saved; the bin is a list. The library opens one of two demo maps whatever card is chosen. Resize dialogs change
nothing. The running game is a still with the pause menu. „Nie zapisano” is reached through a button
of the save popover marked „Makieta”, which makes the next write fail and shows the three causes in
turn; a new map is not guarded. Loading from disk reads no file: a list of sample files and folders
stands in for the system picker, the progress is a timer, and whatever converts opens the demo
scenario. The game's map list is a stand-in screen opened from „Moje mapy” („Makieta: pokaż tę
listę”) or `#nowa-gra`; its filter tabs do nothing. „Właściciele” draws over the placeholder marks
and has no grey pennant for player 20.

## 3. Teren

**Purpose.** Ground, water, relief, ground tint, roads and the weather a map starts with. Accepted by
the owner in version 1; version 3 changes wording only. „Barwa”, „Droga”, „Nierówności”, „Obszar pogody”
and the three actions on a selection came after that review and were decided in PLAN.md M0-D2
([research/sign-off-m0-d2.md](research/sign-off-m0-d2.md)).

**Layout.** Side, panel 420 px. Tool grid on top, six tools to a row, so its five groups take two rows
and none wraps; then the selected tool's options: „Malowanie”
(„Podłoże”, „Woda”, „Barwa”, „Droga”), „Fragment” („Zaznacz”), „Poprawki” („Popraw pole”), „Rzeźba
terenu” („Podnieś”, „Obniż”, „Wygładź”, „Nierówności”, „Ustaw wysokość”), „Pogoda” („Obszar pogody”).

| Tool (key) | Options, defaults and bounds | Left button |
| --- | --- | --- |
| „Podłoże” (B) | palette of 22 grounds (see States) with search, groups that fold and an „Ostatnie” row of 6; brush width 1 to 25 cells in odd steps (3), since a brush sits on one vertex; shape „Koło” / „Kwadrat”; „Chroń ręcznie poprawione pola” on | paints the ground |
| „Woda” (W) | „Płytka woda” / „Głęboka woda”; same brush | writes the shallow or deep water material on each covered vertex and levels the vertices that were not water before the stroke to the height the vertex under the pointer had when it began, never above 250. New water lies flat at the level of the place; a vertex that already was water keeps its height, so a repainted coast leaves the sea floor as it is and a stroke over water records nothing unless it changes the water's kind |
| „Barwa” (C) | one swatch per distinct colour of the game's vertex colour table (MAP-FORMAT.md `tints`): entries 1 to 255 hold 136 distinct values, one of them the neutral value of entry 0, so 135 swatches. A swatch is its colour multiplied over a ground sample, since the game multiplies the lit ground by it, stands for the lowest entry with that colour, and names the entry in its tooltip („Barwa 37”); the brush writes that entry. Alt + click on a cell with a repeated entry selects the swatch of its colour. An „Ostatnie” row of 6, and „Bez barwy” (entry 0), which clears; „Tylko ląd” off; same brush | writes the tint of each covered cell; with „Tylko ląd” on, water keeps its tint, as the rule „zabarw ląd” leaves it |
| „Droga” (A) | „Droga” / „Usuń drogę”; width 1 to 3 nodes (1), an editor design value. The game has one road (MAP-FORMAT.md `roads`), so there is nothing to choose | lays the road on each covered land node and skips water, or removes the road there |
| „Zaznacz” (S) | „Kopiuj” Ctrl+C, „Wytnij” Ctrl+X, „Wklej” Ctrl+V, „Przenieś” D, „Odznacz” Esc; „Odbij w poziomie” X, „Odbij w pionie” Y, „Obróć o 180°” O, „Obróć o 90°” Shift+O; „Razem z obiektami” on; „Wypełnij podłożem…”, „Zamień podłoże…”, „Ustaw wysokość…” (see States) | drags a screen rectangle; in paste and move a click drops the ghost |
| „Popraw pole” (H) | „Teraz”, the cell as it looked when it was chosen, first and lit while it looks so and no variant matches, which puts that look back; 12 transition variants (the six corner masks of the two records of the kind the rule lays in layer 1, MAP-FORMAT.md "Terrain document"), each a picture of the cell on the map; „Cień zbocza” 0 to 255 (127 is flat ground; the format's brightness, stored as a `shade` exception), „Przywróć dobór automatyczny” | chooses one cell |
| „Podnieś” (R), „Obniż” (F), „Wygładź” (G) | „Siła” 1 to 3 (1); same brush. One stamp raises or lowers the cell under the brush centre by 5, 10 or 25 units, and a covered cell at distance d from the centre by that amount times (1 - d / (r + 1)), rounded down, r the brush radius; „Wygładź” moves each cell a quarter, a half or all of the way to the mean of its six neighbours, rounded toward the cell's value. Water is a ground like any other: these tools move its height and it stays water, and no height turns water into land, which „Podłoże” paints; each tool's tooltip says so in one line. While the button is held a stamp repeats ten times a second, also under a still pointer, all in the one stroke. No tool writes above 250, and a vertex an imported map holds higher stays there until a tool lowers it. The steps 5, 10, 25, the falloff and the repeat rate are editor design values, named constants in `packages/editor/src/terrain/` and the stage | changes height within 0 to 250 |
| „Nierówności” (N) | „Siła” 1 to 3 (1); „Wzór” 1 to 9999 (1), a number field that refuses a value outside the range on a line of its own, with „Inny wzór” beside it, which takes the next pattern; same brush. One stamp moves every covered cell up or down by the whole amount its pattern gives that cell, at most 5, 10 or 25 units, with the falloff of „Podnieś”, inside the bounds of „Ustaw wysokość”, water as land. The pattern fixes the shape of the bumps, and each stamp adds it once more, so strokes over one place, overlapping stamps and a held button, which repeats the stamp as „Podnieś” does, build the same bumps higher; integers only. The patterns and the steps are editor design values | roughens the height |
| „Ustaw wysokość” (T) | „Wysokość” 0 to 250 in steps of 1 (50) on a slider with a number field beside it for an exact value, which refuses a value outside the range on a line of its own; „Pobierz z mapy” (arms a pick) | sets one height, water included |
| „Obszar pogody” (P) | „Deszcz” / „Śnieg” / „Piasek”; „Natężenie” 0 to 100 (50), stored times 100 (MAP-FORMAT.md `start.weather`); the list of the map's weather areas, each with its kind, density and „Usuń” | drags a rectangle of nodes; a click on an area selects it and its edges drag |

**States.** „Podłoże” paints a ground material per vertex (MAP-FORMAT.md "Terrain document"). A covered
vertex takes the ground, and so does each of its six neighbours whose ground ranks below it, so size 1
paints the six triangles around one vertex whatever the ground.

The palette offers 22 of the format's 30 materials: 21 land materials and, last, void. The names are
the editor's (GLOSSARY.md); the material name is in the tooltip and search matches it. Groups: „Ląd”
(`meadow green`, `meadow dark`, `meadow MegaDark`), „Piasek” (`desertBrown 3x3`, `desertBrown a` to
`d`, `mud 2x2`, `ice 2x2`, `snow buildable 2x2`), „Plaża” (`sand 2x2`, `sandNosound 2x2`), „Kamienista
pustynia i bruk” (`desertStone 3x3`, `desertStone oracle`, `desertStone underworld`, `plaster 1x1`),
„Skała i śnieg” (`mountain 3x3`, `snow 2x2`), „Bagno” (`swamp 1x1`, `lava 1x1`), „Pustka” (`misc`,
the void). The two waters (`water shallow`, `water 2x2`) belong to „Woda”. Six materials are not
offered: the old sets `mountain all`, `sand`, `water all`, `water bright` and the overlays `road all`,
`house all`. A map that holds them keeps them, the hex line names them by their material name, and
no tool paints with them: Alt + click on such ground picks nothing and says so in a toast, naming the ground as the hex line does. Paste is sticky until Esc or the
right button; move keeps the source until the drop; „Wytnij” copies the selection and takes its
objects, units and fish off the map, the ground staying since it has no empty state, so it is
held, its tooltip saying why, while „Razem z obiektami” is off; the
ghost carries the content and a label („Wklejasz bez zmian. Kliknij, żeby wkleić”). With „Chroń ręcznie
poprawione pola” on, a stroke leaves every hand-picked cell as it is, also when it paints next to it;
off, a stroke that touches a picked cell or a neighbour recomputes the cell and drops the pick
(MAP-FORMAT.md "Terrain document"); the stroke still writes a picked cell's material and height. A stroke
never removes objects or units: a tree left on new water, or a unit on a cell it can no longer stand on,
is a warning in Sprawdzenie. Mirrors and the
half turn are exact; the quarter turn resamples and says the shape is stretched: the grid of vertices
turns clockwise, so columns become rows and each vertex and node keeps its ground and what stands on
it, while the ground's transitions and hand-picked cells are chosen anew by the rules where it lands;
two quarter turns are the exact half turn, and a mirror after a quarter turn mirrors what it shows. A
road or wall along a slant breaks into pieces under a quarter turn, which the panel says with the
counts before the paste; nothing repairs it. A region copied on another map names that map in the
panel: its units, walls and gates go to the players of the same numbers, and a unit of a player the
map lacks stays behind, which the ghost says before the drop and the paste after it, as both say of
walls left without their owner. A region larger than the map says so under the pointer. A selection survives a
tool switch. Layout buttons are disabled until something is copied and say so in their tooltip.

„Wypełnij podłożem…” writes a ground chosen from the palette to exactly the vertices inside the
selection, without the brush stamp's step to lower-ranked neighbours, so no vertex outside changes; at
the edge a triangle may keep the neighbour's ground, and the dialog says so.
„Zamień podłoże…” takes two grounds and repaints each vertex of the first with the second; with
nothing selected it offers the whole map and says how many cells change before it runs. The first
ground is one of those the area holds, listed with its count, the most common first; the second comes
from the palette. „Ustaw wysokość…” sets one height, 0 to 250, on a slider with the number beside it,
water as land. Each is one undo step and follows „Chroń ręcznie poprawione pola”; the first and the
third are disabled without a selection, their tooltip saying so. The three sit last in the panel of
„Zaznacz”, each opening a dialog with the switch „Chroń ręcznie poprawione pola” and a line that says
how many cells change, or why nothing would, while its button waits: the area holds that ground or
height already, the same ground is chosen twice, or the map holds as many kinds of ground as it can
store. When the chosen ground is water or void, the dialog also says how many units that need land
stand on the cells it changes: they stay where they stand, as under a brush, and on the main map
Sprawdzenie lists them. „Zamień podłoże…” without a selection names the whole map in its title. A
dialog closes when the map changes under it. While a fill is written band by band the editor holds
still: no key of the shell, save, autosave or switch of stage or map reaches it, and when it ends the
keyboard returns to the stage's panel. A fill of more than 16,384 cells is written in
bands of whole rows, one a frame, under a dialog that says how far it is; its „Anuluj”, Esc or close
button takes back what it wrote and leaves no step. The band is an editor design value.

Weather areas are outlined only while „Obszar pogody” is the tool; the view draws their rain, snow or
sand at all times, as the game does. Areas may overlap. An area the script changes later is a rule
(„pogoda w obszarze”, RULES.md "Map and terrain"), not this tool.

**Fakes.** Grounds are flat colours; transitions, shores and shading are not computed,
and a stroke paints whole cells, not vertices. The tint table is a stand-in with the real one's
counts (255 entries, 116 neutral, 136 distinct values). A road is one flag per cell, and its width
counts cells. „Nierówności” moves a cell by 1 to 3 of the mockup's ten levels. A weather area is a
screen rectangle with still marks for the rain, snow or sand. „Wypełnij podłożem…” and „Zamień
podłoże…” write cells. The quarter turn
is approximate; „Razem z obiektami” does not carry the objects of the Objects stage. The mockup counts
heights in ten levels 0 to 9 („Siła” adds 1 to 3 levels, „Ustaw wysokość” 0 to 9, default 2) and „Cień
zbocza” 0 to 8; the editor uses the elevation and brightness units above.

## 4. Obiekty

**Purpose.** Put everything on the map that is not ground: trees and plants, rocks, deposits with an
amount, animal herds, fish shoals, chests, effects (fog, waterfalls, shore waves, fire and smoke), the remaining landscape
objects (crops, decor, blockers, walls and gates), and the things that have an owner (buildings, people, vehicles, signposts,
and walls and gates). Chests have no owner. Select, move, copy and delete them, erase by kind, and find
them. Buildings, people, vehicles and signposts placed here are ordinary units of the seat (MAP-FORMAT.md
"Places, groups, units"); a start is placed in Gracze. PLAN.md M5-02c builds that part of this stage.

**Layout.** Side layout, panel 320 px, map dominant. Top to bottom: four tool tiles in one row; the
tool's own block, which takes the free height; a foot with „Znajdź na mapie” and the count line. With
„Rozsiej” and „Postaw” the block is category chips, the „Ostatnie” row, search, the catalogue (the
only part that scrolls, never under 84 px high) and the tool options under it. The options never
scroll off: the catalogue shrinks first. With „Zaznacz” the block is the filter, the properties (they
scroll) and one row of four actions. With „Gumka” it is the kind filter and the brush size.

### Tools

| Tile | Key | Left button | Notes |
| --- | --- | --- | --- |
| „Rozsiej” (default) | B | drag sows a natural group | one stroke is one undo step, „rozsianie: Las” |
| „Postaw” | P | click places one object and stays armed | Esc or the right button puts the tool down and selects „Zaznacz” |
| „Zaznacz” | S | click, Shift+click, rectangle; drag of a selected object moves the selection | Esc ends a paste, then a drag, then clears the selection |
| „Gumka” | E | drag removes objects under the brush | one stroke is one undo step, „usunięcie obiektów (4)” |

`[` and `]` change the brush of „Rozsiej” and „Gumka” (1 to 25 cells; defaults 7 and 5). Alt+click with
„Rozsiej” or „Postaw” takes the kind, owner and amount of the object under the cursor and switches to
„Postaw”. Ctrl+C and Ctrl+V copy and paste the selection, Delete or Backspace removes it.

### Catalogue („Rozsiej”, „Postaw”)

- Category chips: „Drzewa” (trees, bushes, mushrooms, herbs), „Skały”, „Złoża”, „Zwierzęta”, „Ławice
  ryb”, „Efekty” (fog, waterfalls, shore waves, fire and smoke: the landscape graphics of the `effects`
  and `xMissionCD_effects` edit groups), „Inne” (chests, crops, decor, blockers, walls and gates),
  „Budynki i ludzie”.
  Default „Drzewa”. Each landscape graphic sits in one category by its IR kind; a graphic no other
  category takes is in „Inne”. With „Rozsiej” the last chip is disabled with the
  tooltip „Budynki i ludzi stawiasz pojedynczo, narzędziem Postaw”.
- „Rozsiej” lists presets (a mix of kinds): „Las” (default), „Las iglasty”, „Gaj bukowy”, „Gaj
  palmowy”, „Grzybowa polana”, „Zioła na łące”, „Rumowisko”, „Głazowisko”, „Żyła rudy żelaza”, „Żyła
  złota”, „Kamieniołom”, „Glinianka”, „Dzika zwierzyna”, „Drapieżniki”, „Łowisko”. The game has no birch
  and no rock spires, so the grove is of beeches and the field of rocks is of large boulders. „Postaw”
  lists single kinds under the game's names (buildings with their level, professions, vehicles, „Drogowskaz”,
  animal names as the game's minimap filter has them; „Skrzynia” under „Inne”).
- A tile is a thumbnail and a label, three per row. Choosing one puts it first in „Ostatnie” (four
  entries, kept per tool, per session).
- Search „Szukaj: las, ruda, ryby” matches the label, everyday words and the original graphic name,
  across all categories; while it has text no chip is pressed. No hit: „Nic nie pasuje do „…”. Spróbuj
  krótszego słowa.”

### Options

„Rozsiej”:
- „Rozmiar pędzla”, 1 to 25 cells, default 7.
- „Gęstość”, 1 to 5, default 3, with the word beside the number: 1 and 2 „rzadko”, 3 „średnio”, 4 and 5
  „gęsto”.
- „Tylko tam, gdzie to rośnie”, on by default: the brush skips ground the kind does not take (rock,
  snow, ice, a steep slope). Off, only the hard rules stay (land things never on water, fish never on
  land).
- „Skład”: one chip per kind of the preset, all on; at least one stays on. Hidden for a one-kind preset.
- At the cursor: the brush outline and „około 5 drzew”, the expected count of one click; during a
  stroke the objects appear as ghosts and the label counts them.

„Postaw”:
- „Właściciel”, only for kinds that can have one (buildings, people, vehicles, signposts, walls and
  gates; a wall or gate may stay „niczyje”, a unit may not): „niczyje” (default for walls and gates) and
  one chip per player with the
  script number on the player's colour, the name in the tooltip. The choice is sticky, so the ghost
  under the cursor carries the owner's colour and ring.
- „Ilość” for deposits and shoals. A deposit offers the levels its kind has (the format's object
  level, MAP-FORMAT.md "Terrain document"), each shown with the amount the game's content gives it
  („Ilość: Żelazo, poziom 3”). A shoal takes 1 to 30 fish (MAP-FORMAT.md `fish`), default 10.
- The same object level under its own word for the other kinds that have one: „Wzrost” for a
  growing object (a tree, a bush, mushrooms, herbs, a crop), a select of the states the kind has
  from the youngest to the grown one, default the grown one; „Zawartość skrzyni” for a chest, a
  select of the contents types (1 to 96) under the editor's names with the number first; „Ile sztuk”
  for a pile of goods, 1 to 5. A kind with one state shows no field. „Rozsiej” places grown plants and
  has the switch „Różny wiek”, off by default, which draws each plant's state by the stroke's seed.
- „Ile zwierząt w stadzie”: 1 to 20, default 4.
- For „Budynki i ludzie”: while the chosen player has no start, „gracz 3 (Kupcy z południa) nie ma
  startu. Postaw start”, which opens Gracze with that start armed (one line, so a roster of many
  players without a start leaves the options their room); with no players at all, „Nie ma jeszcze
  graczy, a budynek, człowiek, wehikuł i drogowskaz muszą mieć właściciela. Otwórz etap Gracze”. A
  closed player is not offered as an owner: the match creates nothing of it.

### Refusal

An invalid spot refuses at the cursor and places nothing; no Check row is written. The ghost (or the
brush outline) turns red with a cross, the reason is drawn under it and replaces the left-button text
of the status bar: „ryby tylko na wodzie”, „statek tylko na wodzie”, „drzewa nie rosną na skale / na
śniegu / w wodzie / na stromym zboczu”, „tu nie da się budować”, „tu nie da się dojść”, „to miejsce
jest zajęte”, „poza mapą”, „na mapie jest już 500 ławic” (the format's limit, MAP-FORMAT.md `fish`). A stroke that placed nothing ends with the toast „Nic tu nie stanęło:
(reason).” A move or a paste onto a refused spot is not carried out.

### Selection and properties („Zaznacz”)

- „Zaznaczaj”: „wszystko” (default) or one category. The rectangle takes only that kind, so a forest
  does not get in the way of deposits. The rectangle is a screen rectangle, as in Terrain.
- One object: title with the kind; „Rodzaj” (a kind of the same family); „Właściciel” chips; the
  „Ilość” (a deposit's level or a shoal's count) or the herd size; „Pozycja (hexy)” x and y, typed values snap to the nearest node; „Grupy” as
  links into Reguły, or „W żadnej grupie. Do grupy dodasz go w etapie Reguły, w zakładce Grupy.”;
  „Używają go reguły”, up to six links `#n „name”` that open the rule and leave the trail „Wróć do:
  Obiekty”, which restores the selection. A person also has „Rodzina” with „Małżonek” and „Dziecko
  kobiety” (the placed families of the map format); a building has „Zapasy w budynku” (good, amount,
  „Usuń”, „Dodaj towar…”) and „Oferty handlowe” (section 5 "Oferty handlowe": the same rows, edited
  here for this building). A plant, a chest and a pile of goods have the level field of "Options".
- A converted building or person of the script's player 20 (MAP-FORMAT.md `seat: 'wild'`) shows the
  owner chip „20 dzikie”, which no other object offers. It can be given to a player and not given
  back.
- What the format stores about a unit and no field here edits stays with the unit through every
  move, copy and paste: a person's home and workplace, crew place in a vehicle, experience, behaviour
  and gathered good, an animal's behaviour, a vehicle's load. A unit that carries any of them shows
  one read-only line under its properties, „Z mapy: dom i praca, doświadczenie, zachowanie”, naming
  which. No field edits them in the first version.
- Several objects: „Zaznaczono 14 obiektów”, the count per kind, „Właściciel wszystkich” when every one
  can have an owner, the groups they are in.
- Actions: „Kopiuj”, „Wklej” (the ghost follows the cursor, a click pastes, repeated until Esc),
  „Usuń”, „Odznacz”. The clipboard lives in the editor session and works across maps.
- Moving, deleting or erasing something a rule's group holds asks first: „Usunąć obiekty z grup?” with
  one line per group („Grupa „Straż wioski”: 1 z zaznaczonych, używa jej 12 reguł”) and the buttons
  „Anuluj”, „Tylko te spoza grup”, „Usuń wszystkie” or „Przenieś wszystkie”. A moved member takes its
  group entry along; a deleted one leaves the group.
- Deleting or erasing units also names, with counts, the links other units lose to them (a home, a
  workplace, a family, a crew) and the trade offers of a group of buildings left without a building,
  which go with them; where only these are lost the question reads „Usunąć obiekty z ich powiązaniami?”
  without „Tylko te spoza grup”.
- The game seats in a vehicle only people of its owner, so an owner change leaves out the crew ties it
  breaks, in the same undo step; a line under „Właściciel” of a vehicle with a crew, or of a person in
  one, says so before.
- An owner change keeps what the unit is: a person's and a vehicle's tribe and a building's record stay,
  also when the new owner plays another tribe.

### Eraser, find, count line

- „Gumka”: „Co usuwa gumka” chips „Wszystko” (default) and the eight categories; „Rozmiar gumki” 1 to 25,
  default 5. Marked objects turn red with a cross until the button is released.
- „Znajdź na mapie…”: a list with „Cała kategoria” (categories present) and „Jeden rodzaj” (kinds present
  with counts). Choosing one centres the first hit with a white ring and shows „Poprzedni”, „2 z 9”,
  „Następny”. Finding does not change the tool or the selection.
- Count line, the stage summary: „Na mapie: 163 drzewa, 26 skał, 13 złóż, 28 zwierząt, 7 ławic, 35
  budynków i ludzi.” On an empty map „Na mapie: 0 drzew, 0 złóż, 0 zwierząt.” Animals count heads, not
  herds.
- The view does not hold what a closed seat owns (section 5 "Zamknięty gracz"), so this stage can
  neither select, find nor erase it, and the count line leaves it out. A dashed line under the count
  says so while such things exist: „Ukryte: 27 obiektów zamkniętego gracza 2. Gra ich nie tworzy.
  Otwórz etap Gracze”, the last words a link. „Zajęte hexy” and the hex line do not see them either.

### Stored in the map versus the session

Map: every object with kind, node, owner where the kind has one, the object level (a deposit's
amount, a plant's growth, a chest's contents, a pile's count) and a shoal's count;
each animal of a herd as its own unit; family links, building stock, a building's trade offers. Session only: tool, category,
chosen kind and preset, brush sizes, density, the two switches and filters, sticky owner and amounts,
recent row, clipboard, selection, find position.

### What the mockup fakes

- There is no „Efekty” and no „Inne” category; chests sit under „Budynki i ludzie” and take an owner. Walls and gates
  are not offered.
- Objects are plain marks (one shape per category), not sprites; thumbnails are dashed boxes. Marks
  never shrink under 7 px so forests stay visible, which the real renderer does not need.
- The catalogue is a short list; search words stand in for the original graphic names.
- Where a kind may stand is a few rules on the placeholder ground kinds; real rules come from the
  ground's walking and building flags and the object's footprint. Footprints are not drawn by
  default; the view layer „Zajęte hexy” shows them (section 2 "View layers"), in the mockup with shapes
  invented per kind.
- The density numbers and the estimate are invented; a herd is one mark with a number.
- „Ilość” is one number 1 to 9999 (default 200) for deposits and shoals alike; the editor offers a
  deposit's levels and a shoal's 1 to 30.
- Group membership is matched by position; the real format links by identifier.
- Family links and building stock are stored but nothing checks them (for example that the spouse is
  an adult of the other sex). Rotating a pasted set, object variants and sizes are not shown.
- „Wzrost” is four invented states on every tree, „Zawartość skrzyni” five invented contents; a pile
  of goods, „Różny wiek”, the chip „20 dzikie” and the line „Z mapy: …” are not shown. A building's
  „Oferty handlowe” are kept on the building and are not the list the Players stage shows.

## 5. Gracze

**Purpose.** Say who plays, as what, and where each player starts: the roster, each start with what it
holds, teams and attitudes, the room's default settings, and for a veteran the computer plan.

**Layout.** Side layout with the Check panel width (420 px). Top to bottom: title, the line „Jak kończy
się gra: {choice}” with the link „Zmień w Regułach” (opens Reguły on the ending block and leaves „Wróć do: Gracze” in the trail), three tabs
„Gracze i starty”, „Drużyny i stosunki”, „Ustawienia pokoju”, then the scrolling body. Two tables take
the wide layout with the map as a pane: „Plan komputera (dla wprawnych)” and „Porównanie startów”.
Each has „Wróć do listy graczy” (primary) and the pane button (`M`). Entering the stage turns the view
layer „Okolice startów” on; leaving restores the layer that was on before.

### Gracze i starty

**Empty state.** One question, „Ilu graczy?”, with five tiles: 2, 3, 4, 6, 8. One click creates that
many players with lobby colours (one undo step „dodanie graczy (4)”), arms „Postaw start” for the
lowest number and dismisses the stage hint. Nothing on this screen names a player before one exists.

**Player row** (one per player, in number order). A row is selectable; the selected row has a gold
edge and its start is ringed on the map.

| Control | Default | Behaviour |
| --- | --- | --- |
| Number on the lobby colour | lowest free number from 0 | The script number. Never editable. Click selects the row and centres the map on the start. Tooltip gives the lobby colour name |
| Kolor | the first of the ten lobby colours no other player has | A select of the ten lobby colours by the lobby's names; a colour another player has is offered and swaps the two players' colours in one undo step |
| Name field | empty, placeholder „{colour} (bez nazwy)” | Free text, a text of the strings document in the required language, translated in Teksty i pliki („Nazwa gracza”). Empty means the player is shown by its colour name everywhere („gracz 2 (czerwony)”) |
| Start state | „Postaw start” (primary button) | Arms placement; while armed the button reads „Kliknij na mapie…” and is pressed, a second click disarms. When set it reads „✓ start 60, 68” (hexes) and a click centres the map on it |
| Remove (x) | | Deletes the player; see "Deleting" |
| Plemię | „Wiking” | The game's five civilizations. On a Potyczka a note under the select says the room lets a person play the seat as any other civilization, as it does today, so the tribe is only the room's starting pick. A converted seat of a monster tribe shows its tribe and cannot be changed |
| Sterowanie | Potyczka: „Wybiera pokój”. Scenariusz: number 0 „Człowiek”, others „Komputer” | Potyczka offers „Wybiera pokój”, „Komputer”, „AI mapy”, „Zamknięte” („Człowiek” has no meaning there). Scenariusz offers „Człowiek”, „Komputer”, „AI mapy”, „Zamknięte” and keeps exactly one „Człowiek”: choosing it for another player turns the former one over to the computer in the same undo step, keeping its plan, so it reads „Komputer”, or „AI mapy” when it has a plan; a note with „Cofnij” says so. MAP-FORMAT.md "Seats and the lobby" says how each is written and what the game's lobby shows for it („Komputer” there reads „AI mapy”, the lobby's name for a seat no person takes). „AI mapy” is „Komputer” with a plan; choosing it opens „Plan komputera”. „Zamknięte” is "Zamknięty gracz" below. Each option carries a detail with what the lobby shows for it, and under the selected row a sentence says who can take the player and how the lobby shows it, in the lobby's words |
| Drużyna | „bez drużyny” | „Drużyna 1” to „Drużyna 8” |

Under the list: „Dodaj gracza” (takes the lowest free number, arms its start; disabled at 16 players,
with the reason beside it: numbers 0 to 15),
„Porównanie startów”, and a count line („Bez miejsca startu: 2 graczy. Takiej mapy gra jeszcze nie
wczyta.”), which names what is wrong and never asks for a step the stage has no control for. On a
Scenariusz without a „Człowiek” (a closed one counts as none) it adds a standing „Żaden gracz nie ma
sterowania „Człowiek”: scenariusz potrzebuje jednego.” While placing starts, kits and deleting a
player are not built, the stage's „w budowie” card under the list says so and where a player starts
meanwhile. It counts the players a person may take that own no unit: only those block play
(MAP-FORMAT.md "Validation" stage 10). With a closed player on the map the line adds „W grze: 3 graczy,
1 zamknięty.” A computer player without a unit is a warning, and so is a person's
seat without a headquarters on a Potyczka; on a Scenariusz a start of people only is normal.

**Zamknięty gracz.** The author closes a player by choosing „Zamknięte” in „Sterowanie” (MAP-FORMAT.md
"Seats and the lobby": `type: 'none'`), one undo step „sterowanie gracza 2”. A closed player is not
in the match: the game creates none of its units, and the lobby does not list it. Closing deletes
nothing. The player keeps its number, colour, name, tribe, team, attitudes, start, kit, papers,
bans, offers and plan, and rules keep naming it; choosing another control brings all of it back.

- *In the list.* The row has a dashed edge, the number on its colour is crossed by a dark slash
  inside a dashed outline, and the start state reads „start 168, 184 · ukryty” (a click still
  centres the map there) or „bez startu”. A line across the row says it in words: „Zamknięty: nie ma
  go w grze ani w lobby. Ma na mapie: 27 budynków i ludzi. Nic z tego nie powstaje i nie widać tego
  na mapie.” A closed player without a start is not counted as missing one.
- *On the map.* The editor's world is the match's world, so nothing a closed player owns is in the
  view, in any stage. The Players stage therefore says what exists: the row's count, and the start
  itself as a hollow dashed circle with the number and the label „Start: 2 czerwony (zamknięty)”,
  without a start surroundings ring. The mark is the stage's own, like every start mark.
- *In the detail.* A parchment note first: „Ten gracz jest zamknięty. Nie ma go w grze ani w lobby i
  pokój nie może go otworzyć. Ma na mapie: 27 budynków i ludzi. Nic z tego nie powstaje w grze, więc
  widok mapy też tego nie pokazuje. Start, zestaw, stosunki i reguły zostają zapisane i wracają, gdy
  go otworzysz.” with „Otwórz gracza (Komputer)”, which names and restores the control the player
  had. Closing writes `type: 'none'` and leaves the seat's lobby row and plan in place; reopening
  gives back only the type, the one the player had when closed this session or else the computer's,
  and the button reads the control that type makes with the kept row and plan (MAP-FORMAT.md "Seats and
  the lobby").
  „Przestaw na mapie” and „Postaw start” are disabled with the tooltip „Najpierw otwórz gracza:
  zamkniętego nie widać na mapie”; kit, people, buildings, stock, papers, bans and offers stay
  editable, since they are data.
- *What the lobby may change.* Nothing. A closed player has no row in the lobby, so a room can
  neither seat a person there nor set a computer. That is the difference from „Wybiera pokój”, where
  the room may leave the seat empty („Brak”) and may also fill it; the note under the control select
  of a Potyczka says „Zamknięte wyłącza gracza na stałe. Żeby zdecydował pokój, wybierz „Wybiera
  pokój”.” The player count the game shows for the map leaves closed players out.
- *Elsewhere.* „Drużyny i stosunki” keeps the player with the tag „zamknięty”; its team and
  attitudes stay editable. Obiekty says how much is hidden (section 4). Sprawdzenie gets two „Warto
  sprawdzić” rows, each with „Pokaż gracza”: „Gracz 2 (czerwony) jest zamknięty, a ma na mapie: 27
  budynków i ludzi. Nic z tego nie powstanie w grze.” and „Gracz 2 (czerwony) jest zamknięty, a
  używa go 5 reguł. Te reguły nie znajdą jego ludzi ani budynków.” A map on which every player a
  person may take is closed blocks play through the Playable stage's own row.

**Deleting.** Numbers never change. A deleted number leaves a dashed gap row „Numer 1 jest wolny.
Numery się nie zmieniają.” between its neighbours, and the next added player fills the lowest gap. It
removes the player's units, walls and gates with it, the links other units hold to them, the trade
offers of the groups its buildings leave without a building, its papers, bans and plan, and its name
where nothing else names it; the add-ons leave it out as Dodatki would (a siege target goes, the siege
goes off with its stronghold or last target). A player that holds nothing but its row goes at once,
with „Cofnij” in the toast; any other asks first in a dialog that names, with counts, what goes,
lists up to 8 of the rules that use the player and the rest as a count, says those fields become
empty and keep the game from loading the map until they are filled, and that the rule list shows
them under the filter „Do uzupełnienia”; it says when no player a person can take is left, and offers
„Anuluj” and „Usuń gracza”. An undo or redo under the dialog closes it. The toast after the deletion
carries „Pokaż reguły do uzupełnienia (N)” beside „Cofnij”, and while any rule holds an empty field a
line under the list says how many, with the same link, which opens Reguły filtered and leaves the way
back. Attitudes of the player are removed with it. One undo step.

**Start detail** (selected player, under the list). For its edits a start is the player's first
headquarters and the player's units within the start's surroundings (`START_SURROUNDINGS_HEXES`, the
radius „Okolice startów” draws, in `packages/editor/src/players/`) that no group holds and no line of
the script names (a family link, a home or workplace, a crew). The headquarters is part of the start
even when a group holds it, and a move keeps it in its group. A kit change, „Przestaw” and „Skopiuj
start innym graczom” touch only those; everything else of the player stays where it is, and a line
beside the controls says so („12 jednostek gracza poza startem zostaje na miejscu…”). A player without
a headquarters has no start to move or give another kit: the detail says so and offers „Postaw start”,
which places a kit and leaves the player's units where they are. A kit always places a headquarters; a
scenario player of people only is made by removing it from „Budynki” or by placing people in Obiekty.
(MAP-FORMAT.md "Places, groups, units" keeps the game's own start, the first unit where a player has no
headquarters, which decides whether the game loads the map.)

- Position line „Pozycja: 60, 68 (hexy)” with „Przestaw na mapie”, or „Jeszcze bez miejsca na mapie.”
  with „Postaw start”. „Przestaw” moves the start's units by the headquarters' offset.
- „Zestaw”: segmented „Skromny”, „Zwykły” (default), „Bogaty”. Choosing one replaces the start's people,
  buildings and stock. A kit is a row of the data table `packages/editor/src/players/kits.ts`: the
  headquarters' stock and the people of one shipped skirmish map's start, translated per tribe by
  building and job slug. Source basis: „Zwykły” is seat 0's start of `magiczny_las`; „Skromny” and
  „Bogaty” are the seat-0 starts with the fewest and the most units among the shipped multiplayer maps
  that start at a headquarters with its people round it; the table names each source map. The kit is not stored: on
  reload the editor shows the kit whose units the start matches, else no segment and „Zestaw zmieniony
  ręcznie”. Any manual change shows the same note; the footprint keeps the size of the last chosen kit.
  A start that holds buildings besides the headquarters, or reads „Zestaw zmieniony ręcznie”, is
  replaced only after „Zastąpić start zestawem?” names its buildings and people („Start ma 6 budynków
  poza kwaterą główną i 19 osób.”); one undo step either way.
- Rules whose conditions count or find the player's units without a group (a group field set to
  „bez grupy” on a line for this player or for none) count a start's units, so a line under the kit
  says so with their count and links the first with the trail back: „3 reguły liczą jednostki tego
  gracza bez grupy, więc zmiana startu zmienia to, co liczą. Pierwsza z nich: #12 …”. The removal of
  the headquarters and the kit's question repeat the line.
- Placing a kit puts its headquarters on the clicked node and its people in rings round it: each on the
  nearest free node that can hold it, searching outward ring by ring, so the kits of two starts 36 hexes
  apart never mix. Every unit of the map that stays keeps its ground, those of a closed player included.
  A building the edit places moves only a unit of the start being edited from under its walls or door;
  over any other unit, another player's or one of this player's outside the start, the edit refuses
  and names it.
  Stock is the headquarters' stock („Zapasy”); people added in „Ludzie” stand at the next free nodes
  around the headquarters.
- „Ludzie”, „Zapasy”: one row per profession or good with the game's name and icon, a stepper
  (minus, number field, plus; people 0 to 99 in steps of 1, stock 0 to 999 in steps of 5; 0 removes
  the row) and a select „Dodaj zawód…” / „Dodaj towar…” that lists what is not there yet.
- „Budynki”: a list, the first entry „Kwatera główna” („w środku startu”); every entry has a remove
  button, and removing the headquarters asks first, naming the goods of its stock that go („126
  towarów z magazynu kwatery znika.”), the groups it leaves empty and the lines that name it, then
  leaves the player without a start; „Dodaj budynek…” adds one (the same building
  may be added twice).
- „Papiery” (MAP-FORMAT.md `start.papers`, the game's word for them): the papers the player holds from
  the first tick, a list in the order the game hands them out, at most 100 a player. A row is the
  paper under the game's own name with a remove button; „Dodaj papier…” offers the three kinds the
  game acts on: „Umieść wybrany przez ciebie budynek”, „Umieść budynek…” and „Umieść budynek i
  zapełnij jego skład…”. The last two put a building select into the row, so it reads „Umieść
  [Studnia]” or „Umieść [Dom (poziom 1)] i zapełnij jego skład”. The other four kinds (the game's
  „Prolongata” and the three „Zezwolenie na …”) are entries the game lists and never uses; a
  converted map keeps them as rows with „z przekonwertowanej mapy; gra pokazuje ten papier i nic z
  nim nie robi”, removable, never offered. A note says a room can switch papers off with its
  „Papiery” setting. Undo name „papier na start: gracz 0”.
- „Zakazy mapy” (MAP-FORMAT.md `start.permissions`; the Knowledge window's word): what the map forbids
  this player until a rule lifts it. A map ban names a profession the player's people cannot learn,
  a building the player cannot put up, or a product the player's workshops cannot make. It is not
  about maps or sub-maps. Three rows of chips, „Zawody”, „Budynki”, „Wyroby”, each chip a thing with
  an x; „Dodaj zakaz…” is one select grouped by the three kinds, listing what of the player's tribe a
  ban acts on and is not banned yet: the trades a settler takes up (no life stages, heroes, animals or
  vehicles), the buildings, the goods made or gathered; two records of one name carry their key. The editor writes each ban for the player's tribe with `allowed: false`;
  when a room lets a person play the seat as another civilization, the game moves the seat's rows to
  that civilization. A converted map's rows for another tribe show the tribe after the name („Koszary
  [plemię: Frank]”), and its `allowed: true` rows are kept and shown as one folded line („Wiersze
  „dozwolone” z mapy: 12”), since they forbid nothing. The note under the list counts the rules that
  lift one of this player's bans („zdejmij zakaz mapy”, RULES.md R29, R30, R42), the same thing for
  the same tribe, and links to them. A tribe change moves the bans to the new tribe, and a line beside
  the tribe says how many moved and how many rules, naming the old tribe, no longer lift them. Undo
  names „zakaz mapy: gracz 0”, „zdjęcie zakazu mapy: gracz 0”.
- „Skopiuj start innym graczom”: replaces every other player's start people, buildings and stock with
  a copy of this start, round that player's headquarters, and gives the player's papers and bans; never
  the position and never trade offers; a player without a headquarters takes the papers and bans alone.
  When another player has a start, „Zastąpić starty innych graczy?” lists each one with what goes
  („gracz 1 (czerwony): 3 budynki poza kwaterą główną i 12 osób.”). One undo step; the toast counts the
  players who took a kit apart from those who took the papers and bans alone.
- „Oferty handlowe” (MAP-FORMAT.md `trades` of a buildings group; the game's word in the trade window):
  the format knows no agreement between two players. An offer belongs to a building: a merchant who
  comes there gives N of one good and gets M of another, and the game lets every player trade there
  who is on friendly terms with the owner in both directions. The block lists the offers of the
  player's buildings, each a card: the building's name, then „kupiec oddaje [10] × [Drewno]” and „i
  dostaje [2] × [Żelazo]”, amounts 1 to 999, and a remove button. „Dodaj ofertę w budynku…” picks
  one of the player's buildings. A building in no group gets a buildings group of its own with its
  first offer, named after the building; in a group, the offers are the group's and the card says
  „Te oferty ma cała grupa „Faktoria” (3 budynki).” The game trades only at buildings of players a
  computer runs: for „Komputer” and „AI mapy” the note explains who may trade and that the computer
  refills the offered good; for any other control it says „Gra handluje tylko w budynkach graczy,
  którymi steruje komputer. Przy sterowaniu „Człowiek” te oferty nie działają.” and Sprawdzenie
  lists one „Warto sprawdzić” row. A map holds at most 60 offers, the number the game registers; the
  note shows the count and the add control is disabled at the limit. Undo name „oferta handlowa:
  gracz 1”.
- „Dla wprawnych”, a closed disclosure that opens by itself when one of its switches is on: „Nie
  odpada z gry” (`neverDies`: the game does not count the player as defeated and leaves it out of
  the rivals to defeat) and „Ukryty na liście graczy” (`hideInMenu`, and the seat in `lobby.hidden`
  on a map with a lobby table: the map card and the lobby do not list it; disabled on a Scenariusz,
  whose players nobody picks in a lobby, with that reason beside it). Each tooltip gives the script
  key.
- „Komputer”: for „Komputer” and „AI mapy” a note that the control alone is enough and the button
  „Plan komputera (dla wprawnych)”; for other controls a line saying why the plan is not offered.

**Placing a start (armed state).** The map shows the banner „Postaw start: gracz 1 (żółty). Kliknij
miejsce na mapie.” with „Anuluj”, the status line reads „Lewy: stawia start: gracz 1 (żółty)”, the
cursor is a crosshair. A ghost follows the cursor: the footprint (solid hexagon in the player colour;
radius 3, 4 or 5 hexes for the three kits) and the ring that should stay buildable (dashed; 12, 14,
16 hexes; footprint radii and rings are editor design values in `kits.ts`), with the label „Start: 1 żółty · 164, 68” beside the pointer, kept inside the view at every zoom. While
a start is placed, a thin red line runs 36 hexes round every other start: no start stands closer. The
legend explains each ring the stage draws. A click places the start (undo step
„start gracza 1”) and arms the next player without a start; after the last one the tool disarms and a
toast says „Wszyscy gracze mają już miejsce startu.” Moving an existing start („Przestaw”) places
once and disarms. Esc, right click, „Anuluj”, a tab change or a stage change disarm.

**Error state.** Where the ground cannot hold the kit the ghost is red with a cross, its label and
the status line give the reason, and a click places nothing and repeats the reason in a toast.
Reasons, the game's placement rule for the headquarters' footprint: „woda”, „za blisko brzegu mapy”,
„za blisko: Drewno” (a thing stands on or keeps clear the ground the headquarters needs, in the world or
only in the documents, as a closed player's units are: a unit by its job or building with its owner,
„za blisko: Kobieta, gracz 1 (czerwony)”, an animal by its species, a vehicle by its type, a landscape
object by the Obiekty stage's label, as the hex line names them), ground that takes no building, which is never named because a node beside rock
or water may read as meadow: „podłoże, na którym nie da się budować” under the hovered node, where the
hex line reads „tylko chodzenie”, else the part of the building that meets it, „pod ścianami kwatery
jest podłoże, na którym nie da się budować” or „margines wokół kwatery wchodzi na podłoże, na którym nie
da się budować”, and „za blisko startu, który ma gracz 0 (niebieski): mniej niż 36 hexów”. The node in
the way is ringed red while the pointer is there. The game's placement reads no
height, so there is no slope reason. The 36-hex gap is an editor design value (`MIN_START_GAP_HEXES` in
`kits.ts`). The refusal happens at the cursor, never later in Sprawdzenie.

### Drużyny i stosunki

- „Drużyny”: each player with the same team select as its row. The format has no team field: a team
  is written as „przyjazny” in both directions between its members (MAP-FORMAT.md `relations`), and the
  game shows teams from those relations. The room cannot regroup a map's teams, so there is no switch
  for it.
- „Stosunki” exists only on a Scenariusz; a Potyczka shows one explaining line. A grid (rows: who;
  columns: toward whom) of 32 px cells: „P” on a round light-green cell, „N” on a dashed cell, „W” on a
  square red cell, so the three differ by letter and outline as well as colour. Default „wrogi”, which
  the editor writes for every pair (a pair with no row would start neutral); players of one team are
  „przyjazny”, and their pair keeps its attitudes and locks, so an ally may be locked: any other
  attitude breaks the team up. A line beside the control that made the change names each team it
  formed or broke up and says when the teams took other numbers, on this tab and in the row's team
  select. The headers stay in view while the grid scrolls, row names take the room the cells leave,
  and the grid is one tab stop walked with the arrows. A click on a cell selects the pair and brings
  its editor into view. On a Potyczka the editor writes „wrogi” between players of different teams and
  shows no grid.
- Pair editor under the grid: three buttons „przyjazny”, „neutralny”, „wrogi” and the switch „w obie
  strony”, on by default. On: one choice writes both directions. Off: two rows („0 wobec 2”, „2 wobec
  0”). Turning it back on copies the first direction onto the second.
- „Blokady tej pary” under the pair editor (MAP-FORMAT.md `relationLocks`), a closed disclosure with the
  count of locks that are on: „Gracze nie mogą zmienić tego stosunku” (`notChangeable`; the game's
  diplomacy window then says „Zmiana zablokowana przez scenariusz”, and a rule can still change the
  attitude), „Ukryj tę parę w oknie Dyplomacja” (`hide`) and „Bez przycisków stosunku”
  (`hideDetails`). A lock belongs to the pair, whatever „w obie strony” says, and the tooltip gives
  its script key. A converted `noFirstSeenMessage` row, which the game does not read, is kept and
  shown as a fourth line without a switch. Scenariusz only, as the grid; a converted Potyczka keeps
  its locks unseen. Undo name „blokada stosunku graczy 0 i 1”.

### Ustawienia pokoju

One row, „Złoża”, the only room setting a map presets (SPEC "Players"; MAP-FORMAT.md
`listing.roomDefaults`): a select with the lobby's option texts ×2, ×3, ×5 and „Wybiera pokój”
(the default, which stores nothing). A line under it says that the room chooses every other setting
(„Mapa”, „Mgła wojny”, „Rozwój zawodów” and the rest) and that the map cannot lock any of them.
On a Potyczka a switch „Kolory z mapy” stands above the row (MAP-FORMAT.md `lobby.fixedColours`): on, the
room's colour pickers are locked and every player keeps the colour of its row. Off by default; the
line under it says what the switch does now.

### Plan komputera (dla wprawnych)

Wide layout, one player at a time (a select switches between computer-run players). Left column,
„Przełączniki gracza”: switches „Wyłącz plan i komputer” and „Wyłącz komputer”; seven chips under „Co
komputer robi sam” (surowce, drogowskazy, domy, budowa, rozbudowa, wojsko, drogi; pressed means it
runs; disabled while the computer is off); numbers „Do ilu ludzi dąży” (80, 0 to 999) and „Najwyżej
ludzi (0: bez limitu)”; select „Gdzie stoją wolni żołnierze” (an area, default „w środku osady”); a
note on signals with the count of rules that send one to this player. Right column: „Nazwane warunki”
(each has a name field and one sentence; a line says how many plan lines use it and, for the two
range conditions, „gra sprawdza ten warunek co 50 s, zasięg bez brzegu”) and „Zadania” (sentences
starting „dopóki” or „gdy”; defend and attack show „udział: 33% wolnych żołnierzy…” computed from the
weights). Sentences, slots, optional chips, the slot popovers and the picker („Dodaj warunek”, „Dodaj
zadanie”) are the Rules stage's own components with a second sentence table. A task picks its
condition by name from a list that always holds „zawsze” and „nigdy”. Renaming a condition renames it
in every line; removing one leaves empty slots, which block play until filled. A line the editor cannot read stays as raw text with a
warning. „Oryginalne nazwy” prints the script keyword under each line.

A condition's name is the first slot of its line, a popover with the name and „Bez nazwy”; a
condition without a name reads „warunek 13”, numbered from one by the slot the game knows it by, which
moving or removing other conditions leaves as it is; a signal pick that gives conditions other numbers
says which in a toast with „Cofnij”. Under a task the condition it waits for reads in words, a link to
that condition; under a condition „Używa go 6 wierszy planu” opens the list of those lines, each a link,
and the trail leads back.
A combination of „spełnione są wszystkie” or „spełniony jest co najmniej jeden” offers „+ warunek” up to the
game's ten; a condition a delay counts from is not removed, and the refusal beside „Dodaj warunek” names
the delay. Picking a signal moves the condition to the signal's slot (RULES.md section 6), and „Nowy
sygnał” makes one in the same step. A seat a person plays has no plan: its detail says the map keeps the
plan it holds unchanged. A „Komputer” seat opens a blank plan with a line that its first change writes
the plan and the control then reads „AI mapy”. Without an area „Gdzie stoją wolni żołnierze” reads „w środku
osady”, or „tam, gdzie postawi je komputer” while the computer runs its army (MAP-FORMAT.md "Computer
seats"). A number past the plan's
offered range is taken on a second „Gotowe”. The map pane draws the places the plan names, and a place
slot's „Wskaż na mapie nowy obszar” picks a new one there. „Do uzupełnienia: 2 pola” stands under the
header while a field is empty, with „Pokaż pierwsze”; the „Blokuje grę” row of Sprawdzenie opens the
plan on that field.

### Porównanie startów

Wide layout. One row per player: chip, position, then „Ludzie” and „Budynki” (every person and
building the player has on the map, the headquarters included) and „Zapasy” (the goods in the stock of
the start's buildings, carts and ships), then
„Miejsce pod budowę” (cells), „Drzewa” (the trees a woodcutter fells for wood; the bushes, mushrooms,
herbs and wheat of the Obiekty category do not count), „Kamień” and „Złoża” (the
units „Zasoby złóż” writes, the deposits by good under the sum; each good is compared apart, never the
sum, and a seat that holds least of a good reads „Żelazo: najmniej”, one without it within the radius
„Żelazo: brak”), „Ryby” (fish), „Do najbliższego
rywala” (hexes, with the rival's number; a rival is a player in the match this one starts as an enemy
toward, reached at its headquarters or without one at its nearest building or unit, or a neutral player
with a headquarters, a pair the map stores no relation for included, reached there; an ally, a team
mate and a closed player never; the note under the table says so; measured along the walking route; where the ground joins no rival, „pieszo nie dojdzie” with the nearest one in a
straight line). Everything is measured within 30 hexes of the start (an
editor design value, `COMPARISON_RADIUS_HEXES` in `packages/editor/src/players/`). The lowest value of a column gets a
warning sign and the word „najmniej” („najbliżej” for the distance), only when it lies under 85% of the
column's middle value, its median (`MARKED_SHARE_OF_MEDIAN`, an editor design value), so 16 beside 17
marks nothing; the note under the table says the rule. A
player with units but no headquarters is measured round where its units start, as the game opens its
view: its first person on foot, else its first ship or cart (a crew aboard starts with it), else its
first building. Its position reads „start bez kwatery, 50, 50” and its „Zapasy” are the stock of all its
buildings, carts and ships. A player without any unit has the row „Bez miejsca startu.” with „Postaw
start”, a closed player „Zamknięty: nie ma go w grze.”. A click on a row
selects the player and centres the map pane on the start. The table is advice: it adds no Check row.

**Keyboard and mouse.** Tab order follows the panel top to bottom; every row control is a tab stop.
Left click on the map selects a start (or places one while armed); right click and Esc cancel the
armed state; pan and zoom as everywhere. No stage-specific letter keys.

**Stored in the map:** players with number, colour, name (a text), tribe, control (a closed player
keeps everything else), the start (the headquarters unit) and the units the kit placed, their stock,
papers, map bans, the trade offers of its buildings' groups, the two „Dla wprawnych” switches, and
the plan; attitudes per direction, teams among them as „przyjazny” both ways, and the locks of a
pair; the ore yield preset and „Kolory z mapy”. **Editor session only:** the selected
player and pair, the open tab, the armed state, „Oryginalne nazwy”, which kit a changed start came from.

**What the mockup fakes.** The ghost checks a square of placeholder cells, not the real footprint of
the buildings. Buildings and people of a start are not drawn on the map. Item icons are placeholders.
The comparison counts objects by straight distance and, on a demo map without placed objects, shows
generated numbers; the real editor measures the walking route. Team colours, the „Kolor” select and
more than four teams are not shown. The tribe select offers „Do wyboru w pokoju” on a Potyczka; the
editor offers the five civilizations with a note. Stance names in the attack task are invented (three
words); the editor uses the five of RULES.md section 6. The kit contents, footprints and rings come from
`players-data.js` and are placeholders; the editor takes kits from `kits.ts`. The plan's signal list is the Rules mock list. The mockup allows 20 players, shows ten room
settings with a „gracze mogą zmienić” switch each, and a regroup switch for teams on a Potyczka; the
editor offers 16 players, the ore yield row alone and no lock switches. Its ore yield select offers ×2,
×3, ×5 with ×3 preselected and no „Wybiera pokój”; the editor's default is „Wybiera pokój”, which
stores nothing. Papers, bans and offers pick from the mockup's short lists of buildings, professions
and goods; a ban carries no tribe; an offer names a building of the start's list by its name and
shows no group; the limit of 60 offers and the Sprawdzenie row for an offer of a person's seat are
not built. A closed player's hidden count adds the start's people and buildings to the placed
objects, and the control select carries no note. Only the placed objects leave the map, since the
start's units were never drawn. „Blokady tej pary” has no fourth line.

## 6. Reguły

**Purpose.** What happens during a match and how it ends, as sentences.

**Layout.** Wide. Header: „Oryginalne nazwy” switch (script names under every line, off) and the pane
button. Left column (40 % of the workspace, at least 380 px): the ending line, five tabs („Reguły”,
„Miejsca” with points, areas and squares, „Grupy”, „Trybuty i sygnały”, „Dodatki”), the tab's list. Right column: whatever is selected, or „Gotowe reguły” when nothing is.

### How the match ends

One line, always visible: „Jak kończy się gra”, a select, a state word and „Szczegóły” / „Zwiń” for the
detail paragraph (closed by default; it opens by itself after a change).

| Choice | On | Detail and what is written |
| --- | --- | --- |
| „Ostatni na mapie” | Potyczka, default | the game's own rule; nothing written |
| „Pokonanie rywali” | Scenariusz | one rule in a folder of that name: every other player is out, then the human player wins |
| „Towary” | both | count 1 and up (200) and a good. Potyczka: a goal table row, no rules. Scenariusz: one rule in a folder of that name, the human player wins on reaching the count |
| „Mieszkańcy” | both | count and „mieszkańców” / „żołnierzy”. Potyczka: a goal table row. Scenariusz: one rule in a folder of that name, as for „Towary” |
| „Limit czasu” | Scenariusz only | time (60:00), „wygrywa” / „przegrywa”; one rule in a folder „Limit czasu”. Not offered on a Potyczka: nobody could be named as the winner |
| „Własne reguły” | Scenariusz default | nothing written; counts the rules that give a win and those that give a defeat apart („1 reguła wygranej, 2 reguły porażki”), „Pokaż je” filters the list |

Rules for the writer: a choice that needs players writes nothing while the map has fewer than two; the
line shows „czeka na graczy” and the detail says „Najpierw dodaj graczy” with a button to Gracze. The
rule is written when the author next opens Reguły with players present, with a toast that says so.
Changing the choice or one of its numbers replaces the written folder when its rules are untouched
(toast with „Cofnij” when a folder disappears). When the author has edited them, a dialog asks: „Zostaw
jako moje reguły” (the folder stays as an ordinary one), „Usuń te reguły” or „Anuluj”. „Własne reguły”
with rules and no winning rule shows a warning mark on the line and a row in Sprawdzenie.

### Rule list

Tools in one row (they wrap under 480 px of column width): search („Szukaj: słowo, nazwa, #41”),
„Filtry”, „Dodaj regułę”, „Gotowe reguły”, „Nowy folder”. Under it a count line with „Zwiń” / „Rozwiń”
for all folders, or „Pasuje 12 z 198” with „Wyczyść filtry”.

- A row is one line up to 1800 px window width: run number, name, the short form, tags. The short form
  is first condition, arrow, first action, „+2” for the rest: „Po 10 min → stosunek ⓪ i ②: przyjazny
  +1”. A player is a colour chip with the number and no name. Every catalogue entry has a short
  sentence; the full sentence is the row's tooltip. From 1800 px a row has two lines: name and tags,
  then the full sentence. Target: 12 rule rows visible at 1366 x 768 with the ending line folded.
- Tags: repeat glyph, „cel”, „cel bez tekstu” (warning edge: the player sees nothing of the rule),
  „wył. na starcie”, „pominięta” (dashed), a warning count in a square.
- Folders are one level, sticky headers with a count and a warning count, in run order. A heading's
  pen (F2) puts its name in a field, its bin (Delete) removes the folder after a dialog while it holds
  rules, which join the folder before it (the first folder's rules join the one after it) so no
  number changes; the only folder stays. Removing the folder the ending was written into keeps its
  rules as the author's own. Undo of a rename or a removal shows the folder's heading and puts the
  keyboard on it. „Nowy folder” puts the keyboard in the new folder's name; moving rules to a folder
  says the numbers they take.
- Search matches names, sentences, goal texts, notes, script names and `#n` as one phrase, a number at
  its start only from a number's first digit; each row shows where it matched, the phrase marked. A
  seat word in any of its forms with a number, or a number with the start of a seat's name („gracz 3”,
  „gracza 3”, „3 (cyjan)”), finds the rules whose lines name that seat, the seat marked in each row;
  the forms come from the catalogue (`rules.list.seatWords`). `#41` alone opens exactly that rule, a
  bare number also matches texts.
- „Filtry” is a popover: toggles „Włączone na starcie”, „Wyłączone na starcie”, „Powtarzane”, „Cele
  misji”, „Z uwagami”, „Do uzupełnienia” (a rule with a field left empty, what an opened rule's
  „Uzupełnij” names), „Pominięte”, „Nieużywane”, and „Które używają”, a search-as-you-type field over
  players, points, areas and groups. The button shows the count of active filters.
- „Dodaj regułę” inserts after the selected rule in its folder, or at the end of the last open folder,
  and selects the name for typing.
- Ctrl + click adds a row to a bulk selection, Shift + click takes the range from the open rule. The
  count line becomes „Zaznaczono 3” with „Pomiń w grze” / „Przywróć do gry”, „Przenieś do folderu”,
  „Więcej” („Włączone na starcie”, „Wyłączone na starcie”, „Zmień gracza w polach”, „Przesuń czasy”,
  „Zamień punkt, obszar albo grupę”), „Usuń” (dialog with the lines that refer to them) and a clear button.
  „Przesuń czasy” asks in a dialog: the time conditions the selection holds, each as „#3 „Fala”: 6:30 →
  7:30” (the first eight, then „i jeszcze 4”), „Przesuń o” a time (1:00) and „później” / „wcześniej”, and
  a note under the amount while it is unreadable or would take a time before the start or past what a
  line holds, naming the time that bounds it and the most the shift may be (then „Przesuń” waits). The
  repeating rules whose interval it moves are named, and so are those whose pause stays. One undo step,
  which counts the conditions moved as its toast does („Przesunięto 2 warunki czasu o 1:00 później.”);
  its undo or redo selects the rules again instead of opening one. While the selection holds no time
  condition the entry is unavailable with the reason.

### Opened rule

- Header: `#n`, the name field, „↑” „↓” (within the folder), „Powiel”, „Usuń” (a dialog lists every
  line of other rules that refers to it: „Usuń regułę, linie zostaw” (their rule field becomes empty and
  blocks play until filled) or „Usuń regułę i te linie”).
- State row: „Włączona na starcie” (on), „Raz” / „Powtarzaj” (Raz), „Pomiń w grze” (off).
- The sentence on parchment: „Po 10 min gry: A; potem B. Raz.” A rule that is on from the start and has
  no condition reads „Na początku gry:”; a rule switched on again, by another rule or by its own
  action, keeps the exact „Od razu po włączeniu:” and „minęło 10 min, odkąd tę regułę włączono”. A
  rule „Pomiń w grze” switches nothing on, since the game plays it empty. Actions are joined with „; potem”. An
  empty rule reads „Ta reguła jeszcze nic nie robi.”
- Warnings are links. Empty required slots fold into one line „Uzupełnij: gracz, zawód, punkt”, each
  word focusing its slot; any other warning scrolls to its control, focuses it and outlines the row
  for 1.6 s. Sprawdzenie rows land the same way.
- „Warunki”: lines with typed slots. With two or more conditions a select chooses „wszystkie warunki
  naraz” (default), „którykolwiek z warunków”, „co najmniej połowa warunków”, „żaden z warunków”; with
  one it reads „Gdy:”. „Skutki”: lines run in order.
- A slot accepts only values of its kind and opens a popover: a list (search from 9 entries), a number,
  a time, or a text with a „PL” tag. Point and area lists end with „Wskaż na mapie nowy punkt” /
  „nowy obszar” (arms the map; after the click a dialog asks the name; a drag sets an area's range, a
  plain click gives 10 hexes). Square lists (weather) end with „nowy kwadrat”, picked the same way with a
  half side. Group lists hold the groups of the slot's kind, „wszyscy bez grupy (wszyscy gracze)”
  (RULES.md section 3 "Groups"; it carries a warning) and „Nowa grupa” with the line „Grupa pozwala
  potem wysłać tych ludzi dalej albo sprawdzić, czy żyją.” Page lists offer „Nowa
  strona odprawy” (opens Teksty i pliki with a trail back). A range is drawn on the map while typed.
  A place or group entry the pointer passes over lights on the map without moving it; the keyboard
  resting on one for 400 ms brings it into view, and closing the popover without a choice brings the
  view it opened with back.
  A sound list shows the sound bank's own English names („Magic Horn”), which have no translation,
  each with a play button (RULES.md section 4) that plays a clip of the group the game binds to the id;
  a group the data leaves silent has its button unavailable with the reason. One sound plays at a time
  and stops when the popover closes or the stage is left.
  A required empty slot is a gold dashed box; an optional part is a quiet „+ plemię” chip.
- One interval per repeating rule. When the rule has a time condition („co 10 min”), that line is the
  interval, written as the first line of Warunki, and no pause exists. Otherwise the pause is the last
  line of Warunki (MAP-FORMAT.md "Interval and pause" reads it back by that position), „nie częściej niż
  co [1 min]” (default 1 min when „Powtarzaj” is switched on; removable, which brings the warning
  „Powtarza się co 3 s…”). Adding a time condition removes the pause with a toast; removing the last
  time condition puts the default pause back.
- „Cele misji”: „Pokaż w celach misji” with one text in the required language, its tag „PL”, written in
  place as one undo step with the rule („tekst w celach misji”); switching it on puts the keyboard in the
  field. While it is off, a text the rule holds stays dimmed with „Gracz nie zobaczy tego tekstu, dopóki
  „Pokaż w celach misji” jest wyłączone.”, or, where another rule's „pokaż regułę w celach misji” names
  it, „Gracz zobaczy ten tekst, gdy reguła #1 „Start” pokaże go w celach misji.” Emptying the text leaves the rule without one and says so: „Gracz
  nie zobaczy już celu z tej reguły. Tekst z tłumaczeniami jest teraz w „Nieużywane” w Tekstach.” Under
  the field „Inne języki wpiszesz w Tekstach.”, and once the rule has a text „Przetłumacz w Tekstach”,
  which opens its row of „Teksty reguł”. „Notatka”: editor only.
- A text other places name too (converted maps share one text between many rules) says so under its
  field, the objective's and a text slot's alike: „Ten tekst jest też w 2 innych miejscach: zmiana
  zmieni je wszystkie.” with „Użyj osobnego tekstu”, which gives this place a copy of its own with its
  translations, one undo step („osobny tekst”); the field then writes the copy.
  „Powiązania”: which rules switch it on or off or wait for it, as links, and „Używa:” its places and groups.

### Picker

„Dodaj warunek” and „Dodaj skutek” open a wide dialog: search on top, categories left („Najczęstsze”
first, ten categories, „Wszystkie”), entries in the middle, a description pane right with the script
name. An entry row is the sentence with gaps („gracz … dostaje: … × … w punkcie …”), optional parts as
dashed chips, and one filled example under it („np. gracz 2 dostaje: 8 × Miecznik w punkcie „Plaża””).
The single-person line is not a separate entry: „ile ×” is 1. Search matches the sentence, the script
name and each entry's everyday words (`wojownik`, `co 10 minut`, `teleport`, `danina`); digits in the
query are ignored; words for the kind (`cel`, `akcja`, `warunek`) match nothing by themselves. An empty
result offers „Pokaż najczęstsze” and, when the other kind has hits, „Szukaj w skutkach (3)”, which
reopens the picker for that kind with the same query. Arrows move, Enter or a double click adds.
Entries the game does not run are absent; the foot says how many.

### Points, areas, groups, recipes

- „Miejsca”, „Grupy” and „Trybuty i sygnały” are each one scrolling list of their kinds under
  headings, a search over names and details and the add buttons over it. „Miejsca”: „Dodaj punkt”,
  „Dodaj obszar”, „Dodaj kwadrat”, rows with position, range or half side, a place without a name
  titled by where it lies, and „14 reguł” or „bez reguł”. Detail: name, x, y and range in hexes (drawn while typed), „Wskaż na mapie od nowa”, „Usuń”
  (a dialog lists the users), and „Używają go reguły”: a button „Pokaż te reguły na liście (14)” that
  filters the rule list, then one link per rule with the sentence fragment that names the place.
- „Grupy”: people, buildings, vehicles, animals, each a list. A group with nobody on the map reads
  „pusta na starcie, zapełniają ją reguły”. „Wskaż na mapie” arms member picking until Esc; „Usuń wszystkich z grupy”;
  the script number sits under „Dla wprawnych”.
- „Trybuty i sygnały”: two lists, each with „Dodaj” and „14 reguł” or „bez reguł”; a tribute without a
  name is titled by the goods its lines ask. A tribute's detail
  is its name and the form of RULES.md section 4 "Tributes and signals"; a signal's detail is its name,
  the rules that send it and the computer conditions that wait for it, as links.
- „Gotowe reguły”: the twelve recipes of RULES.md section 5, each on a card with its picture. A form, a
  live preview of the sentences, and „Utwórz reguły”, which is disabled while a required field is
  empty and lists them („Brakuje: gdzie się pojawia, dokąd idzie.”). A place field is a select plus
  „Wskaż na mapie”, the same pick as a slot. A recipe that names players shows „Najpierw dodaj graczy”
  with a button to Gracze instead of its form while the map has fewer than two. The result is ordinary
  rules in a new folder; there is no way back to the form.

### Dodatki

The „Dodatki” tab holds one form per module of `opennorthland.json` (SPEC "Rules"; RULES.md section 7
gives the fields). Six add-ons, each a row with its state and a form on the right with its own switch:
„Oblężenie” (a timeline of the first hour, then „Twierdza”, „Ataki”, „Cele ataku”, „Straż twierdzy”,
„Części dodatkowe”), „Dostawy uzbrojenia w czasie”, „Bohaterowie”, „Bez łupów po poległych”, „Start bez
wojska”, „Tryb tej mapy”. Bounds follow the game's module schema (men per launch 0 to 500, ships and
landings 0 to 5, guard 0 to 2000, crew 1 to 50, repeat from 1:00, hero size 50 to 200 %). A form keeps
its values while switched off for the editor session; the map stores an add-on only while it is on
(MAP-FORMAT.md "Modules"). „Tryb tej mapy” picks the map it is a mode of by title and stores the
map's id (MAP-FORMAT.md `listing.mode.of`). Ore yield is not here: it is the Players stage's „Ustawienia
pokoju”.

Below the add-ons: „Mapy podrzędne” with the list and „Dodaj mapę podrzędną”. Sub-maps play in
single-player only; the list says so. A row holds the sub-map's name as a field in the map's required
language (an empty name and one another sub-map carries are refused beside it), its size, „Edytuj”,
which shows it, and „Usuń”, and under them its description in the same language, which the mission
book shows when the sub-map opens no briefing page; an emptied description goes. „Usuń” asks first:
„Usunąć mapę podrzędną „…”?” names its terrain's size, its rules, briefing pages and texts, and the
rules of other maps that start it, whose field turns empty to fill in; the toast offers „Cofnij” and
those rules. „Dodaj mapę podrzędną” opens „Nowa mapa
podrzędna” with the size, ground and name of „Nowa mapa”, and the new sub-map shows at once. The top
bar's switch lists „Mapa główna”, every sub-map and „Dodaj mapę podrzędną”; switching builds the view
anew on the stage open. A sub-map's Reguły and Gracze say in place of „Jak kończy się gra” and
„Ustawienia pokoju” that the main map holds them, its Dodatki list no „Tryb tej mapy”, which is the
main map's too, and its Reguły without rules says what a sub-map starts with, whatever the kind of the
map. An undo of another map's step shows that map and
says so („Cofnięto: … (mapa podrzędna „…”)”); a step that takes the sub-map shown away, its delete
or the undo of its adding, shows the main map, which names the step, a delete with „Cofnij”.

**Session.** The bulk selection, the „Oryginalne nazwy” switch, recipe form values.

**Fakes.** „Miejsca” has no squares; „Trybuty i sygnały” is two sample lists without a form; a sound
slot has no play button; animal groups are
not listed. Group lists offer „wszyscy ludzie gracza N”, which the editor does not have. The catalogue
says „odsłoń” for revealing an area and „napis na ekranie” for an info line;
the editor says „odkryj” and „wiersz informacji” (GLOSSARY.md). 198 generated rules; value lists are short samples; three of twelve recipes; the last three
bulk actions have names only; sub-maps are a list; add-on forms store values but validate only number
bounds; the virtual list is not built (198 rows render at once).

## 7. Teksty i pliki

**Purpose.** Everything the player reads, sees and hears outside the map itself: the map's name and
description, every text a rule shows, briefing pages, and the uploaded pictures and voice recordings.
One language is required (Polish in the mockup); every other language is optional and never blocks play.

**Layout.** Wide layout, map pane closed by default („Pokaż mapę”, key M, as in Reguły). Top to bottom:
stage header, the language bar, a tab row at the Rules tab size („Mapa”, „Teksty reguł” with the count
of rule texts, „Odprawy” and „Pliki” with their counts), then the panel of the open tab. „Odprawy” is
list left (300 px, 250 px under 1500 px wide) and detail right; the other tabs are one scrolling column.

### Language bar

| Control | Label | Behaviour |
| --- | --- | --- |
| Required language | „Polski wymagany” | Not a button. The required language cannot be removed or changed in the first version. |
| Language chip | „English 10 brakuje” or „English ✓ komplet” | The language's own name as the game's settings list it. The count is the number of missing texts, the same number as the Check row and the „Tylko brakujące” list, plus the paragraphs of converted briefing pages emptied in the language. Click opens „Teksty reguł” with „Tylko brakujące” on for that language; a second click turns the filter off. The chips are one tab stop: the arrows, Home and End walk them and Delete removes the one the keyboard is on. |
| Remove (x on the chip) | tooltip „Usuń język” | With nothing translated it removes at once. Otherwise a dialog: „Zniknie 39 przetłumaczonych tekstów i przypisanie 1 nagrania lektora (pliki zostają w zakładce Pliki)”, buttons „Anuluj”, „Usuń język”. One undo step. |
| Add | „Dodaj język” | Popover listing the game's languages not yet in the map. The new language starts empty and becomes the second column. The format stores no language list: a language is part of the map once one text carries it, so an added language without any text lasts only for the editor session. Disabled when all are added. |
| Second column | „Pokaż obok:” select | „tylko Polski” or one optional language. Decides the second column in every tab. A view choice for the editor session, not an undo step and not stored in the map. |
| Fallback line | „Gdy brakuje tłumaczenia, gracz zobaczy tekst po polsku.” | Always visible. |

A text is "missing" in a language when it has text in the required language, its rule is not „Pomiń w
grze”, and the translation is empty. Counted: map name, map description, the titles and descriptions of sub-maps, the
name and detail of „Tryb tej mapy” (MAP-FORMAT.md `listing.mode`), player names, rule texts,
title and text of editor-made briefing pages. Voice recordings are never counted. The required language
is the map's `language` (MAP-FORMAT.md "Meta document"): the editor's interface language for a new map,
the first source language with texts for a converted one; the mockup shows Polish.

### Tab „Mapa”

- „Rodzaj mapy”, first on the tab: a segmented control „Potyczka” / „Scenariusz” with the kind's
  sentence from „Nowa mapa” under it and „Rodzaj niczego w edytorze nie blokuje: zmienia to, co
  edytor podpowiada.” This is where the kind is changed after the map exists; the card „Tak zobaczy
  ją gracz” beside it shows the result. Choosing the other kind opens „Zmienić rodzaj mapy na:
  Potyczka?” with two lists, „Zmieni się” and „Zostaje”, computed from the map, then „Anuluj” and
  „Zmień na: Potyczka”. One undo step, „zmiana rodzaju mapy: Potyczka”, which brings everything back.
  What a change writes (MAP-FORMAT.md "Meta document", "Seats and the lobby"):

  | | To Scenariusz | To Potyczka |
  | --- | --- | --- |
  | Lists | `listing.types` becomes `['userSinglePlayer']`: the map leaves „Multiplayer” | `['userMultiplayer', 'userSinglePlayer']` |
  | Lobby | the lobby table, the goal table and „Kolory z mapy” are removed | a lobby table is written |
  | Sterowanie | the lowest-numbered „Wybiera pokój” becomes „Człowiek”, the others „Komputer” | „Człowiek” becomes „Wybiera pokój” |
  | Stosunki | the grid appears with what the teams give: „wrogi” between teams | every pair of different teams becomes „wrogi” and its locks are removed; the dialog counts the attitudes that change |
  | Jak kończy się gra | „Ostatni na mapie” becomes „Pokonanie rywali”, a goal table row becomes the rule of the same choice | „Pokonanie rywali” becomes „Ostatni na mapie”, a „Towary” or „Mieszkańcy” rule becomes a goal table row, „Limit czasu” becomes „Ostatni na mapie”. Ending rules the author edited stay as ordinary rules, the others are removed; the dialog says which |

  „Komputer”, „AI mapy” and „Zamknięte” stay, and so do terrain, objects, players with their starts,
  teams, every rule, text, page and file. „Własne reguły” stays on both. A „Wybiera pokój” seat that
  holds a computer plan keeps it on a Scenariusz and so reads „AI mapy”; a scenario drops the listing's
  multiplayer-only mark, which would keep it from „Wolna gra”. A goods or people ending whose numbers
  nothing written holds any more becomes the eliminate ending of the new kind. The dialog opens on
  „Anuluj”.
- „Nazwa mapy”: the same value as the top bar field, 40 characters. „Opis (najwyżej 240 znaków)”:
  textarea, empty by default. Each has a language tag (PL) and, when a second language is shown, the
  same field beside it with the placeholder „brak tłumaczenia”.
- „Obraz mapy”: a file slot (see below), default „bez obrazu”. Note: the minimap is generated.
- „Autor (nazwa, którą zobaczą gracze)”: free text, 1 to 64 characters (MAP-FORMAT.md "Meta document"),
  no account or e-mail.
- „Muzyka”: the map's music piece, stored as `listing.music` (MAP-FORMAT.md "Meta document"), 0 to 38 or
  none. The game gives a piece no name, so the select lists `{number}: {name}` with the stem of the
  piece's first segment as the content names it („10: mission_viking1_standard”), and „utwór {number}”
  for a number without a segment. A play button beside the select plays the chosen piece's rendered
  track; it stops when another piece is chosen, another tab opens or the stage is left. A number the game
  gives no piece („utwór 22”) says so on a line under the select („Pod tym numerem gra nie ma utworu do
  odsłuchania.”), and so does a piece whose track could not be played. The player's own settings „Muzyka”
  (Mapa, Nacja) and „Pogoda” are not map settings and do not appear here; the map's weather is its
  weather areas (MAP-FORMAT.md `start.weather`), drawn with Teren's „Obszar pogody”, and rules.
- On a Potyczka only name, description and picture show, followed by „Potyczka nie potrzebuje więcej.”;
  author and music sit in a closed disclosure „Autor i muzyka”.
- Right column „Tak zobaczy ją gracz”: a parchment card with the picture, the generated minimap, name,
  kind, size, player count, author and description („Bez opisu. Gracz zobaczy tylko nazwę.” when empty).

### Tab „Teksty reguł”

A table of every text a rule shows: the mission objective text („Cel misji”) and every text slot of a
condition or action („Wiersz informacji”, „Opis trybutu”, „Imię postaci”), plus the players' names
(„Nazwa gracza”), the names of people groups („Imię postaci”) and the texts of the add-ons (a notice's
title and second line, a hero's name, „Dodatki: …” in „Gdzie”): the game shows them all, so none of
them may look unused. Every text, the required language included, is a record of the strings document
(MAP-FORMAT.md "Strings document"); a rule or a player holds its id. The rule editor, the player row and
this table edit the same record.

- Columns: „Gdzie” (a link such as „#6 „Wiersz informacji”” with the kind of text under it), the
  required language, the second language when one is shown.
- Cells are edited in place. A change is committed on blur or Enter as one undo step („tekst reguły”,
  „tłumaczenie tekstu”); Ctrl+Z inside a field undoes typing first. Tab and Enter move down the same
  column, Shift+Tab up. The table is not redrawn on commit, so a row never jumps away while the
  author works down the „Tylko brakujące” list.
- A missing translation has a gold bar on the cell's left edge and the placeholder „brak tłumaczenia”.
  A translation whose Polish text changed afterwards carries the tag „do sprawdzenia” for the rest of
  the editor session: the format stores no source text beside a translation (PLAN.md M0-D1 asks the
  owner whether to add one).
- „Gdzie” opens the rule with that slot focused and leaves the trail „Teksty reguł · Wróć do: Teksty i
  pliki”, which returns to the same tab, filter and search.
- Search: „Szukaj w tekstach i nazwach reguł”, over the rule number and name, the kind and both texts.
- „Tylko brakujące”: on only with a second language (disabled otherwise, tooltip „Najpierw dodaj drugi
  język”). The list then also holds the missing texts outside rules (map name, description, briefing
  pages), whose „Gdzie” links open their own tab, and the count line says how many („Brakuje 10 tekstów
  w języku angielskim, w tym 4 poza regułami”). Empty result: „Wszystko jest przetłumaczone na English.”
- „Nieużywane”: texts the game will not show: translations left by deleted rules or slots (read-only,
  with „Usuń”), texts of rules marked „Pomiń w grze”, and a converted player's short name („Krótka
  nazwa gracza”, MAP-FORMAT.md `shortName`), which the game reads nowhere and the editor writes for no
  new player. The two filters exclude each other.
- Empty state: Potyczka „Potyczka nie potrzebuje reguł, więc nie ma tu czego tłumaczyć.”; Scenariusz
  explains that texts appear by themselves and offers „Zacznij od gotowych reguł”.

### Tab „Odprawy”

- List: „Nowa strona” (primary), „Odprawa na start” (opens „Gotowe reguły” in Reguły with a trail back),
  then one row per page: name, state („strona edytora”, „brakuje tłumaczenia: English”, „z
  przekonwertowanej mapy”) and the number of rules that show it („bez reguł”). A converted page whose
  label the conversion made up, the number of a page without a title („Strona 70”) or a title repeated
  with „(2)”, shows the first rule that shows it on a line of its own under the name: „reguła #19
  „Bakshish_seenWar””, with „i inne” when more rules do. The line is shown only, never stored, and goes
  once the author names the page; „Pliki” names the page „Strona 70 (reguła #19 „Bakshish_seenWar”)”,
  and a sub-map's page after the sub-map's title.
- „Szukaj stron” above the rows lists the pages whose name, rules or words in the two shown languages
  hold every typed word, with „Pasuje 4 z 68 stron.”; the open page stays open and is not drawn
  again. The pages of a sub-map stand under a heading with the sub-map's title, after the main
  map's, and the search and the derived names cover them. The search of „Teksty
  reguł” says in its tip that the text of briefing pages is searched here.
- Page editor, one layout for every page made in the editor: page name in the header (the page's
  `label`, how rules pick the page; the player never sees it; required and unique, so a new page is
  „Strona 1”, „Strona 2” and so on; a rename travels to every rule), „Tytuł (najwyżej
  60 znaków)”, „Tekst”, „Obraz” (file slot), „Nagranie lektora” (one file slot per shown language).
  Title and text show the second language beside the first.
- Preview „Tak wygląda w księdze misji” on the game's mission book art: title and picture left, text
  right, the book's narration row playing the recording, and under the book „Lektor czyta tę stronę
  po polsku.” when a recording is set in the language the page reads in, or „Gracz czyta tę stronę po
  angielsku bez lektora.” when the page has recordings only in other languages. A PL / EN switch picks
  the preview language; a missing translation falls back to Polish, as in the game. Beside a form
  longer than the column the preview stays in view. Where the window is too narrow for the list, the
  form and the book side by side (1366 px), „Podgląd obok” beside the page's name shows the book
  beside the form in place of the list; pressed it reads „Pokaż listę stron” and brings the list
  back. The keyboard stays on the button, the form stays at the paragraph the author was in, and the
  page's name with the button stays in view while the form scrolls. A view choice of the session.
  In the preview alone a word longer than a line breaks inside its page; the game's book sets it as
  it always did.
- „Używają jej reguły”: links to each rule at its „pokaż odprawę” slot, with a trail back. With none:
  „Żadna reguła nie pokazuje tej strony, więc gracz jej nie zobaczy.”
- „Usuń”: at once when no rule shows the page; otherwise a dialog lists the rules, whose slots become
  empty and appear in Sprawdzenie under „Blokuje grę”.
- A page of a converted map keeps its own layout, and its words are the author's. Under a note that
  says so:
  - Each paragraph is a field of its own, „Tytuł” („Tytuł 2” for a further heading) or „Akapit 1”,
    „Akapit 2”, numbered within its language; the caption with the language is the field's accessible
    name. A field writes that paragraph alone, trimmed, in one undo step („tekst odprawy”, in another
    language „tłumaczenie tekstu”); the page's blocks, pictures, views, colours, alignment and
    recordings stay as they are.
  - The second language's paragraph stands beside one only where the page's own blocks say it is the
    same paragraph: between two blocks both languages surely hold as the same block (a picture, a
    view, a callback every longest common run of them matches the same way; never an empty line),
    with no such block in doubt between them, where both hold as many paragraphs of the same styles.
    In any other stretch the second language's paragraphs follow the first one's. A paragraph one
    language holds alone stays in that language's column under „Akapit 42 (po angielsku)”, the other
    side reading „tylko po angielsku: strona po polsku nie ma tego akapitu”. The editor never shows a
    pairing the page does not support.
  - Between the paragraphs a line says what the page does there: „Obraz 2 z 6” with the picture
    small, „Nagranie lektora: {nazwa pliku}”, „Widok mapy wokół hexu x 40, y 60” (or around
    the person of a group, or „Postać z grupy 7”), „Widok gry przesuwa się na hex x 40, y 60” (or
    on the people, vehicles or buildings of a group). A picture's and a recording's line
    has „Pokaż w Plikach”, which opens „Pliki” with that file's row whole in view, outlined for a
    moment and under the keyboard; the row's „Gdzie używany” leads back, since a trail leaves on its
    own stage.
  - One paragraph is one block: a text with an empty line inside is refused with a line under the
    field („Akapit nie może mieć pustej linii w środku…”). The field keeps what was typed for the
    author to mend; the line goes with the next text the field takes or with Esc, which puts the
    former text back. A single line break stays, as the page holds them.
  - An emptied paragraph stays in the page without text; the field says „pusty akapit: gracz nic tu
    nie zobaczy”, the book passes over it without changing the gaps around it, and the language's
    chip counts it as missing, so it never reads „komplet”. The chip counts every paragraph of a
    page that lacks the language too, so the count stays when the author starts its translation. A
    chip that misses only such paragraphs opens the first of them, and „Tylko brakujące” says under
    its count „3 akapity odpraw czekają na tłumaczenie po angielsku.” with „Pokaż pierwszy”, in place
    of „Wszystko jest przetłumaczone” where the table itself misses nothing.
  - A shown language the page holds no blocks in gets a line at the top: „English: tej strony nie ma
    w tym języku. Gracz zobaczy ją po polsku.” with „Zacznij tłumaczenie z układu: Polski” and, under
    it, „Do czasu przetłumaczenia gracz zobaczy puste akapity zamiast tekstu po polsku.”. The button
    in one undo step („początek tłumaczenia strony: English”) copies the blocks of the language
    the player gets, with their layout, pictures, views and the places of their recordings, and
    empties the paragraphs; the keyboard lands on the first of them.
  - A page of eight paragraphs or more has „Szukaj w akapitach tej strony”: it shows the paragraphs
    that hold every typed word in either shown language, with „Pasuje 4 z 47 akapitów.”, and nothing
    between them. The paragraphs found stay listed until the words of the search change, so an edit
    that takes the word from one leaves it in place and Tab goes on to the next field; the page list's
    search holds its pages the same way.
  - The keyboard in a paragraph turns the book to the spread that shows it, while the book reads
    that paragraph's language. Typing shows in the book a quarter of a second after the last key,
    before the paragraph is written, and only typing turns the book to the paragraph's language. Esc
    puts the stored text back; Esc in a field that holds nothing typed leaves it for
    the page's row, or for „Podgląd obok” while the list is away.
  - The page's name is editable as any page's. The preview says it is approximate only on a page
    that shows a view of the map, which the editor's book does not draw.
- „Zastąp stroną edytora” gives a converted page the editor's layout. It asks first: the dialog names
  what stays and only what this page holds of it („Zostaną: tytuł, tekst i pierwszy obraz.”), then
  lists what the page loses, each by its count: views of the map, moves of the game view, further
  pictures (a picture shown again counted again), further recordings, further headings (which become
  plain text), coloured paragraphs, centred, justified and right-aligned paragraphs („47
  wyśrodkowanych akapitów stanie przy lewej krawędzi”), a title set in several lines (joined into
  one), links to other pages; or that it loses
  nothing but its layout. It opens on „Anuluj”, and its primary button is „Zastąp stronę”. One undo
  step.
- Empty state: Potyczka says a skirmish needs no briefing; Scenariusz explains what a briefing is and
  what the two buttons do.

### Tab „Pliki”

- Two budget bars. „Pliki: 3,7 z 24,0 MiB” (the asset cap of one map, MAP-FORMAT.md "Assets"; over it the
  game refuses the map), followed by the count against the format's other cap, „Plików: 14 z 512”; at
  512 an upload is refused with „Mapa ma już 512 plików. Usuń nieużywane, żeby dodać nowy.” „Pokój: 9,8 z 32,0 MiB po kompresji. Tyle pokój wysyła graczowi, który nie ma
  mapy; ponad limit wysyła same dokumenty, bez obrazów i nagrań.” (the gzip envelope of documents and
  assets against the relay limit). Each: plain fill under 85 percent, striped gold from 85, striped red
  at 100.
- Drop area with „Dodaj plik” and the caps: a picture at most 2 MiB and 1024 px a side, stored as PNG,
  a larger one scaled down; a recording at most 1.5 MiB after conversion to Ogg Opus (about 6.5 minutes);
  the minimap is never uploaded. Under it the line „Obsługiwane pliki: obraz PNG, JPG, GIF, BMP, WEBP;
  nagranie WAV, MP3, M4A, FLAC, OGG, OPUS, WEBM.” (MAP-FORMAT.md "Recording conversion", "Picture
  conversion").
- While a recording converts, its row is already in the file table with „Konwertuję nagranie…” in
  place of its size and no actions; the stage stays usable. About a second per minute of recording; the
  first upload of a session also fetches the converter. A picture converts too fast to show the state.
- After an upload a toast states the conversion: „Nagranie zmniejszono z 4,2 do 0,6 MiB (Ogg Opus).”,
  „Obraz „przelecz.jpg” zapisano jako PNG: 1,2 MiB.” or, scaled down, „Obraz „przelecz.jpg”
  zmniejszono do 1024 × 683 px i zapisano jako PNG: 1,5 MiB.” A recording is always converted, an Ogg
  Opus file and a stereo one (mixed to mono) included. Several files picked together enter in the order
  they were picked and end with one toast, „Dodano 9 z 11 plików.”; what each became („przed konwersją
  4,2 MiB”, „zmniejszony z 3000 × 2000 px”) stays in its row for the session. Beside „Dodaj plik” a
  moving mark counts the files that convert („Konwertuję 2 pliki…”).
- Error state: a refused file adds nothing and shows, under the drop area, one line naming the file
  and its reason, one per refused file of the batch, with one „Rozumiem”; a refused replacement shows
  under the row it was for. They stay until dismissed or the next upload. The lines are scrolled into
  view, in the middle of the list and clear of the toast, with the keyboard on „Rozumiem”. One
  refused file alone also gets the toast „Nie dodano pliku „nagranie.aiff”.”, a refused replacement
  „Nie zastąpiono pliku „{nazwa}”.”, as a batch gets its count. The reasons: „Nie umiem odczytać
  pliku „nagranie.aiff”. Zapisz go jako WAV, MP3 albo FLAC.” (a picture: „…jako PNG albo JPG.”);
  „Nagranie „wstep.wav” po konwersji ma 1,8 MiB, limit to 1,5 MiB (około 6,5 minuty). Skróć je albo
  podziel.”; „Plik nie mieści się w limicie mapy: 23,8 MiB zajęte, ten ma 0,6 MiB, limit 24,0 MiB.”
- A file's name, since the map stores no file names: where it is used first, „obraz mapy”,
  „{strona}: obraz”, „{strona}: nagranie (Polski)”, with „obraz 2 z 6” where the page shows several
  pictures or plays several recordings in that language (recordings in the order the page plays
  them), so a place keeps its name when another file takes it; else the name it was uploaded under
  this session; else its kind and its number among the map's files („obraz nr 12”). Never its hash.
  A row named by its place shows the name the file was uploaded under as a second line under the
  name. A picture's
  row shows the picture small once the row is in view.
- A file added on „Pliki” takes the keyboard on its row, scrolled into view. An undo or redo of a
  step of the list (a file added, removed, put in another's place) stays on „Pliki” with the
  keyboard on the row of the file that came, or on the row in the place of one that went.
- File table: name with a kind glyph, kind, size (a recording also shows its size before conversion),
  „Gdzie używany” as links to the tab and page, then „Podgląd” or „Odtwórz” (unavailable, with the
  reason, for a file the editor holds no bytes of), „Zastąp” (keeps every use; the row says
  „Konwertuję…” meanwhile, then a toast „Zastąpiono: miejsca pliku „X” używają teraz pliku „Y”.” and
  the keyboard goes to that row), „Usuń” (asks when the file is used; the uses become empty; the
  keyboard goes to the next row itself and to none of its buttons, so a key held down removes no
  second file). „Usuń nieużywane” ends with „Usunięto 3 nieużywane pliki.”
- A file nothing uses has a gold edge and the tag „nieużywany” with „a liczy się do limitu”; a line
  under the table offers „Usuń nieużywane”. Check shows one warning for all of them.
- **File slot** (used by „Mapa” and „Odprawy”): a thumbnail or sound glyph, a select of the map's
  files of that kind with sizes, „Odtwórz” / „Pauza” for a chosen recording (the one player the
  book's narration row also drives), and „Dodaj plik”, which uploads and assigns in one undo step;
  while it converts the thumbnail says so. A refused upload shows its reason under the slot, naming
  only the kind the slot takes, until that slot is set, its „Rozumiem”, its next upload, an undo or a
  redo; each slot keeps its own. A slot that gives up a playing recording stops it, and so does
  leaving the tab or the stage. A jump to a slot (undo, redo, „Gdzie używany”) outlines it for a
  moment.

### States, keys, storage

- Selected: the open tab, the pressed language chip (filter on), the current page row, the pressed
  filters. Armed: none; this stage has no map tool, a click on the map selects as in every stage.
- Keys: M map pane, Tab / Shift+Tab / Enter in the table, Esc leaves a field or closes a popover.
- Check rows: „Dodaj krótki opis mapy na listę map.” (to do, never stops „Zagraj”) lands on the
  description field; „W języku angielskim brakuje 10 tekstów. Gracz zobaczy je po polsku.” lands on
  the filtered table with the first missing cell focused; unused files and an exceeded budget land on „Pliki”.
- Stored in the map: the kind, description, author, picture, music, every text with its translations (the
  strings document), pages, files. Only in the session: the open tab, filters,
  search, the selected page, the preview language, the upload error.
- Undo names: „zmiana rodzaju mapy: Scenariusz”, „opis mapy”, „zmiana nazwy mapy”, „tekst reguły”, „tłumaczenie tekstu”, „nowy język: X”,
  „usunięcie języka: X”, „nowa strona odprawy”, „zmiana nazwy strony odprawy”, „usunięcie strony
  odprawy”, „nowy plik”, „usunięcie pliku”, „obraz mapy”, „obraz odprawy”, „nagranie lektora”.
  A recording's „nowy plik” step lands when its conversion ends.

### What the mockup fakes or cannot show

- The file picker and drag and drop: „Dodaj plik” takes the next file of a fixed list of four (the
  third is over the picture cap on purpose). No bytes are read, converted or played.
  The conversion state, the scaled-down toast and the unreadable-file reason are not shown.
- „Podgląd”, „Odtwórz” and „Zastąp” answer with a toast. Pictures are labelled placeholders.
- One budget bar, labelled as what the room sends, against the 24 MiB asset cap; the editor shows the
  two bars above. Their 85 and 100 percent looks and the over-budget Check row cannot be reached with
  the demo files.
- English texts of the demo are a small fixed dictionary; every fifth rule text is left untranslated.
- The mission book preview places title, picture and text by eye on the spread art; the real one must
  use the game's mission book component. The preview of a converted page is not its real layout.
- The required language is fixed to Polish; choosing another required language is not designed.
- The „Mapa” tab offers „Pogoda” (Mapa, Zmienna, Zima, Wyłączona) and „Muzyka” (Mapa, Nacja) as map
  defaults, and the text kind of an info line reads „Napis na ekranie”; the editor offers the music
  piece alone and says „Wiersz informacji”.
- A change of kind turns the controls, the attitudes and a time-limit ending over and writes no
  ending rules or goal table rows; its dialog names the locks and the edited ending rules only in
  words. Sub-map titles, the mode's texts and „Krótka nazwa gracza” are not in the demo. The file
  count line stands in the one budget bar.

## 8. Sprawdzenie

**Purpose.** Whether the game will load the map, and what is worth a look. Every row leads to the
control that fixes it.

**Layout.** Side, 420 px. A stepper („Poprzedni”, „3 z 14”, „Następny”), sections, and a foot with the
export note and „Zapisz do pliku” or „Zapisz do pliku (wersja robocza)”.

| Section | Meaning |
| --- | --- |
| „Blokuje grę” | the game refuses the map: exactly MAP-FORMAT.md "Validation" stages 5 to 10 over the open documents (stages 1 to 4 hold for any map the editor opened, and a save checks them all), one row per refusal. Export gives a draft the game lists greyed out with the reason. These rows, and only these, stop „Zagraj” |
| „Warto sprawdzić” | warnings; each has „Tak ma być” |
| „Do zrobienia przed pierwszą grą” | grey steps while the map has no player yet: add players, place their starts, write a description. They stand in for the „Blokuje grę” rows the Playable stage would give, so they stop „Zagraj” too; once a player exists, a seat a person may take that owns no unit is a „Blokuje grę” row. A missing description stays a grey step and never stops „Zagraj” |
| „Zamierzone” | warnings marked as intended: dimmed, out of the count, stored in the map, with „Cofnij oznaczenie” |

- A row: the state mark, the sentence, „etap …”, a primary button named after the fix („Postaw start
  gracza 3”, „Otwórz regułę”, „Pokaż brakujące teksty”). The button opens the stage on the exact
  control: the player's row with start placement armed, the rule with the slot focused, the text table
  filtered to the missing language, the object selected and centred. A finding with nowhere to lead
  has no primary button. A click on the row itself only marks it and centres its place on the map.
- After the jump the trail reads „Sprawdzenie 4 z 14” with „Poprzedni” (Shift + F8),
  „Następny” (F8) and „Wróć do listy”; its label's tooltip is the problem's sentence. A jump by F8 or
  the trail's steps made outside Sprawdzenie also says „4 z 14: …” with the sentence in a toast, „(bez
  miejsca na mapie)” after it for a row without a place. Wherever the view moves to a problem's place,
  a ring pulses there for about 1.6 s and fades. Walking recomputes the list, so a fixed problem drops
  out and the numbers follow, the trail's too. F8 inside Sprawdzenie walks the rows without leaving.
- The walk, the stepper and „n z m” count the rows left to fix: „Zamierzone” stays in the list and out
  of the walk, as it stays out of the counts. With nothing left, F8 says so.
- Equal findings on several rules fold into one row whose sentence carries the count and noun („4
  reguły „Dźwięk w tle”: Powtarza się co 3 s…”), with „Pokaż każdą” to unfold links to each rule and
  one „Tak ma być (wszystkie)” („Cofnij oznaczenie (wszystkie)” once intended). The walk counts the row
  once and steps through its findings, „Sprawdzenie 5 z 8 · reguła 2 z 3”; the row opens while the walk
  stands on it, and a click on one of its links sets that count.
- Keyboard: after „Tak ma być” the focus goes, without scrolling, to the first button of the next row
  of the same section, the previous one if it was the last, and to the moved row's „Cofnij oznaczenie”
  only once the section is empty; „Cofnij oznaczenie” does the same within „Zamierzone”. „Wróć do
  listy” puts it on the current row's primary button.
- A computer player without a unit is a „Warto sprawdzić” row. On a Potyczka, a seat a person may take
  that has units but no headquarters is a „Warto sprawdzić” row too (the game accepts it, MAP-FORMAT.md
  "Places, groups, units"); on a Scenariusz it is no row.
- What an import of an original-format map could not carry over (section 2 "Loading an
  original-format map") are „Warto sprawdzić” rows on the copy's first opening in the window that
  loaded it, one row per kind with its count and „Tak ma być”; they are not stored with the map, so a
  later opening lists none. What it kept as text are the rows of raw lines and kept rows, which stay.
- A closed player with units or with rules that name it gives the two rows of section 5 "Zamknięty
  gracz"; a trade offer at a building of a player no computer runs gives one row (section 5 „Oferty
  handlowe”).
- Stage tabs and the status summary count the same rows as this list.

**Fakes.** Two fixed findings of the demo scenario (a steep start, no iron in reach) stand in for the
balance and reach checks. A missing start stays a grey step on demo maps after players exist; the
editor makes it a „Blokuje grę” row as soon as one player exists. Export writes nothing.
