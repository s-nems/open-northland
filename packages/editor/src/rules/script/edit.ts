import type {
  MetaDocument,
  ScriptDocument,
  StringsDocument,
  SubMapId,
} from '@open-northland/data/map-format';
import { commitDocumentEdit, type DocumentSwap, type History } from '../../history/index.js';
import type { CatalogueText, MapModel, ModelPart } from '../../model/index.js';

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
  | 'goalText'
  | 'require'
  | 'skip'
  | 'restore'
  | 'repeat'
  | 'once'
  | 'pause'
  | 'newCondition'
  | 'newAction'
  | 'changeCondition'
  | 'changeAction'
  | 'deleteCondition'
  | 'deleteAction'
  | 'moveAction'
  | 'newFolder'
  | 'folderLabel'
  | 'deletePlace'
  | 'deleteGroup'
  | 'deleteTribute'
  | 'deleteSignal'
  | 'duplicateRule'
  | 'duplicateFolder'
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
  | 'ending';

/** A script made from `base` by one edit, the name of its undo step and the parts of the map model it
 *  touched. `script` is `base` itself when the edit changed nothing. */
export interface ScriptEdit {
  readonly base: ScriptDocument;
  readonly script: ScriptDocument;
  readonly step: CatalogueText;
  readonly parts: readonly ModelPart[];
}

/** A script edit of the main map that changes the meta document too, from `baseMeta` to `meta`. */
export type MetaScriptEdit = ScriptEdit & {
  readonly baseMeta: MetaDocument;
  readonly meta: MetaDocument;
};

/** A script edit that writes texts too: the scope's strings document from `baseStrings` to `strings`. */
export type TextScriptEdit = ScriptEdit & {
  readonly baseStrings: StringsDocument;
  readonly strings: StringsDocument;
};

export function ruleStep(step: RuleStep, params: CatalogueText['params'] = {}): CatalogueText {
  return { key: `rules.steps.${step}`, params };
}

/**
 * Puts the script of `edit` in place of the script of `subMap` and records the undo step. Refuses an
 * edit made from another script than the one in place, which would undo the edits in between. An
 * edit that changed nothing records none.
 */
export function commitScriptEdit(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  edit: ScriptEdit,
): void {
  commitDocumentEdit(model, history, {
    stage: 'rules',
    subMap,
    step: edit.step,
    swaps: [scriptSwap(subMap, edit)],
  });
}

function scriptSwap(subMap: SubMapId | null, { base, script, parts }: ScriptEdit): DocumentSwap {
  return { document: 'script', subMap, base, next: script, parts };
}

/** As {@link commitScriptEdit} for the main map, with the meta document of `edit` put in place and
 *  undone in the same step; refuses an edit made from another meta document than the one in place. */
export function commitEndingEdit(model: MapModel, history: History, edit: MetaScriptEdit): void {
  commitDocumentEdit(model, history, {
    stage: 'rules',
    subMap: null,
    step: edit.step,
    swaps: [
      scriptSwap(null, edit),
      { document: 'meta', base: edit.baseMeta, next: edit.meta, parts: META_PARTS },
    ],
  });
}

/** As {@link commitScriptEdit}, with the strings document of `edit` put in place and undone in the same
 *  step; refuses an edit made from another strings document than the one in place. */
export function commitTextEdit(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  edit: TextScriptEdit,
): void {
  commitDocumentEdit(model, history, {
    stage: 'rules',
    subMap,
    step: edit.step,
    swaps: [
      scriptSwap(subMap, edit),
      { document: 'strings', subMap, base: edit.baseStrings, next: edit.strings, parts: TEXT_PARTS },
    ],
  });
}

/** The parts of the model a change of the meta document's ending touches. */
const META_PARTS = ['rules'] as const;
/** The parts of the model a change of the texts touches. */
const TEXT_PARTS = ['texts'] as const;
