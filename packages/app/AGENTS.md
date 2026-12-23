# App package contract

The browser shell: URL entries, menu, in-game HUD, acceptance scenes and the Vite build. What the map
editor shares with it lives in the packages below (`world-view`, `client-shell`, `world`, `content`,
`ui`, `i18n`, `platform`); code there takes what it needs of the app as an argument.

## Runtime

- Send live commands through the session driver's `submit()` and pre-tick setup through
  `sim.enqueueSetup()`: only those reach the command log that replays and relayed peers run. Tempo and
  pause belong to the session clock.
- One display frame can cover several sim steps. Collect the events of all of them before handing them
  to audio or effects, or fast speeds lose some.
- Register an index read every frame in `FRAME_INDEX_READERS`
  (`src/view/projections/frame-indexes.ts`), so the mirror probe measures its upkeep.
- A hidden tab of a relayed game counts as an absent player: its worker keeps stepping and
  acknowledging ticks, so it never holds the room.
- Reach `entries/` only through the dynamic imports of `src/routes.ts`. A static import pulls that mode
  into the menu's first download, and only a check that needs a production build notices.
- Go from the menu to a game with `swapToEntry`: a page navigation ends the browser's fullscreen grant.
- A checkout without `content/` still boots, on the fallback catalog or a clear unavailable state.
- The original-game screen (`src/entries/main-menu/original-game/`) is the only ownership gate; other
  entries redirect to it. In a browser it reads only file heads of the picked folder.
- Add an entry for a distinct mode, not as a shortcut around the normal interface.

## HUD and art

- The owner approves a concrete preview of a new or redesigned panel before it is built in full.
  Build it on real models, commands and content, and delete what it replaces.
- HUD chrome is project-owned art, never the original's interface art. Goods, buildings and settlers
  use the game's sprites.
- Font tokens live in `src/fonts.css`, the palette in `theme.css` of `@open-northland/ui`. Small icons:
  [UI contract](../ui/AGENTS.md#small-icons).
- Replacement world art enters only through `src/presentation/pack.ts`. The optional `src/custom/`,
  `vite/custom/plugins.ts` and `scripts/custom-art-policy.mjs` never exist in this repository, but the
  hooks that load them must keep working, and the game must be complete without them.

## Tests

A test of a lower package's module that also needs app code (scenes, entries, HUD, menu) lives here, at
the path of the module it covers. `test/real-content/` needs generated `content/`.
