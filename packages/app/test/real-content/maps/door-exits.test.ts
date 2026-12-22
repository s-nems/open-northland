import { existsSync } from 'node:fs';
import { footprintCellDx } from '@open-northland/data';
import {
  components,
  dynamicBlockOverlay,
  nodeOfPosition,
  type Simulation,
  systems,
} from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { hasRealIr } from '../helpers.js';
import { realMapPath, realMapWorld } from '../real-map-world.js';

const { Building, Position } = components;

/** Maps whose authored towns stand houses of several nations close together. A house drawn on another
 *  record's footprint seals its door on the first. */
const TOWN_MAPS: readonly string[] = ['mroczny_swiat', 'saracen_4'];

/** Nodes a door's flood must reach to count as open, more than any pocket between authored bodies. */
const OPEN_FLOOD_NODES = 60;

/** Every placed building whose door floods fewer than {@link OPEN_FLOOD_NODES} nodes under the walk
 *  block, named by map, type, tribe and door node. */
function sealedDoors(sim: Simulation, mapId: string): string[] {
  const terrain = sim.terrain;
  if (terrain === undefined) return [];
  const blocked = dynamicBlockOverlay(sim.world, { content: sim.content }, terrain);
  const sealed: string[] = [];
  for (const e of sim.world.query(Building, Position)) {
    const building = sim.world.get(e, Building);
    const type = sim.content.buildings.find((row) => row.typeId === building.buildingType);
    const footprint = systems.houseFootprintOf(sim.content, building);
    if (type === undefined || footprint?.door === undefined || footprint.blocked.length === 0) continue;
    const p = sim.world.get(e, Position);
    const anchor = nodeOfPosition(p.x, p.y);
    const x = anchor.hx + footprintCellDx(anchor.hy, footprint.door);
    const y = anchor.hy + footprint.door.dy;
    if (!terrain.inBounds(x, y)) continue;
    const door = terrain.nodeAt(x, y);
    const seen = new Set([door]);
    const queue = [door];
    for (let at = 0; at < queue.length && seen.size < OPEN_FLOOD_NODES; at++) {
      for (const { node } of terrain.steps(queue[at] ?? door, blocked)) {
        if (seen.has(node)) continue;
        seen.add(node);
        queue.push(node);
      }
    }
    if (seen.size < OPEN_FLOOD_NODES)
      sealed.push(`${mapId} ${type.id} tribe ${systems.houseNationOf(sim.content, building)} door ${x},${y}`);
  }
  return sealed;
}

describe.runIf(hasRealIr())('map-placed doors', () => {
  it.each(TOWN_MAPS.filter((mapId) => existsSync(realMapPath(mapId))))(
    'leave by a lattice edge on %s',
    async (mapId) => {
      const { sim } = await realMapWorld({ mapId, machineSeats: [], missions: false, berryBushes: true });
      expect(sealedDoors(sim, mapId)).toEqual([]);
    },
  );
});
