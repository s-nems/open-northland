import { existsSync } from 'node:fs';
import { type Browser, chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { halfCellToScreenX, halfCellToScreenY } from '../../../src/data/projection/index.js';
import {
  cellNode,
  makeElevationField,
  nodeLaneUV,
  SHORE_VALUES,
  WATER_CODE,
} from '../../../src/data/terrain/index.js';
import { liftFn } from '../../../src/gpu/terrain/geometry.js';
import { LiftLane } from '../../../src/gpu/terrain/lift-lane.js';
import { SHADED_DECOR_SOURCE, SHADED_TERRAIN_SOURCE } from '../../../src/gpu/terrain/shading.js';
import { ShadingLane } from '../../../src/gpu/terrain/shading-lane.js';
import { type TriangleUVs, TriangleUVTable, triangleUVsOf } from '../../../src/gpu/terrain/uv-table.js';

/** The decor snow taps, each read as coverage. */
const SNOW_TAPS = 5;

describe('shaded decor program, recoloured quads', () => {
  const { vertex, fragment } = SHADED_DECOR_SOURCE;

  it('colours a quad with a LUT row and leaves a quad of row -1 as its page holds it', () => {
    expect(vertex).toContain('vLutRow = aShade.z;');
    expect(fragment).toContain('if (vLutRow >= 0.0) texel = recolouredTexel(texel, int(vLutRow));');
    expect(fragment).toContain('(c * a + ROUNDING_BIAS) / BYTE_MAX_INT');
  });

  it('reads every snow tap of a recoloured page as its coverage', () => {
    expect(fragment.match(/COVERAGE_TAP\(uTexture,/g)?.length).toBe(SNOW_TAPS);
    expect(fragment).not.toMatch(/textureGrad\(uTexture, [^;]*\)\.a/);
  });

  it('draws a quad of brightness -1 as a plain mesh draws it, without brightness or snow', () => {
    expect(fragment).toContain('if (vBrightness < 0.0) {');
  });
});

/**
 * The ground vertex stage against the values its mesh carried as floats: each cell's lifted position,
 * lane UV, script tint, water fractions and page layer read back exactly, on a map of the largest side,
 * compiled and run in a real WebGL 2 context through transform feedback. It needs Playwright's
 * Chromium, so it skips without one.
 */
const SIDE = 1500;
/** Building and uploading a map's lanes this size takes seconds on a loaded machine. */
const LARGE_MAP_TIMEOUT_MS = 60_000;
/** Captured per vertex: world position, lane UV, tint, wave, water, page. */
const GROUND_VARYINGS = [
  'vWorld',
  'vBrightnessUV',
  'vVertexColor',
  'vWave',
  'vWater',
  'vPage',
  'vUV',
  'vSampleBounds',
];
const GROUND_FLOATS = 18;
const CORNERS = 3;
/** Triangle UV records: more than a table row holds, so a record past the first row is read too. */
const UV_RECORDS = 700;
const RGB = 3;
const PAGE_LAYER = 7;
/** The elevation each raised cell steps up by, wrapping through every byte value. */
const ELEVATION_STEP = 37;
const BYTE_VALUES = 256;
const TRIVIAL_FRAGMENT = `#version 300 es
  precision mediump float;
  out vec4 finalColor;
  void main(void) {
    finalColor = vec4(0.0);
  }
`;

/** A script tint no short float holds, a third past a whole number, by its RGBA texel index. */
const tintAt = (i: number): number => Math.fround(i / 3 + 1 / 7);

/** Runs in the page: each vertex's captured varyings, flat. The tints fill a map `side` square by
 *  `tintAt`, written out again here since the page has none of this module. */
function gpuGroundVertices(input: {
  vertex: string;
  fragment: string;
  varyings: string[];
  floats: number;
  cells: number[];
  side: number;
  lane: { readonly data: number[]; readonly width: number; readonly height: number };
  lifts: { readonly data: number[]; readonly width: number };
  table: { readonly data: number[]; readonly width: number };
}): number[] | string {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (gl === null) return 'no WebGL 2';
  const compile = (type: number, source: string): WebGLShader | string => {
    const shader = gl.createShader(type);
    if (shader === null) return 'no shader';
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return gl.getShaderParameter(shader, gl.COMPILE_STATUS)
      ? shader
      : (gl.getShaderInfoLog(shader) ?? 'compile');
  };
  const vertex = compile(gl.VERTEX_SHADER, input.vertex);
  const fragment = compile(gl.FRAGMENT_SHADER, input.fragment);
  if (typeof vertex === 'string') return vertex;
  if (typeof fragment === 'string') return fragment;
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.transformFeedbackVaryings(program, input.varyings, gl.INTERLEAVED_ATTRIBS);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return gl.getProgramInfoLog(program) ?? 'link';
  gl.useProgram(program);
  const texture = (unit: number, name: string): void => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.uniform1i(gl.getUniformLocation(program, name), unit);
  };
  const { lane, lifts, side, table } = input;
  texture(4, 'uUVTable');
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA32F,
    table.width,
    table.data.length / 4 / table.width,
    0,
    gl.RGBA,
    gl.FLOAT,
    new Float32Array(table.data),
  );
  texture(1, 'uLaneCoords');
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.R32F,
    lane.width,
    lane.height,
    0,
    gl.RED,
    gl.FLOAT,
    new Float32Array(lane.data),
  );
  texture(2, 'uTints');
  const tints = new Float32Array(side * side * 4);
  for (let i = 0; i < tints.length; i++) tints[i] = Math.fround(i / 3 + 1 / 7);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, side, side, 0, gl.RGBA, gl.FLOAT, tints);
  texture(3, 'uLift');
  const height = lifts.data.length / lifts.width;
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.R8,
    lifts.width,
    height,
    0,
    gl.RED,
    gl.UNSIGNED_BYTE,
    new Uint8Array(lifts.data),
  );
  const count = input.cells.length / 4;
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Int16Array(input.cells), gl.STATIC_DRAW);
  const location = gl.getAttribLocation(program, 'aCell');
  gl.enableVertexAttribArray(location);
  gl.vertexAttribIPointer(location, 4, gl.SHORT, 0, 0);
  const out = gl.createBuffer();
  gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, out);
  gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, count * input.floats * 4, gl.STREAM_READ);
  gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, gl.createTransformFeedback());
  gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, out);
  gl.enable(gl.RASTERIZER_DISCARD);
  gl.beginTransformFeedback(gl.POINTS);
  gl.drawArrays(gl.POINTS, 0, count);
  gl.endTransformFeedback();
  const read = new Float32Array(count * input.floats);
  gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, read);
  const error = gl.getError();
  return error === gl.NO_ERROR ? Array.from(read) : `GL error ${error}`;
}

