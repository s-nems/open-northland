import { NEUTRAL_TINT } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  emptyRegionLanes,
  forEachRegionNode,
  halfTurnedRegion,
  mirroredRegion,
  quarterTurnedRegion,
  type Region,
  type RegionShape,
  regionNode,
} from '../../../src/model/index.js';
import {
  type ClipboardEntry,
  copiedEntry,
  type RegionTurn,
  turnedEntry,
  withoutKeptTurn,
} from '../../../src/terrain/region/clipboard.js';

/** The most vertices or nodes whose index a height or a level can tag. */
const TAGS = 256;
const MOST_SIDE = 9;
const SOURCE = { mapId: 'walhalla', title: 'Walhalla' };

/** A region of `shape`, each vertex's height its index and on every node an object whose level is the
 *  node's place in the walk of the region's nodes, so a region laid out otherwise differs. */
function taggedRegion(shape: RegionShape): Region {
  const lanes = emptyRegionLanes(shape);
  for (let at = 0; at < shape.columns * shape.rows; at++) lanes.vertices.elevation[at] = at % TAGS;
  const nodes: number[] = [];
  forEachRegionNode(shape, (u, v) => nodes.push(regionNode(shape, u, v)));
  return {
    ...shape,
    names: {
      materials: ['meadow'],
      patterns: ['meadow 1'],
      transitions: [],
      objects: ['tree 01'],
      roadKinds: [],
    },
    ...lanes,
    nodes: {
      roads: new Uint32Array(0),
      roadKinds: { at: new Uint32Array(0), kind: new Uint16Array(0) },
      roughness: { at: new Uint32Array(0), values: new Uint8Array(0) },
      objects: {
        at: Uint32Array.from(nodes),
        type: new Uint32Array(nodes.length),
        level: Uint8Array.from(nodes, (_, index) => index % TAGS),
        owner: new Uint8Array(nodes.length),
        chest: new Uint8Array(nodes.length),
        tint: new Uint32Array(nodes.length).fill(NEUTRAL_TINT),
        infinite: new Uint8Array(nodes.length),
      },
    },
    fish: [],
    units: [],
    families: [],
    outsideFamilies: 0,
  };
}

const SHAPES: readonly RegionShape[] = Array.from({ length: MOST_SIDE * MOST_SIDE * 2 }, (_, at) => ({
  columns: (at % MOST_SIDE) + 1,
  rows: (Math.floor(at / MOST_SIDE) % MOST_SIDE) + 1,
  shift: (at >= MOST_SIDE * MOST_SIDE ? 1 : 0) as 0 | 1,
}));

const turned = (entry: ClipboardEntry, ...turns: RegionTurn[]): ClipboardEntry =>
  turns.reduce(turnedEntry, entry);

describe('the clipboard laid out', () => {
  it('mirrors and turns by half exactly what a quarter turn shows, on every shape up to 9 x 9', () => {
    for (const shape of SHAPES) {
      const region = taggedRegion(shape);
      const quarter = quarterTurnedRegion(region);
      const entry = turned(copiedEntry(region, SOURCE), 'quarterTurn');
      const named = JSON.stringify(shape);
      expect(turned(entry, 'mirrorX').region, named).toEqual(mirroredRegion(quarter, 'horizontal'));
      expect(turned(entry, 'mirrorY').region, named).toEqual(mirroredRegion(quarter, 'vertical'));
      expect(turned(entry, 'halfTurn').region, named).toEqual(halfTurnedRegion(quarter));
    }
  });

  it('lays a second quarter turn out exactly from the region as copied, so four give it back', () => {
    for (const shape of SHAPES) {
      const region = taggedRegion(shape);
      const entry = copiedEntry(region, SOURCE);
      const named = JSON.stringify(shape);
      const mirroredTwice = turned(entry, 'quarterTurn', 'mirrorX', 'mirrorX');
      expect([mirroredTwice.layout, mirroredTwice.region], named).toEqual([
        'quarterTurned',
        quarterTurnedRegion(region),
      ]);
      expect(turned(entry, 'quarterTurn', 'quarterTurn').region, named).toEqual(halfTurnedRegion(region));
      // Turned, mirrored left for right and turned again is the region mirrored left for right.
      const back = turned(entry, 'quarterTurn', 'mirrorX', 'quarterTurn');
      expect([back.layout, back.region], named).toEqual(['mirroredX', mirroredRegion(region, 'horizontal')]);
      const four = turned(entry, 'quarterTurn', 'quarterTurn', 'quarterTurn', 'quarterTurn');
      expect([four.layout, four.region], named).toEqual(['same', region]);
    }
  });

  it('lets go of the turned region it keeps unless it lies as it, and turns the same without it', () => {
    const region = taggedRegion({ columns: 5, rows: 4, shift: 0 });
    const entry = copiedEntry(region, SOURCE);
    const lying = turned(entry, 'quarterTurn');
    expect(withoutKeptTurn(lying)).toBe(lying);
    const mirrored = turned(entry, 'quarterTurn', 'mirrorX');
    const lighter = withoutKeptTurn(mirrored);
    expect(lighter.quarter?.region).toBeNull();
    expect([lighter.quarter?.before, lighter.quarter?.after]).toEqual([
      mirrored.quarter?.before,
      mirrored.quarter?.after,
    ]);
    const back = turned(lighter, 'quarterTurn', 'quarterTurn');
    expect([back.layout, back.region]).toEqual([
      turned(mirrored, 'quarterTurn', 'quarterTurn').layout,
      turned(mirrored, 'quarterTurn', 'quarterTurn').region,
    ]);
  });
});
