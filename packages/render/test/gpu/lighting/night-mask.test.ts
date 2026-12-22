import { Container, type GlProgram, type RenderGroup, type WebGLRenderer } from 'pixi.js';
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
