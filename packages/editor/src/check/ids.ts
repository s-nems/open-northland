import { STAGES, type StageId } from '../model/index.js';

/** The parts of the map model a check reads; a change marks the parts it touched. */
export type ModelPart = 'terrain' | 'objects' | 'units' | 'seats' | 'rules' | 'texts' | 'assets';

/** FORMAT.md "Validation" stages, in the loader's order; a refusal at any of them blocks play. */
export type ValidationStage =
  | 'size'
  | 'parse'
  | 'version'
  | 'shape'
  | 'identity'
  | 'references'
  | 'contentNames'
  | 'fit'
  | 'assets'
  | 'playable';

/**
 * `blocks`: the game refuses the map at `refusal`. `warning`: worth checking, may be marked intended.
 * `todo`: a step before the first game. A step that `replacesPlayable` fires only while the map has
 * no player; it then hides the Playable refusals and blocks play in their place, and once a player
 * exists the Playable refusals show instead.
 */
export type CheckDefinition =
  | { readonly severity: 'blocks'; readonly reads: readonly ModelPart[]; readonly refusal: ValidationStage }
  | { readonly severity: 'warning'; readonly reads: readonly ModelPart[] }
  | { readonly severity: 'todo'; readonly reads: readonly ModelPart[]; readonly replacesPlayable?: true };

/**
 * Every check id, `<stage>.<camelCase>`. Ids are stored in a map's `intended` marks: renaming one is
 * a format migration step. Table order is the order of rows within a section of the list.
 */
export const CHECKS = {
  'players.noPersonSeat': { severity: 'blocks', reads: ['seats'], refusal: 'playable' },
  'players.personSeatWithoutUnit': { severity: 'blocks', reads: ['seats', 'units'], refusal: 'playable' },
  'players.addPlayers': { severity: 'todo', reads: ['seats'], replacesPlayable: true },
  'players.placeStarts': { severity: 'todo', reads: ['seats'], replacesPlayable: true },
  'texts.writeDescription': { severity: 'todo', reads: ['texts'] },
  'terrain.unknownMaterial': { severity: 'warning', reads: ['terrain'] },
} as const satisfies Readonly<Record<`${StageId}.${string}`, CheckDefinition>>;

export type CheckId = keyof typeof CHECKS;

export function stageOfCheck(id: CheckId): StageId {
  const stage = STAGES.find((candidate) => id.startsWith(`${candidate}.`));
  if (stage === undefined) throw new Error(`check id ${id} names no stage`);
  return stage;
}
