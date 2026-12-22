import type { Container, GlProgram, Renderer, RenderGroup, WebGLRenderer } from 'pixi.js';
import { NIGHT_FALL_BAND } from '../world-batch/shader.js';

/**
 * The night's lit mask: a second colour attachment of the offscreen world, red 0 unlit up to 1 where a
 * light-bearer shows (see `world-renderer/offscreen-world.ts`). Programs that declare the
 * {@link NIGHT_LIT_OUTPUT} output write it in the same draw as their colour, from the element's own
 * `aNight` (see `world-batch/shader.ts`), so whatever the painter draws later covers a bearer's mark
 * again. Only the lit layer writes it: everything drawn outside that layer, and any program inside it
 * without the output, draws with the mask's buffer off.
 */
export const NIGHT_LIT_OUTPUT = 'nightLit';
/** The draw buffer {@link NIGHT_LIT_OUTPUT} is bound at. */
export const NIGHT_LIT_LOCATION = 1;
/** A share is drawn in steps of this, so a fade repacks a quad only when its light shows a step brighter or
 *  darker. */
const SHARE_STEPS = 64;

export function steppedShare(share: number): number {
  return Math.round(share * SHARE_STEPS) / SHARE_STEPS;
}

/** The `aNight` of a body lit at `share` of the mask, 0..1, over its whole or fading toward its top
 *  (`fall`). */
export function packedNight(share: number, fall: boolean): number {
  const stepped = steppedShare(share);
  return fall && stepped > 0 ? NIGHT_FALL_BAND + stepped : stepped;
}

interface MaskState {
  /** The lit layer's render group while a masked pass draws, else null. */
  lit: RenderGroup | null;
  /** How deep the running draw is inside the lit layer's group. */
  inside: number;
}

/** What a draw outside the lit layer may write: the colour alone. The adaptor reads nothing else of a
 *  program. */
const COLOUR_ONLY = { fragmentOutputMask: 1 } as GlProgram;

const states = new WeakMap<Renderer, MaskState>();

/**
 * Hook `renderer` once: the render group pipe tells when the lit layer's draws start and end, and the
 * render target adaptor is asked which outputs a program writes whenever a pass starts or the program
 * changes. Undocumented Pixi behaviour, verified on pixi.js 8.23, re-verify on a bump: a child render group
 * draws through `renderPipes.renderGroup.execute` within its parent's instructions; and
 * `adaptor.setFragmentOutputs` switches on the draw buffers a program writes and keeps a record of them,
 * by which a clear turns every buffer on first. So the buffers are only ever switched through it: one
 * turned off behind that record would never clear again.
 */
function install(renderer: WebGLRenderer): MaskState {
  const held = states.get(renderer);
  if (held !== undefined) return held;
  const state: MaskState = { lit: null, inside: 0 };
  states.set(renderer, state);
  const adaptor = renderer.renderTarget.adaptor;
  const setOutputs = adaptor.setFragmentOutputs.bind(adaptor);
  adaptor.setFragmentOutputs = (program: GlProgram): void => {
    setOutputs(state.lit !== null && state.inside === 0 ? COLOUR_ONLY : program);
  };
  const sync = (): void => {
    const program: GlProgram | null = renderer.shader._activeProgram;
    if (program !== null) adaptor.setFragmentOutputs(program);
  };
  const pipe = renderer.renderPipes.renderGroup;
  const execute = pipe.execute.bind(pipe);
  pipe.execute = (group: RenderGroup): void => {
    if (state.lit === null || group !== state.lit) {
      execute(group);
      return;
    }
    state.inside++;
    sync();
    try {
      execute(group);
    } finally {
      state.inside--;
      sync();
    }
  };
  return state;
}

/** Draw `render` with `lit`'s layer writing the mask of the target it binds, which must carry the mask
 *  at {@link NIGHT_LIT_LOCATION} and be cleared by the render. `lit` must be a render group. */
export function renderMasked(renderer: WebGLRenderer, lit: Container, render: () => void): void {
  const group = lit.renderGroup;
  if (group === null) throw new Error('The night mask needs its lit layer to be a render group');
  const state = install(renderer);
  state.lit = group;
  state.inside = 0;
  try {
    render();
  } finally {
    state.lit = null;
  }
}
