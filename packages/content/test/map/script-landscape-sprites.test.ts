import type { MapObjectSprite } from '@open-northland/render';
import type { MissionScript } from '@open-northland/sim';
import { expect, it } from 'vitest';
import type { ContentIr } from '../../src/ir/rows.js';
import { loadScriptLandscapeSprites } from '../../src/map/script-landscape-sprites.js';
import type { loadMapObjects } from '../../src/object-gfx/objects.js';

const FIRE = 7;
const FENCE = 8;
const IR = {
  landscapeGfx: [
    { index: FIRE, editName: 'fire', frames: [{}] },
    { index: FENCE, editName: 'fence', frames: [{}] },
  ],
} as unknown as ContentIr;
const LIFT = 30;

it('says where a script stands flames on the lifted ground, and not where it only clears a point', async () => {
  const line = (landscape: number, hx: number, level: number) => ({
    opcode: 'SetLandscape',
    landscape,
    point: { hx, hy: 4 },
    level,
  });
  const script = {
    missions: [{ results: [line(FIRE, 1, 1), line(FENCE, 2, 1), line(FIRE, 3, 0)] }],
  } as unknown as MissionScript;
  const sprites = (count: number, placements: readonly number[], types: readonly string[]) =>
    Array.from({ length: count }, (_, i) => ({
      x: (placements[i * 3] ?? 0) * 10,
      y: 100,
      lift: LIFT,
      burns: types[i] === 'fire',
    })) as unknown as MapObjectSprite[];
  const loadObjects: typeof loadMapObjects = async ({ types, placements }) => {
    const drawn = sprites(types.length, placements, types);
    return { sprites: drawn, byPlacement: new Map(drawn.entries()) };
  };
  const field = {} as never;
  const { flames } = await loadScriptLandscapeSprites(script, IR, field, field, loadObjects);
  expect(flames).toEqual([{ x: 10, y: 100 - LIFT }]);
});
