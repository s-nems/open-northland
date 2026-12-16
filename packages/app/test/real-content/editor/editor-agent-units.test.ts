import { houseOf } from '@open-northland/editor/objects';
import type { PlacedShape } from '@open-northland/editor/players';
import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { startRefusal } from '../../../../editor-ui/src/units/start-ground.js';
import { hasRealIr } from '../helpers.js';
import { type AgentHost, openAgentHost } from './agent-host.js';

/**
 * apply_edits writing units on a converted skirmish map: soldiers and a building round a seat's
 * headquarters land where the editor's own start placement takes each, on the world rebuilt after the
 * write, and the check finds nothing new that blocks play.
 */
const MAP = 'walhalla';
const SEAT = 1;
const SOLDIERS = 5;
const SOLDIER_JOB = 'soldier_sword_short';
const STOCK_TYPE = 'stock_00';

type Unit = ScriptDocument['units'][number];

/** The count of problems that block play, off get_problems' summary line. */
async function blocking(host: AgentHost): Promise<number> {
  const reply = await host.call('get_problems', {});
  const count = /(\d+) blocks? play/.exec(reply.text)?.[1];
  if (count === undefined) throw new Error(`get_problems gave no count:\n${reply.text}`);
  return Number(count);
}

function shapeOf(unit: Unit, host: AgentHost): PlacedShape {
  switch (unit.kind) {
    case 'building':
      return { kind: 'building', ...houseOf(unit) };
    case 'vehicle':
      return { kind: 'vehicle', sails: host.ports.placement.sails(unit.vehicleType) };
    case 'monster':
      return { kind: 'person' };
    default:
      return { kind: unit.kind };
  }
}

/** Why the editor's start placement refuses each of `units` where it stands, on the ground of the
 *  world as built now, with only the unit's own take waived. */
function refusals(host: AgentHost, units: readonly Unit[]): string[] {
  const { world, ground } = host.placed(null);
  return units.flatMap((unit) => {
    const refusal = startRefusal(ground.without([unit]), world, shapeOf(unit, host), unit, []);
    return refusal === null ? [] : [`${unit.id} at ${unit.hx},${unit.hy}: ${JSON.stringify(refusal)}`];
  });
}

describe.runIf(hasRealIr())('apply_edits writing units on a converted map', () => {
  it(`stands soldiers and a stock round seat ${SEAT}'s headquarters on ${MAP}, where the editor's placement takes them`, async () => {
    const host = await openAgentHost(MAP);
    try {
      const before = await blocking(host);
      const stored = new Set(host.model.main.script.units.map((unit) => unit.id));
      const near = { near: { seat: SEAT } };
      const reply = await host.call('apply_edits', {
        note: 'Guard the headquarters',
        ops: [
          {
            op: 'create',
            type: 'unit',
            value: { kind: 'person', seat: SEAT, job: SOLDIER_JOB, at: near, count: SOLDIERS },
          },
          {
            op: 'create',
            type: 'unit',
            value: { kind: 'building', seat: SEAT, building: STOCK_TYPE, at: near },
          },
        ],
      });
      expect(reply.isError, reply.text).toBe(false);
      const created = host.model.main.script.units.filter((unit) => !stored.has(unit.id));
      expect(created.map((unit) => [unit.kind, unit.seat])).toEqual([
        ...Array.from({ length: SOLDIERS }, () => ['person', SEAT]),
        ['building', SEAT],
      ]);
      expect(new Set(created.map((unit) => `${unit.hx},${unit.hy}`)).size).toBe(created.length);
      expect(refusals(host, created)).toEqual([]);
      expect(await blocking(host)).toBeLessThanOrEqual(before);
    } finally {
      host.dispose();
    }
  });
});
