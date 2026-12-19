import type { SubMapId } from '@open-northland/data';
import type { ScriptDocument, TextId, TextsDocument } from '@open-northland/map-format';
import {
  commitDocumentEdit,
  type DocumentSwap,
  type History,
  type RecordChange,
} from '../../history/index.js';
import {
  type CatalogueText,
  type EditorDocument,
  type MapModel,
  type ModelPart,
  scopeOfDocument,
} from '../../model/index.js';
import type { TextEdit } from '../../texts/edit.js';
import { recordsSwap } from '../../texts/records.js';

/** The undo steps of the rules, each a key under `rules.steps` of the editor catalogue. */
export type RuleStep =
  | 'newRule'
  | 'deleteRules'
  | 'moveRule'
  | 'label'
  | 'switchOn'
  | 'switchOff'
  | 'showGoal'
  | 'hideGoal'
  | 'objective'
  | 'ownText'
  | 'require'
  | 'skip'
  | 'restore'
  | 'repeat'
  | 'once'
  | 'pause'
  | 'newCondition'
  | 'newAction'
  | 'newLink'
  | 'deleteLink'
  | 'moveLink'
  | 'changeCondition'
  | 'changeAction'
  | 'deleteCondition'
  | 'deleteAction'
  | 'duplicateCondition'
  | 'duplicateAction'
  | 'moveAction'
  | 'moveCondition'
  | 'conditionToRule'
  | 'actionToRule'
  | 'newFolder'
  | 'folderLabel'
  | 'removeFolder'
  | 'deletePlace'
  | 'deleteGroup'
  | 'deleteTribute'
  | 'deleteSignal'
  | 'deleteCounter'
  | 'deleteButton'
  | 'deleteQuestion'
  | 'newPoint'
  | 'newArea'
  | 'newSquare'
  | 'newRoute'
  | 'newGroup'
  | 'newTribute'
  | 'newSignal'
  | 'newCounter'
  | 'newButton'
  | 'newQuestion'
  | 'placeLabel'
  | 'placeFollows'
  | 'ruleSeats'
  | 'ruleOnce'
  | 'perSeat'
  | 'oneForAll'
  | 'seatNode'
  | 'seatNodeCleared'
  | 'groupLabel'
  | 'tributeLabel'
  | 'signalLabel'
  | 'counterLabel'
  | 'buttonLabel'
  | 'buttonText'
  | 'buttonHint'
  | 'buttonIcon'
  | 'buttonPinned'
  | 'buttonOnce'
  | 'buttonShownAtStart'
  | 'buttonCooldown'
  | 'buttonCost'
  | 'questionLabel'
  | 'questionTitle'
  | 'questionText'
  | 'questionPicture'
  | 'questionAnswerText'
  | 'questionAnswerIcon'
  | 'newQuestionAnswer'
  | 'deleteQuestionAnswer'
  | 'questionComputerAnswer'
  | 'counterStart'
  | 'counterValues'
  | 'counterOption'
  | 'shareCounter'
  | 'unshareCounter'
  | 'objectiveCounter'
  | 'objectiveCountdown'
  | 'objectiveSeat'
  | 'negateCondition'
  | 'movePoint'
  | 'moveArea'
  | 'moveSquare'
  | 'areaRange'
  | 'squareHalf'
  | 'routeNodeMoved'
  | 'routeNodeAdded'
  | 'routeNodeRemoved'
  | 'routeReversed'
  | 'routeRedrawn'
  | 'marchChainMerged'
  | 'emptyGroup'
  | 'groupClothing'
  | 'openTribute'
  | 'paidRule'
  | 'sendingRule'
  | 'showingRule'
  | 'pressedRule'
  | 'askingRule'
  | 'answeredRule'
  | 'chestRule'
  | 'joinGroup'
  | 'leaveGroup'
  | 'duplicateRule'
  | 'duplicateRules'
  | 'moveRules'
  | 'activeRules'
  | 'inactiveRules'
  | 'skipRules'
  | 'restoreRules'
  | 'replaceSeat'
  | 'replacePlace'
  | 'shiftTimes'
  | 'bothWays'
  | 'unlock'
  | 'equipment'
  | 'ending'
  | 'recipe'
  | 'addSubMap'
  | 'deleteSubMap'
  /** A batch an AI agent wrote, named after the agent's `note`. */
  | 'agent';

