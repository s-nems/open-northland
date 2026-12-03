import type { MapNode } from '@open-northland/data';
import { type BuildingGround, offsetNode, type StartGround } from '../../src/players/placing.js';

/** A building of the test ground: walls on its anchor and the node east of it, a kept ring one node round. */
const WALLS = [
  { dx: 0, dy: 0 },
  { dx: 1, dy: 0 },
];
const KEPT = [...WALLS, { dx: -1, dy: 0 }, { dx: 2, dy: 0 }, { dx: 0, dy: -1 }, { dx: 0, dy: 1 }];

/** An open `width` x `height` lattice; `closed` nodes take nothing, `water` nodes only a ship. */
export function testGround(
  width: number,
  height: number,
  closed: readonly MapNode[] = [],
  water: readonly MapNode[] = [],
): StartGround {
  const key = (hx: number, hy: number) => `${hx},${hy}`;
  const shut = new Set(closed.map(({ hx, hy }) => key(hx, hy)));
  const wet = new Set(water.map(({ hx, hy }) => key(hx, hy)));
  const open = (hx: number, hy: number) => !shut.has(key(hx, hy)) && !wet.has(key(hx, hy));
  return {
    width,
    height,
    footprint: ({ houseType }, at): BuildingGround | null =>
      houseType === 'hq'
        ? {
            kept: KEPT.map((cell) => offsetNode(at, cell)),
            walls: WALLS.map((cell) => offsetNode(at, cell)),
            grass: [],
          }
        : null,
    keeps: open,
    walls: open,
    stands: open,
    water: (hx, hy) => wet.has(key(hx, hy)),
    walks: open,
    plants: open,
  };
}
