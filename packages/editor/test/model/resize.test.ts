import { HALF_CELLS_PER_CELL, NEUTRAL_TINT } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  type EditorTerrain,
  IN_SET,
  MAP_SIDE,
  movedTerrain,
  NO_OBJECT,
  NO_ROAD_KIND,
  NO_SHADE_EXCEPTION,
  openMapModel,
  RESIZE_ANCHORS,
  type ResizeFrame,
  resizeFrame,
  sideRefusal,
  type TerrainLane,
  terrainLosses,
} from '../../src/model/index.js';
import { openedFixture } from '../fixtures/map.js';
import { randomBelow } from '../support/ground.js';

const SIZE = { width: 80, height: 70 } as const;
/** A tint colour: a lane's random pick `n` stands for this colour plus `n`, 0 for no tint. */
const DUSK = 0x675e57;
const tintOf = (pick: number): number => (pick === 0 ? NEUTRAL_TINT : DUSK + pick);

/** A terrain of `SIZE` whose every lane holds a value of its own at each cell or node. */
function filledTerrain(): EditorTerrain {
  const { map } = openedFixture();
  const random = randomBelow(7);
  const cells = SIZE.width * SIZE.height;
  const nodes = cells * HALF_CELLS_PER_CELL * HALF_CELLS_PER_CELL;
  const filled = <Array extends Uint8Array | Uint16Array | Uint32Array>(lane: Array, bound: number) =>
    lane.map(() => random(bound)) as Array;
  const objects = filled(new Uint32Array(nodes), 3).map((type) => (type === 2 ? NO_OBJECT : type));
  const model = openMapModel(map);
  const opened = model.main.terrain;
  return {
    ...opened,
    width: SIZE.width,
    height: SIZE.height,
    names: { ...opened.names, objects: ['tree 01', 'stone 01'] },
    lanes: {
      materials: filled(new Uint16Array(cells), 2),
      groundA: filled(new Uint16Array(cells), 2),
      groundB: filled(new Uint16Array(cells), 2),
      transitionsA1: filled(new Uint16Array(cells), 7),
      transitionsB1: filled(new Uint16Array(cells), 7),
      transitionsA2: filled(new Uint16Array(cells), 7),
      transitionsB2: filled(new Uint16Array(cells), 7),
      elevation: filled(new Uint8Array(cells), 250),
      tints: Uint32Array.from(filled(new Uint8Array(cells), 9), tintOf),
      shade: filled(new Uint16Array(cells), 3).map((at) => (at === 0 ? NO_SHADE_EXCEPTION : at * 40)),
      picks: filled(new Uint8Array(cells), 2),
      roughness: filled(new Uint8Array(nodes), 4),
      roads: filled(new Uint8Array(nodes), 2),
      roadKind: new Uint16Array(nodes).fill(NO_ROAD_KIND),
      objectType: objects,
      objectLevel: objects.map((type) => (type === NO_OBJECT ? 0 : 1)) as unknown as Uint8Array,
      objectOwner: new Uint8Array(nodes).fill(0xff),
      objectChest: new Uint8Array(nodes),
      objectTint: objects.map((type) => (type === NO_OBJECT ? NEUTRAL_TINT : tintOf(random(9)))),
      objectInfinite: Uint8Array.from(objects, (type, i) => (type !== NO_OBJECT && i % 2 === 0 ? 1 : 0)),
    },
    fish: [
      { hx: 0, hy: 0, count: 3 },
      { hx: 150, hy: 130, count: 5 },
    ],
  };
}

/** The value of `lane` at cell or node `(x, y)` of `terrain`. */
function at(terrain: EditorTerrain, lane: TerrainLane, x: number, y: number): number | undefined {
  const values = terrain.lanes[lane];
  const width = values.length === terrain.width * terrain.height ? terrain.width : terrain.width * 2;
  return values[y * width + x];
}

describe('resize frame', () => {
  it('keeps the side the anchor names, gives the far side the change and a middle half of it', () => {
    const grow = (anchor: (typeof RESIZE_ANCHORS)[number]) =>
      resizeFrame(SIZE, { width: SIZE.width + 11, height: SIZE.height + 10, anchor });
    expect(grow('nw')).toEqual({ width: 91, height: 80, west: 0, north: 0 });
    expect(grow('se')).toEqual({ width: 91, height: 80, west: 11, north: 10 });
    expect(grow('c')).toEqual({ width: 91, height: 80, west: 5, north: 4 });
    expect(grow('e')).toMatchObject({ west: 11, north: 4 });
    expect(grow('n')).toMatchObject({ west: 5, north: 0 });
    expect(resizeFrame(SIZE, { width: 60, height: 60, anchor: 'se' })).toMatchObject({
      west: -20,
      north: -10,
    });
  });

  it('moves the north side by whole pairs of rows, toward no change, so growing never cuts', () => {
    expect(resizeFrame(SIZE, { width: 80, height: 71, anchor: 's' })).toMatchObject({ north: 0 });
    expect(resizeFrame(SIZE, { width: 80, height: 73, anchor: 's' })).toMatchObject({ north: 2 });
    expect(resizeFrame(SIZE, { width: 80, height: 67, anchor: 's' })).toMatchObject({ north: -2 });
    for (const anchor of RESIZE_ANCHORS) {
      for (let height = MAP_SIDE.least; height <= SIZE.height + 9; height++) {
        const { north } = resizeFrame(SIZE, { width: 80, height, anchor });
        expect(Math.abs(north % 2), `${anchor} ${height}`).toBe(0);
        // Every old row stays where the map grows, and no new row comes where it shrinks.
        if (height >= SIZE.height) expect(north >= 0 && north + SIZE.height <= height).toBe(true);
        else expect(north <= 0 && north + SIZE.height >= height).toBe(true);
      }
    }
  });

  it('refuses a side below the least, above the most or not whole', () => {
    expect(
      [MAP_SIDE.least - 1, MAP_SIDE.least, MAP_SIDE.most, MAP_SIDE.most + 1, 80.5, Number.NaN].map(
        sideRefusal,
      ),
    ).toEqual(['tooSmall', null, null, 'tooLarge', 'notWhole', 'notWhole']);
    expect(() => resizeFrame(SIZE, { width: MAP_SIDE.most + 1, height: 80, anchor: 'c' })).toThrow(
      RangeError,
    );
  });
});

