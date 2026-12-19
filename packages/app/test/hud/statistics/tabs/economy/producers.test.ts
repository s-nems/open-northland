import { describe, expect, it } from 'vitest';
import type { BuildingState, LiveBuilding } from '../../../../../src/hud/statistics/buildings.js';
import {
  PRODUCERS_LISTED_MOST,
  producerList,
} from '../../../../../src/hud/statistics/tabs/economy/producers.js';

const BAKERY = 1;
const MILL = 2;
const WORKING: BuildingState = { kind: 'working' };
const NO_WORKER: BuildingState = { kind: 'noWorker' };

const live = (id: number, type: number, state: BuildingState): LiveBuilding => ({
  id,
  type,
  state,
  status: '',
});
const name = (type: number): string => (type === BAKERY ? 'Bakery' : 'Mill');
const numbered = (type: string, number: number): string => `${type} #${number}`;

describe('producerList', () => {
  it('lists a few buildings one by one, stopped first, numbered within their type', () => {
    const list = producerList(
      [live(10, BAKERY, WORKING), live(11, BAKERY, NO_WORKER), live(12, MILL, { kind: 'site' })],
      name,
      numbered,
    );
    expect(list.kind).toBe('rows');
    if (list.kind !== 'rows') return;
    expect(list.rows.map((row) => row.name)).toEqual(['Bakery #2', 'Mill', 'Bakery #1']);
  });

  it('folds many buildings into one group per type, a type with a stopped one first', () => {
    const bakeries = Array.from({ length: PRODUCERS_LISTED_MOST }, (_, i) => live(20 + i, BAKERY, WORKING));
    const list = producerList(
      [...bakeries, live(40, MILL, WORKING), live(41, MILL, NO_WORKER)],
      name,
      numbered,
    );
    expect(list.kind).toBe('groups');
    if (list.kind !== 'groups') return;
    expect(list.groups.map((group) => [group.name, group.working, group.rows.length])).toEqual([
      ['Mill', 1, 2],
      ['Bakery', PRODUCERS_LISTED_MOST, PRODUCERS_LISTED_MOST],
    ]);
    expect(list.groups[0]?.rows[0]?.name).toBe('Mill #2');
  });
});
