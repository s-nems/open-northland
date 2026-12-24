import type { NodeBox } from '@open-northland/data';
import {
  type ConstructionPlot,
  type FogView,
  type SimEvent,
  TICKS_PER_SECOND,
  type WorldSnapshot,
} from '@open-northland/sim';
import { type Application, Container, type ICanvas } from 'pixi.js';
import type { FootfallGround } from '../../data/effects/index.js';
import type { RememberedMarkers, SeenRoadNetwork, Sight, ViewerFogMemory } from '../../data/fog/index.js';
import { LightSiteList } from '../../data/lighting/light-sites.js';

import type { LightGrade } from '../../data/lighting/types.js';
import { cameraViewport, snapCameraToDevicePixels, type Viewport } from '../../data/projection/index.js';
import {
  type DrawItem,
  type HouseBodyOf,
  palisadeLayoutOf,
  RoadShardTracker,
  type SceneTerrain,
} from '../../data/scene/index.js';
import type { SelectionEllipse } from '../../data/sprites/atlas.js';
import {
  type BrightnessField,
  type CellBox,
  type EditableElevationField,
  type ElevationField,
  growBox,
  makeElevationField,
  WaterClock,
} from '../../data/terrain/index.js';
import {
  type DetailMode,
  FULL_DETAIL,
  type ViewDetail,
  viewDetailAt,
  waveStepOf,
} from '../../data/view-detail.js';
import {
  CALM_WIND_SWAY,
  sameWindSway,
  WeatherClimate,
  type WindSway,
  windSway,
} from '../../data/weather/climate.js';
import type { WeatherField } from '../../data/weather/field.js';
import type { WeatherConditions } from '../../data/weather/types.js';
import { GroundTone } from '../ground-foot/index.js';
import { type GroundWave, GroundWaveLayer, type GroundWaveRows } from '../ground-waves/index.js';
import { SceneLight } from '../lighting/scene-light.js';
import {
  type DecorBuild,
  type DecorHandle,
  type DecorRow,
  type DecorRowChange,
  type FlamePoint,
  MapObjectLayer,
  type MapObjectSprite,
  type RowLikeness,
} from '../map-objects/index.js';
import {
  type BuildingSignGfx,
  type ExperienceStarGfx,
  FlagErasures,
  type GeometryDebugItem,
  HudLayer,
  type ImportMarkerGfx,
  type SettlerBubbleGfx,
} from '../overlays/index.js';
import { PagePrescaler, type PrescaleStats } from '../pixel-art/page-prescaler.js';
import { prescaledScalerOf, setPixelArtMagnification, setWorldShadowStyle } from '../pixel-art/registry.js';
import { worldUpscaleOf } from '../pixi-app/pixi-app.js';
import { ConstructionPlotLayer } from '../placement/construction-plot.js';
import { EntranceMarkLayer } from '../placement/entrance-marks.js';
import { type PlacementGhost, PlacementGhostLayer } from '../placement/ghost.js';
import {
  type PlacementOverlayCell,
  type PlacementOverlayFrame,
  PlacementOverlayLayer,
} from '../placement/overlay.js';
import { PLOT_BOUNDS } from '../placement/plan-road.js';
import { DEFAULT_SELECTION_STYLE, type SelectionStyle, type TargetTone } from '../selection/style.js';
import { type SelectionRingBody, selectionEllipseOf } from '../selection/unit-ring.js';
import { worldShaderSettings } from '../shaders/warmup.js';
import { type EntityBounds, SpritePool } from '../sprite-pool/index.js';
import { OCCLUDER_FADE_ALPHA } from '../sprite-pool/occlusion.js';
import { StillSpriteMesh } from '../still-mesh/still-mesh.js';
import { type GroundMeshing, type TerrainEdit, TerrainLayer } from '../terrain/index.js';
import type { TerrainTextureSet } from '../terrain/textures.js';
import { pageUploads } from '../textures/page-upload-budget.js';
import { TextureCache } from '../textures/texture-cache.js';
import { WeatherGround } from '../weather/ground-weather.js';
import { WeatherSky } from '../weather/weather-sky.js';
import { bindWorldBatchPagesAndLut, installWorldBatcher, routeWorldBatches } from '../world-batch/batcher.js';
import { DEFAULT_SHADOW_STYLE } from '../world-batch/shadow-style.js';
import { type MapViewFrame, MapViewLayer } from '../world-views/map-view.js';
import { type PortraitInsetFrame, PortraitInsetLayer } from '../world-views/portrait-inset.js';
import { DepthSortedLayer } from './depth-sorted-layer.js';
import {
  BASELINE_ENHANCEMENTS,
  type CombatBonesGfx,
  NO_BADGES,
  NO_BUBBLES,
  NO_GROUP_NUMBERS,
  NO_HEARTS,
  NO_LOST_GOALS,
  NO_MAP_PINGS,
  NO_ORDER_MARKERS,
  NO_RALLY_BANNERS,
  NO_RANGE_RINGS,
  NO_REFS,
  NO_SIGNS,
  NO_STARS,
  SPRITE_CULL_MARGIN,
  type TargetMark,
  type WorldEnhancements,
  type WorldFrame,
  type WorldRendererOptions,
} from './frame.js';
import { OffscreenWorld } from './offscreen-world.js';
import { mountPainterOrder } from './painter-order.js';
import { WorldChrome } from './world-chrome.js';
import { WorldFog } from './world-fog.js';
import { WorldMarks } from './world-marks.js';
import { WorldSites } from './world-sites.js';

/** Screen px a quad may draw off the corners its batch last packed: a paletted quad's snap to the
 *  main camera's device grid and to an inset's, and the batch shader's rounding, half a px each. */
const QUAD_SNAP_PX = 2;

/** Screen px past the sprite cull box's sides the tall landscape objects stay attached: a sideways pan
 *  attaches and detaches them, and rebuilds the depth bands for them, once per this much travel. */
const TALL_HOLD_SLACK_PX = 96;

