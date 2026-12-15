import { HALF_CELLS_PER_CELL, type NodeBox } from '@open-northland/data';
import { Container } from 'pixi.js';
import type { Viewport } from '../../data/projection/index.js';
import type { RoadChanges, SceneTerrain } from '../../data/scene/index.js';
import {
  type BrightnessField,
  type CellBox,
  type EditableElevationField,
  growBox,
  makeBrightnessField,
  makeElevationField,
  NO_WATER,
  type WaterField,
  WaterGrid,
} from '../../data/terrain/index.js';
import { BlockDraw } from './block-draw.js';
import { BlockWriter } from './block-writer.js';
import { flatMesher } from './build-flat.js';
import { texturedMesher } from './build-ground.js';
import { DEFAULT_TILE_COLOUR, dominantGroundColour, type LaneShading, liftFn } from './geometry.js';
import { GroundBlocks, type GroundMeshing } from './ground-blocks.js';
import { LiftLane } from './lift-lane.js';
import { TerrainMaterials } from './materials.js';
import { RoadLayer } from './road-layer.js';
import { RowDepthPasses } from './row-depth.js';
import { makeWaveUniforms, type TerrainCoverBinding, type WaveUniforms } from './shading.js';
import { ShadingLane } from './shading-lane.js';
import { TerrainCover } from './terrain-cover.js';
import type { TerrainTextureSet } from './textures.js';
import { TerrainVertexColors } from './vertex-colors.js';
import { WAVE_LOOP_SECONDS } from './water-shading.js';

/**
 * The retained terrain layer: the ground, meshed into world-space AABB blocks when a map is set and
 * again by block where an edit changes it, drawn per visible block, so render cost tracks the screen
 * rather than the map.
 */

/** The shared default for the elevation-free path (synthetic grids / no lane). */
const FLAT_ELEVATION: EditableElevationField = makeElevationField(undefined, 0, 0);
const UNSHADED = makeBrightnessField(undefined, 0, 0);
const NO_BLOCKS: readonly Container[] = [];

/**
 * What a region edit changed in a box of cells: `height` the elevation lane and with it the brightness
 * lane; `ground` the ground patterns or transitions, and the height and brightness lanes as well.
 */
export type TerrainEdit = 'height' | 'ground';

/** The cells whose shade an edit changes beyond its box: the hillshade's central difference. */
const SHADE_EDIT_REACH = 1;

/** The cells a ground edit re-meshes beyond its box: the water neighbourhood reaches one cell, whose
 *  nodes the triangles of one cell further hold. */
const GROUND_EDIT_REACH = 2;

/** The map the layer drew last, with what a region edit of it needs. */
interface MapGround {
  readonly terrain: SceneTerrain;
  readonly elevation: EditableElevationField;
  readonly shading: ShadingLane | undefined;
  /** Beside the shading lane, the lifts the shaded ground's vertices read. */
  readonly lifts: LiftLane | undefined;
  readonly lane: LaneShading;
  readonly materials: TerrainMaterials;
  readonly blocks: GroundBlocks;
  /** Null on a map without ground lanes, or a land map until an edit paints its first ground. */
  water: WaterGrid | null;
}

