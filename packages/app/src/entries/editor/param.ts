/** The `?editor` value naming the map to open; empty or absent opens the first screen. */
export const EDITOR_PARAM = 'editor';
/** On a dev server, the `?editor` value that opens a blank map of `<width>x<height>` cells, of the ground
 *  `?ground` names or meadow, until the first screen offers a new map. */
export const DEV_BLANK_MAP = /^blank-(\d+)x(\d+)$/;
/** The `?ground` value of a dev blank map: a material name. */
export const DEV_BLANK_GROUND_PARAM = 'ground';
