import type { SubMapId } from '@open-northland/data';
import {
  type Finding,
  type ProblemRow,
  type ProblemStage,
  problemRowKey,
  stageOfFix,
} from '@open-northland/editor/check';
import type { StageId } from '@open-northland/editor/model';
import { formatMessage } from '@open-northland/i18n';
import type { ElevationField } from '@open-northland/render/data';
import type { CameraController } from '@open-northland/world-view/camera/index';
import { type EditorMessages, editorEach } from '../i18n/index.js';
import type { CellGrid } from '../layers/cells.js';
import type { MapPoint } from '../shell/map/place-marker.js';
import type { Trail, TrailEntry } from '../shell/status/trail.js';
import { createProblemList, type ListState } from './list.js';
import { placeOf } from './place.js';
import type { MapProblems } from './problems.js';
import { followMark, type ListMark, markStop, stepFrom, type WalkStop, walked, whereIs } from './walk.js';
import './check.css';

export interface CheckStageDeps {
  readonly words: EditorMessages;
  readonly problems: Pick<MapProblems, 'rows' | 'blocking' | 'setIntended' | 'health'>;
  /** A row's sentence. */
  readonly sentence: (row: ProblemRow) => string;
  /** The main map or the sub-map the view draws, whose findings have a place on it. */
  readonly shown: SubMapId | null;
  /** The map's cells, whose index a cell subject counts row by row. */
  readonly cells: CellGrid;
  readonly elevation: ElevationField;
  readonly camera: Pick<CameraController, 'centreOn'>;
  /** Ring a place the view moved to. */
  readonly ring: (at: MapPoint) => void;
  readonly trail: Trail;
  readonly toast: (text: string) => void;
  /** Moves `target` clear of the toast showing now, where it covers the target. */
  readonly clearOfToast: (target: Element) => void;
  /** The stage open now. */
  readonly stage: () => StageId;
  readonly openStage: (stage: ProblemStage) => void;
  /** Put the keyboard on the control a finding's fix names, in the stage that opened for it. */
  readonly show: (finding: Finding) => void;
  /** Read the rows again and show them in the list, the status bar and the tabs. */
  readonly showProblems: () => void;
}

/**
 * The Check stage: the map's problem list, walked with F4 and Shift + F4 over what
 * is left to fix, finding by finding through a folded row. A row's fix opens its stage and moves the
 * view to its place, which a ring marks; the trail then counts the walk and leads back to the list.
 * Inside Check a step or a click on a row only marks it and moves the view.
 */
export interface CheckStage {
  /** The stage's panel content: the stepper and the list. */
  readonly element: HTMLElement;
  /** The rows the list shows, which the tabs and the status bar count. */
  rows(): readonly ProblemRow[];
  /** Read the rows again and draw the list and the walk's trail. */
  refresh(): void;
  /** Whether Sprawdzenie is the open stage: a closed one draws its list when it opens, not on every
   *  refresh while another stage shows. */
  shown(open: boolean): void;
  step(direction: 1 | -1): void;
  /** Open the fix of finding `finding` of the row `row` stands for now, as its button in the list
   *  does. */
  open(row: ProblemRow, finding: number): void;
  /** Once the check read the map as it stands, open Sprawdzenie with its first row that blocks play
   *  marked and the keyboard on the row's fix. */
  markFirstBlocking(): Promise<void>;
}

