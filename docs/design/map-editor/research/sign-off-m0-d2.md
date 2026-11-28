# Sign-off M0-D2: decisions

What the owner decided for the shell and the Terrain, Rules (with „Dodatki”) and Check stages
(PLAN.md M0-D2). The documents named in the last column state each decision as the rule; this file
keeps the question and the reason.

| # | Question | Decision | Reason | Stated in |
| --- | --- | --- | --- | --- |
| 1 | Does the interface scale follow the game HUD's function or steps of the editor's own? | The HUD's function | The editor is built from the HUD's parts, and one scale keeps a control the same size in the game and in the editor | UI.md "Focus, contrast and size" |
| 2 | Does saving a map to a file have one name? | „Zapisz do pliku” everywhere | It is one action, and the pair of the game's „Wczytaj z pliku” | UI.md "Shell", GLOSSARY.md |
| 3 | Which view layers does the map have, and how do they look? | „Siatka”, „Wysokości”, „Zasoby złóż”, „Chodzenie i budowa” (green, amber with a slash, dark red with a cross, water uncoloured), the new „Zajęte hexy” as a layer of its own, „Okolice startów”, „Rodzaje podłoża”, and a hex line after „Pozycja”. Slope is not a state | One layer says what a hex allows, the other which object is the reason; the simulation reads no height when it decides walking or building, so the editor shows none | UI.md "View layers" |
| 4 | How do twelve Terrain tools fit the panel? | A 420 px panel in Teren, six tools to a row | Every group stays on one line and the palette keeps its height; 420 px is already a panel width of the shell | UI.md "Shell", "Teren" |
| 5 | Does „Podłoże” list the six old and overlay materials (`mountain all`, `sand`, `water all`, `water bright`, `road all`, `house all`)? | No. 21 land materials in „Podłoże” and 2 waters in „Woda”; a map that holds the six keeps them and the hex line names them, and no tool paints them | The old sets look like their block sets without variety, and the overlays come from „Droga” and from buildings | UI.md "Teren", MAP-FORMAT.md "Terrain document" |
| 6 | Can void be painted? | Yes, as the last ground „Pustka” | Original maps hold void ground, and an author could otherwise neither extend nor repair it | UI.md "Teren" |
| 7 | What are the grounds called? | Polish names made by the editor; the material name in the tooltip and in search | SPEC "Naming" asks for plain words, and a veteran finds the old name by search | GLOSSARY.md |
| 8 | Does a brush stamp also repaint the lower-ranked neighbours of a vertex? | Yes | A triangle shows the lowest ground of its corners, so without it one click of a high-ranked ground changes nothing on screen | UI.md "Teren", MAP-FORMAT.md "Terrain document" |
| 9 | Does „Wypełnij podłożem…” reach one ring outside the selection? | No. It writes exactly the vertices inside | A selection is a promise that nothing outside it changes | UI.md "Teren" |
| 10 | Does „Barwa” show every entry of the colour table? | No. One swatch per distinct colour, 135 and „Bez barwy”, the entry number in the tooltip | 116 of the 255 entries look like no tint and four repeat a colour | UI.md "Teren" |
| 11 | What is the scenario ending that writes an elimination rule called? | „Pokonanie rywali” | It is the game's own word for the outcome („Pokonaj wszystkich rywali w rozgrywce”) | UI.md "How the match ends", RULES.md, GLOSSARY.md |
| 12 | How is a sound named in a rule? | By the sound bank's English name, with a play button | No translated name exists, the name is what a veteran searches for, and the play button says more than a name | RULES.md section 4, UI.md "Opened rule" |

„Dodatki” and the Check stage had no open point.

## Readings where UI.md was silent

The mockup shows these; none was put to the owner as a question.

- „Chroń ręcznie poprawione pola” is not shown for „Barwa” and „Droga”: neither changes a transition.
- Alt + click with „Droga” picks nothing: the game has one road.
- „Ustaw wysokość…” on a selection leaves water at height 0, as the brush does.
- With a weather area selected, „Pogoda” and „Natężenie” change that area; with none selected they
  set the next one.