export class WorldRenderer {
  private readonly app: Application;
  /** The world layer, the weather sky, the scene light and the screen chrome: what the offscreen world draws
   *  at its own resolution and a save picture shows. */
  private readonly scene = new Container();
  private readonly worldLayer = new Container();
  /** The one depth-sorted layer: anything that must occlude like a sprite joins it instead of taking a
   *  painter-order slot. */
  private readonly spriteLayer = new DepthSortedLayer();
  private readonly textureCache = new TextureCache();
  private readonly terrain = new TerrainLayer();
  private readonly waterClock = new WaterClock();
  private paused = false;
  private detailMode: DetailMode = 'full';
  /** The detail the last frame drew, which the next one's tier choice leans on. */
  private detail: ViewDetail = FULL_DETAIL;
  private drawnBefore = false;
  private readonly weatherSky: WeatherSky;
  private readonly sceneLight = new SceneLight();
  /** This frame's night lights, refilled only while the scene light burns them. */
  private readonly lights = new LightSiteList();
  private climate = new WeatherClimate();
  private weatherField: WeatherField | null = null;
  private weatherEnabled = true;
  private weather: WeatherConditions | null = null;
  /** This frame's weather wind for the swaying world; kept as the same object while it holds still, so
   *  its consumers skip a rebind. */
  private wind: WindSway = CALM_WIND_SWAY;
  private readonly mapObjects: MapObjectLayer;
  private readonly weatherGround: WeatherGround;
  private readonly groundWaves: GroundWaveLayer;
  private readonly pool: SpritePool;
  private groundTone: GroundTone | null = null;
  /** The per-cell ground colours {@link groundTone} reads, kept to tone the ground again after an edit. */
  private groundCells: {
    readonly cells: Uint32Array;
    readonly width: number;
    readonly height: number;
  } | null = null;
  private readonly fog: WorldFog;
  private readonly placementOverlay: PlacementOverlayLayer;
  private readonly constructionPlots: ConstructionPlotLayer;
  private readonly rememberedPlots: ConstructionPlotLayer;
  private readonly sites = new WorldSites();
  private readonly placementGhost: PlacementGhostLayer;
  private readonly entranceMarks = new EntranceMarkLayer();
  private readonly marks: WorldMarks;
  private targetMarks: ReadonlyMap<number, TargetTone> | undefined;
  private readonly flagErasures = new FlagErasures();
  private markItems: readonly TargetMark[] | null = null;
  private readonly hud = new HudLayer();
  private readonly viewOverlay = new Container();
  private readonly viewMarks = new Container();
  private readonly chrome: WorldChrome;
  /** The current map's height field; flat until `setTerrain` loads a map carrying an elevation lane. One
   *  instance per map, so a region edit's raised peak reaches every reader. */
  private elevation: EditableElevationField = makeElevationField(undefined, 0, 0);
  /** The current map's size in cells, which a region edit is clipped to. */
  private mapSize = { width: 0, height: 0 };
  private readonly portrait: PortraitInsetLayer;
  /** The depth bands one portrait inset hid, reused across insets and frames. */
  private readonly insetBands: Container[] = [];
  private readonly mapViews: MapViewLayer;
  private readonly prescaler: PagePrescaler;
  /** The world drawn into a texture: at fewer texels than a dense canvas when the window asked for it,
   *  and through the night composite. */
  private readonly offscreen: OffscreenWorld;

  private readonly viewSmoothing: boolean;
  /** The live road network's changes, and what the viewer has seen of it, which the ground draws. */
  private readonly roadShards = new RoadShardTracker();
  private readonly playerColourOf: ((player: number) => number) | undefined;
  private enhancements: WorldEnhancements = BASELINE_ENHANCEMENTS;
  private selectionStyle: SelectionStyle = DEFAULT_SELECTION_STYLE;
  private hoverOutline = true;
  private groupNumbersShown = false;
  private withheldRefs: ReadonlySet<number> | undefined;
  private openDoors: ReadonlySet<number> | undefined;

