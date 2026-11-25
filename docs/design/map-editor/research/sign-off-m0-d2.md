# Sign-off M0-D2: open points for the owner

The points still open in the shell and in the Terrain, Rules (with „Dodatki”) and Check stages
(PLAN.md M0-D2). Each row gives the question, the options, the recommended one with its reason, and
where to look. [UI.md](../UI.md) and the mockup already show the recommended option unless a row says
otherwise, so a "yes" changes nothing and a "no" names the option to switch to.

Run the mockup with `node docs/design/map-editor/mockup/serve.mjs 5231` and open
<http://127.0.0.1:5231/docs/design/map-editor/mockup/#fiord/terrain>. Click paths below start there.
A dashed gold mark „? 5” in the mockup carries the number of its row here.

## Shell

| # | Question | Options | Recommended | Where to look |
| --- | --- | --- | --- | --- |
| 1 | Does the interface scale follow the game HUD's function or UI.md's three steps? | A: the HUD's function (1.0 at 1920 x 1080, 1.167 at 2560 x 1440 in a headless probe). B: UI.md's steps (1.0 under 1800 px, 1.15 from 1800, 1.4 from 2400) | A: the editor is built from the HUD's parts, and one scale keeps a control the same size in the game and in the editor. It makes the editor denser at 1920 px than the mockup, which draws B | resize the window across 1800 px: the mockup jumps to 1.15 |
| 2 | Is saving a map to a file called „Zapisz do pliku” everywhere? | A: one name, „Zapisz do pliku”. B: „Zapisz kopię do pliku” in the save popover, „Zapisz do pliku” on a library card and in Sprawdzenie, as UI.md says today | A: it is one action and the pair of the game's „Wczytaj z pliku” (GLOSSARY.md). Not applied yet: the mockup and UI.md still show B | click „Zapisano” on the top bar; „Moje mapy”, any card |
| 3 | View layers („Nakładki widoku”): are the layers, their colours, the new layer and the hex line right? | see "View layers" below | as specified in UI.md section 2 "View layers" | see below |
| 4 | Twelve Terrain tools do not fit two rows of a 320 px panel. How are they laid out? | A: four to a row in group order, so „Rzeźba terenu” wraps and the palette loses one row of height (at 1366 x 768 it shows one row of swatches). B: a 420 px panel in Teren, as Gracze and Sprawdzenie have: six to a row, two rows, every group on one line, 100 px less map. C: four rows, one group per row, with the palette scrolling under them | B: the groups stay whole and the palette keeps its height; 420 px is already a panel width of the shell. The mockup shows A, since UI.md says 320 px | the tool grid at 1366 x 768 and at 1920 x 1080 |

### View layers

The view bar „Widok” gets one new layer, and every layer now has a full description (UI.md section 2
"View layers"). A hex is the node „Pozycja” reads, drawn as its diamond, half a cell wide.

- **Layers.** „Siatka” (outline of every hex), „Wysokości”, „Zasoby złóż”, „Chodzenie i budowa”,
  „Zajęte hexy” (new), „Okolice startów”, „Rodzaje podłoża” (V). Only „Chodzenie i budowa” and
  „Okolice startów” exclude each other.
- **„Chodzenie i budowa”.** Light green: walking and building. Amber with a slash: walking only.
  Dark red with a white cross: no way through. Water: no colour. The three land states differ in
  lightness and in their mark, so they read without telling red from green. The game's build preview
  only dims what a building cannot stand on; the editor colours all three states, as the owner asked,
  and keeps the preview's refusal red and its pale outline colour.
- **„Zajęte hexy”** (the working name is kept: both words are the game's and the glossary's). A solid
  pale outline: the hex blocks walking (tree, rock, deposit, building body, signpost). A dashed one:
  the hex is only taken (the ground a building keeps free, a standing unit). A layer of its own
  rather than a part of „Chodzenie i budowa”: one says what a hex allows, the other which object is
  the reason and how far it reaches. Folded into one layer, the author could not see a building's
  footprint without the wash over the whole view.
- **Hex line.** After „Pozycja” in the status bar, always: „Pozycja: 176, 62 (hexy) · Koszary, gracz 1
  (żółty) · nie do przejścia”. First what stands on the hex, or its ground, then the state in the
  legend's words. Other forms: „Łąka · chodzenie i budowa”, „przy: Koszary, gracz 1 (żółty) · tylko
  chodzenie”, „Głęboka woda · woda, tylko statki”.
- **Zoomed out.** The grid and the outlines leave while a hex is under 12 px wide (below 35 %), the
  marks under 17 px (below 50 %); the colours stay.
- **Slope.** The owner named slope as a source of a hex's state. The game's walking and building
  rules read no slope today, so the layer shows none and steepness stays in „Wysokości”. Options: A,
  leave it so. B, make steep ground refuse buildings, which is a new game rule and not an editor
  layer. Recommended: A, since the editor must show what the match will do.

