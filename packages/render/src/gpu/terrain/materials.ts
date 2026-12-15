import { BindGroup, type BindResource, Shader, Texture, type TextureSource } from 'pixi.js';
import { type GlslProgramSource, glProgramFor } from '../shaders/program-source.js';
import { coverNoiseSource } from '../weather/cover-noise.js';
import type { LaneShading } from './geometry.js';
import { GroundPageArray } from './page-arrays.js';
import {
  SHADED_ROAD_SOURCE,
  SHADED_TERRAIN_SOURCE,
  type ShadedKind,
  TINTED_TERRAIN_SOURCE,
  terrainSamplingUniforms,
} from './shading.js';
import { TriangleUVTable } from './uv-table.js';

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

/**
 * The shaders, page arrays and page views of a map's ground and road meshes, each shared by every mesh
 * that draws it. The sources every mesh binds (the shading lane, the water clock and the weather cover)
 * sit in one bind group per map. A shaded mesh binds the one array holding its pages, so the ground's
 * draws rebind no texture; a mesh's texture is its first page's view, one per page. All of it is freed
 * with the map.
 */
export class TerrainMaterials {
  private readonly shadedBindings: NamedBindings | undefined;
  private readonly tintedBindings: NamedBindings;
  private readonly views = new Map<TextureSource, Texture>();
  private readonly arrays: GroundPageArray[] = [];
  private readonly arrayOfPage = new Map<TextureSource, GroundPageArray>();
  private readonly shadedShaders: Record<ShadedKind, Map<GroundPageArray, Shader>> = {
    ground: new Map(),
    road: new Map(),
  };
  private readonly tintedShaders = new Map<TextureSource, Shader>();

  /** The page UVs of the triangles the map's meshes draw, read by both programs. */
  readonly uvTable = new TriangleUVTable((table) => {
    this.tintedBindings.rebind('uUVTable', table);
    this.shadedBindings?.rebind('uUVTable', table);
  });

  /** `tints` is the script tint texture the shaders read until {@link rebindTints} replaces it. */
  constructor(
    private readonly lane: LaneShading,
    tints: TextureSource,
  ) {
    this.tintedBindings = new NamedBindings({
      waveVars: lane.waveUniforms,
      uTints: tints,
      uUVTable: this.uvTable.texture,
    });
    this.shadedBindings =
      lane.brightnessTex === undefined || lane.laneCoordinates === undefined || lane.liftTex === undefined
        ? undefined
        : new NamedBindings({
            uBrightnessTex: lane.brightnessTex,
            uLaneCoords: lane.laneCoordinates,
            uLift: lane.liftTex,
            waveVars: lane.waveUniforms,
            coverVars: lane.cover.uniforms,
            uCoverTex: lane.cover.texture,
            uCoverNoise: coverNoiseSource(),
            uTints: tints,
            uUVTable: this.uvTable.texture,
          });
  }

  /** Whether a textured mesh samples the shading lane. */
  get shades(): boolean {
    return this.shadedBindings !== undefined;
  }

  /** The array holding `page`, which takes it on first sight into an array of its shape. */
  arrayOf(page: TextureSource): GroundPageArray {
    let array = this.arrayOfPage.get(page);
    if (array === undefined) {
      array = this.arrays.find((candidate) => candidate.accepts(page));
      if (array === undefined) {
        array = new GroundPageArray(page);
        this.arrays.push(array);
      }
      this.arrayOfPage.set(page, array);
    }
    return array;
  }

  /**
   * The shaded `kind` shader over `pages`, each vertex naming its page's layer in its `aCell`. The lane
   * multiplier is sampled per fragment from the map's `embr` bytes as an R8 texture, linear-filtered
   * and edge-clamped, so the texture's own bilinear reproduces the original's smooth per-pixel banding
   * instead of a per-vertex zigzag along triangle edges.
   */
  shaded(pages: GroundPageArray, kind: ShadedKind): Shader {
    const shaders = this.shadedShaders[kind];
    let shader = shaders.get(pages);
    if (shader === undefined) {
      if (this.shadedBindings === undefined) throw new Error('A shaded ground mesh needs the shading lane');
      shader = terrainShader(
        kind === 'road' ? SHADED_ROAD_SOURCE : SHADED_TERRAIN_SOURCE,
        this.shadedBindings,
        {
          uPages: pages,
          uSampler: pages.style,
          sampling: terrainSamplingUniforms(pages),
        },
      );
      shaders.set(pages, shader);
    }
    return shader;
  }

  /** The flat-tinted ground shader sampling `page`. */
  tinted(page: TextureSource): Shader {
    let shader = this.tintedShaders.get(page);
    if (shader === undefined) {
      shader = terrainShader(TINTED_TERRAIN_SOURCE, this.tintedBindings, {
        uTexture: page,
        uSampler: page.style,
        sampling: terrainSamplingUniforms(page),
      });
      this.tintedShaders.set(page, shader);
    }
    return shader;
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

  /** Point every ground shader at the script tint texture `tints`. */
  rebindTints(tints: TextureSource): void {
    this.tintedBindings.rebind('uTints', tints);
    this.shadedBindings?.rebind('uTints', tints);
  }

  /** Free the map's shaders, bindings, arrays and views once its meshes are freed; the pages and the
   *  lane's sources stay. */
  destroy(): void {
    const { ground, road } = this.shadedShaders;
    for (const shader of [...ground.values(), ...road.values(), ...this.tintedShaders.values()]) {
      shader.groups[MESH_GROUP]?.destroy();
      shader.destroy();
    }
    ground.clear();
    road.clear();
    this.tintedShaders.clear();
    this.shadedBindings?.group.destroy();
    this.tintedBindings.group.destroy();
    for (const array of this.arrays) array.destroy();
    this.uvTable.destroy();
    this.arrays.length = 0;
    this.arrayOfPage.clear();
    for (const view of this.views.values()) view.destroy();
    this.views.clear();
  }
}
