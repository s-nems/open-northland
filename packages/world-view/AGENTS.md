# World view package contract

`packages/world-view` holds the screen of a world that the game and the map editor share: camera
(`camera/`), picking, the graphics a world draws with (`graphics/`), the world bootstrap, sprite sheet
and halts (`runtime/world/`), landscape, sight and footprint helpers (`map-objects/`), placement and
map overlays, minimap baking and drawing pieces (`minimap/`), script tints and the day and night
cycle (`script/`), goods, building and emblem art (`art/`), the Knowledge window's pictures and films
(`knowledge/`), the mission book's markup (`mission-book/`), and at the root the ambient weather with
its feed. The root [`AGENTS.md`](../../AGENTS.md) applies.

## Boundary

- It builds on `@open-northland/client-shell`, `@open-northland/world`, `@open-northland/ui` and the
  packages below them, never on the app or the map editor's interface: a HUD window, tool panel,
  details panel, unit control, entry or scene stays in the app, and code here takes what it needs of
  them from its caller.
- It holds no `Simulation`; `biome.json` refuses the type here.
- The art pack seam stays in the app (`src/presentation/pack.ts`); `presentation-pack.ts` here holds
  its types, and a caller hands the pack in.
- Exports resolve as `@open-northland/platform`'s do: `src/` for Vite and Vitest, `dist/` under
  `node`.

## Graphics

World smoothing must not alter HUD text rendering. Draw the small icons of `art/` and `minimap/` as
the [UI contract](../ui/AGENTS.md#small-icons) says.

## Tests

`test/` mirrors `src/`; `test/support/` holds the minimap plot and sight fixtures the app's and the
map editor's tests share. A test that also needs the app's scenes, entries, HUD or routes stays in
`packages/app/test/` at the path of the module it covers.