describe('moved terrain and its losses', () => {
  const frames: readonly ResizeFrame[] = [
    resizeFrame(SIZE, { width: 95, height: 84, anchor: 'se' }),
    resizeFrame(SIZE, { width: 61, height: 60, anchor: 'c' }),
    resizeFrame(SIZE, { width: 100, height: 61, anchor: 'ne' }),
  ];

  it('keeps every cell and node the frame keeps at its moved place, in every lane', () => {
    const terrain = filledTerrain();
    for (const frame of frames) {
      const moved = movedTerrain(terrain, frame);
      for (const lane of Object.keys(terrain.lanes) as TerrainLane[]) {
        const cells = terrain.lanes[lane].length === SIZE.width * SIZE.height;
        const scale = cells ? 1 : HALF_CELLS_PER_CELL;
        const [width, height] = [SIZE.width * scale, SIZE.height * scale];
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const [nx, ny] = [x + frame.west * scale, y + frame.north * scale];
            if (nx < 0 || ny < 0 || nx >= frame.width * scale || ny >= frame.height * scale) continue;
            if (at(moved, lane, nx, ny) !== at(terrain, lane, x, y)) {
              throw new Error(
                `${lane} at ${x}, ${y} did not move to ${nx}, ${ny} under ${JSON.stringify(frame)}`,
              );
            }
          }
        }
      }
    }
  });

  it('gives a new cell the ground, the height and the tint of the old cell nearest it and nothing else', () => {
    const terrain = filledTerrain();
    const frame = frames[0];
    if (frame === undefined) throw new Error('a frame');
    const moved = movedTerrain(terrain, frame);
    // Cell (0, 0) of the new map is new: the old map's corner (0, 0) is nearest.
    for (const lane of ['materials', 'elevation', 'tints'] as const) {
      expect(at(moved, lane, 0, 0)).toBe(at(terrain, lane, 0, 0));
      expect(at(moved, lane, 3, frame.north + 5)).toBe(at(terrain, lane, 0, 5));
    }
    expect([at(moved, 'shade', 0, 0), at(moved, 'picks', 0, 0), at(moved, 'transitionsA1', 0, 0)]).toEqual([
      NO_SHADE_EXCEPTION,
      0,
      0,
    ]);
    expect([at(moved, 'objectType', 1, 1), at(moved, 'roads', 1, 1)]).toEqual([NO_OBJECT, 0]);
    expect(moved.fish).toEqual([
      { hx: frame.west * 2, hy: frame.north * 2, count: 3 },
      { hx: 150 + frame.west * 2, hy: 130 + frame.north * 2, count: 5 },
    ]);
  });

  it('counts by kind what a crop cuts off: objects, shoals, road, tints and hand-fixed cells', () => {
    const terrain = filledTerrain();
    // Keeps the old map's cells 20..79 across and 10..69 down.
    const frame = resizeFrame(SIZE, { width: 60, height: 60, anchor: 'se' });
    const lost = terrainLosses(terrain, frame);
    const keptNode = (node: number) => node % 160 >= 40 && Math.floor(node / 160) >= 20;
    const keptCell = (cell: number) => cell % 80 >= 20 && Math.floor(cell / 80) >= 10;
    const count = (
      lane: ArrayLike<number>,
      kept: (index: number) => boolean,
      holds: (value: number) => boolean,
    ) => Array.from(lane).filter((value, index) => !kept(index) && holds(value)).length;
    const { lanes } = terrain;
    expect(lost.objects).toEqual(
      new Map([
        ['tree 01', count(lanes.objectType, keptNode, (type) => type === 0)],
        ['stone 01', count(lanes.objectType, keptNode, (type) => type === 1)],
      ]),
    );
    expect(lost.roads).toBe(count(lanes.roads, keptNode, (road) => road === IN_SET));
    expect(lost.tinted).toBe(count(lanes.tints, keptCell, (tint) => tint !== NEUTRAL_TINT));
    const fixed = Array.from(lanes.picks).filter(
      (pick, cell) => !keptCell(cell) && (pick === IN_SET || lanes.shade[cell] !== NO_SHADE_EXCEPTION),
    ).length;
    expect(lost.handFixed).toBe(fixed);
    expect(lost.shoals).toBe(1);
  });
});
