import { describe, expect, it } from 'vitest';
import { closeDepth, openGroundDepth, openRoadDepth } from '../../../src/gpu/terrain/row-depth.js';

/** GL enums as WebGL 2 numbers them. */
const GL = {
  DEPTH_TEST: 0x0b71,
  POLYGON_OFFSET_FILL: 0x8037,
  DEPTH_BUFFER_BIT: 0x0100,
  LESS: 0x0201,
  LEQUAL: 0x0203,
  GREATER: 0x0204,
} as const;

/** The depth state of a context, as the gates' calls leave it. */
function depthState(func: number) {
  const state = { enabled: new Set<number>(), func, mask: false, cleared: 0, offset: [0, 0] };
  const gl = {
    ...GL,
    enable: (cap: number) => state.enabled.add(cap),
    disable: (cap: number) => state.enabled.delete(cap),
    depthFunc: (to: number) => {
      state.func = to;
    },
    depthMask: (to: boolean) => {
      state.mask = to;
    },
    clearDepth: () => undefined,
    clear: () => {
      state.cleared++;
    },
    polygonOffset: (factor: number, units: number) => {
      state.offset = [factor, units];
    },
  };
  return { state, gl: gl as unknown as Parameters<typeof openGroundDepth>[0] };
}

describe('row depth gates', () => {
  it("set their own depth function over whatever another pass left, and close to Pixi's 2D state", () => {
    const { state, gl } = depthState(GL.GREATER);
    openGroundDepth(gl);
    expect([state.enabled.has(GL.DEPTH_TEST), state.func, state.mask, state.cleared]).toEqual([
      true,
      GL.LEQUAL,
      true,
      1,
    ]);
    closeDepth(gl);
    state.func = GL.GREATER;
    openRoadDepth(gl);
    expect([state.func, state.mask, state.enabled.has(GL.POLYGON_OFFSET_FILL), state.cleared]).toEqual([
      GL.LEQUAL,
      false,
      true,
      1,
    ]);
    closeDepth(gl);
    expect([...state.enabled]).toEqual([]);
    expect(state.mask).toBe(false);
  });
});