  constructor(app: Application, opts?: WorldRendererOptions) {
    installWorldBatcher(); // before the sprite layer's render group builds its first batch
    routeWorldBatches(app.renderer);
    bindWorldBatchPagesAndLut(app.renderer);
    this.app = app;
    this.prescaler = new PagePrescaler(app.renderer);
    this.weatherSky = new WeatherSky(app.renderer);
    const gl = 'gl' in app.renderer ? app.renderer.gl : undefined;
    if (gl !== undefined) opts?.sheet?.palette?.fitTo(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number);
    // Recoloured frames share the characters' LUT, the one a world batch binds.
    if (opts?.sheet?.palette !== undefined) this.textureCache.setRecolourLut(opts.sheet.palette);
    this.viewSmoothing = opts?.viewSmoothing === true;
    this.fog = new WorldFog();
    this.playerColourOf = opts?.playerColourOf;
    // Own Pixi render group over its depth bands' groups: a band appearing or retiring rebuilds only
    // this layer's short instruction list, not the whole stage's.
    this.spriteLayer.isRenderGroup = true;
    // The world its own group under the scene, so a change beside it (the weather sky, scene light,
    // pause wash) rebuilds a short list rather than walking the whole world's again. A framed inset
    // render would make it one on its first pass anyway.
    this.worldLayer.isRenderGroup = true;
    for (const art of [opts?.planStakes, opts?.planRoads]) {
      if (art !== undefined) for (const texture of Object.values(art)) this.textureCache.adopt(texture);
    }
    for (const art of [opts?.berthPost, opts?.mapPingPin, opts?.rallyBanner]) {
      if (art !== undefined) this.textureCache.adopt(art);
    }
    this.mapObjects = new MapObjectLayer(
      this.spriteLayer,
      this.textureCache,
      opts?.softwareRenderer === true ? 'corners' : 'instanced',
    );
    this.weatherGround = new WeatherGround([this.terrain, this.mapObjects]);
    this.groundWaves = new GroundWaveLayer(app.renderer, this.terrain.depthPasses.overGround);
    this.pool = new SpritePool(
      this.spriteLayer,
      this.textureCache,
      opts?.sheet,
      opts?.playerColourOf,
      opts?.planStakes,
      opts?.planRoads,
    );
    const pool = this.pool;
    this.spriteLayer.stills = new StillSpriteMesh((child) => pool.meshable(child));
    this.marks = new WorldMarks(
      this.spriteLayer,
      this.textureCache,
      opts?.sheet,
      opts?.playerColourOf,
      (ref) => pool.captureBuildingDamage(ref),
      (ref) => pool.wreckAnchor(ref),
      opts?.mapPingPin,
      opts?.rallyBanner,
    );
    this.portrait = new PortraitInsetLayer(app, this.worldLayer, this.pool);
    this.mapViews = new MapViewLayer(app, this.worldLayer, this.pool);
    this.placementOverlay = new PlacementOverlayLayer(app.renderer);
    this.constructionPlots = new ConstructionPlotLayer(opts?.siteEarth);
    this.rememberedPlots = new ConstructionPlotLayer(opts?.siteEarth);
    // The ghost joins the depth-sorted sprite layer so it occludes like the real house would.
    this.placementGhost = new PlacementGhostLayer(
      opts?.sheet,
      this.textureCache,
      opts?.planStakes,
      opts?.planRoads,
      opts?.berthPost,
    );
    this.spriteLayer.addChild(this.placementGhost.container, this.entranceMarks.container);
    mountPainterOrder(this.worldLayer, {
      terrain: this.terrain.depthPasses.ground,
      decorShadows: this.mapObjects.decorShadowContainer,
      decor: this.mapObjects.decorContainer,
      groundResources: this.pool.groundContainer,
      roads: this.terrain.depthPasses.roads,
      weatherGround: this.weatherGround.container,
      rememberedPlots: this.rememberedPlots.container,
      fog: this.fog.container,
      constructionPlots: this.constructionPlots.container,
      placementWash: this.placementOverlay.container,
      placementGround: this.placementGhost.groundContainer,
      viewOverlay: this.viewOverlay,
      viewMarks: this.viewMarks,
      sprites: this.spriteLayer,
      occlusionGhosts: pool.occlusionGhosts.container,
      ...this.marks.slots,
    });
    app.stage.addChild(this.scene);
    this.scene.addChild(this.worldLayer);
    // Screen-space like the chrome, but under its vignette and pause wash.
    this.scene.addChild(this.weatherSky.container);
    this.weatherSky.watchFog(this.fog.washMask);
    // Over the world and the weather, so rain takes the grade; framed world renders never include it.
    this.scene.addChild(this.sceneLight.container);
    this.chrome = new WorldChrome(this.textureCache, opts?.postFx === true, opts?.spriteSmoothing);
    this.chrome.attach(this.scene);
    app.stage.addChild(this.hud.container);
    this.scene.label = 'world-scene';
    const upscale = worldUpscaleOf(app);
    this.offscreen = new OffscreenWorld(
      app,
      this.scene,
      this.worldLayer,
      this.spriteLayer,
      upscale?.filter ?? 'sharp',
      upscale?.resolution ?? Number.POSITIVE_INFINITY,
    );
    // Always routed, never only assigned: the magnification mode and shadow style are page globals a
    // previous renderer may have left set, so the baseline has to claim them back.
    this.setGraphicsEnhancements(opts?.enhancements ?? BASELINE_ENHANCEMENTS);
    this.setBloodEnabled(opts?.bloodEnabled ?? true);
    this.setBonesFade(opts?.bonesFade ?? true);
    this.setEquipmentEffects(opts?.equipmentEffects ?? true);
  }

  /** One render of the screen as the world stands, weather and light included, without the chrome or
   *  any HUD layer on the stage: a save's picture. */
  worldPicture(resolution: number): ICanvas {
    const covering = this.chrome.quads().filter((quad) => quad.visible);
    for (const child of covering) child.visible = false;
    pageUploads.finish();
    this.sceneLight.shadeForPicture(true);
    try {
      return this.app.renderer.extract.canvas({
        target: this.scene,
        frame: this.app.screen,
        resolution,
        // The screen's own clear, so off-map margins read as they look rather than transparent.
        clearColor: this.app.renderer.background.color,
      });
    } finally {
      for (const child of covering) child.visible = true;
      this.sceneLight.shadeForPicture(false);
    }
  }

  setGraphicsEnhancements(next: WorldEnhancements): void {
    this.enhancements = { ...next };
    this.textureCache.setSoftShadows(next.softShadows);
    const { magnification, shadow } = worldShaderSettings(next);
    setWorldShadowStyle(shadow);
    setPixelArtMagnification(magnification);
    this.prescaler.setScaler(next.enhancedSampling ? prescaledScalerOf(next.pixelArtScaler) : null);
    this.terrain.setEnhancedSampling(next.enhancedSampling);
    this.terrain.setEnhancedWater(next.enhancedWater);
    this.mapObjects.setEnvironmentMotion(next.environmentMotion);
    this.textureCache.setGroundColours(next.groundedBuildings ? this.groundTone : null);
  }

  /** `automatic` drops detail as the view zooms out (`data/view-detail.ts`); `full`, the default, draws
   *  everything at every scale. */
  setDetailMode(mode: DetailMode): void {
    this.detailMode = mode;
  }

  setSelectionStyle(style: SelectionStyle): void {
    this.selectionStyle = style;
  }

  /** Whether the frame's hovered-target outline draws; on by default, the player's setting gates it. */
  setHoverOutline(enabled: boolean): void {
    this.hoverOutline = enabled;
  }

  /** Whether the frame's control-group numbers show; hidden by default. */
  setGroupNumbersShown(shown: boolean): void {
    this.groupNumbersShown = shown;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.chrome.setPaused(paused);
  }

  /** The viewer's fog view (`Simulation.fogView`), and the other seats' views whose memories advance
   *  unseen, so a switch to one of them shows what it remembers; call each frame. */
  updateFog(view: FogView | null, remembered?: readonly FogView[]): void {
    this.fog.setView(view, remembered);
  }

  /** Call once per map, and again when a map changes size; an edit within the map goes through
   *  {@link updateTerrainRegion}. `meshing` says when each ground block is first meshed. */
  setTerrain(terrain: SceneTerrain, textures?: TerrainTextureSet, meshing?: GroundMeshing): void {
    this.fog.setRoadLattice(2 * terrain.width);
    this.mapSize = { width: terrain.width, height: terrain.height };
    this.elevation = makeElevationField(terrain.elevation, terrain.width, terrain.height);
    this.terrain.set(terrain, textures, this.elevation, meshing);
    this.weatherGround.setTerrain({
      width: terrain.width,
      height: terrain.height,
      water: this.terrain.waterField(),
      elevation: this.elevation,
    });
    this.weatherSky.setMapSize(terrain.width, terrain.height);
  }

