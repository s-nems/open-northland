// The map model loads ahead of the client shell's address module, so a direct editor load links the
// editor's stylesheet ahead of the shared HUD stylesheet.
// biome-ignore assist/source/organizeImports: that load order
import type { SubMapId } from '@open-northland/data';
import { MAP_KINDS, readSide, type SideRefusal, STAGES, type StageId } from '@open-northland/editor/model';
import {
  EDITOR_FIX_PARAM,
  EDITOR_PARAM,
  EDITOR_RETURNED_PARAM,
  EDITOR_STAGE_PARAM,
  EDITOR_SUB_MAP_PARAM,
  type EditorReturn,
  NEW_MAP_PARAMS,
} from '@open-northland/client-shell/address/editor-address';
import { heldPicturePlan, holdPicturePlan } from './first-screen/picture/handoff.js';
import { DEFAULT_GROUND, DEFAULT_SIDE, type NewMapRequest, typedName } from './first-screen/request.js';
import type { RestoredVersion } from './versions/stored-map.js';

/** The stage a map opens on when its address names none the editor has. */
export const OPENING_STAGE: StageId = 'terrain';

const isStage = (value: string | null): value is StageId => STAGES.some((stage) => stage === value);

/** The stage the editor's address `params` opens the map on. */
export function addressedStage(params: URLSearchParams): StageId {
  const named = params.get(EDITOR_STAGE_PARAM);
  return isStage(named) ? named : OPENING_STAGE;
}

/** `href` naming `stage` as the open one, so a reload or a way back opens the map there again. */
export function withStage(href: string, stage: StageId): URL {
  const url = new URL(href);
  url.searchParams.set(EDITOR_STAGE_PARAM, stage);
  return url;
}

/** The sub-map the editor's address `params` opens among those `held`, null for the main map. A link
 *  may carry anything: one naming a sub-map the map does not hold, a forged one or one deleted since
 *  among them, opens the main map, and `missing` says so. */
export function addressedSubMap(
  params: URLSearchParams,
  held: Iterable<SubMapId>,
): { readonly subMap: SubMapId | null; readonly missing: boolean } {
  const addressed = params.get(EDITOR_SUB_MAP_PARAM);
  const subMap = [...held].find((id) => id === addressed) ?? null;
  return { subMap, missing: addressed !== null && subMap === null };
}

/** `href` naming `subMap` as the one shown, or the main map for null, so a reload opens it again. */
export function withSubMap(href: string, subMap: SubMapId | null): URL {
  const url = new URL(href);
  if (subMap === null) url.searchParams.delete(EDITOR_SUB_MAP_PARAM);
  else url.searchParams.set(EDITOR_SUB_MAP_PARAM, subMap);
  return url;
}

/** `?play`: the map opens and asks at once about its match start, as „Zagraj” on a library card does. */
const PLAY_PARAM = 'play';

/** Whether the address `params` asks about the match start once the map is open. */
export const asksToPlay = (params: URLSearchParams): boolean => params.has(PLAY_PARAM);

/** Whether the editor opens by a match's way back, which it says once. */
export const cameBack = (params: URLSearchParams): boolean => params.has(EDITOR_RETURNED_PARAM);

/** Whether the address `params` opens its map to edit it: neither to ask about its match start nor by
 *  a match's way back. */
export const editsMap = (params: URLSearchParams): boolean => !asksToPlay(params) && !cameBack(params);

/** The way back of a match on a map the desktop serves from a zip, which plays in place; a way back
 *  that finds it still there opens the library (`editsMap`). */
export const playedInPlace = (mapId: string): EditorReturn => ({ mapId, stage: OPENING_STAGE, subMap: null });

/** `?restored=<version>&before=<version>`: the map opens just after a restore wrote the first version of
 *  it into it and kept it as it was as the second. */
const RESTORED_PARAM = 'restored';
const BEFORE_RESTORE_PARAM = 'before';

/** Whether the address `params` opens a map a restore just wrote. */
export const opensRestored = (params: URLSearchParams): boolean => params.has(RESTORED_PARAM);

/** What the restore did that just wrote the map the address `params` opens; null for an address of no
 *  restore, or one that names no version. */
export function restoredVersion(params: URLSearchParams): RestoredVersion | null {
  const version = params.get(RESTORED_PARAM);
  return version ? { version, before: params.get(BEFORE_RESTORE_PARAM) ?? '' } : null;
}

/** `href` without what it asks once the map is open: the question about the match start, the fix to
 *  show, the word that it came back from a match and the word that a restore wrote it, so a reload
 *  opens the map without any of them. */
