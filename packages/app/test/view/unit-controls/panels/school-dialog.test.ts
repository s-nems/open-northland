import { JOB_COLLECTOR, JOB_JOINER } from '@open-northland/content/catalog/jobs';
import { professionGoods } from '@open-northland/content/catalog/professions';
import { MAX_UNIT_ORDER_MEMBERS, type PlayerCommand } from '@open-northland/sim';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { beforeEach, expect, it, vi } from 'vitest';
import { snapshotOf } from '../../../../../world/test/support/snapshot.js';
import type { ChoiceGroup } from '../../../../src/hud/dom/choice-window.js';
import { STILL_CAMERA } from '../../../support/still-camera.js';

const choice = vi.hoisted(() => ({
  pick: undefined as ((key: string) => void) | undefined,
  groups: [] as readonly ChoiceGroup[],
}));
vi.mock('../../../../src/hud/dom/choice-window.js', () => ({
  createChoiceWindow: (opts: { onPick: (key: string) => void }) => {
    choice.pick = opts.onPick;
    return {
      show: () => {},
      update: (groups: readonly ChoiceGroup[]) => {
        choice.groups = groups;
      },
      dispose: () => {},
      setUiScale: async () => {},
    };
  },
}));
// The app tests share a module registry; an earlier projection test may have loaded the real dialog.
vi.resetModules();
const { openSchoolDialog } = await import('../../../../src/view/unit-controls/panels/school-dialog.js');

beforeEach(() => {
  choice.pick = undefined;
  choice.groups = [];
});

function fixture(count: number) {
  const base = sandboxContent(),
    school = base.buildings.find((row) => row.schoolSize !== undefined);
  if (school === undefined) throw new Error('missing school');
  const content = {
    ...base,
    buildings: base.buildings.map((row) => (row === school ? { ...row, schoolSize: count } : row)),
  };
  const students = Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    components: {
      Settler: { tribe: 1, jobType: JOB_COLLECTOR },
      Owner: { player: 0 },
    },
  }));
  const house = count + 1;
  const building = {
    id: house,
    components: { Building: { buildingType: school.typeId }, Owner: { player: 0 } },
  };
  return { content, students, house, building, snapshot: snapshotOf([...students, building]) };
}

it('submits one school gesture and skips courses learned since the dialog opened', () => {
  const f = fixture(1000),
    orders: PlayerCommand[] = [];
  let snapshot = f.snapshot;
  const dialog = openSchoolDialog({
    content: f.content,
    camera: STILL_CAMERA,
    snapshot: () => snapshot,
    settlers: f.students.map(({ id }) => id),
    house: f.house,
    scale: 1,
    enqueue: (command) => orders.push(command),
  });
  expect(dialog).toBeDefined();
  snapshot = snapshotOf(
    [
      ...f.students.map((student, i) =>
        i === 0
          ? {
              ...student,
              components: {
                ...student.components,
                SettlerProgress: { learned: { job: [JOB_JOINER], good: [] } },
              },
            }
          : student,
      ),
      f.building,
    ],
    1,
  );
  choice.pick?.(String(JOB_JOINER));
  expect(orders).toEqual([
    {
      kind: 'unitActionGroup',
      members: f.students.slice(1).map(({ id: entity }) => ({ entity })),
      action: { kind: 'learn', house: f.house, target: 'job', typeId: JOB_JOINER },
    },
  ]);
});

it('refuses oversized school selections without opening or submitting', () => {
  const f = fixture(MAX_UNIT_ORDER_MEMBERS + 1),
    enqueue = vi.fn(),
    onOrderLimit = vi.fn();
  const dialog = openSchoolDialog({
    content: f.content,
    camera: STILL_CAMERA,
    snapshot: () => f.snapshot,
    settlers: f.students.map(({ id }) => id),
    house: f.house,
    scale: 1,
    enqueue,
    onOrderLimit,
  });
  expect(dialog).toBeUndefined();
  expect(choice.pick).toBeUndefined();
  expect(enqueue).not.toHaveBeenCalled();
  expect(onOrderLimit).toHaveBeenCalledOnce();
});

/** The fixture's students' tribe. */
const VIKING = 1;

it('leads each trade with its products and each method with the good it teaches', () => {
  const f = fixture(1);
  const methods = ['furniture', 'tool_wooden'].map((id) => {
    const good = f.content.goods.find((row) => row.id === id);
    if (good === undefined) throw new Error(`missing ${id}`);
    return good;
  });
  // The fallback tribe schools no method, so the joiner gains two.
  const content = {
    ...f.content,
    tribes: f.content.tribes.map((tribe) =>
      tribe.typeId !== VIKING
        ? tribe
        : {
            ...tribe,
            jobRequirements: [
              ...tribe.jobRequirements,
              ...methods.map((good) => ({
                requirement: 'train' as const,
                target: 'good' as const,
                targetId: good.typeId,
                amount: 0,
                experienceTypes: [],
              })),
            ],
            jobEnables: [
              ...tribe.jobEnables,
              ...methods.map((good) => ({
                jobType: JOB_JOINER,
                kind: 'good' as const,
                targetId: good.typeId,
              })),
            ],
          },
    ),
  };
  openSchoolDialog({
    content,
    camera: STILL_CAMERA,
    snapshot: () => f.snapshot,
    settlers: f.students.map(({ id }) => id),
    house: f.house,
    scale: 1,
    enqueue: () => {},
  });
  const icons = (): [string, readonly string[] | undefined][] =>
    choice.groups
      .flatMap((group) => group.rows)
      .map((row): [string, readonly string[] | undefined] => [row.key, row.goodIds])
      .sort(([a], [b]) => a.localeCompare(b));
  expect(icons()).toEqual([[String(JOB_JOINER), professionGoods(JOB_JOINER)]]);
  choice.pick?.(String(JOB_JOINER));
  expect(icons()).toEqual(
    methods
      .map((good): [string, readonly string[]] => [`good:${good.typeId}`, [good.id]])
      .sort(([a], [b]) => a.localeCompare(b)),
  );
});
