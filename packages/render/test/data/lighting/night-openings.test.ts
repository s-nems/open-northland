import type { NightOpening } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { bodyLights, WALL_REACH } from '../../../src/data/lighting/night-openings.js';

const NEAR = WALL_REACH;
const FAR = WALL_REACH * 2 + 1;
const SIDE = 10;
const square = (x: number, kind: NightOpening['kind'] = 'window'): NightOpening => ({
  kind,
  ...(kind === 'window' ? { panes: 'dark' as const } : {}),
  ...(kind === 'glow' ? { colour: '#40a0ff' } : {}),
  outline: [x, 0, x + SIDE, 0, x + SIDE, SIDE, x, SIDE],
});

describe('bodyLights', () => {
  it('paints the openings that light one piece of wall together, and a far one by itself', () => {
    const { groups } = bodyLights([square(0), square(SIDE * 3 + FAR * 2), square(SIDE + NEAR)]);
    expect(groups.map(({ bounds }) => [bounds.left, bounds.width])).toEqual([
      [SIDE * 3 + FAR * 2, SIDE],
      [0, SIDE * 2 + NEAR],
    ]);
  });

  it('joins two groups that an opening between them brings together', () => {
    const { groups } = bodyLights([square(0), square(SIDE * 2 + NEAR * 3), square(SIDE + NEAR)]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.openings).toHaveLength(3);
  });

  it('casts a doorway on the ground before it and a fire round itself', () => {
    const { sources, livedIn } = bodyLights([square(0), square(20, 'door'), square(40, 'fire')]);
    expect(sources.map(({ kind, x, y }) => [kind, x, y])).toEqual([
      ['doorway', 25, SIDE],
      ['flame', 45, SIDE / 2],
    ]);
    expect(livedIn).toBe(true);
    expect(bodyLights([square(0, 'fire')]).livedIn).toBe(false);
  });

  it('lets a fire come on with the picture it shines from', () => {
    const { groups, sources } = bodyLights([square(0), square(SIDE + FAR, 'fire')]);
    expect(groups.map(({ openings }) => openings[0]?.kind)).toEqual(['window', 'fire']);
    expect(sources).toMatchObject([{ kind: 'flame', room: 1 }]);
  });

  it('casts the embers of one hearth as one fire, and two hearths as two', () => {
    const fires = (...at: number[]) => bodyLights(at.map((x) => square(x, 'fire'))).sources;
    expect(fires(0, SIDE + 3)).toMatchObject([{ kind: 'flame', x: SIDE + 1.5 }]);
    expect(fires(0, SIDE * 4)).toHaveLength(2);
  });

  it('lights a glow in its own colour and paints nothing over it', () => {
    const { groups, sources } = bodyLights([square(0, 'glow')]);
    expect(groups).toHaveLength(0);
    expect(sources).toMatchObject([{ kind: 'glow', colour: 0x40a0ff }]);
    expect(bodyLights([square(0, 'glow'), square(SIDE, 'glow')]).sources).toHaveLength(2);
  });
});
