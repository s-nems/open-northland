import { positionOfNode, type WorldSnapshot } from '@open-northland/sim';
import { Container, type Sprite, type TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import {
  type FootfallGround,
  WET_STEP_FRAME_W,
  WET_STEP_LIFE_TICKS,
} from '../../../src/data/effects/index.js';
import { halfCellToScreen } from '../../../src/data/projection/index.js';
import { FootfallLayer } from '../../../src/gpu/overlays/footfall-layer.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';
import type { SpriteSheet } from '../../../src/index.js';
import { snapshotOf } from '../../support/fixtures.js';

const source = {} as TextureSource;
/** One print bob per valency quarter, so the frame names the heading. */
const PRINT_BOBS = [[220], [221], [222], [223]];
const DUST_BOBS = [187, 188, 189];
const frames = [220, 221, 222, 223, ...DUST_BOBS];
const sheet: SpriteSheet = {
  source,
  atlas: { width: 0, height: 0, frames: new Map() },
  bindings: {
    settler: 0,
    resource: 0,
    building: 0,
    footfall: {
      snowSteps: { layer: 'smoke', valencies: PRINT_BOBS, loop: true, directional: false },
      beachSteps: { layer: 'smoke', valencies: PRINT_BOBS, loop: true, directional: false },
      dust: { layer: 'smoke', valencies: [DUST_BOBS], loop: false, directional: false },
    },
  },
  families: {
    smoke: {
      source,
      atlas: {
        width: 64,
        height: 8,
        frames: new Map(
          frames.map((bob, i) => [bob, { x: i * 4, y: 0, width: 4, height: 4, offsetX: 0, offsetY: 0 }]),
        ),
      },
    },
  },
};

/** Cells 0..9 of row 0 and 1 snow, cells 10.. sand. */
const WIDTH = 20;
const ground: FootfallGround = {
  width: WIDTH,
  height: 4,
  cells: Uint8Array.from({ length: WIDTH * 4 }, (_, i) => (i % WIDTH < 10 ? 1 : 3)),
};
const FLAT = { maxLift: 0, liftAt: () => 0, liftAtNode: () => 0 };
const VIEW_ALL = { minX: -1e6, maxX: 1e6, minY: -1e6, maxY: 1e6 };
const WALKER = 4;
/** A road node in the snow. */
const ROAD_HX = 8;
const ROAD_HY = 2;

/** A pair of boots worn to `degreeOfUse`. */
const bootsAt = (degreeOfUse: number) => ({
  Equipment: { boots: { goodType: 1, degreeOfUse }, tool: null, weapon: null, armor: null, misc: [] },
});

function walkerAt(hx: number, hy: number, person = true, extra: Record<string, unknown> = {}) {
  return {
    id: WALKER,
    components: { Position: positionOfNode(hx, hy), ...(person ? { Person: {} } : {}), ...extra },
  };
}

function setup(marksGround = true, footfallGround: FootfallGround | null = ground, wetness = 0) {
  const sprites = new Container();
  const layer = new FootfallLayer(sprites, new TextureCache(), sheet);
  layer.setGround(footfallGround);
  const draw = (snapshot: WorldSnapshot, drawn = true, renderTime = snapshot.tick) =>
    layer.draw({
      snapshot,
      walkers: drawn ? [{ ref: WALKER, marksGround }] : [],
      roadAt: (hx: number, hy: number) => hx === ROAD_HX && hy === ROAD_HY,
      wetAt: () => wetness,
      elevation: FLAT,
      viewport: VIEW_ALL,
      renderTime,
    });
  const step = (hx: number, hy: number, tick: number, person = true) =>
    draw(snapshotOf([walkerAt(hx, hy, person)], tick));
  return { sprites, layer, step, draw };
}

const bobOf = (node: Sprite | undefined) => frames[(node?.texture.frame.x ?? -4) / 4];

describe('FootfallLayer', () => {
  it('prints a step on snow under the foot, in the ground slot, turned to the step and fading out', () => {
    const { layer, sprites, step } = setup();
    step(4, 2, 10);
    expect(layer.container.children).toHaveLength(0);
    step(5, 2, 14);
    const print = layer.container.children[0] as Sprite;
    expect(layer.container.children).toHaveLength(1);
    expect(sprites.children).toHaveLength(0);
    // East is a quarter turn: valency 1 of 4.
    expect(bobOf(print)).toBe(221);
    expect(print.alpha).toBe(0.75);
    expect(print.x).toBe(halfCellToScreen(5, 2).x);
    step(5, 2, 14 + 119);
    expect(layer.container.children[0]).toBe(print);
    step(5, 2, 14 + 120);
    expect(layer.container.children).toHaveLength(0);
  });

  it('leaves nothing for a jump, a road, a stand, a body no person or one placed anew at a standing clock', () => {
    const { layer, step } = setup();
    step(ROAD_HX - 1, ROAD_HY, 8);
    step(ROAD_HX, ROAD_HY, 9);
    step(2, 2, 10);
    step(12, 2, 11);
    step(12, 2, 12);
    step(13, 2, 13, false);
    step(2, 2, 14);
    step(3, 2, 14);
    expect(layer.container.children).toHaveLength(0);
  });

  it('passes over the middle row of a column step, printing only the node it reaches', () => {
    const { layer, draw, step } = setup();
    step(4, 2, 10);
    const start = positionOfNode(4, 2);
    const end = positionOfNode(4, 4);
    // Just past half way, nudged off the line, the nearest node is the skipped row's.
    const middle = { x: Math.round((start.x + end.x) / 2) - 2000, y: Math.round((start.y + end.y) / 2) + 1 };
    draw(snapshotOf([{ id: WALKER, components: { Position: middle, Person: {} } }], 11));
    step(4, 4, 12);
    const print = layer.container.children[0] as Sprite;
    expect(layer.container.children).toHaveLength(1);
    expect(print.x).toBe(halfCellToScreen(4, 4).x);
    // Straight south: valency 2 of 4.
    expect(bobOf(print)).toBe(222);
  });

  it('splashes a step on rain-wet ground in the ground slot in place of the dust, on a road too, fainter on damp ground', () => {
    const { layer, sprites, draw } = setup(true, ground, 1);
    const shod = (hx: number, tick: number) =>
      draw(snapshotOf([walkerAt(hx, ROAD_HY, true, bootsAt(0))], tick));
    // Sand: the ground's dust and the boots' dust both give way to one splash.
    shod(24, 10);
    shod(25, 11);
    expect(sprites.children).toHaveLength(0);
    expect(layer.container.children).toHaveLength(1);
    const splash = layer.container.children[0] as Sprite;
    expect(splash.x).toBe(halfCellToScreen(25, ROAD_HY).x);
    expect(splash.texture.frame.width).toBe(WET_STEP_FRAME_W);
    const first = splash.texture;
    shod(25, 14);
    expect(splash.texture).not.toBe(first);
    shod(25, 11 + WET_STEP_LIFE_TICKS);
    expect(layer.container.children).toHaveLength(0);

    // A body that marks no ground still splashes, on a road too; the next node's splash mirrors.
    const damp = setup(false, null, 0.2);
    damp.step(ROAD_HX - 1, ROAD_HY, 10);
    damp.step(ROAD_HX, ROAD_HY, 11);
    damp.step(ROAD_HX + 1, ROAD_HY, 12);
    const [onRoad, next] = damp.layer.container.children as Sprite[];
    expect(onRoad?.alpha).toBeLessThan(splash.alpha);
    expect(next?.scale.x).toBe(-(onRoad?.scale.x ?? 0));
  });
});