export class TerrainLayer {
  /** The map's ground blocks and its road blocks, each a container of meshes, in the order they draw.
   *  They stay out of the scene graph: a block shown or hidden by {@link cull}, on a pan or for each
   *  portrait inset's re-cull, changes no instructions. */
  readonly blocks = new Container();
  readonly roadBlocks = new Container();
  /** The render groups that draw the shown blocks, each in one custom draw. */
  readonly container = new Container({ isRenderGroup: true });
  readonly roadContainer = new Container({ isRenderGroup: true });
  /** The ground and the roads as the world mounts them, each in its row-depth pass. */
  readonly depthPasses = new RowDepthPasses(this.container, this.roadContainer);
  private readonly groundDraw = new BlockDraw(() => this.map?.blocks.shownBlocks() ?? NO_BLOCKS);
  private readonly roadDraw = new BlockDraw(() => this.roads?.shownBlocks() ?? NO_BLOCKS);
  private map: MapGround | null = null;
  private readonly vertexColors = new TerrainVertexColors((tints) => this.map?.materials.rebindTints(tints));
  /** The grass default until a map is loaded. */
  private ground = DEFAULT_TILE_COLOUR;
  /** The map's single shared water-animation uniform group, bound into every shaded mesh, so
   *  {@link animate} is one write per frame rather than one per chunk. */
  private waveGroup: WaveUniforms | undefined;
  private terrainHeight = 0;
  /** Half-cell nodes per row, the stride of the road node ids. */
  private nodeWidth = 0;
  private enhancedWater = false;
  private enhancedSampling = false;
  private roads: RoadLayer | null = null;
  /** Every road node given, kept so a rebuilt map redraws it. */
  private readonly roadNodes = new Set<number>();
  /** The map's weather cover, off until {@link setWeatherCover} hands it a grid. */
  private readonly cover = new TerrainCover((binding) => this.rebindCover(binding));
  private culled: Viewport | null = null;

  constructor() {
    this.container.addChild(this.groundDraw);
    this.roadContainer.addChild(this.roadDraw);
  }

  setEnhancedSampling(enabled: boolean): void {
    this.enhancedSampling = enabled;
    if (this.waveGroup === undefined) return;
    this.waveGroup.uniforms.uEnhancedSampling = enabled ? 1 : 0;
    this.waveGroup.update();
  }

  setEnhancedWater(enabled: boolean): void {
    this.enhancedWater = enabled;
    if (this.waveGroup === undefined) return;
    this.waveGroup.uniforms.uEnhancedWater = enabled ? 1 : 0;
    this.waveGroup.update();
  }

  /**
   * (Re)build the cached terrain from a grid, once per map. With `textures` a visible block draws in
   * one call per page array its pages fill, one for pages of one size; without them it draws the flat
   * placeholder triangles. `meshing` says when each block is first meshed.
   */
  set(
    terrain: SceneTerrain,
    textures?: TerrainTextureSet,
    elevation: EditableElevationField = FLAT_ELEVATION,
    meshing: GroundMeshing = 'now',
  ): void {
    this.destroy();
    this.ground = dominantGroundColour(terrain.typeIds ?? []);
    const shading = ShadingLane.of(terrain, textures !== undefined);
    const brightness = shading?.field ?? UNSHADED;
    const water =
      terrain.ground === undefined ? null : WaterGrid.of(terrain.ground, terrain.width, terrain.height);
    this.waveGroup = makeWaveUniforms();
    this.waveGroup.uniforms.uEnhancedSampling = this.enhancedSampling ? 1 : 0;
    this.waveGroup.uniforms.uEnhancedWater = this.enhancedWater ? 1 : 0;
    this.cover.start();
    this.terrainHeight = terrain.height;
    this.nodeWidth = 2 * terrain.width;
    const lifts =
      shading?.texture === undefined
        ? undefined
        : new LiftLane(terrain.elevation, elevation, terrain.width, terrain.height);
    const lane: LaneShading = {
      brightnessTex: shading?.texture,
      laneCoordinates: shading?.coordinates,
      liftTex: lifts?.texture,
      laneTexWidth: shading?.texWidth ?? 0,
      water: water?.field ?? NO_WATER,
      waveUniforms: this.waveGroup,
      cover: this.cover.binding(),
    };
    this.vertexColors.reset(terrain.width, terrain.height);
    const materials = new TerrainMaterials(lane, this.vertexColors.texture);
    const writer = new BlockWriter(materials);
    const mesher =
      textures !== undefined
        ? texturedMesher(terrain, textures, elevation, brightness, lane, writer)
        : flatMesher(terrain, elevation, brightness, lane, writer);
    const blocks = new GroundBlocks(this.blocks, terrain, elevation, mesher, meshing);
    this.map = { terrain, elevation, shading, lifts, lane, materials, blocks, water };
    if (textures !== undefined) {
      this.roads = RoadLayer.create(
        terrain,
        textures,
        liftFn(terrain, elevation),
        lane,
        materials,
        [...blocks.chunks()],
        this.roadNodes,
        this.roadBlocks,
      );
    }
  }

