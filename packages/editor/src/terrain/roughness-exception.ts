import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { roughnessInBox } from '@open-northland/data/map-format';
import { type EditorTerrain, IN_SET, NO_ROUGHNESS_EXCEPTION } from '../model/index.js';
import type { GroundRules } from './ground-rules.js';

/** How a node the map holds a roughness exception on walks against what its ground gives: a lower
 *  roughness is a quicker step. `set` where the rule gives no pace to compare with, on a node no
 *  continent holds. */
export type RoughnessException = 'quicker' | 'slower' | 'set';

/** The roughness the rule gives a node no continent holds. */
const UNREACHED_ROUGHNESS = 0;

/**
 * Whether the node `(hx, hy)` of `terrain`, which lies on the map, holds a roughness exception, and
 * then how it walks against what the roughness rule gives it; null where it holds none
 * or one the rule gives too.
 * Reads the rule over the cells round the node alone.
 */
export function roughnessExceptionAt(
  terrain: EditorTerrain,
  rules: GroundRules,
  hx: number,
  hy: number,
): RoughnessException | null {
  const { width, height, lanes, names } = terrain;
  const node = hy * width * HALF_CELLS_PER_CELL + hx;
  const held = lanes.roughness[node] ?? NO_ROUGHNESS_EXCEPTION;
  if (held === NO_ROUGHNESS_EXCEPTION) return null;
  const ground = { patterns: names.patterns, a: lanes.groundA, b: lanes.groundB };
  const roads = { nodes: lanes.roads[node] === IN_SET ? [node] : [] };
  const [rule = held] = roughnessInBox({ width, height, ground, roads }, rules.grounds, {
    minHx: hx,
    maxHx: hx,
    minHy: hy,
    maxHy: hy,
  });
  if (held === rule) return null;
  if (rule === UNREACHED_ROUGHNESS) return 'set';
  return held < rule ? 'quicker' : 'slower';
}
