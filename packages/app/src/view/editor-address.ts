/** The `?editor` value naming the map to open; empty or absent opens the first screen. The menu and a
 *  match build the editor's address from here, so neither imports a module of the editor. */
export const EDITOR_PARAM = 'editor';

/** `?stage=<id>`: the editor's stage the map opens on; the editor reads it and passes over one it
 *  does not have. */
export const EDITOR_STAGE_PARAM = 'stage';

/** The editor's stage that holds what the game refuses a map for (UI.md „Sprawdzenie”), which a
 *  draft opens on. */
export const REFUSALS_STAGE = 'check';

/** The entry that opens the editor, on map `mapId` where one is given, on its stage `stage`. */
export function editorEntry(mapId?: string, stage?: string): string {
  if (mapId === undefined) return `?${EDITOR_PARAM}`;
  const search = new URLSearchParams({ [EDITOR_PARAM]: mapId });
  if (stage !== undefined) search.set(EDITOR_STAGE_PARAM, stage);
  return `?${search}`;
}
