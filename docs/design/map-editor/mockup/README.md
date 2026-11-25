# Map editor mockup, version 3: every stage

Clickable wireframe for review, not product code. From the repository root run
`node docs/design/map-editor/mockup/serve.mjs 5231` and open
<http://127.0.0.1:5231/docs/design/map-editor/mockup/>. It starts on the first screen of an author with
no maps. `#fiord/<stage>` opens the demo scenario (198 rules, one blocking problem), `#wyspy/<stage>` a
small skirmish that can be played at once, `#pusta` and `#pusta-scenariusz` fresh maps, `#moje-mapy` the
library, `#nowa-gra` a stand-in for the game's own map list with the author's maps in it. Stages: `terrain`, `objects`, `players`, `rules`, `texts`, `check`. [UI.md](../UI.md) is the
specification read beside it; words follow [GLOSSARY.md](../GLOSSARY.md), sentences [RULES.md](../RULES.md).

**Real:** the game's HUD sheet, fonts, panel surface, minimap frame and mission book art; both layouts;
all six stages with their controls, one undo history, the trail and the armed banner; the full path from
a new skirmish to "Zagraj" and back. **Placeholder:** the map view (flat diamonds, not the renderer),
ground names and colours, the tint table, hex states and footprints, object marks, catalogue contents and every number of balance (kits, densities,
distances), file pickers, sub-maps, the running game. Nothing is saved. UI.md lists the fakes per stage.

Where the mockup and UI.md differ, UI.md is the rule; each stage's "fakes" in UI.md lists the mockup's deviations.
The decisions below are stated as UI.md specifies them.

Known stand-ins in the shell, Terrain, Rules and Check, beyond what UI.md's "Fakes" list: the
interface scales by fixed steps (1.15 from 1800 px, 1.4 from 2400 px), while the editor takes the
HUD's scale; edge scrolling is only named in the help; the tool grid is not one tab stop walked with
the arrows; a sound slot has no play button; „Miejsca” has no squares and „Trybuty i
sygnały” is two sample lists; the six grounds no tool paints are not on the demo maps.

Decisions for the owner to judge:
1. A way back is never a toast: it lives in one trail slot of the status bar; only one toast shows at a time.
2. An armed pick gives the map pane half of the window (under 1700 px the rule list steps aside); the Rules
   pane starts closed under 1500 px, a point, area or group opens it, a rule never moves the layout.
3. Rule rows are one line with a short form and player chips; two lines only from 1800 px.
4. "Limit czasu" is not offered on a Potyczka; an ending rule the author edited is kept or removed only by a dialog.
5. One interval per repeating rule: the time condition, or else a last line "i nie częściej niż co"; "Raz /
   Powtarzaj" and "Pomiń w grze" sit in the rule header; bulk actions through Ctrl or Shift + click.
6. While a map has no player, its first steps are grey "to do" rows; once a player exists, a seat a person may take
   that owns no unit blocks play; a start may be people only. Exactly the blocking rows stop "Zagraj".
7. Gracze: no "Człowiek" on a Potyczka; attitudes as a letter grid plus a pair editor; starts 36 hexes apart;
   a colour select per player; the tribe is always a civilization (no "Do wyboru w pokoju").
8. Obiekty: keys B, P, S, E; "Rozsiej" cannot scatter buildings and people; Esc with "Postaw" selects "Zaznacz".
9. Teksty: the "Mapa" tab holds the map's music piece by number and no weather; a changed text in the required
   language marks its translation "do sprawdzenia".
10. Dodatki: six add-on forms with the bounds of the module schema; an add-on keeps its values while off.

11. Reguły: five tabs (Reguły, Miejsca with squares, Grupy with four kinds, Trybuty i sygnały, Dodatki); actions read
    „, potem”; a rule on at start without a condition reads „Na początku gry:”.
12. Gracze, beyond the roster: „Zamknięte” as the last control, with a dashed row, a hollow start mark and a count of what
    the map hides; „Papiery”, „Zakazy mapy” and „Oferty handlowe” in the start detail; „Blokady tej pary”; „Dla wprawnych”.
13. Loading from disk: a list of sample files stands in for the picker; progress, an archive's maps, „Mapa wczytana” with
    what was not carried over, and the refusal that says what the map lacks.
14. A failed save: the save popover has a button marked „Makieta” that makes the next write fail; „Zagraj” and leaving ask.
15. The view layer „Właściciele”: a pennant with the owner's number; the mockup no longer rings an owned herd without it.
16. „Rodzaj mapy” on the „Mapa” tab of Teksty i pliki, with a dialog of what the change does. The game's map list
    (`#nowa-gra`) shows „Z edytora”, a draft's row and „Otwórz w edytorze”.

Missing pictures (dashed labelled boxes): sixteen tool icons (twelve Terrain, four Objects); first-screen pictures (pusta mapa, mapa z gry); three recipe
pictures; mouse-button glyphs for the status bar; marks for point, area and group; fifteen scatter preset
pictures. From the game's own art, not loaded here: thumbnails of the 48 object kinds and the icons of
professions, buildings and goods in the start lists. Made by the editor or the author, so only framed: library
map thumbnails, the map picture and its minimap card, briefing pictures in the book preview and in file slots.
