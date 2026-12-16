# World view package contract

`packages/world-view` holds the screen of a world that the game and the map editor share: camera
(`camera/`), picking, graphics and player settings with their page (`graphics/`, `settings/`,
`system/`), cursors, accessibility filters, the boot card, menu backdrops and halts (`boot/`,
`runtime/`), the world bootstrap and sprite sheet (`runtime/world/`), landscape, sight and footprint
helpers (`map-objects/`), placement and map overlays, minimap baking and drawing pieces (`minimap/`),
goods, building and emblem art (`art/`), the Knowledge window's pictures and films (`knowledge/`), the
mission book's markup (`mission-book/`), the shell's window features (`platform/`), update checks
(`update/`), and fault capture, crash banner and bug reports (`diag/`). The root
[`AGENTS.md`](../../AGENTS.md) applies.

## Boundary

- It builds on `@open-northland/world`, `@open-northland/ui` and the packages below them, never on
  the app or the map editor's interface: a HUD window, tool panel, details panel, unit control, entry
  or scene stays in the app, and code here takes what it needs of them from its caller.
- It holds no `Simulation`; `biome.json` refuses the type here.
- The app owns the mode table: `platform/route.ts` names a page's route through the namer `main.ts`
  installs before fault capture, and names every route the menu until then. The art pack seam stays
  in the app (`src/presentation/pack.ts`); `presentation-pack.ts` here holds its types, and a caller
  hands the pack in.
- Nothing here imports the map editor; `address/editor-address.ts` builds its addresses.
- `graphics/tier.ts` reads `__GPU_BENCHMARKS_URL__`, which the app's Vite plugin defines; files that
  read `import.meta.env` or `import.meta.glob` reference `vite/client` themselves.
- Exports resolve as `@open-northland/platform`'s do: `src/` for Vite and Vitest, `dist/` under
  `node`. `assets/*` is exported for the app's minimap chrome.

## Graphics settings

Expose player-facing options in shared Graphics settings with persisted defaults, localized labels,
and a next-game hint when not live-applicable. World smoothing must not alter HUD text rendering.

## Diagnostics

`reportProblem` (`diag/report/problem.ts`) routes failures to the light bug-report flow and problem
dialog, keeping the crash banner when its guard passes.

## Assets

`assets/` holds project-owned art whose only consumer lives here: the menu backdrops (`boot/`),
the stacked logo (`npm run brand` writes it), the cursor themes and the minimap frames.

## Tests

`test/` mirrors `src/`; `test/support/` holds the minimap plot and sight fixtures the app's tests
share. A test that also needs the app's scenes, entries, HUD or routes stays in `packages/app/test/`
at the path of the module it covers.
