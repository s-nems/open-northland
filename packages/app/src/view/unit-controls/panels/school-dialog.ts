import type { UiCue } from '@open-northland/audio';
import { professionDefForJob, professionGoods } from '@open-northland/content/catalog/professions';
import type { ContentSet } from '@open-northland/data';
import { compareLabels, formatMessage, messages } from '@open-northland/i18n';
import {
  type Entity,
  entityById,
  MAX_UNIT_ORDER_MEMBERS,
  type PlayerCommand,
  systems,
  type UnitSelectionCommand,
  type WorldSnapshot,
} from '@open-northland/sim';
import type { GoodIconPainter } from '@open-northland/ui/parts/good-slot';
import {
  buildingTypeOf,
  ownerPlayerOf,
  playedJobType,
  type SnapshotEntity,
  settlerJobType,
  settlerLearnedOf,
  settlerTribeOf,
  trainingOccupancyOf,
  trainingQueueOf,
} from '@open-northland/world/game/snapshot/index';
import { technologyLabel } from '@open-northland/world/game/technology';
import type { CameraGestures } from '@open-northland/world-view/camera/camera-gestures';
import { createChoiceWindow } from '../../../hud/dom/choice-window.js';
import { orderRecipients } from '../action-ring/menu-state.js';
import { enqueueUnitSelection } from '../orders/group.js';
import type { TechnologyStatusRead } from '../types.js';

export interface SchoolCourse {
  readonly target: 'job' | 'good';
  readonly typeId: number;
  readonly label: string;
}

export interface SchoolGroup {
  readonly jobType: number;
  readonly label: string;
  readonly courses: readonly SchoolCourse[];
}

export function schoolChoices(
  groups: readonly SchoolGroup[],
  discovered: (course: SchoolCourse) => boolean,
): SchoolGroup[] {
  return groups.flatMap((group) => {
    const courses = group.courses.filter(discovered);
    const methods = courses.filter((course) => course.target === 'good');
    const choices = methods.length > 0 ? methods : courses.filter((course) => course.target === 'job');
    return choices.length === 0 ? [] : [{ ...group, courses: choices }];
  });
}

/** Courses are grouped by the trade that uses them, every good of a taught trade that has a course among
 *  them. Trades stand in label order, a trade's goods in the tribe's unlock order (the file order of its
 *  `jobEnables` rows). */
export function schoolGroups(content: ContentSet, tribeId: number): SchoolGroup[] {
  const tribe = content.tribes.find((row) => row.typeId === tribeId);
  if (tribe === undefined) return [];
  const compare = compareLabels();
  const groups = new Map<number, SchoolCourse[]>();
  for (const requirement of tribe.jobRequirements) {
    if (requirement.requirement !== 'train' || requirement.target !== 'job') continue;
    const jobType = requirement.targetId;
    if (systems.isFighterJob(content, jobType) || professionDefForJob(jobType) === undefined) continue;
    const courses = groups.get(jobType) ?? [];
    if (!courses.some((course) => course.target === 'job'))
      courses.push({
        target: 'job',
        typeId: jobType,
        label: technologyLabel(content, 'job', jobType),
      });
    groups.set(jobType, courses);
  }
  for (const edge of tribe.jobEnables) {
    if (edge.kind !== 'good' || professionDefForJob(edge.jobType) === undefined) continue;
    if (systems.schoolCoursePoints(content, tribeId, 'good', edge.targetId, null) === undefined) continue;
    // The sim teaches a good several trades make with its lowest producer, so no other group lists it.
    if (systems.schoolMethodJob(content, tribeId, edge.targetId, null) !== edge.jobType) continue;
    const courses = groups.get(edge.jobType) ?? [];
    if (!courses.some((course) => course.target === 'good' && course.typeId === edge.targetId))
      courses.push({
        target: 'good',
        typeId: edge.targetId,
        label: technologyLabel(content, 'good', edge.targetId),
      });
    groups.set(edge.jobType, courses);
  }
  return [...groups]
    .map(([jobType, courses]) => ({
      jobType,
      label: technologyLabel(content, 'job', jobType),
      courses,
    }))
    .sort((a, b) => compare(a.label, b.label) || a.jobType - b.jobType);
}