  /**
   * Redraw `box` of the ground after the caller changed the lanes of the terrain last given to
   * {@link setTerrain} in place: every cell whose lane changed lies in `box`, a ground or transition
   * dictionary only gained names at its end, and the map carries a brightness lane. A box reaching past
   * the map is clipped to it. The ground, its shading and water, the culling pad and the weather mask
   * follow; the weather cover carries on.
   */
  updateTerrainRegion(box: CellBox, edit: TerrainEdit): void {
    const edited = growBox(box, 0, this.mapSize.width, this.mapSize.height);
    if (edited.minCol > edited.maxCol || edited.minRow > edited.maxRow) return;
    this.terrain.updateRegion(edited, edit);
    this.weatherGround.updateGround(this.terrain.waterField(), edited);
  }

  /** Redraw the roads of `nodes` after the caller changed the road kind lane of the terrain last given to
   *  {@link setTerrain} there in place; a road kind name list only gained names at its end. */
  updateRoadKinds(nodes: NodeBox): void {
    this.terrain.updateRoadKinds(nodes);
  }

  /**
   * After an edit's last {@link updateTerrainRegion}, at a stroke's end: the grounded buildings' tone
   * from the ground colours last given to {@link setGroundColours}, which the caller has rewritten in
   * place where the edit changed them, or hands over anew instead.
   */
  finishTerrainEdit(): void {
    const ground = this.groundCells;
    if (ground !== null) this.setGroundColours(ground.cells, ground.width, ground.height);
  }

  /** The map's weather field, after {@link setTerrain} and again after every change; null for none. */
  setWeatherField(field: WeatherField | null): void {
    this.weatherField = field;
    this.weatherGround.setField(field);
    this.weatherSky.setField(field);
  }

  /** The match seed the wind and lightning draw from; the same on every seat and after a load. */
  setWeatherSeed(seed: number): void {
    this.climate = new WeatherClimate(seed);
  }

  setBloodEnabled(enabled: boolean): void {
    this.marks.setBloodEnabled(enabled);
    this.pool.setBloodEnabled(enabled);
  }

  /** The weather setting: off draws a clear sky over ground without weather. */
  setWeatherEnabled(enabled: boolean): void {
    this.weatherEnabled = enabled;
    this.weatherGround.setEnabled(enabled);
    this.weatherSky.setEnabled(enabled);
  }

  /** The weather the last {@link update} drew, for the soundscape; null before the first frame. */
  weatherConditions(): WeatherConditions | null {
    return this.weather;
  }

  /** The snapshots drawn from now on are of another world of the same map, built anew: its roads are
   *  compared whole at the next {@link update}, since its counters start over, and an entity id may name
   *  another entity, which is drawn where it stands from the first frame on. */
  worldReplaced(): void {
    this.roadShards.replaced();
    this.pool.worldReplaced();
  }

  /** Hand the terrain the roads the viewer saw change since the last frame: one compare per frame, a
   *  diff per changed shard, and a recheck of the unseen changes when the sight moves. */
  private syncRoads(snapshot: WorldSnapshot): void {
    const changes = this.fog.syncRoads(this.roadShards.update(snapshot));
    if (changes !== null) this.terrain.updateRoads(changes);
  }

  /** The road network as the viewer last saw it, which the minimap draws. */
  get seenRoadNetwork(): SeenRoadNetwork {
    return this.fog.roads;
  }

  /** The script's local ground tints: RGB multipliers per map cell, 3 per cell, row-major; with
   *  `within`, only its cells changed. */
  applyTerrainVertexColors(cellColors: Float32Array, within?: CellBox): void {
    this.terrain.applyVertexColors(cellColors, within);
  }

  /** The script's whole-map tint, faded toward on game time over everything drawn, or taken at once
   *  with `snap`; null is daylight. */
  setSceneLight(target: LightGrade | null, snap = false): void {
    this.sceneLight.setTarget(target, snap);
  }

  /** The map rules' darkness, 0 none to 1 a full night, faded toward on game time or taken at once with
   *  `snap`. */
  setDarkness(level: number, snap = false): void {
    this.sceneLight.setDarkness(level, snap);
  }

  brightnessField(): BrightnessField {
    return this.terrain.brightnessField();
  }

  /** The height field the ground and culling read, over the elevation lane last given to
   *  {@link setTerrain}: it reads the lane as it is now and its highest lift grows with
   *  {@link updateTerrainRegion}. Each {@link setTerrain} makes a new one. */
  elevationField(): ElevationField {
    return this.elevation;
  }

  /** The map's per-cell ground colours (`0xRRGGBB`, or the minimap's unresolved sentinel), which the
   *  feet of buildings and walls take on; null sets nothing into the ground. Call after {@link setTerrain}. */
  setGroundColours(cells: Uint32Array | null, width: number, height: number): void {
    this.groundCells = cells === null ? null : { cells, width, height };
    this.groundTone =
      cells === null
        ? null
        : new GroundTone(cells, width, height, this.terrain.brightnessField(), this.elevation);
    this.textureCache.setGroundColours(this.enhancements.groundedBuildings ? this.groundTone : null);
  }

  /** The opaque backdrop a portrait inset shows past the map's edge, as `0xRRGGBB`: the colour of the
   *  map's most common ground pattern. Call after {@link setTerrain}, which resets it. */
  setBackdropColour(colour: number): void {
    this.terrain.setGroundColour(colour);
  }

  /** Call once per map. */
  setMapObjects(objects: readonly MapObjectSprite[]): void {
    this.mapObjects.set(objects);
  }

  /** Call once per map: the footfall each cell's ground leaves under a step. */
  setFootfallGround(ground: FootfallGround | null): void {
    this.marks.setFootfallGround(ground);
  }

  /** Call once per map. The waves run only while environment motion is on. */
  setGroundWaves(waves: readonly GroundWave[]): void {
    this.groundWaves.set(waves);
  }

  /** {@link setGroundWaves} for waves given as rows (`GroundWaveLayer.setRows`). */
  setGroundWaveRows(lists: readonly GroundWaveRows[]): void {
    this.groundWaves.setRows(lists);
  }

