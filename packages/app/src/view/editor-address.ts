import { isMapId } from '../content/transfer/documents.js';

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

/** `?editorReturn=<mapId>:<stage>`: the match was started from the editor on map `mapId`, and its
 *  pause menu leads back there, to stage `stage`. Only the live session carries it, never a save. */
export const EDITOR_RETURN_PARAM = 'editorReturn';
const RETURN_SEPARATOR = ':';
/** A stage's id, as the editor names its stages; the editor passes over one it does not have. */
const STAGE_TOKEN = /^[a-z]+$/;

/** Where a match started from the editor leads back to. */
export interface EditorReturn {
  readonly mapId: string;
  readonly stage: string;
}

/** The way back a page's `params` carry, or null for none or one that names no map. A forged one can
 *  only open the editor, on a map of a valid id. */
export function editorReturnOf(params: URLSearchParams): EditorReturn | null {
  const raw = params.get(EDITOR_RETURN_PARAM);
  const parts = raw?.split(RETURN_SEPARATOR);
  if (parts?.length !== 2) return null;
  const [mapId = '', stage = ''] = parts;
  return isMapId(mapId) && STAGE_TOKEN.test(stage) ? { mapId, stage } : null;
}

/** `search` with the way back `back` set on it. */
export function withEditorReturn(search: URLSearchParams, back: EditorReturn): URLSearchParams {
  const next = new URLSearchParams(search);
  next.set(EDITOR_RETURN_PARAM, `${back.mapId}${RETURN_SEPARATOR}${back.stage}`);
  return next;
}

/** `search` without a way back, as a save keeps a session's entry. */
export function withoutEditorReturn(search: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(search);
  next.delete(EDITOR_RETURN_PARAM);
  return next;
}

/** The entry the way back opens: the editor on its map and stage. */
export const editorReturnEntry = (back: EditorReturn): string => editorEntry(back.mapId, back.stage);

/** The entry „Zagraj” of the editor opens: the game's menu, which shows the lobby of the map `back`
 *  names and whose start there leads back. */
export const matchStartEntry = (back: EditorReturn): string =>
  `?${withEditorReturn(new URLSearchParams(), back)}`;