/** The sim's `learn` rule on a snapshot learner: the job it is played as counts as known. */
export function knowsCourse(content: ContentSet, learner: SnapshotEntity, course: SchoolCourse): boolean {
  const tribeId = settlerTribeOf(learner);
  if (tribeId === undefined) return false;
  return systems.knowsCourse(
    content,
    tribeId,
    {
      jobType: playedJobType(content, learner) ?? null,
      learned: {
        job: settlerLearnedOf(learner.components, 'job'),
        good: settlerLearnedOf(learner.components, 'good'),
      },
    },
    course.target,
    course.typeId,
  );
}

export interface SchoolDialog {
  refresh(): void;
  setUiScale(scale: number): Promise<void>;
  dispose(): void;
}

export function schoolStudents(
  content: ContentSet,
  snapshot: WorldSnapshot,
  ids: readonly number[],
): number[] {
  return orderRecipients(content, snapshot, ids, 'assignLearningPlace').filter((id) => {
    const learner = entityById(snapshot, id);
    return learner !== undefined && !systems.isHeroJob(content, settlerJobType(learner) ?? null);
  });
}

export interface SchoolDialogOptions {
  readonly content: ContentSet;
  readonly snapshot: () => WorldSnapshot;
  /** The settlers the order reaches; the ones that may not learn here are dropped. */
  readonly settlers: readonly number[];
  readonly house: number;
  readonly camera: CameraGestures;
  readonly enqueue: (command: PlayerCommand) => void;
  readonly onOrderLimit?: (() => void) | undefined;
  readonly status?: TechnologyStatusRead | undefined;
  /** Bumped when a status answer lands, so the dialog rebuilds without a new snapshot. */
  readonly answersVersion?: (() => number) | undefined;
  readonly cue?: ((cue: UiCue) => void) | undefined;
  /** Paints each trade's and method's good before its name; absent lists the names alone. */
  readonly icons?: GoodIconPainter | undefined;
  readonly scale: number;
}

