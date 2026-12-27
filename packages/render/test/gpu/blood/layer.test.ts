import { type Entity, positionOfNode, type SimEvent } from '@open-northland/sim';
import { Container, Mesh, Rectangle, Texture, TextureSource } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import {
  BLOOD_AIR_TICKS,
  BLOOD_LIFETIME_TICKS,
  bloodDrops,
  MAX_BLOOD_MARKS,
  MAX_BLOOD_PER_NODE,
  makeBloodMarks,
} from '../../../src/data/effects/blood.js';
import { BloodHistory } from '../../../src/data/effects/blood-history.js';
import { NO_WATER } from '../../../src/data/terrain/index.js';
import { type BloodFrame, BloodLayer } from '../../../src/gpu/blood/layer.js';
import { BloodSurfaceSprite, bloodSurface } from '../../../src/gpu/blood/surface-sprite.js';
import * as alphaMasks from '../../../src/gpu/sprite-pool/picking/alpha-mask.js';
import { cameraViewport, makeElevationField } from '../../../src/index.js';
import { pixelMask } from '../../support/alpha-mask.js';
import { snapshotOf } from '../../support/fixtures.js';
import { useHeadlessShaderContext } from '../../support/shader-context.js';

const hit = (target = 2, weaponMainType = 3, hx = 4, hy = 6): SimEvent => ({
  kind: 'combatHit',
  damage: 250,
  targetMaxHealth: 1000,
  attacker: 1 as Entity,
  target: target as Entity,
  weaponMainType,
  at: { hx, hy },
});
const shot: SimEvent = {
  kind: 'projectileHit',
  damage: 250,
  targetMaxHealth: 1000,
  shooter: 1 as Entity,
  projectile: 7 as Entity,
  target: 2 as Entity,
  munitionType: 1,
  at: { hx: 4, hy: 6 },
};
const death: SimEvent = {
  kind: 'settlerDied',
  entity: 2 as Entity,
  cause: 'damage',
  player: 0,
  at: { hx: 4, hy: 6 },
};
const flat = makeElevationField(undefined, 0, 0);
const vp = cameraViewport({ offsetX: 400, offsetY: 300, scale: 1 }, 800, 600, 512);
const draw = (layer: BloodLayer, renderTime: number, over: Partial<BloodFrame> = {}): void => {
  layer.draw({ elevation: flat, viewport: vp, water: NO_WATER, renderTime, ...over });
};
describe('blood event history', () => {
  it('distinguishes cuts, punctures and blunt hits and marks only the final impact as fatal', () => {
    expect(
      makeBloodMarks([hit(), hit(3, 2, 5), hit(4, 1, 6), shot, death], 10).map((m) => [m.profile, m.fatal]),
    ).toEqual([
      ['cut', false],
      ['pierce', false],
      ['blunt', false],
      ['pierce', true],
    ]);
    expect(makeBloodMarks([death, { ...death, cause: 'starvation' }], 10)).toEqual([]);
    expect(
      makeBloodMarks([{ ...shot, structure: true }, { ...hit(), structure: true } as SimEvent], 10),
    ).toEqual([]);
  });

  it('suppresses protected hits and scales blood to damage after armor, including a small lethal wound', () => {
    expect(makeBloodMarks([{ ...shot, damage: 0 }], 0)).toEqual([]);
    const [graze, wound] = makeBloodMarks(
      [
        { ...shot, damage: 1 },
        { ...shot, damage: 250 },
      ],
      0,
    );
    if (graze === undefined || wound === undefined) throw new Error('Missing wounds');
    expect(graze.amount).toBeCloseTo(0.004);
    expect(wound.amount).toBe(1);
    const small = bloodDrops(graze);
    const large = bloodDrops(wound);
    expect(small.length).toBeLessThan(large.length);
    expect(Math.max(...small.map((drop) => drop.size))).toBeLessThan(
      Math.min(...large.map((drop) => drop.size)),
    );
    const [critical] = makeBloodMarks([{ ...shot, damage: 1, critical: true }], 0);
    if (critical === undefined) throw new Error('Missing critical wound');
    expect(bloodDrops(critical).length).toBeGreaterThan(large.length * 2);
    const [fatal] = makeBloodMarks([{ ...shot, damage: 1 }, death], 0);
    expect(fatal).toMatchObject({ fatal: true, amount: graze.amount });
  });

  it('bounds crowded nodes and the battlefield incrementally, preserving the newest marks', () => {
    const removed = vi.fn();
    const history = new BloodHistory(removed);
    history.ingest(
      Array.from({ length: 1000 }, (_, i) => hit(i)),
      10,
    );
    expect(history.size).toBe(MAX_BLOOD_PER_NODE);
    history.clear();
    history.ingest(
      Array.from({ length: MAX_BLOOD_MARKS + 100 }, (_, i) => hit(i, 3, i)),
      20,
    );
    expect(history.size).toBe(MAX_BLOOD_MARKS);
    expect(history.values()[0]?.hx).toBe(100);
    history.ingest([hit(9000, 3, 9000)], 21);
    expect(history.values().at(-1)?.hx).toBe(9000);
    const revision = history.revision;
    history.ingest([], 22);
    expect(history.revision).toBe(revision);
    history.expire(20 + BLOOD_LIFETIME_TICKS);
    expect(history.size).toBe(1);
    history.expire(21 + BLOOD_LIFETIME_TICKS);
    expect(history.size).toBe(0);
    expect(removed).toHaveBeenCalledTimes(1000 + MAX_BLOOD_MARKS + 101);
  });
});

