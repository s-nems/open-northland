import type { MetaDocument, ScriptDocument } from '@open-northland/data/map-format';
import { commitDocumentEdit, type DocumentSwap, type History } from '../history/index.js';
import type { CatalogueText, MapModel, ModelPart } from '../model/index.js';

/** The undo steps of the Players stage, each a key under `players.steps` of the editor catalogue. */
export const PLAYER_STEPS = [
  'addPlayers',
  'addPlayer',
  'colour',
  'name',
  'tribe',
  'control',
  'team',
  'stance',
  'bothWays',
  'lock',
  'neverDies',
  'hideInMenu',
  'paper',
  'ban',
  'unban',
  'start',
  'moveStart',
  'kit',
  'people',
  'stock',
  'buildings',
  'copyStart',
  'deleteSeat',
  'offer',
  'oreYield',
  'fixedColours',
  'planSwitch',
  'planPeople',
  'planPost',
  'conditionAdd',
  'condition',
  'conditionRemove',
  'conditionMove',
  'taskAdd',
  'task',
  'taskRemove',
  'taskMove',
] as const;
export type PlayerStep = (typeof PLAYER_STEPS)[number];

export function playerStep(step: PlayerStep, params: CatalogueText['params'] = {}): CatalogueText {
  return { key: `players.steps.${step}`, params };
}

/** Documents of the main map made from those in place by one edit of the Players stage, with the name
 *  of its undo step. A document the edit left as it was keeps its object. */
export interface PlayersEdit {
  readonly step: CatalogueText;
  readonly swaps: readonly DocumentSwap[];
}

/** The parts of the map model an edit of the seats, their relations or room defaults touches, and one
 *  of a start's units besides. */
const SEAT_PARTS = ['seats'] as const;
const START_PARTS = ['seats', 'units'] as const;

/** The swap that puts `next` in place of the main map's script `base`. */
export function scriptSwap(
  base: ScriptDocument,
  next: ScriptDocument,
  parts: readonly ModelPart[] = SEAT_PARTS,
): DocumentSwap {
  return { document: 'script', subMap: null, base, next, parts };
}

/** The swap that puts `next` in place of the meta document `base`. */
export function metaSwap(base: MetaDocument, next: MetaDocument): DocumentSwap {
  return { document: 'meta', base, next, parts: SEAT_PARTS };
}

/** An edit of the main map's script alone. */
export function scriptEdit(step: CatalogueText, base: ScriptDocument, next: ScriptDocument): PlayersEdit {
  return { step, swaps: [scriptSwap(base, next)] };
}

/** An edit of the main map's script that places, moves or takes away a start's units. */
export function startEdit(step: CatalogueText, base: ScriptDocument, next: ScriptDocument): PlayersEdit {
  return { step, swaps: [scriptSwap(base, next, START_PARTS)] };
}

/** Puts the documents of `edit` in place as one undo step of the Players stage; refuses an edit made
 *  from other documents than those in place. An edit that changed nothing records no step. */
export function commitPlayersEdit(model: MapModel, history: History, edit: PlayersEdit): void {
  commitDocumentEdit(model, history, { stage: 'players', subMap: null, step: edit.step, swaps: edit.swaps });
}