/** Undefined when none of the settlers may learn at the school. */
export function openSchoolDialog(opts: SchoolDialogOptions): SchoolDialog | undefined {
  const { content, snapshot, house, enqueue, status, cue } = opts;
  const students = schoolStudents(content, snapshot(), opts.settlers);
  if (new Set(students).size > MAX_UNIT_ORDER_MEMBERS) {
    opts.onOrderLimit?.();
    return;
  }
  const first = students[0];
  const student = first === undefined ? undefined : entityById(snapshot(), first);
  const tribeId = student === undefined ? undefined : settlerTribeOf(student);
  if (tribeId === undefined || student === undefined) return;
  const player = ownerPlayerOf(student);
  const copy = messages().hud;
  const groups = schoolGroups(content, tribeId);
  let selectedJob: number | undefined;
  let choices: SchoolGroup[] = [];
  let closed = false;
  let lastSnapshot: WorldSnapshot | undefined;
  let lastAnswers = -1;
  let reasons = new Map<string, string | undefined>();
  const courseKey = (course: SchoolCourse): string => `${course.target}:${course.typeId}`;
  // A method shows the good it teaches; the trade's own course shows all its products.
  const courseIcons = (course: SchoolCourse): readonly string[] =>
    course.target === 'good'
      ? content.goods.filter((good) => good.typeId === course.typeId).map((good) => good.id)
      : professionGoods(course.typeId);
  const dispose = (): void => {
    closed = true;
    dialog.dispose();
  };
  const dialog = createChoiceWindow({
    title: copy.schoolTitle,
    camera: opts.camera,
    scale: opts.scale,
    ...(cue === undefined ? {} : { cue }),
    ...(opts.icons === undefined ? {} : { icons: opts.icons }),
    onDismiss: () => {
      if (selectedJob === undefined) dispose();
      else {
        selectedJob = undefined;
        refresh(true);
        if (!closed) dialog.show();
      }
    },
    onPick: (key) => {
      refresh(true);
      if (closed) return;
      if (selectedJob === undefined) {
        const group = choices.find((row) => String(row.jobType) === key);
        if (group === undefined) return;
        if (group.courses.length > 1) {
          selectedJob = group.jobType;
          refresh(true);
          dialog.show(group.label, { search: false, back: true });
          return;
        }
        const course = group.courses[0];
        if (course !== undefined) choose(course);
      } else {
        const course = choices
          .find((group) => group.jobType === selectedJob)
          ?.courses.find((row) => courseKey(row) === key);
        if (course !== undefined) choose(course);
      }
    },
  });
  const choose = (course: SchoolCourse): void => {
    if (reasons.get(courseKey(course)) !== undefined) return;
    const state = snapshot();
    const commands: UnitSelectionCommand[] = [];
    for (const entity of students) {
      const learner = entityById(state, entity);
      if (learner === undefined || knowsCourse(content, learner, course)) continue;
      commands.push({
        kind: 'learn',
        entity: entity as Entity,
        house: house as Entity,
        target: course.target,
        typeId: course.typeId,
      });
    }
    enqueueUnitSelection(commands, enqueue, opts.onOrderLimit);
    dispose();
  };
  const refresh = (force = false): void => {
    if (closed) return;
    const state = snapshot();
    const answers = opts.answersVersion?.() ?? 0;
    if (!force && state === lastSnapshot && answers === lastAnswers) return;
    lastSnapshot = state;
    lastAnswers = answers;
    const building = entityById(state, house);
    const learners = students.map((id) => entityById(state, id));
    if (building === undefined || learners.some((learner) => learner === undefined)) {
      dispose();
      return;
    }
    const valid = new Set(schoolStudents(content, state, students));
    const invalid =
      students.some((id) => !valid.has(id)) ||
      ownerPlayerOf(building) !== player ||
      learners.some(
        (learner) =>
          learner !== undefined &&
          (settlerTribeOf(learner) !== tribeId || ownerPlayerOf(learner) !== ownerPlayerOf(building)),
      );
    const type = content.buildings.find((row) => row.typeId === buildingTypeOf(building));
    const capacity = type?.schoolSize;
    const occupied = trainingOccupancyOf(state, house);
    const queued = trainingQueueOf(state, house);
    choices = schoolChoices(
      groups.filter(
        (group) => status === undefined || status('job', group.jobType, tribeId, player)?.allowed === true,
      ),
      (course) =>
        status === undefined || status(course.target, course.typeId, tribeId, player)?.enabled === true,
    );
    reasons = new Map();
    for (const group of choices)
      for (const course of group.courses) {
        // A full school takes the rest into its queue, so seats never close a course.
        const learning = learners.some(
          (learner) => learner !== undefined && !knowsCourse(content, learner, course),
        );
        const reason = invalid ? copy.schoolUnavailable : learning ? undefined : copy.schoolLearned;
        reasons.set(courseKey(course), reason);
      }
    const selected = choices.find((group) => group.jobType === selectedJob);
    if (selectedJob !== undefined && selected === undefined) {
      selectedJob = undefined;
      dialog.show();
    }
    const reasonProps = (reason: string | undefined): { reason?: string } =>
      reason === undefined ? {} : { reason };
    const iconProps = (goodIds: readonly string[]): { goodIds?: readonly string[] } =>
      goodIds.length === 0 ? {} : { goodIds };
    const rows =
      selected === undefined
        ? choices.map((group) => ({
            key: String(group.jobType),
            label: group.label,
            ...iconProps(professionGoods(group.jobType)),
            ...reasonProps(
              group.courses.every((course) => reasons.get(courseKey(course)) !== undefined)
                ? group.courses
                    .map((course) => reasons.get(courseKey(course)))
                    .find((reason) => reason !== undefined)
                : undefined,
            ),
          }))
        : selected.courses.map((course) => ({
            key: courseKey(course),
            label: course.label,
            ...iconProps(courseIcons(course)),
            ...reasonProps(reasons.get(courseKey(course))),
          }));
    dialog.update(
      [
        {
          label: selected === undefined ? copy.schoolProfessions : copy.choiceMethods,
          rows,
        },
      ],
      capacity === undefined
        ? ''
        : formatMessage(queued > 0 ? copy.schoolPlacesQueued : copy.schoolPlaces, {
            occupied,
            capacity,
            queued,
          }),
    );
  };
  refresh(true);
  if (closed) return;
  dialog.show();
  return { refresh, setUiScale: dialog.setUiScale, dispose };
}
