import type { Container } from 'pixi.js';

export interface WorldSceneLayers {
  readonly terrain: Container;
  readonly decorShadows: Container;
  readonly decor: Container;
  readonly groundResources: Container;
  readonly roads: Container;
  readonly wakes: Container;
  /** Rain splashes, water rings and ground wisps: over the ground, under the fog and every sprite. */
  readonly weatherGround: Container;
  /** Remembered construction foundations: under the fog, which greys them like the ground. */
  readonly rememberedPlots: Container;
  readonly fog: Container;
  readonly constructionPlots: Container;
  readonly placementWash: Container;
  /** The held building's plot and defence range: on the ground, under the ghost they belong to. */
  readonly placementGround: Container;
  /** A view's own drawing on the map, such as an editor's grid: over the ground and its washes, under
   *  the selection and every sprite. */
  readonly viewOverlay: Container;
  /** The aura round a blessing temple: on the ground, under the selection drawn over it. */
  readonly templeGlow: Container;
  readonly selection: Container;
  readonly bones: Container;
  readonly sprites: Container;
  /** The marks of units a standing sprite hides, over the sprites and under every marker layer. */
  readonly occlusionGhosts: Container;
  /** In the see-through view, the outlines of the houses and vehicles that are picked, hovered or
   *  selected: over the faded sprites that would cover them. */
  readonly raisedOutlines: Container;
  /** Over the sprites: an order's acknowledgement or a refused goal must not hide behind the rock or tree
   *  it marks. */
  readonly orderMarkers: Container;
  /** Flat stains beneath fog, selection and every actor. */
  readonly bloodGround: Container;
  /** Prints in snow and sand, over the stains and under the fog and every actor. */
  readonly footprints: Container;
  readonly constructionSigns: Container;
  readonly bubbles: Container;
  readonly experienceStars: Container;
  readonly hearts: Container;
  readonly importMarkers: Container;
  readonly groupNumbers: Container;
  /** A barracks' rally banner: over every sprite, so the soldiers gathered on it never hide it. */
  readonly rallyBanners: Container;
  /** A view's own marks over the things they name, such as an editor's owner pennants: over every
   *  sprite and under the pings. */
  readonly viewMarks: Container;
  /** A player's map pings: over every sprite and mark, so a ping behind a building still shows. */
  readonly mapPings: Container;
  readonly geometryDebug: Container;
}

/** Mount back to front. This order is the z-order: the world layer does not sort. */
export function mountPainterOrder(world: Container, layers: WorldSceneLayers): void {
  world.addChild(
    layers.terrain,
    layers.decorShadows,
    layers.decor,
    layers.roads,
    layers.groundResources,
    layers.bloodGround,
    layers.footprints,
    layers.wakes,
    layers.weatherGround,
    layers.templeGlow,
    layers.rememberedPlots,
    layers.fog,
    layers.constructionPlots,
    layers.placementWash,
    layers.placementGround,
    layers.viewOverlay,
    layers.selection,
    layers.bones,
    layers.sprites,
    layers.occlusionGhosts,
    layers.raisedOutlines,
    layers.orderMarkers,
    layers.constructionSigns,
    layers.bubbles,
    layers.experienceStars,
    layers.hearts,
    layers.importMarkers,
    layers.groupNumbers,
    layers.rallyBanners,
    layers.viewMarks,
    layers.mapPings,
    layers.geometryDebug,
  );
}