  /** Take out the waves anchored in `box` and place `added` after the rest (`GroundWaveLayer.change`). */
  changeGroundWaves(box: Viewport, added: GroundWaveRows): void {
    this.groundWaves.change(box, added);
  }

  /** Lift the waves anchored in `box` anew, in their places (`GroundWaveLayer.relift`). */
  reliftGroundWaves(box: Viewport, liftAt: (x: number, y: number) => number): void {
    this.groundWaves.relift(box, liftAt);
  }

  removeGroundWave(wave: GroundWave): void {
    this.groundWaves.remove(wave);
  }

  /** Leave the torches a script may yet stand a flame in unlit until it does (`MapObjectLayer.awaitFlames`). */
  awaitFlames(points: readonly FlamePoint[]): void {
    this.mapObjects.awaitFlames(points);
  }

  addMapObjects(objects: readonly MapObjectSprite[]): void {
    this.mapObjects.add(objects);
  }

  /** One change of many landscape objects, cheaper than its removals, moves and additions one by one:
   *  `removed` and `rows.removed` taken out, `moves` and `rows.moved` drawn, then `added` put in
   *  (`MapObjectLayer.change`). Returns the handles of the rows of `added`, in order. */
  changeMapObjects(
    removed: readonly MapObjectSprite[],
    moves: ReadonlyMap<MapObjectSprite, MapObjectSprite>,
    added: readonly (MapObjectSprite | DecorRow)[],
    build?: DecorBuild,
    rows?: DecorRowChange,
  ): DecorHandle[] {
    return this.mapObjects.change(removed, moves, added, build, rows);
  }

  /** The sprite decor row `handle` draws as. */
  mapObjectRowSprite(handle: DecorHandle): MapObjectSprite {
    return this.mapObjects.rowSprite(handle);
  }

  /** The decor row `handle` holds. */
  mapObjectRow(handle: DecorHandle): DecorRow {
    return this.mapObjects.rowAt(handle);
  }

  /** How decor row `handle` stands to `row`. */
  compareMapObjectRow(handle: DecorHandle, row: DecorRow): RowLikeness {
    return this.mapObjects.compareRow(handle, row);
  }

  /** Feed this frame's sim events (accumulated across every fixed-timestep sub-step) to the marks that
   *  spawn from them; call before `update` each frame. */
  ingestCombatEffects(events: readonly SimEvent[], tick: number, snapshot?: WorldSnapshot): void {
    this.marks.ingest(events, tick, snapshot);
    this.pool.ingestBlood(events, tick);
    this.pool.ingestSinkings(events, tick);
  }

  /** Off keeps every bone pile whole for good; on fades each out slowly by its age. */
  setBonesFade(fades: boolean): void {
    this.marks.setBonesFade(fades);
  }

  /** Good type → the colour a settler glows in as it sips that draught; `null` shows no sip. */
  setDraughtGlowColours(colourOfGood: ReadonlyMap<number, number> | null): void {
    this.marks.setDraughtGlowColours(colourOfGood);
  }

  /** Off draws no sign of worn equipment: the amulet arcs and the wind trail. */
  setEquipmentEffects(shown: boolean): void {
    this.marks.setEquipmentEffects(shown);
  }

  /** Good type → the colour of the arc of light round a human carrying that amulet; `null` draws none. */
  setAmuletArcColours(colourOfGood: ReadonlyMap<number, number> | null): void {
    this.marks.setAmuletArcColours(colourOfGood);
  }

  /** The goods whose live carrier trails wind as it walks; `null` trails none. */
  setWindTrailGoods(goods: ReadonlySet<number> | null): void {
    this.marks.setWindTrailGoods(goods);
  }

  /** The body cells a temple's aura spreads from; `null` spreads it from the temple's anchor. */
  setHouseBodies(bodyOf: HouseBodyOf | null): void {
    this.marks.setHouseBodies(bodyOf);
  }

  setCombatBonesGfx(gfx: CombatBonesGfx | null): void {
    this.marks.setBonesGfx(gfx);
  }

  setWreckGfx(gfx: CombatBonesGfx | null): void {
    this.marks.setWreckGfx(gfx);
  }

  setSettlerBubbleGfx(gfx: SettlerBubbleGfx | null): void {
    this.marks.setBubbleGfx(gfx);
  }

  setExperienceStarGfx(gfx: ExperienceStarGfx | null): void {
    this.marks.setExperienceStarGfx(gfx);
  }

  setImportMarkerGfx(gfx: ImportMarkerGfx | null): void {
    this.marks.setImportMarkerGfx(gfx);
  }

  setBuildingSignGfx(gfx: BuildingSignGfx | null): void {
    this.marks.setSignGfx(gfx);
  }

  /**
   * Remove one placed landscape object from the retained static layer - the handover seam where a
   * first-worked resource node stops being a built-once static and becomes a pooled entity sprite.
   */
  removeMapObject(obj: MapObjectSprite): void {
    this.mapObjects.remove(obj);
  }

  setStaticallyDrawnRefs(refs: ReadonlySet<number>): void {
    this.fog.setStaticallyDrawnRefs(refs);
  }

  /** The viewer's sight under the last {@link updateFog}. */
  get fogSight(): Sight {
    return this.fog.sight;
  }

  savedFogMemory(): ViewerFogMemory {
    return this.fog.savedMemory();
  }

  /** Start from a saved fog memory; call after {@link setTerrain} and before the game's first frame. */
  restoreFogMemory(memory: ViewerFogMemory): void {
    this.fog.restoreMemory(memory);
  }

  /** Show a multiplayer map's start buildings on known terrain; call before the game's first frame. */
  knowStartFogBuildings(): void {
    this.fog.knowStartBuildings();
  }

  /** The remembered markers drawn on explored ground, for the minimap to show what the world shows. */
  get fogMemory(): RememberedMarkers {
    return this.fog.markers;
  }

  /** Entities the sprite pool does not draw: those waiting for a presentation over them to end (a felled
   *  tree's trunk pile and stump under its falling clip) and those hidden from the viewer (another seat's
   *  work flags). Pass a new set on every change; an empty one holds nothing. */
  setWithheldRefs(refs: ReadonlySet<number>): void {
    this.withheldRefs = refs.size > 0 ? refs : undefined;
  }