Where to look: `#fiord/objects`, press Ctrl + 0 over the map, click the start of player 1 on the
minimap (upper right part), then „Siatka”, „Chodzenie i budowa” and „Zajęte hexy” on the view bar;
move the cursor over the barracks and read the status bar; zoom out with Ctrl + minus to see the
layers simplify.

## Terrain

| # | Question | Options | Recommended | Where to look |
| --- | --- | --- | --- | --- |
| 5 | Does „Podłoże” list the six legacy and overlay materials? They are `mountain all`, `sand`, `water all`, `water bright` (old sets of one to four patterns) and `road all`, `house all` (overlays drawn by the road and by buildings) | A: 21 land materials in „Podłoże” and the 2 waters in „Woda”; the six stay in imported maps and are not offered. B: all of them | A: an author gains nothing from them: the old sets look like their block sets with no variety, and the overlays come from „Droga” and from buildings. Alt + click on such ground of an imported map still picks it | „Podłoże”, scroll the palette to „Stare i nakładki” |
| 6 | Can void (`misc`, the black ground no one walks on) be painted? | A: yes, as the last palette entry „Pustka”. B: no | A: original maps hold void ground (its patterns are `border` and `black`), and without the entry an author could neither extend nor repair it on an imported map | „Podłoże”, the last group „Pustka” |
| 7 | What are the materials called? The game has Polish words for six ground kinds only | A: Polish names made by the editor („Łąka”, „Ciemna łąka”, „Brunatna pustynia A”, „Piasek bez szumu fal”, „Śnieg pod budowę”…), the material name in the tooltip and in search. B: the material names as they are (`meadow green`, `sandNosound 2x2`) | A: SPEC "Naming" asks for plain words; a veteran finds the old name by search. The owner corrects the 21 names in the mockup's list | hover a swatch; type `water` or `desert` in „Szukaj podłoża” |
| 8 | Does a brush stamp also repaint the lower-ranked neighbours of a vertex? | A: yes: the vertex and each of its six neighbours that ranks below the painted ground take it, so size 1 always paints six triangles. B: the vertex only | A: with B one click of a high-ranked ground changes nothing on screen, because a triangle shows the lowest ground of its corners (M0-S1) | not visible in the mockup, which paints whole cells |
| 9 | Does „Wypełnij podłożem…” reach one ring outside the selection? | A: it writes exactly the vertices inside; at the edge a triangle may keep the neighbour's ground. B: it paints as brush stamps do, so lower-ranked vertices one ring outside change too | A: a selection is a promise that nothing outside it changes, and the dialog says what happens at the edge | „Zaznacz” (S), drag a rectangle, „Wypełnij podłożem…” |
| 10 | Does „Barwa” show the 136 distinct colours of the table or all 255 entries? | A: the distinct ones: 135 swatches and „Bez barwy”; the entry number in the tooltip. B: all 255, of which 116 look like no tint | A: half of B's swatches do nothing. Alt + click on an imported map selects the swatch of the same colour | „Barwa” (C); the switch „Wszystkie 255” beside the mark shows B |

Decided by the spikes and shown as decided: there is one road, so „Droga” has no kind to choose
(M0-S5); continents are computed, which no Terrain control shows.

## Rules and „Dodatki”

| # | Question | Options | Recommended | Where to look |
| --- | --- | --- | --- | --- |
| 11 | What is the scenario ending that writes an elimination rule called? | A: „Zniszczenie wrogów”. B: „Pokonanie rywali”, after the game's skirmish text „Pokonaj wszystkich rywali w rozgrywce” | B: it is the game's own word for the same outcome, and SPEC "Naming" prefers the game's words. Not applied yet: the mockup and UI.md show A | `#fiord/rules`, the select „Jak kończy się gra” |
| 12 | How is a sound named in a rule? The sound bank has English handles only („Magic Horn”, „House Crash”) | A: the bank's handle, with a play button beside it. B: Polish names written for the 118 bound sounds | A: no translated name exists, the handle is what a veteran searches for, and the play button says more than a name. B is 118 strings in seven languages | `#fiord/rules`, search „dźwięk”, open a rule „Dźwięk w tle” and its sound slot |

„Dodatki” has no open point.

## Check

No open point.

## Readings where UI.md is silent

The mockup had to choose; none changes a document. Say so if one is wrong.

- „Chroń ręcznie poprawione pola” is not shown for „Barwa” and „Droga”: neither changes a transition.
- Alt + click with „Droga” picks nothing: the game has one road.
- „Ustaw wysokość…” on a selection leaves water at height 0, as the brush does.
- With a weather area selected, „Pogoda” and „Natężenie” change that area; with none selected they
  set the next one.
- The two waters are only under „Woda”, not in the „Podłoże” palette.
- „Wróć do menu” is also on the first screen, which stands in for „Moje mapy” while the author has
  no map.
