import { existsSync } from 'node:fs';
import { type Browser, chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cellNode, nodeLaneUV, SHORE_VALUES, WATER_CODE } from '../../../src/data/terrain/index.js';
import { SHADED_DECOR_SOURCE, SHADED_TERRAIN_SOURCE } from '../../../src/gpu/terrain/shading.js';
import { ShadingLane } from '../../../src/gpu/terrain/shading-lane.js';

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
 * The ground vertex stage against the values its mesh carried as floats: each cell's lane UV, script
 * tint, water fractions and page layer read back exactly, compiled and run in a real WebGL 2 context
 * through transform feedback. It needs Playwright's Chromium, so it skips without one.
 */
const GRID = { width: 5, height: 3 } as const;
/** Captured per vertex: lane UV, tint, wave, water, page. */
const GROUND_VARYINGS = ['vBrightnessUV', 'vVertexColor', 'vWave', 'vWater', 'vPage'];
const GROUND_FLOATS = 10;
const RGBA = 4;
const PAGE_LAYER = 7;
const TRIVIAL_FRAGMENT = `#version 300 es
  precision mediump float;
  out vec4 finalColor;
  void main(void) {
    finalColor = vec4(0.0);
  }
`;

interface GroundTextures {
  readonly lane: { readonly data: number[]; readonly width: number; readonly height: number };
  readonly tints: { readonly data: number[]; readonly width: number; readonly height: number };
}

/** Runs in the page: each vertex's captured varyings, flat. */
function gpuGroundVertices(input: {
  vertex: string;
  fragment: string;
  varyings: string[];
  floats: number;
  cells: number[];
  textures: GroundTextures;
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
  const floatTexture = (
    unit: number,
    name: string,
    texture: { data: number[]; width: number; height: number },
    internal: number,
    format: number,
  ): void => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const pixels = new Float32Array(texture.data);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, texture.width, texture.height, 0, format, gl.FLOAT, pixels);
    gl.uniform1i(gl.getUniformLocation(program, name), unit);
  };
  floatTexture(1, 'uLaneCoords', input.textures.lane, gl.R32F, gl.RED);
  floatTexture(2, 'uTints', input.textures.tints, gl.RGBA32F, gl.RGBA);
  const count = input.cells.length / 4;
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Int16Array(input.cells), gl.STATIC_DRAW);
  const location = gl.getAttribLocation(program, 'aCell');
  gl.enableVertexAttribArray(location);
  gl.vertexAttribIPointer(location, 4, gl.SHORT, 0, 0);
  // The attributes the stage reads that these values do not depend on hold their defaults.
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

  it("reads each cell's lane UV, tint, water and page as the mesh's floats held them", async () => {
    const { width, height } = GRID;
    const shading = ShadingLane.of({ width, height, brightness: new Array(width * height).fill(127) }, true);
    const lane = shading?.coordinates;
    if (shading === undefined || lane === undefined) throw new Error('expected a shading lane');
    // Tints that no short float holds: each a third past a whole number.
    const tints = Array.from({ length: width * height * RGBA }, (_, i) => Math.fround(i / 3 + 1 / 7));
    const vertices: { cell: [number, number]; code: number }[] = [];
    // Every cell a ground vertex can name, past the map's west, east and south edges too.
    for (let row = 0; row <= height; row++)
      for (let col = -1; col <= width; col++) vertices.push({ cell: [col, row], code: 0 });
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
      cells: vertices.flatMap(({ cell, code }) => [...cell, PAGE_LAYER, code]),
      textures: {
        lane: { data: Array.from(lane.resource as Float32Array), width: lane.width, height: lane.height },
        tints: { data: tints, width, height },
      },
    });
    if (typeof read === 'string') throw new Error(read);
    const expected = vertices.flatMap(({ cell: [col, row], code }) => {
      const [hx, hy] = cellNode(col, row);
      const laneUV = nodeLaneUV(hx, hy, width, height, shading.texWidth);
      const onMap = col >= 0 && col < width && row < height;
      const at = (row * width + col) * RGBA;
      const tint = onMap ? tints.slice(at, at + 3) : [1, 1, 1];
      const halvesAt = (shift: number): number => ((code >> shift) & WATER_CODE.halfMask) / halves;
      const water = [halvesAt(surfaceShift), halvesAt(deepShift), SHORE_VALUES[code >> shoreShift] ?? -1];
      return [...laneUV, ...tint, halvesAt(0), ...water, PAGE_LAYER].map(Math.fround);
    });
    expect(read).toEqual(expected);
    shading.destroy();
  });
});
