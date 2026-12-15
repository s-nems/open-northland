import {
  BindGroup,
  Container,
  GlProgram,
  Mesh,
  MeshGeometry,
  Shader,
  Texture,
  type TextureShader,
  UniformGroup,
  WebGLRenderer,
} from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { BlockDraw } from '../../../src/gpu/terrain/block-draw.js';
import { useHeadlessShaderContext } from '../../support/shader-context.js';

useHeadlessShaderContext();

/** One draw the renderer was asked for: the mesh's geometry, its shader and whether it skipped the
 *  shader's sync, with the colour the local uniforms held then. */
interface Drawn {
  readonly geometry: MeshGeometry;
  readonly shader: Shader;
  readonly skipSync: boolean;
  readonly colour: number[];
}

function recordingRenderer(): { renderer: WebGLRenderer; drawn: Drawn[] } {
  const drawn: Drawn[] = [];
  const renderer = Object.assign(Object.create(WebGLRenderer.prototype) as WebGLRenderer, {
    _roundPixels: 0,
    globalUniforms: { bindGroup: new BindGroup() },
    encoder: {
      draw: (options: { geometry: MeshGeometry; shader: Shader; skipSync?: boolean }) => {
        const local = options.shader.groups[101]?.resources[0];
        if (!(local instanceof UniformGroup)) throw new Error('the draw carries no local uniforms');
        drawn.push({
          geometry: options.geometry,
          shader: options.shader,
          skipSync: options.skipSync ?? false,
          colour: Array.from(local.uniforms.uColor as Float32Array),
        });
      },
    },
  });
  return { renderer, drawn };
}

const EMPTY_MAIN = 'void main() {}';
const shader = (): TextureShader =>
  Object.assign(
    new Shader({ glProgram: new GlProgram({ vertex: EMPTY_MAIN, fragment: EMPTY_MAIN }), resources: {} }),
    { texture: Texture.WHITE },
  );

function mesh(drawnWith: TextureShader, tint = 0xffffff): Mesh {
  const geometry = new MeshGeometry({ positions: new Float32Array(6), indices: new Uint32Array([0, 1, 2]) });
  const drawn = new Mesh({ geometry, shader: drawnWith, texture: Texture.WHITE });
  drawn.tint = tint;
  return drawn;
}

function block(...meshes: Mesh[]): Container {
  const container = new Container();
  for (const child of meshes) container.addChild(child);
  return container;
}

describe('BlockDraw', () => {
  it('draws the shown blocks in order, syncing a shader only where its shader or tint changes', () => {
    const shaded = shader();
    const flat = shader();
    const first = mesh(shaded);
    const hidden = mesh(shaded);
    const second = mesh(shaded);
    const tinted = mesh(flat, 0x808080);
    const third = mesh(shaded);
    const blocks = new Container();
    blocks.addChild(block(first), block(hidden), block(second, tinted, third));
    const [, hiddenBlock] = blocks.children;
    if (hiddenBlock !== undefined) hiddenBlock.visible = false;
    const draw = new BlockDraw(blocks);
    const { renderer, drawn } = recordingRenderer();
    draw.render(renderer);
    expect(drawn.map((call) => call.geometry)).toEqual([first, second, tinted, third].map((m) => m.geometry));
    expect(drawn.map((call) => call.skipSync)).toEqual([false, true, false, false]);
    const grey = Math.fround(0x80 / 0xff);
    expect(drawn.map((call) => call.colour)).toEqual([
      [1, 1, 1, 1],
      [1, 1, 1, 1],
      [grey, grey, grey, 1],
      [1, 1, 1, 1],
    ]);
  });
});
