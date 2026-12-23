import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { expect, it } from 'vitest';
import { knowsCourse } from '../../../../src/view/unit-controls/panels/school-dialog.js';

it('treats the pupil trade and its learned courses as known, not other trades or methods', () => {
  const train = (target: 'job' | 'good', targetId: number) => ({
    target,
    targetId,
    requirement: 'train' as const,
    amount: 10,
    experienceTypes: [] as number[],
  });
  const base = sandboxContent();
  const content = {
    ...base,
    tribes: base.tribes.map((tribe) => ({
      ...tribe,
      jobEnables: [{ jobType: 13, kind: 'good' as const, targetId: 13 }],
      jobRequirements: [train('good', 42), train('good', 13)],
    })),
  };
  const learner = {
    id: 1,
    components: {
      Settler: { jobType: 13, tribe: 1 },
      SettlerProgress: { learned: { job: [9], good: [42] } },
    },
  };
  expect(knowsCourse(content, learner, { target: 'job', typeId: 13, label: 'Kowal' })).toBe(true);
  expect(knowsCourse(content, learner, { target: 'job', typeId: 9, label: 'Cieśla' })).toBe(true);
  expect(knowsCourse(content, learner, { target: 'good', typeId: 42, label: 'Długi miecz' })).toBe(true);
  expect(knowsCourse(content, learner, { target: 'job', typeId: 11, label: 'Garncarz' })).toBe(false);
  expect(knowsCourse(content, learner, { target: 'good', typeId: 13, label: 'Kolczuga' })).toBe(false);
});
