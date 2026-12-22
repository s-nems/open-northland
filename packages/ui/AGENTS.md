# UI package contract

DOM pieces the menu, the game and the map editor share. A control that needs a game model, the session
or the player's settings takes it from its caller, or stays in the app's `hud/dom/`.

- Shared controls and window chrome are styled in `foundation.css` over the palette in `theme.css`. A new
  window only the app or the editor opens keeps its stylesheet beside its module there. Font tokens stay
  in the app's `src/fonts.css`.
- The sheet of map button pictures follows the order of `BUTTON_ICONS` in `@open-northland/data`, a
  released map format: a new name and its cell go at the end.

## Small icons

Do not keep a canvas per small icon: thousands of them exhaust macOS GPU surfaces in Chromium and the
page loses WebGL. Pack icons onto shared pages, hold `ImageBitmap`s and `close()` them on eviction, or
draw a panel's thumbnails through `static-picture.ts`.
