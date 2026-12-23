import type { FogGhost, RememberedMarkers } from '@open-northland/render';
import { FOG_MODE, FOG_STATE, type FogView, fx } from '@open-northland/sim';
import type { Rect } from '@open-northland/ui/layout/geometry';
import { describe, expect, it } from 'vitest';
import { type Ent, snapshotOf } from '../../../../world/test/support/snapshot.js';
import {
  knownBuildings,
  type LabelBox,
  type LabelSpot,
  type OwnedSpot,
  settlementsOf,
  spreadLabels,
} from '../../../src/hud/diplomacy-map/places.js';

const MAP_CELLS = 8;
const VIEWER = 0;
const FOE = 2;
/** Fog splits the test map here: `VISIBLE` west of the column, the given state east of it. */
const SIGHT_EDGE = 4;

const at = (x: number, y: number) => ({ Position: { x: fx.fromInt(x), y: fx.fromInt(y) } });

function building(id: number, player: number, x: number, y: number): Ent {
  return { id, components: { Building: {}, Owner: { player }, ...at(x, y) } };
}

function fogWest(east: number): FogView {
  return {
    player: VIEWER,
    mode: FOG_MODE.RECON_FOG_OF_WAR,
    cellsWide: MAP_CELLS,
    cellsHigh: MAP_CELLS,
    generation: 1,
    stateAt: (cellX) => (cellX < SIGHT_EDGE ? FOG_STATE.VISIBLE : east),
  };
}

function memoryOf(...ghosts: FogGhost[]): RememberedMarkers {
  return {
    markers: (out) => {
      out.push(...ghosts);
      return out;
    },
  };
}

describe('knownBuildings', () => {
  it('leaks no live building off visible ground, on unseen or merely explored cells', () => {
    const world = snapshotOf([building(1, FOE, 2, 3), building(2, FOE, 6, 5)]);
    const seen = [{ owner: FOE, col: 2, row: 3 }];
    expect(knownBuildings(world, fogWest(FOG_STATE.UNEXPLORED), undefined)).toEqual(seen);
    expect(knownBuildings(world, fogWest(FOG_STATE.EXPLORED), undefined)).toEqual(seen);
  });

  it('adds what memory holds, skipping other kinds and ownerless ghosts', () => {
    const memory = memoryOf(
      { ref: 5, kind: 'building', tileX: 6, tileY: 4, owner: FOE },
      { ref: 6, kind: 'vehicle', tileX: 5, tileY: 6, owner: FOE },
      { ref: 7, kind: 'building', tileX: 7, tileY: 2 },
    );
    expect(knownBuildings(snapshotOf([]), fogWest(FOG_STATE.EXPLORED), memory)).toEqual([
      { owner: FOE, col: 6, row: 4 },
    ]);
  });
});

const FAR = 200;

/** `count` buildings of `owner` in a tight row starting at `(col, row)`. */
function village(owner: number, col: number, row: number, count: number): OwnedSpot[] {
  return Array.from({ length: count }, (_, n) => ({ owner, col: col + n, row }));
}

describe('settlementsOf', () => {
  it('drops a lone outpost beside a village but keeps it when it is all the owner has', () => {
    const outpost = { owner: 1, col: FAR, row: FAR };
    expect(settlementsOf([...village(1, 0, 0, 3), outpost])).toEqual([
      { owner: 1, col: 1, row: 0, buildings: 3 },
    ]);
    expect(settlementsOf([outpost])).toEqual([{ owner: 1, col: FAR, row: FAR, buildings: 1 }]);
  });
});

const BOUNDS: Rect = { x: 0, y: 0, w: 400, h: 300 };
const LABEL_W = 60;
const LABEL_H = 20;

function label(key: string, x: number, y: number): LabelBox {
  return { key, x, y, w: LABEL_W, h: LABEL_H };
}

function overlapCount(boxes: readonly LabelBox[], spots: readonly LabelSpot[]): number {
  const placed = boxes.map((box, n) => ({ ...box, ...spots[n] }));
  let overlaps = 0;
  for (const [n, a] of placed.entries()) {
    for (const b of placed.slice(n + 1)) {
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) overlaps++;
    }
  }
  return overlaps;
}

function allInside(boxes: readonly LabelBox[], spots: readonly LabelSpot[], bounds: Rect): boolean {
  return boxes.every((box, n) => {
    const spot = spots[n];
    return (
      spot !== undefined &&
      spot.x >= bounds.x &&
      spot.y >= bounds.y &&
      spot.x + box.w <= bounds.x + bounds.w &&
      spot.y + box.h <= bounds.y + bounds.h
    );
  });
}

describe('spreadLabels', () => {
  it('untangles a pile on one spot, inside the bounds, whatever the input order', () => {
    const boxes = Array.from({ length: 32 }, (_, n) => label(`nation-${n}`, 170, 140));
    const spots = spreadLabels(boxes, BOUNDS);
    expect(overlapCount(boxes, spots)).toBe(0);
    expect(allInside(boxes, spots, BOUNDS)).toBe(true);

    const reversed = spreadLabels([...boxes].reverse(), BOUNDS);
    expect(reversed.reverse()).toEqual(spots);
  });
});
