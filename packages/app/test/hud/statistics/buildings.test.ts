import { describe, expect, it } from 'vitest';
import type { BuildingStatusRead } from '../../../src/hud/details-panel/model/building.js';
import type { BuildingStatusInputs } from '../../../src/hud/details-panel/model/building-status.js';
import { buildingState } from '../../../src/hud/statistics/buildings.js';

const FLOUR = 7;
const IDLE: BuildingStatusInputs = {
  site: null,
  alarm: null,
  crafting: null,
  seats: 1,
  garrison: null,
  workDetail: null,
  families: null,
  blessing: null,
};

const read = (
  inputs: Partial<BuildingStatusInputs>,
  tone: 'ok' | 'trouble' | 'neutral',
  work?: BuildingStatusRead['work'],
): BuildingStatusRead => ({
  status: { label: 'Idle', detail: null, tone },
  inputs: { ...IDLE, ...inputs },
  work,
});

describe('buildingState', () => {
  it('reads a site, a running or merely standing house as such', () => {
    expect(buildingState(read({ site: { upgrade: false, pct: 40, stall: null } }, 'ok'))).toEqual({
      kind: 'site',
    });
    expect(buildingState(read({ crafting: 'Bread' }, 'ok')).kind).toBe('working');
    expect(buildingState(read({}, 'neutral')).kind).toBe('working');
  });

  it('names the first cause of a stall the strip reports', () => {
    expect(buildingState(read({ seats: 0 }, 'trouble')).kind).toBe('noWorker');
    const waiting = read({}, 'trouble', {
      kind: 'waitingInput',
      goodType: 1,
      missingInputs: [
        { goodType: FLOUR, required: 2, available: 0, missing: 2, source: 'inReach', gatheredBy: null },
      ],
    });
    expect(buildingState(waiting)).toEqual({ kind: 'missingInput', goodType: FLOUR });
    expect(buildingState(read({}, 'trouble', { kind: 'outputFull', outputs: [] })).kind).toBe('outputFull');
    expect(buildingState(read({ alarm: { sheltered: 0, capacity: 4 }, seats: 0 }, 'trouble'))).toEqual({
      kind: 'stopped',
      label: 'Idle',
    });
    expect(buildingState(read({ garrison: 0, seats: 0 }, 'trouble')).kind).toBe('stopped');
  });
});
