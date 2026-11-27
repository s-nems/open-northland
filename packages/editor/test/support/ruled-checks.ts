import { transitionRef } from '@open-northland/data/map-format';
import type { EditorTerrain } from '../../src/model/index.js';
import type { GroundRules } from '../../src/terrain/ground-rules.js';
import {
  BARE_LAYER,
  LAYERS_PER_CELL,
  pairOfCorners,
  ruledCorners,
  ruledKind,
  ruledLayers,
  triangleKinds,
} from '../../src/terrain/transition-rule.js';
import { triangleRankA, triangleRankB } from '../../src/terrain/triangles.js';

/** Where a cell must hold the very pattern or record the rules give its place, not one of its kind. */
type IsNew = (column: number, row: number) => boolean;

/**
 * Each triangle whose stored pattern is not of the material `rules` give it, the lowest-priority one of
 * its corners: `column row triangle`. A cell `isNew` names must hold the pattern the rules give its very
 * place.
 */
export function misbaked(terrain: EditorTerrain, rules: GroundRules, isNew: IsNew): string[] {
  const { width, height, lanes, names } = terrain;
  const rankOfPattern = new Map(
    rules.materials.flatMap((_, rank) =>
      Array.from({ length: width * height }, (_, cell) => [
        rules.patternAt(rank, cell % width, Math.floor(cell / width)),
        rank,
      ]),
    ) as [string, number][],
  );
  const ranks = names.materials.map((name) => rules.rankOf(name));
  const wrong: string[] = [];
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const cell = row * width + column;
      const ruled = {
        a: triangleRankA(lanes.materials, ranks, width, height, column, row),
        b: triangleRankB(lanes.materials, ranks, width, height, column, row),
      };
      for (const triangle of ['a', 'b'] as const) {
        const stored = names.patterns[(triangle === 'a' ? lanes.groundA : lanes.groundB)[cell] ?? 0] ?? '';
        const right = isNew(column, row)
          ? stored === rules.patternAt(ruled[triangle], column, row)
          : rankOfPattern.get(stored) === ruled[triangle];
        if (!right) wrong.push(`${column} ${row} ${triangle}`);
      }
    }
  }
  return wrong;
}

/**
 * Each layer whose stored overlay is not the rule's answer for the whole terrain: `column row slot`. A
 * layer may hold either of the kind's records the rule writes, picked by place, where the map before
 * held it; a cell `isNew` names must hold the very record the rule picks there.
 */
export function misruled(terrain: EditorTerrain, rules: GroundRules, isNew: IsNew): string[] {
  const { width, height, lanes, names } = terrain;
  const kinds = names.patterns.map((name) => rules.transitions.kindOf(name));
  const whole = { minCol: 0, maxCol: width - 1, minRow: 0, maxRow: height - 1 };
  const read = triangleKinds(
    width,
    whole,
    (cell) => kinds[lanes.groundA[cell] ?? 0] ?? 0,
    (cell) => kinds[lanes.groundB[cell] ?? 0] ?? 0,
  );
  const ruled = ruledLayers(width, height, read, whole, rules.transitions.drawn);
  const slots = [
    ['transitionsA1', 'a', 0],
    ['transitionsB1', 'b', 0],
    ['transitionsA2', 'a', 1],
    ['transitionsB2', 'b', 1],
  ] as const;
  const wrong: string[] = [];
  for (let cell = 0; cell < width * height; cell++) {
    const [column, row] = [cell % width, Math.floor(cell / width)];
    for (const [slot, [lane, triangle, layer]] of slots.entries()) {
      const answer = ruled[cell * LAYERS_PER_CELL + slot] ?? BARE_LAYER;
      const ref = transitionRef(lanes[lane][cell] ?? 0);
      const record = ref === undefined ? null : (names.transitions[ref.record] ?? '');
      const right =
        answer === BARE_LAYER
          ? ref === undefined
          : ref !== undefined &&
            record !== null &&
            ref.pair === pairOfCorners(triangle, ruledCorners(answer)) &&
            (isNew(column, row)
              ? record === rules.transitions.recordAt(ruledKind(answer), column, row, triangle, layer)
              : rules.transitions.kindOfRecord(record) === ruledKind(answer));
      if (!right) wrong.push(`${column} ${row} ${slot}`);
    }
  }
  return wrong;
}