  /** The buildings whose door stands open this frame. Pass a new set on every change. */
  setOpenDoors(buildings: ReadonlySet<number>): void {
    this.openDoors = buildings.size > 0 ? buildings : undefined;
  }

  update(frame: WorldFrame): void {
    pageUploads.beginFrame();
    this.textureCache.beginFrame();
    this.prescaler.update(this.textureCache);
    const {
      snapshot,
      tick = 0,
      hud,
      selection = NO_REFS,
      hovered,
      selectionTime = 0,
      alpha = 1,
      doorBadges = NO_BADGES,
      constructionSigns: signItems = NO_SIGNS,
      settlerBubbles = NO_BUBBLES,
      lifeHearts = NO_HEARTS,
      experienceStars = NO_STARS,
      groupNumbers = NO_GROUP_NUMBERS,
      flagged = NO_REFS,
      focused = NO_REFS,
      rangeRings = NO_RANGE_RINGS,
      orderMarkers = NO_ORDER_MARKERS,
      mapPings = NO_MAP_PINGS,
      rallyBanners = NO_RALLY_BANNERS,
      targetFlashes,
      lostGoals = NO_LOST_GOALS,
      lostGoalPulse = 0,
      gpuTimer,
    } = frame;
    // Filtered sprites can move continuously; pixel snapping would reintroduce one-pixel pan/feet
    // jumps. Keep the old alignment only for the baseline nearest-sampled presentation.
    const snapResolution =
      this.viewSmoothing && !this.enhancements.enhancedSampling ? this.offscreen.drawResolution() : undefined;
    const camera =
      snapResolution === undefined ? frame.camera : snapCameraToDevicePixels(frame.camera, snapResolution);
    this.chrome.applyWorldSampling(
      this.viewSmoothing ? (camera.scale ?? 1) : 1,
      this.enhancements.enhancedSampling,
    );
    this.worldLayer.scale.set(camera.scale ?? 1);
    this.worldLayer.position.set(camera.offsetX, camera.offsetY);
    // Cull anchors and AABBs stay pre-lift, so without the extra `maxLift` a chunk or sprite baked up a
    // hill pops at the screen edge.
    const vp = cameraViewport(
      camera,
      this.app.screen.width,
      this.app.screen.height,
      SPRITE_CULL_MARGIN + this.elevation.maxLift,
    );
    this.spriteLayer.fitBandsTo(frame.camera.scale ?? 1);
    const detail = viewDetailAt(frame.camera.scale ?? 1, this.detailMode, this.detail);
    this.detail = detail;
    this.mapObjects.setDetail(detail);
    const environmentMotion = this.enhancements.environmentMotion && detail.motion;
    this.syncRoads(snapshot);
    this.cullGround(vp);
    // Game seconds, so a pause freezes the weather with the world.
    const renderTime = tick + alpha;
    const gameSeconds = renderTime / TICKS_PER_SECOND;
    const waterSeconds = this.waterClock.advance(gameSeconds, frame.selectionTime, this.paused);
    this.terrain.animate(waterSeconds);
    const screenW = this.app.screen.width;
    const screenH = this.app.screen.height;
    const weatherView = {
      camera,
      screenW,
      screenH,
      viewport: cameraViewport(camera, screenW, screenH),
      resolution: this.offscreen.drawResolution(),
    };
    this.weather = this.climate.step({
      field: this.weatherField,
      viewport: weatherView.viewport,
      gameSeconds,
      enabled: this.weatherEnabled,
    });
    const wind = windSway(this.weather);
    if (!sameWindSway(wind, this.wind)) this.wind = wind;
    this.weatherGround.update(this.weather, weatherView, gameSeconds);
    // The fog first: the sky reads the band it just drew.
    this.sites.setSigns(signItems);
    const fogFrame = this.fog.update(snapshot, vp, this.elevation, this.sites);
    const siteFog = this.fog.siteFog;
    this.rememberedPlots.set(this.sites.rememberedPlots(siteFog), this.elevation);
    this.weatherSky.update(this.weather, weatherView, gameSeconds);
    // An inset draws the world round its subject, wherever that stands, so it could show a member the
    // main view only holds off screen.
    this.mapObjects.setHoldSlack(this.portrait.shown ? 0 : TALL_HOLD_SLACK_PX / (camera.scale ?? 1));
    const collectOccluders =
      this.enhancements.occlusionFill || this.enhancements.occlusionOutline || frame.fadeOccluders === true;
    const { cellStateAt } = this.fog;
    const { fogEpoch } = fogFrame;
    this.mapObjects.update(vp, tick, cellStateAt, fogEpoch, renderTime, this.wind, collectOccluders);
    const decorFade = frame.fadeOccluders === true ? OCCLUDER_FADE_ALPHA : undefined;
    this.mapObjects.setDecorFade(decorFade);
    const portrait = this.portrait.subjects();
    const erased = this.flagErasures.update(doorBadges);
    this.pool.reconcile({
      snapshot,
      selection,
      flagged,
      selectionStyle: this.selectionStyle,
      selectionTime,
      ...(this.hoverOutline && hovered !== undefined ? { hovered } : {}),
      fadeOccluders: frame.fadeOccluders === true,
      ...(targetFlashes !== undefined && targetFlashes.size > 0 ? { flashes: targetFlashes } : {}),
      viewport: vp,
      tick,
      seaClock: waterSeconds * TICKS_PER_SECOND,
      camera,
      screenW: this.app.screen.width,
      screenH: this.app.screen.height,
      elevation: this.elevation,
      alpha,
      snapResolution,
      enhancedSampling: this.enhancements.enhancedSampling,
      environmentMotion,
      detail,
      buildingDamage: this.enhancements.buildingDamage,
      occlusionFill: this.enhancements.occlusionFill,
      occlusionOutline: this.enhancements.occlusionOutline,
      // In the poses the map-object update above just bound.
      staticOccluders: this.mapObjects.tallOccluders,
      wind: this.wind,
      sailWind: this.enhancements.environmentMotion,
      shadowStyle: this.enhancements.softShadows ? DEFAULT_SHADOW_STYLE : undefined,
      ...fogFrame,
      ...(this.withheldRefs !== undefined ? { withheldRefs: this.withheldRefs } : {}),
      ...(this.openDoors !== undefined ? { openDoors: this.openDoors } : {}),
      ...(this.targetMarks !== undefined ? { marks: this.targetMarks } : {}),
      ...(erased.size > 0 ? { erased } : {}),
      ...(portrait.ref !== null ? { portraitRef: portrait.ref } : {}),
      ...(portrait.house !== null ? { portraitHouse: portrait.house } : {}),
      ...(portrait.others.length > 0 ? { insetRefs: portrait.others } : {}),
    });
    this.lights.clear();
    // The level the last frame drew: the grade fades within the light's own update below.
    const nightLevel = this.enhancements.dayNight ? this.sceneLight.nightLevel() : 0;
    this.pool.lightNight(nightLevel, this.lights);
    this.mapObjects.lightNight(nightLevel, vp, this.lights, this.fog.exploredGate);
    this.sceneLight.update({
      screenW,
      screenH,
      gameSeconds,
      camera,
      lights: this.lights.sites,
      renderer: this.app.renderer,
      dayNight: this.enhancements.dayNight,
    });
    this.marks.draw({
      snapshot,
      zoom: camera.scale ?? 1,
      detail,
      selectionStyle: this.selectionStyle,
      drawn: this.pool,
      elevation: this.elevation,
      viewport: vp,
      renderTime,
      screenViewport: weatherView.viewport,
      fogVisible: fogFrame.fogVisible,
      fogExplored: this.fog.exploredGate,
      ships: this.pool.shipsAfloat(),
      walkers: this.pool.walkersDrawn(),
      roadAt: this.terrain.roadAt,
      wetAt: this.weatherGround.wetnessAt,
      water: this.terrain.waterField(),
      selection,
      flagged,
      focused,
      rangeRings,
      orderMarkers,
      mapPings,
      rallyBanners,
      clothSeconds: selectionTime,
      lostGoals,
      lostGoalPulse,
      doorBadges,
      constructionSigns: this.sites.signsDrawn(siteFog),
      settlerBubbles,
      lifeHearts,
      experienceStars,
      groupNumbers: this.groupNumbersShown ? groupNumbers : NO_GROUP_NUMBERS,
    });
    this.chrome.resize(this.app.screen.width, this.app.screen.height);
    this.hud.draw(hud);
    gpuTimer?.begin();
    this.groundWaves.update(
      vp,
      camera,
      this.app.screen.width,
      this.app.screen.height,
      // The shore waves keep the water's pace: one frame per sim tick at the base rate, whatever the speed.
      waveStepOf(Math.floor(waterSeconds * TICKS_PER_SECOND), detail),
      this.enhancements.environmentMotion,
      this.offscreen.drawResolution(),
    );
    const draw = (): void => this.offscreen.render(this.sceneLight.composite());
    // The first frame, all a capture or a boot shows, draws whole.
    if (this.drawnBefore) pageUploads.whileDrawing(draw);
    else draw();
    this.drawnBefore = true;
    this.groundWaves.suspend(true);
    // The insets draw the world by day, when its lamps are out.
    const byDay = this.portrait.shown || this.mapViews.shown;
    if (byDay) this.showOpenings(false);
    this.portrait.draw(camera, {
      toInset: (cam, iw, ih) => {
        const framed = cameraViewport(cam, iw, ih);
        const view = cameraViewport(cam, iw, ih, this.elevation.maxLift);
        // A terrain block's box holds its lifted ground, so the bare view culls it; the plots keep the
        // view grown by the lift.
        this.terrain.cull(framed);
        this.constructionPlots.cull(view);
        this.rememberedPlots.cull(view);
        // An inset borrows the world without the see-through view, as the pool's pass does for its own.
        this.mapObjects.setDecorFade(undefined);
        this.mapObjects.hideDecorOutside(
          cameraViewport(cam, iw, ih, SPRITE_CULL_MARGIN + this.elevation.maxLift),
        );
        // The bands the main cull would keep for this view: anchors within the sprite margin, and a
        // claimed road plot sorting back by its plot's top. Of those, the ones whose quads reach it,
        // as the main render packed them: a paletted quad snaps to either camera's device grid since.
        const snap = QUAD_SNAP_PX / Math.min(cam.scale ?? 1, camera.scale ?? 1);
        this.spriteLayer.hideBandsOutside(
          view.minY - SPRITE_CULL_MARGIN + PLOT_BOUNDS.top,
          view.maxY + SPRITE_CULL_MARGIN,
          this.insetBands,
          framed,
          snap,
        );
      },
      restore: () => {
        this.cullGround(vp);
        this.mapObjects.setDecorFade(decorFade);
        this.mapObjects.showDecor();
        this.spriteLayer.showBands(this.insetBands);
      },
      backdrop: this.terrain.groundColour(),
    });
    this.mapViews.draw(
      {
        snapshot,
        tick,
        alpha,
        elevation: this.elevation,
        ...(fogFrame.staticRefs !== undefined ? { staticRefs: fogFrame.staticRefs } : {}),
        main: { camera, width: this.app.screen.width, height: this.app.screen.height },
        spriteMargin: SPRITE_CULL_MARGIN + this.elevation.maxLift,
      },
      {
        cullTo: (cam, iw, ih) => {
          const viewVp = cameraViewport(cam, iw, ih, SPRITE_CULL_MARGIN + this.elevation.maxLift);
          this.cullGround(cameraViewport(cam, iw, ih, this.elevation.maxLift));
          // The map objects keep the main view's tier, clock and wind: another would rebind every one of
          // them twice a frame while a view is open.
          this.mapObjects.update(viewVp, tick, undefined, undefined, renderTime, this.wind);
          this.mapObjects.setDecorFade(undefined);
          this.fog.container.visible = false;
        },
        restore: () => {
          this.cullGround(vp);
          this.mapObjects.update(vp, tick, cellStateAt, fogEpoch, renderTime, this.wind, collectOccluders);
          this.mapObjects.setDecorFade(decorFade);
          this.fog.container.visible = true;
        },
        backdrop: this.terrain.groundColour(),
      },
    );
    if (byDay) this.showOpenings(true);
    gpuTimer?.end();
    this.groundWaves.suspend(false);
  }

