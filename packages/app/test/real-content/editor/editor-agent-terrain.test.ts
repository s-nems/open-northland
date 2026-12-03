import { performance } from 'node:perf_hooks';
import type { MapNode } from '@open-northland/data';
import type { PlacedShape } from '@open-northland/editor/players';
import { HARD_CAP_CHARS } from '@open-northland/editor-agent/budget';
import { MAIN_SCOPE } from '@open-northland/editor-agent/session';
import { afterAll, describe, expect, it } from 'vitest';
import { startRefusal } from '../../../src/editor/units/start-ground.js';
import { hasRealIr } from '../helpers.js';
import { type AgentHost, HEADQUARTERS_TYPE, openAgentHost } from './agent-host.js';

/**
 * The terrain tools over converted maps of the content: a campaign mission with sub-maps, a map of
 * 250 x 250 cells and the largest, of 500 x 500. Every node find_spots gives passes the editor's own
 * start placement on the world the view builds, and each call's size and time are printed: the first
 * call builds the scope's world, the later ones read it.
 */
const MAPS = ['wonder-campaign_03_03', 'walhalla', 'lowcypustyni2'] as const;
const SEAT = 0;
const SPOT_COUNT = 10;
const GRID_HEXES = 10;
/** Wide enough that the grid draws blocks of nodes. */
const WIDE_GRID_HEXES = 60;
const NO_WATER_HEXES = 2;

const measured: string[] = [];

afterAll(() => {
  console.info(['editor agent terrain on real maps: map | call | chars | ms', ...measured].join('\n'));
});

async function timed(host: AgentHost, map: string, label: string, tool: string, args: unknown) {
  const start = performance.now();
  const reply = await host.call(tool, args);
  measured.push(`${map} | ${label} | ${reply.text.length} | ${(performance.now() - start).toFixed(0)}`);
  expect(reply.text.length).toBeLessThanOrEqual(HARD_CAP_CHARS);
  expect(reply.isError, reply.text).toBe(false);
  return reply;
}

/** The nodes a find_spots answer lists, in its order. */
const spotsOf = (text: string): MapNode[] =>
  [...text.matchAll(/^\d+\. (\d+),(\d+)/gm)].map((match) => ({ hx: Number(match[1]), hy: Number(match[2]) }));

/** The nodes of `spots` the editor's start placement refuses `shape` on, with why. */
function refused(host: AgentHost, shape: PlacedShape, spots: readonly MapNode[]): string[] {
  const { world, ground } = host.placed(null);
  return spots.flatMap((spot) => {
    const refusal = startRefusal(ground.start, world, shape, spot, []);
    return refusal === null ? [] : [`${spot.hx},${spot.hy} ${JSON.stringify(refusal)}`];
  });
}

describe.runIf(hasRealIr())('the terrain tools on converted maps', () => {
  for (const id of MAPS) {
    it(`finds spots the editor's placement takes and draws the ground on ${id}`, async () => {
      const host = await openAgentHost(id);
      try {
        const near = { seat: SEAT };
        const scope = MAIN_SCOPE;
        const person = await timed(host, id, 'find_spots person (first call)', 'find_spots', {
          scope,
          for: 'person',
          near,
          count: SPOT_COUNT,
          reachable_from: near,
        });
        const people = spotsOf(person.text);
        expect(people).toHaveLength(SPOT_COUNT);
        expect(refused(host, { kind: 'person' }, people)).toEqual([]);
        await timed(host, id, 'find_spots person again', 'find_spots', {
          scope,
          for: 'person',
          near,
          count: SPOT_COUNT,
        });

        const tribe = host.model.main.script.seats.find((seat) => seat.seat === SEAT)?.tribe;
        if (tribe === undefined) throw new Error(`${id} has no seat ${SEAT}`);
        const house = host.ports.placement.houseOf(HEADQUARTERS_TYPE, tribe);
        if (house === undefined) throw new Error(`the people of seat ${SEAT} raise no headquarters`);
        const building = await timed(host, id, 'find_spots headquarters', 'find_spots', {
          scope,
          for: { building: HEADQUARTERS_TYPE },
          near,
          count: SPOT_COUNT,
          reachable_from: near,
        });
        const buildings = spotsOf(building.text);
        expect(buildings.length).toBeGreaterThan(0);
        expect(refused(host, { kind: 'building', ...house }, buildings)).toEqual([]);

        const grid = await timed(host, id, `read_terrain grid ${GRID_HEXES}`, 'read_terrain', {
          scope,
          around: { near, distance: GRID_HEXES },
          grid: true,
        });
        expect(grid.text).toContain('1 node each');
        const wide = await timed(host, id, `read_terrain grid ${WIDE_GRID_HEXES}`, 'read_terrain', {
          scope,
          around: { near, distance: WIDE_GRID_HEXES },
          grid: true,
        });
        expect(wide.text).toMatch(/characters, \d+ x \d+ nodes each/);
        await timed(host, id, 'read_terrain at', 'read_terrain', {
          scope,
          at: `${people[0]?.hx},${people[0]?.hy}`,
        });

        const none = await timed(host, id, 'find_spots no spot', 'find_spots', {
          scope,
          for: 'point',
          on: 'water',
          near,
          max_distance: NO_WATER_HEXES,
        });
        expect(none.text).toContain('No spot');
      } finally {
        host.dispose();
      }
    });
  }
});
