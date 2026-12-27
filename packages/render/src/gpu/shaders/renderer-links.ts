import { GlProgram, type Renderer, WebGLRenderer } from 'pixi.js';
import { setUnstainedWorldPrograms } from '../pixel-art/registry.js';
import { bootShaderPrograms } from './catalog.js';
import { glProgramFor, supportsProgram } from './program-source.js';
import {
  KHR_PARALLEL_SHADER_COMPILE,
  linkTexts,
  shaderSelection,
  type WarmupSettings,
  waitForLinks,
} from './warmup.js';

const PLAIN_MESH = 'plain-mesh';

/** A catalogue program the renderer linked ahead of its first frame. */
export interface RendererLink {
  readonly name: string;
  /** Wall time of the blocking link: milliseconds from a program cache, seconds of Direct3D compile without. */
  readonly ms: number;
}

/** Pixi's own program for a mesh without a shader, which the editor's layers and the build and range washes
 *  draw with: the instance its mesh pipe binds, as Pixi keeps it private. Null where the pipe holds none. */
function plainMeshProgram(renderer: WebGLRenderer): GlProgram | null {
  let held: unknown = renderer;
  for (const key of ['renderPipes', 'mesh', '_adaptor', '_shader', 'glProgram']) {
    if (typeof held !== 'object' || held === null) return null;
    held = Reflect.get(held, key);
  }
  return held instanceof GlProgram ? held : null;
}

/** Links {@link plainMeshProgram} on the driver's threads, so Pixi's own link of it finds the program made
 *  instead of holding up the first frame with such a mesh. Pixi links it a second time with its attributes
 *  bound, as it does any text without a version line, which is not made ahead but falls here too. A driver
 *  that stopped completing links is waited for no longer than the warm-up waits, and Pixi then links it at
 *  that frame. */
async function linkPlainMesh(renderer: WebGLRenderer): Promise<void> {
  const program = plainMeshProgram(renderer);
  if (program?.vertex === undefined || program.fragment === undefined) return;
  const text = { name: PLAIN_MESH, vertex: program.vertex, fragment: program.fragment };
  const [link] = await waitForLinks(linkTexts(renderer.gl, [text]));
  if (link?.outcome !== 'pending' && !renderer.gl.isContextLost()) renderer.shader._getProgramData(program);
}

/**
 * Links every program `settings` select in the renderer's own context, one per turn so a loading label
 * paints between them. Pixi would otherwise link each inside the first frame that draws with it, which
 * blocks that frame for the whole compile where the warm-up's links did not carry over to this
 * context: always in Firefox, which keeps no linked programs.
 */
export async function linkRendererPrograms(
  renderer: Renderer,
  settings: WarmupSettings,
): Promise<readonly RendererLink[]> {
  if (!(renderer instanceof WebGLRenderer)) return [];
  // Without parallel compile every link blocks this thread, and such a browser keeps no linked
  // programs between runs: the unstained programs would cost their Direct3D compile on every start.
  // A lost context reports no extension at all, so it leaves the choice as it stands.
  let plainMesh: Promise<void> | null = null;
  if (!renderer.gl.isContextLost()) {
    const parallel = renderer.gl.getExtension(KHR_PARALLEL_SHADER_COMPILE) !== null;
    setUnstainedWorldPrograms(parallel);
    if (parallel) plainMesh = linkPlainMesh(renderer);
  }
  const programs = bootShaderPrograms(renderer.limits.maxBatchableTextures, shaderSelection(settings)).filter(
    (source) => supportsProgram(renderer.gl, source),
  );
  const links: RendererLink[] = [];
  for (const source of programs) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    // A restored context starts with no programs, so the restore links them afresh.
    if (renderer.gl.isContextLost()) break;
    const startedAt = performance.now();
    // Pixi's internal link entry, the one its first draw calls; `test:boot` fails if an upgrade drops it.
    renderer.shader._getProgramData(glProgramFor(source));
    links.push({ name: source.name, ms: performance.now() - startedAt });
  }
  await plainMesh;
  return links;
}
