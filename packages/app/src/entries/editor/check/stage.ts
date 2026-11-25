import type { ProblemRow, ProblemSubject } from '@open-northland/editor/check';
import type { StageId } from '@open-northland/editor/model';
import type { ElevationField } from '@open-northland/render/data';
import { type EditorMessages, editorEach } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';
import type { CameraController } from '../../../view/camera/index.js';
import type { Problems } from '../shell/marks.js';
import type { Trail, TrailEntry } from '../shell/trail.js';
import { createProblemList, type ListState, rowSentence } from './list.js';
import { createPlaceMarker } from './marker.js';
import { placeOf } from './place.js';
import { followMark, type ListMark, markStop, stepFrom, type WalkStop, walked, whereIs } from './walk.js';
import './check.css';

/** The open map's problems: the editor's checks over the map, folded with its intended marks. */
export interface MapProblems {
  /** The rows now, in the report's order, rechecked where the map changed. */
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
  readonly camera: Pick<CameraController, 'centreOn' | 'uncoveredView'>;
  readonly trail: Trail;
  readonly toast: (text: string) => void;
  /** The stage open now. */
  readonly stage: () => StageId;
  readonly openStage: (stage: StageId) => void;
  /** Show the thing a finding is about in the stage that opened for it. */
  readonly show: (subject: ProblemSubject) => void;
  /** Read the rows again and show them in the list, the status bar and the tabs. */
  readonly showProblems: () => void;
}

/**
 * The Check stage (UI.md "Sprawdzenie"): the map's problem list, walked with F8 and Shift + F8 over what
 * is left to fix, finding by finding through a folded row. A row's fix opens its stage and moves the
 * view to its place, which a ring marks; the trail then counts the walk and leads back to the list.
 * Inside Check a step or a click on a row only marks it and moves the view.
 */
export interface CheckStage {
  /** The stage's panel content: the stepper and the list. */
  readonly element: HTMLElement;
  /** The layer over the map view the place's ring draws on. */
  readonly marker: HTMLElement;
  /** The rows the list shows, which the tabs and the status bar count. */
  rows(): Problems;
  /** Read the rows again and draw the list and the walk's trail. */
  refresh(): void;
  step(direction: 1 | -1): void;
  dispose(): void;
}