  private showOpenings(shown: boolean): void {
    this.pool.showOpenings(shown);
    this.mapObjects.showOpenings(shown);
  }

  /** The views a window shows this frame (the briefing's map pictures), drawn after the main render;
   *  an empty list draws none. */
  setMapViews(views: readonly MapViewFrame[]): void {
    this.mapViews.set(views);
  }

  /** The portrait insets drawn after the main render this frame (the details panel's, a window's
   *  houses); an empty list draws none. */
  setPortraitInsets(frames: readonly PortraitInsetFrame[]): void {
    this.portrait.set(frames);
  }

  /** Draw `layer` in world px over the ground and its washes, under the selection and every sprite. */
  addViewOverlay(layer: Container): void {
    this.viewOverlay.addChild(layer);
  }

  /** Draw `layer` in world px over every sprite, as the marks of the things under it. */
  addViewMarks(layer: Container): void {
    this.viewMarks.addChild(layer);
  }

  /** Show or hide every layer given to {@link addViewOverlay} and {@link addViewMarks} at once, the world
   *  under them drawn as ever. */
  setViewAidsShown(shown: boolean): void {
    this.viewOverlay.visible = shown;
    this.viewMarks.visible = shown;
  }

  /** Take every layer given to {@link addViewOverlay} and {@link addViewMarks} off the world, shown again,
   *  for the interface that next draws over it. */
  clearViewAids(): void {
    this.viewOverlay.removeChildren();
    this.viewMarks.removeChildren();
    this.setViewAidsShown(true);
  }

