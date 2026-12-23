# World view package contract

The screen of a world that the game and the map editor share: camera, picking, graphics, map and
placement overlays, minimap. HUD windows, tool panels, unit controls and entries stay in the app; code
here takes what it needs of them, the presentation pack included, as an argument.

- World smoothing must not change how HUD text renders.
- Small icons: [UI contract](../ui/AGENTS.md#small-icons).