export function createCheckStage(deps: CheckStageDeps): CheckStage {
  const { words } = deps;
  let rows: Problems = null;
  let mark: ListMark | null = null;
  /** The trail entry of the walk, and the sentence of the problem it stands on. */
  let walkTrail: TrailEntry | null = null;
  let about = '';
  const marker = createPlaceMarker(deps.camera);
  const stopAt = (index: number, finding: number): WalkStop | null => {
    const row = rows?.[index];
    return row === undefined ? null : { row, finding };
  };
  const list = createProblemList(words, {
    mark(index) {
      const stop = stopAt(index, 0);
      if (stop !== null) markAt(stop);
    },
    fix(index, finding) {
      const stop = stopAt(index, finding);
      if (stop !== null) openFix(stop, false);
    },
    setIntended(index, intended) {
      const row = rows?.[index];
      if (row === undefined || deps.problems === null) return;
      deps.problems.setIntended(row, intended);
      deps.showProblems();
    },
    step: (direction) => step(direction),
  });

  const walkedCount = (): number => rows?.filter(walked).length ?? 0;
  /** Where the walk stands, read with `template` („Sprawdzenie {at} z {count}”), a folded row's finding
   *  after it; null when the mark is on no walked row. */
  const reading = (template: string): string | null => {
    const place = rows === null ? null : whereIs(rows, mark);
    const row = place === null ? undefined : rows?.[place.index];
    if (place === null || place.walkIndex === null || row === undefined) return null;
    const position = formatMessage(template, { at: place.walkIndex + 1, count: walkedCount() });
    if (row.findings.length < 2 || place.finding === null) return position;
    const at = place.finding + 1;
    const count = row.findings.length;
    const each =
      editorEach(words, row.message.key, at, count) ?? formatMessage(words.check.each, { at, count });
    return formatMessage(words.check.withEach, { position, each });
  };
  const trailText = (): string => {
    const shown = reading(words.check.trail);
    if (shown !== null) return shown;
    const left =
      rows === null || whereIs(rows, mark) === null ? words.check.trailFixed : words.check.trailIntended;
    return formatMessage(left, { count: walkedCount() });
  };
  const listState = (): ListState => {
    const place = rows === null ? null : whereIs(rows, mark);
    const count = walkedCount();
    return {
      current: place === null ? null : { index: place.index, finding: place.finding },
      position:
        count === 0
          ? words.check.none
          : (reading(words.check.at) ?? formatMessage(words.check.listed, { count })),
      walkable: count > 0,
    };
  };
  const draw = (): void => list.show(rows, listState());

  /** Move the view to the subject's place and ring it; whether it has one. */
  const centre = (subject: ProblemSubject | undefined): boolean => {
    const at = subject === undefined ? null : placeOf(subject, deps.mapWidth, deps.elevation);
    if (at === null) return false;
    deps.camera.centreOn(at.x, at.y);
    marker.show(at);
    return true;
  };

  function markAt(stop: WalkStop): void {
    if (rows === null) return;
    mark = markStop(rows, stop);
    centre(stop.row.findings[stop.finding]?.subject);
    draw();
    list.reveal();
  }

  /** Open the row's stage at the fix of one of its findings and leave the walk on the trail; `announce`
   *  names the problem in a toast, for a step taken outside Check. */
  function openFix(stop: WalkStop, announce: boolean): void {
    if (rows === null) return;
    const fromList = list.element.contains(document.activeElement);
    mark = markStop(rows, stop);
    about = rowSentence(words, stop.row);
    if (deps.stage() !== stop.row.stage) deps.openStage(stop.row.stage);
    const subject = stop.row.findings[stop.finding]?.subject;
    if (subject !== undefined) deps.show(subject);
    const placed = centre(subject);
    draw();
    walkTrail = deps.trail.show(trailText(), 'check', {
      steps: [
        { label: words.check.previous, tip: words.check.previousTip, run: () => step(-1) },
        { label: words.check.next, tip: words.check.nextTip, run: () => step(1) },
      ],
      back: {
        label: words.check.backToList,
        run() {
          deps.openStage('check');
          list.focusCurrent();
        },
      },
      about,
    });
    const walkIndex = whereIs(rows, mark)?.walkIndex ?? null;
    if (announce && walkIndex !== null) {
      const template = placed ? words.check.jumped : words.check.jumpedNoPlace;
      deps.toast(formatMessage(template, { at: walkIndex + 1, count: walkedCount(), problem: about }));
    }
    // The section that held the pressed button is hidden now: the keyboard goes to where the trail
    // says the author stands.
    if (fromList) walkTrail.focus();
  }

  /** Walking reads the list again, so a fixed problem drops out and the numbers follow. */
  function step(direction: 1 | -1): void {
    deps.showProblems();
    const stop = rows === null ? null : stepFrom(rows, mark, direction);
    if (stop === null) deps.toast(rows === null ? words.check.notRunningWalk : words.check.nothingToFix);
    else if (deps.stage() !== 'check') openFix(stop, true);
    else markAt(stop);
  }

  return {
    element: list.element,
    marker: marker.element,
    rows: () => rows,
    refresh() {
      rows = deps.problems?.rows() ?? null;
      if (rows !== null) mark = followMark(rows, mark);
      draw();
      if (walkTrail?.current !== true) return;
      // A problem fixed or changed without a step: the trail follows the list, and names the last one.
      const row = rows?.[whereIs(rows, mark)?.index ?? -1];
      if (row !== undefined) about = rowSentence(words, row);
      walkTrail.relabel(trailText(), about);
    },
    step,
    dispose: marker.dispose,
  };
}
