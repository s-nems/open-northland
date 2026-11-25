# Editor package contract

`packages/editor` is the headless core of the map editor: the map model with its sub-maps, edit
commands and undo, derived lanes, validation, and save and export. The interface, renderer, camera
and store writes live in `packages/app/src/entries/editor/`. The root [`AGENTS.md`](../../AGENTS.md)
applies; the design lives in [`docs/design/map-editor/`](../../docs/design/map-editor/README.md).

## Boundary

- Imports `@open-northland/data`, `@open-northland/map-import`, `@open-northland/render/data` and
  types from `@open-northland/sim`. Never the app, the render root (`gpu/`), Pixi, the DOM or a
  running `Simulation`: the package tests in Node. The app imports the editor, never the reverse.
- IR rows the editor reads are declared here as narrow types that the app's content satisfies
  structurally.
- A number without a game source (brush falloff, height steps, undo limits, kit offsets) is a named
  constant or data row, labelled in one line as an editor design value.
- The package holds no interface text. A step or problem names a key of the app's editor catalogue.

## Layout

One package export per folder (`@open-northland/editor/<folder>`), each from its `index.ts`. There
is no root barrel, so a folder's owner never edits a shared file. Tests mirror `src/` under `test/`.

| Folder | Holds |
| --- | --- |
| `model/` | the map and its sub-maps as typed v1 documents, lanes as typed arrays; region copy, resize |
| `history/` | one undo history per map across stages: named steps, strokes grouped, byte and depth limits |
| `terrain/` | ground materials and transitions, height and water brushes, tints, roads, weather areas |
| `objects/` | landscape objects, scatter presets, animals and fish |
| `players/` | seats, relations, starts and kits |
| `rules/` | the rule model, its sentence renderer and the condition and action catalogue |
| `check/` | the problem model and its table of check ids |
| `io/` | load and save of the map folder in canonical form, export |
