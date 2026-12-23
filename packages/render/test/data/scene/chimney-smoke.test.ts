import { describe, expect, it } from 'vitest';
import { tendedHearthsOf } from '../../../src/data/scene/chimney-smoke.js';
import { entity, snapshotOf } from '../../support/fixtures.js';

const WORKSHOP = 9;
const HOME = 12;
const crafting = { CurrentAtomic: { effect: { kind: 'produce' }, targetEntity: WORKSHOP, duration: 40 } };

describe('tendedHearthsOf', () => {
  it('counts who crafts inside a building or eats a meal of it, and nobody else', () => {
    const snapshot = snapshotOf([
      entity(1, 1, 1, crafting),
      entity(2, 1, 1, crafting),
      entity(3, 2, 2, { CurrentAtomic: { effect: { kind: 'eat', goodType: 3, from: HOME } } }),
      entity(4, 2, 2, { CurrentAtomic: { effect: { kind: 'eat', goodType: 3, from: null } } }),
      entity(5, 3, 3, { CurrentAtomic: { effect: { kind: 'pickup', from: WORKSHOP }, duration: 10 } }),
      entity(6, 3, 3, {}),
    ]);
    expect([...tendedHearthsOf(snapshot)]).toEqual([
      [WORKSHOP, 2],
      [HOME, 1],
    ]);
  });
});
