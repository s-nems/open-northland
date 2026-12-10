import { MAP_AI_NO_CAP, type MapAiTask } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { CONDITION_ALWAYS } from '../../../src/systems/map-ai/index.js';
import { activeGroups } from '../../../src/systems/map-ai/tasks.js';

const TARGET = { x: 40, y: 40 };
const PRIORITY = 10;

const attack = (min: number, max: number): MapAiTask => ({
  kind: 'attack',
  priority: PRIORITY,
  condition: CONDITION_ALWAYS,
  ...TARGET,
  range: 6,
  min,
  max,
  rallyX: 20,
  rallyY: 20,
  stance: 0,
});

const holding = (count: number) => Array.from({ length: count }, () => ({ done: false, priority: PRIORITY }));

describe('attack tasks on one area centre', () => {
  it('pool their caps into one band', () => {
    const [band, ...rest] = activeGroups([attack(1, 5), attack(2, 7)], holding(2));
    expect(rest).toEqual([]);
    expect(band).toMatchObject({ tasks: [0, 1], min: 3, max: 12 });
  });

  it('leave the band uncapped when one of them has no cap', () => {
    for (const tasks of [
      [attack(1, MAP_AI_NO_CAP), attack(1, 5)],
      [attack(1, 5), attack(1, MAP_AI_NO_CAP)],
    ]) {
      expect(activeGroups(tasks, holding(2))).toMatchObject([{ max: MAP_AI_NO_CAP }]);
    }
  });
});
