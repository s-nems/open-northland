import { transitionRef } from '@open-northland/map-format';
import { PAIR_BY_CORNERS } from '@open-northland/render/data';
import { describe, expect, it } from 'vitest';
import { interiorTriangle, NO_SHADE_EXCEPTION, regionSteps } from '../../../src/model/index.js';
import { groundRules } from '../../../src/terrain/ground-rules.js';
import { copyRegion } from '../../../src/terrain/region/copy.js';
import { GROUND_TRANSITIONS, GROUND_VIEW } from '../../support/ground.js';
import { EARTH_ROAD, REGION_BOX, regionMap } from '../../support/region-map.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);

describe('copy region', () => {
  it('takes the units, objects, shoals and road on its nodes, and the family links among its units', () => {
    const { model } = regionMap(RULES);
    const region = copyRegion(model.main, REGION_BOX, RULES);
    // The person on the half row below the last row of vertices stands outside, and so does the wife’s child.
    expect(region.units.map(({ unit }) => unit.id)).toEqual(['u3', 'u4', 'u5', 'u6', 'u8', 'u9', 'u11']);
    expect(region.families).toEqual([{ kind: 'couple', woman: 'u6', man: 'u4' }]);
    expect(region.outsideFamilies).toBe(1);
    const objects = [...region.nodes.objects.at].map((_, index) => ({
      kind: region.names.objects[region.nodes.objects.type[index] ?? 0],
      level: region.nodes.objects.level[index],
      owner: region.nodes.objects.owner[index],
    }));
    // The ruled map's own tree stands inside too.
    expect(objects).toEqual([
      { kind: 'tree 01', level: 3, owner: 0xff },
      { kind: 'tree 01', level: 1, owner: 0xff },
      { kind: 'stone 01', level: 1, owner: 0xff },
      { kind: 'wall 01', level: 100, owner: 1 },
    ]);
    expect(region.fish.map(({ count }) => count)).toEqual([3]);
    // The road's first node joins a vertex outside the region, so only two of its three are inside.
    expect(region.nodes.roads).toHaveLength(2);
    expect([...region.nodes.roadKinds.kind].map((kind) => region.names.roadKinds[kind])).toEqual([
      EARTH_ROAD,
    ]);
    expect(region.nodes.roads).toContain(region.nodes.roadKinds.at[0]);
    expect([...region.nodes.roughness.values]).toEqual([5]);
    expect([...region.vertices.shade].filter((shade) => shade !== NO_SHADE_EXCEPTION).sort()).toEqual([
      200, 30,
    ]);
    // Every place lies on the region.
    for (const at of region.nodes.objects.at) {
      const [u, v] = regionSteps(region, at);
      expect(u).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(2 * (region.rows - 1));
    }
  });

  it('notes the triangles the rules tile and what the transition rule lays on each, hand-picked or not', () => {
    const { model } = regionMap(RULES);
    const { lanes, width } = model.main.terrain;
    const region = copyRegion(model.main, REGION_BOX, RULES);
    let [interior, picked] = [0, 0];
    for (let row = 0; row < region.rows; row++) {
      for (let column = 0; column < region.columns; column++) {
        const at = row * region.columns + column;
        const cell = (REGION_BOX.minRow + row) * width + REGION_BOX.minCol + column;
        for (const triangle of ['a', 'b'] as const) {
          if (!interiorTriangle(region, row, column, triangle)) {
            expect(region[triangle].pattern[at]).toBe(0);
            continue;
          }
          interior++;
          // The ruled map is baked by the rules: every triangle is tiled.
          expect(region[triangle].tiled[at]).toBe(1);
          const layer = region[triangle].layers[0];
          const stored = transitionRef(
            (triangle === 'a' ? lanes.transitionsA1 : lanes.transitionsB1)[cell] ?? 0,
          );
          if (region[triangle].picked[at] === 1) {
            picked++;
            expect(region.names.transitions[(layer.record[at] ?? 0) - 1]).toBe('meadow 2');
          } else if (stored !== undefined) {
            // The rule laid each overlay of the map that nobody picked: it lays it on the very corners.
            expect(layer.corners[at]).toBe(PAIR_BY_CORNERS[triangle].indexOf(stored.pair));
            expect(layer.ruledCorners[at]).toBe(layer.corners[at]);
          } else expect(layer.ruledCorners[at]).toBe(0);
        }
      }
    }
    expect(interior).toBeGreaterThan(region.rows * region.columns);
    expect(picked).toBe(6);
  });
});
