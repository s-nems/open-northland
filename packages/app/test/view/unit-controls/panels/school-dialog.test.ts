import { JOB_COLLECTOR, JOB_JOINER } from '@open-northland/content/catalog/jobs';
import type { PlayerCommand } from '@open-northland/sim';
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
