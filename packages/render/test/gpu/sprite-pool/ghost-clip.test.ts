import { Container, RenderContainer, type Renderer, WebGLRenderer } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { GhostClip } from '../../../src/gpu/sprite-pool/ghost-clip.js';

const LESS = 0x0201;

/** A WebGL renderer whose context only records the depth function. */
function recordingRenderer(): { renderer: Renderer; depthFunc: () => number } {
  let func = LESS;
  const gl = {
    DEPTH_TEST: 0x0b71,
    DEPTH_BUFFER_BIT: 0x0100,
    LESS,
    LEQUAL: 0x0203,
    GREATER: 0x0204,
    enable: () => undefined,
    disable: () => undefined,
    depthMask: () => undefined,
    clearDepth: () => undefined,
    clear: () => undefined,
    depthFunc: (to: number) => {
      func = to;
    },
  };
  const renderer = Object.assign(Object.create(WebGLRenderer.prototype) as WebGLRenderer, {
    gl,
    renderTarget: { ensureDepthStencil: () => undefined },
    colorMask: { setMask: () => undefined },
  });
  return { renderer, depthFunc: () => func };
}

describe('GhostClip', () => {
  it("leaves GL's own depth function behind it, so a later depth pass is not tested against its marks' rule", () => {
    const overlay = new Container();
    const clip = new GhostClip(overlay);
    clip.active = true;
    const { renderer, depthFunc } = recordingRenderer();
    for (const child of overlay.children) if (child instanceof RenderContainer) child.render(renderer);
    expect(depthFunc()).toBe(LESS);
  });
});