  updatePlacementOverlay(frame: PlacementOverlayFrame | null): void {
    this.placementOverlay.set(frame, this.elevation);
  }

  /** The door nodes the road tool lights; null while it is not held. */
  updateRoadEntrances(doors: readonly PlacementOverlayCell[] | null): void {
    this.entranceMarks.set(doors, this.elevation);
  }

  /** Cull the ground a view draws by its own boxes, the terrain blocks and the construction plots, to
   *  `vp`: the main frame's, or a framed view's while it renders. */
  private cullGround(vp: Viewport): void {
    this.terrain.cull(vp);
    this.constructionPlots.cull(vp);
    this.rememberedPlots.cull(vp);
  }

  /** Every live construction site's foundation; the fog decides which of them draw. Call after
   *  {@link updateFog}. */
  updateConstructionPlots(plots: readonly ConstructionPlot[]): void {
    this.sites.setPlots(plots);
    this.constructionPlots.set(this.sites.livePlots(this.fog.siteFog), this.elevation);
  }

  /**
   * A signpost or work-flag ghost's `player` is the owner slot, mapped to the session colour here - the same boundary
   * pooled sprites are mapped at. A wall line staggers with the walls of `snapshot`.
   */
  updatePlacementGhost(ghost: PlacementGhost | null, snapshot?: WorldSnapshot): void {
    const mapped =
      ghost !== null &&
      (ghost.kind === 'signpost' || ghost.kind === 'flag') &&
      this.playerColourOf !== undefined
        ? { ...ghost, player: this.playerColourOf(ghost.player) }
        : ghost;
    const walls =
      mapped?.kind === 'line' && snapshot !== undefined
        ? palisadeLayoutOf(snapshot, this.elevation)
        : undefined;
    this.placementGhost.set(mapped, this.elevation, walls);
  }

  stats(): { drawn: number; pooled: number } {
    return this.pool.stats();
  }

  /** Valid until the next update. */
  drawnItems(): readonly DrawItem[] {
    return this.pool.drawnItems();
  }

  entityBounds(ref: number): EntityBounds | undefined {
    return this.constructionPlots.boundsOf(ref, this.pool.boundsOf(ref));
  }

  /** The ring the selection draws round entity `ref` as `body`, in world px from its feet at `feetX`:
   *  a body's authored ellipse while its frame is drawn, else one fitted to its drawn bounds. */
  entitySelectionEllipse(ref: number, body: SelectionRingBody, feetX: number): SelectionEllipse {
    const authored = body === 'sprite' ? this.pool.selectionOf(ref) : undefined;
    return (
      authored ?? selectionEllipseOf(body, body === 'sprite' ? this.pool.boundsOf(ref) : undefined, feetX)
    );
  }

  entityPixelHit(ref: number, wx: number, wy: number): boolean | undefined {
    return this.constructionPlots.hit(ref, wx, wy) || this.pool.pixelHit(ref, wx, wy);
  }

  /** Whether the point lands on the work flag a builder's claim planted in a wall or road site. */
  siteFlagHit(ref: number, wx: number, wy: number): boolean {
    return this.pool.siteFlagHit(ref, wx, wy);
  }

  /** The `?debug=geometry` overlay of every placed building's logic geometry. */
  setGeometryDebug(items: readonly GeometryDebugItem[] | null): void {
    this.marks.setGeometryDebug(items, this.elevation);
  }

  /** An armed pick's verdicts, drawn from the next update on; null while no pick is armed. */
  setTargetMarks(items: readonly TargetMark[] | null): void {
    // Callers hand over a memoized list, so an unchanged one rebuilds nothing.
    if (items === this.markItems) return;
    this.markItems = items;
    this.targetMarks = items === null ? undefined : new Map(items.map((i) => [i.id, i.tone]));
  }

  /** Every sub-layer is destroyed explicitly so its retained pool or Map is cleared, not just its
   *  container tree-walked away below. */
  dispose(): void {
    // Before the scene light: its shader still binds the night's light map.
    this.offscreen.destroy();
    this.groundWaves.destroy();
    this.weatherGround.destroy();
    this.weatherSky.destroy();
    this.sceneLight.destroy();
    this.terrain.destroy();
    this.mapObjects.dispose();
    this.marks.destroy();
    this.pool.destroy();
    this.fog.destroy();
    this.placementOverlay.destroy();
    this.constructionPlots.destroy();
    this.rememberedPlots.destroy();
    this.placementGhost.destroy();
    this.entranceMarks.destroy();
    this.hud.destroy();
    this.chrome.destroy();
    this.portrait.destroy();
    this.mapViews.destroy();
    this.scene.destroy({ children: true });
    this.prescaler.destroy();
    this.textureCache.clear();
  }

  /** The prescaled scaler's twins: how many, how many wait, and their texture memory. */
  prescaleStats(): PrescaleStats {
    return this.prescaler.stats();
  }
}
