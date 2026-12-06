import { describe, expect, it } from 'vitest';
import { MapAiTask } from '../../../src/schema/maps/script.js';

describe("a map AI seat's tasks", () => {
  it('refuses a creature task that names neither a job nor a species, or both', () => {
    const task = {
      kind: 'createCreatures',
      priority: 1,
      condition: 0,
      tribe: 1,
      x: 4,
      y: 4,
      missionId: 0,
      count: 2,
      once: true,
    };
    const SOLDIER = 31;
    const WEREWOLF = 7;
    expect(MapAiTask.safeParse({ ...task, job: SOLDIER }).success).toBe(true);
    expect(MapAiTask.safeParse({ ...task, species: WEREWOLF }).success).toBe(true);
    expect(MapAiTask.safeParse(task).success).toBe(false);
    expect(MapAiTask.safeParse({ ...task, job: SOLDIER, species: WEREWOLF }).success).toBe(false);
  });
});
