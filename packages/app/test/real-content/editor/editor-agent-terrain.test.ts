import { performance } from 'node:perf_hooks';
import type { MapNode } from '@open-northland/data';
import { ownedRefusal, unitsNear } from '@open-northland/editor/objects';
import type { PlacedShape } from '@open-northland/editor/players';
import { HARD_CAP_CHARS } from '@open-northland/editor-agent/budget';
import { MAIN_SCOPE } from '@open-northland/editor-agent/session';
import { discNodes, MAX_DISTANCE } from '@open-northland/editor-agent/spots';
import { afterAll, describe, expect, it } from 'vitest';
import { startRefusal } from '../../../../editor-ui/src/units/start-ground.js';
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
/** A node of a lake holding a reed on the colonization map, and a body size its big lakes pass. */
const REED_WATER = '205,369';
const SMALL_BODY_NODES = 500;
/** More nodes than any body of a map holds, so a search rejects every node. */
const NO_BODY_THAT_BIG = 10_000_000;
/** A large original map whose starts lie among trees, rocks and deposits, and how far round a wooded
 *  spot the test looks for a tree's node. */
const WOODED_MAP = 'kraina_tysisca_jezior_1_1';
const TREE_SEARCH_HEXES = 6;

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

  it('names the same block in find_spots and read_terrain for a building', async () => {
    const host = await openAgentHost(WOODED_MAP);
    try {
      const near = { seat: SEAT };
      const headquarters = { building: HEADQUARTERS_TYPE };
      const search = await timed(host, WOODED_MAP, 'find_spots headquarters', 'find_spots', {
        for: headquarters,
        near,
      });
      const split = /blocked (\d+) \(([^)]*)\)/.exec(search.text);
      if (split === null) throw new Error(search.text);
      const parts = [...(split[2] ?? '').matchAll(/ (\d+)(?:,|$)/g)].map((part) => Number(part[1]));
      expect(parts.reduce((total, count) => total + count, 0)).toBe(Number(split[1]));
      expect(split[2]).toContain('trees');
      for (const spot of spotsOf(search.text)) {
        const point = await host.call('read_terrain', { at: `${spot.hx},${spot.hy}` });
        expect(point.text).toContain('building walls yes');
      }

      const wood = await timed(host, WOODED_MAP, 'find_spots among trees', 'find_spots', {
        for: 'point',
        near,
        count: 1,
        max_distance: MAX_DISTANCE,
        among: { objects: 'tree' },
      });
      const [grove] = spotsOf(wood.text);
      if (grove === undefined) throw new Error(wood.text);
      const { ground } = host.placed(null);
      const kindOf = host.ports.content.objectKind;
      let tree: { readonly node: MapNode; readonly name: string } | null = null;
      for (let hy = grove.hy - TREE_SEARCH_HEXES; tree === null && hy <= grove.hy + TREE_SEARCH_HEXES; hy++)
        for (
          let hx = grove.hx - TREE_SEARCH_HEXES;
          tree === null && hx <= grove.hx + TREE_SEARCH_HEXES;
          hx++
        ) {
          const taker = ground.taker?.(hx, hy) ?? null;
          if (taker?.kind === 'object' && kindOf?.(taker.name) === 'tree' && ground.bare.builds(hx, hy))
            tree = { node: { hx, hy }, name: taker.name };
        }
      if (tree === null) throw new Error(`no tree round ${grove.hx},${grove.hy}`);
      const at = `${tree.node.hx},${tree.node.hy}`;
      const point = await host.call('read_terrain', { at });
      expect(point.text).toMatch(
        new RegExp(`building walls no(, only its margin)? \\(trees: ${JSON.stringify(tree.name)}\\)`),
      );
      const there = await host.call('find_spots', {
        for: { ...headquarters, seat: SEAT },
        near: at,
        max_distance: 0,
      });
      expect(there.text).toContain('blocked 1 (trees 1)');
    } finally {
      host.dispose();
    }
  });

  it('offers ship nodes the editor takes, and names the ship standing on one afterwards', async () => {
    const id = 'wielka_kolonizacja';
    const host = await openAgentHost(id);
    try {
      const vehicle = 'ship_small';
      const spots = await timed(host, id, 'find_spots ship', 'find_spots', {
        for: { vehicle, seat: SEAT },
        near: REED_WATER,
        count: SPOT_COUNT,
        min_body_nodes: SMALL_BODY_NODES,
      });
      expect(spots.text).toMatch(/^1\. \d+,\d+ {2}\d+ hex(es)?, c\d+ \(water, \d+ nodes\)$/m);
      const ships = spotsOf(spots.text);
      expect(ships.length).toBeGreaterThan(0);
      const { ground } = host.placed(null);
      const owned = {
        ground: ground.start,
        start: null,
        sails: host.ports.placement.sails,
        near: unitsNear(host.model.main.script.units),
      };
      const shipAt = ({ hx, hy }: MapNode) =>
        ({ id: 'u0', kind: 'vehicle', hx, hy, seat: SEAT, tribe: '', vehicleType: vehicle }) as const;
      expect(ships.filter((spot) => ownedRefusal(shipAt(spot), null, owned) !== null)).toEqual([]);
      const [first] = ships;
      if (first === undefined) throw new Error('no ship spot');
      const node = `${first.hx},${first.hy}`;
      const created = await host.call('apply_edits', {
        note: 'ship',
        ops: [{ op: 'create', type: 'unit', value: { kind: 'vehicle', seat: SEAT, vehicle, at: node } }],
      });
      expect(created.isError, created.text).toBe(false);
      const after = await timed(host, id, 'read_terrain at the new ship', 'read_terrain', { at: node });
      expect(after.text).toMatch(/ship no \(blocked by u\d+, a vehicle ship_small of seat 0\)/);
      const lakes = await timed(host, id, 'read_terrain coarse grid', 'read_terrain', {
        around: { near: REED_WATER, distance: WIDE_GRID_HEXES },
        grid: true,
      });
      expect(lakes.text).toContain('~');
      const widest = await timed(host, id, 'find_spots at the widest', 'find_spots', {
        for: 'point',
        near: REED_WATER,
        max_distance: MAX_DISTANCE,
        min_body_nodes: NO_BODY_THAT_BIG,
      });
      expect(widest.text).toContain(
        `No spot: none of the ${discNodes(MAX_DISTANCE)} nodes within ${MAX_DISTANCE} hexes fits.`,
      );
      expect(widest.text).toContain('Try: move near (max_distance is at its widest;');
    } finally {
      host.dispose();
    }
  });
});
