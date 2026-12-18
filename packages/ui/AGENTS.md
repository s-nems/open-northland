# UI package contract

`packages/ui` holds the DOM interface pieces the menu, the game and the map editor share: the scaled
HUD plane (`root.ts`), windows (`window.ts`, `confirm.ts`, and `floating-window.ts`, which the
player drags and sizes), controls (`parts/`), glyphs and symbols, still pictures, the plane's layout
(`layout/`: UI scale, regions, navigation beam, plane size), hotkeys and keybindings, and the
stylesheet with its art. The root [`AGENTS.md`](../../AGENTS.md) applies.

## Boundary

- No app import: a control that needs a game model, the session or the player's settings takes it
  from its caller or stays in the app's `hud/dom/`.
- `foundation.css` styles the controls, the window chrome they share and the HUD windows written into it,
  the mission book included, over the palette in `theme.css`. A new window that only the app or the map
  editor opens keeps its own stylesheet beside its module there. Other stylesheets `@import "@open-northland/ui/theme.css"`. The font
  tokens stay in the app's `src/fonts.css`.
- `assets/` holds project-owned HUD chrome: the delivered foundation pack that `ui-foundation.ts`
  reads, the mission book's painted spread `foundation.css` draws, and the sheet of a map's button
  pictures (`parts/button-icon.ts`), in the order of `BUTTON_ICONS`: a new name adds a cell at the end.
- Vite bundles this package from source: `exports` map `./*.css` and `./*` onto `src/`, and onto the
  compiled `dist/` only under the `node` condition.

## Small icons

Never cache small icons as one `HTMLCanvasElement` or `OffscreenCanvas` each (thousands exhaust
macOS GPU surfaces in Chromium and drop WebGL): pack onto shared pages, hold `ImageBitmap`s and
`close()` on eviction, or render panel thumbnails through `static-picture.ts`.
