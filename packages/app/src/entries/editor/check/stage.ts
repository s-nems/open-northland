import type { ProblemRow, ProblemSubject } from '@open-northland/editor/check';
import type { StageId } from '@open-northland/editor/model';
import type { ElevationField } from '@open-northland/render';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';
import type { CameraController } from '../../../view/camera/index.js';
import type { Problems } from '../shell/marks.js';
import type { Trail } from '../shell/trail.js';
import { createProblemList } from './list.js';
import { placeOf } from './place.js';
import { type ListMark, markedIndex, markRow, stepFrom } from './walk.js';
import './check.css';

/** The open map's problems: the editor's checks over the map, folded with its intended marks. */
export interface MapProblems {
  /** The rows now, in the list's order, rechecked where the map changed. */
  rows(): readonly ProblemRow[];
  /** Mark every finding of a warning row intended, or take the marks back: an edit of the map. */
  setIntended(row: ProblemRow, intended: boolean): void;
}

export interface CheckStageDeps {
  readonly words: EditorMessages;
  /** Null while no check runs on the map. */
  readonly problems: MapProblems | null;
  /** In cells, which a cell subject's index counts row by row. */
  readonly mapWidth: number;
  readonly elevation: ElevationField;
  readonly camera: Pick<CameraController, 'centreOn'>;
  readonly trail: Trail;
  readonly toast: (text: string) => void;
  /** The stage open now. */
  readonly stage: () => StageId;
  readonly openStage: (stage: StageId) => void;
  /** Read the rows again and show them in the list, the status bar and the tabs. */
  readonly showProblems: () => void;
}

/**
 * The Check stage (UI.md "Sprawdzenie"): the map's problem list, walked with F8 and Shift + F8. A row's
 * fix opens its stage and moves the view to its place; the trail then counts the walk and leads back to
 * the list. Inside Check a step or a click on a row only marks it and moves the view.
 */
export interface CheckStage {
  /** The stage's panel content: the stepper and the list. */
  readonly element: HTMLElement;
  /** The rows the list shows, which the tabs and the status bar count. */
  rows(): Problems;
  /** Read the rows again and draw the list. */
  refresh(): void;
  step(direction: 1 | -1): void;
  /** The author is on `stage` now; arriving at Check brings the current row into view. */
  stageOpened(stage: StageId): void;
}

export function createCheckStage(deps: CheckStageDeps): CheckStage {
  const { words } = deps;
  let rows: Problems = null;
  let mark: ListMark | null = null;
  const list = createProblemList(words, {
    mark: (index) => markAt(index),
    fix: (index, finding) => openFix(index, finding),
    setIntended(index, intended) {
      const row = rows?.[index];
      if (row === undefined || deps.problems === null) return;
      deps.problems.setIntended(row, intended);
      deps.showProblems();
    },
    step: (direction) => step(direction),
  });

  const draw = (): void => list.show(rows, rows === null ? null : markedIndex(rows, mark));
  const centre = (subject: ProblemSubject | undefined): void => {
    const at = subject === undefined ? null : placeOf(subject, deps.mapWidth, deps.elevation);
    if (at !== null) deps.camera.centreOn(at.x, at.y);
  };

  function markAt(index: number): void {
    if (rows === null) return;
    mark = markRow(rows, index);
    centre(rows[index]?.findings[0]?.subject);
    draw();
  }

  /** Open the row's stage at the fix of one of its findings, and leave the walk on the trail. */
  function openFix(index: number, finding: number): void {
    const row = rows?.[index];
    if (rows === null || row === undefined) return;
    mark = markRow(rows, index);
    if (deps.stage() !== row.stage) deps.openStage(row.stage);
    centre(row.findings[finding]?.subject);
    draw();
    const at = markedIndex(rows, mark);
    if (at === null) return;
    deps.trail.show(formatMessage(words.check.trail, { at: at + 1, count: rows.length }), 'check', {
      steps: [
        { label: words.check.previous, tip: words.check.previousTip, run: () => step(-1) },
        { label: words.check.next, tip: words.check.nextTip, run: () => step(1) },
      ],
      back: words.check.backToList,
    });
  }

  /** Walking reads the list again, so a fixed problem drops out and the numbers follow. */
  function step(direction: 1 | -1): void {
    deps.showProblems();
    const index = rows === null ? null : stepFrom(rows, mark, direction);
    if (index === null) deps.toast(rows === null ? words.check.notRunningWalk : words.check.emptyList);
    else if (deps.stage() !== 'check') openFix(index, 0);
    else {
      markAt(index);
      list.reveal();
    }
  }

  return {
    element: list.element,
    rows: () => rows,
    refresh() {
      rows = deps.problems?.rows() ?? null;
      draw();
    },
    step,
    stageOpened(stage) {
      if (stage === 'check') list.reveal();
    },
  };
}
