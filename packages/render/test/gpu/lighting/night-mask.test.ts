import {
  Container,
  type GlProgram,
  GlRenderTargetAdaptor,
  type GlRenderTargetSystem,
  type RenderGroup,
  type RenderTarget,
  type WebGLRenderer,
} from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { renderMasked } from '../../../src/gpu/lighting/night-mask.js';

const COLOUR = 0b01;
const COLOUR_AND_MASK = 0b11;
const WRITER = { fragmentOutputMask: COLOUR_AND_MASK } as GlProgram;
const PLAIN = { fragmentOutputMask: COLOUR } as GlProgram;

/** A renderer whose adaptor keeps the buffers it last switched on, and whose render group pipe runs a
 *  group's draws. */
function fakeRenderer() {
  const buffers = { on: COLOUR_AND_MASK };
  const adaptor = {
    setFragmentOutputs: (program: GlProgram): void => {
      buffers.on = program.fragmentOutputMask ?? COLOUR_AND_MASK;
    },
  };
  const shader = { _activeProgram: null as GlProgram | null };
  const bind = (program: GlProgram): void => {
    shader._activeProgram = program;
    adaptor.setFragmentOutputs(program);
  };
  const draws = new Map<RenderGroup, () => void>();
  const renderGroup = { execute: (group: RenderGroup) => draws.get(group)?.() };
  const renderer = {
    renderTarget: { adaptor },
    shader,
    renderPipes: { renderGroup },
  } as unknown as WebGLRenderer;
  return { renderer, buffers, bind, draws, renderGroup };
}

describe('renderMasked', () => {
  it('writes the mask only inside the lit layer, by the programs that carry it', () => {
    const { renderer, buffers, bind, draws, renderGroup } = fakeRenderer();
    const world = new Container({ isRenderGroup: true });
    const lit = new Container({ isRenderGroup: true });
    world.addChild(lit);
    const worldGroup = world.renderGroup as RenderGroup;
    const litGroup = lit.renderGroup as RenderGroup;
    const log: [string, number][] = [];
    draws.set(worldGroup, () => {
      bind(WRITER);
      log.push(['ground', buffers.on]);
      renderGroup.execute(litGroup);
      log.push(['over', buffers.on]);
    });
    draws.set(litGroup, () => {
      // The program bound before the layer keeps drawing in it.
      log.push(['bearer', buffers.on]);
      bind(PLAIN);
      log.push(['plain', buffers.on]);
      bind(WRITER);
    });
    renderMasked(renderer, lit, () => renderGroup.execute(worldGroup));
    expect(log).toEqual([
      ['ground', COLOUR],
      ['bearer', COLOUR_AND_MASK],
      ['plain', COLOUR],
      ['over', COLOUR],
    ]);
    bind(WRITER);
    expect(buffers.on).toBe(COLOUR_AND_MASK);
  });
});

/** Pixi's own adaptor over a context that keeps which draw buffers are on, bound to a target of two colour
 *  attachments. */
function pixiAdaptor() {
  const MASK_ATTACHMENT = 1;
  const COLOR_ATTACHMENT0 = 0x8ce0;
  const framebuffer = {};
  let on: readonly number[] = [];
  const maskCleared: boolean[] = [];
  const gl = {
    COLOR: 0x1800,
    NONE: 0,
    COLOR_ATTACHMENT0,
    drawBuffers: (buffers: number[]): void => {
      on = buffers;
    },
    clear: (): void => {},
    getContextAttributes: () => null,
    useProgram: (): void => {},
    getFragDataLocation: () => MASK_ATTACHMENT,
    // GL clears only a buffer that is switched on.
    clearBufferfv: (_buffer: number, index: number): void => {
      if (index === MASK_ATTACHMENT) maskCleared.push(on[index] === COLOR_ATTACHMENT0 + index);
    },
  };
  const target = {
    colorAttachments: [{}, {}].map(() => ({ loadOp: 'clear', texture: { format: 'rgba8unorm' } })),
  } as unknown as RenderTarget;
  const gpuTarget = { framebuffer, _drawBuffersMask: -1 };
  const adaptor = new GlRenderTargetAdaptor();
  const shader = { _activeProgram: null as GlProgram | null };
  const renderGroup = { execute: (_group: RenderGroup): void => {} };
  const renderer = {
    gl,
    context: { webGLVersion: 2 },
    state: { depthMaskEnabled: true },
    runners: { contextChange: { add: (system: { contextChange(): void }) => system.contextChange() } },
    renderTarget: { adaptor },
    shader,
    renderPipes: { renderGroup },
  } as unknown as WebGLRenderer;
  adaptor.init(renderer, {
    renderTarget: target,
    getGpuRenderTarget: () => gpuTarget,
    defaultClearColor: [0, 0, 0, 0],
  } as unknown as GlRenderTargetSystem);
  Object.assign(adaptor, { _boundFramebuffer: framebuffer });
  return { renderer, adaptor, shader, target, maskCleared };
}

describe('the lit mask on Pixi', () => {
  it('is cleared in every frame, whatever the last draw of the one before wrote', () => {
    const { renderer, adaptor, shader, target, maskCleared } = pixiAdaptor();
    const lit = new Container({ isRenderGroup: true });
    const frame = () =>
      renderMasked(renderer, lit, () => {
        adaptor.clear(target, true, [0, 0, 0, 1]);
        shader._activeProgram = WRITER;
        adaptor.setFragmentOutputs(WRITER);
      });
    frame();
    frame();
    expect(maskCleared).toEqual([true, true]);
  });
});
