import { STAGES, type StageId } from '@open-northland/editor/model';
import { EDITOR_FIX_PARAM, EDITOR_PARAM, EDITOR_STAGE_PARAM } from '../../view/editor-address.js';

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

/** `?play`: the map opens and asks at once about its match start, as „Zagraj” on a library card does. */
const PLAY_PARAM = 'play';

/** Whether the address `params` asks about the match start once the map is open. */
export const asksToPlay = (params: URLSearchParams): boolean => params.has(PLAY_PARAM);

/** `href` without what it asks once the map is open, the question about the match start and the fix
 *  to show, so a reload opens the map without either. */
export function withoutAsking(href: string): URL {
  const url = new URL(href);
  url.searchParams.delete(PLAY_PARAM);
  url.searchParams.delete(EDITOR_FIX_PARAM);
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
