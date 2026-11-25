import { BindGroup, type BindResource, Shader, Texture, type TextureSource } from 'pixi.js';
import { type GlslProgramSource, glProgramFor } from '../shaders/program-source.js';
import { coverNoiseSource } from '../weather/cover-noise.js';
import type { LaneShading } from './geometry.js';
import { pageSamplerResources } from './page-samplers.js';
import { SHADED_TERRAIN_SOURCE, TINTED_TERRAIN_SOURCE, terrainSamplingUniforms } from './shading.js';

/** A terrain shader's bind group slots: the sources every mesh of its map binds, and its own. Pixi
 *  binds a program's resources by the layout of the first shader drawn with it, so every shader of the
 *  terrain programs takes this one. */
const MAP_GROUP = 0;
const MESH_GROUP = 1;

/** A bind group with the uniform name of each binding, in the order given. */
class NamedBindings {
  readonly group = new BindGroup();
  readonly names: Record<number, string> = {};

  constructor(resources: Readonly<Record<string, BindResource>>) {
    for (const [index, [name, resource]] of Object.entries(resources).entries()) {
      this.group.setResource(resource, index);
      this.names[index] = name;
    }
  }

  /** Bind `resource` under `name` in place of the one bound there. */
  rebind(name: string, resource: BindResource): void {
    const index = Object.values(this.names).indexOf(name);
    if (index < 0) throw new Error(`No terrain binding named ${name}`);
    this.group.setResource(resource, index);
  }
}

function terrainShader(
  program: GlslProgramSource,
  map: NamedBindings,
  own: Readonly<Record<string, BindResource>>,
): Shader {
  const mesh = new NamedBindings(own);
  return new Shader({
    glProgram: glProgramFor(program),
    groups: { [MAP_GROUP]: map.group, [MESH_GROUP]: mesh.group },
    groupMap: { [MAP_GROUP]: map.names, [MESH_GROUP]: mesh.names },
  });
}

/** Free a terrain mesh's shader and its own bindings; the map's stay. */
export function destroyTerrainShader(shader: Shader): void {
  shader.groups[MESH_GROUP]?.destroy();
  shader.destroy();
}

/**
 * The shaders and page views of a map's ground and road meshes. Each mesh owns its shader, but the
 * sources every mesh binds (the shading lane, the water clock and the weather cover) sit in one bind
 * group per map: a source keeps one listener per group bound to it, so freeing a block walks only its
 * pages' listener lists, not lists as long as the map's meshes. A mesh's texture is its first page's
 * view, one per page, freed with the map.
 */
export class TerrainMaterials {
  private readonly shadedBindings: NamedBindings | undefined;
  private readonly tintedBindings: NamedBindings;
  private readonly views = new Map<TextureSource, Texture>();

  constructor(private readonly lane: LaneShading) {
    this.tintedBindings = new NamedBindings({ waveVars: lane.waveUniforms });
    this.shadedBindings =
      lane.brightnessTex === undefined
        ? undefined
        : new NamedBindings({
            uBrightnessTex: lane.brightnessTex,
            waveVars: lane.waveUniforms,
            coverVars: lane.cover.uniforms,
            uCoverTex: lane.cover.texture,
            uCoverNoise: coverNoiseSource(),
          });
  }

  /** Whether a textured mesh samples the shading lane. */
  get shades(): boolean {
    return this.shadedBindings !== undefined;
  }

  /**
   * A shaded ground shader over `pages`, each a vertex's `aPage` in that order. The lane multiplier is
   * sampled per fragment from the map's `embr` bytes as an R8 texture, linear-filtered and edge-clamped,
   * so the texture's own bilinear reproduces the original's smooth per-pixel banding instead of a
   * per-vertex zigzag along triangle edges.
   */
  shaded(pages: readonly TextureSource[]): Shader {
    const [first] = pages;
    if (this.shadedBindings === undefined || first === undefined)
      throw new Error('A shaded ground mesh needs the shading lane and a page');
    const samplers = pageSamplerResources(pages);
    return terrainShader(SHADED_TERRAIN_SOURCE, this.shadedBindings, {
      ...samplers,
      uSampler: first.style,
      sampling: terrainSamplingUniforms(first),
    });
  }

  /** A flat-tinted ground shader sampling `page`. */
  tinted(page: TextureSource): Shader {
    return terrainShader(TINTED_TERRAIN_SOURCE, this.tintedBindings, {
      uTexture: page,
      uSampler: page.style,
      sampling: terrainSamplingUniforms(page),
    });
  }

  /** A mesh's texture over `page`. */
  view(page: TextureSource): Texture {
    let view = this.views.get(page);
    if (view === undefined) {
      view = new Texture({ source: page });
      this.views.set(page, view);
    }
    return view;
  }

  /** Point every shaded shader at the cover texture the lane holds now. */
  rebindCover(): void {
    this.shadedBindings?.rebind('uCoverTex', this.lane.cover.texture);
  }

  /** Free the map's bindings and views once its meshes are freed; the pages and the lane's sources stay. */
  destroy(): void {
    this.shadedBindings?.group.destroy();
    this.tintedBindings.group.destroy();
    for (const view of this.views.values()) view.destroy();
    this.views.clear();
  }
}
