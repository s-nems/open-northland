# Map editor mockup: shell and Terrain stage

Clickable wireframe for review, not product code. From the repository root run
`node docs/design/map-editor/mockup/serve.mjs 5231` and open
<http://127.0.0.1:5231/docs/design/map-editor/mockup/> (`#moje-mapy` opens the library, a stage id
such as `#objects` opens that stage). The server serves the repository root because the page links the
game's `foundation.css`, fonts and chrome art in place. `python3 -m http.server` dropped requests in testing.

**Real:** the game's HUD stylesheet, fonts, panel surface and minimap frame; stage navigation; every
Terrain tool with its options and shortcuts; view toggles; undo and redo; the resize, new map and delete
dialogs; library actions; per-stage hints (the `?` button brings them back).
**Placeholder:** the map view (a 36 x 36 diamond grid, no panning), ground names and colours, transition
pieces, problems, library entries, thumbnails, file pickers (a dashed "Makieta:" note), the five stub
stages. Nothing is saved. Polish text sits in `index.html` and `data.js`.

Decisions for the owner to judge:

1. Top bar: "Moje mapy", then stage tabs above the panel they drive; map name and save state on the right.
2. Sub-maps switch from a small menu beside the map name, not from a stage.
3. Undo and redo sit at the left of the status bar, under the tools; resize opens from the map size there.
4. Tools are labelled tiles in three groups; the chosen tool's options appear directly below them.
5. The ground palette is a scrolling four-column box with search, so brush size and shape stay visible.
6. Eraser: restores starting ground and flat height. Region: one "Zaznacz" tool, then copy, paste, move, rotate.
7. Manual transitions: a quiet switch at the panel foot adds a ninth tool, "Ręcznie"; off by default.
8. View toggles float over the map in every stage; one hint card per stage; 1.25 HUD scale from 2200 px wide.
