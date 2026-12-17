import type { MinimapLayer } from '@open-northland/client-shell/minimap/filters';

/** A minimap control's line symbol on a 20 px square. */
export const minimapIcon = (paths: string): string =>
  `<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">${paths}</svg>`;

/** Three sliders: the button that opens a minimap's layers. */
export const MINIMAP_FILTERS_ICON = minimapIcon(
  '<path d="M3 5h14M3 10h14M3 15h14"/><path d="M7 3v4M13 8v4M8 13v4"/>',
);

/** Each marker layer's symbol, in the filters of the game's minimap and the map editor's. */
export const MINIMAP_LAYER_ICONS: Readonly<Record<MinimapLayer, string>> = {
  civilians: minimapIcon(
    '<circle cx="10" cy="5" r="2.5"/><path d="M5 17v-4a5 5 0 0 1 10 0v4M8 17v-4m4 4v-4"/>',
  ),
  soldiers: minimapIcon(
    '<path d="M10 2 4 4.5V9c0 4 2.6 6.6 6 9 3.4-2.4 6-5 6-9V4.5z"/><path d="M10 6v8M7 9h6"/>',
  ),
  heroes: minimapIcon('<path d="M3 15h14M4 15 3 6l4 3 3-5 3 5 4-3-1 9"/>'),
  buildings: minimapIcon('<path d="m2 9 8-6 8 6M5 8v9h10V8M8 17v-5h4v5"/>'),
  vehicles: minimapIcon('<path d="M2 13h16l-3 4H5zM10 3v10"/><path d="M10 4l5 7h-5"/>'),
  animals: minimapIcon(
    '<circle cx="10" cy="13" r="3"/><circle cx="4.5" cy="8.5" r="1.5"/><circle cx="8" cy="5" r="1.5"/><circle cx="12" cy="5" r="1.5"/><circle cx="15.5" cy="8.5" r="1.5"/>',
  ),
  roads: minimapIcon('<path d="M7 2 4 18M13 2l3 16M10 3v2m0 4v2m0 4v2"/>'),
  signposts: minimapIcon('<path d="M6 18V2M6 3h9l-2 3 2 3H6"/>'),
  // A chest with a rounded lid and its lock on the seam.
  chests: minimapIcon(
    '<path d="M3 9h14v8H3zM3 9V7.5A3.5 3.5 0 0 1 6.5 4h7A3.5 3.5 0 0 1 17 7.5V9"/><rect x="8.5" y="7.5" width="3" height="3.5" fill="currentColor"/>',
  ),
  // A small square in a dashed halo.
  selection: minimapIcon(
    '<rect x="8" y="8" width="4" height="4" fill="currentColor"/><circle cx="10" cy="10" r="6.5" stroke-dasharray="3 2"/>',
  ),
};