describe.skipIf(!existsSync(chromium.executablePath()))('shaded ground vertex on the GPU', () => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--mute-audio'] });
  });
  afterAll(async () => {
    await browser.close();
  });

  it(
    "reads each cell's position, lane UV, tint, water and page as the mesh's floats held them",
    async () => {
      const width = SIDE;
      const height = SIDE;
      const shading = ShadingLane.of({ width, height, brightness: new Uint8Array(width * height) }, true);
      const lane = shading?.coordinates;
      if (shading === undefined || lane === undefined) throw new Error('expected a shading lane');
      // Each column and row a ground vertex names near the map's edges, past them too.
      const edge = (last: number, past: number): number[] => [-1, 0, 1, 2, last - 2, last - 1, last, past];
      const columns = edge(width - 1, width).filter((col) => col <= width);
      const rows = edge(height - 1, height).filter((row) => row >= 0);
      // Ground raised to every height on those cells, the far corner's included; the border ring stays.
      const elevation = new Uint8Array(width * height);
      let units = 0;
      for (const row of rows)
        for (const col of columns) {
          if (col < 0 || col >= width || row >= height) continue;
          units = (units + ELEVATION_STEP) % BYTE_VALUES;
          elevation[row * width + col] = units;
        }
      const field = makeElevationField(elevation, width, height);
      const lifts = new LiftLane(elevation, field, width, height);
      // UVs no short float holds, each triangle's own, every record on one page layer.
      const uvsOf = (n: number): TriangleUVs =>
        triangleUVsOf(Array.from({ length: 2 * CORNERS }, (_, i) => (n * 2 * CORNERS + i) / 9973));
      const uvTable = new TriangleUVTable(() => {});
      const records = Array.from({ length: UV_RECORDS }, (_, n) => uvTable.record(uvsOf(n), PAGE_LAYER));
      const recordOf = (v: number): number => records[Math.floor(v / CORNERS) % UV_RECORDS] ?? -1;
      const vertices: { cell: [number, number]; code: number }[] = [];
      for (const row of rows) for (const col of columns) vertices.push({ cell: [col, row], code: 0 });
      // Every water code a field can give.
      const { halves, surfaceShift, deepShift, shoreShift } = WATER_CODE;
      for (let wave = 0; wave <= halves; wave++)
        for (let surface = 0; surface <= halves; surface++)
          for (let deep = 0; deep <= halves; deep++)
            for (let shore = 0; shore < SHORE_VALUES.length; shore++) {
              const code = wave | (surface << surfaceShift) | (deep << deepShift) | (shore << shoreShift);
              vertices.push({ cell: [1, 1], code });
            }
      const page = await browser.newPage();
      const read = await page.evaluate(gpuGroundVertices, {
        vertex: SHADED_TERRAIN_SOURCE.vertex,
        fragment: TRIVIAL_FRAGMENT,
        varyings: GROUND_VARYINGS,
        floats: GROUND_FLOATS,
        cells: vertices.flatMap(({ cell, code }, v) => [...cell, recordOf(v), code]),
        side: SIDE,
        lane: { data: Array.from(lane.resource as Float32Array), width: lane.width, height: lane.height },
        lifts: { data: Array.from(lifts.texture.resource as Uint8Array), width: lifts.texture.width },
        table: { data: Array.from(uvTable.texture.resource as Float32Array), width: uvTable.texture.width },
      });
      if (typeof read === 'string') throw new Error(read);
      const lift = liftFn({ width, height }, field);
      const expected = vertices.flatMap(({ cell: [col, row], code }, v) => {
        const [hx, hy] = cellNode(col, row);
        const position = [halfCellToScreenX(hx, hy), halfCellToScreenY(hy) - lift(hx, hy)];
        const laneUV = nodeLaneUV(hx, hy, width, height, shading.texWidth);
        const onMap = col >= 0 && col < width && row < height;
        const at = (row * width + col) * 4;
        const tint = onMap ? [tintAt(at), tintAt(at + 1), tintAt(at + 2)] : new Array(RGB).fill(1);
        const halvesAt = (shift: number): number => ((code >> shift) & WATER_CODE.halfMask) / halves;
        const water = [halvesAt(surfaceShift), halvesAt(deepShift), SHORE_VALUES[code >> shoreShift] ?? -1];
        const uvs = uvsOf(Math.floor(v / CORNERS) % UV_RECORDS).floats;
        const corner = v % CORNERS;
        const uv = [uvs[2 * corner] ?? -1, uvs[2 * corner + 1] ?? -1];
        const box = Array.from(uvs.subarray(2 * CORNERS));
        return [...position, ...laneUV, ...tint, halvesAt(0), ...water, PAGE_LAYER, ...uv, ...box].map(
          Math.fround,
        );
      });
      // Lifted cells were drawn, and the far corner's positions are past where a float holds whole px.
      expect(expected.some((value, i) => i % GROUND_FLOATS === 1 && !Number.isInteger(value))).toBe(true);
      expect(read).toEqual(expected);
      shading.destroy();
      lifts.destroy();
      uvTable.destroy();
    },
    LARGE_MAP_TIMEOUT_MS,
  );
});
