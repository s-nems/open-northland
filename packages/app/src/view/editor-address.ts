import { isMapId } from '../content/transfer/documents.js';

/** The `?editor` value naming the map to open; empty or absent opens the first screen, or the new map
 *  `NEW_MAP_PARAMS` ask for. The menu and a match build the editor's address from here, so neither
 *  imports a module of the editor. */
export const EDITOR_PARAM = 'editor';

/** With `?editor` empty, the new map „Nowa mapa” asked for: `?new=<kind>&width=&height=&ground=&name=`,
 *  its kind, size in cells, one ground and name. Its first save gives it its own `?editor=<id>`. */
export const NEW_MAP_PARAMS = {
  kind: 'new',
  width: 'width',
  height: 'height',
  ground: 'ground',
  name: 'name',
} as const;

/** `?stage=<id>`: the editor's stage the map opens on; the editor reads it and passes over one it
 *  does not have. */
export const EDITOR_STAGE_PARAM = 'stage';

/** The editor's stage that holds what the game refuses a map for (UI.md „Sprawdzenie”), which a
 *  draft opens on when the kind of its first reason names no place to fix it. */
export const REFUSALS_STAGE = 'check';

/** `?fix`: once the map is open, the editor goes to the fix of the first reason the game refuses it
 *  for, as its notice's way leads: a player without a unit, a rule's or a computer plan's field left
 *  empty; a reason with no way stays on Sprawdzenie. */
export const EDITOR_FIX_PARAM = 'fix';

/** Whether the address `params` asks to go to the fix of the first reason. */
export const asksToFix = (params: URLSearchParams): boolean => params.has(EDITOR_FIX_PARAM);

/** The entry that opens the editor on draft `mapId` at the fix of the first reason the game refuses
 *  it for, which the editor reads from the map itself, with its places. */
export function draftEntry(mapId: string): string {
  const search = new URLSearchParams(editorEntry(mapId, REFUSALS_STAGE));
  search.set(EDITOR_FIX_PARAM, '');
  return `?${search}`;
}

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

/** `?returned`: the editor opens by a match's way back, and says once that the map is as saved. */
export const EDITOR_RETURNED_PARAM = 'returned';

/** The entry the way back opens: the editor on its map and stage, told it came back from the match. */
export function editorReturnEntry(back: EditorReturn): string {
  const search = new URLSearchParams(editorEntry(back.mapId, back.stage));
  search.set(EDITOR_RETURNED_PARAM, '');
  return `?${search}`;
}

/** The entry „Zagraj” of the editor opens: the game's menu, which shows the lobby of the map `back`
 *  names and whose start there leads back. */
export const matchStartEntry = (back: EditorReturn): string =>
  `?${withEditorReturn(new URLSearchParams(), back)}`;
