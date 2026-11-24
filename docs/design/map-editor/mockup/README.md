# Map editor mockup, version 2: shell, Terrain, Rules, Check

Clickable wireframe for review, not product code. From the repository root run
`node docs/design/map-editor/mockup/serve.mjs 5231` and open
<http://127.0.0.1:5231/docs/design/map-editor/mockup/>. It starts on the first screen of an author with
no maps. `#fiord/rules` opens the demo scenario on a stage (`terrain`, `objects`, `players`, `rules`,
`texts`, `check`), `#pusta` a fresh skirmish, `#pusta-scenariusz` a fresh scenario, `#moje-mapy` the
library. Words follow [GLOSSARY.md](../GLOSSARY.md), sentences [RULES.md](../RULES.md).

**Real:** the game's HUD sheet, fonts, panel surface and minimap frame; both layouts; every Terrain tool;
pan, zoom, layers, minimap sizes; one undo history; the Rules stage on 198 generated rules in 12 folders,
with all 63 conditions and 103 actions in the picker; Check; first screen, New map, library.
**Placeholder:** the map view (flat diamonds, not the renderer), ground names and colours, objects,
problems outside rules, library entries, file pickers, the Objects, Players and Texts stages (named
sections only), sub-maps and add-ons (entry points only). Nothing is saved.

Decisions for the owner to judge:

1. Two layouts, one frame: the panel grows into a workspace, the map becomes a pane with a splitter (M hides it).
2. Mouse: left uses the tool, right or Esc cancels, middle-drag or Space-drag pans, wheel zooms, Alt+click picks.
3. Undo jumps to the stage of the undone change and names it in a toast (SPEC), instead of staying put.
4. Tab marks: empty ring, tick, count in a square (warnings), count in a round seal (blocks play); a fresh map shows grey "to do" steps.
5. Rules: list left, opened rule right; filters fold behind one button; "Włączona na starcie" on top, "Pomiń w grze" at the bottom.
6. Points and areas are created from the slot ("Wskaż na mapie", then a name); optional sentence parts are "+" chips.
7. "Jak kończy się gra" is a select with one line of detail; "Limit czasu" and "Zniszczenie wrogów" write a folder.
8. Region: mirrors and the half turn are exact; the quarter turn resamples and says the shape is stretched.
9. Controls scale by 1.15 from 1800 px wide and 1.4 from 2400 px; the Check panel is wider than other side panels.

Missing pictures (dashed labelled boxes, to be generated): eight tool icons; first-screen pictures (pusta mapa, mapa
z gry); three recipe pictures; mouse-button glyphs for the status bar; marks for point, area and group.
