# Client shell package contract

`packages/client-shell` holds what a page of the game needs with or without a world: fault capture,
the crash banner and bug reports (`diag/`), the player's settings with their page and the stored
types they read (`settings/`, `system/`, the minimap's choices in `minimap/`, named rule presets in
`match-rules/`), the graphics profile a machine starts with (`graphics/`), update checks
(`update/`), the page's route, navigation guard, fullscreen, cursor confinement, ownership check,
editor agent, and when its sound starts and hears the page go to the background (`page/`), the map
editor's addresses (`address/`), the boot card and menu backdrops (`boot/`), the film player the
menu, the game and the map editor share, at full size or in a HUD window (`film/`), cursors,
accessibility filters, the frame loop, an entry's exit and the save store (`runtime/`). The root
[`AGENTS.md`](../../AGENTS.md) applies.

## Boundary

- It builds on `@open-northland/world`, `@open-northland/ui` and the packages below them, never on
  `@open-northland/world-view`, the map editor's interface or the app: code here takes what it needs
  of them from its caller.
- It holds no `Simulation`; `biome.json` refuses the type here.
- The app owns the mode table: `page/route.ts` names a page's route through the namer `main.ts`
  installs before fault capture, and names every route the menu until then.
- Nothing here imports the map editor; `address/editor-address.ts` builds its addresses.
- `graphics/tier.ts` reads `__GPU_BENCHMARKS_URL__`, which the app's Vite plugin defines; files that
  read `import.meta.env` or `import.meta.glob` reference `vite/client` themselves.
- Exports resolve as `@open-northland/platform`'s do: `src/` for Vite and Vitest, `dist/` under
  `node`. `assets/*` is exported for the app's minimap chrome.

## Graphics settings

Expose player-facing options in shared Graphics settings with persisted defaults, localized labels,
and a next-game hint when not live-applicable.

## Diagnostics

`reportProblem` (`diag/report/problem.ts`) routes failures to the light bug-report flow and problem
dialog, keeping the crash banner when its guard passes.

## Assets

`assets/` holds project-owned art: the menu backdrops (`boot/` shows them), the stacked logo
(`npm run brand` writes it), the cursor themes, and the minimap frames, which `minimap/frames.ts`
previews in the settings and the app's minimap chrome draws through the `assets/*` export.

## Tests

`test/` mirrors `src/`. A test that also needs the world view, the map editor or the app's scenes,
entries, HUD or routes stays in that package's `test/` at the path of the module it covers.
