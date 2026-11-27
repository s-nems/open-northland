import { STAGES, type StageId } from '@open-northland/editor/model';
import { EDITOR_STAGE_PARAM } from '../../view/editor-address.js';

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