export function createCheckStage(deps: CheckStageDeps): CheckStage {
  const { words } = deps;
  let rows: readonly ProblemRow[] = [];
  let mark: ListMark | null = null;
  /** The trail entry of the walk, and the sentence of the problem it stands on. */
  let walkTrail: TrailEntry | null = null;
  let about = '';
  let showing = false;
  /** The rows or the mark changed while the stage was closed, so the list draws when it opens. */
  let behind = false;
  const stopAt = (index: number, finding: number): WalkStop | null => {
    const row = rows[index];
    return row === undefined ? null : { row, finding };
  };
  const list = createProblemList(words, {
    sentence: deps.sentence,
    mark(index) {
      const stop = stopAt(index, 0);
      if (stop !== null) markAt(stop);
    },
    fix(index, finding) {
      const stop = stopAt(index, finding);
      if (stop !== null) openFix(stop, false);
    },
    placed: (row) => row.findings.length === 1 && placeOfFinding(row.findings[0]) !== null,
    show: (index) => centre(rows[index]?.findings[0]),
    setIntended(index, intended) {
      const row = rows[index];
      if (row === undefined) return;
      if (!deps.problems.setIntended(row, intended)) deps.toast(words.check.intendedFull);
      deps.showProblems();
    },
    step: (direction) => step(direction),
  });

  const walkedCount = (): number => rows.filter(walked).length;
  /** Where the walk stands, read with `template` („Sprawdzenie {at} z {count}”), a folded row's finding
   *  after it; null when the mark is on no walked row. */
  const reading = (template: string): string | null => {
    const place = whereIs(rows, mark);
    const row = place === null ? undefined : rows[place.index];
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
    const left = whereIs(rows, mark) === null ? words.check.trailFixed : words.check.trailIntended;
    return formatMessage(left, { count: walkedCount() });
  };
  const listState = (): ListState => {
    const place = whereIs(rows, mark);
    const count = walkedCount();
    const { omitted, failed } = deps.problems.health();
    const notes = [
      ...(failed ? [words.check.notRun] : []),
      ...(omitted > 0 ? [formatMessage(words.check.omitted, { count: omitted })] : []),
    ];
    return {
      notes,
      current: place === null ? null : { index: place.index, finding: place.finding },
      position:
        count === 0
          ? words.check.none
          : (reading(words.check.at) ?? formatMessage(words.check.listed, { count })),
      walkable: count > 0,
    };
  };
  const draw = (): void => {
    behind = !showing;
    if (showing) list.show(rows, listState());
  };

  /** Where `finding` stands on the map the view draws; null for none there. */
  function placeOfFinding(finding: Finding | undefined): MapPoint | null {
    return finding === undefined ? null : placeOf(finding, deps.shown, deps.cells, deps.elevation);
  }
  /** Move the view to the finding's place and ring it; whether it has one. */
  const centre = (finding: Finding | undefined): boolean => {
    const at = placeOfFinding(finding);
    if (at === null) return false;
    deps.camera.centreOn(at.x, at.y);
    deps.ring(at);
    return true;
  };

  function markAt(stop: WalkStop): void {
    mark = markStop(rows, stop);
    centre(stop.row.findings[stop.finding]);
    draw();
    list.reveal();
  }

  /** Open the row's stage at the fix of one of its findings and leave the walk on the trail; `announce`
   *  names the problem in a toast, for a step taken outside Check. */
  function openFix(stop: WalkStop, announce: boolean): void {
    const fromList = list.element.contains(document.activeElement);
    mark = markStop(rows, stop);
    about = deps.sentence(stop.row);
    const finding = stop.row.findings[stop.finding];
    const fix = finding?.fix ?? null;
    const stage = fix === null ? stop.row.stage : stageOfFix(fix.to);
    if (deps.stage() !== stage) deps.openStage(stage);
    if (finding !== undefined) deps.show(finding);
    const placed = centre(finding);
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
    // The stage the fix opened holds the keyboard on its control; where the fix left it in the list
    // the stage hid, or nowhere, it goes to where the trail says the author stands.
    const held = document.activeElement;
    const lost = held === null || held === document.body || list.element.contains(held);
    if (fromList && lost) walkTrail.focus();
    else if (held !== null && !lost) deps.clearOfToast(held);
  }

  /** Walking reads the list again, so a fixed problem drops out and the numbers follow. */
  function step(direction: 1 | -1): void {
    deps.showProblems();
    const stop = stepFrom(rows, mark, direction);
    if (stop === null) deps.toast(words.check.nothingToFix);
    else if (deps.stage() !== 'check') openFix(stop, true);
    else markAt(stop);
  }

  return {
    element: list.element,
    rows: () => rows,
    refresh() {
      rows = deps.problems.rows();
      mark = followMark(rows, mark);
      draw();
      if (walkTrail?.current !== true) return;
      // A problem fixed or changed without a step: the trail follows the list, and names the last one.
      const row = rows[whereIs(rows, mark)?.index ?? -1];
      if (row !== undefined) about = deps.sentence(row);
      walkTrail.relabel(trailText(), about);
    },
    shown(open) {
      showing = open;
      if (showing && behind) draw();
    },
    step,
    open(row, finding) {
      const key = problemRowKey(row);
      const now = rows.find((each) => problemRowKey(each) === key);
      if (now !== undefined) openFix({ row: now, finding }, false);
    },
    async markFirstBlocking() {
      const [blocking] = await deps.problems.blocking();
      if (deps.stage() !== 'check') deps.openStage('check');
      deps.showProblems();
      const key = blocking === undefined ? null : problemRowKey(blocking);
      const first = rows.find((row) => problemRowKey(row) === key);
      if (first === undefined) return;
      markAt({ row: first, finding: 0 });
      list.focusCurrent();
    },
  };
}