export function withoutAsking(href: string): URL {
  const url = new URL(href);
  for (const once of [
    PLAY_PARAM,
    EDITOR_FIX_PARAM,
    EDITOR_RETURNED_PARAM,
    RESTORED_PARAM,
    BEFORE_RESTORE_PARAM,
  ])
    url.searchParams.delete(once);
  return url;
}

/** The editor's address for map `mapId` with the page's carried settings `carried`; with `play`, it asks
 *  about the match start once the map is open. */
export function openingSearch(mapId: string, play: boolean, carried: URLSearchParams): string {
  const search = new URLSearchParams(carried);
  search.set(EDITOR_PARAM, mapId);
  if (play) search.set(PLAY_PARAM, '');
  return `?${search}`;
}

/** The editor's address for map `mapId`, into which a restore just wrote a version (null for a map file
 *  read in its place), with the page's carried settings `carried`. */
export function restoredSearch(
  mapId: string,
  restored: RestoredVersion | null,
  carried: URLSearchParams,
): string {
  const search = new URLSearchParams(openingSearch(mapId, false, carried));
  search.set(RESTORED_PARAM, restored?.version ?? '');
  if (restored !== null) search.set(BEFORE_RESTORE_PARAM, restored.before);
  return `?${search}`;
}

/** The editor's address for the new map `request` asks for, with the page's carried settings `carried`;
 *  the ground of a picture stays in the page (`holdPicturePlan`), which the address names by its token. */
export function newMapSearch(request: NewMapRequest, carried: URLSearchParams): string {
  const search = new URLSearchParams(carried);
  search.set(EDITOR_PARAM, '');
  search.set(NEW_MAP_PARAMS.kind, request.kind);
  if (request.picture === undefined) {
    search.set(NEW_MAP_PARAMS.width, String(request.size.width));
    search.set(NEW_MAP_PARAMS.height, String(request.size.height));
  } else {
    search.set(NEW_MAP_PARAMS.picture, holdPicturePlan(request.picture));
  }
  search.set(NEW_MAP_PARAMS.ground, request.ground);
  if (request.name !== '') search.set(NEW_MAP_PARAMS.name, request.name);
  return `?${search}`;
}

/** `href` of a map the library now holds as `mapId`: its own id, without what asked for a new map, so a
 *  reload opens the saved map. */
export function savedAddress(href: string, mapId: string): URL {
  const url = new URL(href);
  url.searchParams.set(EDITOR_PARAM, mapId);
  for (const param of Object.values(NEW_MAP_PARAMS)) url.searchParams.delete(param);
  return url;
}

/** Why an address names no new map the editor makes: a kind it lacks, a side it refuses, a ground
 *  none of the offered, or a picture the page no longer holds. */
export type NewMapRefusal =
  | { readonly refused: 'kind' }
  | { readonly refused: 'side'; readonly why: SideRefusal }
  | { readonly refused: 'ground' }
  | { readonly refused: 'picture' };

/**
 * The new map `params` asks for, or null where they ask for none. Every part is read as a link may
 * carry anything: the kind is one of the two, each side a whole number the editor takes, the ground one
 * of `grounds`, a picture's token one the page holds the plan of, whose size it takes; a missing side
 * or ground takes the default, and the name is cleaned as its field takes it.
 */
export function readNewMapRequest(
  params: URLSearchParams,
  grounds: readonly string[],
): NewMapRequest | NewMapRefusal | null {
  const kind = params.get(NEW_MAP_PARAMS.kind);
  if (kind === null) return null;
  const known = MAP_KINDS.find((each) => each === kind);
  if (known === undefined) return { refused: 'kind' };
  const ground = params.get(NEW_MAP_PARAMS.ground) ?? DEFAULT_GROUND;
  if (!grounds.includes(ground)) return { refused: 'ground' };
  const name = typedName(params.get(NEW_MAP_PARAMS.name) ?? '');
  const token = params.get(NEW_MAP_PARAMS.picture);
  if (token !== null) {
    const picture = heldPicturePlan(token);
    if (picture === null) return { refused: 'picture' };
    return { kind: known, size: picture.size, ground, name, picture };
  }
  const read = (param: string) => readSide(params.get(param) ?? String(DEFAULT_SIDE));
  const width = read(NEW_MAP_PARAMS.width);
  const height = read(NEW_MAP_PARAMS.height);
  if ('refused' in width) return { refused: 'side', why: width.refused };
  if ('refused' in height) return { refused: 'side', why: height.refused };
  return { kind: known, size: { width: width.side, height: height.side }, ground, name };
}
