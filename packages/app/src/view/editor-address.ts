import { SubMapId } from '@open-northland/data/map-format';
import { isMapId } from '../content/transfer/documents.js';

/** The `?editor` value naming the map to open; empty or absent opens the first screen, or the new map
 *  `NEW_MAP_PARAMS` ask for. The menu and a match build the editor's address from here, so neither
 *  imports a module of the editor. */
export const EDITOR_PARAM = 'editor';

/** With `?editor` empty, the new map „Nowa mapa” asked for: `?new=<kind>&width=&height=&ground=&name=`,
 *  its kind, size in cells, one ground and name, or `&picture=<token>` for the ground of the author's
 *  picture the page holds in place of the size and the ground. Its first save gives it its own
 *  `?editor=<id>`. */
export const NEW_MAP_PARAMS = {
  kind: 'new',
  width: 'width',
  height: 'height',
  ground: 'ground',
  name: 'name',
  picture: 'picture',
} as const;

/** `?stage=<id>`: the editor's stage the map opens on; the editor reads it and passes over one it
 *  does not have. */
export const EDITOR_STAGE_PARAM = 'stage';

/** `?submap=<id>`: the sub-map the map opens on, its main map without; the editor reads it and opens
 *  the main map for one the map does not hold. */
export const EDITOR_SUB_MAP_PARAM = 'submap';

/** The editor's stage that holds what the game refuses a map for, which a
 *  draft opens on. */
export const REFUSALS_STAGE = 'check';

/** `?fix`: once the map is open, Sprawdzenie marks its first row that blocks play, the keyboard on the
 *  row's fix. */
export const EDITOR_FIX_PARAM = 'fix';

/** Whether the address `params` asks to mark the first row that blocks play. */
export const asksToFix = (params: URLSearchParams): boolean => params.has(EDITOR_FIX_PARAM);

/** The entry that opens the editor on draft `mapId` at Sprawdzenie, its first row that blocks play
 *  marked, which the editor reads from the map itself. */
export function draftEntry(mapId: string): string {
  const search = new URLSearchParams(editorEntry(mapId, REFUSALS_STAGE));
  search.set(EDITOR_FIX_PARAM, '');
  return `?${search}`;
}

/** The entry that opens the editor, on map `mapId` where one is given, on its stage `stage` and, where
 *  one is given, its sub-map `subMap`. */
export function editorEntry(mapId?: string, stage?: string, subMap?: string | null): string {
  if (mapId === undefined) return `?${EDITOR_PARAM}`;
  const search = new URLSearchParams({ [EDITOR_PARAM]: mapId });
  if (stage !== undefined) search.set(EDITOR_STAGE_PARAM, stage);
  if (subMap != null) search.set(EDITOR_SUB_MAP_PARAM, subMap);
  return `?${search}`;
}

/** `?editorReturn=<mapId>:<stage>[:<subMap>]`: the match was started from the editor on map `mapId`,
 *  and its pause menu leads back there, to stage `stage` of its main map or of sub-map `subMap`. Only
 *  the live session carries it, never a save. */
export const EDITOR_RETURN_PARAM = 'editorReturn';
const RETURN_SEPARATOR = ':';
/** A stage's id, as the editor names its stages; the editor passes over one it does not have. */
const STAGE_TOKEN = /^[a-z]+$/;
/** The parts of a way back without and with its sub-map. */
const RETURN_PARTS = { main: 2, subMap: 3 } as const;

/** Where a match started from the editor leads back to: a map, its stage, and the sub-map shown, null
 *  for its main map. */
export interface EditorReturn {
  readonly mapId: string;
  readonly stage: string;
  readonly subMap: string | null;
}

/** The way back a page's `params` carry, or null for none or one that names no map. A forged one can
 *  only open the editor, on a map of a valid id. */
export function editorReturnOf(params: URLSearchParams): EditorReturn | null {
  const raw = params.get(EDITOR_RETURN_PARAM);
  const parts = raw?.split(RETURN_SEPARATOR);
  if (parts === undefined || (parts.length !== RETURN_PARTS.main && parts.length !== RETURN_PARTS.subMap))
    return null;
  const [mapId = '', stage = '', subMap = null] = parts;
  if (!isMapId(mapId) || !STAGE_TOKEN.test(stage)) return null;
  // A sub-map's id as the format writes it; the editor opens the main map for one the map lacks.
  if (subMap !== null && !SubMapId.safeParse(subMap).success) return null;
  return { mapId, stage, subMap };
}

/** `search` with the way back `back` set on it. */
export function withEditorReturn(search: URLSearchParams, back: EditorReturn): URLSearchParams {
  const next = new URLSearchParams(search);
  const parts = [back.mapId, back.stage, ...(back.subMap === null ? [] : [back.subMap])];
  next.set(EDITOR_RETURN_PARAM, parts.join(RETURN_SEPARATOR));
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

/** The entry the way back opens: the editor on its map, stage and sub-map, told it came back from the
 *  match. */
export function editorReturnEntry(back: EditorReturn): string {
  const search = new URLSearchParams(editorEntry(back.mapId, back.stage, back.subMap));
  search.set(EDITOR_RETURNED_PARAM, '');
  return `?${search}`;
}

/** The entry „Zagraj” of the editor opens: the game's menu, which shows the lobby of the map `back`
 *  names and whose start there leads back. */
export const matchStartEntry = (back: EditorReturn): string =>
  `?${withEditorReturn(new URLSearchParams(), back)}`;