  /**
   * Redraw `box` of the map last {@link set} after its lanes changed there in place
   * (`WorldRenderer.updateTerrainRegion` states the contract); `box` lies within the map. A height edit
   * moves the vertices on the box's nodes where they lie; a ground edit re-meshes the blocks it reaches.
   * The brightness lane the map must carry keeps its ground shaded through any edit.
   */
  updateRegion(box: CellBox, edit: TerrainEdit): void {
    const map = this.map;
    if (map === null) return;
    const { terrain, shading } = map;
    if (terrain.brightness === undefined || shading === undefined)
      throw new Error('A terrain region update needs a map with a brightness lane');
    map.elevation.raiseMaxLift(box);
    map.lifts?.update(box);
    const reach = (cells: number): CellBox => growBox(box, cells, terrain.width, terrain.height);
    shading.recompose(terrain.brightness, terrain.elevation, reach(SHADE_EDIT_REACH));
    if (edit === 'ground') {
      this.updateWater(map, box);
      map.blocks.rebuild(reach(GROUND_EDIT_REACH));
    } else {
      map.blocks.lift(box);
    }
    map.blocks.refit();
    this.roads?.relift(box);
    // A raised cull box or a block to re-mesh: the next cull walks every block again.
    this.culled = null;
  }

  /** Redraw the roads of `nodes` after the road kind lane of the map last {@link set} changed there in
   *  place; the next {@link cull} re-meshes the blocks it shows. */
  updateRoadKinds(nodes: NodeBox): void {
    const map = this.map;
    if (map === null) return;
    // A node's cell and its neighbours hold every triangle the node is a corner of.
    const cells: CellBox = {
      minCol: Math.floor(nodes.minHx / HALF_CELLS_PER_CELL),
      maxCol: Math.floor(nodes.maxHx / HALF_CELLS_PER_CELL),
      minRow: Math.floor(nodes.minHy / HALF_CELLS_PER_CELL),
      maxRow: Math.floor(nodes.maxHy / HALF_CELLS_PER_CELL),
    };
    this.roads?.relift(growBox(cells, 0, map.terrain.width, map.terrain.height));
  }

  /** Take the road nodes (half-cell row-major ids) laid and lifted; the next {@link cull} re-meshes the
   *  changed blocks it shows. */
  updateRoads(changes: RoadChanges): void {
    for (const id of changes.removed) this.roadNodes.delete(id);
    for (const id of changes.added) this.roadNodes.add(id);
    this.roads?.apply(changes);
  }

  /**
   * The weather cover over the shaded ground (`TerrainCover.setGrid`); `null` switches it off, which
   * draws the ground exactly as without it. The unshaded placeholder ground takes no cover.
   */
  setWeatherCover(texels: Uint8Array | null, sectorsX: number, sectorsY: number): void {
    const laneTexWidth = this.map?.lane.laneTexWidth ?? 0;
    this.cover.setGrid(texels, sectorsX, sectorsY, laneTexWidth, this.terrainHeight, this.culled);
  }

  /** The puddles' rain rings run on this clock. */
  setWeatherCoverClock(gameSeconds: number, rainFalling: number): void {
    this.cover.setClock(gameSeconds, rainFalling);
  }

  /** RGB multipliers per map cell, 3 per cell, row-major, each on its corner node; only the cells that
   *  changed are uploaded, and with `within` only its cells are compared. */
  applyVertexColors(cellColors: Float32Array, within?: CellBox): void {
    this.vertexColors.apply(cellColors, within);
  }

