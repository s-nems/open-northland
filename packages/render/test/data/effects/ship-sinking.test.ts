import type { Entity, SimEvent } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { foldShipSinkings, SINKING_LIFETIME_TICKS } from '../../../src/data/effects/index.js';

const wreck = (entity: number, cause: 'destroyed' | 'defeated' | 'script', ruins = 0) =>
  ({
    kind: 'vehicleDestroyed',
    entity: entity as Entity,
    player: 1,
    vehicleType: 3,
    tribe: 1,
    cause,
    at: { hx: 4, hy: 6 },
    ruins: Array.from({ length: ruins }, (_, i) => ({ hx: i, hy: 0 })),
  }) as SimEvent;

describe('foldShipSinkings', () => {
  it('sinks a wreck that leaves no ruins, and neither a land wreck nor a scripted removal', () => {
    const live = foldShipSinkings(
      [],
      [wreck(1, 'destroyed'), wreck(2, 'destroyed', 3), wreck(3, 'script')],
      10,
    );
    expect(live).toEqual([{ entity: 1, spawnTick: 10 }]);
    expect(foldShipSinkings(live, [], 11)).toBe(live);
    expect(foldShipSinkings(live, [], 10 + SINKING_LIFETIME_TICKS)).toEqual([]);
  });
});