describe('blood layer', () => {
  it('hides an airborne burst when its cell becomes fogged without replaying it on return', () => {
    const sprites = new Container();
    const layer = new BloodLayer(sprites);
    layer.ingest([hit()], 0);
    draw(layer, 3, { fogVisible: () => true });
    expect(sprites.children[0]?.visible).toBe(true);
    draw(layer, 4, { fogVisible: () => false });
    expect(sprites.children[0]?.visible).toBe(false);
    draw(layer, 5, { fogVisible: () => true });
    expect(sprites.children[0]?.visible).toBe(true);
    draw(layer, 30, { fogVisible: () => true });
    expect(sprites.children).toHaveLength(0);
    layer.destroy();
  });

  it('clears immediately when disabled, ignores disabled hits, and never resurrects them', () => {
    const sprites = new Container();
    const layer = new BloodLayer(sprites);
    layer.ingest([hit()], 0);
    draw(layer, 3);
    const air = sprites.children[0];
    expect(air?.children[0]?.alpha).toBeGreaterThan(0); // the impact reads before the drops land
    expect(layer.groundContainer.children[0]?.visible).toBe(true);
    layer.setEnabled(false);
    expect(air?.destroyed).toBe(true);
    expect(layer.groundContainer.children.every((node) => !node.visible)).toBe(true);
    layer.ingest([hit()], 10);
    layer.setEnabled(true);
    draw(layer, 20);
    expect(sprites.children).toHaveLength(0);
    layer.ingest([hit()], 21);
    draw(layer, 22);
    expect(sprites.children).toHaveLength(1);
    layer.destroy();
    expect(sprites.children).toHaveLength(0);
  });

  it('retires off-screen sprites, restores only ground on return, and suppresses stains on water', () => {
    const sprites = new Container();
    const layer = new BloodLayer(sprites);
    layer.ingest([hit()], 0, snapshotOf([{ id: 1, components: { Position: positionOfNode(4, 8) } }]));
    // The feet are below the screen, but the upward jet from a tall fighter still crosses its edge.
    draw(layer, 3, {
      screenViewport: { minX: 0, maxX: 300, minY: 0, maxY: 60 },
      drawn: { anchorOf: () => undefined, boundsOf: () => ({ minX: 0, maxX: 40, minY: 0, maxY: 80 }) },
    });
    expect(sprites.children).toHaveLength(1);
    const air = sprites.children[0];
    draw(layer, 3, { screenViewport: { minX: 10000, maxX: 11000, minY: 10000, maxY: 11000 } });
    expect(air?.destroyed).toBe(true);
    draw(layer, 50, { water: { ...NO_WATER, surface: () => 1 } });
    expect(layer.groundContainer.children[0]?.visible).toBe(false);
    expect(sprites.children).toHaveLength(0);
    draw(layer, 51);
    expect(layer.groundContainer.children[0]?.visible).toBe(true);
    layer.destroy();
  });
});