  /** The opaque backdrop the details-panel portrait inset clears to: the colour {@link setGroundColour}
   *  gave since the last {@link set}, else the flat tint of a synthetic grid's most-common typeId, else
   *  grass. */
  groundColour(): number {
    return this.ground;
  }

  /** Called once a map's ground colours are read, after {@link set}. */
  setGroundColour(colour: number): void {
    this.ground = colour;
  }

  /** Neutral until a shaded map is set. */
  brightnessField(): BrightnessField {
    return this.map?.shading?.field ?? UNSHADED;
  }

  /** A bounded minimum zoom keeps the visible-block count small even fully zoomed out. A repeat of
   *  the last cull's box only re-meshes the road blocks laid since, as every block shows as it did.
   *  The blocks an edit left to re-mesh are meshed once a cull shows them. */
  cull(vp: Viewport): void {
    const last = this.culled;
    if (
      last !== null &&
      last.minX === vp.minX &&
      last.minY === vp.minY &&
      last.maxX === vp.maxX &&
      last.maxY === vp.maxY
    ) {
      this.roads?.meshVisible();
      return;
    }
    this.map?.blocks.cull(vp, (chunk) => this.roads?.cullChunk(chunk));
    for (const chunk of this.map?.blocks.meshShown() ?? []) this.roads?.swapChunk(chunk);
    this.roads?.meshVisible();
    this.culled = vp;
    this.cover.switchFor(vp);
  }

  /**
   * Advance the water-surface animation to `waterSeconds`, the water clock's time. Every shaded mesh
   * binds the same uniform group, so the per-frame cost is one write regardless of chunk count; a map
   * with no water-patterned cell is a no-op.
   */
  animate(waterSeconds: number): void {
    // Water-wave amplitudes ride the shaded mesh path only, so a water map without a shading lane
    // draws stock meshes and stays still.
    const lane = this.map?.lane;
    if (lane === undefined || lane.water === NO_WATER || lane.brightnessTex === undefined) return;
    if (this.waveGroup === undefined) return;
    this.waveGroup.uniforms.uWave[0] = waterSeconds % WAVE_LOOP_SECONDS;
    this.waveGroup.update();
  }

  destroy(): void {
    this.culled = null;
    this.roads?.destroy();
    this.roads = null;
    this.vertexColors.reset(0, 0);
    this.map?.blocks.destroy();
    // The blocks and roads freed their shaders; the map's bind groups and page views go before the lane
    // and cover the groups bind.
    this.map?.materials.destroy();
    this.map?.shading?.destroy();
    this.map?.lifts?.destroy();
    this.map = null;
    this.waveGroup = undefined;
    this.cover.destroy();
    this.terrainHeight = 0;
    this.nodeWidth = 0;
  }

  /** The current map's water mask; {@link NO_WATER} on a map whose ground paints none. */
  waterField(): WaterField {
    return this.map?.lane.water ?? NO_WATER;
  }

  /** Whether a road runs over node `(hx, hy)`. */
  roadAt = (hx: number, hy: number): boolean =>
    hx >= 0 && hx < this.nodeWidth && this.roadNodes.has(hy * this.nodeWidth + hx);

  /** A land map takes its water grid with the first ground edit; the cells beyond the box draw none. */
  private updateWater(map: MapGround, box: CellBox): void {
    const ground = map.terrain.ground;
    if (ground === undefined) return;
    map.water ??= WaterGrid.blank(map.terrain.width, map.terrain.height);
    map.water.update(ground, box);
    map.lane.water = map.water.any ? map.water.field : NO_WATER;
  }

  /** Point the shaded ground and roads at a resized cover texture. */
  private rebindCover(binding: TerrainCoverBinding): void {
    if (this.map === null) return;
    this.map.lane.cover = binding;
    this.map.materials.rebindCover();
  }
}
