/** The `?editor` value naming the map to open; empty or absent opens the first screen. The menu and a
 *  match build the editor's address from here, so neither imports a module of the editor. */
export const EDITOR_PARAM = 'editor';

/** The entry that opens the editor, on map `mapId` where one is given. */
export const editorEntry = (mapId?: string): string =>
  mapId === undefined ? `?${EDITOR_PARAM}` : `?${EDITOR_PARAM}=${encodeURIComponent(mapId)}`;
