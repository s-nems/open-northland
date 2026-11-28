import { existsSync } from 'node:fs';
import { Container, RenderContainer } from 'pixi.js';
import { type Browser, chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  closeDepth,
  openGroundDepth,
  openRoadDepth,
  ROW_DEPTH_GLSL,
  ROW_DEPTH_TEST,
  RowDepthPasses,
} from '../../../src/gpu/terrain/row-depth.js';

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
  it('mount a draw over the ground after the ground pass closes', () => {
    const ground = new Container();
    const passes = new RowDepthPasses(ground, new Container());
    const [open, mounted, close, over, ...rest] = passes.ground.children;
    expect(rest).toEqual([]);
    expect([open, close].every((node) => node instanceof RenderContainer)).toBe(true);
    expect([mounted, over]).toEqual([ground, passes.overGround]);
  });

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

/** Lane rows of the test map, and the cell rows of the surfaces drawn. */
const LANE_ROWS = 8;
const FAR_ROW = 2;
const NEAR_ROW = 5;
const NEAREST_ROW = 7;
const SIDE = 8;

const VERTEX = `#version 300 es
  in vec2 aPosition;
  in float aLaneV;
  uniform sampler2D uLane;
  ${ROW_DEPTH_GLSL}
  void main(void) {
    gl_Position = vec4(aPosition, rowDepth(aLaneV, textureSize(uLane, 0).y), 1.0);
  }
`;
const FRAGMENT = `#version 300 es
  precision mediump float;
  uniform vec4 uColour;
  out vec4 finalColor;
  void main(void) {
    finalColor = uColour;
  }
`;

interface Draw {
  /** Clip-space x range of a quad over the full height. */
  readonly from: number;
  readonly to: number;
  readonly row: number;
  readonly colour: readonly [number, number, number];
  /** `over` draws after the ground pass closes, as the shore waves' lift does. */
  readonly pass: 'ground' | 'over' | 'road';
}

/** Runs in the page: draws each quad in its pass's depth state and reads the pixel row's colours. */
function drawSurfaces(input: {
  vertex: string;
  fragment: string;
  laneRows: number;
  side: number;
  draws: Draw[];
  test: { func: string; roadOffsetFactor: number; roadOffsetUnits: number };
}): number[][] | string {
  const canvas = document.createElement('canvas');
  canvas.width = input.side;
  canvas.height = input.side;
  const gl = canvas.getContext('webgl2', { depth: true, antialias: false });
  if (gl === null) return 'no WebGL 2';
  const compile = (type: number, source: string): WebGLShader | string => {
    const shader = gl.createShader(type);
    if (shader === null) return 'no shader';
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : (gl.getShaderInfoLog(shader) ?? '');
  };
  const vertex = compile(gl.VERTEX_SHADER, input.vertex);
  const fragment = compile(gl.FRAGMENT_SHADER, input.fragment);
  if (typeof vertex === 'string') return vertex;
  if (typeof fragment === 'string') return fragment;
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return gl.getProgramInfoLog(program) ?? 'link';
  gl.useProgram(program);
  const lane = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, lane);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, input.laneRows, 0, gl.RED, gl.UNSIGNED_BYTE, null);
  const position = gl.getAttribLocation(program, 'aPosition');
  const laneV = gl.getAttribLocation(program, 'aLaneV');
  const colour = gl.getUniformLocation(program, 'uColour');
  const positions = gl.createBuffer();
  const vs = gl.createBuffer();
  gl.viewport(0, 0, input.side, input.side);
  gl.clearColor(0, 0, 0, 1);
  gl.clearDepth(1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl[input.test.func as 'LEQUAL']);
  for (const draw of input.draws) {
    const road = draw.pass === 'road';
    if (draw.pass === 'over') gl.disable(gl.DEPTH_TEST);
    else gl.enable(gl.DEPTH_TEST);
    gl.depthMask(draw.pass === 'ground');
    if (road) {
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(input.test.roadOffsetFactor, input.test.roadOffsetUnits);
    } else gl.disable(gl.POLYGON_OFFSET_FILL);
    const { from, to } = draw;
    gl.bindBuffer(gl.ARRAY_BUFFER, positions);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([from, -1, to, -1, to, 1, from, -1, to, 1, from, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    const v = (draw.row + 0.5) / input.laneRows;
    gl.bindBuffer(gl.ARRAY_BUFFER, vs);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(new Array(6).fill(v)), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(laneV);
    gl.vertexAttribPointer(laneV, 1, gl.FLOAT, false, 0, 0);
    gl.uniform4f(colour, draw.colour[0], draw.colour[1], draw.colour[2], 1);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
  const pixels = new Uint8Array(input.side * 4);
  gl.readPixels(0, input.side / 2, input.side, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  const error = gl.getError();
  if (error !== gl.NO_ERROR) return `GL error ${error}`;
  return Array.from({ length: input.side }, (_, x) => Array.from(pixels.slice(4 * x, 4 * x + 3)));
}

describe.skipIf(!existsSync(chromium.executablePath()))('row depth on the GPU', () => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--mute-audio'] });
  });
  afterAll(async () => {
    await browser.close();
  });

  it('keeps ground on a later row in front of an earlier one drawn after it, and the road behind it', async () => {
    const page = await browser.newPage();
    const red = [255, 0, 0] as const;
    const green = [0, 255, 0] as const;
    const yellow = [255, 255, 0] as const;
    const blue = [0, 0, 255] as const;
    const white = [255, 255, 255] as const;
    // Pixel columns: the near ground covers 0-3, the far ground and its overlay 2-7, a lift drawn over
    // the ground 4-5, the road 2-5.
    const draws: Draw[] = [
      { from: -1, to: 0, row: NEAR_ROW, colour: red, pass: 'ground' },
      { from: -0.5, to: 1, row: FAR_ROW, colour: green, pass: 'ground' },
      { from: -0.5, to: 1, row: FAR_ROW, colour: yellow, pass: 'ground' },
      { from: 0, to: 0.5, row: NEAREST_ROW, colour: white, pass: 'over' },
      { from: -0.5, to: 0.5, row: FAR_ROW, colour: blue, pass: 'road' },
    ];
    const row = await page.evaluate(drawSurfaces, {
      vertex: VERTEX,
      fragment: FRAGMENT,
      laneRows: LANE_ROWS,
      side: SIDE,
      draws,
      test: { ...ROW_DEPTH_TEST },
    });
    if (typeof row === 'string') throw new Error(row);
    // The near ground hides the far ground, its overlay and its road; the overlay on the far ground's
    // own depth shows, and the road shows over it and over the lift, which left the depth alone.
    expect(row).toEqual([red, red, red, red, blue, blue, yellow, yellow]);
  });
});
