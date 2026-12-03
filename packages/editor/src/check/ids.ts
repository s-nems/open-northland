import {
  isRefusalReason,
  type RefusalReason,
  VALIDATION_STAGES,
  type ValidationStage,
} from '@open-northland/map-format';
import { type ModelPart, STAGES, type StageId } from '../model/index.js';

/**
 * `warning`: worth checking, may be marked intended. `todo`: a step before the first game. A step
 * that `replacesPlayable` fires only while the map has no player; it then hides the Playable refusals
 * and blocks play in their place, and once a player exists the Playable refusals show instead.
 * `reads` are the parts of the map whose change runs the check again.
 */
export type CheckDefinition =
  | { readonly severity: 'warning'; readonly reads: readonly ModelPart[] }
  | { readonly severity: 'todo'; readonly reads: readonly ModelPart[]; readonly replacesPlayable?: true };

/** A reason the game's stages refuse the map for: it blocks play from its stage on. */
export interface RefusalDefinition {
  readonly severity: 'blocks';
  readonly refusal: ValidationStage;
}

/** What the checks of the ground read: the ground lattice, the fish, the units and the seats. */
const GROUND: readonly ModelPart[] = ['terrain', 'objects', 'units', 'seats'];
/** Every part of the map, which the format's validator reads. */
const WHOLE_MAP: readonly ModelPart[] = ['terrain', 'objects', 'units', 'seats', 'rules', 'texts', 'assets'];

/**
 * The editor's own checks, `<stage>.<camelCase>`, the stage being the one that fixes the problem.
 * The editor's document stores ids in its `intended` marks: renaming one drops the marks made under the
 * old id at the next save. Table order is the order of rows within a section of the list.
 */
export const CHECKS = {
  'rules.noWayToWin': { severity: 'warning', reads: ['rules', 'seats', 'texts'] },
  'rules.endingWaiting': { severity: 'warning', reads: ['rules', 'seats', 'texts'] },
  'rules.endingOutdated': { severity: 'warning', reads: ['rules', 'seats', 'texts'] },
  'rules.victoryWithoutLobby': { severity: 'warning', reads: WHOLE_MAP },
  'players.addPlayers': { severity: 'todo', reads: ['seats'], replacesPlayable: true },
  'players.placeStarts': { severity: 'todo', reads: ['seats'], replacesPlayable: true },
  'players.subMapWithoutPlayers': { severity: 'todo', reads: ['seats'] },
  'players.computerWithoutUnit': { severity: 'warning', reads: ['seats', 'units', 'rules'] },
  'players.noHeadquarters': { severity: 'warning', reads: ['seats', 'units', 'rules'] },
  'players.closedWithUnits': { severity: 'warning', reads: ['seats', 'units', 'rules'] },
  'players.closedNamedByRules': { severity: 'warning', reads: ['seats', 'units', 'rules'] },
  'players.offerAtNoComputer': { severity: 'warning', reads: ['seats', 'units', 'rules'] },
  'players.defendWithoutCap': { severity: 'warning', reads: ['seats'] },
  'players.foreignBuildings': { severity: 'warning', reads: ['seats', 'units'] },
  'players.unreachableStart': { severity: 'warning', reads: GROUND },
  'players.unlistedSeat': { severity: 'warning', reads: WHOLE_MAP },
  'rules.neverSwitchedOn': { severity: 'warning', reads: ['rules', 'units'] },
  'rules.anyWithoutConditions': { severity: 'warning', reads: ['rules', 'units'] },
  'rules.pauseUnpaced': { severity: 'warning', reads: ['rules', 'units'] },
  'rules.untaggedGroup': { severity: 'warning', reads: ['rules', 'units'] },
  'rules.emptyGroupDied': { severity: 'warning', reads: ['rules', 'units'] },
  'rules.tributeWithoutGoods': { severity: 'warning', reads: ['rules'] },
  'rules.signalUnheard': { severity: 'warning', reads: ['rules', 'seats'] },
  'rules.countUngroups': { severity: 'warning', reads: ['rules', 'units'] },
  'rules.repeatWithoutPause': { severity: 'warning', reads: WHOLE_MAP },
  'rules.placeOffMap': { severity: 'warning', reads: WHOLE_MAP },
  'rules.unusedPlace': { severity: 'warning', reads: ['rules', 'seats'] },
  'rules.unusedGroup': { severity: 'warning', reads: ['rules', 'seats', 'units'] },
  'rules.endingFolderGone': { severity: 'warning', reads: WHOLE_MAP },
  'texts.writeDescription': { severity: 'todo', reads: ['texts'] },
  'texts.missingTranslations': { severity: 'warning', reads: ['texts', 'rules', 'seats'] },
  'texts.missingMainLanguage': { severity: 'warning', reads: WHOLE_MAP },
  'texts.unusedFile': { severity: 'warning', reads: WHOLE_MAP },
  'terrain.unknownMaterial': { severity: 'warning', reads: WHOLE_MAP },
  'terrain.unknownPattern': { severity: 'warning', reads: WHOLE_MAP },
  'terrain.unknownTransition': { severity: 'warning', reads: WHOLE_MAP },
  'objects.fishOffWater': { severity: 'warning', reads: GROUND },
  'objects.unitOffLand': { severity: 'warning', reads: GROUND },
  'objects.houseInWater': { severity: 'warning', reads: GROUND },
  'objects.unknownObjectType': { severity: 'warning', reads: WHOLE_MAP },
  'objects.ignoredLink': { severity: 'warning', reads: ['units'] },
  'check.staleMark': { severity: 'warning', reads: WHOLE_MAP },
  // What converting an original-format map could not carry over: they read the conversion's notes,
  // which no edit changes.
  'players.convertedNoScript': { severity: 'warning', reads: [] },
  'texts.convertedNoTexts': { severity: 'warning', reads: [] },
  'rules.convertedLines': { severity: 'warning', reads: [] },
  'rules.convertedLost': { severity: 'warning', reads: [] },
  'players.convertedUnread': { severity: 'warning', reads: [] },
  'objects.convertedSkipped': { severity: 'warning', reads: [] },
  'objects.convertedDetails': { severity: 'warning', reads: [] },
  'texts.convertedMissingTexts': { severity: 'warning', reads: [] },
  'texts.convertedMissingPages': { severity: 'warning', reads: [] },
} as const satisfies Readonly<Record<`${StageId}.${string}`, CheckDefinition>>;

export type EditorCheckId = keyof typeof CHECKS;

/** Every check id: the editor's own, and the reasons of the game's stages (`references.emptyField`),
 *  which the format's validator names and which block play. */
export type CheckId = EditorCheckId | RefusalReason;

export function definitionOf(id: CheckId): CheckDefinition | RefusalDefinition {
  if (isRefusalReason(id)) return { severity: 'blocks', refusal: refusalStageOf(id) };
  return CHECKS[id];
}

/** The editor stage that an editor check's id names. */
export function stageOfCheck(id: EditorCheckId): StageId {
  const stage = STAGES.find((candidate) => id.startsWith(`${candidate}.`));
  if (stage === undefined) throw new Error(`check id ${id} names no stage`);
  return stage;
}

/** The game's stage that refuses the map for `reason`, which its id names. */
function refusalStageOf(reason: RefusalReason): ValidationStage {
  const stage = VALIDATION_STAGES.find((candidate) => reason.startsWith(`${candidate}.`));
  if (stage === undefined) throw new Error(`refusal ${reason} names no stage`);
  return stage;
}