/** A script made from `base` by one edit, the name of its undo step and the parts of the map model it
 *  touched. `script` is `base` itself when the edit changed nothing. */
export interface ScriptEdit {
  readonly base: ScriptDocument;
  readonly script: ScriptDocument;
  readonly step: CatalogueText;
  readonly parts: readonly ModelPart[];
}

/** A script edit that carries the editor's document from `baseEditor` to `editor`. */
export type EditorScriptEdit = ScriptEdit & {
  readonly baseEditor: EditorDocument;
  readonly editor: EditorDocument;
};

/** A script edit that writes texts too: `records` of the scope's texts document `baseStrings`. */
export type TextScriptEdit = ScriptEdit & {
  readonly baseStrings: TextsDocument;
  readonly records: ReadonlyMap<TextId, RecordChange>;
};

export function ruleStep(step: RuleStep, params: CatalogueText['params'] = {}): CatalogueText {
  return { key: `rules.steps.${step}`, params };
}

/**
 * Puts the script of `edit` in place of the script it was made from, of the main map or the sub-map its
 * header names, and records the undo step of that scope. Refuses an edit made from another script than
 * the one in place, which would undo the edits in between. An edit that changed nothing records none.
 */
export function commitScriptEdit(model: MapModel, history: History, edit: ScriptEdit): void {
  const subMap = scopeOfDocument(edit.base);
  commitDocumentEdit(model, history, { stage: 'rules', subMap, step: edit.step, swaps: [scriptSwap(edit)] });
}

/** One change of several maps' scripts, each edit from the script its map holds, under one step. */
export interface ScriptEdits {
  readonly step: CatalogueText;
  readonly edits: readonly ScriptEdit[];
}

/** Puts every script of `edits` in place as one undo step of the map `subMap`, the one the author works
 *  in: an undo leaves the author there, whichever maps' scripts it changes. Refuses as
 *  {@link commitScriptEdit} does. */
export function commitScriptEdits(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  { step, edits }: ScriptEdits,
): void {
  commitDocumentEdit(model, history, { stage: 'rules', subMap, step, swaps: edits.map(scriptSwap) });
}

function scriptSwap({ base, script, parts }: ScriptEdit): DocumentSwap {
  return { document: 'script', subMap: scopeOfDocument(base), base, next: script, parts };
}

/** As {@link commitScriptEdit}, with the editor's document of `edit` put in place and undone in the
 *  same step; refuses an edit made from another editor's document than the one in place. */
export function commitEndingEdit(model: MapModel, history: History, edit: EditorScriptEdit): void {
  commitDocumentEdit(model, history, {
    stage: 'rules',
    subMap: scopeOfDocument(edit.base),
    step: edit.step,
    swaps: [
      scriptSwap(edit),
      { document: 'editor', base: edit.baseEditor, next: edit.editor, parts: META_PARTS },
    ],
  });
}

/** As {@link commitScriptEdit}, with the records of `edit` written and undone in the same step; refuses
 *  an edit made from another texts document than the one in place. */
export function commitScriptAndTextsEdit(model: MapModel, history: History, edit: TextScriptEdit): void {
  const subMap = scopeOfDocument(edit.base);
  commitDocumentEdit(model, history, {
    stage: 'rules',
    subMap,
    step: edit.step,
    swaps: [scriptSwap(edit), recordsSwap(subMap, edit.baseStrings, edit.records)],
  });
}

/** As {@link commitScriptEdit}, with the documents `made` changes put in place and undone in the same
 *  step, named as `made` is: a new briefing page and its texts that a line names. */
export function commitScriptAndPageEdit(
  model: MapModel,
  history: History,
  edit: ScriptEdit,
  made: TextEdit,
): void {
  commitDocumentEdit(model, history, {
    stage: 'rules',
    subMap: scopeOfDocument(edit.base),
    step: made.step,
    swaps: [scriptSwap(edit), ...made.swaps],
  });
}

/** The parts of the model a change of the meta document's ending touches. */
const META_PARTS = ['rules'] as const;
