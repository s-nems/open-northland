import type { SubMapId } from '@open-northland/data';
import type { History, StepInfo } from '@open-northland/editor/history';
import type { MapModel, StageId } from '@open-northland/editor/model';
import type { ScriptDocument } from '@open-northland/map-format';
import { type EditorMessages, editorText } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';
import type { FlowPresence } from '../../stages/rules/flow/window.js';
import type { TrailEntry } from '../status/trail.js';
import type { ShellNotice } from './landing.js';
import { keyboardBackTo, type StageLinks } from './links.js';

export interface UndoTravelDeps {
  readonly words: EditorMessages;
  readonly history: History;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows. */
  readonly shown: SubMapId | null;
  /** The stage open now. */
  readonly stage: () => StageId;
  readonly openStage: (stage: StageId) => void;
  /** Asked before a step runs; what it gives answers after the step whether the stage open now shows
   *  what the step changed of another stage, as „Przebieg” does (`flowHolds`): no travel. */
  readonly holding: () => (step: StepInfo) => boolean;
  readonly trailBack: StageLinks['trailBack'];
  /** Shows the main map or sub-map `subMap` in place of the one shown, saying `notice` as it opens. */
  readonly showScope: (subMap: SubMapId | null, notice: ShellNotice) => void;
  /** The title sub-map `subMap` is named by. */
  readonly subMapTitle: (subMap: SubMapId) => string;
  /** Told the stage of a step whose scope shows anew, which the new view opens on. */
  readonly onStage: (stage: StageId) => void;
  /** Told after an undo or redo of `step` changed the map shown, on the step's stage. */
  readonly travelled: (step: StepInfo) => void;
  readonly toast: (text: string) => void;
}

/** What of a script „Przebieg” shows: its rules and the computer seats' plans. */
type FlowScript = Pick<ScriptDocument, 'folders' | 'computer'>;

/**
 * Whether „Przebieg”, as it stands while `stage` is open, shows what a step changed of another stage,
 * read before the step from `script`, the script shown as it stands at each call. Over Gracze it shows
 * the rules, so a step of Reguły shows there where it changed a rule or their order; over Reguły it
 * shows the plan its pane holds, so a step of Gracze shows there where it changed that plan.
 */
export function flowHolds(
  stage: StageId,
  flow: FlowPresence,
  script: () => FlowScript,
): (step: StepInfo) => boolean {
  const before = script();
  return (step) => {
    const after = script();
    if (step.stage === 'rules')
      return stage === 'players' && flow.kind !== 'closed' && !sameRules(before, after);
    if (step.stage !== 'players' || stage !== 'rules' || flow.kind !== 'plan') return false;
    const planOf = (of: FlowScript) => of.computer.find((plan) => plan.seat === flow.seat);
    return planOf(before) !== planOf(after);
  };
}

/** Whether `a` and `b` hold the very same rules in the same order; an edit replaces a rule it changes. */
function sameRules(a: FlowScript, b: FlowScript): boolean {
  if (a.folders === b.folders) return true;
  const rulesOf = (of: FlowScript) => of.folders.flatMap((folder) => folder.rules);
  const [first, second] = [rulesOf(a), rulesOf(b)];
  return first.length === second.length && first.every((rule, at) => rule === second[at]);
}

/** Undo or redo one step; a step of another stage opens that stage and leaves the way back, and a
 *  step on the stage that trail leads from says what it did there. */
export function createUndoTravel(deps: UndoTravelDeps): (direction: 'undo' | 'redo') => void {
  const { words, history, model, shown } = deps;
  const shell = words.shell;
  const stageName = (stage: StageId): string => words[stage].name;
  /** The trail an undo or redo left on the stage it opened, which a further step of that stage renames. */
  let travelled: { readonly entry: TrailEntry; readonly on: StageId } | null = null;
  return (direction) => {
    // Nothing to step to, or a step still being made, which a history refuses to undo.
    if ((direction === 'undo' ? history.nextUndo : history.nextRedo) === null) return;
    const from = deps.stage();
    const holds = deps.holding();
    // The scopes whose documents the step changes; the map-wide meta and the list of sub-maps are none.
    const touched = new Set<SubMapId | null>();
    const stopWatching = model.listen((change) => {
      if (change.kind === 'subMap' || (change.kind === 'document' && change.document === 'meta')) return;
      touched.add(change.subMap);
    });
    let step: StepInfo | null;
    try {
      step = direction === 'undo' ? history.undo() : history.redo();
    } finally {
      stopWatching();
    }
    if (step === null) return;
    const own = words.subMaps;
    if (shown !== null && !model.subMaps.has(shown)) {
      // The step took the sub-map shown away: the main map shows and names the step.
      const text = formatMessage(direction === 'undo' ? own.undone : own.redone, {
        step: editorText(words, step.name),
        scope: own.scopeMain,
      });
      deps.showScope(null, { text, undo: false });
      return;
    }
    const [elsewhere] = touched;
    if (elsewhere !== undefined && !touched.has(shown)) {
      // A step of another scope shows that scope, on the step's stage, and says so as it opens.
      deps.onStage(step.stage);
      const scope =
        elsewhere === null
          ? own.scopeMain
          : formatMessage(own.scopeSub, { title: deps.subMapTitle(elsewhere) });
      const said = formatMessage(direction === 'undo' ? own.undone : own.redone, {
        step: editorText(words, step.name),
        scope,
      });
      deps.showScope(elsewhere, { text: said, undo: false });
      return;
    }
    const where = stageName(step.stage);
    const said = formatMessage(direction === 'undo' ? shell.trailUndone : shell.trailRedone, {
      stage: where,
    });
    // The stage is named only where the step took the author to it.
    const here = step.stage === from || holds(step);
    if (!here) {
      // The way back gives the keyboard back to the control the step was pressed on.
      const left = document.activeElement;
      deps.openStage(step.stage);
      travelled = { entry: deps.trailBack(from, said, keyboardBackTo(left)), on: step.stage };
    } else if (travelled?.on === step.stage && travelled.entry.current) travelled.entry.relabel(said);
    deps.travelled(step);
    const template =
      direction === 'undo'
        ? here
          ? shell.toastUndoneHere
          : shell.toastUndone
        : here
          ? shell.toastRedoneHere
          : shell.toastRedone;
    deps.toast(formatMessage(template, { step: editorText(words, step.name), stage: where }));
  };
}