useHeadlessShaderContext();

it('deposits scenery blood at contact, retires caught drops, and clears through the blood switch', () => {
  const mask = vi
    .spyOn(alphaMasks, 'alphaMaskOf')
    .mockReturnValue(pixelMask(new Uint8Array(32 * 32 * 4).fill(255), 32, 32));
  const root = new Container();
  const texture = new Texture({
    source: new TextureSource({ width: 32, height: 32 }),
    frame: new Rectangle(0, 0, 32, 32),
  });
  const wall = root.addChild(new BloodSurfaceSprite(texture));
  wall.position.set(140, 80);
  const surface = bloodSurface(wall, 114);
  const layer = new BloodLayer(root);
  try {
    layer.ingest([hit()], 0, snapshotOf([{ id: 1, components: { Position: positionOfNode(3, 6) } }]));
    draw(layer, 0);
    expect([...surface.packed]).toEqual(new Array(4).fill(0));
    const mesh = layer.groundContainer.children[0];
    if (!(mesh instanceof Mesh)) throw new Error('missing ground blood');
    const marks = layer.marks[0];
    if (marks === undefined) throw new Error('missing burst');
    expect(mesh.geometry.indexCount).toBeLessThan((bloodDrops(marks).length + 1) * 6);
    draw(layer, BLOOD_AIR_TICKS);
    expect(Math.abs(surface.packed[3] ?? 0)).toBeGreaterThan(0);
    expect(root.children).toEqual([wall]);
    layer.setEnabled(false);
    expect([...surface.packed]).toEqual(new Array(4).fill(0));
  } finally {
    mask.mockRestore();
    layer.destroy();
    root.destroy({ children: true });
  }
});

it('delivers contacts once when the camera leaves during flight or returns before the burst ends', () => {
  const mask = vi
    .spyOn(alphaMasks, 'alphaMaskOf')
    .mockReturnValue(pixelMask(new Uint8Array(32 * 32 * 4).fill(255), 32, 32));
  const far = { minX: 10000, minY: 10000, maxX: 11000, maxY: 11000 };
  function run(frames: readonly (readonly [number, boolean])[]): number[] {
    const root = new Container();
    const wall = root.addChild(
      new BloodSurfaceSprite(new Texture({ source: new TextureSource({ width: 32, height: 32 }) })),
    );
    wall.position.set(140, 80);
    const surface = bloodSurface(wall, 114);
    const layer = new BloodLayer(root);
    layer.ingest([hit()], 0, snapshotOf([{ id: 1, components: { Position: positionOfNode(3, 6) } }]));
    for (const [tick, visible] of frames) draw(layer, tick, { viewport: visible ? vp : far });
    const result = [...surface.packed];
    layer.destroy();
    root.destroy({ children: true });
    return result;
  }
  try {
    const continuous = run([
      [0, true],
      [4, true],
      [12, true],
    ]);
    expect(Math.abs(continuous[3] ?? 0)).toBeGreaterThan(0);
    expect(
      run([
        [0, true],
        [1, false],
        [12, true],
      ]),
    ).toEqual(continuous);
    expect(
      run([
        [0, true],
        [4, true],
        [5, false],
        [6, true],
        [12, true],
      ]),
    ).toEqual(continuous);
  } finally {
    mask.mockRestore();
  }
});
