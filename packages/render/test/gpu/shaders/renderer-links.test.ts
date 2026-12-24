import { GlMeshAdaptor, GlProgram, MeshPipe, WebGLRenderer } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  setUnstainedWorldPrograms,
  unstainedWorldPrograms,
  WORLD_MAGNIFY_MODES,
} from '../../../src/gpu/pixel-art/registry.js';
import { glProgramFor } from '../../../src/gpu/shaders/program-source.js';
import { linkRendererPrograms } from '../../../src/gpu/shaders/renderer-links.js';
import { WEATHER_AIR_SOURCE } from '../../../src/gpu/weather/atmosphere.js';
import { WORLD_BATCH_MAX_TEXTURES, worldBatchProgramSource } from '../../../src/gpu/world-batch/shader.js';
import { DEFAULT_SHADOW_STYLE } from '../../../src/gpu/world-batch/shadow-style.js';
import { useHeadlessShaderContext } from '../../support/shader-context.js';

useHeadlessShaderContext();
afterEach(() => setUnstainedWorldPrograms(true));

/** A renderer limit past the slots any batch program is compiled for. */
const UNCAPPED_LIMIT = 2 * WORLD_BATCH_MAX_TEXTURES;

it('links the very programs the world batch binds, capped at its slots, each once', async () => {
  const linked: GlProgram[] = [];
  const renderer = Object.assign(Object.create(WebGLRenderer.prototype) as WebGLRenderer, {
    limits: { maxBatchableTextures: UNCAPPED_LIMIT },
    gl: { isContextLost: () => false, getExtension: () => null },
    shader: { _getProgramData: (program: GlProgram) => linked.push(program) },
  });
  await linkRendererPrograms(renderer, {
    enhancedSampling: true,
    pixelArtScaler: 'xbr',
    softShadows: true,
    environmentMotion: true,
    weather: true,
    blood: true,
  });
  for (const sampling of ['magnifying', 'unmagnified'] as const) {
    const batch = worldBatchProgramSource(
      WORLD_BATCH_MAX_TEXTURES,
      WORLD_MAGNIFY_MODES.xbr,
      DEFAULT_SHADOW_STYLE,
      sampling,
    );
    expect(linked).toContain(glProgramFor(batch));
  }
  expect(new Set(linked).size).toBe(linked.length);
  // The context has no dual-source blending, so the grade and veil keep their own passes.
  expect(linked).not.toContain(glProgramFor(WEATHER_AIR_SOURCE));
});

it('links the unstained batch programs only where links compile in parallel', async () => {
  const settings = {
    enhancedSampling: true,
    pixelArtScaler: 'xbr',
    softShadows: true,
    environmentMotion: false,
    weather: false,
    blood: true,
  } as const;
  const unstained = glProgramFor(
    worldBatchProgramSource(
      WORLD_BATCH_MAX_TEXTURES,
      WORLD_MAGNIFY_MODES.xbr,
      DEFAULT_SHADOW_STYLE,
      'magnifying',
      'unstained',
    ),
  );
  const linkedWith = async (extension: object | null): Promise<GlProgram[]> => {
    const linked: GlProgram[] = [];
    const renderer = Object.assign(Object.create(WebGLRenderer.prototype) as WebGLRenderer, {
      limits: { maxBatchableTextures: WORLD_BATCH_MAX_TEXTURES },
      gl: {
        isContextLost: () => false,
        getExtension: (name: string) => (name === 'KHR_parallel_shader_compile' ? extension : null),
      },
      shader: { _getProgramData: (program: GlProgram) => linked.push(program) },
    });
    await linkRendererPrograms(renderer, settings);
    return linked;
  };
  expect(await linkedWith({})).toContain(unstained);
  expect(unstainedWorldPrograms()).toBe(true);
  expect(await linkedWith(null)).not.toContain(unstained);
  expect(unstainedWorldPrograms()).toBe(false);
});

it('stops linking once the context is lost', async () => {
  let links = 0;
  const renderer = Object.assign(Object.create(WebGLRenderer.prototype) as WebGLRenderer, {
    limits: { maxBatchableTextures: WORLD_BATCH_MAX_TEXTURES },
    gl: { isContextLost: () => links > 0, getExtension: () => null },
    shader: { _getProgramData: () => links++ },
  });
  const linked = await linkRendererPrograms(renderer, {
    enhancedSampling: false,
    pixelArtScaler: 'xbr',
    softShadows: false,
    environmentMotion: false,
    weather: false,
    blood: false,
  });
  expect(linked).toHaveLength(1);
  expect(links).toBe(1);
});

describe('the program of a mesh without a shader', () => {
  const SETTINGS = {
    enhancedSampling: false,
    pixelArtScaler: 'xbr',
    softShadows: false,
    environmentMotion: false,
    weather: false,
    blood: false,
  } as const;
  /** Past the longest a driver that completes no link is waited for. */
  const PAST_STALL_MS = 30_000;

  /** A renderer holding Pixi's own mesh pipe, whose driver answers `completed` of every link; `steps` tells
   *  when that program was asked of the driver and when Pixi linked it. */
  const rendererWith = (completed: boolean) => {
    const steps: string[] = [];
    const adaptor = new GlMeshAdaptor();
    const renderer = Object.create(WebGLRenderer.prototype) as WebGLRenderer;
    const mesh = new MeshPipe(renderer, adaptor);
    const plain: unknown = Reflect.get(Reflect.get(adaptor, '_shader'), 'glProgram');
    expect(plain).toBeInstanceOf(GlProgram);
    Object.assign(renderer, {
      limits: { maxBatchableTextures: WORLD_BATCH_MAX_TEXTURES },
      renderPipes: { mesh },
      gl: {
        isContextLost: () => false,
        getExtension: () => ({}),
        createProgram: () => ({}),
        createShader: () => ({}),
        shaderSource: () => undefined,
        compileShader: () => undefined,
        attachShader: () => undefined,
        linkProgram: () => steps.push('requested'),
        getProgramParameter: () => completed,
        deleteShader: () => undefined,
        deleteProgram: () => undefined,
      },
      shader: { _getProgramData: (program: GlProgram) => program === plain && steps.push('bound') },
    });
    return { renderer, steps };
  };

  it("links on the driver's threads before Pixi links it", async () => {
    const { renderer, steps } = rendererWith(true);
    await linkRendererPrograms(renderer, SETTINGS);
    expect(steps).toEqual(['requested', 'bound']);
  });

  it('is left to its first frame by a driver that completes no link', async () => {
    vi.useFakeTimers();
    try {
      const { renderer, steps } = rendererWith(false);
      let linked = false;
      void linkRendererPrograms(renderer, SETTINGS).then(() => {
        linked = true;
      });
      await vi.advanceTimersByTimeAsync(PAST_STALL_MS);
      expect(linked).toBe(true);
      expect(steps).toEqual(['requested']);
    } finally {
      vi.useRealTimers();
    }
  });
});
